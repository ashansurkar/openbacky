import {test,expect} from 'bun:test';
import {spawn,type ChildProcess} from 'node:child_process';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {Database} from 'bun:sqlite';

type Api=(path:string,method?:string,data?:unknown,cookie?:string)=>Promise<Response>;

async function start(directory:string,quota:number){
 const child=spawn(process.execPath,['server/index.ts'],{env:{...process.env,DATA_DIR:directory,HOST:'127.0.0.1',PORT:'0',PUBLIC_ORIGIN:'',SETUP_TOKEN:'shared-quota-long-enough-key',STORAGE_QUOTA_BYTES:String(quota)},stdio:['ignore','pipe','pipe']});
 const base=await new Promise<string>((resolve,reject)=>{let logs='';const timer=setTimeout(()=>reject(Error('Fixture startup timed out')),10000);child.stderr!.on('data',d=>logs+=d);child.stdout!.on('data',d=>{const match=/listening on 127.0.0.1:(\d+)/.exec(String(d));if(match){clearTimeout(timer);resolve('http://127.0.0.1:'+match[1]);}});child.once('exit',()=>{clearTimeout(timer);reject(Error(logs));});});
 const api:Api=async(path,method='GET',data,cookie='')=>fetch(base+'/api'+path,{method,headers:{'X-Openbacky':'1',...(cookie?{Cookie:cookie}:{}),'Content-Type':typeof data==='string'?'text/plain':'application/json',...(method==='PUT'?{'X-Upload-Id':crypto.randomUUID()}:{})},body:typeof data==='string'?data:data===undefined?undefined:JSON.stringify(data)});
 const stop=()=>child.exitCode===null&&child.signalCode===null?new Promise<void>(resolve=>{child.once('exit',()=>resolve());child.kill('SIGTERM');}):Promise.resolve();
 return{api,stop};
}
// STORAGE_QUOTA_BYTES is one allowance for every space on the server, not an allowance for each space.
async function fixture(quota:number,use:(api:Api,admin:string,member:string,memberId:string,directory:string,restart:()=>Promise<Api>)=>Promise<void>){
 const directory=mkdtempSync(join(tmpdir(),'openbacky-shared-quota-'));let server:Awaited<ReturnType<typeof start>>|undefined;
 try{
  server=await start(directory,quota);const api:Api=(...args)=>server!.api(...args);
  const session=(response:Response)=>response.headers.get('set-cookie')!.split(';')[0];
  const setup=await api('/auth/setup','POST',{email:'admin@example.test',password:'shared-quota-admin-password',setupToken:'shared-quota-long-enough-key'});expect(setup.status).toBe(200);const admin=session(setup);
  const created=await api('/users','POST',{email:'member@example.test',displayName:'Member',role:'MEMBER'},admin);expect(created.status).toBe(201);const {id,temporaryPassword}=await created.json();
  const login=await api('/auth/login','POST',{email:'member@example.test',password:temporaryPassword});expect(login.status).toBe(200);
  const changed=await api('/auth/password','POST',{currentPassword:temporaryPassword,newPassword:'shared-quota-member-password'},session(login));expect(changed.status).toBe(200);
  await use(api,admin,session(changed),id,directory,async()=>{await server!.stop();server=await start(directory,quota);return api;});
 }finally{await server?.stop();rmSync(directory,{recursive:true,force:true});}
}
const upload=(api:Api,cookie:string,name:string,body:string)=>api('/upload?name='+name,'PUT',body,cookie);
const storage=async(api:Api,cookie:string)=>(await api('/storage','GET',undefined,cookie)).json();

test('every space draws on the one managed allowance',()=>fixture(25,async(api,admin,member,memberId)=>{
 const own=(await(await upload(api,admin,'admin.txt','0123456789')).json()).entry;
 expect((await upload(api,member,'member.txt','abcdefghij')).status).toBe(201);
 // Each person sees their own use and the household's together, so 5 bytes remain, not 15.
 expect(await storage(api,admin)).toMatchObject({managedUsed:10,householdManagedUsed:20,quota:25});
 expect(await storage(api,member)).toMatchObject({managedUsed:10,householdManagedUsed:20,quota:25});
 // Ten more bytes fit either space alone but not the shared allowance: uploads, resumable uploads, copies,
 // batch copies and saving a received file all refuse.
 expect((await upload(api,admin,'more.txt','0123456789')).status).toBe(413);
 expect((await upload(api,member,'more.txt','0123456789')).status).toBe(413);
 expect((await api('/uploads','POST',{id:crypto.randomUUID(),name:'resumable.txt',size:10,mime:'text/plain'},member)).status).toBe(413);
 const folder=(await(await api('/folders','POST',{name:'copies'},admin)).json()).entry.id;
 expect((await api('/entries/'+own.id+'/copy','POST',{parent:folder},admin)).status).toBe(413);
 expect((await api('/batches','POST',{kind:'copy',entryIds:[own.id],parent:folder},admin)).status).toBe(413);
 const shared=await api('/recipient-shares','POST',{entryId:own.id,recipientId:memberId},admin);expect(shared.status).toBe(201);
 expect((await api('/received/'+(await shared.json()).id+'/save','POST',{},member)).status).toBe(413);
 // What is left of the allowance is still usable by anyone.
 expect((await upload(api,member,'last.txt','12345')).status).toBe(201);
 expect(await storage(api,admin)).toMatchObject({managedUsed:10,householdManagedUsed:25});
}));

test('space held for one person’s unfinished upload is unavailable to the others',()=>fixture(25,async(api,admin,member)=>{
 expect((await api('/uploads','POST',{id:crypto.randomUUID(),name:'held.txt',size:20,mime:'text/plain'},member)).status).toBe(201);
 expect(await storage(api,admin)).toMatchObject({managedUsed:0,householdManagedUsed:20});
 expect((await upload(api,admin,'admin.txt','0123456789')).status).toBe(413);
 expect((await upload(api,admin,'admin.txt','01234')).status).toBe(201);
}));

// A copy's held space counts for everyone, so it must not outlive the copy: disabling its owner or
// restarting the server finishes or cancels it.
async function settled(directory:string,id:string){
 for(let i=0;i<200;i++){const db=new Database(join(directory,'openbacky.sqlite'));try{const row:any=db.query('SELECT status,reserved_bytes FROM batch_operations WHERE id=?').get(id);if(!['pending','running'].includes(row.status))return row;}finally{db.close();}await Bun.sleep(10);}
 throw Error('The copy did not settle.');
}
function holdCopy(directory:string,owner:string,bytes:number){
 const db=new Database(join(directory,'openbacky.sqlite')),id=crypto.randomUUID();
 try{db.query("INSERT INTO batch_operations(id,owner,kind,status,total,created,updated,reserved_bytes) VALUES(?,?,'copy','pending',0,1,1,?)").run(id,owner,bytes);}finally{db.close();}
 return id;
}
test('disabling a member releases the space their unfinished copies held',()=>fixture(25,async(api,admin,member,memberId,directory)=>{
 const held=holdCopy(directory,memberId,20);
 expect((await upload(api,admin,'admin.txt','0123456789')).status).toBe(413);
 expect((await api('/users/'+memberId,'PATCH',{disabled:true},admin)).status).toBe(200);
 expect(await settled(directory,held)).toEqual({status:'cancelled',reserved_bytes:0});
 expect((await upload(api,admin,'admin.txt','0123456789')).status).toBe(201);
}));
test('a restart finishes unfinished copies, so their held space returns to the household',()=>fixture(25,async(api,admin,member,memberId,directory,restart)=>{
 const held=holdCopy(directory,memberId,20);
 expect((await upload(api,admin,'admin.txt','0123456789')).status).toBe(413);
 await restart();
 expect((await settled(directory,held)).reserved_bytes).toBe(0);
 const login=await api('/auth/login','POST',{email:'admin@example.test',password:'shared-quota-admin-password'});
 expect((await upload(api,login.headers.get('set-cookie')!.split(';')[0],'admin.txt','0123456789')).status).toBe(201);
}));
