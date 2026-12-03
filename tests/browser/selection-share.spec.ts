import {test as base,expect,type Page} from '@playwright/test';
import {spawn,type ChildProcess} from 'node:child_process';
import {mkdtempSync,rmSync,mkdirSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import sharp from 'sharp';

const evidence='factory/evidence/selection-share-1010a/after';
const test=base.extend<{app:string}>({app:async({},use)=>{
 const directory=mkdtempSync(join(tmpdir(),'openbacky-selection-share-'));let child:ChildProcess|undefined;
 try{
  child=spawn('bun',['server/index.ts'],{env:{...process.env,DATA_DIR:directory,HOST:'127.0.0.1',PORT:'0',PUBLIC_ORIGIN:'',SETUP_TOKEN:'selection-share-fixture-long-enough-key'},stdio:['ignore','pipe','pipe']});
  const url=await new Promise<string>((resolve,reject)=>{let logs='';const timer=setTimeout(()=>reject(Error(logs)),10000);child!.stderr!.on('data',d=>logs+=d);child!.stdout!.on('data',d=>{const match=/listening on 127.0.0.1:(\d+)/.exec(String(d));if(match){clearTimeout(timer);resolve('http://127.0.0.1:'+match[1]);}});child!.once('exit',()=>{clearTimeout(timer);reject(Error(logs));});});await use(url);
 }finally{if(child&&child.exitCode===null&&child.signalCode===null)await new Promise<void>(resolve=>{child!.once('exit',resolve);child!.kill('SIGTERM');});rmSync(directory,{recursive:true,force:true});}
}});
test.use({serviceWorkers:'block'});
async function upload(page:Page,app:string,name:string,mime:string){const id=crypto.randomUUID();expect((await page.request.post(app+'/api/uploads',{headers:{'X-Openbacky':'1'},data:{id,name,size:0,mime}})).status()).toBe(201);expect((await page.request.post(app+'/api/uploads/'+id+'/complete',{headers:{'X-Openbacky':'1'}})).status()).toBe(200);return id;}
async function capture(page:Page,name:string){mkdirSync(evidence,{recursive:true});await page.screenshot({path:join(evidence,name+'.png')});}

test('selection share leads with New shared album, and a mixed selection leads with Share just these',async({page,app})=>{
 await page.request.post(app+'/api/auth/setup',{headers:{'X-Openbacky':'1'},data:{email:'share@example.test',password:'selection-share-password',setupToken:'selection-share-fixture-long-enough-key'}});
 const poster=await sharp({create:{width:80,height:80,channels:3,background:'#759aaa'}}).png().toBuffer();await page.route('**/api/**/thumbnail*',route=>route.fulfill({contentType:'image/png',body:poster}));
 await upload(page,app,'Harbour.png','image/png');await upload(page,app,'Lighthouse.png','image/png');await upload(page,app,'Trip plan.pdf','application/pdf');
 for(const width of [390,1280]){
  await page.setViewportSize({width,height:844});await page.goto(app+'/library?mode=files&layout=list');
  await page.locator('.group-selector input').first().click();const bar=page.getByRole('region',{name:'Selected file actions'});await expect(bar).toContainText('3 selected');
  await expect(bar.getByRole('button',{name:'Share',exact:true})).toBeVisible();await capture(page,'selection-bar-'+width);
  await bar.getByRole('button',{name:'Share',exact:true}).click();const dialog=page.getByRole('dialog',{name:'Share 3 files'});
  // Options in order: New shared album, Add to an album, Share just these, Send a link. Mixed: albums unavailable.
  for(const [index,name] of [/New shared album/,/Add to an album/,/Share just these/,/Send a link/].entries())await expect(dialog.getByRole('radio').nth(index)).toHaveAccessibleName(name);
  await expect(dialog.getByRole('radio',{name:/Share just these/})).toBeChecked();await expect(dialog.getByRole('radio',{name:/New shared album/})).toBeDisabled();await expect(dialog.getByRole('radio',{name:/Add to an album/})).toBeDisabled();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);await capture(page,'share-dialog-'+width);
  if(width===390){await dialog.getByRole('button',{name:'Cancel',exact:true}).click();await page.getByRole('button',{name:'Clear selection',exact:true}).click();continue;}
  await dialog.getByLabel('Collection name').fill('Trip handoff');await dialog.getByRole('button',{name:'Continue',exact:true}).click();
  await expect(page).toHaveURL(/\/albums\/[0-9a-f-]+/);await expect(page.getByRole('dialog',{name:'Share collection'})).toContainText('Trip handoff');await capture(page,'collection-access-'+width);
  await page.getByRole('button',{name:'Done',exact:true}).click();await expect(page.getByRole('dialog',{name:'Share collection'})).toHaveCount(0);await expect(page.locator('.hidden-collection')).toContainText('Hidden collection');
  await expect(page.locator('.collection-file')).toContainText('Trip plan.pdf');await expect(page.locator('.album-media .media-card')).toHaveCount(2);
  await expect(page.getByRole('button',{name:'Keep as album',exact:true})).toHaveCount(0);await capture(page,'collection-page-'+width);
  await page.goto(app+'/albums');await expect(page.getByText('Trip handoff')).toHaveCount(0);
 }
 await page.goto(app+'/library?mode=files&layout=list');await page.locator('.item-selector[aria-label="Select Harbour.png"]').click();await page.locator('.item-selector[aria-label="Select Lighthouse.png"]').click();
 await page.getByRole('region',{name:'Selected file actions'}).getByRole('button',{name:'Share',exact:true}).click();const dialog=page.getByRole('dialog',{name:'Share 2 photos'});
 await expect(dialog.getByRole('radio',{name:/New shared album/})).toBeChecked();await dialog.getByLabel('Album name').fill('Harbour walk');await capture(page,'share-as-album-1280');await dialog.getByRole('button',{name:'Create and share',exact:true}).click();
 const albumShare=page.getByRole('dialog',{name:'Share “Harbour walk”'});await expect(albumShare).toBeVisible();await albumShare.getByRole('button',{name:'Done',exact:true}).click();await expect(albumShare).toHaveCount(0);await expect(page.locator('.hidden-collection')).toHaveCount(0);
 await page.goto(app+'/albums');await expect(page.getByText('Harbour walk')).toBeVisible();
});

test('a single selected file opens the existing file share dialog',async({page,app})=>{
 await page.request.post(app+'/api/auth/setup',{headers:{'X-Openbacky':'1'},data:{email:'share@example.test',password:'selection-share-password',setupToken:'selection-share-fixture-long-enough-key'}});
 await upload(page,app,'Trip plan.pdf','application/pdf');await page.goto(app+'/library?mode=files&layout=list');await page.locator('.item-selector[aria-label="Select Trip plan.pdf"]').click();
 await page.getByRole('region',{name:'Selected file actions'}).getByRole('button',{name:'Share',exact:true}).click();await expect(page.getByRole('dialog',{name:/^Share /})).toContainText('Trip plan.pdf');
 expect((await(await page.request.get(app+'/api/albums')).json()).albums).toEqual([]);
});
