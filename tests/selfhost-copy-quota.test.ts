import {test,expect} from 'bun:test';
import {spawn,type ChildProcess} from 'node:child_process';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {Database} from 'bun:sqlite';

async function fixture(quota:number,use:(api:(path:string,method?:string,data?:unknown)=>Promise<Response>,directory:string)=>Promise<void>){
 const directory=mkdtempSync(join(tmpdir(),'openbacky-copy-quota-'));let child:ChildProcess|undefined,base='',cookie='';
 try{
  child=spawn(process.execPath,['server/index.ts'],{env:{...process.env,DATA_DIR:directory,HOST:'127.0.0.1',PORT:'0',PUBLIC_ORIGIN:'',SETUP_TOKEN:'quota-fixture-long-enough-key',STORAGE_QUOTA_BYTES:String(quota)},stdio:['ignore','pipe','pipe']});
  base=await new Promise<string>((resolve,reject)=>{let logs='';const timer=setTimeout(()=>reject(Error('Fixture startup timed out')),10000);child!.stderr!.on('data',d=>logs+=d);child!.stdout!.on('data',d=>{const match=/listening on 127.0.0.1:(\d+)/.exec(String(d));if(match){clearTimeout(timer);resolve('http://127.0.0.1:'+match[1]);}});child!.once('exit',()=>{clearTimeout(timer);reject(Error(logs));});});
  const api=async(path:string,method='GET',data?:unknown)=>fetch(base+'/api'+path,{method,headers:{'X-Openbacky':'1',...(cookie?{Cookie:cookie}:{}),'Content-Type':typeof data==='string'?'text/plain':'application/json',...(method==='PUT'?{'X-Upload-Id':crypto.randomUUID()}:{})},body:typeof data==='string'?data:data===undefined?undefined:JSON.stringify(data)});
  const setup=await api('/auth/setup','POST',{email:'quota@example.test',password:'quota-fixture-password',setupToken:'quota-fixture-long-enough-key'});expect(setup.status).toBe(200);cookie=setup.headers.get('set-cookie')!.split(';')[0];await use(api,directory);
 }finally{if(child&&child.exitCode===null&&child.signalCode===null)await new Promise<void>(resolve=>{child!.once('exit',()=>resolve());child!.kill('SIGTERM');});rmSync(directory,{recursive:true,force:true});}
}
async function completed(api:(path:string)=>Promise<Response>){for(let i=0;i<100;i++){const body=await(await api('/batches')).json();if(body.batches.every((b:any)=>!['pending','running'].includes(b.status)))return body.batches;await Bun.sleep(10);}throw Error('Copy batches did not settle.');}

for(const mode of ['batch','direct'])test('concurrent '+mode+' copies cannot exceed quota',()=>fixture(25,async api=>{
 const file=(await(await api('/upload?name=original.txt','PUT','0123456789')).json()).entry,folders=[];
 for(let i=0;i<2;i++)folders.push((await(await api('/folders','POST',{name:'target'+i})).json()).entry.id);
 const statuses=await Promise.all(folders.map(async parent=>(await api(mode==='batch'?'/batches':'/entries/'+file.id+'/copy','POST',mode==='batch'?{kind:'copy',entryIds:[file.id],parent}:{parent})).status));
 expect(statuses.sort()).toEqual(mode==='batch'?[202,413]:[201,413]);
 if(mode==='batch'){const batches=await completed(api);expect(batches).toHaveLength(1);expect(batches[0]).toMatchObject({status:'completed',completed:1,failed:0});}
 const entries=(await(await api('/entries?connector=all&view=recent')).json()).entries;expect(entries.reduce((sum:number,e:any)=>sum+e.size,0)).toBe(20);
}));

test('multi-file batch releases each reservation as its copy becomes visible',()=>fixture(20,async api=>{
 const ids=[];for(let i=0;i<2;i++)ids.push((await(await api('/upload?name=file'+i+'.txt','PUT','12345')).json()).entry.id);
 const folder=(await(await api('/folders','POST',{name:'copies'})).json()).entry.id;
 expect((await api('/batches','POST',{kind:'copy',entryIds:ids,parent:folder})).status).toBe(202);
 expect((await completed(api))[0]).toMatchObject({status:'completed',completed:2,failed:0});
}));

test('retry cannot release reservations belonging to an active batch',()=>fixture(100,async(api,directory)=>{
 const file=(await(await api('/upload?name=source.txt','PUT','0123456789')).json()).entry;
 const db=new Database(join(directory,'openbacky.sqlite'));
 try{for(const status of ['pending','running']){
  const id=crypto.randomUUID();db.prepare('INSERT INTO batch_operations(id,owner,kind,status,total,created,updated,reserved_bytes) VALUES(?,?,?, ?,1,1,1,10)').run(id,file.owner||db.query('SELECT owner FROM entries WHERE id=?').get(file.id).owner,'copy',status);
  expect((await api('/batches/'+id+'/retry','POST',{})).status).toBe(409);
  expect(db.query('SELECT reserved_bytes FROM batch_operations WHERE id=?').get(id).reserved_bytes).toBe(10);
 }}finally{db.close();}
}));
