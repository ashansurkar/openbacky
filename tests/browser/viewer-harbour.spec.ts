import {test as base,expect,type Page,type Route} from '@playwright/test';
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

async function photos(page:Page,app:string,{width=390,height=844,audienceStatus=200,realOriginals=false,openViewer=true}={}){
 await page.setViewportSize({width,height});
 const setup=await page.request.post(app+'/api/auth/setup',{headers:{'X-Openbacky':'1'},data:{email:'harbour@example.test',password:'harbour-fixture-password',setupToken:'viewer-harbour-long-enough-key'}});expect(setup.ok()).toBe(true);
 const owner=(await setup.json()).user?.id,now=Date.now();
 const entries=['#9cc9d6','#c9b48f','#87a99b'].map((fill,i)=>({id:`00000000-0000-4000-8000-00000000000${i+1}`,owner,name:`Harbour ${i+1}.png`,kind:'file',preview_kind:'image',mime:'image/png',size:2400000,created:now-i*60000,modified:now,capture_time:now-i*60000,parent:null,media_width:1600,media_height:1200,favourite:0,fill}));
 const pictures=new Map<string,Buffer>();for(const entry of entries)pictures.set(entry.id,await art(entry.fill));
 if(realOriginals)for(const entry of entries){
  const bytes=pictures.get(entry.id)!;entry.size=bytes.length;
  const saved=await page.request.put(app+'/api/upload?name='+encodeURIComponent(entry.name),{data:bytes,headers:{'content-type':'image/png','X-Openbacky':'1','X-Upload-Id':entry.id}});
  expect(saved.status()).toBe(201);
 }
 for(const path of ['entries','library-feed'])await page.route('**/api/'+path+'?*',route=>route.fulfill({json:{entries,nextCursor:null,breadcrumbs:[],limit:100}}));
 if(!realOriginals)await page.route('**/api/entries/*/thumbnail*',route=>route.fulfill({contentType:'image/png',headers:{'x-preview-layout':'uncropped'},body:pictures.get(new URL(route.request().url()).pathname.split('/')[3])||pictures.get(entries[0].id)!}));
 await page.route('**/api/entries/*/media',route=>route.fulfill({json:{status:'ready',width:1600,height:1200,libraryPath:'OpenBacky / Phones / Camera / x.png'}}));
 const audienceRequests:string[]=[];
 await page.route('**/api/entries/*/audience',route=>{audienceRequests.push(route.request().url());return audienceStatus===200?route.fulfill({json:audience}):route.fulfill({status:audienceStatus,json:{error:'Only the owner can see who has access.'}});});
 await page.route('**/api/entries/*/favourite',route=>route.fulfill({json:{favourite:route.request().method()==='PUT'}}));
 await page.route('**/api/organization/tags?*',route=>route.fulfill({json:{tags:[]}}));
 if(openViewer){
  await page.goto(app+'/library');
  await page.getByRole('button',{name:'Preview Harbour 2.png',exact:true}).click();await expect(page.locator('.image-surface img.ready')).toBeVisible();
 }
 return{entries,audienceRequests,viewer:page.locator('.media-viewer'),title:page.locator('#media-title')};
}
const blackness=(page:Page)=>page.locator('.viewer-black').evaluate(node=>Number(getComputedStyle(node).opacity));
function savedOriginals(page:Page){
 return page.evaluate(()=>new Promise<number>((resolve,reject)=>{
  const open=indexedDB.open('openbacky-photo-originals',1);open.onerror=()=>reject(open.error);
  open.onsuccess=()=>{const db=open.result,request=db.transaction('photos').objectStore('photos').count();
   request.onsuccess=()=>{resolve(request.result);db.close();};request.onerror=()=>reject(request.error);};
 }));
}

test('a settled photo upgrades behind its preview and reopens from the authorized original cache',async({page,app})=>{
 await page.addInitScript(()=>Object.defineProperty(navigator,'connection',{configurable:true,value:{type:'wifi'}}));
 const requests:{method:string,status:number}[]=[];
 page.on('response',response=>{
  if(new URL(response.url()).pathname.endsWith('/download'))requests.push({method:response.request().method(),status:response.status()});
 });
 let release=()=>{};const held=new Promise<void>(ok=>release=ok);
 await page.route('**/api/entries/*/download*',async route=>{
  if(route.request().method()==='GET')await held;
  await route.continue();
 });
 const {viewer}=await photos(page,app,{realOriginals:true});
 await expect(viewer.locator('.viewer-original')).toHaveAttribute('aria-busy','true');
 await expect(viewer.locator('.image-surface img.ready')).toBeVisible();
 const preview=viewer.locator('.image-surface img.ready');
 await expect.poll(()=>preview.evaluate((image:HTMLImageElement)=>image.naturalWidth)).toBe(1440);
 const evidence=process.env.VIEWER_ORIGINAL_EVIDENCE;
 if(evidence&&test.info().project.name==='chromium')await page.screenshot({path:join(evidence,'before.png')});
 release();await expect(viewer.getByRole('group',{name:'Original photo'})).toBeVisible();
 expect(await viewer.locator('.original-image img').evaluate((image:HTMLImageElement)=>image.naturalWidth)).toBe(1600);
 if(evidence&&test.info().project.name==='chromium')await page.screenshot({path:join(evidence,'after.png')});
 await expect.poll(()=>savedOriginals(page)).toBe(1);
 await page.goto(app+'/library');await page.getByRole('button',{name:'Preview Harbour 2.png',exact:true}).click();
 await expect(viewer.getByRole('group',{name:'Original photo'})).toBeVisible();
 expect(requests).toEqual([{method:'GET',status:200},{method:'HEAD',status:304}]);
});

test('a metered viewer waits for Original and rechecks the grant before showing retained bytes',async({page,app})=>{
 await page.addInitScript(()=>Object.defineProperty(navigator,'connection',{configurable:true,value:{type:'cellular',effectiveType:'4g'}}));
 const requests:string[]=[];let denied=false;
 await page.route('**/api/entries/*/download*',route=>{
  requests.push(route.request().method());return denied?route.fulfill({status:403,body:''}):route.continue();
 });
 const {viewer}=await photos(page,app,{realOriginals:true});
 await page.waitForTimeout(1100);expect(requests).toEqual([]);
 await viewer.locator('.viewer-original').click();await expect(viewer.getByRole('group',{name:'Original photo'})).toBeVisible();
 await expect.poll(()=>savedOriginals(page)).toBe(1);
 await viewer.locator('.viewer-original').click();await expect(viewer.getByRole('group',{name:'Photo preview'})).toBeVisible();
 await page.waitForTimeout(1000);expect(requests).toEqual(['GET']);
 denied=true;await page.goto(app+'/library');await page.getByRole('button',{name:'Preview Harbour 2.png',exact:true}).click();
 await expect.poll(()=>savedOriginals(page)).toBe(0);await expect(viewer.locator('.image-surface img.ready')).toBeVisible();
 expect(requests).toEqual(['GET','HEAD']);await expect(viewer.locator('.original-image')).toHaveCount(0);
});

for(const mode of ['automatic','manual'] as const)test(mode+' original keeps the zoom and active pan on the same detail',async({page,app})=>{
 await page.addInitScript(type=>Object.defineProperty(navigator,'connection',{configurable:true,value:{type}}),mode==='automatic'?'wifi':'cellular');
 let release=()=>{};const held=new Promise<void>(resolve=>release=resolve);
 await page.route('**/api/entries/*/download*',async route=>{await held;await route.continue();});
 const {viewer}=await photos(page,app,{realOriginals:true});
 const stage=viewer.locator('.media-stage'),surface=stage.locator('.image-surface'),preview=surface.locator('img.ready'),original=surface.locator('.original-image img');
 await expect.poll(()=>preview.evaluate((image:HTMLImageElement)=>image.naturalWidth)).toBe(1440);
 const mounted=await stage.evaluateHandle(node=>({stage:node,viewer:node.closest('.media-viewer'),surface:node.querySelector('.image-surface')}));
 const fit=(await surface.boundingBox())!,x=fit.x+fit.width/2,y=fit.y+fit.height/2;
 await viewer.focus();await page.keyboard.press('+');await page.keyboard.press('+');
 await expect.poll(async()=>(await preview.boundingBox())!.width/fit.width).toBeCloseTo(2,2);
 // Pan off centre before choosing Original, then keep a pointer down across the decode.
 await page.mouse.move(x,y);await page.mouse.down();await page.mouse.move(x+41,y-28);await page.mouse.up();
 if(mode==='manual')await viewer.locator('.viewer-original').click();
 await expect(viewer.locator('.viewer-original')).toHaveAttribute('aria-busy','true');
 await page.mouse.move(x,y);await page.mouse.down();await page.mouse.move(x+18,y+12);
 await expect(stage).toHaveClass(/dragging/);
 const before=(await preview.boundingBox())!;
 expect(before.x+before.width/2-x).toBeCloseTo(59,0);expect(before.y+before.height/2-y).toBeCloseTo(-16,0);
 const evidence=mode==='manual'&&test.info().project.name==='chromium'&&process.env.VIEWER_ZOOM_EVIDENCE;
 if(evidence)await page.screenshot({path:join(evidence,'zoomed-preview.png')});
 release();await expect(viewer.getByRole('group',{name:'Original photo'})).toBeVisible();
 expect(await original.evaluate((image:HTMLImageElement)=>image.naturalWidth)).toBe(1600);
 expect(await stage.evaluate((node,was)=>node===was.stage&&node.closest('.media-viewer')===was.viewer&&node.querySelector('.image-surface')===was.surface,mounted)).toBe(true);
 const after=(await original.boundingBox())!;
 for(const key of ['x','y','width','height'] as const)expect(after[key]).toBeCloseTo(before[key],1);
 if(evidence)await page.screenshot({path:join(evidence,'zoomed-original.png')});
 await expect(stage).toHaveClass(/dragging/);
 await page.mouse.move(x+42,y+22);
 await expect.poll(async()=>Math.round((await original.boundingBox())!.x-after.x)).toBe(24);
 expect((await original.boundingBox())!.y-after.y).toBeCloseTo(10,1);await page.mouse.up();
 if(mode==='manual'){
  const frame=await original.boundingBox();await viewer.locator('.viewer-original').click();await expect(preview).toBeVisible();
  expect(await preview.boundingBox()).toEqual(frame);
 }
 await mounted.dispose();
});

test('a two-finger pinch continues across the original upgrade',async({page,app},info)=>{
 test.skip(info.project.name!=='chromium','Chromium supports native multi-touch input through CDP.');
 await page.addInitScript(()=>Object.defineProperty(navigator,'connection',{configurable:true,value:{type:'wifi'}}));
 let release=()=>{};const held=new Promise<void>(resolve=>release=resolve);
 await page.route('**/api/entries/*/download*',async route=>{await held;await route.continue();});
 const {viewer}=await photos(page,app,{realOriginals:true});
 await expect(viewer.locator('.viewer-original')).toHaveAttribute('aria-busy','true');
 const stage=viewer.locator('.media-stage'),fit=(await stage.locator('.image-surface').boundingBox())!;
 const x=fit.x+fit.width/2,y=fit.y+fit.height/2,session=await page.context().newCDPSession(page);
 const points=(mid:number,spread:number)=>[{id:1,x:mid-spread,y},{id:2,x:mid+spread,y}];
 await session.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:points(x,50)});
 await session.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:points(x+21,100)});
 const preview=stage.locator('img.ready'),original=stage.locator('.original-image img');
 await expect.poll(async()=>(await preview.boundingBox())!.width/fit.width).toBeCloseTo(2,2);
 const before=await preview.boundingBox();release();await expect(viewer.getByRole('group',{name:'Original photo'})).toBeVisible();
 expect(await original.boundingBox()).toEqual(before);await expect(stage).toHaveClass(/pinching/);
 await session.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:points(x+32,125)});
 await expect.poll(async()=>(await original.boundingBox())!.width/fit.width).toBeCloseTo(2.5,2);
 await session.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
});

test('the original takes over partway through the same zoom transition',async({page,app})=>{
 await page.emulateMedia({reducedMotion:'no-preference'});
 await page.addInitScript(()=>Object.defineProperty(navigator,'connection',{configurable:true,value:{type:'wifi'}}));
 let release=()=>{};const held=new Promise<void>(resolve=>release=resolve);
 await page.route('**/api/entries/*/download*',async route=>{await held;await route.continue();});
 const {viewer}=await photos(page,app,{realOriginals:true}),stage=viewer.locator('.media-stage');
 await expect(viewer.locator('.viewer-original')).toHaveAttribute('aria-busy','true');
 const preview=stage.locator('img.ready'),original=stage.locator('.original-image img'),fitted=(await preview.boundingBox())!;
 // Hold the real CSS transition halfway through, so decode timing cannot hide a jump to its target.
 await page.addStyleTag({content:'.media-stage{--spring-space-duration:10s;--spring-space:linear}'});
 await viewer.focus();await page.keyboard.press('+');
 const transition=await stage.evaluateHandle(async node=>{
  const zoom=node.getAnimations({subtree:true}).find(animation=>(animation as CSSTransition).transitionProperty==='transform')!;
  zoom.pause();await zoom.ready;zoom.currentTime=5000;return zoom;
 });
 await expect.poll(async()=>(await preview.boundingBox())!.width/fitted.width).toBeCloseTo(1.25,2);
 release();await expect(viewer.getByRole('group',{name:'Original photo'})).toBeVisible();
 expect((await original.boundingBox())!.width/fitted.width).toBeCloseTo(1.25,2);
 await transition.evaluate(animation=>animation.finish());
 await expect.poll(async()=>(await original.boundingBox())!.width/fitted.width).toBeCloseTo(1.5,2);
 await transition.dispose();
});

test('fast navigation skips the outgoing original and a decode failure keeps the next preview visible',async({page,app})=>{
 await page.addInitScript(()=>Object.defineProperty(navigator,'connection',{configurable:true,value:{type:'wifi'}}));
 const requested:string[]=[];
 await page.route('**/api/entries/*/download*',async route=>{
  requested.push(new URL(route.request().url()).pathname.split('/')[3]);
  const valid=await route.fetch();
  return route.fulfill({response:valid,body:Buffer.alloc(Number(valid.headers()['content-length']))});
 });
 const {viewer,entries}=await photos(page,app,{realOriginals:true});
 await viewer.focus();await page.keyboard.press('ArrowRight');await expect(page.locator('#media-title')).toHaveText('Harbour 3.png');
 await expect.poll(()=>requested).toEqual([entries[2].id]);
 await expect(viewer.locator('.image-surface img.ready')).toBeVisible();await expect(viewer.locator('.viewer-original')).toHaveAttribute('aria-pressed','false');
 await viewer.locator('.viewer-original').click();await expect(viewer.getByRole('alert')).toBeVisible();
 expect(requested).toEqual([entries[2].id,entries[2].id]);expect(await savedOriginals(page)).toBe(0);
});

test('a verified Android source can open on cellular without downloading or caching another original',async({page,app})=>{
 await page.addInitScript(()=>{
  const phone=window as any;phone.androidBridge={};
  phone.Capacitor={PluginHeaders:[],nativeCallback:()=>Promise.resolve('fixture-listener'),nativePromise:async()=>({})};
  Object.defineProperty(navigator,'connection',{configurable:true,value:{type:'cellular'}});
 });
 let release=()=>{};const held=new Promise<void>(ok=>release=ok),sample=await art('#c9b48f');
 let probes=0,downloads=0;
 await page.route('**/api/entries/*/viewer-local-original*',async route=>{
  probes++;expect(route.request().headers()['x-openbacky-viewer']).toBe('local');await held;
  await route.fulfill({contentType:'application/octet-stream',headers:{'x-openbacky-local':'verified'},body:sample});
 });
 await page.route('**/api/entries/*/download*',route=>{downloads++;return route.continue();});
 const {viewer}=await photos(page,app,{realOriginals:true});await viewer.locator('.viewer-original').focus();release();
 await expect(viewer.getByRole('group',{name:'Original photo'})).toBeVisible();
 await expect(viewer.locator('.viewer-original')).toHaveCount(0);await expect(viewer).toBeFocused();
 await viewer.getByRole('button',{name:'Show file information'}).click();
 await expect(viewer.getByText('Showing the original')).toBeVisible();
 await expect(viewer.locator('.details-row').getByRole('button',{name:'Preview',exact:true})).toHaveCount(0);
 await page.keyboard.press('Escape');
 await viewer.getByRole('button',{name:'More actions',exact:true}).click();
 await expect(viewer.getByRole('button',{name:'Show preview',exact:true})).toHaveCount(0);
 expect(probes).toBe(1);expect(downloads).toBe(0);
 // A wholly local view can finish without opening IndexedDB at all.
 if(await page.evaluate(async()=>(await indexedDB.databases()).some(db=>db.name==='openbacky-photo-originals')))expect(await savedOriginals(page)).toBe(0);
});

type FixtureDeviceMedia={id:string;name:string;time:number;size:number;copy?:string;video?:boolean};
async function phoneGallery(page:Page,items:FixtureDeviceMedia[],thumbnail:string,pageSize=items.length,deviceVideoPlayback=true){
 await page.addInitScript(({items,thumbnail,pageSize,deviceVideoPlayback})=>{
  const phone=window as any;phone.androidBridge={};
  const methods=['getCapabilities','getStatus','getPermissionState','listDeviceMedia','deviceThumbnail','viewerNetwork','prepareDevicePhoto','prepareDeviceVideo','releaseDeviceVideo','openDeviceMedia'];
  phone.Capacitor={PluginHeaders:[{name:'NativeSync',methods:methods.map(name=>({name,rtype:'promise'}))}],nativeCallback:()=>Promise.resolve('listener'),nativePromise:async(_plugin:string,method:string,input:any)=>{
   if(method==='getCapabilities')return {nativeSync:true,platform:'android',deviceLibrary:true,deviceTrash:true,deviceVideoPlayback};
   if(method==='getStatus')return {enrolled:true,origin:location.origin,deviceSessionId:'fixture-phone'};
   if(method==='getPermissionState')return {images:'full',videos:'full',limitedAccess:false};
   if(method==='listDeviceMedia'){
    const start=Number(input.cursor||0),end=start+pageSize;
    return {origin:location.origin,deviceSessionId:'fixture-phone',nextCursor:end<items.length?String(end):null,items:items.slice(start,end).map(item=>{
    const time=item.time+new Date(item.time).getTimezoneOffset()*60000;
    return {...item,revision:'rev-1',kind:item.video?'video':'image',mime:item.video?'video/webm':'image/jpeg',addedAt:time,takenAt:time,modifiedAt:time,folderPath:'DCIM/Camera',
     backups:item.copy?[{state:'COMPLETE',entryId:item.copy}]:[],cachedStatus:item.copy?undefined:{state:'not-backed-up',entryId:null,checkedAt:Date.now()}};
    })};
   }
   if(method==='deviceThumbnail'){(phone.thumbnailSizes??=[]).push(input.size);return {data:thumbnail};}
   if(method==='viewerNetwork')return {unmetered:false};
   if(method==='prepareDeviceVideo'){
    (phone.videoRequests??=[]).push(input);
    const item=items.find(i=>i.video&&(input.path===('/api/entries/'+i.copy+'/viewer-local-original')||input.items?.[0]?.id===i.id&&input.items[0].revision==='rev-1'));
    const result={ticket:deviceVideoPlayback&&item?crypto.randomUUID():null};
    if(phone.holdVideoPrepare)return new Promise(done=>phone.finishVideoPrepare=()=>{(phone.lateTickets??=[]).push(result.ticket);done(result);});
    return result;
   }
   if(method==='releaseDeviceVideo'){(phone.releasedVideos??=[]).push(input.ticket);return;}
   if(method==='openDeviceMedia'){(phone.externalMedia??=[]).push(input.items[0].id);return {};}
   if(method==='prepareDevicePhoto'){
    const selected=input.items[0],index=items.findIndex(item=>item.id===selected.id&&!item.copy);
    return {ticket:index>=0&&selected.revision==='rev-1'?crypto.randomUUID().slice(0,-1)+String(index+1):null};
   }
   return {};
  }};
  Object.defineProperty(navigator,'connection',{configurable:true,value:{type:'cellular'}});
 },{items,thumbnail,pageSize,deviceVideoPlayback});
 await page.route('**/api/device-sessions',route=>route.fulfill({json:{deviceSessions:[{id:'fixture-phone'}]}}));
}

const videoFixture=()=>readFileSync(join(process.cwd(),'android/app/src/androidTest/assets/phone-playback.webm'));

function serveVideo(route:Route,clip:Buffer){
 const match=/^bytes=(\d+)-(\d*)$/.exec(route.request().headers().range||''),headers={'Content-Type':'video/webm','Accept-Ranges':'bytes'};
 if(!match)return route.fulfill({headers,body:clip});
 const start=Number(match[1]),end=match[2]?Math.min(Number(match[2]),clip.length-1):clip.length-1;
 return route.fulfill({status:206,headers:{...headers,'Content-Range':`bytes ${start}-${end}/${clip.length}`},body:clip.subarray(start,end+1)});
}

for(const stored of [false,true])test('the phone video plays and seeks with cloud playback blocked '+(stored?'for a backup':'before backup'),async({page,app},info)=>{
 test.skip(info.project.name!=='chromium');
 const {entries,viewer}=await photos(page,app,{openViewer:false}),copy=entries[0].id,clip=videoFixture();
 const item={id:'camera-video',name:'Camera clip.webm',time:entries[0].created+30000,size:clip.length,video:true,...(stored?{copy}:{})};
 await phoneGallery(page,[item],'');
 if(stored){
  const file={...entries[0],name:item.name,preview_kind:'video',mime:'video/webm',size:clip.length};
  for(const path of ['entries','library-feed'])await page.route('**/api/'+path+'?*',route=>route.fulfill({json:{entries:[file,...entries.slice(1)],nextCursor:null,breadcrumbs:[]}}));
 }
 const cloud:string[]=[],onPhone:string[]=[];
 await page.route(/\/api\/.*\/(playback|stream|download)(\?|$)/,route=>{if(route.request().method()==='HEAD')return route.fulfill({status:200});cloud.push(route.request().url());return route.abort();});
 await page.route('https://device-videos.openbacky.invalid/*',route=>{
  onPhone.push(route.request().headers().range||'');return serveVideo(route,clip);
 });
 await page.goto(app+'/library');await page.getByRole('button',{name:/^Preview Camera clip/}).click();
 const media=viewer.locator('.custom-video video');
 await expect.poll(()=>media.evaluate((v:HTMLVideoElement)=>v.duration)).toBe(6);
 await media.evaluate(async(v:HTMLVideoElement)=>{v.muted=true;await v.play();v.currentTime=4;});
 await expect.poll(()=>media.evaluate((v:HTMLVideoElement)=>v.currentTime)).toBeGreaterThan(4);
 expect(onPhone.length).toBeGreaterThan(0);expect(cloud).toEqual([]);
 const request=await page.evaluate(()=>(window as any).videoRequests);
 expect(request).toEqual([stored?{path:'/api/entries/'+copy+'/viewer-local-original'}:{items:[{id:item.id,revision:'rev-1'}]}]);
 if(!stored){
  const at=await media.evaluate((v:HTMLVideoElement)=>{v.pause();return v.currentTime;});
  await page.evaluate(()=>{Object.defineProperty(document,'hidden',{configurable:true,value:true});document.dispatchEvent(new Event('visibilitychange'));});
  await expect(media).toHaveCount(0);
  await page.evaluate(()=>{delete (document as any).hidden;document.dispatchEvent(new Event('visibilitychange'));});
  await expect.poll(()=>media.evaluate((v:HTMLVideoElement)=>v.currentTime)).toBeCloseTo(at,1);
 }
 await viewer.getByRole('button',{name:'Close preview'}).click({force:true});
 await expect.poll(()=>page.evaluate(()=>(window as any).releasedVideos?.length)).toBe(stored?1:2);
 expect(cloud).toEqual([]);
});

test('a refused local video falls back to cloud once and a phone-only clip stays local',async({page,app},info)=>{
 test.skip(info.project.name!=='chromium');
 const {entries,viewer}=await photos(page,app,{openViewer:false}),copy=entries[0].id,clip=videoFixture();
 await phoneGallery(page,[{id:'backed',name:'Backup clip.webm',time:entries[0].created,size:clip.length,video:true,copy},{id:'only',name:'Local clip.webm',time:entries[0].created+60000,size:clip.length,video:true}],'');
 const file={...entries[0],name:'Backup clip.webm',preview_kind:'video',mime:'video/webm',size:clip.length};
 for(const path of ['entries','library-feed'])await page.route('**/api/'+path+'?*',route=>route.fulfill({json:{entries:[file],nextCursor:null,breadcrumbs:[]}}));
 let playback=0;
 await page.route('https://device-videos.openbacky.invalid/*',route=>route.fulfill({status:404,body:''}));
 await page.route('**/api/entries/'+copy+'/playback*',route=>{playback++;return route.fulfill({json:{type:'original',url:'/api/fixture-stream'}});});
 await page.route('**/api/fixture-stream',route=>route.fulfill({contentType:'video/webm',body:clip}));
 await page.goto(app+'/library');await page.getByRole('button',{name:/^Preview Local clip/}).click();
 await expect(viewer.getByRole('alert')).toContainText('could not be played from the phone');
 expect(playback).toBe(0);await viewer.getByRole('button',{name:'Close preview'}).click();
 await page.getByRole('button',{name:/^Preview Backup clip/}).click();
 await expect.poll(()=>viewer.locator('video').evaluate((v:HTMLVideoElement)=>v.duration)).toBe(6);
 expect(playback).toBe(1);
});

// A phone stream raises no media error when it hangs or decodes without a picture; the openBacky copy still plays.
for(const [fault,label] of [['silent','never answers'],['no-picture','has no picture'],['slow-check','is slow to check']] as const)test('a backed-up phone video that '+label+' plays the openBacky copy',async({page,app},info)=>{
 test.skip(info.project.name!=='chromium');test.setTimeout(60000);
 const {entries,viewer}=await photos(page,app,{openViewer:false}),copy=entries[0].id,clip=videoFixture();
 if(fault==='slow-check')await page.addInitScript(()=>{(window as any).holdVideoPrepare=true;});
 await phoneGallery(page,[{id:'backed',name:'Backup clip.webm',time:entries[0].created,size:clip.length,video:true,copy}],'');
 const file={...entries[0],name:'Backup clip.webm',preview_kind:'video',mime:'video/webm',size:clip.length};
 for(const path of ['entries','library-feed'])await page.route('**/api/'+path+'?*',route=>route.fulfill({json:{entries:[file],nextCursor:null,breadcrumbs:[]}}));
 let sound:Buffer|undefined;
 if(fault==='no-picture'){
  const directory=mkdtempSync(join(tmpdir(),'openbacky-sound-')),path=join(directory,'sound.webm');
  execFileSync('ffmpeg',['-hide_banner','-loglevel','error','-f','lavfi','-i','sine=frequency=220:duration=6','-c:a','libopus','-y',path]);
  sound=readFileSync(path);rmSync(directory,{recursive:true,force:true});
 }
 const held:Route[]=[];let onPhone=0,playback=0;
 await page.route('https://device-videos.openbacky.invalid/*',route=>{onPhone++;if(sound)return serveVideo(route,sound);held.push(route);});
 await page.route('**/api/entries/'+copy+'/playback*',route=>{playback++;return route.fulfill({json:{type:'original',url:'/api/fixture-stream'}});});
 await page.route('**/api/fixture-stream',route=>serveVideo(route,clip));
 await page.goto(app+'/library');await page.getByRole('button',{name:/^Preview Backup clip/}).click();
 const media=viewer.locator('.custom-video video');
 await expect.poll(()=>media.evaluate((v:HTMLVideoElement)=>v.currentSrc),{timeout:25000}).toMatch(/fixture-stream$/);
 await expect.poll(()=>media.evaluate((v:HTMLVideoElement)=>v.videoWidth)).toBe(96);
 await media.evaluate(async(v:HTMLVideoElement)=>{v.muted=true;await v.play();});
 await expect.poll(()=>media.evaluate((v:HTMLVideoElement)=>v.currentTime)).toBeGreaterThan(.2);
 expect(playback).toBe(1);await expect(viewer.getByRole('alert')).toHaveCount(0);
 if(fault==='slow-check'){
  expect(onPhone).toBe(0);await page.evaluate(()=>(window as any).finishVideoPrepare());
  await expect.poll(()=>page.evaluate(()=>(window as any).releasedVideos)).toEqual(await page.evaluate(()=>(window as any).lateTickets));
 }else{expect(onPhone).toBeGreaterThan(0);await expect.poll(()=>page.evaluate(()=>(window as any).releasedVideos?.length)).toBe(1);}
 for(const route of held)await route.abort().catch(()=>{});
});

test('a phone-only video without a picture stays on the phone with nothing to fall back to',async({page,app},info)=>{
 test.skip(info.project.name!=='chromium');
 const {entries,viewer}=await photos(page,app,{openViewer:false}),directory=mkdtempSync(join(tmpdir(),'openbacky-sound-')),path=join(directory,'sound.webm');
 execFileSync('ffmpeg',['-hide_banner','-loglevel','error','-f','lavfi','-i','sine=frequency=220:duration=6','-c:a','libopus','-y',path]);
 const sound=readFileSync(path);rmSync(directory,{recursive:true,force:true});
 await phoneGallery(page,[{id:'voice',name:'Voice clip.webm',time:entries[0].created+60000,size:sound.length,video:true}],'');
 await page.route('https://device-videos.openbacky.invalid/*',route=>serveVideo(route,sound));
 await page.goto(app+'/library');await page.getByRole('button',{name:/^Preview Voice clip/}).click();
 const media=viewer.locator('.custom-video video');
 await expect.poll(()=>media.evaluate((v:HTMLVideoElement)=>v.readyState)).toBeGreaterThanOrEqual(2);
 await media.evaluate(async(v:HTMLVideoElement)=>{v.muted=true;await v.play();});
 await expect.poll(()=>media.evaluate((v:HTMLVideoElement)=>v.currentTime)).toBeGreaterThan(.2);
 expect(await media.evaluate((v:HTMLVideoElement)=>v.currentSrc)).toMatch(/^https:\/\/device-videos\.openbacky\.invalid\//);
 await expect(viewer.getByRole('alert')).toHaveCount(0);
});

for(const native of [false,true])for(const playing of [true,false])test(`local video failure preserves ${playing?'playing':'paused'} state in the ${native?'native':'custom'} player`,async({page,app},info)=>{
 test.skip(info.project.name!=='chromium');
 const {entries,viewer}=await photos(page,app,{openViewer:false}),entry=entries[0],clip=videoFixture();
 const file={...entry,name:'Camera clip.webm',preview_kind:'video',mime:'video/webm',size:clip.length};
 await phoneGallery(page,[{id:'clip',name:file.name,time:entry.created,copy:entry.id,size:clip.length,video:true}],'');
 for(const path of ['entries','library-feed'])await page.route('**/api/'+path+'?*',r=>r.fulfill({json:{entries:[file],nextCursor:null,breadcrumbs:[]}}));
 if(native){
  const manifest=JSON.parse(readFileSync('.svelte-kit/output/client/.vite/manifest.json','utf8'));
  await page.route('**/'+manifest['src/lib/VidstackVideo.svelte'].file,r=>r.abort());
 }
 await page.route('https://device-videos.openbacky.invalid/*',r=>serveVideo(r,clip));
 await page.route('**/api/entries/'+entry.id+'/playback*',r=>r.fulfill({json:{type:'original',url:'/api/cloud-copy.webm'}}));
 await page.route('**/api/cloud-copy.webm',r=>serveVideo(r,clip));
 await page.goto(app+'/library');await page.getByRole('button',{name:/^Preview Camera clip/}).click();
 const media=viewer.locator(native?'.native-video video':'.custom-video video'),time=()=>media.evaluate((v:HTMLVideoElement)=>v.currentTime);
 await expect.poll(()=>media.evaluate((v:HTMLVideoElement)=>v.duration)).toBe(6);
 await media.evaluate((v:HTMLVideoElement)=>{v.currentTime=1.5;});
 await viewer.getByRole('button',{name:'Play video',exact:true}).click();
 await expect.poll(time).toBeGreaterThan(1.5);
 if(!playing)await media.evaluate((v:HTMLVideoElement)=>new Promise<void>(done=>{v.addEventListener('pause',()=>done(),{once:true});v.pause();}));
 const at=await media.evaluate((v:HTMLVideoElement)=>{const at=v.currentTime;v.dispatchEvent(new Event('error'));return at;});
 await expect.poll(()=>media.evaluate((v:HTMLVideoElement)=>v.currentSrc)).toMatch(/cloud-copy.webm$/);
 await expect.poll(time).toBeGreaterThanOrEqual(at-.08);
 await expect.poll(()=>media.evaluate((v:HTMLVideoElement)=>v.paused)).toBe(!playing);
 if(playing)await expect.poll(time).toBeGreaterThan(at+.25);
 else{await page.waitForTimeout(300);expect(await time()).toBeCloseTo(at,1);}
});

for(const local of [true,false])test('a backed-up phone tile outside the server listing opens the full viewer with '+(local?'a verified phone original':'a cloud fallback'),async({page,app})=>{
 const {entries,viewer}=await photos(page,app,{realOriginals:true,openViewer:false}),copy=entries[1];
 const sample=await art(copy.fill),thumbnail='data:image/jpeg;base64,'+(await sharp(sample).resize(1024).jpeg().toBuffer()).toString('base64');
 await phoneGallery(page,[{id:'native-photo',size:copy.size,copy:copy.id,name:'On my phone.png',time:copy.created}],thumbnail);
 for(const path of ['entries','library-feed'])await page.route('**/api/'+path+'?*',route=>route.fulfill({json:{entries:entries.filter(item=>item.id!==copy.id),nextCursor:null,breadcrumbs:[]}}));
 const endpoint='**/api/entries/'+copy.id;let probes=0,downloads=0,release=()=>{};
 const held=new Promise<void>(resolve=>release=resolve);
 await page.route(endpoint+'/media',route=>route.fulfill({json:{kind:'image',mime:'image/png',width:1600,height:1200,status:'ready'}}));
 await page.route(endpoint+'/viewer-local-original',async route=>{
  probes++;await held;return local?route.fulfill({headers:{'x-openbacky-local':'verified'},contentType:'application/octet-stream',body:sample}):route.fulfill({status:204});
 });
 await page.route(endpoint+'/download',route=>{if(route.request().method()==='GET')downloads++;return route.continue();});
 await page.goto(app+'/library');await page.getByRole('button',{name:'Preview On my phone.png, On this phone and in openBacky',exact:true}).click();
 await expect(viewer.locator('.phone-stage img, .image-surface img.ready').first()).toBeVisible();
 const evidence=process.env.PHONE_ORIGINAL_EVIDENCE;
 if(evidence&&local)await page.screenshot({path:join(evidence,'opening.png')});
 release();await expect.poll(()=>probes).toBe(1);
 if(!local){await expect(viewer.locator('.image-surface img.ready')).toBeVisible();expect(downloads).toBe(0);await viewer.getByRole('button',{name:'Original',exact:true}).click();}
 await expect(viewer.getByRole('group',{name:'Original photo'})).toBeVisible();
 expect(await viewer.locator('.original-image img').evaluate((image:HTMLImageElement)=>image.naturalWidth)).toBe(1600);
 await expect(viewer.locator('.viewer-original')).toHaveCount(local?0:1);expect(downloads).toBe(local?0:1);
 if(evidence&&local)await page.screenshot({path:join(evidence,'full-original.png')});
});

async function storedPhoneTile(page:Page,app:string){
 const {entries,viewer}=await photos(page,app,{realOriginals:true,openViewer:false}),copy=entries[1];
 const stale='data:image/jpeg;base64,'+(await sharp(await art('#344e46')).resize(144).jpeg().toBuffer()).toString('base64');
 await phoneGallery(page,[{id:'native-photo',size:copy.size,copy:copy.id,name:'Stored photo.png',time:copy.created}],stale);
 for(const path of ['entries','library-feed'])await page.route('**/api/'+path+'?*',route=>route.fulfill({json:{entries:entries.filter(item=>item.id!==copy.id),nextCursor:null,breadcrumbs:[]}}));
 const endpoint='**/api/entries/'+copy.id;
 await page.route(endpoint+'/viewer-local-original',route=>route.fulfill({status:204}));
 const open=async()=>{await page.goto(app+'/library');await page.getByRole('button',{name:'Preview Stored photo.png, On this phone and in openBacky',exact:true}).click();};
 return {viewer,endpoint,open};
}

for(const [variant,status] of [['viewer',401],['viewer',403],['viewer',404],['viewer',410],['library',403]] as const)
test('a stored phone tile drops its authorized preview on HTTP '+status+' from '+variant,async({page,app})=>{
 const {viewer,endpoint,open}=await storedPhoneTile(page,app);
 const authorized=await sharp(await art('#c9b48f')).resize(320).png().toBuffer();
 let release=()=>{};
 const held=new Promise<void>(resolve=>release=resolve);
 await page.route(endpoint+'/thumbnail*',async route=>{
  if(new URL(route.request().url()).searchParams.get('variant')!==variant)return route.fulfill({contentType:'image/png',body:authorized});
  await held;await route.fulfill({status});
 });
 await open();
 const image=viewer.locator('.image-surface img.ready');
 try{
  await expect(image).toBeVisible();
  expect(await image.evaluate((img:HTMLImageElement)=>img.naturalWidth)).toBe(320);
 }finally{release();}
 await expect(viewer.locator('.thumbnail[title="Preview unavailable"]')).toBeVisible();
 await expect(viewer.locator('.image-surface img')).toHaveCount(0);
 expect(await page.evaluate(()=>(window as any).thumbnailSizes||[])).not.toContain(1024);
});

for(const order of ['small first','viewer first','revoked after display'] as const)
test('a missing small rendition uses the viewer grant with '+order,async({page,app})=>{
 const {viewer,endpoint,open}=await storedPhoneTile(page,app);
 const large=await sharp(await art('#c9b48f')).resize(1440).png().toBuffer();
 let release=()=>{},reads=0,checks=0;
 const held=new Promise<void>(resolve=>release=resolve);
 const small=page.waitForResponse(response=>response.url().includes('/thumbnail?variant=library')&&response.status()===404);
 await page.route(endpoint+'/thumbnail*',async route=>{
  if(new URL(route.request().url()).searchParams.get('variant')==='library'){
   if(order!=='small first')await held;
   return route.fulfill({status:404});
  }
  if(route.request().method()==='HEAD'){checks++;return route.fulfill({status:order==='revoked after display'?404:200});}
  reads++;if(order==='small first')await held;
  return route.fulfill({contentType:'image/png',body:large});
 });
 await open();
 const image=viewer.locator('.image-surface img.ready');
 try{if(order==='small first')await small;else await expect(image).toBeVisible();}finally{release();}
 await small;
 await expect.poll(()=>checks).toBe(1);
 if(order==='revoked after display')await expect(viewer.locator('.image-surface img')).toHaveCount(0);
 else{await expect(image).toBeVisible();expect(await image.evaluate((img:HTMLImageElement)=>img.naturalWidth)).toBe(1440);}
 expect(reads).toBe(1);
 expect(await page.evaluate(()=>(window as any).thumbnailSizes||[])).not.toContain(1024);
});

test('a missing small rendition checks revocation while already authorized viewer bytes decode',async({page,app})=>{
 const {viewer,endpoint,open}=await storedPhoneTile(page,app);
 const large=await sharp(await art('#c9b48f')).resize(1440).png().toBuffer();
 await page.addInitScript(()=>{
  const decode=HTMLImageElement.prototype.decode;
  HTMLImageElement.prototype.decode=async function(){
   await decode.call(this);
   if(this.src.startsWith('blob:')&&this.naturalWidth===1440)await new Promise<void>(resume=>{(window as any).resumeViewerDecode=resume;});
  };
 });
 let releaseSmall=()=>{},releaseGrant=()=>{},checks=0;
 const small=new Promise<void>(ok=>releaseSmall=ok),grant=new Promise<void>(ok=>releaseGrant=ok);
 await page.route(endpoint+'/thumbnail*',async route=>{
  if(new URL(route.request().url()).searchParams.get('variant')==='library'){await small;return route.fulfill({status:404});}
  if(route.request().method()==='HEAD'){checks++;await grant;return route.fulfill({status:404});}
  return route.fulfill({contentType:'image/png',body:large});
 });
 try{
  await open();
  await expect.poll(()=>page.evaluate(()=>typeof (window as any).resumeViewerDecode)).toBe('function');
  releaseSmall();await expect.poll(()=>checks).toBe(1);
  await page.evaluate(async()=>{(window as any).resumeViewerDecode();await new Promise<void>(ok=>requestAnimationFrame(()=>requestAnimationFrame(()=>ok())));});
  await expect(viewer.locator('.image-surface img')).toHaveCount(0);
 }finally{releaseSmall();releaseGrant();}
 await expect(viewer.locator('.thumbnail[title="Preview unavailable"]')).toBeVisible();
 await expect(viewer.locator('.image-surface img')).toHaveCount(0);
});

test('never-backed-up photos sharpen in place and navigate the same timeline by swipe, buttons and keys',async({page,app})=>{
 const {entries,viewer,title}=await photos(page,app,{width:390,height:844,openViewer:false}),now=entries[0].created;
 const jpeg=await sharp(await art('#9cc9d6')).resize(6000,4000,{fit:'fill'}).withMetadata({orientation:6}).jpeg().toBuffer();
 const thumbnail='data:image/jpeg;base64,'+(await sharp(jpeg).autoOrient().resize({width:1024,height:1024,fit:'inside'}).jpeg().toBuffer()).toString('base64');
 const items=[{id:'local-a',name:'Camera A.jpg',time:now+60000,size:jpeg.length},{id:'local-b',name:'Camera B.jpg',time:now-30000,size:jpeg.length}];
 await phoneGallery(page,items,thumbnail);
 const cloudBytes:string[]=[],phoneApi:string[]=[];
 page.on('request',req=>{const path=decodeURIComponent(new URL(req.url()).pathname);if(path.includes('/api/')&&path.includes('phone:'))phoneApi.push(path);if(req.method()==='GET'&&path.endsWith('/download'))cloudBytes.push(path);});
 let sent=0,release=()=>{};const held=new Promise<void>(resolve=>release=resolve);
 await page.route('https://device-photos.openbacky.invalid/*',async route=>{
  sent++;if(route.request().url().endsWith('1'))await held;
  await route.fulfill({contentType:'image/jpeg',headers:{'cache-control':'no-store'},body:jpeg});
 });
 await page.goto(app+'/library');await page.getByRole('button',{name:'Preview Camera A.jpg, On this phone only, not backed up'}).click();
 const stage=viewer.locator('.media-stage'),surface=viewer.locator('.photo-zoom');
 await expect(viewer.locator('.thumbnail img.ready')).toBeVisible();
 expect(await viewer.locator('.thumbnail img.ready').evaluate((img:HTMLImageElement)=>[img.naturalWidth,img.naturalHeight])).toEqual([683,1024]);
 await expect(viewer.getByRole('button',{name:'Previous item'})).toHaveCount(0);
 expect((await viewer.getByRole('button',{name:'Next item'}).boundingBox())!.width).toBeGreaterThanOrEqual(44);
 await expect(viewer.getByRole('button',{name:'Back up',exact:true})).toBeVisible();
 await expect(viewer.getByRole('button',{name:'Original',exact:true})).toHaveCount(0);
 await stage.dispatchEvent('wheel',{deltaY:-420,ctrlKey:true});
 await expect(stage).toHaveClass(/zoomed/);
 const before=await surface.evaluate(el=>{(window as any).phoneZoom=el;return el.closest<HTMLElement>('.media-stage')!.style.cssText;});
 release();await expect(viewer.getByRole('group',{name:'Original photo'})).toBeVisible();
 const full=viewer.locator('.original-image img');
 expect(await full.evaluate((image:HTMLImageElement)=>[image.naturalWidth,image.naturalHeight])).toEqual([4000,6000]);
 expect(await surface.evaluate(el=>el===(window as any).phoneZoom&&el.closest<HTMLElement>('.media-stage')!.style.cssText)).toBe(before);
 await viewer.getByRole('button',{name:'Show file information'}).click();
 await expect(viewer.getByText('Loaded at 4000 × 6000 from this phone.')).toBeVisible();
 await expect(viewer.getByText('Uploaded',{exact:true})).toHaveCount(0);
 await page.keyboard.press('Escape');
 await stage.dispatchEvent('wheel',{deltaY:600,ctrlKey:true});await expect(stage).not.toHaveClass(/zoomed/);
 const originalViewer=await viewer.elementHandle();
 const box=(await stage.boundingBox())!,x=box.x+box.width*.65,y=box.y+box.height/2;
 await page.mouse.move(x,y);await page.mouse.down();await page.mouse.move(x-240,y,{steps:4});await page.mouse.up();
 await expect(title).toHaveText('Harbour 1.png');
 await viewer.getByRole('button',{name:'Next item'}).click();await expect(title).toHaveText('Camera B.jpg');
 await expect(viewer.getByRole('group',{name:'Original photo'})).toBeVisible();await viewer.getByRole('button',{name:'Previous item'}).click();await expect(title).toHaveText('Harbour 1.png');
 await viewer.focus();await page.keyboard.press('ArrowLeft');await expect(title).toHaveText('Camera A.jpg');await expect(viewer.getByRole('group',{name:'Original photo'})).toBeVisible();
 expect(await viewer.evaluate((el,first)=>el===first,originalViewer)).toBe(true);
 expect(sent).toBe(3);expect(phoneApi).toEqual([]);expect(cloudBytes).toEqual([]);
 if(await page.evaluate(async()=>(await indexedDB.databases()).some(db=>db.name==='openbacky-photo-originals')))expect(await savedOriginals(page)).toBe(0);
 const evidence=process.env.PHONE_ORIGINAL_EVIDENCE;
 if(evidence){
  await expect(stage.locator(':scope > canvas')).toHaveCount(0);await expect(viewer.locator('.stage-slide')).toHaveCSS('opacity','1');
  await page.screenshot({path:join(evidence,'phone-only-original.png')});
 }
});

test('Next loads the next phone page and follows the Not backed up filter',async({page,app})=>{
 const {entries,viewer,title}=await photos(page,app,{openViewer:false}),now=entries[0].created;
 const bytes=await art('#9cc9d6'),thumbnail='data:image/jpeg;base64,'+(await sharp(bytes).resize(320).jpeg().toBuffer()).toString('base64');
 await phoneGallery(page,[{id:'first',name:'New camera photo.jpg',time:now+60000,size:bytes.length},{id:'last',name:'Older camera photo.jpg',time:now-30000,size:bytes.length}],thumbnail,1);
 await page.route('https://device-photos.openbacky.invalid/*',route=>route.fulfill({contentType:'image/png',body:bytes}));
 await page.goto(app+'/library');await page.getByRole('button',{name:'View options'}).click();
 const sheet=page.getByRole('dialog',{name:'View options'});await sheet.getByRole('group',{name:'Show'}).getByRole('button',{name:'Not backed up',exact:true}).click();
 await sheet.getByRole('button',{name:'Done'}).click();
 await expect(page.getByRole('button',{name:/^Preview Older camera/})).toHaveCount(0);
 await page.getByRole('button',{name:'Preview New camera photo.jpg, On this phone only, not backed up'}).click();
 await viewer.getByRole('button',{name:'Next item'}).click();await expect(title).toHaveText('Older camera photo.jpg');
 await expect(viewer.getByRole('button',{name:'Next item'})).toHaveCount(0);
 await viewer.getByRole('button',{name:'Previous item'}).click();await expect(title).toHaveText('New camera photo.jpg');
 await expect(viewer.getByRole('button',{name:'Previous item'})).toHaveCount(0);
});

test('a delayed or unavailable phone original leaves the currently selected photo usable',async({page,app})=>{
 const {entries,viewer,title}=await photos(page,app,{openViewer:false}),now=entries[0].created;
 const bytes=await art('#87a99b'),thumbnail='data:image/jpeg;base64,'+(await sharp(bytes).resize(1024).jpeg().toBuffer()).toString('base64');
 await phoneGallery(page,[{id:'one',name:'First.jpg',time:now+120000,size:bytes.length},{id:'two',name:'Second.jpg',time:now+60000,size:bytes.length}],thumbnail);
 let first=0,denied=0,release=()=>{};const held=new Promise<void>(resolve=>release=resolve);
 await page.route('https://device-photos.openbacky.invalid/*',async route=>{
  if(route.request().url().endsWith('1')){first++;await held;await route.fulfill({contentType:'image/png',body:bytes});}
  else{denied++;await route.fulfill({status:404});}
 });
 await page.goto(app+'/library');await page.getByRole('button',{name:'Preview First.jpg, On this phone only, not backed up'}).click();
 await expect.poll(()=>first).toBe(1);await viewer.focus();await page.keyboard.press('ArrowRight');await expect(title).toHaveText('Second.jpg');
 await expect.poll(()=>denied).toBe(1);release();await expect(viewer.locator('.original-image img')).toHaveCount(0);
 await expect(viewer.getByRole('img',{name:'Second.jpg'})).toBeVisible();await expect(viewer.getByRole('button',{name:'Original',exact:true})).toHaveCount(0);
});

test('the original cache evicts older photo bytes and clears the signed-in account on logout',async({page,app})=>{
 await page.addInitScript(()=>Object.defineProperty(navigator,'connection',{configurable:true,value:{type:'cellular'}}));
 const {viewer,entries}=await photos(page,app,{realOriginals:true});
 await page.evaluate(async account=>{
  const db=await new Promise<IDBDatabase>((ok,no)=>{const open=indexedDB.open('openbacky-photo-originals',1);open.onsuccess=()=>ok(open.result);open.onerror=()=>no(open.error);});
  await new Promise<void>((ok,no)=>{
   const tx=db.transaction(['photos','bodies'],'readwrite'),data=new ArrayBuffer(32*1024*1024);
   for(const used of [1,2]){
    const key={account,url:location.origin+'/api/entries/test-'+used+'/download',tag:'"original-'+'1'.repeat(64)+'"'};
    tx.objectStore('photos').put({...key,size:data.byteLength,mime:'image/png',used});tx.objectStore('bodies').put({...key,data});
   }
   tx.oncomplete=()=>ok();tx.onabort=()=>no(tx.error);
  });db.close();
 },entries[0].owner);
 await viewer.locator('.viewer-original').click();await expect(viewer.getByRole('group',{name:'Original photo'})).toBeVisible();
 await expect.poll(()=>page.evaluate(()=>new Promise<string[]>((ok,no)=>{
  const open=indexedDB.open('openbacky-photo-originals',1);open.onerror=()=>no(open.error);
  open.onsuccess=()=>{const db=open.result,get=db.transaction('bodies').objectStore('bodies').getAllKeys();get.onsuccess=()=>{db.close();ok(get.result.map(key=>String((key as string[])[1]).split('/').at(-2)!));};};
 }))).toEqual([entries[1].id,'test-2']);
 await page.goto(app+'/library');await page.getByRole('button',{name:'You',exact:true}).click();
 await page.getByRole('button',{name:'Sign out',exact:true}).click();
 await expect.poll(()=>savedOriginals(page)).toBe(0);
});

test('leaving during an original download aborts the old request and only displays the next photo',async({page,app})=>{
 await page.addInitScript(()=>{
  Object.defineProperty(navigator,'connection',{configurable:true,value:{type:'wifi'}});
  const actual=window.fetch.bind(window);
  window.fetch=(address,options)=>{
   if(String(address).endsWith('002/download')&&options?.signal){
    const signal=options.signal;
    return new Promise<Response>((_,reject)=>signal.addEventListener('abort',()=>{
     document.documentElement.dataset.originalAborted='true';reject(new DOMException('Aborted','AbortError'));
    },{once:true}));
   }
   return actual(address,options);
  };
 });
 const {viewer}=await photos(page,app,{realOriginals:true});
 await expect(viewer.locator('.viewer-original')).toHaveAttribute('aria-busy','true');
 await viewer.focus();await page.keyboard.press('ArrowRight');
 await expect(page.locator('html')).toHaveAttribute('data-original-aborted','true');
 await expect(viewer.getByRole('group',{name:'Original photo'}).getByRole('img',{name:'Harbour 3.png'})).toBeVisible();
});

test('a same-size replacement discards the cached original before fetching its new version',async({page,app})=>{
 await page.addInitScript(()=>Object.defineProperty(navigator,'connection',{configurable:true,value:{type:'wifi'}}));
 const {viewer,entries}=await photos(page,app,{realOriginals:true});
 await expect(viewer.getByRole('group',{name:'Original photo'})).toBeVisible();
 await expect.poll(()=>savedOriginals(page)).toBe(1);
 const replacement=await sharp({create:{width:1601,height:1200,channels:3,background:'#134242'}}).png().toBuffer();
 const bytes=Buffer.alloc(entries[1].size);expect(replacement.length).toBeLessThanOrEqual(bytes.length);replacement.copy(bytes);
 let release=()=>{};const held=new Promise<void>(ok=>release=ok),methods:string[]=[];
 const tag='"original-'+'2'.repeat(64)+'"',headers={'x-original-cache':'private',etag:tag,'content-type':'image/png','content-length':String(bytes.length)};
 await page.route('**/api/entries/*/download*',async route=>{
  const method=route.request().method();methods.push(method);
  if(method==='HEAD'){expect(route.request().headers()['if-none-match']).toMatch(/^"original-/);return route.fulfill({status:200,headers});}
  await held;return route.fulfill({status:200,headers,body:bytes});
 });
 await page.goto(app+'/library');await page.getByRole('button',{name:'Preview Harbour 2.png',exact:true}).click();
 await expect.poll(()=>methods).toEqual(['HEAD','GET']);
 await expect(viewer.locator('.image-surface img.ready')).toBeVisible();await expect(viewer.locator('.original-image')).toHaveCount(0);
 release();await expect(viewer.getByRole('group',{name:'Original photo'})).toBeVisible();
 expect(await viewer.locator('.original-image img').evaluate((image:HTMLImageElement)=>image.naturalWidth)).toBe(1601);
});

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
 const star=remove.locator('svg');await expect(star).toHaveCSS('fill','rgb(255, 138, 106)');await expect(star).toHaveCSS('color','rgb(42, 13, 5)');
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
