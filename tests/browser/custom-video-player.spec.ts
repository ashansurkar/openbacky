import {test as base,expect,type Page} from '@playwright/test';
import {spawn,execFileSync,type ChildProcess} from 'node:child_process';
import {mkdtempSync,rmSync,mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';

const evidence=process.env.PLAYER_EVIDENCE||'factory/evidence/video-progress-1018a',before=process.env.PLAYER_BEFORE==='1';
const test=base.extend<{app:string}>({app:async({},use)=>{
 const directory=mkdtempSync(join(tmpdir(),'openbacky-custom-player-'));let child:ChildProcess|undefined;
 try{
  child=spawn('bun',['server/index.ts'],{env:{...process.env,DATA_DIR:directory,HOST:'127.0.0.1',PORT:'0',PUBLIC_ORIGIN:'',SETUP_TOKEN:'custom-player-fixture-long-enough-key'},stdio:['ignore','pipe','pipe']});
  const url=await new Promise<string>((resolve,reject)=>{let logs='';const timer=setTimeout(()=>reject(Error(logs)),10000);child!.stderr!.on('data',d=>logs+=d);child!.stdout!.on('data',d=>{const match=/listening on 127.0.0.1:(\d+)/.exec(String(d));if(match){clearTimeout(timer);resolve('http://127.0.0.1:'+match[1]);}});child!.once('error',reject);child!.once('exit',()=>{clearTimeout(timer);reject(Error(logs));});});
  await use(url);
 }finally{if(child&&child.exitCode===null&&child.signalCode===null)await new Promise<void>(resolve=>{child!.once('exit',resolve);child!.kill('SIGTERM');});rmSync(directory,{recursive:true,force:true});}
}});
test.use({serviceWorkers:'block'});

async function fixture(page:Page,app:string,{adaptive=false,portrait=false,blocked=false,slowOriginal=false,length=12}={}){
 await page.request.post(app+'/api/auth/setup',{headers:{'X-Openbacky':'1'},data:{email:'player@example.test',password:'player-fixture-password',setupToken:'custom-player-fixture-long-enough-key'}});
 const now=Date.now(),entry={id:'sample-video',name:'Archive sample.mp4',kind:'file',mime:'video/mp4',preview_kind:'video',size:12000,created:now,modified:now,parent:null,connector_id:null,media_width:portrait?720:1280,media_height:portrait?1280:720,duration_ms:length*1000};
 const photo=readFileSync('marketing-site/assets/family-beach.jpg');
 for(const path of ['entries','library-feed'])await page.route('**/api/'+path+'?*',route=>route.fulfill({json:{entries:[entry],nextCursor:null,breadcrumbs:[],limit:100}}));
 await page.route('**/api/entries/sample-video/thumbnail*',route=>route.fulfill({contentType:'image/jpeg',body:photo}));
 await page.route('**/api/entries/sample-video/media*',route=>route.fulfill({json:{status:'ready',...entry}}));
 const playback:string[]=[];
 await page.route('**/api/entries/sample-video/playback*',async route=>{
  const url=route.request().url(),poll=url.includes('adaptive=1');playback.push(url);
  if(slowOriginal&&!poll)await new Promise(done=>setTimeout(done,6500));
  await route.fulfill({json:{url:'/api/entries/sample-video/stream'+(adaptive&&poll?'?asset=master.m3u8':''),type:adaptive&&poll?'hls':'original',qualities:adaptive?[720,1080]:[],status:slowOriginal&&poll?'pending':'ready'}});
 });
 if(blocked)await page.route('**/api/entries/sample-video/stream*',route=>route.fulfill({status:404}));
 else{
  // Deterministic codec fixture verifies behavior only; layout captures use the photo poster.
  const directory=mkdtempSync(join(tmpdir(),'openbacky-player-codec-'));
  try{
   const file=join(directory,'sample.mp4');execFileSync('ffmpeg',['-hide_banner','-loglevel','error','-f','lavfi','-i',`color=c=black:s=320x180:d=${length}`,'-f','lavfi','-i',`sine=frequency=220:duration=${length}`,'-c:v','libx264','-pix_fmt','yuv420p','-c:a','aac','-movflags','+faststart','-y',file]);const bytes=readFileSync(file);
   await page.route('**/api/entries/sample-video/stream*',route=>{
    if(route.request().url().includes('.m3u8'))return route.fulfill({status:404});
    const range=/bytes=(\d+)-(\d*)/.exec(route.request().headers().range||'');
    if(range){const start=Number(range[1]),end=Math.min(bytes.length-1,range[2]?Number(range[2]):bytes.length-1);return route.fulfill({status:206,headers:{'Content-Type':'video/mp4','Accept-Ranges':'bytes','Content-Range':`bytes ${start}-${end}/${bytes.length}`},body:bytes.subarray(start,end+1)});}
    return route.fulfill({headers:{'Content-Type':'video/mp4','Accept-Ranges':'bytes'},body:bytes});
   });
  }finally{rmSync(directory,{recursive:true,force:true});}
 }
 await page.goto(app+'/library');await page.getByRole('button',{name:'Preview Archive sample.mp4',exact:true}).click();
 return{playback,entry};
}

test('short clips advance smoothly and stay synchronized through seeking and pause',async({page,app},info)=>{
 await fixture(page,app,{length:4});const shell=page.locator('.custom-video'),video=shell.locator('video'),seek=shell.getByRole('slider',{name:'Seek video'});
 await expect(seek).toBeEnabled();await shell.getByRole('button',{name:'Play video',exact:true}).click();await shell.getByRole('button',{name:'Playback settings'}).click();
 await expect.poll(()=>video.evaluate(node=>(node as HTMLVideoElement).currentTime)).toBeGreaterThan(.1);
 const timing=await page.evaluate(async()=>{
  const media=document.querySelector<HTMLVideoElement>('.custom-video video')!,range=document.querySelector<HTMLInputElement>('.custom-video input.seek')!,samples:{time:number;value:number;actual:number}[]=[];
  await new Promise<void>(resolve=>{const start=performance.now();function sample(){samples.push({time:performance.now()-start,value:Number(range.value),actual:media.currentTime});if(performance.now()-start<1200)requestAnimationFrame(sample);else resolve();}requestAnimationFrame(sample);});
  const changes=samples.slice(1).filter((sample,index)=>sample.value>samples[index].value+.0001);
  return{samples:samples.length,updates:changes.length,maxJump:Math.max(...samples.slice(1).map((sample,index)=>sample.value-samples[index].value)),maxLag:Math.max(...samples.map(sample=>Math.abs(sample.actual-sample.value)))};
 });
 const directory=evidence+'/'+(process.env.PROGRESS_EVIDENCE_PHASE||'after');mkdirSync(directory,{recursive:true});writeFileSync(join(directory,'timing-'+info.project.name+'.json'),JSON.stringify(timing,null,2));
 expect(timing.updates).toBeGreaterThan(18);expect(timing.maxJump).toBeLessThan(.12);expect(timing.maxLag).toBeLessThan(.12);
 await page.keyboard.press('Escape');await expect(shell.getByRole('button',{name:'Playback settings'})).toBeFocused();await shell.getByRole('button',{name:'Pause video',exact:true}).click();
 await expect.poll(()=>video.evaluate(node=>(node as HTMLVideoElement).paused)).toBe(true);
 // The pause event updates the slider and button after the media's paused flag changes.
 await expect(shell.getByRole('button',{name:'Play video',exact:true})).toBeVisible();
 const paused=Number(await seek.inputValue());await page.waitForTimeout(250);expect(Number(await seek.inputValue())).toBeCloseTo(paused,2);
 await seek.fill('2.35');await expect.poll(()=>video.evaluate(node=>(node as HTMLVideoElement).currentTime)).toBeCloseTo(2.35,2);await expect(seek).toHaveValue('2.35');
 await seek.press('ArrowLeft');await expect.poll(()=>video.evaluate(node=>(node as HTMLVideoElement).currentTime)).toBeCloseTo(0,2);
});

test('player layout keeps the poster and all controls usable at desktop and phone sizes',async({page,app},info)=>{
 await fixture(page,app);await expect(page.locator('.video-poster img')).toBeVisible();
 const directory=evidence+'/'+(before?'before':'after');mkdirSync(directory,{recursive:true});
 for(const [name,width,height] of [['desktop',1280,900],['mobile',390,844],['landscape',844,390],['narrow',320,568]] as const){
  await page.setViewportSize({width,height});await page.locator('.media-viewer').focus();
  await page.screenshot({path:join(directory,name+'-'+info.project.name+'.png'),scale:'css'});
  if(before)continue;
  const shell=page.getByRole('region',{name:'Video player: Archive sample.mp4'}),box=(await shell.boundingBox())!;
  expect(box.x).toBeGreaterThanOrEqual(0);expect(box.x+box.width).toBeLessThanOrEqual(width+1);expect(box.y+box.height).toBeLessThanOrEqual(height+1);
  for(const label of ['Play video','Mute','Enter fullscreen'])await expect(shell.getByRole('button',{name:label,exact:true})).toBeVisible();
  // No 10-second buttons on the bar (user decision 2026-11-27): double tap, J and L, and the seek slider skip instead.
  for(const label of ['Back 10 seconds','Forward 10 seconds'])await expect(shell.getByRole('button',{name:label,exact:true})).toHaveCount(0);
  const fullscreen=(await shell.getByRole('button',{name:'Enter fullscreen',exact:true}).boundingBox())!;expect(fullscreen.width).toBeGreaterThanOrEqual(44);
  if(await page.evaluate(()=>matchMedia('(pointer:coarse)').matches))expect(fullscreen.width).toBeGreaterThanOrEqual(48);
  await expect(shell.getByRole('slider',{name:'Seek video'})).toBeVisible();
  // The controls are a dark glass bar floating over the picture (which takes the whole viewer), just above the action bar.
  const video=(await shell.locator('video').boundingBox())!,controls=(await shell.getByRole('group',{name:'Video controls'}).boundingBox())!;
  expect(controls.y).toBeGreaterThanOrEqual(video.y);expect(controls.y+controls.height).toBeLessThanOrEqual(video.y+video.height+1);expect(video.height).toBeGreaterThanOrEqual(height-1);
  const glass=await shell.getByRole('group',{name:'Video controls'}).evaluate(node=>{
   const style=getComputedStyle(node,'::before'),[r,g,b,a=1]=style.backgroundColor.match(/[\d.]+/g)!.map(Number);
   return{r,g,b,a,height:parseFloat(style.height),color:getComputedStyle(node).color};
  });
  expect(glass.a).toBeGreaterThan(.5);expect(glass.a).toBeLessThan(1);expect(Math.max(glass.r,glass.g,glass.b)).toBeLessThan(60);expect(glass.color).toBe('rgb(255, 255, 255)');
  expect(glass.height).toBeLessThanOrEqual(36);expect(controls.height).toBeLessThanOrEqual(48);
  const seek=(await shell.getByRole('slider',{name:'Seek video'}).boundingBox())!;
  expect(seek.width).toBeGreaterThanOrEqual(60);expect(seek.height).toBeGreaterThanOrEqual(44);
  for(const button of await shell.getByRole('button').all()){
   const box=(await button.boundingBox())!;
   expect(box.width).toBeGreaterThanOrEqual(44);expect(box.height).toBeGreaterThanOrEqual(44);
   expect(box.x).toBeGreaterThanOrEqual(0);expect(box.x+box.width).toBeLessThanOrEqual(width);
   expect(Math.abs(box.y+box.height/2-seek.y-seek.height/2)).toBeLessThan(1);
  }
  const actions=(await page.getByRole('group',{name:'Video actions'}).boundingBox())!;expect(actions.y).toBeGreaterThanOrEqual(controls.y+controls.height-1);expect(actions.y+actions.height).toBeLessThanOrEqual(height);
  await page.getByRole('button',{name:'More actions',exact:true}).click();await page.screenshot({path:join(directory,name+'-actions-'+info.project.name+'.png')});
  // The sheet springs up from the bottom edge, so measure once it settles.
  const panel=page.getByRole('dialog',{name:'More'}).locator('.viewer-sheet-panel');await expect.poll(async()=>{const more=(await panel.boundingBox())!;return more.x>=0&&more.y+more.height<=height+1;}).toBe(true);
  await page.keyboard.press('Escape');await expect(page.getByRole('dialog',{name:'More'})).toBeHidden();
 }
});

test('custom controls play, pause, seek, mute, adjust volume and retain keyboard focus',async({page,app})=>{
 test.skip(before);await fixture(page,app);const video=page.locator('.custom-video video'),shell=page.locator('.custom-video');
 await expect.poll(()=>video.evaluate(n=>(n as HTMLVideoElement).readyState)).toBeGreaterThanOrEqual(2);
 await shell.getByRole('button',{name:'Play video',exact:true}).click();await expect.poll(()=>video.evaluate(n=>(n as HTMLVideoElement).currentTime)).toBeGreaterThan(.2);
 await shell.getByRole('button',{name:'Pause video',exact:true}).click();await expect.poll(()=>video.evaluate(n=>(n as HTMLVideoElement).paused)).toBe(true);
 const seek=shell.getByRole('slider',{name:'Seek video'});await seek.fill('5');await expect.poll(()=>video.evaluate(n=>(n as HTMLVideoElement).currentTime)).toBeGreaterThanOrEqual(4.8);
 await seek.press('ArrowRight');await expect(seek).toBeFocused();await expect(page.getByRole('dialog',{name:'Archive sample.mp4'})).toBeVisible();
 // The seek slider is the non-gesture way to skip: Page Down and Page Up move 10 seconds, J and L too.
 await seek.press('PageDown');await expect.poll(()=>video.evaluate(n=>(n as HTMLVideoElement).currentTime)).toBeLessThan(.2);await expect(seek).toBeFocused();
 await seek.press('PageUp');await expect.poll(()=>video.evaluate(n=>(n as HTMLVideoElement).currentTime)).toBeGreaterThan(9.8);
 await shell.press('j');await expect.poll(()=>video.evaluate(n=>(n as HTMLVideoElement).currentTime)).toBeLessThan(.2);
 await shell.press('l');await expect.poll(()=>video.evaluate(n=>(n as HTMLVideoElement).currentTime)).toBeGreaterThan(9.8);
 await shell.getByRole('button',{name:'Mute',exact:true}).click();await expect.poll(()=>video.evaluate(n=>(n as HTMLVideoElement).muted)).toBe(true);
 await shell.getByRole('button',{name:'Unmute',exact:true}).click();await expect.poll(()=>video.evaluate(n=>(n as HTMLVideoElement).muted)).toBe(false);
 const volume=shell.getByRole('slider',{name:'Volume'});if(await volume.isVisible()){await volume.fill('0.4');await expect.poll(()=>video.evaluate(n=>(n as HTMLVideoElement).volume)).toBeCloseTo(.4);}
 await shell.press('m');await expect(shell).toBeFocused();await expect.poll(()=>video.evaluate(n=>(n as HTMLVideoElement).muted)).toBe(true);
 await shell.press(' ');await expect.poll(()=>video.evaluate(n=>(n as HTMLVideoElement).paused)).toBe(false);
 await shell.press(' ');await expect.poll(()=>video.evaluate(n=>(n as HTMLVideoElement).paused)).toBe(true);
 await shell.getByRole('button',{name:'Play video',exact:true}).press('k');await expect.poll(()=>video.evaluate(n=>(n as HTMLVideoElement).paused)).toBe(false);
 await shell.getByRole('button',{name:'Pause video',exact:true}).click();
});

test('fullscreen keeps the control panel and Escape leaves the preview open',async({page,app},info)=>{
 test.skip(before||info.project.name!=='chromium','Standard fullscreen is checked in Chromium; native fullscreen remains a physical-device gate.');
 await fixture(page,app);const shell=page.locator('.custom-video');
 await shell.getByRole('button',{name:'Enter fullscreen',exact:true}).click();await expect(shell).toHaveClass(/is-fullscreen/);
 await expect.poll(()=>page.evaluate(()=>document.fullscreenElement?.classList.contains('media-viewer'))).toBe(true);
 await expect(page.getByRole('group',{name:'Video actions'})).toBeHidden();await expect(page.getByRole('button',{name:'Show file information'})).toBeHidden();
 await expect(shell.getByRole('group',{name:'Video controls'})).toBeVisible();
 await shell.getByRole('slider',{name:'Seek video'}).press('Escape');await expect(shell).not.toHaveClass(/is-fullscreen/);await expect(page.getByRole('dialog',{name:'Archive sample.mp4'})).toBeVisible();
});

test('video file actions live on the action bar and in the More sheet',async({page,app})=>{
 await page.setViewportSize({width:390,height:844});await fixture(page,app);const shell=page.locator('.custom-video'),more=page.getByRole('button',{name:'More actions',exact:true});
 await expect(page.getByRole('group',{name:'Video actions'})).toBeVisible();await expect(page.getByRole('dialog',{name:'More'})).toBeHidden();
 await shell.getByRole('button',{name:'Play video',exact:true}).click();await page.getByRole('button',{name:'Download options'}).click();await page.mouse.move(2,2);
 await page.waitForTimeout(3100);await expect(shell.getByRole('group',{name:'Video controls'})).toBeVisible();
 await expect(page.getByRole('group',{name:'Download quality'}).getByRole('link',{name:'Original',exact:true})).toHaveAttribute('href',/sample-video\/download/);
 await page.keyboard.press('Escape');await expect(page.getByRole('group',{name:'Download quality'})).toHaveCount(0);
 await more.click();const sheet=page.getByRole('dialog',{name:'More'});await expect(sheet).toBeVisible();await expect(sheet.getByRole('button',{name:'Start slideshow'})).toBeVisible();await expect(sheet.getByRole('button',{name:'Rename file'})).toBeVisible();
 await page.keyboard.press('Escape');await expect(sheet).toBeHidden();await expect(more).toBeFocused();
 await page.getByRole('button',{name:'Show file information'}).click();await expect(page.locator('.media-viewer')).toHaveClass(/details-open/);await expect(page.getByRole('dialog',{name:/Thursday|Monday|Tuesday|Wednesday|Friday|Saturday|Sunday/})).toBeVisible();
 await expect(page.getByRole('dialog',{name:'Archive sample.mp4'})).toBeVisible();
});

test('leaving fullscreen brings the bars back and their dialogs open over the viewer',async({page,app},info)=>{
 test.skip(info.project.name!=='chromium');await fixture(page,app);const shell=page.locator('.custom-video');
 await shell.getByRole('button',{name:'Enter fullscreen',exact:true}).click();await expect.poll(()=>page.evaluate(()=>!!document.fullscreenElement)).toBe(true);
 await expect(page.getByRole('group',{name:'Video actions'})).toBeHidden();
 await shell.getByRole('button',{name:'Exit fullscreen',exact:true}).click();await expect.poll(()=>page.evaluate(()=>document.fullscreenElement===null)).toBe(true);
 // The glass bar is back above the action bar, also once Android returns the navigation inset as padding only.
 const clear=()=>page.evaluate(()=>{const glass=document.querySelector('.video-controls')!.getBoundingClientRect(),bar=document.querySelector('.viewer-bottom')!.getBoundingClientRect();return glass.bottom<=bar.top+1;});
 await expect.poll(clear).toBe(true);
 await page.evaluate(()=>document.documentElement.style.setProperty('--safe-area-inset-bottom','48px'));await expect.poll(clear).toBe(true);
 await page.evaluate(()=>document.documentElement.style.removeProperty('--safe-area-inset-bottom'));
 await page.getByRole('button',{name:'Move Archive sample.mp4 to Trash',exact:true}).click();
 const confirmation=page.getByRole('dialog',{name:'Confirm deletion',exact:true});await expect(confirmation).toBeVisible();
 await confirmation.getByRole('button',{name:'Cancel',exact:true}).click();await expect(confirmation).toHaveCount(0);
 await page.getByRole('button',{name:'Show file information'}).click();await expect(page.locator('.media-viewer')).toHaveClass(/details-open/);
});

test('Escape inside a fullscreen video stops the slideshow and retains the preview',async({page,app},info)=>{
 test.skip(info.project.name!=='chromium');await fixture(page,app);const shell=page.locator('.custom-video'),viewer=page.locator('.media-viewer');
 await page.getByRole('button',{name:'More actions',exact:true}).click();await page.getByRole('button',{name:'Start slideshow'}).click();
 await expect(viewer).toHaveClass(/presenting/);await expect.poll(()=>page.evaluate(()=>!!document.fullscreenElement)).toBe(true);
 await shell.getByRole('slider',{name:'Seek video'}).press('Escape');
 await expect(viewer).not.toHaveClass(/presenting/);await expect.poll(()=>shell.locator('video').evaluate(n=>(n as HTMLVideoElement).paused)).toBe(true);
 await expect.poll(()=>page.evaluate(()=>document.fullscreenElement===null)).toBe(true);await expect(viewer).toBeVisible();
});

test('slideshow controls fade with the video and the first tap only reveals them',async({page,app},info)=>{
 await fixture(page,app,{length:24});
 const video=page.locator('.custom-video video'),bar=page.getByRole('group',{name:'Slideshow controls'});
 await page.getByRole('button',{name:'More actions',exact:true}).click();
 await page.getByRole('button',{name:'Start slideshow'}).click();
 await expect(bar).toHaveCSS('opacity','1');
 await expect(bar.getByText(/Mirror this screen/)).toBeVisible();
 await page.mouse.move(2,2);
 await expect(bar).toHaveCSS('opacity','0',{timeout:6000});
 await expect(page.locator('.video-controls')).toHaveCSS('opacity','0');
 if(info.project.name==='mobile-webkit')await video.tap();
 else await video.click();
 await expect(bar).toHaveCSS('opacity','1');
 await expect(page.locator('.video-controls')).toHaveCSS('opacity','1');
 await expect(bar.getByText(/Mirror this screen/)).toHaveCount(0);
 await expect(video).toHaveJSProperty('paused',false);
 await page.getByRole('button',{name:'Pause video',exact:true}).click();
 await page.mouse.move(2,2);
 await expect(video).toHaveJSProperty('paused',true);
 await page.waitForTimeout(3300);
 await expect(bar).toHaveCSS('opacity','1');
 await expect(page.locator('.video-controls')).toHaveCSS('opacity','1');
 await page.getByRole('button',{name:'Play video',exact:true}).click();
 await expect(video).toHaveJSProperty('paused',false);
 await bar.getByRole('button',{name:'Pause slideshow'}).click();
 await page.mouse.move(2,2);
 await expect(video).toHaveJSProperty('paused',true);
 await bar.getByRole('button',{name:'Resume slideshow'}).click();
 await page.mouse.move(2,2);
 await expect(bar).toHaveCSS('opacity','0',{timeout:6000});
 await page.mouse.move(20,20);
 await expect(bar).toHaveCSS('opacity','1');
 await page.locator('.custom-video').press('Space');
 await expect(bar.getByRole('button',{name:'Resume slideshow'})).toBeVisible();
 await page.locator('.custom-video').press('Space');
 await expect(video).toHaveJSProperty('paused',false);
 await bar.getByRole('button',{name:'Stop slideshow'}).press('Space');
 await expect(bar).toHaveCount(0);
});

test('playback controls hide when idle and return for pointer and keyboard activity',async({page,app})=>{
 await fixture(page,app);const shell=page.locator('.custom-video'),video=shell.locator('video');
 const started=Date.now();await shell.getByRole('button',{name:'Play video',exact:true}).click();await page.mouse.move(2,2);
 await expect(shell).toHaveClass(/controls-hidden/,{timeout:6000});
 // About 3 seconds after the last interaction, the glass bar and the viewer's bars fade together.
 expect(Date.now()-started).toBeGreaterThanOrEqual(2900);
 await expect(page.locator('.viewer-topbar')).toHaveCSS('opacity','0');await expect(page.locator('.viewer-bottom')).toHaveCSS('opacity','0');
 await expect.poll(()=>video.evaluate(n=>(n as HTMLVideoElement).paused)).toBe(false);
 await shell.press('Tab');await expect(shell).not.toHaveClass(/controls-hidden/);await expect(shell.getByRole('slider',{name:'Seek video'})).toBeFocused();
 await shell.press('k');await expect.poll(()=>video.evaluate(n=>(n as HTMLVideoElement).paused)).toBe(true);
 await expect(shell.getByRole('button',{name:'Play video',exact:true})).toBeVisible();
});

test('the Playback sheet holds volume and returns focus to its button',async({page,app})=>{
 await page.setViewportSize({width:390,height:844});await fixture(page,app);const shell=page.locator('.custom-video'),trigger=shell.getByRole('button',{name:'Playback settings'});
 await expect(trigger).toHaveText('Auto');await trigger.click();const sheet=page.getByRole('dialog',{name:'Playback'}),settings=sheet.getByRole('group',{name:'Playback settings',exact:true});
 await expect(settings).toBeVisible();await expect(sheet).toContainText('Remembered on this device.');
 // The sheet holds only quality and volume; skips are double tap, J and L, and the seek slider.
 await expect(settings.getByRole('button',{name:'Forward 10 seconds'})).toHaveCount(0);
 await settings.getByRole('slider',{name:'Volume'}).fill('0.4');await expect.poll(()=>shell.locator('video').evaluate(n=>(n as HTMLVideoElement).volume)).toBeCloseTo(.4);
 await settings.getByRole('slider',{name:'Volume'}).press('Escape');await expect(sheet).toBeHidden();
 await expect(trigger).toBeFocused();await expect(page.getByRole('dialog',{name:'Archive sample.mp4'})).toBeVisible();
});

test('a touch tap pauses and resumes playback and brings the controls back',async({page,app},info)=>{
 test.skip(info.project.name!=='mobile-webkit');await fixture(page,app);const shell=page.locator('.custom-video'),video=shell.locator('video');
 await shell.getByRole('button',{name:'Play video',exact:true}).tap();
 await expect(shell).toHaveClass(/controls-hidden/,{timeout:6000});
 await video.tap({position:{x:150,y:140}});await expect(shell).not.toHaveClass(/controls-hidden/);
 await expect.poll(()=>video.evaluate(n=>(n as HTMLVideoElement).paused)).toBe(true);
 // Past the double-tap window, the next tap resumes and the controls fade again.
 await page.waitForTimeout(400);await video.tap({position:{x:150,y:140}});
 await expect.poll(()=>video.evaluate(n=>(n as HTMLVideoElement).paused)).toBe(false);
 await expect(shell).toHaveClass(/controls-hidden/,{timeout:6000});
});

test('Escape from either slider closes the preview',async({page,app})=>{
 await fixture(page,app);
 for(const name of ['Seek video','Volume']){
  const slider=page.locator('.custom-video').getByRole('slider',{name});if(!await slider.isVisible())continue;await expect(slider).toBeEnabled();await slider.press('Escape');await expect(page.getByRole('dialog',{name:'Archive sample.mp4'})).toHaveCount(0);
  if(name==='Seek video')await page.getByRole('button',{name:'Preview Archive sample.mp4',exact:true}).click();
 }
});

test('portrait video controls stay inside their rail in short landscape',async({page,app},info)=>{
 await page.setViewportSize({width:844,height:390});await fixture(page,app,{portrait:true});
 const shell=page.locator('.custom-video'),rail=shell.getByRole('group',{name:'Video controls'});await expect(rail).toBeVisible();
 await expect.poll(()=>rail.evaluate(node=>node.getBoundingClientRect().width)).toBeGreaterThanOrEqual(320);
 const bounds=(await rail.boundingBox())!,picture=(await shell.locator('video').boundingBox())!;
 // The glass bar floats over the picture, which keeps the full height of a short landscape screen.
 expect(picture.height).toBeGreaterThanOrEqual(389);expect(bounds.y).toBeGreaterThanOrEqual(picture.y);expect(bounds.y+bounds.height).toBeLessThanOrEqual(390);
 for(const button of await rail.getByRole('button').filter({visible:true}).all()){const box=(await button.boundingBox())!;expect(box.x).toBeGreaterThanOrEqual(bounds.x);expect(box.x+box.width).toBeLessThanOrEqual(bounds.x+bounds.width);expect(box.y+box.height).toBeLessThanOrEqual(bounds.y+bounds.height);}
 mkdirSync(evidence+'/after',{recursive:true});await page.screenshot({path:join(evidence,'after/portrait-landscape-'+info.project.name+'.png')});
});

test('fatal adaptive playback falls back to the authorized original',async({page,app})=>{
 test.skip(before);const {playback}=await fixture(page,app,{adaptive:true});
 await expect.poll(()=>playback.some(url=>!url.includes('adaptive=1')),{timeout:20000}).toBe(true);
 await expect(page.locator('.native-video video')).toBeVisible();
 // The native player keeps its own control strip, so it stays between the viewer's bars rather than under them.
 const native=(await page.locator('.native-video video').boundingBox())!,actions=(await page.getByRole('group',{name:'Video actions'}).boundingBox())!,top=(await page.locator('.viewer-topbar').boundingBox())!;
 expect(native.y+native.height).toBeLessThanOrEqual(actions.y+1);expect(native.y).toBeGreaterThanOrEqual(top.y+top.height-1);
});

test('blocked player chunk plays a slow original while adaptive status is still polling',async({page,app})=>{
 test.skip(before);
 const manifest=JSON.parse(readFileSync('.svelte-kit/output/client/.vite/manifest.json','utf8'));
 await page.route('**/'+manifest['src/lib/VidstackVideo.svelte'].file,route=>route.abort());
 const {playback}=await fixture(page,app,{slowOriginal:true});
 await expect(page.locator('.native-video video')).toBeVisible({timeout:15000});
 expect(playback.filter(url=>url.includes('adaptive=1')).length).toBeGreaterThan(1);
 expect(playback.filter(url=>!url.includes('adaptive=1'))).toHaveLength(1);
 await page.getByRole('button',{name:'Play video',exact:true}).click();
 await expect.poll(()=>page.locator('.native-video video').evaluate(n=>(n as HTMLVideoElement).currentTime)).toBeGreaterThan(.2);
});

test('the seek slider and the player shortcuts jump by the same five seconds',async({page,app})=>{
 await fixture(page,app);const shell=page.locator('.custom-video'),video=shell.locator('video'),seek=shell.getByRole('slider',{name:'Seek video'});
 const at=()=>video.evaluate(n=>(n as HTMLVideoElement).currentTime);
 await expect(seek).toBeEnabled();await seek.press('ArrowRight');await expect.poll(at).toBeCloseTo(5,1);
 await expect(shell.locator('.video-feedback.forward')).toContainText('+5s');
 await shell.press('ArrowRight');await expect.poll(at).toBeCloseTo(10,1);
 await seek.press('PageDown');await expect.poll(at).toBeCloseTo(0,1);await expect(shell.locator('.video-feedback.back')).toContainText('−10s');
 await shell.press('ArrowUp');await expect(shell.locator('.video-feedback.center')).toContainText('100%');
 await shell.press('m');await expect(shell.locator('.video-feedback.center')).toContainText('Muted');
});

test('a centre cue marks an unstarted video and seeking never dims the picture',async({page,app})=>{
 await fixture(page,app);const shell=page.locator('.custom-video'),video=shell.locator('video'),cue=shell.locator('.video-cue');
 await expect(cue).toBeVisible();await expect(shell.getByRole('button',{name:'Play video',exact:true})).toHaveCount(1);
 await shell.getByRole('button',{name:'Play video',exact:true}).click();await expect(cue).toHaveCount(0);
 await expect.poll(()=>video.evaluate(n=>(n as HTMLVideoElement).currentTime)).toBeGreaterThan(.2);
 const shown:boolean[]=[];for(const target of ['6','2','9']){await shell.getByRole('slider',{name:'Seek video'}).fill(target);shown.push(await shell.locator('.video-buffering').count()>0);}
 expect(shown).toEqual([false,false,false]);
 await expect.poll(()=>video.evaluate(n=>(n as HTMLVideoElement).paused)).toBe(false);
});

test('volume and mute are remembered for the next video',async({page,app})=>{
 await fixture(page,app);const video=page.locator('.custom-video video');
 await expect.poll(()=>video.evaluate(n=>(n as HTMLVideoElement).readyState)).toBeGreaterThanOrEqual(1);
 await video.evaluate(n=>{(n as HTMLVideoElement).volume=.4;});await page.locator('.custom-video').press('m');
 await expect.poll(()=>page.evaluate(()=>localStorage.getItem('openbacky.video-player'))).toContain('"muted":true');
 await page.reload();await page.getByRole('button',{name:'Preview Archive sample.mp4',exact:true}).click();
 await expect.poll(()=>video.evaluate(n=>[(n as HTMLVideoElement).volume,(n as HTMLVideoElement).muted])).toEqual([.4,true]);
 await expect(page.locator('.custom-video').getByRole('button',{name:'Unmute',exact:true})).toBeVisible();
});

test('hovering the timeline previews the time under the pointer',async({page,app},info)=>{
 test.skip(info.project.name==='mobile-webkit','Hover preview is a mouse affordance.');
 await fixture(page,app);const shell=page.locator('.custom-video'),seek=shell.getByRole('slider',{name:'Seek video'});await expect(seek).toBeEnabled();
 const box=(await seek.boundingBox())!;await page.mouse.move(box.x+box.width/2,box.y+box.height/2);
 await expect(shell.locator('.timeline-bubble')).toHaveText('0:06');
 await page.mouse.move(box.x+box.width/2,box.y-200);await expect(shell.locator('.timeline-bubble')).toHaveCount(0);
});

test('dragging the timeline previews the position and commits it on release',async({page,app},info)=>{
 test.skip(info.project.name==='mobile-webkit','Mouse drag; touch scrubbing shares the same handlers.');
 await fixture(page,app);const shell=page.locator('.custom-video'),video=shell.locator('video'),seek=shell.getByRole('slider',{name:'Seek video'});await expect(seek).toBeEnabled();
 const box=(await seek.boundingBox())!,y=box.y+box.height/2;
 await page.mouse.move(box.x+box.width*.25,y);await page.mouse.down();await page.mouse.move(box.x+box.width*.75,y,{steps:6});
 await expect(shell.locator('.video-timeline')).toHaveClass(/scrubbing/);await expect(shell.locator('.timeline-bubble')).toHaveText('0:09');
 await page.mouse.up();await expect(shell.locator('.video-timeline')).not.toHaveClass(/scrubbing/);
 await expect.poll(()=>video.evaluate(n=>(n as HTMLVideoElement).currentTime)).toBeCloseTo(9,0);
});

test('a double tap on an outer third skips ten seconds without leaving the preview',async({page,app},info)=>{
 test.skip(info.project.name!=='mobile-webkit');await fixture(page,app);const shell=page.locator('.custom-video'),video=shell.locator('video');
 await shell.getByRole('button',{name:'Play video',exact:true}).tap();await expect.poll(()=>video.evaluate(n=>(n as HTMLVideoElement).currentTime)).toBeGreaterThan(.1);
 const box=(await video.boundingBox())!,x=box.x+box.width-30,y=box.y+box.height/2;
 await page.touchscreen.tap(x,y);await page.touchscreen.tap(x,y);
 await expect(shell.locator('.video-feedback.forward')).toContainText('+10s');
 await expect.poll(()=>video.evaluate(n=>(n as HTMLVideoElement).currentTime)).toBeGreaterThan(9.9);
 await expect.poll(()=>video.evaluate(n=>(n as HTMLVideoElement).paused)).toBe(false);await expect(shell).not.toHaveClass(/is-fullscreen/);
});

test('rename from the More sheet keeps the video open and updates its library card',async({page,app},info)=>{
 test.skip(info.project.name!=='chromium','Exercises standard desktop fullscreen.');
 const {entry}=await fixture(page,app);
 let name='';
 await page.route('**/api/entries/sample-video',route=>{
  name=route.request().postDataJSON().name;
  entry.name=name;
  return route.fulfill({json:{entry:{name}}});
 });
 await page.getByRole('button',{name:'More actions',exact:true}).click();
 await page.getByRole('button',{name:'Rename file'}).click();
 const dialog=page.getByRole('dialog',{name:'Rename file',exact:true});
 await expect(dialog.getByLabel('Name',{exact:true})).toHaveValue('Archive sample.mp4');
 await dialog.getByLabel('Name',{exact:true}).fill('Harbour.mp4');
 await dialog.getByRole('button',{name:'Rename',exact:true}).click();
 await expect(page.getByRole('dialog',{name:'Harbour.mp4',exact:true})).toBeVisible();
 expect(name).toBe('Harbour.mp4');
 await page.getByRole('button',{name:'Close preview'}).click();
 await expect(page.getByRole('button',{name:'Preview Harbour.mp4',exact:true})).toBeVisible();
});
