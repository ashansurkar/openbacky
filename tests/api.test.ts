import { test, describe, beforeAll as before, afterAll as after } from 'bun:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { createHash } from 'node:crypto';
import http from 'node:http';
import { Database } from 'bun:sqlite';
import {searchHttpCases} from './helpers/search-api-cases';

const data = mkdtempSync(join(tmpdir(), 'openbacky-test-'));
let child, base, cookie = '', logs = '';
async function start() {
  child = spawn(process.execPath, ['server/index.ts'], { env: { ...process.env, PORT:'0', HOST:'127.0.0.1', DATA_DIR:data, SETUP_TOKEN:'test-setup-key-long-enough-key', MAX_UPLOAD_BYTES:'2048', STORAGE_QUOTA_BYTES:'4096' }, stdio:['ignore','pipe','pipe'] });
  await new Promise((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error('Server startup timeout: '+logs)),10000);
    child.stderr.on('data', d=>logs+=d);
    child.stdout.on('data', d=>{logs+=d;const match=/listening on 127.0.0.1:(\d+)/.exec(String(d));if(match){base='http://127.0.0.1:'+match[1];clearTimeout(timeout);resolve();}});
    child.once('exit',code=>{clearTimeout(timeout);reject(new Error('Server exited '+code+': '+logs));});
  });
}
async function stop() { const proc=child; if(proc.exitCode!==null)return;await new Promise(resolve=>{proc.once('exit',resolve);proc.kill('SIGTERM');}); }
async function request(path,{method='GET',body,headers={},auth=true,raw=false}={}){
  const response=await fetch(base+'/api'+path,{method,headers:{'X-Openbacky':'1',...(auth&&cookie?{Cookie:cookie}:{}),...(body!==undefined&&!raw?{'Content-Type':'application/json'}:{}),...headers},body:body===undefined?undefined:raw?body:JSON.stringify(body)});
  const text=await response.text();let value;try{value=JSON.parse(text);}catch{value=text;}
  return {status:response.status,value,headers:response.headers};
}
before(start);
after(async()=>{await stop();rmSync(data,{recursive:true,force:true});});

describe('owner, files, shares and security boundaries',()=>{
  let folder, file, childFolder, photoId;
  test('requires setup key, rejects cross-origin and unauthenticated access',async()=>{
    assert.equal((await request('/entries',{auth:false})).status,401);
    assert.equal((await request('/auth/setup',{method:'POST',body:{email:'owner@example.com',password:'long-test-password',setupToken:'wrong'}})).status,401);
    assert.equal((await request('/auth/setup',{method:'POST',headers:{Origin:'https://evil.example'},body:{}})).status,403);
    assert.equal((await request('/auth/setup',{method:'POST',headers:{'X-Openbacky':''},body:{}})).status,403);
    const result=await request('/auth/setup',{method:'POST',body:{email:'owner@example.com',password:'long-test-password',setupToken:'test-setup-key-long-enough-key'}});
    assert.equal(result.status,200);cookie=result.headers.get('set-cookie').split(';')[0];
    assert.match(result.headers.get('set-cookie'),/HttpOnly/);
    assert.equal((await request('/auth/status')).value.user.email,'owner@example.com');assert.equal((await request('/auth/status')).value.user.hasAvatar,false);
    const limits=await request('/entitlements',{method:'PATCH',body:{maxStorageBytes:4096,maxUploadBytes:2048,maxMembers:4,maxConnectors:2,maxPrivateShares:3}});assert.equal(limits.status,200);assert.deepEqual(limits.value.entitlements,{definitionVersion:1,maxStorageBytes:4096,maxUploadBytes:2048,maxMembers:4,maxConnectors:2,maxPrivateShares:3});assert.deepEqual((await request('/entitlements')).value,limits.value);
    const profile=await request('/profile',{method:'PATCH',body:{displayName:'Open Backy Owner',username:'openbacky.owner'}});assert.equal(profile.status,200);assert.equal(profile.value.user.displayName,'Open Backy Owner');assert.equal(profile.value.user.username,'openbacky.owner');
    assert.equal((await request('/profile',{method:'PATCH',body:{displayName:'Owner',username:'not valid'}})).status,400);
    const avatar=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=','base64');
    const uploaded=await request('/profile/avatar',{method:'PUT',raw:true,body:avatar,headers:{'Content-Type':'image/png'}});assert.equal(uploaded.status,200);assert.equal(uploaded.value.user.avatarVersion,1);assert.equal(uploaded.value.user.hasAvatar,true);
    const image=await request('/avatars/'+result.value.user.id);assert.equal(image.status,200);assert.equal(image.headers.get('content-type'),'image/png');assert.equal(image.headers.get('x-content-type-options'),'nosniff');
    assert.equal((await request('/profile/avatar',{method:'PUT',raw:true,body:'<svg/>',headers:{'Content-Type':'image/svg+xml'}})).status,415);
    const removed=await request('/profile/avatar',{method:'DELETE'});assert.equal(removed.value.user.avatarVersion,2);assert.equal(removed.value.user.hasAvatar,false);assert.equal((await request('/auth/status')).value.user.hasAvatar,false);assert.equal((await request('/avatars/'+result.value.user.id)).status,404);
    assert.equal((await request('/auth/setup',{method:'POST',body:{password:'long-test-password'}})).status,409);
  });
  test('folders reject traversal and duplicate names',async()=>{
    assert.equal((await request('/folders',{method:'POST',body:{name:'../escape'}})).status,400);
    const result=await request('/folders',{method:'POST',body:{name:'Documents'}});assert.equal(result.status,201);folder=result.value.entry;
    assert.equal((await request('/folders',{method:'POST',body:{name:'Documents'}})).status,409);
    childFolder=(await request('/folders',{method:'POST',body:{name:'Nested',parent:folder.id}})).value.entry;
    assert.equal((await request('/entries/'+folder.id,{method:'PATCH',body:{parent:childFolder.id}})).status,400);
  });
  test('streams bytes, retries idempotently, searches and downloads ranges',async()=>{
    const id=randomUUID();const payload='hello openBacky';const options={method:'PUT',raw:true,body:payload,headers:{'X-Upload-Id':id,'Content-Type':'text/plain'}};
    const result=await request('/upload?name=notes.txt&parent='+folder.id,options);assert.equal(result.status,201);file=result.value.entry;
    assert.equal(file.size,Buffer.byteLength(payload));
    assert.equal((await request('/upload?name=notes.txt&parent='+folder.id,options)).status,200);
    assert.equal((await request('/entries/'+file.id+'/download')).value,payload);
    const range=await request('/entries/'+file.id+'/download',{headers:{Range:'bytes=6-9'}});assert.equal(range.status,206);assert.equal(range.value,'open');
    assert.equal(range.headers.get('content-disposition'),'attachment; filename="notes.txt"');assert.equal(range.headers.get('content-type'),'text/plain');
    assert.equal((await request('/entries?q=notes')).value.entries[0].id,file.id);
    photoId=randomUUID();
    assert.equal((await request('/upload?name=memory.jpg&parent='+folder.id,{method:'PUT',raw:true,body:'image',headers:{'X-Upload-Id':photoId,'Content-Type':'image/jpeg'}})).status,201);
    const media=(await request('/entries?view=media')).value.entries;
    assert.deepEqual(media.map(entry=>entry.id),[photoId]);
    assert.equal(media[0].preview_kind,'image');
    assert.deepEqual((await request('/entries?view=media&parent='+folder.id+'&sort=uploaded&direction=desc')).value.entries.map(entry=>entry.id),[photoId]);
    assert.deepEqual((await request('/entries?view=media&parent='+childFolder.id+'&sort=uploaded&direction=desc')).value.entries,[]);
    const folderListing=(await request('/entries?view=files&sort=name')).value.entries;
    assert.deepEqual(folderListing.find(entry=>entry.id===folder.id).folder_stats,{total:3,media:1,other_files:1,total_size:Buffer.byteLength(payload)+5,cover_id:photoId});
    assert.deepEqual((await request('/entries?view=files&parent='+folder.id)).value.entries.find(entry=>entry.id===childFolder.id).folder_stats,{total:0,media:0,other_files:0,total_size:0,cover_id:null});
    for(const direction of ['asc','desc']){
      const ids=[];let cursor=null;
      do{const listing=await request('/entries?view=files&parent='+folder.id+'&sort=name&direction='+direction+'&limit=1'+(cursor?'&cursor='+encodeURIComponent(cursor):''));assert.equal(listing.status,200);ids.push(...listing.value.entries.map(entry=>entry.id));cursor=listing.value.nextCursor;}while(cursor);
      assert.equal(ids[0],childFolder.id);assert.deepEqual(new Set(ids),new Set([childFolder.id,file.id,photoId]));
    }
    assert.equal((await request('/entries/'+photoId+'/favourite',{method:'PUT'})).status,200);
    assert.deepEqual((await request('/search?favourite=1')).value.results.map(entry=>entry.id),[photoId]);
    assert.equal((await request('/entries/'+file.id+'/download',{auth:false})).status,401);
    assert.equal((await request('/upload?name=huge.bin',{method:'PUT',raw:true,body:'x'.repeat(2049),headers:{'X-Upload-Id':randomUUID()}})).status,413);
    assert.equal((await request('/entries/'+file.id,{method:'PATCH',body:{name:'renamed.txt'}})).status,200);
    const duplicate=await request('/upload?name=renamed.txt&parent='+folder.id,{method:'PUT',raw:true,body:'replacement',headers:{'X-Upload-Id':randomUUID()}});
    assert.equal(duplicate.status,409);assert.equal(duplicate.value.code,'FILE_EXISTS');assert.equal(duplicate.value.canOverwrite,true);assert.match(duplicate.value.error,/already exists/);
    const originalId=file.id;
    const replacement=await request('/upload?name=renamed.txt&parent='+folder.id+'&overwrite=1',{method:'PUT',raw:true,body:'replacement',headers:{'X-Upload-Id':randomUUID()}});
    assert.equal(replacement.status,201);assert.equal(replacement.value.replaced,true);file=replacement.value.entry;
    assert.equal((await request('/entries/'+originalId+'/download')).status,404);
    assert.equal((await request('/entries/'+file.id+'/download')).value,'replacement');
  });
  test('public links expire and revoke without exposing token hashes',async()=>{
    const result=await request('/shares',{method:'POST',body:{entryId:file.id,hours:1}});assert.equal(result.status,201);
    const token=result.value.path.split('/').at(-1);
    assert.equal((await request('/public/'+token,{auth:false})).value.name,'renamed.txt');
    assert.equal((await request('/public/'+token+'/download',{auth:false})).value,'replacement');
    const listing=(await request('/shares')).value.shares;assert.equal(listing[0].token_hash,undefined);
    await request('/shares/'+result.value.id,{method:'DELETE'});
    assert.equal((await request('/public/'+token,{auth:false})).status,404);
    const expiring=await request('/shares',{method:'POST',body:{entryId:file.id,hours:1}});
    const db=new Database(join(data,'openbacky.sqlite'));db.prepare('UPDATE shares SET expires=1 WHERE id=?').run(expiring.value.id);db.close();
    assert.equal((await request('/public/'+expiring.value.path.split('/').at(-1),{auth:false})).status,404);
  });
  test('owners copy new and legacy addresses without changing access or exposing address material',async()=>{
    const created=await request('/shares',{method:'POST',body:{entryId:file.id,hours:1,password:'link-test-password',allowDownload:false}});
    const {id,path}=created.value,copy=()=>request('/shares/'+id+'/address',{method:'POST',body:{}});
    assert.equal((await copy()).value.path===path,true);
    assert.equal((await request('/shares/'+id+'/address',{method:'POST',auth:false,body:{}})).status,401);
    const db=new Database(join(data,'openbacky.sqlite'));
    try{
      assert.equal(db.query('SELECT cipher FROM share_addresses WHERE share_id=?').get(id).cipher.includes(path.slice(3)),false);
      db.query('DELETE FROM share_addresses WHERE share_id=?').run(id);
      const [first,again]=await Promise.all([copy(),copy()]);
      assert.equal(first.status,200);assert.equal(first.value.path===again.value.path,true);
      const original='/public/'+path.slice(3),alias='/public/'+first.value.path.slice(3);
      for(const address of [original,alias]){
        assert.equal((await request(address,{auth:false})).status,401);
        const unlock=await request(address+'/unlock',{auth:false,method:'POST',body:{password:'link-test-password'}});
        assert.equal(unlock.status,200);assert.equal((await request(address+'/download',{auth:false,headers:{Cookie:unlock.headers.get('set-cookie').split(';')[0]}})).status,403);
      }
      for(const listing of ['/shares','/shares?sort=name']){
        const row=(await request(listing)).value.shares.find(item=>item.id===id);
        for(const field of ['path','cipher','source_hash','address_hash','token_hash','password_hash'])assert.equal(field in row,false);
      }
      assert.equal((await request('/shares/'+id+'/files')).value.files[0].id,file.id);
      db.query('UPDATE shares SET expires=1 WHERE id=?').run(id);
      assert.equal((await copy()).status,410);
      db.query('UPDATE shares SET expires=0 WHERE id=?').run(id);
      await request('/shares/'+id,{method:'DELETE'});assert.equal((await copy()).status,404);
      for(const address of [original,alias])assert.equal((await request(address,{auth:false})).status,404);
    }finally{db.close();}
  });
  test('collection filters stay scoped across Library, Albums and Shared links',async()=>{
    const tagged=await request('/organization/tags?entry='+photoId,{method:'POST',body:{name:'Keepsakes'}});assert.equal(tagged.status,200);const tag=tagged.value.tags[0].id;
    const album=(await request('/albums',{method:'POST',body:{title:'Keepsakes album'}})).value.album;
    assert.equal((await request('/albums/'+album.id+'/items',{method:'POST',body:{entryId:photoId}})).status,201);
    const cover=(await request('/albums?sort=name&direction=asc')).value.albums.find(item=>item.id===album.id);assert.equal(cover.cover_entry_id,photoId);assert.equal(cover.cover_kind,'image');
    const albumTag=await request('/organization/tags?album='+album.id+'&entry='+photoId,{method:'POST',body:{name:'Album keepsakes'}});assert.equal(albumTag.status,200);
    const detailTag=albumTag.value.tags[0].id;
    const entryPath='/entries?view=media&connector=all&sort=uploaded&direction=desc';
    assert.deepEqual((await request('/entries?view=media&sort=size&direction=asc&fileType=jpeg')).value.entries.map(item=>item.id),[photoId]);
    assert.deepEqual((await request('/albums/'+album.id+'?sort=size&fileType=jpeg')).value.entries.map(item=>item.id),[photoId]);
    assert.deepEqual((await request('/albums/'+album.id+'?sort=size&fileType=png')).value.entries,[]);
    assert.deepEqual((await request(entryPath+'&tag='+tag)).value.entries.map(item=>item.id),[photoId]);
    assert.deepEqual((await request(entryPath+'&favourite=1&filterName=memory')).value.entries.map(item=>item.id),[photoId]);
    assert.deepEqual((await request(entryPath+'&tag='+detailTag)).value.entries,[]);
    assert.equal((await request(entryPath+'&from=2026-02-30')).status,400);
    assert.deepEqual((await request('/albums?sort=name&direction=asc&tag='+tag)).value.albums.map(item=>item.id),[album.id]);
    assert.deepEqual((await request('/albums/'+album.id+'?sort=uploaded&tag='+detailTag)).value.entries.map(item=>item.id),[photoId]);
    assert.deepEqual((await request('/albums/'+album.id+'?sort=uploaded&tag='+tag)).value.entries,[]);
    const first=await request('/shares',{method:'POST',body:{entryId:photoId,hours:1}}),second=await request('/shares',{method:'POST',body:{entryId:photoId,hours:1}});assert.equal(first.status,201);assert.equal(second.status,201);
    const path='/shares?sort=uploaded&direction=desc&tag='+tag+'&limit=1',page1=await request(path);assert.equal(page1.status,200);assert.equal(page1.value.shares.length,1);assert.equal(page1.value.shares[0].token_hash,undefined);assert.equal(page1.value.shares[0].password_hash,undefined);assert.equal(page1.value.shares[0].owner_display_name,'Open Backy Owner');assert.equal(page1.value.shares[0].owner_username,'openbacky.owner');assert.equal(page1.value.shares[0].allow_download,1);assert.equal(page1.value.shares[0].protected,false);assert.ok(page1.value.nextCursor);
    const page2=await request(path+'&cursor='+encodeURIComponent(page1.value.nextCursor));assert.equal(page2.status,200);assert.equal(page2.value.shares.length,1);assert.equal(page2.value.nextCursor,null);
    assert.equal((await request(path.replace('tag='+tag,'tag='+detailTag))).value.shares.length,0);
    assert.equal((await request('/shares?sort=name&filterName=memory&favourite=1')).value.shares.length,2);
    assert.equal((await request(path+'&filterName=missing&cursor='+encodeURIComponent(page1.value.nextCursor))).status,400);
    const plain=(await request('/shares')).value.shares.find(item=>item.id===first.value.id);assert.equal(plain.owner_username,'openbacky.owner');assert.equal(plain.token_hash,undefined);assert.equal(plain.password_hash,undefined);await request('/shares/'+first.value.id,{method:'DELETE'});await request('/shares/'+second.value.id,{method:'DELETE'});
  });
  test('search HTTP contract preserves validation, headers and fallthrough',async()=>{
    await searchHttpCases(request);
  });
  test('search people follows current album grants and disabled accounts',async()=>{
    const sql=new Database(join(data,'openbacky.sqlite')),owner=(await request('/auth/status')).value.user.id;
    const viewer=randomUUID(),token=randomUUID(),album=randomUUID();
    try{
      sql.prepare("INSERT INTO users(id,email,password,role,created,display_name,username) VALUES(?,'search-viewer@example.test','unused','MEMBER',1,'Search Viewer','search.viewer')").run(viewer);
      sql.prepare('INSERT INTO sessions(token,user_id,expires) VALUES(?,?,?)').run(createHash('sha256').update(token).digest('hex'),viewer,Date.now()+100000);
      sql.prepare("INSERT INTO albums(id,owner,title,created) VALUES(?,?,'Search pilot',1)").run(album,owner);
      sql.prepare('INSERT INTO album_items(album_id,entry_id,contributor,created) VALUES(?,?,?,1)').run(album,photoId,viewer);
      const people=async(asViewer=false)=>(await request('/search/people',{headers:asViewer?{Cookie:'openbacky_session='+token}:{}})).value.members;
      assert.ok((await people()).some(item=>item.id===viewer));assert.deepEqual(await people(true),[]);
      sql.prepare("INSERT INTO album_grants(album_id,user_id,permission) VALUES(?,?,'VIEW')").run(album,viewer);
      assert.deepEqual(await people(true),[{id:viewer,display_name:'Search Viewer',username:'search.viewer'}]);
      sql.prepare('DELETE FROM album_grants WHERE album_id=? AND user_id=?').run(album,viewer);assert.deepEqual(await people(true),[]);
      sql.prepare('UPDATE users SET disabled=1 WHERE id=?').run(viewer);assert.ok(!(await people()).some(item=>item.id===viewer));
      sql.prepare('UPDATE users SET disabled=0 WHERE id=?').run(viewer);
      sql.prepare("INSERT INTO album_grants(album_id,user_id,permission) VALUES(?,?,'VIEW')").run(album,viewer);
      sql.prepare('UPDATE users SET disabled=1 WHERE id=?').run(owner);assert.deepEqual(await people(true),[]);
    }finally{
      sql.prepare('UPDATE users SET disabled=0 WHERE id=?').run(owner);sql.prepare('DELETE FROM albums WHERE id=?').run(album);sql.prepare('DELETE FROM users WHERE id=?').run(viewer);sql.close();
    }
  });
  test('edited photos enforce library ownership and quota before publishing a copy',async()=>{
    const sql=new Database(join(data,'openbacky.sqlite')),viewer=randomUUID(),token=randomUUID(),id=randomUUID();
    sql.exec('PRAGMA busy_timeout=3000');
    const limits=(await request('/entitlements')).value.entitlements;
    const image=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=','base64');
    try{
      const source=await request('/upload?name=quota-photo.png',{method:'PUT',raw:true,body:image,headers:{'X-Upload-Id':id,'Content-Type':'image/png'}});
      assert.equal(source.status,201);
      const path='/entries/'+id+'/edited-copy',body={requestId:randomUUID(),modified:source.value.entry.modified,recipe:{version:1,turns:0,crop:{x:0,y:0,width:1,height:1}}};
      sql.prepare("INSERT INTO users(id,email,password,role,created) VALUES(?,'photo-viewer@example.test','unused','MEMBER',1)").run(viewer);
      sql.prepare('INSERT INTO sessions(token,user_id,expires) VALUES(?,?,?)').run(createHash('sha256').update(token).digest('hex'),viewer,Date.now()+100000);
      assert.equal((await request(path,{method:'POST',body,headers:{Cookie:'openbacky_session='+token}})).status,404);
      assert.equal((await request('/entitlements',{method:'PATCH',body:{...limits,maxStorageBytes:image.length}})).status,200);
      const denied=await request(path,{method:'POST',body});assert.equal(denied.status,413);assert.match(denied.value.error,/quota/i);
      assert.equal((await request('/entries?q=quota-photo-edited')).value.entries.length,0);
      assert.equal((await request('/entries/'+id+'/download')).status,200);
    }finally{
      await request('/entitlements',{method:'PATCH',body:limits});
      await request('/entries/'+id,{method:'DELETE'});await request('/trash/'+id,{method:'DELETE'});
      sql.prepare('DELETE FROM users WHERE id=?').run(viewer);sql.close();
    }
  });
  test('a camera RAW is prepared for the editor only for its owner and is never edited in place',async()=>{
    const sql=new Database(join(data,'openbacky.sqlite')),viewer=randomUUID(),token=randomUUID(),id=randomUUID(),png=randomUUID();
    sql.exec('PRAGMA busy_timeout=3000');
    const image=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=','base64');
    try{
      const source=await request('/upload?name=camera-raw-check.dng',{method:'PUT',raw:true,body:Buffer.from('not a real camera raw'),headers:{'X-Upload-Id':id,'Content-Type':'application/octet-stream'}});
      assert.equal(source.status,201);
      assert.equal((await request('/upload?name=raw-check-plain.png',{method:'PUT',raw:true,body:image,headers:{'X-Upload-Id':png,'Content-Type':'image/png'}})).status,201);
      sql.prepare("INSERT INTO users(id,email,password,role,created) VALUES(?,'raw-viewer@example.test','unused','MEMBER',1)").run(viewer);
      sql.prepare('INSERT INTO sessions(token,user_id,expires) VALUES(?,?,?)').run(createHash('sha256').update(token).digest('hex'),viewer,Date.now()+100000);
      const path='/entries/'+id+'/edit-source',recipe={version:1,turns:0,crop:{x:0,y:0,width:1,height:1}};
      assert.equal((await request(path,{headers:{Cookie:'openbacky_session='+token}})).status,404);
      assert.equal((await request('/entries/'+png+'/edit-source')).status,415);
      // These bytes are not a picture, so preparing or copying fails cleanly and nothing is added.
      const prepared=await request(path);assert.equal(prepared.status,422);assert.equal(prepared.value.error,'Could not open this RAW photo.');
      assert.equal((await request('/entries/'+id+'/edit',{method:'PUT',body:{requestId:randomUUID(),modified:source.value.entry.modified,recipe}})).status,415);
      assert.equal((await request('/entries/'+id+'/edited-copy',{method:'POST',body:{requestId:randomUUID(),modified:source.value.entry.modified,recipe}})).status,422);
      assert.equal((await request('/entries?q=camera-raw-check-edited')).value.entries.length,0);
    }finally{
      for(const entry of [id,png]){await request('/entries/'+entry,{method:'DELETE'});await request('/trash/'+entry,{method:'DELETE'});}
      sql.prepare('DELETE FROM users WHERE id=?').run(viewer);sql.close();
    }
  });
  test('interrupted and concurrent duplicate uploads leave no visible partial file',async()=>{
    const id=randomUUID();
    const connection=http.request(base+'/api/upload?name=interrupted.txt',{method:'PUT',headers:{Cookie:cookie,'X-Openbacky':'1','X-Upload-Id':id,'Content-Length':'512'}});
    connection.on('error',()=>{});connection.write('partial');
    const deadline=Date.now()+3000;
    while(!readdirSync(join(data,'blobs')).includes(id+'.part')&&Date.now()<deadline) await new Promise(resolve=>setTimeout(resolve,10));
    assert.ok(readdirSync(join(data,'blobs')).includes(id+'.part'));
    assert.equal((await request('/upload?name=interrupted.txt',{method:'PUT',raw:true,body:'x'.repeat(512),headers:{'X-Upload-Id':id}})).status,409);
    assert.equal((await request('/entries?q=interrupted')).value.entries.length,0);
    connection.destroy();
    const cleanupDeadline=Date.now()+3000;
    while(readdirSync(join(data,'blobs')).includes(id+'.part')&&Date.now()<cleanupDeadline) await new Promise(resolve=>setTimeout(resolve,10));
    assert.ok(!readdirSync(join(data,'blobs')).includes(id+'.part'));
    const retry=await request('/upload?name=interrupted.txt',{method:'PUT',raw:true,body:'complete',headers:{'X-Upload-Id':id}});
    assert.equal(retry.status,201);await request('/entries/'+id,{method:'DELETE'});
  });
  test('quota enforcement and empty file support',async()=>{
    const ids=[randomUUID(),randomUUID()];
    for(let i=0;i<2;i++)assert.equal((await request('/upload?name=quota'+i,{method:'PUT',raw:true,body:'x'.repeat(2000),headers:{'X-Upload-Id':ids[i]}})).status,201);
    assert.equal((await request('/upload?name=quota0',{method:'PUT',raw:true,body:'x'.repeat(2000),headers:{'X-Upload-Id':ids[0]}})).status,200);
    assert.equal((await request('/upload?name=over-quota',{method:'PUT',raw:true,body:'x'.repeat(100),headers:{'X-Upload-Id':randomUUID()}})).status,413);
    const empty=await request('/upload?name=empty',{method:'PUT',raw:true,body:'',headers:{'X-Upload-Id':randomUUID()}});assert.equal(empty.status,201);
    assert.equal((await request('/entries/'+empty.value.entry.id+'/download')).value,'');
  });
  test('persists data across restart, removes descendants, invalidates sessions',async()=>{
    await stop();await start();assert.equal((await request('/entries?q=renamed')).value.entries[0].id,file.id);
    await request('/entries/'+folder.id,{method:'DELETE'});
    assert.equal((await request('/entries/'+file.id+'/download')).status,404);
    assert.ok(readdirSync(join(data,'blobs')).includes(file.id),'Trash retains originals');
    assert.equal((await request('/trash/'+folder.id,{method:'DELETE'})).status,200);
    assert.ok(!readdirSync(join(data,'blobs')).includes(file.id));
    assert.equal((await request('/shares')).value.shares.length,0);
    await request('/auth/logout',{method:'POST'});
    assert.equal((await request('/entries')).status,401);
    assert.equal((await request('/auth/login',{method:'POST',body:{email:'owner@example.com',password:'bad'}})).status,401);
    assert.equal((await request('/auth/login',{method:'POST',body:{email:'owner@example.com',password:'long-test-password'}})).status,200);
  });
  test('serves the PWA shell and permits only its known bootstrap script',async()=>{
    const response=await fetch(base+'/');assert.equal(response.status,200);
    const html=await response.text();assert.match(response.headers.get('content-type'),/text\/html/);
    const policy=response.headers.get('content-security-policy');
    for(const match of html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)) {
      if(match[1].trim()) assert.ok(policy.includes('sha256-'+createHash('sha256').update(match[1]).digest('base64')));
    }
    assert.ok(policy.includes("'wasm-unsafe-eval'"));assert.ok(!policy.includes("'unsafe-eval'"));
    const phoneDirectives=policy.split(';').map(directive=>directive.trim()).filter(directive=>directive.includes('https://device-photos.openbacky.invalid'));
    assert.equal(phoneDirectives.length,1);assert.match(phoneDirectives[0],/^img-src /);
    const manifest=await (await fetch(base+'/manifest.webmanifest')).json();
    assert.equal(manifest.background_color,'#f6f4f1');assert.equal(manifest.theme_color,'#f6f4f1');
    assert.doesNotMatch(html,/fonts\.(?:googleapis|gstatic)\.com/);assert.match(html,/name="theme-color" content="#f6f4f1"/);assert.match(html,/viewport-fit=cover/);
    for(const icon of manifest.icons) assert.equal((await fetch(base+icon.src)).headers.get('content-type'),'image/png');
    assert.equal((await fetch(base+'/service-worker.js')).headers.get('content-type'),'text/javascript');
    const sharePage=await fetch(base+'/s/'+'a'.repeat(43));assert.equal(sharePage.status,200);assert.match(await sharePage.text(),/sveltekit/);
  });
  test('keeps pages, API responses and shared files out of search results while allowing crawlers to read that',async()=>{
    const shell=await fetch(base+'/');assert.match(await shell.text(),/<meta name="robots" content="noindex, nofollow"\/>/);
    for(const path of ['/','/s/'+'a'.repeat(43),'/guest/'+'b'.repeat(43),'/api/health','/api/public/'+'a'.repeat(43),'/api/entries'])assert.equal((await fetch(base+path)).headers.get('x-robots-tag'),'noindex, nofollow',path);
    const robots=await fetch(base+'/robots.txt');assert.equal(robots.status,200);assert.match(robots.headers.get('content-type'),/^text\/plain/);
    const rules=await robots.text();assert.match(rules,/^User-agent: \*$/m);assert.match(rules,/^Allow: \/$/m);assert.doesNotMatch(rules,/^Disallow:/m);
  });
});


test('self-hosted correlation IDs preserve server-generated request IDs on success and denial',async()=>{
  for(const path of ['/health','/entries']){
    const correlationId=randomUUID(),result=await request(path,{auth:false,headers:{'X-Correlation-ID':correlationId}});
    assert.equal(result.headers.get('X-Correlation-ID'),correlationId);
    assert.match(result.headers.get('X-Request-ID'),/^[0-9a-f-]{36}$/);
    assert.notEqual(result.headers.get('X-Request-ID'),correlationId);
    if(result.status>=400)assert.equal(result.value.requestId,result.headers.get('X-Request-ID'));
  }
  for(const value of ['private-secret',randomUUID()+'junk','a'.repeat(1000)]){
    const result=await request('/health',{headers:{'X-Correlation-ID':value}});
    assert.equal(result.headers.get('X-Correlation-ID'),result.headers.get('X-Request-ID'));
    assert.notEqual(result.headers.get('X-Correlation-ID'),value);
  }
});
