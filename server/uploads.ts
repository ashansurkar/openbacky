import {guestObjectMarker,matchesGuestMarker} from './guest-object';
import {fingerprintFromParts} from '../src/lib/content-fingerprint';
import {fingerprintInsert,fingerprintArgs,objectFingerprintRevision,localFingerprintRevision} from './content-fingerprints';
import { createHash } from 'node:crypto';
import { mkdirSync,existsSync,openSync,closeSync,writeSync,fsyncSync,truncateSync,renameSync,unlinkSync,statSync } from 'node:fs';
import { join } from 'node:path';
import {withoutUploader} from './uploader.ts';
import {resolveMediaMime} from '../media-container/media-types';
import {albumCopyVisibility,queueAlbumCopy,wantsAlbumCopy} from './album-upload-copies';
import {notificationBatch} from './notification-groups.ts';
const fail=(status,message)=>Object.assign(Error(message),{status});
export function createUploads(db,data,{storage,media,maxFile,quota,reserved=()=>0,legacyBusy=()=>false,validateName,validateParent,connectorFor,authorizeRequest,scheduleBatch}){
  const limit=value=>typeof value==='function'?value():value;
  const directory=join(data,'uploads');mkdirSync(directory,{recursive:true,mode:0o700});
  const busy=new Set();const partSize=8*1024*1024;
  const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
  const path=id=>join(directory,id);
  const guestMarker=row=>row.guest_key?guestObjectMarker(row.id,row.object_key):null;
  const ownsObject=(row,object)=>!row.guest_key||matchesGuestMarker(object,guestMarker(row));
  let activeGuests=0;
  let cleaning=false;
  async function clean(){if(cleaning)return;cleaning=true;try{for(const row of db.prepare('SELECT * FROM upload_sessions WHERE expires<? AND cleanup_attempts<10 AND cleanup_next_attempt<=? ORDER BY expires LIMIT 100').all(Date.now(),Date.now())){
    if(busy.has(row.id))continue;busy.add(row.id);
    try{
      if(row.status!=='complete'){
        if(row.connector_id){
          if(row.multipart_id)await storage.multipart(row.connector_id,'abortMultipart',row.object_key,row.multipart_id);
          const object=row.object_key?await storage.multipart(row.connector_id,'head',row.object_key):null;
          if(object&&ownsObject(row,object)){
            if(row.guest_key)await storage.multipart(row.connector_id,'removeGuestObject',row.object_key,object);
            else storage.queueDelete({id:row.id,connector_id:row.connector_id,object_key:row.object_key,version_id:object.VersionId||null});
          }
        }
        else if(!db.prepare('SELECT id FROM entries WHERE id=?').get(row.id)){const final=join(data,'blobs',row.id);if(existsSync(final))unlinkSync(final);}
        if(existsSync(path(row.id)))unlinkSync(path(row.id));
      }
      db.prepare('DELETE FROM upload_sessions WHERE id=?').run(row.id);
    }catch{db.prepare("UPDATE upload_sessions SET cleanup_attempts=cleanup_attempts+1,cleanup_next_attempt=?,cleanup_error='Unfinished upload could not be removed' WHERE id=?").run(Date.now()+Math.min(3600000,30000*2**row.cleanup_attempts),row.id);}finally{busy.delete(row.id);}
  }}finally{cleaning=false;}}
  let cleanupRun=clean();const timer=setInterval(()=>{if(!cleaning)cleanupRun=clean();},60000);timer.unref();
  function safe(row,actorId?,includeParts=true){
    const parts=includeParts?db.prepare('SELECT offset,size,digest FROM upload_parts WHERE session_id=? ORDER BY offset').all(row.id):[];
    if(row.guest_key)return {id:row.id,name:row.guest_name,size:row.size,offset:row.offset,expires:row.expires,status:row.status,partSize,transport:'relay',parts};
    return {id:row.id,...albumCopyVisibility(row,actorId),albumId:row.album_id||null,albumShareId:row.album_share_id||null,folderShareId:row.folder_share_id||null,name:row.name,size:row.size,parent:row.parent,connectorId:row.connector_id,offset:row.offset,expires:row.expires,status:row.status,replacing:!!row.replaces_id,partSize,parts};}
  const safeEntry=entry=>{const {object_key,version_id,...safe}=withoutUploader(entry);return safe;};
  function completed(value,entry){
    return value.guest_key?{entry:{id:value.id,name:value.guest_name}}:{entry:safeEntry(entry),replaced:!!value.replaces_id};
  }
  function commit(value,version=null,revision=null,beforePublish=null){
    db.transaction(()=>{
      beforePublish?.();
      if(value.replaces_id){
        const old=db.prepare('SELECT * FROM entries WHERE id=? AND owner=? AND parent IS ? AND connector_id IS ? AND name=? AND modified=? AND deleted_at IS NULL').get(value.replaces_id,value.owner,value.parent,value.connector_id,value.name,value.replaces_modified);
        if(!old||legacyBusy(old.id))throw fail(409,'The original file changed. Cancel this upload and choose the replacement again.');
        if(old.connector_id)storage.queueDelete(old);
        else db.prepare('INSERT OR IGNORE INTO local_cleanup(id) VALUES(?)').run(old.id);
        db.prepare('DELETE FROM entries WHERE id=?').run(old.id);
      }
      const uploadedBy=value.guest_key?null:value.uploader_user_id||value.contributor||null;
      db.prepare("INSERT INTO entries(id,owner,parent,name,kind,size,mime,created,modified,connector_id,object_key,version_id,contributed_by,contribution_root,uploader_kind,uploader_user_id) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)").run(value.id,value.owner,value.parent,value.name,'file',value.size,value.mime,Date.now(),Date.now(),value.connector_id,value.object_key,version,value.contributor||null,value.contribution_root||null,value.guest_key?'guest':uploadedBy?'account':'unknown',uploadedBy);
      const fingerprint=fingerprintFromParts(value.size,db.prepare('SELECT offset,size,digest FROM verified_upload_parts WHERE upload_id=? ORDER BY offset').all(value.id));
      if(fingerprint)db.prepare(fingerprintInsert).run(...fingerprintArgs({...value,version_id:version},fingerprint,revision));
      if(value.album_id){const position=db.prepare('SELECT COALESCE(MAX(position),0)+1 value FROM album_items WHERE album_id=?').get(value.album_id)?.value||1;db.prepare('INSERT INTO album_items(album_id,entry_id,contributor,created,position,notification_batch) VALUES(?,?,?,?,?,?)').run(value.album_id,value.id,value.contributor,Date.now(),position,value.notification_batch);db.prepare('UPDATE albums SET updated=? WHERE id=?').run(Date.now(),value.album_id);}
      if(value.guest_key)db.prepare('INSERT INTO album_guest_files(entry_id,album_id,collection_id,guest_display_name) VALUES(?,?,?,?)').run(value.id,value.album_id,value.guest_collection_id,value.guest_display_name);
      for(const statement of queueAlbumCopy(value,Date.now()))db.prepare(statement.sql).run(...statement.args);
      db.prepare("UPDATE upload_sessions SET status='complete',version_id=? WHERE id=?").run(version,value.id);
    })();
    if(value.personal_copy_batch)scheduleBatch(value.personal_copy_batch);
    if(value.replaces_id)media.remove(value.replaces_id);
    const entry=db.prepare('SELECT * FROM entries WHERE id=?').get(value.id);
    media.enqueue(entry);return completed(value,entry);
  }
  function row(id,owner,guestKey=null){
    const value=db.prepare('SELECT * FROM upload_sessions WHERE id=? AND owner=? AND guest_key IS ?').get(id,owner,guestKey);
    if(!value||value.expires<=Date.now())throw fail(404,'Upload session expired. Start again.');
    return value;
  }
  return {async close(){clearInterval(timer);await cleanupRun;},
    async retryCleanup(){if(cleaning)await cleanupRun;db.prepare('UPDATE upload_sessions SET cleanup_attempts=0,cleanup_next_attempt=0,cleanup_error=NULL WHERE expires<?').run(Date.now());cleanupRun=clean();await cleanupRun;},
    list(owner,actorId=owner){return db.prepare("SELECT * FROM upload_sessions WHERE guest_key IS NULL AND (owner=? OR contributor=?) AND expires>? AND status!='complete' ORDER BY created LIMIT 100").all(owner,owner,Date.now()).map(row=>safe(row,actorId));},
    guestList(album,guest,displayName){return db.prepare("SELECT * FROM upload_sessions WHERE album_id=? AND guest_key=? AND guest_display_name IS ? AND expires>? AND status!='complete' ORDER BY created LIMIT 100").all(album,guest,displayName,Date.now()).map(item=>safe(item,null,false));},
    lookup(id){return db.prepare('SELECT * FROM upload_sessions WHERE id=?').get(id);},
    async create(owner,actor,input,actorId=actor,guest=null){
      if(typeof input.id!=='string'||!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(input.id))throw fail(400,'A valid upload ID is required.');
      if(input.overwrite!==undefined&&typeof input.overwrite!=='boolean')throw fail(400,'Choose whether to replace the existing file.');
      const sourceName=validateName(input.name);
      const existing=db.prepare('SELECT * FROM upload_sessions WHERE id=?').get(input.id);
      if(guest&&existing?.status==='complete'){
        if(existing.owner!==owner||existing.guest_key!==guest.key||existing.album_id!==input.albumId||existing.guest_name!==sourceName||existing.size!==input.size)throw fail(409,'Upload ID is already in use.');
        const receipt=row(input.id,owner,guest.key);
        if(!db.prepare('SELECT 1 FROM entries WHERE id=? AND owner=? AND deleted_at IS NULL').get(input.id,owner))throw fail(410,'The completed file has been deleted.');
        return safe(receipt);
      }
      const batch=notificationBatch(input.notificationBatchId),parent=validateParent(input.parent,owner),connectorId=connectorFor(parent,input.connectorId,owner,actor);
      const size=input.size;if(!Number.isSafeInteger(size)||size<0||size>limit(maxFile))throw fail(413,'File exceeds the upload limit.');
      const personalCopy=wantsAlbumCopy(input.alsoSaveToMyStorage,input.albumId,owner,actorId,input.overwrite);
      if(existing){
        const recordedActor=existing.uploader_user_id||existing.contributor;
        if(existing.owner!==owner||existing.guest_key!==(guest?.key??null)||(existing.guest_name||existing.name)!==sourceName||
          existing.size!==size||existing.parent!==parent||existing.connector_id!==connectorId||existing.album_id!==(input.albumId||null)||
          existing.album_share_id!==(input.albumShareId||null)||existing.folder_share_id!==(input.folderShareId||null)||
          existing.contributor!==(input.contributor||null)||existing.notification_batch!==batch||!!existing.personal_copy_batch!==personalCopy||
          (!guest&&recordedActor&&recordedActor!==actorId))throw fail(409,'Upload ID is already in use.');
        if(guest&&existing.expires<=Date.now())throw fail(410,'Upload reservation expired.');
        return safe(row(input.id,owner,guest?.key));
      }
      if(legacyBusy(input.id)||db.prepare('SELECT id FROM entries WHERE id=?').get(input.id)||db.prepare('SELECT id FROM pending_objects WHERE id=?').get(input.id))throw fail(409,'Upload ID is already in use.');
      if(guest&&(existsSync(path(input.id))||existsSync(join(data,'blobs',input.id))))throw fail(409,'Upload ID is already in use.');
      let name=sourceName;
      const nameReserved=db.prepare("SELECT 1 FROM upload_sessions WHERE owner=? AND parent IS ? AND connector_id IS ? AND name=? AND status!='complete' AND expires>?");
      const findEntry=db.prepare('SELECT * FROM entries WHERE owner=? AND parent IS ? AND connector_id IS ? AND name=? AND deleted_at IS NULL');
      let duplicate=findEntry.get(owner,parent,connectorId,name);
      let reservedName=nameReserved.get(owner,parent,connectorId,name,Date.now());
      if(guest&&(duplicate||reservedName)){
        const dot=name.lastIndexOf('.');
        name=Array.from(name.slice(0,dot)).slice(0,36).join('')+'-'+crypto.randomUUID()+name.slice(dot);
        duplicate=findEntry.get(owner,parent,connectorId,name);
        reservedName=nameReserved.get(owner,parent,connectorId,name,Date.now());
      }
      if(reservedName)throw fail(409,'This name is already in use. Rename the file or replace the existing file.');
      if(duplicate&&(!input.overwrite||duplicate.kind!=='file'))throw Object.assign(fail(409,'This name is already in use. Rename the file or replace the existing file.'),{details:{code:'FILE_EXISTS',canOverwrite:duplicate.kind==='file'}});
      if(duplicate&&(legacyBusy(duplicate.id)||db.prepare("SELECT 1 FROM upload_sessions WHERE replaces_id=? AND status!='complete' AND expires>?").get(duplicate.id,Date.now())))throw fail(409,'Another replacement is in progress. Finish or cancel it first.');
      // Leave 28 slots for signed-in uploads and room for a second album at a family gathering.
      const slots=db.prepare(`SELECT COUNT(*) total,COUNT(guest_key) guests,
        COUNT(*) FILTER (WHERE guest_key IS NOT NULL AND album_id=?) album,
        COUNT(*) FILTER (WHERE guest_key=? AND expires>?) browser
        FROM upload_sessions WHERE owner=? AND status!='complete'`).get(input.albumId??null,guest?.key??null,Date.now(),owner);
      if(slots.total>=100||guest&&(slots.guests>=72||slots.album>=48||slots.browser>=4))throw fail(429,'Finish or cancel existing uploads first.');
      // Every space draws on one managed allowance, so these totals cover the whole server.
      const used=db.prepare('SELECT COALESCE(SUM(CASE WHEN connector_id IS NULL THEN size ELSE 0 END),0)+COALESCE(SUM(edit_size),0) AS n FROM entries').get().n;
      const durableReserved=db.prepare("SELECT COALESCE(SUM(size),0) AS n FROM upload_sessions WHERE connector_id IS NULL AND status!='complete' AND expires>?").get(Date.now()).n;
      if(!connectorId&&used+durableReserved+reserved()+size>limit(quota))throw fail(413,'Storage quota exceeded.');
      if(guest){
        // Include finished originals on connectors even after their resumable sessions are cleaned.
        const committed=db.prepare('SELECT COALESCE(SUM(e.size),0) n FROM album_guest_files f JOIN entries e ON e.id=f.entry_id WHERE f.album_id=?').get(input.albumId).n;
        const pending=db.prepare("SELECT COALESCE(SUM(size),0) n FROM upload_sessions WHERE album_id=? AND guest_key IS NOT NULL AND status!='complete' AND expires>?").get(input.albumId,Date.now()).n;
        if(committed+pending+size>limit(quota))throw fail(413,'Storage quota exceeded.');
        if(db.prepare('SELECT COUNT(*) n FROM upload_sessions WHERE album_id=? AND guest_key IS NOT NULL AND created>?').get(input.albumId,Date.now()-60000).n>=900)throw fail(429,'Too many uploads. Try again shortly.');
      }
      db.transaction(()=>{
        db.prepare('INSERT INTO upload_sessions(id,owner,parent,connector_id,name,size,mime,created,expires,replaces_id,replaces_modified,album_id,contributor,folder_share_id,contribution_root,album_share_id,uploader_user_id,notification_batch,personal_copy_batch,guest_key,guest_name,guest_collection_id,guest_display_name) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)').run(input.id,owner,parent,connectorId,name,size,resolveMediaMime(name,input.mime),Date.now(),Math.min(Date.now()+7*86400000,guest?.closes??Infinity),duplicate?.id||null,duplicate?.modified??null,input.albumId||null,input.contributor||null,input.folderShareId||null,input.contributionRoot||null,input.albumShareId||null,actorId,batch,personalCopy?crypto.randomUUID():null,guest?.key??null,guest?sourceName:null,guest?.collectionId??null,guest?.displayName??null);
        if(connectorId){const key=storage.objectKey(connectorId,guest?'guest-'+crypto.randomUUID():input.id);db.prepare('UPDATE upload_sessions SET object_key=? WHERE id=?').run(key,input.id);}
      })();
      return safe(row(input.id,owner,guest?.key));
    },
    async handle(req,id,owner,action,actorId,guestAccess=null){
      const readSession=()=>row(id,owner,guestAccess?.key);
      let value=readSession();
      const checkGuest=()=>{
        const current=readSession();
        guestAccess.authorize(current);
        if(current.status==='complete')return;
        validateParent(current.parent,owner);
        if(connectorFor(current.parent,current.connector_id,owner,owner)!==current.connector_id)throw fail(409,'The upload folder changed. Start a new upload.');
        if(current.connector_id&&!guestMarker(current))throw fail(409,'Start a new upload for this storage connection.');
      };
      if(guestAccess)checkGuest();
      // Keep one of the eight active slots available for signed-in requests.
      if(busy.size>=8||(guestAccess&&activeGuests>=7)||busy.has(id))throw fail(guestAccess?503:409,'This upload is busy. Retry shortly.');
      busy.add(id);if(guestAccess)activeGuests++;
      try{
        if(!guestAccess)await authorizeRequest(req,value);
        if(req.method==='GET')return safe(value,actorId);
        if(req.method==='DELETE'){
          if(value.status==='complete')return {ok:true};
          db.prepare('UPDATE upload_sessions SET expires=0 WHERE id=?').run(id);return {ok:true};
        }
        if(action==='/complete'&&req.method==='POST'){
          if(value.status==='complete'){const entry=db.prepare('SELECT * FROM entries WHERE id=? AND owner=? AND deleted_at IS NULL').get(id,owner);if(!entry)throw fail(410,'The completed file has been deleted.');return completed(value,entry);}
          if(value.offset!==value.size)throw fail(409,'Upload is incomplete. Resume the remaining bytes.');
          validateParent(value.parent,owner);
          if(value.connector_id){
            let object=await storage.multipart(value.connector_id,'head',value.object_key);
            if(!object){
              if(value.size===0)await storage.multipart(value.connector_id,'putEmpty',value.object_key,value.mime,guestMarker(value));
              else {const parts=db.prepare('SELECT etag FROM upload_parts WHERE session_id=? ORDER BY offset').all(id).map((p,i)=>({ETag:p.etag,PartNumber:i+1}));await storage.multipart(value.connector_id,'finishMultipart',value.object_key,value.multipart_id,parts,!!value.guest_key);}
              object=await storage.multipart(value.connector_id,'head',value.object_key);
            }
            if(!object||object.ContentLength!==value.size||!ownsObject(value,object))throw fail(409,'The storage provider has not confirmed the complete file. Retry completion.');
            if(!guestAccess)await authorizeRequest(req,value);
            return commit(value,object.VersionId||null,objectFingerprintRevision(object),guestAccess?checkGuest:null);
          }
          const final=join(data,'blobs',id);
          if(!existsSync(path(id))&&!existsSync(final)&&value.size===0)closeSync(openSync(path(id),'wx',0o600));
          // Recover the rename/transaction boundary after a process interruption.
          if(existsSync(path(id)))renameSync(path(id),final);
          if(!existsSync(final)||statSync(final).size!==value.size)throw fail(409,'Upload data is missing. Start again.');
          return commit(value,null,localFingerprintRevision(statSync(final)),guestAccess?checkGuest:null);
        }
        if(req.method!=='PATCH'||action)throw fail(405,'Method not allowed.');
        if(value.status==='complete')throw fail(409,'Upload is already complete.');
        const offset=Number(req.headers['upload-offset']),length=Number(req.headers['content-length']),expected=req.headers['upload-checksum'];
        if(!Number.isSafeInteger(offset)||offset<0||!Number.isInteger(length)||length<1||length>partSize||offset+length>value.size||typeof expected!=='string'||!/^[a-f0-9]{64}$/.test(expected))throw fail(400,'Supply a valid offset, part length, and SHA-256 checksum.');
        if(guestAccess&&length!==partSize&&offset+length!==value.size)throw fail(400,'Use the declared part size except for the final part.');
        const chunks=[];let count=0;for await(const chunk of req){count+=chunk.length;if(count>length)throw fail(413,'Part exceeds its declared length.');chunks.push(chunk);}
        const bytes=Buffer.concat(chunks);if(count!==length||digest(bytes)!==expected)throw fail(422,'Part checksum did not match. Retry this part.');
        if(guestAccess)checkGuest();else await authorizeRequest(req,value);
        if(offset!==value.offset){const part=db.prepare('SELECT * FROM upload_parts WHERE session_id=? AND offset=?').get(id,offset);if(part?.digest===expected&&part.size===length)return safe(value);throw fail(409,'Upload offset changed. Refresh the session and resume.');}
        if(value.connector_id){
          if(length!==partSize&&offset+length!==value.size)throw fail(400,'Remote parts must use the declared part size except for the final part.');
          if(!value.multipart_id){const uploadId=await storage.multipart(value.connector_id,'beginMultipart',value.object_key,value.mime,guestMarker(value));db.prepare('UPDATE upload_sessions SET multipart_id=? WHERE id=?').run(uploadId,id);value=readSession();if(guestAccess)checkGuest();}
          const etag=await storage.multipart(value.connector_id,'uploadPart',value.object_key,value.multipart_id,Math.floor(offset/partSize)+1,bytes);
          if(guestAccess)checkGuest();else await authorizeRequest(req,value);
          db.transaction(()=>{db.prepare('INSERT INTO upload_parts VALUES(?,?,?,?,?)').run(id,offset,length,expected,etag);db.prepare('INSERT INTO verified_upload_parts VALUES(?,?,?,?)').run(id,offset,length,expected);db.prepare('UPDATE upload_sessions SET offset=? WHERE id=?').run(offset+length,id);})();return safe(readSession());
        }
        const fd=openSync(path(id),existsSync(path(id))?'r+':'wx',0o600);
        try{let written=0;while(written<bytes.length)written+=writeSync(fd,bytes,written,bytes.length-written,offset+written);truncateSync(path(id),offset+bytes.length);fsyncSync(fd);}finally{closeSync(fd);}
        db.transaction(()=>{db.prepare('INSERT INTO upload_parts VALUES(?,?,?,?,NULL)').run(id,offset,length,expected);db.prepare('INSERT INTO verified_upload_parts VALUES(?,?,?,?)').run(id,offset,length,expected);db.prepare('UPDATE upload_sessions SET offset=? WHERE id=?').run(offset+length,id);})();
        return safe(readSession());
      }finally{busy.delete(id);if(guestAccess)activeGuests--;}
    }
  };
}
