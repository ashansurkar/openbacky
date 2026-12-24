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

// Uploads portrait photos into a new album, stars them, and waits until its highlight story is counted.
async function storyAlbum(page:Page,app:string,title:string,email:string){
 const headers={'X-Openbacky':'1'};
 expect((await page.request.post(app+'/api/auth/setup',{headers,data:{email,password:'story-fixture-password',setupToken:'viewer-controls-fixture-long-enough-key'}})).ok()).toBe(true);
 const {album}=await(await page.request.post(app+'/api/albums',{headers,data:{title}})).json();
 const names:string[]=[],ids:string[]=[];
 for(const [i,name] of ['family-moment','family-beach','family-moment'].entries()){
   const bytes=await sharp('marketing-site/assets/'+name+'.jpg').resize(600,800,{fit:'cover',position:i===2?'left':'centre'}).jpeg().toBuffer();
   const file=name+'-'+i+'.jpg';
   const {entry}=await(await page.request.put(app+'/api/upload?name='+file,{headers:{...headers,'Content-Type':'image/jpeg','X-Upload-Id':crypto.randomUUID()},data:bytes})).json();
   expect((await page.request.post(app+'/api/albums/'+album.id+'/items',{headers,data:{entryId:entry.id}})).ok()).toBe(true);
   expect((await page.request.put(app+'/api/entries/'+entry.id+'/favourite',{headers})).ok()).toBe(true);names.push(file);ids.push(entry.id);
 }
 await expect.poll(async()=>(await(await page.request.get(app+'/api/highlights?covers='+album.id)).json()).videos.length,{timeout:30000,intervals:[500]}).toBe(1);
 return {album,names,ids,headers};
}
const storyPhotoNumber=(page:Page)=>page.locator('.story [aria-live=polite]');

test('an album highlight plays as a photo story with progress, steps, pause and close',async({page,app},info)=>{
 test.setTimeout(100000);
 await page.setViewportSize({width:390,height:844});
 const {album,ids}=await storyAlbum(page,app,'Phone moments','story@example.test');
 // A high focal point must not lift a photo that is shown whole.
 expect((await page.request.put(app+'/api/entries/'+ids[0]+'/focal-point',{headers:{'X-Openbacky':'1'},data:{x:.5,y:.15}})).ok()).toBe(true);
 // The highlight endpoint serves the starred photos in album order; there is no video file.
 const story=await(await page.request.get(app+'/api/albums/'+album.id+'/highlight')).json();
 expect(story).toMatchObject({albumId:album.id,seconds:4});expect(story.photos).toHaveLength(3);
 expect((await page.request.head(app+'/api/albums/'+album.id+'/videos/'+album.id+'/play')).status()).toBe(404);
 // Photos: the highlight is a tile under a heading like the date groups.
 await page.goto(app+'/library');
 const tile=page.getByRole('region',{name:'Highlights'}).getByRole('link',{name:'Play highlight for Phone moments'});
 await expect(tile).toBeVisible();await expect(tile).toContainText('3 photos');
 const tileBox=(await tile.boundingBox())!;expect(tileBox.height/tileBox.width).toBeCloseTo(16/9,1);
 await tile.click();
 await expect(page).toHaveURL(new RegExp('/highlights\\?album='+album.id));
 const dialog=page.getByRole('dialog',{name:'Highlight: Phone moments'});
 await expect(dialog).toBeVisible();
 await expect(dialog.locator('.segments span')).toHaveCount(3);
 await expect(dialog.locator('.slide.current img.photo')).toBeVisible();
 await expect.poll(()=>dialog.locator('.slide.current img.photo').evaluate(img=>(img as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
 // The photo's box fills the phone; a 3:4 photo shows whole over its blurred copy, as in a status update.
 const [photoWidth,photoHeight]=await dialog.locator('.slide.current img.photo').evaluate(img=>[(img as HTMLElement).clientWidth,(img as HTMLElement).clientHeight]);expect(photoWidth).toBe(390);expect(photoHeight).toBe(844);
 await expect.poll(()=>dialog.locator('.segments span').first().locator('i').evaluate(bar=>parseFloat((bar as HTMLElement).style.width)),{timeout:5000}).toBeGreaterThan(10);
 await page.screenshot({path:info.outputPath('story-390.png')});
 // Keyboard and buttons step and pause; time stops while paused.
 await page.keyboard.press('ArrowRight');await expect(storyPhotoNumber(page)).toHaveText(/Photo 2 of 3/);
 await page.keyboard.press('ArrowLeft');await expect(storyPhotoNumber(page)).toHaveText(/Photo 1 of 3/);
 // A whole photo sits in the centre, whatever its focal point.
 await expect(dialog.locator('.slide.current img.photo')).toHaveAttribute('style',/object-position: 50% 50%/);
 // With no next album, a sideways swipe keeps the story open instead of closing it.
 await page.mouse.move(300,420);await page.mouse.down();await page.mouse.move(150,425,{steps:6});await page.mouse.up();
 await expect(dialog).toBeVisible();await expect(page).toHaveURL(new RegExp('/highlights\\?album='+album.id));
 await dialog.getByRole('button',{name:'Pause highlight'}).click();
 await expect(dialog.getByRole('button',{name:'Play highlight'})).toBeVisible();
 const frozen=await dialog.locator('.segments span').first().locator('i').evaluate(bar=>(bar as HTMLElement).style.width);
 await page.waitForTimeout(800);
 expect(await dialog.locator('.segments span').first().locator('i').evaluate(bar=>(bar as HTMLElement).style.width)).toBe(frozen);
 await dialog.getByRole('button',{name:'Play highlight'}).click();
 // Without input the story moves on by itself after four seconds.
 await expect(storyPhotoNumber(page)).toHaveText(/Photo 2 of 3/,{timeout:6000});
 await page.keyboard.press('Escape');await expect(page).toHaveURL(app+'/library');
 // The album header crossfades the highlight's photos and opens the same story.
 await page.goto(app+'/albums/'+album.id);
 const play=page.getByRole('link',{name:'Play highlight'});
 await expect(play).toBeVisible();await expect(page.locator('.shell-header-backdrop .film-cover img').first()).toBeVisible();
 await page.screenshot({path:info.outputPath('album-hero-390.png')});
 await play.click();await expect(page.getByRole('dialog',{name:'Highlight: Phone moments'})).toBeVisible();
 // Left alone, the story ends after its last photo and goes back exactly one page, to the album.
 await expect(page).toHaveURL(app+'/albums/'+album.id,{timeout:20000});
 await page.waitForTimeout(1500);await expect(page).toHaveURL(app+'/albums/'+album.id);
});

test('custom videos export on demand and portrait photos make a vertical MP4',async({page,app},info)=>{
 test.setTimeout(120000);
 const {album,names}=await storyAlbum(page,app,'Export test','export@example.test');
 const path=app+'/api/albums/'+album.id+'/videos';
 await page.goto(app+'/albums/'+album.id);
 await page.getByRole('button',{name:'Add media',exact:true}).click();
 await page.getByRole('button',{name:'Album videos',exact:true}).click();
 // The highlight is a photo story here too; videos are made only when asked for.
 await expect(page.getByText('Photo story · made from everyone’s favourites',{exact:false})).toBeVisible();
 await expect(page.getByRole('link',{name:'Play favourites highlight'})).toBeVisible();
 await page.getByRole('button',{name:'Create video',exact:true}).click();
 await expect(page.getByRole('combobox',{name:'Music',exact:true})).toHaveValue('happy');
 const transitions=page.getByRole('combobox',{name:'Transition',exact:true});
 await expect(transitions).toHaveValue('dissolve');
 expect((await transitions.boundingBox())!.height).toBeGreaterThanOrEqual(44);
 await page.getByLabel('Title',{exact:true}).fill('Weekend cut');
 await page.getByRole('combobox',{name:'Photos',exact:true}).selectOption('selected',{timeout:5000});
 await page.getByLabel(names[0],{exact:true}).check();
 await page.getByLabel(names[1],{exact:true}).check();
 await page.getByRole('button',{name:'Move '+names[1]+' earlier'}).click();
 await page.getByRole('button',{name:'Create video',exact:true}).click();
 await page.getByRole('button',{name:'Play Weekend cut'}).click({timeout:45000});
 const media=page.locator('video[aria-label="Weekend cut"]');
 await expect(media).toBeVisible();
 expect(await media.evaluate(v=>(v as HTMLVideoElement).muted)).toBe(false);
 await expect.poll(()=>media.evaluate(v=>(v as HTMLVideoElement).readyState),{timeout:15000}).toBeGreaterThanOrEqual(2);
 await expect.poll(()=>media.evaluate(v=>(v as HTMLVideoElement).videoHeight+'x'+(v as HTMLVideoElement).videoWidth),{timeout:15000}).toBe('1280x720');
 await page.screenshot({path:info.outputPath('album-videos.png')});
 const {films}=await(await page.request.get(path)).json();
 expect(films).toHaveLength(2);const manual=films.find((f:any)=>!f.automatic);
 const response=await page.request.get(path+'/'+manual.id+'/play?download=1');expect(response.status()).toBe(200);
 const video=await response.body();expect(video.subarray(4,8).toString()).toBe('ftyp');writeFileSync(info.outputPath('weekend-cut.mp4'),video);
 const range=await page.request.get(path+'/'+manual.id+'/play',{headers:{Range:'bytes=8-30'}});
 expect(range.status()).toBe(206);expect(await range.body()).toEqual(video.subarray(8,31));
 // Exports are not highlights: the Photos strip and the highlights list show only the story.
 const playlist=await(await page.request.get(app+'/api/highlights')).json();
 expect(playlist.videos.map((item:{id:string})=>item.id)).toEqual([album.id]);
});

test('album members play the shared story; the owner can stop sharing it and leave photos out',async({page,app,browser},info)=>{
 test.setTimeout(150000);
 const {album,names,headers}=await storyAlbum(page,app,'Family weekend','host@example.test');
 const created=await page.request.post(app+'/api/users',{headers,data:{email:'member@example.test',displayName:'Mira',role:'MEMBER'}});expect(created.status()).toBe(201);const person=await created.json();
 const member=await browser.newContext({serviceWorkers:'block',viewport:{width:390,height:844}}),memberPage=await member.newPage();
 try{
   expect((await memberPage.request.post(app+'/api/auth/login',{headers,data:{email:'member@example.test',password:person.temporaryPassword}})).status()).toBe(200);
   expect((await memberPage.request.post(app+'/api/auth/password',{headers,data:{currentPassword:person.temporaryPassword,newPassword:'member-fixture-password'}})).status()).toBe(200);
   const share=await page.request.post(app+'/api/recipient-shares',{headers,data:{albumId:album.id,recipientId:person.id,permission:'VIEW',allowDownload:false}});expect(share.status()).toBe(201);
   const highlight=app+'/api/albums/'+album.id+'/highlight';
   await expect.poll(async()=>(await memberPage.request.get(highlight)).status(),{timeout:20000}).toBe(200);
   // The member finds it on Photos, labelled with who shared it, and plays it through their share.
   await memberPage.goto(app+'/library');
   const tile=memberPage.getByRole('region',{name:'Highlights'}).getByRole('link',{name:/^Play highlight for Family weekend, shared by /});
   await expect(tile).toBeVisible({timeout:15000});await expect(tile).toContainText('Shared by');
   await expect(tile.locator('img')).toBeVisible({timeout:15000});
   await memberPage.screenshot({path:info.outputPath('member-photos-strip-390.png')});
   await tile.click();
   const dialog=memberPage.getByRole('dialog',{name:'Highlight: Family weekend'});
   await expect(dialog).toBeVisible();await expect(dialog).toContainText('Shared by');
   await expect.poll(()=>dialog.locator('.slide.current img.photo').evaluate(img=>(img as HTMLImageElement).naturalWidth),{timeout:15000}).toBeGreaterThan(0);
   expect(await dialog.locator('.slide.current img.photo').getAttribute('src')).toContain('/received/');
   await memberPage.screenshot({path:info.outputPath('member-story-390.png')});
   // Their album card marks the highlight and the album page shows it in the tall header.
   await memberPage.goto(app+'/albums');
   await expect(memberPage.getByRole('button',{name:'Play highlight for Family weekend',exact:true})).toBeVisible({timeout:20000});
   await memberPage.screenshot({path:info.outputPath('member-albums-390.png')});
   await memberPage.getByRole('button',{name:'Family weekend',exact:true}).click();
   await expect(memberPage.getByRole('link',{name:'Play highlight'})).toBeVisible({timeout:20000});
   await expect(memberPage.locator('.shell-header-backdrop .film-cover img').first()).toBeVisible();
   await memberPage.screenshot({path:info.outputPath('member-album-hero-390.png')});
   // The owner manages sharing and the photos from the album's videos sheet.
   await page.goto(app+'/albums/'+album.id);
   await page.getByRole('button',{name:'Add media',exact:true}).click();
   await page.getByRole('button',{name:'Album videos',exact:true}).click();
   const sharing=page.getByRole('switch',{name:/Share with album members/});
   await expect(sharing).toBeChecked();
   await expect(sharing).toHaveCSS('background-image','none');
   await page.emulateMedia({colorScheme:'dark'});
   await expect(page.locator('html')).toHaveAttribute('data-theme','ink');
   await expect(sharing).toHaveCSS('background-image','none');
   await page.getByText('Photos in this highlight',{exact:true}).click();
   await page.screenshot({path:info.outputPath('owner-sheet.png')});
   await sharing.uncheck();await expect(sharing).not.toBeChecked();
   expect((await memberPage.request.get(highlight)).status()).toBe(404);
   await memberPage.goto(app+'/library');await expect(memberPage.getByRole('region',{name:'Highlights'})).toHaveCount(0);
   await sharing.check();expect((await memberPage.request.get(highlight)).status()).toBe(200);
   await page.getByRole('button',{name:'Leave out '+names[1],exact:true}).click();
   await expect(page.getByRole('button',{name:'Put back '+names[1],exact:true})).toBeVisible();
   await expect(page.getByText('Left out',{exact:true})).toBeVisible();
   expect((await(await memberPage.request.get(highlight)).json()).photos).toHaveLength(2);
 }finally{await member.close();}
});

// A faded, warm 300 x 200 print with a detailed subject in its left third.
async function fadedPrint(){
 const width=300,height=200,raw=Buffer.alloc(width*height*3);
 for(let y=0;y<height;y++)for(let x=0;x<width;x++){
   const i=(y*width+x)*3,t=x/(width-1),subject=x>=24&&x<96&&y>=60&&y<140,on=((x>>2)+(y>>2))%2===0;
   const [r,g,b]=subject?(on?[205,168,138]:[95,64,54]):[120+t*60,95+t*50,80+t*40];raw[i]=r;raw[i+1]=g;raw[i+2]=b;
 }
 return sharp(raw,{raw:{width,height,channels:3}}).png().toBuffer();
}
async function uploadPrint(page:Page,app:string,email:string){
 const headers={'X-Openbacky':'1'};
 expect((await page.request.post(app+'/api/auth/setup',{headers,data:{email,password:'restore-fixture-password',setupToken:'viewer-controls-fixture-long-enough-key'}})).ok()).toBe(true);
 const upload=await page.request.put(app+'/api/upload?name=Faded.png',{headers:{...headers,'Content-Type':'image/png','X-Upload-Id':crypto.randomUUID()},data:await fadedPrint()});
 expect(upload.ok()).toBe(true);return (await upload.json()).entry.id as string;
}
async function squareFrame(page:Page){
 const editor=page.getByRole('dialog',{name:'Edit photo',exact:true});
 await editor.getByRole('button',{name:'Crop',exact:true}).click();
 await editor.getByRole('button',{name:'Square 1:1'}).click();
 const photo=(await editor.getByRole('group',{name:'Image framing'}).boundingBox())!,square=(await editor.getByRole('button',{name:'Move crop frame'}).boundingBox())!;
 await editor.getByRole('button',{name:'Cancel',exact:true}).click();
 return {x:(square.x+square.width/2-photo.x)/photo.width,y:(square.y+square.height/2-photo.y)/photo.height};
}

test('library editor starts ratio frames on a hand-set focus point, through a quarter turn',async({page,app})=>{
 const id=await uploadPrint(page,app,'focus@example.test');
 // The detail is on the left, but the owner set the subject on the right.
 expect((await page.request.put(app+'/api/entries/'+id+'/focal-point',{headers:{'X-Openbacky':'1'},data:{x:.85,y:.5}})).ok()).toBe(true);
 await page.goto(app+'/library?mode=files');
 await page.locator('button.file-name').filter({hasText:'Faded.png'}).click();
 await page.getByRole('button',{name:'Edit photo',exact:true}).click();
 const editor=page.getByRole('dialog',{name:'Edit photo',exact:true});
 await expect(editor.getByRole('button',{name:'Save',exact:true})).toBeVisible();
 expect((await squareFrame(page)).x).toBeGreaterThan(.58);
 // After a quarter turn the right-hand subject is at the bottom of the upright photo.
 await editor.getByRole('button',{name:'Rotate 90°'}).click();
 await expect(editor.getByText('200 × 300 px')).toBeVisible();
 const turned=await squareFrame(page);expect(turned.y).toBeGreaterThan(.58);expect(Math.abs(turned.x-.5)).toBeLessThan(.05);
});

test('library editor frames ratios on the subject and saves a Restored copy',async({page,app})=>{
 await uploadPrint(page,app,'restore@example.test');
 await page.goto(app+'/library?mode=files');
 await page.locator('button.file-name').filter({hasText:'Faded.png'}).click();
 await page.getByRole('button',{name:'Edit photo',exact:true}).click();
 const editor=page.getByRole('dialog',{name:'Edit photo',exact:true});
 await expect(editor.getByRole('button',{name:'Save',exact:true})).toBeVisible();
 await editor.getByRole('button',{name:'Crop',exact:true}).click();
 await editor.getByRole('button',{name:'Square 1:1'}).click();
 const photo=(await editor.getByRole('group',{name:'Image framing'}).boundingBox())!,square=(await editor.getByRole('button',{name:'Move crop frame'}).boundingBox())!;
 // The square starts on the subject at the left instead of the middle of the photo.
 expect(square.x+square.width/2).toBeLessThan(photo.x+photo.width*.42);
 await editor.getByRole('button',{name:'Cancel',exact:true}).click();
 await editor.getByRole('button',{name:'Light',exact:true}).click();
 await editor.getByRole('button',{name:'Restore faded colour'}).click();
 await expect(editor.getByRole('button',{name:'Restore faded colour'})).toHaveAttribute('aria-pressed','true');
 const saved=page.waitForResponse(r=>r.url().includes('/edited-copy')&&r.request().method()==='POST');
 await editor.getByRole('button',{name:'Save as a copy'}).click();
 const response=await saved;expect(response.status()).toBe(201);
 const recipe=JSON.parse(response.request().postData()!).recipe;expect(recipe.version).toBe(2);expect(recipe.restore.black).toHaveLength(3);
 const copy=(await response.json()).entry;expect(copy.name).toBe('Faded-edited.png');
 // The server's copy has the stretched levels the preview showed.
 const stats=await sharp(Buffer.from(await (await page.request.get(app+'/api/entries/'+copy.id+'/download')).body())).stats();
 for(const channel of stats.channels.slice(0,3)){expect(channel.min).toBeLessThan(8);expect(channel.max).toBeGreaterThan(247);}
});

test('library editor saves in place, reopens the edit, offers the original and reverts',async({page,app})=>{
 const id=await uploadPrint(page,app,'inplace@example.test');
 await page.goto(app+'/library?mode=files');
 await page.locator('button.file-name').filter({hasText:'Faded.png'}).click();
 const viewer=page.locator('.media-viewer');
 await viewer.getByRole('button',{name:'Edit photo',exact:true}).click();
 let editor=page.getByRole('dialog',{name:'Edit photo',exact:true});
 // Nothing to save until something changes; a turn and Mono are saved onto the photo itself.
 await expect(editor.getByRole('button',{name:'Save',exact:true})).toBeDisabled();
 await editor.getByRole('button',{name:'Rotate 90°'}).click();
 await editor.getByRole('button',{name:'Mono',exact:true}).click();
 const saved=page.waitForResponse(r=>new RegExp('/entries/'+id+'/edit(\\?|$)').test(r.url())&&r.request().method()==='PUT');
 await editor.getByRole('button',{name:'Save',exact:true}).click();
 expect((await saved).status()).toBe(200);
 await expect(editor).toHaveCount(0);await expect(page.getByText('Edits saved')).toBeVisible();
 // The photo is now the edit; the original is kept and offered separately.
 const edited=await page.request.get(app+'/api/entries/'+id+'/download');
 expect(edited.headers()['x-openbacky-edited']).toBe('1');
 const editedBytes=await edited.body(),stats=await sharp(editedBytes).stats();expect(Math.abs(stats.channels[0].mean-stats.channels[2].mean)).toBeLessThan(3);
 expect(await sharp(editedBytes).metadata().then(m=>[m.width,m.height])).toEqual([200,300]);
 // Previews are rebuilt from the edit, so everyone's tiles and viewer show the turned photo.
 await expect.poll(async()=>{const r=await page.request.get(app+'/api/entries/'+id+'/thumbnail?variant=viewer');return r.status()===200?await sharp(await r.body()).metadata().then(m=>m.height!>m.width!):false;},{timeout:20000}).toBe(true);
 await page.reload();await page.locator('button.file-name').filter({hasText:'Faded.png'}).click();
 await expect(viewer.getByRole('button',{name:'Edit photo',exact:true})).toBeVisible();
 await viewer.getByRole('button',{name:'Download options'}).click();
 await expect(viewer.getByRole('link',{name:'Edited, full size'})).toContainText(/KB|bytes|B$/);
 await expect(viewer.getByRole('link',{name:'Original, before edits'})).toHaveAttribute('href',/original=1/);
 await viewer.getByRole('button',{name:'Download options'}).click();
 // Reopening starts from the saved edit.
 await viewer.getByRole('button',{name:'Edit photo',exact:true}).click();
 editor=page.getByRole('dialog',{name:'Edit photo',exact:true});
 await expect(editor.getByRole('button',{name:'Mono',exact:true})).toHaveAttribute('aria-pressed','true');
 await expect(editor.getByRole('button',{name:'Save',exact:true})).toBeDisabled();
 await editor.getByRole('button',{name:'Close editor'}).click();await expect(editor).toHaveCount(0);
 // Revert to original asks first, then restores the photo.
 await viewer.getByRole('button',{name:'More actions'}).click();
 await viewer.getByRole('button',{name:'Revert to original'}).first().click();
 await viewer.getByRole('group',{name:'Revert to original'}).getByRole('button',{name:'Revert to original'}).click();
 await expect(page.getByText('Original restored')).toBeVisible();
 expect((await page.request.get(app+'/api/entries/'+id+'/download')).headers()['x-openbacky-edited']).toBeUndefined();
 await viewer.getByRole('button',{name:'More actions'}).click();
 await expect(viewer.getByRole('button',{name:'Revert to original'})).toHaveCount(0);
});

test('saving in place from Photos refreshes the photo\'s tile',async({page,app})=>{
 const id=await uploadPrint(page,app,'tiles@example.test');
 await page.goto(app+'/library');
 await page.getByRole('button',{name:'Preview Faded.png',exact:true}).click();
 const viewer=page.locator('.media-viewer');
 await viewer.getByRole('button',{name:'Edit photo',exact:true}).click();
 const editor=page.getByRole('dialog',{name:'Edit photo',exact:true});
 await editor.getByRole('button',{name:'Rotate 90°'}).click();
 const refreshed=page.waitForRequest(r=>r.url().includes('/entries/'+id+'/thumbnail'),{timeout:15000});
 await editor.getByRole('button',{name:'Save',exact:true}).click();await expect(editor).toHaveCount(0);
 await refreshed;
 await viewer.getByRole('button',{name:'Close preview'}).click();
 // The Photos tile shows the turned photo once its previews are rebuilt.
 const tile=page.getByRole('button',{name:'Preview Faded.png',exact:true});
 await expect.poll(async()=>{const box=await tile.locator('img').first().evaluate((img:HTMLImageElement)=>[img.naturalWidth,img.naturalHeight]).catch(()=>[0,0]);return box[1]>box[0];},{timeout:20000}).toBe(true);
});

test('library editor saves an independent full-resolution copy and retries a lost response',async({page,app},info)=>{
 const headers={'X-Openbacky':'1'};
 const setup=await page.request.post(app+'/api/auth/setup',{headers,data:{email:'editor@example.test',password:'editor-fixture-password',setupToken:'viewer-controls-fixture-long-enough-key'}});
 expect(setup.ok()).toBe(true);
 const image=await sharp('marketing-site/assets/family-beach.jpg').resize(240,160).png().toBuffer();
 const upload=await page.request.put(app+'/api/upload?name=Harbour.png',{headers:{...headers,'Content-Type':'image/png','X-Upload-Id':crypto.randomUUID()},data:image});
 expect(upload.ok()).toBe(true);const {entry:source}=await upload.json();
 await page.goto(app+'/library?mode=files');
 await page.locator('button.file-name').filter({hasText:'Harbour.png'}).click();
 await page.getByRole('button',{name:'Edit photo',exact:true}).click();
 const editor=page.getByRole('dialog',{name:'Edit photo',exact:true});
 await expect(editor.getByRole('button',{name:'Save',exact:true})).toBeVisible();
 await editor.getByRole('button',{name:'Film',exact:true}).click();
 const preview=editor.getByRole('region',{name:'Photo preview'}),tools=editor.getByRole('complementary',{name:'Editing controls'});
 const bounds=(await preview.boundingBox())!,toolBounds=(await tools.boundingBox())!,viewport=page.viewportSize()!;
 // The editor fills the screen like the viewer, with its tool panel fully on screen.
 const sheet=(await editor.boundingBox())!;expect(Math.abs(sheet.width-viewport.width)).toBeLessThan(1);expect(Math.abs(sheet.height-viewport.height)).toBeLessThan(1);
 expect(toolBounds.y+toolBounds.height).toBeLessThanOrEqual(viewport.height);
 expect(await editor.evaluate(node=>node.scrollWidth<=node.clientWidth)).toBe(true);
 if(viewport.width>760)expect(bounds.width).toBeGreaterThan(toolBounds.width);
 else{
   expect(toolBounds.y).toBeLessThan(viewport.height*.72);
   const saveButton=await editor.getByRole('button',{name:'Save',exact:true}).boundingBox();
   expect(saveButton!.y+saveButton!.height).toBeLessThanOrEqual(viewport.height);
 }
 await page.screenshot({path:info.outputPath('library-photo-editor.png')});
 const rotate=editor.getByRole('button',{name:'Rotate 90°'});
 if(info.project.name==='chromium'){
   // Undo all retained steps after the oldest edit falls out of history.
   await rotate.evaluate(async (button:HTMLButtonElement)=>{for(let i=0;i<65;i++){button.click();await Promise.resolve();}});
   const undo=editor.getByRole('button',{name:'Undo',exact:true});
   await undo.evaluate(async (button:HTMLButtonElement)=>{for(let i=0;i<64;i++){button.click();await Promise.resolve();}});
   await expect(undo).toBeDisabled();
 }else await rotate.click();
 const filename=editor.locator('.photo-heading small');await expect(filename).toHaveText('160 × 240 px');
 await editor.getByRole('button',{name:'Close editor'}).click();
 await expect(editor.getByRole('alertdialog',{name:'Discard your edits?'})).toBeVisible();
 await expect(editor.getByRole('button',{name:'Keep editing'})).toBeFocused();
 await editor.getByRole('button',{name:'Keep editing'}).click();
 const results:any[]=[];
 await page.route('**/edited-copy*',async route=>{
   const res=await route.fetch();const data=await res.json();results.push({status:res.status(),data});
   if(results.length===1&&res.ok())await route.abort('failed');else await route.fulfill({response:res});
 });
 await editor.getByRole('button',{name:'Save as a copy'}).click();
 await expect(editor.getByRole('alert')).toBeVisible();
 expect(results[0]).toMatchObject({status:201,data:{entry:{name:'Harbour-edited.png'}}});
 await expect(filename).toHaveText('160 × 240 px');
 await editor.getByRole('button',{name:'Save as a copy'}).click();await expect(editor).toHaveCount(0);
 expect(results[1].data.entry.id).toBe(results[0].data.entry.id);
 await page.getByRole('button',{name:'Close preview'}).click();
 await expect(page.locator('button.file-name').filter({hasText:'Harbour-edited.png'})).toHaveCount(1);
 const original=await page.request.get(app+'/api/entries/'+source.id+'/download');
 expect(await original.body()).toEqual(image);
 const edited=await page.request.get(app+'/api/entries/'+results[0].data.entry.id+'/download');
 const meta=await sharp(await edited.body()).metadata();expect([meta.width,meta.height]).toEqual([160,240]);
 const path=app+'/api/entries/'+source.id+'/edited-copy';
 const payload={recipe:{version:1,turns:0,crop:{x:0,y:0,width:1,height:1}},modified:source.modified,requestId:crypto.randomUUID()};
 expect((await page.request.post(path,{headers,data:{...payload,modified:-1}})).status()).toBe(409);
 expect((await page.request.post(path,{headers:{...headers,Cookie:''},data:payload})).status()).toBe(401);
 const second=await page.request.post(path,{headers,data:payload});
 expect(second.status()).toBe(201);expect((await second.json()).entry.name).toMatch(/^Harbour-edited-.*\.png$/);
});

test('a camera RAW opens in the editor from the server-prepared picture and saves only as a copy',async({page,app},info)=>{
 const headers={'X-Openbacky':'1'};
 expect((await page.request.post(app+'/api/auth/setup',{headers,data:{email:'raw@example.test',password:'raw-fixture-password',setupToken:'viewer-controls-fixture-long-enough-key'}})).ok()).toBe(true);
 // The server makes the picture from the RAW with exiftool or LibRaw; here it stands in with a 300 × 200 JPEG.
 const upload=await page.request.put(app+'/api/upload?name=DSC0042.ARW',{headers:{...headers,'Content-Type':'application/octet-stream','X-Upload-Id':crypto.randomUUID()},data:Buffer.from('camera raw fixture')});
 expect(upload.ok()).toBe(true);const {entry}=await upload.json();
 const picture=await sharp('marketing-site/assets/family-beach.jpg').resize(300,200,{fit:'fill'}).jpeg().toBuffer();
 let prepared=0;const saves:{url:string;method:string;body:any}[]=[];
 await page.route(new RegExp('/api/entries/'+entry.id+'/edit-source(\\?|$)'),route=>{prepared++;return route.fulfill({contentType:'image/jpeg',body:picture});});
 await page.route(new RegExp('/api/entries/'+entry.id+'/(edit|edited-copy)(\\?|$)'),route=>{
   saves.push({url:route.request().url(),method:route.request().method(),body:route.request().postDataJSON()});
   return route.fulfill({status:422,json:{error:'Could not edit this image.'}});
 });
 await page.goto(app+'/library?mode=files');
 await page.locator('button.file-name').filter({hasText:'DSC0042.ARW'}).click();
 await page.getByRole('button',{name:'Edit photo',exact:true}).click();
 const editor=page.getByRole('dialog',{name:'Edit photo',exact:true});
 // One button saves a copy: there is no in-place Save and no separate copy button.
 const save=editor.getByRole('button',{name:'Save copy',exact:true});
 await expect(save).toBeVisible();await expect(editor.locator('.photo-heading small')).toHaveText('300 × 200 px');
 await expect(editor.getByRole('button',{name:'Save',exact:true})).toHaveCount(0);await expect(editor.getByRole('button',{name:'Save as a copy'})).toHaveCount(0);
 expect(prepared).toBe(1);
 await editor.getByRole('button',{name:'Detail',exact:true}).click();
 await expect(editor.getByRole('slider',{name:'Sharpness'})).toBeVisible();
 await page.screenshot({path:info.outputPath('raw-photo-editor.png'),animations:'disabled'});
 await save.click();
 await expect(editor.getByText('Could not edit this image.')).toBeVisible();
 expect(saves.map(s=>[new URL(s.url).pathname.split('/').at(-1),s.method])).toEqual([['edited-copy','POST']]);
 expect(saves[0].body).toMatchObject({modified:entry.modified,recipe:{version:expect.any(Number),crop:expect.any(Object)}});
});
