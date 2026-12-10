import {test as base,expect,request as createRequest,type APIRequestContext,type Page} from '@playwright/test';
import {chooseSort} from './collection-controls';
import {spawn,type ChildProcess} from 'node:child_process';
import {mkdtempSync,rmSync,mkdirSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import sharp from 'sharp';
const headers={'X-Openbacky':'1'},evidence='factory/evidence/received-hub-1009a/after';
type App={url:string;owner:APIRequestContext};
const test=base.extend<{app:App}>({app:async({},use)=>{
 const directory=mkdtempSync(join(tmpdir(),'openbacky-received-hub-'));let child:ChildProcess|undefined,owner:APIRequestContext|undefined;
 try{child=spawn('bun',['server/index.ts'],{env:{...process.env,DATA_DIR:directory,HOST:'127.0.0.1',PORT:'0',PUBLIC_ORIGIN:'',SETUP_TOKEN:'received-hub-fixture-long-enough-key'},stdio:['ignore','pipe','pipe']});
 const url=await new Promise<string>((resolve,reject)=>{let logs='';const timer=setTimeout(()=>reject(Error(logs)),10000);child!.stderr!.on('data',data=>logs+=data);child!.stdout!.on('data',data=>{const match=/listening on 127.0.0.1:(\d+)/.exec(String(data));if(match){clearTimeout(timer);resolve('http://127.0.0.1:'+match[1]);}});child!.once('exit',()=>{clearTimeout(timer);reject(Error(logs));});});
 owner=await createRequest.newContext({baseURL:url,extraHTTPHeaders:headers});expect((await owner.post('/api/auth/setup',{data:{email:'sam@example.test',password:'received-owner-fixture',setupToken:'received-hub-fixture-long-enough-key'}})).ok()).toBe(true);await use({url,owner});
 }finally{await owner?.dispose();if(child&&child.exitCode===null&&child.signalCode===null)await new Promise<void>(resolve=>{child!.once('exit',resolve);child!.kill('SIGTERM');});rmSync(directory,{recursive:true,force:true});}
}});
test.use({serviceWorkers:'block'});
async function post(owner:APIRequestContext,path:string,data:any){const response=await owner.post('/api'+path,{data});expect(response.ok()).toBe(true);return response.json();}
async function seed(page:Page,app:App){
 const member=await post(app.owner,'/users',{email:'reader@example.test',username:'reader',displayName:'Reader',role:'MEMBER'});
 const ancestor=(await post(app.owner,'/folders',{name:'Private ancestor'})).entry,folder=(await post(app.owner,'/folders',{name:'Family documents',parent:ancestor.id})).entry,nested=(await post(app.owner,'/folders',{name:'Receipts',parent:folder.id})).entry;
 const note=await upload(app.owner,'notes.txt','text/plain',Buffer.from('Synthetic shared note'),folder.id);
 const image=await upload(app.owner,'holiday.jpg','image/jpeg',await sharp({create:{width:80,height:60,channels:3,background:'#447788'}}).jpeg().toBuffer());
 const album=(await post(app.owner,'/albums',{title:'Summer holiday'})).album;await post(app.owner,'/albums/'+album.id+'/items',{entryId:image.id});
 const empty=(await post(app.owner,'/albums',{title:'Upcoming memories'})).album;
 const folderShare=await post(app.owner,'/recipient-shares',{entryId:folder.id,recipientId:member.id,allowDownload:true,permission:'VIEW',hours:1});
 const albumShare=await post(app.owner,'/recipient-shares',{albumId:album.id,recipientId:member.id,allowDownload:true,permission:'VIEW'});
 const fileShare=await post(app.owner,'/recipient-shares',{entryId:image.id,recipientId:member.id,allowDownload:true,permission:'VIEW'});
 const emptyShare=await post(app.owner,'/recipient-shares',{albumId:empty.id,recipientId:member.id,allowDownload:false,permission:'VIEW'});
 expect((await page.request.post(app.url+'/api/auth/login',{headers,data:{email:'reader@example.test',password:member.temporaryPassword}})).ok()).toBe(true);
 expect((await page.request.post(app.url+'/api/auth/password',{headers,data:{currentPassword:member.temporaryPassword,newPassword:'received-reader-fixture'}})).ok()).toBe(true);
 return{member,folder,nested,note,image,album,folderShare,albumShare,fileShare,emptyShare};
}
async function upload(owner:APIRequestContext,name:string,mime:string,data:Buffer,parent?:string){const response=await owner.put('/api/upload?'+new URLSearchParams({name,...(parent?{parent}:{})}),{headers:{'X-Upload-Id':crypto.randomUUID(),'Content-Type':mime},data});expect(response.ok()).toBe(true);return(await response.json()).entry;}
async function capture(page:Page,name:string,project:string){mkdirSync(evidence,{recursive:true});await page.screenshot({path:join(evidence,name+'-'+project+'.png')});}

test('compact hub opens folders in Library and restores scoped breadcrumbs after reload',async({page,app},info)=>{
 const f=await seed(page,app);await page.goto(app.url+'/received');const row=page.getByRole('button',{name:'Open Family documents',exact:true});await expect(row).toContainText('Can view');await expect(row).toContainText('Expires');await capture(page,'01-hub',info.project.name);await row.click();
 await expect(page).toHaveURL(new RegExp('/library/'+f.folder.id+'\\?share='+f.folderShare.id));await expect(page.getByRole('heading',{name:'Family documents',exact:true})).toBeVisible();await page.getByRole('tab',{name:'All files',exact:true}).click();const folder=page.getByRole('region',{name:'Shared folder contents'});await expect(folder).toContainText('notes.txt');await expect(page.getByRole('note',{name:'Shared access'})).toContainText('Shared by');
 await expect(page.getByRole('dialog',{name:'Shared with me'})).toHaveCount(0);await expect(page.getByRole('button',{name:'New folder',exact:true})).toHaveCount(0);await expect(folder.getByRole('button',{name:'Rename',exact:true})).toHaveCount(0);
 await folder.getByRole('button',{name:/^Receipts/}).click();await expect(folder).toContainText('This folder is empty.');await page.reload();const path=page.getByRole('navigation',{name:'Folder path'});await expect(path).toContainText(/Shared with me.*Family documents.*Receipts/);await expect(path).not.toContainText('Private ancestor');await path.getByRole('button',{name:'Family documents',exact:true}).click();await expect(folder).toContainText('notes.txt');await capture(page,'02-folder',info.project.name);
 await page.getByRole('button',{name:'Back to Shared with me',exact:true}).click();await expect(page).toHaveURL(app.url+'/shared');await expect(row).toBeVisible();await page.goBack();await expect(folder).toContainText('notes.txt');
});

test('shared albums use Album grid and viewer with protected media paths and copy actions',async({page,app},info)=>{
 const f=await seed(page,app);const requests:string[]=[];page.on('request',r=>requests.push(new URL(r.url()).pathname));await page.goto(app.url+'/received/'+f.albumShare.id);await expect(page).toHaveURL(new RegExp('/albums/'+f.album.id+'\\?share='+f.albumShare.id));await expect(page.getByRole('heading',{name:'Summer holiday',exact:true,level:1})).toBeVisible();await expect(page.locator('.album-media .media-card')).toHaveCount(1);await expect(page.getByRole('button',{name:'Share album',exact:true})).toHaveCount(0);await expect(page.getByRole('button',{name:'More album actions',exact:true})).toHaveCount(0);await capture(page,'03-album',info.project.name);
 await page.locator('.album-media .media-preview').click();await expect(page.getByRole('button',{name:'Move holiday.jpg to Trash',exact:true})).toHaveCount(0);await page.getByRole('button',{name:'More actions',exact:true}).click();await expect(page.getByRole('button',{name:'Save to Library',exact:true})).toBeVisible();await page.getByRole('button',{name:'Save to Library',exact:true}).click();const dialog=page.getByRole('dialog',{name:'Save copies to Library'});await expect(dialog).toBeVisible();await expect(dialog.getByRole('button',{name:'Save copy',exact:true})).toBeEnabled();await dialog.getByRole('button',{name:'Save copy',exact:true}).click();await expect(dialog).toHaveCount(0);
 await expect.poll(async()=>{const listing=await(await page.request.get(app.url+'/api/entries?view=files')).json();return listing.entries.some((entry:any)=>entry.name==='holiday.jpg');}).toBe(true);expect(requests.filter(path=>path.includes('/api/albums/'+f.album.id+'/items/'))).toEqual([]);
});

test('View without export hides uploads, downloads and copies and shows useful empty states',async({page,app})=>{
 const f=await seed(page,app);await app.owner.patch('/api/recipient-shares/'+f.albumShare.id,{data:{allowDownload:false}});await page.goto(app.url+'/received/'+f.albumShare.id);await expect(page.locator('.album-media .media-card')).toHaveCount(1);await expect(page.getByRole('note',{name:'Shared access'})).toContainText('Downloads and copies disabled');await expect(page.getByRole('button',{name:'Add media to album',exact:true})).toHaveCount(0);await expect(page.getByRole('group',{name:'Download all shared media'})).toHaveCount(0);await page.locator('.album-media .media-preview').click();await expect(page.getByRole('button',{name:'Download options',exact:true})).toHaveCount(0);await expect(page.getByRole('button',{name:'Save to Library',exact:true})).toHaveCount(0);await page.keyboard.press('Escape');
 await page.goto(app.url+'/received/'+f.emptyShare.id);await expect(page.getByRole('heading',{name:'This shared album is empty.',exact:true})).toBeVisible();await expect(page.getByRole('button',{name:'Add from your library',exact:true})).toHaveCount(0);
 await app.owner.patch('/api/recipient-shares/'+f.folderShare.id,{data:{allowDownload:false}});await page.goto(app.url+'/received/'+f.folderShare.id);await page.getByRole('tab',{name:'All files',exact:true}).click();const folder=page.getByRole('region',{name:'Shared folder contents'});await expect(folder).toContainText('notes.txt');await expect(folder.getByRole('link',{name:'Download',exact:true})).toHaveCount(0);await expect(folder.getByRole('button',{name:'Save copy',exact:true})).toHaveCount(0);await expect(folder.getByRole('button',{name:'Add files to folder',exact:true})).toHaveCount(0);
});

test('individual media opens directly in preview and preserves original link entry points',async({page,app})=>{
 const f=await seed(page,app);await page.goto(app.url+'/received/'+f.fileShare.id);const viewer=page.getByRole('dialog',{name:'holiday.jpg',exact:true});await expect(viewer).toBeVisible();await viewer.getByRole('button',{name:'More actions',exact:true}).click();await expect(viewer.getByRole('button',{name:'Save to Library',exact:true})).toBeVisible();await page.keyboard.press('Escape');await expect(viewer.getByRole('button',{name:'Save to Library',exact:true})).toBeHidden();await page.keyboard.press('Escape');await expect(page).toHaveURL(app.url+'/shared');await expect(page.getByRole('button',{name:'Open holiday.jpg',exact:true})).toBeVisible();
});

test('contributors can keep a private copy of a new album upload',async({page,app},info)=>{
 const f=await seed(page,app);
 await app.owner.patch('/api/recipient-shares/'+f.albumShare.id,{data:{permission:'CONTRIBUTE',allowDownload:false}});
 await page.goto(app.url+'/received/'+f.albumShare.id);await page.getByRole('button',{name:'Add media',exact:true}).click();
 const sheet=page.getByRole('dialog',{name:/^Add to /});await expect(sheet.getByRole('button',{name:'Upload new photos'})).toBeVisible();
 const option=sheet.getByRole('checkbox',{name:'Also save to my storage'});await expect(option).not.toBeChecked();await option.check();
 await sheet.screenshot({path:'factory/evidence/album-storage-copy-1202a/after/album-'+info.project.name+'.png'});
 const name='keep-this-photo.jpg',bytes=await sharp({create:{width:80,height:60,channels:3,background:'#668855'}}).jpeg().toBuffer();
 await sheet.locator('input[type=file]').setInputFiles({name,mimeType:'image/jpeg',buffer:bytes});
 await expect(page.locator('.album-media .media-card')).toHaveCount(2);await expect(sheet).toHaveCount(0);
 const original=(await(await app.owner.get('/api/albums/'+f.album.id)).json()).entries.find((entry:any)=>entry.name===name);
 const personal=async()=>(await(await page.request.get(app.url+'/api/entries')).json()).entries.find((entry:any)=>entry.name===name);
 await expect.poll(personal).toMatchObject({name,size:bytes.length});
 const copy=await personal();expect(copy.id).not.toBe(original.id);expect(copy.parent).toBeNull();
 expect((await app.owner.delete('/api/recipient-shares/'+f.albumShare.id)).ok()).toBe(true);
 for(const [client,id] of [[page.request,copy.id],[app.owner,original.id]] as const){
   const download=await client.get(app.url+'/api/entries/'+id+'/download');expect(download.status()).toBe(200);expect(await download.body()).toEqual(bytes);
 }
});

test('contributor album actions remove only own uploads and describe owner trash correctly',async({page,app})=>{
 const f=await seed(page,app);await app.owner.patch('/api/recipient-shares/'+f.albumShare.id,{data:{permission:'CONTRIBUTE',allowDownload:false}});
 const bytes=await sharp({create:{width:80,height:60,channels:3,background:'#668855'}}).jpeg().toBuffer();
 await page.goto(app.url+'/received/'+f.albumShare.id);await page.getByRole('button',{name:'Add media',exact:true}).click();const addDialog=page.getByRole('dialog',{name:/^Add to /});await addDialog.locator('.collection-upload input[type=file]').setInputFiles({name:'my-upload.jpg',mimeType:'image/jpeg',buffer:bytes});await expect(page.locator('.album-media .media-card')).toHaveCount(2);await expect(addDialog).toHaveCount(0);expect((await(await page.request.get(app.url+'/api/entries')).json()).entries.map((entry:any)=>entry.name)).not.toContain('my-upload.jpg');await page.getByRole('button',{name:'Select',exact:true}).click();await expect(page.getByRole('button',{name:'Select holiday.jpg',exact:true})).toHaveCount(0);await page.getByRole('button',{name:'Select my-upload.jpg',exact:true}).click();await page.getByRole('button',{name:'Remove from album',exact:true}).click();const dialog=page.getByRole('dialog');await expect(dialog).toContainText('owner’s Trash');await dialog.getByRole('button',{name:'Remove from album',exact:true}).click();await expect(page.locator('.album-media .media-card')).toHaveCount(1);const trash=await(await app.owner.get('/api/trash')).json();expect(trash.entries.some((entry:any)=>entry.name==='my-upload.jpg')).toBe(true);
});

test('mobile export controls wrap inside Library and Album surfaces',async({page,app},info)=>{
 const f=await seed(page,app);await page.setViewportSize({width:320,height:844});await page.goto(app.url+'/received/'+f.folderShare.id);await page.getByRole('tab',{name:'All files',exact:true}).click();await page.getByRole('button',{name:'Select',exact:true}).click();await page.getByRole('button',{name:'Select notes.txt',exact:true}).click();const selection=page.getByRole('region',{name:'Selected file actions'});await expect(selection).toContainText('1 selected');for(const box of await selection.locator('button').evaluateAll(nodes=>nodes.map(n=>({left:n.getBoundingClientRect().left,right:n.getBoundingClientRect().right})))){expect(box.left).toBeGreaterThanOrEqual(0);expect(box.right).toBeLessThanOrEqual(320);}await capture(page,'04-mobile-folder-selection',info.project.name);
 await page.goto(app.url+'/received/'+f.albumShare.id);await page.getByRole('button',{name:'Select',exact:true}).click();await page.getByRole('button',{name:'Select holiday.jpg',exact:true}).click();const albumSelection=page.getByRole('region',{name:'Selected album item actions'});await expect(albumSelection).toContainText('1 selected');for(const box of await albumSelection.locator('button').evaluateAll(nodes=>nodes.map(n=>({left:n.getBoundingClientRect().left,right:n.getBoundingClientRect().right})))){expect(box.left).toBeGreaterThanOrEqual(0);expect(box.right).toBeLessThanOrEqual(320);}await capture(page,'05-mobile-album-selection',info.project.name);
});

test('hub paginates, preserves previous rows on failure, and never pairs failure with empty guidance',async({page,app})=>{
 const f=await seed(page,app);const actual=await(await page.request.get(app.url+'/api/recipient-shares?direction=received')).json();let fail=false;
 await page.route('**/api/recipient-shares?direction=received*',route=>fail?route.fulfill({status:500,json:{error:'Synthetic shared items failure'}}):route.fulfill({json:new URL(route.request().url()).searchParams.has('cursor')?{shares:actual.shares.slice(1),nextCursor:null}:{shares:actual.shares.slice(0,1),nextCursor:'page-two'}}));
 await page.goto(app.url+'/received');await expect(page.locator('.received-row')).toHaveCount(1);fail=true;await page.getByRole('button',{name:'Load more shares',exact:true}).click();await expect(page.getByRole('alert')).toContainText('Synthetic shared items failure');await expect(page.locator('.received-row')).toHaveCount(1);fail=false;await page.getByRole('button',{name:'Try again',exact:true}).click();await expect(page.locator('.received-row')).toHaveCount(4);fail=true;await page.reload();await expect(page.getByRole('alert')).toContainText('Synthetic shared items failure');await expect(page.getByText('Nothing shared with you yet.',{exact:true})).toHaveCount(0);
});

test('revoked canonical grants hide content and can return to the discovery hub',async({page,app})=>{
 const f=await seed(page,app);await page.goto(app.url+'/received/'+f.folderShare.id);await page.getByRole('tab',{name:'All files',exact:true}).click();await expect(page.getByRole('region',{name:'Shared folder contents'})).toContainText('notes.txt');await app.owner.delete('/api/recipient-shares/'+f.folderShare.id);await page.reload();await expect(page.getByRole('alert')).toContainText('Shared item not found');await expect(page.getByText('notes.txt',{exact:true})).toHaveCount(0);await page.getByRole('button',{name:'Back to Shared with me',exact:true}).click();await expect(page.getByRole('button',{name:'Open Family documents',exact:true})).toHaveCount(0);
});

test('a late received-share response cannot redirect a user who returned to Library',async({page,app})=>{
 const f=await seed(page,app);let unblock!:()=>void,started=false;const gate=new Promise<void>(resolve=>unblock=resolve);
 await page.route('**/api/received/'+f.folderShare.id+'*',async route=>{started=true;await gate;await route.continue();});await page.goto(app.url+'/received');await page.getByRole('button',{name:'Open Family documents',exact:true}).click();await expect.poll(()=>started).toBe(true);await page.getByRole('link',{name:'Photos',exact:true}).or(page.getByRole('button',{name:'Photos',exact:true})).first().click();unblock();await expect(page).toHaveURL(/\/library$/);await expect(page.getByRole('note',{name:'Shared access'})).toHaveCount(0);await expect(page.getByRole('heading',{name:'Photos',exact:true})).toBeVisible();
});

test('shared album group selection explains the 100-file copy limit',async({page,app})=>{
 const f=await seed(page,app);const source=await(await page.request.get(app.url+'/api/received/'+f.albumShare.id)).json();source.entries=Array.from({length:101},(_,index)=>({...source.entries[0],id:crypto.randomUUID(),name:'Photo '+index+'.jpg'}));source.nextCursor=null;
 await page.route('**/api/received/'+f.albumShare.id+'{,?*}',route=>route.fulfill({json:source}));await page.route('**/api/received/'+f.albumShare.id+'/**',route=>route.fulfill({status:404,json:{error:'Synthetic media unavailable'}}));await page.route('**/api/received/'+f.albumShare.id+'/uploaders',route=>route.fulfill({json:{uploaders:[]}}));await page.goto(app.url+'/received/'+f.albumShare.id);await expect(page.locator('.album-media .media-card')).toHaveCount(101);await page.getByRole('button',{name:'Select',exact:true}).click();await page.locator('.album-group-heading').getByRole('checkbox').click();await expect(page.getByRole('region',{name:'Selected album item actions'})).toContainText('100 selected');await expect(page.getByText('You can select up to 100 files.',{exact:true})).toBeVisible();
});


test('received albums appear beside owned albums and keep their received access routes',async({page,app},info)=>{
 const f=await seed(page,app);expect((await page.request.post(app.url+'/api/albums',{headers,data:{title:'My own memories'}})).ok()).toBe(true);
 const target='factory/evidence/received-albums-1109a';mkdirSync(target,{recursive:true});
 // Reproduce the previous list response for the before capture using the same synthetic account.
 await page.route('**/api/albums?*',async route=>{const response=await route.fetch(),body=await response.json();await route.fulfill({response,json:{...body,albums:body.albums.filter((item:any)=>!item.received_share_id)}});});
 await page.goto(app.url+'/albums');await expect(page.getByRole('button',{name:'Open album My own memories',exact:true})).toBeVisible();await expect(page.getByRole('button',{name:'Open album Summer holiday',exact:true})).toHaveCount(0);await page.screenshot({path:join(target,'before-'+info.project.name+'.png')});
 await page.unroute('**/api/albums?*');await page.reload();const card=page.locator('.album-grid article').filter({has:page.getByRole('button',{name:'Open album Summer holiday',exact:true})});
 await expect(card.getByText(/^Shared by /)).toBeVisible();await expect(page.getByRole('button',{name:'Open album My own memories',exact:true})).toBeVisible();await expect(card.locator('.thumbnail img')).toBeVisible();
 await page.getByRole('button',{name:'Select albums',exact:true}).click();await expect(card.locator('input[type=checkbox]')).toHaveCount(0);await page.getByRole('button',{name:'Done',exact:true}).click();
 await page.screenshot({path:join(target,'after-'+info.project.name+'.png')});expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
 await card.getByRole('button',{name:'Open album Summer holiday',exact:true}).click();await expect(page).toHaveURL(new RegExp('/albums/'+f.album.id+'\\?share='+f.albumShare.id));await expect(page.locator('.album-media .media-card')).toHaveCount(1);await expect(page.getByRole('button',{name:'More album actions',exact:true})).toHaveCount(0);
 await page.goto(app.url+'/received');await expect(page.getByRole('button',{name:'Open Summer holiday',exact:true})).toBeVisible();
 await app.owner.delete('/api/recipient-shares/'+f.albumShare.id);await page.goto(app.url+'/albums');await expect(page.getByRole('button',{name:'Open album Summer holiday',exact:true})).toHaveCount(0);
});

test('received contributor albums share browsing controls, uploader cards and the Library add flow',async({page,app,browser},info)=>{
 const f=await seed(page,app);expect((await app.owner.patch('/api/recipient-shares/'+f.albumShare.id,{data:{permission:'CONTRIBUTE'}})).ok()).toBe(true);
 const target='factory/evidence/received-album-parity-1109a';mkdirSync(target,{recursive:true});
 const ownerContext=await browser.newContext({storageState:await app.owner.storageState(),serviceWorkers:'block'}),ownerPage=await ownerContext.newPage();
 try{
  await ownerPage.goto(app.url+'/albums/'+f.album.id);await expect(ownerPage.locator('.album-media .media-card')).toHaveCount(1);
  await page.goto(app.url+'/received/'+f.albumShare.id);await expect(page.locator('.album-media .media-card')).toHaveCount(1);
  for(const p of [ownerPage,page]){await expect(p.locator('.album-hero-cover .thumbnail img')).toBeVisible();await expect(p.getByRole('button',{name:'View options',exact:true})).toBeVisible();await expect(p.getByRole('button',{name:'Filter album by person',exact:true})).toBeVisible();await expect(p.locator('.album-media .uploader-badge')).toHaveCount(1);}
  await expect(page.locator('.album-media .uploader-badge')).toContainText('sam');await expect(page.getByRole('button',{name:'More album actions',exact:true})).toHaveCount(0);await expect(page.getByRole('button',{name:'Share album',exact:true})).toHaveCount(0);
  await page.getByRole('button',{name:'View options',exact:true}).click();let panel=page.getByRole('dialog',{name:'View options'});await chooseSort(panel,'Name','A–Z');await panel.getByRole('searchbox',{name:'Filter by name'}).fill('holiday');await panel.getByRole('button',{name:'Show results'}).click();await expect(page.locator('.album-media .media-card')).toHaveCount(1);await page.reload();await expect(page.getByRole('button',{name:'View options',exact:true})).toBeVisible();
  await page.getByRole('button',{name:'View options',exact:true}).click();panel=page.getByRole('dialog',{name:'View options'});await panel.getByRole('searchbox',{name:'Filter by name'}).fill('');await panel.getByRole('button',{name:'Show results'}).click();
  // Contributors filter by person from the hero chips, which dim everyone else (Phase 6).
  await page.getByRole('button',{name:'Filter album by person',exact:true}).click();await page.getByRole('group',{name:'Uploaded by'}).getByRole('button',{name:/sam/}).click();await expect(page.locator('.album-media .media-card')).toHaveCount(1);await expect(page.locator('.album-tile.dimmed')).toHaveCount(0);await page.getByRole('button',{name:'Show everyone’s',exact:true}).click();
  await ownerPage.screenshot({path:join(target,'owned-'+info.project.name+'.png')});await page.screenshot({path:join(target,'received-'+info.project.name+'.png')});
  expect((await page.request.post(app.url+'/api/albums',{headers,data:{title:'My own audit album'}})).ok()).toBe(true);
  const uploaded=await page.request.put(app.url+'/api/upload?name=my-library.jpg',{headers:{...headers,'X-Upload-Id':crypto.randomUUID(),'Content-Type':'image/jpeg'},data:await sharp({create:{width:80,height:60,channels:3,background:'#668855'}}).jpeg().toBuffer()});expect(uploaded.ok()).toBe(true);const own=(await uploaded.json()).entry;
  const openPicker=async()=>{await page.goto(app.url+'/library');await page.locator('.library-select').click();await page.getByRole('button',{name:'Select my-library.jpg',exact:true}).click();await page.getByRole('region',{name:'Selected file actions'}).getByRole('button',{name:'Album',exact:true}).click();const dialog=page.getByRole('dialog',{name:'Add 1 photo to an album',exact:true});await expect(dialog).toBeVisible();return dialog;};
  const dialog=await openPicker();const sharedOption=dialog.getByRole('checkbox',{name:/Summer holiday/});await expect(sharedOption).toBeVisible();await page.screenshot({path:join(target,'library-picker-'+info.project.name+'.png')});await sharedOption.check();await dialog.getByRole('button',{name:'Add to Summer holiday',exact:true}).click();const added=page.getByRole('dialog',{name:'Added to Summer holiday'});await expect(added.getByRole('button',{name:'Open album',exact:true})).toBeVisible();await added.getByRole('button',{name:'Done',exact:true}).click();await expect(dialog).toHaveCount(0);
  await expect.poll(async()=>{const detail=await(await app.owner.get('/api/albums/'+f.album.id+'?sort=name')).json();return detail.entries.some((entry:any)=>entry.id===own.id&&entry.owner===f.member.id);}).toBe(true);
  await page.goto(app.url+'/received/'+f.albumShare.id);await expect(page.locator('.album-media .media-card')).toHaveCount(2);await expect(page.locator('.album-media .uploader-badge').filter({hasText:'You'})).toBeVisible();await expect(page.locator('.album-media .uploader-badge').filter({hasText:'sam'})).toBeVisible();await page.locator('.album-media').scrollIntoViewIfNeeded();await page.screenshot({path:join(target,'cards-'+info.project.name+'.png')});
  await page.getByRole('button',{name:'Select',exact:true}).click();await expect(page.locator('.album-media .uploader-badge')).toHaveCount(0);await page.getByRole('button',{name:'Select my-library.jpg',exact:true}).click();await page.getByRole('button',{name:'Remove from album',exact:true}).click();const remove=page.getByRole('dialog',{name:'Remove from album?',exact:true});await expect(remove).toContainText('stay in your Library');await remove.getByRole('button',{name:'Remove from album',exact:true}).click();await expect(page.locator('.album-media .media-card')).toHaveCount(1);expect((await(await page.request.get(app.url+'/api/entries?view=media')).json()).entries.some((entry:any)=>entry.id===own.id)).toBe(true);
  await page.getByRole('button',{name:'Done',exact:true}).click();await page.getByRole('button',{name:'Add media',exact:true}).click();await page.getByRole('button',{name:/From your library/}).click();const candidates=page.getByRole('region',{name:/^Add photos to /});await candidates.getByRole('button',{name:/my-library.jpg/}).click();await candidates.getByRole('button',{name:/^Add 1 to /}).click();await expect(candidates).toHaveCount(0);await expect(page.locator('.album-media .media-card')).toHaveCount(2);
  await app.owner.patch('/api/recipient-shares/'+f.albumShare.id,{data:{permission:'VIEW',allowDownload:false}});await page.reload();await expect(page.locator('.album-media .media-card')).toHaveCount(2);await expect(page.locator('.album-media .uploader-badge')).toHaveCount(0);await expect(page.getByRole('button',{name:'View options',exact:true})).toBeVisible();await expect(page.getByRole('button',{name:'Add media',exact:true})).toHaveCount(0);
  const readonly=await openPicker();await expect(readonly.getByRole('checkbox',{name:/Summer holiday/})).toHaveCount(0);await expect(readonly.getByRole('checkbox',{name:/My own audit album/})).toBeVisible();await readonly.getByRole('button',{name:'Cancel',exact:true}).click();
 }finally{await ownerContext.close();}
});
