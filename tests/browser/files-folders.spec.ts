import {test as base,expect,type Page} from '@playwright/test';
import {spawn,execFileSync,type ChildProcess} from 'node:child_process';
import {mkdtempSync,rmSync,mkdirSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';

// Phase 5 Files: pinned folders, the folder settings sheet with Keep out of Photos, and
// Move to folder with pinned folders first. Each test runs its own self-hosted server.
const evidence='factory/evidence/ui-upgrade-phase5-files/browser';
const headers={'X-Openbacky':'1'};
const test=base.extend<{app:{url:string;database:string}}>({app:async({},use)=>{
 const directory=mkdtempSync(join(tmpdir(),'openbacky-files-folders-'));let child:ChildProcess|undefined;
 try{
  child=spawn('bun',['server/index.ts'],{env:{...process.env,DATA_DIR:directory,HOST:'127.0.0.1',PORT:'0',PUBLIC_ORIGIN:'',SETUP_TOKEN:'files-folders-fixture-long-enough-key'},stdio:['ignore','pipe','pipe']});
  const url=await new Promise<string>((resolve,reject)=>{let logs='';const timer=setTimeout(()=>reject(Error(logs)),10000);child!.stderr!.on('data',d=>logs+=d);child!.stdout!.on('data',d=>{const match=/listening on 127.0.0.1:(\d+)/.exec(String(d));if(match){clearTimeout(timer);resolve('http://127.0.0.1:'+match[1]);}});child!.once('exit',()=>{clearTimeout(timer);reject(Error(logs));});});
  await use({url,database:join(directory,'openbacky.sqlite')});
 }finally{if(child&&child.exitCode===null&&child.signalCode===null)await new Promise<void>(resolve=>{child!.once('exit',resolve);child!.kill('SIGTERM');});rmSync(directory,{recursive:true,force:true});}
}});
test.use({serviceWorkers:'block'});

function mutate(database:string,sql:string,values:(string|number|null)[]=[]){execFileSync('bun',['-e',"import {Database} from 'bun:sqlite';const db=new Database(process.argv[1]);db.query(process.argv[2]).run(...JSON.parse(process.argv[3]));db.close();",database,sql,JSON.stringify(values)]);}
async function owner(page:Page,app:{url:string}){
 await page.request.post(app.url+'/api/auth/setup',{headers,data:{email:'owner@example.test',password:'files-owner-password',setupToken:'files-folders-fixture-long-enough-key'}});
 return (await(await page.request.get(app.url+'/api/auth/status')).json()).user as {id:string};
}
async function folder(page:Page,app:{url:string},name:string,parent:string|null=null){const response=await page.request.post(app.url+'/api/folders',{headers,data:{name,parent}});expect(response.status()).toBe(201);return (await response.json()).entry as {id:string;name:string};}
async function capture(page:Page,name:string){mkdirSync(evidence,{recursive:true});await page.screenshot({path:join(evidence,name+'.png')});}

test('pinning from the folder header and settings sheet puts the folder first in All files',async({page,app},info)=>{
 await owner(page,app);const trips=await folder(page,app,'Trips');await folder(page,app,'Receipts');
 await page.goto(app.url+'/library/'+trips.id+'?storage=managed&mode=files');
 await expect(page.getByRole('heading',{name:'Trips',exact:true})).toBeVisible();
 const pin=page.getByRole('button',{name:'Pin folder',exact:true});await expect(pin).toHaveAttribute('aria-pressed','false');
 const saved=page.waitForResponse(response=>response.url().endsWith('/api/pinned-folders/'+trips.id)&&response.request().method()==='PUT');
 await pin.click();expect((await saved).ok()).toBe(true);
 await expect(page.getByRole('button',{name:'Unpin folder',exact:true})).toHaveAttribute('aria-pressed','true');
 await page.getByRole('navigation',{name:'Folder path'}).getByRole('button',{name:'Home'}).click();
 const pinned=page.getByRole('region',{name:'Pinned'});await expect(pinned.getByRole('button',{name:'Open Trips',exact:true})).toBeVisible();
 await expect(pinned.getByRole('button',{name:'Open Receipts',exact:true})).toHaveCount(0);await capture(page,'pinned-'+info.project.name);
 // Pins are per person and survive a reload.
 await page.reload();await expect(pinned.getByRole('button',{name:'Open Trips',exact:true})).toBeVisible();
 // A long press or More actions on a folder tile opens its settings; Pin there adds it in front.
 await page.getByRole('button',{name:'Folder settings for Receipts',exact:true}).click();
 const sheet=page.getByRole('dialog',{name:'Receipts',exact:true});await sheet.getByRole('button',{name:'Pin',exact:true}).click();await page.keyboard.press('Escape');
 await expect(pinned.getByRole('button',{name:/^Open /})).toHaveText([/Receipts/,/Trips/]);
 await pinned.getByRole('button',{name:'Open Trips',exact:true}).click();await expect(page).toHaveURL(new RegExp('/library/'+trips.id));
 await page.getByRole('button',{name:'Unpin folder',exact:true}).click();await page.goBack();
 await expect(pinned.getByRole('button',{name:'Open Trips',exact:true})).toHaveCount(0);await expect(pinned.getByRole('button',{name:'Open Receipts',exact:true})).toBeVisible();
});

test('only the owner keeps a folder out of Photos, and subfolders follow it',async({page,app},info)=>{
 const user=await owner(page,app);const receipts=await folder(page,app,'Receipts');const scans=await folder(page,app,'Scans',receipts.id);
 const photo=crypto.randomUUID();mutate(app.database,"INSERT INTO entries(id,owner,parent,name,kind,size,mime,created,modified) VALUES(?,?,?,'receipt.jpg','file',0,'image/jpeg',2,2)",[photo,user.id,scans.id]);
 await page.goto(app.url+'/library');await expect(page.getByRole('button',{name:'Preview receipt.jpg',exact:true})).toBeVisible();
 await page.goto(app.url+'/library/'+receipts.id+'?storage=managed&mode=files');
 await page.getByRole('button',{name:'Folder settings',exact:true}).click();
 const sheet=page.getByRole('dialog',{name:'Receipts',exact:true}),keep=sheet.getByRole('switch',{name:'Keep out of Photos'});
 await expect(sheet).toContainText('Photos and Recently added for everyone who sees the folder');
 await expect(sheet).toContainText('Favourites, Search, Albums and Files still show them.');
 await expect(keep).toBeEnabled();await expect(keep).toHaveAttribute('aria-checked','false');
 const write=page.waitForResponse(response=>response.url().endsWith('/api/entries/'+receipts.id+'/keep-out-of-photos')&&response.request().method()==='PUT');
 await keep.click();expect((await write).ok()).toBe(true);await expect(keep).toHaveAttribute('aria-checked','true');await capture(page,'keep-out-owner-'+info.project.name);await page.keyboard.press('Escape');
 // The subfolder shows it on and locked, with the reason.
 await page.getByRole('button',{name:'Folder settings for Scans',exact:true}).click();
 const child=page.getByRole('dialog',{name:'Scans',exact:true});await expect(child.getByRole('switch',{name:'Keep out of Photos'})).toBeDisabled();
 await expect(child.getByRole('switch',{name:'Keep out of Photos'})).toHaveAttribute('aria-checked','true');await expect(child).toContainText('A folder above this one is kept out of Photos');await page.keyboard.press('Escape');
 // Photos no longer shows it; Files still does.
 await page.goto(app.url+'/library');await expect(page.getByRole('button',{name:'Preview receipt.jpg',exact:true})).toHaveCount(0);
 await page.goto(app.url+'/library/'+scans.id+'?storage=managed&mode=files');await expect(page.locator('.file-row').filter({hasText:'receipt.jpg'})).toBeVisible();
});

test('a member sees a shared folder with its owner and cannot switch Keep out of Photos',async({page,app})=>{
 const user=await owner(page,app);mutate(app.database,"UPDATE users SET display_name='Alex Owner' WHERE id=?",[user.id]);
 const shared=await folder(page,app,'Garden plans');
 const member=await(await page.request.post(app.url+'/api/users',{headers,data:{email:'jamie@example.test',role:'MEMBER'}})).json();
 expect((await page.request.post(app.url+'/api/recipient-shares',{headers,data:{entryId:shared.id,recipientId:member.id,permission:'CONTRIBUTE',allowDownload:true}})).ok()).toBe(true);
 await page.request.post(app.url+'/api/auth/logout',{headers});
 await page.request.post(app.url+'/api/auth/login',{headers,data:{email:'jamie@example.test',password:member.temporaryPassword}});
 await page.request.post(app.url+'/api/auth/password',{headers,data:{currentPassword:member.temporaryPassword,newPassword:'files-member-password'}});
 const reads:string[]=[];page.on('request',request=>{if(request.url().includes('/keep-out-of-photos'))reads.push(request.method());});
 await page.goto(app.url+'/library?mode=files');
 const card=page.getByRole('listitem',{name:'Garden plans',exact:true});await expect(card).toContainText('Shared by Alex Owner');
 await page.getByRole('button',{name:'Folder settings for Garden plans',exact:true}).click();
 const sheet=page.getByRole('dialog',{name:'Garden plans',exact:true});await expect(sheet).toContainText('Shared by Alex Owner');
 await expect(sheet.getByRole('switch',{name:'Keep out of Photos'})).toBeDisabled();await expect(sheet).toContainText('Only Alex Owner can change this.');
 for(const name of ['Share folder','Rename','Delete'])await expect(sheet.getByRole('button',{name,exact:true})).toHaveCount(0);
 // Pins are personal, so a member may pin a folder shared with them.
 await sheet.getByRole('button',{name:'Pin',exact:true}).click();await page.keyboard.press('Escape');
 await expect(page.getByRole('region',{name:'Pinned'})).toContainText('Shared by Alex Owner');
 expect(reads).toEqual([]);
});

test('Move to folder lists pinned folders first and says nothing is copied',async({page,app})=>{
 const user=await owner(page,app);const archive=await folder(page,app,'Archive');await folder(page,app,'Inbox');
 const file=crypto.randomUUID();mutate(app.database,"INSERT INTO entries(id,owner,parent,name,kind,size,mime,created,modified) VALUES(?,?,NULL,'beach.jpg','file',0,'image/jpeg',2,2)",[file,user.id]);
 expect((await page.request.put(app.url+'/api/pinned-folders/'+archive.id,{headers})).ok()).toBe(true);
 // From a Photos selection.
 await page.goto(app.url+'/library');await page.getByRole('button',{name:'Select',exact:true}).click();await page.getByRole('button',{name:'Select beach.jpg',exact:true}).click();
 await page.getByRole('region',{name:'Selected file actions',exact:true}).getByRole('button',{name:'Move',exact:true}).click();
 const sheet=page.getByRole('dialog',{name:'Move to folder',exact:true});await expect(sheet).toContainText('Moved, not copied.');
 const pinned=sheet.getByRole('region',{name:'Pinned'});await expect(pinned.getByRole('button',{name:/^Archive/})).toBeVisible();await expect(pinned.getByRole('button',{name:/^Inbox/})).toHaveCount(0);
 // The picker opens at Pinned, Recent and Storage; choosing a pinned folder opens it and makes it the destination.
 await expect(sheet.getByRole('button',{name:'Move here',exact:true})).toBeDisabled();
 await pinned.getByRole('button',{name:/^Archive/}).click();await expect(sheet.locator('.location-picker-here')).toHaveText('Archive');await expect(sheet.locator('#move-here-path')).toHaveText(/ \/ Archive$/);
 await sheet.getByRole('button',{name:'Move here',exact:true}).click();await expect(sheet).toHaveCount(0);
 await expect.poll(async()=>(await(await page.request.get(app.url+'/api/entries?parent='+archive.id)).json()).entries.some((entry:{name:string})=>entry.name==='beach.jpg')).toBe(true);
 // Copy keeps its own wording and never claims a move.
 await page.goto(app.url+'/library/'+archive.id+'?storage=managed&mode=files');await page.getByRole('button',{name:'Actions for beach.jpg'}).click();await page.getByRole('button',{name:'Copy',exact:true}).click();
 const copy=page.getByRole('dialog',{name:'Copy to folder',exact:true});await expect(copy).not.toContainText('Moved, not copied.');await expect(copy.getByRole('button',{name:'Copy here',exact:true})).toBeVisible();
 // A folder cannot be moved into itself through its pin.
 await page.keyboard.press('Escape');await page.getByRole('button',{name:'Folder settings',exact:true}).click();await page.getByRole('button',{name:'Move to folder',exact:true}).click();
 await expect(page.getByRole('dialog',{name:'Move to folder',exact:true}).getByRole('region',{name:'Pinned'})).toHaveCount(0);
});
