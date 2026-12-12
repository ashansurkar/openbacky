import { test,describe,beforeAll as before,afterAll as after } from 'bun:test';
import assert from 'node:assert/strict';
import { spawn,execFileSync } from 'node:child_process';
import { mkdtempSync,readFileSync,writeFileSync,existsSync,rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { randomUUID } from 'node:crypto';
import { Database } from 'bun:sqlite';
import sharp from 'sharp';

const directory=mkdtempSync(join(tmpdir(),'openbacky-users-media-'));
let child,base,admin,adminId,alice,bob,aliceId,bobId,imageFile,imageBytes,videoBytes,pdfBytes;
async function api(path,{method='GET',data,cookie=admin,upload}={}){
  const response=await fetch(base+'/api'+path,{method,headers:{'X-Openbacky':'1',...(cookie?{Cookie:cookie}:{}),...(upload?{'X-Upload-Id':randomUUID(),'Content-Type':upload.mime}:{'Content-Type':'application/json'})},body:upload?upload.bytes:data===undefined?undefined:JSON.stringify(data)});
  const text=await response.text();let value;try{value=JSON.parse(text);}catch{value=text;}return {status:response.status,value,headers:response.headers};
}
async function waitThumbnail(id,size:number|string=320,cookie=alice){
  const deadline=Date.now()+20000;
  while(Date.now()<deadline){const response=await fetch(base+'/api/entries/'+id+'/thumbnail?'+(typeof size==='string'?'variant=':'size=')+size,{headers:{Cookie:cookie}});if(response.status===200&&!response.headers.get('x-preview-fallback'))return Buffer.from(await response.arrayBuffer());assert.ok([200,202].includes(response.status),await response.text());await new Promise(resolve=>setTimeout(resolve,100));}
  throw new Error('Thumbnail generation timed out.');
}
function pdf(){
  const content='BT /F1 24 Tf 40 150 Td (openBacky preview) Tj ET';
  const objects=['<< /Type /Catalog /Pages 2 0 R >>','<< /Type /Pages /Kids [3 0 R] /Count 1 >>','<< /Type /Page /Parent 2 0 R /MediaBox [0 0 400 200] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>','<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',`<< /Length ${content.length} >>\nstream\n${content}\nendstream`];
  let output='%PDF-1.4\n';const offsets=[0];for(let i=0;i<objects.length;i++){offsets.push(Buffer.byteLength(output));output+=`${i+1} 0 obj\n${objects[i]}\nendobj\n`;}const start=Buffer.byteLength(output);output+='xref\n0 6\n0000000000 65535 f \n'+offsets.slice(1).map(offset=>String(offset).padStart(10,'0')+' 00000 n \n').join('')+`trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${start}\n%%EOF`;return Buffer.from(output);
}
before(async()=>{
  imageBytes=await sharp({create:{width:1000,height:600,channels:3,background:'#2a6be8'}}).png().toBuffer();pdfBytes=pdf();
  execFileSync('ffmpeg',['-hide_banner','-loglevel','error','-f','lavfi','-i','color=c=blue:s=800x450:d=1','-c:v','libx264','-pix_fmt','yuv420p','-y',join(directory,'fixture.mp4')],{timeout:15000});videoBytes=readFileSync(join(directory,'fixture.mp4'));
  child=spawn(process.execPath,['server/index.ts'],{env:{...process.env,PORT:'0',HOST:'127.0.0.1',DATA_DIR:directory,SETUP_TOKEN:'user-media-setup-long-enough-key',OPENBACKY_ADAPTIVE_VIDEO:'1'},stdio:['ignore','pipe','pipe']});
  await new Promise((resolve,reject)=>{let logs='';const timer=setTimeout(()=>reject(new Error(logs)),10000);child.stderr.on('data',data=>logs+=data);child.stdout.on('data',data=>{logs+=data;const match=/listening on 127.0.0.1:(\d+)/.exec(String(data));if(match){base='http://127.0.0.1:'+match[1];clearTimeout(timer);resolve();}});child.once('exit',code=>{clearTimeout(timer);reject(new Error('Startup failed '+code+' '+logs));});});
  const response=await api('/auth/setup',{method:'POST',data:{email:'admin@example.com',password:'administrator-password',setupToken:'user-media-setup-long-enough-key'}});assert.equal(response.status,200);admin=response.headers.get('set-cookie').split(';')[0];adminId=response.value.user.id;
});
after(async()=>{if(child&&child.exitCode===null)await new Promise(resolve=>{child.once('exit',resolve);child.kill('SIGTERM');});rmSync(directory,{recursive:true,force:true});});

describe('private accounts, administrator controls and real media processing',()=>{
  test('original cache validators follow stored bytes and authorized requests',async()=>{
    const saved=await api('/upload?name=original-cache.png',{method:'PUT',upload:{bytes:imageBytes,mime:'image/png'}}),id=saved.value.entry.id;
    const path=base+'/api/entries/'+id,headers={Cookie:admin,'X-Openbacky-Viewer':'photo'};
    const first=await fetch(path+'/download',{headers}),tag=first.headers.get('etag');
    assert.deepEqual(Buffer.from(await first.arrayBuffer()),imageBytes);
    assert.match(tag,/^"original-[a-f0-9]{64}"$/);assert.equal(first.headers.get('x-original-cache'),'private');
    const conditional={...headers,'If-None-Match':tag};
    assert.equal((await fetch(path+'/download',{method:'HEAD',headers:conditional})).status,304);
    assert.equal((await fetch(path+'/download',{method:'HEAD',headers:{...conditional,Cookie:''}})).status,401);
    const ranged=await fetch(path+'/download',{headers:{...conditional,Range:'bytes=0-3'}});
    assert.equal(ranged.status,206);assert.equal(ranged.headers.get('x-original-cache'),null);assert.equal((await ranged.arrayBuffer()).byteLength,4);
    const changed=Buffer.from(imageBytes);changed[changed.length-1]^=1;writeFileSync(join(directory,'blobs',id),changed);
    const next=await fetch(path+'/download',{method:'HEAD',headers:conditional});assert.equal(next.status,200);assert.notEqual(next.headers.get('etag'),tag);
    assert.equal((await fetch(path+'/fingerprint',{headers:{Cookie:admin,'X-Openbacky-Viewer':'local'}})).status,409);
    assert.equal((await api('/entries/'+id,{method:'DELETE'})).status,200);
    assert.equal((await fetch(path+'/download',{method:'HEAD',headers:conditional})).status,404);
    assert.equal((await api('/trash/'+id,{method:'DELETE'})).status,200);
  });
  test('completed camera uploads get both previews while another upload session stays unfinished',async()=>{
    const saved=randomUUID(),pending=randomUUID();
    for(const [id,name] of [[saved,'Saved camera.png'],[pending,'Unfinished camera.png']]){
      assert.equal((await api('/uploads',{method:'POST',data:{id,name,mime:'image/png',size:imageBytes.length}})).status,201);
    }
    const checksum=new Bun.CryptoHasher('sha256').update(imageBytes).digest('hex');
    const part=await fetch(base+'/api/uploads/'+saved,{method:'PATCH',headers:{Cookie:admin,'X-Openbacky':'1','Upload-Offset':'0','Upload-Checksum':checksum},body:imageBytes});
    assert.equal(part.status,200);
    assert.equal((await api('/uploads/'+saved+'/complete',{method:'POST',data:{}})).status,200);
    for(const variant of ['library','viewer'])assert.equal((await sharp(await waitThumbnail(saved,variant,admin)).metadata()).format,'webp');
    assert.equal((await api('/entries/'+saved+'/media')).value.status,'ready');
    assert.deepEqual((await api('/uploads?library=pending')).value.pending.map(upload=>upload.id),[pending]);
    assert.equal((await api('/entries/'+pending+'/download')).status,404);
    assert.equal((await api('/uploads/'+pending,{method:'DELETE'})).status,200);
    assert.equal((await api('/entries/'+saved,{method:'DELETE'})).status,200);
    assert.equal((await api('/trash/'+saved,{method:'DELETE'})).status,200);
  });
  test('restoring a trashed pending photo resumes real preview processing without changing the original',async()=>{
    const id=randomUUID(),bytes=await sharp({create:{width:300,height:200,channels:3,background:'#348571'}}).png().toBuffer(),database=new Database(join(directory,'openbacky.sqlite'));
    // Start with a queued job that the polling worker cannot claim while the entry is trashed.
    writeFileSync(join(directory,'blobs',id),bytes,{mode:0o600});
    database.prepare("INSERT INTO entries(id,owner,name,kind,size,mime,created,modified,deleted_at,trash_root) VALUES(?,?,'restored-preview.png','file',?,'image/png',1,1,1,?)").run(id,adminId,bytes.length,id);
    database.prepare("INSERT INTO media_jobs(entry_id,status) VALUES(?,'pending')").run(id);database.close();
    assert.equal((await api('/entries/'+id+'/thumbnail')).status,404);
    assert.equal((await api('/trash/'+id+'/restore',{method:'POST',cookie:''})).status,401);
    assert.equal((await api('/trash/'+id+'/restore',{method:'POST'})).status,200);
    const preview=await waitThumbnail(id,'viewer',admin);assert.equal((await sharp(preview).metadata()).format,'webp');
    assert.equal((await api('/entries/'+id+'/media')).value.status,'ready');
    const original=await fetch(base+'/api/entries/'+id+'/download',{headers:{Cookie:admin}});assert.equal(original.status,200);assert.deepEqual(Buffer.from(await original.arrayBuffer()),bytes);
    assert.equal((await api('/entries/'+id,{method:'DELETE'})).status,200);assert.equal((await api('/trash/'+id+'/restore',{method:'POST'})).status,200);assert.deepEqual(await waitThumbnail(id,'viewer',admin),preview);assert.equal((await api('/entries/'+id+'/media')).value.status,'ready');
    assert.equal((await api('/entries/'+id,{method:'DELETE'})).status,200);assert.equal((await api('/trash/'+id,{method:'DELETE'})).status,200);
  });
  test('first user is admin; members must replace temporary passwords',async()=>{
    assert.equal((await api('/auth/status')).value.user.role,'ADMIN');
    const a=await api('/users',{method:'POST',data:{email:'alice@example.com'}});assert.equal(a.status,201);aliceId=a.value.id;
    const b=await api('/users',{method:'POST',data:{email:'bob@example.com'}});assert.equal(b.status,201);bobId=b.value.id;
    const logA=await api('/auth/login',{method:'POST',cookie:'',data:{email:'alice@example.com',password:a.value.temporaryPassword}});alice=logA.headers.get('set-cookie').split(';')[0];assert.equal(logA.value.user.mustChangePassword,true);
    assert.equal((await api('/entries',{cookie:alice})).status,403);
    const changed=await api('/auth/password',{method:'POST',cookie:alice,data:{currentPassword:a.value.temporaryPassword,newPassword:'alice-personal-password'}});assert.equal(changed.status,200);const oldAlice=alice;alice=changed.headers.get('set-cookie').split(';')[0];assert.equal(changed.value.user.role,'MEMBER');assert.equal((await api('/entries',{cookie:oldAlice})).status,401);
    const logB=await api('/auth/login',{method:'POST',cookie:'',data:{email:'bob@example.com',password:b.value.temporaryPassword}});bob=logB.headers.get('set-cookie').split(';')[0];
    const changedB=await api('/auth/password',{method:'POST',cookie:bob,data:{currentPassword:b.value.temporaryPassword,newPassword:'bob-personal-password'}});bob=changedB.headers.get('set-cookie').split(';')[0];
    assert.equal((await api('/auth/setup',{method:'POST',cookie:'',data:{password:'anything'}})).status,409);
    assert.equal((await api('/users',{cookie:alice})).status,403);
    assert.equal((await api('/users',{method:'POST',cookie:alice,data:{email:'evil@example.com',role:'ADMIN'}})).status,403);
    assert.equal((await api('/connectors/verify',{method:'POST',cookie:alice,data:{}})).status,403);
  });
  test('isolates filenames, downloads, previews, mutations and admin scopes',async()=>{
    const result=await api('/upload?name=private.png',{method:'PUT',cookie:alice,upload:{bytes:imageBytes,mime:'image/png'}});assert.equal(result.status,201);imageFile=result.value.entry;
    assert.equal((await api('/entries?q=private',{cookie:bob})).value.entries.length,0);
    for(const suffix of ['/download','/thumbnail','/media','/playback'])assert.equal((await api('/entries/'+imageFile.id+suffix,{cookie:bob})).status,404,suffix);
    assert.equal((await api('/entries/'+imageFile.id,{method:'DELETE',cookie:bob})).status,404);
    assert.equal((await api('/entries/'+imageFile.id,{method:'PATCH',cookie:bob,data:{name:'stolen.png'}})).status,404);
    assert.equal((await api('/entries?space='+aliceId,{cookie:bob})).status,403);
    assert.equal((await api('/entries?space='+aliceId)).value.entries[0].id,imageFile.id);
    assert.equal((await api('/entries/'+imageFile.id+'/download?space='+aliceId)).status,200);
    assert.equal((await api('/entries/'+imageFile.id+'/thumbnail',{cookie:''})).status,401);
  });
  test('shares privately by username and revokes recipient access immediately',async()=>{
    assert.equal((await api('/profile',{method:'PATCH',cookie:alice,data:{displayName:'Alice',username:'alice.family'}})).status,200);assert.equal((await api('/profile',{method:'PATCH',cookie:bob,data:{displayName:'Bob',username:'bob.family'}})).status,200);
    const household=await api('/recipients?scope=household',{cookie:alice});assert.equal(household.status,200);assert.deepEqual(household.value.recipients.map(item=>item.id).sort(),[adminId,bobId].sort());assert.ok(!JSON.stringify(household.value).includes('@example.com'));assert.equal((await api('/recipients?scope=household',{cookie:''})).status,401);
    const found=await api('/recipients?q=%40bob',{cookie:alice});assert.deepEqual(found.value.recipients.map(item=>item.username),['bob.family']);assert.equal(found.value.guestSupported,false);assert.equal(found.value.recipients[0].email,'bob@example.com');
    const byEmail=await api('/recipients?q=bob@example.com',{cookie:alice});assert.deepEqual(byEmail.value.recipients.map(item=>[item.username,item.matchedBy]),[['bob.family','email']]);assert.equal(byEmail.value.recipients[0].email,'bob@example.com');
    const created=await api('/recipient-shares',{method:'POST',cookie:alice,data:{entryId:imageFile.id,username:'BOB.FAMILY',allowDownload:false,hours:1}});assert.equal(created.status,201);assert.ok(created.value.expiresAt>Date.now());const grant=created.value.id;
    const received=(await api('/recipient-shares?direction=received',{cookie:bob})).value.shares[0],sent=(await api('/recipient-shares?direction=sent',{cookie:alice})).value.shares[0];assert.equal(received.id,grant);assert.equal(received.person.household,true);assert.equal(sent.person.household,true);assert.equal((await api('/received/'+grant,{cookie:bob})).value.name,'private.png');assert.equal((await api('/received/'+grant+'/download',{cookie:bob})).status,403);assert.equal((await api('/received/'+grant,{cookie:admin})).status,404);
    const database=new Database(join(directory,'openbacky.sqlite'));database.prepare('UPDATE recipient_shares SET expires_at=1 WHERE id=?').run(grant);database.close();assert.equal((await api('/received/'+grant,{cookie:bob})).status,404);assert.equal((await api('/recipient-shares?direction=received',{cookie:bob})).value.shares.length,0);
    assert.equal((await api('/recipient-shares/'+grant,{method:'PATCH',cookie:alice,data:{hours:0,allowDownload:true}})).value.expiresAt,null);assert.equal((await api('/received/'+grant+'/download',{cookie:bob})).status,200);assert.equal((await api('/recipient-shares/'+grant,{method:'PATCH',cookie:alice,data:{hours:2}})).status,400);
    const address=base+'/api/received/'+grant+'/download',viewerHeaders={Cookie:bob,'X-Openbacky-Viewer':'photo'};
    const tag=(await fetch(address,{method:'HEAD',headers:viewerHeaders})).headers.get('etag');
    const conditional={...viewerHeaders,'If-None-Match':tag};assert.equal((await fetch(address,{method:'HEAD',headers:conditional})).status,304);
    assert.equal((await api('/recipient-shares/'+grant,{method:'DELETE',cookie:bob})).status,404);assert.equal((await api('/recipient-shares/'+grant,{method:'DELETE',cookie:alice})).status,200);assert.equal((await api('/received/'+grant,{cookie:bob})).status,404);
    assert.equal((await fetch(address,{method:'HEAD',headers:conditional})).status,404);
  });
  test('preview downloads enforce share permissions and keep uploaded metadata',async()=>{
    await waitThumbnail(imageFile.id,'viewer');
    const denied=await api('/shares',{method:'POST',cookie:alice,data:{entryId:imageFile.id,hours:1,allowDownload:false}}),root='/public/'+denied.value.path.split('/').at(-1);
    assert.equal((await api(root+'/download?quality=preview',{cookie:''})).status,403);
    const allowed=await api('/shares',{method:'POST',cookie:alice,data:{entryId:imageFile.id,hours:1,allowDownload:true}}),allowedRoot='/public/'+allowed.value.path.split('/').at(-1);
    const result=await api(allowedRoot+'/download?quality=preview',{cookie:'',method:'HEAD'});
    assert.equal(result.status,200);assert.equal(result.headers.get('content-type'),'image/webp');assert.match(result.headers.get('content-disposition'),/preview.webp/);
    const info=await api(allowedRoot+'/media',{cookie:''});assert.equal(info.value.created,imageFile.created);assert.equal(info.value.mime,'image/png');
    await api('/shares/'+allowed.value.id,{method:'DELETE',cookie:alice});
    assert.equal((await api(allowedRoot+'/download?quality=preview',{cookie:''})).status,404);
  });
  test('sorted Library pages apply ordering before pagination',async()=>{
    const folder=(await api('/folders',{method:'POST',cookie:alice,data:{name:'Sort fixture'}})).value.entry;
    for(const name of ['z.png','a.png'])assert.equal((await api('/upload?parent='+folder.id+'&name='+name,{method:'PUT',cookie:alice,upload:{bytes:imageBytes,mime:'image/png'}})).status,201);
    const path='/entries?parent='+folder.id+'&sort=name&limit=1',first=await api(path+'&direction=asc',{cookie:alice});assert.equal(first.status,200);assert.equal(first.value.entries[0].name,'a.png');assert.ok(first.value.nextCursor);
    const next=await api(path+'&direction=asc&cursor='+encodeURIComponent(first.value.nextCursor),{cookie:alice});assert.equal(next.status,200);assert.equal(next.value.entries[0].name,'z.png');assert.equal(next.value.nextCursor,null);assert.equal((await api(path+'&direction=desc&cursor='+encodeURIComponent(first.value.nextCursor),{cookie:alice})).status,400);
    assert.equal((await api('/entries/'+first.value.entries[0].id+'/media',{cookie:alice})).value.libraryPath,'OpenBacky / Sort fixture / a.png');
    assert.equal((await api('/entries/'+first.value.entries[0].id+'/media',{cookie:bob})).value.libraryPath,undefined);
  });
  test('creates library and viewer WebP derivatives, regenerates cache and protects shared thumbnails',async()=>{
    const library=await sharp(await waitThumbnail(imageFile.id,'library')).metadata(),album=await sharp(await waitThumbnail(imageFile.id,'album')).metadata(),viewer=await sharp(await waitThumbnail(imageFile.id,'viewer')).metadata();
    assert.deepEqual([library.format,library.width,library.height],['webp',420,252]);assert.deepEqual([album.format,album.width,album.height],['webp',420,252]);assert.deepEqual([viewer.width,viewer.height],[1000,600]);
    const privateImage=await api('/entries/'+imageFile.id+'/thumbnail?variant=viewer',{cookie:alice});assert.match(privateImage.headers.get('cache-control'),/private, no-store/);assert.equal(privateImage.headers.get('vary'),'Cookie');assert.equal(privateImage.headers.get('x-preview-layout'),'uncropped');assert.match(privateImage.headers.get('x-preview-focal'),/^\d+(\.\d+)?,\d+(\.\d+)?$/);
    const conditionalPath=base+'/api/entries/'+imageFile.id+'/thumbnail?variant=viewer',validator=privateImage.headers.get('etag');
    const unchanged=await fetch(conditionalPath,{headers:{Cookie:alice,'If-None-Match':validator}});assert.equal(unchanged.status,304);assert.equal((await unchanged.arrayBuffer()).byteLength,0);assert.equal(unchanged.headers.get('x-preview-cache'),'private');
    assert.equal((await fetch(conditionalPath,{headers:{Cookie:bob,'If-None-Match':validator}})).status,404);
    assert.equal((await fetch(conditionalPath,{headers:{'If-None-Match':validator}})).status,401);
    rmSync(join(directory,'thumbnails',imageFile.id),{recursive:true});
    assert.equal((await api('/entries/'+imageFile.id+'/thumbnail?size=320',{cookie:alice})).status,202);
    assert.equal((await sharp(await waitThumbnail(imageFile.id)).metadata()).width,420);
    const share=await api('/shares',{method:'POST',cookie:alice,data:{entryId:imageFile.id,hours:1}});const token=share.value.path.split('/').at(-1);
    const recipient=await api('/recipient-shares',{method:'POST',cookie:alice,data:{entryId:imageFile.id,username:'bob.family',allowDownload:false,hours:1}}),receivedPath=base+'/api/received/'+recipient.value.id+'/thumbnail';
    const receivedImage=await fetch(receivedPath,{headers:{Cookie:bob}}),receivedEtag=receivedImage.headers.get('etag');assert.equal(receivedImage.status,200);await receivedImage.arrayBuffer();
    assert.equal((await fetch(receivedPath,{headers:{Cookie:bob,'If-None-Match':receivedEtag}})).status,304);
    assert.equal((await fetch(receivedPath,{headers:{Cookie:alice,'If-None-Match':receivedEtag}})).status,404);
    await api('/recipient-shares/'+recipient.value.id,{method:'DELETE',cookie:alice});assert.equal((await fetch(receivedPath,{headers:{Cookie:bob,'If-None-Match':receivedEtag}})).status,404);
    const publicImage=await fetch(base+'/api/public/'+token+'/thumbnail');assert.equal(publicImage.status,200);assert.match(publicImage.headers.get('cache-control'),/no-store/);assert.equal((await fetch(base+'/api/public/'+token+'/thumbnail',{headers:{'If-None-Match':publicImage.headers.get('etag')}})).status,304);
    await api('/shares/'+share.value.id,{method:'DELETE',cookie:alice});assert.equal((await api('/public/'+token+'/thumbnail',{cookie:''})).status,404);
    const smallBytes=await sharp({create:{width:200,height:100,channels:3,background:'#58a65c'}}).png().toBuffer();
    const small=await api('/upload?name=small.png',{method:'PUT',cookie:alice,upload:{bytes:smallBytes,mime:'image/png'}});assert.equal(small.status,201);
    const smallLibrary=await waitThumbnail(small.value.entry.id,'library'),smallViewer=await waitThumbnail(small.value.entry.id,'viewer');
    assert.deepEqual(smallViewer,smallLibrary);assert.equal(existsSync(join(directory,'thumbnails',small.value.entry.id,'viewer-2048.webp')),false);
    const portraitBytes=await sharp({create:{width:900,height:1600,channels:3,background:'#776c82'}}).png().toBuffer();
    const portrait=await api('/upload?name=portrait.png',{method:'PUT',cookie:alice,upload:{bytes:portraitBytes,mime:'image/png'}});assert.equal(portrait.status,201);
    const portraitLibrary=await sharp(await waitThumbnail(portrait.value.entry.id,'library')).metadata();
    assert.deepEqual([portraitLibrary.width,portraitLibrary.height],[420,747]);
  });
  test('existing photo viewer refreshes to 1440px q82 on view while preserving the old preview',async()=>{
    const original=await sharp({create:{width:2400,height:1600,channels:3,background:'#975735'}}).jpeg().toBuffer();
    const photo=(await api('/upload?name=refresh-viewer.jpg',{method:'PUT',cookie:alice,upload:{bytes:original,mime:'image/jpeg'}})).value.entry;
    await waitThumbnail(photo.id,'viewer');
    const path=join(directory,'thumbnails',photo.id),current=join(path,'viewer-1440-q82.webp'),old=join(path,'viewer-2048.webp');
    await sharp(original).resize({width:2048,height:2048,fit:'inside',withoutEnlargement:true}).webp({quality:87}).toFile(old);rmSync(current,{force:true});
    const state=new Database(join(directory,'openbacky.sqlite'));
    try{
      assert.equal((await api('/entries/'+photo.id+'/thumbnail?variant=viewer',{cookie:bob})).status,404);
      assert.equal(state.query('SELECT status FROM media_jobs WHERE entry_id=?').get(photo.id).status,'ready');
      const legacy=await fetch(base+'/api/entries/'+photo.id+'/thumbnail?variant=viewer',{headers:{Cookie:alice}});
      assert.equal(legacy.status,200);assert.ok(legacy.headers.has('x-preview-fallback'));const oldTag=legacy.headers.get('etag');
      const oldMetadata=await sharp(Buffer.from(await legacy.arrayBuffer())).metadata();assert.deepEqual([oldMetadata.width,oldMetadata.height],[2048,1365]);
      const preview=await waitThumbnail(photo.id,'viewer'),metadata=await sharp(preview).metadata();assert.deepEqual([metadata.width,metadata.height],[1440,960]);
      const expected=await sharp(original).resize({width:1440,height:1440,fit:'inside',withoutEnlargement:true}).webp({quality:82,effort:6,smartSubsample:true}).toBuffer();assert.deepEqual(preview,expected);
      const ready=await api('/entries/'+photo.id+'/thumbnail?variant=viewer',{method:'HEAD',cookie:alice});assert.equal(ready.headers.has('x-preview-fallback'),false);assert.notEqual(ready.headers.get('etag'),oldTag);
      assert.equal(existsSync(old),false);assert.equal(state.query('SELECT attempts FROM media_jobs WHERE entry_id=?').get(photo.id).attempts,0);
      const download=await fetch(base+'/api/entries/'+photo.id+'/download',{headers:{Cookie:alice}});assert.deepEqual(Buffer.from(await download.arrayBuffer()),original);
    }finally{state.close();}
  });
  test('photo owners adjust and reset thumbnail focus without granting cross-account writes',async()=>{
    await waitThumbnail(imageFile.id,'library');
    const path='/entries/'+imageFile.id+'/focal-point';
    assert.equal((await api(path,{method:'PUT',cookie:bob,data:{x:.4,y:.1}})).status,404);
    assert.equal((await api(path+'?space='+aliceId,{method:'PUT',cookie:admin,data:{x:.4,y:.1}})).status,403);
    for(const point of [{x:-.01,y:.3},{x:1.01,y:.3},{x:'0.2',y:.3},{x:null,y:.3}])assert.equal((await api(path,{method:'PUT',cookie:alice,data:point})).status,400);
    const saved=await api(path,{method:'PUT',cookie:alice,data:{x:.4,y:.1}});
    assert.equal(saved.status,200);assert.deepEqual([saved.value.entry.focal_x,saved.value.entry.focal_y,saved.value.entry.focal_manual],[.4,.1,1]);
    assert.equal((await api('/entries?view=media',{cookie:alice})).value.entries.find(item=>item.id===imageFile.id).focal_y,.1);
    const album=(await api('/albums',{method:'POST',cookie:alice,data:{title:'Focused cover'}})).value.album;
    await api('/albums/'+album.id+'/items',{method:'POST',cookie:alice,data:{entryId:imageFile.id}});
    assert.equal((await api('/albums',{cookie:alice})).value.albums.find(item=>item.id===album.id).cover_focal_manual,true);
    const reset=await api(path,{method:'DELETE',cookie:alice});assert.equal(reset.status,200);assert.equal(reset.value.entry.focal_manual,0);assert.equal(reset.value.entry.focal_y,reset.value.entry.focal_auto_y);
    assert.equal((await api('/albums',{cookie:alice})).value.albums.find(item=>item.id===album.id).cover_focal_manual,false);
    await api('/albums/'+album.id,{method:'DELETE',cookie:alice});
    assert.equal((await api('/entries/'+imageFile.id+'/focal-point',{method:'GET',cookie:alice})).status,405);
  });
  test('renders real video/PDF previews and serves authorized video ranges',async()=>{
    const video=await api('/upload?name=clip.mp4',{method:'PUT',cookie:alice,upload:{bytes:videoBytes,mime:'video/mp4'}});assert.equal(video.status,201);
    const document=await api('/upload?name=document.pdf',{method:'PUT',cookie:alice,upload:{bytes:pdfBytes,mime:'application/pdf'}});assert.equal(document.status,201);
    for(const item of [video,document])assert.equal((await sharp(await waitThumbnail(item.value.entry.id)).metadata()).format,'webp');
    const playback=await api('/entries/'+video.value.entry.id+'/playback',{cookie:alice});assert.equal(playback.status,200);assert.equal(playback.value.direct,false);
    const stream=await fetch(base+playback.value.url,{headers:{Cookie:alice,Range:'bytes=0-19'}});assert.equal(stream.status,206);assert.equal(stream.headers.get('content-type'),'video/mp4');assert.match(stream.headers.get('content-disposition'),/^inline/);assert.deepEqual(Buffer.from(await stream.arrayBuffer()),videoBytes.subarray(0,20));
    assert.equal((await api('/entries/'+document.value.entry.id+'/stream',{cookie:alice})).status,415);
  });
  test('adaptive playback publishes complete variants and checks every segment grant',async()=>{
    execFileSync('ffmpeg',['-hide_banner','-loglevel','error','-f','lavfi','-i','color=c=green:s=1280x720:d=2','-c:v','libx264','-pix_fmt','yuv420p','-y',join(directory,'adaptive.mp4')],{timeout:15000});
    const uploaded=await api('/upload?name=adaptive.mp4',{method:'PUT',cookie:alice,upload:{bytes:readFileSync(join(directory,'adaptive.mp4')),mime:'video/mp4'}}),id=uploaded.value.entry.id;
    let playback:any;
    const deadline=Date.now()+20000;
    while(Date.now()<deadline){playback=await api('/entries/'+id+'/playback?adaptive=1',{cookie:alice});if(playback.value.type==='hls')break;assert.ok(['pending','processing'].includes(playback.value.status));await new Promise(resolve=>setTimeout(resolve,150));}
    assert.equal(playback.value.type,'hls');assert.deepEqual(playback.value.qualities,[720]);assert.equal(playback.value.timings,undefined);
    const get=async(path:string,cookie=alice)=>fetch(base+path,{headers:{Cookie:cookie}});
    const master=await get(playback.value.url);assert.equal(master.headers.get('cache-control'),'private, no-store');
    const variant=(await master.text()).split('\n').find(line=>line.startsWith('/api/'))!;
    const segment=(await(await get(variant)).text()).split('\n').find(line=>line.startsWith('/api/'))!;
    const bytes=await get(segment);assert.equal(bytes.status,200);assert.equal(bytes.headers.get('content-type'),'video/mp2t');assert.ok((await bytes.arrayBuffer()).byteLength>0);
    assert.equal((await get(segment,bob)).status,404);
    assert.equal((await get(segment.replace(/asset=[^&]+/,'asset=..%2Fsecret'))).status,404);
    const shared=await api('/shares',{method:'POST',cookie:alice,data:{entryId:id,hours:1}}),token=shared.value.path.split('/').at(-1);
    const publicPlay=await api('/public/'+token+'/playback?adaptive=1',{cookie:''});assert.equal(publicPlay.value.type,'hls');
    const publicVariant=(await(await get(publicPlay.value.url,'')).text()).split('\n').find(line=>line.startsWith('/api/'))!;
    assert.ok(publicVariant.includes('/public/'));
    await api('/shares/'+shared.value.id,{method:'DELETE',cookie:alice});
    assert.equal((await get(publicVariant,'')).status,404);
  },30000);
  test('creates independent short album links and rotates only the selected link',async()=>{
    const album=(await api('/albums',{method:'POST',cookie:alice,data:{title:'Quick sharing'}})).value.album;
    await api('/albums/'+album.id+'/items',{method:'POST',cookie:alice,data:{entryId:imageFile.id}});
    assert.equal((await api('/albums/'+album.id+'/links',{method:'POST',cookie:bob,data:{minutes:30}})).status,403);
    assert.equal((await api('/albums/'+album.id+'/links',{method:'POST',cookie:alice,data:{minutes:31}})).status,400);
    const first=await api('/albums/'+album.id+'/links',{method:'POST',cookie:alice,data:{minutes:43_200,allowDownload:false}}),second=await api('/albums/'+album.id+'/links',{method:'POST',cookie:alice,data:{minutes:30,allowDownload:true}});
    assert.equal(first.status,201);assert.ok(first.value.expires-Date.now()>43_199*60_000);assert.equal(second.status,201);const firstToken=first.value.path.split('/').at(-1),secondToken=second.value.path.split('/').at(-1);assert.notEqual(first.value.id,second.value.id);
    assert.equal((await api('/public/'+firstToken,{cookie:''})).status,200);assert.equal((await api('/public/'+firstToken+'/download?entry='+imageFile.id,{cookie:''})).status,403);assert.equal((await api('/public/'+secondToken+'/download?entry='+imageFile.id,{cookie:''})).status,200);
    const address='/shares/'+first.value.id+'/address',files='/shares/'+first.value.id+'/files';
    assert.equal((await api(address,{method:'POST',cookie:alice,data:{}})).value.path===first.value.path,true);
    for(const other of [bob,admin]){assert.equal((await api(address,{method:'POST',cookie:other,data:{}})).status,404);assert.equal((await api(files,{cookie:other})).status,404);}
    const same=await api('/albums/'+album.id+'/links/'+first.value.id+'/copy',{method:'POST',cookie:alice,data:{}});assert.equal(same.status,200);assert.equal(same.value.path.split('/').at(-1),firstToken);
    const copied=await api('/albums/'+album.id+'/links/'+first.value.id+'/replace',{method:'POST',cookie:alice,data:{}}),replacement=copied.value.path.split('/').at(-1);assert.equal(copied.status,200);assert.equal((await api('/public/'+firstToken,{cookie:''})).status,404);assert.equal((await api('/public/'+replacement,{cookie:''})).status,200);assert.equal((await api('/public/'+secondToken,{cookie:''})).status,200);
    const detail=await api('/albums/'+album.id,{cookie:alice});assert.equal(detail.value.accessSummary.linkCount,2);assert.equal(detail.value.contributorCount,1);assert.equal(detail.value.contributors[0].id,aliceId);assert.equal(detail.value.contributors[0].display_name,'Alice');assert.equal((await api('/albums/'+album.id+'/items/'+imageFile.id+'/media',{cookie:alice})).value.libraryPath,'OpenBacky / private.png');assert.equal((await api('/public/'+secondToken+'/media?entry='+imageFile.id,{cookie:''})).value.libraryPath,undefined);assert.equal((await api('/albums/'+album.id+'/links/'+first.value.id,{method:'DELETE',cookie:alice})).status,200);assert.equal((await api('/public/'+replacement,{cookie:''})).status,404);assert.equal((await api('/public/'+secondToken,{cookie:''})).status,200);
    await api('/albums/'+album.id,{method:'DELETE',cookie:alice});
  });
  test('album links carry an in-album photo or video as the hero cover and nothing else',async()=>{
    const album=(await api('/albums',{method:'POST',cookie:alice,data:{title:'Hero cover'}})).value.album;
    const clip=(await api('/upload?name=hero-clip.mp4',{method:'PUT',cookie:alice,upload:{bytes:videoBytes,mime:'video/mp4'}})).value.entry;
    const outside=(await api('/upload?name=hero-outside.png',{method:'PUT',cookie:alice,upload:{bytes:imageBytes,mime:'image/png'}})).value.entry;
    for(const item of [imageFile,clip])assert.equal((await api('/albums/'+album.id+'/items',{method:'POST',cookie:alice,data:{entryId:item.id}})).status,201);
    assert.equal((await api('/albums/'+album.id,{method:'PATCH',cookie:alice,data:{coverEntryId:clip.id}})).status,200);
    const link=await api('/albums/'+album.id+'/links',{method:'POST',cookie:alice,data:{minutes:30}}),token=link.value.path.split('/').at(-1);
    const view=await api('/public/'+token,{cookie:''});
    assert.equal(view.status,200);assert.equal(view.value.cover_entry_id,clip.id);assert.equal(view.value.cover_kind,'video');assert.equal(view.value.cover_focal_manual,false);
    // A single item opened through the link carries no cover.
    assert.equal((await api('/public/'+token+'?entry='+imageFile.id,{cookie:''})).value.cover_entry_id,undefined);
    // A cover outside the album is never exposed; once the chosen cover leaves, the link falls back to an item it lists.
    const database=new Database(join(directory,'openbacky.sqlite'));database.prepare('UPDATE albums SET cover_entry_id=? WHERE id=?').run(outside.id,album.id);database.close();
    assert.ok([imageFile.id,clip.id].includes((await api('/public/'+token,{cookie:''})).value.cover_entry_id));
    await api('/albums/'+album.id+'/items/'+imageFile.id,{method:'DELETE',cookie:alice});
    assert.equal((await api('/public/'+token,{cookie:''})).value.cover_entry_id,clip.id);
    await api('/albums/'+album.id+'/items/'+clip.id,{method:'DELETE',cookie:alice});
    const empty=await api('/public/'+token,{cookie:''});assert.equal(empty.status,200);assert.equal(empty.value.cover_entry_id,undefined);assert.deepEqual(empty.value.entries,[]);
    // Folder and file links have no cover; a password link reveals nothing before it is unlocked.
    const fileLink=await api('/shares',{method:'POST',cookie:alice,data:{entryId:outside.id,hours:1}});assert.equal((await api('/public/'+fileLink.value.path.split('/').at(-1),{cookie:''})).value.cover_entry_id,undefined);
    assert.equal((await api('/albums/'+album.id+'/items',{method:'POST',cookie:alice,data:{entryId:outside.id}})).status,201);
    const locked=await api('/shares',{method:'POST',cookie:alice,data:{albumId:album.id,hours:1,password:'hero-cover-passphrase'}}),lockedView=await api('/public/'+locked.value.path.split('/').at(-1),{cookie:''});
    assert.equal(lockedView.status,401);assert.equal(JSON.stringify(lockedView.value).includes(outside.id),false);
    await api('/albums/'+album.id,{method:'DELETE',cookie:alice});
  },30000);
  test('album media and public ranges recheck grants, membership, expiry and download settings',async()=>{
    const album=(await api('/albums',{method:'POST',cookie:alice,data:{title:'Media permissions'}})).value.album;
    const clip=(await api('/upload?name=shared-clip.mp4',{method:'PUT',cookie:alice,upload:{bytes:videoBytes,mime:'video/mp4'}})).value.entry;
    for(const item of [imageFile,clip])assert.equal((await api('/albums/'+album.id+'/items',{method:'POST',cookie:alice,data:{entryId:item.id}})).status,201);
    await api('/albums/'+album.id+'/grants',{method:'PUT',cookie:alice,data:{userId:bobId,permission:'MANAGE'}});
    // Public album links are made by the owner or an administrator; a manager cannot make one through either endpoint.
    assert.equal((await api('/shares',{method:'POST',cookie:bob,data:{albumId:album.id,hours:0,allowDownload:false}})).status,403);
    assert.equal((await api('/albums/'+album.id+'/links',{method:'POST',cookie:bob,data:{minutes:0,allowDownload:false}})).status,403);
    // Links a manager made before that rule keep working only while the manager keeps Manage.
    const legacyToken='M'.repeat(43),legacy=new Database(join(directory,'openbacky.sqlite'));
    legacy.prepare('INSERT INTO shares(id,token_hash,album_id,owner,expires,created,allow_download) VALUES(?,?,?,?,0,?,0)').run(randomUUID(),new Bun.CryptoHasher('sha256').update(legacyToken).digest('hex'),album.id,bobId,Date.now());legacy.close();
    const root='/public/'+legacyToken;
    assert.equal((await api(root+'/thumbnail?entry='+imageFile.id,{cookie:''})).status,200);
    assert.equal((await api(root+'/download?entry='+clip.id,{cookie:''})).status,403);
    const stream=await fetch(base+'/api'+root+'/stream?entry='+clip.id,{headers:{Range:'bytes=0-19'}});assert.equal(stream.status,206);assert.deepEqual(Buffer.from(await stream.arrayBuffer()),videoBytes.subarray(0,20));
    const albumPreview=await api('/albums/'+album.id+'/items/'+imageFile.id+'/thumbnail',{cookie:bob});assert.equal(albumPreview.status,200);assert.equal(albumPreview.headers.get('x-preview-cache'),'private');
    const albumPreviewURL=base+'/api/albums/'+album.id+'/items/'+imageFile.id+'/thumbnail',albumTag=albumPreview.headers.get('etag');
    assert.equal((await fetch(albumPreviewURL,{headers:{Cookie:bob,'If-None-Match':albumTag}})).status,304);
    const sharedAlbum=await api('/albums/'+album.id,{cookie:bob});assert.equal(sharedAlbum.value.contributors[0].id,aliceId);assert.equal((await api('/albums/'+album.id+'/items/'+imageFile.id+'/media',{cookie:bob})).value.libraryPath,undefined);
    await api('/albums/'+album.id+'/grants',{method:'PUT',cookie:alice,data:{userId:bobId,permission:'VIEW'}});
    for(const action of ['', '/thumbnail?entry='+imageFile.id,'/stream?entry='+clip.id])assert.equal((await api(root+action,{cookie:''})).status,404);
    await api('/albums/'+album.id+'/grants',{method:'PUT',cookie:alice,data:{userId:bobId,permission:null}});
    assert.equal((await fetch(albumPreviewURL,{headers:{Cookie:bob,'If-None-Match':albumTag}})).status,403);
    for(const action of ['thumbnail','download','media'])assert.equal((await api('/albums/'+album.id+'/items/'+imageFile.id+'/'+action,{cookie:bob})).status,403);
    for(const action of ['playback','stream'])assert.equal((await api('/albums/'+album.id+'/items/'+clip.id+'/'+action,{cookie:bob})).status,403);
    const ownerShare=await api('/shares',{method:'POST',cookie:alice,data:{albumId:album.id,hours:1}}),ownerRoot='/public/'+ownerShare.value.path.split('/').at(-1);
    await api('/albums/'+album.id+'/items/'+clip.id,{method:'DELETE',cookie:alice});
    assert.equal((await api(ownerRoot+'/stream?entry='+clip.id,{cookie:''})).status,404);
    const db=new Database(join(directory,'openbacky.sqlite'));db.prepare('UPDATE shares SET expires=1 WHERE id=?').run(ownerShare.value.id);db.close();
    assert.equal((await api(ownerRoot+'/thumbnail?entry='+imageFile.id,{cookie:''})).status,404);
    await api('/albums/'+album.id,{method:'DELETE',cookie:alice});
  });
  test('protects current admin, revokes disabled users and resets sessions',async()=>{
    assert.equal((await api('/users/'+adminId,{method:'PATCH',data:{role:'MEMBER'}})).status,400);
    assert.equal((await api('/users/'+adminId,{method:'PATCH',data:{disabled:true}})).status,400);
    const share=await api('/shares',{method:'POST',cookie:alice,data:{entryId:imageFile.id,hours:1}});const token=share.value.path.split('/').at(-1);
    assert.equal((await api('/users/'+aliceId,{method:'PATCH',data:{disabled:true}})).status,200);
    assert.equal((await api('/entries',{cookie:alice})).status,401);
    assert.equal((await api('/public/'+token+'/thumbnail',{cookie:''})).status,404);
    assert.equal((await api('/entries/'+imageFile.id+'/thumbnail?space='+aliceId)).status,200);
    assert.equal((await api('/users/'+aliceId,{method:'DELETE'})).status,409);
    const reset=await api('/users/'+bobId+'/reset-password',{method:'POST'});assert.equal(reset.status,200);assert.equal((await api('/entries',{cookie:bob})).status,401);
    const login=await api('/auth/login',{method:'POST',cookie:'',data:{email:'bob@example.com',password:reset.value.temporaryPassword}});assert.equal(login.value.user.mustChangePassword,true);
  });
  test('removes cached previews with files and allows empty disabled-account deletion',async()=>{
    const entries=(await api('/entries?space='+aliceId)).value.entries;
    for(const entry of entries)assert.equal((await api('/entries/'+entry.id+'?space='+aliceId,{method:'DELETE'})).status,200);
    assert.equal(existsSync(join(directory,'thumbnails',imageFile.id)),true,'Trash retains previews');
    for(const entry of (await api('/trash?space='+aliceId)).value.entries)assert.equal((await api('/trash/'+entry.id+'?space='+aliceId,{method:'DELETE'})).status,200);
    assert.equal(existsSync(join(directory,'thumbnails',imageFile.id)),false);
    const db=new Database(join(directory,'openbacky.sqlite'));assert.equal(db.prepare('SELECT COUNT(*) AS n FROM media_jobs').get().n,0);db.close();
    assert.equal((await api('/users/'+aliceId,{method:'DELETE'})).status,200);
  });
});
