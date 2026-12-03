import {chromium,expect} from '@playwright/test';
import {spawn} from 'node:child_process';
import {mkdtemp,mkdir,readFile,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';

// Local fixture only: current built UI, sample images, no provider credentials.
const output=resolve('store-assets/play-2026-10/demo');
await mkdir(output,{recursive:true});
const data=await mkdtemp(join(tmpdir(),'openbacky-play-rebrand-'));
const child=spawn('bun',['server/index.ts'],{env:{...process.env,DATA_DIR:data,HOST:'127.0.0.1',PORT:'0',PUBLIC_ORIGIN:'',SETUP_TOKEN:'play-rebrand-fixture'},stdio:['ignore','pipe','pipe']});
const base=await new Promise((resolve,reject)=>{let logs='';const timer=setTimeout(()=>reject(Error('Fixture startup timeout: '+logs)),15000);child.stderr.on('data',chunk=>logs+=chunk);child.stdout.on('data',chunk=>{const match=/listening on 127.0.0.1:(\d+)/.exec(String(chunk));if(match){clearTimeout(timer);resolve('http://127.0.0.1:'+match[1]);}});child.once('error',reject);child.once('exit',()=>reject(Error(logs)));});
const browser=await chromium.launch();
const context=await browser.newContext({viewport:{width:390,height:700},deviceScaleFactor:3,reducedMotion:'reduce',serviceWorkers:'block'});
const page=await context.newPage(),errors=[];
page.on('pageerror',error=>errors.push(error.message));
const headers={'X-Openbacky':'1'};
async function capture(name){await page.evaluate(()=>document.fonts.ready);await page.screenshot({path:join(output,name+'.png'),animations:'disabled'});console.log('Captured '+name);}
try{
 const setup=await page.request.post(base+'/api/auth/setup',{headers,data:{email:'store-demo@example.test',password:'store-demo-fixture-password',setupToken:'play-rebrand-fixture'}});expect(setup.ok()).toBe(true);
 // The hosted auth flag selects the actual hosted UI, including B2-only availability.
 await page.route('**/api/auth/status',async route=>{const response=await route.fetch(),status=await response.json();await route.fulfill({json:{...status,authProvider:'magic'}});});
 const names=['Weekend moment 01.png','Weekend moment 02.png','Weekend moment 03.png','Weekend moment 04.png','Family beach.jpg','Family afternoon.jpg'],entries=[];
 for(let i=0;i<names.length;i++){
  const source=i<4?'store-assets/play-2026-09/demo/photo-'+i+'.png':'marketing-site/assets/'+(i===4?'family-beach.jpg':'family-moment.jpg');
  const upload=await page.request.put(base+'/api/upload?name='+encodeURIComponent(names[i]),{headers:{...headers,'X-Upload-Id':crypto.randomUUID(),'Content-Type':i<4?'image/png':'image/jpeg'},data:await readFile(source)});
  expect(upload.status()).toBe(201);entries.push((await upload.json()).entry);
 }
 for(const entry of entries)await expect.poll(async()=>{const media=await(await page.request.get(base+'/api/entries/'+entry.id+'/media')).json();return media.status;},{timeout:30000}).toBe('ready');
 const created=await page.request.post(base+'/api/albums',{headers,data:{title:'Our weekend away'}});expect(created.status()).toBe(201);const {album}=await created.json();
 for(const entry of entries.slice(0,4))expect((await page.request.post(base+'/api/albums/'+album.id+'/items',{headers,data:{entryId:entry.id}})).ok()).toBe(true);
 await page.goto(base+'/library?mode=media');await expect(page.locator('.media-card')).toHaveCount(6);await expect(page.locator('.media-card img.ready')).toHaveCount(6);await expect(page.locator('.transfer-whale')).toHaveAttribute('data-rive-loaded','true');
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);await capture('library');
 await page.getByRole('button',{name:'Preview Weekend moment 03.png',exact:true}).click();await expect(page.getByRole('dialog')).toBeVisible();await expect(page.locator('.image-surface img').first()).toBeVisible();await capture('viewer');await page.getByRole('button',{name:'Close preview'}).click();
 const card=page.locator('.media-card').filter({has:page.getByRole('button',{name:'Preview Weekend moment 03.png',exact:true})});await card.getByRole('button',{name:'Actions for Weekend moment 03.png'}).click();await page.getByRole('button',{name:'Share',exact:true}).click();
 await page.getByRole('tab',{name:'Anyone with the link'}).click();await expect(page.getByRole('button',{name:'Create link',exact:true})).toBeEnabled();await page.setViewportSize({width:390,height:844});await expect(page.getByRole('button',{name:'Done',exact:true})).toBeInViewport();await page.getByRole('dialog',{name:'People with access'}).screenshot({path:join(output,'sharing.png'),animations:'disabled'});console.log('Captured sharing');await page.getByRole('button',{name:'Done',exact:true}).click();await page.setViewportSize({width:390,height:700});
 await page.goto(base+'/albums/'+album.id);await expect(page.locator('.album-media .media-card')).toHaveCount(4);await expect(page.locator('.album-media img.ready')).toHaveCount(4);await capture('album');
 await page.goto(base+'/connectors');const b2=page.locator('.provider-card').filter({has:page.getByRole('heading',{name:'Backblaze B2',exact:true})});await expect(b2.getByRole('button',{name:'Add Backblaze B2 storage'})).toBeEnabled();await expect(page.getByRole('button',{name:'Amazon S3 is coming soon'})).toBeDisabled();await expect(page.getByRole('button',{name:'S3-compatible is coming soon'})).toBeDisabled();await b2.evaluate(node=>node.scrollIntoView({block:'center'}));await expect(b2.getByRole('button',{name:'Add Backblaze B2 storage'})).toBeInViewport();await b2.screenshot({path:join(output,'storage.png'),animations:'disabled'});console.log('Captured storage');
 expect(errors).toEqual([]);await mkdir('factory/evidence/play-rebrand-1007a',{recursive:true});await writeFile('factory/evidence/play-rebrand-1007a/capture.json',JSON.stringify({source:'current production build with local fixture data; hosted auth UI flag',branch:'agent/play-rebrand-1007a',base,dataDir:data,viewport:{width:390,height:700,scale:3},images:5,pageErrors:errors,overflow:false,b2Available:true,otherHostedProvidersDisabled:true},null,2));
}finally{
 await browser.close();if(child.exitCode===null)await new Promise(resolve=>{child.once('exit',resolve);child.kill('SIGTERM');});await rm(data,{recursive:true,force:true});
}
