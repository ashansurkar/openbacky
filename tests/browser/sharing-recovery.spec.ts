import {test as base,expect,type Page} from '@playwright/test';
import {spawn,type ChildProcess} from 'node:child_process';
import {mkdtempSync,rmSync,mkdirSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
const evidence='factory/evidence/sharing-fixes-1008a/after';
const test=base.extend<{app:string}>({app:async({},use)=>{
 const directory=mkdtempSync(join(tmpdir(),'openbacky-sharing-audit-'));let child:ChildProcess|undefined;
 try{
  child=spawn('bun',['server/index.ts'],{env:{...process.env,DATA_DIR:directory,HOST:'127.0.0.1',PORT:'0',PUBLIC_ORIGIN:'',SETUP_TOKEN:'sharing-audit-fixture-long-enough-key'},stdio:['ignore','pipe','pipe']});
  const url=await new Promise<string>((resolve,reject)=>{let logs='';const timer=setTimeout(()=>reject(Error(logs)),10000);child!.stderr!.on('data',d=>logs+=d);child!.stdout!.on('data',d=>{const match=/listening on 127.0.0.1:(\d+)/.exec(String(d));if(match){clearTimeout(timer);resolve('http://127.0.0.1:'+match[1]);}});child!.once('exit',()=>{clearTimeout(timer);reject(Error(logs));});});await use(url);
 }finally{if(child&&child.exitCode===null&&child.signalCode===null)await new Promise<void>(resolve=>{child!.once('exit',resolve);child!.kill('SIGTERM');});rmSync(directory,{recursive:true,force:true});}
}});
test.use({serviceWorkers:'block'});
const headers={'X-Openbacky':'1'};
async function prepare(page:Page,app:string){await page.request.post(app+'/api/auth/setup',{headers,data:{email:'sharing-owner@example.test',password:'sharing-audit-fixture-password',setupToken:'sharing-audit-fixture-long-enough-key'}});}
async function post(page:Page,app:string,path:string,data:any){const response=await page.request.post(app+'/api'+path,{headers,data});expect(response.ok()).toBe(true);return response.json();}
async function capture(page:Page,name:string){mkdirSync(evidence,{recursive:true});await page.screenshot({path:evidence+'/'+name+'.png',mask:[page.locator('.new-link input,.new-link input')]});}
async function album(page:Page,app:string){return(await post(page,app,'/albums',{title:'Family holiday — audit album'})).album;}
async function openAlbum(page:Page,app:string,id:string){await page.goto(app+'/albums/'+id);await page.getByRole('button',{name:'Share album',exact:true}).click();return page.getByRole('dialog',{name:/^Share /});}

test('album role and download edits preserve expiry; explicit duration edits renew it',async({page,app})=>{
 await prepare(page,app);const person=await post(page,app,'/users',{email:'timed@example.test',displayName:'Timed recipient'}),collection=await album(page,app),grant=await post(page,app,'/recipient-shares',{albumId:collection.id,recipientId:person.id,permission:'VIEW',allowDownload:true,hours:1});let changes:any;
 await page.route('**/api/recipient-shares/'+grant.id,route=>{changes=route.request().postDataJSON();return route.continue();});const dialog=await openAlbum(page,app,collection.id);await dialog.getByRole('tab',{name:'People',exact:true}).click();await dialog.getByRole('button',{name:/Edit access for /}).first().click();await dialog.locator('.download-switch').filter({has:page.getByRole('checkbox',{name:'Downloads & copies',exact:true})}).click();await expect.poll(()=>changes?.allowDownload).toBe(false);expect(changes).not.toHaveProperty('hours');
 await expect.poll(async()=>{const body=await(await page.request.get(app+'/api/albums/'+collection.id+'/grants')).json();return body.recipients.find((r:any)=>r.id===grant.id).expires_at;}).toBe(grant.expiresAt);
 const row=dialog.locator('.shared-person').filter({hasText:'Timed recipient'});await row.getByLabel('Access for '+person.username,{exact:true}).click();await page.getByRole('option',{name:'Contribute',exact:true}).click();await expect.poll(()=>changes?.permission).toBe('CONTRIBUTE');expect(changes).not.toHaveProperty('hours');await row.getByLabel('Duration for '+person.username).click();await page.getByRole('option',{name:'1 day',exact:true}).click();await expect.poll(()=>changes?.hours).toBe(24);
});
test('album guest settings preserve expiry and expired account settings do not revive access',async({page,app})=>{
 await prepare(page,app);const collection=await album(page,app),account={id:crypto.randomUUID(),recipient:crypto.randomUUID(),display_name:'Expired account',username:'expired.account',permission:'VIEW',expires_at:Date.now()-1000,status:'expired',allow_download:1},guest={id:crypto.randomUUID(),email:'guest@example.test',permission:'VIEW',duration_hours:24,access_expires:Date.now()+500000,accepted_at:1,status:'active',allow_download:1};let changed:any;
 await page.route('**/api/albums/'+collection.id+'/grants',route=>route.fulfill({json:{members:[],grants:[],guests:[guest],recipients:[account],links:[],canManageExternal:true}}));await page.route('**/api/recipient-shares/'+account.id,route=>{changed=route.request().postDataJSON();return route.fulfill({json:{ok:true}});});await page.route('**/api/albums/'+collection.id+'/guests/'+guest.id,route=>{changed=route.request().postDataJSON();return route.fulfill({json:{ok:true}});});const dialog=await openAlbum(page,app,collection.id);await dialog.getByRole('tab',{name:'People',exact:true}).click();await dialog.getByRole('button',{name:/Edit access for /}).first().click();await dialog.locator('.download-switch').filter({has:page.getByRole('checkbox',{name:'Downloads & copies',exact:true})}).click();await expect.poll(()=>changed?.allowDownload).toBe(false);expect(changed).not.toHaveProperty('hours');changed=null;await dialog.getByRole('button',{name:'Edit access for guest@example.test',exact:true}).click();await dialog.locator('.download-switch').filter({has:page.getByRole('checkbox',{name:'Downloads',exact:true})}).click();await expect.poll(()=>changed?.allowDownload).toBe(false);expect(changed).not.toHaveProperty('hours');
});
test('folder sharing persists household and email selections while public links are unavailable',async({page,app})=>{
 await prepare(page,app);
 await post(page,app,'/users',{email:'sam@example.test',displayName:'Sam Taylor'});
 await post(page,app,'/users',{email:'lee@example.test',displayName:'Lee Taylor'});
 const folder=(await post(page,app,'/folders',{name:'Family documents'})).entry;
 await page.route('**/api/shares',route=>route.fulfill({status:503,json:{error:'Links unavailable.'}}));
 await page.goto(app+'/library/'+folder.id+'?storage=managed&mode=files');
 const open=async()=>{
  await page.getByRole('button',{name:'Folder settings',exact:true}).click();
  await page.getByRole('button',{name:'Share folder',exact:true}).click();
 };
 await open();
 const dialog=page.getByRole('dialog',{name:/^Share /}),submit=dialog.getByRole('button',{name:'Share folder',exact:true});
 const done=dialog.getByRole('button',{name:'Done',exact:true});
 await dialog.getByRole('button',{name:/Sam Taylor/}).click();
 await dialog.getByLabel('Access',{exact:true}).click();
 await page.getByRole('option',{name:'Manage',exact:true}).click();
 await expect(done).toHaveCount(0);
 await expect(submit).toBeEnabled();
 await submit.click();
 await expect(dialog.getByRole('status').filter({hasText:'Shared'})).toBeVisible();
 await done.click();
 await expect(dialog).toHaveCount(0);
 await open();
 const rows=dialog.locator('.shared-person');
 await expect(rows.filter({hasText:'Sam Taylor'})).toContainText('Manage');
 await dialog.getByRole('tab',{name:'People',exact:true}).click();
 await dialog.getByLabel('Find a person').fill('lee@example.test');
 await dialog.getByRole('radio',{name:/Lee Taylor/}).click();
 await expect(done).toHaveCount(0);
 await expect(submit).toBeEnabled();
 await submit.click();
 await expect(rows.filter({hasText:'Lee Taylor'})).toContainText('View');
 await expect(done).toBeVisible();
});

async function openFamilyFolder(page:Page,app:string){
 await page.goto(app+'/library?mode=files');
 await page.getByRole('button',{name:'Folder settings for Family documents',exact:true}).click();
 await page.getByRole('button',{name:'Share folder',exact:true}).click();
 return page.getByRole('dialog',{name:/^Share /});
}

for(const first of ['links','people'])test('folder sharing waits for the full count when '+first+' load first',async({page,app},info)=>{
 await prepare(page,app);
 const user=await post(page,app,'/users',{email:'sam@example.test',displayName:'Sam Taylor'});
 const folder=(await post(page,app,'/folders',{name:'Family documents'})).entry;
 await post(page,app,'/recipient-shares',{entryId:folder.id,recipientId:user.id,permission:'VIEW'});
 let release!:()=>void;
 const pending=new Promise<void>(resolve=>release=resolve);
 await page.route('**/api/folders/'+folder.id+'/access',async route=>{
  if(first==='links')await pending;
  await route.continue();
 });
 await page.route('**/api/shares',async route=>{
  if(first==='people')await pending;
  await route.fulfill({json:{shares:[{id:crypto.randomUUID(),entry_id:folder.id}],nextCursor:null}});
 });
 const dialog=await openFamilyFolder(page,app),list=dialog.getByRole('region',{name:'People with access'});
 try{
  await expect(list.locator('.shared-person')).toHaveCount(1);
  await page.screenshot({path:info.outputPath('partial-list.png'),animations:'disabled'});
  await expect(list.getByRole('heading')).toHaveText('People with access');
  await expect(list.getByRole('status')).toHaveText('Checking access…');
 }finally{release();}
 await expect(list.locator('.shared-person')).toHaveCount(2);
 await expect(list.getByRole('heading',{name:'People with access 2',exact:true})).toBeVisible();
 await expect(list.getByRole('status')).toHaveCount(0);
});

test('folder sharing keeps a failed lookup visible until access is verified',async({page,app},info)=>{
 await prepare(page,app);
 const user=await post(page,app,'/users',{email:'sam@example.test',displayName:'Sam Taylor'});
 const folder=(await post(page,app,'/folders',{name:'Family documents'})).entry;
 await post(page,app,'/recipient-shares',{entryId:folder.id,recipientId:user.id,permission:'MANAGE'});
 await page.route('**/api/folders/'+folder.id+'/access',route=>route.fulfill({status:503,json:{error:'Unavailable'}}),{times:1});
 const dialog=await openFamilyFolder(page,app),list=dialog.getByRole('region',{name:'People with access'});
 await expect(list).toContainText('Access list unavailable.');
 await dialog.getByRole('button',{name:/Sam Taylor/}).click();
 await expect(list).toContainText('Access list unavailable.');
 await expect(list.getByRole('heading')).toHaveText('People with access');
 await page.screenshot({path:info.outputPath('access-unavailable.png')});
 await expect(dialog.getByRole('button',{name:'Share folder',exact:true})).toBeDisabled();
 await dialog.getByRole('tab',{name:'People',exact:true}).click();
 await dialog.getByLabel('Find a person').fill('sam@example.test');
 await dialog.getByRole('radio',{name:/Sam Taylor/}).click();
 await expect(list).toContainText('Access list unavailable.');
 await dialog.getByRole('button',{name:'Retry access lookup'}).click();
 await expect(list).toContainText('Sam Taylor');
 await expect(list).toContainText('Manage');
 await expect(list.getByRole('heading',{name:'People with access 1',exact:true})).toBeVisible();
 await expect(dialog.getByRole('button',{name:'Share folder',exact:true})).toHaveCount(0);
});

for(const way of ['household','email'])test('folder sharing reconciles a lost '+way+' response without resubmitting',async({page,app})=>{
 await prepare(page,app);
 await post(page,app,'/users',{email:'sam@example.test',displayName:'Sam Taylor'});
 await post(page,app,'/folders',{name:'Family documents'});
 let attempts=0;
 await page.route('**/api/recipient-shares',async route=>{
  attempts++;
  // Commit the actual grant and drop only the reply to the browser.
  expect((await route.fetch()).status()).toBe(201);
  await route.abort('failed');
 });
 const dialog=await openFamilyFolder(page,app);
 if(way==='household')await dialog.getByRole('button',{name:/Sam Taylor/}).click();
 else{
  await dialog.getByRole('tab',{name:'People',exact:true}).click();
  await dialog.getByLabel('Find a person').fill('sam@example.test');
  await dialog.getByRole('radio',{name:/Sam Taylor/}).click();
 }
 const submit=dialog.getByRole('button',{name:'Share folder',exact:true});
 await submit.click();
 await expect(dialog.getByRole('region',{name:'People with access'})).toContainText('Sam Taylor');
 await expect(submit).toHaveCount(0);
 await expect(dialog.getByRole('button',{name:'Done',exact:true})).toBeVisible();
 expect(attempts).toBe(1);
});

test('folder sharing reconciles a lost guest invitation even when the first refresh fails',async({page,app})=>{
 await prepare(page,app);
 const folder=(await post(page,app,'/folders',{name:'Family documents'})).entry;
 const email='guest@example.test',guest={id:crypto.randomUUID(),email,permission:'VIEW',status:'pending',duration_hours:168};
 let attempts=0;
 await page.route('**/api/recipients?q=*',route=>route.fulfill({json:{recipients:[],guests:[],guestSupported:true}}));
 await page.route('**/api/folders/'+folder.id+'/guests',route=>{attempts++;return route.abort('failed');});
 const dialog=await openFamilyFolder(page,app);
 await dialog.getByRole('tab',{name:'People',exact:true}).click();
 await dialog.getByLabel('Find a person').fill(email);
 await dialog.getByRole('radio',{name:/guest@example.test/}).click();
 const access='**/api/folders/'+folder.id+'/access';
 await page.route(access,route=>route.fulfill({json:{recipients:[],guests:[guest]}}));
 await page.route(access,route=>route.abort('failed'),{times:1});
 const invite=dialog.getByRole('button',{name:'Invite email guest',exact:true});
 await invite.click();
 const retry=dialog.getByRole('button',{name:'Retry access lookup'});
 await expect(retry).toBeVisible();
 await expect(invite).toBeDisabled();
 await retry.click();
 await expect(dialog.getByRole('region',{name:'People with access'})).toContainText(email);
 await expect(invite).toHaveCount(0);
 expect(attempts).toBe(1);
});

test('folder sharing shows progress and keeps the selection after a failed request',async({page,app})=>{
 await prepare(page,app);
 await post(page,app,'/users',{email:'sam@example.test',displayName:'Sam Taylor'});
 const folder=(await post(page,app,'/folders',{name:'Family documents'})).entry;
 const dialog=await openFamilyFolder(page,app),submit=dialog.getByRole('button',{name:'Share folder',exact:true});
 await dialog.getByRole('button',{name:/Sam Taylor/}).click();
 let release!:()=>void;
 const pending=new Promise<void>(resolve=>release=resolve);
 await page.route('**/api/recipient-shares',async route=>{
   await pending;
   await route.fulfill({status:503,json:{error:'Please try again.'}});
 },{times:1});
 await submit.click();
 try{await expect(dialog.getByRole('button',{name:'Sharing…'})).toBeDisabled();}finally{release();}
 await expect(dialog.getByRole('alert')).toContainText('Please try again.');
 await expect(submit).toBeEnabled();
 await submit.click();
 await expect(dialog.getByRole('region',{name:'People with access'})).toContainText('Sam Taylor');
});

test('folder switching from Manage to External shows View and submits that choice',async({page,app},info)=>{
 await prepare(page,app);await post(page,app,'/users',{email:'sam@example.test',displayName:'Sam Taylor'});const folder=(await post(page,app,'/folders',{name:'Family documents'})).entry,person={id:crypto.randomUUID(),display_name:'External friend',username:'external.friend',household:false};let sent:any;
 await page.route('**/api/recipients?q=*',route=>route.fulfill({json:{recipients:[person],guests:[],guestSupported:true}}));await page.route('**/api/recipient-shares',route=>{sent=route.request().postDataJSON();return route.fulfill({status:201,json:{id:crypto.randomUUID()}});});await page.goto(app+'/library/'+folder.id+'?storage=managed&mode=files');await page.getByRole('button',{name:'Folder settings',exact:true}).click();await page.getByRole('button',{name:'Share folder',exact:true}).click();const dialog=page.getByRole('dialog',{name:/^Share /});await dialog.getByRole('button',{name:/Sam Taylor/}).click();await dialog.getByLabel('Access',{exact:true}).click();await page.getByRole('option',{name:'Manage',exact:true}).click();await dialog.getByRole('tab',{name:'People',exact:true}).click();await dialog.getByLabel('Find a person').fill('friend@example.test');await dialog.getByRole('radio').click();await expect(dialog.getByLabel('Access',{exact:true})).toContainText('View');await capture(page,'folder-external-role-'+info.project.name);await dialog.getByRole('button',{name:'Share folder',exact:true}).click();expect(sent.permission).toBe('VIEW');
});
test('hosted folder search offers an email guest with supported role, duration and download controls',async({page,app},info)=>{
 await prepare(page,app);const folder=(await post(page,app,'/folders',{name:'Guest contributions'})).entry;let invitation:any;await page.route('**/api/recipients?q=*',route=>route.fulfill({json:{recipients:[],guests:[],guestSupported:true}}));await page.route('**/api/folders/'+folder.id+'/guests',route=>{invitation=route.request().postDataJSON();return route.fulfill({status:201,json:{kind:'guest',id:crypto.randomUUID()}});});await page.goto(app+'/library/'+folder.id+'?storage=managed&mode=files');await page.getByRole('button',{name:'Folder settings',exact:true}).click();await page.getByRole('button',{name:'Share folder',exact:true}).click();const dialog=page.getByRole('dialog',{name:/^Share /});await dialog.getByRole('tab',{name:'People',exact:true}).click();await dialog.getByLabel('Find a person').fill('guest@example.test');await dialog.getByRole('radio',{name:/guest@example.test/}).click();await dialog.getByLabel('Access',{exact:true}).click();await expect(page.getByRole('option',{name:'Manage',exact:true})).toHaveCount(0);await page.getByRole('option',{name:'Contribute',exact:true}).click();await dialog.getByLabel('Access duration').click();await expect(page.getByRole('option',{name:'Until revoked',exact:true})).toHaveCount(0);await page.getByRole('option',{name:'1 day',exact:true}).click();await dialog.getByRole('checkbox',{name:'Allow downloads',exact:true}).uncheck();await capture(page,'folder-email-guest-'+info.project.name);await dialog.getByRole('button',{name:'Invite email guest',exact:true}).click();await expect.poll(()=>invitation).toEqual({email:'guest@example.test',permission:'CONTRIBUTE',allowDownload:false,hours:24});
});
test('album clipboard failures show persisted links and retry without creating or rotating again',async({page,app},info)=>{
 await prepare(page,app);const collection=await album(page,app),dialog=await openAlbum(page,app,collection.id);await expect(dialog.getByRole('heading',{name:'Share “'+collection.title+'”'})).toBeVisible();await dialog.getByRole('tab',{name:'Link',exact:true}).click();await dialog.getByRole('radio',{name:/Anyone can view/}).check();await page.evaluate(()=>Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async()=>{throw Error('Clipboard unavailable');}}}));let creations=0,rotations=0;
 page.on('request',request=>{if(request.method()==='POST'&&request.url().endsWith('/links'))creations++;if(request.method()==='POST'&&request.url().endsWith('/replace'))rotations++;});await dialog.getByRole('button',{name:'Create link',exact:true}).click();await expect(dialog.getByRole('region',{name:'People with access'}).getByText('Link',{exact:true})).toBeVisible();await expect(dialog.getByLabel('Your link',{exact:true})).toBeVisible();await expect(dialog.getByRole('alert')).toContainText('copy');await dialog.getByRole('alert').scrollIntoViewIfNeeded();await capture(page,'clipboard-recovery-'+info.project.name);await dialog.getByRole('button',{name:'Copy link',exact:true}).click();expect(creations).toBe(1);expect(rotations).toBe(0);await page.evaluate(()=>Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async(value:string)=>{(window as any).copiedSharingLink=value;}}}));await dialog.getByRole('button',{name:'Copy link',exact:true}).click();await expect(dialog.getByRole('button',{name:'Copied',exact:true})).toBeVisible();expect(await page.evaluate(()=>((window as any).copiedSharingLink===(document.querySelector('.new-link input') as HTMLInputElement).value))).toBe(true);expect(creations).toBe(1);expect(rotations).toBe(0);await page.evaluate(()=>Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async()=>{throw Error('Clipboard unavailable');}}}));await dialog.getByRole('button',{name:'Edit access for Link'}).click();await dialog.getByRole('button',{name:'Replace and copy this link'}).click();await expect.poll(()=>rotations).toBe(1);await dialog.getByRole('button',{name:'Copy link',exact:true}).click();expect(rotations).toBe(1);
 const state=await(await page.request.get(app+'/api/albums/'+collection.id+'/grants')).json();expect(state.links).toHaveLength(1);
 // Links revoke from their row in People with access, after a confirmation (Phase 6).
 await dialog.getByRole('button',{name:'Revoke link',exact:true}).click();await dialog.getByRole('button',{name:'Revoke',exact:true}).click();await expect(dialog.getByLabel('Your link',{exact:true})).toHaveCount(0);
});
test('sharing identifies duplicate household names and sizes external radios',async({page,app},info)=>{
 await prepare(page,app);for(const [email,username] of [['one@example.test','alex.one'],['two@example.test','alex.two']])await post(page,app,'/users',{email,username,displayName:'Alex'});const folder=(await post(page,app,'/folders',{name:'Important documents'})).entry,collection=await album(page,app);await page.request.put(app+'/api/upload?name=private-note.txt',{headers:{...headers,'X-Upload-Id':crypto.randomUUID(),'Content-Type':'text/plain'},data:'Synthetic note'});await page.route('**/api/recipients?q=*',route=>route.fulfill({json:{recipients:[{id:crypto.randomUUID(),display_name:'External audit friend',username:'audit.friend',household:false}],guestSupported:true}}));
 for(const kind of ['folder','file','album']){await page.setViewportSize({width:info.project.name==='mobile-webkit'?390:1280,height:844});if(kind==='folder'){await page.goto(app+'/library/'+folder.id+'?storage=managed&mode=files');await page.getByRole('button',{name:'Folder settings',exact:true}).click();await page.getByRole('button',{name:'Share folder',exact:true}).click();}if(kind==='file'){await page.goto(app+'/library?mode=files');await page.getByRole('button',{name:'Actions for private-note.txt'}).click();await page.getByRole('button',{name:'Share',exact:true}).click();}if(kind==='album')await openAlbum(page,app,collection.id);const dialog=page.getByRole('dialog',{name:/^Share /});await expect(dialog.getByRole('button',{name:'Alex @alex.one',exact:true})).toBeVisible();await expect(dialog.getByRole('button',{name:'Alex @alex.two',exact:true})).toBeVisible();await capture(page,kind+'-identities-'+info.project.name);await dialog.getByRole('tab',{name:'People',exact:true}).click();await dialog.getByLabel('Find a person').fill('@audit.friend');await expect(dialog.getByRole('radio')).toBeVisible();if(kind!=='album'){const radio=dialog.getByRole('radio');await expect(radio).toBeVisible();const box=await radio.boundingBox();expect(box!.width).toBeLessThanOrEqual(22);expect(box!.height).toBeLessThanOrEqual(22);await capture(page,kind+'-radio-'+info.project.name);}await page.setViewportSize({width:320,height:844});expect(await dialog.evaluate(n=>n.scrollWidth<=n.clientWidth)).toBe(true);await dialog.getByRole('button',{name:kind==='album'?'Close sharing':'Done',exact:true}).click();}
});


test('account Until revoked duration resets when switching to an album email guest',async({page,app})=>{
 await prepare(page,app);const collection=await album(page,app);await page.route('**/api/recipients?q=*',route=>route.fulfill({json:{recipients:route.request().url().includes('account.friend')?[{id:crypto.randomUUID(),username:'account.friend',household:false}]:[],guests:[],guestSupported:true}}));const dialog=await openAlbum(page,app,collection.id);await dialog.getByRole('tab',{name:'People',exact:true}).click();await dialog.getByLabel('Find a person').fill('@account.friend');await dialog.getByRole('radio',{name:/account.friend/}).click();await dialog.getByLabel('Access duration').click();await page.getByRole('option',{name:'Until revoked',exact:true}).click();await dialog.getByRole('button',{name:'Change person',exact:true}).click();await dialog.getByLabel('Find a person').fill('new-guest@example.test');await dialog.getByRole('radio',{name:/new-guest@example.test/}).click();await expect(dialog.getByLabel('Access duration')).toContainText('7 days');await dialog.getByLabel('Access duration').click();await expect(page.getByRole('option',{name:'Until revoked',exact:true})).toHaveCount(0);await page.getByRole('option',{name:'7 days',exact:true}).click();
});

test('account administrator shares a member-owned album without gaining content management',async({page,app},info)=>{
 await prepare(page,app);const admin=(await(await page.request.get(app+'/api/auth/status')).json()).user;
 const author=await post(page,app,'/users',{email:'album-author@example.test',displayName:'Album author'});
 await post(page,app,'/auth/login',{email:'album-author@example.test',password:author.temporaryPassword});
 await post(page,app,'/auth/password',{currentPassword:author.temporaryPassword,newPassword:'album-author-fixture-password'});
 const collection=(await post(page,app,'/albums',{title:'Family holiday — member album'})).album;
 await page.request.put(app+'/api/albums/'+collection.id+'/grants',{headers,data:{userId:admin.id,permission:'VIEW'}});
 await post(page,app,'/auth/login',{email:'sharing-owner@example.test',password:'sharing-audit-fixture-password'});
 const friend=await post(page,app,'/users',{email:'album-friend@example.test',username:'album.friend',displayName:'Album friend'});
 await page.goto(app+'/albums/'+collection.id);await expect(page.getByRole('heading',{name:collection.title,exact:true,level:1})).toBeVisible();
 const evidence='factory/evidence/album-admin-sharing-1026a/'+(process.env.ALBUM_SHARING_BASELINE?'before':'after');mkdirSync(evidence,{recursive:true});
 await expect(page.getByRole('button',{name:'More album actions'})).toHaveCount(0);await expect(page.getByRole('button',{name:'Add media',exact:true})).toHaveCount(0);
 if(process.env.ALBUM_SHARING_BASELINE){await expect(page.getByRole('button',{name:'Share album',exact:true})).toHaveCount(0);await page.screenshot({path:evidence+'/album-'+info.project.name+'.png'});return;}
 await page.screenshot({path:evidence+'/album-'+info.project.name+'.png'});
 await page.getByRole('button',{name:'Share album',exact:true}).click();const dialog=page.getByRole('dialog',{name:/^Share /});
 await expect(dialog.getByText('Your account administrator role lets you manage external sharing.',{exact:false})).toBeVisible();
 // The administrator's own household grant is listed but cannot be edited from here.
 await expect(dialog.locator('.shared-person[data-kind=household]')).toHaveCount(1);await expect(dialog.locator('.shared-person[data-kind=household]').getByRole('button',{name:/^Edit access for /})).toHaveCount(0);
 await dialog.getByRole('tab',{name:'People',exact:true}).click();await dialog.getByLabel('Find a person').fill('@album.friend');await dialog.getByRole('radio',{name:/Album friend/}).click();await dialog.getByRole('button',{name:'Share album',exact:true}).click();
 await expect(dialog.locator('.shared-person').filter({hasText:'Album friend'})).toBeVisible();
 await dialog.getByRole('tab',{name:'Link',exact:true}).click();await dialog.getByRole('radio',{name:/Anyone can view/}).check();await dialog.getByRole('button',{name:'Create link',exact:true}).click();await expect(dialog.getByRole('region',{name:'People with access'}).getByText('Link',{exact:true})).toBeVisible();
 expect(await dialog.evaluate(node=>node.scrollWidth<=node.clientWidth)).toBe(true);await dialog.getByRole('region',{name:'People with access'}).getByText('Link',{exact:true}).scrollIntoViewIfNeeded();await page.screenshot({path:evidence+'/sharing-'+info.project.name+'.png',mask:[page.locator('.new-link input')]});
 await dialog.getByRole('button',{name:'Edit access for Link'}).click();await dialog.getByRole('button',{name:'Revoke link',exact:true}).click();await dialog.getByRole('button',{name:'Revoke',exact:true}).click();await expect(dialog.getByRole('region',{name:'People with access'}).getByText('Link',{exact:true})).toHaveCount(0);
 await dialog.getByRole('tab',{name:'People',exact:true}).click();await dialog.getByRole('button',{name:/Edit access for /}).click();await dialog.getByRole('button',{name:'Revoke access',exact:true}).click();await dialog.getByRole('button',{name:'Revoke',exact:true}).click();await expect(dialog.locator('.shared-person').filter({hasText:'Album friend'})).toHaveCount(0);
 const access=await(await page.request.get(app+'/api/albums/'+collection.id+'/grants')).json();expect(access.links).toEqual([]);expect(access.recipients).toEqual([]);
});

test('saved file link copies from the reopened share sheet and Shared after a reload',async({page,app})=>{
 await prepare(page,app);
 const uploaded=await page.request.put(app+'/api/upload?name=packing-list.txt',{headers:{...headers,'X-Upload-Id':crypto.randomUUID(),'Content-Type':'text/plain'},data:'Packing list'});
 expect(uploaded.ok()).toBe(true);
 await page.addInitScript(()=>Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async(text:string)=>{(window as any).copiedShare=text;}}}));
 const openFile=async()=>{await page.getByRole('button',{name:'Actions for packing-list.txt'}).click();await page.getByRole('button',{name:'Share',exact:true}).click();};
 await page.goto(app+'/library?mode=files');await openFile();
 const sheet=page.getByRole('dialog',{name:/Share /});
 await sheet.getByRole('tab',{name:'Link',exact:true}).click();await sheet.getByRole('button',{name:'Create link',exact:true}).click();
 const address=await sheet.getByLabel('Your link',{exact:true}).inputValue();
 await sheet.getByRole('button',{name:'Done',exact:true}).click();await page.reload();await openFile();
 await sheet.getByRole('button',{name:'Copy link',exact:true}).click();await expect.poll(()=>page.evaluate(()=>Boolean((window as any).copiedShare))).toBe(true);
 expect(await page.evaluate(url=>(window as any).copiedShare===url,address)).toBe(true);
 await page.goto(app+'/shares');await page.reload();const row=page.locator('.share-row').filter({hasText:'packing-list.txt'});
 await row.getByRole('button',{name:'Copy link',exact:true}).click();await expect(row.getByRole('button',{name:'Copied',exact:true})).toBeVisible();
 expect(await page.evaluate(url=>(window as any).copiedShare===url,address)).toBe(true);
 await page.reload();await page.evaluate(()=>Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async()=>{throw Error('Clipboard unavailable');}}}));
 await row.getByRole('button',{name:'Copy link',exact:true}).click();
 const manual=row.getByRole('textbox',{name:'Copy this address'});await expect(manual).toBeVisible();expect((await manual.inputValue())===address).toBe(true);
});

test('Shared previews four files and opens the full mixed collection',async({page,app},info)=>{
 await prepare(page,app);const ids:string[]=[];
 const {readFileSync}=await import('node:fs');
 for(const [name,source] of [['Beach.jpg','family-beach.jpg'],['Family.jpg','family-moment.jpg'],['Packing list.txt',''],['Booking.txt',''],['Directions.txt',''],['Notes.txt','']]){
   const upload=await page.request.put(app+'/api/upload?name='+encodeURIComponent(name),{headers:{...headers,'X-Upload-Id':crypto.randomUUID(),'Content-Type':source?'image/jpeg':'text/plain'},data:source?readFileSync('marketing-site/assets/'+source):name});
   expect(upload.ok()).toBe(true);ids.push((await upload.json()).entry.id);
 }
 await post(page,app,'/shares',{entryId:ids[3],hours:0,allowDownload:true});
 await post(page,app,'/shares',{entryId:ids[0],hours:24,allowDownload:false});
 const collection=(await post(page,app,'/albums',{title:'Beach weekend',hidden:true,entryIds:ids})).album;
 await post(page,app,'/albums/'+collection.id+'/links',{minutes:30});
 await page.goto(app+'/shares');const row=page.locator('.share-row').filter({hasText:'Beach weekend'}),strip=row.getByRole('button',{name:'View files in Beach weekend'});
 await expect(strip).toContainText('+2 more');await expect(strip.locator('.sample')).toHaveCount(4);
 await expect(strip.locator('img.ready')).toHaveCount(2,{timeout:20000});const directory='factory/evidence/saved-share-links-1204a';
 await expect(strip.locator('img.ready').first()).toHaveCSS('opacity','1');
 await page.screenshot({path:directory+'/after-'+info.project.name+'.png'});await strip.click();
 const sheet=page.getByRole('dialog',{name:'Beach weekend'});await expect(sheet.getByRole('listitem')).toHaveCount(6);await expect(sheet.getByText('Booking.txt')).toBeVisible();
 await expect(sheet.locator('img.ready')).toHaveCount(2);expect(await sheet.evaluate(node=>node.scrollWidth<=node.clientWidth)).toBe(true);
 await expect(sheet).toHaveCSS('clip-path','none');await expect(sheet.locator('img.ready').first()).toHaveCSS('opacity','1');
 await page.screenshot({path:directory+'/files-'+info.project.name+'.png'});await sheet.getByRole('button',{name:'Close shared files'}).click();
 await expect(sheet).toHaveCount(0);await expect(strip).toBeFocused();
});
