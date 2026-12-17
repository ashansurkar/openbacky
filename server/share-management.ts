import type {OrganizationDB} from './organization';
import {guestLinkSource} from './share-listing';
import {entryAvailableSQL} from './policy';
import {createHash,randomBytes} from 'node:crypto';

type Row=Record<string,any>;
type AddressVault={seal:(token:string,id:string)=>string|Promise<string>;open:(cipher:string,id:string)=>string|Promise<string>};
// Updating a quick link changes its source hash, invalidating every previous address.
export const addressMatchSQL='(token_hash=?1 OR token_hash=(SELECT source_hash FROM share_addresses WHERE address_hash=?1))';
export const saveAddressSQL=`INSERT INTO share_addresses(share_id,source_hash,address_hash,cipher)
  SELECT id,token_hash,?,? FROM shares WHERE id=? AND token_hash=?
  ON CONFLICT(share_id) DO UPDATE SET source_hash=excluded.source_hash,address_hash=excluded.address_hash,cipher=excluded.cipher
  WHERE share_addresses.source_hash<>excluded.source_hash`;
const missing=()=>Object.assign(Error('Share link not found.'),{status:404});
const expired=()=>Object.assign(Error('This share link has expired.'),{status:410});

// Bind the share, its current owner and its live target in the same query. A link
// listed in an administrator’s household inventory does not grant access to its files.
async function managedShare(db:OrganizationDB,actor:Row,id:string,hosted:boolean) {
  const share=await db.get(`SELECT s.*,saved.cipher FROM shares s LEFT JOIN share_addresses saved ON saved.share_id=s.id AND saved.source_hash=s.token_hash JOIN users u ON u.id=s.owner AND u.disabled=0
    LEFT JOIN entries e ON e.id=s.entry_id AND e.owner=s.owner AND e.deleted_at IS NULL
    LEFT JOIN albums a ON a.id=s.album_id JOIN users target ON target.id=COALESCE(e.owner,a.owner) AND target.disabled=0
    WHERE s.id=? AND s.owner=? ${hosted?'AND s.household_id=? AND u.household_id=s.household_id AND COALESCE(e.household_id,a.household_id)=s.household_id':''}
    AND (e.id IS NOT NULL ${hosted?'':'AND '+entryAvailableSQL('e')} OR a.id IS NOT NULL AND (a.owner=s.owner OR EXISTS
      (SELECT 1 FROM album_grants g WHERE g.album_id=a.id AND g.user_id=s.owner AND g.permission='MANAGE')))`,[id,actor.id,...(hosted?[actor.household_id]:[])]);
  if(!share)throw missing();
  return share;
}

// Pre-upgrade links have only a digest. Preserve that digest for recipients and
// install a recoverable address once. Concurrent copies converge on the winning row.
export async function copyShareAddress(db:OrganizationDB,actor:Row,id:string,hosted:boolean,vault:AddressVault){
  let share=await managedShare(db,actor,id,hosted);
  if(share.expires&&share.expires<=Date.now())throw expired();
  if(!share.cipher){
    const token=randomBytes(32).toString('base64url'),cipher=await vault.seal(token,id);
    await db.run(saveAddressSQL,[createHash('sha256').update(token).digest('hex'),cipher,id,share.token_hash]);
    share=await managedShare(db,actor,id,hosted);
    if(share.expires&&share.expires<=Date.now())throw expired();
    if(!share.cipher)throw Object.assign(Error('The link changed. Try copying it again.'),{status:409});
  }
  return {path:'/s/'+await vault.open(share.cipher,id)};
}

export async function sharedFiles(db:OrganizationDB,actor:Row,id:string,url:URL,hosted:boolean){
  const upload=id.startsWith('guest-upload:');
  if(upload&&actor.kind==='device')throw missing();
  const share=upload?await db.get(`SELECT l.album_id ${guestLinkSource(hosted)} AND a.id=? ${hosted?'AND a.household_id=?':''}`,
    [actor.id,Date.now(),id.slice('guest-upload:'.length),...(hosted?[actor.household_id]:[])]):await managedShare(db,actor,id,hosted);
  if(!share)throw missing();
  const limit=Number(url.searchParams.get('limit')||60),cursor=url.searchParams.get('cursor')||'';
  if(!Number.isInteger(limit)||limit<1||limit>100||cursor&&!/^[01]:[a-f0-9-]{36}$/.test(cursor))throw Object.assign(Error('Invalid file page.'),{status:400});
  const availability=hosted?'EXISTS(SELECT 1 FROM users u WHERE u.id=e.owner AND u.household_id=e.household_id AND u.disabled=0)':entryAvailableSQL('e');
  const scope=share.album_id?
    `SELECT e.id FROM album_items i JOIN entries e ON e.id=i.entry_id WHERE i.album_id=? AND e.kind='file' AND e.deleted_at IS NULL
     ${hosted?'AND (e.household_id=? OR i.contributor=e.owner)':''} AND ${availability}`:
    `WITH RECURSIVE tree(id,kind,depth) AS (
      SELECT id,kind,0 FROM entries WHERE id=? AND owner=? AND deleted_at IS NULL
      UNION ALL SELECT e.id,e.kind,t.depth+1 FROM tree t JOIN entries e ON e.parent=t.id
      WHERE t.kind='folder' AND t.depth<128 AND e.owner=? AND e.connector_id IS (SELECT connector_id FROM entries WHERE id=?)
        AND e.deleted_at IS NULL ${hosted?'AND e.household_id=?':''}
    ) SELECT id FROM tree WHERE kind='file'`;
  const args=share.album_id?[share.album_id,...(hosted?[actor.household_id]:[])]:[share.entry_id,share.owner,share.owner,share.entry_id,...(hosted?[actor.household_id]:[])];
  const rows=await db.all(`WITH scoped AS (${scope}), files AS (
    SELECT e.id,e.name,e.size,e.mime,CASE WHEN e.mime LIKE 'image/%' OR e.mime LIKE 'video/%' THEN '0:' ELSE '1:' END || e.id AS sort_key
    FROM scoped JOIN entries e ON e.id=scoped.id
  ) SELECT files.*${cursor?'':',COUNT(*) OVER() AS remaining'} FROM files WHERE sort_key>? ORDER BY sort_key LIMIT ?`,[...args,cursor,limit+1]);
  const items=rows.slice(0,limit);
  return {files:items.map(({id,name,size,mime})=>({id,name,size,mime})),total:cursor?undefined:(rows[0]?.remaining||0),nextCursor:rows.length>limit?items[items.length-1].sort_key:null};
}
