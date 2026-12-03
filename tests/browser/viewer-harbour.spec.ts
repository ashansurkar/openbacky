import {test as base,expect,type Page} from '@playwright/test';
import {spawn,execFileSync,type ChildProcess} from 'node:child_process';
import {mkdtempSync,rmSync,readFileSync,readdirSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import sharp from 'sharp';

// The Phase 4 viewer: black on tap, Details with who can see it, favourites, swipes and keys,
// no thumbnail strip, the Playback sheet, sheet focus and reduced motion. Synthetic media only.
const test=base.extend<{app:string}>({app:async({},use)=>{
 const directory=mkdtempSync(join(tmpdir(),'openbacky-viewer-harbour-'));let child:ChildProcess|undefined;
 try{
  child=spawn('bun',['server/index.ts'],{env:{...process.env,DATA_DIR:directory,HOST:'127.0.0.1',PORT:'0',PUBLIC_ORIGIN:'',SETUP_TOKEN:'viewer-harbour-long-enough-key'},stdio:['ignore','pipe','pipe']});
  const url=await new Promise<string>((resolve,reject)=>{let logs='';const timer=setTimeout(()=>reject(Error(logs)),10000);child!.stderr!.on('data',d=>logs+=d);child!.stdout!.on('data',d=>{const match=/listening on 127.0.0.1:(\d+)/.exec(String(d));if(match){clearTimeout(timer);resolve('http://127.0.0.1:'+match[1]);}});child!.once('error',reject);child!.once('exit',()=>{clearTimeout(timer);reject(Error(logs));});});
  await use(url);
 }finally{if(child&&child.exitCode===null&&child.signalCode===null)await new Promise<void>(resolve=>{child!.once('exit',resolve);child!.kill('SIGTERM');});rmSync(directory,{recursive:true,force:true});}
}});
test.use({serviceWorkers:'block'});

const art=(fill:string)=>sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="1200"><rect width="100%" height="100%" fill="${fill}"/><circle cx="1150" cy="330" r="130" fill="#f6c36d"/><path d="M0 840 480 430 1000 1200H0Z" fill="#375757"/></svg>`)).png().toBuffer();
const audience={albums:[{id:'a1',title:'Sunday at Gran’s'}],inOtherAlbums:true,people:[{id:'p1',name:'Jamie Rivers',username:'jamie',access:[{route:'album-member',source:{id:'a1',name:'Sunday at Gran’s'},permission:'CONTRIBUTE',expiresAt:null,allowDownload:true}]}],guests:[],links:[{id:'l1',route:'direct',source:null,permission:null,expiresAt:null,allowDownload:false}]};

async function photos(page:Page,app:string,{width=390,height=844,audienceStatus=200}={}){
 await page.setViewportSize({width,height});
 const setup=await page.request.post(app+'/api/auth/setup',{headers:{'X-Openbacky':'1'},data:{email:'harbour@example.test',password:'harbour-fixture-password',setupToken:'viewer-harbour-long-enough-key'}});expect(setup.ok()).toBe(true);
 const owner=(await setup.json()).user?.id,now=Date.now();
 const entries=['#9cc9d6','#c9b48f','#87a99b'].map((fill,i)=>({id:`00000000-0000-4000-8000-00000000000${i+1}`,owner,name:`Harbour ${i+1}.png`,kind:'file',preview_kind:'image',mime:'image/png',size:2400000,created:now-i*60000,modified:now,capture_time:now-i*60000,parent:null,media_width:1600,media_height:1200,favourite:0,fill}));
 const pictures=new Map<string,Buffer>();for(const entry of entries)pictures.set(entry.id,await art(entry.fill));
 for(const path of ['entries','library-feed'])await page.route('**/api/'+path+'?*',route=>route.fulfill({json:{entries,nextCursor:null,breadcrumbs:[],limit:100}}));
 await page.route('**/api/entries/*/thumbnail*',route=>route.fulfill({contentType:'image/png',headers:{'x-preview-layout':'uncropped'},body:pictures.get(new URL(route.request().url()).pathname.split('/')[3])||pictures.get(entries[0].id)!}));
 await page.route('**/api/entries/*/media',route=>route.fulfill({json:{status:'ready',width:1600,height:1200,libraryPath:'OpenBacky / Phones / Camera / x.png'}}));
 const audienceRequests:string[]=[];
 await page.route('**/api/entries/*/audience',route=>{audienceRequests.push(route.request().url());return audienceStatus===200?route.fulfill({json:audience}):route.fulfill({status:audienceStatus,json:{error:'Only the owner can see who has access.'}});});
 await page.route('**/api/entries/*/favourite',route=>route.fulfill({json:{favourite:route.request().method()==='PUT'}}));
 await page.route('**/api/organization/tags?*',route=>route.fulfill({json:{tags:[]}}));
 await page.goto(app+'/library');
 await page.getByRole('button',{name:'Preview Harbour 2.png',exact:true}).click();await expect(page.locator('.image-surface img.ready')).toBeVisible();
 return{entries,audienceRequests,viewer:page.locator('.media-viewer'),title:page.locator('#media-title')};
}
const blackness=(page:Page)=>page.locator('.viewer-black').evaluate(node=>Number(getComputedStyle(node).opacity));

test('tapping the photo shows it alone on black, and the keyboard still reaches every control',async({page,app},info)=>{
 const {viewer}=await photos(page,app);const touch=!!info.project.use.hasTouch,photo=page.locator('.image-surface img');
 const tap=()=>touch?photo.tap({position:{x:40,y:40}}):photo.click({position:{x:40,y:40}});
 await expect(viewer).toHaveAttribute('data-chrome','shown');expect(await blackness(page)).toBe(0);
 await tap();await expect(viewer).toHaveAttribute('data-chrome','hidden');await expect.poll(()=>blackness(page)).toBe(1);
 await expect(page.locator('.viewer-topbar')).toHaveCSS('opacity','0');await expect(page.locator('.viewer-bottom')).toHaveCSS('pointer-events','none');
 // The photo grows to fill the black screen, using transform only.
 await expect.poll(()=>page.locator('.stage-lift').evaluate(node=>new DOMMatrix(getComputedStyle(node).transform).a)).toBeGreaterThanOrEqual(1);
 await tap();await expect(viewer).toHaveAttribute('data-chrome','shown');await expect.poll(()=>blackness(page)).toBe(0);
 // Hidden controls stay in the accessibility tree; Tab brings them back.
 await tap();await expect(viewer).toHaveAttribute('data-chrome','hidden');
 await expect(page.getByRole('button',{name:'Close preview'})).toHaveCount(1);
 // Safari's Tab skips buttons by default, so focus a control directly there.
 if(info.project.name.includes('webkit'))await page.getByRole('button',{name:'Show file information'}).focus();else{await viewer.focus();await page.keyboard.press('Tab');}
 await expect(viewer).toHaveAttribute('data-chrome','shown');
 await expect.poll(()=>page.evaluate(()=>!!document.activeElement?.closest('.viewer-chrome'))).toBe(true);
 // Space on the viewer toggles the black screen too.
 await viewer.focus();await page.keyboard.press(' ');await expect(viewer).toHaveAttribute('data-chrome','hidden');await page.keyboard.press(' ');await expect(viewer).toHaveAttribute('data-chrome','shown');
});

test('Details shows who can see it, with In albums, only to the owner',async({page,app})=>{
 const {audienceRequests}=await photos(page,app);
 expect(audienceRequests).toHaveLength(0);
 await page.getByRole('button',{name:'Show file information'}).click();
 const details=page.getByRole('dialog',{name:/at|,/}).filter({has:page.locator('.viewer-details')}),who=details.getByRole('region',{name:'Who can see it'});
 await expect(who).toBeVisible();await expect(who).toContainText('Jamie Rivers');await expect(who).toContainText('Through the album Sunday at Gran’s · Can add');
 await expect(who).toContainText('Anyone with a link');
 const albums=who.getByRole('group',{name:'In albums'});await expect(albums).toContainText('Sunday at Gran’s');await expect(albums).toContainText('Also in an album someone else owns.');
 await expect(details).toContainText('openBacky storage / Phones / Camera');
 expect(audienceRequests).toHaveLength(1);expect(audienceRequests[0]).toContain('/api/entries/00000000-0000-4000-8000-000000000002/audience');
 // Link ids and token material never reach the page.
 await expect(details).not.toContainText('l1');
});

test('Details leaves out who can see it for someone who is not the owner',async({page,app})=>{
 const {audienceRequests}=await photos(page,app,{audienceStatus:403});
 await page.getByRole('button',{name:'Show file information'}).click();
 const details=page.locator('.details-sheet');await expect(details.locator('.viewer-details')).toBeVisible();
 await expect.poll(()=>audienceRequests.length).toBe(1);
 await expect(details.getByRole('region',{name:'Who can see it'})).toHaveCount(0);await expect(details).not.toContainText('Only the owner');
 await expect(details.getByText('Saved in')).toBeVisible();
});

test('favourite from the viewer turns the star apricot with a dark outline and a short note',async({page,app})=>{
 const {viewer}=await photos(page,app);const add=viewer.getByRole('button',{name:'Add to favourites'});
 await add.click();const remove=viewer.getByRole('button',{name:'Remove from favourites'});await expect(remove).toHaveAttribute('aria-pressed','true');
 const note=page.locator('.viewer-note');await expect(note).toHaveText('Added to favourites');await expect(note).toHaveAttribute('role','status');
 // Apricot fill (1.6:1 on white) with the on-signal outline that keeps the star at 3:1 or better.
 const star=remove.locator('svg');await expect(star).toHaveCSS('fill','rgb(255, 177, 100)');await expect(star).toHaveCSS('color','rgb(42, 21, 0)');
 await expect(page.getByRole('group',{name:'Photo actions'})).not.toContainText('Added');
 await expect(note).toBeHidden({timeout:4000});
 await remove.click();await expect(viewer.getByRole('button',{name:'Add to favourites'})).toHaveAttribute('aria-pressed','false');await expect(note).toHaveText('Removed from favourites');
});

test('swipes and arrow keys move between items, with buttons on wider screens',async({page,app},info)=>{
 test.skip(info.project.name==='mobile-webkit','Mouse swipe; touch swipes share the same pointer router.');
 const {viewer,title}=await photos(page,app,{width:1440,height:900});
 await viewer.focus();await page.keyboard.press('ArrowRight');await expect(title).toHaveText('Harbour 3.png');
 await page.keyboard.press('ArrowLeft');await expect(title).toHaveText('Harbour 2.png');
 await page.getByRole('button',{name:'Next item'}).click();await expect(title).toHaveText('Harbour 3.png');
 await page.getByRole('button',{name:'Previous item'}).click();await expect(title).toHaveText('Harbour 2.png');
 // A quick flick carries velocity; a short slow drag springs back.
 await page.mouse.move(820,450);await page.mouse.down();await page.mouse.move(700,452,{steps:3});await page.mouse.up();await expect(title).toHaveText('Harbour 3.png');
 await page.mouse.move(620,450);await page.mouse.down();for(let x=600;x<=680;x+=10){await page.mouse.move(x,450);await page.waitForTimeout(40);}await page.waitForTimeout(150);await page.mouse.up();await expect(title).toHaveText('Harbour 3.png');
 await page.mouse.move(620,450);await page.mouse.down();await page.mouse.move(900,452,{steps:4});await page.mouse.up();await expect(title).toHaveText('Harbour 2.png');
 await expect(viewer).toHaveAttribute('data-chrome','shown');
});

test('there is no thumbnail strip in the viewer',async({page,app})=>{
 const {viewer}=await photos(page,app,{width:1440,height:900});
 await expect(page.getByRole('navigation',{name:'Album photos'})).toHaveCount(0);
 // The only picture in the viewer is the photo itself.
 await expect(viewer.locator('.thumbnail')).toHaveCount(1);await expect(viewer.locator('img')).toHaveCount(1);
});

test('sheets take focus, keep Tab inside and give it back to their button',async({page,app},info)=>{
 const {viewer}=await photos(page,app);const more=page.getByRole('button',{name:'More actions',exact:true});
 await more.click();const sheet=page.getByRole('dialog',{name:'More'});await expect(sheet).toBeVisible();
 await expect.poll(()=>sheet.evaluate(node=>node.contains(document.activeElement))).toBe(true);
 // Safari's Tab skips buttons by default; the trap itself is the same code there.
 if(!info.project.name.includes('webkit'))for(let step=0;step<14;step++){await page.keyboard.press('Tab');expect(await sheet.evaluate(node=>node.contains(document.activeElement))).toBe(true);}
 await expect(page.locator('.viewer-topbar')).toHaveAttribute('inert','');
 await page.keyboard.press('Escape');await expect(sheet).toBeHidden();await expect(more).toBeFocused();await expect(viewer).toBeVisible();
 // Every More action is a labelled button.
 await more.click();for(const name of ['Start slideshow','Rename file','Show original','Download options','Thumbnail','Tags','Details'])await expect(sheet.getByRole('button',{name})).toBeVisible();
 await sheet.getByRole('button',{name:'Details',exact:true}).click();await expect(viewer).toHaveClass(/details-open/);await expect(sheet).toBeHidden();
 await page.keyboard.press('Escape');await expect(viewer).not.toHaveClass(/sheet-open/);await expect(viewer).toBeVisible();
});

test('the top bar Original toggle loads the original and stays in step with More',async({page,app})=>{
 const {viewer}=await photos(page,app);let release=()=>{};const held=new Promise<void>(resolve=>release=resolve);
 await page.route('**/api/entries/*/download*',async route=>{await held;return route.fulfill({contentType:'image/png',body:await art('#203030')});});
 // A 1600px PNG is larger than the 1440px preview, so the toggle shows beside Details.
 const original=page.locator('.viewer-topbar').getByRole('button',{name:'Original',exact:true}),details=page.getByRole('button',{name:'Show file information'});
 await expect(original).toHaveAttribute('aria-pressed','false');
 const pill=(await original.boundingBox())!,detailsBox=(await details.boundingBox())!;expect(pill.height).toBeGreaterThanOrEqual(40);expect(await original.evaluate((node=>{const r=node.getBoundingClientRect(),x=r.x+r.width/2,y=r.y+r.height/2,owns=(dy:number)=>{const t=document.elementFromPoint(x,y+dy);return !!t&&(t===node||node.contains(t));};return owns(-21.5)&&owns(21.5);}))).toBe(true);expect(pill.x+pill.width).toBeLessThanOrEqual(detailsBox.x);
 await original.click();await expect(original).toHaveAttribute('aria-busy','true');await expect(original.locator('.original-ring')).toBeVisible();
 release();
 await expect(original).toHaveAttribute('aria-pressed','true');await expect(page.getByRole('group',{name:'Original photo'})).toBeVisible();
 // Pressed, the label stays "Original" and a check replaces the icon, so the pill keeps its width.
 await expect(original.locator('.original-check')).toBeVisible();expect(Math.abs((await original.boundingBox())!.width-pill.width)).toBeLessThanOrEqual(1);
 // Under the pointer the pressed pill keeps its accent, so the label stays readable.
 const background=()=>original.evaluate(node=>getComputedStyle(node).backgroundColor);
 await page.mouse.move(195,420);await page.waitForTimeout(250);const pressed=await background();
 await original.hover();await page.waitForTimeout(250);expect(await background()).toBe(pressed);
 // Details reports the decoded original: the fixture is 1600 × 1200.
 await details.click();await expect(page.locator('#viewer-details-sheet')).toContainText('Loaded at 1600 × 1200');await page.keyboard.press('Escape');await expect(page.locator('#viewer-details-sheet')).toBeHidden();
 // Loading never disables it, so keyboard focus stays on the toggle.
 await original.focus();await page.keyboard.press('Enter');await expect(original).toHaveAttribute('aria-pressed','false');await expect(original).toBeFocused();await page.keyboard.press('Enter');await expect(original).toHaveAttribute('aria-pressed','true');await expect(original).toBeFocused();
 // The pill never pushes Details off a phone screen.
 expect(await page.evaluate(()=>document.querySelector('.viewer-topbar')!.getBoundingClientRect().right<=innerWidth&&document.querySelector('.media-viewer')!.scrollWidth<=innerWidth)).toBe(true);
 await expect(details).toBeInViewport();
 await page.getByRole('button',{name:'More actions',exact:true}).click();const sheet=page.getByRole('dialog',{name:'More'});
 await expect(sheet.getByRole('button',{name:'Show preview'})).not.toHaveAttribute('aria-pressed');
 await sheet.getByRole('button',{name:'Show preview'}).click();await expect(sheet).toBeHidden();
 await expect(original).toHaveAttribute('aria-pressed','false');await expect(page.getByRole('group',{name:'Photo preview'})).toBeVisible();await expect(viewer).toBeVisible();
});

test('a drag down scrubs the close and a short one springs back',async({page,app},info)=>{
 test.skip(info.project.name==='mobile-webkit','Mouse drag; touch drags share the same pointer router.');
 const {viewer}=await photos(page,app);
 await page.mouse.move(195,420);await page.mouse.down();for(let y=430;y<=470;y+=10){await page.mouse.move(195,y);await page.waitForTimeout(40);}
 await expect(viewer).toHaveClass(/dismissing/);await page.waitForTimeout(150);await page.mouse.up();
 await expect(viewer).not.toHaveClass(/dismissing/);await expect(viewer).toBeVisible();
 await page.mouse.move(195,420);await page.mouse.down();await page.mouse.move(195,760,{steps:5});await page.mouse.up();
 await expect(viewer).toHaveCount(0);await expect(page.getByRole('button',{name:'Preview Harbour 2.png',exact:true})).toBeVisible();
});

test('reduced motion opens, hides and shows sheets without movement',async({page,app},info)=>{
 test.skip(info.project.name!=='reduced-motion','Runs in the reduced-motion project.');
 const {viewer}=await photos(page,app);
 await expect(page.locator('body > [aria-hidden="true"]:is(img,canvas)')).toHaveCount(0);
 await page.locator('.image-surface img').click({position:{x:40,y:40}});await expect(viewer).toHaveAttribute('data-chrome','hidden');
 expect(await page.locator('.stage-lift').evaluate(node=>node.getAnimations().length)).toBe(0);
 await page.locator('.image-surface img').click({position:{x:40,y:40}});await expect(viewer).toHaveAttribute('data-chrome','shown');
 await page.getByRole('button',{name:'More actions',exact:true}).click();const sheet=page.locator('.more-sheet');await expect(sheet).toBeVisible();
 // The sheet appears in place: no slide, at most a short fade.
 expect(await sheet.evaluate(node=>getComputedStyle(node).transform)).toMatch(/^(none|matrix\(1, 0, 0, 1, 0, 0\))$/);
 await page.keyboard.press('Escape');await expect(sheet).toBeHidden();
 await viewer.getByRole('button',{name:'Add to favourites'}).click();await expect(page.locator('.viewer-note')).toHaveText('Added to favourites');
 expect(await viewer.locator('.viewer-favourite .star').evaluate(node=>getComputedStyle(node).transform)).toMatch(/^(none|matrix\(1, 0, 0, 1, 0, 0\))$/);
 await page.getByRole('button',{name:'Close preview'}).click();await expect(viewer).toHaveCount(0);await expect(page.locator('body > [aria-hidden="true"]:is(img,canvas)')).toHaveCount(0);
});

test('the video Playback sheet offers Auto, each rendition and the original, remembered on the device',async({page,app},info)=>{
 test.skip(info.project.name!=='chromium','Adaptive playback through hls.js runs in Chromium.');
 await page.setViewportSize({width:390,height:844});
 await page.request.post(app+'/api/auth/setup',{headers:{'X-Openbacky':'1'},data:{email:'harbour@example.test',password:'harbour-fixture-password',setupToken:'viewer-harbour-long-enough-key'}});
 const now=Date.now(),entry={id:'sample-video',name:'Harbour.mp4',kind:'file',mime:'video/mp4',preview_kind:'video',size:3800000,created:now,modified:now,parent:null,media_width:1280,media_height:720,duration_ms:6000};
 const directory=mkdtempSync(join(tmpdir(),'openbacky-harbour-hls-')),files=new Map<string,Buffer>();
 try{
  execFileSync('ffmpeg',['-hide_banner','-loglevel','error','-f','lavfi','-i','color=c=0x54776b:s=320x180:d=6','-c:v','libx264','-pix_fmt','yuv420p','-g','30','-f','hls','-hls_time','2','-hls_playlist_type','vod','-hls_segment_filename',join(directory,'seg%d.ts'),join(directory,'v.m3u8')]);
  execFileSync('ffmpeg',['-hide_banner','-loglevel','error','-f','lavfi','-i','color=c=0x375757:s=320x180:d=6','-c:v','libx264','-pix_fmt','yuv420p','-movflags','+faststart','-y',join(directory,'original.mp4')]);
  for(const name of readdirSync(directory))files.set(name,readFileSync(join(directory,name)));
 }finally{rmSync(directory,{recursive:true,force:true});}
 const variant=files.get('v.m3u8')!.toString().replace(/^(seg\d+\.ts)$/gm,'stream?asset=$1');
 const master='#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=800000,RESOLUTION=1280x720\nstream?asset=v0.m3u8\n#EXT-X-STREAM-INF:BANDWIDTH=1600000,RESOLUTION=1920x1080\nstream?asset=v1.m3u8\n';
 const playback:string[]=[],assets:string[]=[];
 for(const path of ['entries','library-feed'])await page.route('**/api/'+path+'?*',route=>route.fulfill({json:{entries:[entry],nextCursor:null,breadcrumbs:[],limit:100}}));
 await page.route('**/api/entries/sample-video/thumbnail*',async route=>route.fulfill({contentType:'image/png',body:await art('#9cc9d6')}));
 await page.route('**/api/entries/sample-video/media*',route=>route.fulfill({json:{status:'ready',width:1280,height:720}}));
 await page.route('**/api/entries/sample-video/playback*',route=>{const url=route.request().url();playback.push(url);return route.fulfill({json:url.includes('adaptive=1')?{url:'/api/entries/sample-video/stream?asset=master.m3u8',type:'hls',status:'ready',qualities:[720,1080]}:{url:'/api/entries/sample-video/stream',type:'original'}});});
 await page.route('**/api/entries/sample-video/stream*',route=>{
  const asset=new URL(route.request().url()).searchParams.get('asset');if(asset)assets.push(asset);
  if(asset==='master.m3u8')return route.fulfill({contentType:'application/vnd.apple.mpegurl',body:master});
  if(asset==='v0.m3u8'||asset==='v1.m3u8')return route.fulfill({contentType:'application/vnd.apple.mpegurl',body:variant});
  if(asset)return route.fulfill({contentType:'video/mp2t',body:files.get(asset)!});
  const bytes=files.get('original.mp4')!,range=/bytes=(\d+)-(\d*)/.exec(route.request().headers().range||'');
  if(range){const start=Number(range[1]),end=Math.min(bytes.length-1,range[2]?Number(range[2]):bytes.length-1);return route.fulfill({status:206,headers:{'Content-Type':'video/mp4','Accept-Ranges':'bytes','Content-Range':`bytes ${start}-${end}/${bytes.length}`},body:bytes.subarray(start,end+1)});}
  return route.fulfill({headers:{'Content-Type':'video/mp4','Accept-Ranges':'bytes'},body:bytes});
 });
 await page.goto(app+'/library');await page.getByRole('button',{name:'Preview Harbour.mp4',exact:true}).click();
 const shell=page.locator('.custom-video'),trigger=shell.getByRole('button',{name:'Playback settings'});
 await expect(trigger).toHaveText('Auto');await expect(shell.getByRole('slider',{name:'Seek video'})).toBeEnabled();
 await trigger.click();const sheet=page.getByRole('dialog',{name:'Playback'}),options=sheet.getByRole('group',{name:'Playback quality'});
 await expect(options.getByRole('button')).toHaveText([/^Auto/,/^1080p/,/^720p/,/^Original file/]);await expect(options.getByRole('button',{name:/^Auto/})).toHaveAttribute('aria-pressed','true');
 await expect(sheet).toContainText('Remembered on this device.');await expect(sheet.getByRole('slider',{name:'Volume'})).toBeVisible();
 await options.getByRole('button',{name:/^720p/}).click();await expect(sheet).toBeHidden();await expect(trigger).toHaveText('720p');
 await expect.poll(()=>assets.includes('v0.m3u8')).toBe(true);
 await expect.poll(()=>page.evaluate(()=>JSON.parse(localStorage.getItem('openbacky.video-player')||'{}').quality)).toBe('720');
 await trigger.click();await options.getByRole('button',{name:/^Original file/}).click();await expect(trigger).toHaveText('Original');
 await expect.poll(()=>playback.some(url=>!url.includes('adaptive=1'))).toBe(true);
 await expect.poll(()=>shell.locator('video').evaluate(node=>(node as HTMLVideoElement).currentSrc)).toMatch(/\/stream$/);
 await expect.poll(()=>page.evaluate(()=>JSON.parse(localStorage.getItem('openbacky.video-player')||'{}').quality)).toBe('original');
 // Remembered on this device: the next viewer starts with the original.
 playback.length=0;await page.reload();await page.getByRole('button',{name:'Preview Harbour.mp4',exact:true}).click();
 await expect(trigger).toHaveText('Original');expect(playback.length).toBeGreaterThan(0);expect(playback[0]).not.toContain('adaptive=1');
 await trigger.click();await options.getByRole('button',{name:/^Auto/}).click();await expect(trigger).toHaveText('Auto');await expect.poll(()=>playback.at(-1)).toContain('adaptive=1');
});
