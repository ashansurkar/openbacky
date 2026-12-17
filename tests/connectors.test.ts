import { test, describe, beforeAll as before, afterAll as after } from 'bun:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID,createHash } from 'node:crypto';
import { Database } from 'bun:sqlite';

const directory=mkdtempSync(join(tmpdir(),'openbacky-connectors-'));
const objects=new Map([['test-bucket/existing-photo.jpg',{body:Buffer.from('leave me alone'),version:'old-version'}]]);
const multiparts=new Map();
const objectReads:{key:string;method:string}[]=[];
let fixture,child,base,endpoint,cookie='',denyDeletes=false,denyList=false,denyAborts=false,putGate,finishGate,partGate;
const xmlEscape=value=>String(value).replaceAll('&','&amp;').replaceAll('<','&lt;');
function storedEntry(id){const db=new Database(join(directory,'openbacky.sqlite'));try{return db.query('SELECT object_key,version_id FROM entries WHERE id=?').get(id);}finally{db.close();}}
function reservedKey(id){const db=new Database(join(directory,'openbacky.sqlite'),{readonly:true});try{return 'test-bucket/'+db.query('SELECT object_key FROM upload_sessions WHERE id=?').get(id).object_key;}finally{db.close();}}
function xml(res,body,status=200){res.writeHead(status,{'Content-Type':'application/xml'});res.end(body);}
async function startApp(){
  child=spawn(process.execPath,['server/index.ts'],{env:{...process.env,PORT:'0',HOST:'127.0.0.1',DATA_DIR:directory,SETUP_TOKEN:'connector-test-setup-long-enough-key',MAX_UPLOAD_BYTES:String(20*1024*1024),STORAGE_QUOTA_BYTES:String(40*1024*1024),STORAGE_ENDPOINT_ALLOWLIST:endpoint,OPENBACKY_ADAPTIVE_VIDEO:'0'},stdio:['ignore','pipe','pipe']});
  await new Promise((resolve,reject)=>{let output='';const timeout=setTimeout(()=>reject(new Error(output)),10000);child.stderr.on('data',d=>output+=d);child.stdout.on('data',d=>{output+=d;const match=/listening on 127.0.0.1:(\d+)/.exec(String(d));if(match){base='http://127.0.0.1:'+match[1];clearTimeout(timeout);resolve();}});child.once('exit',code=>{clearTimeout(timeout);reject(new Error('App stopped '+code+' '+output));});});
}
async function stopApp(){if(child.exitCode!==null)return;await new Promise(resolve=>{child.once('exit',resolve);child.kill('SIGTERM');});}
async function api(path,{method='GET',data,raw,auth=true,session=cookie}={}){
  const response=await fetch(base+'/api'+path,{method,headers:{'X-Openbacky':'1',...(auth?{Cookie:session}:{}),...(raw?{'X-Upload-Id':raw.id,'Content-Type':raw.mime||'text/plain'}:{'Content-Type':'application/json'})},body:raw?raw.body:data===undefined?undefined:JSON.stringify(data)});
  const text=await response.text();let value;try{value=JSON.parse(text);}catch{value=text;}return {status:response.status,value,headers:response.headers};
}
before(async()=>{
  fixture=http.createServer(async(req,res)=>{
    const url=new URL(req.url,'http://fixture');const key=decodeURIComponent(url.pathname.slice(1));
    if(!req.headers.authorization?.includes('Credential=test-access/'))return xml(res,'<Error><Code>InvalidAccessKeyId</Code></Error>',403);
    if(url.pathname==='/'&&req.method==='GET'){
      if(denyList)return xml(res,'<Error><Code>AccessDenied</Code></Error>',403);
      return xml(res,'<ListAllMyBucketsResult><Buckets><Bucket><Name>test-bucket</Name></Bucket></Buckets></ListAllMyBucketsResult>');
    }
    if(url.searchParams.has('list-type'))return xml(res,'<ListBucketResult><Name>test-bucket</Name><KeyCount>0</KeyCount><IsTruncated>false</IsTruncated></ListBucketResult>');
    const marker=req.headers['x-amz-meta-openbacky-reservation'];
    if(req.method==='POST'&&url.searchParams.has('uploads')){const id=randomUUID();multiparts.set(id,{key,marker,parts:new Map()});return xml(res,`<InitiateMultipartUploadResult><Bucket>test-bucket</Bucket><Key>${xmlEscape(key.slice(12))}</Key><UploadId>${id}</UploadId></InitiateMultipartUploadResult>`);}
    const chunks=[];for await(const chunk of req)chunks.push(chunk);const body=Buffer.concat(chunks);
    if(url.searchParams.has('uploadId')){
      const upload=multiparts.get(url.searchParams.get('uploadId'));
      if(req.method==='PUT'){if(partGate){const gate=partGate;gate.arrive();await gate.wait;}upload.parts.set(Number(url.searchParams.get('partNumber')),body);res.setHeader('ETag','"part-'+url.searchParams.get('partNumber')+'"');return res.end();}
      if(req.method==='POST'){
        const version=finishGate?.version??randomUUID();
        if(finishGate){const gate=finishGate;finishGate=null;gate.entered();await gate.wait;}
        if(upload.marker){assert.equal(req.headers['if-none-match'],'*');if(objects.has(key))return xml(res,'<Error><Code>PreconditionFailed</Code></Error>',412);}
        const buffer=Buffer.concat([...upload.parts].sort((a,b)=>a[0]-b[0]).map(([,data])=>data));objects.set(key,{body:buffer,version,...(upload.marker?{marker:upload.marker}:{})});multiparts.delete(url.searchParams.get('uploadId'));res.setHeader('x-amz-version-id',version);return xml(res,'<CompleteMultipartUploadResult><Bucket>test-bucket</Bucket><Key>'+xmlEscape(key.slice(12))+'</Key><ETag>"complete"</ETag></CompleteMultipartUploadResult>');}
      if(req.method==='DELETE'){if(denyAborts)return xml(res,'<Error><Code>AccessDenied</Code></Error>',403);multiparts.delete(url.searchParams.get('uploadId'));res.writeHead(204);return res.end();}
    }
    if(req.method==='PUT'){if(putGate){const gate=putGate;putGate=null;gate.entered();await gate.wait;}
      if(marker){assert.equal(req.headers['if-none-match'],'*');if(objects.has(key))return xml(res,'<Error><Code>PreconditionFailed</Code></Error>',412);}
      const version=randomUUID();objects.set(key,{body,version,...(marker?{marker}:{})});res.writeHead(200,{'ETag':'"fixture"','x-amz-version-id':version});return res.end();}
    const object=objects.get(key);
    if(req.method==='DELETE'){
      if(denyDeletes)return xml(res,'<Error><Code>AccessDenied</Code></Error>',403);
      if(object)assert.equal(url.searchParams.get('versionId'),object.version,'Delete must specify exact version');
      if(object?.marker&&object.version==='null')assert.equal(req.headers['if-match'],'"fixture"');
      objects.delete(key);res.writeHead(204);return res.end();
    }
    if(!object)return xml(res,'<Error><Code>NoSuchKey</Code></Error>',404);
    if(url.searchParams.has('versionId')&&url.searchParams.get('versionId')!==object.version)return xml(res,'<Error><Code>NoSuchVersion</Code></Error>',404);
    if(req.method==='GET'||req.method==='HEAD')objectReads.push({key,method:req.method});
    const match=/bytes=(\d+)-(\d+)/.exec(req.headers.range||'');const bytes=match?object.body.subarray(Number(match[1]),Number(match[2])+1):object.body;
    const responseMarker=req.method==='GET'&&object.readMarker!==undefined?object.readMarker:object.marker;
    res.writeHead(match?206:200,{'Content-Length':bytes.length,'Content-Type':'application/octet-stream','x-amz-version-id':object.version,'ETag':'"fixture"',...(responseMarker?{'x-amz-meta-openbacky-reservation':responseMarker}:{}),...(match?{'Content-Range':`bytes ${match[1]}-${match[2]}/${object.body.length}`}:{})});res.end(req.method==='HEAD'?undefined:bytes);
  });
  await new Promise(resolve=>fixture.listen(0,'127.0.0.1',resolve));endpoint='http://127.0.0.1:'+fixture.address().port;
  await startApp();
  const auth=await api('/auth/setup',{method:'POST',data:{email:'owner@example.com',password:'connector-password',setupToken:'connector-test-setup-long-enough-key'}});assert.equal(auth.status,200);cookie=auth.headers.get('set-cookie').split(';')[0];
});
after(async()=>{await stopApp();await new Promise(resolve=>fixture.close(resolve));rmSync(directory,{recursive:true,force:true});});

describe('connector lifecycle through the real S3 SDK and a versioned HTTP fixture',()=>{
  let verification,connection,file;
  const credentials={provider:'s3',accessKeyId:'test-access',secretAccessKey:'test-secret-credential',region:'us-east-1'};
  test('protects endpoints and discovery; never returns credentials',async()=>{
    assert.equal((await api('/connectors',{auth:false})).status,401);
    assert.equal((await api('/connectors/verify',{method:'POST',data:{...credentials,endpoint:'http://169.254.169.254'}})).status,400);
    assert.equal((await api('/connectors/verify',{method:'POST',data:{...credentials,endpoint:'https://127.0.0.1'}})).status,400);
    const result=await api('/connectors/verify',{method:'POST',data:{...credentials,endpoint}});assert.equal(result.status,200,JSON.stringify(result.value));verification=result.value.verificationToken;
    assert.equal(result.value.buckets[0].name,'test-bucket');assert.ok(!JSON.stringify(result.value).includes(credentials.secretAccessKey));
    assert.equal((await api('/connectors')).value.connectors.length,0);
  });
  test('rejects unsafe prefixes and saves only after read/write/delete probe',async()=>{
    assert.equal((await api('/connectors',{method:'POST',data:{verificationToken:verification,name:'My cloud',bucket:'test-bucket',prefix:'../'}})).status,400);
    const attempts=await Promise.all([1,2].map(()=>api('/connectors',{method:'POST',data:{verificationToken:verification,name:'My cloud',bucket:'test-bucket',prefix:'openbacky/'}})));
    assert.deepEqual(attempts.map(result=>result.status).sort(),[201,409],'Concurrent save must create only one connection');
    connection=attempts.find(result=>result.status===201).value.id;
    const list=await api('/connectors');assert.equal(list.value.connectors.length,1);assert.ok(!JSON.stringify(list.value).includes(credentials.secretAccessKey));
    assert.equal(objects.size,1,'Probe removes its exact version without touching preexisting objects');
    const db=new Database(join(directory,'openbacky.sqlite'));const row=db.prepare('SELECT * FROM connectors WHERE id=?').get(connection);assert.ok(!row.credentials.includes(credentials.secretAccessKey));assert.match(row.credentials,/^v1\./);db.close();
    assert.equal((await api('/connectors',{method:'POST',data:{verificationToken:verification,name:'again',bucket:'test-bucket',prefix:'openbacky/'}})).status,400,'Draft is single-use');
  });
  test('storage separates managed and connected bytes, including trash but excluding pending uploads',async()=>{
    const managed=(await api('/upload?name=managed-usage.txt',{method:'PUT',raw:{id:randomUUID(),body:'abc'}})).value.entry;
    const remote=(await api('/upload?name=remote-usage.txt&connector='+connection,{method:'PUT',raw:{id:randomUUID(),body:'12345'}})).value.entry;
    const folder=(await api('/folders',{method:'POST',data:{name:'Connector folder',connectorId:connection}})).value.entry;
    try{
      const db=new Database(join(directory,'openbacky.sqlite'));
      try{db.query('UPDATE entries SET size=1000 WHERE id=?').run(folder.id);}finally{db.close();}
      assert.equal((await api('/storage',{auth:false})).status,401);
      assert.equal((await api('/uploads',{method:'POST',data:{id:randomUUID(),name:'pending-usage.txt',size:100,mime:'text/plain'}})).status,201);
      const usage=(await api('/storage')).value;
      assert.equal(usage.used,8);assert.equal(usage.managedUsed,3);assert.equal(usage.connectedUsed,5);
      await api('/entries/'+remote.id,{method:'DELETE'});
      const trashed=(await api('/storage')).value;
      assert.equal(trashed.used,8);assert.equal(trashed.managedUsed,3);assert.equal(trashed.connectedUsed,5);
      for(const path of ['/connectors','/connectors?manage=1']){
        const location=(await api(path)).value.connectors.find(item=>item.id===connection);
        assert.deepEqual([location.entries,location.files,location.used,location.spaceUsed],[2,1,5,5]);
      }
    }finally{
      for(const entry of [managed,remote,folder]){await api('/entries/'+entry.id,{method:'DELETE'});await api('/trash/'+entry.id,{method:'DELETE'});}
      const pending=(await api('/uploads')).value.uploads.find(item=>item.name==='pending-usage.txt');if(pending)await api('/uploads/'+pending.id,{method:'DELETE'});
    }
  });
  test('BYO uploads and copies do not consume the managed quota; incoming moves do',async()=>{
    const created=[],sessions=[];await api('/entitlements',{method:'PATCH',data:{maxStorageBytes:10}});
    const put=async(name,body,connectorId='')=>{const result=await api('/upload?name='+name+(connectorId?'&connector='+connectorId:''),{method:'PUT',raw:{id:randomUUID(),body}});if(result.value.entry)created.push(result.value.entry.id);return result;};
    try{
      const remote=await put('quota-remote.txt','x'.repeat(20),connection);assert.equal(remote.status,201);
      const managed=await put('quota-managed.txt','12345');assert.equal(managed.status,201);
      for(const [name,size,connectorId] of [['quota-byo-pending.txt',20,connection],['quota-managed-pending.txt',5,null]]){
        const id=randomUUID(),result=await api('/uploads',{method:'POST',data:{id,name,size,mime:'text/plain',connectorId}});assert.equal(result.status,201);sessions.push(id);
      }
      assert.equal((await put('quota-denied.txt','1')).status,413);
      assert.equal((await put('quota-byo-allowed.txt','x'.repeat(20),connection)).status,201);
      assert.equal((await api('/entries/'+remote.value.entry.id,{method:'PATCH',data:{connectorId:null,parent:null}})).status,413);
      const target=(await api('/folders',{method:'POST',data:{name:'Quota BYO copies',connectorId:connection}})).value.entry;created.push(target.id);
      assert.equal((await api('/entries/'+managed.value.entry.id+'/copy',{method:'POST',data:{parent:target.id}})).status,201);
      assert.equal((await api('/entries/'+remote.value.entry.id+'/copy',{method:'POST',data:{parent:null,connectorId:null}})).status,413);
      const batch=await api('/batches',{method:'POST',data:{kind:'copy',entryIds:[remote.value.entry.id],parent:target.id}});assert.equal(batch.status,202);
      let finished;for(let i=0;i<100;i++){finished=(await api('/batches')).value.batches.find(item=>item.id===batch.value.batch.id);if(!['pending','running'].includes(finished.status))break;await Bun.sleep(10);}
      assert.equal(finished.status,'completed');assert.equal((await api('/storage')).value.managedUsed,5);
      assert.equal((await api('/entries/'+managed.value.entry.id,{method:'PATCH',data:{connectorId:connection,parent:null}})).status,200);
      const small=await put('quota-small.txt','1234',connection);assert.equal(small.status,201);
      assert.equal((await api('/entries/'+small.value.entry.id,{method:'PATCH',data:{connectorId:null,parent:null}})).status,200);
      assert.equal((await api('/storage')).value.managedUsed,4);
      await api('/entries/'+small.value.entry.id,{method:'DELETE'});assert.equal((await put('quota-trash-full.txt','12')).status,413);
      await api('/trash/'+small.value.entry.id,{method:'DELETE'});assert.equal((await put('quota-after-purge.txt','12')).status,201);
    }finally{
      for(const id of sessions)await api('/uploads/'+id,{method:'DELETE'});
      for(const id of created.reverse()){await api('/entries/'+id,{method:'DELETE'});await api('/trash/'+id,{method:'DELETE'});}
      await api('/entitlements',{method:'PATCH',data:{maxStorageBytes:40*1024*1024}});
    }
  });
  test('album video can use a versioned photo from connected storage',async()=>{
    const {default:sharp}=await import('sharp'),id=randomUUID();
    const bytes=await sharp({create:{width:64,height:32,channels:3,background:'#75899a'}}).jpeg().toBuffer();
    const {value:{album}}=await api('/albums',{method:'POST',data:{title:'Connected album'}});
    try{
      const source=await api('/upload?name=remote-frame.jpg&connector='+connection,{method:'PUT',raw:{id,body:bytes,mime:'image/jpeg'}});
      assert.equal(source.status,201);const original=storedEntry(id);
      assert.equal((await api('/albums/'+album.id+'/items',{method:'POST',data:{entryId:id}})).status,201);
      const path='/albums/'+album.id+'/videos';
      const made=await api(path,{method:'POST',data:{title:'Connected cut',seconds:1,selection:[id],requestId:randomUUID()}});
      assert.equal(made.status,200);
      const stop=Date.now()+12000;let film;
      do{film=(await api(path)).value.films.find(f=>f.id===made.value.film.id);if(film.status==='ready')break;await Bun.sleep(200);}while(Date.now()<stop);
      assert.equal(film.status,'ready');const result=await fetch(base+'/api'+path+'/'+film.id+'/play',{headers:{Cookie:cookie}});
      assert.equal(result.status,200);assert.equal(Buffer.from(await result.arrayBuffer()).subarray(4,8).toString(),'ftyp');
      assert.deepEqual(objects.get('test-bucket/'+original.object_key),{body:bytes,version:original.version_id});
    }finally{await api('/albums/'+album.id,{method:'DELETE'});await api('/entries/'+id,{method:'DELETE'});await api('/trash/'+id,{method:'DELETE'});}
  },20000);
  test('edited copies stay on the source connector and preserve its original version',async()=>{
    const {default:sharp}=await import('sharp'),id=randomUUID();
    const image=await sharp({create:{width:24,height:12,channels:3,background:'#837465'}}).png().toBuffer();
    const source=await api('/upload?name=connector-photo.png&connector='+connection,{method:'PUT',raw:{id,body:image,mime:'image/png'}});
    assert.equal(source.status,201);
    let copyId;
    try{
      const original=storedEntry(id);
      const saved=await api('/entries/'+id+'/edited-copy',{method:'POST',data:{requestId:randomUUID(),modified:source.value.entry.modified,recipe:{version:1,turns:1,crop:{x:0,y:0,width:1,height:1}}}});
      assert.equal(saved.status,201);copyId=saved.value.entry.id;
      assert.equal(saved.value.entry.connector_id,connection);assert.equal(saved.value.entry.parent,null);
      const copy=storedEntry(copyId);assert.notEqual(copy.object_key,original.object_key);
      const metadata=await sharp(objects.get('test-bucket/'+copy.object_key).body).metadata();
      assert.deepEqual([metadata.width,metadata.height],[12,24]);
      const catalog=new Database(join(directory,'openbacky.sqlite'));
      try{
        catalog.query('UPDATE entries SET object_key=? WHERE id=?').run(copy.object_key,id);
        const rejected=await api('/entries/'+id+'/edited-copy',{method:'POST',data:{requestId:randomUUID(),modified:source.value.entry.modified,recipe:{version:1,turns:1,crop:{x:0,y:0,width:1,height:1}}}});
        assert.equal(rejected.status,404);
      }finally{catalog.query('UPDATE entries SET object_key=? WHERE id=?').run(original.object_key,id);catalog.close();}
      assert.deepEqual(objects.get('test-bucket/'+original.object_key),{body:image,version:original.version_id});
    }finally{for(const entry of [copyId,id].filter(Boolean)){await api('/entries/'+entry,{method:'DELETE'});await api('/trash/'+entry,{method:'DELETE'});}}
  });
  test('disabled adaptive playback streams private connector video with byte ranges',async()=>{
    const bytes=Buffer.from('connector video bytes'),upload=await fetch(base+'/api/upload?name=clip.mp4&connector='+connection,{method:'PUT',headers:{Cookie:cookie,'X-Openbacky':'1','X-Upload-Id':randomUUID(),'Content-Type':'video/mp4'},body:bytes});
    assert.equal(upload.status,201);const id=(await upload.json()).entry.id;
    try{
      const playback=await api('/entries/'+id+'/playback?adaptive=1');
      assert.equal(playback.status,200);assert.deepEqual(playback.value,{url:'/api/entries/'+id+'/stream?adaptive=1',direct:false,expires:null,type:'original'});
      const range=await fetch(base+playback.value.url,{headers:{Cookie:cookie,Range:'bytes=10-14'}});
      assert.equal(range.status,206);assert.equal(await range.text(),'video');
      assert.equal((await api('/entries/'+id+'/stream',{auth:false})).status,401);
      const share=await api('/shares',{method:'POST',data:{entryId:id,hours:1}});assert.equal(share.status,201);
      const publicPath='/public/'+share.value.path.split('/').at(-1),publicPlay=await api(publicPath+'/playback?adaptive=1',{auth:false});
      assert.equal(publicPlay.status,200);assert.deepEqual(publicPlay.value,{url:'/api'+publicPath+'/stream?adaptive=1',direct:false,expires:null,type:'original'});
      const publicRange=await fetch(base+publicPlay.value.url,{headers:{Range:'bytes=10-14'}});
      assert.equal(publicRange.status,206);assert.equal(await publicRange.text(),'video');
    }finally{await api('/entries/'+id,{method:'DELETE'});await api('/trash/'+id,{method:'DELETE'});}
  });
  test('scopes locations, downloads and shares remote files, and moves files across storage',async()=>{
    const local=(await api('/folders',{method:'POST',data:{name:'Documents'}})).value.entry;
    const folder=await api('/folders',{method:'POST',data:{name:'Documents',connectorId:connection}});assert.equal(folder.status,201);
    const id=randomUUID();const result=await api('/upload?name=remote.txt&parent='+folder.value.entry.id+'&connector='+connection,{method:'PUT',raw:{id,body:'hello from remote storage'}});assert.equal(result.status,201,JSON.stringify(result.value));file=result.value.entry;
    assert.equal(file.connector_id,connection);assert.ok(file.version_id);
    assert.equal((await api('/entries?q=remote')).value.entries.length,0);
    assert.equal((await api('/entries?connector='+connection+'&q=remote')).value.entries[0].id,file.id);
    assert.equal((await api('/entries/'+file.id+'/download')).value,'hello from remote storage');
    const key='test-bucket/'+storedEntry(file.id).object_key,readStart=objectReads.length;
    const address=base+'/api/entries/'+file.id+'/download',headers={Cookie:cookie,'X-Openbacky-Viewer':'photo'};
    const cold=await fetch(address,{headers});assert.equal(await cold.text(),'hello from remote storage');
    const tag=cold.headers.get('etag');assert.match(tag,/^"original-[a-f0-9]{64}"$/);
    const warm=await fetch(address,{method:'HEAD',headers:{...headers,'If-None-Match':tag}});assert.equal(warm.status,304);
    assert.deepEqual(objectReads.slice(readStart).filter(request=>request.key===key).map(request=>request.method),['GET','HEAD']);
    const range=await fetch(base+'/api/entries/'+file.id+'/download',{headers:{Cookie:cookie,Range:'bytes=6-9'}});assert.equal(range.status,206);assert.equal(await range.text(),'from');
    const share=await api('/shares',{method:'POST',data:{entryId:file.id,hours:1}});assert.equal(share.status,201);
    assert.equal((await api('/public/'+share.value.path.split('/').at(-1)+'/download',{auth:false})).value,'hello from remote storage');
    const moved=await api('/entries/'+file.id,{method:'PATCH',data:{parent:local.id}});assert.equal(moved.status,200);assert.equal(moved.value.entry.connector_id,null);
    assert.equal((await api('/entries/'+file.id+'/download')).value,'hello from remote storage');
    assert.equal((await api('/connectors/'+connection,{method:'DELETE'})).status,409);
    const replay=await api('/upload?name=remote.txt&parent='+folder.value.entry.id+'&connector='+connection,{method:'PUT',raw:{id,body:'hello from remote storage'}});assert.equal(replay.status,409,'A completed upload ID cannot be replayed into its old storage after the entry moves.');
  });
  test('limits member connections and revokes assignment access and shares',async()=>{
    const created=await api('/users',{method:'POST',data:{email:'member@example.com',connectorIds:[connection]}});assert.equal(created.status,201);
    const member=created.value.id;
    const login=await api('/auth/login',{method:'POST',auth:false,data:{email:'member@example.com',password:created.value.temporaryPassword}});
    let session=login.headers.get('set-cookie').split(';')[0];
    const changed=await api('/auth/password',{method:'POST',session,data:{currentPassword:created.value.temporaryPassword,newPassword:'member-permanent-password'}});assert.equal(changed.status,200);session=changed.headers.get('set-cookie').split(';')[0];
    const locations=await api('/connectors',{session});assert.equal(locations.value.connectors.length,1);assert.equal(locations.value.connectors[0].bucket,undefined);
    assert.equal((await api('/connectors/verify',{method:'POST',session,data:{...credentials,endpoint}})).status,403);
    assert.equal((await api('/entries/'+file.id+'/download',{session})).status,404);
    const ownerUsage=(await api('/storage')).value;
    const upload=await api('/upload?name=member.txt&connector='+connection,{method:'PUT',session,raw:{id:randomUUID(),body:'private member object',mime:'image/png'}});assert.equal(upload.status,201);
    const own=upload.value.entry.id;
    assert.deepEqual((await api('/storage')).value,ownerUsage,'Another member’s files do not change owner usage');
    const memberUsage=(await api('/storage',{session})).value;assert.equal(memberUsage.managedUsed,0);assert.equal(memberUsage.connectedUsed,Buffer.byteLength('private member object'));
    const memberLocation=(await api('/connectors?manage=1',{session})).value.connectors.find(item=>item.id===connection);
    assert.equal(memberLocation.used,memberUsage.connectedUsed);
    assert.equal(memberLocation.spaceUsed,memberUsage.connectedUsed);
    const managedLocation=(await api('/connectors?manage=1')).value.connectors.find(item=>item.id===connection);
    assert.equal(managedLocation.spaceUsed,ownerUsage.connectedUsed);
    assert.equal(managedLocation.used,ownerUsage.connectedUsed+memberUsage.connectedUsed);
    const shared=await api('/shares',{method:'POST',session,data:{entryId:own,hours:1}});assert.equal(shared.status,201);
    const recipient=(await api('/auth/status')).value.user.id;
    const direct=await api('/recipient-shares',{method:'POST',session,data:{entryId:own,recipientId:recipient}});assert.equal(direct.status,201);
    const album=await api('/albums',{method:'POST',session,data:{title:'Connector access'}});assert.equal(album.status,201);
    assert.equal((await api('/albums/'+album.value.album.id+'/items',{method:'POST',session,data:{entryId:own}})).status,201);
    const collection=await api('/recipient-shares',{method:'POST',session,data:{albumId:album.value.album.id,recipientId:recipient}});assert.equal(collection.status,201);
    const blockedFolder=(await api('/folders',{method:'POST',session,data:{name:'Assigned destination',connectorId:connection}})).value.entry;
    const localFile=(await api('/upload?name=member-local.txt',{method:'PUT',session,raw:{id:randomUUID(),body:'local original'}})).value.entry;
    // Pause provider publication to prove a revoked destination cannot become visible
    // after admission, through either a request or the durable batch worker.
    for(const kind of ['direct','batch']){
      assert.equal((await api('/users/'+member,{method:'PATCH',data:{connectorIds:[connection]}})).status,200);
      let entered,release;const started=new Promise(resolve=>entered=resolve),wait=new Promise(resolve=>release=resolve);putGate={entered,wait};
      const pending=kind==='direct'?api('/entries/'+localFile.id+'/copy',{method:'POST',session,data:{parent:blockedFolder.id}}):api('/batches',{method:'POST',session,data:{kind:'copy',entryIds:[localFile.id],parent:blockedFolder.id}});
      try{
        await Promise.race([started,new Promise((_,reject)=>setTimeout(()=>reject(Error('Provider copy did not start')),5000))]);
        assert.equal((await api('/users/'+member,{method:'PATCH',data:{connectorIds:[]}})).status,200);
      }finally{release();putGate=null;}
      const result=await pending;
      if(kind==='direct')assert.equal(result.status,403,JSON.stringify(result.value));
      else{assert.equal(result.status,202);let operation;for(let attempt=0;attempt<100;attempt++){operation=(await api('/batches',{session})).value.batches.find(item=>item.id===result.value.batch.id);if(!['pending','running'].includes(operation.status))break;await new Promise(resolve=>setTimeout(resolve,20));}assert.equal(operation.completed,0);assert.equal(operation.failed,1);}
      const db=new Database(join(directory,'openbacky.sqlite'));try{assert.equal(db.query('SELECT COUNT(*) n FROM entries WHERE owner=? AND parent=? AND deleted_at IS NULL').get(member,blockedFolder.id).n,0);}finally{db.close();}
    }
    assert.equal((await api('/connectors',{session})).value.connectors.length,0);
    assert.equal((await api('/entries/'+own+'/download',{session})).status,403);
    assert.equal((await api('/public/'+shared.value.path.split('/').at(-1)+'/download',{auth:false})).status,404);
    for(const path of ['/received/'+direct.value.id,'/received/'+direct.value.id+'/download','/received/'+direct.value.id+'/media','/received/'+direct.value.id+'/thumbnail','/received/'+collection.value.id+'/download?entry='+own])assert.equal((await api(path)).status,404,path);
    assert.equal((await api('/received/'+collection.value.id)).value.entries.length,0);
    assert.equal((await api('/batches',{method:'POST',session,data:{kind:'copy',entryIds:[own]}})).status,403);
    assert.equal((await api('/entries/'+localFile.id+'/copy',{method:'POST',session,data:{parent:blockedFolder.id}})).status,403);
    assert.equal((await api('/entries/'+localFile.id,{method:'PATCH',session,data:{parent:blockedFolder.id}})).status,403);
    assert.equal((await api('/batches',{method:'POST',session,data:{kind:'copy',entryIds:[localFile.id],parent:blockedFolder.id}})).status,403);
    assert.equal((await api('/entries/'+localFile.id+'/download',{session})).value,'local original');
    assert.equal((await api('/batches',{method:'POST',data:{sourceShare:direct.value.id,entryIds:[own]}})).status,404);
    assert.equal((await api('/entries/'+blockedFolder.id+'?space='+member,{method:'DELETE'})).status,200);
    assert.equal((await api('/trash/'+blockedFolder.id+'?space='+member,{method:'DELETE'})).status,200);
    assert.equal((await api('/entries/'+own+'?space='+member,{method:'DELETE'})).status,200);
    assert.equal((await api('/trash/'+own+'?space='+member,{method:'DELETE'})).status,200);
  });
  test('uses multipart for larger objects and records the resulting version',async()=>{
    const id=randomUUID(),body=Buffer.alloc(9*1024*1024,65);
    const result=await api('/upload?name=large.bin&connector='+connection,{method:'PUT',raw:{id,body}});assert.equal(result.status,201,JSON.stringify(result.value));
    assert.ok(result.value.entry.version_id);assert.equal(multiparts.size,0);
    assert.equal(objects.get('test-bucket/'+result.value.entry.object_key).body.length,body.length);
    await api('/entries/'+id,{method:'DELETE'});await api('/connectors/cleanup',{method:'POST'});
  });
  test('supports list-denied restricted keys, credential rotation and restart persistence',async()=>{
    denyList=true;const result=await api('/connectors/verify',{method:'POST',data:{...credentials,endpoint}});denyList=false;
    assert.equal(result.status,200);assert.equal(result.value.manualAllowed,true);assert.deepEqual(result.value.buckets,[]);
    assert.equal((await api('/connectors/'+connection+'/credentials',{method:'POST',data:{verificationToken:result.value.verificationToken}})).status,200);
    await stopApp();await startApp();assert.equal((await api('/entries/'+file.id+'/download')).value,'hello from remote storage');
  });
  test('resumes provider multipart after process restart without staging a complete object',async()=>{
    const id=randomUUID(),part=Buffer.alloc(8*1024*1024,66),tail=Buffer.from('final bytes');
    const created=await api('/uploads',{method:'POST',data:{id,name:'durable-remote.bin',size:part.length+tail.length,connectorId:connection}});assert.equal(created.status,201,JSON.stringify(created.value));
    async function sendPart(offset,bytes){const response=await fetch(base+'/api/uploads/'+id,{method:'PATCH',headers:{Cookie:cookie,'X-Openbacky':'1','Upload-Offset':String(offset),'Upload-Checksum':createHash('sha256').update(bytes).digest('hex')},body:bytes});return {status:response.status,value:await response.json()};}
    assert.equal((await sendPart(0,part)).status,200);assert.equal(multiparts.size,1);
    await stopApp();await startApp();assert.equal((await api('/uploads/'+id)).value.offset,part.length);
    assert.equal((await sendPart(part.length,tail)).status,200);
    const completed=await api('/uploads/'+id+'/complete',{method:'POST'});assert.equal(completed.status,200,JSON.stringify(completed.value));assert.equal(multiparts.size,0);
    assert.equal(objects.get('test-bucket/'+storedEntry(id).object_key).body.length,part.length+tail.length);
    assert.equal((await api('/uploads/'+id+'/complete',{method:'POST'})).status,200);
    await api('/entries/'+id,{method:'DELETE'});await api('/trash/'+id,{method:'DELETE'});
  });
  async function guestCameraAlbum(title,sharedGallery=false){
    const id=(await api('/albums',{method:'POST',data:{title}})).value.album.id;
    assert.equal((await api('/albums/'+id,{method:'PATCH',data:{uploadConnectorId:connection}})).status,200);
    const manager='/albums/'+id+'/event',visitor='/events/'+id+'/collect';
    const opened=await api(manager,{method:'POST',data:{action:'setup',title,closes:Date.now()+86400000,sharedGallery,allowDownloads:sharedGallery}});
    const galleryId=opened.value.event.gallery?.id;
    return {id,galleryId,async join(){
      const joined=await api(visitor+'/join',{method:'POST',auth:false,data:{key:opened.value.event.collectKey}});
      assert.equal(joined.status,200);
      return joined.headers.get('set-cookie').split(';')[0];
    },async reserve(session,name,bytes){
      const fileId=randomUUID(),path=visitor+'/uploads/'+fileId;
      assert.equal((await api(visitor+'/uploads',{method:'POST',session,data:{id:fileId,name,size:bytes.length,galleryId,collectionId:opened.value.event.collectionId}})).status,201);
      return {fileId,path,part:()=>fetch(base+'/api'+path,{method:'PATCH',headers:{Cookie:session,'X-Openbacky':'1','Upload-Offset':'0','Upload-Checksum':createHash('sha256').update(bytes).digest('hex')},body:bytes}),
        finish:()=>api(path+'/complete',{method:'POST',session,data:{}})};
    }};
  }

  for(const raw of [false,true])test.skipIf(raw&&(!Bun.which('dcraw_emu')||!Bun.which('raw-identify')))('owner edits a connector guest '+(raw?'DNG':'PNG')+' after reservation cleanup',async()=>{
    const {default:sharp}=await import('sharp');
    const album=await guestCameraAlbum('Guest photo editor',true),session=await album.join();
    const bytes=raw?Buffer.from(await Bun.file(new URL('./fixtures/guest-camera.dng',import.meta.url)).arrayBuffer()):await sharp({create:{width:64,height:48,channels:3,background:'#837465'}}).png().toBuffer();
    const upload=await album.reserve(session,raw?'guest.dng':'guest.png',bytes);
    const entries=[upload.fileId],db=new Database(join(directory,'openbacky.sqlite'));
    try{
      assert.equal((await upload.part()).status,200);assert.equal((await upload.finish()).status,200);
      db.query('DELETE FROM upload_sessions WHERE id=?').run(upload.fileId);
      const original=storedEntry(upload.fileId),record=objects.get('test-bucket/'+original.object_key);
      const modified=db.query('SELECT modified FROM entries WHERE id=?').get(upload.fileId).modified;
      const path='/entries/'+upload.fileId;
      const recipe={version:1,turns:1,crop:{x:0,y:0,width:1,height:1}};
      const copy=()=>api(path+'/edited-copy',{method:'POST',data:{requestId:randomUUID(),modified,recipe}});
      assert.equal((await api(path+'/edited-copy',{method:'POST',session,data:{requestId:randomUUID(),modified,recipe}})).status,401);
      if(raw){
        assert.equal((await api(path+'/edit-source',{session})).status,401);
        const source=await fetch(base+'/api'+path+'/edit-source',{headers:{Cookie:cookie}});
        assert.equal(source.status,200);assert.equal(source.headers.get('content-type'),'image/jpeg');
        const preview=await sharp(Buffer.from(await source.arrayBuffer())).metadata();assert.deepEqual([preview.width,preview.height],[64,48]);
      }
      const saved=await copy();assert.equal(saved.status,201);entries.push(saved.value.entry.id);
      const edited=objects.get('test-bucket/'+storedEntry(saved.value.entry.id).object_key);
      const meta=await sharp(edited.body).metadata();assert.deepEqual([meta.width,meta.height],[48,64]);
      assert.deepEqual(record.body,bytes);assert.equal(record.version,original.version_id);
      const reader=await album.join();
      const originalUrl=base+'/api/events/'+album.id+'/collect/gallery/'+album.galleryId+'/'+upload.fileId+'/download';
      const download=()=>fetch(originalUrl,{headers:{Cookie:reader}});
      assert.deepEqual(Buffer.from(await (await download()).arrayBuffer()),bytes);
      const marker=record.marker;
      try{record.marker='another-reservation';assert.equal((await download()).status,404);assert.equal((await copy()).status,404);
        if(raw)assert.equal((await api(path+'/edit-source')).status,404);
      }finally{record.marker=marker;}
      // The object returned by GET must still be the original verified by HEAD.
      try{record.readMarker='different-object';assert.equal((await copy()).status,404);
        if(raw)assert.equal((await api(path+'/edit-source')).status,404);
      }finally{delete record.readMarker;}
      if(!raw){
        // A legitimate move to local storage and back preserves the gallery and original bytes.
        for(const connectorId of [null,connection]){
          assert.equal((await api(path,{method:'PATCH',data:{connectorId,parent:null}})).status,200);
          const moved=await download();assert.equal(moved.status,200);
          assert.deepEqual(Buffer.from(await moved.arrayBuffer()),bytes);
        }
        const moved=objects.get('test-bucket/'+storedEntry(upload.fileId).object_key);
        assert.ok(moved.marker);
        moved.readMarker='unrelated';assert.equal((await download()).status,404);delete moved.readMarker;
      }
    }finally{
      db.close();await api('/albums/'+album.id,{method:'DELETE'});
      for(const id of entries){await api('/entries/'+id,{method:'DELETE'});await api('/trash/'+id,{method:'DELETE'});}
      await api('/connectors/cleanup',{method:'POST'});
    }
  });

  test('seven active guest transfers leave capacity for a signed-in upload',async()=>{
    const album=await guestCameraAlbum('Family transfer capacity'),bytes=Buffer.from('camera fixture'),accountId=randomUUID();
    const guests=await Promise.all(Array.from({length:8},async(_,i)=>{
      const session=await album.join();return {session,upload:await album.reserve(session,'phone-'+i+'.jpg',bytes)};
    }));
    // Hold the synthetic storage fixture at a known part boundary.
    const arrived=Promise.withResolvers<void>(),release=Promise.withResolvers<void>();let count=0;
    partGate={arrive(){if(++count===7)arrived.resolve();},wait:release.promise};
    const parts=guests.slice(0,7).map(g=>g.upload.part());
    try{
      await arrived.promise;
      const eighth=guests[7];
      assert.equal((await eighth.upload.part()).status,503);
      assert.equal((await api('/uploads',{method:'POST',data:{id:accountId,name:'account-capacity.txt',size:bytes.length}})).status,201);
      const account=await fetch(base+'/api/uploads/'+accountId,{method:'PATCH',headers:{Cookie:cookie,'X-Openbacky':'1','Upload-Offset':'0','Upload-Checksum':createHash('sha256').update(bytes).digest('hex')},body:bytes});
      assert.equal(account.status,200);assert.equal((await api('/uploads/'+accountId+'/complete',{method:'POST'})).status,200);
      release.resolve();for(const part of await Promise.all(parts))assert.equal(part.status,200);
      assert.equal((await eighth.upload.part()).status,200);
    }finally{
      partGate=null;release.resolve();await Promise.allSettled(parts);
      await api('/albums/'+album.id,{method:'DELETE'});await api('/operations/retry',{method:'POST'});
      await api('/entries/'+accountId,{method:'DELETE'});await api('/trash/'+accountId,{method:'DELETE'});
    }
  });

  test('guest connector uploads resume after restart and a close during completion cleans the exact object',async()=>{
    const album=(await api('/albums',{method:'POST',data:{title:'Guest connector camera'}})).value.album.id;
    const manager='/albums/'+album+'/event',visitor='/events/'+album+'/collect',dest=visitor+'/uploads';
    const folder=(await api('/folders',{method:'POST',data:{name:'Guest camera folder',connectorId:connection}})).value.entry.id;
    assert.equal((await api('/albums/'+album,{method:'PATCH',data:{uploadConnectorId:connection,uploadParentId:folder}})).status,200);
    const setup=await api(manager,{method:'POST',data:{action:'setup',title:'Guest connector',closes:Date.now()+86400000}});
    const joined=await api(visitor+'/join',{method:'POST',auth:false,data:{key:setup.value.event.collectKey}});
    const session=joined.headers.get('set-cookie').split(';')[0],video=Buffer.alloc(8*1024*1024,21),tail=Buffer.from('original tail');
    const reserve=(id,size)=>api(dest,{method:'POST',session,data:{id,name:'camera.mov',size}});
    const send=(id,bytes,offset)=>fetch(base+'/api'+dest+'/'+id,{method:'PATCH',headers:{Cookie:session,'X-Openbacky':'1','Upload-Offset':String(offset),'Upload-Checksum':createHash('sha256').update(bytes).digest('hex')},body:bytes});
    const finish=id=>api(dest+'/'+id+'/complete',{method:'POST',session,data:{}});
    const first=randomUUID(),racing=randomUUID(),pending=randomUUID();
    assert.equal((await reserve(first,video.length+tail.length)).status,201);
    assert.equal((await send(first,video,0)).status,200);assert.equal(storedEntry(first),null);
    await stopApp();await startApp();
    const resume=await api(dest+'/'+first,{session});
    assert.equal(resume.value.offset,video.length);assert.equal(resume.value.parts.length,1);
    assert.equal((await send(first,tail,video.length)).status,200);
    const repair=new Database(join(directory,'openbacky.sqlite'));
    try{
      repair.exec(`CREATE TRIGGER pause_guest_publication BEFORE INSERT ON entries WHEN NEW.id='${first}' BEGIN SELECT RAISE(ABORT,'Synthetic interruption'); END`);
      assert.equal((await finish(first)).status,500);assert.equal(storedEntry(first),null);
    }finally{repair.exec('DROP TRIGGER IF EXISTS pause_guest_publication');repair.close();}
    const finalized=objects.get(reservedKey(first)).version;
    await stopApp();await startApp();
    assert.deepEqual((await finish(first)).value,{entry:{id:first,name:'camera.mov'}});
    assert.equal((await finish(first)).status,200);
    const object=objects.get('test-bucket/'+storedEntry(first).object_key);
    assert.match(object.marker,/^[0-9a-f]{64}$/);
    assert.deepEqual(object.body,Buffer.concat([video,tail]));assert.equal(storedEntry(first).version_id,finalized);
    // An uncatalogued provider object carries no evidence of this reservation.
    const collision=randomUUID();assert.equal((await reserve(collision,tail.length)).status,201);
    const privateKey=reservedKey(collision),original={body:Buffer.alloc(tail.length,77),version:randomUUID(),marker:object.marker};
    assert.notEqual(privateKey.split('/').at(-1),collision);
    objects.set(privateKey,original);
    assert.equal((await send(collision,tail,0)).status,200);
    assert.equal((await finish(collision)).status,409);assert.equal(storedEntry(collision),null);
    assert.equal((await api(dest+'/'+collision,{session,method:'DELETE'})).status,200);
    await api('/operations/retry',{method:'POST'});await api('/connectors/cleanup',{method:'POST'});
    assert.deepEqual(objects.get(privateKey),original);objects.delete(privateKey);
    const empty=randomUUID();assert.equal((await reserve(empty,0)).status,201);
    assert.equal((await finish(empty)).status,200);assert.match(objects.get(reservedKey(empty)).marker,/^[0-9a-f]{64}$/);
    // Guest album usage includes both committed and reserved connector bytes.
    assert.equal((await reserve(pending,20*1024*1024)).status,201);
    assert.equal((await reserve(randomUUID(),20*1024*1024)).status,413);
    assert.equal((await api(dest+'/'+pending,{session,method:'DELETE'})).status,200);
    assert.equal((await reserve(racing,tail.length)).status,201);
    assert.equal((await send(racing,tail,0)).status,200);
    let entered,release;
    const started=new Promise(resolve=>entered=resolve);
    // A suspended-version bucket returns the mutable null version.
    finishGate={entered,wait:new Promise(resolve=>release=resolve),version:'null'};
    const inFlight=finish(racing);
    try{
      await started;
      assert.equal((await api(manager,{method:'POST',data:{action:'close'}})).status,200);
    }finally{release();}
    assert.equal((await inFlight).status,404);
    assert.equal(storedEntry(racing),null);assert.ok(storedEntry(first));
    const abandoned=reservedKey(racing);assert.ok(objects.has(abandoned));
    assert.equal(objects.get(abandoned).version,'null');
    await api('/operations/retry',{method:'POST'});await api('/connectors/cleanup',{method:'POST'});
    assert.equal(objects.has(abandoned),false);assert.equal(multiparts.size,0);
    assert.ok(objects.has('test-bucket/'+storedEntry(first).object_key));
    await api('/albums/'+album,{method:'DELETE'});
    await api('/entries/'+folder,{method:'DELETE'});await api('/trash/'+folder,{method:'DELETE'});
    await api('/connectors/cleanup',{method:'POST'});
  });
  test('finalized provider bytes survive failed metadata publication and complete once after restart',async()=>{
    const id=randomUUID(),bytes=Buffer.from('confirmed remote bytes');
    assert.equal((await api('/uploads',{method:'POST',data:{id,name:'publication-recovery.txt',size:bytes.length,connectorId:connection}})).status,201);
    const part=await fetch(base+'/api/uploads/'+id,{method:'PATCH',headers:{Cookie:cookie,'X-Openbacky':'1','Upload-Offset':'0','Upload-Checksum':createHash('sha256').update(bytes).digest('hex')},body:bytes});
    assert.equal(part.status,200);await part.text();
    const db=new Database(join(directory,'openbacky.sqlite'));
    db.exec(`CREATE TRIGGER fixture_remote_publication BEFORE INSERT ON entries WHEN NEW.id='${id}' BEGIN SELECT RAISE(ABORT,'Synthetic publication interruption'); END;`);db.close();
    assert.equal((await api('/uploads/'+id+'/complete',{method:'POST'})).status,500);
    assert.equal(storedEntry(id),null);assert.equal(multiparts.size,0);
    assert.equal((await api('/entries?connector='+connection)).value.entries.some(entry=>entry.id===id),false);
    await stopApp();const repair=new Database(join(directory,'openbacky.sqlite'));repair.exec('DROP TRIGGER fixture_remote_publication');repair.close();await startApp();
    const completed=await api('/uploads/'+id+'/complete',{method:'POST'});assert.equal(completed.status,200,JSON.stringify(completed.value));
    const version=storedEntry(id).version_id;
    assert.equal((await api('/uploads/'+id+'/complete',{method:'POST'})).status,200);assert.equal(storedEntry(id).version_id,version);
    const downloaded=await fetch(base+'/api/entries/'+id+'/download',{headers:{Cookie:cookie}});assert.deepEqual(Buffer.from(await downloaded.arrayBuffer()),bytes);
  });
  test('empty remote files complete idempotently through durable sessions',async()=>{
    const id=randomUUID();assert.equal((await api('/uploads',{method:'POST',data:{id,name:'empty.txt',size:0,connectorId:connection}})).status,201);
    const completed=await api('/uploads/'+id+'/complete',{method:'POST'});assert.equal(completed.status,200,JSON.stringify(completed.value));
    const stored=storedEntry(id),version=stored.version_id;assert.ok(version);assert.equal(completed.value.entry.object_key,undefined);assert.equal(completed.value.entry.version_id,undefined);assert.equal(objects.get('test-bucket/'+stored.object_key).body.length,0);
    assert.equal((await api('/uploads/'+id+'/complete',{method:'POST'})).status,200);assert.equal(storedEntry(id).version_id,version);
    await api('/entries/'+id,{method:'DELETE'});await api('/trash/'+id,{method:'DELETE'});
  });
  test('expired multipart cleanup persists failures, backs off and supports administrator retry',async()=>{
    const id=randomUUID(),bytes=Buffer.from('unfinished');
    await api('/uploads',{method:'POST',data:{id,name:'abandoned.txt',size:bytes.length,connectorId:connection}});
    const uploaded=await fetch(base+'/api/uploads/'+id,{method:'PATCH',headers:{Cookie:cookie,'X-Openbacky':'1','Upload-Offset':'0','Upload-Checksum':createHash('sha256').update(bytes).digest('hex')},body:bytes});assert.equal(uploaded.status,200);await uploaded.text();
    denyAborts=true;await api('/uploads/'+id,{method:'DELETE'});await api('/operations/retry',{method:'POST'});
    const failed=(await api('/operations')).value.uploadFailures.find(item=>item.id===id);assert.equal(failed.attempts,1);assert.ok(failed.next_attempt>Date.now());assert.ok(!failed.error.includes('test-secret'));
    await stopApp();await startApp();
    assert.equal((await api('/operations')).value.uploadFailures.find(item=>item.id===id).attempts,1);
    denyAborts=false;await api('/operations/retry',{method:'POST'});
    assert.equal((await api('/operations')).value.uploadFailures.some(item=>item.id===id),false);assert.equal(multiparts.size,0);
  });
  test('persists failed deletions and disconnects only after cleanup',async()=>{
    denyDeletes=true;const entries=(await api('/entries?connector='+connection)).value.entries;
    for(const entry of entries)await api('/entries/'+entry.id,{method:'DELETE'});
    for(const entry of (await api('/trash')).value.entries)await api('/trash/'+entry.id,{method:'DELETE'});
    await api('/connectors/cleanup',{method:'POST'});
    assert.ok((await api('/connectors')).value.connectors[0].pending>0);
    assert.equal((await api('/connectors/'+connection,{method:'DELETE'})).status,409);
    await stopApp();denyDeletes=false;await startApp();
    const deadline=Date.now()+5000;
    while((await api('/connectors')).value.connectors[0].pending&&Date.now()<deadline){await api('/connectors/cleanup',{method:'POST'});await new Promise(resolve=>setTimeout(resolve,20));}
    assert.equal((await api('/connectors')).value.connectors[0].pending,0);
    assert.equal((await api('/connectors/'+connection,{method:'DELETE'})).status,200);
    assert.equal(objects.size,1);assert.equal(objects.get('test-bucket/existing-photo.jpg').body.toString(),'leave me alone');
  });
});
