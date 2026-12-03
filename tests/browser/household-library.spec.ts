import {test as base,expect,type Page} from '@playwright/test';
import {openTileActions} from './tile-actions';
import {spawn,execFileSync,type ChildProcess} from 'node:child_process';
import {mkdtempSync,rmSync,mkdirSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import sharp from 'sharp';
import {setLibraryLayout} from './collection-controls';
const before=process.env.LIBRARY_SHARE_BEFORE==='1',appRoot=process.env.LIBRARY_SHARE_APP_ROOT||process.cwd();
const evidence=resolve('factory/evidence/shared-library-parity-1010a',before?'before':'after');
const test=base.extend<{app:{url:string;database:string}}>({app:async({},use)=>{
 const directory=mkdtempSync(join(tmpdir(),'openbacky-library-shares-'));let child:ChildProcess|undefined;
 try{
  child=spawn('bun',[join(appRoot,'server/index.ts')],{cwd:appRoot,env:{...process.env,DATA_DIR:directory,HOST:'127.0.0.1',PORT:'0',PUBLIC_ORIGIN:'',SETUP_TOKEN:'library-share-fixture-long-enough-key'},stdio:['ignore','pipe','pipe']});
  const url=await new Promise<string>((resolve,reject)=>{let logs='';const timer=setTimeout(()=>reject(Error(logs)),10000);child!.stderr!.on('data',d=>logs+=d);child!.stdout!.on('data',d=>{const match=/listening on 127.0.0.1:(\d+)/.exec(String(d));if(match){clearTimeout(timer);resolve('http://127.0.0.1:'+match[1]);}});child!.once('exit',()=>{clearTimeout(timer);reject(Error(logs));});});
  await use({url,database:join(directory,'openbacky.sqlite')});
 }finally{if(child&&child.exitCode===null&&child.signalCode===null)await new Promise<void>(resolve=>{child!.once('exit',resolve);child!.kill('SIGTERM');});rmSync(directory,{recursive:true,force:true});}
}});
test.use({serviceWorkers:'block'});
function mutate(database:string,sql:string,values:string[]=[]){execFileSync('bun',['-e',"import {Database} from 'bun:sqlite';const db=new Database(process.argv[1]);db.query(process.argv[2]).run(...JSON.parse(process.argv[3]));db.close();",database,sql,JSON.stringify(values)]);}
async function prepare(page:Page,app:{url:string;database:string}){
 const headers={'X-Openbacky':'1'};
 await page.request.post(app.url+'/api/auth/setup',{headers,data:{email:'owner@example.test',password:'library-owner-password',setupToken:'library-share-fixture-long-enough-key'}});
 const owner=(await(await page.request.get(app.url+'/api/auth/status')).json()).user;
 const member=await(await page.request.post(app.url+'/api/users',{headers,data:{email:'jerusha@example.test',role:'MEMBER'}})).json();
 await page.request.post(app.url+'/api/auth/logout',{headers});
 await page.request.post(app.url+'/api/auth/login',{headers,data:{email:'jerusha@example.test',password:member.temporaryPassword}});
 await page.request.post(app.url+'/api/auth/password',{headers,data:{currentPassword:member.temporaryPassword,newPassword:'library-member-password'}});
 const recipient=(await(await page.request.get(app.url+'/api/auth/status')).json()).user;
 const fixture=JSON.parse(execFileSync('bun',['-e',"import {Database} from 'bun:sqlite';import {libraryShareFixture} from './tests/fixtures/library-shares';const db=new Database(process.argv[1]);const fixture=libraryShareFixture(db,process.argv[2],process.argv[3]);console.log(JSON.stringify(fixture));db.close();",app.database,owner.id,recipient.id],{encoding:'utf8'}));
 const nested=crypto.randomUUID(),file=crypto.randomUUID(),photo=crypto.randomUUID();
 mutate(app.database,"INSERT INTO entries(id,owner,connector_id,parent,name,kind,size,created,modified) VALUES(?,?,?,?,'Photos','folder',0,1,1)",[nested,owner.id,fixture.connector,fixture.folder]);
 mutate(app.database,"INSERT INTO entries(id,owner,connector_id,parent,name,kind,size,mime,created,modified) VALUES(?,?,?,?,'notes.txt','file',0,'text/plain',1,1)",[file,owner.id,fixture.connector,fixture.folder]);
 mutate(app.database,"INSERT INTO entries(id,owner,connector_id,parent,name,kind,size,mime,created,modified) VALUES(?,?,?,?,'photo.jpg','file',0,'image/jpeg',1,1)",[photo,owner.id,fixture.connector,fixture.folder]);
 return{...fixture,nested,file,photo,owner:owner.id,recipient:recipient.id};
}
async function capture(page:Page,name:string){mkdirSync(evidence,{recursive:true});await page.screenshot({path:join(evidence,name+'.png')});}

test('household Library shows owned and shared media in the same timeline',async({page,app},info)=>{
 const fixture=await prepare(page,app),own=crypto.randomUUID(),nestedPhoto=crypto.randomUUID();
 mutate(app.database,"UPDATE users SET display_name='Alex Owner' WHERE id=?",[fixture.owner]);
 mutate(app.database,"INSERT INTO entries(id,owner,parent,name,kind,size,mime,created,modified) VALUES(?,?,NULL,'member.jpg','file',0,'image/jpeg',2,2)",[own,fixture.recipient]);
 mutate(app.database,"INSERT INTO entries(id,owner,connector_id,parent,name,kind,size,mime,created,modified) VALUES(?,?,?,?,'nested.jpg','file',0,'image/jpeg',3,3)",[nestedPhoto,fixture.owner,fixture.connector,fixture.nested]);
 const thumbnail=await sharp(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="320" height="320"><rect width="320" height="320" fill="#326579"/><circle cx="220" cy="90" r="40" fill="#ffd26b"/><path d="M0 320 130 130 320 320" fill="#173b49"/></svg>')).webp().toBuffer();
 await page.route('**/api/**/thumbnail*',route=>route.fulfill({contentType:'image/webp',body:thumbnail}));
 await page.goto(app.url+'/library');
 await expect(page.getByRole('button',{name:'Preview member.jpg',exact:true})).toBeVisible();
 const directory=resolve('factory/evidence/shared-media-1015a',process.env.LIBRARY_FEED_BEFORE?'before':'after');mkdirSync(directory,{recursive:true});
 if(process.env.LIBRARY_FEED_BEFORE){await expect(page.getByRole('button',{name:'Open Folder A'})).toBeVisible();await expect(page.getByRole('button',{name:'Preview photo.jpg',exact:true})).toHaveCount(0);await page.screenshot({path:join(directory,info.project.name+'.png')});return;}
 await expect(page.getByRole('button',{name:'Preview photo.jpg',exact:true})).toBeVisible();await expect(page.getByRole('button',{name:'Preview nested.jpg',exact:true})).toBeVisible();
 await expect(page.getByLabel('Household folders')).toHaveCount(0);await expect(page.getByText('Shared by Alex Owner')).toHaveCount(0);
 await expect(page.locator('.media-card .owner-avatar')).toHaveCount(2);await expect(page.locator('.media-card img')).toHaveCount(3);await page.screenshot({path:join(directory,info.project.name+'.png')});
 await page.getByRole('button',{name:'Select',exact:true}).click();await page.getByRole('button',{name:'Select all',exact:true}).click();
 // Photos' selection bar keeps every action in place and disables what this access does not allow.
 const bar=page.getByRole('region',{name:'Selected file actions',exact:true});for(const name of ['Move','Download','Share'])await expect(bar.getByRole('button',{name,exact:true})).toBeDisabled();await page.getByRole('button',{name:'Done',exact:true}).click();
 const sharedCard=page.locator('.media-card').filter({has:page.getByRole('button',{name:'Preview photo.jpg',exact:true})});
 await openTileActions(page,'photo.jpg',sharedCard);await expect(page.getByRole('button',{name:'Move',exact:true})).toHaveCount(0);await expect(page.getByRole('link',{name:'Download',exact:true})).toHaveCount(0);await page.keyboard.press('Escape');
 const media=page.waitForResponse(response=>response.url().includes('/received/'+fixture.share+'/media')&&response.request().method()==='GET');await sharedCard.getByRole('button',{name:'Preview photo.jpg',exact:true}).click();expect((await media).ok()).toBe(true);const viewer=page.getByRole('dialog',{name:'photo.jpg',exact:true});await expect(viewer).toBeVisible();await expect(viewer.getByRole('button',{name:'Download options'})).toHaveCount(0);await expect(viewer.getByRole('button',{name:'Delete photo.jpg'})).toHaveCount(0);await viewer.getByRole('button',{name:'Close preview'}).click();
 const favourite=page.waitForResponse(response=>response.url().includes('/received/'+fixture.share+'/favourite')&&response.request().method()==='PUT');
 await (await openTileActions(page,'photo.jpg',sharedCard)).getByRole('button',{name:'Favourite',exact:true}).click();expect((await favourite).ok()).toBe(true);await page.keyboard.press('Escape');
 // Photos has no switch; Documents lives under Files (Phase 2C).
 await page.getByRole('link',{name:'Files',exact:true}).or(page.getByRole('navigation',{name:'Main',exact:true}).getByRole('button',{name:'Files',exact:true})).first().click();await page.getByRole('tab',{name:'Documents',exact:true}).click();await expect(page.getByText('notes.txt',{exact:true}).first()).toBeVisible();await expect(page.getByLabel('Household folders')).toHaveCount(0);await expect(page.locator('.file-row .owner-avatar')).toHaveCount(1);await page.getByRole('link',{name:'Photos',exact:true}).or(page.getByRole('navigation',{name:'Main',exact:true}).getByRole('button',{name:'Photos',exact:true})).first().click();await expect(page.getByRole('button',{name:'Preview photo.jpg',exact:true})).toBeVisible();
 await page.getByRole('button',{name:'Choose storage location'}).click();await page.getByRole('navigation',{name:'Storage locations'}).getByRole('button',{name:'B2',exact:true}).click();
 await expect(page.getByRole('button',{name:'Preview photo.jpg',exact:true})).toBeVisible();await expect(page.getByRole('button',{name:'Preview nested.jpg',exact:true})).toBeVisible();await expect(page.getByRole('button',{name:'Preview member.jpg',exact:true})).toHaveCount(0);await expect(page.getByLabel('Household folders')).toHaveCount(0);
 await page.reload();await expect(page.getByRole('button',{name:'Preview photo.jpg',exact:true})).toBeVisible();
 mutate(app.database,"UPDATE recipient_shares SET permission='MANAGE' WHERE id=?",[fixture.share]);await page.reload();
 await (await openTileActions(page,'nested.jpg')).getByRole('button',{name:'Rename',exact:true}).click();const rename=page.getByRole('dialog',{name:'Rename',exact:true});await rename.getByLabel('Name',{exact:true}).fill('renamed.jpg');await rename.getByRole('button',{name:'Save changes',exact:true}).click();await expect(page.getByRole('button',{name:'Preview renamed.jpg',exact:true})).toBeVisible();
 await openTileActions(page,'renamed.jpg');await page.getByRole('button',{name:'Remove',exact:true}).click();const removal=page.getByRole('dialog',{name:'Remove from shared folder?',exact:true});await expect(removal.getByRole('button',{name:'Remove',exact:true})).toBeEnabled();await removal.getByRole('button',{name:'Remove',exact:true}).click();await expect(page.getByRole('button',{name:'Preview renamed.jpg',exact:true})).toHaveCount(0);
 mutate(app.database,'DELETE FROM recipient_shares WHERE id=?',[fixture.share]);await page.reload();await expect(page.getByRole('button',{name:'Preview photo.jpg',exact:true})).toHaveCount(0);await expect(page.getByRole('button',{name:'Preview nested.jpg',exact:true})).toHaveCount(0);await expect(page.getByRole('button',{name:'Preview member.jpg',exact:true})).toBeVisible();
});

test('mixed owned and shared deletion checks owned audiences before confirmation',async({page,app},info)=>{
 const fixture=await prepare(page,app),own=crypto.randomUUID(),headers={'X-Openbacky':'1'};
 mutate(app.database,"UPDATE users SET display_name='Alex Owner' WHERE id=?",[fixture.owner]);
 mutate(app.database,"UPDATE recipient_shares SET permission='MANAGE' WHERE id=?",[fixture.share]);
 mutate(app.database,"INSERT INTO entries(id,owner,parent,name,kind,size,mime,created,modified) VALUES(?,?,NULL,'mine.jpg','file',0,'image/jpeg',2,2)",[own,fixture.recipient]);
 const granted=await page.request.post(app.url+'/api/recipient-shares',{headers,data:{entryId:own,recipientId:fixture.owner,permission:'VIEW',allowDownload:false}});expect(granted.ok()).toBe(true);
 const grantedId=(await granted.json()).id;
 const link=await page.request.post(app.url+'/api/shares',{headers,data:{entryId:own,hours:24}});expect(link.ok()).toBe(true);
 let release!:()=>void,checked:string[]=[];const pending=new Promise<void>(resolve=>release=resolve);
 await page.route('**/api/entries/*/deletion-impact',async route=>{checked.push(new URL(route.request().url()).pathname.split('/')[3]);await pending;await route.continue();});
 await page.goto(app.url+'/library');await expect(page.getByRole('button',{name:'Preview mine.jpg',exact:true})).toBeVisible();await expect(page.getByRole('button',{name:'Preview photo.jpg',exact:true})).toBeVisible();
 await page.getByRole('button',{name:'Select',exact:true}).click();await page.getByRole('button',{name:'Select all',exact:true}).click();
 await page.getByRole('region',{name:'Selected file actions'}).getByRole('button',{name:/^(Remove|Move to trash|Delete)$/}).click();
 const dialog=page.getByRole('dialog');await expect(dialog).toContainText('Checking who has access');
 const confirm=dialog.getByRole('button',{name:'Delete selected files',exact:true});await expect(confirm).toBeDisabled();await expect.poll(()=>checked).toEqual([own]);release();
 await expect(dialog).toContainText('Alex Owner');await expect(dialog).toContainText('will lose access');await expect(dialog).toContainText('Anyone using a shared link');await expect(dialog).toContainText('1 owned file will move to Trash');await expect(dialog).toContainText('1 shared file will be removed from its shared folder');await expect(dialog.getByRole('checkbox',{name:'Permanently delete'})).toHaveCount(0);await expect(confirm).toBeEnabled();
 const directory=resolve('factory/evidence/shared-media-1015a/mixed-delete');mkdirSync(directory,{recursive:true});await page.screenshot({path:join(directory,info.project.name+'.png')});
 const mutations:string[]=[];page.on('request',request=>{if(request.method()==='DELETE')mutations.push(new URL(request.url()).pathname);});
 await confirm.click();await expect(dialog).toHaveCount(0);await expect(page.getByRole('button',{name:'Preview mine.jpg',exact:true})).toHaveCount(0);await expect(page.getByRole('button',{name:'Preview photo.jpg',exact:true})).toHaveCount(0);
 expect(mutations.sort()).toEqual(['/api/entries/'+own,'/api/received/'+fixture.share+'/items/'+fixture.photo].sort());
 const login=await page.request.post(app.url+'/api/auth/login',{headers,data:{email:'owner@example.test',password:'library-owner-password'}});expect(login.ok()).toBe(true);expect((await page.request.get(app.url+'/api/received/'+grantedId)).status()).toBe(404);
});

test('household members browse the original storage hierarchy in Library',async({page,app},info)=>{
 test.setTimeout(90_000);
 const fixture=await prepare(page,app);
 await page.goto(app.url+'/library?mode=files');await expect(page.getByRole('heading',{name:'Files',exact:true}).first()).toBeVisible();
 if(before){await expect(page.getByTitle('Open Folder A',{exact:true})).toHaveCount(0);await capture(page,'01-library-'+info.project.name);return;}
 await expect(page.getByTitle('Open Folder A',{exact:true})).toBeVisible();await capture(page,'01-library-'+info.project.name);
 await page.getByRole('button',{name:'Choose storage location'}).click();await page.getByRole('navigation',{name:'Storage locations'}).getByRole('button',{name:'B2',exact:true}).click();
 await expect(page.getByTitle('Open Folder A',{exact:true})).toBeVisible();await page.getByTitle('Open Folder A',{exact:true}).click();
 await expect(page.getByRole('navigation',{name:'Folder path'})).toContainText('B2');await expect(page.getByTitle('Open Jerusha',{exact:true})).toBeVisible();
 await expect(page.getByText('Private sibling',{exact:true})).toHaveCount(0);await expect(page.getByRole('button',{name:'Actions for Folder A'})).toHaveCount(0);await expect(page.getByRole('button',{name:'Folder settings for Folder A'})).toHaveCount(0);
 await page.getByTitle('Open Jerusha',{exact:true}).click();
 const folder=page.getByRole('region',{name:'Shared folder contents'});await expect(folder).toContainText('notes.txt');
 await expect(page.getByRole('navigation',{name:'Folder path'})).toContainText(/B2.*Folder A.*Jerusha/);await expect(page.getByRole('dialog',{name:'Shared with me'})).toHaveCount(0);
 // A folder opens All files; Files has only Documents and All files (Phase 2C).
 await expect(page.getByRole('tablist',{name:'Files views'}).getByRole('tab')).toHaveText(['Documents','All files']);
 await expect(page.getByText('Can view',{exact:true})).toBeVisible();await expect(page.getByRole('button',{name:'New folder'})).toHaveCount(0);
 // The open shared folder's settings offer Pin and a locked Keep out of Photos, never Share, Rename or Delete.
 await page.getByRole('button',{name:'Folder settings',exact:true}).click();{const sheet=page.getByRole('dialog',{name:'Jerusha',exact:true});await expect(sheet.getByRole('button',{name:'Pin',exact:true})).toBeVisible();await expect(sheet.getByRole('switch',{name:'Keep out of Photos'})).toBeDisabled();await expect(sheet.getByRole('button',{name:'Share folder'})).toHaveCount(0);await expect(sheet.getByRole('button',{name:'Rename'})).toHaveCount(0);await expect(sheet.getByRole('button',{name:'Delete'})).toHaveCount(0);await expect(sheet.getByRole('button',{name:'People with access'})).toHaveCount(0);await page.keyboard.press('Escape');await expect(sheet).toHaveCount(0);}
 await expect(page.getByRole('button',{name:'People with access'})).toHaveCount(0);await expect(page.getByRole('button',{name:'Add files to folder'})).toHaveCount(0);
 await expect(folder.getByRole('listitem',{name:'photo.jpg'})).toBeVisible();
 await page.getByRole('tab',{name:'All files'}).click();await setLibraryLayout(page,'List');await expect(folder).toContainText('notes.txt');await setLibraryLayout(page,'Grid');
 await folder.getByRole('button',{name:'Actions for photo.jpg'}).click();await expect(page.getByRole('button',{name:'Preview',exact:true})).toBeVisible();await expect(page.getByRole('button',{name:'Rename',exact:true})).toHaveCount(0);await expect(page.getByRole('button',{name:'Move',exact:true})).toHaveCount(0);await expect(page.getByRole('link',{name:'Download',exact:true})).toHaveCount(0);await page.keyboard.press('Escape');
 await capture(page,'02-shared-folder-'+info.project.name);await page.reload();await expect(folder).toContainText('notes.txt');
 await page.getByTitle('Open Photos',{exact:true}).click();await expect(page.getByRole('navigation',{name:'Folder path'})).toContainText('Photos');await expect(folder).toContainText('This folder is empty.');await page.reload();await expect(page.getByRole('navigation',{name:'Folder path'})).toContainText(/B2.*Folder A.*Jerusha.*Photos/);
 await page.getByRole('navigation',{name:'Folder path'}).getByRole('button',{name:'Jerusha',exact:true}).click();await expect(folder).toContainText('notes.txt');
 await page.goBack();await expect(folder).toContainText('This folder is empty.');await page.goForward();await expect(folder).toContainText('notes.txt');
 mutate(app.database,"UPDATE recipient_shares SET permission='CONTRIBUTE' WHERE id=?",[fixture.share]);await page.reload();await expect(page.getByRole('button',{name:'Add files to folder'})).toBeVisible();
 // People with access lives in Folder settings (Phase 5) and only managers see it.
 await page.getByRole('button',{name:'Folder settings',exact:true}).click();await expect(page.getByRole('dialog',{name:'Jerusha'}).getByRole('button',{name:'People with access'})).toHaveCount(0);await page.keyboard.press('Escape');await expect(folder.getByRole('button',{name:'Actions for notes.txt'})).toHaveCount(0);
 mutate(app.database,"UPDATE recipient_shares SET permission='MANAGE' WHERE id=?",[fixture.share]);await page.reload();await page.getByRole('button',{name:'Folder settings',exact:true}).click();await expect(page.getByRole('dialog',{name:'Jerusha'}).getByRole('button',{name:'People with access'})).toBeVisible();await page.keyboard.press('Escape');
 await folder.getByRole('button',{name:'Actions for notes.txt'}).click();await expect(page.getByRole('button',{name:'Move',exact:true})).toHaveCount(0);await expect(page.getByRole('button',{name:'Share',exact:true})).toHaveCount(0);await page.getByRole('button',{name:'Rename',exact:true}).click();await page.getByRole('textbox',{name:'Name'}).fill('updated.txt');await page.getByRole('button',{name:'Save changes'}).click();await expect(folder).toContainText('updated.txt');
 expect(JSON.parse(execFileSync('bun',['-e',"import {Database} from 'bun:sqlite';const db=new Database(process.argv[1]);console.log(JSON.stringify(db.query('SELECT name,owner FROM entries WHERE id=?').get(process.argv[2])));db.close();",app.database,fixture.file],{encoding:'utf8'}))).toEqual({name:'updated.txt',owner:fixture.owner});
 await capture(page,'03-manager-'+info.project.name);
 // Overlapping grants use the strongest role and preserve downloads allowed by either grant.
 const parentShare=crypto.randomUUID();
 mutate(app.database,"INSERT INTO recipient_shares(id,owner,recipient,entry_id,allow_download,permission,created,page_key) VALUES(?,?,?,?,1,'VIEW',1,9010)",[parentShare,fixture.owner,fixture.recipient,fixture.ancestor]);
 await page.goto(app.url+'/library?mode=files');await page.getByTitle('Open Folder A',{exact:true}).click();
 await expect(page.getByText('View access')).toBeVisible();await page.getByTitle('Open Jerusha',{exact:true}).click();
 await expect(page.getByText('Manage access')).toBeVisible();await folder.getByRole('button',{name:'Actions for updated.txt'}).click();await expect(page.getByRole('button',{name:'Rename',exact:true})).toBeVisible();
 await expect(page.getByRole('link',{name:'Download',exact:true})).toHaveAttribute('href','/api/received/'+parentShare+'/download?entry='+fixture.file);await page.keyboard.press('Escape');
 mutate(app.database,"UPDATE recipient_shares SET permission='MANAGE' WHERE id=?",[parentShare]);
 mutate(app.database,"UPDATE recipient_shares SET permission='VIEW' WHERE id=?",[fixture.share]);
 await page.goto(app.url+'/library?mode=files');await page.getByTitle('Open Folder A',{exact:true}).click();await page.getByTitle('Open Jerusha',{exact:true}).click();
 await expect(page.getByText('Manage access')).toBeVisible();await folder.getByRole('button',{name:'Actions for updated.txt'}).click();await expect(page.getByRole('button',{name:'Rename',exact:true})).toBeVisible();await page.keyboard.press('Escape');

 mutate(app.database,'DELETE FROM recipient_shares WHERE id=?',[fixture.share]);await page.reload();await expect(page.getByText('Manage access')).toBeVisible();await folder.getByRole('button',{name:'Actions for updated.txt'}).click();await expect(page.getByRole('button',{name:'Rename',exact:true})).toBeVisible();await page.keyboard.press('Escape');
 mutate(app.database,"INSERT INTO recipient_shares(id,owner,recipient,entry_id,allow_download,permission,created,page_key) VALUES(?,?,?,?,0,'VIEW',1,9011)",[fixture.share,fixture.owner,fixture.recipient,fixture.folder]);
 mutate(app.database,'DELETE FROM recipient_shares WHERE id=?',[parentShare]);await page.reload();await expect(page.getByText('View access')).toBeVisible();

 mutate(app.database,'DELETE FROM recipient_shares WHERE id=?',[fixture.share]);await page.reload();await expect(page.getByText('updated.txt',{exact:true})).toHaveCount(0);await expect(page.getByTitle('Open Folder A',{exact:true})).toHaveCount(0);
 await page.request.post(app.url+'/api/auth/logout',{headers:{'X-Openbacky':'1'}});
 await page.request.post(app.url+'/api/auth/login',{headers:{'X-Openbacky':'1'},data:{email:'owner@example.test',password:'library-owner-password'}});
 await page.goto(app.url+'/library?mode=files');await page.getByRole('button',{name:'Choose storage location'}).click();await page.getByRole('navigation',{name:'Storage locations'}).getByRole('button',{name:'B2',exact:true}).click();
 await page.getByTitle('Open Folder A',{exact:true}).click();await page.getByTitle('Open Jerusha',{exact:true}).click();
 await expect(page.getByRole('tablist',{name:'Files views'}).getByRole('tab')).toHaveText(['Documents','All files']);await expect(page.getByText('updated.txt',{exact:true}).first()).toBeVisible();
 await expect(page.getByRole('button',{name:'Folder settings',exact:true})).toBeVisible();if(info.project.name!=='mobile-webkit'){await page.locator('.library-add').click();await expect(page.getByRole('button',{name:'New folder'})).toBeVisible();await page.keyboard.press('Escape');}await expect(page.getByText('Shared by')).toHaveCount(0);
 await expect(page.getByRole('listitem',{name:'photo.jpg'})).toBeVisible();
 await capture(page,'04-owner-folder-'+info.project.name);
});

test('folder managers invite account viewers with owner-visible attribution',async({page,app},info)=>{
 const fixture=await prepare(page,app),invitee=crypto.randomUUID();
 mutate(app.database,"UPDATE recipient_shares SET permission='MANAGE' WHERE id=?",[fixture.share]);
 mutate(app.database,"UPDATE users SET username='jerusha',display_name='Jerusha' WHERE id=?",[fixture.recipient]);
 mutate(app.database,"INSERT INTO users(id,email,password,role,username,display_name,created) VALUES(?,'invited@example.test','unused','MEMBER','invited','Invited Person',1)",[invitee]);
 await page.goto(app.url+'/library?mode=files');await page.getByTitle('Open Folder A',{exact:true}).click();await page.getByTitle('Open Jerusha',{exact:true}).click();
 await page.getByRole('button',{name:'Folder settings',exact:true}).click();await page.getByRole('dialog',{name:'Jerusha'}).getByRole('button',{name:'People with access',exact:true}).click();
 const directory=resolve('factory/evidence/folder-manager-invites-1022a',process.env.FOLDER_INVITES_BEFORE?'before':'after');mkdirSync(directory,{recursive:true});
 if(process.env.FOLDER_INVITES_BEFORE){await expect(page.getByLabel('Username',{exact:true})).toBeVisible();await page.screenshot({path:join(directory,info.project.name+'.png')});return;}
 await expect(page.getByText('Invitations remain under the owner’s control',{exact:false})).toBeVisible();await page.getByLabel('Username or account email',{exact:true}).fill('invited@example.test');await page.getByRole('button',{name:'Invite',exact:true}).click();
 await expect(page.locator('.folder-people').getByRole('status')).toContainText('Folder access saved.');await expect(page.getByText('Invited by Jerusha',{exact:true})).toBeVisible();
 await expect(page.locator('body')).toHaveJSProperty('scrollWidth',await page.locator('body').evaluate(el=>el.clientWidth));
 await page.screenshot({path:join(directory,info.project.name+'.png')});
 const headers={'X-Openbacky':'1'};expect((await page.request.post(app.url+'/api/auth/login',{headers,data:{email:'owner@example.test',password:'library-owner-password'}})).ok()).toBe(true);
 // Verify the actual owner API projection as well as the manager UI.
 const access=await(await page.request.get(app.url+'/api/folders/'+fixture.folder+'/access')).json();expect(access.recipients.find((p:any)=>p.recipient===invitee).invited_by_username).toBe('jerusha');
});

test('hosted manager email invitation UI submits only View or Contribute and shows owner control',async({page,app},info)=>{
 const fixture=await prepare(page,app);mutate(app.database,"UPDATE recipient_shares SET permission='MANAGE' WHERE id=?",[fixture.share]);
 const guests:any[]=[];let submitted:any;
 await page.route('**/api/received/'+fixture.share+'/people',async route=>{const response=await route.fetch(),data=await response.json();await route.fulfill({response,json:{...data,guestSupported:true}});});
 await page.route('**/api/received/'+fixture.share+'/guests',async route=>{
  if(route.request().method()==='POST'){submitted=route.request().postDataJSON();guests.push({id:crypto.randomUUID(),email:submitted.email,permission:submitted.permission,accepted_at:null,invited_by_name:'Jerusha',invited_by_username:'jerusha'});await route.fulfill({status:201,json:{ok:true,kind:'guest'}});}
  else await route.fulfill({json:{guests,guestSupported:true}});
 });
 await page.goto(app.url+'/library?mode=files');await page.getByTitle('Open Folder A',{exact:true}).click();await page.getByTitle('Open Jerusha',{exact:true}).click();await page.getByRole('button',{name:'Folder settings',exact:true}).click();await page.getByRole('dialog',{name:'Jerusha'}).getByRole('button',{name:'People with access',exact:true}).click();
 const panel=page.locator('.folder-people');await panel.getByLabel('Username or email',{exact:true}).fill('guest@example.test');await panel.getByRole('button',{name:'Access',exact:true}).click();await expect(page.getByRole('option',{name:'Manage',exact:true})).toHaveCount(0);await page.getByRole('option',{name:'Contribute',exact:true}).click();
 await panel.getByRole('button',{name:'Guest access duration',exact:true}).click();await page.getByRole('option',{name:'1 day',exact:true}).click();await panel.getByRole('button',{name:'Invite by email',exact:true}).click();
 await expect(panel.getByRole('status')).toHaveText('Guest invitation sent.');expect(submitted).toEqual({email:'guest@example.test',permission:'CONTRIBUTE',hours:24,allowDownload:false});await expect(panel.getByText('Waiting for email verification',{exact:false})).toBeVisible();await expect(panel.getByText('The owner manages guest access and renewals.',{exact:false})).toBeVisible();
 const directory=resolve('factory/evidence/folder-manager-email-guests-1022a/after');mkdirSync(directory,{recursive:true});await page.screenshot({path:join(directory,info.project.name+'.png')});
 expect(await page.locator('body').evaluate(el=>el.scrollWidth<=el.clientWidth)).toBe(true);
});
