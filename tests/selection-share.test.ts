import {test,beforeAll,afterAll} from 'bun:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdtempSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {randomUUID} from 'node:crypto';
import {Database} from 'bun:sqlite';
const directory=mkdtempSync(join(tmpdir(),'openbacky-selection-share-'));
let child,base,cookie='';
async function start(){child=spawn(process.execPath,['server/index.ts'],{env:{...process.env,PORT:'0',HOST:'127.0.0.1',DATA_DIR:directory,SETUP_TOKEN:'selection-setup-long-enough-key'},stdio:['ignore','pipe','pipe']});await new Promise<void>((resolve,reject)=>{let logs='';const timer=setTimeout(()=>reject(Error(logs)),10000);child.stderr.on('data',d=>logs+=d);child.stdout.on('data',d=>{logs+=d;const match=/listening on 127.0.0.1:(\d+)/.exec(String(d));if(match){base='http://127.0.0.1:'+match[1];clearTimeout(timer);resolve();}});child.once('exit',()=>{clearTimeout(timer);reject(Error(logs));});});}
async function stop(){if(child.exitCode!==null)return;await new Promise(resolve=>{child.once('exit',resolve);child.kill('SIGTERM');});}
async function request(path,method='GET',body=undefined,session=cookie){const response=await fetch(base+'/api'+path,{method,headers:{'X-Openbacky':'1',Cookie:session,...(body===undefined?{}:{'Content-Type':'application/json'})},body:body===undefined?undefined:JSON.stringify(body)});const text=await response.text();let value;try{value=JSON.parse(text);}catch{value=text;}return {status:response.status,value,headers:response.headers};}
async function upload(name,mime,session=cookie){const id=randomUUID();assert.equal((await request('/uploads','POST',{id,name,size:0,mime},session)).status,201);assert.equal((await request('/uploads/'+id+'/complete','POST',undefined,session)).status,200);return id;}
async function member(email){const created=await request('/users','POST',{email,role:'MEMBER'});assert.equal(created.status,201);const login=await request('/auth/login','POST',{email,password:created.value.temporaryPassword},'');const changed=await request('/auth/password','POST',{currentPassword:created.value.temporaryPassword,newPassword:'selection-password-'+email},login.headers.get('set-cookie').split(';')[0]);assert.equal(changed.status,200);const session=changed.headers.get('set-cookie').split(';')[0];return {session,user:(await request('/auth/status','GET',undefined,session)).value.user};}
beforeAll(async()=>{await start();const auth=await request('/auth/setup','POST',{email:'owner@example.test',password:'selection-password',setupToken:'selection-setup-long-enough-key'});assert.equal(auth.status,200);cookie=auth.headers.get('set-cookie').split(';')[0];});
afterAll(async()=>{await stop();rmSync(directory,{recursive:true,force:true});});

test('selection shares create hidden any-file collections or media-only albums from owned files',async()=>{
  const doc=await upload('trip-plan.pdf','application/pdf'),photo=await upload('beach.jpg','image/jpeg'),other=await member('selection-other@example.test'),foreign=await upload('foreign.txt','text/plain',other.session);
  assert.equal((await request('/albums','POST',{title:'Mixed',entryIds:[doc,photo]})).status,400);
  assert.equal((await request('/albums','POST',{title:'Mixed',hidden:'yes',entryIds:[doc]})).status,400);
  assert.equal((await request('/albums','POST',{title:'Mixed',hidden:true,entryIds:[doc,doc]})).status,400);
  assert.equal((await request('/albums','POST',{title:'Mixed',hidden:true,entryIds:Array.from({length:101},()=>randomUUID())})).status,400);
  assert.equal((await request('/albums','POST',{title:'Mixed',hidden:true,entryIds:[doc,foreign]})).status,404);
  assert.deepEqual((await request('/albums')).value.albums,[]);
  const created=await request('/albums','POST',{title:'Trip handoff',hidden:true,entryIds:[doc,photo]});assert.equal(created.status,201);const id=created.value.album.id;
  assert.deepEqual((await request('/albums')).value.albums,[]);
  assert.equal(JSON.stringify((await request('/search?q=handoff')).value).includes(id),false);
  const detail=await request('/albums/'+id);assert.equal(detail.status,200);assert.equal(!!detail.value.album.hidden,true);assert.deepEqual(detail.value.entries.map(entry=>entry.id).sort(),[doc,photo].sort());
  assert.equal((await request('/albums/'+id,'GET',undefined,other.session)).status,403);
  assert.equal((await request('/albums/'+id,'PATCH',{hidden:false})).status,409);
  const shared=await request('/recipient-shares','POST',{albumId:id,username:other.user.username,permission:'VIEW',allowDownload:true});assert.equal(shared.status,201);
  const received=await request('/received/'+shared.value.id,'GET',undefined,other.session);assert.equal(received.status,200);assert.equal(received.value.hidden,true);assert.deepEqual(received.value.entries.map(entry=>entry.id).sort(),[doc,photo].sort());
  assert.equal((await request('/received/'+shared.value.id+'/download?entry='+doc,'GET',undefined,other.session)).status,200);
  const media=await request('/albums','POST',{title:'Beach',entryIds:[photo]});assert.equal(media.status,201);
  assert.equal(JSON.stringify((await request('/search?q=Beach')).value).includes(media.value.album.id),true);
  assert.equal((await request('/albums/'+media.value.album.id+'/items','POST',{entryId:doc})).status,400);
  assert.equal((await request('/albums/'+id+'/items','POST',{entryId:await upload('notes.txt','text/plain')})).status,201);
  const orphan=(await request('/albums','POST',{title:'Abandoned',hidden:true,entryIds:[photo]})).value.album.id;
  // Send as link starts an empty collection, links it, then the phone uploads into it.
  const empty=await request('/albums','POST',{title:'Shared by owner',hidden:true,entryIds:[]});assert.equal(empty.status,201);const sent=empty.value.album.id;
  const unlinked=(await request('/albums','POST',{title:'Never sent',hidden:true,entryIds:[]})).value.album.id;
  const link=await request('/albums/'+sent+'/links','POST',{minutes:43200,allowDownload:true});assert.equal(link.status,201);
  const publicPath='/public/'+link.value.path.split('/').at(-1);
  // Before the first upload starts, the new empty collection already tells viewers files are on the way.
  assert.equal((await request(publicPath,'GET',undefined,'')).value.arriving,true);
  const arriving=randomUUID();assert.equal((await request('/uploads','POST',{id:arriving,name:'arriving.jpg',size:0,mime:'image/jpeg',albumId:sent})).status,201);
  const during=(await request(publicPath,'GET',undefined,'')).value;assert.deepEqual(during.entries,[]);assert.equal(during.arriving,true);
  assert.equal((await request('/uploads/'+arriving+'/complete','POST')).status,200);
  assert.deepEqual((await request('/public/'+link.value.path.split('/').at(-1),'GET',undefined,'')).value.entries.map(entry=>entry.name),['arriving.jpg']);
  assert.equal((await request('/albums','POST',{title:'Notes',hidden:true,entryIds:[]})).status,201);
  await stop();const db=new Database(join(directory,'openbacky.sqlite'));db.prepare('UPDATE albums SET created=1 WHERE id IN (?,?,?,?)').run(id,orphan,sent,unlinked);db.prepare('UPDATE album_items SET created=1 WHERE album_id=?').run(sent);db.close();await start();
  assert.equal((await request(publicPath,'GET',undefined,'')).value.arriving,false);
  assert.equal((await request('/public/'+(await request('/albums/'+media.value.album.id+'/links','POST',{minutes:60,allowDownload:false})).value.path.split('/').at(-1),'GET',undefined,'')).value.arriving,true);
  assert.deepEqual((await request('/albums')).value.albums.map(album=>album.id),[media.value.album.id]);
  assert.equal((await request('/albums/'+orphan)).status,404);
  assert.equal((await request('/albums/'+unlinked)).status,404);
  assert.equal((await request('/albums/'+sent)).status,200);
  assert.equal((await request('/albums/'+id)).status,200);
  const keep=(await request('/albums','POST',{title:'Keep me',hidden:true,entryIds:[photo]})).value.album.id;
  assert.equal((await request('/albums/'+keep,'PATCH',{hidden:false},other.session)).status,403);
  assert.equal((await request('/albums/'+keep,'PATCH',{hidden:false})).status,200);
  assert.deepEqual((await request('/albums')).value.albums.map(album=>album.id).sort(),[keep,media.value.album.id].sort());
});
