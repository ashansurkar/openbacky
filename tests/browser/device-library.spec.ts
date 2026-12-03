import {test as base,expect,request as createRequest,type Page} from '@playwright/test';
import {spawn,type ChildProcess} from 'node:child_process';
import {mkdtempSync,rmSync,mkdirSync,readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {DEFAULT_SYNC_SETTINGS,EMPTY_COUNTS} from '../../src/lib/native-sync-contract';
const evidence=process.env.BACKUP_EVIDENCE_DIR||'factory/evidence/this-device-library-1009a';
const test=base.extend<{app:string}>({app:async({},use)=>{
  const data=mkdtempSync(join(tmpdir(),'openbacky-device-library-'));let child:ChildProcess|undefined;
  try{
    child=spawn('bun',['server/index.ts'],{env:{...process.env,DATA_DIR:data,HOST:'127.0.0.1',PORT:'0',PUBLIC_ORIGIN:'',SETUP_TOKEN:'device-library-fixture-long-enough-key'},stdio:['ignore','pipe','pipe']});
    const app=await new Promise<string>((resolve,reject)=>{let logs='';const timer=setTimeout(()=>reject(Error(logs)),10000);child!.stderr!.on('data',data=>logs+=data);child!.stdout!.on('data',data=>{const match=/listening on 127.0.0.1:(\d+)/.exec(String(data));if(match){clearTimeout(timer);resolve('http://127.0.0.1:'+match[1]);}});child!.once('exit',()=>{clearTimeout(timer);reject(Error(logs));});});
    await use(app);
  }finally{if(child&&child.exitCode===null&&child.signalCode===null)await new Promise<void>(resolve=>{child!.once('exit',()=>resolve());child!.kill('SIGTERM');});rmSync(data,{recursive:true,force:true});}
}});
test.use({serviceWorkers:'block'});
async function setup(page:Page,app:string,options:{sdk?:number;devicePhotoOriginal?:boolean;deviceVideoPlayback?:boolean;wrongAccount?:boolean;limited?:boolean;library?:boolean;headDelay?:number;instant?:boolean;thumbnails?:boolean;paginated?:boolean;longLists?:boolean;copyMismatch?:boolean;unavailableCopy?:boolean;differentItems?:string[];editAfterCopy?:boolean;fingerprints?:boolean;statusCache?:boolean;mediaFilters?:boolean;legacySort?:boolean;backupDestination?:{connectorId:string|null;parentId:string|null}}={}){
  await page.addInitScript(({settings,counts,origin,options,thumbnails})=>{
    const w=window as any;w.androidBridge={};
    if(options.instant)localStorage.setItem('openbacky.instant-backup.fixture-session',JSON.stringify({destination:{connectorId:null,parentId:null},mediaTypes:['image','video'],sourceFolders:null,preserveFolders:true,createAlbums:false}));
    const backup={jobId:'backup-1',state:'COMPLETE',entryId:'remote-1',destination:{connectorId:null,parentId:null}};
    const item=(id:string,name:string,backups:any[])=>({id,revision:id+'-revision-1',name,kind:'image',size:100,addedAt:1000,modifiedAt:1000,folderId:'external:DCIM/Camera',folderPath:'DCIM/Camera',backups});
    w.deviceFixture={items:[item('external:1','Camera photo.jpg',[backup]),item('external:2','New photo.jpg',[]),item('external:3','Edited photo.jpg',[])],calls:[],cancelTrash:false,copyMismatch:!!options.copyMismatch,status:{enrolled:true,origin,deviceSessionId:'fixture-session',settings:{...settings,preserveFolders:true,...(options.backupDestination?{destination:options.backupDestination}:{})},permission:{images:'full',videos:'full',notifications:'granted',limitedAccess:false},counts,lastRunAt:null,lastErrorCode:null,stopped:false}};
    if(options.mediaFilters){
      const [camera,newPhoto]=w.deviceFixture.items;
      newPhoto.size=20;
      w.deviceFixture.items=[camera,newPhoto,
        {...item('external:4','Uploaded photo.jpg',[backup]),folderId:'uploaded',folderPath:'Pictures/Uploaded'},
        {...item('external:5','Large clip.mp4',[]),size:8000,kind:'video',folderId:'clips',folderPath:'Movies/Clips'},
        {...item('external:6','Unchecked photo.jpg',[]),size:40,folderId:'unchecked',folderPath:'Pictures/Unchecked'}];
      w.deviceFixture.uploadedHint=true;
    }
    if(options.longLists)w.deviceFixture.items=Array.from({length:60},(_,i)=>item('external:'+i,'Phone photo '+i+'.jpg',[]));
    const cacheFor=(item:any,accountId:string|undefined,saved:any)=>{
      const hint=saved[item.id];
      if(options.statusCache&&hint&&hint.accountId===accountId&&hint.origin===origin&&hint.sessionId===w.deviceFixture.status.deviceSessionId&&hint.revision===item.revision&&hint.stamp===JSON.stringify(item.backups))return hint;
    };
    const methods=['getCapabilities','getStatus','getSettings','listMediaFolders','listDeviceMedia','cacheDeviceMediaStatus','deviceThumbnail','prepareDevicePhoto','prepareDeviceVideo','releaseDeviceVideo','openDeviceMedia','uploadDeviceMedia','trashDeviceMedia','verifyDeviceCopy','signOut','listJobs','getPermissionState'];
    w.Capacitor={PluginHeaders:[{name:'NativeSync',methods:methods.map(name=>({name,rtype:'promise'}))},{name:'App',methods:[{name:'getLaunchUrl',rtype:'promise'},{name:'addListener',rtype:'callback'},{name:'removeListener',rtype:'promise'}]},{name:'SystemBars',methods:[{name:'setStyle',rtype:'promise'}]}],nativeCallback:(plugin:string,method:string,args:any,callback:()=>void)=>{if(plugin==='App'&&method==='addListener'&&args.eventName==='backButton')w.deviceFixture.pressBack=callback;return Promise.resolve('fixture-listener');},nativePromise:async(plugin:string,method:string,args:any)=>{
      const fixture=w.deviceFixture;fixture.calls.push({plugin,method,args});if(plugin!=='NativeSync')return {};
      if(method==='getCapabilities')return {nativeSync:true,pluginVersion:1,platform:'android',androidSdk:options.sdk??36,pickedUpload:true,folderBackup:true,instantFolderBackup:true,documentBackup:true,deviceLibrary:options.library!==false,devicePhotoOriginal:!!options.devicePhotoOriginal,deviceVideoPlayback:!!options.deviceVideoPlayback,...(options.legacySort?{}:{deviceMediaSort:true}),deviceStatusCache:!!options.statusCache,deviceTrash:(options.sdk??36)>=30,nativePush:{available:false},downloadTracking:true};
      if(method==='getStatus')return JSON.parse(JSON.stringify(fixture.status));
      if(method==='getSettings')return fixture.status.settings;
      if(method==='listMediaFolders'&&options.mediaFilters){
        const folders=[
          {id:'external:DCIM/Camera',name:'Camera',path:'DCIM/Camera',images:2,videos:0},
          {id:'uploaded',name:'Uploaded',path:'Pictures/Uploaded',images:fixture.items.filter((item:any)=>item.folderId==='uploaded').length,videos:0},
          {id:'clips',name:'Clips',path:'Movies/Clips',images:0,videos:1},
          {id:'unchecked',name:'Unchecked',path:'Pictures/Unchecked',images:1,videos:0},
          {id:'documents',name:'Documents',path:'Documents',images:0,videos:0,documents:1}
        ];
        if(args?.cacheAccountId){
          const saved=JSON.parse(localStorage.getItem('fixture.status-cache')||'{}');
          for(const folder of folders){
            const uploaded=fixture.items.filter((item:any)=>item.folderId===folder.id&&cacheFor(item,args.cacheAccountId,saved)?.state==='backed-up');
            Object.assign(folder,{uploaded:{
              images:folder.id==='uploaded'&&fixture.uploadedHint?1:uploaded.filter((item:any)=>item.kind==='image').length,
              videos:uploaded.filter((item:any)=>item.kind==='video').length,documents:0
            }});
          }
        }
        return {folders,limitedAccess:false};
      }
      if(method==='listMediaFolders'&&options.longLists)return {folders:Array.from({length:30},(_,i)=>({id:'folder'+i,name:'Folder '+i,path:'Pictures/Folder '+i,images:2,videos:0})),limitedAccess:false};
      if(method==='listMediaFolders')return {folders:[{id:'external:DCIM/Camera',name:'Camera',path:'DCIM/Camera',images:3,videos:0}],limitedAccess:!!options.limited};
      if(method==='cacheDeviceMediaStatus'){
        const saved=JSON.parse(localStorage.getItem('fixture.status-cache')||'{}');
        for(const hint of args.items){const current=fixture.items.find((item:any)=>item.id===hint.id);saved[hint.id]={...hint,accountId:args.accountId,origin:args.origin,sessionId:args.deviceSessionId,stamp:JSON.stringify(current.backups),checkedAt:Date.now()};}
        localStorage.setItem('fixture.status-cache',JSON.stringify(saved));return {status:'accepted',accepted:args.items.length};
      }
      if(method==='listDeviceMedia'){
        const saved=JSON.parse(localStorage.getItem('fixture.status-cache')||'{}');
        for(const item of fixture.items){delete item.cachedStatus;const hint=cacheFor(item,args?.cacheAccountId,saved);if(hint)item.cachedStatus={state:hint.state,entryId:hint.entryId,checkedAt:hint.checkedAt};}
        const items=fixture.items.filter((item:any)=>(!args?.ids||args.ids.includes(item.id))&&(!args?.folder||item.folderId===args.folder)&&(!args?.search||item.name.toLowerCase().includes(args.search.toLowerCase())));
        if(!args?.ids&&args?.sort==='largest')items.sort((a:any,b:any)=>b.size-a.size);
        if(!args?.ids&&args?.sort==='smallest')items.sort((a:any,b:any)=>a.size-b.size);
        const offset=(options.paginated||options.longLists)&&!args?.ids?Number(args?.cursor||0):0,limit=options.longLists&&!args?.ids?50:options.paginated&&!args?.ids?2:items.length;
        return JSON.parse(JSON.stringify({items:items.slice(offset,offset+limit),total:items.length,nextCursor:offset+limit<items.length?String(offset+limit):null,limitedAccess:!!options.limited,origin,deviceSessionId:fixture.status.deviceSessionId}));
      }
      if(method==='prepareDevicePhoto'||method==='prepareDeviceVideo')return {ticket:crypto.randomUUID()};
      if(method==='deviceThumbnail')return {data:thumbnails[args.items[0].id.endsWith(':1')?0:1]||null};
      if(method==='verifyDeviceCopy'){if(fixture.copyMismatch||options.differentItems?.includes(args.items[0].id))return {verified:false};fixture.items.find((item:any)=>item.id===args.items[0].id).backups=[{jobId:'verified-copy',state:'COMPLETE',entryId:args.entryId,destination:args.destination}];if(options.editAfterCopy)fixture.items.find((item:any)=>item.id===args.items[0].id).revision+='-edited';return {verified:true};}
      if(method==='uploadDeviceMedia'){if(!args.deviceSessionId||args.deviceSessionId!==fixture.status.deviceSessionId)throw Error('Device connection changed. Refresh before uploading.');for(const chosen of args.items){const item=fixture.items.find((item:any)=>item.id===chosen.id);item.backups=[{jobId:'upload-'+item.id,state:'QUEUED',entryId:null,destination:args.destination}];}return {jobs:args.items.map((item:any)=>({id:'upload-'+item.id,state:'QUEUED'})),skipped:0};}
      if(method==='signOut'){fixture.status.enrolled=false;fixture.status.deviceSessionId=null;return {status:'accepted',accepted:1};}
      if(method==='trashDeviceMedia'){if(fixture.cancelTrash)return {status:'ignored',accepted:0};fixture.items=fixture.items.filter((item:any)=>!args.items.some((chosen:any)=>chosen.id===item.id));return {status:'accepted',accepted:args.items.length};}
      if(method==='listJobs')return {jobs:[],nextCursor:null};
      return {status:'accepted',accepted:1};
    }};
  },{settings:DEFAULT_SYNC_SETTINGS,counts:EMPTY_COUNTS,origin:app,options,thumbnails:options.thumbnails?['family-beach','family-moment'].map(name=>'data:image/jpeg;base64,'+readFileSync('marketing-site/assets/'+name+'.jpg').toString('base64')):[]});
  await page.request.post(app+'/api/auth/setup',{headers:{'X-Openbacky':'1'},data:{email:'device-library@example.test',password:'synthetic-device-test-password',setupToken:'device-library-fixture-long-enough-key'}});
  await page.route('**/api/device-sessions',route=>route.fulfill({json:{deviceSessions:options.wrongAccount?[]:[{id:'fixture-session'}],nativePush:{available:false}}}));
  await page.route('**/api/entries/*/fingerprint',route=>options.fingerprints?route.fulfill({json:{algorithm:'sha256-8m-v1',chunkSize:8*1024*1024,size:100,digests:[createHash('sha256').update('x'.repeat(100)).digest('hex')]}}):route.fulfill({status:404}));
  await page.route('**/api/entries/*/download',async route=>{if(options.unavailableCopy&&route.request().url().includes('/existing/')){await route.fulfill({status:503});return;}if(options.headDelay&&route.request().method()==='HEAD')await new Promise(resolve=>setTimeout(resolve,options.headDelay));await route.fulfill({status:200,headers:{'Content-Length':'100','Content-Type':'image/jpeg'},body:route.request().method()==='HEAD'?'':'x'.repeat(100)}).catch(()=>{});});
  await page.route('**/api/device-sync/destinations*',route=>route.fulfill({json:{destinations:[{id:'managed',name:'OpenBacky storage',kind:'managed',connectorId:null,writable:true}],folders:[],nextCursor:null}}));
  await page.goto(app+'/device-backup?tab=phone');
  await page.getByRole('button',{name:'Browse everything on this phone',exact:true}).click();
  await expect(page.getByRole('region',{name:'On this phone files'})).toBeVisible();
}
async function capture(page:Page,name:string){mkdirSync(evidence,{recursive:true});await page.screenshot({animations:'disabled',path:join(evidence,name+'.png')});}
const mobileEvidence='factory/evidence/backup-shared-ui-1020c/after';
async function captureMobile(page:Page,name:string){mkdirSync(mobileEvidence,{recursive:true});await page.screenshot({animations:'disabled',path:join(mobileEvidence,name+'.png')});}
async function openFileAction(page:Page,file:string,action:string){
  const article=page.locator('article').filter({has:page.getByRole('button',{name:'Preview '+file})});
  await expect(article).toBeVisible();
  const inline=article.getByRole('button',{name:action,exact:true});
  if(await inline.count()){await inline.click();return;}
  await article.getByRole('button',{name:'Actions for '+file}).click();
  await page.getByRole('button',{name:action,exact:true}).last().click();
}

// Thumbnail rule: the selection circle hides at rest (touch has no hover), so select from the keyboard.
async function selectFile(page:Page,name:string){const checkbox=page.getByRole('button',{name:'Select '+name,exact:true});await checkbox.focus();await checkbox.press('Enter');await expect(page.getByRole('button',{name:'Deselect '+name,exact:true})).toHaveAttribute('aria-pressed','true');}

test('upload recovers a renamed automatic backup after receipt loss without creating a duplicate',async({page,app})=>{
  await setup(page,app);
  await page.route('**/api/entries?*',route=>route.fulfill({json:{entries:[{id:'old-automatic',name:'c14efb93-355c-4530-98ca-d2cda219fcd2.jpg',size:100,created:1000,parent:null,connector_id:null}],nextCursor:null}}));
  const article=page.locator('article').filter({has:page.getByRole('button',{name:'Preview New photo.jpg'})});
  await expect(article.getByRole('img',{name:'Uploaded',exact:true})).toHaveCount(0);
  mkdirSync('factory/evidence/device-backup-status-1015a',{recursive:true});
  await page.screenshot({path:'factory/evidence/device-backup-status-1015a/before-recovery.png'});
  await selectFile(page,'New photo.jpg');
  await page.getByRole('button',{name:'Upload',exact:true}).first().click();
  await page.getByRole('dialog').getByRole('button',{name:'Upload selected files',exact:true}).click();
  await expect(page.getByText('These files already have confirmed backups.')).toBeVisible();
  await expect(article.getByRole('img',{name:'Uploaded',exact:true})).toBeVisible();
  const calls=await page.evaluate(()=>(window as any).deviceFixture.calls);
  expect(calls.filter((call:any)=>call.method==='uploadDeviceMedia')).toHaveLength(0);
  expect(calls.find((call:any)=>call.method==='verifyDeviceCopy').args.entryId).toBe('old-automatic');
  await page.screenshot({path:'factory/evidence/device-backup-status-1015a/after-recovery.png'});
});

test('same-size files with different contents still upload and unavailable comparison blocks duplicates',async({page,app})=>{
  await setup(page,app);await page.evaluate(()=>(window as any).deviceFixture.copyMismatch=true);
  await page.route('**/api/entries?*',route=>route.fulfill({json:{entries:[{id:'different',name:'uuid.jpg',size:100,created:1000,parent:null,connector_id:null}],nextCursor:null}}));
  await selectFile(page,'New photo.jpg');await page.getByRole('button',{name:'Upload',exact:true}).first().click();
  await page.route('**/api/entries/different/download',route=>route.fulfill({status:503}));
  await page.getByRole('dialog').getByRole('button',{name:'Upload selected files',exact:true}).click();
  await expect(page.getByRole('dialog').getByRole('alert')).toBeVisible();
  expect(await page.evaluate(()=>(window as any).deviceFixture.calls.some((call:any)=>call.method==='uploadDeviceMedia'))).toBe(false);
  await page.unroute('**/api/entries/different/download');
  await page.getByRole('dialog').getByRole('button',{name:'Upload selected files',exact:true}).click();
  await expect(page.getByText('1 files queued.',{exact:false})).toBeVisible();
  expect(await page.evaluate(()=>(window as any).deviceFixture.calls.some((call:any)=>call.method==='verifyDeviceCopy'))).toBe(true);
});

test('local browsing belongs to Device backup and Library only lists stored locations',async({page,app})=>{
 await setup(page,app);await expect(page.getByRole('tab',{name:'On this phone'})).toHaveAttribute('aria-selected','true');await expect(page.getByRole('button',{name:'Free up phone space'})).toHaveCount(0);
 await page.getByRole('tab',{name:'Auto Backup',exact:true}).click();await expect(page.getByRole('button',{name:'Free up phone space'})).toBeVisible();await expect(page.getByRole('region',{name:'On this phone files'})).toHaveCount(0);
 await page.getByRole('tab',{name:'On this phone'}).click();await page.getByRole('button',{name:'Browse everything on this phone',exact:true}).click();await expect(page.getByRole('region',{name:'On this phone files'})).toBeVisible();
 await page.goto(app+'/library');await page.getByRole('button',{name:'Choose storage location'}).click();await expect(page.getByRole('button',{name:'This device',exact:true})).toHaveCount(0);
 await page.goto(app+'/library?storage=device');await expect(page).toHaveURL(app+'/device-backup?tab=phone');await page.getByRole('button',{name:'Browse everything on this phone',exact:true}).click();await expect(page.getByRole('region',{name:'On this phone files'})).toBeVisible();
});

test('the phone tab is deep linked and supports keyboard tab navigation',async({page,app})=>{
 await setup(page,app);await page.reload();const phone=page.getByRole('tab',{name:'On this phone'});await expect(phone).toHaveAttribute('aria-selected','true');await phone.focus();await page.keyboard.press('ArrowLeft');await expect(page.getByRole('tab',{name:'Auto Backup',exact:true})).toBeFocused();await page.keyboard.press('End');await expect(phone).toBeFocused();await expect(phone).toHaveAttribute('aria-selected','true');
});

test('browses actual device items, backup badges, preview and filters on mobile',async({page,app})=>{
  await page.setViewportSize({width:390,height:844});await setup(page,app,{limited:true});
  await expect(page.getByRole('button',{name:'Preview Camera photo.jpg'})).toBeVisible();
  await expect(page.getByRole('img',{name:'Uploaded',exact:true})).toHaveCount(1);
  await expect(page.getByRole('img',{name:'Not uploaded',exact:true})).toHaveCount(2);
  await expect(page.getByText('Showing only photos and videos Android allows this app to access.')).toBeVisible();
  await page.locator('.media-card').first().scrollIntoViewIfNeeded();await capture(page,'after-mobile-device-files');await captureMobile(page,'mobile-files');
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  const tile=await page.locator('.media-card').first().boundingBox(),select=await page.getByRole('button',{name:'Select Camera photo.jpg'}).boundingBox();
  expect(tile&&Math.abs(tile.width-tile.height)).toBeLessThan(8);expect(select&&select.width>=44&&select.height>=44).toBe(true);
  await page.locator('article').first().getByRole('button',{name:'Actions for Camera photo.jpg'}).click();
  const sheetAction=await page.getByRole('dialog',{name:'Actions for Camera photo.jpg'}).getByRole('button',{name:'Upload',exact:true}).boundingBox();
  expect(sheetAction&&sheetAction.height>=44).toBe(true);await captureMobile(page,'mobile-file-actions');
  await page.getByRole('button',{name:'Close file actions'}).click();
  await page.setViewportSize({width:320,height:640});
  await page.getByRole('button',{name:'Select',exact:true}).click();await page.getByRole('button',{name:'Select loaded files'}).click();
  const upload=await page.getByRole('button',{name:'Upload',exact:true}).boundingBox();
  expect(upload&&upload.height>=44).toBe(true);expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  const selectionBar=await page.locator('.device-selection').boundingBox(),navigation=await page.locator('.shell-bar-dock').boundingBox();
  expect(selectionBar&&navigation&&selectionBar.y+selectionBar.height<=navigation.y+1).toBe(true);
  await captureMobile(page,'mobile-selection-320');
  await page.getByRole('button',{name:'Clear device selection'}).click();
  await page.setViewportSize({width:390,height:844});
  await page.getByRole('radio',{name:'Uploaded',exact:true}).click();await expect(page.getByRole('button',{name:'Preview New photo.jpg'})).toHaveCount(0);
  await page.getByRole('button',{name:'Preview Camera photo.jpg'}).click();expect((await page.evaluate(()=>(window as any).deviceFixture.calls)).some((call:any)=>call.method==='openDeviceMedia')).toBe(true);
  await page.getByRole('radio',{name:'All',exact:true}).click();await page.getByLabel('Search device files').fill('New');await page.getByLabel('Search device files').press('Enter');await expect(page.getByRole('button',{name:'Preview New photo.jpg'})).toBeVisible();await expect(page.getByRole('button',{name:'Preview Camera photo.jpg'})).toHaveCount(0);
});

test('On this phone opens the shared photo viewer and pages through its active status filter',async({page,app})=>{
  await page.setViewportSize({width:390,height:844});
  const sample=readFileSync('marketing-site/assets/family-beach.jpg');
  await page.route('https://device-photos.openbacky.invalid/*',route=>route.fulfill({contentType:'image/jpeg',body:sample}));
  await setup(page,app,{devicePhotoOriginal:true,paginated:true,thumbnails:true});
  await page.getByRole('radio',{name:'Not uploaded',exact:true}).click();
  await page.getByRole('button',{name:'Preview New photo.jpg'}).click();
  const viewer=page.locator('.media-viewer');
  await expect(viewer.getByRole('group',{name:'Original photo'})).toBeVisible();
  await expect(viewer.getByRole('button',{name:'Original',exact:true})).toHaveCount(0);
  await viewer.getByRole('button',{name:'Next item'}).click();await expect(viewer.locator('#media-title')).toHaveText('Edited photo.jpg');
  await expect(viewer.getByRole('button',{name:'Next item'})).toHaveCount(0);
  await viewer.getByRole('button',{name:'Previous item'}).click();await expect(viewer.locator('#media-title')).toHaveText('New photo.jpg');
  await expect(viewer.getByRole('button',{name:'Previous item'})).toHaveCount(0);
  expect(await page.evaluate(()=>(window as any).deviceFixture.calls.some((call:any)=>call.method==='openDeviceMedia'))).toBe(false);
  await viewer.getByRole('button',{name:'Close preview'}).click();await expect(page.getByRole('region',{name:'On this phone files'})).toBeVisible();
});

for(const supported of [true,false])test('On this phone opens videos '+(supported?'inside the mixed-media viewer':'with the older native player'),async({page,app},info)=>{
  test.skip(info.project.name!=='chromium');
  await page.setViewportSize({width:1280,height:800});
  const clip=readFileSync('android/app/src/androidTest/assets/phone-playback.webm');
  await page.route('https://device-videos.openbacky.invalid/*',route=>route.fulfill({contentType:'video/webm',body:clip}));
  await setup(page,app,{mediaFilters:true,devicePhotoOriginal:true,deviceVideoPlayback:supported});
  await page.getByRole('button',{name:'Preview Large clip.mp4'}).click();
  const viewer=page.locator('.media-viewer');
  if(!supported){
    await expect.poll(()=>page.evaluate(()=>(window as any).deviceFixture.calls.some((c:any)=>c.method==='openDeviceMedia'))).toBe(true);
    await expect(viewer).toHaveCount(0);return;
  }
  await expect.poll(()=>viewer.locator('video').evaluate((v:HTMLVideoElement)=>v.duration)).toBe(6);
  await viewer.getByRole('button',{name:'Next item'}).click();
  await expect(viewer.locator('#media-title')).toHaveText('Unchecked photo.jpg');
  await viewer.getByRole('button',{name:'Previous item'}).click();
  await expect.poll(()=>viewer.locator('video').evaluate((v:HTMLVideoElement)=>v.duration)).toBe(6);
  const calls=await page.evaluate(()=>(window as any).deviceFixture.calls);
  expect(calls.filter((c:any)=>c.method==='releaseDeviceVideo')).toHaveLength(1);
  expect(calls.some((c:any)=>c.method==='openDeviceMedia')).toBe(false);
});

test('file size sorts across pages and combines with the phone folder and status filters',async({page,app},testInfo)=>{
  await setup(page,app,{mediaFilters:true,paginated:true,thumbnails:true});
  const sort=page.getByRole('combobox',{name:'Sort device files'});
  const cards=page.getByRole('button',{name:/^Preview /});
  const order=async(names:string[])=>{
    await expect(cards).toHaveCount(names.length);
    for(const [index,name] of names.entries())await expect(cards.nth(index)).toHaveAttribute('aria-label','Preview '+name);
  };
  await expect(sort).toHaveValue('newest');
  await order(['Camera photo.jpg','New photo.jpg']);
  await sort.selectOption('largest');
  await order(['Large clip.mp4','Camera photo.jpg']);
  await page.getByRole('button',{name:'Load more device files'}).click();
  await order(['Large clip.mp4','Camera photo.jpg','Uploaded photo.jpg','Unchecked photo.jpg']);
  await page.evaluate(()=>{
    const fixture=(window as any).deviceFixture;
    fixture.items[2].backups=[];
    fixture.status.counts.complete=1;
  });
  const rechecked=page.locator('article').filter({has:page.getByRole('button',{name:'Preview Uploaded photo.jpg'})});
  await expect(rechecked.getByRole('img',{name:'Not uploaded',exact:true})).toBeVisible({timeout:10000});
  await order(['Large clip.mp4','Camera photo.jpg','Uploaded photo.jpg','Unchecked photo.jpg']);
  await sort.selectOption('smallest');
  await order(['New photo.jpg','Unchecked photo.jpg']);
  await page.getByRole('radio',{name:'Not uploaded',exact:true}).click();
  await page.getByRole('combobox',{name:'Device folder'}).selectOption('clips');
  await order(['Large clip.mp4']);
  await expect(sort).toHaveValue('smallest');
  await page.setViewportSize({width:testInfo.project.name==='mobile-webkit'?320:1280,height:844});
  const minimum=await page.evaluate(()=>matchMedia('(pointer: coarse)').matches?48:44);
  for(const control of [sort,page.getByRole('combobox',{name:'Device folder'}),page.getByRole('radio',{name:'Not uploaded',exact:true})]){
    expect((await control.boundingBox())?.height).toBeGreaterThanOrEqual(minimum);
  }
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  if(process.env.CAPTURE_BACKUP_EVIDENCE)await capture(page,'sort-and-folder-'+testInfo.project.name);
});

test('Not uploaded hides completed folders and keeps unchecked folders outside the loaded page',async({page,app})=>{
  await setup(page,app,{mediaFilters:true,paginated:true,statusCache:true});
  const folder=page.getByRole('combobox',{name:'Device folder'});
  const status=page.getByRole('radiogroup',{name:'Backup status filter'});
  const options=folder.locator('option');
  await expect(options).toHaveText(['All local folders','DCIM/Camera','Pictures/Uploaded','Movies/Clips','Pictures/Unchecked','Documents']);
  await status.getByRole('radio',{name:'Not uploaded',exact:true}).click();
  await expect(options).toHaveText(['All local folders','DCIM/Camera','Movies/Clips','Pictures/Unchecked']);
  await status.getByRole('radio',{name:'All',exact:true}).click();
  await expect(options).toHaveCount(6);
  await folder.selectOption('uploaded');
  await expect(page.getByRole('button',{name:'Preview Uploaded photo.jpg'})).toBeVisible();
  await expect(page.getByRole('img',{name:'Uploaded',exact:true})).toHaveCount(1);
  // After visiting this folder the fixture can use its freshly checked display cache.
  await page.evaluate(()=>{(window as any).deviceFixture.uploadedHint=false;});
  await status.getByRole('radio',{name:'Not uploaded',exact:true}).click();
  await expect(folder).toHaveValue('');
  await expect(options.filter({hasText:'Pictures/Uploaded'})).toHaveCount(0);
  await expect(page.getByRole('button',{name:'Preview New photo.jpg'})).toBeVisible();
  await status.getByRole('radio',{name:'Uploaded',exact:true}).click();
  await expect(options).toHaveCount(6);

  // The older uploaded file is off-page when the newest one finishes verification.
  await page.evaluate(()=>{
    const fixture=(window as any).deviceFixture;
    fixture.items.splice(1,0,{...fixture.items[2],id:'external:7',revision:'revision-7',name:'Recent uploaded photo.jpg'});
  });
  await status.getByRole('radio',{name:'Not uploaded',exact:true}).click();
  const uploadedFolder=options.filter({hasText:'Pictures/Uploaded'});
  await expect(uploadedFolder).toHaveCount(1);
  await page.getByRole('button',{name:'Refresh device files'}).click();
  await expect(uploadedFolder).toHaveCount(0);
  await status.getByRole('radio',{name:'All',exact:true}).click();
  await expect(page.getByRole('button',{name:'Preview Recent uploaded photo.jpg'})).toBeVisible();
  await expect(page.getByRole('button',{name:'Preview Uploaded photo.jpg'})).toHaveCount(0);
});

test('the phone gallery keeps its default order with an older Android bridge',async({page,app})=>{
  await setup(page,app,{legacySort:true});
  await expect(page.getByRole('button',{name:'Preview Camera photo.jpg'})).toBeVisible();
  await expect(page.getByRole('combobox',{name:'Sort device files'})).toHaveCount(0);
});

test('metadata finds possible copies but only full content verification confirms an uploaded hint',async({page,app})=>{
  let searched=false;
  await page.route('**/api/entries?*',route=>{searched=true;return route.fulfill({json:{entries:[],nextCursor:null}});});
  await page.setViewportSize({width:390,height:844});await setup(page,app,{differentItems:['external:3']});
  await expect.poll(()=>searched).toBe(true);
  await expect(page.getByRole('img',{name:'Checking backup…',exact:true})).toHaveCount(0);
  await page.route('**/api/entries?*',route=>route.fulfill({json:{entries:[{id:'remote-copy',name:'New photo.jpg',size:100,created:1000,parent:null,connector_id:null}],nextCursor:null}}));
  await openFileAction(page,'New photo.jpg','Check for existing copy…');
  await expect(page.getByRole('dialog').getByText('Verification checks the file contents', {exact:false})).toBeVisible();await expect(page.getByRole('img',{name:'Uploaded',exact:true})).toHaveCount(1);await capture(page,'after-mobile-verify-copy');
  await page.getByRole('button',{name:'Verify contents'}).click();await expect(page.getByText('Identical file contents confirmed.',{exact:false})).toBeVisible();await expect(page.getByRole('img',{name:'Uploaded',exact:true})).toHaveCount(2);
  const call=await page.evaluate(()=>(window as any).deviceFixture.calls.find((call:any)=>call.method==='verifyDeviceCopy'));
  expect(call.args.items).toEqual([{id:'external:2',revision:'external:2-revision-1'}]);expect(call.args.digests).toEqual([createHash('sha256').update('x'.repeat(100)).digest('hex')]);
});

test('same metadata with different contents remains unconfirmed',async({page,app})=>{
  await setup(page,app);await page.evaluate(()=>(window as any).deviceFixture.copyMismatch=true);
  await page.route('**/api/entries?*',route=>route.fulfill({json:{entries:[{id:'remote-copy',name:'New photo.jpg',size:100,created:1000,parent:null,connector_id:null}],nextCursor:null}}));
  await openFileAction(page,'New photo.jpg','Check for existing copy…');await page.getByRole('button',{name:'Verify contents'}).click();await expect(page.getByRole('dialog').getByRole('alert')).toContainText('different contents');await expect(page.getByRole('img',{name:'Uploaded',exact:true})).toHaveCount(1);
});

test('manual upload reuses confirmed files and preserves automatic backup configuration',async({page,app})=>{
  await setup(page,app);await page.getByRole('button',{name:'Select',exact:true}).click();await page.getByRole('button',{name:'Select loaded files'}).click();await page.getByRole('button',{name:'Upload',exact:true}).first().click();
  await page.getByRole('radio',{name:'Combine files'}).check();await page.getByLabel('Create matching albums').check();await capture(page,'after-desktop-upload-options');await page.getByRole('button',{name:'Upload selected files'}).click();
  await expect(page.getByText('2 files queued.',{exact:false})).toBeVisible();
  const fixture=await page.evaluate(()=>(window as any).deviceFixture),upload=fixture.calls.find((call:any)=>call.method==='uploadDeviceMedia');expect(upload.args.items.map((item:any)=>item.id)).toEqual(['external:2','external:3']);expect(upload.args).toMatchObject({preserveFolders:false,createAlbums:true,destination:{connectorId:null,parentId:null},deviceSessionId:'fixture-session'});expect(fixture.status.settings.enabled).toBe(false);expect(fixture.calls.some((call:any)=>call.method==='updateSettings')).toBe(false);
});

test('native upload receives the checked session even when it changes during remote verification',async({page,app})=>{
  await setup(page,app);await page.getByRole('button',{name:'Select',exact:true}).click();await page.getByRole('button',{name:'Select loaded files'}).click();await page.getByRole('button',{name:'Upload',exact:true}).first().click();
  await expect(page.getByRole('button',{name:'Upload selected files'})).toBeVisible();
  let started!:()=>void,release!:()=>void;const pending=new Promise<void>(resolve=>started=resolve),gate=new Promise<void>(resolve=>release=resolve);
  await page.route('**/api/entries/remote-1/download',async route=>{started();await gate;await route.fulfill({status:200,headers:{'Content-Length':'100'},body:''});});
  await page.getByRole('button',{name:'Upload selected files'}).click();await pending;
  await page.evaluate(()=>(window as any).deviceFixture.status.deviceSessionId='replacement-session');release();
  await expect(page.getByRole('dialog').getByRole('alert')).toContainText('Device connection changed');
  const fixture=await page.evaluate(()=>(window as any).deviceFixture);expect(fixture.calls.find((call:any)=>call.method==='uploadDeviceMedia').args.deviceSessionId).toBe('fixture-session');expect(fixture.items[1].backups).toEqual([]);
});

test('logout and another account enrollment cannot resume an unmounted upload or cleanup intent',async({page,app})=>{
  await setup(page,app);
  const member=await(await page.request.post(app+'/api/users',{headers:{'X-Openbacky':'1'},data:{email:'second@example.test',username:'second',displayName:'Second',role:'MEMBER'}})).json();
  const second=await createRequest.newContext({baseURL:app,extraHTTPHeaders:{'X-Openbacky':'1'}});
  try{expect((await second.post('/api/auth/login',{data:{email:'second@example.test',password:member.temporaryPassword}})).ok()).toBe(true);expect((await second.post('/api/auth/password',{data:{currentPassword:member.temporaryPassword,newPassword:'second-account-fixture'}})).ok()).toBe(true);}finally{await second.dispose();}
  await page.getByRole('button',{name:'Select',exact:true}).click();await page.getByRole('button',{name:'Select loaded files'}).click();await page.getByRole('button',{name:'Upload and move to trash',exact:true}).click();
  await expect(page.getByRole('dialog').getByRole('button',{name:'Upload and move to trash',exact:true})).toBeVisible();
  let started!:()=>void,release!:()=>void;const pending=new Promise<void>(resolve=>started=resolve),gate=new Promise<void>(resolve=>release=resolve);
  await page.route('**/api/entries/remote-1/download',async route=>{started();await gate;await route.fulfill({status:200,headers:{'Content-Length':'100'},body:''}).catch(()=>{});});
  await page.getByRole('dialog').getByRole('button',{name:'Upload and move to trash',exact:true}).click();await pending;
  await page.evaluate(()=>{history.pushState(null,'','/you');dispatchEvent(new PopStateEvent('popstate'));});
  await page.getByRole('button',{name:'Sign out',exact:true}).first().click();await expect(page.getByRole('heading',{name:'Welcome back',exact:true})).toBeVisible();
  await page.evaluate(()=>{const fixture=(window as any).deviceFixture;fixture.status.enrolled=true;fixture.status.deviceSessionId='second-account-session';});
  await page.getByLabel('Email',{exact:true}).fill('second@example.test');await page.getByLabel('Password',{exact:true}).fill('second-account-fixture');await page.getByRole('button',{name:'Sign in',exact:true}).click();await page.getByRole('link',{name:'Photos',exact:true}).or(page.getByRole('button',{name:'Photos',exact:true})).first().click();await expect(page.getByRole('heading',{name:'Photos',exact:true})).toBeVisible();expect((await(await page.request.get(app+'/api/auth/status')).json()).user.email).toBe('second@example.test');release();
  await page.evaluate(()=>{history.pushState(null,'','/device-backup?tab=phone&task=gallery');dispatchEvent(new PopStateEvent('popstate'));});await expect(page.getByRole('button',{name:'Preview New photo.jpg'})).toBeVisible();
  expect(await page.evaluate(()=>(window as any).deviceFixture.calls.some((call:any)=>call.method==='uploadDeviceMedia'||call.method==='trashDeviceMedia'))).toBe(false);
  expect(await page.evaluate(()=>Object.keys(localStorage).filter(key=>key.startsWith('openbacky.device-cleanup.')))).toEqual([]);
});

test('warns about unconfirmed backup counts and honors Android trash cancellation',async({page,app})=>{
  await page.setViewportSize({width:390,height:844});await setup(page,app);await page.getByRole('button',{name:'Select',exact:true}).click();await page.getByRole('button',{name:'Select loaded files'}).click();await page.getByRole('button',{name:'Move to device trash',exact:true}).click();
  await expect(page.getByRole('dialog').getByText('2 of these 3 files have no confirmed backup.',{exact:false})).toBeVisible();await capture(page,'after-mobile-trash-warning');
  await page.evaluate(()=>(window as any).deviceFixture.cancelTrash=true);await page.getByRole('dialog').getByRole('button',{name:'Move to device trash',exact:true}).click();
  await expect(page.getByText('Device trash cancelled. Files remain on your phone.')).toBeVisible();await expect(page.getByRole('button',{name:'Preview New photo.jpg'})).toBeVisible();
  const calls=await page.evaluate(()=>(window as any).deviceFixture.calls);expect(calls.find((call:any)=>call.method==='trashDeviceMedia').args.items).toHaveLength(3);
});

test('upload and cleanup keeps failed files and only asks to trash confirmed uploads',async({page,app})=>{
  await setup(page,app);await page.getByRole('button',{name:'Select',exact:true}).click();await page.getByRole('button',{name:'Select loaded files'}).click();await page.getByRole('button',{name:'Upload and move to trash',exact:true}).click();await page.getByRole('dialog').getByRole('button',{name:'Upload and move to trash',exact:true}).click();
  await expect(page.getByText('Waiting for confirmed uploads before device cleanup.')).toBeVisible();
  await page.evaluate(()=>{const fixture=(window as any).deviceFixture;fixture.items[1].backups[0].state='COMPLETE';fixture.items[1].backups[0].entryId='remote-2';fixture.items[2].backups[0].state='FAILED_PERMANENT';});
  await expect(page.getByRole('heading',{name:'Move 2 files to device trash?'})).toBeVisible({timeout:12000});
  await expect(page.getByText('1 file could not be confirmed or changed.',{exact:false})).toBeVisible();await page.getByRole('dialog').getByRole('button',{name:'Move to device trash',exact:true}).click();
  await expect(page.getByRole('button',{name:'Preview Edited photo.jpg'})).toBeVisible();await expect(page.getByRole('button',{name:'Preview New photo.jpg'})).toHaveCount(0);
  const calls=await page.evaluate(()=>(window as any).deviceFixture.calls);expect(calls.find((call:any)=>call.method==='trashDeviceMedia').args.items.map((item:any)=>item.id)).toEqual(['external:1','external:2']);
});

test('changed revisions abort trash before native confirmation',async({page,app})=>{
  await setup(page,app);await selectFile(page,'New photo.jpg');await page.evaluate(()=>(window as any).deviceFixture.items[1].revision='edited-revision');await page.getByRole('button',{name:'Move to device trash',exact:true}).click();
  await expect(page.getByRole('alert')).toContainText('A selected file changed');expect(await page.evaluate(()=>(window as any).deviceFixture.calls.some((call:any)=>call.method==='trashDeviceMedia'))).toBe(false);
});

test('older Android disables trash and a wrong account cannot upload or confirm backups',async({page,app})=>{
  await setup(page,app,{sdk:29,wrongAccount:true});await expect(page.getByRole('img',{name:'Uploaded',exact:true})).toHaveCount(0);await page.getByRole('button',{name:'Select',exact:true}).click();await page.getByRole('button',{name:'Select loaded files'}).click();await expect(page.getByRole('button',{name:'Move to device trash',exact:true})).toBeDisabled();await page.getByRole('button',{name:'Upload',exact:true}).first().click();await expect(page.getByRole('alert')).toContainText('different account');expect(await page.evaluate(()=>(window as any).deviceFixture.calls.some((call:any)=>call.method==='uploadDeviceMedia'))).toBe(false);
});

test('old native builds get update guidance',async({page,app})=>{await setup(page,app,{library:false});await expect(page.getByRole('heading',{name:'Update your Android app'})).toBeVisible();});

test('opening a received folder after On this phone restores the shared Library surface',async({page,app})=>{
  await setup(page,app);const share='11111111-1111-4111-8111-111111111111',folder='22222222-2222-4222-8222-222222222222';
  await page.route('**/api/received/'+share+'*',route=>route.fulfill({json:{id:folder,name:'Shared folder',type:'folder',size:0,root:folder,shareId:share,permission:'VIEW',allowDownload:false,expiresAt:null,person:{id:'owner',display_name:'Owner',username:'owner',avatar_version:0,household:true},breadcrumbs:[{id:folder,name:'Shared folder'}],entries:[],nextCursor:null}}));
  await page.evaluate(path=>{history.pushState(null,'',path);dispatchEvent(new PopStateEvent('popstate'));},'/received/'+share);
  // Phones name the access in the shared-folder note; the header chip shows from 721px.
  await expect(page.getByText(/^(View access|Can view)$/).filter({visible:true}).first()).toBeVisible();await expect(page.getByRole('region',{name:'On this phone files'})).toHaveCount(0);await expect(page.getByRole('button',{name:'Back to Shared with me'})).toBeVisible();
  await page.getByRole('navigation',{name:page.viewportSize()!.width<=720?'Main':'Main navigation',exact:true}).getByRole(page.viewportSize()!.width<=720?'button':'link',{name:'Photos',exact:true}).click();await expect(page.getByRole('region',{name:'On this phone files'})).toHaveCount(0);await expect(page).toHaveURL(app+'/library');
  await page.goBack();await expect(page.getByText('View access',{exact:true})).toBeVisible();
  await page.reload();// Phones name the access in the shared-folder note; the header chip shows from 721px.
  await expect(page.getByText(/^(View access|Can view)$/).filter({visible:true}).first()).toBeVisible();await expect(page.getByRole('region',{name:'On this phone files'})).toHaveCount(0);
});

test('rechecks remote availability when confirming direct trash',async({page,app})=>{
  await setup(page,app);await selectFile(page,'Camera photo.jpg');await page.getByRole('button',{name:'Move to device trash',exact:true}).click();await expect(page.getByRole('dialog').getByText('These files have confirmed backups.',{exact:false})).toBeVisible();
  await page.route('**/api/entries/remote-1/download',route=>route.fulfill({status:404}));await page.getByRole('dialog').getByRole('button',{name:'Move to device trash',exact:true}).click();await expect(page.getByRole('dialog').getByText('1 of these 1 files have no confirmed backup.',{exact:false})).toBeVisible();
    await capture(page,'fresh-check-rejects-missing-cached-copy');expect(await page.evaluate(()=>(window as any).deviceFixture.calls.some((call:any)=>call.method==='trashDeviceMedia'))).toBe(false);
});

test('cancelled cleanup keeps uploads running and never requests trash',async({page,app})=>{
  await setup(page,app);await selectFile(page,'New photo.jpg');await page.getByRole('button',{name:'Upload and move to trash',exact:true}).click();await page.getByRole('dialog').getByRole('button',{name:'Upload and move to trash',exact:true}).click();await page.getByRole('button',{name:'Keep files on device'}).click();await expect(page.getByText('Cleanup cancelled. Uploads continue; files stay on your phone.')).toBeVisible();expect(await page.evaluate(()=>(window as any).deviceFixture.calls.some((call:any)=>call.method==='trashDeviceMedia'||call.method==='cancelJobs'))).toBe(false);
});

for(const width of [390,1280])test('shared phone gallery retains selection, details and labelled status icons at '+width,async({page,app})=>{
  await page.setViewportSize({width,height:900});await setup(page,app);const gallery=page.getByRole('region',{name:'On this phone files'});
  const tiles=gallery.locator('.media-card');await tiles.first().scrollIntoViewIfNeeded();const first=(await tiles.nth(0).boundingBox())!,second=(await tiles.nth(1).boundingBox())!;expect(Math.abs(first.y-second.y)).toBeLessThan(1);expect(second.x).toBeGreaterThan(first.x+first.width);expect(Math.abs(first.width-first.height)).toBeLessThan(1);await tiles.first().evaluate(node=>node.scrollIntoView({block:'center'}));await captureMobile(page,'gallery-'+width);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  await gallery.getByRole('button',{name:'Select',exact:true}).click();await gallery.getByRole('button',{name:'Select New photo.jpg',exact:true}).click();await expect(gallery.getByText('1 selected',{exact:true})).toBeVisible();await tiles.first().evaluate(node=>node.scrollIntoView({block:'center'}));await captureMobile(page,'gallery-selection-'+width);
  await gallery.getByRole('button',{name:'Done',exact:true}).click();await openFileAction(page,'Camera photo.jpg','Details');await expect(page.getByRole('dialog',{name:'File details'})).toContainText('Uploaded copy: openBacky storage');await captureMobile(page,'gallery-details-'+width);
});

test('local cards and thumbnails appear while remote backup verification is still pending',async({page,app})=>{
  await setup(page,app,{headDelay:5000});
  await expect.poll(()=>page.evaluate(()=>(window as any).deviceFixture.calls.some((call:any)=>call.method==='listDeviceMedia'))).toBe(true);
  await expect(page.getByRole('button',{name:'Preview New photo.jpg'})).toBeVisible({timeout:1500});
  await expect.poll(()=>page.evaluate(()=>(window as any).deviceFixture.calls.some((call:any)=>call.method==='deviceThumbnail')),{timeout:1500}).toBe(true);
  await expect(page.getByRole('img',{name:'Uploaded',exact:true})).toHaveCount(0);
  await expect(page.getByRole('img',{name:'Checking backup…',exact:true})).toHaveCount(1);
  await expect(page.getByRole('img',{name:'Uploaded',exact:true})).toHaveCount(1,{timeout:8000});
});

test('the card upload button opens review, and existing-copy search does not claim an upload',async({page,app})=>{
  await setup(page,app);const card=page.locator('.media-card').filter({has:page.getByRole('button',{name:'Preview New photo.jpg'})});
  await card.getByRole('button',{name:'Upload New photo.jpg',exact:true}).click();
  await expect(page.getByRole('dialog',{name:'Upload device files'})).toBeVisible();
  expect(await page.evaluate(()=>(window as any).deviceFixture.calls.some((call:any)=>call.method==='uploadDeviceMedia'))).toBe(false);
  await page.getByRole('button',{name:'Cancel',exact:true}).click();
  await openFileAction(page,'New photo.jpg','Check for existing copy…');
  await expect(page.getByRole('dialog',{name:'Find an existing backup'})).toContainText('No possible copies');
});

test('phone folders are listed without a disclosure and browsing one returns focus',async({page,app},testInfo)=>{
  await setup(page,app,{instant:true});await page.getByRole('button',{name:'Back to On this phone',exact:true}).click();
  await expect(page.locator('.phone-layout details')).toHaveCount(0);
  await expect(page.getByRole('region',{name:'Phone folders'}).getByRole('list',{name:'Folders for instant backup'})).toBeVisible();
  await page.getByRole('button',{name:'Browse files',exact:true}).click();
  await expect(page.getByRole('combobox',{name:'Device folder',exact:true})).toHaveValue('external:DCIM/Camera');
  await page.locator('.page-back').click();
  await expect(page).toHaveURL(app+'/device-backup?tab=phone');
  if(process.env.CAPTURE_BACKUP_EVIDENCE)await capture(page,'folder-browse-back-'+testInfo.project.name);
  const browse=page.getByRole('button',{name:'Browse files',exact:true});
  await expect(browse).toBeFocused();
  await page.goForward();
  await expect(page.getByRole('combobox',{name:'Device folder',exact:true})).toHaveValue('external:DCIM/Camera');
  await expect(page.getByRole('button',{name:'Back to On this phone'})).toBeVisible();
  await page.setViewportSize({width:390,height:844});
  await expect(page.locator('aside.sidebar')).toHaveCount(0);
  await page.evaluate(()=>(window as any).deviceFixture.pressBack());
  await expect(browse).toBeFocused();
  await browse.click();
  await page.goBack();
  await expect(browse).toBeFocused();
  await page.getByRole('button',{name:'Browse everything on this phone'}).click();
  await expect(page.getByRole('combobox',{name:'Device folder',exact:true})).toHaveValue('');
});

test('reloading a browsed phone folder restores its filter after sign-in',async({page,app})=>{
  await setup(page,app,{instant:true});
  await page.getByRole('button',{name:'Back to On this phone',exact:true}).click();
  
  await page.getByRole('button',{name:'Browse files',exact:true}).click();
  const folder=page.getByRole('combobox',{name:'Device folder',exact:true});
  await expect(folder).toHaveValue('external:DCIM/Camera');
  await page.reload();
  await expect(folder).toHaveValue('external:DCIM/Camera');
  await page.getByRole('button',{name:'Back to On this phone'}).click();
  await expect(page.getByRole('heading',{name:'Phone folders'})).toBeVisible();
});

for(const width of [320,390,1280])test('phone cards share Library control geometry and request sharp thumbnails at '+width,async({page,app})=>{
  await page.setViewportSize({width,height:900});await setup(page,app,{instant:true,thumbnails:true});
  await expect(page.getByRole('img',{name:'Uploaded',exact:true})).toHaveCount(1);
  const card=page.locator('.media-card').filter({has:page.getByRole('button',{name:'Preview New photo.jpg'})});
  await card.scrollIntoViewIfNeeded();await expect(card.locator('img')).toBeVisible();
  const upload=card.getByRole('button',{name:'Upload New photo.jpg',exact:true});
  await expect(upload).toBeVisible();const uploadBox=(await upload.boundingBox())!;expect(uploadBox.width).toBe(48);expect(uploadBox.height).toBeGreaterThanOrEqual(48);
  const menu=card.getByRole('button',{name:'Actions for New photo.jpg'}),menuBox=(await menu.boundingBox())!,tile=(await card.boundingBox())!;
  expect(menuBox.width).toBe(48);expect(await menu.evaluate(node=>getComputedStyle(node,'::before').content)).toBe('""');
  const centring=await menu.evaluate(node=>{const icon=node.querySelector('svg')!.getBoundingClientRect(),button=node.getBoundingClientRect(),style=getComputedStyle(node),face=getComputedStyle(node,'::before');return{x:Math.abs(icon.x+icon.width/2-(button.right-parseFloat(style.paddingRight)-parseFloat(face.width)/2)),y:Math.abs(icon.y+icon.height/2-(button.bottom-parseFloat(style.paddingBottom)-parseFloat(face.height)/2))};});
  expect(centring.x).toBeLessThan(1);expect(centring.y).toBeLessThan(1);expect(Math.abs(menuBox.y+menuBox.height-tile.y-tile.height)).toBeLessThan(1);
  const size=await card.locator('img').getAttribute('width');
  expect(Number(size)).toBeGreaterThanOrEqual(Math.min(1024,tile.width*Math.min(await page.evaluate(()=>devicePixelRatio),3)));
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  await card.evaluate(node=>node.scrollIntoView({block:'center'}));await capture(page,'phone-gallery-'+width);
  await menu.click();await expect(page.getByRole('button',{name:'Check for existing copy…'})).toBeVisible();await capture(page,'phone-menu-'+width);
  if(await page.getByRole('button',{name:'Close file actions'}).isVisible())await page.getByRole('button',{name:'Close file actions'}).click();else await page.keyboard.press('Escape');
  await upload.focus();await page.keyboard.press('Enter');await expect(page.getByRole('dialog',{name:'Upload device files'})).toBeVisible();await capture(page,'phone-upload-review-'+width);await page.getByRole('button',{name:'Cancel',exact:true}).click();
  await page.getByRole('button',{name:'Back to On this phone',exact:true}).click();
  await page.getByRole('region',{name:'Phone folders'}).scrollIntoViewIfNeeded();await capture(page,'phone-folders-'+width);
  await expect(page.getByRole('list',{name:'Folders for instant backup'})).toBeVisible();
});

test('loading another local page finishes pending backup checks on previous cards',async({page,app})=>{
  await setup(page,app,{headDelay:3000,paginated:true});
  await expect(page.getByRole('button',{name:'Preview New photo.jpg'})).toBeVisible({timeout:1500});
  await page.getByRole('button',{name:'Load more device files'}).click();
  await expect(page.getByRole('button',{name:'Preview Edited photo.jpg'})).toBeVisible();
  await expect(page.getByRole('img',{name:'Uploaded',exact:true})).toHaveCount(1,{timeout:8000});
  await expect(page.getByRole('img',{name:'Checking backup…',exact:true})).toHaveCount(0);
  const card=page.locator('.media-card').filter({has:page.getByRole('button',{name:'Preview Camera photo.jpg'})});
  await card.getByRole('button',{name:'Actions for Camera photo.jpg'}).click();
  await expect(page.getByRole('button',{name:'Check for existing copy…'})).toHaveCount(0);
});

test('automatic backups update phone badges across loaded pages without losing selection',async({page,app})=>{
  await page.setViewportSize({width:390,height:844});await setup(page,app,{paginated:true});
  await expect(page.getByRole('img',{name:'Uploaded',exact:true})).toHaveCount(1);
  await page.getByRole('button',{name:'Load more device files'}).click();
  const card=page.locator('.media-card').filter({has:page.getByRole('button',{name:/^(Preview|Deselect) Edited photo\.jpg$/})});
  await expect(card.getByRole('button',{name:'Upload Edited photo.jpg',exact:true})).toBeVisible();
  await selectFile(page,'Edited photo.jpg');
  await page.evaluate(()=>{
    const fixture=(window as any).deviceFixture;
    fixture.items[2].backups=[{jobId:'automatic-3',state:'UPLOADING_PARTS',entryId:null,destination:{connectorId:null,parentId:null}}];
    fixture.status.counts.active=1;
  });
  await expect(card.getByRole('img',{name:'Uploading or waiting',exact:true,includeHidden:true})).toHaveCount(1,{timeout:10000});
  await page.evaluate(()=>{
    const fixture=(window as any).deviceFixture;
    Object.assign(fixture.items[2].backups[0],{state:'COMPLETE',entryId:'automatic-remote-3'});
    fixture.status.counts.active=0;fixture.status.counts.complete=1;
  });
  await expect(card.getByRole('img',{name:'Uploaded',exact:true,includeHidden:true})).toHaveCount(1,{timeout:10000});
  await expect(card.getByRole('button',{name:'Upload Edited photo.jpg',exact:true,includeHidden:true})).toHaveCount(0);
  await expect(page.getByRole('button',{name:'Deselect Edited photo.jpg',exact:true})).toBeVisible();
  await expect(page.getByRole('button',{name:'Select Camera photo.jpg',exact:true})).toBeVisible();
  await page.getByRole('button',{name:'Clear device selection'}).click();
  await expect(page.getByRole('img',{name:'Uploaded',exact:true})).toHaveCount(2);
  expect(await page.evaluate(()=>(window as any).deviceFixture.calls.some((call:any)=>call.method==='uploadDeviceMedia'))).toBe(false);
});

test('returning to the phone gallery rechecks completed automatic backups against remote storage',async({page,app})=>{
  await setup(page,app);
  const card=page.locator('.media-card').filter({has:page.getByRole('button',{name:'Preview New photo.jpg'})});
  await expect(card.getByRole('button',{name:'Upload New photo.jpg',exact:true})).toBeVisible();
  await page.evaluate(()=>{
    const fixture=(window as any).deviceFixture;
    fixture.items[1].backups=[{jobId:'automatic-2',state:'COMPLETE',entryId:'automatic-remote-2',destination:{connectorId:null,parentId:null}}];
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await expect(card.getByRole('img',{name:'Uploaded',exact:true})).toBeVisible({timeout:10000});
  await capture(page,'after-automatic-backup');
  await page.route('**/api/entries/automatic-remote-2/download',route=>route.fulfill({status:404}));
  await page.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')));
  await expect(card.getByRole('button',{name:'Upload New photo.jpg',exact:true})).toBeVisible({timeout:10000});
});

test('backup refresh batches more than 100 loaded phone files within the native query limit',async({page,app})=>{
  await setup(page,app,{longLists:true});
  await page.evaluate(()=>{
    const fixture=(window as any).deviceFixture,original=fixture.items[0];
    fixture.items=Array.from({length:125},(_,i)=>({...original,id:'external:'+i,revision:'revision-'+i,name:'Phone photo '+i+'.jpg',backups:[]}));
  });
  await page.getByRole('button',{name:'Refresh device files'}).click();
  await page.getByRole('button',{name:'Load more device files'}).click();
  await page.getByRole('button',{name:'Load more device files'}).click();
  await expect(page.getByRole('button',{name:'Preview Phone photo 124.jpg',exact:true})).toBeVisible();
  await page.evaluate(()=>{
    const fixture=(window as any).deviceFixture;fixture.calls=[];
    fixture.items[124].backups=[{jobId:'automatic-last',state:'COMPLETE',entryId:'remote-last',destination:{connectorId:null,parentId:null}}];
    fixture.status.counts.complete=1;
  });
  const card=page.locator('.media-card').filter({has:page.getByRole('button',{name:'Preview Phone photo 124.jpg',exact:true})});
  await expect(card.getByRole('img',{name:'Uploaded',exact:true})).toBeVisible({timeout:10000});
  await expect(page.locator('.device-library .media-card')).toHaveCount(125);
  const batches=await page.evaluate(()=>(window as any).deviceFixture.calls.filter((call:any)=>call.method==='listDeviceMedia').map((call:any)=>call.args.ids.length));
  expect(batches).toEqual([100,25]);
});

test('removing a loaded phone photo resets pagination before loading more',async({page,app})=>{
  await setup(page,app,{paginated:true});
  await page.evaluate(()=>{
    const fixture=(window as any).deviceFixture,original=fixture.items[2];
    fixture.items.push(...[4,5,6].map(id=>({...original,id:'external:'+id,revision:'revision-'+id,name:'Extra photo '+id+'.jpg'})));
  });
  await page.getByRole('button',{name:'Refresh device files'}).click();
  await expect(page.getByRole('button',{name:'Preview Camera photo.jpg'})).toBeVisible();
  await page.evaluate(()=>{
    (window as any).deviceFixture.items.shift();
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await expect(page.getByRole('button',{name:'Preview Camera photo.jpg'})).toHaveCount(0);
  await expect(page.getByRole('button',{name:'Preview Edited photo.jpg'})).toBeVisible();
  await expect(page.getByText('5 on this phone',{exact:true})).toBeVisible();
  await page.getByRole('button',{name:'Load more device files'}).click();
  await page.getByRole('button',{name:'Load more device files'}).click();
  await expect(page.locator('.device-library .media-card')).toHaveCount(5);
  await expect(page.getByRole('button',{name:'Preview Extra photo 6.jpg'})).toBeVisible();
  await expect(page.getByRole('button',{name:'Load more device files'})).toHaveCount(0);
});


test('long phone media and folder lists scroll independently',async({page,app},testInfo)=>{
  await setup(page,app,{instant:true,longLists:true});
  await expect(page.getByRole('button',{name:'Preview Phone photo 49.jpg',exact:true})).toBeAttached();
  const gallery=page.locator('.device-media-scroll'),folders=page.getByRole('region',{name:'Phone folders'});
  const path='factory/evidence/device-list-scroll-1024a/after';mkdirSync(path,{recursive:true});
  await gallery.scrollIntoViewIfNeeded();
  await page.screenshot({path:join(path,testInfo.project.name+'-media.png'),animations:'disabled'});
  for(const area of [gallery,folders]){
    if(area===folders){
      await page.getByRole('button',{name:'Back to On this phone',exact:true}).click();
      
      await folders.scrollIntoViewIfNeeded();
      await page.screenshot({path:join(path,testInfo.project.name+'-folders.png'),animations:'disabled'});
    }
    expect(await area.evaluate(node=>node.scrollHeight>node.clientHeight)).toBe(true);
    expect(await area.evaluate(node=>node.scrollWidth<=node.clientWidth)).toBe(true);
    await area.scrollIntoViewIfNeeded();await area.focus();
    const pageY=await page.evaluate(()=>window.scrollY);
    await page.keyboard.press('End');
    await expect.poll(()=>area.evaluate(node=>Math.abs(node.scrollHeight-node.clientHeight-node.scrollTop))).toBeLessThan(2);
    expect(await page.evaluate(()=>window.scrollY)).toBe(pageY);
  }
  await page.getByRole('button',{name:'Browse everything on this phone',exact:true}).click();
  await gallery.locator('article').first().getByRole('button',{name:'Actions for Phone photo 0.jpg'}).click();
  await page.getByRole('button',{name:'Details',exact:true}).click();
  await expect(page.getByRole('dialog',{name:'File details'})).toBeVisible();
  await page.getByRole('dialog').getByRole('button',{name:'Close',exact:true}).click();
  await gallery.getByRole('button',{name:'Load more device files'}).click();
  await expect(page.getByRole('button',{name:'Preview Phone photo 59.jpg',exact:true})).toBeAttached();
  await page.getByRole('button',{name:'Preview Phone photo 59.jpg',exact:true}).click();
  expect(await page.evaluate(()=>(window as any).deviceFixture.calls.some((call:any)=>call.method==='openDeviceMedia'&&call.args.items[0].id==='external:59'))).toBe(true);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
});


for(const width of [320,820,1280])test('phone browsing layout keeps controls compact and upload options reachable at '+width,async({page,app},testInfo)=>{
  await page.setViewportSize({width,height:900});await setup(page,app,{instant:true,thumbnails:true,longLists:true});
  const root='factory/evidence/device-list-scroll-1024a/cleanup-after';mkdirSync(root,{recursive:true});
  await expect(page.getByRole('heading',{name:'Photos and videos',exact:true})).toBeVisible();
  await expect(page.getByRole('button',{name:'Select',exact:true})).toBeVisible();
  await expect(page.getByRole('button',{name:'Select loaded files'})).toHaveCount(0);
  await page.screenshot({path:join(root,testInfo.project.name+'-'+width+'-overview.png'),animations:'disabled'});
  const search=page.getByRole('textbox',{name:'Search device files'});
  await search.fill('no matching photo');await search.press('Enter');
  await expect(page.getByRole('heading',{name:'No accessible photos or videos'})).toBeVisible();
  await search.fill('');await search.press('Enter');
  await expect(page.getByRole('button',{name:'Preview Phone photo 0.jpg',exact:true})).toBeVisible();
  await page.getByRole('button',{name:'Back to On this phone',exact:true}).click();
  
  const folders=page.getByRole('region',{name:'Phone folders'});await folders.scrollIntoViewIfNeeded();
  await page.screenshot({path:join(root,testInfo.project.name+'-'+width+'-folders.png'),animations:'disabled'});
  await expect(page.getByRole('button',{name:/^Pick photos and videos/})).toBeVisible();await page.getByRole('button',{name:'Browse everything on this phone',exact:true}).click();
  await page.getByRole('button',{name:'Select',exact:true}).click();
  await expect(page.getByRole('button',{name:'Select loaded files'})).toBeVisible();
  await page.getByRole('button',{name:'Done',exact:true}).click();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
});


test('phone browsing recovers an existing automatic backup without asking to upload again',async({page,app})=>{
  await page.route('**/api/entries?*',route=>route.fulfill({json:{entries:[{id:'old-automatic',name:'20261026_120117.jpg',size:100,created:1000,parent:null,connector_id:null}],nextCursor:null}}));
  await setup(page,app);
  const card=page.locator('.media-card').filter({has:page.getByRole('button',{name:'Preview New photo.jpg'})});
  await expect(card.getByRole('img',{name:'Uploaded',exact:true})).toBeVisible({timeout:10000});
  expect(await page.evaluate(()=>(window as any).deviceFixture.calls.some((call:any)=>call.method==='uploadDeviceMedia'))).toBe(false);
  expect(await page.evaluate(()=>(window as any).deviceFixture.calls.filter((call:any)=>call.method==='verifyDeviceCopy').map((call:any)=>call.args.deviceSessionId))).toEqual(['fixture-session','fixture-session']);
  await capture(page,'after-existing-copy-reconciled');
  await page.setViewportSize({width:390,height:844});await capture(page,'after-existing-copy-reconciled-mobile');
});


test('automatic copy checks reject different contents and cannot use another account',async({page,app})=>{
  await page.route('**/api/entries?*',route=>route.fulfill({json:{entries:[{id:'different',name:'New photo.jpg',size:100,created:1000,parent:null,connector_id:null}],nextCursor:null}}));
  await setup(page,app,{copyMismatch:true});
  await expect.poll(()=>page.evaluate(()=>(window as any).deviceFixture.calls.filter((call:any)=>call.method==='verifyDeviceCopy').length)).toBe(2);
  await expect(page.getByRole('button',{name:'Upload New photo.jpg',exact:true})).toBeVisible();
  await expect(page.getByRole('img',{name:'Uploaded',exact:true})).toHaveCount(1);
  expect(await page.evaluate(()=>(window as any).deviceFixture.calls.some((call:any)=>call.method==='uploadDeviceMedia'||call.method==='trashDeviceMedia'))).toBe(false);
  await page.route('**/api/device-sessions',route=>route.fulfill({json:{deviceSessions:[]}}));
  await page.evaluate(()=>(window as any).deviceFixture.calls=[]);
  await page.getByRole('button',{name:'Refresh device files'}).click();
  await expect(page.getByRole('img',{name:'Upload status unavailable',exact:true})).toHaveCount(1);
  expect(await page.evaluate(()=>(window as any).deviceFixture.calls.some((call:any)=>call.method==='verifyDeviceCopy'))).toBe(false);
});

test('unavailable automatic content comparison leaves status unconfirmed and can retry on refresh',async({page,app})=>{
  await page.route('**/api/entries?*',route=>route.fulfill({json:{entries:[{id:'existing',name:'New photo.jpg',size:100,created:1000,parent:null,connector_id:null}],nextCursor:null}}));
  await setup(page,app,{unavailableCopy:true});
  const card=page.locator('.media-card').filter({has:page.getByRole('button',{name:'Preview New photo.jpg'})});
  await expect(card.getByRole('img',{name:'Upload status unavailable',exact:true})).toBeVisible();
  expect(await page.evaluate(()=>(window as any).deviceFixture.calls.some((call:any)=>call.method==='verifyDeviceCopy'||call.method==='uploadDeviceMedia'))).toBe(false);
  await page.route('**/api/entries/existing/download',route=>route.fulfill({status:200,headers:{'Content-Length':'100'},body:route.request().method()==='HEAD'?'':'x'.repeat(100)}));
  await page.getByRole('button',{name:'Refresh device files'}).click();
  await expect(card.getByRole('img',{name:'Uploaded',exact:true})).toBeVisible();
});


test('an edit after content verification cannot leave an uploaded badge on the old revision',async({page,app})=>{
  await page.route('**/api/entries?*',route=>route.fulfill({json:{entries:[{id:'existing',name:'New photo.jpg',size:100,created:1000,parent:null,connector_id:null}],nextCursor:null}}));
  await setup(page,app,{editAfterCopy:true});
  const card=page.locator('.media-card').filter({has:page.getByRole('button',{name:'Preview New photo.jpg'})});
  await expect(card.getByRole('img',{name:'Upload status unavailable',exact:true})).toBeVisible();
  await expect(card.getByRole('img',{name:'Uploaded',exact:true})).toHaveCount(0);
  expect(await page.evaluate(()=>(window as any).deviceFixture.calls.some((call:any)=>call.method==='uploadDeviceMedia'||call.method==='trashDeviceMedia'))).toBe(false);
});


test('saved fingerprints recover backups after reinstall and folder moves without downloading originals',async({page,app})=>{
  let downloads=0;page.on('request',request=>{if(request.method()==='GET'&&/\/api\/entries\/[^/]+\/download/.test(request.url()))downloads++;});
  await page.route('**/api/entries?*',route=>route.fulfill({json:{entries:[{id:'existing',name:'Moved cloud photo.jpg',size:100,created:1000,parent:'holiday-folder',connector_id:null}],nextCursor:null}}));
  await setup(page,app,{fingerprints:true});
  await expect(page.getByRole('img',{name:'Uploaded',exact:true})).toHaveCount(3);
  await page.evaluate(()=>{const f=(window as any).deviceFixture;for(const item of f.items){item.backups=[];item.id+='-moved';item.revision+='-moved';item.folderPath='Pictures/Holiday';}f.calls=[];});
  await page.getByRole('button',{name:'Refresh device files'}).click();
  await expect(page.getByRole('img',{name:'Uploaded',exact:true})).toHaveCount(3);
  expect(downloads).toBe(0);
  expect(await page.evaluate(()=>(window as any).deviceFixture.calls.some((call:any)=>call.method==='uploadDeviceMedia'||call.method==='trashDeviceMedia'))).toBe(false);
  await capture(page,'after-saved-fingerprint-recovery');
});


test('persistent phone badges survive reload while fresh checks still gate device trash',async({page,app})=>{
  await setup(page,app,{statusCache:true});
  await expect.poll(()=>page.evaluate(()=>JSON.parse(localStorage.getItem('fixture.status-cache')||'{}')['external:1']?.state)).toBe('backed-up');
  let release!:()=>void,started=false;const gate=new Promise<void>(resolve=>release=resolve);
  await page.route('**/api/entries/remote-1/download',async route=>{started=true;await gate;await route.fulfill({status:404}).catch(()=>{});});
  try{
    await page.reload();
    await expect(page.getByRole('button',{name:'Preview Camera photo.jpg'})).toBeVisible();
    await expect.poll(()=>started).toBe(true);
    const article=page.locator('article').filter({has:page.getByRole('button',{name:'Preview Camera photo.jpg'})});
    await expect(article.getByRole('img',{name:'Uploaded',exact:true})).toBeVisible();
    await capture(page,'cached-status-before-background-response');
    await openFileAction(page,'Camera photo.jpg','Move to device trash');
    await expect(page.getByRole('dialog',{name:'Move to device trash'})).toHaveCount(0);
    expect(await page.evaluate(()=>(window as any).deviceFixture.calls.some((call:any)=>call.method==='trashDeviceMedia'))).toBe(false);
    release();
    await expect(page.getByRole('dialog').getByText('1 of these 1 files have no confirmed backup.',{exact:false})).toBeVisible();
    await capture(page,'fresh-check-rejects-missing-cached-copy');
  }finally{release();}
});

test('backup-folder matches appear while the rest of the library is still loading',async({page,app})=>{
  let release!:()=>void,globalStarted=false;const gate=new Promise<void>(resolve=>release=resolve);
  await page.route('**/api/entries?*',async route=>{
    const url=new URL(route.request().url());
    if(url.searchParams.get('parent')==='phone'){await route.fulfill({json:{entries:[{id:'camera',name:'Camera',kind:'folder',size:0}],nextCursor:null}});return;}
    if(url.searchParams.get('parent')==='camera'){await route.fulfill({json:{entries:[{id:'preferred',name:'uuid.jpg',size:100,created:1000,parent:'camera',connector_id:null}],nextCursor:null}});return;}
    if(url.searchParams.get('view')!=='media'||url.searchParams.get('limit')!=='200'){await route.fulfill({json:{entries:[],nextCursor:null}});return;}
    globalStarted=true;await gate;await route.fulfill({json:{entries:[],nextCursor:null}}).catch(()=>{});
  });
  try{
    await setup(page,app,{fingerprints:true,backupDestination:{connectorId:null,parentId:'phone'},differentItems:['external:3']});
    await expect.poll(()=>globalStarted).toBe(true);
    const article=page.locator('article').filter({has:page.getByRole('button',{name:'Preview New photo.jpg'})});
    await expect(article.getByRole('img',{name:'Uploaded',exact:true})).toBeVisible();
    await capture(page,'destination-match-before-library-search-finishes');
    const verified=await page.evaluate(()=>(window as any).deviceFixture.calls.filter((call:any)=>call.method==='verifyDeviceCopy'));
    expect(verified[0].args.entryId).toBe('preferred');
    release();
    await expect(page.getByRole('img',{name:'Checking backup…',exact:true})).toHaveCount(0);
  }finally{release();}
});

test('loading more resumes an interrupted cached badge check',async({page,app})=>{
  await setup(page,app,{statusCache:true,paginated:true});
  await expect.poll(()=>page.evaluate(()=>JSON.parse(localStorage.getItem('fixture.status-cache')||'{}')['external:1']?.state)).toBe('backed-up');
  let release!:()=>void,checks=0;const gate=new Promise<void>(resolve=>release=resolve);
  await page.route('**/api/entries/remote-1/download',async route=>{
    if(++checks===1)await gate;
    await route.fulfill({status:404}).catch(()=>{});
  });
  try{
    await page.reload();await expect.poll(()=>checks).toBe(1);
    const article=page.locator('article').filter({has:page.getByRole('button',{name:'Preview Camera photo.jpg'})});
    await expect(article.getByRole('img',{name:'Uploaded',exact:true})).toBeVisible();
    await page.getByRole('button',{name:'Load more device files'}).click();
    await expect.poll(()=>checks).toBe(2);
    await expect(article.getByRole('img',{name:'Uploaded',exact:true})).toHaveCount(0);
    await expect(article.getByRole('img',{name:'Not uploaded',exact:true})).toBeVisible();
    await capture(page,'pagination-resumes-cached-check');
  }finally{release();}
});
