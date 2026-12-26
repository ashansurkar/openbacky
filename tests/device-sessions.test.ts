import {contentFingerprintCases} from './helpers/content-fingerprint-cases';
import {afterAll as after,beforeAll as before,test} from 'bun:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {createHash} from 'node:crypto';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {Database} from 'bun:sqlite';
import {assertDeviceOrigin} from '../server/device-sessions.ts';
import errors from './fixtures/android-native/device-auth-errors.json';
import {uploadFavouriteCases} from './helpers/upload-favourite-cases';

const data=mkdtempSync(join(tmpdir(),'openbacky-device-'));
let child,base='',cookie='',ownerId='',logs='';
const sha=value=>createHash('sha256').update(value).digest('hex');
const expected=name=>errors.cases.find(item=>item.name===name);
async function start(env={}){
  child=spawn(process.execPath,['server/index.ts'],{env:{...process.env,PORT:'0',HOST:'127.0.0.1',DATA_DIR:data,SETUP_TOKEN:'device-setup-key-long-enough-key',MAX_UPLOAD_BYTES:'2048',STORAGE_QUOTA_BYTES:'4096',PUBLIC_ORIGIN:'',...env},stdio:['ignore','pipe','pipe']});
  await new Promise((resolve,reject)=>{
    const timeout=setTimeout(()=>reject(new Error('startup: '+logs)),10000);
    child.stderr.on('data',d=>logs+=d);
    child.stdout.on('data',d=>{logs+=d;const match=/listening on 127.0.0.1:(\d+)/.exec(String(d));if(match){base='http://127.0.0.1:'+match[1];clearTimeout(timeout);resolve();}});
    child.once('exit',code=>{clearTimeout(timeout);reject(new Error('exited '+code+': '+logs));});
  });
}
async function stop(){if(!child||child.exitCode!==null)return;await new Promise(resolve=>{child.once('exit',resolve);child.kill('SIGTERM');});}
async function request(path,{method='GET',body,headers={},auth='cookie'}={}){
  const origin=new URL(base).origin;
  const extra=auth==='cookie'&&cookie?{Cookie:cookie}:auth&&auth!=='cookie'&&auth!=='none'?{Authorization:`Bearer ${auth}`}:{};
  const merged={'X-Openbacky':'1','Content-Type':'application/json',...extra,...headers};
  if(merged.Authorization||merged.authorization)merged.Origin=merged.Origin||origin;
  const response=await fetch(base+'/api'+path,{method,headers:merged,body:body===undefined?undefined:JSON.stringify(body)});
  const text=await response.text();let value;try{value=JSON.parse(text);}catch{value=text;}
  return {status:response.status,value,headers:response.headers,text};
}
function catalog(){const db=new Database(join(data,'openbacky.sqlite'));db.exec('PRAGMA busy_timeout=3000');return db;}
async function enroll(label='Pixel 8'){
  const prepared=await request('/device-sessions/prepare',{method:'POST',body:{label,platform:'android',appVersion:'0.3.0'}});
  assert.equal(prepared.status,201);
  const activated=await request(`/device-sessions/${prepared.value.enrollment.id}/activate`,{method:'POST',auth:'none',headers:{Authorization:`Bearer ${prepared.value.enrollment.token}`},body:{token:prepared.value.enrollment.token,platform:'android',appVersion:'0.3.0',label}});
  assert.equal(activated.status,200);
  return {enrollment:prepared.value.enrollment,deviceSession:activated.value.deviceSession,prepared,activated};
}
before(async()=>{
  await start();
  const setup=await request('/auth/setup',{method:'POST',auth:'none',body:{email:'owner@example.test',password:'long-test-password',setupToken:'device-setup-key-long-enough-key'}});
  assert.equal(setup.status,200);cookie=setup.headers.get('set-cookie').split(';')[0];ownerId=setup.value.user.id;
});
after(async()=>{await stop();rmSync(data,{recursive:true,force:true});});

test('https public origin rejects cleartext device origins',()=>{
  const clear=expected('cleartext-origin');
  try{assertDeviceOrigin('https://app.openbacky.com','http://app.openbacky.com');assert.fail('accepted cleartext');}
  catch(err:any){assert.equal(err.status,clear.status);assert.equal(err.code,clear.body.code);assert.equal(err.message,clear.body.error);}
});

test('prepare hashes the enrollment token and activate returns the secret once',async()=>{
  const {enrollment,deviceSession,activated}=await enroll();
  assert.match(enrollment.token,/^[A-Za-z0-9_-]+$/);
  assert.equal(enrollment.origin,new URL(base).origin);
  assert.ok(enrollment.expires-Date.now()<=5*60_000);
  assert.equal(activated.headers.get('set-cookie'),null);
  const db=catalog();
  const storedEnrollment=db.prepare('SELECT * FROM device_enrollments WHERE id=?').get(enrollment.id);
  const storedSession=db.prepare('SELECT * FROM device_sessions WHERE id=?').get(deviceSession.id);
  assert.equal(storedEnrollment.token_hash,sha(enrollment.token));
  assert.equal(storedSession.secret_hash,sha(deviceSession.secret));
  assert.equal(deviceSession.accountId,storedSession.owner);
  assert.equal(JSON.stringify(storedEnrollment).includes(enrollment.token),false);
  assert.equal(JSON.stringify(storedSession).includes(deviceSession.secret),false);
  const listed=await request('/device-sessions');
  assert.equal(listed.status,200);
  assert.equal(listed.value.deviceSessions[0].current,false);
  assert.equal(listed.value.nativePush.mode,'self-hosted-disabled');
  assert.equal(JSON.stringify(listed.value).includes(deviceSession.secret),false);
  assert.equal(JSON.stringify(listed.value).includes('token_hash'),false);
  const snapshot=JSON.stringify(db.prepare('SELECT * FROM activity WHERE target=?').all(enrollment.id));
  assert.equal(snapshot.includes(enrollment.token),false);
  assert.equal(snapshot.includes(deviceSession.secret),false);
  db.close();
  const asDevice=await request('/device-sessions',{auth:deviceSession.secret});
  assert.equal(asDevice.value.deviceSessions.find(item=>item.id===deviceSession.id).current,true);
});

test('reuse, expiry, forged id, cookie, and concurrent activate fail closed',async()=>{
  const used=expected('replayed-enrollment');
  const first=await enroll('Reuse');
  const replay=await request(`/device-sessions/${first.enrollment.id}/activate`,{method:'POST',auth:'none',headers:{Authorization:`Bearer ${first.enrollment.token}`},body:{token:first.enrollment.token,platform:'android',appVersion:'0.3.0'}});
  assert.equal(replay.status,used.status);assert.deepEqual({error:replay.value.error,code:replay.value.code},used.body);
  const prepared=await request('/device-sessions/prepare',{method:'POST',body:{platform:'android',appVersion:'0.3.0'}});
  const db=catalog();db.prepare('UPDATE device_enrollments SET expires=1 WHERE id=?').run(prepared.value.enrollment.id);db.close();
  const expired=expected('expired-enrollment');
  const late=await request(`/device-sessions/${prepared.value.enrollment.id}/activate`,{method:'POST',auth:'none',headers:{Authorization:`Bearer ${prepared.value.enrollment.token}`},body:{token:prepared.value.enrollment.token,platform:'android',appVersion:'0.3.0'}});
  assert.equal(late.status,expired.status);assert.equal(late.value.code,expired.body.code);
  const other=await request('/device-sessions/prepare',{method:'POST',body:{platform:'android',appVersion:'0.3.0',label:'Other'}});
  const mismatch=expected('wrong-account-activation');
  const wrongId=await request(`/device-sessions/${crypto.randomUUID()}/activate`,{method:'POST',auth:'none',headers:{Authorization:`Bearer ${other.value.enrollment.token}`},body:{token:other.value.enrollment.token,platform:'android',appVersion:'0.3.0'}});
  assert.equal(wrongId.status,mismatch.status);assert.equal(wrongId.value.code,mismatch.body.code);
  const cookieActivate=expected('cookie-not-accepted-as-device');
  const withCookie=await request(`/device-sessions/${other.value.enrollment.id}/activate`,{method:'POST',body:{token:other.value.enrollment.token,platform:'android',appVersion:'0.3.0'}});
  assert.equal(withCookie.status,cookieActivate.status);assert.equal(withCookie.value.code,cookieActivate.body.code);
  const concurrentPrepared=await request('/device-sessions/prepare',{method:'POST',body:{platform:'android',appVersion:'0.3.0',label:'Race'}});
  const race=()=>request(`/device-sessions/${concurrentPrepared.value.enrollment.id}/activate`,{method:'POST',auth:'none',headers:{Authorization:`Bearer ${concurrentPrepared.value.enrollment.token}`},body:{token:concurrentPrepared.value.enrollment.token,platform:'android',appVersion:'0.3.0'}});
  const raced=await Promise.all([race(),race()]);
  assert.equal(raced.filter(item=>item.status===200).length,1);
  assert.equal(raced.filter(item=>item.status===410&&item.value.code==='DEVICE_ENROLLMENT_USED').length,1);
});

test('session cap, origin, CSRF, and disabled accounts reject device auth',async()=>{
  const db=catalog();
  for(let i=0;i<10;i++)db.prepare('INSERT INTO device_sessions(id,owner,secret_hash,label,platform,app_version,created,last_used) VALUES(?,?,?,?,?,?,?,?)').run(crypto.randomUUID(),ownerId,sha('cap-'+i),'Cap','android','0.3.0',Date.now(),Date.now());
  const limit=expected('session-cap');
  const blocked=await request('/device-sessions/prepare',{method:'POST',body:{platform:'android',appVersion:'0.3.0'}});
  assert.equal(blocked.status,limit.status);assert.equal(blocked.value.code,limit.body.code);
  db.prepare('DELETE FROM device_sessions WHERE owner=?').run(ownerId);db.close();
  const csrf=await request('/folders',{method:'POST',body:{name:'CSRF'},headers:{Origin:'https://evil.example'}});
  assert.equal(csrf.status,403);assert.equal(csrf.value.code,undefined);
  const forged=expected('forged-device-secret');
  const bad=await request('/device-sessions',{auth:'not-a-real-device-secret'});
  assert.equal(bad.status,forged.status);assert.equal(bad.value.code,forged.body.code);
  const {deviceSession}=await enroll('Disable me');
  const live=catalog();live.prepare('UPDATE users SET disabled=1 WHERE id=?').run(ownerId);live.close();
  const disabled=expected('disabled-account');
  const denied=await request('/device-sessions',{auth:deviceSession.secret});
  assert.equal(denied.status,disabled.status);assert.equal(denied.value.code,disabled.body.code);
  const restored=catalog();restored.prepare('UPDATE users SET disabled=0 WHERE id=?').run(ownerId);restored.close();
  cookie=(await request('/auth/login',{method:'POST',auth:'none',body:{email:'owner@example.test',password:'long-test-password'}})).headers.get('set-cookie').split(';')[0];
});

test('device scopes exclude setup, users, connectors, shares, trash and contribution uploads',async()=>{
  const {deviceSession}=await enroll('Scoped');
  const scope=expected('scope-denied-trash');
  for(const [method,path,body] of [
    ['POST','/auth/setup',{email:'x@example.test',password:'long-test-password',setupToken:'device-setup-key-long-enough-key'}],
    ['GET','/release'],
    ['GET','/users'],
    ['GET','/connectors'],
    ['GET','/search'],
    ['GET','/search/people'],
    ['POST','/connectors/verify',{endpoint:'http://127.0.0.1'}],
    ['POST','/shares',{entryId:crypto.randomUUID(),hours:0}],
    ['GET','/trash'],
    ['DELETE','/trash'],
    ['POST','/uploads',{id:crypto.randomUUID(),name:'share.bin',size:1,folderShareId:crypto.randomUUID()}],
  ]){
    const result=await request(path,{method,auth:deviceSession.secret,body});
    assert.equal(result.status,scope.status,path);assert.equal(result.value.code,scope.body.code,path);
  }
  const destinations=await request('/device-sync/destinations',{auth:deviceSession.secret});
  assert.equal(destinations.status,200);
  assert.equal(destinations.value.destinations[0].id,'managed');
  assert.equal(JSON.stringify(destinations.value).includes('secret'),false);
  assert.equal(JSON.stringify(destinations.value).includes('endpoint'),false);
  assert.equal((await request('/auth/status',{auth:deviceSession.secret})).status,200);
  assert.equal((await request('/notifications',{auth:deviceSession.secret})).status,200);
  const id=crypto.randomUUID();
  const created=await request('/uploads',{method:'POST',auth:deviceSession.secret,body:{id,name:'phone.jpg',size:4,mime:'image/jpeg'}});
  assert.equal(created.status,201);
  await request(`/device-sessions/${deviceSession.id}`,{method:'DELETE'});
  const revoked=expected('revoked-device-session');
  const next=await request(`/uploads/${id}`,{method:'PATCH',auth:deviceSession.secret,headers:{'Upload-Offset':'0','Upload-Checksum':sha('data'),'Content-Type':'application/octet-stream'}});
  assert.equal(next.status,revoked.status);assert.equal(next.value.code,revoked.body.code);
  const cookieStill=await request('/auth/status');
  assert.equal(cookieStill.value.user.email,'owner@example.test');
  const other=await enroll('Survives logout');
  const logout=await request('/auth/logout',{method:'POST'});
  assert.equal(logout.status,200);
  cookie='';
  const afterLogout=await request('/device-sessions',{auth:other.deviceSession.secret});
  assert.equal(afterLogout.status,200);
  cookie=(await request('/auth/login',{method:'POST',auth:'none',body:{email:'owner@example.test',password:'long-test-password'}})).headers.get('set-cookie').split(';')[0];
  const relist=await request('/device-sessions');
  assert.equal(relist.status,200);
  assert.equal(relist.value.deviceSessions.some(item=>item.id===other.deviceSession.id),true);
});

test('self-hosted native push register is unavailable and list stays unregistered',async()=>{
  const {deviceSession}=await enroll('No FCM');
  const other=await enroll('Other');
  const denied=await request(`/device-sessions/${deviceSession.id}/push`,{method:'PUT',auth:deviceSession.secret,body:{provider:'fcm',token:'exampleFcmRegistrationToken_doNotStorePlaintext'}});
  assert.equal(denied.status,503);assert.equal(denied.value.code,'PUSH_UNAVAILABLE');
  const scoped=await request(`/device-sessions/${other.deviceSession.id}/push`,{method:'PUT',auth:deviceSession.secret,body:{provider:'fcm',token:'exampleFcmRegistrationToken_doNotStorePlaintext'}});
  assert.equal(scoped.status,403);assert.equal(scoped.value.code,'DEVICE_SCOPE_DENIED');
  const removed=await request(`/device-sessions/${deviceSession.id}/push`,{method:'DELETE',auth:deviceSession.secret});
  assert.equal(removed.status,200);assert.deepEqual(removed.value,{ok:true,pushRegistered:false});
  const listed=await request('/device-sessions');
  assert.equal(listed.value.nativePush.mode,'self-hosted-disabled');
  assert.equal(listed.value.deviceSessions.find(item=>item.id===deviceSession.id).pushRegistered,false);
  const db=catalog();
  assert.equal(db.prepare('SELECT COUNT(*) n FROM device_push_registrations').get().n,0);
  assert.equal(JSON.stringify(db.prepare('SELECT * FROM device_push_registrations').all()).includes('exampleFcmRegistrationToken'),false);
  db.close();
});

test('cross-account device ids, hostile names, origin, and request ids fail closed',async()=>{
  const {deviceSession}=await enroll('Hardening');
  const db=catalog();
  const otherId=crypto.randomUUID();
  db.prepare('INSERT INTO users(id,email,password,created,role,disabled,must_change_password,display_name,username) VALUES(?,?,?,?,?,?,?,?,?)').run(otherId,'other-device@example.test','unused',Date.now(),'MEMBER',0,0,'Other','other-device');
  const otherSession=crypto.randomUUID();
  db.prepare('INSERT INTO device_sessions(id,owner,secret_hash,label,platform,app_version,created,last_used) VALUES(?,?,?,?,?,?,?,?)').run(otherSession,otherId,sha('other-device-secret'),'Other','android','0.3.0',Date.now(),Date.now());
  db.close();
  const foreignUpload=crypto.randomUUID();
  assert.equal((await request('/uploads',{method:'POST',auth:'other-device-secret',body:{id:foreignUpload,name:'private.jpg',size:0,mime:'image/jpeg'}})).status,201);
  assert.equal((await request(`/uploads/${foreignUpload}/complete`,{method:'POST',auth:deviceSession.secret,body:{favourite:true}})).status,404);
  const isolation=catalog();assert.equal(isolation.query('SELECT entry_id FROM entry_favourites WHERE entry_id=?').get(foreignUpload),null);isolation.close();
  const asDevice=await request(`/device-sessions/${otherSession}`,{method:'DELETE',auth:deviceSession.secret});
  assert.equal(asDevice.status,403);assert.equal(asDevice.value.code,'DEVICE_SCOPE_DENIED');
  const asCookie=await request(`/device-sessions/${otherSession}`,{method:'DELETE'});
  assert.equal(asCookie.status,404);
  const slash=await request('/uploads',{method:'POST',auth:deviceSession.secret,body:{id:crypto.randomUUID(),name:'../etc/passwd',size:1,mime:'image/jpeg'}});
  assert.equal(slash.status,400);
  const control=await request('/uploads',{method:'POST',auth:deviceSession.secret,body:{id:crypto.randomUUID(),name:'ok\n.jpg',size:1,mime:'image/jpeg'}});
  assert.equal(control.status,400);
  const origin=await request('/device-sessions',{auth:deviceSession.secret,headers:{Origin:'https://evil.example'}});
  assert.equal(origin.status,403);assert.equal(origin.value.code,'DEVICE_ORIGIN_DENIED');
  assert.match(String(origin.value.requestId),/^[0-9a-f-]{36}$/);
  assert.equal(origin.headers.get('x-request-id'),origin.value.requestId);
  assert.equal(JSON.stringify(origin.value).includes(deviceSession.secret),false);
});

test('self-hosted device folder backup is idempotent and stays in the owner space',async()=>{
  const {deviceBackupCases}=await import('./helpers/device-backup-cases');
  const db=catalog();
  db.query('UPDATE device_sessions SET revoked_at=1 WHERE owner=?').run(ownerId);
  const {deviceSession}=await enroll('Folder backup');
  const other:any=db.query("SELECT id FROM users WHERE email='other-device@example.test'").get();
  try{await deviceBackupCases(db,ownerId,other.id,(path,body)=>request(path,{method:'POST',body,auth:deviceSession.secret}));}finally{db.close();}
});


test('self-hosted backup target rechecks connector grants and paginates destinations',async()=>{
  const db=catalog(),member=crypto.randomUUID(),connector=crypto.randomUUID(),secret='fixture-backup-member';
  db.query("INSERT INTO users(id,email,password,role,created) VALUES(?,'backup-member@example.test','unused','MEMBER',1)").run(member);
  db.query("INSERT INTO device_sessions(id,owner,secret_hash,platform,created) VALUES(?,?,?,'android',1)").run(crypto.randomUUID(),member,sha(secret));
  db.query("INSERT INTO connectors(id,owner,name,provider,bucket,prefix,region,credentials,created,checked) VALUES(?,?,'Fixture','s3','fixture','prefix','test','fixture-unopened',1,1)").run(connector,ownerId);
  const body={destination:{connectorId:connector,parentId:null},sourceKey:'external:Camera',volume:'external',path:'Camera',preserveFolders:true,createAlbums:true};
  try{
    assert.equal((await request('/device-sync/target',{method:'POST',auth:secret,body})).status,409);
    db.query('INSERT INTO connector_access(connector_id,user_id) VALUES(?,?)').run(connector,member);
    assert.equal((await request('/device-sync/target',{method:'POST',auth:secret,body})).status,200);
    db.query('DELETE FROM connector_access WHERE connector_id=?').run(connector);
    assert.equal((await request('/device-sync/target',{method:'POST',auth:secret,body})).status,409);
    for(let i=0;i<205;i++)db.query("INSERT INTO entries(id,owner,name,kind,size,created,modified) VALUES(?,?,?,'folder',0,2,2)").run(crypto.randomUUID(),member,'Folder '+i);
    const first=await request('/device-sync/destinations',{auth:secret});assert.equal(first.value.folders.length,200);assert.ok(first.value.nextCursor);
    const second=await request('/device-sync/destinations?cursor='+encodeURIComponent(first.value.nextCursor),{auth:secret});assert.equal(second.value.folders.length,6);assert.equal(second.value.nextCursor,null);
    assert.equal(new Set([...first.value.folders,...second.value.folders].map(item=>item.id)).size,206);
    assert.equal((await request('/device-sync/destinations?cursor=bad',{auth:secret})).status,400);
  }finally{db.query('DELETE FROM album_items WHERE album_id IN (SELECT id FROM albums WHERE owner=?)').run(member);db.query('DELETE FROM albums WHERE owner=?').run(member);db.query('DELETE FROM entries WHERE owner=?').run(member);db.query('DELETE FROM connectors WHERE id=?').run(connector);db.close();}
});

test('self-hosted Android background uploads contribute to albums under the same grants',async()=>{
  const ownerCookie=cookie,origin=new URL(base).origin;
  const send=(secret:string,id:string,bytes:string)=>fetch(base+'/api/uploads/'+id,{method:'PATCH',headers:{'X-Openbacky':'1',Authorization:'Bearer '+secret,Origin:origin,'Upload-Offset':'0','Upload-Checksum':sha(bytes),'Content-Type':'application/octet-stream'},body:bytes});
  const scoped=(result:any)=>{assert.equal(result.status,403);assert.equal(result.value.code,'DEVICE_SCOPE_DENIED');};
  const ownerPhone=(await enroll('Album phone')).deviceSession.secret;
  const album=(await request('/albums',{method:'POST',body:{title:'Phone album'}})).value.album;
  const own=crypto.randomUUID();
  assert.equal((await request('/uploads',{method:'POST',auth:ownerPhone,body:{id:own,albumId:album.id,name:'own.jpg',size:4,mime:'image/jpeg'}})).status,201);
  assert.equal((await send(ownerPhone,own,'abcd')).status,200);
  assert.equal((await request(`/uploads/${own}/complete`,{method:'POST',auth:ownerPhone,body:{}})).status,200);
  const created=await request('/users',{method:'POST',body:{email:'phone-recipient@example.test',role:'MEMBER'}});assert.equal(created.status,201);
  cookie=(await request('/auth/login',{method:'POST',auth:'none',body:{email:'phone-recipient@example.test',password:created.value.temporaryPassword}})).headers.get('set-cookie').split(';')[0];
  cookie=(await request('/auth/password',{method:'POST',body:{currentPassword:created.value.temporaryPassword,newPassword:'phone-recipient-password'}})).headers.get('set-cookie').split(';')[0];
  const friend=(await request('/auth/status')).value.user,friendPhone=(await enroll('Friend phone')).deviceSession.secret;
  cookie=ownerCookie;
  try{
    const shared=await request('/recipient-shares',{method:'POST',body:{albumId:album.id,username:friend.username,permission:'CONTRIBUTE',allowDownload:false}});assert.equal(shared.status,201);
    const theirs=crypto.randomUUID();
    assert.equal((await request('/uploads',{method:'POST',auth:friendPhone,body:{id:theirs,albumShareId:shared.value.id,name:'theirs.jpg',size:4,mime:'image/jpeg'}})).status,201);
    assert.equal((await send(friendPhone,theirs,'wxyz')).status,200);
    scoped(await request(`/uploads/${theirs}`,{auth:ownerPhone}));
    scoped(await request(`/uploads/${theirs}/complete`,{method:'POST',auth:ownerPhone,body:{}}));
    assert.equal((await request(`/uploads/${theirs}/complete`,{method:'POST',auth:friendPhone,body:{}})).status,200);
    const db=catalog();
    try{
      assert.deepEqual(db.prepare('SELECT entry_id,contributor FROM album_items WHERE album_id=? ORDER BY position').all(album.id),[{entry_id:own,contributor:ownerId},{entry_id:theirs,contributor:friend.id}]);
      assert.deepEqual({...db.prepare('SELECT owner,contributed_by FROM entries WHERE id=?').get(theirs)},{owner:ownerId,contributed_by:friend.id});
    }finally{db.close();}
    assert.notEqual((await request('/uploads',{method:'POST',auth:friendPhone,body:{id:crypto.randomUUID(),albumId:album.id,name:'direct.jpg',size:4,mime:'image/jpeg'}})).status,201);
    assert.equal((await request('/uploads',{method:'POST',auth:friendPhone,body:{id:crypto.randomUUID(),albumShareId:shared.value.id,name:'notes.pdf',size:4,mime:'application/pdf'}})).status,400);
    for(const body of [{folderShareId:crypto.randomUUID()},{albumShareId:shared.value.id,contributor:ownerId},{albumShareId:shared.value.id,contributionRoot:crypto.randomUUID()}])scoped(await request('/uploads',{method:'POST',auth:friendPhone,body:{id:crypto.randomUUID(),name:'scoped.jpg',size:4,mime:'image/jpeg',...body}}));
    const pending=crypto.randomUUID();
    assert.equal((await request('/uploads',{method:'POST',auth:friendPhone,body:{id:pending,albumShareId:shared.value.id,name:'pending.jpg',size:4,mime:'image/jpeg'}})).status,201);
    assert.equal((await send(friendPhone,pending,'1234')).status,200);
    assert.equal((await request('/recipient-shares/'+shared.value.id,{method:'PATCH',body:{permission:'VIEW'}})).status,200);
    assert.notEqual((await request(`/uploads/${pending}/complete`,{method:'POST',auth:friendPhone,body:{}})).status,200);
    const after=catalog();try{assert.equal(after.prepare('SELECT 1 FROM entries WHERE id=?').get(pending),null);}finally{after.close();}
  }finally{cookie=ownerCookie;}
});

test('phone favourites are imported only after confirmed upload completion',async()=>{
  const {deviceSession}=await enroll('Favourite import');
  const db=catalog();
  try{await uploadFavouriteCases(db,ownerId,(path,body)=>request(path,{method:'POST',auth:deviceSession.secret,body}));}finally{db.close();}
});


test('self-hosted reserves pending upload names across phones without crossing owner or folder scope',async()=>{
  const {uploadNameReservationCases}=await import('./helpers/upload-name-reservation-cases');
  const {deviceSession:a}=await enroll('Name reservation A'),{deviceSession:b}=await enroll('Name reservation B');
  const db=catalog(),other=crypto.randomUUID(),secret='fixture-name-reservation-other';
  db.query("INSERT INTO users(id,email,password,role,created) VALUES(?,'name-reservation-other@example.test','unused','MEMBER',1)").run(other);
  db.query("INSERT INTO device_sessions(id,owner,secret_hash,platform,created) VALUES(?,?,?,'android',1)").run(crypto.randomUUID(),other,sha(secret));
  const send=auth=>(path,method,body)=>request(path,{auth,method,body});
  try{await uploadNameReservationCases(db,ownerId,'upload_sessions',send(a.secret),send(b.secret),send(secret));}finally{db.close();}
});


test('content fingerprints persist verified uploads across moves and remain own-account browser only',async()=>{
  const api=(path,method='GET',body?,headers={})=>fetch(base+'/api'+path,{method,headers:{Cookie:cookie,'X-Openbacky':'1','Content-Type':'application/json',...headers},body:body===undefined?undefined:body instanceof Uint8Array?body:JSON.stringify(body)});
  const id=await contentFingerprintCases(api,id=>{const db=catalog();assert.equal(db.query('SELECT COUNT(*) n FROM entry_content_fingerprints WHERE entry_id=?').get(id).n,1);db.exec("DELETE FROM upload_sessions WHERE status='complete'");db.close();});
  const {deviceSession}=await enroll();
  assert.equal((await request('/entries/'+id+'/fingerprint',{auth:deviceSession.secret})).status,403);
});


test('administrator browsing another space cannot read private content fingerprints',async()=>{
  const db=catalog(),other=crypto.randomUUID(),id=crypto.randomUUID();
  db.query("INSERT INTO users(id,email,password,role,created) VALUES(?,'fingerprint-other@example.test','unused','MEMBER',1)").run(other);
  db.query("INSERT INTO entries(id,owner,name,kind,size,mime,created,modified) VALUES(?,?,'foreign.jpg','file',12,'image/jpeg',1,1)").run(id,other);db.close();
  assert.equal((await request('/entries/'+id+'/fingerprint')).status,404);
  assert.equal((await request('/entries/'+id+'/fingerprint?space='+other)).status,403);
});

test('device background matching exposes only owned media metadata and checked fingerprints',async()=>{
  const {deviceMatchingCases}=await import('./helpers/device-matching-cases');
  const db=catalog(),other=crypto.randomUUID(),secret='matching-device-fixture';
  db.query("INSERT INTO users(id,email,password,role,created) VALUES(?,'matching-other@example.test','unused','MEMBER',1)").run(other);
  db.query("INSERT INTO device_sessions(id,owner,secret_hash,platform,created) VALUES(?,?,?,'android',1)").run(crypto.randomUUID(),ownerId,sha(secret));
  try{await deviceMatchingCases(db,ownerId,other,(path,method='GET',body)=>request(path,{method,body,auth:secret}));}finally{db.close();}
});


test('matching catalog and copy reads revoke a member connector grant immediately',async()=>{
  const db=catalog(),member=crypto.randomUUID(),connector=crypto.randomUUID(),entry=crypto.randomUUID(),secret='matching-member-device-fixture';
  db.query("INSERT INTO users(id,email,password,role,created) VALUES(?,'matching-member@example.test','unused','MEMBER',1)").run(member);
  db.query("INSERT INTO device_sessions(id,owner,secret_hash,platform,created) VALUES(?,?,?,'android',1)").run(crypto.randomUUID(),member,sha(secret));
  db.query("INSERT INTO connectors(id,owner,name,provider,bucket,prefix,region,credentials,created,checked) VALUES(?,?,'Fixture','s3','fixture','prefix','test','fixture-unopened',1,1)").run(connector,ownerId);
  db.query("INSERT INTO entries(id,owner,name,kind,size,mime,connector_id,created,modified) VALUES(?,?,'fixture.jpg','file',1,'image/jpeg',?,1,1)").run(entry,member,connector);
  db.query('INSERT INTO connector_access(connector_id,user_id) VALUES(?,?)').run(connector,member);
  try{
    assert.equal((await request('/device-sync/matches',{auth:secret})).value.entries[0].id,entry);
    db.query('DELETE FROM connector_access WHERE connector_id=?').run(connector);
    assert.deepEqual((await request('/device-sync/matches',{auth:secret})).value.entries,[]);
    for(const kind of ['status','fingerprint'])assert.equal((await request('/device-sync/matches/'+entry+'/'+kind,{auth:secret})).status,403);
  }finally{db.close();}
});
