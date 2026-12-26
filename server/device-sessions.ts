import {
  DEVICE_ENROLLMENT_TTL_MS,DEVICE_LABEL_MAX_CHARS,DEVICE_LAST_USED_WRITE_INTERVAL_MS,
  DEVICE_SCOPES,DEVICE_SECRET_BYTES,DEVICE_SESSION_CAP,
} from '../src/lib/native-sync-contract.ts';
import {encryptDevicePushToken} from './device-push.ts';
import {fcmConfig} from './fcm.ts';

export {DEVICE_SCOPES,DEVICE_SESSION_CAP,DEVICE_ENROLLMENT_TTL_MS,DEVICE_LAST_USED_WRITE_INTERVAL_MS};
const encoder=new TextEncoder();
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const messages={
  DEVICE_AUTH_REQUIRED:'Sign in from this device again.',
  DEVICE_AUTH_INVALID:'Sign in from this device again.',
  DEVICE_AUTH_REVOKED:'This device is no longer connected.',
  DEVICE_SCOPE_DENIED:'This device can back up files, not change account settings.',
  DEVICE_ENROLLMENT_INVALID:'That device connection code is not valid.',
  DEVICE_ENROLLMENT_USED:'That device connection code was already used.',
  DEVICE_ENROLLMENT_EXPIRED:'That device connection code expired.',
  DEVICE_ENROLLMENT_MISMATCH:'This device connection belongs to another account.',
  DEVICE_SESSION_LIMIT:'Too many connected devices. Remove one and try again.',
  DEVICE_ORIGIN_DENIED:'Origin is not allowed.',
  DEVICE_CLEARTEXT_DENIED:'Device backup requires HTTPS.',
  DEVICE_ACCOUNT_DISABLED:'This account is disabled.',
  PUSH_UNAVAILABLE:'Native collaboration push is not available.',
  PUSH_TOKEN_INVALID:'That notification token is not valid.',
} as const;
type DeviceCode=keyof typeof messages;
export function deviceFail(status:number,code:DeviceCode,message=messages[code]){return Object.assign(new Error(message),{status,code,details:{code}});}
export const sqliteDeviceSessionSchema=`
CREATE TABLE device_enrollments(id TEXT PRIMARY KEY,owner TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,token_hash TEXT NOT NULL UNIQUE,label TEXT,platform TEXT NOT NULL CHECK(platform='android'),app_version TEXT NOT NULL,expires INTEGER NOT NULL,used_at INTEGER,created INTEGER NOT NULL);
CREATE INDEX device_enrollments_owner ON device_enrollments(owner,expires);
CREATE TABLE device_sessions(id TEXT PRIMARY KEY,owner TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,secret_hash TEXT NOT NULL UNIQUE,label TEXT,platform TEXT NOT NULL CHECK(platform='android'),app_version TEXT,created INTEGER NOT NULL,last_used INTEGER,revoked_at INTEGER);
CREATE INDEX device_sessions_owner ON device_sessions(owner,revoked_at);
`;
export function randomSecret(){const bytes=new Uint8Array(DEVICE_SECRET_BYTES);crypto.getRandomValues(bytes);return btoa(String.fromCharCode(...bytes)).replaceAll('+','-').replaceAll('/','_').replaceAll('=','');}
export async function digestSecret(value:string){return [...new Uint8Array(await crypto.subtle.digest('SHA-256',encoder.encode(value)))].map(byte=>byte.toString(16).padStart(2,'0')).join('');}
export function parseBearer(value:unknown){if(typeof value!=='string')return null;const match=/^Bearer\s+(\S+)$/i.exec(value.trim());return match?.[1]||null;}
export function configuredOrigin(publicOrigin:string|undefined|null,fallback:string){return String(publicOrigin||'').replace(/\/$/,'')||fallback;}
export function assertDeviceOrigin(allowed:string,origin:unknown){
  if(typeof origin!=='string'||!origin)throw deviceFail(403,'DEVICE_ORIGIN_DENIED');
  let expected:URL,actual:URL;
  try{expected=new URL(allowed);actual=new URL(origin);}catch{throw deviceFail(403,'DEVICE_ORIGIN_DENIED');}
  if(expected.protocol==='https:'&&actual.protocol==='http:')throw deviceFail(403,'DEVICE_CLEARTEXT_DENIED');
  if(actual.origin!==expected.origin)throw deviceFail(403,'DEVICE_ORIGIN_DENIED');
}
export function nativePushCapability(kind:'self-hosted'|'hosted',fcmConfigured=false){
  if(kind==='self-hosted')return{available:false,provider:null,mode:'self-hosted-disabled' as const,reason:'Native collaboration push is hosted-only until an operator-owned credential or approved relay exists. Browser push and the Inbox still work.'};
  if(fcmConfigured)return{available:true,provider:'fcm' as const,mode:'hosted-fcm' as const,reason:null};
  return{available:false,provider:null,mode:'unavailable' as const,reason:'Native collaboration push is not configured.'};
}
export function deviceInput(data:Record<string,unknown>,requiredToken=false){
  if(data.platform!=='android')throw Object.assign(new Error('Choose an Android device.'),{status:400});
  if(typeof data.appVersion!=='string'||!data.appVersion.trim()||data.appVersion.length>40||/[\x00-\x1f\x7f]/.test(data.appVersion))throw Object.assign(new Error('Enter the app version.'),{status:400});
  if(requiredToken&&(typeof data.token!=='string'||!data.token.trim()||data.token.length>128))throw deviceFail(401,'DEVICE_ENROLLMENT_INVALID');
  let label:string|null=null;
  if(data.label!==undefined&&data.label!==null){
    if(typeof data.label!=='string'||data.label!==data.label.trim()||!data.label||data.label.length>DEVICE_LABEL_MAX_CHARS||/[\x00-\x1f\x7f]/.test(data.label))throw Object.assign(new Error(`Use a device name of 1–${DEVICE_LABEL_MAX_CHARS} characters.`),{status:400});
    label=data.label;
  }
  return{platform:'android' as const,appVersion:data.appVersion.trim(),label,token:requiredToken?String(data.token):undefined};
}
export function deviceMayCall(method:string,path:string){
  if(method==='GET'&&path==='/api/auth/status')return true;
  if(method==='GET'&&path==='/api/device-sessions')return true;
  // Self-hosted only: the home-network routes and route key (docs/HOME_NETWORK.md). Hosted has no such path.
  if(method==='GET'&&path==='/api/home-routes')return true;
  if(method==='GET'&&path==='/api/device-sync/destinations')return true;
  if(method==='POST'&&path==='/api/device-sync/matches/check')return true;
  if(method==='GET'&&(path==='/api/device-sync/matches'||/^\/api\/device-sync\/matches\/[0-9a-f-]{36}\/(fingerprint|status)$/.test(path)))return true;
  if(method==='POST'&&(path==='/api/device-sync/target'||path==='/api/device-sync/album-item'))return true;
  if(method==='GET'&&path==='/api/notifications')return true;
  if(method==='GET'&&path==='/api/uploads')return true;
  if(method==='POST'&&path==='/api/uploads')return true;
  const session=/^\/api\/device-sessions\/([0-9a-f-]{36})(\/push)?$/.exec(path);
  if(session&&!session[2]&&method==='DELETE')return true;
  if(session?.[2]&&(method==='PUT'||method==='DELETE'))return true;
  const upload=/^\/api\/uploads\/([0-9a-f-]{36})(\/complete|\/parts(?:\/\d+)?)?$/.exec(path);
  if(!upload)return false;
  if(upload[2]==='/complete')return method==='POST';
  if(upload[2]?.startsWith('/parts'))return method==='POST';
  return ['GET','PATCH','DELETE'].includes(method);
}
export function assertDeviceRoute(actor:{kind?:string},method:string,path:string){
  if(actor.kind!=='device')return;
  if(!deviceMayCall(method,path))throw deviceFail(403,'DEVICE_SCOPE_DENIED');
}
/** Devices upload to their own space or contribute their own album uploads; album grants are still checked by the caller. */
export function assertDeviceUploadScope(actor:{kind?:string;id?:string},upload:Record<string,unknown>|null|undefined,creating?:Record<string,unknown>){
  if(actor.kind!=='device')return;
  if(creating&&(creating.folderShareId||creating.contributor||creating.contributionRoot))throw deviceFail(403,'DEVICE_SCOPE_DENIED');
  if(!upload)return;
  if(upload.folder_share_id||upload.contribution_root||upload.folderShareId)throw deviceFail(403,'DEVICE_SCOPE_DENIED');
  const album=upload.album_id||upload.album_share_id||upload.albumId||upload.albumShareId;
  if(album?!actor.id||upload.contributor!==actor.id:upload.contributor)throw deviceFail(403,'DEVICE_SCOPE_DENIED');
}
function changed(result:any){return Number(result?.changes??result?.meta?.changes??0);}
export function summarizeDeviceSession(row:any,currentId:string|null){
  return{id:row.id,label:row.label??null,platform:row.platform,appVersion:row.app_version??null,created:row.created,lastUsed:row.last_used??null,pushRegistered:!!row.push_registered,current:!!currentId&&row.id===currentId};
}
export function asDeviceActor(row:any){
  if(row.device_revoked_at)throw deviceFail(401,'DEVICE_AUTH_REVOKED');
  if(row.disabled)throw deviceFail(403,'DEVICE_ACCOUNT_DISABLED');
  const {device_session_id,device_revoked_at:_revoked,device_last_used:_used,...user}=row;
  return{...user,kind:'device' as const,deviceSessionId:device_session_id,scopes:[...DEVICE_SCOPES]};
}
export const deviceActorSql='SELECT u.*,d.id AS device_session_id,d.revoked_at AS device_revoked_at,d.last_used AS device_last_used FROM device_sessions d JOIN users u ON u.id=d.owner WHERE d.secret_hash=?';
export async function touchDeviceSession(db:{run:(sql:string,args?:any[])=>Promise<any>},id:string,lastUsed:number|null,stamp=Date.now()){
  if(lastUsed&&stamp-lastUsed<DEVICE_LAST_USED_WRITE_INTERVAL_MS)return;
  await db.run('UPDATE device_sessions SET last_used=? WHERE id=? AND revoked_at IS NULL AND (last_used IS NULL OR last_used<=?)',[stamp,id,stamp-DEVICE_LAST_USED_WRITE_INTERVAL_MS]);
}
type Catalog={all:(sql:string,args?:any[])=>Promise<any[]>;get:(sql:string,args?:any[])=>Promise<any>;run:(sql:string,args?:any[])=>Promise<any>;};
export async function prepareDeviceEnrollment(db:Catalog,actor:{id:string;kind?:string;disabled?:number;household_id?:string},input:Record<string,unknown>,origin:string,stamp=Date.now()){
  if(actor.kind==='device')throw deviceFail(403,'DEVICE_SCOPE_DENIED');
  const data=deviceInput(input),count=await db.get('SELECT COUNT(*) n FROM device_sessions WHERE owner=? AND revoked_at IS NULL',[actor.id]);
  if((count?.n||0)>=DEVICE_SESSION_CAP)throw deviceFail(409,'DEVICE_SESSION_LIMIT');
  const id=crypto.randomUUID(),token=randomSecret(),tokenHash=await digestSecret(token),expires=stamp+DEVICE_ENROLLMENT_TTL_MS;
  await db.run(`INSERT INTO device_enrollments(id,owner${actor.household_id?',household_id':''},token_hash,label,platform,app_version,expires,created) VALUES(?,?${actor.household_id?',?':''},?,?,?,?,?,?)`,[id,actor.id,...(actor.household_id?[actor.household_id]:[]),tokenHash,data.label,data.platform,data.appVersion,expires,stamp]);
  return{enrollment:{id,token,expires,origin}};
}
export async function activateDeviceEnrollment(db:Catalog,id:string,authorization:unknown,input:Record<string,unknown>,origin:string,hosted=false,stamp=Date.now()){
  if(!UUID.test(id))throw deviceFail(401,'DEVICE_ENROLLMENT_INVALID');
  const bearer=parseBearer(authorization),data=deviceInput(input,true);
  if(!bearer)throw deviceFail(401,'DEVICE_AUTH_REQUIRED');
  if(bearer!==data.token)throw deviceFail(403,'DEVICE_ENROLLMENT_MISMATCH');
  const tokenHash=await digestSecret(bearer);
  const byHash=await db.get('SELECT * FROM device_enrollments WHERE token_hash=?',[tokenHash]);
  if(byHash&&byHash.id!==id)throw deviceFail(403,'DEVICE_ENROLLMENT_MISMATCH');
  const enrollment=byHash||await db.get('SELECT * FROM device_enrollments WHERE id=?',[id]);
  if(!enrollment||enrollment.token_hash!==tokenHash)throw deviceFail(401,'DEVICE_ENROLLMENT_INVALID');
  if(enrollment.used_at)throw deviceFail(410,'DEVICE_ENROLLMENT_USED');
  if(enrollment.expires<=stamp)throw deviceFail(410,'DEVICE_ENROLLMENT_EXPIRED');
  const owner=await db.get('SELECT * FROM users WHERE id=?',[enrollment.owner]);
  if(!owner||owner.disabled)throw deviceFail(403,'DEVICE_ACCOUNT_DISABLED');
  const secret=randomSecret(),secretHash=await digestSecret(secret),label=data.label??enrollment.label,appVersion=data.appVersion||enrollment.app_version;
  const columns=hosted?'id,owner,household_id,secret_hash,label,platform,app_version,created,last_used':'id,owner,secret_hash,label,platform,app_version,created,last_used';
  const values=hosted?[id,enrollment.owner,owner.household_id||enrollment.household_id,secretHash,label,data.platform,appVersion,stamp,stamp]:[id,enrollment.owner,secretHash,label,data.platform,appVersion,stamp,stamp];
  try{
    const inserted=await db.run(`INSERT INTO device_sessions(${columns}) SELECT ${values.map(()=>'?').join(',')} WHERE (SELECT COUNT(*) FROM device_sessions WHERE owner=? AND revoked_at IS NULL)<? AND EXISTS(SELECT 1 FROM device_enrollments e JOIN users u ON u.id=e.owner AND u.disabled=0 WHERE e.id=? AND e.token_hash=? AND e.used_at IS NULL AND e.expires>?)`,[...values,enrollment.owner,DEVICE_SESSION_CAP,id,tokenHash,stamp]);
    if(!changed(inserted)){
      const current=await db.get('SELECT * FROM device_enrollments WHERE id=?',[id]);
      if(current?.used_at)throw deviceFail(410,'DEVICE_ENROLLMENT_USED');
      if(current&&current.expires<=stamp)throw deviceFail(410,'DEVICE_ENROLLMENT_EXPIRED');
      const active=await db.get('SELECT COUNT(*) n FROM device_sessions WHERE owner=? AND revoked_at IS NULL',[enrollment.owner]);
      if((active?.n||0)>=DEVICE_SESSION_CAP)throw deviceFail(409,'DEVICE_SESSION_LIMIT');
      throw deviceFail(401,'DEVICE_ENROLLMENT_INVALID');
    }
    const marked=await db.run('UPDATE device_enrollments SET used_at=? WHERE id=? AND used_at IS NULL AND token_hash=?',[stamp,id,tokenHash]);
    if(!changed(marked))throw deviceFail(410,'DEVICE_ENROLLMENT_USED');
  }catch(error){if((error as any).code)throw error;if(/UNIQUE|PRIMARY KEY/i.test(String((error as Error).message)))throw deviceFail(410,'DEVICE_ENROLLMENT_USED');throw error;}
  // accountId tells the phone which account it now acts for, so kept Auto Backup choices follow the server's word, not the page's.
  return{deviceSession:{id,secret,origin,scopes:[...DEVICE_SCOPES],created:stamp,label,platform:'android' as const,accountId:enrollment.owner as string},owner:enrollment.owner};
}
export async function listDeviceSessions(db:Catalog,actor:{id:string;deviceSessionId?:string},nativePush:ReturnType<typeof nativePushCapability>){
  const rows=await db.all('SELECT d.id,d.label,d.platform,d.app_version,d.created,d.last_used,CASE WHEN r.device_session_id IS NULL THEN 0 ELSE 1 END AS push_registered FROM device_sessions d LEFT JOIN device_push_registrations r ON r.device_session_id=d.id WHERE d.owner=? AND d.revoked_at IS NULL ORDER BY d.created DESC,d.id DESC',[actor.id]);
  return{deviceSessions:rows.map(row=>summarizeDeviceSession(row,actor.deviceSessionId||null)),nativePush};
}
export async function revokeDeviceSession(db:Catalog,actor:{id:string;kind?:string;deviceSessionId?:string},id:string,stamp=Date.now()){
  if(!UUID.test(id))throw Object.assign(new Error('Device not found.'),{status:404});
  if(actor.kind==='device'&&id!==actor.deviceSessionId)throw deviceFail(403,'DEVICE_SCOPE_DENIED');
  const result=await db.run('UPDATE device_sessions SET revoked_at=? WHERE id=? AND owner=? AND revoked_at IS NULL',[stamp,id,actor.id]);
  if(!changed(result))throw Object.assign(new Error('Device not found.'),{status:404});
  await db.run('DELETE FROM device_push_registrations WHERE device_session_id=? AND owner=?',[id,actor.id]);
  return{ok:true};
}
function devicePushInput(data:Record<string,unknown>){
  if(data.provider!=='fcm')throw deviceFail(400,'PUSH_TOKEN_INVALID');
  if(typeof data.token!=='string'||!data.token.trim()||data.token.length>4096||/[\x00-\x1f\x7f]/.test(data.token))throw deviceFail(400,'PUSH_TOKEN_INVALID');
  return{provider:'fcm' as const,token:data.token.trim()};
}
export async function registerDevicePush(db:Catalog,actor:{id:string;kind?:string;deviceSessionId?:string;household_id?:string},id:string,input:Record<string,unknown>,env:Record<string,any>,kind:'self-hosted'|'hosted',stamp=Date.now()){
  if(!UUID.test(id))throw Object.assign(new Error('Device not found.'),{status:404});
  if(actor.kind==='device'&&id!==actor.deviceSessionId)throw deviceFail(403,'DEVICE_SCOPE_DENIED');
  const session=await db.get('SELECT id,owner FROM device_sessions WHERE id=? AND owner=? AND revoked_at IS NULL',[id,actor.id]);
  if(!session)throw Object.assign(new Error('Device not found.'),{status:404});
  if(!nativePushCapability(kind,!!fcmConfig(env)).available)throw deviceFail(503,'PUSH_UNAVAILABLE');
  const data=devicePushInput(input),tokenHash=await digestSecret(data.token),cipher=await encryptDevicePushToken(env,data.token,id);
  if(!cipher)throw deviceFail(503,'PUSH_UNAVAILABLE');
  await db.run('DELETE FROM device_push_registrations WHERE token_hash=? AND device_session_id!=?',[tokenHash,id]);
  const columns=kind==='hosted'?'device_session_id,owner,household_id,provider,token_hash,token_cipher,created':'device_session_id,owner,provider,token_hash,token_cipher,created';
  const values=kind==='hosted'?[id,actor.id,actor.household_id||null,data.provider,tokenHash,cipher,stamp]:[id,actor.id,data.provider,tokenHash,cipher,stamp];
  await db.run(`INSERT INTO device_push_registrations(${columns}) VALUES(${values.map(()=>'?').join(',')}) ON CONFLICT(device_session_id) DO UPDATE SET provider=excluded.provider,token_hash=excluded.token_hash,token_cipher=excluded.token_cipher,created=excluded.created`,values);
  return{ok:true,pushRegistered:true};
}
export async function unregisterDevicePush(db:Catalog,actor:{id:string;kind?:string;deviceSessionId?:string},id:string){
  if(!UUID.test(id))throw Object.assign(new Error('Device not found.'),{status:404});
  if(actor.kind==='device'&&id!==actor.deviceSessionId)throw deviceFail(403,'DEVICE_SCOPE_DENIED');
  const session=await db.get('SELECT id FROM device_sessions WHERE id=? AND owner=? AND revoked_at IS NULL',[id,actor.id]);
  if(!session)throw Object.assign(new Error('Device not found.'),{status:404});
  await db.run('DELETE FROM device_push_registrations WHERE device_session_id=? AND owner=?',[id,actor.id]);
  return{ok:true,pushRegistered:false};
}
export async function listDeviceDestinations(db:Catalog,actor:{id:string;role?:string},url:URL,hosted=false){
  const destinations:any[]=[{id:'managed',name:'OpenBacky storage',kind:'managed',connectorId:null,writable:true}];
  const connectors=hosted
    ?await db.all('SELECT id,name FROM connectors WHERE household_id=(SELECT household_id FROM users WHERE id=?) ORDER BY created,id',[actor.id])
    :await db.all(`SELECT id,name FROM connectors WHERE ${actor.role==='ADMIN'?'1=1':'EXISTS(SELECT 1 FROM connector_access WHERE connector_id=connectors.id AND user_id=?)'} ORDER BY created,id`,actor.role==='ADMIN'?[]:[actor.id]);
  for(const connector of connectors)destinations.push({id:connector.id,name:connector.name,kind:'connector',connectorId:connector.id,writable:true});
  let cursor:{created:number;id:string}|null=null;
  const encoded=url.searchParams.get('cursor');
  if(encoded){try{cursor=JSON.parse(atob(encoded));if(!cursor||!Number.isSafeInteger(cursor.created)||typeof cursor.id!=='string'||!UUID.test(cursor.id))throw new Error();}catch{throw Object.assign(new Error('Invalid destination cursor.'),{status:400});}}
  const rows=await db.all("SELECT id,name,parent,connector_id,created FROM entries WHERE owner=? AND kind='folder' AND deleted_at IS NULL"+(cursor?' AND (created>? OR (created=? AND id>?))':'')+" ORDER BY created,id LIMIT 201",[actor.id,...(cursor?[cursor.created,cursor.created,cursor.id]:[])]);
  const folders=rows.slice(0,200),last=folders.at(-1);
  return{destinations,folders:folders.map(folder=>({id:folder.id,name:folder.name,parentId:folder.parent??null,connectorId:folder.connector_id??null})),nextCursor:rows.length>200&&last?btoa(JSON.stringify({created:last.created,id:last.id})):null};
}
