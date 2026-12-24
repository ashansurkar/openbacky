import {test,expect,mock} from 'bun:test';
import {spawn,type ChildProcess} from 'node:child_process';
import {mkdtempSync,readFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {nativeContractSupported,SERVER_NATIVE_CONTRACT,type ServerInfo} from '../src/lib/server-info';
import {ANDROID_NATIVE_CONTRACT_VERSION} from '../src/lib/native-sync-contract';
import {HOSTED_RUNTIME,hostedModule} from './runtimes';

mock.module('cloudflare:workers',()=>({DurableObject:class{},WorkerEntrypoint:class{}}));
const worker=HOSTED_RUNTIME?(await hostedModule('../cloudflare/worker.ts')).default:null;
const version=JSON.parse(readFileSync(new URL('../package.json',import.meta.url),'utf8')).version;
// Hosted runs main, so it reports the self-hosted release that main names.
const release=JSON.parse(readFileSync(new URL('../self-hosted-release.json',import.meta.url),'utf8')).version;
const shape=(info:ServerInfo)=>{
 expect(Object.keys(info).sort()).toEqual(['edition','features','nativeContract','origin','product','revision','version']);
 expect(Object.keys(info.features).sort()).toEqual(['deviceBackup','emailSignIn','googleSignIn','homeRoutes','nativePush','passkeys']);
 expect(info.product).toBe('openBacky');expect(info.nativeContract).toEqual({min:ANDROID_NATIVE_CONTRACT_VERSION,max:ANDROID_NATIVE_CONTRACT_VERSION});
};

test('the native contract range accepts the app contract and rejects others',()=>{
 expect(nativeContractSupported({nativeContract:SERVER_NATIVE_CONTRACT},ANDROID_NATIVE_CONTRACT_VERSION)).toBe(true);
 for(const contract of [0,ANDROID_NATIVE_CONTRACT_VERSION+1,1.5,Number.NaN])expect(nativeContractSupported({nativeContract:{min:1,max:1}},contract)).toBe(false);
 expect(nativeContractSupported({nativeContract:{min:1,max:3}},2)).toBe(true);
});

async function selfHosted(publicOrigin:string,check:(url:string)=>Promise<void>){
 const dir=mkdtempSync(join(tmpdir(),'openbacky-server-info-'));let child:ChildProcess|undefined;
 try{
  child=spawn(process.execPath,['--no-env-file','server/index.ts'],{env:{...process.env,DATA_DIR:dir,HOST:'127.0.0.1',PORT:'0',PUBLIC_ORIGIN:publicOrigin},stdio:['ignore','pipe','pipe']});
  const url=await new Promise<string>((resolve,reject)=>{const timer=setTimeout(()=>reject(Error('server did not start')),15000);
   child!.stdout!.on('data',value=>{const match=/listening on 127.0.0.1:(\d+)/.exec(String(value));if(match){clearTimeout(timer);resolve('http://127.0.0.1:'+match[1]);}});});
  await check(url);
 }finally{if(child&&child.exitCode===null)await new Promise<void>(resolve=>{child!.once('exit',()=>resolve());child!.kill('SIGTERM');});rmSync(dir,{recursive:true,force:true});}
}

test('a self-hosted server describes itself without authentication or caching',async()=>{
 await selfHosted('',async url=>{
  const response=await fetch(url+'/api/server-info');
  expect(response.status).toBe(200);expect(response.headers.get('cache-control')).toBe('no-store');
  const info=await response.json() as ServerInfo;shape(info);
  // Without PUBLIC_ORIGIN the request's Host may be a proxy-internal name, so no canonical origin is claimed.
  expect(info).toMatchObject({edition:'self-hosted',version,revision:null,origin:null,
   features:{deviceBackup:true,nativePush:false,emailSignIn:false,googleSignIn:false,passkeys:false,homeRoutes:false}});
  // The Android app only uses passkeys on hosted openBacky, so self-hosted servers publish no asset links,
  // even though the web build contains hosted openBacky's file.
  for(const method of ['GET','HEAD'])expect((await fetch(url+'/.well-known/assetlinks.json',{method})).status).toBe(404);
 });
},20000);

test('a self-hosted server with PUBLIC_ORIGIN reports it as the canonical origin',async()=>{
 await selfHosted('https://files.example.test/',async url=>{
  const info=await (await fetch(url+'/api/server-info',{headers:{Host:'openbacky:8080'}})).json() as ServerInfo;shape(info);
  expect(info.origin).toBe('https://files.example.test');
  expect(info.features.passkeys).toBe(true);
 });
},20000);

test.skipIf(!HOSTED_RUNTIME)('the hosted Worker describes itself with its configured origin and sign-in options',async()=>{
 const call=(env:Record<string,unknown>)=>worker!.fetch(new Request('https://app.example.test/api/server-info'),env as any,{waitUntil(){}} as any);
 const plain=await call({PUBLIC_ORIGIN:'https://app.example.test/'});
 expect(plain.status).toBe(200);expect(plain.headers.get('cache-control')).toBe('no-store');
 const info=await plain.json() as ServerInfo;shape(info);
 // Only the deploy build knows the commit, so the unbundled Worker reports none.
 expect(info).toMatchObject({edition:'hosted',version:release,revision:null,origin:'https://app.example.test',features:{deviceBackup:true,nativePush:false,passkeys:false,googleSignIn:false,homeRoutes:false}});
 const configured=await (await call({PUBLIC_ORIGIN:'https://app.example.test',BETTER_AUTH_SECRET:'s'.repeat(40),AUTH_PROVIDER:'magic',GOOGLE_WEB_CLIENT_ID:'123456-abcdef.apps.googleusercontent.com'})).json() as ServerInfo;
 expect(configured.features.passkeys).toBe(true);expect(configured.features.googleSignIn).toBe(true);
});
