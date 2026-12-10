import {fcmConfig,safeFcmFailure,sendFcm} from './fcm.ts';
const encoder=new TextEncoder();
const b64=(bytes:Uint8Array)=>btoa(String.fromCharCode(...bytes)).replaceAll('+','-').replaceAll('/','_').replaceAll('=','');
const un64=(value:string)=>Uint8Array.from(atob(value.replaceAll('-','+').replaceAll('_','/')),c=>c.charCodeAt(0));
export const sqliteDevicePushSchema=`
CREATE TABLE device_push_registrations(device_session_id TEXT PRIMARY KEY REFERENCES device_sessions(id) ON DELETE CASCADE,owner TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,provider TEXT NOT NULL CHECK(provider='fcm'),token_hash TEXT NOT NULL UNIQUE,token_cipher TEXT NOT NULL,created INTEGER NOT NULL);
CREATE INDEX device_push_registrations_owner ON device_push_registrations(owner);
CREATE TRIGGER device_push_bound BEFORE INSERT ON device_push_registrations WHEN NOT EXISTS(SELECT 1 FROM device_sessions d JOIN users u ON u.id=d.owner AND u.disabled=0 WHERE d.id=NEW.device_session_id AND d.owner=NEW.owner AND d.revoked_at IS NULL) BEGIN SELECT RAISE(ABORT,'Device session is unavailable'); END;
CREATE TABLE device_push_jobs(notification_id INTEGER NOT NULL REFERENCES notifications(id) ON DELETE CASCADE,device_session_id TEXT NOT NULL REFERENCES device_push_registrations(device_session_id) ON DELETE CASCADE,attempts INTEGER NOT NULL DEFAULT 0,next_attempt INTEGER NOT NULL DEFAULT 0,lease_until INTEGER NOT NULL DEFAULT 0,created INTEGER NOT NULL,PRIMARY KEY(notification_id,device_session_id));
CREATE INDEX device_push_due ON device_push_jobs(next_attempt,lease_until);
CREATE TRIGGER notification_device_push AFTER INSERT ON notifications BEGIN INSERT INTO device_push_jobs(notification_id,device_session_id,created) SELECT NEW.id,r.device_session_id,NEW.created FROM device_push_registrations r JOIN device_sessions d ON d.id=r.device_session_id AND d.revoked_at IS NULL AND d.owner=NEW.recipient WHERE r.owner=NEW.recipient; END;
CREATE TRIGGER device_push_owner_changed AFTER UPDATE OF owner ON device_push_registrations WHEN OLD.owner!=NEW.owner BEGIN DELETE FROM device_push_jobs WHERE device_session_id=NEW.device_session_id; END;
`;
export function devicePushEncryptionKey(env:Record<string,any>){
  const key=String(env.PUSH_ENCRYPTION_KEY||env.FCM_TOKEN_ENCRYPTION_KEY||'');
  return /^[a-f0-9]{64}$/i.test(key)?key:null;
}
async function vault(key:string){return crypto.subtle.importKey('raw',Uint8Array.from(key.match(/../g)!,value=>parseInt(value,16)),'AES-GCM',false,['encrypt','decrypt']);}
export async function encryptDevicePushToken(env:Record<string,any>,token:string,sessionId:string){
  const key=devicePushEncryptionKey(env);if(!key)return null;
  const iv=crypto.getRandomValues(new Uint8Array(12)),cipher=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:encoder.encode(sessionId)},await vault(key),encoder.encode(token));
  return b64(iv)+'.'+b64(new Uint8Array(cipher));
}
export async function decryptDevicePushToken(env:Record<string,any>,cipher:string,sessionId:string){
  const key=devicePushEncryptionKey(env);if(!key)throw Error('Delivery failed');
  const [iv,data]=cipher.split('.');return new TextDecoder().decode(await crypto.subtle.decrypt({name:'AES-GCM',iv:un64(iv),additionalData:encoder.encode(sessionId)},await vault(key),un64(data)));
}
type Catalog={all:(sql:string,args?:any[])=>Promise<any[]>;get:(sql:string,args?:any[])=>Promise<any>;run:(sql:string,args?:any[])=>Promise<any>;};
export async function deliverDevicePush(db:Catalog,env:Record<string,any>,send:typeof fetch=fetch){
  if(!devicePushEncryptionKey(env)||!fcmConfig(env)){
    if(await db.get('SELECT 1 FROM device_push_jobs LIMIT 1'))console.warn(JSON.stringify({event:'native_push_delivery_unavailable',stage:'configuration',code:!devicePushEncryptionKey(env)?'ENCRYPTION_NOT_CONFIGURED':'FCM_NOT_CONFIGURED'}));
    return;
  }
  const stamp=Date.now();
  await db.run('DELETE FROM device_push_jobs WHERE (created<? AND delivered=0) OR (created<? AND delivered=1) OR device_session_id IN (SELECT r.device_session_id FROM device_push_registrations r JOIN device_sessions d ON d.id=r.device_session_id WHERE d.revoked_at IS NOT NULL OR r.owner IN (SELECT id FROM users WHERE disabled!=0))',[stamp-86400000,stamp-604800000]);
  const jobs=await db.all('SELECT j.*,r.owner,r.token_cipher,CASE WHEN n.kind=\'private-share\' AND n.target_kind=\'recipient-share\' AND EXISTS(SELECT 1 FROM recipient_shares rs WHERE rs.id=n.target_id AND rs.album_id IS NOT NULL) THEN \'album-shared\' ELSE n.kind END kind,n.target_kind,n.item_count,n.photo_count,n.video_count,n.read_at FROM device_push_jobs j JOIN notifications n ON n.id=j.notification_id JOIN device_push_registrations r ON r.device_session_id=j.device_session_id JOIN device_sessions d ON d.id=r.device_session_id AND d.revoked_at IS NULL AND d.owner=r.owner JOIN users u ON u.id=r.owner AND u.disabled=0 WHERE j.delivered=0 AND j.attempts<5 AND j.next_attempt<=? AND j.lease_until<? ORDER BY j.created LIMIT 10',[stamp,stamp]);
  for(const job of jobs){
    const claimed=await db.get('UPDATE device_push_jobs SET lease_until=?,attempts=attempts+1 WHERE notification_id=? AND device_session_id=? AND lease_until<? RETURNING attempts',[stamp+120000,job.notification_id,job.device_session_id,stamp]);
    if(!claimed)continue;
    let stage='registration-check';
    try{
      const current=await db.get('SELECT 1 FROM device_push_registrations r JOIN device_sessions d ON d.id=r.device_session_id AND d.revoked_at IS NULL AND d.owner=r.owner JOIN users u ON u.id=r.owner AND u.disabled=0 WHERE r.device_session_id=? AND r.owner=?',[job.device_session_id,job.owner]);
      if(!current)continue;
      if(job.read_at!==null){await db.run('DELETE FROM device_push_jobs WHERE notification_id=? AND device_session_id=? AND EXISTS(SELECT 1 FROM notifications WHERE id=? AND read_at IS NOT NULL)',[job.notification_id,job.device_session_id,job.notification_id]);continue;}
      stage='decrypt';
      const token=await decryptDevicePushToken(env,job.token_cipher,job.device_session_id);
      stage='fcm-send';
      const summary=job.kind?{kind:job.kind,count:job.item_count,target:job.target_kind==='album'?'album':['folder','recipient-share'].includes(job.target_kind)?'folder':undefined,media:job.photo_count===job.item_count?'photos':job.video_count===job.item_count?'videos':'items'}:undefined;
      const result=await sendFcm(env,token,send,summary);
      if(result.skipped)continue;
      stage='cleanup';
      if(result.invalid){
        await db.run('DELETE FROM device_push_registrations WHERE device_session_id=?',[job.device_session_id]);
        console.warn(JSON.stringify({event:'native_push_delivery_failed',notificationId:job.notification_id,attempt:claimed.attempts,...safeFcmFailure(result.failure),registrationRemoved:true,exhausted:false,nextAttempt:null}));
      }else if(job.kind==='contribution')await db.run('UPDATE device_push_jobs SET delivered=1,lease_until=0 WHERE notification_id=? AND device_session_id=?',[job.notification_id,job.device_session_id]);
      else await db.run('DELETE FROM device_push_jobs WHERE notification_id=? AND device_session_id=?',[job.notification_id,job.device_session_id]);
    }catch(error){
      const nextAttempt=Date.now()+Math.min(3600000,30000*2**claimed.attempts),exhausted=claimed.attempts>=5;
      await db.run('UPDATE device_push_jobs SET lease_until=0,next_attempt=? WHERE notification_id=? AND device_session_id=?',[nextAttempt,job.notification_id,job.device_session_id]);
      const failure=stage==='fcm-send'?safeFcmFailure(error):{stage,code:stage==='decrypt'?'DECRYPTION_FAILED':'DATABASE_ERROR'};
      console.warn(JSON.stringify({event:'native_push_delivery_failed',notificationId:job.notification_id,attempt:claimed.attempts,...failure,exhausted,nextAttempt:exhausted?null:nextAttempt}));
    }
  }
}
