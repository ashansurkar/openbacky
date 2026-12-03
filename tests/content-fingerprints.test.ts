import {test,expect} from 'bun:test';
import {Database} from 'bun:sqlite';
import {fingerprintSchema,fingerprintIndexSchema,fingerprintIdentity,verifiedPartsSchema,entryFingerprint,fingerprintBytes,objectFingerprintRevision} from '../server/content-fingerprints';
import {contentFingerprint,fingerprintFromParts,FINGERPRINT_CHUNK} from '../src/lib/content-fingerprint';

test('a weak tag or null object version alone cannot authorize exact-byte reuse',()=>{
  expect(objectFingerprintRevision({VersionId:'null',ETag:'W/"weak"'})).toBeNull();
  expect(objectFingerprintRevision({version:'null'})).toBeNull();
  expect(objectFingerprintRevision({ETag:'"strong"'})).toBe(JSON.stringify([null,'"strong"']));
  expect(objectFingerprintRevision({version:'immutable-version'})).toBe(JSON.stringify(['immutable-version',null]));
});
const sha=(bytes:Uint8Array|string)=>new Bun.CryptoHasher('sha256').update(bytes).digest('hex');
async function* source(bytes:Uint8Array){for(let offset=0;offset<bytes.length;offset+=65371)yield bytes.subarray(offset,offset+65371);}
function fixture(){
  const db=new Database(':memory:');db.exec("PRAGMA foreign_keys=ON;CREATE TABLE entries(id TEXT PRIMARY KEY,owner TEXT,name TEXT,parent TEXT,modified INTEGER,size INTEGER,connector_id TEXT,object_key TEXT,version_id TEXT,deleted_at INTEGER);CREATE TABLE uploads(id TEXT PRIMARY KEY);"+fingerprintSchema+fingerprintIndexSchema+verifiedPartsSchema('uploads'));
  db.query("INSERT INTO entries VALUES('file','owner','photo.jpg',NULL,1,12,NULL,'immutable/file',NULL,NULL)").run();
  const store={get:async(sql:string,args:any[]=[])=>db.query(sql).get(...args),run:async(sql:string,args:any[]=[])=>db.query(sql).run(...args)};
  const entry=()=>db.query("SELECT * FROM entries WHERE id='file'").get() as any;
  return {db,store,entry};
}
test('fingerprints cover every byte in fixed chunks, regardless of stream boundaries',async()=>{
  const bytes=new Uint8Array(FINGERPRINT_CHUNK+17).map((_,i)=>i%251);
  const value=await fingerprintBytes(bytes.length,source(bytes));
  expect(value.digests).toEqual([sha(bytes.subarray(0,FINGERPRINT_CHUNK)),sha(bytes.subarray(FINGERPRINT_CHUNK))]);
  expect((await fingerprintBytes(0,source(new Uint8Array()))).digests).toEqual([]);
  await expect(fingerprintBytes(bytes.length+1,source(bytes))).rejects.toThrow('changed');
  await expect(fingerprintBytes(bytes.length-1,source(bytes))).rejects.toThrow('changed');
});
test('only contiguous canonical verified parts constitute an upload fingerprint',()=>{
  const digest=sha('photo');expect(fingerprintFromParts(5,[{offset:0,size:5,digest}])?.digests).toEqual([digest]);
  for(const parts of [[],[{offset:1,size:5,digest}],[{offset:0,size:4,digest}],[{offset:0,size:5,digest:'forged'}]])expect(fingerprintFromParts(5,parts)).toBeNull();
  expect(contentFingerprint(-1,[])).toBeNull();
});
test('durable fingerprints survive rename, folder moves and loss of upload history without reading bytes again',async()=>{
  const {db,store,entry}=fixture();let reads=0;const open=async()=>{reads++;return source(new TextEncoder().encode('x'.repeat(12)));};
  const initial=await entryFingerprint(store,entry(),open,'storage-version-1');
  db.exec("UPDATE entries SET name='renamed.jpg',parent='holiday',modified=2;DELETE FROM uploads;");
  expect(await entryFingerprint(store,entry(),open,'storage-version-1')).toEqual(initial);expect(reads).toBe(1);
  db.close();
});
test('same-size byte changes invalidate storage revision, while replacement and deletion invalidate the cache',async()=>{
  const {db,store,entry}=fixture();const open=(text:string)=>async()=>source(new TextEncoder().encode(text.repeat(12)));
  const first=await entryFingerprint(store,entry(),open('x'),'etag-1');
  const changed=await entryFingerprint(store,entry(),open('y'),'etag-2');expect(first.digests).not.toEqual(changed.digests);
  db.exec("UPDATE entries SET object_key='replacement';");expect(db.query('SELECT COUNT(*) n FROM entry_content_fingerprints').get()).toEqual({n:0});
  await entryFingerprint(store,entry(),open('y'),'etag-3');db.exec('DELETE FROM entries;');expect(db.query('SELECT COUNT(*) n FROM entry_content_fingerprints').get()).toEqual({n:0});db.close();
});
test('a file or provider revision changed during indexing cannot persist a fingerprint',async()=>{
  const {db,store,entry}=fixture();const bytes=new TextEncoder().encode('x'.repeat(12));
  await expect(entryFingerprint(store,entry(),async()=>source(bytes),'etag-1',async()=>'etag-2')).rejects.toThrow('changed');
  await expect(entryFingerprint(store,entry(),async()=>{db.exec("UPDATE entries SET object_key='replacement'");return source(bytes);},'etag-1')).rejects.toThrow('changed');
  expect(db.query('SELECT COUNT(*) n FROM entry_content_fingerprints').get()).toEqual({n:0});db.close();
});


test('managed B2 httpEtag reuses saved fingerprints and detects provider revision changes',async()=>{
  const {db,store,entry}=fixture();let reads=0;
  const object={size:12,httpEtag:'"b2-first-version"'};
  const open=async()=>{reads++;return source(new TextEncoder().encode('x'.repeat(12)));};
  await entryFingerprint(store,entry(),open,objectFingerprintRevision(object));
  await entryFingerprint(store,entry(),open,objectFingerprintRevision(object));
  expect(reads).toBe(1);
  object.httpEtag='"b2-next-version"';
  await entryFingerprint(store,entry(),open,objectFingerprintRevision(object));
  expect(reads).toBe(2);db.close();
});

test('compact identities bind the algorithm, exact byte size and ordered chunk hashes',()=>{
 const digest=sha('photo');const a={algorithm:'sha256-8m-v1' as const,chunkSize:8388608,size:5,digests:[digest]};
 expect(fingerprintIdentity(a)).toBe(sha('sha256-8m-v1\n5\n'+digest));expect(fingerprintIdentity({...a,size:6})).not.toBe(fingerprintIdentity(a));
 const {db}=fixture();const plan=db.query("EXPLAIN QUERY PLAN SELECT entry_id FROM entry_content_fingerprints WHERE fingerprint=? AND size=?").all('a'.repeat(64),5) as any[];
 expect(plan.some(row=>row.detail.includes('entry_fingerprint_lookup'))).toBe(true);db.close();
});
