import {test as base,expect,type Page} from '@playwright/test';
import {spawn,type ChildProcess} from 'node:child_process';
import {mkdtempSync,rmSync,mkdirSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import sharp from 'sharp';

const phase=process.env.UI_EVIDENCE_PHASE||'after',evidence='factory/evidence/album-preview-strip-1109a/'+phase;
const test=base.extend<{app:string}>({app:async({},use,testInfo)=>{
 const directory=mkdtempSync(join(tmpdir(),'openbacky-viewer-controls-'));let child:ChildProcess|undefined;
 try{
  child=spawn('bun',['server/index.ts'],{env:{...process.env,DATA_DIR:directory,HOST:'127.0.0.1',PORT:'0',PUBLIC_ORIGIN:'',SETUP_TOKEN:'viewer-controls-fixture-long-enough-key'},stdio:['ignore','pipe','pipe']});
  const url=await new Promise<string>((resolve,reject)=>{let logs='';const timer=setTimeout(()=>reject(Error(logs)),10000);child!.stderr!.on('data',d=>logs+=d);child!.stdout!.on('data',d=>{const match=/listening on 127.0.0.1:(\d+)/.exec(String(d));if(match){clearTimeout(timer);resolve('http://127.0.0.1:'+match[1]);}});child!.once('error',reject);child!.once('exit',()=>{clearTimeout(timer);reject(Error(logs));});});
  mkdirSync(evidence,{recursive:true});writeFileSync(join(evidence,`runtime-${testInfo.project.name}-${testInfo.title.replace(/[^a-z0-9]+/gi,'-')}.json`),JSON.stringify({port:new URL(url).port,pid:child.pid,dataDir:directory,frontend:'isolated worktree build'},null,2));
  await use(url);
 }finally{if(child&&child.exitCode===null&&child.signalCode===null)await new Promise<void>(resolve=>{child!.once('exit',resolve);child!.kill('SIGTERM');});rmSync(directory,{recursive:true,force:true});}
}});
test.use({serviceWorkers:'block'});
async function fixture(page:Page,app:string,attribution=false){
 const setup=await page.request.post(app+'/api/auth/setup',{headers:{'X-Openbacky':'1'},data:{email:'viewer@example.test',password:'viewer-fixture-password',setupToken:'viewer-controls-fixture-long-enough-key'}});expect(setup.ok()).toBe(true);
 const {album}=await(await page.request.post(app+'/api/albums',{headers:{'X-Openbacky':'1'},data:{title:'Sample album'}})).json();
 const uploaders=[{key:'account:'+crypto.randomUUID(),kind:'account' as const,name:'Alex Archive',username:'alex',initials:'AA',avatar_version:1,avatar_id:crypto.randomUUID()},{key:'account:'+crypto.randomUUID(),kind:'account' as const,name:'Sam With A Very Long Family Name',username:'sam',initials:'SW',avatar_version:0}];
 const entries=Array.from({length:3},(_,i)=>({id:crypto.randomUUID(),owner:'fixture-other',name:'Sample '+(i+1)+'.png',kind:'file',size:100,mime:'image/png',preview_kind:'image',created:Date.now()+i,modified:Date.now(),parent:null,...(attribution?{uploader:uploaders[i%2]}:{}),media_width:1600,media_height:900}));
 const poster=await sharp(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="900"><rect width="1600" height="900" fill="#87b9cb"/><circle cx="1100" cy="240" r="100" fill="#f3ce75"/><path d="M0 650 400 180 1000 900H0" fill="#54776b"/><path d="M500 900 1120 360 1600 780V900" fill="#375757"/></svg>')).png().toBuffer();
 await page.route('**/api/albums/'+album.id+'/uploaders',route=>route.fulfill({json:{uploaders:attribution?uploaders:[]}}));
 await page.route('**/api/albums/'+album.id+'?*',route=>route.fulfill({json:{album,entries,contributors:[],nextCursor:null}}));
 await page.route('**/api/albums/*/items/*/thumbnail*',route=>route.fulfill({contentType:'image/png',body:poster,headers:{'x-preview-layout':'uncropped'}}));
 await page.route('**/api/albums/*/items/*/media',route=>route.fulfill({json:{status:'ready',width:1600,height:900}}));
 await page.route('**/api/albums/*/items/*/favourite',route=>route.fulfill({json:{favourite:route.request().method()==='PUT'}}));
 let reactions:{reaction:string;count:number;mine:number}[]=[];
 await page.route('**/api/albums/*/reactions?*',route=>{if(route.request().method()==='PUT')reactions=[{reaction:route.request().postDataJSON().reaction,count:1,mine:1}];return route.fulfill({json:{reactions}});});
 await page.goto(app+'/albums/'+album.id);await page.getByRole('button',{name:'Preview Sample 2.png',exact:true}).click();await expect(page.locator('.image-surface img')).toBeVisible();return{album,entries,uploaders};
}
async function tapPhoto(page:Page,touch:boolean){const photo=page.locator('.image-surface img');if(touch)await photo.tap();else await photo.click();}
for(const width of [320,390,1280])test(`photo navigation, black on tap, reactions and actions at ${width}px`,async({page,app},testInfo)=>{
 await page.setViewportSize({width,height:844});await fixture(page,app);mkdirSync(evidence,{recursive:true});
 const touch=!!testInfo.project.use.hasTouch,viewer=page.locator('.media-viewer'),strip=page.getByRole('navigation',{name:'Album photos'}),previous=page.getByRole('button',{name:'Previous item'}),next=page.getByRole('button',{name:'Next item'}),picker=page.getByRole('group',{name:'Choose a reaction',exact:true});
 await page.screenshot({path:join(evidence,`viewer-${width}-${testInfo.project.name}.png`)});
 if(phase==='before'){
  await page.getByRole('button',{name:'Choose a reaction',exact:true}).click();await page.getByRole('button',{name:'Show file information'}).focus();await tapPhoto(page,touch);
  writeFileSync(join(evidence,`behavior-${width}-${testInfo.project.name}.json`),JSON.stringify({previousVisible:await previous.isVisible(),nextVisible:await next.isVisible(),filmstripAfterTap:await strip.isVisible(),pickerAfterOutsideTap:await picker.isVisible(),toolbarWidth:(await page.getByRole('group',{name:'Photo actions'}).boundingBox())!.width},null,2));return;
 }
 // Next and previous buttons show on wider screens; phones swipe, and keyboard users still reach them.
 const wide=width>=700,black=page.locator('.viewer-black'),chrome=(state:string)=>expect(viewer).toHaveAttribute('data-chrome',state);
 if(wide){await expect(previous).toBeVisible();await expect(next).toBeVisible();}else expect((await next.boundingBox())!.width).toBeLessThanOrEqual(1);
 await expect(strip).toHaveCount(0);
 const favourite=viewer.getByRole('button',{name:'Add to favourites'});await expect(favourite.locator('svg.lucide-star')).toBeVisible();await favourite.click();await expect(viewer.getByRole('button',{name:'Remove from favourites'})).toHaveAttribute('aria-pressed','true');
 // A tap hides every control and shows the photo on black.
 await tapPhoto(page,touch);await chrome('hidden');await expect.poll(()=>black.evaluate(node=>Number(getComputedStyle(node).opacity))).toBe(1);await expect(strip).not.toBeVisible();
 await expect(page.locator('.viewer-bottom')).toHaveCSS('opacity','0');await expect(page.locator('.viewer-topbar')).toHaveCSS('opacity','0');await expect(page.locator('.viewer-bottom')).toHaveCSS('pointer-events','none');
 await page.screenshot({path:join(evidence,`hidden-${width}-${testInfo.project.name}.png`)});
 // Keyboard navigation also works while the controls are hidden.
 await viewer.focus();await page.keyboard.press('ArrowRight');await expect(page.locator('#media-title')).not.toHaveText('Sample 2.png');await chrome('hidden');await page.keyboard.press('ArrowLeft');await expect(page.locator('#media-title')).toHaveText('Sample 2.png');
 await tapPhoto(page,touch);await expect(strip).toHaveCount(0);await chrome('shown');await expect.poll(()=>black.evaluate(node=>Number(getComputedStyle(node).opacity))).toBe(0);
 if(wide){await next.click();await expect(page.locator('#media-title')).not.toHaveText('Sample 2.png');await previous.click();await expect(page.locator('#media-title')).toHaveText('Sample 2.png');}
 const launcher=page.getByRole('button',{name:'Choose a reaction',exact:true});await launcher.click();await expect(picker).toBeVisible();await expect(picker).toHaveCSS('opacity','1');await page.screenshot({path:join(evidence,`picker-${width}-${testInfo.project.name}.png`)});await tapPhoto(page,touch);await expect(picker).not.toBeVisible();await chrome('hidden');await tapPhoto(page,touch);await chrome('shown');
 await launcher.click();await expect(picker).toBeVisible();await page.keyboard.press('Escape');await expect(picker).not.toBeVisible();await expect(viewer).toBeVisible();await expect(launcher).toBeFocused();
 await launcher.click();await picker.getByRole('button',{name:'React with 👍'}).click();await expect(picker).not.toBeVisible();await expect(page.getByRole('button',{name:'👍 1, including yours'})).toHaveAttribute('aria-pressed','true');
 await launcher.click();await page.getByRole('button',{name:'Show file information'}).focus();await expect(picker).not.toBeVisible();
 const metrics=await page.getByRole('group',{name:'Photo actions'}).evaluate(node=>({width:node.getBoundingClientRect().width,buttons:[...node.querySelectorAll('button')].map(button=>({width:button.getBoundingClientRect().width,height:button.getBoundingClientRect().height}))}));
 writeFileSync(join(evidence,`metrics-${width}-${testInfo.project.name}.json`),JSON.stringify(metrics,null,2));
 expect(metrics.width).toBeLessThanOrEqual(width-16);for(const button of metrics.buttons){expect(button.width).toBeGreaterThanOrEqual(44);expect(button.height).toBeGreaterThanOrEqual(44);}
 // A swipe navigates without toggling the controls; double click/tap still zooms.
 await page.mouse.move(width/2+110,420);await page.mouse.down();await page.mouse.move(width/2-110,420,{steps:6});await page.mouse.up();
 await expect(page.locator('#media-title')).not.toHaveText('Sample 2.png');await expect(strip).toHaveCount(0);await chrome('shown');
 if(touch){await page.locator('.image-surface img').tap();await page.locator('.image-surface img').tap();}else await page.locator('.image-surface img').dblclick();await expect(page.locator('.media-stage')).toHaveClass(/zoomed/);await expect(strip).toHaveCount(0);
 await page.screenshot({path:join(evidence,`zoom-${width}-${testInfo.project.name}.png`)});
});

// Phase 9: from 1024px, Details is a side panel. The photo resizes beside it, the rest of the
// viewer stays usable, and the keyboard reaches every action.
for(const width of [1024,1440])test(`desktop details side panel and viewer keys at ${width}px`,async({page,app})=>{
 await page.setViewportSize({width,height:900});await fixture(page,app);
 const viewer=page.locator('.media-viewer'),details=page.locator('#viewer-details-sheet'),title=page.locator('#media-title'),photo=page.locator('.image-surface');
 const before=(await photo.boundingBox())!;
 await viewer.focus();await page.keyboard.press('i');await expect(details).toBeVisible();await expect(details).toHaveAttribute('role','complementary');await expect(details).not.toHaveAttribute('aria-modal','true');
 const panel=(await details.locator('.viewer-sheet-panel').boundingBox())!;expect(panel.x+panel.width).toBeGreaterThanOrEqual(width-1);expect(panel.height).toBeGreaterThanOrEqual(899);
 // The photo settles to the left of the panel, smaller than before, with no scrim over it.
 await expect.poll(async()=>{const box=(await photo.boundingBox())!;return box.x+box.width<=panel.x+1&&box.width<before.width;}).toBe(true);
 await expect(page.locator('.viewer-sheet-scrim')).not.toBeVisible();await expect(page.getByRole('button',{name:'Next item'})).toBeVisible();
 // Arrows, F and Delete still work with the panel open; Delete only asks.
 await viewer.focus();await page.keyboard.press('ArrowRight');await expect(title).not.toHaveText('Sample 2.png');await expect(details).toBeVisible();
 await page.keyboard.press('ArrowLeft');await expect(title).toHaveText('Sample 2.png');
 await page.keyboard.press('f');await expect(viewer.getByRole('button',{name:'Remove from favourites'})).toHaveAttribute('aria-pressed','true');
 if(await viewer.getByRole('button',{name:/ to Trash$/}).count()){await page.keyboard.press('Delete');await expect(page.getByRole('dialog',{name:'Confirm deletion'})).toBeVisible();await page.getByRole('button',{name:'Cancel',exact:true}).click();await expect(viewer).toBeVisible();}
 // Escape closes the panel first, returning focus to Details, then the photo fills the stage again.
 await page.keyboard.press('Escape');await expect(details).not.toBeVisible();await expect(viewer).toBeVisible();
 await expect.poll(async()=>Math.round((await photo.boundingBox())!.width)).toBe(Math.round(before.width));
 await expect(page.getByRole('button',{name:'Show file information'})).toHaveAttribute('aria-keyshortcuts','I');
 await page.keyboard.press('Escape');await expect(viewer).toHaveCount(0);
});

test('pinch, pan and cancelled touches keep the photo navigation state',async({page,app},testInfo)=>{
 test.skip(testInfo.project.name!=='chromium','Native multi-touch injection requires Chromium CDP.');
 await page.setViewportSize({width:390,height:844});await fixture(page,app);
 const session=await page.context().newCDPSession(page),stage=page.locator('.media-stage'),strip=page.getByRole('navigation',{name:'Album photos'});
 await session.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:130,y:422,id:1},{x:260,y:422,id:2}]});
 await session.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:80,y:422,id:1},{x:310,y:422,id:2}]});
 await session.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
 await expect(stage).toHaveClass(/zoomed/);
 await page.waitForTimeout(350);await expect(strip).toHaveCount(0);
 const before=await stage.evaluate(node=>getComputedStyle(node).getPropertyValue('--viewer-x'));
 await page.mouse.move(195,422);await page.mouse.down();await page.mouse.move(235,442,{steps:4});await page.mouse.up();
 await expect.poll(()=>stage.evaluate(node=>getComputedStyle(node).getPropertyValue('--viewer-x'))).not.toBe(before);
 await page.waitForTimeout(350);await expect(strip).toHaveCount(0);
 await session.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:195,y:422,id:1}]});
 await session.send('Input.dispatchTouchEvent',{type:'touchCancel',touchPoints:[]});
 await page.waitForTimeout(350);await expect(strip).toHaveCount(0);await expect(page.locator('#media-title')).toHaveText('Sample 2.png');
});

for(const width of [320,1280])test(`multiple uploader avatar follows the viewed photo at ${width}px`,async({page,app},info)=>{
 await page.setViewportSize({width,height:844});const {album,entries,uploaders}=await fixture(page,app,true);
 const badge=page.locator('.viewer-uploader');
 if(process.env.UPLOADER_EVIDENCE_PHASE==='before'){await expect(badge).toHaveCount(0);await page.screenshot({path:join(evidence,`uploader-before-${width}-${info.project.name}.png`)});return;}
 // Who added it sits just above the action bar.
 await expect(badge).toContainText('Added by '+uploaders[1].name+' (@sam)');await expect(badge.locator('.uploader-avatar')).toHaveText('SW');
 await expect(badge).toBeVisible();const bounds=(await badge.boundingBox())!,actions=(await page.getByRole('group',{name:'Photo actions'}).boundingBox())!;expect(bounds.y+bounds.height).toBeLessThanOrEqual(actions.y);expect(bounds.x).toBeGreaterThanOrEqual(0);expect(bounds.x+bounds.width).toBeLessThanOrEqual(width);
 await page.screenshot({path:join(evidence,`uploader-${width}-${info.project.name}.png`)});
 await page.route('**/api/avatars/*',route=>route.fulfill({status:404}));
 const viewer=page.locator('.media-viewer');await viewer.focus();await page.keyboard.press('ArrowRight');await expect(badge).toContainText('Added by Alex Archive (@alex)');await expect(badge.locator('.uploader-avatar')).toHaveText('AA');await expect(badge.locator('img')).toHaveCount(0);
 const avatar=await sharp({create:{width:32,height:32,channels:3,background:'#116a63'}}).png().toBuffer();await page.route('**/api/avatars/*',route=>route.fulfill({contentType:'image/png',body:avatar}));
 await viewer.focus();await page.keyboard.press('ArrowLeft');await page.keyboard.press('ArrowRight');await expect(badge.locator('img')).toBeVisible();await expect(badge.locator('img')).toHaveAttribute('src','/api/avatars/'+uploaders[0].avatar_id+'?v=1');
 await page.screenshot({path:join(evidence,`uploader-image-${width}-${info.project.name}.png`)});
 await page.getByRole('button',{name:'Close preview'}).click();
 // Album-wide facets preserve the badge when the loaded/filtered page has one uploader.
 await page.route('**/api/albums/'+album.id+'?*',route=>route.fulfill({json:{album,entries:[entries[0]],contributors:[],nextCursor:null}}));await page.reload();await page.getByRole('button',{name:'Preview Sample 1.png',exact:true}).click();await expect(badge).toBeVisible();await page.getByRole('button',{name:'Close preview'}).click();
 // A genuinely single-uploader album keeps the viewer uncluttered.
 await page.route('**/api/albums/'+album.id+'/uploaders',route=>route.fulfill({json:{uploaders:[uploaders[0]]}}));await page.reload();await page.getByRole('button',{name:'Preview Sample 1.png',exact:true}).click();await expect(badge).toHaveCount(0);await page.getByRole('button',{name:'Close preview'}).click();
 // Hidden collections must not show identity even if an entry accidentally retains metadata.
 await page.route('**/api/albums/'+album.id+'/uploaders',route=>route.fulfill({json:{uploaders}}));await page.route('**/api/albums/'+album.id+'?*',route=>route.fulfill({json:{album:{...album,hidden:1},entries,contributors:[],nextCursor:null}}));await page.reload();await page.getByRole('button',{name:'Preview Sample 2.png',exact:true}).click();await expect(badge).toHaveCount(0);
});

test.describe('full shared-album toolbar',()=>{
 test.use({hasTouch:true});
 test('the shared-album action bar keeps usable targets on a narrow phone',async({page,app},info)=>{
  await page.setViewportSize({width:320,height:844});await fixture(page,app);
  const share=crypto.randomUUID(),id=crypto.randomUUID(),entryId=crypto.randomUUID(),poster=await sharp({create:{width:800,height:600,channels:3,background:'#87b9cb'}}).png().toBuffer();
  const collection={id,shareId:share,root:id,name:'Review album',type:'album',size:100,permission:'CONTRIBUTE',allowDownload:true,expiresAt:null,person:{id:crypto.randomUUID(),display_name:'Other owner',username:null},breadcrumbs:[],nextCursor:null,entries:[{id:entryId,name:'Photo.png',type:'file',kind:'image',size:100,created:Date.now(),media_width:800,media_height:600,canRemove:true}]};
  await page.route('**/api/received/'+share+'/uploaders',route=>route.fulfill({json:{uploaders:[]}}));
  await page.route('**/api/received/'+share,route=>route.fulfill({json:collection}));await page.route('**/api/received/'+share+'?*',route=>route.fulfill({json:collection}));
  await page.route('**/api/received/'+share+'/thumbnail?*',route=>route.fulfill({contentType:'image/png',body:poster}));await page.route('**/api/received/'+share+'/reactions?*',route=>route.fulfill({json:{reactions:[]}}));
  await page.goto(app+'/received/'+share);await page.getByRole('button',{name:'Preview Photo.png',exact:true}).click();await expect(page.locator('.image-surface img')).toBeVisible();await expect(page.locator('.viewer-uploader')).toHaveCount(0);
  const actions=page.getByRole('group',{name:'Photo actions'}),buttons=actions.getByRole('button');
  // Received items: Favourite, Download, Trash and More. Share, Album and Move are not available here.
  await expect(buttons).toHaveText(['Favourite','Download','Trash','More']);await expect(actions.getByRole('button',{name:'Share'})).toHaveCount(0);
  const targets=await buttons.evaluateAll(nodes=>nodes.map(node=>({width:node.getBoundingClientRect().width,height:node.getBoundingClientRect().height})));for(const target of targets){expect(target.width).toBeGreaterThanOrEqual(44);expect(target.height).toBeGreaterThanOrEqual(48);}
  const bounds=(await actions.boundingBox())!;expect(bounds.x).toBeGreaterThanOrEqual(8);expect(bounds.x+bounds.width).toBeLessThanOrEqual(312);
  await page.getByRole('button',{name:'Choose a reaction',exact:true}).click();const picker=page.getByRole('group',{name:'Choose a reaction',exact:true});await expect(picker).toHaveCSS('opacity','1');const popup=(await picker.boundingBox())!;expect(popup.x).toBeGreaterThanOrEqual(0);expect(popup.x+popup.width).toBeLessThanOrEqual(320);
  await page.screenshot({path:join(evidence,`seven-actions-${info.project.name}.png`)});
 });
});
