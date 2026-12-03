import {test as base,expect,type Page} from '@playwright/test';
import {spawn,execFileSync,type ChildProcess} from 'node:child_process';
import {mkdtempSync,rmSync,mkdirSync,readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import sharp from 'sharp';

// Before and after captures for the Phase 4 viewer. Synthetic art only; never customer media.
// Run with VIEWER_EVIDENCE=before|after; skipped otherwise.
const phase=process.env.VIEWER_EVIDENCE||'',evidence='factory/evidence/ui-upgrade-phase4-viewer/'+phase;
const test=base.extend<{app:string}>({app:async({},use)=>{
 const directory=mkdtempSync(join(tmpdir(),'openbacky-viewer-evidence-'));let child:ChildProcess|undefined;
 try{
  child=spawn('bun',['server/index.ts'],{env:{...process.env,DATA_DIR:directory,HOST:'127.0.0.1',PORT:'0',PUBLIC_ORIGIN:'',SETUP_TOKEN:'viewer-evidence-long-enough-key'},stdio:['ignore','pipe','pipe']});
  const url=await new Promise<string>((resolve,reject)=>{let logs='';const timer=setTimeout(()=>reject(Error(logs)),10000);child!.stderr!.on('data',d=>logs+=d);child!.stdout!.on('data',d=>{const match=/listening on 127.0.0.1:(\d+)/.exec(String(d));if(match){clearTimeout(timer);resolve('http://127.0.0.1:'+match[1]);}});child!.once('error',reject);child!.once('exit',()=>{clearTimeout(timer);reject(Error(logs));});});
  await use(url);
 }finally{if(child&&child.exitCode===null&&child.signalCode===null)await new Promise<void>(resolve=>{child!.once('exit',resolve);child!.kill('SIGTERM');});rmSync(directory,{recursive:true,force:true});}
}});
test.use({serviceWorkers:'block'});
test.beforeEach(({},info)=>{test.skip(!phase||info.project.name!=='chromium','Evidence capture runs on request in Chromium.');});

const art=(width:number,height:number)=>sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><defs><linearGradient id="s" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#9cc9d6"/><stop offset="1" stop-color="#e7d9b8"/></linearGradient></defs><rect width="100%" height="100%" fill="url(#s)"/><circle cx="${width*.72}" cy="${height*.28}" r="${Math.min(width,height)*.11}" fill="#f6c36d"/><path d="M0 ${height*.7} ${width*.3} ${height*.36} ${width*.62} ${height} H0Z" fill="#54776b"/><path d="M${width*.35} ${height} ${width*.7} ${height*.48} ${width} ${height*.82}V${height}Z" fill="#375757"/></svg>`)).png().toBuffer();
async function signIn(page:Page,app:string){const response=await page.request.post(app+'/api/auth/setup',{headers:{'X-Openbacky':'1'},data:{email:'viewer@example.test',password:'viewer-evidence-password',setupToken:'viewer-evidence-long-enough-key'}});expect(response.ok()).toBe(true);return (await response.json()).user;}
async function library(page:Page,app:string,entries:any[]){
 for(const path of ['entries','library-feed'])await page.route('**/api/'+path+'?*',route=>route.fulfill({json:{entries,nextCursor:null,breadcrumbs:[],limit:100}}));
 await page.goto(app+'/library');
}
async function shot(page:Page,name:string){mkdirSync(evidence,{recursive:true});await page.waitForTimeout(450);await page.screenshot({path:join(evidence,name+'.png')});}

for(const [width,height] of [[390,844],[1440,900]] as const){
 test(`photo, hidden controls, details and more at ${width}px`,async({page,app})=>{
  await page.setViewportSize({width,height});const user=await signIn(page,app);
  const now=Date.now(),photo={id:'11111111-1111-4111-8111-111111111111',owner:user?.id,name:'IMG_4821.jpg',kind:'file',preview_kind:'image',mime:'image/jpeg',size:2400000,created:now-3600e3,modified:now,capture_time:now-7200e3,parent:null,media_width:1600,media_height:1200,favourite:0};
  const picture=await art(1600,1200);
  await page.route('**/api/entries/*/thumbnail*',route=>route.fulfill({contentType:'image/png',headers:{'x-preview-layout':'uncropped'},body:picture}));
  await page.route('**/api/entries/*/media',route=>route.fulfill({json:{status:'ready',width:1600,height:1200,mime:'image/jpeg',captureTime:photo.capture_time,libraryPath:'OpenBacky / Phones / Camera / IMG_4821.jpg'}}));
  await page.route('**/api/entries/*/audience',route=>route.fulfill({json:{albums:[{id:'a1',title:'Sunday at Gran’s'}],inOtherAlbums:false,people:[{id:'p1',name:'Jamie',username:'jamie',access:[{route:'album-member',source:{id:'a1',name:'Sunday at Gran’s'},permission:'CONTRIBUTE',expiresAt:null,allowDownload:true}]}],guests:[],links:[]}}));
  await page.route('**/api/organization/tags?*',route=>route.fulfill({json:{tags:[{id:'t1',name:'Biscuit'},{id:'t2',name:'Home'}]}}));
  await library(page,app,[photo]);
  await page.getByRole('button',{name:'Preview '+photo.name,exact:true}).click();await expect(page.locator('.image-surface img')).toBeVisible();
  await shot(page,`photo-${width}`);
  await page.locator('.image-surface img').click({position:{x:40,y:40}});await page.waitForTimeout(500);
  await shot(page,`photo-hidden-${width}`);
  await page.locator('.image-surface img').click({position:{x:40,y:40}});await page.waitForTimeout(500);
  await page.getByRole('button',{name:'Show file information'}).first().click();
  await shot(page,`details-${width}`);
  if(phase==='after'){
   await page.keyboard.press('Escape');await page.getByRole('button',{name:'More actions'}).click();
   await shot(page,`more-${width}`);
  }
 });

 test(`video controls and playback settings at ${width}px`,async({page,app})=>{
  await page.setViewportSize({width,height});await signIn(page,app);
  const now=Date.now(),entry={id:'sample-video',name:'VID_20261118.mp4',kind:'file',mime:'video/mp4',preview_kind:'video',size:3800000,created:now,modified:now,parent:null,media_width:1280,media_height:720,duration_ms:12000};
  const poster=await art(1280,720),directory=mkdtempSync(join(tmpdir(),'openbacky-evidence-codec-'));let bytes:Buffer;
  try{const file=join(directory,'sample.mp4');execFileSync('ffmpeg',['-hide_banner','-loglevel','error','-f','lavfi','-i','color=c=0x54776b:s=320x180:d=12','-c:v','libx264','-pix_fmt','yuv420p','-movflags','+faststart','-y',file]);bytes=readFileSync(file);}finally{rmSync(directory,{recursive:true,force:true});}
  await page.route('**/api/entries/sample-video/thumbnail*',route=>route.fulfill({contentType:'image/png',body:poster}));
  await page.route('**/api/entries/sample-video/media*',route=>route.fulfill({json:{status:'ready',width:1280,height:720}}));
  await page.route('**/api/entries/sample-video/playback*',route=>route.fulfill({json:{url:'/api/entries/sample-video/stream',type:'hls',qualities:[720,1080]}}));
  await page.route('**/api/entries/sample-video/stream*',route=>{
   if(route.request().url().includes('.m3u8')||!route.request().url().includes('asset')){const range=/bytes=(\d+)-(\d*)/.exec(route.request().headers().range||'');if(range){const start=Number(range[1]),end=Math.min(bytes.length-1,range[2]?Number(range[2]):bytes.length-1);return route.fulfill({status:206,headers:{'Content-Type':'video/mp4','Accept-Ranges':'bytes','Content-Range':`bytes ${start}-${end}/${bytes.length}`},body:bytes.subarray(start,end+1)});}}
   return route.fulfill({headers:{'Content-Type':'video/mp4','Accept-Ranges':'bytes'},body:bytes});
  });
  await library(page,app,[entry]);
  await page.getByRole('button',{name:'Preview '+entry.name,exact:true}).click();await expect(page.locator('.custom-video')).toBeVisible();
  await shot(page,`video-${width}`);
  await page.locator('.custom-video').getByRole('button',{name:'Playback settings'}).click();
  await shot(page,`video-playback-${width}`);
 });

 test(`shared album photo with reactions at ${width}px`,async({page,app})=>{
  await page.setViewportSize({width,height});await signIn(page,app);
  const {album}=await(await page.request.post(app+'/api/albums',{headers:{'X-Openbacky':'1'},data:{title:'Sunday at Gran’s'}})).json();
  const uploaders=[{key:'account:a',kind:'account',name:'Jamie Rivers',username:'jamie',initials:'JR',avatar_version:0},{key:'account:b',kind:'account',name:'Alex Archive',username:'alex',initials:'AA',avatar_version:0}];
  const now=Date.now(),entries=Array.from({length:3},(_,i)=>({id:crypto.randomUUID(),owner:'fixture-other',name:'Cake '+(i+1)+'.png',kind:'file',size:3100000,mime:'image/png',preview_kind:'image',created:now-2*86400e3+i,modified:now,parent:null,uploader:uploaders[i%2],media_width:1600,media_height:1200}));
  const picture=await art(1600,1200);
  await page.route('**/api/albums/'+album.id+'/uploaders',route=>route.fulfill({json:{uploaders}}));
  await page.route('**/api/albums/'+album.id+'?*',route=>route.fulfill({json:{album:{...album,item_count:28},entries,contributors:[],nextCursor:null}}));
  await page.route('**/api/albums/*/items/*/thumbnail*',route=>route.fulfill({contentType:'image/png',body:picture,headers:{'x-preview-layout':'uncropped'}}));
  await page.route('**/api/albums/*/items/*/media',route=>route.fulfill({json:{status:'ready',width:1600,height:1200}}));
  await page.route('**/api/albums/*/reactions?*',route=>route.fulfill({json:{reactions:[{reaction:'❤️',count:3,mine:1},{reaction:'😂',count:1,mine:0}]}}));
  await page.goto(app+'/albums/'+album.id);await page.getByRole('button',{name:'Preview Cake 1.png',exact:true}).click();await expect(page.locator('.image-surface img')).toBeVisible();
  await shot(page,`album-${width}`);
 });
}
