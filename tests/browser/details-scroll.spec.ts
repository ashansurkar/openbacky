import {test as base,expect,type Page} from '@playwright/test';
import {openTileActions} from './tile-actions';
import {spawn} from 'node:child_process';
import {mkdtempSync,rmSync,mkdirSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
import sharp from 'sharp';

const test=base.extend<{app:string}>({app:async({},use)=>{
  const directory=mkdtempSync(join(tmpdir(),'openbacky-details-scroll-'));
  const child=spawn(process.env.BUN_BINARY||'bun',['server/index.ts'],{env:{...process.env,DATA_DIR:directory,HOST:'127.0.0.1',PORT:'0',PUBLIC_ORIGIN:'',SETUP_TOKEN:'browser-setup-long-enough-key'},stdio:['ignore','pipe','pipe']});
  try{
    const url=await new Promise<string>((resolve,reject)=>{
      const timer=setTimeout(()=>reject(Error('Isolated API did not start')),10000);
      child.stdout!.on('data',data=>{const match=/listening on 127.0.0.1:(\d+)/.exec(String(data));if(match){clearTimeout(timer);resolve('http://127.0.0.1:'+match[1]);}});
      child.once('error',error=>{clearTimeout(timer);reject(error);});
      child.once('exit',()=>{clearTimeout(timer);reject(Error('Isolated API exited'));});
    });
    await use(url);
  }finally{
    if(child.exitCode===null&&child.signalCode===null)await new Promise<void>(resolve=>{child.once('exit',()=>resolve());child.kill('SIGTERM');});
    rmSync(directory,{recursive:true,force:true});
  }
}});
test.use({serviceWorkers:'block'});
test.setTimeout(20000);

async function setup(page:Page,app:string){
  await page.goto(app);
  await page.getByLabel('Setup key').fill('browser-setup-long-enough-key');
  await page.getByLabel('Email',{exact:true}).fill('details-scroll@example.test');
  await page.getByLabel('Password',{exact:true}).fill('browser-test-password');
  await page.getByRole('button',{name:'Create your space'}).click();
  await expect(page.locator('.library-page-header')).toBeVisible();
}
async function upload(page:Page,app:string){
  const response=await page.request.put(app+'/api/upload?name=mobile-issue.png',{headers:{'X-Openbacky':'1','X-Upload-Id':randomUUID(),'Content-Type':'image/png'},data:await sharp({create:{width:400,height:300,channels:3,background:'#62a8e8'}}).png().toBuffer()});
  expect(response.status()).toBe(201);
  return(await response.json()).entry;
}
test('Library Details releases scrolling before opening an album',async({page,app},info)=>{
  await setup(page,app);const entry=await upload(page,app);
  const album={id:randomUUID(),owner:entry.owner,title:'Scrolling album',created:Date.now(),permission:'OWNER',allow_download:true};
  const items=Array.from({length:60},(_,index)=>({...entry,id:randomUUID(),name:'Album photo '+index+'.png',preview_kind:'image',media_width:400,media_height:300}));
  await page.route('**/api/albums?*',route=>route.fulfill({json:{albums:[album],nextCursor:null}}));
  await page.route('**/api/albums/'+album.id+'?*',route=>route.fulfill({json:{album,entries:items,contributors:[],nextCursor:null}}));
  await page.route('**/api/albums/'+album.id+'/uploaders',route=>route.fulfill({json:{uploaders:[]}}));
  const poster=await sharp({create:{width:40,height:30,channels:3,background:'#759aaa'}}).png().toBuffer();
  await page.route('**/api/**/thumbnail*',route=>route.fulfill({contentType:'image/png',body:poster}));
  await page.goto(app+'/library');
  for(const close of ['Done','Close dialog','Escape']){
    await (await openTileActions(page,'mobile-issue.png')).getByRole('button',{name:'Details',exact:true}).click();
    const dialog=page.getByRole('dialog',{name:'Details',exact:true});await expect(dialog).toBeVisible();
    await expect.poll(()=>dialog.evaluate(node=>node.contains(document.activeElement))).toBe(true);
    await expect.poll(async()=>{const bounds=await dialog.boundingBox();return bounds!.y>=0&&bounds!.y+bounds!.height<=page.viewportSize()!.height+1;}).toBe(true);
    await expect.poll(()=>page.evaluate(()=>[document.documentElement,document.body].some(node=>getComputedStyle(node).overflow==='hidden'))).toBe(true);
    if(close==='Escape')await page.keyboard.press('Escape');else await dialog.getByRole('button',{name:close,exact:true}).click();
    await expect(dialog).toHaveCount(0);
    const directory=join('factory/evidence/details-scroll-1019a',process.env.UI_EVIDENCE_PHASE||'after');mkdirSync(directory,{recursive:true});
    await page.screenshot({path:join(directory,info.project.name+'-'+close.replace(' ','-')+'.png')});
    await expect(page.locator('html')).not.toHaveCSS('overflow','hidden');
    await expect(page.locator('body')).not.toHaveCSS('overflow','hidden');
    await expect(page.locator('body')).not.toHaveCSS('pointer-events','none');
  }
  // Sidebar rows are links on wide screens (Phase 10b); the bottom bar keeps buttons.
  await page.getByRole('link',{name:'Albums',exact:true}).or(page.getByRole('button',{name:'Albums',exact:true})).filter({visible:true}).first().click();
  await page.getByRole('button',{name:'Open album Scrolling album',exact:true}).click();
  await expect(page.locator('.media-card')).toHaveCount(60);
  expect(await page.evaluate(()=>document.documentElement.scrollHeight-innerHeight)).toBeGreaterThan(500);
  // Playwright cannot send wheel or swipe input to mobile WebKit. Styles above
  // verify the lock is released; exercise its document scroller directly.
  if(info.project.use.isMobile)await page.evaluate(()=>window.scrollBy(0,700));
  else{await page.mouse.move(300,400);await page.mouse.wheel(0,700);}
  await expect.poll(()=>page.evaluate(()=>scrollY)).toBeGreaterThan(100);
  await page.screenshot({path:join('factory/evidence/details-scroll-1019a/after',info.project.name+'-album-scrolled.png')});
});
