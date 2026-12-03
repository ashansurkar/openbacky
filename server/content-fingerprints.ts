import {createHash} from 'node:crypto';
import {contentFingerprint,FINGERPRINT_ALGORITHM,FINGERPRINT_CHUNK,FINGERPRINT_MAX_CHUNKS,type ContentFingerprint} from '../src/lib/content-fingerprint';
export const fingerprintSchema=`
CREATE TABLE entry_content_fingerprints(entry_id TEXT PRIMARY KEY REFERENCES entries(id) ON DELETE CASCADE,algorithm TEXT NOT NULL,size INTEGER NOT NULL,connector_id TEXT,object_key TEXT,version_id TEXT,storage_revision TEXT,digests TEXT NOT NULL);
CREATE TRIGGER invalidate_content_fingerprint AFTER UPDATE OF size,connector_id,object_key,version_id ON entries
WHEN OLD.size IS NOT NEW.size OR OLD.connector_id IS NOT NEW.connector_id OR OLD.object_key IS NOT NEW.object_key OR OLD.version_id IS NOT NEW.version_id
BEGIN DELETE FROM entry_content_fingerprints WHERE entry_id=NEW.id; END;`;
export const verifiedPartsSchema=(uploads:'upload_sessions'|'uploads')=>`CREATE TABLE verified_upload_parts(upload_id TEXT NOT NULL REFERENCES ${uploads}(id) ON DELETE CASCADE,offset INTEGER NOT NULL,size INTEGER NOT NULL,digest TEXT NOT NULL,PRIMARY KEY(upload_id,offset));`;
export const fingerprintIndexSchema=`ALTER TABLE entry_content_fingerprints ADD COLUMN fingerprint TEXT;
CREATE INDEX entry_fingerprint_lookup ON entry_content_fingerprints(fingerprint,size) WHERE fingerprint IS NOT NULL;
CREATE INDEX entry_fingerprint_prefix ON entry_content_fingerprints(size,substr(digests,3,64));`;
/** Canonical manifest identity, not a whole-file SHA256. Covers algorithm, byte size and ordered chunk hashes. */
export const fingerprintIdentity=(value:ContentFingerprint)=>createHash('sha256').update(`${value.algorithm}\n${value.size}\n${value.digests.join('\n')}`).digest('hex');
export const fingerprintInsert='INSERT OR REPLACE INTO entry_content_fingerprints(entry_id,algorithm,size,connector_id,object_key,version_id,storage_revision,digests,fingerprint) SELECT id,?,size,connector_id,object_key,version_id,?,?,? FROM entries WHERE id=? AND size=? AND connector_id IS ? AND object_key IS ? AND version_id IS ? AND deleted_at IS NULL';
export const fingerprintArgs=(entry:any,fingerprint:ContentFingerprint,revision:string|null=null)=>[FINGERPRINT_ALGORITHM,revision,JSON.stringify(fingerprint.digests),fingerprintIdentity(fingerprint),entry.id,entry.size,entry.connector_id??null,entry.object_key??null,entry.version_id??null];
export function objectFingerprintRevision(object:any){
  const version=object?.version||object?.VersionId||null,etag=object?.etag||object?.ETag||object?.httpEtag||null;
  // Unversioned S3 objects may have the literal version ID "null". A weak tag cannot identify exact bytes.
  if((!version||version==='null')&&(!etag||/^W\//i.test(etag)))return null;
  return JSON.stringify([version,etag]);
}
export const localFingerprintRevision=(stat:any)=>JSON.stringify([stat.ino,stat.size,stat.mtimeMs,stat.ctimeMs]);
const fail=(status:number,message:string)=>Object.assign(new Error(message),{status});
type DB={get:(sql:string,args?:any[])=>Promise<any>;run:(sql:string,args?:any[])=>Promise<any>};
/** Streams one chunk at a time, including embedded metadata; rejects truncated or growing objects. */
export async function fingerprintBytes(size:number,source:AsyncIterable<Uint8Array>):Promise<ContentFingerprint>{
  if(!Number.isSafeInteger(size)||size<0||Math.ceil(size/FINGERPRINT_CHUNK)>FINGERPRINT_MAX_CHUNKS)throw fail(413,'This file is too large to fingerprint.');
  const digests:string[]=[];let received=0,used=0,buffer=new Uint8Array(Math.min(size,FINGERPRINT_CHUNK));
  for await(const bytes of source){
    if(received+bytes.byteLength>size)throw fail(409,'The file changed during fingerprinting.');
    let offset=0;
    while(offset<bytes.byteLength){
      const length=Math.min(buffer.length-used,bytes.byteLength-offset);buffer.set(bytes.subarray(offset,offset+length),used);offset+=length;used+=length;received+=length;
      if(used===buffer.length){digests.push([...new Uint8Array(await crypto.subtle.digest('SHA-256',buffer))].map(value=>value.toString(16).padStart(2,'0')).join(''));used=0;buffer=new Uint8Array(Math.min(FINGERPRINT_CHUNK,size-received));}
    }
  }
  if(received!==size)throw fail(409,'The file changed during fingerprinting.');
  return contentFingerprint(size,digests)!;
}
/** Caller enforces own-account download permission and current storage availability. */
export async function entryFingerprint(db:DB,entry:any,open:()=>Promise<AsyncIterable<Uint8Array>>,revision:string|null=null,currentRevision?:()=>Promise<string|null>,cachedOnly=false){
  if(!Number.isSafeInteger(entry.size)||entry.size<0||Math.ceil(entry.size/FINGERPRINT_CHUNK)>FINGERPRINT_MAX_CHUNKS)throw fail(413,'This file is too large to fingerprint.');
  const cached=await db.get('SELECT f.* FROM entry_content_fingerprints f JOIN entries e ON e.id=f.entry_id AND e.deleted_at IS NULL AND e.size=f.size AND e.connector_id IS f.connector_id AND e.object_key IS f.object_key AND e.version_id IS f.version_id WHERE f.entry_id=? AND f.size=? AND f.connector_id IS ? AND f.object_key IS ? AND f.version_id IS ?',[entry.id,entry.size,entry.connector_id??null,entry.object_key??null,entry.version_id??null]);
  if(revision&&cached?.storage_revision===revision&&cached.algorithm===FINGERPRINT_ALGORITHM){try{const value=contentFingerprint(entry.size,JSON.parse(cached.digests));if(value)return value;}catch{/* Rebuild a damaged cache from stored bytes. */}}
  if(cachedOnly)throw fail(409,'A verified fingerprint is unavailable for this file version.');
  const value=await fingerprintBytes(entry.size,await open());
  if(currentRevision&&await currentRevision()!==revision)throw fail(409,'The stored file changed during fingerprinting.');
  const current=await db.get('SELECT id FROM entries WHERE id=? AND owner=? AND size=? AND connector_id IS ? AND object_key IS ? AND version_id IS ? AND deleted_at IS NULL',[entry.id,entry.owner,entry.size,entry.connector_id??null,entry.object_key??null,entry.version_id??null]);
  if(!current)throw fail(409,'The file changed during fingerprinting.');
  const stored=await db.run(fingerprintInsert,fingerprintArgs(entry,value,revision));
  if(Number(stored?.changes??stored?.meta?.changes??0)!==1)throw fail(409,'The file changed during fingerprinting.');
  return value;
}
