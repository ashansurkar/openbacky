import {test as base,expect,type Page} from '@playwright/test';
import {spawn,type ChildProcess} from 'node:child_process';
import {mkdtempSync,rmSync,mkdirSync,appendFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import sharp from 'sharp';
import {randomUUID} from 'node:crypto';
import {DEFAULT_SYNC_SETTINGS,EMPTY_COUNTS,WEB_CAPABILITIES} from '../../src/lib/native-sync-contract';

const test=base.extend<{app:string}>({app:async({},use)=>{
 const directory=mkdtempSync(join(tmpdir(),'openbacky-preview-back-'));let child:ChildProcess|undefined;
 try{
  child=spawn('bun',['server/index.ts'],{env:{...process.env,DATA_DIR:directory,HOST:'127.0.0.1',PORT:'0',PUBLIC_ORIGIN:'',SETUP_TOKEN:'preview-back-fixture-long-enough-key'},stdio:['ignore','pipe','pipe']});
  const url=await new Promise<string>((resolve,reject)=>{let logs='';const timer=setTimeout(()=>reject(Error(logs)),10000);child!.stderr!.on('data',d=>logs+=d);child!.stdout!.on('data',d=>{const match=/listening on 127.0.0.1:(\d+)/.exec(String(d));if(match){clearTimeout(timer);resolve('http://127.0.0.1:'+match[1]);}});child!.once('error',reject);child!.once('exit',()=>{clearTimeout(timer);reject(Error(logs));});});
  mkdirSync(evidence,{recursive:true});appendFileSync(join(evidence,'fixtures.txt'),`PID ${child.pid}; URL ${url}; DATA_DIR ${directory}\n`);await use(url);
 }finally{if(child&&child.exitCode===null&&child.signalCode===null)await new Promise<void>(resolve=>{child!.once('exit',resolve);child!.kill('SIGTERM');});rmSync(directory,{recursive:true,force:true});}
}});
test.use({serviceWorkers:'block'});
const evidence='factory/evidence/library-back-history-1030a/'+(process.env.UI_EVIDENCE_PHASE||'after');

async function phone(page:Page){
 await page.addInitScript(({settings,counts,capabilities})=>{
  const w=window as any;w.androidBridge={};w.phoneBack=[];w.phoneExits=0;
  const methods=['getCapabilities','getStatus','listJobs','listDownloads','completeEnrollment','signOut'];
  w.Capacitor={PluginHeaders:[
   {name:'NativeSync',methods:[...methods.map(name=>({name,rtype:'promise'})),{name:'addListener',rtype:'callback'},{name:'removeListener',rtype:'promise'}]},
   {name:'App',methods:[{name:'getLaunchUrl',rtype:'promise'},{name:'exitApp',rtype:'promise'},{name:'addListener',rtype:'callback'},{name:'removeListener',rtype:'promise'}]},
   {name:'SystemBars',methods:[{name:'setStyle',rtype:'promise'}]},
  ],nativeCallback:(plugin:string,method:string,options:any,listener:unknown)=>{
   if(plugin==='App'&&method==='addListener'&&options?.eventName==='backButton'&&typeof listener==='function')w.phoneBack.push(listener);
   return Promise.resolve('listener');
  },nativePromise:async(plugin:string,method:string)=>{
   if(plugin==='NativeSync'&&method==='getCapabilities')return {...capabilities,nativeSync:true,platform:'android',pickedUpload:false};
   if(plugin==='NativeSync'&&method==='getStatus')return {enrolled:false,origin:null,deviceSessionId:null,settings,permission:{images:'none',videos:'none',notifications:'denied',limitedAccess:false},counts,backupCounts:counts,lastRunAt:null,lastErrorCode:null,stopped:false};
   if(plugin==='NativeSync'&&method==='listJobs')return {jobs:[],nextCursor:null};
   if(plugin==='NativeSync'&&method==='listDownloads')return {downloads:[]};
   if(plugin==='App'&&method==='exitApp')w.phoneExits++;
   return {};
  }};
 },{settings:DEFAULT_SYNC_SETTINGS,counts:EMPTY_COUNTS,capabilities:WEB_CAPABILITIES});
}
async function pressPhoneBack(page:Page){
 await expect.poll(()=>page.evaluate(()=>(window as any).phoneBack.length)).toBeGreaterThan(0);
 await page.evaluate(()=>{for(const listener of [...(window as any).phoneBack])listener({canGoBack:true});});
}
async function signIn(page:Page,app:string){
 const setup=await page.request.post(app+'/api/auth/setup',{headers:{'X-Openbacky':'1'},data:{email:'preview-back@example.test',password:'preview-back-password',setupToken:'preview-back-fixture-long-enough-key'}});
 expect(setup.ok()).toBe(true);
}

// Photos and Files are bar tabs on phones and sit under Library in the sidebar (Phase 9).
async function navigation(page:Page,name:'Photos'|'Files'|'Albums'){
 const mobile=page.viewportSize()!.width<=720;
 await page.getByRole('navigation',{name:mobile?'Main':'Main navigation',exact:true}).getByRole(mobile?'button':'link',{name,exact:true}).click();
}
async function libraryView(page:Page,pathname:string,mode='media'){
 await expect.poll(()=>new URL(page.url()).pathname).toBe(pathname);
 if(mode==='media')await expect(page.getByRole('heading',{name:'Photos',level:1})).toBeVisible();
 else await expect(page.getByRole('tab',{name:mode==='documents'?'Documents':'All files',exact:true})).toHaveAttribute('aria-selected','true');
 await expect(page.locator('.library-update-status')).toHaveText('');
}

// Android navigation principles: Photos is the start destination. Phone Back goes up one level
// inside a tab, from any other tab's root to Photos, and exits on Photos; it never retraces history.
test('phone back goes up the folders, then to Photos, then exits',async({page,app},info)=>{
 await page.setViewportSize({width:390,height:844});await phone(page);await signIn(page,app);
 const create=async(name:string,parent?:string)=>{const response=await page.request.post(app+'/api/folders',{headers:{'X-Openbacky':'1'},data:{name,parent}});expect(response.ok()).toBe(true);return (await response.json()).entry.id as string;};
 const folder=await create('Folder A'),nested=await create('Folder B',folder);
 await page.goto(app+'/albums');await expect(page.getByRole('heading',{name:'Albums',exact:true})).toBeVisible();await navigation(page,'Photos');await libraryView(page,'/library');
 await navigation(page,'Albums');await navigation(page,'Files');await libraryView(page,'/library','files');
 await page.getByRole('tab',{name:'Documents',exact:true}).click();await libraryView(page,'/library','documents');
 await page.getByRole('tab',{name:'All files',exact:true}).click();await libraryView(page,'/library','files');
 await page.getByTitle('Open Folder A',{exact:true}).click();await libraryView(page,'/library/'+folder,'files');const parent=page.url();
 await page.getByTitle('Open Folder B',{exact:true}).click();await libraryView(page,'/library/'+nested,'files');
 await pressPhoneBack(page);await page.screenshot({path:join(evidence,info.project.name+'-phone-back-from-nested.png'),animations:'disabled'});await libraryView(page,'/library/'+folder,'files');
 // Going up keeps the location but resets the folder's view choices such as grouping (native-back-navigation.test.ts).
 const withoutView=(address:string)=>{const url=new URL(address);for(const key of ['group','sort','direction','layout'])url.searchParams.delete(key);return url.href;};expect(withoutView(page.url())).toBe(withoutView(parent));expect(new URL(page.url()).searchParams.has('group')).toBe(false);
 await pressPhoneBack(page);await libraryView(page,'/library','files');
 // The Files root keeps the folder's storage location (native-back-navigation.test.ts), here OpenBacky storage.
 expect(Object.fromEntries(new URL(page.url()).searchParams)).toEqual({storage:'managed',mode:'files'});
 // The Files root is a tab root: Back skips the Documents toggle, Albums and the first Albums visit.
 await pressPhoneBack(page);await libraryView(page,'/library');expect(page.url()).toBe(app+'/library');
 expect(await page.evaluate(()=>(window as any).phoneExits)).toBe(0);
 await pressPhoneBack(page);await expect.poll(()=>page.evaluate(()=>(window as any).phoneExits)).toBe(1);
});

test('browser back retraces folders but not every tab switch',async({page,app})=>{
 await page.setViewportSize({width:1280,height:844});await signIn(page,app);
 const create=async(name:string,parent?:string)=>{const response=await page.request.post(app+'/api/folders',{headers:{'X-Openbacky':'1'},data:{name,parent}});expect(response.ok()).toBe(true);return (await response.json()).entry.id as string;};
 const folder=await create('Folder A'),nested=await create('Folder B',folder);
 await page.goto(app+'/library');await libraryView(page,'/library');
 // Leaving Photos adds one entry, and switching from the Albums root to Files replaces it.
 await navigation(page,'Albums');await expect(page).toHaveURL(app+'/albums');
 await navigation(page,'Files');await libraryView(page,'/library','files');
 await page.getByRole('tab',{name:'Documents',exact:true}).click();await libraryView(page,'/library','documents');
 await page.getByRole('tab',{name:'All files',exact:true}).click();await libraryView(page,'/library','files');const root=page.url();
 await page.getByTitle('Open Folder A',{exact:true}).click();await libraryView(page,'/library/'+folder,'files');const parent=page.url();
 await page.getByTitle('Open Folder B',{exact:true}).click();await libraryView(page,'/library/'+nested,'files');
 await page.goBack();await libraryView(page,'/library/'+folder,'files');expect(page.url()).toBe(parent);
 await page.goBack();await libraryView(page,'/library','files');expect(page.url()).toBe(root);
 await page.goBack();await libraryView(page,'/library','documents');await page.goBack();await libraryView(page,'/library','files');
 // Albums was replaced by Files, so the next entry back is Photos.
 await page.goBack();await libraryView(page,'/library');
 await page.goForward();await libraryView(page,'/library','files');
 // Photos from another tab steps back onto Photos' own entry instead of adding one.
 await navigation(page,'Albums');await expect(page).toHaveURL(app+'/albums');await navigation(page,'Photos');await libraryView(page,'/library');
 await page.goForward();await expect(page).toHaveURL(app+'/albums');
});

test('phone back from Files after a reload goes to Photos, then exits',async({page,app})=>{
 await page.setViewportSize({width:390,height:844});await phone(page);await signIn(page,app);await page.goto(app+'/library?mode=files');await libraryView(page,'/library','files');
 await page.getByRole('tab',{name:'Documents',exact:true}).click();await libraryView(page,'/library','documents');await page.reload();await libraryView(page,'/library','documents');
 await pressPhoneBack(page);await libraryView(page,'/library');expect(page.url()).toBe(app+'/library');
 await pressPhoneBack(page);await expect.poll(()=>page.evaluate(()=>(window as any).phoneExits)).toBe(1);
});

test('phone back from a deep-linked album goes to Albums, then Photos, then exits',async({page,app})=>{
 await page.setViewportSize({width:390,height:844});await phone(page);await signIn(page,app);
 const created=await page.request.post(app+'/api/albums',{headers:{'X-Openbacky':'1'},data:{title:'Deep link'}}),{album}=await created.json();
 await page.goto(app+'/albums/'+album.id);await expect(page.getByRole('heading',{name:'Deep link',level:1})).toBeVisible();
 await pressPhoneBack(page);await expect(page).toHaveURL(app+'/albums');await expect(page.getByRole('heading',{name:'Albums',exact:true})).toBeVisible();
 await pressPhoneBack(page);await libraryView(page,'/library');
 expect(await page.evaluate(()=>(window as any).phoneExits)).toBe(0);
 await pressPhoneBack(page);await expect.poll(()=>page.evaluate(()=>(window as any).phoneExits)).toBe(1);
});

test('phone back on a direct Library link falls back home without revisiting login history',async({page,app})=>{
 await page.setViewportSize({width:390,height:844});await phone(page);await signIn(page,app);await page.goto(app+'/login');await page.goto(app+'/library?mode=files');await libraryView(page,'/library','files');
 await pressPhoneBack(page);await expect(page).toHaveURL(app+'/library');await libraryView(page,'/library');await pressPhoneBack(page);await expect.poll(()=>page.evaluate(()=>(window as any).phoneExits)).toBe(1);
});

test('phone back closes an album preview and slideshow before leaving the album',async({page,app})=>{
 await page.setViewportSize({width:390,height:844});await phone(page);await signIn(page,app);
 const created=await page.request.post(app+'/api/albums',{headers:{'X-Openbacky':'1'},data:{title:'Wiggles'}}),{album}=await created.json();
 const photo={id:randomUUID(),owner:album.owner,name:'wiggles.png',size:67,kind:'file',mime:'image/png',preview_kind:'image',created:Date.now(),media_width:40,media_height:30};
 const poster=await sharp({create:{width:40,height:30,channels:3,background:'#507762'}}).png().toBuffer();
 await page.route('**/api/albums/'+album.id+'**',route=>{
  const url=new URL(route.request().url());
  if(url.pathname.endsWith('/thumbnail'))return route.fulfill({contentType:'image/png',body:poster});
  if(route.request().method()!=='GET'||url.pathname.includes('/items/'))return route.continue();
  return route.fulfill({json:{album:{...album,permission:'OWNER',allow_download:true},entries:[photo],contributors:[],contributorCount:0,nextCursor:null}});
 });
 await page.goto(app+'/albums/'+album.id);
 await page.getByRole('button',{name:'Preview wiggles.png',exact:true}).click();
 const viewer=page.locator('.media-viewer');
 await expect(viewer).toBeVisible();
 await page.getByRole('button',{name:'More actions',exact:true}).click();await page.getByRole('button',{name:'Start slideshow',exact:true}).click();
 await expect(viewer).toHaveClass(/presenting/);
 await pressPhoneBack(page);
 await expect(viewer).toBeVisible();
 await expect(viewer).not.toHaveClass(/presenting/);
 expect(new URL(page.url()).pathname).toBe('/albums/'+album.id);
 await pressPhoneBack(page);
 await expect(viewer).toHaveCount(0);
 await expect(page.getByRole('heading',{name:'Wiggles',level:1})).toBeVisible();
 expect(new URL(page.url()).pathname).toBe('/albums/'+album.id);
});

test('phone back closes a library preview without opening Albums',async({page,app})=>{
 await page.setViewportSize({width:390,height:844});await phone(page);await signIn(page,app);
 const entry={id:randomUUID(),name:'library.png',kind:'file',preview_kind:'image',mime:'image/png',size:80,created:Date.now(),modified:Date.now(),parent:null,media_width:40,media_height:30};
 const poster=await sharp({create:{width:40,height:30,channels:3,background:'#87b9cb'}}).webp().toBuffer();
 await page.route(url=>['/api/entries','/api/library-feed'].includes(url.pathname),route=>route.fulfill({json:{entries:[entry],nextCursor:null,breadcrumbs:[],limit:100}}));
 await page.route('**/api/entries/*/thumbnail*',route=>route.fulfill({contentType:'image/webp',body:poster}));
 await page.route('**/api/entries/*/media',route=>route.fulfill({json:{status:'ready',width:40,height:30}}));
 await page.goto(app+'/library');
 await page.getByRole('button',{name:'Preview library.png',exact:true}).click();
 await expect(page.locator('.media-viewer')).toBeVisible();
 await pressPhoneBack(page);
 await expect(page.locator('.media-viewer')).toHaveCount(0);
 await expect(page.getByRole('button',{name:'Preview library.png',exact:true})).toBeVisible();
 expect(new URL(page.url()).pathname).toBe('/library');
});
