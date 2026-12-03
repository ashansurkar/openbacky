import {test,expect} from 'bun:test';
import {Database} from 'bun:sqlite';
import {mkdtempSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {seedDeletionImpact} from './fixtures/deletion-impact';

const routes=(access:any[])=>access.map(item=>[item.route,item.source?.name??null,item.permission]);
test('self-hosted entry audience names owner albums and access routes without exposing tokens or other spaces',async()=>{
 const directory=mkdtempSync(join(tmpdir(),'openbacky-audience-'));
 const child=Bun.spawn(['bun','server/index.ts'],{env:{...process.env,DATA_DIR:directory,HOST:'127.0.0.1',PORT:'0',SETUP_TOKEN:'fixture-setup-long-enough-key'},stdout:'pipe',stderr:'pipe'});
 let db:Database|undefined;
 try{
  const reader=child.stdout.getReader();let logs='';while(!/listening on 127.0.0.1:(\d+)/.test(logs)){const chunk=await reader.read();if(chunk.done)throw Error('Fixture exited');logs+=new TextDecoder().decode(chunk.value);}
  const base='http://127.0.0.1:'+logs.match(/listening on 127.0.0.1:(\d+)/)![1];
  const call=(path:string,cookie:string,method='GET',body?:unknown)=>fetch(base+'/api'+path,{method,headers:{'X-Openbacky':'1','Content-Type':'application/json',...(cookie?{Cookie:cookie}:{})},body:body===undefined?undefined:JSON.stringify(body)});
  const setup=await call('/auth/setup','','POST',{email:'owner@example.test',password:'fixture-password-long',setupToken:'fixture-setup-long-enough-key'});expect(setup.status).toBe(200);
  const owner=(await setup.json()).user.id,cookie=setup.headers.get('set-cookie')!.split(';')[0];
  const created=await call('/users',cookie,'POST',{email:'member@example.test'});expect(created.status).toBe(201);const temporary=(await created.json()).temporaryPassword;
  const login=await call('/auth/login','','POST',{email:'member@example.test',password:temporary});
  const changed=await call('/auth/password',login.headers.get('set-cookie')!.split(';')[0],'POST',{currentPassword:temporary,newPassword:'member-password-long'});expect(changed.status).toBe(200);
  const memberCookie=changed.headers.get('set-cookie')!.split(';')[0];
  db=new Database(join(directory,'openbacky.sqlite'));
  const member=(db.query("SELECT id FROM users WHERE email='member@example.test'").get() as any).id;
  const recipients=['Maya','Kai','Expired'].map(name=>{const id=crypto.randomUUID();db!.query("INSERT INTO users(id,email,password,role,created,display_name) VALUES(?,?,'unused','MEMBER',1,?)").run(id,name+'@example.test',name);return id;});
  const fixture=seedDeletionImpact(db,owner,recipients);
  db.query("UPDATE recipient_shares SET permission='CONTRIBUTE' WHERE entry_id=?").run(fixture.folder);
  db.query('INSERT INTO recipient_shares(id,owner,recipient,entry_id,created,page_key) VALUES(?,?,?,?,1,?)').run(crypto.randomUUID(),owner,member,fixture.file,Date.now());
  const hidden=crypto.randomUUID();db.query("INSERT INTO albums(id,owner,title,created,hidden) VALUES(?,?,'Just these',1,1)").run(hidden,owner);
  db.query('INSERT INTO album_items(album_id,entry_id,contributor,created,position) VALUES(?,?,?,1,1)').run(hidden,fixture.file,owner);
  const get=(id:string,auth=cookie,query='')=>call('/entries/'+id+'/audience'+query,auth);

  const result=await get(fixture.file);expect(result.status).toBe(200);const value=await result.json();
  expect(Object.keys(value).sort()).toEqual(['albums','guests','inOtherAlbums','links','people']);
  expect(value.albums).toEqual([{id:fixture.album,title:'Shared album'}]);expect(value.inOtherAlbums).toBe(false);expect(value.guests).toEqual([]);
  expect(value.people.map((p:any)=>p.name)).toEqual(['Kai','Maya','member']);
  const [kai,maya,recipient]=value.people;
  expect(kai.id).toBe(recipients[1]);expect(routes(kai.access)).toEqual([['album','Shared album','VIEW'],['album-member','Shared album','VIEW']]);
  expect(kai.access[1].expiresAt).toBeNull();expect(kai.access[0].expiresAt).toBeGreaterThan(Date.now());
  expect(routes(maya.access)).toEqual([['direct',null,'VIEW'],['folder','Shared folder','CONTRIBUTE']]);expect(maya.access[1].source.id).toBe(fixture.folder);
  expect(recipient.id).toBe(member);expect(routes(recipient.access)).toEqual([['direct',null,'VIEW']]);
  expect(value.links.map((l:any)=>l.id).sort()).toEqual(fixture.links.slice().sort());
  expect(value.links.map((l:any)=>[l.route,l.source?.name??null,l.expiresAt===null]).sort()).toEqual([['album','Shared album',false],['direct',null,false],['folder','Shared folder',true]]);
  expect(value.links.every((l:any)=>typeof l.allowDownload==='boolean')).toBe(true);
  const text=JSON.stringify(value);expect(text).not.toContain('secret-');expect(text).not.toContain('token');expect(text).not.toContain('Expired');expect(text).not.toContain('Just these');

  // Share just these collections add their audience without being named as albums.
  db.query("INSERT INTO album_grants(album_id,user_id,permission) VALUES(?,?,'VIEW')").run(hidden,recipients[0]);
  const collection=await(await get(fixture.file)).json();expect(collection.albums).toEqual([{id:fixture.album,title:'Shared album'}]);
  expect(routes(collection.people.find((p:any)=>p.name==='Maya').access)).toContainEqual(['collection-member','Just these','VIEW']);
  db.query('DELETE FROM album_grants WHERE album_id=?').run(hidden);

  // A folder inherits only from itself and folders above it, unlike deletion which reaches its contents.
  const folder=await(await get(fixture.folder)).json();
  expect(folder.albums).toEqual([]);expect(folder.people.map((p:any)=>[p.name,routes(p.access)])).toEqual([['Maya',[['direct',null,'CONTRIBUTE']]]]);
  expect(folder.links.map((l:any)=>l.route)).toEqual(['direct']);

  expect(await(await get(fixture.privateFile)).json()).toEqual({albums:[],inOtherAlbums:false,people:[],guests:[],links:[]});
  const otherAlbum=crypto.randomUUID();
  db.query("INSERT INTO albums(id,owner,title,created) VALUES(?,?,'Private contributed album',1)").run(otherAlbum,recipients[0]);
  db.query('INSERT INTO album_items(album_id,entry_id,contributor,created,position) VALUES(?,?,?,1,1)').run(otherAlbum,fixture.privateFile,owner);
  db.query("INSERT INTO album_grants(album_id,user_id,permission) VALUES(?,?,'VIEW')").run(otherAlbum,recipients[1]);
  const other=await(await get(fixture.privateFile)).json();expect(other).toEqual({albums:[],inOtherAlbums:true,people:[],guests:[],links:[]});

  expect((await get(fixture.file,'')).status).toBe(401);
  expect((await get(fixture.file,memberCookie)).status).toBe(404);
  const foreign=crypto.randomUUID();db.query("INSERT INTO entries(id,owner,name,kind,size,created,modified) VALUES(?,?,'Other space','file',0,1,1)").run(foreign,member);
  expect((await get(foreign)).status).toBe(404);
  // An administrator browsing another space still cannot read its audience.
  expect((await get(foreign,cookie,'?space='+member)).status).toBe(403);
  expect((await get(foreign,memberCookie)).status).toBe(200);
  db.query('UPDATE users SET disabled=1 WHERE id=?').run(recipients[0]);expect((await(await get(fixture.file)).json()).people.map((p:any)=>p.name)).toEqual(['Kai','member']);
  db.query('UPDATE entries SET deleted_at=1 WHERE id=?').run(fixture.file);expect((await get(fixture.file)).status).toBe(404);
 }finally{db?.close();child.kill();await child.exited;rmSync(directory,{recursive:true,force:true});}
});
