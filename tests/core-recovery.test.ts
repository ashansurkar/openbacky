import {test,beforeAll,afterAll} from 'bun:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdtempSync,rmSync,existsSync,writeFileSync,readFileSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {randomUUID,createHash} from 'node:crypto';
import {Database} from 'bun:sqlite';
import {backup,restore} from '../server/recovery.ts';
import {SCHEMA_VERSION} from '../server/core.ts';
import {permits} from '../server/policy.ts';
import http from 'node:http';
import {libraryShareFixture} from './fixtures/library-shares';
import {checkLibraryFeed} from './fixtures/library-feed';
const directory=mkdtempSync(join(tmpdir(),'openbacky-recovery-'));
let child,base,cookie='',folder,file,token,activeData=directory;
async function start(data=directory){activeData=data;child=spawn(process.execPath,['server/index.ts'],{env:{...process.env,PORT:'0',HOST:'127.0.0.1',DATA_DIR:data,SETUP_TOKEN:'recovery-setup-long-enough-key'},stdio:['ignore','pipe','pipe']});await new Promise((resolve,reject)=>{let logs='';const timer=setTimeout(()=>reject(Error(logs)),10000);child.stderr.on('data',d=>logs+=d);child.stdout.on('data',d=>{logs+=d;const match=/listening on 127.0.0.1:(\d+)/.exec(String(d));if(match){base='http://127.0.0.1:'+match[1];clearTimeout(timer);resolve();}});child.once('exit',()=>{clearTimeout(timer);reject(Error(logs));});});}
async function stop(){if(child.exitCode!==null)return;await new Promise(resolve=>{child.once('exit',resolve);child.kill('SIGTERM');});}
async function request(path,method='GET',body=undefined,headers={},session=cookie){const response=await fetch(base+'/api'+path,{method,headers:{'X-Openbacky':'1',Cookie:session,...(typeof body==='object'&&!Buffer.isBuffer(body)?{'Content-Type':'application/json'}:{}),...headers},body:body===undefined?undefined:typeof body==='object'&&!Buffer.isBuffer(body)?JSON.stringify(body):body});const text=await response.text();let value;try{value=JSON.parse(text);}catch{value=text;}return {status:response.status,value,headers:response.headers};}
const sha=value=>createHash('sha256').update(value).digest('hex');
beforeAll(async()=>{await start();const auth=await request('/auth/setup','POST',{email:'recovery@example.com',password:'recovery-password',setupToken:'recovery-setup-long-enough-key'});assert.equal(auth.status,200);cookie=auth.headers.get('set-cookie').split(';')[0];});
afterAll(async()=>{await stop();rmSync(directory,{recursive:true,force:true});rmSync(directory+'-backup',{recursive:true,force:true});rmSync(directory+'-restored',{recursive:true,force:true});});
test('cursor pages survive insertions and reject a cursor from another context',async()=>{
  for(let i=0;i<5;i++)assert.equal((await request('/folders','POST',{name:'page-'+i})).status,201);
  const first=await request('/entries?limit=2');assert.equal(first.value.entries.length,2);assert.ok(first.value.nextCursor);
  await request('/folders','POST',{name:'inserted-between-pages'});
  const ids=first.value.entries.map(e=>e.id);let cursor=first.value.nextCursor;
  while(cursor){const next=await request('/entries?limit=2&cursor='+cursor);assert.equal(next.status,200);ids.push(...next.value.entries.map(e=>e.id));cursor=next.value.nextCursor;}
  assert.equal(ids.length,6);assert.equal(new Set(ids).size,6);
  assert.equal((await request('/entries?q=page&cursor='+first.value.nextCursor)).status,400);
  assert.equal((await request('/entries?limit=10000')).status,400);
});
test('checksums, part retry and server restart preserve durable upload offsets',async()=>{
  folder=(await request('/folders','POST',{name:'Recover me'})).value.entry;
  const id=randomUUID();assert.equal((await request('/uploads','POST',{id,name:'resumed.txt',size:11,parent:folder.id})).status,201);
  assert.equal((await request('/uploads/'+id,'PATCH','hello ',{'Upload-Offset':'0','Upload-Checksum':'0'.repeat(64)})).status,422);
  const part={'Upload-Offset':'0','Upload-Checksum':sha('hello ')};
  assert.equal((await request('/uploads/'+id,'PATCH','hello ',part)).value.offset,6);
  assert.equal((await request('/uploads/'+id,'PATCH','hello ',part)).value.offset,6);
  assert.equal((await request('/uploads/'+id+'/complete','POST')).status,409);
  assert.equal((await request('/upload?name=other.txt','PUT','danger',{'X-Upload-Id':id})).status,409);
  await stop();await start();assert.equal((await request('/uploads/'+id)).value.offset,6);
  assert.equal((await request('/uploads/'+id,'PATCH','world',{'Upload-Offset':'6','Upload-Checksum':sha('world')})).value.offset,11);
  file=(await request('/uploads/'+id+'/complete','POST')).value.entry;assert.equal(file.id,id);
  assert.equal((await request('/uploads/'+id+'/complete','POST')).value.entry.id,id);
  assert.equal((await request('/entries/'+id+'/download')).value,'hello world');
  assert.equal((await request('/uploads','POST',{id,name:'another-name.txt',size:11})).status,409);
  assert.equal((await request('/entries/'+id+'/download')).value,'hello world');
});
test('folder links dynamically enumerate, password sessions are scoped and downloads are controlled',async()=>{
  const share=await request('/shares','POST',{entryId:folder.id,hours:24,password:'family-only',allowDownload:false});assert.equal(share.status,201);token=share.value.path.split('/').at(-1);
  assert.equal((await request('/public/'+token,'GET',undefined,{},'')).status,401);
  assert.equal((await request('/public/'+token+'/unlock','POST',{password:'incorrect'},{},'')).status,401);
  const unlock=await request('/public/'+token+'/unlock','POST',{password:'family-only'},{},'');assert.equal(unlock.status,200);
  const scoped=unlock.headers.get('set-cookie').split(';')[0];assert.match(unlock.headers.get('set-cookie'),/HttpOnly/);
  const content=await request('/public/'+token,'GET',undefined,{},scoped);assert.equal(content.value.entries[0].name,'resumed.txt');
  assert.equal(content.value.owner,undefined);assert.equal(content.value.entries[0].object_key,undefined);
  assert.equal((await request('/public/'+token+'/download?entry='+file.id,'GET',undefined,{},scoped)).status,403);
  const outsider=(await request('/folders','POST',{name:'Private'})).value.entry;
  assert.equal((await request('/public/'+token+'?entry='+outsider.id,'GET',undefined,{},scoped)).status,404);
  const added=await request('/folders','POST',{name:'Newly shared',parent:folder.id});
  assert.equal((await request('/public/'+token,'GET',undefined,{},scoped)).value.entries.length,2);
  await request('/entries/'+added.value.entry.id,'PATCH',{parent:null});
  assert.equal((await request('/public/'+token+'?entry='+added.value.entry.id,'GET',undefined,{},scoped)).status,404);
  await request('/shares/'+share.value.id,'DELETE');
  assert.equal((await request('/public/'+token,'GET',undefined,{},scoped)).status,404);
});
test('trash hides descendants, retains bytes and restores hierarchy without restoring links',async()=>{
  const share=await request('/shares','POST',{entryId:file.id,hours:1});const link=share.value.path.split('/').at(-1);
  assert.equal((await request('/entries/'+folder.id,'DELETE')).status,200);
  assert.equal((await request('/entries/'+file.id+'/download')).status,404);
  assert.ok(existsSync(join(directory,'blobs',file.id)));
  assert.equal((await request('/trash/'+file.id+'/restore','POST')).status,409);
  assert.equal((await request('/trash/'+folder.id+'/restore','POST')).status,200);
  assert.equal((await request('/entries?parent='+folder.id)).value.entries[0].id,file.id);
  assert.equal((await request('/public/'+link,'GET',undefined,{},'')).status,404);
  await request('/entries/'+folder.id,'DELETE');
  await request('/folders','POST',{name:folder.name});
  assert.equal((await request('/trash/'+folder.id+'/restore','POST')).status,409);
  assert.equal((await request('/trash')).value.entries.some(e=>e.id===folder.id),true);
});
test('emptying trash permanently deletes every trashed root',async()=>{
  const first=(await request('/folders','POST',{name:'Empty me first'})).value.entry;
  const second=(await request('/folders','POST',{name:'Empty me second'})).value.entry;
  await request('/entries/'+first.id,'DELETE');await request('/entries/'+second.id,'DELETE');
  const emptied=await request('/trash','DELETE');assert.equal(emptied.status,200);assert.ok(emptied.value.deleted>=2);
  assert.equal((await request('/trash')).value.entries.length,0);
  assert.equal((await request('/trash/'+first.id+'/restore','POST')).status,404);
  folder=(await request('/folders','POST',{name:'Backup trash fixture'})).value.entry;
  await request('/entries/'+folder.id,'DELETE');
});
test('activity identifies retained files and albums without exposing another space',async()=>{
  const own=(await request('/folders','POST',{name:'Activity named folder'})).value.entry;
  await request('/entries/'+own.id,'PATCH',{name:'Activity renamed folder'});
  const album=(await request('/albums','POST',{title:'Activity named album'})).value.album;
  const events=(await request('/activity')).value.events;
  assert.ok(events.some(event=>event.target===own.id&&event.target_name==='Activity renamed folder'));
  assert.ok(events.some(event=>event.target===album.id&&event.target_name==='Activity named album'));
  const user=(await request('/users','POST',{email:'activity-member@example.test',displayName:'Activity member',role:'MEMBER'})).value;
  const db=new Database(join(directory,'openbacky.sqlite'));try{db.prepare('INSERT INTO activity(actor,space,action,target,time,outcome,request_id) VALUES(?,?,?,?,?,?,?)').run(user.id,user.id,'PATCH /api/entries/[entry]',own.id,Date.now(),'success','synthetic-foreign-reference');}finally{db.close();}
  const foreign=(await request('/activity?all=1')).value.events.find(event=>event.request_id==='synthetic-foreign-reference');assert.equal(foreign.target_name,null);
});
test('security activity contains references but no credentials or public tokens',async()=>{
  const events=await request('/activity?all=1');assert.equal(events.status,200);
  assert.ok(events.value.events.some(e=>e.action==='POST /api/shares'));
  const text=JSON.stringify(events.value);for(const secret of ['family-only',token,'recovery-password'])assert.ok(!text.includes(secret));
  assert.ok(events.value.events.every(e=>e.request_id));
  assert.equal((await request('/ready')).value.ready,true);
  assert.equal((await request('/operations')).status,200);
});
test('album grants deny unknown actions and prevent contributor removal of another member’s item',()=>{
  const actor={id:'contributor',role:'MEMBER'},album={owner:'owner'},entry={owner:'other'};
  const context={actor,album,entry,grant:'CONTRIBUTE'};
  assert.equal(permits({...context,action:'contribute'}),true);
  for(const action of ['manage-grants','delete-album','remove-item','invented'])assert.equal(permits({...context,action}),false);
  assert.equal(permits({...context,entry:{owner:actor.id},action:'remove-item'}),true);
  assert.equal(permits({...context,actor:{...actor,disabled:1},action:'view'}),false);
  assert.equal(permits({...context,actor:{id:'admin',role:'ADMIN'},grant:null,action:'view'}),false);
});
test('album links recheck membership and removed items vanish immediately',async()=>{
  const album=(await request('/albums','POST',{title:'Shared memories'})).value.album;
  const upload=await request('/upload?name=album.jpg','PUT','album bytes',{'X-Upload-Id':randomUUID(),'Content-Type':'image/jpeg'});const entry=upload.value.entry;
  assert.equal((await request('/albums/'+album.id+'/items','POST',{entryId:entry.id})).status,201);
  const privateAlbum=await request('/albums/'+album.id);assert.equal(privateAlbum.value.album.permission,'OWNER');assert.equal(privateAlbum.value.album.item_count,1);
  const share=await request('/shares','POST',{albumId:album.id,hours:24});assert.equal(share.status,201,JSON.stringify(share.value));const link=share.value.path.split('/').at(-1);
  const listing=await request('/public/'+link,'GET',undefined,{},'');assert.equal(listing.value.type,'album');assert.equal(listing.value.entries[0].name,'album.jpg');
  assert.equal((await request('/public/'+link+'/download?entry='+entry.id,'GET',undefined,{},'')).value,'album bytes');
  await request('/albums/'+album.id+'/items/'+entry.id,'DELETE');
  assert.equal((await request('/public/'+link+'/download?entry='+entry.id,'GET',undefined,{},'')).status,404);
});
test('real album routes enforce contributor, viewer, disabled-user and password-scope boundaries',async()=>{
  const created=await request('/users','POST',{email:'contributor@example.com'});assert.equal(created.status,201);
  const login=await request('/auth/login','POST',{email:'contributor@example.com',password:created.value.temporaryPassword},{},'');
  let member=login.headers.get('set-cookie').split(';')[0];
  const changed=await request('/auth/password','POST',{currentPassword:created.value.temporaryPassword,newPassword:'new-contributor-password'},{},member);member=changed.headers.get('set-cookie').split(';')[0];
  const album=(await request('/albums','POST',{title:'Permission boundaries'})).value.album;
  const ownerAvatar=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=','base64');
  assert.equal((await request('/profile/avatar','PUT',ownerAvatar,{'Content-Type':'image/png'})).status,200);
  assert.equal((await request('/avatars/'+album.owner,'GET',undefined,{},member)).status,404);
  assert.equal((await request('/albums/'+album.id,'GET',undefined,{},member)).status,403);
  assert.equal((await request('/albums/'+album.id+'/grants','PUT',{userId:created.value.id,permission:'CONTRIBUTE'})).status,200);
  assert.equal((await request('/avatars/'+album.owner,'GET',undefined,{},member)).status,200);
  const contributors=(await request('/albums/'+album.id)).value.contributors;
  assert.deepEqual(contributors.map(person=>person.id),[album.owner,created.value.id]);
  assert.equal(contributors[1].initials,'CO');
  assert.ok(!JSON.stringify(contributors).includes('contributor@example.com'));
  const own=(await request('/upload?name=contributed.jpg','PUT','member content',{'X-Upload-Id':randomUUID(),'Content-Type':'image/jpeg'},member)).value.entry;
  assert.equal((await request('/albums/'+album.id+'/items','POST',{entryId:own.id},{},member)).status,201);
  assert.equal((await request('/albums/'+album.id+'/grants','PUT',{userId:created.value.id,permission:'MANAGE'},{},member)).status,403);
  assert.equal((await request('/albums/'+album.id,'DELETE',undefined,{},member)).status,403);
  const adminFile=(await request('/upload?name=admin-album.jpg','PUT','admin content',{'X-Upload-Id':randomUUID(),'Content-Type':'image/jpeg'})).value.entry;
  await request('/albums/'+album.id+'/items','POST',{entryId:adminFile.id});
  assert.equal((await request('/albums/'+album.id+'/items/'+adminFile.id,'DELETE',undefined,{},member)).status,403);
  await request('/albums/'+album.id+'/grants','PUT',{userId:created.value.id,permission:'VIEW'});
  assert.deepEqual((await request('/albums/'+album.id)).value.contributors.map(person=>person.id),[album.owner]);
  assert.equal((await request('/albums/'+album.id+'/items','POST',{entryId:own.id},{},member)).status,403);
  assert.equal((await request('/albums/'+album.id+'/items/'+adminFile.id+'/download','GET',undefined,{},member)).value,'admin content');
  assert.equal((await request('/albums/'+album.id,'GET',undefined,{},member)).value.album.allow_download,true);
  assert.equal((await request('/albums/'+album.id+'/grants','PUT',{userId:created.value.id,permission:'VIEW',allowDownload:'no'})).status,400);
  assert.equal((await request('/albums/'+album.id+'/grants','PUT',{userId:created.value.id,permission:'VIEW',allowDownload:false})).status,200);
  assert.equal((await request('/albums/'+album.id,'GET',undefined,{},member)).value.album.allow_download,false);
  assert.equal((await request('/albums/'+album.id+'/items/'+adminFile.id+'/media','GET',undefined,{},member)).status,200);
  assert.equal((await request('/albums/'+album.id+'/items/'+adminFile.id+'/download','GET',undefined,{},member)).status,403);
  assert.equal((await request('/albums/'+album.id+'/items/'+adminFile.id+'/copy','POST',{}, {},member)).status,403);
  assert.equal((await request('/albums/'+album.id+'/grants','PUT',{userId:created.value.id,permission:'CONTRIBUTE'})).status,200);
  assert.equal((await request('/albums/'+album.id+'/items/'+adminFile.id+'/download','GET',undefined,{},member)).status,403,'Changing role must preserve the export setting');
  assert.equal((await request('/albums/'+album.id+'/grants','PUT',{userId:created.value.id,permission:'VIEW',allowDownload:true})).status,200);
  assert.equal((await request('/albums/'+album.id+'/items/'+adminFile.id+'/download','GET',undefined,{},member)).status,200);
  const saved=await request('/albums/'+album.id+'/items/'+adminFile.id+'/copy','POST',{name:'my-album-copy.jpg'}, {},member);
  assert.equal(saved.status,201,JSON.stringify(saved.value));
  assert.equal(saved.value.entry.owner,created.value.id);
  assert.equal((await request('/entries/'+saved.value.entry.id+'/download','GET',undefined,{},member)).value,'admin content');
  assert.equal((await request('/avatars/'+album.owner,'GET',undefined,{},member)).status,200);
  await request('/albums/'+album.id+'/grants','PUT',{userId:created.value.id,permission:null});
  assert.equal((await request('/avatars/'+album.owner,'GET',undefined,{},member)).status,404);
  const first=await request('/shares','POST',{albumId:album.id,hours:24,password:'one-password'}),second=await request('/shares','POST',{albumId:album.id,hours:24,password:'two-password'});
  const token1=first.value.path.split('/').at(-1),token2=second.value.path.split('/').at(-1);
  const unlock=await request('/public/'+token1+'/unlock','POST',{password:'one-password'},{},'');const scoped=unlock.headers.get('set-cookie').split(';')[0];
  assert.equal((await request('/public/'+token2,'GET',undefined,{},scoped)).status,401);
  for(let i=0;i<5;i++)assert.equal((await request('/public/'+token2+'/unlock','POST',{password:'wrong'},{},'')).status,401);
  assert.equal((await request('/public/'+token2+'/unlock','POST',{password:'two-password'},{},'')).status,429);
  await request('/users/'+created.value.id,'PATCH',{disabled:true});
  assert.equal((await request('/albums/'+album.id,'GET',undefined,{},member)).status,401);
  const listing=await request('/public/'+token1,'GET',undefined,{},scoped);assert.equal(listing.value.entries.some(e=>e.id===own.id),false);
});
test('replacement sessions resume while retaining the original and reject stale replacements',async()=>{
  const old=(await request('/upload?name=replace.txt','PUT','old bytes',{'X-Upload-Id':randomUUID()})).value.entry;
  const share=await request('/shares','POST',{entryId:old.id,hours:0});assert.equal(share.status,201);assert.equal(share.value.expires,0);
  const link=share.value.path.split('/').at(-1);
  assert.equal((await request('/public/'+link+'/download','GET',undefined,{},'')).value,'old bytes');
  const id=randomUUID(),input={id,name:'replace.txt',size:9,overwrite:true};
  assert.equal((await request('/uploads','POST',input)).value.replacing,true);
  assert.equal((await request('/uploads','POST',{...input,id:randomUUID()})).status,409);
  assert.equal((await request('/upload?name=replace.txt&overwrite=1','PUT','conflict',{'X-Upload-Id':randomUUID()})).status,409);
  await request('/uploads/'+id,'PATCH','new ',{'Upload-Offset':'0','Upload-Checksum':sha('new ')});
  await stop();await start();
  assert.equal((await request('/entries/'+old.id+'/download')).value,'old bytes');
  assert.equal((await request('/uploads','POST',input)).value.offset,4);
  await request('/uploads/'+id,'PATCH','bytes',{'Upload-Offset':'4','Upload-Checksum':sha('bytes')});
  const completed=await request('/uploads/'+id+'/complete','POST');assert.equal(completed.status,200);assert.equal(completed.value.replaced,true);
  assert.equal((await request('/entries/'+id+'/download')).value,'new bytes');
  assert.equal((await request('/public/'+link,'GET',undefined,{},'')).status,404);
  const stale=randomUUID();await request('/uploads','POST',{id:stale,name:'replace.txt',size:1,overwrite:true});
  await request('/uploads/'+stale,'PATCH','x',{'Upload-Offset':'0','Upload-Checksum':sha('x')});
  await request('/entries/'+id,'PATCH',{name:'renamed-original.txt'});
  assert.equal((await request('/uploads/'+stale+'/complete','POST')).status,409);
  assert.equal((await request('/entries/'+id+'/download')).value,'new bytes');
  await request('/uploads/'+stale,'DELETE');await request('/operations/retry','POST');
  assert.equal((await request('/uploads/'+stale)).status,404);
});
test('non-expiring password links still require scoped sessions and obey revocation',async()=>{
  const entry=(await request('/upload?name=never.txt','PUT','forever',{'X-Upload-Id':randomUUID()})).value.entry;
  const share=await request('/shares','POST',{entryId:entry.id,hours:0,password:'until-revoked'});assert.equal(share.status,201);
  const link=share.value.path.split('/').at(-1);
  assert.equal((await request('/public/'+link,'GET',undefined,{},'')).status,401);
  const unlocked=await request('/public/'+link+'/unlock','POST',{password:'until-revoked'},{},'');assert.equal(unlocked.status,200);
  const scoped=unlocked.headers.get('set-cookie').split(';')[0];
  assert.equal((await request('/public/'+link+'/download','GET',undefined,{},scoped)).value,'forever');
  await request('/shares/'+share.value.id,'DELETE');
  assert.equal((await request('/public/'+link+'/download','GET',undefined,{},scoped)).status,404);
});
test('repeated media interruption reaches the persisted retry cap while originals remain accessible',async()=>{
  const entry=(await request('/upload?name=damaged.png','PUT','not an image',{'X-Upload-Id':randomUUID()})).value.entry;
  await stop();const db=new Database(join(directory,'openbacky.sqlite'));
  db.prepare("UPDATE media_jobs SET status='processing',attempts=3 WHERE entry_id=?").run(entry.id);db.close();
  await start();
  const failure=(await request('/operations')).value.previewFailures.find(job=>job.entry_id===entry.id);
  assert.equal(failure.attempts,3);assert.match(failure.error,/interrupted/);
  const operation=(await request('/operations')).value.previewItems.find(job=>job.entry_id===entry.id);
  assert.equal(operation.name,'damaged.png');assert.equal(operation.status,'failed');assert.match(operation.error,/interrupted/);
  assert.equal((await request('/entries/'+entry.id+'/download')).value,'not an image');
  assert.equal((await request('/operations/previews/'+entry.id+'/retry','POST',undefined,{},'')).status,401);
  assert.equal((await request('/operations/previews/'+entry.id+'/retry','POST')).status,202);
  assert.equal((await request('/operations')).value.previewFailures.some(job=>job.entry_id===entry.id),false);
  assert.equal((await request('/entries/'+entry.id+'/download')).value,'not an image');
  assert.ok((await request('/activity?all=1')).value.events.some(event=>event.action==='POST /api/operations/previews/[entry]/retry'&&event.target===entry.id));
});
test('administrators can queue a bounded failed-preview batch without changing originals',async()=>{
  const entry=(await request('/upload?name=batch-damaged.png','PUT','original bytes',{'X-Upload-Id':randomUUID()})).value.entry;
  await stop();const db=new Database(join(directory,'openbacky.sqlite'));
  // Remove jobs left by the earlier interruption test so the batch count is isolated.
  db.prepare('DELETE FROM media_jobs WHERE entry_id!=?').run(entry.id);
  db.prepare("UPDATE media_jobs SET status='failed',attempts=3,error='Interrupted' WHERE entry_id=?").run(entry.id);db.close();await start();
  assert.equal((await request('/operations/previews/retry-failed','POST',undefined,{},'')).status,401);
  const result=await request('/operations/previews/retry-failed','POST');
  assert.equal(result.status,202);assert.equal(result.value.queued,1);assert.equal(result.value.limit,20);
  assert.equal((await request('/entries/'+entry.id+'/download')).value,'original bytes');
  assert.ok((await request('/activity?all=1')).value.events.some(event=>event.action==='POST /api/operations/previews/retry-failed'));
});
test('member pagination stays bounded and rejects invalid JSON bodies',async()=>{
  const first=await request('/users?limit=1');assert.equal(first.status,200);assert.equal(first.value.users.length,1);assert.ok(first.value.nextCursor);
  assert.equal(first.value.connectors,undefined);
  const second=await request('/users?limit=1&cursor='+first.value.nextCursor);assert.equal(second.status,200);assert.equal(second.value.users.length,1);assert.notEqual(first.value.users[0].id,second.value.users[0].id);
  for(const value of ['null','[]','1','"text"'])assert.equal((await request('/folders','POST',value,{'Content-Type':'application/json'})).status,400);
});
test('an administrator demoted during a slow request cannot change another account',async()=>{
  const created=await request('/users','POST',{email:'slow-admin@example.com',role:'ADMIN'});
  const signed=await request('/auth/login','POST',{email:'slow-admin@example.com',password:created.value.temporaryPassword},{},'');
  const temporary=signed.headers.get('set-cookie').split(';')[0];
  const changed=await request('/auth/password','POST',{currentPassword:created.value.temporaryPassword,newPassword:'slow-admin-new-password'},{},temporary);
  const pendingCookie=changed.headers.get('set-cookie').split(';')[0],owner=(await request('/auth/status')).value.user.id;
  const encoded=JSON.stringify({disabled:true});
  let pending;
  const response=new Promise((resolve,reject)=>{
    pending=http.request(base+'/api/users/'+owner,{method:'PATCH',headers:{'X-Openbacky':'1',Cookie:pendingCookie,'Content-Type':'application/json','Content-Length':Buffer.byteLength(encoded)}},res=>{res.resume();res.once('end',()=>resolve(res.statusCode));});
    pending.once('error',reject);pending.write(encoded.slice(0,1));
  });
  try{
    await new Promise(resolve=>setTimeout(resolve,30));
    assert.equal((await request('/users/'+created.value.id,'PATCH',{role:'MEMBER'})).status,200);
    pending.end(encoded.slice(1));assert.equal(await response,401);
    assert.equal((await request('/auth/status')).value.user.id,owner);
  }finally{pending.destroy();}
});
test('preview failures page beyond 100 and survive removal between pages',async()=>{
  const owner=(await request('/auth/status')).value.user.id,ids=Array.from({length:105},()=>randomUUID());
  await stop();const db=new Database(join(directory,'openbacky.sqlite'));
  for(const [i,id] of ids.entries()){
    db.prepare("INSERT INTO entries(id,owner,name,kind,mime,created,modified) VALUES(?,?,?,'file','image/png',1,1)").run(id,owner,'pagination-'+i+'.png');
    db.prepare("INSERT INTO media_jobs(entry_id,status,attempts,error) VALUES(?,'failed',3,'Preview could not be generated.')").run(id);
  }
  db.close();await start();
  try{
    assert.equal((await request('/operations','GET',undefined,{},'')).status,401);
    assert.equal((await request('/operations?limit=201')).status,400);
    assert.equal((await request('/operations?cursor=invalid')).status,400);
    const first=(await request('/operations')).value;assert.equal(first.previewFailures.length,100);assert.ok(first.previewNextCursor);
    assert.equal(first.previewFailures[0].object_key,undefined);assert.equal(first.previewFailures[0].page_key,undefined);
    await request('/entries/'+ids[0],'DELETE');
    const found=first.previewFailures.map(item=>item.entry_id);let cursor=first.previewNextCursor;
    while(cursor){const result=await request('/operations?cursor='+cursor);assert.equal(result.status,200);found.push(...result.value.previewFailures.map(item=>item.entry_id));cursor=result.value.previewNextCursor;}
    assert.equal(new Set(found).size,found.length);for(const id of ids)assert.ok(found.includes(id));
    assert.equal((await request('/operations')).value.previewFailures.some(item=>item.entry_id===ids[0]),false);
    const foreignCursor=(await request('/entries?limit=1')).value.nextCursor;
    assert.equal((await request('/operations?cursor='+foreignCursor)).status,400);
  }finally{
    await stop();const cleanup=new Database(join(directory,'openbacky.sqlite'));cleanup.exec('PRAGMA foreign_keys=ON');for(const id of ids){cleanup.prepare('DELETE FROM media_jobs WHERE entry_id=?').run(id);cleanup.prepare('DELETE FROM entries WHERE id=?').run(id);}cleanup.close();await start();
  }
});

test('album and item reactions persist idempotently and are removed with membership',async()=>{
  const album=(await request('/albums','POST',{title:'Reaction checks'})).value.album;
  const entry=(await request('/upload?name=reaction.jpg','PUT','original',{'X-Upload-Id':randomUUID(),'Content-Type':'image/jpeg'})).value.entry;
  await request('/albums/'+album.id+'/items','POST',{entryId:entry.id});
  const path='/albums/'+album.id+'/reactions?entry='+entry.id;
  for(let i=0;i<2;i++)assert.equal((await request(path,'PUT',{reaction:'❤️'})).status,200);
  assert.deepEqual((await request(path)).value.reactions,[{reaction:'❤️',count:1,mine:1}]);
  assert.equal((await request(path,'PUT',{reaction:'😂'})).status,200);
  assert.deepEqual((await request(path)).value.reactions,[{reaction:'😂',count:1,mine:1}]);
  const family='👩🏽‍❤️‍💋‍👨🏻';assert.equal((await request(path,'PUT',{reaction:family})).status,200);
  assert.deepEqual((await request(path)).value.reactions,[{reaction:family,count:1,mine:1}]);
  assert.deepEqual((await request('/albums/'+album.id)).value.entries[0].reaction_summaries,[{reaction:family,count:1}]);
  assert.equal((await request(path,'PUT',{reaction:'unknown'})).status,400);
  await stop();await start();assert.deepEqual((await request(path)).value.reactions,[{reaction:family,count:1,mine:1}]);
  await request('/albums/'+album.id+'/items/'+entry.id,'DELETE');assert.equal((await request(path)).status,404);
  await request('/albums/'+album.id+'/items','POST',{entryId:entry.id});assert.deepEqual((await request(path)).value.reactions,[]);
  assert.equal((await request('/entries/'+entry.id+'/download')).value,'original');
});

test('folder contributions preserve ownership and role changes revoke resumed writes',async()=>{
 const created=await request('/users','POST',{email:'folder-contributor@example.test',role:'MEMBER'});assert.equal(created.status,201);
 const login=await request('/auth/login','POST',{email:'folder-contributor@example.test',password:created.value.temporaryPassword},{},'');let memberCookie=login.headers.get('set-cookie').split(';')[0];
 const passwordChange=await request('/auth/password','POST',{currentPassword:created.value.temporaryPassword,newPassword:'new-folder-password'},{},memberCookie);assert.equal(passwordChange.status,200);memberCookie=passwordChange.headers.get('set-cookie').split(';')[0];
 const member=(await request('/auth/status','GET',undefined,{},memberCookie)).value.user;
 const root=(await request('/folders','POST',{name:'Contributed folder'})).value.entry;
 const share=await request('/recipient-shares','POST',{entryId:root.id,username:member.username,permission:'CONTRIBUTE'});assert.equal(share.status,201);
 const id=randomUUID();assert.equal((await request('/uploads','POST',{id,name:'contributed.txt',size:0,folderShareId:share.value.id},{},memberCookie)).status,201);
 const completed=await request('/uploads/'+id+'/complete','POST',undefined,{},memberCookie);assert.equal(completed.status,200);
 const listing=await request('/received/'+share.value.id,'GET',undefined,{},memberCookie);assert.equal(listing.value.entries[0].canRemove,true);
 assert.equal((await request('/received/'+share.value.id+'/items/'+id,'PATCH',{name:'forbidden.txt'},{},memberCookie)).status,403);
 assert.equal((await request('/received/'+share.value.id+'/items/'+id,'DELETE',undefined,{},memberCookie)).status,200);
 assert.equal((await request('/trash')).value.entries.some(entry=>entry.id===id),true);
 const pending=randomUUID();assert.equal((await request('/uploads','POST',{id:pending,name:'unfinished.txt',size:1,folderShareId:share.value.id},{},memberCookie)).status,201);
 assert.equal((await request('/recipient-shares/'+share.value.id,'PATCH',{permission:'VIEW'})).status,200);
 assert.equal((await request('/uploads/'+pending+'/complete','POST',undefined,{},memberCookie)).status,404);
 assert.equal((await request('/recipient-shares/'+share.value.id,'PATCH',{permission:'MANAGE'},{},memberCookie)).status,404);
});

test('inherited folder access prevents a second account share of a descendant file',async()=>{
 const member=(await request('/users','POST',{email:'inherited-file@example.test',role:'MEMBER'})).value;
 const other=(await request('/users','POST',{email:'other-file-share@example.test',role:'MEMBER'})).value;
 const root=(await request('/folders','POST',{name:'Inherited root'})).value.entry;
 const child=(await request('/folders','POST',{name:'Inherited child',parent:root.id})).value.entry;
 const fileId=randomUUID();assert.equal((await request('/uploads','POST',{id:fileId,name:'nested.txt',size:0,parent:child.id})).status,201);
 assert.equal((await request('/uploads/'+fileId+'/complete','POST')).status,200);
 const folderShare=await request('/recipient-shares','POST',{entryId:root.id,recipientId:member.id,permission:'VIEW',allowDownload:false,hours:1});assert.equal(folderShare.status,201);
 const inherited=await request('/files/'+fileId+'/inherited-access');assert.equal(inherited.status,200);
 assert.deepEqual(inherited.value.shares.map(share=>({recipient:share.recipient,folder:share.folder_name,permission:share.permission,download:share.allow_download})),[{recipient:member.id,folder:'Inherited root',permission:'VIEW',download:0}]);
 assert.equal((await request('/recipient-shares','POST',{entryId:fileId,recipientId:member.id,permission:'VIEW',allowDownload:true,hours:0})).status,409);
 assert.equal((await request('/recipient-shares','POST',{entryId:fileId,recipientId:other.id,permission:'VIEW',hours:0})).status,201);
 assert.equal((await request('/shares','POST',{entryId:fileId,hours:1,allowDownload:true})).status,201);
 const login=await request('/auth/login','POST',{email:'inherited-file@example.test',password:member.temporaryPassword},{},'');
 assert.equal((await request('/files/'+fileId+'/inherited-access','GET',undefined,{},login.headers.get('set-cookie').split(';')[0])).status,403);
 assert.equal((await request('/recipient-shares/'+folderShare.value.id,'DELETE')).status,200);
 assert.deepEqual((await request('/files/'+fileId+'/inherited-access')).value.shares,[]);
 assert.equal((await request('/recipient-shares','POST',{entryId:fileId,recipientId:member.id,permission:'VIEW',allowDownload:true,hours:0})).status,201);
});

test('album upload destination persists and routes new uploads into the chosen folder',async()=>{
 const destination=(await request('/folders','POST',{name:'Album destination'})).value.entry,album=(await request('/albums','POST',{title:'Folder album'})).value.album;
 assert.equal((await request('/albums/'+album.id,'PATCH',{uploadConnectorId:null,uploadParentId:'missing'})).status,400);
 const changed=await request('/albums/'+album.id,'PATCH',{uploadConnectorId:null,uploadParentId:destination.id});assert.equal(changed.status,200);assert.equal(changed.value.album.upload_parent_name,'Album destination');
 assert.equal((await request('/uploads','POST',{id:randomUUID(),albumId:album.id,name:'camera.ARW',size:1,mime:''})).status,201);
 assert.equal((await request('/uploads','POST',{id:randomUUID(),albumId:album.id,name:'capture.cap',size:1,mime:'application/vnd.tcpdump.pcap'})).status,400);
 const id=randomUUID(),started=await request('/uploads','POST',{id,albumId:album.id,parent:null,name:'folder-photo.jpg',size:0,mime:'image/jpeg'});assert.equal(started.status,201);assert.equal(started.value.parent,destination.id);
 const completed=await request('/uploads/'+id+'/complete','POST');assert.equal(completed.status,200);assert.equal(completed.value.entry.parent,destination.id);
 assert.equal((await request('/entries?parent='+destination.id)).value.entries.some(entry=>entry.id===id),true);
 assert.equal((await request('/entries/'+destination.id,'DELETE',{permanent:true})).status,200);
 assert.equal((await request('/uploads','POST',{id:randomUUID(),albumId:album.id,name:'blocked.jpg',size:0,mime:'image/jpeg'})).status,404);
 assert.equal((await request('/albums/'+album.id,'PATCH',{uploadConnectorId:null,uploadParentId:null})).status,200);
});

test('external account album contributions stay owner-funded and revoke immediately',async()=>{
 const created=await request('/users','POST',{email:'album-recipient@example.test',role:'MEMBER'});assert.equal(created.status,201);
 const login=await request('/auth/login','POST',{email:'album-recipient@example.test',password:created.value.temporaryPassword},{},'');let memberCookie=login.headers.get('set-cookie').split(';')[0];
 const passwordChange=await request('/auth/password','POST',{currentPassword:created.value.temporaryPassword,newPassword:'new-album-password'},{},memberCookie);assert.equal(passwordChange.status,200);memberCookie=passwordChange.headers.get('set-cookie').split(';')[0];
 const member=(await request('/auth/status','GET',undefined,{},memberCookie)).value.user,album=(await request('/albums','POST',{title:'Account contributions'})).value.album;
 const shared=await request('/recipient-shares','POST',{albumId:album.id,username:member.username,permission:'CONTRIBUTE',allowDownload:false});assert.equal(shared.status,201);
 assert.equal((await request('/uploads','POST',{id:randomUUID(),albumShareId:shared.value.id,name:'camera.NEF',size:1,mime:'application/octet-stream'},{},memberCookie)).status,201);
 const id=randomUUID();assert.equal((await request('/uploads','POST',{id,albumShareId:shared.value.id,name:'account-photo.jpg',size:0,mime:'image/jpeg'},{},memberCookie)).status,201);
 assert.equal((await request('/uploads/'+id+'/complete','POST',undefined,{},memberCookie)).status,200);
 const listing=await request('/received/'+shared.value.id,'GET',undefined,{},memberCookie);assert.equal(listing.value.entries[0].canRemove,true);
 assert.equal((await request('/received/'+shared.value.id+'/items/'+id,'DELETE',undefined,{},memberCookie)).status,200);
 assert.equal((await request('/trash')).value.entries.some(entry=>entry.id===id),true);
 assert.equal((await request('/recipient-shares/'+shared.value.id,'PATCH',{permission:'VIEW'})).status,200);
 assert.equal((await request('/uploads','POST',{id:randomUUID(),albumShareId:shared.value.id,name:'blocked.jpg',size:0,mime:'image/jpeg'},{},memberCookie)).status,403);
 assert.equal((await request('/recipient-shares/'+shared.value.id,'PATCH',{permission:'MANAGE'})).status,400);
});

test('private tags, indexed search and inbox survive restart without crossing accounts',async()=>{
 const id=randomUUID();assert.equal((await request('/uploads','POST',{id,name:'indexed-note.txt',size:0})).status,201);assert.equal((await request('/uploads/'+id+'/complete','POST')).status,200);
 const tags=await request('/organization/tags?entry='+id,'POST',{name:'Keepsake'});assert.equal(tags.status,200);const tag=tags.value.tags[0];
 assert.equal((await request('/search?q=keepsake')).value.results.some(item=>item.id===id),true);
 await stop();await start();assert.equal((await request('/search?tag='+tag.id)).value.results.some(item=>item.id===id),true);
 assert.equal((await request('/organization/tags/'+tag.id+'?entry='+id,'PATCH',{name:'Archive'})).status,200);
 assert.equal((await request('/search?q=keepsake')).value.results.length,0);
 await request('/entries/'+id,'DELETE');assert.equal((await request('/search?q=archive')).value.results.some(item=>item.id===id),false);
 assert.equal((await request('/notifications?limit=2')).status,200);
});

test('completion retries recover a renamed original after failed publication and server restart',async()=>{
  const id=randomUUID(),bytes='recovered bytes';
  assert.equal((await request('/uploads','POST',{id,name:'publication-boundary.txt',size:bytes.length})).status,201);
  assert.equal((await request('/uploads/'+id,'PATCH',bytes,{'Upload-Offset':'0','Upload-Checksum':sha(bytes)})).status,200);
  const sql=new Database(join(activeData,'openbacky.sqlite'));
  sql.exec(`CREATE TRIGGER fixture_publication_failure BEFORE INSERT ON entries WHEN NEW.id='${id}' BEGIN SELECT RAISE(ABORT,'Synthetic publication interruption'); END;`);
  sql.close();
  assert.equal((await request('/uploads/'+id+'/complete','POST')).status,500);
  assert.equal((await request('/entries/'+id+'/download')).status,404);
  assert.equal(existsSync(join(activeData,'uploads',id)),false);assert.equal(readFileSync(join(activeData,'blobs',id),'utf8'),bytes);
  await stop();const repaired=new Database(join(activeData,'openbacky.sqlite'));repaired.exec('DROP TRIGGER fixture_publication_failure');repaired.close();await start(activeData);
  assert.equal((await request('/uploads/'+id+'/complete','POST')).status,200);
  await stop();await start(activeData);
  assert.equal((await request('/uploads/'+id+'/complete','POST')).value.entry.id,id);
  assert.equal((await request('/entries/'+id+'/download')).value,bytes);
  const verified=new Database(join(activeData,'openbacky.sqlite'));
  assert.equal(verified.query('SELECT COUNT(*) n FROM entries WHERE id=?').get(id).n,1);
  assert.equal(verified.query('SELECT status FROM upload_sessions WHERE id=?').get(id).status,'complete');verified.close();
});

test('offline backup captures WAL, avatars and unfinished uploads; restored API resumes verified bytes',async()=>{
  const id=randomUUID(),bytes='hello world',avatar=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aX1sAAAAASUVORK5CYII=','base64');
  const owner=(await request('/auth/status')).value.user.id;
  assert.equal((await request('/profile/avatar','PUT',avatar,{'Content-Type':'image/png'})).status,200);
  assert.equal((await request('/uploads','POST',{id,name:'restored-partial.txt',size:bytes.length})).status,201);
  assert.equal((await request('/uploads/'+id,'PATCH','hello ',{'Upload-Offset':'0','Upload-Checksum':sha('hello ')})).value.offset,6);
  assert.throws(()=>backup(directory,directory+'-backup'),/Stop OpenBacky/);
  await stop();const snapshot=backup(directory,directory+'-backup');assert.ok(snapshot.files['openbacky.sqlite']);assert.ok(!Object.keys(snapshot.files).some(p=>p.startsWith('thumbnails/')));
  restore(directory+'-backup',directory+'-restored');await start(directory+'-restored');
  const login=await request('/auth/login','POST',{email:'recovery@example.com',password:'recovery-password'});
  assert.equal(login.status,200);cookie=login.headers.get('set-cookie').split(';')[0];
  assert.equal((await request('/auth/status')).value.user.email,'recovery@example.com');
  const avatarResponse=await fetch(base+'/api/avatars/'+owner,{headers:{Cookie:cookie}});
  assert.equal(avatarResponse.status,200);assert.deepEqual(Buffer.from(await avatarResponse.arrayBuffer()),avatar);
  assert.equal((await request('/uploads/'+id)).value.offset,6);
  assert.equal((await request('/entries/'+id+'/download')).status,404);
  assert.equal((await request('/uploads/'+id,'PATCH','world',{'Upload-Offset':'6','Upload-Checksum':sha('world')})).value.offset,11);
  assert.equal((await request('/uploads/'+id+'/complete','POST')).status,200);
  assert.equal((await request('/uploads/'+id+'/complete','POST')).value.entry.id,id);
  assert.equal((await request('/entries/'+id+'/download')).value,bytes);
  const restored=new Database(join(activeData,'openbacky.sqlite'));
  assert.equal(restored.query('PRAGMA user_version').get().user_version,SCHEMA_VERSION);
  assert.equal(restored.query('SELECT COUNT(*) n FROM entries WHERE id=?').get(id).n,1);restored.close();
  assert.equal((await request('/trash/'+folder.id,'DELETE')).status,200);
  assert.equal(existsSync(join(directory+'-restored','blobs',file.id)),false);
});

test('explicit permanent entry delete skips Trash and removes stored bytes',async()=>{
  const id=randomUUID();
  assert.equal((await request('/uploads','POST',{id,name:'delete-forever.txt',size:4})).status,201);
  assert.equal((await request('/uploads/'+id,'PATCH','gone',{'Upload-Offset':'0','Upload-Checksum':sha('gone')})).status,200);
  assert.equal((await request('/uploads/'+id+'/complete','POST')).status,200);
  assert.equal((await request('/entries/'+id,'DELETE',{permanent:'yes'})).status,400);
  assert.equal((await request('/entries/'+id+'/download')).value,'gone');
  assert.equal((await request('/entries/'+id,'DELETE',{permanent:true})).status,200);
  assert.equal((await request('/entries/'+id)).status,404);
  assert.equal((await request('/trash')).value.entries.some(entry=>entry.id===id),false);
  assert.equal(existsSync(join(directory,'blobs',id)),false);
});

test('household Library feed combines owned and shared originals with grant boundaries',async()=>{
 const owner=(await request('/auth/status')).value.user,created=await request('/users','POST',{email:'feed-member@example.test',role:'MEMBER'});
 const login=await request('/auth/login','POST',{email:'feed-member@example.test',password:created.value.temporaryPassword},{},'');
 const changed=await request('/auth/password','POST',{currentPassword:created.value.temporaryPassword,newPassword:'feed-member-password'},{},login.headers.get('set-cookie').split(';')[0]);
 const session=changed.headers.get('set-cookie').split(';')[0],recipient=(await request('/auth/status','GET',undefined,{},session)).value.user,database=new Database(join(activeData,'openbacky.sqlite'));
 try{await checkLibraryFeed(database,owner,recipient,path=>request(path,'GET',undefined,{},session));}finally{database.close();}
});

test('household Library shares preserve storage and ancestor paths without granting ancestor access',async()=>{
 const owner=(await request('/auth/status')).value.user;
 const created=await request('/users','POST',{email:'library-member@example.test',role:'MEMBER'});
 const login=await request('/auth/login','POST',{email:'library-member@example.test',password:created.value.temporaryPassword},{},'');
 const changed=await request('/auth/password','POST',{currentPassword:created.value.temporaryPassword,newPassword:'library-member-password'},{},login.headers.get('set-cookie').split(';')[0]);
 const session=changed.headers.get('set-cookie').split(';')[0],recipient=(await request('/auth/status','GET',undefined,{},session)).value.user;
 const database=new Database(join(activeData,'openbacky.sqlite'));
 try{
  const fixture=libraryShareFixture(database,owner.id,recipient.id),result=await request('/library-shares','GET',undefined,{},session);assert.equal(result.status,200);
  const nested=randomUUID();database.query("INSERT INTO entries(id,owner,connector_id,parent,name,kind,size,created,modified,page_key) VALUES(?,?,?,?,'Receipts','folder',0,1,1,9099)").run(nested,owner.id,fixture.connector,fixture.folder);
  const context=await request('/received/'+fixture.share+'?entry='+nested,'GET',undefined,{},session);assert.equal(context.status,200);
  assert.deepEqual(context.value.breadcrumbs,[{id:fixture.folder,name:'Jerusha'},{id:nested,name:'Receipts'}]);assert.equal(context.value.person.id,owner.id);
  assert.deepEqual(Object.keys(context.value.person).sort(),['avatar_version','display_name','id','username']);assert.ok(!JSON.stringify(context.value).includes('Folder A'));assert.ok(!JSON.stringify(context.value).includes('private-prefix'));
  assert.deepEqual(result.value.folders,[{id:fixture.share,entryId:fixture.folder,location:{id:fixture.connector,name:'B2'},path:[{id:fixture.ancestor,name:'Folder A'},{id:fixture.folder,name:'Jerusha'}],permission:'VIEW',allowDownload:false}]);
  assert.ok(!JSON.stringify(result.value).includes('private-prefix'));assert.ok(!JSON.stringify(result.value).includes('credentials'));assert.ok(!JSON.stringify(result.value).includes('Private sibling'));
  assert.equal((await request('/library-shares?folderShare='+fixture.share+'&entry='+fixture.sibling,'GET',undefined,{},session)).status,404);
  assert.equal((await request('/library-shares?limit=201','GET',undefined,{},session)).status,400);
  database.query('UPDATE entries SET parent=NULL WHERE id=?').run(fixture.folder);
  assert.deepEqual((await request('/library-shares?folderShare='+fixture.share+'&entry='+fixture.folder,'GET',undefined,{},session)).value.folders[0].path,[{id:fixture.folder,name:'Jerusha'}]);
  database.query('UPDATE entries SET parent=? WHERE id=?').run(fixture.ancestor,fixture.folder);
  assert.equal((await request('/entries?parent='+fixture.ancestor,'GET',undefined,{},session)).status,404);
  assert.equal((await request('/received/'+fixture.share+'?entry='+fixture.sibling,'GET',undefined,{},session)).status,404);
  for(const sql of ['UPDATE recipient_shares SET expires_at=1 WHERE id=?','UPDATE entries SET deleted_at=1 WHERE id=?','UPDATE users SET disabled=1 WHERE id=?']){
   const target=sql.includes('recipient_shares')?fixture.share:sql.includes('entries')?fixture.ancestor:owner.id;database.query(sql).run(target);assert.deepEqual((await request('/library-shares','GET',undefined,{},session)).value.folders,[]);
   database.query(sql.replace('expires_at=1','expires_at=NULL').replace('deleted_at=1','deleted_at=NULL').replace('disabled=1','disabled=0')).run(target);
  }
  database.query('DELETE FROM recipient_shares WHERE id=?').run(fixture.share);assert.deepEqual((await request('/library-shares','GET',undefined,{},session)).value.folders,[]);
  const ancestorShare=randomUUID();database.query("INSERT INTO recipient_shares(id,owner,recipient,entry_id,allow_download,permission,created,page_key) VALUES(?,?,?,?,0,'VIEW',1,9007)").run(ancestorShare,owner.id,recipient.id,fixture.ancestor);
  const inherited=(await request('/library-shares?entry='+fixture.folder,'GET',undefined,{},session)).value.folders[0];assert.equal(inherited.id,ancestorShare);assert.deepEqual(inherited.path,[{id:fixture.ancestor,name:'Folder A'},{id:fixture.folder,name:'Jerusha'}]);

 }finally{database.close();}
});

test('received folder listings match Library filters without leaving the grant',async()=>{
 const owner=(await request('/auth/status')).value.user;
 const created=await request('/users','POST',{email:'library-listing@example.test',role:'MEMBER'});
 const login=await request('/auth/login','POST',{email:'library-listing@example.test',password:created.value.temporaryPassword},{},'');
 const changed=await request('/auth/password','POST',{currentPassword:created.value.temporaryPassword,newPassword:'library-listing-password'},{},login.headers.get('set-cookie').split(';')[0]);
 const session=changed.headers.get('set-cookie').split(';')[0],recipient=(await request('/auth/status','GET',undefined,{},session)).value.user;
 const database=new Database(join(activeData,'openbacky.sqlite'));
 try{
  const fixture=libraryShareFixture(database,owner.id,recipient.id),photo=randomUUID(),notes=randomUUID(),own=randomUUID(),ownerFile=randomUUID(),alpha=randomUUID(),inside=randomUUID(),outside=randomUUID();
  const january=Date.parse('2024-01-02T12:00:00Z'),june=Date.parse('2024-06-01T12:00:00Z');
  database.query("INSERT INTO entries(id,owner,connector_id,parent,name,kind,size,created,modified,page_key) VALUES(?,?,?,?,'Alpha','folder',0,?, ?,9101)").run(alpha,owner.id,fixture.connector,fixture.folder,june,june);
  database.query("INSERT INTO entries(id,owner,connector_id,parent,name,kind,size,mime,created,modified,page_key,object_key) VALUES(?,?,?,?,'photo.jpg','file',4,'image/jpeg',?,?,9102,'secret-object-key')").run(photo,owner.id,fixture.connector,fixture.folder,january,january);
  database.query("INSERT INTO entries(id,owner,connector_id,parent,name,kind,size,mime,created,modified,page_key) VALUES(?,?,?,?,'notes.pdf','file',4,'application/pdf',?,?,9103)").run(notes,owner.id,fixture.connector,fixture.folder,june,june);
  database.query("INSERT INTO entries(id,owner,connector_id,parent,name,kind,size,mime,created,modified,page_key,contributed_by,contribution_root) VALUES(?,?,?,?,'own.txt','file',4,'text/plain',?,?,9104,?,?)").run(own,owner.id,fixture.connector,fixture.folder,june,june,recipient.id,fixture.folder);
  database.query("INSERT INTO entries(id,owner,connector_id,parent,name,kind,size,mime,created,modified,page_key) VALUES(?,?,?,?,'owner.txt','file',4,'text/plain',?,?,9105)").run(ownerFile,owner.id,fixture.connector,fixture.folder,june,june);
  database.query("INSERT INTO entries(id,owner,connector_id,parent,name,kind,size,mime,created,modified,page_key) VALUES(?,?,?,?,'inside.jpg','file',4,'image/jpeg',?,?,9106)").run(inside,owner.id,fixture.connector,alpha,june,june);
  database.query("INSERT INTO entries(id,owner,connector_id,parent,name,kind,size,mime,created,modified,page_key) VALUES(?,?,?,?,'outside.txt','file',4,'text/plain',?,?,9107)").run(outside,owner.id,fixture.connector,fixture.sibling,june,june);
  database.query('INSERT INTO entry_favourites(user_id,entry_id,created) VALUES(?,?,?)').run(owner.id,notes,1);
  database.query('INSERT INTO entry_favourites(user_id,entry_id,created) VALUES(?,?,?)').run(recipient.id,photo,1);
  const list=async(query)=>request('/received/'+fixture.share+'?entry='+fixture.folder+'&'+query,'GET',undefined,{},session);
  const names=async query=>(await list(query)).value.entries.map(entry=>entry.name);
  const files=await list('view=files&sort=name&direction=asc');
  assert.equal(files.status,200);
  assert.deepEqual(await names('view=files&sort=name&direction=asc'),['Alpha','notes.pdf','own.txt','owner.txt','photo.jpg']);
  const body=JSON.stringify(files.value);
  assert.equal(body.includes('secret-object-key'),false);assert.equal(body.includes('private-prefix'),false);assert.equal(body.includes('credentials'),false);assert.equal(body.includes('outside.txt'),false);
  const alphaRow=files.value.entries.find(entry=>entry.name==='Alpha');
  assert.equal(alphaRow.folder_stats.media,1);assert.equal(alphaRow.canRename,false);assert.equal(alphaRow.canRemove,false);
  assert.equal(files.value.entries.find(entry=>entry.name==='photo.jpg').favourite,true);
  assert.equal(files.value.entries.find(entry=>entry.name==='notes.pdf').favourite,false);
  assert.deepEqual(await names('view=media&sort=name&direction=asc'),['photo.jpg']);
  assert.deepEqual(await names('view=documents&sort=name&direction=asc'),['notes.pdf','own.txt','owner.txt']);
  assert.deepEqual(await names('view=files&sort=name&direction=asc&filterName=owner'),['owner.txt']);
  assert.deepEqual(await names('view=files&sort=name&direction=asc&favourite=1'),['photo.jpg']);
  assert.deepEqual(await names('view=files&sort=name&direction=asc&from=2024-01-02&to=2024-01-02'),['photo.jpg']);
  assert.ok((await names('view=files&sort=name&direction=asc&tag=12345678-1234-1234-1234-123456789abc')).includes('photo.jpg'));
  assert.equal((await list('view=recent&sort=name')).status,400);
  assert.equal((await request('/received/'+fixture.share+'?entry='+fixture.sibling+'&view=files&sort=name','GET',undefined,{},session)).status,404);
  assert.equal((await request('/received/'+fixture.share+'?entry='+fixture.folder+'&view=files&sort=name','GET',undefined,{},cookie)).status,404);
  database.query("UPDATE recipient_shares SET permission='MANAGE' WHERE id=?").run(fixture.share);
  const managed=(await list('view=files&sort=name&direction=asc')).value.entries;
  assert.equal(managed.find(entry=>entry.name==='photo.jpg').canRename,true);
  assert.equal(managed.find(entry=>entry.name==='photo.jpg').canRemove,true);
  assert.equal(managed.find(entry=>entry.name==='Alpha').canRename,false);
  assert.equal(managed.find(entry=>entry.name==='Alpha').canRemove,false);
  database.query("UPDATE recipient_shares SET permission='CONTRIBUTE' WHERE id=?").run(fixture.share);
  const contributed=(await list('view=files&sort=name&direction=asc')).value.entries;
  assert.equal(contributed.find(entry=>entry.name==='own.txt').canRemove,true);
  assert.equal(contributed.find(entry=>entry.name==='own.txt').canRename,false);
  assert.equal(contributed.find(entry=>entry.name==='owner.txt').canRemove,false);
  database.query('UPDATE recipient_shares SET expires_at=1 WHERE id=?').run(fixture.share);
  assert.equal((await list('view=files&sort=name')).status,404);
  database.query('DELETE FROM recipient_shares WHERE id=?').run(fixture.share);
  assert.equal((await list('view=files&sort=name')).status,404);
 }finally{database.close();}
});


test('account administrators share member albums only with an existing grant',async()=>{
 const created=await request('/users','POST',{email:'album-author@example.test'}),id=created.value.id;
 const login=await request('/auth/login','POST',{email:'album-author@example.test',password:created.value.temporaryPassword},{},'');
 const reset=await request('/auth/password','POST',{currentPassword:created.value.temporaryPassword,newPassword:'album-author-password'},{},login.headers.get('set-cookie').split(';')[0]),member=reset.headers.get('set-cookie').split(';')[0];
 const album=(await request('/albums','POST',{title:'Member-owned memories'},{},member)).value.album,admin=(await request('/auth/status')).value.user.id;
 assert.equal((await request('/albums/'+album.id+'/links','POST',{minutes:30})).status,403);
 assert.equal((await request('/albums/'+album.id+'/grants','PUT',{userId:admin,permission:'VIEW'},{},member)).status,200);
 assert.equal((await request('/albums/'+album.id+'/grants')).value.canManageExternal,true);
 const link=await request('/albums/'+album.id+'/links','POST',{minutes:30,allowDownload:false});assert.equal(link.status,201,JSON.stringify(link.value));
 assert.equal((await request('/public/'+link.value.path.split('/').at(-1),'GET',undefined,{},'')).status,200);
 const recipient=(await request('/users','POST',{email:'admin-shared-recipient@example.test'})).value;
 const share=await request('/recipient-shares','POST',{albumId:album.id,recipientId:recipient.id,permission:'VIEW',hours:1});assert.equal(share.status,201,JSON.stringify(share.value));
 const access=await request('/albums/'+album.id+'/grants','GET',undefined,{},member);assert.ok(access.value.recipients.some(r=>r.id===share.value.id));assert.ok(access.value.links.some(l=>l.id===link.value.id));
 assert.equal((await request('/recipient-shares/'+share.value.id,'PATCH',{allowDownload:false})).status,200);
 assert.equal((await request('/albums/'+album.id,'DELETE')).status,403);
 assert.equal((await request('/albums/'+album.id,'PATCH',{title:'Not granted'})).status,403);
 assert.equal((await request('/albums/'+album.id+'/grants','PUT',{userId:recipient.id,permission:'VIEW'})).status,403);
 assert.equal((await request('/albums/'+album.id+'/links/'+link.value.id+'/copy','POST',{})).status,200);
 assert.equal((await request('/albums/'+album.id+'/grants','PUT',{userId:admin,permission:null},{},member)).status,200);
 assert.equal((await request('/recipient-shares/'+share.value.id,'PATCH',{allowDownload:true})).status,403);
 assert.equal((await request('/recipient-shares/'+share.value.id,'DELETE')).status,403);
 assert.equal((await request('/albums/'+album.id+'/links','POST',{minutes:30})).status,403);
 assert.equal((await request('/recipient-shares/'+share.value.id,'DELETE',undefined,{},member)).status,200);
 assert.equal((await request('/albums/'+album.id+'/links/'+link.value.id,'DELETE',undefined,{},member)).status,200);
});


test('received albums join the album list without granting direct album access',async()=>{
 const created=(await request('/users','POST',{email:'album-list-reader@example.test',role:'MEMBER'})).value;
 const login=await request('/auth/login','POST',{email:created.email,password:created.temporaryPassword},{},'');let session=login.headers.get('set-cookie').split(';')[0];
 const changed=await request('/auth/password','POST',{currentPassword:created.temporaryPassword,newPassword:'album-list-password'},{},session);session=changed.headers.get('set-cookie').split(';')[0];
 const received=async(path)=>request(path,'GET',undefined,{},session);
 const a=(await request('/albums','POST',{title:'A shared list album'})).value.album,b=(await request('/albums','POST',{title:'B shared list album'})).value.album;
 const share=(await request('/recipient-shares','POST',{albumId:a.id,recipientId:created.id,permission:'CONTRIBUTE',allowDownload:false})).value;
 const otherShare=(await request('/recipient-shares','POST',{albumId:b.id,recipientId:created.id,permission:'VIEW'})).value;
 const own=(await request('/albums','POST',{title:'C own list album'},{},session)).value.album;
 const first=(await received('/albums?sort=name&direction=asc&limit=1')).value;assert.equal(first.albums[0].id,a.id);assert.equal(first.albums[0].received_share_id,share.id);assert.equal(first.albums[0].shared_by,'recovery');
 assert.equal(first.albums[0].upload_connector_id,undefined);assert.equal(first.albums[0].upload_parent_id,undefined);assert.equal(first.albums[0].permission,undefined);
 const second=(await received('/albums?sort=name&direction=asc&limit=1&cursor='+first.nextCursor)).value;assert.equal(second.albums[0].id,b.id);
 const third=(await received('/albums?sort=name&direction=asc&limit=1&cursor='+second.nextCursor)).value;assert.equal(third.albums[0].id,own.id);assert.equal(third.nextCursor,null);
 assert.equal((await received('/albums/'+a.id)).status,403);assert.equal((await received('/received/'+share.id)).status,200);
 assert.equal((await received('/recipient-shares?direction=received')).value.shares.some(item=>item.id===share.id),true);
 assert.deepEqual((await received('/albums?sort=name&filterName=B%20shared')).value.albums.map(item=>item.id),[b.id]);
 const sql=new Database(join(activeData,'openbacky.sqlite'));try{sql.prepare('UPDATE albums SET hidden=1 WHERE id=?').run(b.id);assert.equal((await received('/albums?sort=name')).value.albums.some(item=>item.id===b.id),false);sql.prepare('UPDATE albums SET hidden=0 WHERE id=?').run(b.id);}finally{sql.close();}
 await request('/albums/'+b.id,'PATCH',{archived:true});assert.equal((await received('/albums?sort=name')).value.albums.some(item=>item.id===b.id),false);assert.equal((await received('/albums?sort=name&archived=1')).value.albums[0].id,b.id);
 await request('/recipient-shares/'+otherShare.id,'DELETE');assert.equal((await received('/albums?archived=1')).value.albums.length,0);
 await request('/recipient-shares/'+share.id,'DELETE');assert.equal((await received('/albums')).value.albums.some(item=>item.id===a.id),false);
});

test('received album contributors browse uploader metadata and add Library references safely',async()=>{
 const created=(await request('/users','POST',{email:'parity-reader@example.test',displayName:'Parity Reader',role:'MEMBER'})).value;
 const login=await request('/auth/login','POST',{email:created.email,password:created.temporaryPassword},{},'');let session=login.headers.get('set-cookie').split(';')[0];
 const changed=await request('/auth/password','POST',{currentPassword:created.temporaryPassword,newPassword:'parity-reader-password'},{},session);session=changed.headers.get('set-cookie').split(';')[0];
 const read=(path,method='GET',data=undefined)=>request(path,method,data,{},session),album=(await request('/albums','POST',{title:'Parity album'})).value.album;
 const photo=randomUUID(),own=randomUUID(),pending=randomUUID();
 for(const [id,name,recipient] of [[photo,'Z owner.jpg',false],[own,'A Library.jpg',true]]){const call=recipient?read:request;assert.equal((await call('/uploads','POST',{id,name,size:0,mime:'image/jpeg'})).status,201);assert.equal((await call('/uploads/'+id+'/complete','POST')).status,200);}
 assert.equal((await request('/albums/'+album.id+'/items','POST',{entryId:photo})).status,201);
 const share=(await request('/recipient-shares','POST',{albumId:album.id,recipientId:created.id,permission:'CONTRIBUTE',allowDownload:false})).value;
 let detail=await read('/received/'+share.id+'?sort=name');assert.equal(detail.status,200);assert.equal(detail.value.album.cover_entry_id,photo);assert.equal(detail.value.album.item_count,1);assert.equal(detail.value.entries[0].uploader.name,'recovery');assert.equal(detail.value.entries[0].object_key,undefined);assert.equal(detail.value.entries[0].connector_id,undefined);assert.equal(detail.value.album.upload_parent_id,undefined);
 assert.equal((await read('/received/'+share.id+'/uploaders')).value.uploaders.length,1);assert.equal((await read('/received/'+share.id+'/candidates')).value.entries.some(item=>item.id===own),true);
 assert.equal((await read('/received/'+share.id+'/items','POST',{entryId:photo})).status,404);
 assert.equal((await read('/uploads','POST',{id:pending,name:'unfinished.jpg',size:0,mime:'image/jpeg'})).status,201);assert.equal((await read('/received/'+share.id+'/items','POST',{entryId:pending})).status,404);
 for(let i=0;i<2;i++)assert.equal((await read('/received/'+share.id+'/items','POST',{entryId:own})).status,200);
 const mine=(await read('/entries?view=media')).value.entries;assert.equal(mine.some(item=>item.id===own),true);
 detail=await read('/received/'+share.id+'?sort=name&direction=asc&limit=1');assert.equal(detail.value.entries[0].id,own);assert.equal(detail.value.entries[0].owner,created.id);assert.equal(detail.value.entries[0].uploader.name,'You');assert.equal(detail.value.entries[0].parent,null);assert.equal(detail.value.entries[0].connector_id,null);assert.equal('parent' in (await read('/received/'+share.id+'?sort=name&direction=desc&limit=1')).value.entries[0],false);assert.equal(detail.value.entries[0].canRemove,true);assert.equal(detail.value.album.item_count,2);
 const next=await read('/received/'+share.id+'?sort=name&direction=asc&limit=1&cursor='+detail.value.nextCursor);assert.equal(next.value.entries[0].id,photo);assert.equal(next.value.nextCursor,null);
 const sized=await read('/received/'+share.id+'?sort=size&fileType=jpeg&limit=1');assert.equal(sized.status,200);assert.equal(sized.value.entries.length,1);assert.ok(sized.value.nextCursor);
 assert.deepEqual((await read('/received/'+share.id+'?sort=size&fileType=png')).value.entries,[]);
 assert.deepEqual((await read('/received/'+share.id+'?sort=name&filterName=Library')).value.entries.map(item=>item.id),[own]);
 {const db=new Database(join(activeData,'openbacky.sqlite'));try{db.prepare('UPDATE entries SET capture_time=? WHERE id=?').run(Date.parse('2024-06-15T12:00:00Z'),own);}finally{db.close();}}
 assert.deepEqual((await read('/received/'+share.id+'?sort=name&takenFrom=2024-06-15&takenTo=2024-06-15&takenFromOffset=-780&takenUntilOffset=-780')).value.entries.map(item=>item.id),[own]);
 assert.deepEqual((await read('/received/'+share.id+'?sort=name&takenFrom=2024-06-16&takenTo=2024-06-16')).value.entries,[]);
 assert.equal((await read('/received/'+share.id+'/favourite?entry='+own,'PUT')).status,200);assert.deepEqual((await read('/received/'+share.id+'?sort=name&favourite=1')).value.entries.map(item=>item.id),[own]);
 // The sharer's star shows to the recipient as the owner's, beside (not instead of) the recipient's own.
 assert.equal((await request('/entries/'+photo+'/favourite','PUT',{})).status,200);
 const starred=(await read('/received/'+share.id+'?sort=name&direction=asc')).value.entries,item=id=>starred.find(entry=>entry.id===id);
 assert.equal(item(photo).owner_favourite,true);assert.equal(item(photo).favourite,false);assert.equal('owner_favourite' in item(own),false);assert.equal(item(own).favourite,true);
 assert.deepEqual((await read('/received/'+share.id+'?sort=name&direction=asc&favourite=1')).value.entries.map(entry=>entry.id),[own,photo]);
 // A hidden Share-files collection never shows the owner's stars.
 {const setHidden=value=>{const db=new Database(join(activeData,'openbacky.sqlite'));try{db.prepare('UPDATE albums SET hidden=? WHERE id=?').run(value,album.id);}finally{db.close();}};setHidden(1);const hidden=await read('/received/'+share.id+'?sort=name');assert.equal(hidden.status,200);assert.equal(hidden.value.entries.some(entry=>'owner_favourite' in entry),false);setHidden(0);}
 const ownUploader='account:'+created.id;assert.deepEqual((await read('/received/'+share.id+'?sort=name&uploader='+ownUploader)).value.entries.map(item=>item.id),[own]);
 const ownerView=(await request('/albums/'+album.id+'?sort=name')).value;assert.equal(ownerView.entries.filter(item=>item.id===own).length,1);assert.equal(ownerView.entries.find(item=>item.id===own).uploader.name,'Parity Reader');
 assert.equal((await request('/albums/'+album.id+'/items/'+own+'/download')).status,200);assert.equal((await request('/entries/'+own)).status,404);
 assert.equal((await read('/received/'+share.id+'/download?entry='+photo)).status,403);
 await request('/albums/'+album.id,'PATCH',{archived:true});assert.equal((await read('/received/'+share.id+'/items','POST',{entryId:own})).status,403);await request('/albums/'+album.id,'PATCH',{archived:false});
 await request('/recipient-shares/'+share.id,'PATCH',{permission:'VIEW'});const viewOnly=(await read('/received/'+share.id)).value.entries;assert.ok(viewOnly.every(item=>item.uploader===undefined&&item.album_contributor===undefined));assert.equal(viewOnly.find(item=>item.id===photo).owner,undefined);assert.equal(viewOnly.find(item=>item.id===own).owner,created.id);assert.equal((await read('/received/'+share.id+'/uploaders')).value.uploaders.length,0);assert.equal((await read('/received/'+share.id+'/candidates')).status,403);assert.equal((await read('/received/'+share.id+'/items','POST',{entryId:own})).status,403);
 await request('/recipient-shares/'+share.id,'PATCH',{permission:'CONTRIBUTE'});assert.equal((await read('/received/'+share.id+'/items/'+own,'DELETE')).status,200);assert.equal((await read('/entries?view=media')).value.entries.some(item=>item.id===own),true);assert.equal((await request('/albums/'+album.id+'?sort=name')).value.entries.some(item=>item.id===own),false);
 await request('/recipient-shares/'+share.id,'DELETE');assert.equal((await read('/received/'+share.id)).status,404);assert.equal((await read('/received/'+share.id+'/uploaders')).status,404);
});
