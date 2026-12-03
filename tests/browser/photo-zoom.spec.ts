import {test as base,expect,type Page} from '@playwright/test';
import {spawn,type ChildProcess} from 'node:child_process';
import {mkdtempSync,rmSync,mkdirSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import sharp from 'sharp';

const evidence='factory/evidence/photo-zoom-1008a/'+(process.env.UI_EVIDENCE_PHASE||'after');
const test=base.extend<{app:string}>({app:async({},use)=>{
 const directory=mkdtempSync(join(tmpdir(),'openbacky-photo-zoom-'));let child:ChildProcess|undefined;
 try{
  child=spawn('bun',['server/index.ts'],{env:{...process.env,DATA_DIR:directory,HOST:'127.0.0.1',PORT:'0',PUBLIC_ORIGIN:'',SETUP_TOKEN:'photo-zoom-fixture-long-enough-key'},stdio:['ignore','pipe','pipe']});
  const url=await new Promise<string>((resolve,reject)=>{let logs='';const timer=setTimeout(()=>reject(Error(logs)),10000);child!.stderr!.on('data',d=>logs+=d);child!.stdout!.on('data',d=>{const match=/listening on 127.0.0.1:(\d+)/.exec(String(d));if(match){clearTimeout(timer);resolve('http://127.0.0.1:'+match[1]);}});child!.once('error',reject);child!.once('exit',()=>{clearTimeout(timer);reject(Error(logs));});});
  await use(url);
 }finally{if(child&&child.exitCode===null&&child.signalCode===null)await new Promise<void>(resolve=>{child!.once('exit',resolve);child!.kill('SIGTERM');});rmSync(directory,{recursive:true,force:true});}
}});
test.use({serviceWorkers:'block'});

async function fixture(page:Page,app:string,width:number,height:number){
 // Exercise each quality explicitly in this gesture suite.
 await page.addInitScript(()=>Object.defineProperty(navigator,'connection',{configurable:true,value:{type:'cellular'}}));
 const setup=await page.request.post(app+'/api/auth/setup',{headers:{'X-Openbacky':'1'},data:{email:'fixture@example.test',password:'photo-zoom-password',setupToken:'photo-zoom-fixture-long-enough-key'}});expect(setup.ok()).toBe(true);
 const entry={id:crypto.randomUUID(),name:'Mountains.png',kind:'file',preview_kind:'image',mime:'image/png',size:123,created:Date.now(),modified:Date.now(),parent:null,media_width:width,media_height:height};
 const illustration=Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 1600 900" preserveAspectRatio="xMidYMid slice"><rect width="1600" height="900" fill="#87b9cb"/><circle cx="1100" cy="240" r="100" fill="#f3ce75"/><path d="M0 650 400 180 1000 900H0" fill="#54776b"/><path d="M500 900 1120 360 1600 780V900" fill="#375757"/><path d="M0 820Q800 650 1600 850V900H0" fill="#b9c69b"/></svg>`);
 const original=await sharp(illustration).png().toBuffer(),preview=await sharp(original).webp().toBuffer();
 await page.route(/\/api\/(entries|library-feed)\?/,route=>route.fulfill({json:{entries:[entry],nextCursor:null,breadcrumbs:[],limit:100}}));
 await page.route('**/api/entries/*/media',route=>route.fulfill({json:{status:'ready',width,height}}));
 await page.route('**/api/entries/*/thumbnail*',route=>route.fulfill({contentType:'image/webp',headers:{'x-preview-layout':'uncropped'},body:preview}));
 await page.route('**/api/entries/*/download*',route=>route.fulfill({contentType:'image/png',body:original}));
 await page.goto(app+'/library');await page.getByRole('button',{name:'Preview '+entry.name,exact:true}).click();
 await expect(page.locator('.image-surface img')).toBeVisible();
}
async function imageOutsideFit(page:Page){
 return page.locator('.image-surface').evaluate(node=>{
  const fit=node.getBoundingClientRect(),stage=node.parentElement!.getBoundingClientRect();
  // A photo that fills the stage on both axes leaves no outside point to hit-test.
  const point=fit.top-stage.top>24?{x:fit.left+fit.width/2,y:fit.top-20}:fit.left-stage.left>24?{x:fit.left-20,y:fit.top+fit.height/2}:null;
  return point?document.elementFromPoint(point.x,point.y)===node.querySelector('img'):null;
 });
}
function renderedScale(page:Page){
 return page.locator('.image-surface').evaluate(surface=>surface.querySelector('img')!.getBoundingClientRect().width/surface.getBoundingClientRect().width);
}
async function capture(page:Page,name:string){mkdirSync(evidence,{recursive:true});await page.screenshot({path:join(evidence,name+'.png')});}

for(const viewport of [{width:390,height:844},{width:1280,height:844}])for(const [shape,width,height] of [['landscape',1600,900],['portrait',900,1600]] as const){
 test(`${shape} photo zoom uses available viewport at ${viewport.width}px`,async({page,app},testInfo)=>{
  await page.setViewportSize(viewport);await fixture(page,app,width,height);
  const surface=page.locator('.image-surface'),stage=page.locator('.media-stage');
  const fitted=(await surface.boundingBox())!;expect(fitted.width/fitted.height).toBeCloseTo(width/height,2);
  expect(await imageOutsideFit(page)).not.toBe(true);
  for(const quality of ['preview','original']){
   // Preview or original lives in the Details sheet.
   if(quality==='original'){await page.getByRole('button',{name:'Show file information'}).click();await page.locator('#viewer-details-sheet').getByRole('button',{name:'Original',exact:true}).click();await expect(page.locator('.original-image img')).toBeVisible();await page.keyboard.press('Escape');await expect(page.locator('.media-viewer')).not.toHaveClass(/sheet-open/);
    // The photo settles back from its Details lift before measuring.
    await expect.poll(()=>page.locator('.stage-lift').evaluate(node=>node.getAnimations().length)).toBe(0);}
   await page.locator('.media-viewer').focus();
   await page.keyboard.press('+');await page.keyboard.press('+');await page.keyboard.press('+');
   await expect(stage).toHaveClass(/zoomed/);
   await expect.poll(()=>renderedScale(page)).toBeCloseTo(2.5,2);
   await capture(page,`${shape}-${viewport.width}-${quality}-${testInfo.project.name}`);
   // Hit-testing outside the fitted box catches both clipping ancestors, even
   // though the transformed image's bounding box was already large before this fix.
   expect(await imageOutsideFit(page)).not.toBe(false);
   const zoomed=(await surface.locator('img').boundingBox())!;expect(zoomed.width/zoomed.height).toBeCloseTo(width/height,2);
   // Zoom settles on a spring with a little bounce; measure once it rests.
   await expect.poll(()=>surface.evaluate(node=>node.getAnimations({subtree:true}).length)).toBe(0);
   const beforePan=(await surface.locator('img').boundingBox())!;
   await page.mouse.move(viewport.width/2,viewport.height/2);await page.mouse.down();await page.mouse.move(viewport.width/2+40,viewport.height/2+30);await page.mouse.up();
   await expect.poll(async()=>Math.round((await surface.locator('img').boundingBox())!.y-beforePan.y)).toBe(30);
   await expect(page.getByRole('button',{name:'Show file information'})).toBeVisible();
   await page.keyboard.press('-');await page.keyboard.press('-');await page.keyboard.press('-');
   await expect(stage).not.toHaveClass(/zoomed/);await expect.poll(()=>imageOutsideFit(page)).not.toBe(true);
   expect((await surface.boundingBox())!.height).toBeCloseTo(fitted.height,1);
  }
 });
}

test('phone pinch reveals photo above the fitted landscape frame',async({page,app},testInfo)=>{
 test.skip(testInfo.project.name!=='chromium','Chromium CDP provides native multi-touch input.');
 await page.setViewportSize({width:390,height:844});await fixture(page,app,1600,900);
 const session=await page.context().newCDPSession(page);
 await session.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:130,y:422,id:1},{x:260,y:422,id:2}]});
 await session.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:40,y:422,id:1},{x:350,y:422,id:2}]});
 await session.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
 await expect(page.locator('.media-stage')).toHaveClass(/zoomed/);await expect.poll(()=>imageOutsideFit(page)).not.toBe(false);
 await capture(page,'landscape-pinch-chromium');
});

test('touch pinch tracks the fingers without easing, and a touch double tap zooms and returns',async({page,app},testInfo)=>{
 test.skip(testInfo.project.name!=='chromium','Chromium CDP provides native touch input, including the dblclick Android sends after a double tap.');
 await page.setViewportSize({width:390,height:844});await fixture(page,app,1600,900);
 const session=await page.context().newCDPSession(page),img=page.locator('.image-surface img'),stage=page.locator('.media-stage');
 const touch=(type:string,points:{x:number;y:number;id?:number}[])=>session.send('Input.dispatchTouchEvent',{type,touchPoints:points});
 const scale=()=>renderedScale(page),surface=page.locator('.image-surface');
 await expect.poll(()=>surface.evaluate(node=>node.getAnimations({subtree:true}).length)).toBe(0);
 // Mid-pinch, the picture already sits exactly at the fingers' scale: no transition smooths it.
 await touch('touchStart',[{x:145,y:422,id:1},{x:245,y:422,id:2}]);await touch('touchMove',[{x:120,y:422,id:1},{x:270,y:422,id:2}]);await touch('touchMove',[{x:95,y:422,id:1},{x:295,y:422,id:2}]);
 // Pointer moves land on the next frame; an eased transform would still be far from 2 after 200ms.
 await expect.poll(scale,{intervals:[16],timeout:200}).toBeCloseTo(2,2);
 await touch('touchEnd',[]);await expect(stage).toHaveClass(/zoomed/);
 await page.keyboard.press('-');await page.keyboard.press('-');await expect(stage).not.toHaveClass(/zoomed/);
 await expect.poll(()=>surface.evaluate(node=>node.getAnimations({subtree:true}).length)).toBe(0);
 // A real double tap zooms to 2.5x around the tapped point, and stays zoomed.
 const box=(await page.locator('.image-surface').boundingBox())!,x=box.x+box.width*.3,y=box.y+box.height*.5;
 const tap=async()=>{await touch('touchStart',[{x,y}]);await touch('touchEnd',[]);};
 await tap();await page.waitForTimeout(90);await tap();
 await expect.poll(scale).toBeCloseTo(2.5,2);await page.waitForTimeout(400);expect(await scale()).toBeCloseTo(2.5,2);
 const zoomed=(await img.boundingBox())!;expect(zoomed.x).toBeGreaterThan(box.x-box.width*1.25-1);expect(zoomed.x).toBeLessThan(box.x);
 // The double tap never also toggled the controls.
 await expect(page.locator('.viewer-topbar')).toHaveCSS('opacity','1');
 await tap();await page.waitForTimeout(90);await tap();
 await expect.poll(scale).toBeCloseTo(1,2);await expect(stage).not.toHaveClass(/zoomed/);
 // A single tap shows the photo alone, after only the short double-tap window.
 await page.waitForTimeout(400);await tap();await expect(page.locator('.media-viewer')).toHaveClass(/immersive/,{timeout:1000});
});

test('photo rename can be cancelled and retried after a rejected name',async({page,app})=>{
 await fixture(page,app,1600,900);
 const more=page.getByRole('button',{name:'More actions',exact:true}),open=page.getByRole('button',{name:'Rename file',exact:true});
 await more.click();await open.click();
 const dialog=page.getByRole('dialog',{name:'Rename file',exact:true});
 await dialog.getByRole('button',{name:'Cancel'}).click();
 await expect(page.locator('#media-title')).toHaveText('Mountains.png');
 await more.click();await open.click();
 await page.route(/\/api\/entries\/[\w-]+(?:\?.*)?$/,route=>{
  const {name}=route.request().postDataJSON();
  return name.includes('/')?route.fulfill({status:400,json:{error:'Use a filename without slashes.'}}):route.fulfill({json:{entry:{name}}});
 });
 const input=dialog.getByLabel('Name',{exact:true}),save=dialog.getByRole('button',{name:'Rename',exact:true});
 await input.fill('bad/name.png');await save.click();
 await expect(dialog.getByRole('alert')).toContainText('without slashes');
 await input.fill('Summit.png');await save.click();
 await expect(page.locator('#media-title')).toHaveText('Summit.png');
});
