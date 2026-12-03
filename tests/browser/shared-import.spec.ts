import {test as base,expect,type Page} from '@playwright/test';
import {spawn,type ChildProcess} from 'node:child_process';
import {mkdtempSync,rmSync,mkdirSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
const test=base.extend<{}, {app:string}>({app:[async({},use)=>{
  const data=mkdtempSync(join(tmpdir(),'openbacky-share-import-'));
  const child:ChildProcess=spawn('bun',['server/index.ts'],{env:{...process.env,DATA_DIR:data,HOST:'127.0.0.1',PORT:'0',PUBLIC_ORIGIN:'',SETUP_TOKEN:'shared-import-fixture-long-enough-key'},stdio:['ignore','pipe','pipe']});
  try{
    const app=await new Promise<string>((resolve,reject)=>{let logs='';const timer=setTimeout(()=>reject(Error(logs)),15000);child.stderr!.on('data',chunk=>logs+=String(chunk));child.stdout!.on('data',chunk=>{const match=/listening on 127.0.0.1:(\d+)/.exec(String(chunk));if(match){clearTimeout(timer);resolve('http://127.0.0.1:'+match[1]);}});child.once('exit',()=>{clearTimeout(timer);reject(Error(logs));});});
    await use(app);
  }finally{if(child.exitCode===null&&child.signalCode===null)await new Promise<void>(resolve=>{child.once('exit',()=>resolve());child.kill('SIGTERM');});rmSync(data,{recursive:true,force:true});}
},{scope:'worker'}]});
test.use({serviceWorkers:'block'});
const id={batch:'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',session:'11111111-1111-4111-8111-111111111111',folder:'33333333-3333-4333-8333-333333333333',nested:'33333333-3333-4333-8333-333333333334',album:'44444444-4444-4444-8444-444444444444',share:'55555555-5555-4555-8555-555555555555',connector:'66666666-6666-4666-8666-666666666666'};
async function setup(page:Page,app:string,options:{wrongAccount?:boolean;failFolders?:boolean;empty?:boolean}={}){
  await page.addInitScript(({origin,id,options})=>{
    const w=window as any;w.androidBridge={};w.shareFixture=JSON.parse(sessionStorage.getItem('shared-import-fixture-long-enough-key')||'null')||{calls:[],pending:options.empty?null:{batchId:id.batch,count:3,deviceSessionId:id.session,origin}};
    w.Capacitor={PluginHeaders:[{name:'NativeSync',methods:[{name:'getCapabilities',rtype:'promise'}]},{name:'SharedImport',methods:['getPending','upload','cancel'].map(name=>({name,rtype:'promise'}))}],nativePromise:async(plugin:string,method:string,args:any)=>{
      const fixture=w.shareFixture;fixture.calls.push({plugin,method,args});sessionStorage.setItem('shared-import-fixture-long-enough-key',JSON.stringify(fixture));
      if(method==='getCapabilities')return {albumPersonalCopy:true};
      if(method==='getPending')return {pending:fixture.pending};
      if(method==='cancel'){fixture.pending=null;sessionStorage.setItem('shared-import-fixture-long-enough-key',JSON.stringify(fixture));return {status:'accepted',accepted:1};}
      if(method==='upload'){fixture.pending=null;sessionStorage.setItem('shared-import-fixture-long-enough-key',JSON.stringify(fixture));await new Promise(resolve=>setTimeout(resolve,100));return {status:'accepted',accepted:3,skipped:0};}
      return {};
    }};
  },{origin:app,id,options});
  await page.route('**/api/auth/status',route=>route.fulfill({json:{user:{id:'me',email:'sam@example.test',displayName:'Sam',role:'MEMBER'},authProvider:'magic'}}));
  await page.route('**/api/device-sessions',route=>route.fulfill({json:{deviceSessions:options.wrongAccount?[]:[{id:id.session}]}}));
  await page.route('**/api/device-sync/destinations*',route=>{
    if(options.failFolders)return route.fulfill({status:503,json:{error:'Folders are temporarily unavailable.'}});
    const more=new URL(route.request().url()).searchParams.has('cursor');
    return route.fulfill({json:{destinations:[{id:'managed',kind:'managed',connectorId:null,name:'openBacky storage',writable:true},{id:id.connector,kind:'connector',connectorId:id.connector,name:'Family archive',writable:true}],folders:more?[{id:id.nested,parentId:id.folder,connectorId:id.connector,name:'Summer 2026'}]:[{id:id.folder,parentId:null,connectorId:id.connector,name:'Holidays'}],nextCursor:more?null:'page-two'}});
  });
  await page.route('**/api/albums*',route=>route.fulfill({json:{albums:[{id:id.album,title:'Family moments',owner:'me',permission:'OWNER'},{id:'view-only',title:'View only album',owner:'friend',permission:'VIEW'}],nextCursor:null}}));
  await page.route('**/api/recipient-shares*',route=>route.fulfill({json:{shares:[{id:id.share,type:'album',name:'Wedding weekend',permission:'CONTRIBUTE',expires_at:null},{id:'read-only',type:'album',name:'Read only shared album',permission:'VIEW',expires_at:null}],nextCursor:null}}));
  await page.goto(app+'/share-import');
  await expect(page.getByRole('heading',{name:options.empty?'Save shared files':'Save 3 shared files',exact:true})).toBeVisible();
}
async function uploads(page:Page){return page.evaluate(()=>(window as any).shareFixture.calls.filter((call:any)=>call.method==='upload'));}
async function capture(page:Page,name:string,project:string){const dir='factory/evidence/android-share-target-1026a/destination-picker';mkdirSync(dir,{recursive:true});await page.screenshot({path:join(dir,project+'-'+name+'.png'),animations:'disabled',fullPage:true});}

test('chosen nested folder and connector reach the native queue',async({page,app},info)=>{
  await setup(page,app);
  // The picker opens inside openBacky storage; Back lists every storage.
  await page.getByRole('button',{name:'Back to all locations',exact:true}).click();
  await page.getByRole('button',{name:'Family archive',exact:true}).click();
  await page.getByRole('button',{name:'Holidays',exact:true}).click();
  await page.getByRole('button',{name:'Summer 2026',exact:true}).click();
  await expect(page.locator('.location-picker-here')).toHaveText('Summer 2026');
  await expect(page.locator('.destination-summary')).toContainText('Summer 2026');
  await capture(page,'folder',info.project.name);
  await page.getByRole('button',{name:'Upload',exact:true}).click();
  await expect(page.getByRole('heading',{name:'Ready for upload'})).toBeVisible();
  expect((await uploads(page))[0].args.destination).toEqual({connectorId:id.connector,parentId:id.nested});
  expect((await uploads(page))[0].args.deviceSessionId).toBe(id.session);
});

test('owned album selection excludes viewers and preserves album destination',async({page,app},info)=>{
  await setup(page,app);await page.getByRole('radio',{name:'Album',exact:true}).check();
  await expect(page.getByText('View only album',{exact:true})).toHaveCount(0);
  await expect(page.getByText('Read only shared album',{exact:true})).toHaveCount(0);
  await expect(page.getByRole('button',{name:'Upload',exact:true})).toBeDisabled();
  await page.getByRole('radio',{name:'Family moments Your album',exact:true}).check();
  await expect(page.getByRole('checkbox',{name:'Also save to my storage'})).toHaveCount(0);
  await capture(page,'album',info.project.name);
  await page.getByRole('button',{name:'Upload',exact:true}).click();
  await expect(page.getByRole('heading',{name:'Ready for upload'})).toBeVisible();
  expect((await uploads(page))[0].args.destination).toEqual({connectorId:null,parentId:null,albumId:id.album});
});

test('writable received album uses its share grant and reload cannot replay it',async({page,app})=>{
  await setup(page,app);await page.getByRole('radio',{name:'Album',exact:true}).check();
  await page.getByRole('radio',{name:'Wedding weekend Shared · you can add files',exact:true}).check();
  await expect(page.getByText('Files will be added to the shared album using its owner’s storage destination.')).toBeVisible();
  const option=page.getByRole('checkbox',{name:'Also save to my storage'});await expect(option).not.toBeChecked();await option.check();
  await page.getByRole('button',{name:'Upload',exact:true}).click();
  await expect(page.getByRole('heading',{name:'Ready for upload'})).toBeVisible();
  expect((await uploads(page))[0].args).toMatchObject({alsoSaveToMyStorage:true,destination:{connectorId:null,parentId:null,albumShareId:id.share}});
  await page.reload();await expect(page.getByText('There are no shared files waiting.',{exact:false})).toBeVisible();
  expect(await uploads(page)).toHaveLength(1);
});

test('load failure and wrong account cannot silently upload to Library root',async({page,app})=>{
  await setup(page,app,{failFolders:true});await expect(page.getByRole('alert')).toContainText('Folders are temporarily unavailable');
  await expect(page.getByRole('button',{name:'Upload',exact:true})).toBeDisabled();expect(await uploads(page)).toHaveLength(0);
  await setup(page,app,{wrongAccount:true});await expect(page.getByRole('alert')).toContainText('different account');
  await expect(page.getByRole('button',{name:'Upload',exact:true})).toBeDisabled();expect(await uploads(page)).toHaveLength(0);
});

test('cancel discards only the incoming batch without uploading',async({page,app})=>{
  await setup(page,app);await page.getByRole('button',{name:'Cancel',exact:true}).click();
  await page.waitForURL(app+'/');
  expect(await uploads(page)).toHaveLength(0);
  expect(await page.evaluate(()=>(window as any).shareFixture.calls.filter((call:any)=>call.method==='cancel').map((call:any)=>call.args))).toEqual([{batchId:id.batch}]);
});


test('folder creation remains inside the destination tree and selects the created folder',async({page,app})=>{
  const created='77777777-7777-4777-8777-777777777777';
  await setup(page,app);
  await page.route('**/api/folders',async route=>{
    const body=route.request().postDataJSON();expect(body.connectorId).toBe(id.connector);expect(body.parent).toBeNull();
    await route.fulfill({json:{entry:{id:created,name:body.name,parent:null,connector_id:id.connector}}});
  });
  await page.getByRole('button',{name:'Back to all locations',exact:true}).click();
  await page.getByRole('button',{name:'Family archive',exact:true}).click();
  await page.getByRole('button',{name:'New folder in Family archive',exact:true}).click();
  await page.getByRole('textbox',{name:'New folder in Family archive',exact:true}).fill('From Gallery');
  await page.getByRole('button',{name:'Create',exact:true}).click();
  await expect(page.locator('.location-picker-here')).toHaveText('From Gallery');
  await expect(page.locator('.destination-summary')).toContainText('From Gallery');
  await page.getByRole('button',{name:'Upload',exact:true}).click();
  await expect(page.getByRole('heading',{name:'Ready for upload'})).toBeVisible();
  expect((await uploads(page))[0].args.destination).toEqual({connectorId:id.connector,parentId:created});
});

test('an account change after choosing a destination blocks enqueue',async({page,app})=>{
  await setup(page,app);await expect(page.getByRole('button',{name:'Upload',exact:true})).toBeEnabled();
  await page.route('**/api/device-sessions',route=>route.fulfill({json:{deviceSessions:[]}}));
  await page.getByRole('button',{name:'Upload',exact:true}).click();
  await expect(page.getByRole('alert')).toContainText('different account');
  expect(await uploads(page)).toHaveLength(0);
});
