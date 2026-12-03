import {test,expect} from 'bun:test';
import {Database} from 'bun:sqlite';
import {checkMatchingCopies,listMatchingCopies,matchingChecks,matchingCopy,MATCH_STORAGE_CHECKS} from '../server/device-matching';
import {fingerprintSchema,fingerprintIndexSchema,fingerprintIdentity,fingerprintInsert,fingerprintArgs} from '../server/content-fingerprints';
const sha=(s:string)=>new Bun.CryptoHasher('sha256').update(s).digest('hex');
function fixture(hosted:boolean){
 const db=new Database(':memory:');db.exec(`PRAGMA foreign_keys=ON;
 CREATE TABLE users(id TEXT PRIMARY KEY,role TEXT,disabled INTEGER,household_id TEXT);INSERT INTO users VALUES('owner','MEMBER',0,'home'),('other','MEMBER',0,'foreign');
 CREATE TABLE entries(id TEXT PRIMARY KEY,owner TEXT,kind TEXT,size INTEGER,mime TEXT,modified INTEGER,parent TEXT,connector_id TEXT,object_key TEXT,version_id TEXT,deleted_at INTEGER,household_id TEXT);
 CREATE TABLE connectors(id TEXT PRIMARY KEY,household_id TEXT);CREATE TABLE connector_access(connector_id TEXT,user_id TEXT);
 `+fingerprintSchema+fingerprintIndexSchema);
 const actor={id:'owner',...(hosted?{household_id:'home'}:{})};
 const store={all:async(sql:string,args:any[]=[])=>db.query(sql).all(...args),run:async(sql:string,args:any[]=[])=>db.query(sql).run(...args)};
 function seed(size=12,owner='owner',connector:string|null=null){
  const id=crypto.randomUUID(),digest=sha(String(size)),value={algorithm:'sha256-8m-v1' as const,chunkSize:8388608,size,digests:[digest]};
  db.query("INSERT INTO entries VALUES(?,?,'file',?,'image/jpeg',1,NULL,?,'key','version',NULL,?)").run(id,owner,size,connector,owner==='owner'?'home':'foreign');
  const entry=db.query('SELECT * FROM entries WHERE id=?').get(id) as any;
  db.query(fingerprintInsert).run(...fingerprintArgs(entry,value,'proof'));
  return {entry,item:{id:id,size,fingerprint:fingerprintIdentity(value),firstDigest:digest}};
 }
 return {db,actor,store,seed};
}
for(const hosted of [false,true]){
 test(`${hosted?'hosted':'self-hosted'} bulk matches are bounded, account-scoped and availability-checked`,async()=>{
  const f=fixture(hosted);try{
   const items=Array.from({length:25},(_,i)=>f.seed(12+i).item);let active=0,max=0,heads=0;
   const result=await checkMatchingCopies(f.store,f.actor,matchingChecks({items}),async()=>{heads++;active++;max=Math.max(max,active);await new Promise(r=>setTimeout(r,2));active--;return 'proof';},hosted);
   expect(result.results.filter(r=>r.entry).length).toBe(25);expect(heads).toBe(25);expect(max).toBeGreaterThan(1);expect(max).toBeLessThanOrEqual(MATCH_STORAGE_CHECKS);
   const foreign=f.seed(200,'other');heads=0;
   const denied=await checkMatchingCopies(f.store,f.actor,[foreign.item],async()=>{heads++;return 'proof';},hosted);expect(denied.results[0].entry).toBeNull();expect(heads).toBe(0);
   await checkMatchingCopies(f.store,f.actor,[items[0]],async()=>null,hosted).then(r=>expect(r.results[0].entry).toBeNull());
  }finally{f.db.close();}
 });
 test(`${hosted?'hosted':'self-hosted'} storage checks run before one batched recheck that confirms the actor once`,async()=>{
  const f=fixture(hosted);try{
   const items=Array.from({length:25},(_,i)=>f.seed(300+i).item);let heads=0,confirms=0,checkedBeforeConfirm=0;
   const result=await checkMatchingCopies(f.store,f.actor,matchingChecks({items}),async()=>{heads++;return 'proof';},hosted,async rows=>{confirms++;checkedBeforeConfirm=heads;expect(rows.length).toBe(25);});
   expect(result.results.filter(r=>r.entry).length).toBe(25);expect(confirms).toBe(1);expect(checkedBeforeConfirm).toBe(25);
   // A revoked or changed actor found by the single confirmation fails the whole request.
   await expect(checkMatchingCopies(f.store,f.actor,[items[0]],async()=>'proof',hosted,async()=>{throw Object.assign(new Error('Sign in again.'),{status:401});})).rejects.toThrow('Sign in again.');
   // Nothing is confirmed when no copy was proven.
   confirms=0;await checkMatchingCopies(f.store,f.actor,[items[0]],async()=>null,hosted,async()=>{confirms++;});expect(confirms).toBe(0);
  }finally{f.db.close();}
 });
 test(`${hosted?'hosted':'self-hosted'} stale proof, deletion and permissions changed during verification never return a copy`,async()=>{
  const f=fixture(hosted);try{
   const {entry,item}=f.seed();
   const stale=await checkMatchingCopies(f.store,f.actor,[item],async()=>'new-provider-revision',hosted);expect(stale.results[0].entry).toBeNull();
   const receipt={id:'receipt',size:12,entryId:entry.id,revision:(await matchingCopy(entry)).revision};
   expect((await checkMatchingCopies(f.store,f.actor,[receipt],async()=>'new-provider-revision',hosted)).results[0].entry).toBeNull();
   const disabled=await checkMatchingCopies(f.store,f.actor,[item],async()=>{f.db.exec("UPDATE users SET disabled=1 WHERE id='owner'");return 'proof';},hosted);expect(disabled.results[0].entry).toBeNull();f.db.exec("UPDATE users SET disabled=0 WHERE id='owner'");
   const deleted=await checkMatchingCopies(f.store,f.actor,[item],async()=>{f.db.query('UPDATE entries SET deleted_at=1 WHERE id=?').run(entry.id);return 'proof';},hosted);expect(deleted.results[0].entry).toBeNull();
  }finally{f.db.close();}
 });
 test(`${hosted?'hosted':'self-hosted'} metadata revision changes when connector access disappears`,async()=>{
  const f=fixture(hosted);try{
   const connector=crypto.randomUUID();f.db.query('INSERT INTO connectors VALUES(?,?)').run(connector,'home');f.db.query("INSERT INTO connector_access VALUES(?,'owner')").run(connector);
   f.seed(12,'owner',connector);const before=await listMatchingCopies(f.store,f.actor,new URL('https://example.test/api/device-sync/matches'),hosted);expect(before.entries.length).toBe(1);
   if(hosted)f.db.query("UPDATE connectors SET household_id='foreign' WHERE id=?").run(connector);else f.db.exec('DELETE FROM connector_access');
   const after=await listMatchingCopies(f.store,f.actor,new URL('https://example.test/api/device-sync/matches?knownRevision='+before.revision),hosted);expect(after.entries).toEqual([]);expect(after.revision).not.toBe(before.revision);expect(after).not.toHaveProperty('unchanged',true);
  }finally{f.db.close();}
 });
}

test('large catalog pages bypass repeated full snapshot probes',async()=>{
 const f=fixture(false);try{
  const insert=f.db.query("INSERT INTO entries VALUES(?, 'owner','file',12,'image/jpeg',1,NULL,NULL,'key','v',NULL,'home')");
  f.db.transaction(()=>{for(let i=0;i<10001;i++)insert.run('11111111-1111-4111-8111-'+String(i).padStart(12,'0'));})();
  let probes=0;const store={...f.store,all:async(sql:string,args:any[]=[])=>{if(sql.includes('LIMIT 10001'))probes++;return f.store.all(sql,args);}};
  const first=await listMatchingCopies(store,f.actor,new URL('https://example.test/api/device-sync/matches'));expect(first.revision).toBeNull();expect(first.entries.length).toBe(200);expect(probes).toBe(1);
  await listMatchingCopies(store,f.actor,new URL('https://example.test/api/device-sync/matches?cursor='+first.nextCursor+'&paged=1'));expect(probes).toBe(1);
 }finally{f.db.close();}
});
