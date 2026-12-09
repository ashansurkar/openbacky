import {test as base,expect,type Page} from '@playwright/test';
import {spawn,type ChildProcess} from 'node:child_process';
import {mkdtempSync,rmSync,mkdirSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {DEFAULT_SYNC_SETTINGS,EMPTY_COUNTS} from '../../src/lib/native-sync-contract';

// Phone albums on Albums (Android app): the phone's media folders with backup counts, a page per
// album, whole-album backup with an optional matching openBacky album, and Auto Backup per album.
const evidence=process.env.PHONE_ALBUMS_EVIDENCE_DIR||'factory/evidence/phone-albums-1204a/after';
const camera='external_primary:DCIM/Camera',screens='external_primary:Pictures/Screenshots';
const test=base.extend<{app:string}>({app:async({},use)=>{
  const dir=mkdtempSync(join(tmpdir(),'openbacky-phone-albums-'));let child:ChildProcess|undefined;
  try{
    child=spawn(process.env.BUN_BINARY||'bun',['server/index.ts'],{env:{...process.env,DATA_DIR:dir,HOST:'127.0.0.1',PORT:'0',PUBLIC_ORIGIN:'',SETUP_TOKEN:'phone-albums-fixture-long-enough-key'},stdio:['ignore','pipe','pipe']});
    const url=await new Promise<string>((resolve,reject)=>{let logs='';const timer=setTimeout(()=>reject(new Error(logs)),10000);child!.stderr!.on('data',d=>logs+=d);child!.stdout!.on('data',d=>{const match=/listening on 127.0.0.1:(\d+)/.exec(String(d));if(match){clearTimeout(timer);resolve('http://127.0.0.1:'+match[1]);}});child!.once('exit',()=>{clearTimeout(timer);reject(new Error(logs));});});
    await use(url);
  }finally{if(child&&child.exitCode===null&&child.signalCode===null)await new Promise<void>(resolve=>{child!.once('exit',()=>resolve());child!.kill('SIGTERM');});rmSync(dir,{recursive:true,force:true});}
}});
test.use({serviceWorkers:'block'});

type Options={sourceFolders?:string[]|null;configured?:boolean;instantTypes?:string[];failFolders?:number;freshMatch?:boolean;autoTypes?:string[];noAccess?:boolean};
async function phone(page:Page,app:string,options:Options={}){
  await page.addInitScript(({defaults,counts,options,camera,screens})=>{
    const w=window as any;w.androidBridge={};
    const settings=options.configured?{...defaults,enabled:true,destination:{connectorId:null,parentId:null},sourceFolders:options.sourceFolders===undefined?null:options.sourceFolders,constraints:['unmetered'],...(options.autoTypes?{mediaTypes:options.autoTypes}:{})}:defaults;
    const state={enrolled:true,origin:location.origin,deviceSessionId:'fixture-session',settings,permission:{images:options.noAccess?'none':'full',videos:options.noAccess?'none':'full',notifications:'granted',limitedAccess:false},counts:{...counts},lastRunAt:null,lastErrorCode:null,stopped:false,
      matching:{state:'complete',accountId:null,deviceSessionId:'fixture-session',origin:location.origin,total:5,checked:5,matched:3,reused:0,updatedAt:1,completedAt:options.freshMatch?Date.now():1}};
    const item=(id:string,folderId:string,addedAt:number)=>({id,revision:id+'-r1',name:id.split(':').at(-1)+'.jpg',kind:'image',size:12,addedAt,modifiedAt:addedAt,folderId,folderPath:folderId.split(':')[1],backups:[]});
    const media=[item('m:camera-1',camera,900),item('m:shot-1',screens,800),item('m:camera-2',camera,700),item('m:shot-2',screens,600),item('m:camera-3',camera,500)];
    const calls:any[]=[];w.phoneFixture={state,calls,media,failFolders:options.failFolders??0};
    if(options.instantTypes)localStorage.setItem('openbacky.instant-backup.fixture-session',JSON.stringify({destination:{connectorId:null,parentId:null},mediaTypes:options.instantTypes,sourceFolders:null,preserveFolders:true,createAlbums:false}));
    const folders=()=>[
      {id:camera,name:'Camera',path:'DCIM/Camera',images:3,videos:0},
      {id:screens,name:'Screenshots',path:'Pictures/Screenshots',images:2,videos:0},
      {id:'documents-fixture:Documents',name:'Documents',path:'Documents',images:0,videos:0,documents:4}];
    const methods=['checkDeviceBackups','getCapabilities','getStatus','getSettings','updateSettings','listMediaFolders','previewFolderUpload','uploadFolder','listDeviceMedia','cacheDeviceMediaStatus','deviceThumbnail','verifyDeviceCopy','uploadDeviceMedia','requestMediaAccess','openMediaAccessSettings','completeEnrollment','pickUploads','listJobs','retryJobs','cancelJobs','signOut','getPermissionState'];
    w.Capacitor={PluginHeaders:[{name:'NativeSync',methods:[...methods.map(name=>({name,rtype:'promise'})),{name:'addListener',rtype:'callback'},{name:'removeListener',rtype:'promise'}]},{name:'App',methods:[{name:'getLaunchUrl',rtype:'promise'},{name:'addListener',rtype:'callback'},{name:'removeListener',rtype:'promise'}]},{name:'SystemBars',methods:[{name:'setStyle',rtype:'promise'}]}],
      nativeCallback:()=>Promise.resolve('fixture-listener'),
      nativePromise:async(plugin:string,method:string,args:any)=>{
        if(plugin!=='NativeSync')return {};calls.push({method,args});
        if(method==='getCapabilities')return {nativeSync:true,platform:'android',pickedUpload:true,folderBackup:true,instantFolderBackup:true,documentBackup:true,folderUploadCounts:true,backgroundMatching:true,deviceLibrary:true,deviceMediaSort:true,deviceStatusCache:true,nativePush:{available:false}};
        if(method==='getStatus')return structuredClone(state);
        if(method==='getSettings')return structuredClone(state.settings);
        if(method==='updateSettings'){Object.assign(state.settings,args);return structuredClone(state.settings);}
        if(method==='listMediaFolders'&&w.phoneFixture.failFolders>0){w.phoneFixture.failFolders--;throw new Error('MediaStore unavailable');}
        if(method==='listMediaFolders')return {folders:folders().map(folder=>args?.matchAccountId?{...folder,uploaded:{images:folder.id===camera?1:folder.id===screens?2:0,videos:0,documents:0}}:folder),limitedAccess:false};
        if(method==='listDeviceMedia'){
          const list=media.filter(entry=>(!args?.ids||args.ids.includes(entry.id))&&(!args?.folder||entry.folderId===args.folder));
          const offset=Number(args?.cursor||0),limit=args?.limit||50;
          return structuredClone({items:list.slice(offset,offset+limit),total:list.length,deviceTotal:media.length,nextCursor:offset+limit<list.length?String(offset+limit):null,limitedAccess:false,deviceSessionId:'fixture-session',origin:location.origin});
        }
        if(method==='deviceThumbnail')return {data:null};
        if(method==='previewFolderUpload'){const list=media.filter(entry=>entry.folderId===args.folderId);return {count:list.length,size:list.length*12,revision:'folder-revision'};}
        if(method==='uploadDeviceMedia')return {jobs:args.items.map((entry:any)=>({id:'job-'+entry.id,state:'QUEUED'})),skipped:0};
        if(method==='uploadFolder')return {status:'accepted',accepted:args.count};
        if(method==='pickUploads')return {status:'accepted',accepted:1,skipped:0};
        if(method==='listJobs')return {jobs:[],nextCursor:null};
        if(method==='cacheDeviceMediaStatus')return {status:'accepted',accepted:args.items.length};
        return {status:'accepted',accepted:0};
      }};
  },{defaults:DEFAULT_SYNC_SETTINGS,counts:EMPTY_COUNTS,options,camera,screens});
  await page.request.post(app+'/api/auth/setup',{headers:{'X-Openbacky':'1'},data:{email:'phone-albums@example.test',password:'synthetic-phone-albums-password',setupToken:'phone-albums-fixture-long-enough-key'}});
  await page.route('**/api/device-sessions',route=>route.request().method()==='GET'?route.fulfill({json:{deviceSessions:[{id:'fixture-session'}],nativePush:{available:false}}}):route.fallback());
  await page.route('**/api/device-sync/destinations*',route=>route.fulfill({json:{destinations:[{id:'managed',name:'openBacky storage',kind:'managed',connectorId:null,writable:true}],folders:[],nextCursor:null}}));
}
const calls=(page:Page,method:string)=>page.evaluate(method=>(window as any).phoneFixture.calls.filter((call:any)=>call.method===method).map((call:any)=>call.args),method);
async function capture(page:Page,name:string,project:string){mkdirSync(evidence,{recursive:true});await page.screenshot({animations:'disabled',path:join(evidence,`${name}-${project}.png`)});}

test('phone albums sit on Albums with backup counts and open their own page',async({page,app},info)=>{
  await phone(page,app);await page.goto(app+'/albums');
  const row=page.getByRole('region',{name:'On this phone'});
  await expect(row.getByRole('heading',{name:/On this phone/})).toContainText('2 albums');
  // Newest item first; document-only folders are not albums.
  await expect(row.getByRole('button',{name:/^Open phone album/})).toHaveText([/Camera\s*3 items\s*2 not backed up/,/Screenshots\s*2 items\s*Backed up/]);
  await expect(row.getByText('Documents')).toHaveCount(0);
  await expect(page.getByRole('heading',{name:'In openBacky'})).toHaveCount(0);
  await capture(page,'01-albums-home-phone-row',info.project.name);
  await row.getByRole('button',{name:/^Open phone album Camera/}).click();
  await expect(page).toHaveURL(app+'/albums/phone?folder='+encodeURIComponent(camera));
  const card=page.getByRole('region',{name:'Camera'});
  await expect(card).toContainText('DCIM/Camera · 3 items');
  await expect(card).toContainText('1 uploaded · 2 remaining');
  await expect(card.getByRole('button',{name:'Back up album'})).toBeVisible();
  const grid=page.getByRole('region',{name:'Phone photos and videos'});
  await expect(grid.getByRole('button',{name:/^Preview /})).toHaveCount(3);
  await expect(page.getByRole('combobox',{name:'Device folder'})).toHaveCount(0);
  await expect(page.getByText('3 in this album')).toBeVisible();
  // A locked album stays on its folder when the Not uploaded filter applies.
  await page.getByRole('radio',{name:'Not uploaded'}).click();
  await expect(page).toHaveURL(app+'/albums/phone?folder='+encodeURIComponent(camera));
  expect((await calls(page,'listDeviceMedia')).filter((args:any)=>!args.ids&&args.limit!==100&&args.limit!==1).every((args:any)=>args.folder===camera)).toBe(true);
  await capture(page,'02-phone-album-page',info.project.name);
  await page.getByRole('button',{name:'All albums'}).first().click();
  await expect(page).toHaveURL(app+'/albums');
  await expect(page.getByRole('region',{name:'On this phone'})).toBeVisible();
});

test('backing up a phone album lets the person add it to a matching openBacky album',async({page,app},info)=>{
  // The upload setup also lists documents; an album backs up only its photos and videos.
  await phone(page,app,{instantTypes:['image','video','document']});
  await page.route('**/api/entries?*',route=>route.fulfill({json:{entries:[],nextCursor:null}}));
  await page.goto(app+'/albums/phone?folder='+encodeURIComponent(camera));
  await page.getByRole('button',{name:'Back up album'}).click();
  const dialog=page.getByRole('dialog',{name:'Confirm folder upload'});
  await expect(dialog.getByRole('heading',{name:'Upload Camera?'})).toBeVisible();
  const matching=dialog.getByRole('switch',{name:/Also add to an openBacky album/});
  await expect(matching).not.toBeChecked();await expect(dialog).toContainText('Off: files are saved to the folder only.');
  await matching.check();
  await expect(dialog).toContainText('Photos and videos uploaded now go into “Camera — Phone backup”. Ones already backed up aren’t added.');
  await capture(page,'03-album-backup-confirm',info.project.name);
  expect(await calls(page,'previewFolderUpload')).toEqual([{folderId:camera,mediaTypes:['image','video']}]);
  await dialog.getByRole('button',{name:'Upload folder',exact:true}).click();
  await expect(page.getByRole('status').filter({hasText:'3 files queued'})).toBeVisible();
  const uploads=await calls(page,'uploadDeviceMedia');
  expect(uploads.flatMap((args:any)=>args.items.map((item:any)=>item.id)).sort()).toEqual(['m:camera-1','m:camera-2','m:camera-3']);
  expect(uploads.every((args:any)=>args.createAlbums===true&&args.preserveFolders===true&&args.deviceSessionId==='fixture-session')).toBe(true);
  expect(await calls(page,'uploadFolder')).toEqual([]);
  // The saved upload setup keeps its own choice; the switch is per backup.
  expect(await page.evaluate(()=>JSON.parse(localStorage.getItem('openbacky.instant-backup.fixture-session')!).createAlbums)).toBe(false);
});

test('the first Back up album sets up where uploads go, then goes straight to the album confirmation',async({page,app})=>{
  // No saved upload destination yet: the setup opens first and carries on to this album.
  await phone(page,app);
  await page.goto(app+'/albums/phone?folder='+encodeURIComponent(camera));
  await expect(page.getByRole('button',{name:/^Saved to/})).toHaveCount(0);
  await page.getByRole('button',{name:'Back up album'}).click();
  const setup=page.getByRole('dialog',{name:'Upload setup'});
  await expect(setup.getByRole('heading',{name:'Where to save'})).toBeVisible();await expect(setup.getByRole('list',{name:'Setup progress'}).getByRole('listitem')).toHaveCount(3);
  // Upload setup starts at Where: an album always uploads its photos and videos.
  for(let step=0;step<2;step++)await setup.getByRole('button',{name:'Next',exact:true}).click();
  await setup.getByRole('button',{name:'Save upload settings',exact:true}).click();
  await expect(setup).toHaveCount(0);
  const dialog=page.getByRole('dialog',{name:'Confirm folder upload'});
  await expect(dialog.getByRole('heading',{name:'Upload Camera?'})).toBeVisible();
  expect(await calls(page,'previewFolderUpload')).toEqual([{folderId:camera,mediaTypes:['image','video']}]);
  await expect(page.getByRole('button',{name:/^Saved to/})).toBeVisible();
  // Closing it leaves the saved setup and nothing queued.
  await dialog.getByRole('button',{name:'Cancel',exact:true}).click();
  await expect(dialog).toHaveCount(0);
  expect(await calls(page,'uploadDeviceMedia')).toEqual([]);expect(await calls(page,'uploadFolder')).toEqual([]);
});

test('a phone that cannot list its albums says so and can try again, instead of looking empty',async({page,app})=>{
  await phone(page,app,{failFolders:1});await page.goto(app+'/albums');
  const row=page.getByRole('region',{name:'On this phone'});
  await expect(row.getByRole('alert')).toContainText('Phone albums could not be read.');
  await expect(row.getByText('No photos or videos on this phone yet.')).toHaveCount(0);
  await row.getByRole('button',{name:'Try again'}).click();
  await expect(row.getByRole('button',{name:/^Open phone album/})).toHaveCount(2);
});

test('a failed first upload setup save still goes on to the album confirmation when saved again',async({page,app})=>{
  await phone(page,app);
  let folderPosts=0;
  await page.route('**/api/folders',route=>route.request().method()==='POST'&&++folderPosts===1?route.fulfill({status:500,json:{error:'The folder could not be created.'}}):route.fallback());
  await page.goto(app+'/albums/phone?folder='+encodeURIComponent(camera));
  await page.getByRole('button',{name:'Back up album'}).click();
  const setup=page.getByRole('dialog',{name:'Upload setup'});
  // Upload setup starts at Where: an album always uploads its photos and videos.
  for(let step=0;step<2;step++)await setup.getByRole('button',{name:'Next',exact:true}).click();
  await setup.getByRole('button',{name:'Save upload settings',exact:true}).click();
  await expect(setup.getByRole('alert')).toBeVisible();
  expect(await calls(page,'previewFolderUpload')).toEqual([]);
  await setup.getByRole('button',{name:'Save upload settings',exact:true}).click();
  await expect(setup).toHaveCount(0);
  await expect(page.getByRole('dialog',{name:'Confirm folder upload'}).getByRole('heading',{name:'Upload Camera?'})).toBeVisible();
  expect(folderPosts).toBe(2);
});

test('Auto Backup can keep a phone album backed up or leave it out',async({page,app})=>{
  await phone(page,app,{configured:true,sourceFolders:[camera,screens],instantTypes:['image','video']});
  await page.goto(app+'/albums/phone?folder='+encodeURIComponent(camera));
  const keep=page.getByRole('switch',{name:/Keep backing up new photos/});
  await expect(keep).toBeChecked();
  await keep.uncheck();
  await expect(page.getByRole('status').filter({hasText:'Auto Backup stopped for this album'})).toBeVisible();
  expect(await calls(page,'updateSettings')).toEqual([{sourceFolders:[screens]}]);
  await expect(keep).not.toBeChecked();
  await keep.check();
  expect((await calls(page,'updateSettings')).at(-1)).toEqual({sourceFolders:[screens,camera]});
});

test('turning off the only Auto Backup folder is refused and leaves it on',async({page,app})=>{
  await phone(page,app,{configured:true,sourceFolders:[screens],instantTypes:['image','video']});
  await page.goto(app+'/albums/phone?folder='+encodeURIComponent(screens));
  const only=page.getByRole('switch',{name:/Keep backing up new photos/});
  await expect(only).toBeChecked();await only.click();
  await expect(page.getByRole('alert')).toContainText('Auto Backup needs at least one folder');
  await expect(only).toBeChecked();
  expect(await calls(page,'updateSettings')).toEqual([]);
});

test('Auto Backup that covers every folder says so instead of offering a switch',async({page,app})=>{
  await phone(page,app,{configured:true,sourceFolders:null,instantTypes:['image','video']});
  await page.goto(app+'/albums/phone?folder='+encodeURIComponent(screens));
  await expect(page.getByText('Auto Backup includes this album')).toBeVisible();
  await expect(page.getByRole('switch',{name:/Keep backing up/})).toHaveCount(0);
});

test('a phone album that is gone says so',async({page,app})=>{
  await phone(page,app);
  await page.goto(app+'/albums/phone?folder='+encodeURIComponent('external_primary:Pictures/Old'));
  await expect(page.getByRole('heading',{name:'This phone album isn’t available'})).toBeVisible();
  // Nothing to browse below it, and no leftover folder-picker advice.
  await expect(page.getByRole('region',{name:'Phone album files'})).toHaveCount(0);
  await expect(page.getByText('Choose local folders')).toHaveCount(0);
});

test('returning to Albums reuses phone album covers instead of reading the phone again',async({page,app})=>{
  await phone(page,app);await page.goto(app+'/albums');
  const row=page.getByRole('region',{name:'On this phone'});
  await expect(row.getByRole('button',{name:/^Open phone album/})).toHaveCount(2);
  // Cover reads: the newest-first walk (100 per page) and single-album lookups (1 item).
  const coverReads=async()=>(await calls(page,'listDeviceMedia')).filter((args:any)=>!args.ids&&(args.limit===100||args.limit===1)).length;
  const before=await coverReads();expect(before).toBeGreaterThan(0);
  await row.getByRole('button',{name:/^Open phone album Camera/}).click();
  await page.getByRole('button',{name:'All albums'}).first().click();
  await expect(row.getByRole('button',{name:/^Open phone album/})).toHaveCount(2);
  await expect.poll(()=>calls(page,'listMediaFolders').then(list=>list.length)).toBeGreaterThan(1);
  expect(await coverReads()).toBe(before);
});

test('a backup check that just finished is reused instead of started again',async({page,app})=>{
  await phone(page,app,{freshMatch:true,instantTypes:['image','video']});
  await page.goto(app+'/albums');
  await expect(page.getByRole('region',{name:'On this phone'}).getByRole('button',{name:/^Open phone album/})).toHaveCount(2);
  await page.getByRole('region',{name:'On this phone'}).getByRole('button',{name:/^Open phone album Camera/}).click();
  await expect(page.getByRole('button',{name:'Back up album'})).toBeVisible();
  expect(await calls(page,'checkDeviceBackups')).toEqual([]);
});

test('changing where uploads are saved from a phone album says only that it was saved',async({page,app})=>{
  await phone(page,app,{instantTypes:['image','video']});
  await page.goto(app+'/albums/phone?folder='+encodeURIComponent(camera));
  await page.getByRole('button',{name:/^Saved to/}).click();
  const setup=page.getByRole('dialog',{name:'Upload setup'});
  for(let step=0;step<2;step++)await setup.getByRole('button',{name:'Next',exact:true}).click();
  await setup.getByRole('button',{name:'Save upload settings',exact:true}).click();
  await expect(page.getByRole('status').filter({hasText:'Upload settings saved.'})).toBeVisible();
  await expect(page.getByText('Pick files or upload a folder')).toHaveCount(0);
  await expect(page.getByRole('dialog',{name:'Confirm folder upload'})).toHaveCount(0);
});

test('a documents-only Auto Backup does not claim to cover an album’s photos',async({page,app})=>{
  await phone(page,app,{configured:true,sourceFolders:null,autoTypes:['document'],instantTypes:['image','video']});
  await page.goto(app+'/albums/phone?folder='+encodeURIComponent(camera));
  await expect(page.getByText('Auto Backup skips photos and videos')).toBeVisible();
  await expect(page.getByText('Auto Backup includes this album')).toHaveCount(0);
});

test('backing up an album without photo access asks for it first',async({page,app})=>{
  await phone(page,app,{noAccess:true,instantTypes:['image','video']});
  await page.goto(app+'/albums/phone?folder='+encodeURIComponent(camera));
  await page.getByRole('button',{name:'Back up album'}).click();
  await expect(page.getByRole('alert').filter({hasText:'Allow photo and video access to back up this album.'})).toBeVisible();
  expect(await calls(page,'requestMediaAccess')).toEqual([{images:true,videos:true}]);
  expect(await calls(page,'previewFolderUpload')).toEqual([]);
});

test('Add on Photos opens the photo picker and Add on Files opens the file picker',async({page,app})=>{
  await page.setViewportSize({width:390,height:844});
  await phone(page,app);await page.goto(app+'/library');
  await page.getByRole('button',{name:'Add',exact:true}).click();
  await page.getByRole('dialog',{name:'Add photos'}).getByRole('button',{name:'Choose photos',exact:true}).click();
  await expect.poll(()=>calls(page,'pickUploads')).toHaveLength(1);
  expect((await calls(page,'pickUploads'))[0]).toMatchObject({picker:'photos',mimeTypes:['image/*','video/*']});
  await page.goto(app+'/library?mode=files');
  await page.getByRole('button',{name:'Add',exact:true}).click();
  await page.getByRole('dialog',{name:'Add to Files'}).getByRole('button',{name:'Choose files',exact:true}).click();
  await expect.poll(()=>calls(page,'pickUploads')).toHaveLength(1);
  const files=(await calls(page,'pickUploads'))[0];
  expect(files.picker).toBe('files');expect(files.mimeTypes).toBeUndefined();
});

test('the Albums toolbar matches Photos on phones: chips lead, Select and View options are round icons',async({page,app})=>{
  await phone(page,app);
  const base={owner:'someone',created:Date.now(),allow_download:true,item_count:3};
  await page.route('**/api/albums?*',route=>route.fulfill({json:{albums:[{...base,id:crypto.randomUUID(),title:'Summer',permission:'OWNER'},{...base,id:crypto.randomUUID(),title:'Birthday',permission:'OWNER'},{...base,id:crypto.randomUUID(),title:'Shared trip',permission:'VIEW',shared_by:'Alex'}],nextCursor:null}}));
  for(const width of [320,390]){
    await page.setViewportSize({width,height:740});await page.goto(app+'/albums');
    const chips=page.getByRole('group',{name:'Show albums'});
    // Like Photos, nothing is chosen until it is tapped.
    await expect(chips.getByRole('button')).toHaveText(['Favourites',/Yours\s*2/,/Shared\s*1/]);
    for(const chip of await chips.getByRole('button').all())await expect(chip).toHaveAttribute('aria-pressed','false');
    for(const name of ['Select albums','View options']){const box=(await page.getByRole('button',{name,exact:true}).boundingBox())!;expect(box.width).toBeLessThanOrEqual(48);}
    expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  }
  const chips=page.getByRole('group',{name:'Show albums'});
  await chips.getByRole('button',{name:/^Shared/}).click();await expect(page.locator('.albums-home article')).toHaveCount(1);
  await chips.getByRole('button',{name:/^Shared/}).click();await expect(page.locator('.albums-home article')).toHaveCount(3);
  await page.setViewportSize({width:1280,height:800});
  await expect(page.getByRole('button',{name:'Select albums',exact:true})).toContainText('Select albums');
  await expect(page.getByRole('button',{name:'View options',exact:true})).toContainText('View options');
});
