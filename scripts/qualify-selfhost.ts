import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdtempSync,readFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import sharp from 'sharp';
import {createHash} from 'node:crypto';
import {chromium,webkit,expect} from '@playwright/test';

const phase=process.argv[2]||'initial',base=process.argv[3]||'http://127.0.0.1:8193';
if(!['initial','restart','restore'].includes(phase)||new URL(base).hostname!=='127.0.0.1')throw Error('Qualification requires initial|restart|restore and an isolated loopback URL.');
const partialId='d2f6275c-3784-44e7-9b4b-8daf779da7b6',digest=(bytes:string)=>createHash('sha256').update(bytes).digest('hex');
const email='container-smoke@example.test',password='container-smoke-fixture-password';
const headers={'X-Openbacky':'1','Connection':'close'},fileId='b347eeb1-a3d5-4f56-8416-cbd67d6fcfa1',payload='openBacky container persistence';
let cookie='';
const pass=(name:string)=>console.log('PASS '+name);
async function api(path:string,options:RequestInit={}){return fetch(base+'/api'+path,{...options,headers:{...headers,...(cookie?{Cookie:cookie}:{}),...options.headers}});}
async function json(path:string,data:unknown){return api(path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)});}
await expect.poll(async()=>{try{return(await api('/health')).status;}catch{return 0;}},{timeout:30000}).toBe(200);pass('container health');
const ready=await(await api('/ready')).json();assert(ready.ready&&ready.database&&ready.decoders.ffmpeg&&ready.decoders.pdftoppm);pass('SQLite and bundled decoders ready');
assert.equal((await api('/entries')).status,401);pass('anonymous library rejected');
if(phase==='initial'){
 assert.equal((await(await api('/auth/status')).json()).setupRequired,true,'Refusing to seed an existing instance.');
 const browser=await chromium.launch();
 try{
  const page=await browser.newPage();await page.goto(base);
  await page.getByLabel('Setup key').fill('selfhost-test-fixture-only');await page.getByLabel('Email',{exact:true}).fill(email);await page.getByLabel('Password',{exact:true}).fill(password);
  await page.getByRole('button',{name:'Create your space'}).click();await expect(page.getByRole('heading',{name:'Photos',level:1})).toBeVisible();pass('owner setup in container browser');
 }finally{await browser.close();}
}
const login=await json('/auth/login',{email,password});assert.equal(login.status,200);cookie=login.headers.get('set-cookie')!.split(';')[0];const actor=(await login.json()).user;pass('password sign in');
const avatar=await sharp({create:{width:96,height:96,channels:3,background:'#346185'}}).png().toBuffer();
if(phase==='initial')assert.equal((await api('/profile/avatar',{method:'PUT',headers:{'Content-Type':'image/png'},body:avatar})).status,200);
const savedAvatar=await api('/avatars/'+actor.id);assert.equal(savedAvatar.status,200);assert.deepEqual(Buffer.from(await savedAvatar.arrayBuffer()),avatar);pass('avatar bytes verified after '+phase);
if(phase==='initial'){
 const upload=()=>api('/upload?name=container-note.txt',{method:'PUT',headers:{'X-Upload-Id':fileId,'Content-Type':'text/plain'},body:payload});
 assert.equal((await upload()).status,201);assert.equal((await upload()).status,200);pass('upload and idempotent retry');
 assert.equal((await api('/entries/'+fileId,{method:'DELETE'})).status,200);assert.equal((await api('/entries/'+fileId+'/download')).status,404);assert.equal((await json('/trash/'+fileId+'/restore',{})).status,200);assert.equal(await(await api('/entries/'+fileId+'/download')).text(),payload);pass('trash hides bytes and restore preserves original');
 const member=await json('/users',{email:'container-member@example.test'});assert.equal(member.status,201);const account=await member.json(),ownerCookie=cookie;
 try{const signed=await json('/auth/login',{email:'container-member@example.test',password:account.temporaryPassword});assert.equal(signed.status,200);cookie=signed.headers.get('set-cookie')!.split(';')[0];const changed=await json('/auth/password',{currentPassword:account.temporaryPassword,newPassword:'container-member-fixture-password'});assert.equal(changed.status,200);cookie=changed.headers.get('set-cookie')!.split(';')[0];assert.equal((await api('/entries/'+fileId+'/download')).status,404);assert(!(await(await api('/entries?connector=all')).json()).entries.some((e:any)=>e.id===fileId));pass('household account cannot read another private original');}finally{cookie=ownerCookie;}
 const range=await api('/entries/'+fileId+'/download',{headers:{Range:'bytes=0-8'}});assert.equal(range.status,206);assert.equal(await range.text(),'openBacky');pass('byte range download');
 const share=await json('/shares',{entryId:fileId,hours:1});assert.equal(share.status,201);const link=await share.json(),token=link.path.split('/').at(-1);
 assert.equal((await fetch(base+'/api/public/'+token+'/download')).status,200);assert.equal((await api('/shares/'+link.id,{method:'DELETE'})).status,200);assert.equal((await fetch(base+'/api/public/'+token)).status,404);pass('public download and immediate revocation');
 const directory=mkdtempSync(join(tmpdir(),'openbacky-container-smoke-'));
 try{
  const png=await sharp({create:{width:640,height:400,channels:3,background:'#348571'}}).png().toBuffer();
  execFileSync('ffmpeg',['-hide_banner','-loglevel','error','-f','lavfi','-i','color=c=blue:s=640x360:d=1','-c:v','libx264','-pix_fmt','yuv420p','-y',join(directory,'fixture.mp4')]);
  const content='BT /F1 24 Tf 40 150 Td (Synthetic preview) Tj ET',objects=['<< /Type /Catalog /Pages 2 0 R >>','<< /Type /Pages /Kids [3 0 R] /Count 1 >>','<< /Type /Page /Parent 2 0 R /MediaBox [0 0 400 200] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>','<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',`<< /Length ${content.length} >>\nstream\n${content}\nendstream`];
  let pdf='%PDF-1.4\n';const offsets:number[]=[];for(let i=0;i<objects.length;i++){offsets.push(Buffer.byteLength(pdf));pdf+=`${i+1} 0 obj\n${objects[i]}\nendobj\n`;}const start=Buffer.byteLength(pdf);pdf+='xref\n0 6\n0000000000 65535 f \n'+offsets.map(n=>String(n).padStart(10,'0')+' 00000 n \n').join('')+`trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${start}\n%%EOF`;
  for(const [name,mime,bytes] of [['container-photo.png','image/png',png],['container-video.mp4','video/mp4',readFileSync(join(directory,'fixture.mp4'))],['container-document.pdf','application/pdf',Buffer.from(pdf)]] as const){
   const response=await api('/upload?name='+name,{method:'PUT',headers:{'X-Upload-Id':crypto.randomUUID(),'Content-Type':mime},body:bytes});assert.equal(response.status,201);const id=(await response.json()).entry.id;
   await expect.poll(async()=>{const thumb=await api('/entries/'+id+'/thumbnail?variant=viewer');return thumb.status===200&&thumb.headers.get('content-type')==='image/webp'&&!thumb.headers.has('x-preview-fallback');},{timeout:30000}).toBe(true);pass('container generates '+mime+' preview');
  }
 }finally{rmSync(directory,{recursive:true,force:true});}
}
if(phase==='initial'){
 const started=await json('/uploads',{id:partialId,name:'restored-partial.txt',size:11,mime:'text/plain'});assert.equal(started.status,201);
 const part=await api('/uploads/'+partialId,{method:'PATCH',headers:{'Content-Type':'application/octet-stream','Upload-Offset':'0','Upload-Checksum':digest('hello ')},body:'hello '});assert.equal(part.status,200);assert.equal((await part.json()).offset,6);pass('durable unfinished upload remains invisible');
 assert(!(await(await api('/entries?connector=all')).json()).entries.some((e:any)=>e.id===partialId));
}
if(phase==='restore'){
 const resumed=await api('/uploads/'+partialId,{method:'PATCH',headers:{'Content-Type':'application/octet-stream','Upload-Offset':'6','Upload-Checksum':digest('world')},body:'world'});assert.equal(resumed.status,200);
 assert.equal((await json('/uploads/'+partialId+'/complete',{})).status,200);assert.equal(await(await api('/entries/'+partialId+'/download')).text(),'hello world');pass('restored upload resumes verified offset and completes once');
}
assert.equal(await(await api('/entries/'+fileId+'/download')).text(),payload);pass(phase==='initial'?'full original download':'original bytes survive '+phase);
if(phase!=='initial'){const entries=(await(await api('/entries?connector=all&view=recent')).json()).entries;for(const name of ['container-photo.png','container-video.mp4','container-document.pdf']){const entry=entries.find((item:any)=>item.name===name);assert(entry);await expect.poll(async()=>{const preview=await api('/entries/'+entry.id+'/thumbnail?variant=viewer');return preview.status===200&&preview.headers.get('content-type')==='image/webp'&&!preview.headers.has('x-preview-fallback');},{timeout:30000}).toBe(true);}pass('image/video/PDF previews available after '+phase);}
for(const [name,engine,viewport] of [['desktop',chromium,{width:1280,height:900}],['mobile',webkit,{width:390,height:844}]] as const){
 const browser=await engine.launch();try{const context=await browser.newContext({viewport,isMobile:name==='mobile',hasTouch:name==='mobile',serviceWorkers:'block'});const page=await context.newPage();
  const response=await context.request.post(base+'/api/auth/login',{headers,data:{email,password}});assert.equal(response.status(),200);await page.goto(base+'/library');
  await expect(page.getByRole('button',{name:'Preview container-photo.png',exact:true})).toBeVisible();const photo=page.getByRole('button',{name:'Preview container-photo.png',exact:true});if(name==='mobile')await photo.tap();else await photo.click();await expect(page.getByRole('button',{name:'Close preview',exact:true})).toBeVisible();
  await page.getByRole('button',{name:'Close preview',exact:true}).click();assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  pass(name+' container library and image viewer');
 }finally{await browser.close();}
}
assert.equal((await api('/auth/logout',{method:'POST'})).status,200);assert.equal((await api('/entries')).status,401);pass('logout invalidates session');
