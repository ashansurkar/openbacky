import {test as base,expect,type Page} from '@playwright/test';
import {spawn,type ChildProcess} from 'node:child_process';
import {mkdtempSync,rmSync,mkdirSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import sharp from 'sharp';

const evidence='factory/evidence/motion-direction-1117a/'+(process.env.UI_EVIDENCE_PHASE||'after');
const test=base.extend<{app:string}>({app:async({},use)=>{
 const directory=mkdtempSync(join(tmpdir(),'openbacky-motion-'));let child:ChildProcess|undefined;
 try{
  child=spawn('bun',['server/index.ts'],{env:{...process.env,DATA_DIR:directory,HOST:'127.0.0.1',PORT:'0',PUBLIC_ORIGIN:'',SETUP_TOKEN:'motion-fixture-long-enough-key'},stdio:['ignore','pipe','pipe']});
  const url=await new Promise<string>((resolve,reject)=>{let logs='';const timer=setTimeout(()=>reject(Error(logs)),10000);child!.stderr!.on('data',d=>logs+=d);child!.stdout!.on('data',d=>{const match=/listening on 127.0.0.1:(\d+)/.exec(String(d));if(match){clearTimeout(timer);resolve('http://127.0.0.1:'+match[1]);}});child!.once('error',reject);child!.once('exit',()=>{clearTimeout(timer);reject(Error(logs));});});
  await use(url);
 }finally{if(child&&child.exitCode===null&&child.signalCode===null)await new Promise<void>(resolve=>{child!.once('exit',resolve);child!.kill('SIGTERM');});rmSync(directory,{recursive:true,force:true});}
}});
test.use({serviceWorkers:'block'});

// Synthetic illustration only; never customer media.
async function fixture(page:Page,app:string,{width=900,height=1600,mode='media'}={}){
 const setup=await page.request.post(app+'/api/auth/setup',{headers:{'X-Openbacky':'1'},data:{email:'motion@example.test',password:'motion-fixture-password',setupToken:'motion-fixture-long-enough-key'}});expect(setup.ok()).toBe(true);
 const entry={id:'motion-photo',name:'Harbour.png',kind:'file',preview_kind:'image',mime:'image/png',size:123,created:Date.now(),modified:Date.now(),parent:null,media_width:width,media_height:height};
 const art=Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><rect width="100%" height="100%" fill="#87b9cb"/><circle cx="${width*.7}" cy="${height*.25}" r="${Math.min(width,height)*.12}" fill="#f3ce75"/><rect y="${height*.62}" width="100%" height="${height*.38}" fill="#375757"/></svg>`);
 const preview=await sharp(art).webp().toBuffer();
 await page.route(/\/api\/(entries|library-feed)\?/,route=>route.fulfill({json:{entries:[entry],nextCursor:null,breadcrumbs:[],limit:100}}));
 await page.route('**/api/entries/*/media',route=>route.fulfill({json:{status:'ready',width,height}}));
 await page.route('**/api/entries/*/thumbnail*',route=>route.fulfill({contentType:'image/webp',headers:{'x-preview-layout':'uncropped'},body:preview}));
 await page.goto(app+'/library'+(mode==='files'?'?mode=files':''));
 return entry;
}
// Scroll-driven header animations run on scroll progress, not time, so only time-based ones are frozen.
async function freezeAt(page:Page,time:number){await page.evaluate(t=>document.getAnimations().filter(animation=>animation.timeline===document.timeline).forEach(animation=>{animation.pause();animation.currentTime=t;}),time);}
const copies=(page:Page)=>page.locator('body > [aria-hidden="true"]:is(img,canvas)');

test('opening grows the tile into the viewer and closing returns it, leaving nothing behind',async({page,app},info)=>{
 test.skip(info.project.name==='reduced-motion','Covered by the reduced-motion case below.');
 await page.setViewportSize({width:390,height:844});const entry=await fixture(page,app);mkdirSync(evidence,{recursive:true});
 const tile=page.getByRole('button',{name:'Preview '+entry.name,exact:true});await expect(tile.locator('img.ready')).toBeVisible();
 await tile.click();await expect(copies(page)).toHaveCount(1);
 for(const [name,time] of [['01-open-start',0],['02-open-middle',190],['03-open-end',375]] as const){await freezeAt(page,time);await page.screenshot({path:join(evidence,`${name}-${info.project.name}.png`)});}
 await page.evaluate(()=>document.getAnimations().filter(animation=>animation.timeline===document.timeline).forEach(animation=>animation.finish()));
 await expect(copies(page)).toHaveCount(0);await expect(page.locator('.image-surface')).not.toHaveAttribute('style',/opacity/);
 await expect(page.locator('.image-surface img.ready')).toBeVisible();
 await page.getByRole('button',{name:'Close preview'}).click();await expect(page.getByRole('dialog')).toHaveCount(0);
 // The viewer is gone at once; only the decorative copy is still flying home.
 await expect(copies(page)).toHaveCount(1);
 // WebKit does not focus a clicked button, so there is no opener focus to return there.
 if(!info.project.name.includes('webkit'))await expect(tile).toBeFocused();
 for(const [name,time] of [['04-close-start',0],['05-close-middle',160],['06-close-end',315]] as const){await freezeAt(page,time);await page.screenshot({path:join(evidence,`${name}-${info.project.name}.png`)});}
 await page.evaluate(()=>document.getAnimations().filter(animation=>animation.timeline===document.timeline).forEach(animation=>animation.finish()));await expect(copies(page)).toHaveCount(0);
});

test('reduced motion opens and closes the viewer without copies',async({page,app},info)=>{
 test.skip(info.project.name!=='reduced-motion');const entry=await fixture(page,app);
 await page.getByRole('button',{name:'Preview '+entry.name,exact:true}).click();await expect(page.locator('.image-surface img.ready')).toBeVisible();
 await expect(copies(page)).toHaveCount(0);await page.getByRole('button',{name:'Close preview'}).click();await expect(copies(page)).toHaveCount(0);
});

test('a phone action sheet follows a downward touch drag and dismisses past the threshold',async({page,app},info)=>{
 test.skip(info.project.name!=='chromium','Touch events are dispatched through Chromium DevTools.');
 await page.setViewportSize({width:390,height:844});const entry=await fixture(page,app,{mode:'files'});
 const session=await page.context().newCDPSession(page);await session.send('Emulation.setTouchEmulationEnabled',{enabled:true,maxTouchPoints:1});
 async function drag(distance:number,release=true){
  const sheet=page.getByRole('dialog',{name:'Actions for '+entry.name});const box=(await sheet.boundingBox())!,x=box.x+box.width/2,y=box.y+40;
  await session.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x,y}]});
  for(let step=1;step<=8;step++){await session.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x,y:y+distance*step/8}]});await page.waitForTimeout(16);}
  if(release)await session.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
 }
 await page.getByRole('button',{name:'Actions for '+entry.name}).click();const sheet=page.getByRole('dialog',{name:'Actions for '+entry.name});await expect(sheet).toBeVisible();
 // The sheet springs up first (Phase 8c); a drag then moves it with the finger through the spring's transform.
 const settled=()=>sheet.evaluate(node=>Promise.all(node.getAnimations({subtree:true}).filter(animation=>animation.effect?.getComputedTiming().endTime!==Infinity).map(animation=>animation.finished.catch(()=>{}))));await settled();
 const offset=()=>sheet.evaluate(node=>new DOMMatrixReadOnly(getComputedStyle(node).transform==='none'?undefined:getComputedStyle(node).transform).m42);
 await drag(60,false);await expect.poll(offset).toBeCloseTo(60,0);
 await page.screenshot({path:join(evidence,'07-sheet-dragging-'+info.project.name+'.png')});
 await session.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});await expect(sheet).toBeVisible();await expect.poll(offset).toBeCloseTo(0,0);await settled();
 await drag(220);await expect(sheet).toHaveCount(0);
});
