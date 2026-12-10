import {test as base,expect,type Page} from '@playwright/test';
import {spawn} from 'node:child_process';
import {mkdtempSync,rmSync,mkdirSync,appendFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
const evidence='factory/evidence/storage-free-space-1030a';
const test=base.extend<{app:string}>({app:async({},use)=>{
 const directory=mkdtempSync(join(tmpdir(),'openbacky-free-space-'));
 const child=spawn('bun',['--no-env-file','server/index.ts'],{env:{...process.env,DATA_DIR:directory,HOST:'127.0.0.1',PORT:'0',PUBLIC_ORIGIN:'',SETUP_TOKEN:'free-space-fixture-long-enough-key'},stdio:['ignore','pipe','pipe']});
 try{const app=await new Promise<string>((resolve,reject)=>{let logs='';const timer=setTimeout(()=>reject(Error(logs)),10000);child.stderr!.on('data',data=>logs+=data);child.stdout!.on('data',data=>{const match=/listening on 127.0.0.1:(\d+)/.exec(String(data));if(match){clearTimeout(timer);resolve('http://127.0.0.1:'+match[1]);}});child.once('exit',()=>{clearTimeout(timer);reject(Error(logs));});});mkdirSync(evidence,{recursive:true});appendFileSync(join(evidence,'fixtures.txt'),`PID ${child.pid}; URL ${app}; DATA_DIR ${directory}\n`);await use(app);
 }finally{if(child.exitCode===null)await new Promise<void>(resolve=>{child.once('exit',()=>resolve());child.kill('SIGTERM');});rmSync(directory,{recursive:true,force:true});}
}});
test.use({serviceWorkers:'block'});
const headers={'X-Openbacky':'1'};
async function setup(page:Page,app:string){const response=await page.request.post(app+'/api/auth/setup',{headers,data:{email:'free-space@example.test',password:'synthetic-free-space-password',setupToken:'free-space-fixture-long-enough-key'}});expect(response.ok()).toBe(true);}
async function upload(page:Page,app:string,name:string,content:string,parent:string|null=null){
 const id=crypto.randomUUID(),data=Buffer.from(content),digest=createHash('sha256').update(data).digest('hex');
 expect((await page.request.post(app+'/api/uploads',{headers,data:{id,name,size:data.length,mime:'text/plain',parent}})).status()).toBe(201);
 expect((await page.request.patch(app+'/api/uploads/'+id,{headers:{...headers,'Upload-Offset':'0','Upload-Checksum':digest,'Content-Type':'application/octet-stream'},data})).ok()).toBe(true);
 expect((await page.request.post(app+'/api/uploads/'+id+'/complete',{headers,data:{}})).ok()).toBe(true);return id;
}
async function seed(page:Page,app:string){
 await setup(page,app);const folder=(await(await page.request.post(app+'/api/folders',{headers,data:{name:'Holiday'}})).json()).entry.id;
 const first=await upload(page,app,'Holiday notes.txt','identical contents'),second=await upload(page,app,'Renamed copy.txt','identical contents',folder);
 await upload(page,app,'Same size edited.txt','DIFFERENT CONTENTS');await upload(page,app,'Unique.txt','a distinct size');
 return {first,second,folder};
}
async function scan(page:Page){await page.getByRole('button',{name:'Find duplicates',exact:true}).click();await expect(page.getByRole('heading',{name:'1 duplicate group to review'})).toBeVisible();}
async function capture(page:Page,name:string,fullPage=false){await page.screenshot({path:join(evidence,name+'.png'),animations:'disabled',fullPage});}

test('Storage child page reviews actual exact copies, then uses Library sharing and Trash confirmation',async({page,app},info)=>{
 const {first,second}=await seed(page,app);let originalDownloads=0;page.on('request',r=>{if(r.method()==='GET'&&new URL(r.url()).pathname.endsWith('/download'))originalDownloads++;});
 // Storage lists Free up space as a row that opens its page (Phase 8b).
 await page.goto(app+'/storage');await expect(page.getByRole('button',{name:/^Free up space/})).toBeVisible();await capture(page,info.project.name+'-storage');
 await page.getByRole('button',{name:/^Free up space/}).click();await expect(page).toHaveURL(app+'/storage/free-up-space');await expect(page.getByRole('heading',{name:'Free up space',exact:true})).toBeFocused();
 await expect(page.getByRole('heading',{name:'On this phone'})).toHaveCount(0);await scan(page);
 const group=page.getByRole('region',{name:'Duplicate group: Holiday notes.txt'});await expect(group.getByRole('listitem')).toHaveCount(2);await expect(group).toContainText('/Holiday');await expect(group).toContainText('Local disk');await expect(page.getByText('18 B in extra copies')).toBeVisible();expect(originalDownloads).toBe(0);
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);await page.evaluate(()=>scrollTo(0,0));await capture(page,info.project.name+'-duplicates');await capture(page,info.project.name+'-full',true);
 await group.getByRole('button',{name:'Review Renamed copy.txt in Library',exact:true}).click();await expect(page.getByRole('region',{name:'Selected file actions'})).toContainText('1 selected');await expect(page).toHaveURL(new RegExp('/library/'));
 await page.getByRole('button',{name:'Move to trash',exact:true}).click();await expect(page.getByRole('dialog').last()).toContainText('Safe to remove');
 expect((await page.request.head(app+'/api/entries/'+first+'/download')).ok()).toBe(true);expect((await page.request.head(app+'/api/entries/'+second+'/download')).ok()).toBe(true);
 await page.getByRole('button',{name:'Move to trash',exact:true}).last().click();await expect(page.getByRole('dialog')).toHaveCount(0);
 expect((await page.request.get(app+'/api/entries/'+second+'/fingerprint')).status()).toBe(404);expect((await page.request.head(app+'/api/entries/'+first+'/download')).ok()).toBe(true);
 await page.goto(app+'/storage/free-up-space');await page.getByRole('button',{name:'Find duplicates',exact:true}).click();await expect(page.getByRole('heading',{name:'No exact duplicates found'})).toBeVisible();
});
test('Keep all is temporary, scan failures are incomplete, cancellation never mutates library files',async({page,app})=>{
 const {first,second}=await seed(page,app);const mutations:string[]=[];page.on('request',r=>{if(['DELETE','PATCH','POST'].includes(r.method()))mutations.push(r.url());});
 await page.goto(app+'/storage/free-up-space');await scan(page);await page.getByRole('button',{name:'Keep all',exact:true}).click();await expect(page.getByRole('heading',{name:'All matching groups reviewed'})).toBeVisible();await expect(page.locator('.duplicate-summary')).toBeFocused();await expect(page.getByRole('status').filter({hasText:'Group kept.'})).toContainText('0 groups remain');
 await page.getByRole('button',{name:'Scan again',exact:true}).click();await expect(page.getByRole('heading',{name:'1 duplicate group to review'})).toBeVisible();
 await page.route('**/api/entries/'+second+'/fingerprint',r=>r.fulfill({status:503,json:{error:'Unavailable'}}));await page.getByRole('button',{name:'Scan again',exact:true}).click();await expect(page.getByText('1 file could not be compared.',{exact:false})).toBeVisible();await expect(page.getByRole('heading',{name:'No duplicates confirmed in checked files'})).toBeVisible();
 let release:()=>void=()=>{};const blocked=new Promise<void>(resolve=>release=resolve);await page.route('**/api/entries/'+first+'/fingerprint',async r=>{await blocked;await r.fulfill({status:503,json:{error:'Unavailable'}}).catch(()=>{});});
 await page.getByRole('button',{name:'Scan again',exact:true}).click();await page.getByRole('button',{name:'Cancel scan'}).click();release();await expect(page.getByRole('alert')).toContainText('Scan cancelled');await expect(page.locator('.duplicate-group')).toHaveCount(0);expect(mutations).toEqual([]);
});
test('own-account scan ignores administrator space and survives location filtering and reload',async({page,app})=>{
 await seed(page,app);const requests:string[]=[];page.on('request',r=>{if(new URL(r.url()).pathname.endsWith('/fingerprint'))requests.push(r.url());});
 await page.goto(app+'/storage/free-up-space');await page.getByRole('combobox',{name:'Storage location',exact:true}).selectOption('managed');await scan(page);expect(requests.every(url=>!new URL(url).searchParams.has('space'))).toBe(true);
 await page.reload();await expect(page.getByRole('combobox',{name:'Storage location',exact:true})).toHaveValue('managed');await expect(page.getByRole('heading',{name:'Free up space',exact:true})).toBeVisible();await page.getByRole('button',{name:'Back to Storage',exact:true}).click();await expect(page).toHaveURL(app+'/storage');
 await page.goBack();await expect(page).toHaveURL(app+'/storage/free-up-space?location=managed');await expect(page.getByRole('heading',{name:'Exact duplicates',exact:true})).toBeVisible();
});

test('long duplicate names and paths remain operable at narrow widths with full touch controls',async({page,app},info)=>{
 await seed(page,app);await upload(page,app,'Family holiday notes '+('long-name-'.repeat(17))+'.txt','identical contents');
 for(const width of [320,390,768,1440]){
  await page.setViewportSize({width,height:844});await page.goto(app+'/storage/free-up-space');const scope=page.getByRole('combobox',{name:'Storage location',exact:true});
  const box=(await scope.boundingBox())!;expect(box.height).toBeGreaterThanOrEqual(44);await scope.focus();await expect(scope).toBeFocused();if(info.project.name==='mobile-webkit')await page.getByRole('button',{name:'Find duplicates',exact:true}).focus();else await page.keyboard.press('Tab');await expect(page.getByRole('button',{name:'Find duplicates',exact:true})).toBeFocused();await page.keyboard.press('Enter');
  await expect(page.getByRole('heading',{name:'1 duplicate group to review'})).toBeVisible();await expect(page.locator('.duplicate-summary')).toBeFocused();
  for(const button of await page.locator('.duplicate-group button').all()){const target=(await button.boundingBox())!;expect(Math.round(target.height*100)/100).toBeGreaterThanOrEqual(44);}
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);await page.evaluate(()=>scrollTo(0,0));await capture(page,info.project.name+'-'+width+'-long-names');
 }
});

test('Trash moves a chosen copy and bulk cleanup keeps the oldest remaining file',async({page,app})=>{
 const {first,second}=await seed(page,app);
 const third=await upload(page,app,'Another copy.txt','identical contents');
 await page.goto(app+'/storage/free-up-space');await scan(page);
 await page.getByRole('button',{name:'Trash Holiday notes.txt',exact:true}).click();
 const dialog=page.getByRole('dialog',{name:'Move duplicates to Trash?'});
 await dialog.getByRole('button',{name:'Cancel'}).click();
 await expect(page.locator('.duplicate-group li')).toHaveCount(3);
 await page.getByRole('button',{name:'Trash Holiday notes.txt',exact:true}).click();
 await dialog.getByRole('button',{name:'Move to Trash'}).click();
 await expect(page.locator('.duplicate-group li')).toHaveCount(2);
 expect((await page.request.head(app+'/api/entries/'+first+'/download')).ok()).toBe(false);
 await page.getByRole('button',{name:'Trash all extra copies'}).click();
 await dialog.getByRole('button',{name:'Move to Trash'}).click();
 await expect(page.locator('.duplicate-group')).toHaveCount(0);
 expect((await page.request.head(app+'/api/entries/'+second+'/download')).ok()).toBe(true);
 expect((await page.request.head(app+'/api/entries/'+third+'/download')).ok()).toBe(false);
});

test('bulk cleanup skips kept groups and reports completed moves after an interruption',async({page,app})=>{
 const {first,second}=await seed(page,app);
 const third=await upload(page,app,'Third copy.txt','identical contents');
 const kept=await upload(page,app,'Keep first.txt','separate group');
 const keptCopy=await upload(page,app,'Keep second.txt','separate group');
 await page.goto(app+'/storage/free-up-space');
 await page.getByRole('button',{name:'Find duplicates'}).click();
 await page.getByRole('region',{name:'Duplicate group: Keep first.txt'}).getByRole('button',{name:'Keep all'}).click();
 const trashAll=page.getByRole('button',{name:'Trash all extra copies'});
 await trashAll.click();
 const dialog=page.getByRole('dialog',{name:'Move duplicates to Trash?'});
 await expect(dialog.getByRole('heading')).toHaveText('Move 2 copies to Trash?');
 await page.route('**/api/entries/'+third,route=>route.fulfill({status:503,json:{error:'Unavailable'}}));
 await dialog.getByRole('button',{name:'Move to Trash'}).click();
 await expect(page.getByRole('alert')).toContainText('Cleanup stopped');
 await expect(page.locator('.duplicate-summary')).toContainText('1 file moved to library Trash.');
 await expect(page.locator('.duplicate-group li')).toHaveCount(2);
 for(const id of [first,third,kept,keptCopy])expect((await page.request.head(app+'/api/entries/'+id+'/download')).ok()).toBe(true);
 expect((await page.request.head(app+'/api/entries/'+second+'/download')).ok()).toBe(false);
});
