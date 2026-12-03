import {test as base,expect,type Page} from '@playwright/test';
import {spawn,type ChildProcess} from 'node:child_process';
import {mkdtempSync,rmSync,mkdirSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {DEFAULT_SYNC_SETTINGS,EMPTY_COUNTS} from '../../src/lib/native-sync-contract';
const evidence='factory/evidence/device-cleanup-1020a';
const test=base.extend<{app:string}>({app:async({},use)=>{
  const data=mkdtempSync(join(tmpdir(),'openbacky-cleanup-'));let child:ChildProcess|undefined;
  try{
    child=spawn('bun',['--no-env-file','server/index.ts'],{env:{...process.env,DATA_DIR:data,HOST:'127.0.0.1',PORT:'0',PUBLIC_ORIGIN:'',SETUP_TOKEN:'synthetic-cleanup-setup-long-enough-key'},stdio:['ignore','pipe','pipe']});
    const app=await new Promise<string>((resolve,reject)=>{let logs='';const timer=setTimeout(()=>reject(Error(logs)),10000);child!.stderr!.on('data',data=>logs+=data);child!.stdout!.on('data',data=>{const match=/listening on 127.0.0.1:(\d+)/.exec(String(data));if(match){clearTimeout(timer);resolve('http://127.0.0.1:'+match[1]);}});child!.once('exit',()=>{clearTimeout(timer);reject(Error(logs));});});
    await use(app);
  }finally{if(child&&child.exitCode===null&&child.signalCode===null)await new Promise<void>(resolve=>{child!.once('exit',()=>resolve());child!.kill('SIGTERM');});rmSync(data,{recursive:true,force:true});}
}});
test.use({serviceWorkers:'block'});
async function setup(page:Page,app:string,options:{count?:number;wrongAccount?:boolean;unsupported?:boolean;limited?:boolean;background?:boolean}={}){
  await page.addInitScript(({settings,counts,origin,options})=>{
    const w=window as any;w.androidBridge={};
    const old=new Date(2020,0,1).getTime(),recent=Date.now();
    const item=(id:string,extra:any={})=>({id,revision:id+'-r1',name:'Sample '+id+'.jpg',kind:'image',size:1048576,addedAt:old,takenAt:old,modifiedAt:old,folderId:'Camera',folderPath:'DCIM/Camera',backups:[{jobId:'j-'+id,state:'COMPLETE',entryId:'remote-'+id,destination:{connectorId:null,parentId:null}}],...extra});
    w.cleanupFixture={items:[...Array.from({length:options.count??3},(_,i)=>item(String(i+1))),item('recent',{takenAt:recent}),item('unknown',{takenAt:null}),item('pending',{backups:[{state:'COMPLETING',entryId:null}]}),item('missing')],calls:[],settings:JSON.parse(localStorage.getItem("cleanup-test-settings")||"null")||{retentionMonths:24,reminders:true},cancel:false,status:{enrolled:true,origin,deviceSessionId:'cleanup-session',settings,permission:{images:'full',videos:'full',notifications:'granted',limitedAccess:false},counts,lastRunAt:null,lastErrorCode:null,stopped:false}};
    const methods=['getCapabilities','getStatus','getSettings','getDeviceCleanupSettings','updateDeviceCleanupSettings','snoozeDeviceCleanup','cleanupDeviceMedia','listDeviceMedia','deviceThumbnail','openDeviceMedia','listJobs','signOut'];
    w.Capacitor={PluginHeaders:[{name:'NativeSync',methods:methods.map(name=>({name,rtype:'promise'}))},{name:'App',methods:[{name:'getLaunchUrl',rtype:'promise'},{name:'addListener',rtype:'callback'},{name:'removeListener',rtype:'promise'}]},{name:'SystemBars',methods:[{name:'setStyle',rtype:'promise'}]}],nativeCallback:()=>Promise.resolve('fixture-listener'),nativePromise:async(plugin:string,method:string,args:any)=>{
      const f=w.cleanupFixture;f.calls.push({method,args});if(plugin!=='NativeSync')return {};
      if(method==='getCapabilities')return {nativeSync:true,platform:'android',deviceLibrary:true,deviceTrash:true,deviceCleanup:!options.unsupported,backgroundMatching:!!options.background};
      if(method==='getStatus')return f.status;if(method==='getSettings')return f.status.settings;
      if(method==='getDeviceCleanupSettings')return {...f.settings};if(method==='updateDeviceCleanupSettings'){f.settings={...args};localStorage.setItem("cleanup-test-settings",JSON.stringify(f.settings));return {...f.settings};}
      if(method==='listDeviceMedia'){let items=f.items.map((i:any)=>args?.cacheAccountId?{...i,cachedStatus:{state:'backed-up',entryId:'remote-'+i.id,checkedAt:Date.now()}}:i).filter((i:any)=>!args?.ids||args.ids.includes(i.id));const offset=Number(args?.cursor||0),limit=args?.limit||100;return JSON.parse(JSON.stringify({items:items.slice(offset,offset+limit),total:items.length,nextCursor:offset+limit<items.length?String(offset+limit):null,snapshot:f.unstable?String(offset):'stable',limitedAccess:!!options.limited,origin,deviceSessionId:f.status.deviceSessionId}));}
      if(method==='cleanupDeviceMedia'){if(f.cancel)return {status:'ignored',accepted:0};f.items=f.items.filter((i:any)=>!args.items.some((c:any)=>c.id===i.id));return {status:'accepted',accepted:args.items.length};}
      if(method==='deviceThumbnail')return {data:null};if(method==='listJobs')return {jobs:[],nextCursor:null};return {status:'accepted',accepted:0};
    }};
  },{settings:DEFAULT_SYNC_SETTINGS,counts:EMPTY_COUNTS,origin:app,options});
  await page.request.post(app+'/api/auth/setup',{headers:{'X-Openbacky':'1'},data:{email:'cleanup@example.test',password:'synthetic-cleanup-password',setupToken:'synthetic-cleanup-setup-long-enough-key'}});
  await page.route('**/api/device-sessions',route=>route.fulfill({json:{deviceSessions:options.wrongAccount?[]:[{id:'cleanup-session'}]}}));
  await page.route('**/api/entries/*/download',route=>route.fulfill({status:route.request().url().includes('remote-missing')?404:200,headers:{'Content-Length':'1048576'},body:''}));
  // The cleanup entry sits on You, under Free up space (Phase 8b); the header keeps the scan running.
  await page.goto(app+'/you');
}
const nativeCalls=(page:Page)=>page.evaluate(()=>(window as any).cleanupFixture.calls.filter((c:any)=>c.method==='cleanupDeviceMedia'));
async function open(page:Page,app:string,options:Parameters<typeof setup>[2]={}){await setup(page,app,options);await page.getByRole('button',{name:/eligible for phone cleanup/}).click();await expect(page.getByRole('heading',{name:'Free up space',exact:true})).toBeVisible();await expect(page.getByRole('button',{name:'Review files',exact:true})).toBeVisible();}

test('navbar opens review, supports deselection, and moves only confirmed old files',async({page,app},info)=>{
  await setup(page,app);const hint=page.getByRole('button',{name:/eligible for phone cleanup/});await expect(hint).toContainText('3 MB');
  mkdirSync(evidence,{recursive:true});await page.screenshot({animations:'disabled',path:join(evidence,info.project.name+'-01-hint.png')});
  await hint.click();await expect(page.getByRole('button',{name:'Review files',exact:true})).toBeVisible();await page.evaluate(()=>window.scrollTo(0,0));if(info.project.name==='mobile-webkit'){const action=await page.getByRole('button',{name:'Review files',exact:true}).boundingBox();const nav=await page.locator('.shell-bar-dock').boundingBox();expect(action!.y+action!.height).toBeLessThanOrEqual(nav!.y-8);}await page.screenshot({animations:'disabled',path:join(evidence,info.project.name+'-02-rule.png')});await page.getByRole('button',{name:'Review files',exact:true}).click();
  await expect(page.getByRole('checkbox',{name:/Select Sample/})).toHaveCount(3);expect(await nativeCalls(page)).toEqual([]);
  await page.getByRole('checkbox',{name:'Select Sample 2.jpg',exact:true}).uncheck();
  await expect(page.getByText('2 selected · 2 MB',{exact:true})).toBeVisible();
  await page.getByRole('heading',{name:'Review files',exact:true}).evaluate(node=>node.scrollIntoView({block:'start'}));await page.screenshot({animations:'disabled',path:join(evidence,info.project.name+'-03-review.png')});
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  const target=await page.locator('.media-select-target').first().boundingBox();expect(target!.width).toBeGreaterThanOrEqual(48);expect(target!.height).toBeGreaterThanOrEqual(48);
  await page.getByRole('button',{name:'Move to recycle bin',exact:true}).click();
  await expect(page.locator('.cleanup-result')).toContainText('2 files moved');await expect(page.locator('.cleanup-result')).toBeFocused();await page.screenshot({animations:'disabled',path:join(evidence,info.project.name+'-04-outcome.png')});
  expect((await nativeCalls(page))[0].args.items.map((i:any)=>i.id)).toEqual(['1','3']);
});
test('calendar rule saves six months and notification preference without deleting',async({page,app})=>{
  await open(page,app);await page.getByRole('spinbutton',{name:'Years',exact:true}).fill('0');await page.getByRole('spinbutton',{name:'Months',exact:true}).fill('6');
  await page.getByText('Cleanup reminders · On',{exact:true}).click();await page.getByRole('checkbox',{name:'Suggest cleanup in phone notifications'}).uncheck();await page.getByRole('button',{name:'Save rule',exact:true}).click();
  await expect.poll(()=>page.evaluate(()=>(window as any).cleanupFixture.settings)).toEqual({retentionMonths:6,reminders:false});
  await page.reload();await expect(page.getByRole('spinbutton',{name:'Years',exact:true})).toHaveValue('0');await expect(page.getByRole('spinbutton',{name:'Months',exact:true})).toHaveValue('6');
  await page.getByRole('spinbutton',{name:'Months',exact:true}).fill('0');await expect(page.getByRole('button',{name:'Save rule',exact:true})).toBeDisabled();expect(await nativeCalls(page)).toEqual([]);
});
test('changed revisions and missing backups stay on the phone at final recheck',async({page,app})=>{
  await open(page,app);await page.getByRole('button',{name:'Review files',exact:true}).click();
  await page.evaluate(()=>{const f=(window as any).cleanupFixture;f.items[0].revision='edited';});
  await page.route('**/api/entries/remote-2/download',route=>route.fulfill({status:503}));
  await page.getByRole('button',{name:'Move to recycle bin',exact:true}).click();await expect(page.locator('.cleanup-result')).toContainText('1 files moved');
  expect((await nativeCalls(page))[0].args.items.map((i:any)=>i.id)).toEqual(['3']);
});
test('account and session changes cannot authorize cleanup',async({page,app})=>{
  await open(page,app);await page.getByRole('button',{name:'Review files',exact:true}).click();await page.evaluate(()=>(window as any).cleanupFixture.status.deviceSessionId='another-session');
  await page.getByRole('button',{name:'Move to recycle bin',exact:true}).click();await expect(page.getByRole('alert')).toContainText('Device connection changed');expect(await nativeCalls(page)).toEqual([]);
});
test('Android cancellation preserves files and the cleanup opportunity',async({page,app})=>{
  await open(page,app);await page.getByRole('button',{name:'Review files',exact:true}).click();await page.evaluate(()=>(window as any).cleanupFixture.cancel=true);
  await page.getByRole('button',{name:'Move to recycle bin',exact:true}).click();await expect(page.locator('.cleanup-result')).toContainText('Remaining files stayed');
  expect(await page.evaluate(()=>(window as any).cleanupFixture.items.length)).toBe(7);
});
test('scans all pages and splits more than 100 selections into reviewed Android batches',async({page,app})=>{
  await open(page,app,{count:105});await expect(page.getByRole('heading',{name:'105 MB eligible for cleanup'})).toBeVisible();
  await page.getByRole('button',{name:'Review files',exact:true}).click();await page.getByRole('button',{name:'Move to recycle bin',exact:true}).click();
  await expect(page.locator('.cleanup-result')).toContainText('105 files moved');expect((await nativeCalls(page)).map((c:any)=>c.args.items.length)).toEqual([100,5]);
});
test('wrong account hides the hint and cannot authorize cleanup',async({page,app})=>{
  await setup(page,app,{wrongAccount:true});await page.goto(app+'/device-cleanup');await expect(page.getByRole('alert')).toContainText('Connect this phone');await expect(page.getByRole('button',{name:/eligible for phone cleanup/})).toHaveCount(0);
});
test('unsupported native plugin explains availability without a cleanup action',async({page,app})=>{
  await setup(page,app,{unsupported:true});await page.goto(app+'/device-cleanup');await expect(page.getByRole('heading',{name:'Cleanup needs the latest Android app'})).toBeVisible();await expect(page.getByRole('button',{name:'Review files',exact:true})).toHaveCount(0);
});
test('limited photo access and excluded files are explained',async({page,app})=>{
  await open(page,app,{limited:true});await expect(page.getByText('Only photos and videos this app can access are included.',{exact:false})).toBeVisible();await page.getByText('Files we’re keeping',{exact:true}).click();await expect(page.getByText('1 with an uncertain date',{exact:true})).toBeVisible();await expect(page.getByText('2 without a confirmed, accessible backup',{exact:true})).toBeVisible();
});
test('changing library snapshots fail closed rather than offering a partial cleanup',async({page,app})=>{
  await open(page,app,{count:105});await page.evaluate(()=>(window as any).cleanupFixture.unstable=true);await page.getByRole('button',{name:'Scan again',exact:true}).click();await expect(page.getByRole('alert')).toContainText('Files or the device connection changed');await expect(page.getByRole('button',{name:'Review files',exact:true})).toHaveCount(0);expect(await nativeCalls(page)).toEqual([]);
});
for(const trigger of ['timer','visibility'] as const)test(`active review survives ${trigger} refresh after a long offline preview`,async({page,app})=>{
  await page.clock.install();
  await open(page,app);await page.getByRole('button',{name:'Review files',exact:true}).click();
  await page.getByRole('checkbox',{name:'Select Sample 2.jpg',exact:true}).uncheck();
  await page.getByRole('button',{name:'Preview Sample 1.jpg',exact:true}).click();
  const countScans=()=>page.evaluate(()=>(window as any).cleanupFixture.calls.filter((call:any)=>call.method==='listDeviceMedia').length);
  const before=await countScans();
  await page.route('**/api/entries/*/download',route=>route.fulfill({status:503}));
  if(trigger==='timer')await page.clock.fastForward(6*60*1000);
  else{await page.clock.setFixedTime((await page.evaluate(()=>Date.now()))+6*60*1000);await page.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')));}
  await expect(page.getByRole('checkbox',{name:/Select Sample/})).toHaveCount(3);
  await expect(page.getByRole('checkbox',{name:'Select Sample 2.jpg',exact:true})).not.toBeChecked();
  await expect(page.getByText('2 selected · 2 MB',{exact:true})).toBeVisible();
  await expect(page.getByRole('alert')).toHaveCount(0);
  expect(await countScans()).toBe(before);expect(await nativeCalls(page)).toEqual([]);
  // Leaving cleanup re-enables freshness checks; the retained review never bypasses final backup checks.
  await page.getByRole('button',{name:'Move to recycle bin',exact:true}).click();
  await expect(page.locator('.cleanup-result')).toContainText('0 files moved');
  expect(await nativeCalls(page)).toEqual([]);
  await page.getByRole('button',{name:'Back to You',exact:true}).click();
  await expect(page.getByRole('heading',{name:'You',exact:true})).toBeVisible();
  const outside=await countScans();
  if(trigger==='timer')await page.clock.fastForward(6*60*1000);
  else{await page.clock.setFixedTime((await page.evaluate(()=>Date.now()))+6*60*1000);await page.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')));}
  await expect.poll(countScans).toBeGreaterThan(outside);
});

test('Storage Free up space opens the existing phone cleanup review and returns to Storage options',async({page,app})=>{
 await setup(page,app);await page.goto(app+'/storage/free-up-space');await page.getByRole('button',{name:'Review phone cleanup',exact:true}).click();
 await expect(page).toHaveURL(app+'/device-cleanup?from=storage');await expect(page.getByRole('button',{name:'Review files',exact:true})).toBeVisible();expect(await nativeCalls(page)).toEqual([]);
 await page.getByRole('button',{name:'Back to Free up space',exact:true}).click();await expect(page).toHaveURL(app+'/storage/free-up-space');await expect(page.getByRole('heading',{name:'Exact duplicates',exact:true})).toBeVisible();expect(await nativeCalls(page)).toEqual([]);
});


test('background cleanup hint reuses cached results but review verifies remote copies afresh',async({page,app})=>{
  let heads=0;await page.route('**/api/entries/*/download',route=>{heads++;return route.fulfill({status:200,headers:{'Content-Length':'1048576'},body:''});});
  await setup(page,app,{background:true});
  // setup installs the ordinary missing-copy fixture; count requests using its request events.
  const requests:string[]=[];page.on('request',r=>{if(r.method()==='HEAD'&&r.url().includes('/download'))requests.push(r.url());});
  const hint=page.getByRole('button',{name:/eligible for phone cleanup/});await expect(hint).toBeVisible();expect(heads).toBe(0);expect(requests).toEqual([]);
  await hint.click();await expect(page.getByRole('button',{name:'Review files',exact:true})).toBeVisible();expect(requests.length).toBeGreaterThan(0);
  await page.getByRole('button',{name:'Review files',exact:true}).click();await page.getByRole('button',{name:'Move to recycle bin',exact:true}).click();
  await expect(page.locator('.cleanup-result')).toContainText('3 files moved');expect(requests.length).toBeGreaterThan(3);
});
