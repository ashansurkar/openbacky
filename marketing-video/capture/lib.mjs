// Shared helpers for recording openBacky marketing footage.
// The server runs on a throwaway data directory and an ephemeral port, never ./data or 8081.
// Every account, photo and share comes from fictional sample data.
import {spawn} from 'node:child_process';
import {mkdtempSync,rmSync,mkdirSync,writeFileSync,readdirSync,existsSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {request} from '@playwright/test';
import sharp from 'sharp';

export const root=resolve(import.meta.dirname,'..');
export const media=join(root,'media');
export const out=join(root,'out');
const setupToken='marketing-capture-fixture-long-enough-key';
const headers={'X-Openbacky':'1'};

// Start the self-hosted server from the repository root. It serves the production build in build/.
export async function startServer(){
 const directory=mkdtempSync(join(process.env.CAPTURE_DATA_ROOT||tmpdir(),'openbacky-marketing-'));
 const child=spawn('bun',['server/index.ts'],{cwd:resolve(root,'..'),env:{...process.env,DATA_DIR:directory,HOST:'127.0.0.1',PORT:'0',PUBLIC_ORIGIN:'',SETUP_TOKEN:setupToken},stdio:['ignore','pipe','pipe']});
 const url=await new Promise((done,fail)=>{let logs='';const timer=setTimeout(()=>fail(Error(logs)),15000);child.stderr.on('data',d=>logs+=d);child.stdout.on('data',d=>{const match=/listening on 127.0.0.1:(\d+)/.exec(String(d));if(match){clearTimeout(timer);done('http://127.0.0.1:'+match[1]);}});child.once('exit',()=>{clearTimeout(timer);fail(Error(logs));});});
 const stop=async()=>{if(child.exitCode===null&&child.signalCode===null)await new Promise(done=>{child.once('exit',done);child.kill('SIGTERM');});rmSync(directory,{recursive:true,force:true});};
 return {url,stop};
}

async function ok(response,what){if(!response.ok())throw Error(`${what}: HTTP ${response.status()} ${await response.text()}`);return response.json();}

// One signed-in API session per person, so contributions carry the right name.
export async function session(url,email,password){
 const api=await request.newContext({baseURL:url,extraHTTPHeaders:headers});
 await ok(await api.post('/api/auth/login',{data:{email,password}}),'sign in '+email);
 return api;
}

export async function upload(api,file,name,width=2400){
 const bytes=await sharp(file).rotate().resize({width,height:width,fit:'inside',withoutEnlargement:true}).jpeg({quality:88}).toBuffer();
 const result=await ok(await api.put('/api/upload?name='+encodeURIComponent(name),{headers:{'Content-Type':'image/jpeg','X-Upload-Id':crypto.randomUUID()},data:bytes}),'upload '+name);
 return result.entry.id;
}

export function photo(slot){
 const dir=join(media,'photos'),files=existsSync(dir)?readdirSync(dir):[];
 const name=slot==='R1-faded'?files.find(file=>file.startsWith('R1-faded')):files.find(file=>file.startsWith(slot+'-')&&!file.includes('faded'));
 if(!name)throw Error('Missing photo '+slot+' in '+dir);return join(dir,name);
}

// The owner (Alex) and a household member (Jamie) who contributes to the family album.
export async function seedFamily(url,{album='Our family',owner:ownerPhotos,jamie:jamiePhotos,stars=[],extra=[],member={email:'jamie@example.test',name:'Jamie'}}){
 const setup=await request.newContext({baseURL:url,extraHTTPHeaders:headers});
 await ok(await setup.post('/api/auth/setup',{data:{email:'alex@example.test',password:'alex-sample-password',setupToken}}),'setup');
 await setup.patch('/api/profile',{data:{displayName:'Alex'}});
 const created=await ok(await setup.post('/api/users',{data:{email:member.email,displayName:member.name,role:'MEMBER'}}),'create '+member.name);
 await setup.post('/api/users',{data:{email:'sam@example.test',displayName:'Sam',role:'MEMBER'}});
 await setup.dispose();
 const owner=await session(url,'alex@example.test','alex-sample-password');
 const jamie=await session(url,member.email,created.temporaryPassword);
 await ok(await jamie.post('/api/auth/password',{data:{currentPassword:created.temporaryPassword,newPassword:'member-sample-password'}}),member.name+' password');
 // A readable handle in share sheets instead of the generated one (best effort).
 await jamie.patch('/api/profile',{data:{displayName:member.name,username:member.name.toLowerCase()}}).catch(()=>{});
 const ids={};
 for(const [slot,name] of extra)ids[slot]=await upload(owner,photo(slot),name);
 const albumId=(await ok(await owner.post('/api/albums',{data:{title:album}}),'album')).album.id;
 for(const [slot,name] of ownerPhotos){ids[slot]=await upload(owner,photo(slot),name);await ok(await owner.post(`/api/albums/${albumId}/items`,{data:{entryId:ids[slot]}}),'add '+slot);}
 await ok(await owner.put(`/api/albums/${albumId}/grants`,{data:{userId:created.id??created.user?.id,permission:'CONTRIBUTE',allowDownload:true}}),'grant '+member.name);
 for(const [slot,name] of jamiePhotos){ids[slot]=await upload(jamie,photo(slot),name);await ok(await jamie.post(`/api/albums/${albumId}/items`,{data:{entryId:ids[slot]}}),'Jamie adds '+slot);}
 for(const slot of stars){const who=jamiePhotos.some(([s])=>s===slot)?jamie:owner;const res=await who.put(`/api/entries/${ids[slot]}/favourite`,{data:{favourite:true}});if(!res.ok())console.warn('star',slot,res.status(),await res.text());}
 await owner.dispose();await jamie.dispose();
 return {albumId,ids};
}

// Wait until the server has made previews for every photo, so tiles and stories show real images.
export async function waitForPreviews(page,url,count,timeout=120000){
 const started=Date.now();
 while(Date.now()-started<timeout){
  const ready=await page.evaluate(async base=>{const r=await fetch(base+'/api/library-feed?limit=100',{headers:{'X-Openbacky':'1'}});if(!r.ok)return -1;const j=await r.json();return (j.entries||[]).filter(e=>e.preview_status==='ready'||e.previewStatus==='ready'||e.thumbnail_ready||e.preview?.status==='ready').length;},url).catch(()=>-1);
  if(ready>=count)return ready;await page.waitForTimeout(1500);
 }
 return -1;
}

// A small coral ring where each tap lands, so viewers can follow the interaction.
export const tapRing=`(()=>{const style=document.createElement('style');style.textContent='.mv-tap{position:fixed;z-index:2147483647;width:44px;height:44px;margin:-22px 0 0 -22px;border-radius:50%;border:3px solid #ff8566;background:rgba(255,133,102,.2);pointer-events:none;animation:mv-tap .55s ease-out forwards}@keyframes mv-tap{from{transform:scale(.4);opacity:1}to{transform:scale(1.25);opacity:0}}';addEventListener('DOMContentLoaded',()=>document.head.append(style));addEventListener('pointerdown',e=>{const ring=document.createElement('div');ring.className='mv-tap';ring.style.left=e.clientX+'px';ring.style.top=e.clientY+'px';document.body.append(ring);setTimeout(()=>ring.remove(),700);},true);})()`;

// Record the page with a CDP screencast: sharp device-pixel frames, then constant-rate H.264.
export async function recorder(context,page){
 const cdp=await context.newCDPSession(page);let frames=[];
 cdp.on('Page.screencastFrame',async({data,metadata,sessionId})=>{frames.push({data,t:metadata.timestamp});try{await cdp.send('Page.screencastFrameAck',{sessionId});}catch{}});
 return {
  async start(){frames=[];await cdp.send('Page.startScreencast',{format:'jpeg',quality:92,everyNthFrame:1});},
  async stop(name,hold=0.6){
   const ended=Date.now()/1000;await cdp.send('Page.stopScreencast');
   // Static screens send no frames, so the last frame lasts until the recording stopped.
   const last=frames.at(-1);if(last&&Math.abs(ended-last.t)<120)hold=Math.max(0.04,ended-last.t);
   const dir=join(out,'frames',name);rmSync(dir,{recursive:true,force:true});mkdirSync(dir,{recursive:true});
   const lines=[];frames.forEach((frame,i)=>{const file=join(dir,String(i).padStart(5,'0')+'.jpg');writeFileSync(file,Buffer.from(frame.data,'base64'));const next=frames[i+1]?.t??frame.t+hold;lines.push(`file '${file}'`,`duration ${Math.max(0.001,next-frame.t).toFixed(4)}`);});
   lines.push(`file '${join(dir,String(frames.length-1).padStart(5,'0')+'.jpg')}'`);
   writeFileSync(join(dir,'list.txt'),lines.join('\n'));
   mkdirSync(join(media,'clips'),{recursive:true});
   const target=join(media,'clips',name+'.mp4');
   const run=Bun.spawnSync(['ffmpeg','-y','-loglevel','error','-f','concat','-safe','0','-i',join(dir,'list.txt'),'-vf','fps=30,scale=1080:1920:flags=lanczos,format=yuv420p','-c:v','libx264','-crf','14','-preset','slow','-movflags','+faststart',target]);
   if(run.exitCode!==0)throw Error(run.stderr.toString());
   console.log(`Recorded ${name}: ${frames.length} frames`);return target;
  },
 };
}

// Phone-shaped capture: 9:16 at 1080 × 1920 device pixels, Dark ink and coral.
export async function phoneContext(browser,extra={},theme=process.env.CAPTURE_THEME||'ink'){
 const context=await browser.newContext({viewport:{width:405,height:720},deviceScaleFactor:8/3,isMobile:true,hasTouch:true,serviceWorkers:'block',...extra});
 await context.addInitScript(id=>{try{localStorage.setItem('openbacky.theme',id)}catch{}},theme);
 await context.addInitScript(tapRing);
 return context;
}
