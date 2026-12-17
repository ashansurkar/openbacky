import {guestObjectMarker} from './guest-object';
import { randomBytes, randomUUID } from 'node:crypto';
import { createVault, shareAddressContext, validateStoredVault } from './credential-vault.ts';
import { discoverCredentials, createRemoteStore, normalizePrefix, bucketName, providerError } from './connector-provider.ts';

const fail=(status,message)=>Object.assign(new Error(message),{status});
export function migrateStorage(db) {
  const version=db.prepare('PRAGMA user_version').get().user_version;
  if(version>=2)return;
  db.exec(`BEGIN IMMEDIATE;
    CREATE TABLE connectors(
      id TEXT PRIMARY KEY, owner TEXT NOT NULL REFERENCES users(id), name TEXT NOT NULL,
      provider TEXT NOT NULL CHECK(provider IN ('b2','aws','s3')), bucket TEXT NOT NULL,
      prefix TEXT NOT NULL, region TEXT NOT NULL, endpoint TEXT, credentials TEXT NOT NULL,
      created INTEGER NOT NULL, checked INTEGER NOT NULL, last_error TEXT
    );
    ALTER TABLE entries ADD COLUMN connector_id TEXT REFERENCES connectors(id) ON DELETE RESTRICT;
    ALTER TABLE entries ADD COLUMN object_key TEXT;
    ALTER TABLE entries ADD COLUMN version_id TEXT;
    DROP INDEX sibling_names;
    CREATE UNIQUE INDEX sibling_names ON entries(owner,IFNULL(connector_id,''),IFNULL(parent,''),name);
    CREATE TABLE pending_objects(
      id TEXT PRIMARY KEY, connector_id TEXT NOT NULL REFERENCES connectors(id) ON DELETE RESTRICT,
      object_key TEXT NOT NULL, version_id TEXT, created INTEGER NOT NULL
    );
    PRAGMA user_version=2;
    COMMIT;`);
}

export function createStorage(db,dataDirectory) {
  migrateStorage(db);
  const vault=validateStoredVault(db,dataDirectory)??createVault(dataDirectory,false);
  const drafts=new Map(), activeJobs=new Set(), leases=new Map();
  let cleaning=false, closing=false, cleanupRun=Promise.resolve(), connectionOperations=0;
  function row(id,owner) {
    const result=db.prepare('SELECT * FROM connectors WHERE id=?').get(id);
    if(!result)throw fail(404,'Storage connection not found.');
    if(owner){const user=db.prepare('SELECT role,disabled FROM users WHERE id=?').get(owner);if(!user||user.disabled||(user.role!=='ADMIN'&&!db.prepare('SELECT 1 FROM connector_access WHERE connector_id=? AND user_id=?').get(id,owner)))throw fail(403,'This storage location is not assigned to your account.');}
    return result;
  }
  function remote(id,owner) {
    const value=row(id,owner);
    return createRemoteStore(vault.open(value.credentials,value.owner+':'+value.id),value.bucket,value.prefix);
  }
  function acquire(id) {if(id)leases.set(id,(leases.get(id)||0)+1);return()=>{if(id)leases.set(id,(leases.get(id)||1)-1);};}
  function recordFailure(id,err) {
    const safe=providerError(err);
    db.prepare('UPDATE connectors SET last_error=? WHERE id=?').run(safe.message,id);
    return safe;
  }
  function cleanup(force=false) {
    if(cleaning||closing)return cleanupRun;if(force)db.prepare('UPDATE pending_objects SET attempts=0,next_attempt=0,error=NULL').run();cleaning=true;
    cleanupRun=(async()=>{try {
      for(const job of db.prepare('SELECT * FROM pending_objects WHERE attempts<10 AND next_attempt<=? ORDER BY created LIMIT 50').all(Date.now())) {
        if(activeJobs.has(job.id))continue;
        const release=acquire(job.connector_id);let store;
        try {store=remote(job.connector_id);await store.remove(job.object_key,job.version_id);db.prepare('DELETE FROM pending_objects WHERE id=?').run(job.id);}
        catch(err){const safe=recordFailure(job.connector_id,err);db.prepare('UPDATE pending_objects SET attempts=attempts+1,next_attempt=?,error=? WHERE id=?').run(Date.now()+Math.min(3600000,30000*2**job.attempts),safe.message,job.id);}
        finally{store?.close();release();}
      }
    }finally{cleaning=false;}})();
    return cleanupRun;
  }
  function getDraft(token,owner) {
    const draft=drafts.get(token);
    if(!draft||draft.owner!==owner||draft.expires<Date.now())throw fail(400,'Credential check expired. Enter your credentials again.');
    if(draft.inUse)throw fail(409,'This connection is already being saved.');
    return {...draft,...vault.open(draft.payload,owner+':draft:'+token)};
  }
  const service={
    shareVault:{seal:(token,id)=>vault.seal(token,shareAddressContext(id)),open:(cipher,id)=>vault.open(cipher,shareAddressContext(id))},
    acquire,
    objectKey(connector,id){return row(connector).prefix+id;},
    async multipart(connector,operation,...args){const release=acquire(connector);let store;try{store=remote(connector);return await store[operation](...args);}catch(e){throw recordFailure(connector,e);}finally{store?.close();release();}},
    assertConnector(id,owner){if(!id)return null;row(id,owner);return id;},
    list(owner,manage=false,actorId=owner,ids=null) {
      const actor=db.prepare('SELECT role FROM users WHERE id=?').get(actorId);
      const admin=actor?.role==='ADMIN';
      const records=db.prepare(`SELECT id,name,provider,bucket,prefix,region,endpoint,created,checked,last_error FROM connectors WHERE ${admin?'1=1':'EXISTS(SELECT 1 FROM connector_access WHERE connector_id=connectors.id AND user_id=?)'} ${ids?'AND id IN (SELECT value FROM json_each(?))':''} ORDER BY created,id`).all(...(admin?[]:[owner]),...(ids?[JSON.stringify(ids)]:[]));
      const allOwners=manage&&admin;
      const usage=db.prepare(`SELECT COUNT(*) AS entries,COUNT(*) FILTER (WHERE kind='file') AS files,
        COALESCE(SUM(size) FILTER (WHERE kind='file'),0) AS used,
        COALESCE(SUM(size) FILTER (WHERE kind='file' AND owner=?),0) AS spaceUsed
        FROM entries WHERE connector_id=?${allOwners?'':' AND owner=?'}`);
      return records.map(c=>{
        const stats=allOwners?usage.get(owner,c.id):usage.get(owner,c.id,owner);
        return {...(admin?c:{id:c.id,name:c.name,provider:c.provider}),...stats,pending:admin?db.prepare('SELECT COUNT(*) AS n FROM pending_objects WHERE connector_id=?').get(c.id).n:0};
      });
    },
    async verify(owner,data) {
      for(const [key,draft] of drafts)if(draft.expires<Date.now())drafts.delete(key);
      if(connectionOperations>=2)throw fail(429,'Another connection check is running. Try again shortly.');
      if(drafts.size>=20)throw fail(429,'Too many pending connections. Wait a few minutes before trying again.');
      connectionOperations++;
      try {
        const result=await discoverCredentials(data);
        const token=randomBytes(24).toString('base64url'), expires=Date.now()+600000;
        drafts.set(token,{owner,expires,payload:vault.seal(result,owner+':draft:'+token)});
        return {verificationToken:token,expires,buckets:result.buckets,manualAllowed:result.manualAllowed,suggestedPrefix:result.suggestedPrefix,notice:result.notice};
      } catch(err){throw providerError(err);} finally{connectionOperations--;}
    },
    async save(owner,data,existingId=null) {
      if(connectionOperations>=2)throw fail(429,'Another connection check is running. Try again shortly.');
      const draft=getDraft(data.verificationToken,owner), config=draft.config;
      const existing=existingId?row(existingId,owner):null;
      const id=existingId||randomUUID(), bucket=bucketName(existing?.bucket||data.bucket);
      const name=existing?.name||String(data.name||'').trim();
      if(!name||name.length>80)throw fail(400,'Give this connection a name of up to 80 characters.');
      if(!draft.manualAllowed&&!draft.buckets.some(item=>item.name===bucket))throw fail(400,'This key does not allow access to the selected bucket.');
      if(existing && (existing.provider!==config.provider||existing.region!==config.region||(existing.endpoint||null)!==(config.endpoint||null)))throw fail(400,'Replacement credentials must use the same provider, region, and endpoint.');
      const prefix=existing?.prefix||(normalizePrefix(data.prefix)+id+'/');
      if(config.allowedPrefix&&!prefix.startsWith(config.allowedPrefix))throw fail(400,'The folder prefix is outside the Backblaze key’s allowed prefix.');
      if(existing&&(leases.get(id)||0)>0)throw fail(409,'Finish active transfers before updating this connection.');
      const heldDraft=drafts.get(data.verificationToken);heldDraft.inUse=true;
      connectionOperations++;
      const release=acquire(existingId);let store;
      try {
        store=createRemoteStore(config,bucket,prefix);
        await store.probe();
        const sealed=vault.seal(config,(existing?.owner||owner)+':'+id);
        if(existing)db.prepare('UPDATE connectors SET credentials=?,checked=?,last_error=NULL WHERE id=?').run(sealed,Date.now(),id);
        else db.prepare('INSERT INTO connectors(id,owner,name,provider,bucket,prefix,region,endpoint,credentials,created,checked,last_error) VALUES(?,?,?,?,?,?,?,?,?,?,?,NULL)').run(id,owner,name,config.provider,bucket,prefix,config.region,config.endpoint||null,sealed,Date.now(),Date.now());
        drafts.delete(data.verificationToken);
        return {id};
      }catch(err){throw providerError(err);}finally{store?.close();release();connectionOperations--;heldDraft.inUse=false;}
    },
    async check(owner,id) {
      row(id,owner);const release=acquire(id),store=remote(id,owner);
      try{await store.probe();db.prepare('UPDATE connectors SET checked=?,last_error=NULL WHERE id=?').run(Date.now(),id);return {ok:true};}
      catch(err){throw recordFailure(id,err);}finally{store.close();release();}
    },
    disconnect(owner,id) {
      row(id,owner);
      if((leases.get(id)||0)>0 || db.prepare('SELECT id FROM entries WHERE connector_id=? LIMIT 1').get(id) || (db.prepare("SELECT name FROM sqlite_master WHERE name='upload_sessions'").get()&&db.prepare("SELECT id FROM upload_sessions WHERE connector_id=? AND status!='complete' LIMIT 1").get(id)) || db.prepare('SELECT id FROM pending_objects WHERE connector_id=? LIMIT 1').get(id))throw fail(409,'This connection still has files, folders, active transfers, or pending cleanup. Download what you need, delete its entries, and finish cleanup before disconnecting.');
      db.prepare('DELETE FROM connectors WHERE id=?').run(id);
    },
    async put(entry,path,signal,guest=false) {
      const value=row(entry.connector_id);
      if(db.prepare('SELECT id FROM pending_objects WHERE id=?').get(entry.id)) {
        await cleanup();
        if(db.prepare('SELECT id FROM pending_objects WHERE id=?').get(entry.id))throw fail(503,'Cleanup of the earlier upload is pending. Retry cleanup in Connectors, then retry this file.');
      }
      const objectKey=value.prefix+(guest?'guest-'+randomUUID():entry.id);
      const marker=guest?guestObjectMarker(entry.id,objectKey):null;
      db.prepare('INSERT INTO pending_objects(id,connector_id,object_key,version_id,created) VALUES(?,?,?,?,?)').run(entry.id,entry.connector_id,objectKey,null,Date.now());
      activeJobs.add(entry.id);
      const store=remote(entry.connector_id);
      try {
        const version=await store.put(path,objectKey,entry.size,entry.mime,signal,marker);
        db.prepare('UPDATE pending_objects SET version_id=? WHERE id=?').run(version,entry.id);
        return {objectKey,version};
      }catch(err){throw recordFailure(entry.connector_id,err);}finally{store.close();}
    },
    complete(id){db.prepare('DELETE FROM pending_objects WHERE id=?').run(id);activeJobs.delete(id);},
    abandon(id){activeJobs.delete(id);void cleanup();},
    async get(entry,range,signal?:AbortSignal) {
      const release=acquire(entry.connector_id),store=remote(entry.connector_id);
      try {
        const result=await store.get(entry.object_key,entry.version_id,range,signal);
        let closed=false;const close=()=>{if(closed)return;closed=true;store.close();release();};
        result.Body.once('close',close);result.Body.once('error',close);result.Body.once('end',close);
        return result;
      }catch(err){store.close();release();throw recordFailure(entry.connector_id,err);}
    },
    async playback(entry,expires=300) {
      const store=remote(entry.connector_id);
      try{return await store.playback(entry.object_key,entry.version_id,entry.mime,expires);}finally{store.close();}
    },
    queueDelete(entry){
      db.prepare('INSERT INTO pending_objects(id,connector_id,object_key,version_id,created) VALUES(?,?,?,?,?)').run(entry.id,entry.connector_id,entry.object_key,entry.version_id,Date.now());
    },
    cleanup,
    async close(){closing=true;clearInterval(timer);drafts.clear();await cleanupRun;}
  };
  const timer=setInterval(()=>void cleanup(),60000);timer.unref();
  return service;
}
