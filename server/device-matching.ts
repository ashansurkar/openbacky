import {digestSecret} from './device-sessions';
import {contentFingerprint,FINGERPRINT_CHUNK} from '../src/lib/content-fingerprint';
import {fingerprintIdentity} from './content-fingerprints';

type Catalog={all:(sql:string,args?:any[])=>Promise<any[]>;get?:(sql:string,args?:any[])=>Promise<any>;run?:(sql:string,args?:any[])=>Promise<any>};
type Actor={id:string;household_id?:string};
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const hash=/^[a-f0-9]{64}$/;
const fail=(status:number,message:string)=>Object.assign(new Error(message),{status});
const identity=(e:any)=>[e.id,e.size,e.mime,e.modified,e.parent,e.connector_id,e.object_key,e.version_id];
/** Opaque revisions never expose storage keys or filenames. */
export async function matchingCopy(entry:any){
  return {id:entry.id,size:entry.size,connectorId:entry.connector_id??null,parentId:entry.parent??null,revision:await digestSecret(JSON.stringify(identity(entry)))};
}
function scope(actor:Actor,hosted:boolean){
  if(hosted&&!actor.household_id)throw fail(403,'This account is unavailable.');
  const access=hosted?'c.household_id=u.household_id':"(u.role='ADMIN' OR EXISTS(SELECT 1 FROM connector_access a WHERE a.connector_id=c.id AND a.user_id=u.id))";
  return {sql:`e.owner=? AND u.disabled=0 AND e.kind='file' AND e.deleted_at IS NULL AND (e.mime LIKE 'image/%' OR e.mime LIKE 'video/%')
    ${hosted?'AND u.household_id=? AND e.household_id=u.household_id':''}
    AND (e.connector_id IS NULL OR EXISTS(SELECT 1 FROM connectors c WHERE c.id=e.connector_id AND ${access}))`,args:[actor.id,...(hosted?[actor.household_id]:[])]};
}
const joined="FROM entries e JOIN users u ON u.id=e.owner";
const fingerprintJoin="JOIN entry_content_fingerprints f ON f.entry_id=e.id AND f.size=e.size AND f.connector_id IS e.connector_id AND f.object_key IS e.object_key AND f.version_id IS e.version_id AND f.algorithm='sha256-8m-v1'";

/** Versioned own-media snapshot. An unchanged response transfers no entries. */
export async function listMatchingCopies(db:Catalog,actor:Actor,url:URL,hosted=false){
  if(url.searchParams.has('space')&&url.searchParams.get('space')!==actor.id)throw fail(403,'Matching is limited to this account.');
  const paged=url.searchParams.get('paged')==='1';
  const cursor=url.searchParams.get('cursor'),known=url.searchParams.get('knownRevision'),limit=Number(url.searchParams.get('limit')||200),policy=scope(actor,hosted);
  if(cursor&&!uuid.test(cursor)||known&&!hash.test(known)||!Number.isInteger(limit)||limit<1||limit>200)throw fail(400,'Invalid matching page.');
  // Bound memory. Large accounts retain the original paged path instead of caching a partial snapshot.
  const snapshot=paged?null:await db.all(`SELECT e.id,e.size,e.mime,e.modified,e.parent,e.connector_id,e.object_key,e.version_id ${joined} WHERE ${policy.sql} ORDER BY e.id LIMIT 10001`,policy.args);
  const revision=snapshot&&snapshot.length<=10000?await digestSecret(JSON.stringify(snapshot.map(identity))):null;
  if(revision&&known===revision&&!cursor)return {accountId:actor.id,revision,unchanged:true,bulk:true,prefix:true,entries:[],nextCursor:null};
  const rows=revision?snapshot!.filter(e=>!cursor||e.id>cursor).slice(0,limit+1):await db.all(`SELECT e.* ${joined} WHERE ${policy.sql} ${cursor?'AND e.id>?':''} ORDER BY e.id LIMIT ?`,[...policy.args,...(cursor?[cursor]:[]),limit+1]);
  const page=rows.slice(0,limit);
  return {accountId:actor.id,revision,bulk:true,prefix:true,entries:await Promise.all(page.map(matchingCopy)),nextCursor:rows.length>limit?page.at(-1)!.id:null};
}

export type MatchingCheck={id:string;size:number;entryId?:string;revision?:string;fingerprint?:string;firstDigest?:string;prefix?:true};
/** Small bounded bodies fit D1's bind limit and prevent fingerprints becoming general Library access. */
export function matchingChecks(value:any):MatchingCheck[]{
  if(!value||typeof value!=='object'||!Array.isArray(value.items)||value.items.length<1||value.items.length>25)throw fail(400,'Check 1–25 files.');
  const ids=new Set<string>();
  return value.items.map((item:any)=>{
    if(!item||typeof item.id!=='string'||item.id.length<1||item.id.length>80||/[\x00-\x1f]/.test(item.id)||ids.has(item.id)||!Number.isSafeInteger(item.size)||item.size<0)throw fail(400,'Invalid matching check.');ids.add(item.id);
    const receipt=typeof item.entryId==='string'&&uuid.test(item.entryId)&&typeof item.revision==='string'&&hash.test(item.revision);
    const fingerprint=typeof item.fingerprint==='string'&&hash.test(item.fingerprint)&&typeof item.firstDigest==='string'&&(item.size===0?item.firstDigest==='':hash.test(item.firstDigest));
    // A first-chunk probe only helps multi-chunk files; it can rule copies out, never confirm one.
    const prefix=item.prefix===true&&item.size>FINGERPRINT_CHUNK&&typeof item.firstDigest==='string'&&hash.test(item.firstDigest)&&item.fingerprint===undefined&&item.entryId===undefined;
    if(item.prefix!==undefined&&!prefix||Number(receipt)+Number(fingerprint)+Number(prefix)!==1)throw fail(400,'Supply one copy revision, fingerprint or first-chunk probe.');
    if(prefix)return {id:item.id,size:item.size,firstDigest:item.firstDigest,prefix:true};
    return receipt?{id:item.id,size:item.size,entryId:item.entryId,revision:item.revision}:{id:item.id,size:item.size,fingerprint:item.fingerprint,firstDigest:item.firstDigest};
  });
}

/** Fingerprints are exact, account-scoped hints; each positive result also checks current bytes' availability/revision. */
export const MATCH_STORAGE_CHECKS=8;
/** `verify` only checks storage (cache connector access per request). `confirm` runs once after all storage work with the rechecked rows: re-resolve the actor and authorize each row, throwing on any change. */
export async function checkMatchingCopies(db:Catalog,actor:Actor,items:MatchingCheck[],verify:(entry:any)=>Promise<string|null>,hosted=false,confirm?:(entries:any[])=>Promise<void>){
  const policy=scope(actor,hosted),byId=new Map<string,any>(),byHash=new Map<string,any>();
  const receipts=items.filter(i=>i.entryId),fingerprints=items.filter(i=>i.fingerprint),prefixes=new Map<string,'none'|'possible'>();
  if(receipts.length){
    const rows=await db.all(`SELECT e.*,f.entry_id AS proof_id,f.storage_revision AS stored_revision ${joined} LEFT JOIN entry_content_fingerprints f ON f.entry_id=e.id AND f.size=e.size AND f.connector_id IS e.connector_id AND f.object_key IS e.object_key AND f.version_id IS e.version_id WHERE ${policy.sql} AND e.id IN (${receipts.map(()=>'?').join(',')})`,[...policy.args,...receipts.map(i=>i.entryId)]);
    for(const row of rows)byId.set(row.id,row);
  }
  if(fingerprints.length){
    const conditions=fingerprints.map(()=>'(f.fingerprint=? OR (f.fingerprint IS NULL AND f.size=? AND substr(f.digests,3,64)=?))').join(' OR ');
    // One indexed candidate per manifest/prefix; a prefix collision falls back to normal exact fingerprint recovery.
    const rows=await db.all(`SELECT e.*,f.fingerprint AS content_fingerprint,f.digests,f.storage_revision ${joined} ${fingerprintJoin} WHERE ${policy.sql} AND (${conditions}) GROUP BY COALESCE(f.fingerprint,CAST(f.size AS TEXT)||':'||substr(f.digests,3,64)) HAVING e.id=MIN(e.id)`,[...policy.args,...fingerprints.flatMap(i=>[i.fingerprint,i.size,i.firstDigest])]);
    for(const row of rows){
      let value;try{value=contentFingerprint(row.size,JSON.parse(row.digests));}catch{}if(!value)continue;
      const key=fingerprintIdentity(value);if(row.content_fingerprint&&row.content_fingerprint!==key)continue;
      byHash.set(key,row);
      if(!row.content_fingerprint&&db.run)await db.run('UPDATE entry_content_fingerprints SET fingerprint=? WHERE entry_id=? AND digests=? AND size=? AND algorithm=? AND fingerprint IS NULL',[key,row.id,row.digests,row.size,value.algorithm]);
    }
  }
  // "none" requires every same-size copy to have current chunk proofs; an unproven copy keeps the full comparison.
  await Promise.all(items.filter(i=>i.prefix).map(async item=>{
    const row=await db.all(`SELECT COUNT(*) AS total,COUNT(f.entry_id) AS proven,COALESCE(SUM(substr(f.digests,3,64)=?),0) AS hits ${joined} LEFT JOIN entry_content_fingerprints f ON f.entry_id=e.id AND f.size=e.size AND f.connector_id IS e.connector_id AND f.object_key IS e.object_key AND f.version_id IS e.version_id AND f.algorithm='sha256-8m-v1' WHERE ${policy.sql} AND e.size=?`,[item.firstDigest,...policy.args,item.size]);
    const {total,proven,hits}=row[0]||{};prefixes.set(item.id,Number(total)===Number(proven)&&Number(hits)===0?'none':'possible');
  }));
  // Storage checks run eight at a time and only read storage; ownership, policy and the actor are rechecked once afterwards.
  const results:any[]=items.map(item=>item.prefix?{id:item.id,entry:null,prefix:prefixes.get(item.id)}:{id:item.id,entry:null}),proven:{index:number;entry:any;before:any}[]=[];let next=0;
  await Promise.all(Array.from({length:Math.min(MATCH_STORAGE_CHECKS,items.length)},async()=>{
    while(next<items.length){const index=next++,item=items[index];if(item.prefix)continue;const entry=item.entryId?byId.get(item.entryId):byHash.get(item.fingerprint!);
      if(!entry||entry.size!==item.size)continue;
      const before=await matchingCopy(entry);
      if(item.entryId&&before.revision!==item.revision)continue;
      let revision:string|null=null,available=true;
      try{revision=await verify(entry);if(revision===null)available=false;}catch(error){if((error as any)?.status===404)available=false;else throw error;}
      // Index evidence from an older provider version must be rebuilt through the normal fingerprint route.
      if(available&&(item.entryId?(!entry.proof_id||revision!==null&&entry.stored_revision===revision):revision!==null&&entry.storage_revision===revision))proven.push({index,entry,before});
    }
  }));
  if(proven.length){
    const ids=[...new Set(proven.map(p=>p.entry.id))];
    const current=await db.all(`SELECT e.* ${joined} WHERE ${policy.sql} AND e.id IN (${ids.map(()=>'?').join(',')})`,[...policy.args,...ids]);
    await confirm?.(current);
    const byCurrent=new Map(current.map(row=>[row.id,row]));
    for(const p of proven){const row=byCurrent.get(p.entry.id);if(!row)continue;const after=await matchingCopy(row);if(after.revision===p.before.revision)results[p.index].entry=after;}
  }
  return {accountId:actor.id,results};
}
