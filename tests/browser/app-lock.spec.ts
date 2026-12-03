import {test as base,expect,type Page} from '@playwright/test';
import {spawn,type ChildProcess} from 'node:child_process';
import {mkdtempSync,rmSync,mkdirSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
const evidence='factory/evidence/biometric-unlock-1018a';
const test=base.extend<{app:string}>({app:async({},use)=>{
  const dir=mkdtempSync(join(tmpdir(),'openbacky-app-lock-'));let child:ChildProcess|undefined;
  try{
    child=spawn('bun',['server/index.ts'],{env:{...process.env,DATA_DIR:dir,HOST:'127.0.0.1',PORT:'0',PUBLIC_ORIGIN:'',SETUP_TOKEN:'app-lock-fixture-long-enough-key'},stdio:['ignore','pipe','pipe']});
    const url=await new Promise<string>((resolve,reject)=>{let logs='';const timer=setTimeout(()=>reject(Error(logs)),10000);child!.stderr!.on('data',d=>logs+=d);child!.stdout!.on('data',d=>{const match=/listening on 127.0.0.1:(\d+)/.exec(String(d));if(match){clearTimeout(timer);resolve('http://127.0.0.1:'+match[1]);}});child!.once('exit',()=>{clearTimeout(timer);reject(Error(logs));});});
    await use(url);
  }finally{if(child&&child.exitCode===null&&child.signalCode===null)await new Promise<void>(resolve=>{child!.once('exit',()=>resolve());child!.kill('SIGTERM');});rmSync(dir,{recursive:true,force:true});}
}});
test.use({serviceWorkers:'block'});
async function fixture(page:Page,available=true,plugin=true){
  await page.addInitScript(({available,plugin})=>{
    const w=window as any;w.androidBridge={};w.appLockFixture={enabled:false,available,fail:false,calls:[]};
    const promise=(name:string)=>({name,rtype:'promise'});
    w.Capacitor={PluginHeaders:[...(plugin?[{name:'AppLock',methods:['getStatus','setEnabled'].map(promise)}]:[]),{name:'App',methods:[promise('getLaunchUrl'),{name:'addListener',rtype:'callback'},promise('removeListener')]},{name:'SystemBars',methods:[promise('setStyle')]},{name:'NativeSync',methods:['getCapabilities','getStatus'].map(promise)}],nativeCallback:()=>Promise.resolve('fixture-listener'),nativePromise:async(name:string,method:string,args:any)=>{
      if(name==='NativeSync')return method==='getCapabilities'?{nativeSync:false,pickedUpload:false}:{enrolled:false,deviceSessionId:null};
      if(name!=='AppLock')return {};
      const state=w.appLockFixture;state.calls.push({method,args});
      if(method==='setEnabled'){if(state.fail)throw Error('Unlock was not completed. Try again, or use your device screen lock.');state.enabled=args.enabled;}
      return {enabled:state.enabled,available:state.available};
    }};
  },{available,plugin});
}
async function open(page:Page,app:string){
  await page.request.post(app+'/api/auth/setup',{headers:{'X-Openbacky':'1'},data:{email:'alex@example.test',password:'app-lock-test-password',setupToken:'app-lock-fixture-long-enough-key'}});
  await page.goto(app+'/account');await expect(page.getByRole('region',{name:'Your profile'})).toBeVisible();
}
async function capture(page:Page,name:string){mkdirSync(evidence,{recursive:true});await page.evaluate(()=>{window.scrollTo(0,0);document.querySelector('.main-shell')?.scrollTo(0,0);});await page.screenshot({path:join(evidence,name+'.png'),animations:'disabled'});}
test('biometric app lock requires confirmation to enable and disable',async({page,app})=>{
  await page.setViewportSize({width:390,height:844});await fixture(page);await open(page,app);
  if(process.env.APP_LOCK_EVIDENCE_PHASE==='before'){await capture(page,'before-mobile');await page.setViewportSize({width:1280,height:900});await capture(page,'before-desktop');return;}
  const section=page.getByRole('region',{name:'App lock'});
  await expect(section.getByRole('button',{name:'Enable biometric unlock'})).toBeVisible();await capture(page,'after-mobile');
  await section.getByRole('button',{name:'Enable biometric unlock'}).click();await expect(section.getByRole('status')).toContainText('Biometric unlock is on');
  await page.evaluate(()=>(window as any).appLockFixture.fail=true);
  await section.getByRole('button',{name:'Turn off biometric unlock'}).click();await expect(section.getByRole('alert')).toContainText('Unlock was not completed');
  await expect(section.getByRole('button',{name:'Turn off biometric unlock'})).toBeVisible();
  await page.evaluate(()=>(window as any).appLockFixture.fail=false);
  await section.getByRole('button',{name:'Turn off biometric unlock'}).click();await expect(section.getByRole('status')).toContainText('Biometric unlock is off');
  expect(await page.evaluate(()=>(window as any).appLockFixture.calls.filter((c:any)=>c.method==='setEnabled').map((c:any)=>c.args.enabled))).toEqual([true,false,false]);
  await page.setViewportSize({width:1280,height:900});await capture(page,'after-desktop');
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
});
test('cancelled enable keeps app lock off',async({page,app})=>{
  await fixture(page);await open(page,app);await page.evaluate(()=>(window as any).appLockFixture.fail=true);
  const section=page.getByRole('region',{name:'App lock'});await section.getByRole('button',{name:'Enable biometric unlock'}).click();
  await expect(section.getByRole('alert')).toBeVisible();await expect(section.getByRole('button',{name:'Enable biometric unlock'})).toBeVisible();
});
test('unenrolled devices explain how to enable biometrics',async({page,app})=>{
  await fixture(page,false);await open(page,app);
  const section=page.getByRole('region',{name:'App lock'});await expect(section).toContainText('Set up fingerprint or face unlock in Android settings');await expect(section.getByRole('button',{name:'Enable biometric unlock'})).toHaveCount(0);
  await page.evaluate(()=>(window as any).appLockFixture.available=true);
  await section.getByRole('button',{name:'Check app lock again'}).click();await expect(section.getByRole('button',{name:'Enable biometric unlock'})).toBeVisible();
});
test('browser and older Android builds do not offer app lock',async({page,app})=>{
  await open(page,app);await expect(page.getByRole('region',{name:'App lock'})).toHaveCount(0);
  await fixture(page,true,false);await page.reload();await expect(page.getByRole('region',{name:'App lock'})).toHaveCount(0);
});
