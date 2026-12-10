import {test,expect} from 'bun:test';
import {Database} from 'bun:sqlite';
import {mkdtempSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {seedDeletionImpact} from './fixtures/deletion-impact';

test('self-hosted deletion audience includes inherited and album access, deduplicates and protects other spaces',async()=>{
 const directory=mkdtempSync(join(tmpdir(),'openbacky-delete-'));
 const child=Bun.spawn(['bun','server/index.ts'],{env:{...process.env,DATA_DIR:directory,HOST:'127.0.0.1',PORT:'0',SETUP_TOKEN:'fixture-setup-long-enough-key'},stdout:'pipe',stderr:'pipe'});
 let db:Database|undefined;
 try{
  const reader=child.stdout.getReader();let logs='';while(!/listening on 127.0.0.1:(\d+)/.test(logs)){const chunk=await reader.read();if(chunk.done)throw Error('Fixture exited');logs+=new TextDecoder().decode(chunk.value);}
  const base='http://127.0.0.1:'+logs.match(/listening on 127.0.0.1:(\d+)/)![1];
  const setup=await fetch(base+'/api/auth/setup',{method:'POST',headers:{'X-Openbacky':'1','Content-Type':'application/json'},body:JSON.stringify({email:'owner@example.test',password:'fixture-password-long',setupToken:'fixture-setup-long-enough-key'})});expect(setup.status).toBe(200);
  const owner=(await setup.json()).user.id,cookie=setup.headers.get('set-cookie')!.split(';')[0];
  db=new Database(join(directory,'openbacky.sqlite'));
  db.exec('PRAGMA busy_timeout=5000'); // This fixture writes alongside the running API.
  const recipients=['Maya','Kai','Expired'].map(name=>{const id=crypto.randomUUID();db!.query("INSERT INTO users(id,email,password,role,created,display_name) VALUES(?,?,'unused','MEMBER',1,?)").run(id,name+'@example.test',name);return id;});
  const fixture=seedDeletionImpact(db,owner,recipients);
  const get=(id:string,auth=true)=>fetch(base+'/api/entries/'+id+'/deletion-impact',{headers:{'X-Openbacky':'1',...(auth?{Cookie:cookie}:{})}});
  for(const id of [fixture.file,fixture.folder]){const result=await get(id);expect(result.status).toBe(200);const value=await result.json();expect(value.people.map((p:any)=>p.name)).toEqual(['Kai','Maya']);expect(value.linkIds.sort()).toEqual(fixture.links.sort());expect(JSON.stringify(value)).not.toContain('secret-');}
  expect(await(await get(fixture.privateFile)).json()).toEqual({people:[],linkIds:[]});
  const otherAlbum=crypto.randomUUID();
  db.query("INSERT INTO albums(id,owner,title,created) VALUES(?,?,'Private contributed album',1)").run(otherAlbum,recipients[0]);
  db.query('INSERT INTO album_items(album_id,entry_id,contributor,created,position) VALUES(?,?,?,1,1)').run(otherAlbum,fixture.privateFile,owner);
  db.query("INSERT INTO album_grants(album_id,user_id,permission) VALUES(?,?,'VIEW')").run(otherAlbum,recipients[1]);
  expect(await(await get(fixture.privateFile)).json()).toEqual({people:[],linkIds:[],inOtherAlbums:true});

  expect((await get(fixture.file,false)).status).toBe(401);
  const foreign=crypto.randomUUID();db.query("INSERT INTO entries(id,owner,name,kind,size,created,modified) VALUES(?,?,'Other space','file',0,1,1)").run(foreign,recipients[0]);expect((await get(foreign)).status).toBe(404);
  db.query('UPDATE users SET disabled=1 WHERE id=?').run(recipients[0]);expect((await(await get(fixture.file)).json()).people.map((p:any)=>p.name)).toEqual(['Kai']);
  db.query('UPDATE entries SET deleted_at=1 WHERE id=?').run(fixture.file);expect((await get(fixture.file)).status).toBe(404);
 }finally{db?.close();child.kill();await child.exited;rmSync(directory,{recursive:true,force:true});}
});
