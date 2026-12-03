import {test as base,expect,type Page} from '@playwright/test';
import {spawn} from 'node:child_process';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';

// Deploys apply without a prompt. A stand-in service worker container decides which build the
// waiting worker holds, and the test decides when the app is in the background and how long.
const test=base.extend<{app:string}>({app:async({},use)=>{
  const directory=mkdtempSync(join(tmpdir(),'openbacky-update-'));
  const child=spawn(process.env.BUN_BINARY||'bun',['--no-env-file','server/index.ts'],{env:{...process.env,DATA_DIR:directory,HOST:'127.0.0.1',PORT:'0',PUBLIC_ORIGIN:'',SETUP_TOKEN:'update-fixture-long-enough-key'},stdio:['ignore','pipe','pipe']});
  try{
    const url=await new Promise<string>((resolve,reject)=>{
      const timer=setTimeout(()=>reject(Error('Isolated API did not start')),10000);
      child.stdout!.on('data',data=>{const match=/listening on 127.0.0.1:(\d+)/.exec(String(data));if(match){clearTimeout(timer);resolve('http://127.0.0.1:'+match[1]);}});
      child.once('error',error=>{clearTimeout(timer);reject(error);});
      child.once('exit',()=>{clearTimeout(timer);reject(Error('Isolated API exited'));});
    });
    await use(url);
  }finally{
    if(child.exitCode===null&&child.signalCode===null)await new Promise<void>(resolve=>{child.once('exit',()=>resolve());child.kill('SIGTERM');});
    rmSync(directory,{recursive:true,force:true});
  }
}});
test.use({serviceWorkers:'block'});
test.skip(({browserName})=>browserName!=='chromium','One engine covers the update timing');

type Build='same'|'older'|'silent';
async function open(page:Page,app:string,build:Build){
  await page.addInitScript(build=>{
    const loads=Number(sessionStorage.getItem('loads')||0)+1;sessionStorage.setItem('loads',String(loads));
    const sent:string[]=[],w=window as any;w.sent=sent;
    let hidden=false;w.setHidden=(value:boolean)=>{hidden=value;document.dispatchEvent(new Event('visibilitychange'));};
    Object.defineProperty(document,'hidden',{configurable:true,get:()=>hidden});
    Object.defineProperty(document,'visibilityState',{configurable:true,get:()=>hidden?'hidden':'visible'});
    const container:any=new EventTarget();
    // A silent worker is one deployed before workers could say which build they hold.
    const worker=(state:string,build:Build):any=>Object.assign(new EventTarget(),{state,scriptURL:location.origin+'/service-worker.js',postMessage(this:any,data:{type:string},ports?:MessagePort[]){
      sent.push(data.type);
      if(data.type==='VERSION'&&build!=='silent')void fetch('/_app/version.json').then(response=>response.json()).then(({version})=>ports![0].postMessage(build==='same'?version:'older-build'));
      if(data.type==='ACTIVATE_UPDATE'&&registration.waiting===this)queueMicrotask(()=>{registration.waiting=null;registration.active=this;this.state='activated';container.controller=this;container.dispatchEvent(new Event('controllerchange'));});
    }});
    const registration:any=Object.assign(new EventTarget(),{installing:null,waiting:worker('installed',build),active:worker('activated','older'),update(){sent.push('CHECK');return Promise.resolve(registration);}});
    w.install=(build:Build)=>{const next=worker('installing',build);registration.installing=next;registration.dispatchEvent(new Event('updatefound'));queueMicrotask(()=>{registration.installing=null;registration.waiting=next;next.state='installed';next.dispatchEvent(new Event('statechange'));});};
    Object.assign(container,{controller:registration.active,ready:Promise.resolve(registration),register:()=>Promise.resolve(registration),getRegistration:()=>Promise.resolve(registration)});
    Object.defineProperty(navigator,'serviceWorker',{configurable:true,value:container});
  },build);
  await page.clock.install();
  expect((await page.request.post(app+'/api/auth/setup',{headers:{'X-Openbacky':'1'},data:{email:'update@example.test',password:'update-test-password',setupToken:'update-fixture-long-enough-key'}})).ok()).toBe(true);
  await page.goto(app+'/library');await expect(page.locator('.transfers-entry')).toBeVisible();
  await expect.poll(()=>sent(page)).toContain('VERSION');
}
const sent=(page:Page)=>page.evaluate(()=>(window as any).sent as string[]);
const loads=(page:Page)=>page.evaluate(()=>Number(sessionStorage.getItem('loads')));
const hide=(page:Page,value:boolean)=>page.evaluate(value=>(window as any).setHidden(value),value);
const prompt=(page:Page)=>page.getByText(/update is ready/i);
const install=(page:Page,build:Build)=>page.evaluate(build=>(window as any).install(build),build);
// Ten minutes in the background on a page that is behind the deploy reloads it unless something holds it.
async function awayHeld(page:Page){await hide(page,true);await page.clock.fastForward('10:05');await page.clock.runFor(1000);expect(await loads(page)).toBe(1);}

test('a waiting worker from the running build takes over without a prompt or a reload',async({page,app})=>{
  await open(page,app,'same');
  await expect.poll(()=>sent(page)).toContain('ACTIVATE_UPDATE');
  await page.clock.runFor(2000);await expect(prompt(page)).toHaveCount(0);expect(await loads(page)).toBe(1);
  // Back after a long absence, the app asks the browser to look for a newer deploy instead.
  await hide(page,true);await page.clock.setSystemTime(Date.now()+11*60_000);await hide(page,false);
  await expect.poll(()=>sent(page)).toContain('CHECK');expect(await loads(page)).toBe(1);
});

test('a page older than the deploy waits for a long absence, then reloads in the background',async({page,app})=>{
  await open(page,app,'older');
  await page.clock.runFor(2000);await expect(prompt(page)).toHaveCount(0);expect(await sent(page)).not.toContain('ACTIVATE_UPDATE');
  // A file picker, share sheet or quick app switch never reloads the page.
  await hide(page,true);await page.clock.fastForward('05:00');await hide(page,false);
  await page.clock.runFor(2000);expect(await loads(page)).toBe(1);
  await hide(page,true);const reloaded=page.waitForEvent('load');await page.clock.fastForward('10:05');await reloaded;
  expect(await loads(page)).toBe(2);
});

test('when background timers are frozen the reload waits for the return',async({page,app})=>{
  await open(page,app,'older');
  await hide(page,true);await page.clock.setSystemTime(Date.now()+11*60_000);await page.clock.runFor(1000);expect(await loads(page)).toBe(1);
  const reloaded=page.waitForEvent('load');await hide(page,false);await reloaded;
  expect(await loads(page)).toBe(2);
});

test('an upload in progress holds the reload until it finishes',async({page,app})=>{
  await open(page,app,'older');
  let reached=false,finish=()=>{};const blocked=new Promise<void>(resolve=>finish=resolve);
  await page.route('**/api/uploads/*/complete*',async route=>{reached=true;await blocked;await route.continue();});
  await page.locator('input[type=file]').first().setInputFiles({name:'update.txt',mimeType:'text/plain',buffer:Buffer.from('synthetic update fixture')});
  await expect.poll(()=>reached).toBe(true);
  await hide(page,true);await page.clock.fastForward('11:00');await page.clock.runFor(1000);expect(await loads(page)).toBe(1);
  const reloaded=page.waitForEvent('load');finish();await reloaded;
  expect(await loads(page)).toBe(2);
});

test('a worker from the running build taking over makes an older-looking page current again',async({page,app})=>{
  await open(page,app,'older');
  // A rollback, or a newer deploy landing just after the older one, brings back this page's build.
  await install(page,'same');await expect.poll(()=>sent(page)).toContain('ACTIVATE_UPDATE');
  await awayHeld(page);
});

test('a worker that never answers changes nothing, and a later worker from this build still takes over',async({page,app})=>{
  await open(page,app,'silent');
  await page.clock.runFor(11000);await awayHeld(page);expect(await sent(page)).not.toContain('ACTIVATE_UPDATE');
  await hide(page,false);await install(page,'same');await expect.poll(()=>sent(page)).toContain('ACTIVATE_UPDATE');
  expect(await loads(page)).toBe(1);
});

test('being offline holds the reload until the connection returns',async({page,app,context})=>{
  await open(page,app,'older');
  await context.setOffline(true);await awayHeld(page);
  const reloaded=page.waitForEvent('load');await context.setOffline(false);await reloaded;
  expect(await loads(page)).toBe(2);
});

test('a failed upload waiting for Retry holds the reload',async({page,app})=>{
  await open(page,app,'older');
  await page.route('**/api/uploads*',route=>new URL(route.request().url()).pathname==='/api/uploads'&&route.request().method()==='POST'?route.fulfill({status:400,json:{error:'Synthetic upload failure'}}):route.continue());
  await page.locator('input[type=file]').first().setInputFiles({name:'failed.txt',mimeType:'text/plain',buffer:Buffer.from('synthetic failed upload')});
  await expect(page.locator('.transfers-entry')).toHaveAttribute('data-state','attention');
  await awayHeld(page);
});

test('an open dialog holds the reload',async({page,app})=>{
  await open(page,app,'older');
  await page.locator('.transfers-entry').click();await expect(page.getByRole('dialog',{name:'Transfers'})).toBeVisible();
  await awayHeld(page);
});

test.describe('phone layout',()=>{
  test.use({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
  // Nothing in the phone shell counts as an open dialog, so an older page still reloads after an absence.
  test('an older page reloads in the background after a long absence',async({page,app})=>{
    await open(page,app,'older');
    await hide(page,true);const reloaded=page.waitForEvent('load');await page.clock.fastForward('10:05');await reloaded;
    expect(await loads(page)).toBe(2);
  });
});
