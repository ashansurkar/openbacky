import {test as base,expect,type Page} from '@playwright/test';
import {spawn,type ChildProcess} from 'node:child_process';
import {mkdtempSync,rmSync,mkdirSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {DEFAULT_SYNC_SETTINGS,EMPTY_COUNTS} from '../../src/lib/native-sync-contract';
const evidence='factory/evidence/notification-copy-1028a';
const test=base.extend<{app:string}>({app:async({},use)=>{
 const dir=mkdtempSync(join(tmpdir(),'openbacky-inbox-test-'));let child:ChildProcess|undefined;
 try{
  child=spawn('bun',['server/index.ts'],{env:{...process.env,DATA_DIR:dir,HOST:'127.0.0.1',PORT:'0',PUBLIC_ORIGIN:'',SETUP_TOKEN:'inbox-synthetic-fixture-long-enough-key'},stdio:['ignore','pipe','pipe']});
  const app=await new Promise<string>((resolve,reject)=>{let logs='';const timer=setTimeout(()=>reject(Error(logs)),10000);child!.stderr!.on('data',d=>logs+=d);child!.stdout!.on('data',d=>{const match=/listening on 127.0.0.1:(\d+)/.exec(String(d));if(match){clearTimeout(timer);resolve('http://127.0.0.1:'+match[1]);}});child!.once('exit',()=>{clearTimeout(timer);reject(Error(logs));});});
  await use(app);
 }finally{if(child&&child.exitCode===null&&child.signalCode===null)await new Promise<void>(resolve=>{child!.once('exit',()=>resolve());child!.kill('SIGTERM');});rmSync(dir,{recursive:true,force:true});}
}});
test.use({serviceWorkers:'block',timezoneId:'Pacific/Auckland'});
type Item={id:number;revision:number;kind:string;count:number;message:string;title:string;path:string|null;created:number;read:boolean};
async function fixture(page:Page,count=65){
 const stamp=Date.now(),items:Item[]=Array.from({length:count},(_,i)=>({id:count-i,revision:1,kind:i>0&&i%4===0?'private-share':'contribution',count:i===0?20:1,message:i===0?'Alex added 20 photos':i%4===0?'Sam shared something with you':'Alex added a photo '+(i+1),title:i===0?'Weekend trip':'Family album '+(i+1),path:'/albums/fictional-album',created:stamp-i*3600000,read:false}));
 const state={items,failRead:false,bulk:[] as number[],gets:0};
 await page.route('**/api/**',async route=>{
  const u=new URL(route.request().url()),path=u.pathname;let json:any={};
  if(path==='/api/auth/status')json={authProvider:'magic',setupRequired:false,user:{id:'fictional-owner',email:'fictional@example.test',displayName:'Fictional user',username:'fictional',role:'ADMIN',onboardingComplete:true}};
  else if(path==='/api/notifications'&&route.request().method()==='GET'){state.gets++;const cursor=u.searchParams.get('cursor')?.split(':').map(Number),limit=Number(u.searchParams.get('limit')||30),rows=[...state.items].sort((a,b)=>b.created-a.created||b.id-a.id).filter(row=>!cursor||row.created<cursor[0]||row.created===cursor[0]&&row.id<cursor[1]);json={notifications:rows.slice(0,limit),unread:state.items.filter(row=>!row.read).length,nextCursor:rows.length>limit?rows[limit-1].created+':'+rows[limit-1].id:null};}
  else if(path.startsWith('/api/notifications/')&&route.request().method()==='POST'){
   if(state.failRead){await route.fulfill({status:503,json:{error:'Read state could not be saved.'}});return;}
   const pairs=path==='/api/notifications/read'?(u.searchParams.get('items')||'').split(',').map(pair=>pair.split(':').map(Number)):[[Number(path.split('/')[3]),Number(u.searchParams.get('revision'))]];
   const marked=state.items.filter(row=>!row.read&&pairs.some(([id,revision])=>row.id===id&&row.revision===revision));marked.forEach(row=>row.read=true);if(path==='/api/notifications/read')state.bulk.push(...marked.map(row=>row.id));json={ok:true,readIds:marked.map(row=>row.id),unread:state.items.filter(row=>!row.read).length};
  }else if(path==='/api/connectors')json={connectors:[]};else if(path==='/api/storage')json={used:0,quota:100000,maxUpload:10000,files:0};else if(path==='/api/entries')json={entries:[],breadcrumbs:[],nextCursor:null};else if(path==='/api/uploads')json={uploads:[]};else if(path==='/api/batches')json={batches:[]};else if(path==='/api/organization/tags')json={tags:[]};else if(path==='/api/push')json={configured:false,subscriptions:[]};else if(path==='/api/device-sessions')json={deviceSessions:[],nativePush:{available:true,provider:'fcm',mode:'hosted-fcm',reason:null}};
  await route.fulfill({json});
 });
 return state;
}
test('marking visible entries preserves pagination and does not read unseen older entries',async({page,app})=>{
 const state=await fixture(page);await page.goto(app+'/inbox');const rows=page.locator('.inbox article');await expect(rows).toHaveCount(30);
 await page.getByRole('button',{name:'Load older activity'}).click();await expect(rows).toHaveCount(60);
 await rows.nth(40).getByRole('button',{name:/^Mark read:/}).click();await expect(rows).toHaveCount(60);expect(state.items[40].read).toBe(true);
 await page.getByRole('button',{name:'Mark visible as read'}).click();await expect(page.locator('.inbox-summary')).toHaveText('5 unread');await expect(rows).toHaveCount(60);
 expect(state.bulk).toHaveLength(59);expect(state.items.slice(60).every(row=>!row.read)).toBe(true);
 await page.getByRole('button',{name:'Refresh Inbox'}).click();await expect(rows).toHaveCount(60);await page.getByRole('button',{name:'Load older activity'}).click();await expect(rows).toHaveCount(65);
 await page.getByRole('button',{name:'Unread',exact:true}).click();await expect(rows).toHaveCount(5);
});
test('read failures preserve unread state and stale revisions cannot read a newer batch',async({page,app})=>{
 const state=await fixture(page,1);await page.goto(app+'/inbox');const row=page.locator('.inbox article');await expect(row).toHaveCount(1);
 state.failRead=true;await row.getByRole('button',{name:/^Mark read:/}).click();await expect(page.getByRole('alert')).toHaveText('Read state could not be saved.');await expect(row).toHaveClass(/unread/);
 state.failRead=false;state.items[0]={...state.items[0],revision:2,count:21,message:'Alex added 21 photos'};
 await row.getByRole('button',{name:/Open content/}).click();await expect(page).toHaveURL(app+'/inbox');await expect(row.getByText('Alex added 21 photos')).toBeVisible();await expect(row).toHaveClass(/unread/);
});
for(const [name,viewport] of [['desktop',{width:1280,height:900}],['mobile',{width:390,height:844}]] as const)test(name+': compact activity has readable times, accessible actions and no overflow',async({page,app})=>{
 await page.setViewportSize(viewport);const state=await fixture(page,35);await page.goto(app+'/inbox');const row=page.locator('.inbox article').first();await expect(row.getByText('Alex added 20 photos')).toBeVisible();
 await expect(page.locator('.day-heading').first()).toHaveText('Today');const time=row.locator('time');expect(await time.textContent()).toMatch(/\d.*:\d{2}/);expect(await time.getAttribute('title')).toMatch(/\d/);
 expect((await row.getByRole('button',{name:/^Mark read:/}).boundingBox())!.height).toBeGreaterThanOrEqual(44);expect((await row.boundingBox())!.y-(await page.locator('.inbox').boundingBox())!.y).toBeLessThanOrEqual(180);
 state.items[0].title='A very long album title with many words to check that the activity wraps correctly on small screens';await page.getByRole('button',{name:'Refresh Inbox'}).click();await expect(row.getByText(state.items[0].title)).toBeVisible();
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBe(true);state.items[0].title='Weekend trip';await page.getByRole('button',{name:'Refresh Inbox'}).click();
 await expect(row.getByText('Weekend trip')).toBeVisible();mkdirSync(evidence,{recursive:true});await page.screenshot({path:join(evidence,'after-'+name+'.png'),animations:'disabled'});
});
test('phone toolbar reflows with larger text and the loading placeholder spans the page',async({page,app})=>{
 await page.setViewportSize({width:412,height:915});await fixture(page,3);let hold=true,release=()=>{};
 await page.route('**/api/notifications?*',route=>hold?new Promise<void>(resolve=>release=()=>{hold=false;void route.fallback();resolve();}):route.fallback());
 await page.goto(app+'/inbox');await page.addStyleTag({content:'html{font-size:125%!important}'});const skeleton=page.locator('.content-skeleton');await expect(skeleton).toBeVisible();
 expect(Math.abs((await skeleton.boundingBox())!.width-(await page.locator('.inbox').boundingBox())!.width)).toBeLessThanOrEqual(1);await expect(page.getByRole('button',{name:'Mark visible as read'})).toHaveCount(0);
 const toolbar=()=>page.evaluate(()=>{const f=document.querySelector('.inbox-filters')!.getBoundingClientRect(),lines=[...document.querySelectorAll('.inbox-filters button')].map(b=>{const r=document.createRange();r.selectNodeContents(b);return r.getClientRects().length;});
  return {lines,overlap:[...document.querySelectorAll('.inbox-toolbar>button')].some(b=>{const r=b.getBoundingClientRect();return r.left<f.right&&f.left<r.right&&r.top<f.bottom&&f.top<r.bottom;}),overflow:document.documentElement.scrollWidth>innerWidth};});
 expect(await toolbar()).toEqual({lines:[1,1],overlap:false,overflow:false});
 release();await expect(page.locator('.inbox article')).toHaveCount(3);await expect(page.getByRole('button',{name:'Mark visible as read'})).toBeVisible();expect(await toolbar()).toEqual({lines:[1,1],overlap:false,overflow:false});
});
test('Android settings show native registration rather than browser push state',async({page,app})=>{
 await page.addInitScript(({settings,counts})=>{
  const w=window as any;w.androidBridge={};const methods=['getCapabilities','getStatus','exportDiagnostics','enableCollaborationPush','disableCollaborationPush','getPermissionState'];
  w.Capacitor={PluginHeaders:[{name:'NativeSync',methods:[...methods.map(name=>({name,rtype:'promise'})),{name:'addListener',rtype:'callback'},{name:'removeListener',rtype:'promise'}]},{name:'App',methods:[{name:'getLaunchUrl',rtype:'promise'},{name:'addListener',rtype:'callback'},{name:'removeListener',rtype:'promise'}]},{name:'SystemBars',methods:[{name:'setStyle',rtype:'promise'}]}],nativeCallback:()=>Promise.resolve('synthetic-listener'),nativePromise:async(plugin:string,method:string)=>{
   if(plugin!=='NativeSync')return{};if(method==='getCapabilities')return{nativeSync:true,platform:'android',nativePush:{available:true,provider:'fcm',mode:'hosted-fcm',reason:null}};
   if(method==='getStatus')return{enrolled:true,settings,counts,stopped:false,permission:{images:'full',videos:'full',notifications:'granted',limitedAccess:false}};
   if(method==='exportDiagnostics')return{pushRegistered:true,pushMode:'hosted-fcm'};return{ok:true,pushRegistered:true};
  }};
 },{settings:DEFAULT_SYNC_SETTINGS,counts:EMPTY_COUNTS});
 await fixture(page,1);await page.goto(app+'/inbox');await page.getByText('Notification settings and history',{exact:true}).click();await expect(page.getByText('Sharing and album alerts are on for this phone.')).toBeVisible();await expect(page.getByRole('button',{name:'Turn off sharing alerts',exact:true})).toBeVisible();await expect(page.getByText('Backup progress and cleanup reminders are controlled separately.')).toBeVisible();await expect(page.getByText('Browser notifications are not configured for this installation.')).toHaveCount(0);
});

test('visible Inbox picks up new activity automatically without reopening the page',async({page,app})=>{
 await page.clock.install();const state=await fixture(page,1);await page.goto(app+'/inbox');await expect(page.locator('.inbox article')).toHaveCount(1);
 state.items.unshift({...state.items[0],id:2,revision:1,count:3,message:'Sam added 3 videos',created:Date.now()+1});
 await page.clock.fastForward(30000);await expect(page.locator('.inbox article')).toHaveCount(2);await expect(page.getByText('Sam added 3 videos')).toBeVisible();
});

test('renewed batches below the loaded page return to the top without duplicating later pages',async({page,app})=>{
 await page.clock.install();const state=await fixture(page,65);await page.goto(app+'/inbox');await expect(page.locator('.inbox article')).toHaveCount(30);
 state.items[64]={...state.items[64],revision:2,kind:'contribution',count:25,message:'Alex added 25 photos',created:Date.now()+1};
 await page.clock.fastForward(30000);await expect(page.locator('.inbox article').first().getByText('Alex added 25 photos')).toBeVisible();
 await page.getByRole('button',{name:'Load older activity'}).click();await expect(page.locator('.inbox article')).toHaveCount(60);await expect(page.getByText('Alex added 25 photos')).toHaveCount(1);
});

for(const [name,viewport] of [['desktop',{width:1280,height:900}],['mobile',{width:390,height:844}]] as const)test(name+': precise event copy wraps and identifies permissions',async({page,app})=>{
 await page.setViewportSize(viewport);const state=await fixture(page,3);
 const messages=['Alex shared an album with you. Access granted: view only.','Alex changed your shared-folder permissions. Access granted: view, add and manage files.','Alex added 1 item'];
 const before=['Alex changed your album access','Alex shared something with you','Alex added 1 item'];
 state.items.forEach((row,index)=>{row.message=before[index];row.kind=['album-shared','share-access','contribution'][index];row.title=index===1?'Shared documents':'Weekend trip';});
 await page.goto(app+'/inbox');await expect(page.locator('.inbox article')).toHaveCount(3);mkdirSync(evidence,{recursive:true});
 await page.screenshot({path:join(evidence,'before-copy-'+name+'.png'),animations:'disabled'});
 state.items.forEach((row,index)=>row.message=messages[index]);await page.getByRole('button',{name:'Refresh Inbox'}).click();
 for(const message of messages)await expect(page.getByText(message,{exact:true})).toBeVisible();
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBe(true);
 await page.screenshot({path:join(evidence,'after-copy-'+name+'.png'),animations:'disabled'});
});

test('a signed-out notification tap returns to Inbox after sign-in',async({page,app})=>{
 // As the Android app, which otherwise opens Photos after sign-in.
 await page.addInitScript(()=>{const w=window as any;w.androidBridge={};w.Capacitor={PluginHeaders:[],nativeCallback:()=>Promise.resolve('fixture'),nativePromise:async()=>({})};});
 expect((await page.request.post(app+'/api/auth/setup',{headers:{'X-Openbacky':'1'},data:{email:'return@example.test',password:'return-test-password',setupToken:'inbox-synthetic-fixture-long-enough-key'}})).ok()).toBe(true);
 await page.context().clearCookies();
 // The phone notification opens /inbox; signed out, it shows sign-in first.
 await page.goto(app+'/inbox');await expect(page).toHaveURL(app+'/login');
 await page.getByLabel('Email',{exact:true}).fill('return@example.test');await page.getByLabel('Password',{exact:true}).fill('return-test-password');
 await page.getByRole('button',{name:'Sign in',exact:true}).click();
 await expect(page).toHaveURL(app+'/inbox');
 // The return is used once: the next sign-in lands on the home view.
 await page.context().clearCookies();await page.goto(app+'/login');
 await page.getByLabel('Email',{exact:true}).fill('return@example.test');await page.getByLabel('Password',{exact:true}).fill('return-test-password');
 await page.getByRole('button',{name:'Sign in',exact:true}).click();
 await expect(page).not.toHaveURL(/\/(inbox|login)$/);
});
