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
async function setup(page:Page,app:string,options:{wrongAccount?:boolean;failFolders?:boolean;empty?:boolean;failUpload?:boolean;oldApp?:boolean;albums?:any[]}={}){
  await page.addInitScript(({origin,id,options})=>{
    const w=window as any;w.androidBridge={};w.shareFixture=JSON.parse(sessionStorage.getItem('shared-import-fixture-long-enough-key')||'null')||{calls:[],pending:options.empty?null:{batchId:id.batch,count:3,deviceSessionId:id.session,origin}};
    w.Capacitor={PluginHeaders:[{name:'NativeSync',methods:[{name:'getCapabilities',rtype:'promise'}]},{name:'SharedImport',methods:['getPending','upload','cancel'].map(name=>({name,rtype:'promise'}))},{name:'ShareSheet',methods:[{name:'sendText',rtype:'promise'}]}],nativePromise:async(plugin:string,method:string,args:any)=>{
      const fixture=w.shareFixture;fixture.calls.push({plugin,method,args});sessionStorage.setItem('shared-import-fixture-long-enough-key',JSON.stringify(fixture));
      // 0.4.32 had the ShareSheet plugin but no shareSheet capability; its sheet crashed the app.
      if(method==='getCapabilities')return options.oldApp?{albumPersonalCopy:true}:{albumPersonalCopy:true,shareSheet:true};
      if(method==='getPending')return {pending:fixture.pending};
      if(method==='cancel'){fixture.pending=null;sessionStorage.setItem('shared-import-fixture-long-enough-key',JSON.stringify(fixture));return {status:'accepted',accepted:1};}
      if(method==='upload'&&options.failUpload)throw new Error('Share the files again.');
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
  await page.route('**/api/albums*',route=>route.fulfill({json:{albums:options.albums??[{id:id.album,title:'Family moments',owner:'me',permission:'OWNER'},{id:'view-only',title:'View only album',owner:'friend',permission:'VIEW'}],nextCursor:null}}));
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
  // An album you own opens its sharing step after the upload is queued.
  await albumSendRoutes(page,{requests:[],grants:[],recipients:[],members:[],outside:true,items:0,cover:null,thumbnail:false});
  await page.getByRole('button',{name:'Upload',exact:true}).click();
  await expect(page.getByRole('heading',{name:'Share the album',exact:true})).toBeVisible();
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

const collection='77777777-7777-4777-8777-777777777777',cover='88888888-8888-4888-8888-888888888888',linkPath='/s/'+'L'.repeat(43);
async function sendAsLinkRoutes(page:Page,state:{arrived:number;thumbnail:boolean;requests:{method:string;url:string;body:any}[]}){
  const record=(route:any)=>state.requests.push({method:route.request().method(),url:new URL(route.request().url()).pathname,body:route.request().postDataJSON()});
  await page.route('**/api/albums',route=>{if(route.request().method()!=='POST')return route.fallback();record(route);return route.fulfill({status:201,json:{album:{id:collection,title:route.request().postDataJSON().title}}});});
  await page.route('**/api/albums/'+collection+'/links',route=>{record(route);return route.fulfill({status:201,json:{id:'link-1',path:linkPath,expires:Date.now()+86400000}});});
  await page.route('**/api/albums/'+collection,route=>{record(route);return route.fulfill({json:{album:{id:collection,item_count:state.arrived,cover_entry_id:state.arrived?cover:null},entries:[]}});});
  await page.route('**/api/entries/'+cover+'/thumbnail*',route=>route.fulfill(state.thumbnail?{status:200,contentType:'image/webp',body:Buffer.from('RIFF')}:{status:202,json:{status:'pending'}}));
}
const sends=(page:Page)=>page.evaluate(()=>(window as any).shareFixture.calls.filter((call:any)=>call.method==='sendText').map((call:any)=>call.args));
// The full-length shot uses a viewport as tall as the page, so a pinned action bar sits where it really settles.
async function fullAndFold(page:Page,path:string){
  await page.screenshot({path:path+'-fold.png',animations:'disabled'});
  const viewport=page.viewportSize()!,height=await page.evaluate(()=>document.documentElement.scrollHeight);
  await page.setViewportSize({width:viewport.width,height:Math.max(viewport.height,height)});
  await page.screenshot({path:path+'.png',animations:'disabled'});await page.setViewportSize(viewport);
}
async function evidence(page:Page,name:string,project:string){const dir='factory/evidence/whatsapp-share-1210w/send-as-link';mkdirSync(dir,{recursive:true});await fullAndFold(page,join(dir,project+'-'+name));}

test('send as link offers the link at once and reports when the preview photo is ready',async({page,app},info)=>{
  const state={arrived:0,thumbnail:false,requests:[] as {method:string;url:string;body:any}[]};
  await setup(page,app);await sendAsLinkRoutes(page,state);
  await page.getByRole('radio',{name:'Send link',exact:true}).check();
  await expect(page.getByRole('heading',{name:'Send 3 shared files',exact:true})).toBeVisible();
  await expect(page.getByText('Uploads the originals and gives you one link.',{exact:false})).toBeVisible();
  await expect(page.locator('.destination-summary')).toHaveCount(0);
  await evidence(page,'01-choice',info.project.name);
  await page.getByRole('button',{name:'Upload and get link',exact:true}).click();
  // The link exists before any upload finishes, and sending it is the main action straight away.
  await expect(page.getByRole('heading',{name:'Your link is ready',exact:true})).toBeVisible();
  const created=state.requests.filter(request=>request.method==='POST');
  expect(created[0]).toMatchObject({url:'/api/albums',body:{hidden:true,entryIds:[]}});expect(created[0].body.title).toMatch(/^Shared by Sam · /);
  expect(created[1]).toEqual({method:'POST',url:'/api/albums/'+collection+'/links',body:{minutes:43200,allowDownload:true}});
  expect((await uploads(page))[0].args).toEqual({batchId:id.batch,deviceSessionId:id.session,destination:{connectorId:null,parentId:null,albumId:collection}});
  await expect(page.getByRole('status').filter({hasText:'Uploading 0 of 3.'})).toBeVisible();
  // The address appears only if copying fails; Copy and Send carry it.
  await expect(page.getByRole('textbox',{name:'Link'})).toHaveCount(0);
  // A chat preview is built once, when the message is sent, so Send waits for the first photo's preview.
  await expect(page.getByRole('button',{name:'Preparing preview…',exact:true})).toBeDisabled();
  await expect(page.getByRole('button',{name:'Preparing preview…',exact:true})).toHaveClass(/primary/);
  await evidence(page,'02-link-ready',info.project.name);
  state.arrived=1;
  await expect(page.getByRole('status').filter({hasText:'Uploading 1 of 3.'})).toBeVisible({timeout:10000});
  await expect(page.getByRole('button',{name:'Preparing preview…',exact:true})).toBeDisabled();
  state.thumbnail=true;
  await expect(page.getByRole('button',{name:'Send link',exact:true})).toBeEnabled({timeout:10000});
  await evidence(page,'03-preview-ready',info.project.name);
  state.arrived=3;
  await expect(page.getByText('All 3 files have arrived.',{exact:false})).toBeVisible({timeout:10000});
  await page.getByRole('button',{name:'Send link',exact:true}).click();
  expect(await sends(page)).toEqual([{text:app+linkPath,title:created[0].body.title}]);
  await expect(page.getByRole('button',{name:'Send again',exact:true})).toBeVisible();
  // The choice is remembered for the next share on this phone.
  expect(await page.evaluate(()=>localStorage.getItem('openbacky.share-import.mode'))).toBe('link');
});

test('the link can be copied at once and sent once the first photo is in, before the rest finish',async({page,app})=>{
  const state={arrived:0,thumbnail:false,requests:[] as {method:string;url:string;body:any}[]};
  await setup(page,app);await sendAsLinkRoutes(page,state);
  await page.getByRole('radio',{name:'Send link',exact:true}).check();
  await page.getByRole('button',{name:'Upload and get link',exact:true}).click();
  await expect(page.getByText('Uploading 0 of 3.',{exact:false})).toBeVisible();
  await expect(page.getByRole('button',{name:'Copy link',exact:true})).toBeEnabled();
  await expect(page.getByRole('button',{name:'Preparing preview…',exact:true})).toBeDisabled();
  expect(await sends(page)).toEqual([]);
  state.arrived=1;state.thumbnail=true;
  await expect(page.getByText('Uploading 1 of 3.',{exact:false})).toBeVisible({timeout:10000});
  await page.getByRole('button',{name:'Send link',exact:true}).click();
  const title=state.requests.find(request=>request.url==='/api/albums')!.body.title;
  expect(await sends(page)).toEqual([{text:app+linkPath,title}]);
});

test('a send-as-link batch that cannot be queued removes its new collection and link',async({page,app})=>{
  const state={arrived:0,thumbnail:false,requests:[] as {method:string;url:string;body:any}[]};
  await setup(page,app,{failUpload:true});await sendAsLinkRoutes(page,state);
  await page.getByRole('radio',{name:'Send link',exact:true}).check();
  await page.getByRole('button',{name:'Upload and get link',exact:true}).click();
  await expect(page.getByRole('alert')).toContainText('Share the files again.');
  await expect.poll(()=>state.requests.filter(request=>request.method==='DELETE').map(request=>request.url)).toEqual(['/api/albums/'+collection]);
  expect(await sends(page)).toEqual([]);
});

test('apps whose share sheet crashed copy the link instead of opening it',async({page,app})=>{
  const state={arrived:0,thumbnail:false,requests:[] as {method:string;url:string;body:any}[]};
  // The Android WebView has no Web Share API (Safari does), so only the native sheet could open there.
  await page.addInitScript(()=>{delete (Navigator.prototype as any).share;});
  await setup(page,app,{oldApp:true});await sendAsLinkRoutes(page,state);
  await page.getByRole('radio',{name:'Send link',exact:true}).check();
  await page.getByRole('button',{name:'Upload and get link',exact:true}).click();
  await expect(page.getByRole('heading',{name:'Your link is ready',exact:true})).toBeVisible();
  await expect(page.getByRole('button',{name:'Copy link',exact:true})).toHaveClass(/primary/);
  await expect(page.getByRole('button',{name:'Send link',exact:true})).toHaveCount(0);
  expect(await sends(page)).toEqual([]);
  // When the clipboard is blocked, the address appears so it can be selected by hand.
  await page.evaluate(()=>Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async()=>{throw Error('denied');}}}));
  await page.getByRole('button',{name:'Copy link',exact:true}).click();
  await expect(page.getByRole('textbox',{name:'Link'})).toHaveValue(app+linkPath);
});

// Sharing an album from the share flow: People with access, then the album link with its chat preview.
const albumLinkPath='/a/'+'A'.repeat(43),created='99999999-9999-4999-8999-999999999999';
type AlbumState={requests:{method:string;url:string;body:any}[];grants:any[];recipients:any[];members:any[];outside:boolean;items:number;cover:string|null;thumbnail:boolean;forbidden?:boolean;link?:{preview:boolean}|null};
async function albumSendRoutes(page:Page,state:AlbumState){
  const record=(route:any)=>{const url=new URL(route.request().url());state.requests.push({method:route.request().method(),url:url.pathname,body:route.request().postDataJSON()});};
  await page.route('**/api/albums',route=>{if(route.request().method()!=='POST')return route.fallback();record(route);return route.fulfill({status:201,json:{album:{id:created,title:route.request().postDataJSON().title}}});});
  await page.route(/\/api\/albums\/[0-9a-f-]{36}$/,route=>route.fulfill({json:{album:{id:'x',item_count:state.items,cover_entry_id:state.cover},entries:[]}}));
  await page.route(/\/api\/albums\/[0-9a-f-]{36}\/grants$/,route=>{
    if(state.forbidden)return route.fulfill({status:403,json:{error:'Only album managers can see who has access.'}});
    if(route.request().method()==='PUT'){record(route);const body=route.request().postDataJSON(),member=state.members.find(item=>item.id===body.userId);state.members=state.members.filter(item=>item.id!==body.userId);state.grants.push({user_id:body.userId,permission:body.permission,display_name:member?.display_name});return route.fulfill({json:{ok:true}});}
    return route.fulfill({json:{grants:state.grants,recipients:state.recipients,members:state.members,guests:[],links:[],canManageExternal:state.outside}});
  });
  await page.route('**/api/recipient-shares',route=>{if(route.request().method()!=='POST')return route.fallback();record(route);const body=route.request().postDataJSON();state.recipients.push({recipient:body.recipientId,permission:body.permission,display_name:'Zara',status:'active'});return route.fulfill({status:201,json:{ok:true}});});
  await page.route('**/api/recipients*',route=>route.fulfill({json:{recipients:[{id:'zara',display_name:'Zara',username:'zara',email:'zara@example.test',household:false},{id:'ravi',display_name:'Ravi',username:'ravi',email:'ravi@example.test',household:false}],guestSupported:true}}));
  await page.route(/\/api\/albums\/[0-9a-f-]{36}\/member-link$/,route=>{
    if(route.request().method()==='GET')return route.fulfill({json:{link:state.link?{path:albumLinkPath,preview:state.link.preview,requests:true,created:1}:null,requests:[]}});
    record(route);return route.fulfill({json:{link:{path:albumLinkPath,preview:!!route.request().postDataJSON().preview,requests:true,created:1}}});
  });
  await page.route('**/api/entries/cover-photo/thumbnail*',route=>route.fulfill(state.thumbnail?{status:200,contentType:'image/webp',body:Buffer.from('RIFF')}:{status:202,json:{status:'pending'}}));
}
async function albumEvidence(page:Page,name:string,project:string){const dir='factory/evidence/album-send-1211';mkdirSync(dir,{recursive:true});await fullAndFold(page,join(dir,project+'-'+name));}
async function addPerson(page:Page,name:RegExp,role:'Can view'|'Can add photos'){
  const open=page.getByRole('button',{name:'Add people',exact:true});if(await open.isVisible())await open.click();
  // Choosing someone collapses the list to the chosen person, so the radio is clicked rather than checked.
  await page.getByRole('radio',{name}).click();await expect(page.getByText('Selected person')).toBeVisible();
  await page.getByRole('button',{name:'Access',exact:true}).click();await page.getByRole('option',{name:role,exact:true}).click();
  await page.getByRole('button',{name:'Add to album',exact:true}).click();
}

test('an existing album gets two more people and its link goes to the group chat with a preview',async({page,app},info)=>{
  const state:AlbumState={requests:[],grants:[{user_id:'asha',permission:'CONTRIBUTE',display_name:'Asha'}],recipients:[{recipient:'ravi',permission:'VIEW',display_name:'Ravi',status:'active'}],members:[{id:'mira',display_name:'Mira',username:'mira'}],outside:true,items:12,cover:'cover-photo',thumbnail:true,link:{preview:false}};
  await setup(page,app);await albumSendRoutes(page,state);
  await page.getByRole('radio',{name:'Album',exact:true}).check();
  await page.getByRole('radio',{name:'Family moments Your album',exact:true}).check();
  await page.getByRole('button',{name:'Upload',exact:true}).click();
  await expect(page.getByRole('heading',{name:'Share the album',exact:true})).toBeVisible();
  expect((await uploads(page))[0].args.destination).toEqual({connectorId:null,parentId:null,albumId:id.album});
  const people=page.getByRole('list',{name:'People with access'});
  await expect(people).toContainText('Asha');await expect(people).toContainText('Can add photos');await expect(people).toContainText('Ravi');
  // The album already has a cover, so the chat preview is ready before any new photo arrives.
  await expect(page.getByRole('checkbox',{name:'Show name and cover in chat'})).toBeChecked();
  // The album's link already exists with its preview off, so turning it on here is said out loud.
  await expect(page.getByText('Also shows them where this link was shared before.')).toBeVisible();
  await expect(page.getByRole('button',{name:'Send link',exact:true})).toBeEnabled();
  // Send stays on screen while the page is long.
  await expect(page.getByRole('button',{name:'Send link',exact:true})).toBeInViewport();
  await albumEvidence(page,'01-people',info.project.name);
  // Adding is folded away; people who already have access are not offered again.
  await page.getByRole('button',{name:'Add people',exact:true}).click();
  await albumEvidence(page,'01b-add-people',info.project.name);
  await expect(page.getByRole('radio',{name:/Zara/})).toBeVisible();
  await expect(page.getByRole('radio',{name:/Ravi/})).toHaveCount(0);
  await addPerson(page,/Mira/,'Can add photos');
  await expect(page.getByText('Mira can now open the album.')).toBeVisible();
  await expect(page.getByRole('button',{name:'Add people',exact:true})).toBeVisible();
  await addPerson(page,/Zara/,'Can view');
  await expect(people).toContainText('Mira');await expect(people).toContainText('Zara');
  expect(state.requests.filter(request=>request.method!=='GET').slice(0,2)).toEqual([
    {method:'PUT',url:'/api/albums/'+id.album+'/grants',body:{userId:'mira',permission:'CONTRIBUTE',allowDownload:true}},
    {method:'POST',url:'/api/recipient-shares',body:{albumId:id.album,recipientId:'zara',permission:'VIEW',allowDownload:true,hours:0}},
  ]);
  await albumEvidence(page,'02-added',info.project.name);
  await page.getByRole('button',{name:'Send link',exact:true}).click();
  // The link keeps its address (no replace) and shows the album name and cover in the chat.
  await expect.poll(()=>state.requests.filter(request=>request.url.endsWith('/member-link'))).toEqual([{method:'PUT',url:'/api/albums/'+id.album+'/member-link',body:{preview:true}}]);
  await expect.poll(()=>sends(page)).toEqual([{text:app+albumLinkPath,title:'Family moments'}]);
  await expect(page.getByRole('textbox',{name:'Link'})).toHaveCount(0);
  await expect(page.getByRole('button',{name:'Send again',exact:true})).toBeVisible();
  await albumEvidence(page,'03-sent',info.project.name);
});

test('a new album is created empty, and its link can be copied with the preview turned off',async({page,app},info)=>{
  const state:AlbumState={requests:[],grants:[],recipients:[],members:[],outside:true,items:0,cover:null,thumbnail:false};
  await setup(page,app);await albumSendRoutes(page,state);
  await page.getByRole('radio',{name:'Album',exact:true}).check();
  await page.getByRole('radio',{name:/^New album/}).check();
  await expect(page.getByRole('button',{name:'Upload',exact:true})).toBeDisabled();
  await page.getByRole('textbox',{name:'Album name'}).fill('  Beach day  ');
  // The name is typed inside the New album row; no summary repeats it.
  await expect(page.locator('.destination-summary')).toHaveCount(0);
  await albumEvidence(page,'04-new-album',info.project.name);
  await page.getByRole('button',{name:'Upload',exact:true}).click();
  await expect(page.getByRole('heading',{name:'Share the album',exact:true})).toBeVisible();
  expect(state.requests[0]).toEqual({method:'POST',url:'/api/albums',body:{title:'Beach day',entryIds:[]}});
  expect((await uploads(page))[0].args.destination).toEqual({connectorId:null,parentId:null,albumId:created});
  await expect(page.getByText('Only you can see this album so far.')).toBeVisible();
  await expect(page.getByRole('button',{name:'Preparing preview…',exact:true})).toBeDisabled();
  // Without the photo in the preview there is nothing to wait for.
  await page.getByRole('checkbox',{name:'Show name and cover in chat'}).uncheck();
  await expect(page.getByRole('button',{name:'Send link',exact:true})).toBeEnabled();
  await page.getByRole('checkbox',{name:'Show name and cover in chat'}).check();
  state.items=1;state.cover='cover-photo';state.thumbnail=true;
  await expect(page.getByRole('button',{name:'Send link',exact:true})).toBeEnabled({timeout:10000});
  await page.getByRole('checkbox',{name:'Show name and cover in chat'}).uncheck();
  await page.evaluate(()=>{(window as any).copied='';Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async(text:string)=>{(window as any).copied=text;}}});});
  await page.getByRole('button',{name:'Copy link',exact:true}).click();
  await expect(page.getByRole('button',{name:'Copied',exact:true})).toBeVisible();
  expect(state.requests.filter(request=>request.url.endsWith('/member-link'))).toEqual([{method:'PUT',url:'/api/albums/'+created+'/member-link',body:{preview:false}}]);
  expect(await page.evaluate(()=>(window as any).copied)).toBe(app+albumLinkPath);
});

test('managers add household members but leave the link to the owner; contributors only upload',async({page,app})=>{
  const albums=[{id:id.album,title:'Family moments',owner:'friend',permission:'MANAGE'}];
  const state:AlbumState={requests:[],grants:[],recipients:[],members:[{id:'mira',display_name:'Mira',username:'mira'}],outside:false,items:3,cover:null,thumbnail:false};
  await setup(page,app,{albums});await albumSendRoutes(page,state);
  await page.getByRole('radio',{name:'Album',exact:true}).check();
  await page.getByRole('radio',{name:'Family moments Shared · you can add files',exact:true}).check();
  await page.getByRole('button',{name:'Upload',exact:true}).click();
  await expect(page.getByRole('heading',{name:'Share the album',exact:true})).toBeVisible();
  await page.getByRole('button',{name:'Add people',exact:true}).click();
  await expect(page.getByRole('radio',{name:/Zara/})).toBeDisabled();
  await expect(page.getByText('Only the album owner can add people outside your household.').first()).toBeVisible();
  await expect(page.getByRole('radio',{name:/Mira/})).toBeEnabled();
  await expect(page.getByText('Only the owner can send the album link.',{exact:false})).toBeVisible();
  await expect(page.getByRole('button',{name:'Send link',exact:true})).toHaveCount(0);
  await expect(page.getByRole('button',{name:'Copy link',exact:true})).toHaveCount(0);

  const contributor=await page.context().newPage();
  const forbidden:AlbumState={...state,requests:[],forbidden:true};
  await setup(contributor,app,{albums:[{...albums[0],permission:'CONTRIBUTE'}]});await albumSendRoutes(contributor,forbidden);
  await contributor.getByRole('radio',{name:'Album',exact:true}).check();
  await contributor.getByRole('radio',{name:'Family moments Shared · you can add files',exact:true}).check();
  await contributor.getByRole('button',{name:'Upload',exact:true}).click();
  await expect(contributor.getByRole('heading',{name:'Ready for upload',exact:true})).toBeVisible();
  expect(forbidden.requests.filter(request=>request.url.endsWith('/member-link'))).toEqual([]);
});

