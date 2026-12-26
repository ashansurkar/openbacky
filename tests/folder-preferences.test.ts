import {test,expect,beforeAll,afterAll} from 'bun:test';
import {spawn} from 'node:child_process';
import {mkdtempSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {Database} from 'bun:sqlite';
import {migrateCore,SCHEMA_VERSION} from '../server/core.ts';
import {checkPinnedFolders,checkKeepOutOfPhotos} from './fixtures/folder-preferences';
const directory=mkdtempSync(join(tmpdir(),'openbacky-folder-preferences-'));
let child:any,base='',database:Database;
async function request(path:string,method='GET',body?:unknown,session=''){
 const response=await fetch(base+'/api'+path,{method,headers:{'X-Openbacky':'1',Cookie:session,...(body===undefined?{}:{'Content-Type':'application/json'})},body:body===undefined?undefined:JSON.stringify(body)});
 const text=await response.text();let value:any;try{value=JSON.parse(text);}catch{value=text;}return{status:response.status,value,headers:response.headers};
}
const cookie=(response:{headers:Headers})=>response.headers.get('set-cookie')!.split(';')[0];
async function member(admin:string,email:string){
 const created=await request('/users','POST',{email,role:'MEMBER'},admin),login=await request('/auth/login','POST',{email,password:created.value.temporaryPassword});
 const session=cookie(await request('/auth/password','POST',{currentPassword:created.value.temporaryPassword,newPassword:email+'-password'},cookie(login)));
 return{...(await request('/auth/status','GET',undefined,session)).value.user,session};
}
const people:Record<string,any>={};
const call=(who:{id:string},path:string,method='GET',body?:unknown)=>request(path,method,body,Object.values(people).find(item=>item.id===who.id).session);
beforeAll(async()=>{
 child=spawn(process.execPath,['server/index.ts'],{env:{...process.env,PORT:'0',HOST:'127.0.0.1',DATA_DIR:directory,SETUP_TOKEN:'folder-setup-long-enough-key'},stdio:['ignore','pipe','pipe']});
 await new Promise<void>((resolve,reject)=>{let logs='';const timer=setTimeout(()=>reject(Error(logs)),10000);child.stderr.on('data',(d:Buffer)=>logs+=d);child.stdout.on('data',(d:Buffer)=>{logs+=d;const match=/listening on 127.0.0.1:(\d+)/.exec(String(d));if(match){base='http://127.0.0.1:'+match[1];clearTimeout(timer);resolve();}});child.once('exit',()=>{clearTimeout(timer);reject(Error(logs));});});
 const setup=await request('/auth/setup','POST',{email:'folders@example.test',password:'folders-password',setupToken:'folder-setup-long-enough-key'}),session=cookie(setup);
 people.owner={...(await request('/auth/status','GET',undefined,session)).value.user,session};
 people.recipient=await member(session,'pin-recipient@example.test');people.outsider=await member(session,'pin-outsider@example.test');
 database=new Database(join(directory,'openbacky.sqlite'));database.exec('PRAGMA busy_timeout=5000;PRAGMA foreign_keys=ON');
});
afterAll(async()=>{database?.close();if(child&&child.exitCode===null)await new Promise(resolve=>{child.once('exit',resolve);child.kill('SIGTERM');});rmSync(directory,{recursive:true,force:true});});

test('self-hosted pinned folders stay personal, follow folder access and are limited',async()=>{
 await checkPinnedFolders(database,{owner:people.owner,recipient:people.recipient,outsider:people.outsider},call);
});

test('self-hosted folders kept out of Photos leave the feed for owners and recipients',async()=>{
 await checkKeepOutOfPhotos(database,{owner:people.owner,recipient:people.recipient},call);
});

test('SQLite version 41 adds folder preferences to a version 40 database once',()=>{
 const db=new Database(':memory:');db.exec(`PRAGMA foreign_keys=ON;CREATE TABLE users(id TEXT PRIMARY KEY);CREATE TABLE entries(id TEXT PRIMARY KEY,owner TEXT NOT NULL REFERENCES users(id),parent TEXT,connector_id TEXT,name TEXT NOT NULL,kind TEXT NOT NULL,deleted_at INTEGER);
 -- Migration 49 links guest files to both entries and albums. Keep the parent for the cascade below.
 CREATE TABLE albums(id TEXT PRIMARY KEY,owner TEXT,created INTEGER,updated INTEGER);
 INSERT INTO users VALUES('owner');INSERT INTO entries(id,owner,name,kind) VALUES('folder','owner','Kept','folder');PRAGMA user_version=40;`);
 migrateCore(db);migrateCore(db);
 expect(db.query('PRAGMA user_version').get()).toEqual({user_version:SCHEMA_VERSION});
 expect(db.query("SELECT name,keep_out_of_photos FROM entries WHERE id='folder'").get()).toEqual({name:'Kept',keep_out_of_photos:0});
 expect(()=>db.query("UPDATE entries SET keep_out_of_photos=2 WHERE id='folder'").run()).toThrow();
 db.query("INSERT INTO pinned_folders(user_id,entry_id,created) VALUES('owner','folder',1)").run();
 db.query("DELETE FROM entries WHERE id='folder'").run();db.query("DELETE FROM users WHERE id='owner'").run();
 expect(db.query('SELECT COUNT(*) n FROM pinned_folders').get()).toEqual({n:0});
 db.exec('PRAGMA user_version='+(SCHEMA_VERSION+1));expect(()=>migrateCore(db)).toThrow('newer');db.close();
});
