import {test,expect,beforeAll,afterAll} from 'bun:test';
import {Database} from 'bun:sqlite';
import {spawn,type ChildProcess} from 'node:child_process';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';

const directory=mkdtempSync(join(tmpdir(),'openbacky-documents-'));
let child:ChildProcess,base='',owner='',foreign='';
async function request(path:string,method='GET',body?:unknown,cookie=owner){
  const response=await fetch(base+'/api'+path,{method,headers:{'X-Openbacky':'1',Cookie:cookie,'Content-Type':'application/json'},body:body===undefined?undefined:JSON.stringify(body)});
  return {status:response.status,value:await response.json() as any,headers:response.headers};
}
async function upload(name:string,mime:string,parent='',cookie=owner){
  const response=await fetch(base+'/api/upload?name='+encodeURIComponent(name)+(parent?'&parent='+parent:''),{method:'PUT',headers:{'X-Openbacky':'1',Cookie:cookie,'Content-Type':mime,'X-Upload-Id':crypto.randomUUID()},body:'fixture'});
  expect(response.status).toBe(201);return (await response.json() as any).entry.id as string;
}
beforeAll(async()=>{
  child=spawn(process.execPath,['server/index.ts'],{env:{...process.env,DATA_DIR:directory,PORT:'0',HOST:'127.0.0.1',SETUP_TOKEN:'documents-test-setup-long-enough-key'},stdio:['ignore','pipe','pipe']});
  await new Promise<void>((resolve,reject)=>{let logs='';const timer=setTimeout(()=>reject(Error('Server startup timed out: '+logs)),10000);child.stderr!.on('data',data=>logs+=data);child.stdout!.on('data',data=>{const match=/listening on 127.0.0.1:(\d+)/.exec(String(data));if(match){base='http://127.0.0.1:'+match[1];clearTimeout(timer);resolve();}});child.once('error',error=>{clearTimeout(timer);reject(error);});});
  const setup=await request('/auth/setup','POST',{email:'documents-owner@example.test',password:'documents-owner-password',setupToken:'documents-test-setup-long-enough-key'});expect(setup.status).toBe(200);owner=setup.headers.get('set-cookie')!.split(';')[0];
  const member=await request('/users','POST',{email:'documents-member@example.test'});expect(member.status).toBe(201);
  const login=await request('/auth/login','POST',{email:'documents-member@example.test',password:member.value.temporaryPassword});foreign=login.headers.get('set-cookie')!.split(';')[0];
  const password=await request('/auth/password','POST',{currentPassword:member.value.temporaryPassword,newPassword:'documents-member-password'},foreign);expect(password.status).toBe(200);foreign=password.headers.get('set-cookie')!.split(';')[0];
});
afterAll(async()=>{if(child&&child.exitCode===null)await new Promise<void>(resolve=>{child.once('exit',()=>resolve());child.kill('SIGTERM');});rmSync(directory,{recursive:true,force:true});});


test('album candidates search and exclude membership before pagination within the caller library',async()=>{
 const a=(await request('/albums','POST',{title:'Memories'})).value.album.id,b=(await request('/albums','POST',{title:'Other'})).value.album.id;
 const first=await upload('holiday-already.jpg','image/jpeg'),second=await upload('holiday-photo.jpg','image/jpeg'),third=await upload('holiday-video.mp4','video/mp4');await upload('holiday-not-media.pdf','application/pdf');await upload('unrelated.jpg','image/jpeg');
 expect((await request('/albums/'+a+'/items','POST',{entryId:first})).status).toBe(201);
 const foreignPhoto=await upload('holiday-private.jpg','image/jpeg','',foreign);
 const path='/albums/'+a+'/candidates?sort=name&direction=asc&filterName=holiday&limit=1',one=await request(path);
 expect(one.status).toBe(200);expect(one.value.entries.map((e:any)=>e.id)).toEqual([second]);expect(one.value.nextCursor).toBeTruthy();
 const two=await request(path+'&cursor='+encodeURIComponent(one.value.nextCursor));expect(two.value.entries.map((e:any)=>e.id)).toEqual([third]);expect(two.value.nextCursor).toBeNull();
 expect(Object.keys(one.value.entries[0]).sort()).not.toContain('object_key');expect(JSON.stringify(one.value)).not.toContain(foreignPhoto);
 expect((await request('/albums/'+b+'/candidates?sort=name&direction=asc&filterName=holiday&limit=1&cursor='+encodeURIComponent(one.value.nextCursor))).status).toBe(400);
 expect((await request(path.replace('filterName=holiday','filterName=other')+'&cursor='+encodeURIComponent(one.value.nextCursor))).status).toBe(400);
 expect((await request(path,'GET',undefined,foreign)).status).toBe(403);
 const member=(await request('/users')).value.users.find((u:any)=>u.email==='documents-member@example.test');
 expect((await request('/albums/'+a+'/grants','PUT',{userId:member.id,permission:'VIEW'})).status).toBe(200);expect((await request(path,'GET',undefined,foreign)).status).toBe(403);
 expect((await request('/albums/'+a+'/grants','PUT',{userId:member.id,permission:'CONTRIBUTE'})).status).toBe(200);
 const contributed=await request(path,'GET',undefined,foreign);expect(contributed.status).toBe(200);expect(contributed.value.entries.map((e:any)=>e.id)).toEqual([foreignPhoto]);
 expect((await request('/albums/'+a,'PATCH',{archived:true})).status).toBe(200);expect((await request(path)).status).toBe(403);expect((await request(path,'GET',undefined,foreign)).status).toBe(403);
});

test('album candidates can keep members in place with an in_album mark',async()=>{
 const album=(await request('/albums','POST',{title:'Marked'})).value.album.id;
 const first=await upload('marked-a.jpg','image/jpeg'),second=await upload('marked-b.jpg','image/jpeg'),third=await upload('marked-c.mp4','video/mp4');await upload('marked-d.pdf','application/pdf');
 expect((await request('/albums/'+album+'/items','POST',{entryId:second})).status).toBe(201);
 const base='/albums/'+album+'/candidates?sort=name&direction=asc&filterName=marked';
 const plain=await request(base);expect(plain.value.entries.map((e:any)=>e.id)).toEqual([first,third]);expect(plain.value.entries.some((e:any)=>'in_album' in e)).toBe(false);
 const marked=await request(base+'&include=in-album');expect(marked.status).toBe(200);
 expect(marked.value.entries.map((e:any)=>[e.id,e.in_album])).toEqual([[first,false],[second,true],[third,false]]);
 const one=await request(base+'&include=in-album&limit=1'),two=await request(base+'&include=in-album&limit=1&cursor='+encodeURIComponent(one.value.nextCursor)),three=await request(base+'&include=in-album&limit=1&cursor='+encodeURIComponent(two.value.nextCursor));
 expect([...one.value.entries,...two.value.entries,...three.value.entries].map((e:any)=>[e.id,e.in_album])).toEqual([[first,false],[second,true],[third,false]]);expect(three.value.nextCursor).toBeNull();
 // A cursor belongs to one mode, so pages never skip or repeat members.
 expect((await request(base+'&limit=1&cursor='+encodeURIComponent(one.value.nextCursor))).status).toBe(400);
 expect((await request(base+'&include=everything')).status).toBe(400);
 expect((await request(base+'&include=in-album','GET',undefined,foreign)).status).toBe(403);
});

test('received album candidates mark the caller’s own members only with include=in-album',async()=>{
 const album=(await request('/albums','POST',{title:'Received marks'})).value.album.id,ownerPhoto=await upload('received-owner.jpg','image/jpeg');
 expect((await request('/albums/'+album+'/items','POST',{entryId:ownerPhoto})).status).toBe(201);
 const first=await upload('received-a.jpg','image/jpeg','',foreign),second=await upload('received-b.jpg','image/jpeg','',foreign);await upload('received-c.pdf','application/pdf','',foreign);
 const member=(await request('/users')).value.users.find((u:any)=>u.email==='documents-member@example.test');
 const shared=await request('/recipient-shares','POST',{albumId:album,recipientId:member.id,permission:'CONTRIBUTE',allowDownload:false});expect(shared.status).toBe(201);const share=shared.value.id;
 expect((await request('/received/'+share+'/items','POST',{entryId:second},foreign)).status).toBe(200);
 const base='/received/'+share+'/candidates?sort=name&direction=asc&filterName=received';
 const plain=await request(base,'GET',undefined,foreign);expect(plain.status).toBe(200);expect(plain.value.entries.map((e:any)=>e.id)).toEqual([first]);expect(plain.value.entries.some((e:any)=>'in_album' in e)).toBe(false);
 const marked=await request(base+'&include=in-album','GET',undefined,foreign);expect(marked.status).toBe(200);
 // Only the caller's own Library appears; the owner's photo in the album is never listed or marked.
 expect(marked.value.entries.map((e:any)=>[e.id,e.in_album])).toEqual([[first,false],[second,true]]);expect(JSON.stringify(marked.value)).not.toContain(ownerPhoto);
 const one=await request(base+'&include=in-album&limit=1','GET',undefined,foreign);expect(one.value.nextCursor).toBeTruthy();
 expect((await request(base+'&limit=1&cursor='+encodeURIComponent(one.value.nextCursor),'GET',undefined,foreign)).status).toBe(400);
 expect((await request(base+'&include=everything','GET',undefined,foreign)).status).toBe(400);
 expect((await request(base+'&include=in-album')).status).toBe(404);
 expect((await request('/recipient-shares/'+share,'PATCH',{permission:'VIEW'})).status).toBe(200);expect((await request(base+'&include=in-album','GET',undefined,foreign)).status).toBe(403);
});

test('album candidates filter by the caller’s own favourites and a storage the caller can use',async()=>{
 const db=new Database(join(directory,'openbacky.sqlite'));db.exec('PRAGMA busy_timeout=5000');
 try{
  const album=(await request('/albums','POST',{title:'Chips'})).value.album.id,fav=await upload('chips-fav.jpg','image/jpeg'),plain=await upload('chips-plain.jpg','image/jpeg'),remote=await upload('chips-remote.jpg','image/jpeg');
  const member=(await request('/users')).value.users.find((u:any)=>u.email==='documents-member@example.test'),ownerId=(await request('/auth/status')).value.user.id,connector=crypto.randomUUID();
  db.prepare("INSERT INTO connectors(id,owner,name,provider,bucket,prefix,region,credentials,created,checked) VALUES(?,?,'Synthetic chips','s3','synthetic','','test','not-real',1,1)").run(connector,ownerId);
  db.prepare('UPDATE entries SET connector_id=? WHERE id=?').run(connector,remote);
  expect((await request('/entries/'+fav+'/favourite','PUT',{})).status).toBe(200);
  // Someone else's favourite never counts as the caller's.
  db.prepare('INSERT INTO entry_favourites(user_id,entry_id,created) VALUES(?,?,1)').run(member.id,plain);
  const base='/albums/'+album+'/candidates?sort=name&direction=asc&filterName=chips',ids=async(path:string,cookie=owner)=>(await request(path,'GET',undefined,cookie)).value.entries.map((e:any)=>e.id);
  expect(await ids(base+'&favourite=1')).toEqual([fav]);
  expect(await ids(base+'&connector=managed')).toEqual([fav,plain]);
  expect(await ids(base+'&connector='+connector)).toEqual([remote]);
  expect(await ids(base+'&connector=all')).toEqual([fav,plain,remote]);
  expect(await ids(base+'&connector='+connector+'&favourite=1&include=in-album')).toEqual([]);
  expect((await request(base+'&connector='+crypto.randomUUID())).status).toBe(400);expect((await request(base+'&connector=nope')).status).toBe(400);
  const one=await request(base+'&connector=managed&limit=1');expect((await request(base+'&limit=1&cursor='+encodeURIComponent(one.value.nextCursor))).status).toBe(400);
  // A member without access to the connector cannot filter by it, on their own or a received album.
  const mine=(await request('/albums','POST',{title:'Member chips'},foreign)).value.album.id;
  expect((await request('/albums/'+mine+'/candidates?connector='+connector,'GET',undefined,foreign)).status).toBe(400);
  const shared=await request('/recipient-shares','POST',{albumId:album,recipientId:member.id,permission:'CONTRIBUTE',allowDownload:false});expect(shared.status).toBe(201);
  const received='/received/'+shared.value.id+'/candidates?sort=name&direction=asc',memberPhoto=await upload('member-chips.jpg','image/jpeg','',foreign),memberFav=await upload('member-chips-fav.jpg','image/jpeg','',foreign);
  expect((await request('/received/'+shared.value.id+'/candidates?connector='+connector,'GET',undefined,foreign)).status).toBe(400);
  db.prepare('INSERT INTO entry_favourites(user_id,entry_id,created) VALUES(?,?,1)').run(ownerId,memberPhoto);
  expect((await request('/entries/'+memberFav+'/favourite','PUT',{},foreign)).status).toBe(200);
  expect(await ids(received+'&filterName=member-chips&favourite=1',foreign)).toEqual([memberFav]);
  expect(await ids(received+'&filterName=member-chips&connector=managed',foreign)).toEqual([memberFav,memberPhoto]);
  db.prepare("INSERT INTO connector_access(connector_id,user_id) VALUES(?,?)").run(connector,member.id);
  expect((await request('/received/'+shared.value.id+'/candidates?connector='+connector,'GET',undefined,foreign)).status).toBe(200);
 }finally{db.close();}
});
