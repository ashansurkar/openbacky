import {test,expect,spyOn} from 'bun:test';
import {Database} from 'bun:sqlite';
import {deliverPush,pushRoute,pushSchema} from '../server/push';
import {decryptDevicePushToken,deliverDevicePush,encryptDevicePushToken,sqliteDevicePushSchema} from '../server/device-push';
import {digestSecret,registerDevicePush,revokeDeviceSession} from '../server/device-sessions';
import {fcmConfig,NATIVE_FCM_PAYLOAD,resetFcmAccessCache} from '../server/fcm';
import nativePush from './fixtures/android-native/native-push.json';

async function serviceAccount(){
  const pair=await crypto.subtle.generateKey({name:'RSASSA-PKCS1-v1_5',modulusLength:2048,publicExponent:new Uint8Array([1,0,1]),hash:'SHA-256'},true,['sign']);
  const pkcs8=new Uint8Array(await crypto.subtle.exportKey('pkcs8',pair.privateKey));
  return {type:'service_account',project_id:'openbacky-test',client_email:'fcm@openbacky-test.iam.gserviceaccount.com',private_key:'-----BEGIN PRIVATE KEY-----\n'+btoa(String.fromCharCode(...pkcs8))+'\n-----END PRIVATE KEY-----\n',token_uri:'https://oauth2.googleapis.com/token'};
}
const account=await serviceAccount();
function envFor(){return {FCM_SERVICE_ACCOUNT:JSON.stringify(account),PUSH_ENCRYPTION_KEY:'a'.repeat(64)};}
function catalog(sql:Database){return {all:async(query:string,params:any[]=[])=>sql.query(query).all(...params),get:async(query:string,params:any[]=[])=>sql.query(query).get(...params),run:async(query:string,params:any[]=[])=>sql.query(query).run(...params)};}
function fixture(){
  const sql=new Database(':memory:');
  sql.exec(`PRAGMA foreign_keys=ON;
    CREATE TABLE users(id TEXT PRIMARY KEY,disabled INTEGER DEFAULT 0);
    CREATE TABLE device_sessions(id TEXT PRIMARY KEY,owner TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,secret_hash TEXT NOT NULL UNIQUE,label TEXT,platform TEXT NOT NULL CHECK(platform='android'),app_version TEXT,created INTEGER NOT NULL,last_used INTEGER,revoked_at INTEGER);
    CREATE TABLE recipient_shares(id TEXT PRIMARY KEY,album_id TEXT);
    CREATE TABLE notifications(id INTEGER PRIMARY KEY,recipient TEXT,created INTEGER);
    INSERT INTO users(id) VALUES('alice'),('bob');
    INSERT INTO device_sessions VALUES('11111111-1111-4111-8111-111111111111','alice','ahash','Pixel','android','0.3.0',1,1,NULL);
    INSERT INTO device_sessions VALUES('22222222-2222-4222-8222-222222222222','bob','bhash','Pixel','android','0.3.0',1,1,NULL);`);
  sql.exec(sqliteDevicePushSchema);
  sql.exec("ALTER TABLE notifications ADD COLUMN kind TEXT;ALTER TABLE notifications ADD COLUMN target_id TEXT;ALTER TABLE notifications ADD COLUMN target_kind TEXT;ALTER TABLE notifications ADD COLUMN read_at INTEGER;ALTER TABLE notifications ADD COLUMN item_count INTEGER DEFAULT 1;ALTER TABLE notifications ADD COLUMN photo_count INTEGER DEFAULT 0;ALTER TABLE notifications ADD COLUMN video_count INTEGER DEFAULT 0;ALTER TABLE device_push_jobs ADD COLUMN delivered INTEGER NOT NULL DEFAULT 0");
  return {sql,db:catalog(sql)};
}
function fakeSend(onFcm:(url:string,options:any)=>Response|Promise<Response>){
  return (async(url:any,options:any)=>{
    const href=String(url);
    if(href.startsWith('https://oauth2.googleapis.com/token')||href.startsWith('https://www.googleapis.com/oauth2/v4/token'))return new Response(JSON.stringify({access_token:'ya29.test',expires_in:3600}),{status:200});
    if(href.startsWith('https://fcm.googleapis.com/v1/projects/'))return onFcm(href,options);
    throw Error('unexpected '+href);
  }) as typeof fetch;
}

test('FCM config stays out of source tables and requires a service account JSON',()=>{
  expect(fcmConfig({})).toBeNull();
  expect(fcmConfig({FCM_SERVICE_ACCOUNT:'configured'})).toBeNull();
  expect(fcmConfig({FCM_SERVICE_ACCOUNT:JSON.stringify({type:'service_account',project_id:'x',client_email:'a@b',private_key:'nope'})})).toBeNull();
  expect(fcmConfig(envFor())?.projectId).toBe('openbacky-test');
});

test('native FCM delivery is encrypted, generic, session-bound and disabled-account safe',async()=>{
  const {sql,db}=fixture(),env=envFor(),token='exampleFcmRegistrationToken_doNotStorePlaintext',actor={id:'alice',kind:'device' as const,deviceSessionId:'11111111-1111-4111-8111-111111111111'};
  resetFcmAccessCache();
  try{
    await expect(registerDevicePush(db,actor,'11111111-1111-4111-8111-111111111111',{provider:'fcm',token},env,'self-hosted')).rejects.toMatchObject({status:503,code:'PUSH_UNAVAILABLE'});
    const cipher=await encryptDevicePushToken(env,token,'11111111-1111-4111-8111-111111111111');
    expect(cipher).toBeTruthy();expect(cipher).not.toContain(token);
    expect(await decryptDevicePushToken(env,cipher!,'11111111-1111-4111-8111-111111111111')).toBe(token);
    await db.run('INSERT INTO device_push_registrations(device_session_id,owner,provider,token_hash,token_cipher,created) VALUES(?,?,?,?,?,?)',['11111111-1111-4111-8111-111111111111','alice','fcm',await digestSecret(token),cipher,Date.now()]);
    expect(JSON.stringify(sql.query('SELECT * FROM device_push_registrations').all())).not.toContain(token);
    expect(sql.query('SELECT COUNT(*) n FROM device_push_jobs').get()).toEqual({n:0});
    sql.query('INSERT INTO notifications(id,recipient,created) VALUES(1,?,?)').run('alice',Date.now());
    expect(sql.query('SELECT COUNT(*) n FROM device_push_jobs').get()).toEqual({n:1});
    let sent=0;
    await deliverDevicePush(db,env,fakeSend((url,options)=>{
      sent++;
      expect(url).toBe('https://fcm.googleapis.com/v1/projects/openbacky-test/messages:send');
      expect(options.headers.Authorization).toBe('Bearer ya29.test');
      const body=JSON.parse(options.body);
      expect(body).toEqual({message:{token,...NATIVE_FCM_PAYLOAD}});
      expect(body.message.data).toEqual(nativePush.payload.data);
      expect(body.message.android).toEqual(nativePush.payload.android);
      const encoded=JSON.stringify(body.message.data)+JSON.stringify(body.message.android);
      for(const key of nativePush.forbiddenPayloadKeys)expect(encoded).not.toContain(key);
      return new Response(JSON.stringify({name:'projects/openbacky-test/messages/1'}),{status:200});
    }));
    expect(sent).toBe(1);expect(sql.query('SELECT COUNT(*) n FROM device_push_jobs').get()).toEqual({n:0});
    sql.query('INSERT INTO notifications(id,recipient,created) VALUES(2,?,?)').run('alice',Date.now());let attempts=0;
    for(let i=0;i<7;i++){sql.exec('UPDATE device_push_jobs SET next_attempt=0,lease_until=0');await deliverDevicePush(db,env,fakeSend(()=>{attempts++;return new Response(null,{status:503});}));}
    expect(attempts).toBe(5);
    sql.query('INSERT INTO notifications(id,recipient,created) VALUES(3,?,?)').run('alice',Date.now());
    await deliverDevicePush(db,env,fakeSend(()=>new Response(JSON.stringify({error:{status:'NOT_FOUND',details:[{errorCode:'UNREGISTERED'}]}}),{status:404})));
    expect(sql.query('SELECT COUNT(*) n FROM device_push_registrations').get()).toEqual({n:0});
    expect(sql.query('SELECT COUNT(*) n FROM device_push_jobs').get()).toEqual({n:0});
    const restored=await encryptDevicePushToken(env,token,'11111111-1111-4111-8111-111111111111');
    await db.run('INSERT INTO device_push_registrations(device_session_id,owner,provider,token_hash,token_cipher,created) VALUES(?,?,?,?,?,?)',['11111111-1111-4111-8111-111111111111','alice','fcm',await digestSecret(token),restored,Date.now()]);
    sql.query('INSERT INTO notifications(id,recipient,created) VALUES(4,?,?)').run('alice',Date.now());
    sql.query('UPDATE users SET disabled=1 WHERE id=?').run('alice');
    await deliverDevicePush(db,env,fakeSend(()=>{throw Error('Must not send after account disable');}));
    expect(sql.query('SELECT COUNT(*) n FROM device_push_jobs').get()).toEqual({n:0});
    sql.query('UPDATE users SET disabled=0 WHERE id=?').run('alice');
    sql.query('INSERT INTO notifications(id,recipient,created) VALUES(5,?,?)').run('alice',Date.now());
    await revokeDeviceSession(db,actor,'11111111-1111-4111-8111-111111111111');
    expect(sql.query('SELECT COUNT(*) n FROM device_push_registrations').get()).toEqual({n:0});
    await deliverDevicePush(db,env,fakeSend(()=>{throw Error('Must not send after revoke');}));
  }finally{sql.close();}
});

test('failed native delivery logs safe provider details and bounded retry state',async()=>{
  const {sql,db}=fixture(),env=envFor(),token='privateRegistrationTokenNeverLogThis';
  const session='11111111-1111-4111-8111-111111111111';
  const cipher=await encryptDevicePushToken(env,token,session);
  sql.query('INSERT INTO device_push_registrations VALUES(?,?,?,?,?,?)').run(session,'alice','fcm',await digestSecret(token),cipher,Date.now());
  sql.query('INSERT INTO notifications(id,recipient,created) VALUES(1,?,?)').run('alice',Date.now());
  const log=spyOn(console,'warn').mockImplementation(()=>{});
  resetFcmAccessCache();
  try{
    for(let attempt=1;attempt<=5;attempt++){
      sql.exec('UPDATE device_push_jobs SET next_attempt=0,lease_until=0');
      await deliverDevicePush(db,env,fakeSend(()=>new Response(JSON.stringify({error:{status:'PERMISSION_DENIED',message:token+' '+cipher+' '+account.private_key,details:[{errorCode:'SENDER_ID_MISMATCH'}]}}),{status:403})));
      const event=JSON.parse(log.mock.calls.at(-1)![0]);
      expect(event).toMatchObject({event:'native_push_delivery_failed',notificationId:1,attempt,stage:'fcm-send',code:'HTTP_ERROR',status:403,providerCode:'SENDER_ID_MISMATCH',exhausted:attempt===5});
      expect(event.nextAttempt).toEqual(attempt===5?null:expect.any(Number));
    }
    const encoded=JSON.stringify(log.mock.calls);
    for(const value of [token,cipher,session,account.private_key,account.client_email,'Bearer','ya29.test'])expect(encoded).not.toContain(value);
    expect(log).toHaveBeenCalledTimes(5);
    expect(sql.query('SELECT attempts,lease_until FROM device_push_jobs').get()).toEqual({attempts:5,lease_until:0});
  }finally{log.mockRestore();sql.close();}
});

test('decryption failures retain retry state without logging ciphertext or device identity',async()=>{
  const {sql,db}=fixture(),env=envFor(),session='11111111-1111-4111-8111-111111111111',token='privateDeviceToken';
  const cipher=await encryptDevicePushToken(env,token,session);
  sql.query('INSERT INTO device_push_registrations VALUES(?,?,?,?,?,?)').run(session,'alice','fcm',await digestSecret(token),cipher,Date.now());
  sql.query('INSERT INTO notifications(id,recipient,created) VALUES(1,?,?)').run('alice',Date.now());
  const log=spyOn(console,'warn').mockImplementation(()=>{});
  try{
    await deliverDevicePush(db,{...env,PUSH_ENCRYPTION_KEY:'b'.repeat(64)},(async()=>{throw Error('must not reach transport');}) as typeof fetch);
    expect(JSON.parse(log.mock.calls[0][0])).toMatchObject({event:'native_push_delivery_failed',stage:'decrypt',code:'DECRYPTION_FAILED',attempt:1,exhausted:false});
    for(const value of [token,cipher,session,await digestSecret(token)])expect(JSON.stringify(log.mock.calls)).not.toContain(value);
    expect(sql.query('SELECT attempts,lease_until FROM device_push_jobs').get()).toEqual({attempts:1,lease_until:0});
  }finally{log.mockRestore();sql.close();}
});

test('browser web push jobs stay separate from device FCM jobs',async()=>{
  const sql=new Database(':memory:');
  sql.exec(`PRAGMA foreign_keys=ON;CREATE TABLE users(id TEXT PRIMARY KEY,disabled INTEGER DEFAULT 0);CREATE TABLE sessions(token TEXT PRIMARY KEY,user_id TEXT,expires INTEGER);CREATE TABLE recipient_shares(id TEXT PRIMARY KEY,album_id TEXT);CREATE TABLE notifications(id INTEGER PRIMARY KEY,recipient TEXT,created INTEGER,kind TEXT,target_kind TEXT,target_id TEXT,read_at INTEGER,item_count INTEGER DEFAULT 1,photo_count INTEGER DEFAULT 0,video_count INTEGER DEFAULT 0);INSERT INTO users(id) VALUES('alice');`);
  sql.query(`INSERT INTO sessions VALUES('alice-session','alice',?)`).run(Date.now()+100000);
  sql.exec(pushSchema('token'));sql.exec('ALTER TABLE push_jobs ADD COLUMN delivered INTEGER NOT NULL DEFAULT 0');
  sql.exec(`CREATE TABLE device_sessions(id TEXT PRIMARY KEY,owner TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,secret_hash TEXT NOT NULL UNIQUE,label TEXT,platform TEXT NOT NULL CHECK(platform='android'),app_version TEXT,created INTEGER NOT NULL,last_used INTEGER,revoked_at INTEGER);INSERT INTO device_sessions VALUES('11111111-1111-4111-8111-111111111111','alice','ahash','Pixel','android','0.3.0',1,1,NULL);`);
  sql.exec(sqliteDevicePushSchema);sql.exec('ALTER TABLE device_push_jobs ADD COLUMN delivered INTEGER NOT NULL DEFAULT 0');
  const db=catalog(sql),env=envFor(),token='exampleFcmRegistrationToken_doNotStorePlaintext';
  const pair=await crypto.subtle.generateKey({name:'ECDSA',namedCurve:'P-256'},true,['sign','verify']);
  const webEnv={...env,PUSH_PRIVATE_JWK:JSON.stringify(await crypto.subtle.exportKey('jwk',pair.privateKey)),PUSH_CONTACT:'mailto:operator@example.test'};
  const endpoint='https://fcm.googleapis.com/fcm/send/synthetic-subscription';
  resetFcmAccessCache();
  try{
    await pushRoute(db,webEnv,'alice','alice-session','POST',{endpoint});
    const cipher=await encryptDevicePushToken(env,token,'11111111-1111-4111-8111-111111111111');
    await db.run('INSERT INTO device_push_registrations(device_session_id,owner,provider,token_hash,token_cipher,created) VALUES(?,?,?,?,?,?)',['11111111-1111-4111-8111-111111111111','alice','fcm',await digestSecret(token),cipher,Date.now()]);
    sql.query('INSERT INTO notifications(id,recipient,created) VALUES(1,?,?)').run('alice',Date.now());
    expect(sql.query('SELECT COUNT(*) n FROM push_jobs').get()).toEqual({n:1});
    expect(sql.query('SELECT COUNT(*) n FROM device_push_jobs').get()).toEqual({n:1});
    let web=0,native=0;
    await deliverPush(db,webEnv,(async(url:any)=>{web++;expect(String(url)).toBe(endpoint);return new Response(null,{status:201});}) as typeof fetch);
    await deliverDevicePush(db,env,fakeSend(()=>{native++;return new Response('{}',{status:200});}));
    expect(web).toBe(1);expect(native).toBe(1);
    expect(sql.query('SELECT COUNT(*) n FROM push_jobs').get()).toEqual({n:0});
    expect(sql.query('SELECT COUNT(*) n FROM device_push_jobs').get()).toEqual({n:0});
  }finally{sql.close();}
});
