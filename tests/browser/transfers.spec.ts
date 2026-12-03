import {test as base,expect,type Page} from '@playwright/test';
import {spawn,type ChildProcess} from 'node:child_process';
import {mkdtempSync,rmSync,mkdirSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {DEFAULT_SYNC_SETTINGS,EMPTY_COUNTS} from '../../src/lib/native-sync-contract';
const test=base.extend<{app:string}>({app:async({},use)=>{
 const directory=mkdtempSync(join(tmpdir(),'openbacky-transfers-'));let child:ChildProcess|undefined;
 try{child=spawn('bun',['server/index.ts'],{env:{...process.env,DATA_DIR:directory,HOST:'127.0.0.1',PORT:'0',PUBLIC_ORIGIN:'',SETUP_TOKEN:'transfers-fixture-long-enough-key'},stdio:['ignore','pipe','pipe']});const url=await new Promise<string>((resolve,reject)=>{let logs='';const timer=setTimeout(()=>reject(Error(logs)),10000);child!.stderr!.on('data',d=>logs+=d);child!.stdout!.on('data',d=>{const match=/listening on 127.0.0.1:(\d+)/.exec(String(d));if(match){clearTimeout(timer);resolve('http://127.0.0.1:'+match[1]);}});child!.once('exit',()=>{clearTimeout(timer);reject(Error(logs));});});await use(url);}finally{if(child&&child.exitCode===null&&child.signalCode===null)await new Promise<void>(resolve=>{child!.once('exit',resolve);child!.kill('SIGTERM');});rmSync(directory,{recursive:true,force:true});}
}});
test.use({serviceWorkers:'block'});
async function fixture(page:Page){await page.addInitScript(({defaults,counts})=>{
 const w=window as any;const state={enrolled:true,origin:null,deviceSessionId:'fixture',settings:{...defaults,enabled:true,destination:{connectorId:null,parentId:'phone'},sourceFolders:['camera']},permission:{images:'full',videos:'full',notifications:'granted',limitedAccess:false},counts:{...counts,queued:2,active:1,complete:248},backupCounts:{...counts,queued:1,active:1,complete:247},lastRunAt:Date.now(),lastErrorCode:null,stopped:false};
 const jobs=[{id:'backup',source:'media',mediaKey:'opaque',mime:'image/jpeg',size:1000,confirmedOffset:260,state:'UPLOADING_PARTS',errorCode:null},{id:'picked',source:'picked',mediaKey:'opaque-picked',mime:'video/mp4',size:500,confirmedOffset:0,state:'QUEUED',errorCode:null}];
 const downloads=[{id:'42',name:'holiday.jpg',state:'running',received:52,total:100,createdAt:1},{id:'43',name:'notes.pdf',state:'complete',received:100,total:100,createdAt:2}];w.transferFixture={state,jobs,downloads,calls:[],failAction:false,failRead:false};w.androidBridge={};
 const methods=['getCapabilities','getStatus','listJobs','listDownloads','cancelDownload','openDownload','listMediaFolders','pause','resume','cancelJobs','retryJobs','completeEnrollment'];
 w.Capacitor={PluginHeaders:[{name:'NativeSync',methods:[...methods.map(name=>({name,rtype:'promise'})),{name:'addListener',rtype:'callback'},{name:'removeListener',rtype:'promise'}]},{name:'App',methods:[{name:'getLaunchUrl',rtype:'promise'},{name:'addListener',rtype:'callback'},{name:'removeListener',rtype:'promise'}]},{name:'SystemBars',methods:[{name:'setStyle',rtype:'promise'}]}],nativeCallback:()=>Promise.resolve('listener'),nativePromise:async(plugin:string,method:string,args:any)=>{
  if(plugin!=='NativeSync')return {};const f=w.transferFixture;f.calls.push({method,args});if(method==='getCapabilities')return {nativeSync:true,platform:'android',folderBackup:true,downloadTracking:true,pickedUpload:true};if(method==='getStatus'){if(f.failRead)throw Error('Status unavailable');return structuredClone(state);}if(f.ignoredRead===method)return {status:'ignored',accepted:0,code:'DEVICE_ORIGIN_DENIED'};if(f.rejectRead===method)throw Object.assign(Error('DEVICE_ORIGIN_DENIED'),{code:'DEVICE_ORIGIN_DENIED'});if(method==='listJobs'){const selected=jobs.filter((job:any)=>(!args.states||args.states.includes(job.state))&&(!args.updatedAfter||job.updatedAt>=args.updatedAfter));return {jobs:args.cursor?selected.slice(1):selected.slice(0,1),nextCursor:!args.cursor&&selected.length>1?'page-2':null};}if(method==='listDownloads')return {downloads:structuredClone(downloads)};if(method==='listMediaFolders')return {folders:[{id:'camera',name:'Camera',path:'DCIM/Camera',images:1,videos:0}],limitedAccess:false};if(f.failAction)throw Error('Action unavailable');if(method==='pause')state.settings.paused=true;if(method==='resume')state.settings.paused=false;if(method==='cancelJobs'){for(let index=jobs.length-1;index>=0;index--)if(args.ids.includes(jobs[index].id))jobs.splice(index,1);}if(method==='retryJobs'){for(const job of jobs)if(args.ids.includes(job.id))job.state='QUEUED';}if(method==='cancelDownload'){const index=downloads.findIndex((d:any)=>d.id===args.id);if(index>=0)downloads.splice(index,1);}return {status:'accepted',accepted:1};
 }};
},{defaults:DEFAULT_SYNC_SETTINGS,counts:EMPTY_COUNTS});}
async function open(page:Page,app:string){await page.request.post(app+'/api/auth/setup',{headers:{'X-Openbacky':'1'},data:{email:'transfers@example.test',password:'transfers-password',setupToken:'transfers-fixture-long-enough-key'}});await page.route('**/api/device-sync/destinations*',route=>route.fulfill({json:{destinations:[],folders:[{id:'phone',name:'My phone',connectorId:null,parentId:null}],nextCursor:null}}));await page.goto(app+'/library');await expect(page.locator('.transfers-entry')).toBeVisible();}
async function capture(page:Page,name:string){if(process.env.CAPTURE_TRANSFER_EVIDENCE){const dir=process.env.BACKUP_EVIDENCE_DIR||(process.env.CAPTURE_TRANSFER_EVIDENCE==='logo'?'factory/evidence/whale-logo-compact-1001a/after':'factory/evidence/whale-transfers-1001a');mkdirSync(dir,{recursive:true});await page.screenshot({animations:'disabled',path:join(dir,name+'.png')});}}
async function mutate(page:Page,code:string){await page.evaluate(code);await page.evaluate(()=>window.dispatchEvent(new Event('focus')));}

for(const width of [390,1280])test(`instant folder transfers summarize their actual route and confirmed states at ${width}px`,async({page,app})=>{
 await page.setViewportSize({width,height:844});await fixture(page);
 await page.addInitScript(()=>{const f=(window as any).transferFixture;f.downloads.length=0;
  f.state.backupCounts={queued:0,active:0,complete:16,waiting:0,blocked:0,failed:0};
  f.state.counts={queued:2,active:1,complete:18,waiting:1,blocked:0,failed:0};
  const job={source:'picked',sourceFolder:{id:'holidays',name:'Pictures/Holidays'},destination:{connectorId:'drive',parentId:'trips'},mime:'image/jpeg',size:1000,confirmedOffset:0,errorCode:null};
  f.jobs.splice(0,f.jobs.length,...['QUEUED','UPLOADING_PARTS','WAITING_CONSTRAINTS','COMPLETE','COMPLETE'].map((state,index)=>({...job,id:'instant-'+index,mediaKey:'picked:'+index,name:'Holiday-'+index+'.jpg',state,updatedAt:state==='COMPLETE'?5:1,confirmedOffset:state==='COMPLETE'?1000:state==='UPLOADING_PARTS'?250:0})));
  f.jobs.push(...Array.from({length:16},(_,index)=>({...job,id:'saved-backup-'+index,mediaKey:'external:'+index,source:'media',sourceFolder:{id:'camera',name:'Camera'},destination:{connectorId:null,parentId:'phone'},state:'COMPLETE',updatedAt:4,confirmedOffset:1000})));
 });
 await open(page,app);
 await page.route('**/api/device-sync/destinations*',route=>route.fulfill({json:{destinations:[{connectorId:'drive',name:'Travel drive'}],folders:[{id:'trips',name:'Trips',connectorId:'drive',parentId:null},{id:'phone',name:'My phone',connectorId:null,parentId:null}],nextCursor:null}}));
 await page.locator('.transfers-entry').click();const dialog=page.getByRole('dialog',{name:'Transfers'});
 const card=dialog.locator('.backup-transfer-card').filter({hasText:'Pictures/Holidays'});
 const captureSummary=async()=>{const dir='factory/evidence/transfer-summary-1022a/'+process.env.TRANSFER_SUMMARY_PHASE;mkdirSync(dir,{recursive:true});await page.screenshot({path:dir+'/'+width+'.png'});};
 if(process.env.TRANSFER_SUMMARY_PHASE==='before')await captureSummary();
 await expect(card).toBeVisible();await expect(card.getByText('Trips',{exact:true})).toBeVisible();
 await expect(card.locator('.transfer-counts strong')).toHaveText(['2','1','2']);
 if(process.env.TRANSFER_SUMMARY_PHASE==='after')await captureSummary();
 await expect(dialog.getByText('Camera',{exact:true})).toHaveCount(0);
 await expect(dialog.getByRole('region',{name:'Upload transfers'}).locator('.transfer-item')).toHaveCount(3);
 await mutate(page,"window.transferFixture.jobs[0].state='COMPLETE';window.transferFixture.jobs[0].confirmedOffset=1000;window.transferFixture.jobs[0].updatedAt=10;window.transferFixture.state.counts.queued=1;window.transferFixture.state.counts.complete=19");
 await expect(card.locator('.transfer-counts strong')).toHaveText(['1','1','3']);
 expect(await page.evaluate(()=>(window as any).transferFixture.calls.some((call:any)=>call.method==='listJobs'&&call.args.states[0]==='COMPLETE'&&call.args.updatedAfter===5))).toBe(true);
 await mutate(page,"window.transferFixture.jobs[1].state='COMPLETE';window.transferFixture.jobs[1].updatedAt=2;window.transferFixture.state.counts.active=0;window.transferFixture.state.counts.complete=20");
 await expect(card.locator('.transfer-counts strong')).toHaveText(['1','0','4']);
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
});

for(const width of [390,1280])test(`native transfers show filenames safely at ${width}px`,async({page,app})=>{
 await page.setViewportSize({width,height:844});await fixture(page);
 const name='IMG_20261018_family & friends <holiday>_'+'a'.repeat(90)+'.jpg';
 await page.addInitScript(({name})=>{const f=(window as any).transferFixture;f.jobs[0].name=name;f.jobs[1].name='Birthday.mp4';f.jobs.push({id:'unnamed',source:'media',name:null,mime:'image/jpeg',size:500,confirmedOffset:0,state:'QUEUED',errorCode:null});},{name});
 await open(page,app);await page.locator('.transfers-entry').click();const uploads=page.getByRole('region',{name:'Upload transfers'});
 await expect(uploads.locator('.transfer-item')).toHaveCount(3);
 const phase=process.env.TRANSFER_FILENAME_PHASE;
 if(phase){const dir=process.env.BACKUP_EVIDENCE_DIR||`factory/evidence/transfer-filenames-1018a/${phase}`;mkdirSync(dir,{recursive:true});await page.screenshot({path:`${dir}/${width}.png`});}
 await expect(uploads.locator('strong').filter({hasText:name})).toHaveText(name+' · 1,000 B');
 await expect(uploads.getByText('Birthday.mp4',{exact:true})).toBeVisible();
 await expect(uploads.getByText('Photo backup · 500 B',{exact:true})).toBeVisible();
 await expect(uploads.getByRole('progressbar',{name:'Upload '+name,exact:true})).toHaveAttribute('aria-valuenow','26');
 const title=uploads.locator('strong').filter({hasText:name});await expect(title).toHaveAttribute('title',name+' · 1,000 B');
 expect(await title.evaluate(el=>el.scrollWidth>el.clientWidth)).toBe(true);
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
 await mutate(page,"window.transferFixture.jobs[0].state='FAILED_RETRYABLE'");
 await uploads.getByRole('button',{name:'Retry '+name,exact:true}).click();await expect(uploads.getByRole('button',{name:'Retry '+name,exact:true})).toHaveCount(0);
 await uploads.getByRole('button',{name:'Cancel '+name,exact:true}).click();await expect(uploads.getByText(name,{exact:false})).toHaveCount(0);
 expect(await page.evaluate(()=>(window as any).transferFixture.calls.filter((c:any)=>c.method==='cancelJobs').map((c:any)=>c.args))).toEqual([{ids:['backup']}]);
});

test('Approved Backy and real transfers persist across navigation; sheet becomes desktop drawer',async({page,app})=>{
 await page.setViewportSize({width:390,height:844});await fixture(page);await open(page,app);const whale=page.locator('.transfers-entry');await expect(whale).toHaveAttribute('data-state','transferring');await expect(whale.locator('.status-line-text')).toHaveText(/^Backing up \d+ of \d+$|^Uploading \d+ of \d+$|^Backing up \d+$/);await expect(whale.locator('.status-line')).toHaveAttribute('data-sheen','');const tap=await whale.boundingBox();expect(tap!.width).toBeGreaterThanOrEqual(44);expect(tap!.height).toBeGreaterThanOrEqual(44);await capture(page,'01-mobile-entry');
 for(const label of ['Albums','Photos']){await page.getByRole('navigation',{name:'Main',exact:true}).getByRole('button',{name:label,exact:true}).click();await expect(page.locator('.transfers-entry')).toBeVisible();}
 await page.locator('.transfers-entry').click();const dialog=page.getByRole('dialog',{name:'Transfers'});await expect(dialog).toBeVisible();await expect(dialog.getByText('Camera',{exact:true})).toBeVisible();await expect(dialog.getByText('My phone',{exact:true})).toBeVisible();await expect(dialog.getByRole('progressbar',{name:'Overall upload progress'}).first()).toHaveAttribute('aria-valuenow','26');await expect(dialog.getByText('Video upload',{exact:true})).toBeVisible();await expect(dialog.getByRole('progressbar',{name:'Download holiday.jpg'})).toHaveAttribute('aria-valuenow','52');await capture(page,'02-mobile-sheet');
 const mobile=await dialog.boundingBox();expect(mobile!.width).toBe(390);expect(mobile!.y).toBeGreaterThan(0);expect(mobile!.y+mobile!.height).toBeCloseTo(844,0);
 await dialog.getByRole('button',{name:'Pause transfers',exact:true}).click();await expect(dialog.getByRole('button',{name:'Resume',exact:true})).toBeVisible();await dialog.getByRole('button',{name:'Resume',exact:true}).click();await expect(dialog.getByRole('button',{name:'Pause transfers',exact:true})).toBeVisible();
 await dialog.getByRole('button',{name:'Open notes.pdf'}).click();await dialog.getByRole('button',{name:'Cancel holiday.jpg'}).click();await expect(dialog.getByText('holiday.jpg',{exact:true})).toHaveCount(0);await dialog.getByRole('button',{name:'Cancel phone upload'}).click();
 const calls=await page.evaluate(()=>(window as any).transferFixture.calls);expect(calls.some((c:any)=>c.method==='listJobs'&&c.args.cursor==='page-2')).toBe(true);expect(calls.find((c:any)=>c.method==='openDownload').args).toEqual({id:'43'});expect(calls.find((c:any)=>c.method==='cancelJobs').args).toEqual({ids:['picked']});
 await page.setViewportSize({width:1280,height:900});const desktop=await dialog.boundingBox();expect(desktop!.width).toBe(420);expect(desktop!.x+desktop!.width).toBe(1280);expect(desktop!.height).toBe(900);await capture(page,'03-desktop-drawer');await page.keyboard.press('Escape');await expect(dialog).toHaveCount(0);await expect(page.locator('.transfers-entry')).toBeFocused();await capture(page,'07-desktop-entry');expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
});
test('happy is always static; reduced motion stops Backy motion and status failures stay visible',async({page,app})=>{
 await fixture(page);await open(page,app);const whale=page.locator('.transfers-entry'),line=whale.locator('.status-line');await expect(line).toBeVisible();
 await mutate(page,"window.transferFixture.state.counts={queued:0,active:0,complete:248,waiting:0,blocked:0,failed:0};window.transferFixture.downloads.length=0");await expect(whale).toHaveAttribute('data-state','idle');await expect(whale).toHaveAttribute('aria-label','Transfers: Backup is up to date');await expect(line).not.toHaveAttribute('data-sheen',/.*/);
 // Finished transfers rest as the Transfers icon, completely still.
 await whale.evaluate(node=>Promise.all(node.getAnimations({subtree:true}).map(animation=>animation.finished)));const before=await whale.screenshot();await page.waitForTimeout(600);expect(await whale.screenshot()).toEqual(before);await capture(page,'04-happy-static');
 await page.emulateMedia({reducedMotion:'reduce'});await mutate(page,"window.transferFixture.state.counts.waiting=1");await expect(whale).toHaveAttribute('data-state','waiting');await expect(line).not.toHaveAttribute('data-sheen',/.*/);await capture(page,'05-waiting');
 await mutate(page,"window.transferFixture.state.counts.failed=1");await expect(whale).toHaveAttribute('data-state','attention');await expect(line).toHaveText('1 failed');await expect(line).not.toHaveAttribute('data-sheen',/.*/);await capture(page,'06-attention');
 await mutate(page,"window.transferFixture.failRead=true");await page.locator('.transfers-entry').click();await expect(page.getByRole('alert')).toContainText('Status unavailable');await expect(whale).toHaveAttribute('data-state','attention');
 await mutate(page,"window.transferFixture.failRead=false;window.transferFixture.failAction=true");await page.getByRole('button',{name:'Pause transfers',exact:true}).click();await expect(page.getByRole('alert')).toContainText('Action unavailable');expect(await page.evaluate(()=>(window as any).transferFixture.state.settings.paused)).toBe(false);
});
test('browser upload is capped before commit and browser downloads report the handoff honestly',async({page,app})=>{
 await open(page,app);await expect(page.locator('.transfers-entry')).toHaveAttribute('data-state','idle');let finish:()=>void=()=>{};const blocked=new Promise<void>(resolve=>finish=resolve);let reached=false;
 await page.route('**/api/uploads/*/complete*',async route=>{reached=true;await blocked;await route.continue();});
 await page.locator('input[type=file]').first().setInputFiles({name:'transfer.txt',mimeType:'text/plain',buffer:Buffer.from('synthetic transfer fixture')});await expect.poll(()=>reached).toBe(true);await expect(page.locator('.transfers-entry')).toHaveAttribute('data-state','transferring');await page.locator('.transfers-entry').click();const dialog=page.getByRole('dialog',{name:'Transfers'});await expect(dialog.getByRole('progressbar',{name:'Upload transfer.txt'})).toHaveAttribute('aria-valuenow','99');finish();await expect(dialog.getByText(/Uploaded/)).toBeVisible();await expect(page.locator('.transfers-entry')).toHaveAttribute('data-state','idle');await page.keyboard.press('Escape');
 // Uploads from Photos land in the Uploads folder (Phase 3), so look across every folder.
 const response=await page.request.get(app+'/api/entries?view=recent&connector=all');const entry=(await response.json()).entries.find((e:any)=>e.name==='transfer.txt');await page.evaluate((id)=>{const a=document.createElement('a');a.href='/api/entries/'+id+'/download';a.download='transfer.txt';document.body.append(a);a.click();a.remove();},entry.id);await page.locator('.transfers-entry').click();await expect(dialog.getByText('Handed to your browser. Check its Downloads for progress.')).toBeVisible();await expect(dialog.getByRole('progressbar',{name:'Download transfer.txt'})).toHaveCount(0);
});

test('browser upload retries transient completion and forwards a private phase summary',async({page,app})=>{
  await open(page,app);let completes=0,hiddenBeforeCommit=false;const diagnostics:any[]=[];
  await page.route('**/api/uploads/*/complete*',async route=>{
    completes++;
    if(completes===1){const listing=await page.request.get(app+'/api/entries');hiddenBeforeCommit=!(await listing.json()).entries.some((entry:any)=>entry.name==='diagnostic-upload.txt');return route.fulfill({status:503,json:{error:'Temporary fixture failure'}});}
    await route.continue();
  });
  await page.route('**/api/diagnostics/media',async route=>{const body=route.request().postDataJSON(),response=await route.fetch();expect(response.status()).toBe(202);diagnostics.push(...body.events);await route.fulfill({response});});
  await page.locator('input[type=file]').first().setInputFiles({name:'diagnostic-upload.txt',mimeType:'text/plain',buffer:Buffer.from('synthetic upload diagnostics')});
  await expect(page.locator('.transfers-entry')).toHaveAttribute('aria-label','Transfers: Transfers complete');expect(completes).toBe(2);expect(hiddenBeforeCommit).toBe(true);
  await expect.poll(()=>diagnostics.some(event=>event.stage==='upload_summary')).toBe(true);
  const summary=diagnostics.find(event=>event.stage==='upload_summary');expect(summary).toMatchObject({bytes:Buffer.byteLength('synthetic upload diagnostics'),kind:'other',chunkCount:1,outcome:'completed'});expect(summary.hashTotalMs).toBeGreaterThanOrEqual(0);expect(summary.relayTotalMs).toBeGreaterThanOrEqual(0);expect(summary.commitMs).toBeGreaterThanOrEqual(1000);
  const encoded=JSON.stringify(diagnostics);for(const forbidden of ['diagnostic-upload.txt','transfers@example.test','http://','cookie','authorization'])expect(encoded).not.toContain(forbidden);
});

test('header status line opens Transfers on every signed-in page even when native status fails',async({page,app})=>{
 await fixture(page);await page.addInitScript(()=>{(window as any).transferFixture.failRead=true;});await open(page,app);
 for(const width of [320,1280]){
  await page.setViewportSize({width,height:844});
  for(const route of ['library','albums','search','account','device-backup','storage','recent','shares','received','connectors','users','trash','activity','operations','inbox']){
   await page.goto(app+'/'+route);const whale=page.locator('.app-page-header .transfers-entry');await expect(whale).toBeVisible();await expect(page.locator('.transfer-state-badge.attention')).toBeVisible();
   expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
   await whale.click();const panel=page.getByRole('dialog',{name:'Transfers'});await expect(panel).toBeVisible();await expect(panel.getByRole('alert')).toContainText('Status unavailable');
   await panel.getByRole('button',{name:'Close transfers'}).click();await expect(panel).toHaveCount(0);await expect(whale).toBeFocused();
  }
 }
});

for(const method of ['listDownloads','listJobs'])test('stopped native '+method+' responses show an error without breaking the whale panel',async({page,app})=>{
 const errors:string[]=[];page.on('pageerror',error=>errors.push(error.message));
 await fixture(page);await page.addInitScript(({method})=>{const f=(window as any).transferFixture;f.ignoredRead=method;f.state.enrolled=false;f.state.stopped=true;f.state.lastErrorCode='DEVICE_ORIGIN_DENIED';},{method});
 await open(page,app);await page.locator('.transfers-entry').click();const panel=page.getByRole('dialog',{name:'Transfers'});
 await expect(panel).toBeVisible();await expect(panel.getByRole('alert')).toContainText('This app cannot reach that openBacky address.');await expect(page.locator('.transfers-entry')).toHaveAttribute('data-state','attention');
 await expect(panel.getByText(method==='listDownloads'?'No downloads in progress.':'holiday.jpg',{exact:true})).toBeVisible();await expect(panel.getByText('No uploads in progress.')).toBeVisible();await panel.getByRole('button',{name:'Close transfers'}).click();await expect(panel).toHaveCount(0);
 // Updated APKs reject failed reads; older APKs resolve a command-shaped object.
 await page.evaluate(method=>{const f=(window as any).transferFixture;f.ignoredRead='';f.rejectRead=method;},method);
 await page.locator('.transfers-entry').click();await expect(panel).toBeVisible();await panel.getByRole('button',{name:'Try again',exact:true}).click();await expect(panel.getByRole('alert')).toContainText('This app cannot reach that openBacky address.');
 // Recovery clears the error and repopulates the arrays without a reload.
 await page.evaluate(()=>{const f=(window as any).transferFixture;f.rejectRead='';f.state.enrolled=true;f.state.stopped=false;f.state.lastErrorCode=null;});
 await panel.getByRole('button',{name:'Try again',exact:true}).click();await expect(panel.getByRole('alert')).toHaveCount(0);await expect(panel.getByText('holiday.jpg',{exact:true})).toBeVisible();await expect(panel.getByText('Video upload',{exact:true})).toBeVisible();expect(errors).toEqual([]);
});

for(const width of [390,1280])test(`automatic backups appear in Uploads with progress and individual cancellation at ${width}px`,async({page,app})=>{
 await page.setViewportSize({width,height:844});await fixture(page);
 await page.addInitScript(()=>{const f=(window as any).transferFixture;f.jobs.splice(1);f.jobs.push({id:'missing',source:'media',mime:'video/mp4',size:1048576,confirmedOffset:0,state:'FAILED_PERMANENT',errorCode:'MEDIA_UNAVAILABLE'});});
 await open(page,app);await page.locator('.transfers-entry').click();const dialog=page.getByRole('dialog',{name:'Transfers'}),uploads=dialog.getByRole('region',{name:'Upload transfers'});
 if(process.env.BACKUP_TRANSFER_PHASE==='before'){mkdirSync('factory/evidence/backup-transfers-1012a/before',{recursive:true});await page.screenshot({path:`factory/evidence/backup-transfers-1012a/before/${width}.png`});}
 await expect(uploads.getByText('No uploads in progress.')).toHaveCount(0);
 await expect(uploads.getByRole('progressbar',{name:'Backup Photo 1'})).toHaveAttribute('aria-valuenow','26');
 await expect(uploads.getByText(/no longer available/)).toBeVisible();
 await expect(uploads.getByRole('button',{name:'Retry backup Video 2',exact:true})).toBeVisible();
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
 if(process.env.BACKUP_TRANSFER_PHASE==='after'){mkdirSync('factory/evidence/backup-transfers-1012a/after',{recursive:true});await page.screenshot({path:`factory/evidence/backup-transfers-1012a/after/${width}.png`});}
 await uploads.getByRole('button',{name:'Cancel backup Photo 1',exact:true}).click();await expect(uploads.locator('.transfer-item')).toHaveCount(1);
 await uploads.getByRole('button',{name:'Cancel backup Video 1',exact:true}).click();await expect(uploads.getByText('No uploads in progress.')).toBeVisible();
 expect(await page.evaluate(()=>(window as any).transferFixture.calls.filter((c:any)=>c.method==='cancelJobs').map((c:any)=>c.args))).toEqual([{ids:['backup']},{ids:['missing']}]);
});

test('overall upload progress retains completed bytes between files and reopening',async({page,app})=>{
 await page.setViewportSize({width:390,height:844});await fixture(page);
 await page.addInitScript(()=>{
  const f=(window as any).transferFixture;f.downloads.length=0;
  const counts={queued:1,active:1,complete:1,waiting:0,blocked:0,failed:0};
  const totals={counts,totalFiles:3,totalBytes:3000,confirmedBytes:1000};
  f.state.uploadProgress={...totals,batchId:'persistent',groups:[{...totals,source:'picked',sourceFolder:{id:'camera',name:'Camera'},destination:{connectorId:null,parentId:'phone'}}]};
 });
 await open(page,app);await page.locator('.transfers-entry').click();
 const dialog=page.getByRole('dialog',{name:'Transfers'}),bar=dialog.getByRole('progressbar',{name:'Overall upload progress'});
 await expect(bar).toHaveAttribute('aria-valuenow','33');await expect(dialog.getByText('1 of 3 files uploaded · 2 remaining',{exact:true})).toBeVisible();
 await mutate(page,`const p=window.transferFixture.state.uploadProgress;p.confirmedBytes=2000;p.counts.complete=2;p.counts.queued=0;p.groups[0].confirmedBytes=2000;`);
 await expect(bar).toHaveAttribute('aria-valuenow','66');
 await page.getByRole('button',{name:'Close transfers'}).click();await page.locator('.transfers-entry').click();
 await expect(bar).toHaveAttribute('aria-valuenow','66');await expect(dialog.getByText('2 of 3 files uploaded · 1 remaining',{exact:true})).toBeVisible();
 await capture(page,'overall-upload-progress');
});
