import {test,expect} from 'bun:test';
import {spawn,type ChildProcess} from 'node:child_process';
import {existsSync,mkdtempSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';

// openBacky never generates a setup key: the operator supplies SETUP_TOKEN (24+ characters) to create the owner.
async function withServer(setupToken:string|undefined,run:(url:string,dir:string)=>Promise<void>,prepare?:(dir:string)=>void){
 const dir=mkdtempSync(join(tmpdir(),'openbacky-setup-token-'));prepare?.(dir);let child:ChildProcess|undefined;
 try{
  const env:Record<string,string|undefined>={...process.env,DATA_DIR:dir,HOST:'127.0.0.1',PORT:'0',PUBLIC_ORIGIN:'',SETUP_TOKEN:setupToken};
  if(setupToken===undefined)delete env.SETUP_TOKEN;
  child=spawn(process.execPath,['--no-env-file','server/index.ts'],{env,stdio:['ignore','pipe','pipe']});
  const url=await new Promise<string>((resolve,reject)=>{const timer=setTimeout(()=>reject(Error('server did not start')),15000);
   child!.stdout!.on('data',value=>{const match=/listening on 127.0.0.1:(\d+)/.exec(String(value));if(match){clearTimeout(timer);resolve('http://127.0.0.1:'+match[1]);}});});
  await run(url,dir);
 }finally{if(child&&child.exitCode===null)await new Promise<void>(resolve=>{child!.once('exit',()=>resolve());child!.kill('SIGTERM');});rmSync(dir,{recursive:true,force:true});}
}
const headers={'X-Openbacky':'1','Content-Type':'application/json'};
const owner={email:'setup-owner@example.test',password:'setup-owner-fixture-password'};
const setup=(url:string,setupToken:string)=>fetch(url+'/api/auth/setup',{method:'POST',headers,body:JSON.stringify({...owner,setupToken})});
const status=async(url:string)=>(await fetch(url+'/api/auth/status',{headers})).json();

test('without SETUP_TOKEN no key is generated and owner setup is refused with guidance',async()=>{
 await withServer(undefined,async(url,dir)=>{
  expect(existsSync(join(dir,'setup-token'))).toBe(false);
  expect(await status(url)).toMatchObject({setupRequired:true,setupKeyHelp:expect.stringContaining('Set SETUP_TOKEN')});
  const refused=await setup(url,'anything-at-all-guessed-here');expect(refused.status).toBe(503);
  expect((await refused.json()).error).toContain('SETUP_TOKEN');
 });
});

test('a SETUP_TOKEN shorter than 24 characters is refused',async()=>{
 await withServer('short-setup-token',async url=>{
  expect((await status(url)).setupKeyHelp).toContain('at least 24 characters');
  expect((await setup(url,'short-setup-token')).status).toBe(503);
 });
});

test('a valid SETUP_TOKEN creates the owner once and a key file from an earlier release is removed',async()=>{
 const key='a-sufficiently-long-setup-token-value';
 await withServer(key,async(url,dir)=>{
  expect(existsSync(join(dir,'setup-token'))).toBe(false);
  const before=await status(url);expect(before.setupRequired).toBe(true);expect(before.setupKeyHelp).toBeUndefined();
  expect((await setup(url,'wrong-but-long-enough-setup-token')).status).toBe(401);
  const created=await setup(url,key);expect(created.status).toBeLessThan(300);
  expect((await status(url)).setupRequired).toBe(false);
  expect((await setup(url,key)).status).toBe(409);
 },dir=>writeFileSync(join(dir,'setup-token'),'legacy-generated-key'));
});
