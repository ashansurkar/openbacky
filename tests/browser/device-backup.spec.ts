import {test as base,expect,type Page} from '@playwright/test';
import {spawn,type ChildProcess} from 'node:child_process';
import {mkdtempSync,rmSync,mkdirSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import sharp from 'sharp';
import {DEFAULT_SYNC_SETTINGS,EMPTY_COUNTS} from '../../src/lib/native-sync-contract';
const evidence=process.env.BACKUP_EVIDENCE_DIR||'factory/evidence/device-backup-ux-0925a';
const test=base.extend<{app:string}>({app:async({},use)=>{
  const dir=mkdtempSync(join(tmpdir(),'openbacky-backup-ui-'));let child:ChildProcess|undefined;
  try{
    child=spawn(process.env.BUN_BINARY||'bun',['server/index.ts'],{env:{...process.env,DATA_DIR:dir,HOST:'127.0.0.1',PORT:'0',PUBLIC_ORIGIN:'',SETUP_TOKEN:'backup-ui-fixture-long-enough-key'},stdio:['ignore','pipe','pipe']});
    const url=await new Promise<string>((resolve,reject)=>{let logs='';const timer=setTimeout(()=>reject(new Error(logs)),10000);child!.stderr!.on('data',d=>logs+=d);child!.stdout!.on('data',d=>{const match=/listening on 127.0.0.1:(\d+)/.exec(String(d));if(match){clearTimeout(timer);resolve('http://127.0.0.1:'+match[1]);}});child!.once('exit',()=>{clearTimeout(timer);reject(new Error(logs));});});
    await use(url);
  }finally{if(child&&child.exitCode===null&&child.signalCode===null){await new Promise<void>(resolve=>{child!.once('exit',()=>resolve());child!.kill('SIGTERM');});}rmSync(dir,{recursive:true,force:true});}
}});
test.use({serviceWorkers:'block'});
async function nativeFixture(page:Page,options:{otherAccount?:boolean;limited?:boolean;failEnrollment?:boolean;deviceSessionId?:string;configured?:boolean;noAccess?:boolean;cellular?:boolean;oldCounts?:boolean;background?:boolean;library?:boolean;queuedBytes?:number}={}){
  await page.addInitScript(({defaults,counts,options})=>{
    const w=window as any;
    const state={enrolled:!!options.configured,origin:null,deviceSessionId:options.deviceSessionId??null,settings:options.configured?{...defaults,enabled:true,destination:{connectorId:null,parentId:'fixture-phone'},sourceFolders:['external_primary:DCIM/Camera'],constraints:['unmetered','charging']}:defaults,permission:{images:options.noAccess?'none':options.limited?'selected':'full',videos:options.noAccess?'none':options.limited?'selected':'full',notifications:'granted',limitedAccess:!!options.limited},counts:options.configured?{...counts,queued:4,active:1,complete:248}:counts,lastRunAt:options.configured?Date.now():null,lastErrorCode:null,stopped:false};
    Object.assign(state,{queuedBytes:options.queuedBytes,...(options.configured?{uploadProgress:{batchId:"fixture-batch",counts:state.counts,totalFiles:253,confirmedBytes:260,totalBytes:1000,groups:[]}}:{})});
    const calls:any[]=[];w.backupFixture={state,calls,denyAccess:!!options.noAccess,failSettings:false};w.androidBridge={};if(options.cellular){w.backupConnection=Object.assign(new EventTarget(),{type:'cellular'});Object.defineProperty(navigator,'connection',{configurable:true,value:w.backupConnection});}
    const methods=['checkDeviceBackups','getCapabilities','getStatus','getSettings','updateSettings','listMediaFolders','chooseDocumentFolder','previewFolderUpload','uploadFolder','listDeviceMedia','verifyDeviceCopy','uploadDeviceMedia','requestMediaAccess','openMediaAccessSettings','completeEnrollment','pickUploads','enqueueExisting','scanNow','pause','resume','retryJobs','cancelJobs','listJobs','signOut','enableCollaborationPush','disableCollaborationPush'];
    w.Capacitor={PluginHeaders:[{name:'NativeSync',methods:[...methods.map(name=>({name,rtype:'promise'})),{name:'addListener',rtype:'callback'},{name:'removeListener',rtype:'promise'}]},{name:'App',methods:[{name:'getLaunchUrl',rtype:'promise'},{name:'addListener',rtype:'callback'},{name:'removeListener',rtype:'promise'}]},{name:'SystemBars',methods:[{name:'setStyle',rtype:'promise'}]}],nativeCallback:(plugin:string,method:string,args:any,callback:()=>void)=>{if(plugin==='App'&&method==='addListener'&&args.eventName==='backButton')w.backupFixture.pressBack=callback;return Promise.resolve('fixture-listener');},nativePromise:async(plugin:string,method:string,args:any)=>{
      if(plugin!=='NativeSync')return {};calls.push({method,args});
      if(method==='getCapabilities')return {nativeSync:true,platform:'android',pickedUpload:true,folderBackup:true,instantFolderBackup:true,documentBackup:true,folderUploadCounts:!options.oldCounts,backgroundMatching:!!options.background,deviceLibrary:!!options.library,nativePush:{available:false}};
      if(method==='listDeviceMedia')return {items:[],total:0,nextCursor:null,limitedAccess:false,origin:location.origin,deviceSessionId:state.deviceSessionId};
      if(method==='getStatus')return structuredClone(state);
      if(method==='getSettings')return structuredClone(state.settings);
      if(method==='updateSettings'){if(w.backupFixture.failSettings)throw {code:'SYNC_NEEDS_DESTINATION'};Object.assign(state.settings,args);return structuredClone(state.settings);}
      if(method==='listMediaFolders'&&args?.matchAccountId)return {folders:[{id:'external_primary:DCIM/Camera',name:'Camera',path:'DCIM/Camera',images:120,videos:8,...(!w.backupFixture.omitCounts?{uploaded:{images:80,videos:4,documents:0}}:{})},{id:'external_primary:Pictures/Screenshots',name:'Screenshots',path:'Pictures/Screenshots',images:36,videos:0,...(!w.backupFixture.omitCounts?{uploaded:{images:0,videos:0,documents:0}}:{})}],limitedAccess:!!options.limited};
      if(method==='listMediaFolders'){if(args?.destination&&w.backupFixture.failCounts)throw new Error('Count unavailable');return {folders:[{id:'external_primary:DCIM/Camera',name:'Camera',path:'DCIM/Camera',images:120,videos:8},{id:'external_primary:Pictures/Screenshots',name:'Screenshots',path:'Pictures/Screenshots',images:36,videos:0},...(w.backupFixture.documents?[{id:'documents-fixture:Documents',name:'Documents',path:'Documents',images:0,videos:0,documents:4}]:[])].map((folder:any)=>args?.destination&&!w.backupFixture.omitCounts?{...folder,uploaded:{images:args.destination.parentId==='fixture-phone'?(w.backupFixture.revised?79:80):0,videos:args.destination.parentId==='fixture-phone'?4:0,documents:0}}:folder),limitedAccess:!!options.limited};}
      if(method==='chooseDocumentFolder'){if(w.backupFixture.denyDocumentFolder)return {status:'ignored',accepted:0};w.backupFixture.documents=true;return {status:'accepted',accepted:1};}
      if(method==='previewFolderUpload')return {count:128,size:10485760,revision:'fixture-revision'};
      if(method==='uploadFolder'){if(w.backupFixture.folderChanged)throw new Error('This folder changed. Review its files and confirm again.');state.counts.queued+=128;return {status:'accepted',accepted:128};}
      if(method==='requestMediaAccess'){if(!w.backupFixture.denyAccess){state.permission.images=args.images?'full':state.permission.images;state.permission.videos=args.videos?'full':state.permission.videos;state.permission.limitedAccess=false;}return state.permission;}if(method==='openMediaAccessSettings')return state.permission;
      if(method==='completeEnrollment'){if(options.failEnrollment)throw {code:'DEVICE_AUTH_INVALID'};if(w.backupFixture.activationBlocked)throw {code:'DEVICE_SESSION_LIMIT'};state.enrolled=true;state.deviceSessionId=options.deviceSessionId||'fixture-session';return {};}
      if(method==='pickUploads'){state.counts.queued+=2;return {status:'accepted',accepted:2,skipped:0,...(state.settings.paused?{code:'SYNC_PAUSED'}:{})};}
      if(method==='pause')state.settings.paused=true;if(method==='resume')state.settings.paused=false;
      if(method==='cancelJobs'){const before=state.jobs??[];state.jobs=before.filter((job:any)=>job.state==='COMPLETE'||job.state==='CANCELLED'||!args.allUnfinished&&!args.ids?.includes(job.id));if(args.allUnfinished)Object.assign(state.counts,{queued:0,active:0,waiting:0,blocked:0,failed:0});return {status:'accepted',accepted:args.allUnfinished?before.length-state.jobs.length:1};}
      if(method==='listJobs'){const jobs=state.jobs??(options.configured&&state.counts.active?[{id:'fixture-upload',name:'IMG_20261020_091500.jpg',state:'UPLOADING_PARTS',mime:'image/jpeg',size:1000,confirmedOffset:260}]:[]),states=args?.states;return {jobs:Array.isArray(states)?jobs.filter((job:any)=>states.includes(job.state)):jobs,nextCursor:state.jobsCursor??null};}return {status:'accepted',accepted:0};
    }};
  },{defaults:DEFAULT_SYNC_SETTINGS,counts:EMPTY_COUNTS,options});
  // The fixture phone belongs to the signed-in account unless a test connects it elsewhere; connecting here claims it.
  let claimed=!options.otherAccount;page.on('request',request=>{if(request.url().endsWith('/api/device-sessions/prepare'))claimed=true;});
  await page.route('**/api/device-sessions',async route=>{
    if(route.request().method()!=='GET')return route.fallback();
    const id=await page.evaluate(()=>(window as any).backupFixture?.state.deviceSessionId).catch(()=>null);
    return route.fulfill({json:{deviceSessions:claimed&&id?[{id}]:[],nativePush:{}}});
  });
}
async function open(page:Page,url:string,options:{displayName?:string}={}){
  const prepares:any[]=[];
  await page.request.post(url+'/api/auth/setup',{headers:{'X-Openbacky':'1'},data:{email:'backup-ui@example.test',password:'test-backup-password',setupToken:'backup-ui-fixture-long-enough-key'}});
  await page.route('**/api/device-sessions/prepare',route=>{prepares.push(route.request().postDataJSON());return route.fulfill({status:201,json:{enrollment:{id:'fixture-enrollment',token:'fixture-only',origin:url}}});});
  await page.route('**/api/auth/status',async route=>{const response=await route.fetch();const body=await response.json();if(body.user){body.user.displayName=options.displayName??'Alex';if(options.displayName==='')body.user.username=null;}await route.fulfill({response,json:body});});
  await page.goto(url+'/device-backup');await expect(page.getByRole('region',{name:'Device backup'})).toBeVisible();
  return prepares;
}
async function capture(page:Page,name:string){if(process.env.CAPTURE_BACKUP_EVIDENCE){mkdirSync(evidence,{recursive:true});await page.screenshot({animations:'disabled',path:join(evidence,name+'.png')});}}

test('paused camera upload keeps checking thumbnails and previews for saved photos',async({page,app},testInfo)=>{
  await page.setViewportSize({width:390,height:844});
  await nativeFixture(page,{configured:true,deviceSessionId:'fixture-session'});
  const saved={id:crypto.randomUUID(),name:'Saved.jpg',kind:'file',preview_kind:'image',mime:'image/jpeg',parent:null,connector_id:null,size:123,created:Date.now()-1,modified:Date.now()-1};
  const pending={id:crypto.randomUUID(),name:'Unfinished.jpg',mime:saved.mime,parent:null,connector_id:null,size:123,created:Date.now()};
  const browserUpload={...pending,id:crypto.randomUUID(),name:'Other upload.jpg',created:Date.now()-2};
  await page.addInitScript(({pending})=>{
    const {state}=(window as any).backupFixture;
    state.origin=location.origin;state.settings.paused=true;
    const queue=Array.from({length:1900},(_,i)=>({id:'queued-'+i,state:'QUEUED'}));
    queue.push({id:pending.id,name:pending.name,state:'UPLOADING_PARTS',mime:pending.mime,size:pending.size,confirmedOffset:1} as any);
    const nativePromise=(window as any).Capacitor.nativePromise;
    (window as any).Capacitor.nativePromise=async(plugin:string,method:string,args:any)=>{
      if(plugin==='NativeSync'&&method==='listJobs'){
        const offset=Number(args.cursor||0),limit=args.limit||100;
        return {jobs:queue.slice(offset,offset+limit),nextCursor:offset+limit<queue.length?String(offset+limit):null};
      }
      return nativePromise(plugin,method,args);
    };
    // Accelerate retry intervals while preserving their ordering.
    const timeout=window.setTimeout.bind(window);
    window.setTimeout=(fn,ms,...args)=>timeout(fn,[3000,15000,30000].includes(ms||0)?25:ms,...args);
  },{pending});
  const thumbnail=await sharp({create:{width:80,height:60,channels:3,background:'#4f92a8'}}).webp().toBuffer();
  const viewer=await sharp({create:{width:600,height:400,channels:3,background:'#4f92a8'}}).webp().toBuffer();
  let libraryRequests=0,viewerRequests=0;
  await page.route('**/api/library-feed?*',route=>route.fulfill({json:{entries:[saved],nextCursor:null,breadcrumbs:[],limit:100}}));
  await page.route('**/api/uploads?library=pending',route=>route.fulfill({json:{pending:[pending,browserUpload],latest:saved.id}}));
  await page.route('**/api/entries/'+saved.id+'/thumbnail?*',route=>{
    const full=new URL(route.request().url()).searchParams.get('variant')==='viewer';
    const attempts=full?++viewerRequests:++libraryRequests;
    if(attempts<=61)return full
      ?route.fulfill({contentType:'image/webp',headers:{'x-preview-fallback':'420'},body:thumbnail})
      :route.fulfill({status:202,json:{error:'Preparing preview'}});
    return route.fulfill({contentType:'image/webp',body:full?viewer:thumbnail});
  });
  await page.route('**/api/entries/'+saved.id+'/media',route=>route.fulfill({json:{kind:'image',status:'ready',width:600,height:400}}));
  await open(page,app);
  await page.goto(app+'/library');
  const tile=page.locator('[data-pending-upload]').filter({hasText:pending.name});
  const other=page.locator('[data-pending-upload]').filter({hasText:browserUpload.name});
  if(!process.env.PAUSED_UPLOAD_BASELINE){
    await expect(tile).toHaveAttribute('aria-label','Paused upload: '+pending.name);
    await page.evaluate(()=>{
      Object.defineProperty(document,'hidden',{configurable:true,value:true});
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await page.waitForTimeout(100);
    const suspendedRequests=libraryRequests;
    await page.waitForTimeout(100);
    expect(libraryRequests).toBe(suspendedRequests);
    await page.evaluate(()=>{
      Object.defineProperty(document,'hidden',{configurable:true,value:false});
      document.dispatchEvent(new Event('visibilitychange'));
    });
  }
  await expect.poll(()=>libraryRequests).toBeGreaterThanOrEqual(61);
  if(process.env.PAUSED_UPLOAD_BASELINE){
    await expect(tile).toContainText('Uploading…');
    await expect(page.locator('.media-card .thumbnail')).toHaveAttribute('title','Preview unavailable');
    await capture(page,'01-before-'+testInfo.project.name);
    return;
  }
  await expect(tile).toContainText('Paused');
  await expect(other).toContainText('Unfinished upload');
  await expect(page.locator('.media-card img.ready')).toBeVisible();
  await capture(page,'02-after-'+testInfo.project.name);
  if(testInfo.project.name==='chromium'){
    await page.setViewportSize({width:1280,height:900});
    await capture(page,'03-after-desktop');
  }
  await page.getByRole('button',{name:'Preview '+saved.name,exact:true}).click();
  const image=page.locator('.media-viewer .image-surface img.ready');
  await expect.poll(()=>image.evaluate(node=>(node as HTMLImageElement).naturalWidth)).toBe(600);
  await page.getByRole('button',{name:'Close preview'}).click();
  await page.evaluate(()=>{(window as any).backupFixture.state.settings.paused=false;});
  await expect(tile).toContainText('Unfinished upload');
});

test('On this phone names each way to send files and fits on a phone',async({page,app})=>{
  await page.setViewportSize({width:390,height:844});await nativeFixture(page);await open(page,app);
  await page.getByRole('tab',{name:'On this phone'}).click();
  await expect(page.getByRole('heading',{name:'Photos and videos on this phone'})).toBeVisible();
  await expect(page.getByText('Automatic backup is off',{exact:false})).toBeVisible();
  const once=page.getByRole('region',{name:'Send something once'});
  await expect(once.getByRole('button')).toHaveCount(3);
  await capture(page,'phone-landing');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByRole('region',{name:'On this phone files'})).toHaveCount(0);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  const files=once.getByRole('button',{name:/^Pick files/});
  await files.click();
  await expect(page.getByRole('dialog',{name:'Upload setup'}).getByRole('heading',{name:'What to back up'})).toBeVisible();await capture(page,'upload-entry');
  await page.getByRole('dialog').getByRole('button',{name:'Close backup setup'}).click();
  await expect(files).toBeFocused();
  const picker=once.getByRole('button',{name:/^Pick photos and videos/});
  await picker.click();
  await expect(page.getByRole('button',{name:'Choose photos'})).toBeVisible();
  await page.getByRole('button',{name:'Go back'}).click();
  await expect(picker).toBeFocused();
  await picker.click();
  await expect(page.getByRole('button',{name:'Choose photos'})).toBeVisible();
  await page.evaluate(()=>(window as any).backupFixture.pressBack());
  await expect(once).toBeVisible();
  await page.getByRole('tab',{name:'Auto Backup',exact:true}).click();
  await page.getByRole('tab',{name:'On this phone',exact:true}).click();
  await page.evaluate(()=>(window as any).backupFixture.pressBack());
  await expect(page.getByRole('tab',{name:'Auto Backup',exact:true})).toHaveAttribute('aria-selected','true');
});

test('On this phone counts what has not been uploaded and opens the gallery on those files',async({page,app})=>{
  await page.setViewportSize({width:1280,height:900});
  await nativeFixture(page,{configured:true,deviceSessionId:'fixture-session',background:true,library:true});await open(page,app);
  await page.getByRole('tab',{name:'On this phone'}).click();
  await expect(page.getByRole('heading',{name:'80 photos and videos have not been uploaded yet'})).toBeVisible();
  await expect(page.getByText('The other 84 were uploaded from this phone.',{exact:true})).toBeVisible();
  await expect(page.getByText('Auto Backup uploads new photos and videos by itself',{exact:false})).toBeVisible();
  await capture(page,'phone-landing-counts');
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  const review=page.getByRole('button',{name:'Review the 80',exact:true});
  await review.click();
  await expect(page.getByRole('radiogroup',{name:'Backup status filter'}).getByRole('radio',{name:'Not uploaded',exact:true})).toHaveAttribute('aria-checked','true');
  await page.getByRole('button',{name:'Back to On this phone'}).click();
  await expect(review).toBeFocused();
});

for(const dismissal of ['back','close','escape','outside'] as const)test(`upload setup opens only on request and returns to its opener on ${dismissal}`,async({page,app},testInfo)=>{
  await page.setViewportSize({width:testInfo.project.name==='mobile-webkit'?390:1280,height:900});
  await nativeFixture(page,{configured:true,deviceSessionId:'fixture-session'});await open(page,app);
  // Links saved before the landing replaced the upload screen still open On this phone.
  await page.goto(app+'/device-backup?tab=phone&task=upload');
  const opener=page.getByRole('button',{name:'Set up uploads',exact:true}),dialog=page.getByRole('dialog',{name:'Upload setup'});
  await expect(opener).toBeVisible();await expect(dialog).toHaveCount(0);
  await opener.click();
  await expect(dialog.getByRole('heading',{name:'What to back up'})).toBeFocused();
  // The dialog cannot be dismissed while it is still loading folders.
  await expect(dialog.getByRole('button',{name:'Next',exact:true})).toBeEnabled();
  await capture(page,'direct-upload-'+testInfo.project.name+'-'+dismissal);
  if(dismissal==='escape')await page.keyboard.press('Escape');
  else if(dismissal==='outside')await page.locator('.modal-backdrop').click({position:{x:5,y:5},force:true});
  else await dialog.getByRole('button',{name:dismissal==='back'?'Go back':'Close backup setup',exact:true}).click();
  await expect(opener).toBeFocused();
  expect(await page.evaluate(()=>(window as any).backupFixture.calls.filter((call:any)=>['updateSettings','pickUploads','uploadFolder'].includes(call.method)))).toEqual([]);
  await opener.click();await expect(dialog.getByRole('heading',{name:'What to back up'})).toBeFocused();
});

test('Instant Backup saves independently, confirms folder uploads and reuses its setup',async({page,app})=>{
  await page.setViewportSize({width:390,height:844});await nativeFixture(page);await open(page,app);
  await page.getByRole('tab',{name:'On this phone'}).click();await expect(page.getByRole('button',{name:/^Pick photos and videos/})).toBeVisible();
  expect(await page.getByRole('button',{name:/^Pick photos and videos/}).evaluate(node=>!!node.closest('details'))).toBe(false);
  await page.getByRole('button',{name:'Set up uploads',exact:true}).click();
  const dialog=page.getByRole('dialog',{name:'Upload setup'});
  await expect(dialog.getByRole('heading',{name:'What to back up'})).toBeVisible();
  await expect(dialog.getByRole('switch',{name:'Include existing items'})).toHaveCount(0);
  for(let step=0;step<3;step++)await dialog.getByRole('button',{name:'Next',exact:true}).click();
  await expect(dialog.getByText('Automatic backup stays off.',{exact:false})).toBeVisible();
  await dialog.getByRole('button',{name:'Save upload settings',exact:true}).click();
  await expect(page.getByRole('status')).toContainText('Upload settings saved');
  expect(await page.evaluate(()=>(window as any).backupFixture.calls.filter((call:any)=>call.method==='updateSettings'||call.method==='enqueueExisting'||call.method==='scanNow'))).toEqual([]);
  const instant=page.locator('.phone-layout');
  await expect(instant.getByRole('button',{name:/^Pick files/})).toBeVisible();
  await expect(instant.getByRole('listitem')).toHaveCount(2);await instant.scrollIntoViewIfNeeded();await capture(page,'instant-ready-mobile');
  await instant.getByRole('button',{name:'Upload DCIM/Camera',exact:true}).click();
  const confirm=page.getByRole('dialog',{name:'Confirm folder upload'});
  await expect(confirm).toContainText('128 files');await expect(confirm).toContainText('10 MB');await expect(confirm).toContainText('mobile data');
  expect(await page.evaluate(()=>(window as any).backupFixture.calls.filter((call:any)=>call.method==='uploadFolder'))).toHaveLength(0);
  await capture(page,'instant-confirm-mobile');await confirm.getByRole('button',{name:'Cancel',exact:true}).click();
  await instant.getByRole('button',{name:'Upload DCIM/Camera',exact:true}).click();
  await page.getByRole('dialog').getByRole('button',{name:'Upload folder',exact:true}).click();
  await expect(page.getByRole('status')).toContainText('128 files queued');
  const upload=await page.evaluate(()=>(window as any).backupFixture.calls.find((call:any)=>call.method==='uploadFolder').args);
  expect(upload).toMatchObject({folderId:'external_primary:DCIM/Camera',revision:'fixture-revision',deviceSessionId:'fixture-session',preserveFolders:true});
  await instant.getByRole('button',{name:/^Pick files/}).click();
  expect(await page.evaluate(()=>(window as any).backupFixture.calls.filter((call:any)=>call.method==='pickUploads').at(-1).args)).toEqual({destination:upload.destination,picker:'files'});
  await page.reload();await expect(page.locator('.phone-layout').getByRole('button',{name:/^Pick files/})).toBeVisible();
  await page.setViewportSize({width:1280,height:900});await page.locator('.phone-layout').scrollIntoViewIfNeeded();await capture(page,'instant-ready-desktop');
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
});

for(const width of [390,1280])test('whole-folder upload includes folders outside saved selection at '+width,async({page,app})=>{
  await page.setViewportSize({width,height:844});await nativeFixture(page,{configured:true,deviceSessionId:'fixture-session'});
  await page.addInitScript(()=>{
    (window as any).backupFixture.documents=true;
    localStorage.setItem('openbacky.instant-backup.fixture-session',JSON.stringify({destination:{connectorId:null,parentId:null},mediaTypes:['image','video'],sourceFolders:['external_primary:DCIM/Camera'],preserveFolders:true,createAlbums:false}));
  });
  await open(page,app);await page.getByRole('tab',{name:'On this phone'}).click();
  const instant=page.locator('.phone-layout');
  await capture(page,'whole-folder-list-'+width);
  await expect(instant.getByRole('button',{name:'Upload Pictures/Screenshots',exact:true})).toBeVisible();
  await expect(instant.getByRole('listitem')).toHaveCount(2);
  await expect(instant.getByRole('button',{name:'Upload Documents',exact:true})).toHaveCount(0);
  await instant.getByRole('button',{name:'Upload Pictures/Screenshots',exact:true}).click();
  await page.getByRole('dialog',{name:'Confirm folder upload'}).getByRole('button',{name:'Upload folder',exact:true}).click();
  const result=await page.evaluate(()=>{const w=window as any;return {upload:w.backupFixture.calls.find((call:any)=>call.method==='uploadFolder').args,automatic:w.backupFixture.state.settings.sourceFolders,instant:JSON.parse(localStorage.getItem('openbacky.instant-backup.fixture-session')!).sourceFolders};});
  expect(result.upload).toMatchObject({folderId:'external_primary:Pictures/Screenshots',mediaTypes:['image','video'],destination:{connectorId:null,parentId:null}});
  expect(result.automatic).toEqual(['external_primary:DCIM/Camera']);expect(result.instant).toEqual(['external_primary:DCIM/Camera']);
});

test('queue clearing confirms and preserves completed backups and automatic settings',async({page,app})=>{
  await nativeFixture(page,{configured:true,deviceSessionId:'fixture-session'});
  await page.addInitScript(()=>{const w=window as any;w.backupFixture.state.jobs=Array.from({length:350},(_,i)=>({id:'job-'+i,state:i===349?'COMPLETE':i===0?'UPLOADING_PARTS':'QUEUED',mime:'image/jpeg',size:100,confirmedOffset:0}));Object.assign(w.backupFixture.state.counts,{queued:348,active:1,complete:1});});
  await open(page,app);await page.getByRole('button',{name:'Clear queue',exact:true}).click();
  const dialog=page.getByRole('dialog',{name:'Clear upload queue'});await expect(dialog).toContainText('349 unfinished transfers');
  await dialog.getByRole('button',{name:'Keep queue'}).click();await expect(dialog).toHaveCount(0);
  expect(await page.evaluate(()=>(window as any).backupFixture.calls.filter((call:any)=>call.method==='cancelJobs'))).toEqual([]);
  await page.getByRole('button',{name:'Clear queue',exact:true}).click();await page.getByRole('dialog').getByRole('button',{name:'Clear queue',exact:true}).click();
  await expect(page.getByRole('status').filter({hasText:'unfinished transfers cancelled'})).toContainText('349 unfinished transfers cancelled');
  expect(await page.evaluate(()=>(window as any).backupFixture.calls.find((call:any)=>call.method==='cancelJobs').args)).toEqual({allUnfinished:true});
  expect(await page.evaluate(()=>(window as any).backupFixture.state.jobs.map((job:any)=>job.id))).toEqual(['job-349']);
  expect(await page.evaluate(()=>(window as any).backupFixture.state.settings.enabled)).toBe(true);
});

test('file type controls handle document folder cancellation and keep automatic enablement separate',async({page,app})=>{
  await nativeFixture(page,{configured:true,deviceSessionId:'fixture-session'});await open(page,app);
  const photos=page.getByRole('checkbox',{name:'Back up photos',exact:true}),videos=page.getByRole('checkbox',{name:'Back up videos',exact:true}),documents=page.getByRole('checkbox',{name:'Back up documents',exact:true});
  await photos.uncheck();await expect(videos).toBeDisabled();
  expect(await page.evaluate(()=>(window as any).backupFixture.state.settings.enabled)).toBe(true);
  await page.evaluate(()=>(window as any).backupFixture.denyDocumentFolder=true);await documents.click();await expect(documents).not.toBeChecked();
  await page.evaluate(()=>(window as any).backupFixture.denyDocumentFolder=false);await documents.check();await expect(documents).toBeChecked();await videos.uncheck();
  expect(await page.evaluate(()=>(window as any).backupFixture.state.settings.mediaTypes)).toEqual(['document']);
  expect(await page.evaluate(()=>(window as any).backupFixture.state.settings.sourceFolders)).toContain('documents-fixture:Documents');
  await page.setViewportSize({width:320,height:640});expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
});

test('a folder changed after confirmation stays recoverable without enabling automatic backup',async({page,app})=>{
  await nativeFixture(page,{deviceSessionId:'fixture-session'});
  await page.addInitScript(()=>localStorage.setItem('openbacky.instant-backup.fixture-session',JSON.stringify({destination:{connectorId:null,parentId:null},mediaTypes:['image','video'],sourceFolders:null,preserveFolders:true,createAlbums:false})));
  await open(page,app);await page.getByRole('tab',{name:'On this phone'}).click();await page.getByRole('button',{name:'Upload DCIM/Camera',exact:true}).click();await page.evaluate(()=>(window as any).backupFixture.folderChanged=true);await page.getByRole('dialog').getByRole('button',{name:'Upload folder',exact:true}).click();
  await expect(page.getByRole('dialog').getByRole('alert')).toContainText('folder changed');await expect(page.getByRole('dialog').getByRole('button',{name:'Upload folder',exact:true})).toBeEnabled();
  expect(await page.evaluate(()=>(window as any).backupFixture.state.settings.enabled)).toBe(false);
});

for(const width of [390,1280])test(`backup additions visual evidence at ${width}`,async({page,app},testInfo)=>{
  await page.setViewportSize({width,height:900});await nativeFixture(page,{configured:true,deviceSessionId:'fixture-session'});
  await page.addInitScript(()=>localStorage.setItem('openbacky.instant-backup.fixture-session',JSON.stringify({destination:{connectorId:null,parentId:null},mediaTypes:['image','video'],sourceFolders:null,preserveFolders:true,createAlbums:false})));
  await open(page,app);await page.getByRole('tab',{name:'On this phone'}).click();await expect(page.getByRole('button',{name:'Upload DCIM/Camera',exact:true})).toBeVisible();
  await page.evaluate(()=>scrollTo(0,0));
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  if(process.env.CAPTURE_BACKUP_EVIDENCE){mkdirSync(evidence,{recursive:true});await page.screenshot({path:join(evidence,`${testInfo.project.name}-${width}-full-page.png`),fullPage:true,animations:'disabled'});}
  await page.getByRole('button',{name:'Upload DCIM/Camera',exact:true}).click();
  if(process.env.CAPTURE_BACKUP_EVIDENCE)await page.screenshot({path:join(evidence,`${testInfo.project.name}-${width}-confirmation.png`),animations:'disabled'});
  await page.getByRole('dialog').getByRole('button',{name:'Cancel',exact:true}).click();
});

test('guided setup preselects defaults, enrolls once, and keeps album import independent',async({page,app})=>{
  await page.setViewportSize({width:390,height:844});await nativeFixture(page);await open(page,app);await capture(page,'after-mobile-home');
  await page.getByRole('button',{name:'Set up automatic backup'}).click();await expect(page.getByRole('heading',{name:'What to back up'})).toBeVisible();
  await expect(page.getByLabel('All local folders')).toBeChecked();await page.getByLabel('Pictures/Screenshots',{exact:true}).uncheck();
  await expect(page.getByText('1 selected folder · 128 existing items available')).toBeVisible();await capture(page,'after-mobile-folders');
  await expect(page.getByRole('switch',{name:/Back up existing and new items/})).not.toBeChecked();await page.getByRole('button',{name:'Next',exact:true}).click();await capture(page,'after-mobile-location');await page.getByRole('button',{name:'Next',exact:true}).click();await expect(page.getByLabel('Phone folder',{exact:true})).toHaveValue("Alex's phone");
  await expect(page.getByRole('radio',{name:'Keep phone folders'})).toBeChecked();await page.getByText('More options',{exact:true}).click();await page.getByRole('switch',{name:'Create matching albums'}).check();await capture(page,'after-mobile-destination');
  await page.getByRole('button',{name:'Next',exact:true}).click();await expect(page.getByRole('dialog').getByText('New items only',{exact:true})).toBeVisible();await expect(page.getByRole('dialog').getByRole('switch',{name:'Wi-Fi only'})).toBeChecked();await capture(page,'after-mobile-review');
  await page.getByRole('button',{name:'Enable backup',exact:true}).click();await expect(page.getByText('Automatic backup is on.',{exact:true})).toBeVisible();
  await page.getByText('More backup options',{exact:true}).click();await expect(page.getByText('Power saving can pause backup even on Wi-Fi;')).toBeVisible();
  await page.getByRole('button',{name:'Android settings',exact:true}).click();
  expect((await page.evaluate(()=>(window as any).backupFixture.calls)).filter((c:any)=>c.method==='openMediaAccessSettings')).toHaveLength(1);
  await capture(page,'after-mobile-access');
  const saved=await page.evaluate(()=>(window as any).backupFixture.state.settings);expect(saved).toMatchObject({enabled:true,sourceFolders:['external_primary:DCIM/Camera'],preserveFolders:true,createAlbums:true,constraints:['unmetered']});expect(saved.destination.parentId).toMatch(/^[a-f0-9-]{36}$/);
  const entries=await(await page.request.get(app+'/api/folders?connector=all')).json();expect(entries.folders.filter((f:any)=>f.name==="Alex's phone")).toHaveLength(1);
  await page.getByRole('tab',{name:'On this phone'}).click();await page.getByRole('button',{name:/^Pick photos and videos/}).click();await page.getByRole('button',{name:'Choose photos'}).click();await expect(page.getByRole('status')).toContainText('2 files queued');
  expect(await page.evaluate(()=>(window as any).backupFixture.state.settings)).toEqual(saved);
  const calls=await page.evaluate(()=>(window as any).backupFixture.calls);expect(calls.filter((c:any)=>c.method==='completeEnrollment')).toHaveLength(1);expect(calls.filter((c:any)=>c.method==='enqueueExisting')).toHaveLength(0);expect(calls.find((c:any)=>c.method==='pickUploads').args).toEqual({destination:saved.destination,picker:'photos',mimeTypes:['image/*','video/*']});
  await page.getByRole('button',{name:'Go back'}).click();await capture(page,'after-mobile-running');await page.getByRole('tab',{name:'Auto Backup',exact:true}).click();await page.setViewportSize({width:1280,height:900});await page.mouse.move(1100,600);await expect(page.locator('.sidebar')).toHaveClass(/expanded/);await expect.poll(async()=>Math.round((await page.locator('.main-shell').boundingBox())!.x)).toBe(248);await capture(page,'after-desktop-running');expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBe(true);
  await page.getByRole('button',{name:'Edit backup',exact:true}).click();await page.getByRole('button',{name:'Next',exact:true}).click();
  await expect(page.getByLabel('Phone folder',{exact:true})).toHaveCount(0);await page.getByRole('button',{name:'Next',exact:true}).click();await page.getByRole('button',{name:'Next',exact:true}).click();
  await page.getByRole('dialog').getByRole('switch',{name:'Wi-Fi only'}).uncheck();await page.getByRole('button',{name:'Save changes',exact:true}).click();
  await expect(page.getByText('Backup settings saved.',{exact:true})).toBeVisible();
  const edited=await page.evaluate(()=>(window as any).backupFixture);expect(edited.state.settings.destination).toEqual(saved.destination);expect(edited.state.settings.constraints).toEqual([]);expect(edited.calls.filter((c:any)=>c.method==='completeEnrollment')).toHaveLength(1);

});
test('one-time import works with backup off and flat managed root is explicit',async({page,app})=>{
  await nativeFixture(page);await open(page,app);await page.getByRole('tab',{name:'On this phone'}).click();await page.getByRole('button',{name:/^Pick photos and videos/}).click();await page.getByRole('switch',{name:'Create a folder for this phone'}).uncheck();await page.getByRole('button',{name:'Choose photos'}).click();
  await expect(page.getByRole('status')).toContainText('2 files queued');
  const fixture=await page.evaluate(()=>(window as any).backupFixture);expect(fixture.state.settings.enabled).toBe(false);expect(fixture.state.settings.destination).toBeNull();expect(fixture.calls.find((c:any)=>c.method==='pickUploads').args.destination).toEqual({connectorId:null,parentId:null});expect(fixture.calls.filter((c:any)=>c.method==='updateSettings')).toHaveLength(0);
});
test('partial access is explained and enrollment failure does not enable backup',async({page,app})=>{
  await nativeFixture(page,{limited:true,failEnrollment:true});await open(page,app);await page.getByRole('button',{name:'Set up automatic backup'}).click();await expect(page.getByText('Only selected photos and videos.')).toBeVisible();
  await page.getByRole('button',{name:'Next',exact:true}).click();await page.getByRole('button',{name:'Next',exact:true}).click();await page.getByRole('radio',{name:'Combine files'}).check();await page.getByText('More options',{exact:true}).click();await page.getByRole('switch',{name:'Create a folder for this phone'}).uncheck();await expect(page.getByLabel('Phone folder',{exact:true})).toHaveCount(0);
  await page.getByRole('button',{name:'Next',exact:true}).click();await page.getByRole('button',{name:'Enable backup',exact:true}).click();await expect(page.getByRole('alert')).toContainText('Connect this device again');expect(await page.evaluate(()=>(window as any).backupFixture.state.settings.enabled)).toBe(false);
});
test('first backup explains how to recover when the account device limit is reached',async({page,app})=>{
  await page.setViewportSize({width:390,height:844});
  await nativeFixture(page);
  await page.addInitScript(()=>localStorage.setItem('openbacky.device-auto-connect','off'));
  await open(page,app);
  const options=page.locator('.backup-more');
  if(await options.getAttribute('open')===null)await options.getByText('More backup options',{exact:true}).click();
  await capture(page,'unconnected-options');
  await expect(options.getByText('Set up automatic backup to connect this phone',{exact:false})).toBeVisible();
  let prepareBlocked=true;
  await page.route('**/api/device-sessions/prepare',route=>prepareBlocked
    ?route.fulfill({status:409,json:{error:'Too many connected devices. Remove one and try again.',code:'DEVICE_SESSION_LIMIT'}})
    :route.fallback());
  await page.getByRole('button',{name:'Set up automatic backup'}).click();
  const dialog=page.getByRole('dialog',{name:'Automatic backup'});
  for(let step=0;step<3;step++)await dialog.getByRole('button',{name:'Next',exact:true}).click();
  const enable=dialog.getByRole('button',{name:'Enable backup',exact:true});
  const alert=dialog.getByRole('alert');
  for(const stage of ['prepare','activate']){
    await dialog.locator('.wizard-body').evaluate(body=>body.scrollTop=body.scrollHeight);
    await enable.click();
    await expect(alert).toBeInViewport({ratio:1});
    await capture(page,'device-limit-'+stage);
    await expect(alert).toContainText('Open Your account, go to Devices, and choose Revoke');
    expect(await page.evaluate(()=>(window as any).backupFixture.state.settings.enabled)).toBe(false);
    prepareBlocked=false;
    await page.evaluate(()=>(window as any).backupFixture.activationBlocked=true);
  }
  await page.evaluate(()=>(window as any).backupFixture.activationBlocked=false);
  await enable.click();
  await expect(page.getByText('Automatic backup is on.',{exact:true})).toBeVisible();
  await options.getByText('More backup options',{exact:true}).click();
  await expect(options.getByRole('button',{name:'Check for new media'})).toBeVisible();
});
test('connects this phone automatically on app open while signed in and not connected',async({page,app})=>{
  await nativeFixture(page);await open(page,app);
  await expect.poll(async()=>page.evaluate(()=>(window as any).backupFixture.state.enrolled)).toBe(true);
  const calls=await page.evaluate(()=>(window as any).backupFixture.calls);
  expect(calls.filter((c:any)=>c.method==='completeEnrollment')).toHaveLength(1);
  expect(await page.evaluate(()=>localStorage.getItem('openbacky.device-auto-connect'))).toBeNull();
});
test('does not auto connect after an explicit disconnect',async({page,app})=>{
  await nativeFixture(page);
  await page.addInitScript(()=>{try{localStorage.setItem('openbacky.device-auto-connect','off');}catch{}});
  await open(page,app);await expect(page.getByRole('button',{name:'Set up automatic backup'})).toBeVisible();
  await expect.poll(async()=>page.evaluate(()=>(window as any).backupFixture.calls.filter((c:any)=>c.method==='getCapabilities').length)).toBeGreaterThanOrEqual(2);
  const calls=await page.evaluate(()=>(window as any).backupFixture.calls);
  expect(calls.filter((c:any)=>c.method==='completeEnrollment')).toHaveLength(0);
  expect(await page.evaluate(()=>(window as any).backupFixture.state.enrolled)).toBe(false);
});
test('keeps the auto-connect device label within the server limit',async({page,app})=>{
  await nativeFixture(page);
  const prepares=await open(page,app,{displayName:'W'.repeat(90)});
  await expect.poll(async()=>page.evaluate(()=>(window as any).backupFixture.state.enrolled)).toBe(true);
  expect(prepares).toHaveLength(1);
  expect(String(prepares[0]?.label).length).toBeLessThanOrEqual(80);
});
test('signing out revokes the phone server session instead of accumulating',async({page,app})=>{
  const revoked:string[]=[];
  await nativeFixture(page,{deviceSessionId:'fixture-session'});
  await page.route('**/api/device-sessions/fixture-session',route=>{revoked.push(route.request().method());return route.fulfill({status:200,json:{ok:true}});});
  await page.route('**/api/device-sessions',route=>route.request().method()==='GET'?route.fulfill({status:200,json:{deviceSessions:[{id:'fixture-session',label:'Test phone',platform:'android',appVersion:'0.3.2',created:Date.now(),lastUsed:null,pushRegistered:false,current:true}]}}):route.continue());
  await open(page,app);await page.goto(app+'/account');
  const revoke=page.getByRole('button',{name:'Revoke'});await expect(revoke).toBeVisible();await revoke.click();await page.getByRole('alertdialog').getByRole('button',{name:'Revoke device',exact:true}).click();
  await expect.poll(()=>revoked.filter(method=>method==='DELETE').length).toBeGreaterThanOrEqual(2);
  await expect.poll(()=>page.evaluate(()=>localStorage.getItem('openbacky.device-auto-connect'))).toBe('off');
});

for(const viewport of [{width:390,height:700},{width:1280,height:900}]){
  test(`bulk folder selection clears, restores, and saves all folders at ${viewport.width}px`,async({page,app})=>{
    await page.setViewportSize(viewport);await nativeFixture(page);await open(page,app);
    await page.getByRole('button',{name:'Set up automatic backup'}).click();
    const all=page.getByLabel('All local folders'),camera=page.getByLabel('DCIM/Camera',{exact:true}),screenshots=page.getByLabel('Pictures/Screenshots',{exact:true}),next=page.getByRole('button',{name:'Next',exact:true});
    await all.uncheck();await expect(camera).not.toBeChecked();await expect(screenshots).not.toBeChecked();
    await expect(page.getByText('0 selected folders · 0 existing items available')).toBeVisible();await expect(next).toBeDisabled();
    await capture(page,`after-${viewport.width}-folders-cleared`);
    await camera.check();await expect(all).not.toBeChecked();await expect(screenshots).not.toBeChecked();
    await expect(page.getByText('1 selected folder · 128 existing items available')).toBeVisible();await expect(next).toBeEnabled();
    await all.check();await expect(camera).toBeChecked();await expect(screenshots).toBeChecked();
    await expect(page.getByText('All local folders · 164 existing items available')).toBeVisible();
    await screenshots.uncheck();await expect(all).not.toBeChecked();await expect(camera).toBeChecked();
    await all.check();await all.uncheck();await expect(camera).not.toBeChecked();await expect(screenshots).not.toBeChecked();await expect(next).toBeDisabled();
    await all.check();await next.click();await next.click();await next.click();await page.getByRole('button',{name:'Enable backup',exact:true}).click();
    await expect(page.getByText('Automatic backup is on.',{exact:true})).toBeVisible();
    expect(await page.evaluate(()=>(window as any).backupFixture.state.settings.sourceFolders)).toBeNull();
    await page.getByRole('button',{name:'Edit backup',exact:true}).click();await expect(all).toBeChecked();await expect(camera).toBeChecked();await expect(screenshots).toBeChecked();
  });

  test(`expanded backup destination stays clickable above the wizard footer at ${viewport.width}px`,async({page,app})=>{
    await page.setViewportSize(viewport);await nativeFixture(page);await open(page,app);
    await page.route('**/api/device-sync/destinations',route=>route.fulfill({json:{destinations:[{id:'managed',name:'OpenBacky storage',kind:'managed',connectorId:null,writable:true}],folders:Array.from({length:9},(_,i)=>({id:'folder-'+i,name:'Backup folder '+i,parentId:null,connectorId:null})),nextCursor:null}}));
    await page.getByRole('button',{name:'Set up automatic backup'}).click();await page.getByRole('button',{name:'Next',exact:true}).click();
    await expect(page.locator('.destination-tree')).toBeVisible();
    const target=page.getByRole('button',{name:'Backup folder 8',exact:true});
    await target.scrollIntoViewIfNeeded();await capture(page,`after-${viewport.width}-destination-layering`);await target.click();await expect(page.locator('.location-picker-here')).toHaveText('Backup folder 8');
    await page.getByRole('button',{name:'Next',exact:true}).click();await page.getByRole('button',{name:'Next',exact:true}).click();await expect(page.getByRole('heading',{name:'Ready to back up'})).toBeVisible();
    expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBe(true);
  });
}


test('backup overview keeps real progress and editable controls in two compact cards',async({page,app})=>{
  await page.setViewportSize({width:390,height:844});await nativeFixture(page,{configured:true,cellular:true});
  await page.route('**/api/device-sync/destinations*',route=>route.fulfill({json:{destinations:[{id:'managed',name:'OpenBacky storage',kind:'managed',connectorId:null,writable:true}],folders:[{id:'fixture-phone',name:'My phone',parentId:null,connectorId:null}],nextCursor:null}}));
  await open(page,app,{displayName:''});const card=page.getByRole('region',{name:/ of \d+ /});await expect(card).toBeVisible();await expect(card.getByRole('list',{name:'Backup steps'}).getByRole('listitem')).toHaveCount(3);await expect(page.getByText('Transfer totals include automatic and one-time uploads.',{exact:true})).toBeVisible();await expect(page.locator('.backed-up-head')).toContainText('Camera');await expect(card.locator('.route-node.to')).toContainText('My phone');await expect(page.getByRole('progressbar',{name:'Overall upload progress'})).toHaveAttribute('aria-valuenow','26');await expect(page.getByText('Waiting for Wi-Fi',{exact:true}).and(page.locator(':not([role=status])'))).toBeVisible();await expect(page.locator('.transfer-counts strong')).toHaveText(['4','1','248']);await expect(page.getByText('Last checked just now',{exact:true})).toBeVisible();await capture(page,'configured-mobile');
  const wifi=page.getByRole('switch',{name:'Wi-Fi only',exact:true}),media=page.getByRole('switch',{name:'Automatic backup',exact:true});await wifi.uncheck();await expect(page.getByText('Waiting for Wi-Fi',{exact:true}).and(page.locator(':not([role=status])'))).toHaveCount(0);expect(await page.evaluate(()=>(window as any).backupFixture.state.settings.constraints)).toEqual(['charging']);await wifi.check();expect(await page.evaluate(()=>(window as any).backupFixture.state.settings.constraints)).toEqual(['charging','unmetered']);
  await media.uncheck();await expect(page.getByText('Automatic backup off',{exact:true})).toBeVisible();await media.check();await expect(media).toBeChecked();
  // Back on over cellular, the card leads with the reason it waits (Phase 7) rather than "Automatic backup on".
  await expect(page.getByText('Waiting for Wi-Fi',{exact:true}).and(page.locator(':not([role=status])'))).toBeVisible();
  await page.getByRole('button',{name:'Pause transfers',exact:true}).click();await expect(page.getByRole('button',{name:'Resume transfers',exact:true})).toBeVisible();await expect(page.getByText('Waiting for Wi-Fi',{exact:true}).and(page.locator(':not([role=status])'))).toHaveCount(0);await page.getByRole('button',{name:'Resume transfers',exact:true}).click();
  await page.evaluate(()=>(window as any).backupFixture.failSettings=true);await wifi.click();await expect(wifi).toBeChecked();await expect(page.getByRole('alert')).toContainText('will not pick another location');await page.evaluate(()=>(window as any).backupFixture.failSettings=false);await wifi.uncheck();await wifi.check();
  expect((await page.evaluate(()=>(window as any).backupFixture.calls)).filter((call:any)=>call.method==='openMediaAccessSettings')).toHaveLength(0);
  await page.evaluate(()=>{const w=window as any;w.backupFixture.state.counts.active=0;w.backupFixture.state.counts.waiting=2;w.backupConnection.type='wifi';w.backupConnection.dispatchEvent(new Event('change'));});await expect(page.getByText('Waiting for Wi-Fi or device conditions',{exact:true}).and(page.locator(':not([role=status])'))).toBeVisible();await expect(page.getByRole('progressbar',{name:'Overall upload progress'})).toHaveAttribute('aria-valuenow','26');
  await page.setViewportSize({width:320,height:740});expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);await capture(page,'configured-narrow');
  await page.getByRole('tab',{name:'On this phone',exact:true}).click();await page.getByRole('button',{name:/^Pick photos and videos/}).click();await expect(page.getByText('One-time upload',{exact:true})).toBeVisible();await page.getByRole('button',{name:'Go back',exact:true}).click();
  await page.getByRole('tab',{name:'Auto Backup',exact:true}).click();await page.setViewportSize({width:1280,height:900});await page.mouse.move(1100,600);await expect(page.locator('.sidebar')).toHaveClass(/expanded/);await expect.poll(async()=>Math.round((await page.locator('.main-shell').boundingBox())!.x)).toBe(248);await page.evaluate(()=>scrollTo(0,0));expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);await capture(page,'configured-desktop');await expect(page.getByRole('button',{name:/^Back to /})).toHaveCount(0);await page.getByRole('link',{name:'Photos',exact:true}).click();await expect(page).toHaveURL(/\/library$/);
});

test('backup shows the native queued size independently of the loaded transfer rows',async({page,app},testInfo)=>{
  await page.setViewportSize({width:320,height:740});
  await nativeFixture(page,{configured:true,queuedBytes:13_421_772_800});
  await open(page,app);
  const queued=page.locator('.transfer-counts').locator('span').filter({hasText:'Queued'});
  await expect(queued).toContainText('4');
  await capture(page,'queued-size-'+testInfo.project.name);
  await expect(queued).toContainText('12.5 GB');
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  await page.setViewportSize({width:1280,height:900});
  await expect(queued).toContainText('12.5 GB');
  await capture(page,'queued-size-desktop-'+testInfo.project.name);
  await page.evaluate(()=>{delete (window as any).backupFixture.state.queuedBytes;});
  await page.getByRole('button',{name:'Pause transfers',exact:true}).click();
  await expect(queued).toHaveText(/^4\s*Queued$/);
  await page.evaluate(()=>{const {state}=(window as any).backupFixture;state.counts.queued=0;state.queuedBytes=0;});
  await page.getByRole('button',{name:'Resume transfers',exact:true}).click();
  await expect(queued).toHaveText(/^0\s*Queued$/);
});

test('backup queue lists each waiting file, drops a finished upload, and retries only a retryable failure',async({page,app})=>{
  await page.setViewportSize({width:390,height:844});await nativeFixture(page,{configured:true});
  await page.route('**/api/device-sync/destinations*',route=>route.fulfill({json:{destinations:[{id:'managed',name:'OpenBacky storage',kind:'managed',connectorId:null,writable:true}],folders:[{id:'fixture-phone',name:'My phone',parentId:null,connectorId:null}],nextCursor:null}}));
  await page.addInitScript(()=>{const w=window as any;w.backupFixture.state.jobs=[
    {id:'uploading',name:'IMG_20261020_091500.jpg',state:'UPLOADING_PARTS',mime:'image/jpeg',size:1048576,confirmedOffset:524288},
    {id:'queued',state:'QUEUED',mime:'image/jpeg',size:2097152,confirmedOffset:0},
    {id:'waiting',name:'Holiday.mp4',state:'WAITING_CONSTRAINTS',mime:'video/mp4',size:1048576,confirmedOffset:0},
    {id:'retryable',name:'Family holiday — a very long original filename <sample> 2026.jpg',state:'FAILED_RETRYABLE',mime:'image/jpeg',size:1048576,confirmedOffset:262144},
    {id:'permanent',state:'FAILED_PERMANENT',mime:'video/mp4',size:1048576,confirmedOffset:0},
    {id:'done',state:'COMPLETE',mime:'image/jpeg',size:1048576,confirmedOffset:1048576},
  ];Object.assign(w.backupFixture.state.counts,{queued:1,active:1,waiting:1,blocked:0,failed:2,complete:30});});
  await open(page,app);
  const queue=page.getByRole('list',{name:'Waiting and uploading files'});
  await expect(queue.getByRole('listitem')).toHaveCount(5);
  await expect(queue.getByRole('progressbar',{name:'Upload IMG_20261020_091500.jpg'})).toHaveAttribute('value','50');
  await expect(queue.locator('strong').first()).toContainText('IMG_20261020_091500.jpg');
  await expect(queue.locator('strong').first()).toHaveAttribute('title','IMG_20261020_091500.jpg · 1 MB');
  await expect(queue.getByRole('progressbar',{name:'Backup Photo 4'})).toHaveAttribute('value','0');
  await expect(queue.getByText('Queued',{exact:true})).toBeVisible();
  await expect(queue.getByText('Waiting for device conditions',{exact:true})).toBeVisible();
  await expect(queue.getByText('Could not upload',{exact:true})).toBeVisible();
  await expect(queue.getByRole('button',{name:'Retry Family holiday — a very long original filename <sample> 2026.jpg'})).toBeVisible();
  await expect(queue.getByRole('button',{name:/^Retry /})).toHaveCount(1);
  await queue.getByRole('button',{name:'Retry Family holiday — a very long original filename <sample> 2026.jpg'}).click();
  await capture(page,'queue-filenames-mobile');
  await expect.poll(()=>page.evaluate(()=>(window as any).backupFixture.calls.filter((call:any)=>call.method==='retryJobs').map((call:any)=>call.args))).toEqual([{ids:['retryable']}]);
  await page.evaluate(()=>{const w=window as any;w.backupFixture.state.jobs=w.backupFixture.state.jobs.filter((job:any)=>job.id!=='uploading');w.backupFixture.state.counts.active=0;w.backupFixture.state.counts.complete+=1;});
  await expect(queue.getByRole('listitem')).toHaveCount(4,{timeout:8000});
  await expect(queue.locator('progress[value="50"]')).toHaveCount(0);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBe(true);
  await capture(page,'queue-rows-mobile');
  await page.setViewportSize({width:1280,height:900});
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBe(true);
  await capture(page,'queue-rows-desktop');
  await queue.getByRole('button',{name:'Cancel Holiday.mp4',exact:true}).click();await expect(queue.getByRole('listitem')).toHaveCount(3);
  expect(await page.evaluate(()=>(window as any).backupFixture.calls.filter((call:any)=>call.method==='cancelJobs').map((call:any)=>call.args))).toEqual([{ids:['waiting']}]);
});

test('backup checkbox requests missing Android access and restores its state after denial',async({page,app})=>{
  await nativeFixture(page,{configured:true,noAccess:true});await open(page,app);const media=page.getByRole('switch',{name:'Automatic backup',exact:true});await expect(media).toBeChecked();await media.uncheck();await media.click();await expect(media).not.toBeChecked();await expect(page.getByRole('alert')).toContainText('Allow photo and video access');expect(await page.evaluate(()=>(window as any).backupFixture.state.settings.enabled)).toBe(false);
  await page.evaluate(()=>(window as any).backupFixture.denyAccess=false);await media.check();await expect(media).toBeChecked();expect(await page.evaluate(()=>(window as any).backupFixture.state.permission.images)).toBe('full');expect((await page.evaluate(()=>(window as any).backupFixture.calls)).filter((call:any)=>call.method==='openMediaAccessSettings')).toHaveLength(0);
});

for(const width of [390,1280])for(const outcome of ['success','error','focus moved'])test(`backup save restores focus after deferred enqueue: ${outcome} at ${width}`,async({page,app})=>{
  await page.setViewportSize({width,height:844});await nativeFixture(page);await open(page,app);
  await page.evaluate(()=>{const w=window as any,original=w.Capacitor.nativePromise;w.Capacitor.nativePromise=async(plugin:string,method:string,args:any)=>{if(plugin==='NativeSync'&&method==='enqueueExisting')return new Promise((resolve,reject)=>{w.finishBackupEnqueue=(fail:boolean)=>fail?reject({code:'SYNC_NEEDS_DESTINATION'}):resolve({status:'accepted',accepted:2});});return original(plugin,method,args);};});
  await page.getByRole('button',{name:'Set up automatic backup',exact:true}).click();await page.getByRole('switch',{name:/^Back up existing and new items/}).check();for(let step=0;step<3;step++)await page.getByRole('button',{name:'Next',exact:true}).click();
  await page.getByRole('button',{name:'Enable backup',exact:true}).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);const trigger=page.getByRole('button',{name:'Edit backup',exact:true});await expect(trigger).toBeDisabled();
  // Opened as the Backup tab the page has no back arrow (Phase 8b), so focus moves to Transfers instead.
  const back=page.getByRole('button',{name:/^Transfers/}).first();if(outcome==='focus moved')await back.focus();
  await page.evaluate(fail=>(window as any).finishBackupEnqueue(fail),outcome==='error');await expect(trigger).toBeEnabled();
  await expect(outcome==='focus moved'?back:trigger).toBeFocused();
  if(outcome==='error')await expect(page.getByRole('alert')).toBeVisible();else await expect(page.getByRole('status').filter({hasText:'existing items queued'})).toContainText('2 existing items queued');
});

for(const viewport of [{width:390,height:844},{width:820,height:900},{width:1280,height:900},{width:390,height:500}])test(`automatic backup setup uses a responsive dialog at ${viewport.width}x${viewport.height}`,async({page,app},testInfo)=>{
  await page.setViewportSize(viewport);await nativeFixture(page);await open(page,app);
  const trigger=page.getByRole('button',{name:'Set up automatic backup',exact:true});await trigger.click();await expect(page.getByRole('heading',{name:'What to back up'})).toBeVisible();
  const path=evidence+'/'+(process.env.UI_EVIDENCE_PHASE||'after');mkdirSync(path,{recursive:true});
  if(process.env.UI_EVIDENCE_PHASE==='before'){await page.screenshot({animations:'disabled',path:join(path,`${testInfo.project.name}-${viewport.width}x${viewport.height}.png`)});return;}
  const dialog=page.getByRole('dialog',{name:'Automatic backup',exact:true});await expect(dialog).toBeVisible();
  await expect.poll(async()=>{const bounds=(await dialog.boundingBox())!;return viewport.width<1024?Math.abs(bounds.y+bounds.height-viewport.height):Math.abs(bounds.y+bounds.height/2-viewport.height/2);}).toBeLessThan(1);
  const bounds=(await dialog.boundingBox())!;expect(bounds.y).toBeGreaterThanOrEqual(0);if(viewport.width<1024){expect(bounds.x).toBeCloseTo(0,0);expect(bounds.width).toBeCloseTo(viewport.width,0);}else{expect(bounds.width).toBeLessThan(700);expect(Math.abs(bounds.x+bounds.width/2-viewport.width/2)).toBeLessThan(1);}
  const next=dialog.getByRole('button',{name:'Next',exact:true});await expect(next).toBeVisible();const footer=(await next.boundingBox())!;expect(footer.y+footer.height).toBeLessThanOrEqual(viewport.height);
  // One frame on phones: the wizard fills the sheet without its own edge or corners, nothing overflows the
  // sheet, and the footer button keeps normal spacing above the bottom (plus the safe area on a phone).
  if(viewport.width<=720){expect(footer.y+footer.height).toBeLessThanOrEqual(viewport.height-16);expect(await dialog.evaluate(node=>node.scrollHeight<=node.clientHeight)).toBe(true);
   expect(await dialog.locator('.setup-wizard').evaluate(node=>{const style=getComputedStyle(node);return style.boxShadow+'|'+style.borderTopLeftRadius;})).toBe('none|0px');}
  await page.screenshot({animations:'disabled',path:join(path,`${testInfo.project.name}-${viewport.width}x${viewport.height}.png`)});
  await next.focus();await page.keyboard.press('Tab');expect(await dialog.evaluate(node=>node.contains(document.activeElement))).toBe(true);
  await next.click();await expect(dialog.getByRole('heading',{name:'Where to save'})).toBeVisible();await dialog.getByRole('button',{name:'Go back'}).click();await expect(dialog.getByRole('heading',{name:'What to back up'})).toBeVisible();
  await page.keyboard.press('Escape');await expect(dialog).toHaveCount(0);await expect(trigger).toBeFocused();
  await trigger.click();await dialog.getByRole('button',{name:'Close backup setup'}).click();await expect(dialog).toHaveCount(0);await expect(trigger).toBeFocused();
  await trigger.click();await expect(dialog.getByRole('button',{name:'Close backup setup'})).toBeEnabled();await page.mouse.click(viewport.width/2,2);await expect(dialog).toHaveCount(0);await expect(trigger).toBeFocused();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
});

for(const denied of ['image','video'] as const)test(`setup requires access to selected ${denied} media`,async({page,app})=>{
  await nativeFixture(page);await page.addInitScript(kind=>{const w=window as any;w.backupFixture.state.permission[kind==='image'?'images':'videos']='none';w.backupFixture.state.settings.mediaTypes=[kind];w.backupFixture.denyAccess=true;},denied);
  await open(page,app);await page.getByRole('button',{name:'Set up automatic backup',exact:true}).click();const dialog=page.getByRole('dialog');
  await expect(dialog.getByText(`Allow ${denied==='image'?'photo':'video'} access to continue.`)).toBeVisible();await expect(dialog.getByRole('button',{name:'Allow access',exact:true})).toBeEnabled();await expect(dialog.getByRole('button',{name:'Next',exact:true})).toBeDisabled();
  expect((await page.evaluate(()=>(window as any).backupFixture.calls)).filter((call:any)=>call.method==='requestMediaAccess').at(-1).args).toEqual({images:denied==='image',videos:denied==='video'});
  if(denied==='image'){
    await page.evaluate(()=>(window as any).backupFixture.denyAccess=false);await dialog.getByRole('button',{name:'Allow access',exact:true}).click();await expect(dialog.getByRole('button',{name:'Next',exact:true})).toBeEnabled();
  }else{
    await dialog.getByRole('checkbox',{name:'Photos',exact:true}).check();await dialog.getByRole('checkbox',{name:'Videos',exact:true}).uncheck();await expect(dialog.getByRole('button',{name:'Next',exact:true})).toBeEnabled();
  }
});

for(const connectorId of [null,'fixture-connector'])test(`fresh setup reuses the selected existing phone folder in ${connectorId?'connector':'managed'} storage`,async({page,app},testInfo)=>{
  let creates=0;const storage=connectorId?'Family storage':'OpenBacky storage';await nativeFixture(page);
  await page.route('**/api/device-sync/destinations*',route=>route.fulfill({json:{destinations:[{id:connectorId||'managed',name:storage,kind:connectorId?'connector':'managed',connectorId,writable:true}],folders:[{id:'photos',name:'Photos',parentId:null,connectorId},{id:'existing-phone',name:"Alex's phone",parentId:'photos',connectorId},{id:'other-phone',name:"Alex's phone",parentId:null,connectorId}],nextCursor:null}}));
  await page.route('**/api/folders',route=>{if(route.request().method()==='POST'){creates++;return route.fulfill({status:201,json:{entry:{id:'unexpected-child'}}});}return route.continue();});
  await open(page,app);await page.getByRole('button',{name:'Set up automatic backup',exact:true}).click();const dialog=page.getByRole('dialog');await dialog.getByRole('button',{name:'Next',exact:true}).click();await dialog.getByRole('button',{name:'Photos',exact:true}).click();await dialog.getByRole('button',{name:"Alex's phone",exact:true}).first().click();await dialog.getByRole('button',{name:'Next',exact:true}).click();
  await capture(page,`${testInfo.project.name}-${connectorId?'connector':'managed'}-existing-folder-organize`);
  await expect(dialog.getByRole('radio',{name:'Keep phone folders'})).toBeChecked();await expect(dialog.getByLabel('Phone folder',{exact:true})).toHaveCount(0);await expect(dialog.locator('.destination-preview>div').first()).toHaveText(`${storage} / Photos / Alex's phone`);
  await dialog.getByRole('radio',{name:'Combine files'}).check();await expect(dialog.getByLabel('Phone folder',{exact:true})).toHaveCount(0);await dialog.getByRole('radio',{name:'Keep phone folders'}).check();await dialog.getByText('More options',{exact:true}).click();await expect(dialog.getByRole('switch',{name:'Create a folder for this phone'})).toHaveCount(0);
  await dialog.getByRole('button',{name:'Next',exact:true}).click();await expect(dialog.locator('.review-list')).toContainText(`${storage} / Photos / Alex's phone`);await capture(page,`${testInfo.project.name}-${connectorId?'connector':'managed'}-existing-folder-review`);await dialog.getByRole('button',{name:'Enable backup',exact:true}).click();await expect(page.getByText('Automatic backup is on.',{exact:true})).toBeVisible();
  expect(creates).toBe(0);expect(await page.evaluate(()=>(window as any).backupFixture.state.settings)).toMatchObject({destination:{connectorId,parentId:'existing-phone'},preserveFolders:true});
});

test('phone folder validates inline before reaching review or creating folders',async({page,app})=>{
  let creates=0;await page.route('**/api/folders',route=>{if(route.request().method()==='POST')creates++;return route.continue();});
  await nativeFixture(page);await open(page,app);await page.getByRole('button',{name:'Set up automatic backup',exact:true}).click();
  const dialog=page.getByRole('dialog'),next=dialog.getByRole('button',{name:'Next',exact:true});await next.click();await next.click();const name=dialog.getByLabel('Phone folder',{exact:true});
  for(const value of ['Phone/Backup','..','界'.repeat(81),'']){
    await name.fill(value);await expect(name).toHaveAttribute('aria-invalid','true');await expect(dialog.getByRole('alert')).toBeVisible();await expect(next).toBeDisabled();
  }
  expect(creates).toBe(0);await name.fill('Holiday phone');await expect(dialog.getByRole('alert')).toHaveCount(0);await expect(name).toHaveAttribute('aria-invalid','false');await next.click();await expect(dialog.getByRole('heading',{name:'Ready to back up'})).toBeFocused();await expect(dialog.locator('.review-list')).toContainText('Holiday phone');
});

test('changing between a storage root and an existing folder preserves creation choices',async({page,app})=>{
  await nativeFixture(page);await page.route('**/api/device-sync/destinations*',route=>route.fulfill({json:{destinations:[{id:'managed',name:'OpenBacky storage',kind:'managed',connectorId:null,writable:true}],folders:[{id:'existing-phone',name:"Alex's phone",parentId:null,connectorId:null}],nextCursor:null}}));
  await open(page,app);await page.getByRole('button',{name:'Set up automatic backup',exact:true}).click();const dialog=page.getByRole('dialog'),next=dialog.getByRole('button',{name:'Next',exact:true});await next.click();await next.click();await dialog.getByLabel('Phone folder',{exact:true}).fill('Phone/Backup');await expect(next).toBeDisabled();
  await dialog.getByRole('button',{name:'Go back',exact:true}).click();await dialog.getByRole('button',{name:"Alex's phone",exact:true}).click();await next.click();await expect(dialog.getByLabel('Phone folder',{exact:true})).toHaveCount(0);await expect(dialog.getByRole('alert')).toHaveCount(0);await expect(next).toBeEnabled();await next.click();
  await dialog.getByRole('button',{name:'Edit destination'}).click();await dialog.getByRole('navigation',{name:'Location path'}).getByRole('button',{name:'OpenBacky storage',exact:true}).click();await dialog.getByRole('button',{name:'Review',exact:true}).click();await dialog.getByRole('button',{name:'Edit organization'}).click();await expect(dialog.getByLabel('Phone folder',{exact:true})).toHaveValue('Phone/Backup');await expect(dialog.getByRole('button',{name:'Review',exact:true})).toBeDisabled();
  await dialog.getByText('More options',{exact:true}).click();await dialog.getByRole('switch',{name:'Create a folder for this phone'}).uncheck();await expect(dialog.getByRole('radio',{name:'Keep phone folders'})).toBeChecked();await expect(dialog.getByLabel('Phone folder',{exact:true})).toHaveCount(0);await expect(dialog.locator('.destination-preview>div').first()).toHaveText('OpenBacky storage');await dialog.getByRole('button',{name:'Review',exact:true}).click();await dialog.getByRole('button',{name:'Enable backup',exact:true}).click();await expect(page.getByText('Automatic backup is on.',{exact:true})).toBeVisible();
  expect(await page.evaluate(()=>(window as any).backupFixture.state.settings)).toMatchObject({destination:{connectorId:null,parentId:null},preserveFolders:true});
});

test('preview includes selected folders and full path; review edits preserve choices',async({page,app})=>{
  await nativeFixture(page);await page.route('**/api/device-sync/destinations*',route=>route.fulfill({json:{destinations:[{id:'managed',name:'OpenBacky storage',kind:'managed',connectorId:null,writable:true}],folders:[{id:'photos',name:'Photos',parentId:null,connectorId:null},{id:'family',name:'Family',parentId:'photos',connectorId:null}],nextCursor:null}}));
  await open(page,app);await page.getByRole('button',{name:'Set up automatic backup',exact:true}).click();const dialog=page.getByRole('dialog');await dialog.getByRole('button',{name:'Next',exact:true}).click();await dialog.getByRole('button',{name:'Photos',exact:true}).click();await dialog.getByRole('button',{name:'Family',exact:true}).click();
  await expect(dialog.locator('#backup-next-path')).toHaveText('OpenBacky storage / Photos / Family');await dialog.getByRole('button',{name:'Next',exact:true}).click();
  await expect(dialog.locator('.destination-preview>div').first()).toHaveText('OpenBacky storage / Photos / Family');await expect(dialog.getByLabel('Phone folder',{exact:true})).toHaveCount(0);await expect(dialog.locator('.preview-child')).toHaveText(['DCIM/Camera','Pictures/Screenshots']);await dialog.getByText('More options',{exact:true}).click();await dialog.getByRole('switch',{name:'Create matching albums'}).check();await dialog.getByRole('button',{name:'Next',exact:true}).click();
  await expect(dialog.locator('.review-list')).toContainText('Matching albums on');await dialog.getByRole('button',{name:'Edit what to back up'}).click();await expect(dialog.getByRole('heading',{name:'What to back up'})).toBeFocused();await dialog.getByRole('checkbox',{name:'Videos',exact:true}).uncheck();await dialog.getByLabel('Pictures/Screenshots',{exact:true}).uncheck();await dialog.getByRole('switch',{name:/^Back up existing and new items/}).check();await dialog.getByRole('button',{name:'Review',exact:true}).click();
  await expect(dialog.getByRole('heading',{name:'Ready to back up'})).toBeFocused();await expect(dialog.locator('.review-list')).toContainText('Photos');await expect(dialog.locator('.review-list')).not.toContainText('Photos and videos');await expect(dialog.locator('.review-list')).toContainText('Camera');await expect(dialog.locator('.review-list')).toContainText('Existing and new items');await expect(dialog.locator('.review-list')).toContainText('Matching albums on');
  await dialog.getByRole('button',{name:'Edit destination'}).click();await dialog.getByRole('navigation',{name:'Location path'}).getByRole('button',{name:'OpenBacky storage',exact:true}).click();await dialog.getByRole('button',{name:'Review',exact:true}).click();await dialog.getByRole('button',{name:'Edit organization'}).click();await expect(dialog.getByLabel('Phone folder',{exact:true})).toHaveValue("Alex's phone");await dialog.getByLabel('Phone folder',{exact:true}).fill('Family phone');await dialog.getByRole('button',{name:'Review',exact:true}).click();await expect(dialog.locator('.review-list')).toContainText('OpenBacky storage / Family phone');
  await dialog.getByRole('button',{name:'Edit what to back up'}).click();await dialog.getByLabel('DCIM/Camera',{exact:true}).uncheck();await dialog.getByRole('button',{name:'Go back',exact:true}).click();await expect(dialog.getByRole('heading',{name:'Ready to back up'})).toBeFocused();
  await dialog.getByRole('button',{name:'Enable backup',exact:true}).click();await expect(dialog.getByRole('heading',{name:'What to back up'})).toBeFocused();await expect(dialog.getByRole('button',{name:'Review',exact:true})).toBeDisabled();
  expect((await page.evaluate(()=>(window as any).backupFixture.calls)).filter((call:any)=>call.method==='updateSettings')).toHaveLength(0);await dialog.getByLabel('DCIM/Camera',{exact:true}).check();await dialog.getByRole('button',{name:'Review',exact:true}).click();await expect(dialog.getByRole('heading',{name:'Ready to back up'})).toBeFocused();
});

for(const viewport of [{width:320,height:568},{width:390,height:844},{width:390,height:500},{width:820,height:900},{width:1280,height:900}])test(`four guided steps keep geometry and heading focus at ${viewport.width}x${viewport.height}`,async({page,app},testInfo)=>{
  await page.setViewportSize(viewport);await nativeFixture(page);await open(page,app);await page.getByRole('button',{name:'Set up automatic backup',exact:true}).click();
  const dialog=page.getByRole('dialog'),titles=['What to back up','Where to save','How to organize','Ready to back up'];await expect(dialog.getByRole('heading',{name:titles[0]})).toBeFocused();await expect.poll(async()=>{const box=(await dialog.boundingBox())!;return viewport.width<1024?Math.abs(box.y+box.height-viewport.height):Math.abs(box.y+box.height/2-viewport.height/2);}).toBeLessThan(1);const bounds=(await dialog.boundingBox())!;
  const path=join(evidence,'after',testInfo.project.name,`${viewport.width}x${viewport.height}`);mkdirSync(path,{recursive:true});
  for(let step=0;step<4;step++){
    const heading=dialog.getByRole('heading',{name:titles[step]});await expect(heading).toBeFocused();await expect(heading).toHaveAccessibleDescription(`Step ${step+1} of 4`);
    const current=(await dialog.boundingBox())!;expect(Math.abs(current.y-bounds.y)).toBeLessThan(1);expect(Math.abs(current.height-bounds.height)).toBeLessThan(1);
    const action=dialog.getByRole('button',{name:step===3?'Enable backup':'Next',exact:true});const footer=(await action.boundingBox())!;expect(footer.y+footer.height).toBeLessThanOrEqual(viewport.height);
    expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);await page.screenshot({animations:'disabled',path:join(path,`step-${step+1}.png`)});if(step<3)await action.click();
  }
});

test('long folder lists use one scroller and keep counts and actions visible',async({page,app})=>{
  await page.setViewportSize({width:390,height:500});await nativeFixture(page);await page.addInitScript(()=>{const w=window as any,original=w.Capacitor.nativePromise;w.Capacitor.nativePromise=async(plugin:string,method:string,args:any)=>method==='listMediaFolders'?{folders:Array.from({length:30},(_,i)=>({id:'folder'+i,name:'Folder '+i,path:'Pictures/Folder '+i,images:10,videos:0})),limitedAccess:false}:original(plugin,method,args);});
  await open(page,app);await page.getByRole('button',{name:'Set up automatic backup',exact:true}).click();const dialog=page.getByRole('dialog');await expect(dialog.getByRole('button',{name:'Next',exact:true})).toBeEnabled();
  expect(await dialog.locator('.folder-list').evaluate(node=>node.scrollHeight<=node.clientHeight+1)).toBe(true);expect(await dialog.locator('.wizard-body').evaluate(node=>node.scrollHeight>node.clientHeight)).toBe(true);
  const last=dialog.getByLabel('Pictures/Folder 29',{exact:true});await last.uncheck();await expect(dialog.locator('.selection-summary')).toContainText('29 selected folders · 290 existing items available');
  const summary=(await dialog.locator('.selection-summary').boundingBox())!,action=(await dialog.getByRole('button',{name:'Next',exact:true}).boundingBox())!;expect(summary.y+summary.height).toBeLessThanOrEqual(action.y);expect(action.y+action.height).toBeLessThanOrEqual(500);
});

for(const width of [390,1280])test('folder uploaded counts are shared by automatic and instant edit forms at '+width,async({page,app})=>{
  await page.setViewportSize({width,height:900});await nativeFixture(page,{configured:true,deviceSessionId:'fixture-session'});
  await page.route('**/api/device-sync/destinations*',route=>route.fulfill({json:{destinations:[{id:'managed',name:'openBacky storage',kind:'managed',connectorId:null,writable:true}],folders:[{id:'fixture-phone',name:'My phone',parentId:null,connectorId:null}],nextCursor:null}}));
  await page.addInitScript(()=>localStorage.setItem('openbacky.instant-backup.fixture-session',JSON.stringify({destination:{connectorId:null,parentId:'fixture-phone'},mediaTypes:['image','video'],sourceFolders:null,preserveFolders:true,createAlbums:false})));
  await open(page,app);await page.getByRole('button',{name:'Edit backup',exact:true}).click();const dialog=page.getByRole('dialog');await expect(dialog.locator('.local-folder').first()).toContainText('84 uploaded · 44 remaining');await expect(dialog.locator('.selection-summary')).toContainText('84 uploaded · 44 remaining');await dialog.getByRole('checkbox',{name:'Videos',exact:true}).uncheck();await expect(dialog.locator('.local-folder').first()).toContainText('80 uploaded · 40 remaining');await dialog.getByRole('checkbox',{name:'Videos',exact:true}).check();await dialog.getByRole('button',{name:'Close backup setup'}).click();
  await page.getByRole('tab',{name:'On this phone'}).click();await expect(page.locator('.instant-folders').first()).toContainText('84 uploaded · 44 remaining');await page.getByRole('button',{name:/^Saved to/}).click();await expect(page.getByRole('dialog').locator('.local-folder').first()).toContainText('84 uploaded · 44 remaining');
  mkdirSync('factory/evidence/backup-shared-ui-1020c/after',{recursive:true});await page.screenshot({animations:'disabled',path:'factory/evidence/backup-shared-ui-1020c/after/edit-counts-'+width+'.png'});await page.getByRole('button',{name:'Close backup setup'}).click();
  await page.screenshot({animations:'disabled',path:'factory/evidence/backup-shared-ui-1020c/after/phone-'+width+'.png'});expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
});

for(const legacy of [false,true])test('unknown uploaded counts never appear as zero '+legacy,async({page,app})=>{
  await nativeFixture(page,{configured:true,deviceSessionId:'fixture-session',oldCounts:legacy});await page.route('**/api/device-sync/destinations*',route=>route.fulfill({json:{destinations:[{id:'managed',name:'openBacky storage',kind:'managed',connectorId:null,writable:true}],folders:[{id:'fixture-phone',name:'My phone',parentId:null,connectorId:null}],nextCursor:null}}));await open(page,app);if(!legacy)await page.evaluate(()=>(window as any).backupFixture.failCounts=true);await page.getByRole('button',{name:'Edit backup',exact:true}).click();await expect(page.getByRole('dialog').locator('.local-folder').first()).toContainText('Uploaded count unavailable');await expect(page.getByRole('dialog').locator('.local-folder').first()).not.toContainText('0 uploaded');
});

test('successful responses without receipt counts settle as unavailable',async({page,app})=>{
  await nativeFixture(page,{configured:true,deviceSessionId:'fixture-session'});await page.addInitScript(()=>(window as any).backupFixture.omitCounts=true);await page.route('**/api/device-sync/destinations*',route=>route.fulfill({json:{destinations:[{id:'managed',name:'openBacky storage',kind:'managed',connectorId:null,writable:true}],folders:[{id:'fixture-phone',name:'My phone',parentId:null,connectorId:null}],nextCursor:null}}));
  await open(page,app);await page.getByRole('button',{name:'Edit backup',exact:true}).click();
  const row=page.getByRole('dialog').locator('.local-folder').first();await expect(row).toContainText('Uploaded count unavailable');await expect(row).not.toContainText('Checking uploaded files');
});

test('a native scan refreshes receipt counts even when folder and complete totals do not change',async({page,app})=>{
  await nativeFixture(page,{configured:true,deviceSessionId:'fixture-session'});await page.route('**/api/device-sync/destinations*',route=>route.fulfill({json:{destinations:[{id:'managed',name:'openBacky storage',kind:'managed',connectorId:null,writable:true}],folders:[{id:'fixture-phone',name:'My phone',parentId:null,connectorId:null}],nextCursor:null}}));
  await open(page,app);await page.getByRole('button',{name:'Edit backup',exact:true}).click();const row=page.getByRole('dialog').locator('.local-folder').first();await expect(row).toContainText('84 uploaded · 44 remaining');
  await page.evaluate(()=>{const fixture=(window as any).backupFixture;fixture.revised=true;fixture.state.lastRunAt++;document.dispatchEvent(new Event('visibilitychange'));});
  await expect(row).toContainText('83 uploaded · 45 remaining');
});

test('legacy device Library links redirect outside the native shell too',async({page,app})=>{
  await open(page,app);await page.goto(app+'/library?storage=device');await expect(page).toHaveURL(app+'/device-backup?tab=phone');await expect(page.getByRole('heading',{name:'Use the Android app'})).toBeVisible();
  await page.goto(app+'/device-backup?tab=phone&task=upload');await expect(page.getByRole('heading',{name:'Use the Android app'})).toBeVisible();
});


for(const scenario of ['receipt','recovered','transient','new','changed','offline','mixed','legacy-server','cancel','submitting'] as const)test('Instant Backup matches gallery backups before folder upload: '+scenario,async({page,app})=>{
  await nativeFixture(page,{configured:true,deviceSessionId:'fixture-session',background:scenario==='legacy-server'});
  await page.addInitScript(({scenario})=>{
    const w=window as any,original=w.Capacitor.nativePromise;
    if(scenario==='legacy-server'){w.backupFixture.state.origin=location.origin;w.backupFixture.state.matching={state:'unsupported',deviceSessionId:'fixture-session',origin:location.origin,updatedAt:1};}
    const receipt={jobId:'old-upload',state:'COMPLETE',entryId:'existing-copy',destination:{connectorId:null,parentId:'nested-waitomo'}};
    const media=Array.from({length:scenario==='new'?125:1},(_,index)=>({id:'external_primary:'+index,revision:'current',name:'waitomo-'+index+'.jpg',kind:'image',size:12,addedAt:1,modifiedAt:1,folderId:'external_primary:DCIM/Camera',folderPath:'DCIM/Camera',backups:['receipt','offline','mixed','legacy-server'].includes(scenario)?[receipt]:[]}));
    let previews=0;
    w.Capacitor.nativePromise=async(plugin:string,method:string,args:any)=>{
      if(plugin==='NativeSync'){
        if(method==='getCapabilities')return {...await original(plugin,method,args),deviceLibrary:true};
        if(method==='listDeviceMedia'){
          if(scenario==='cancel'&&previews>1)return new Promise(()=>{});
          const offset=Number(args.cursor||0),filtered=args.ids?media.filter(item=>args.ids.includes(item.id)):media;
          return {items:filtered.slice(offset,offset+100),total:media.length,nextCursor:offset+100<filtered.length?String(offset+100):null,limitedAccess:false,deviceSessionId:'fixture-session',origin:location.origin};
        }
        if(method==='uploadFolder'&&scenario==='mixed'){await original(plugin,method,args);return {status:'accepted',accepted:1};}
        if(method==='verifyDeviceCopy'){media.find(item=>item.id===args.items[0].id)!.backups=[receipt];return {verified:true};}
        if(method==='uploadDeviceMedia'){w.backupFixture.calls.push({method,args});if(scenario==='submitting')await new Promise(resolve=>{w.backupFixture.finishSubmission=resolve;});return {jobs:args.items.map((item:any)=>({id:item.id,state:'QUEUED'})),skipped:0};}
        if(method==='listMediaFolders'){const result=await original(plugin,method,args);return {...result,folders:[{...result.folders[0],images:media.length,videos:0,documents:scenario==='mixed'?1:undefined,uploaded:args?.destination?{images:0,videos:0,documents:0}:undefined}]};}
        if(method==='previewFolderUpload'){if(scenario==='mixed'&&args.mediaTypes.length===1&&args.mediaTypes[0]==='document')return {count:1,size:17,revision:'document-snapshot'};previews++;return {count:media.length+(scenario==='mixed'?1:0),size:media.length*12+(scenario==='mixed'?17:0),revision:scenario==='changed'&&previews>1?'changed':'folder-revision'};}
      }
      return original(plugin,method,args);
    };
    localStorage.setItem('openbacky.instant-backup.fixture-session',JSON.stringify({destination:{connectorId:null,parentId:'fixture-phone'},mediaTypes:scenario==='mixed'?['image','video','document']:['image','video'],sourceFolders:null,preserveFolders:true,createAlbums:false}));
  },{scenario});
  await page.route('**/api/device-sessions',route=>route.fulfill({json:{deviceSessions:[{id:'fixture-session'}]}}));
  await page.route('**/api/entries?*',route=>route.fulfill({json:{entries:scenario==='recovered'||scenario==='transient'?[{id:'existing-copy',name:'renamed.jpg',size:12,created:1,parent:'nested-waitomo',connector_id:null}]:[],nextCursor:null}}));
  let fingerprints=0;
  await page.route('**/api/entries/existing-copy/fingerprint',route=>scenario==='transient'&&++fingerprints===1?route.abort('failed'):route.fulfill({json:{algorithm:'sha256-8m-v1',chunkSize:8*1024*1024,size:12,digests:['a'.repeat(64)]}}));
  await page.route('**/api/entries/existing-copy/download',route=>route.fulfill({status:scenario==='offline'?503:200,headers:{'Content-Length':'12'},body:''}));
  await open(page,app);await page.getByRole('tab',{name:'On this phone'}).click();
  const instant=page.locator('.phone-layout');
  if(scenario==='receipt'||scenario==='recovered'||scenario==='transient'||scenario==='legacy-server'){
    await expect(instant.getByText('All 1 files uploaded')).toBeVisible();
    if(scenario==='transient')expect(fingerprints).toBe(2);
    await capture(page,'instant-matched-'+scenario);
    await instant.getByRole('button',{name:/^Saved to/}).click();
    await expect(page.getByRole('dialog',{name:'Upload setup'}).getByText('All 1 files uploaded').first()).toBeVisible();
    await capture(page,'instant-wizard-matched-'+scenario);
    await page.getByRole('button',{name:'Close backup setup'}).click();
  }else if(scenario==='mixed')await expect(instant.getByText('1 uploaded · 1 remaining')).toBeVisible();
  else if(scenario==='offline')await expect(instant.getByText('Uploaded count unavailable')).toBeVisible();
  else await expect(instant.getByText(scenario==='new'?'0 uploaded · 125 remaining':'0 uploaded · 1 remaining')).toBeVisible();
  await instant.getByRole('button',{name:'Upload DCIM/Camera',exact:true}).click();
  await page.getByRole('dialog',{name:'Confirm folder upload'}).getByRole('button',{name:'Upload folder',exact:true}).click();
  if(scenario==='submitting'){
    const dialog=page.getByRole('dialog',{name:'Confirm folder upload'});
    await expect(dialog.getByText('Queuing this batch…')).toBeVisible();
    await expect(dialog.getByRole('button',{name:'Cancel',exact:true})).toBeDisabled();
    await page.evaluate(()=>(window as any).backupFixture.finishSubmission());
    await expect(dialog).not.toBeVisible();
  }else if(scenario==='cancel'){
    const dialog=page.getByRole('dialog',{name:'Confirm folder upload'});
    await expect(dialog.getByText('Reading phone files…')).toBeVisible();
    await expect(dialog.getByRole('button',{name:'Cancel',exact:true})).toBeEnabled();
    await capture(page,'manual-folder-cancellable-progress');
    await dialog.getByRole('button',{name:'Cancel',exact:true}).click();
    await expect(dialog).not.toBeVisible();
    expect(await page.evaluate(()=>(window as any).backupFixture.calls.filter((call:any)=>call.method==='uploadDeviceMedia'))).toEqual([]);
  }else if(scenario==='new'){
    await expect(page.getByRole('status')).toContainText('125 files queued');
    const uploads=await page.evaluate(()=>(window as any).backupFixture.calls.filter((call:any)=>call.method==='uploadDeviceMedia'));
    expect(uploads.map((call:any)=>call.args.items.length)).toEqual([100,25]);expect(uploads[0].args).toMatchObject({deviceSessionId:'fixture-session',preserveFolders:true,destination:{connectorId:null,parentId:'fixture-phone'}});
  }else if(scenario==='mixed'){
    await expect(page.getByRole('status')).toContainText('1 files queued');
    const uploads=await page.evaluate(()=>(window as any).backupFixture.calls.filter((call:any)=>call.method==='uploadFolder'||call.method==='uploadDeviceMedia'));
    expect(uploads).toHaveLength(1);expect(uploads[0]).toMatchObject({method:'uploadFolder',args:{mediaTypes:['document'],count:1,size:17,revision:'document-snapshot',deviceSessionId:'fixture-session'}});
  }else{
    if(scenario==='offline')await expect(page.getByRole('alert')).toContainText('Could not confirm an existing backup');
    else if(scenario==='changed')await expect(page.getByRole('alert')).toContainText('This folder changed');
    else await expect(page.getByRole('status')).toContainText('already have confirmed backups');
    expect(await page.evaluate(()=>(window as any).backupFixture.calls.filter((call:any)=>call.method==='uploadFolder'||call.method==='uploadDeviceMedia'))).toEqual([]);
  }
});

test('matching receipts do not cancel their own folder count check',async({page,app})=>{
  await nativeFixture(page,{configured:true,deviceSessionId:'fixture-session'});
  await page.addInitScript(()=>{
    const w=window as any,original=w.Capacitor.nativePromise;
    const receipt={jobId:'matched',state:'COMPLETE',entryId:'existing-copy',destination:{connectorId:null,parentId:'fixture-phone'}};
    const media=Array.from({length:3},(_,i)=>({id:'external_primary:'+i,revision:'current',name:'fixture-'+i+'.jpg',kind:'image',size:12,addedAt:1,modifiedAt:1,folderId:'external_primary:DCIM/Camera',folderPath:'DCIM/Camera',backups:[] as any[]}));
    w.backupFixture.catalogPasses=0;w.backupFixture.comparisons=0;
    w.Capacitor.nativePromise=async(plugin:string,method:string,args:any)=>{
      if(plugin==='NativeSync'){
        if(method==='getCapabilities')return {...await original(plugin,method,args),deviceLibrary:true};
        if(method==='listMediaFolders')return {folders:[{id:media[0].folderId,name:'Camera',path:'DCIM/Camera',images:3,videos:0,uploaded:args?.destination?{images:0,videos:0,documents:0}:undefined}],limitedAccess:false};
        if(method==='listDeviceMedia'){
          if(!args.ids)w.backupFixture.catalogPasses++;
          return {items:structuredClone(args.ids?media.filter(item=>args.ids.includes(item.id)):media),total:media.length,nextCursor:null,limitedAccess:false,deviceSessionId:'fixture-session',origin:location.origin};
        }
        if(method==='verifyDeviceCopy'){
          w.backupFixture.comparisons++;media.find(item=>item.id===args.items[0].id)!.backups=[receipt];
          w.backupFixture.state.counts.complete++;
          // Native receipts emit a status update before remote HEAD verification finishes.
          document.dispatchEvent(new Event('visibilitychange'));
          return {verified:true};
        }
      }
      return original(plugin,method,args);
    };
    localStorage.setItem('openbacky.instant-backup.fixture-session',JSON.stringify({destination:{connectorId:null,parentId:'fixture-phone'},mediaTypes:['image','video'],sourceFolders:null,preserveFolders:true,createAlbums:false}));
  });
  await page.route('**/api/device-sessions',route=>route.fulfill({json:{deviceSessions:[{id:'fixture-session'}]}}));
  await page.route('**/api/entries?*',route=>route.fulfill({json:{entries:[{id:'existing-copy',name:'fixture.jpg',size:12,created:1,parent:'fixture-phone',connector_id:null}],nextCursor:null}}));
  await page.route('**/api/entries/existing-copy/fingerprint',route=>route.fulfill({json:{algorithm:'sha256-8m-v1',chunkSize:8*1024*1024,size:12,digests:['a'.repeat(64)]}}));
  await page.route('**/api/entries/existing-copy/download',async route=>{await new Promise(resolve=>setTimeout(resolve,600));await route.fulfill({status:200,headers:{'Content-Length':'12'},body:''}).catch(()=>{});});
  await open(page,app);await page.goto(app+'/device-backup?tab=phone&task=upload');
  const instant=page.locator('.phone-layout');
  await expect(instant.getByText('All 3 files uploaded')).toBeVisible({timeout:15000});
  const result=await page.evaluate(()=>{const f=(window as any).backupFixture;return {passes:f.catalogPasses,comparisons:f.comparisons};});
  expect(result.comparisons).toBe(3);expect(result.passes).toBeLessThanOrEqual(2);
});

test('changing device session discards an in-flight folder count immediately',async({page,app})=>{
  await nativeFixture(page,{configured:true,deviceSessionId:'fixture-session'});
  await page.addInitScript(()=>{
    const w=window as any,original=w.Capacitor.nativePromise;w.backupFixture.oldCounts=[];
    const profile={destination:{connectorId:null,parentId:'fixture-phone'},mediaTypes:['image','video'],sourceFolders:null,preserveFolders:true,createAlbums:false};
    for(const owner of ['fixture-session','replacement-session'])localStorage.setItem('openbacky.instant-backup.'+owner,JSON.stringify(profile));
    w.Capacitor.nativePromise=async(plugin:string,method:string,args:any)=>{
      const result=await original(plugin,method,args);
      if(method!=='listMediaFolders'||!args?.destination)return result;
      if(args.deviceSessionId==='fixture-session')return new Promise(resolve=>w.backupFixture.oldCounts.push(()=>resolve(result)));
      return {...result,folders:result.folders.map((folder:any)=>({...folder,uploaded:{images:12,videos:0,documents:0}}))};
    };
  });
  await open(page,app);await page.goto(app+'/device-backup?tab=phone&task=upload');
  const instant=page.locator('.phone-layout');
  await expect.poll(()=>page.evaluate(()=>(window as any).backupFixture.oldCounts.length)).toBeGreaterThan(0);
  await page.evaluate(()=>{const f=(window as any).backupFixture;f.state.deviceSessionId='replacement-session';document.dispatchEvent(new Event('visibilitychange'));});
  const first=instant.locator('.folder-upload-status').first();await expect(first).toHaveText('12 uploaded · 116 remaining');
  await page.evaluate(()=>(window as any).backupFixture.oldCounts.forEach((release:()=>void)=>release()));
  await expect(first).toHaveText('12 uploaded · 116 remaining');
});


test('background matching shows cached folder totals without foreground per-file checks',async({page,app})=>{
  await page.setViewportSize({width:390,height:844});await nativeFixture(page,{configured:true,deviceSessionId:'fixture-session',background:true});
  await page.addInitScript(()=>{const w=window as any;w.backupFixture.state.origin=location.origin;w.backupFixture.state.matching={state:'running',accountId:null,deviceSessionId:'fixture-session',origin:location.origin,total:164,checked:50,matched:20,reused:30,updatedAt:1};});
  await open(page,app);await expect(page.locator('.matching-progress')).toContainText('50 of 164');await capture(page,'after-background-progress-mobile');
  await page.getByRole('button',{name:'Edit backup',exact:true}).click();
  const dialog=page.getByRole('dialog');await expect(dialog.locator('.local-folder').first()).toContainText('84 uploaded');
  await expect(dialog.locator('.selection-summary')).toContainText('84 uploaded');
  await capture(page,'background-matching-progress');
  expect(await page.evaluate(()=>(window as any).backupFixture.calls.filter((c:any)=>['listDeviceMedia','verifyDeviceCopy'].includes(c.method)))).toEqual([]);
  await page.evaluate(()=>{const f=(window as any).backupFixture;Object.assign(f.state.matching,{state:'complete',checked:164,matched:84,reused:164,completedAt:2,updatedAt:2});});
  await expect(page.locator('.matching-progress')).toHaveCount(0);await expect(dialog.locator('.local-folder').first()).toContainText('84 uploaded');
});

test('background matching leaves unknown counts pending until native results arrive',async({page,app})=>{
  await nativeFixture(page,{configured:true,deviceSessionId:'fixture-session',background:true});
  await page.addInitScript(()=>{const w=window as any;w.backupFixture.omitCounts=true;w.backupFixture.state.origin=location.origin;w.backupFixture.state.matching={state:'queued',deviceSessionId:'fixture-session',origin:location.origin,total:0,checked:0,matched:0,reused:0,updatedAt:1};});
  await open(page,app);await page.getByRole('button',{name:'Edit backup',exact:true}).click();
  const row=page.getByRole('dialog').locator('.local-folder').first();await expect(row).toContainText('Checking uploaded files');await expect(row).not.toContainText('0 uploaded');
  await page.evaluate(()=>{const f=(window as any).backupFixture;f.omitCounts=false;Object.assign(f.state.matching,{state:'complete',updatedAt:2,completedAt:2});});
  await expect(row).toContainText('84 uploaded');
});

test('Upload setup shows live file check progress inside the folder step',async({page,app})=>{
  await page.setViewportSize({width:390,height:844});
  await nativeFixture(page,{configured:true,deviceSessionId:'fixture-session',background:true});
  await page.addInitScript(()=>{
    const f=(window as any).backupFixture;
    f.omitCounts=true;f.state.origin=location.origin;
    f.state.matching={state:'queued',deviceSessionId:'fixture-session',origin:location.origin,total:0,checked:0,updatedAt:1};
  });
  await open(page,app);
  await page.goto(app+'/device-backup?tab=phone&task=upload');
  await page.getByRole('button',{name:'Set up uploads',exact:true}).click();
  const dialog=page.getByRole('dialog',{name:'Upload setup'});
  await expect(dialog.getByRole('heading',{name:'What to back up'})).toBeVisible();
  await capture(page,'upload-setup-check-progress');
  const progress=dialog.getByRole('status');
  await expect(progress).toContainText('Checking uploaded files');
  await expect(dialog.getByRole('progressbar')).toHaveCount(0);
  async function update(state:string,checked:number,total:number){
    await page.evaluate(({state,checked,total})=>{
      const f=(window as any).backupFixture;
      f.omitCounts=state!=='complete';
      Object.assign(f.state.matching,{state,checked,total,updatedAt:f.state.matching.updatedAt+1});
      document.dispatchEvent(new Event('visibilitychange'));
    },{state,checked,total});
  }
  await update('running',50,164);
  await expect(progress).toContainText('50 of 164 files checked');
  await expect(dialog.getByRole('progressbar')).toHaveAttribute('value','50');
  await expect(dialog.getByRole('progressbar')).toBeInViewport();
  await capture(page,'upload-setup-check-progress-counted');
  await update('waiting',70,164);
  await expect(progress).toContainText('Waiting to continue');
  await expect(progress).toContainText('70 of 164 files checked');
  await expect(dialog.getByRole('button',{name:'Next'})).toBeEnabled();
  await update('complete',164,164);
  await expect(dialog.getByRole('progressbar')).toHaveCount(0);
  await expect(dialog.locator('.selection-summary')).toContainText('84 uploaded');
});

test('device backup uses the whole persisted batch instead of the current file',async({page,app})=>{
 await page.setViewportSize({width:390,height:844});await nativeFixture(page,{configured:true});
 await page.addInitScript(()=>{const f=(window as any).backupFixture;f.state.uploadProgress={batchId:'persistent',counts:{queued:1,active:1,complete:1,waiting:0,blocked:0,failed:0},totalFiles:3,confirmedBytes:1000,totalBytes:3000,groups:[]};});
 await open(page,app);
 const bar=page.getByRole('progressbar',{name:'Overall upload progress'});
 await expect(bar).toHaveAttribute('value','33');await expect(page.getByRole('heading',{name:/^1 of 3 /})).toBeVisible();await expect(page.locator('.tracking-steps .step-current')).toContainText('1 of 3');
 await page.evaluate(()=>{const f=(window as any).backupFixture,p=f.state.uploadProgress;p.counts.complete=2;p.counts.queued=0;p.confirmedBytes=2000;window.dispatchEvent(new Event('focus'));});
 await expect(bar).toHaveAttribute('value','66');await expect(page.getByRole('heading',{name:/^2 of 3 /})).toBeVisible();await expect(page.locator('.tracking-steps .step-done')).toHaveCount(1);
 await expect(page.getByText(/of tracked files uploaded/)).toHaveCount(0);await capture(page,'overall-device-backup');
});

for(const includeExisting of [false,true])test(`setup schedules one scan path with existing items ${includeExisting}`,async({page,app})=>{
  await nativeFixture(page);await open(page,app);
  await page.getByRole('button',{name:'Set up automatic backup',exact:true}).click();
  if(includeExisting)await page.getByRole('switch',{name:/Back up existing and new items/}).check();
  for(let step=0;step<3;step++)await page.getByRole('dialog').getByRole('button',{name:'Next',exact:true}).click();
  await page.getByRole('dialog').getByRole('button',{name:'Enable backup',exact:true}).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  const calls=await page.evaluate(()=>(window as any).backupFixture.calls);
  expect(calls.filter((call:any)=>call.method==='updateSettings')).toHaveLength(1);
  expect(calls.find((call:any)=>call.method==='updateSettings').args.scanAfterSave).toBe(!includeExisting);
  expect(calls.filter((call:any)=>call.method==='enqueueExisting')).toHaveLength(includeExisting?1:0);
});

test('a phone connected to another account says so and reconnects instead of showing unavailable counts',async({page,app})=>{
  await page.setViewportSize({width:390,height:844});await nativeFixture(page,{configured:true,deviceSessionId:'fixture-session',background:true,otherAccount:true});
  await page.addInitScript(()=>{const w=window as any;w.backupFixture.omitCounts=true;w.backupFixture.state.origin=location.origin;w.backupFixture.state.matching={state:'complete',accountId:'another-account',deviceSessionId:'fixture-session',origin:location.origin,total:164,checked:164,matched:2,reused:164,updatedAt:1,completedAt:1};});
  await open(page,app);
  await expect(page.getByRole('alert').filter({hasText:'This phone is connected to a different account.'})).toBeVisible();
  await page.getByRole('button',{name:'Edit backup',exact:true}).click();
  const dialog=page.getByRole('dialog');
  await expect(dialog.locator('.local-folder').first()).toContainText('Connected to a different account');
  await expect(dialog.locator('.local-folder').first()).not.toContainText('Uploaded count unavailable');
  await expect(dialog.getByRole('status').filter({hasText:'Finishing setup reconnects it.'})).toBeVisible();
  await capture(page,'other-account-setup-mobile');
  await dialog.getByRole('button',{name:'Close backup setup'}).click();
  await page.getByRole('button',{name:'Reconnect',exact:true}).click();
  await expect.poll(()=>page.evaluate(()=>(window as any).backupFixture.calls.filter((c:any)=>c.method==='completeEnrollment').length)).toBe(1);
  // Native enrollment starts a new matching scope, so the old account's check no longer describes this phone.
  await page.evaluate(()=>{const f=(window as any).backupFixture;f.state.matching={...f.state.matching,accountId:null,state:'queued',updatedAt:3};});
  await expect(page.getByText('This phone is connected to a different account.')).toHaveCount(0);
});

test('the uploaded-file check stands out and estimates the time left from recent progress',async({page,app})=>{
  await page.setViewportSize({width:390,height:844});await page.clock.install({time:new Date('2026-11-17T12:00:00Z')});
  await nativeFixture(page,{configured:true,deviceSessionId:'fixture-session',background:true});
  await page.addInitScript(()=>{const w=window as any;w.backupFixture.state.origin=location.origin;w.backupFixture.state.matching={state:'running',accountId:null,deviceSessionId:'fixture-session',origin:location.origin,total:4733,checked:1000,matched:0,reused:0,updatedAt:1};});
  await open(page,app);
  const card=page.locator('.matching-progress');
  await expect(card).toContainText('Checking uploaded files');await expect(card).toContainText('1,000 of 4,733 checked');await expect(card).not.toContainText('left');
  await expect(card.getByRole('progressbar',{name:'Uploaded file check'})).toBeVisible();
  // 300 files over 15 seconds leaves 3,433 files at 20 per second: about 3 minutes.
  await page.clock.runFor(15_000);
  await page.evaluate(()=>{Object.assign((window as any).backupFixture.state.matching,{checked:1300,updatedAt:2});document.dispatchEvent(new Event('visibilitychange'));});
  await page.clock.runFor(1_000);
  await expect(card).toContainText('1,300 of 4,733 checked · about 3 min left');
  await capture(page,'matching-progress-eta-mobile');
  await page.evaluate(()=>{Object.assign((window as any).backupFixture.state.matching,{state:'waiting',updatedAt:3});document.dispatchEvent(new Event('visibilitychange'));});
  await page.clock.runFor(1_000);
  await expect(card).toContainText('Waiting to continue checking uploaded files');await expect(card).not.toContainText('left');
});

