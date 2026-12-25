import {test,expect,beforeAll,afterAll} from 'bun:test';
import {Database} from 'bun:sqlite';
import {spawn,type ChildProcess} from 'node:child_process';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {queueAlbumCopy} from '../server/album-upload-copies';

const directory=mkdtempSync(join(tmpdir(),'openbacky-album-uploaders-'));
let child:ChildProcess,db:Database,base='',owner='',member='',viewer='',ownerId='',memberId='',viewerId='';
const uuid=()=>crypto.randomUUID(),ids=(result:any)=>result.value.entries.map((entry:any)=>entry.id);
async function request(path:string,method='GET',body?:unknown,cookie=owner,extra:Record<string,string>={}){
  const response=await fetch(base+'/api'+path,{method,headers:{'X-Openbacky':'1',Cookie:cookie,'Content-Type':'application/json',...extra},body:body===undefined?undefined:JSON.stringify(body)});
  return {status:response.status,value:await response.json() as any,headers:response.headers};
}
function identityFree(value:any){if(!value||typeof value!=='object')return;for(const [key,item] of Object.entries(value)){expect(['uploader','uploader_kind','uploader_user_id','uploader_key','uploader_name','uploader_username','uploader_avatar_version']).not.toContain(key);identityFree(item);}}
const provenance=(id:string)=>db.prepare('SELECT uploader_kind,uploader_user_id FROM entries WHERE id=?').get(id);
async function album(title:string){const result=await request('/albums','POST',{title});expect(result.status).toBe(201);return result.value.album.id as string;}
async function grant(id:string,userId=memberId,permission:string|null='CONTRIBUTE'){expect((await request('/albums/'+id+'/grants','PUT',{userId,permission})).status).toBe(200);}
async function add(id:string,entryId:string,cookie=owner){expect((await request('/albums/'+id+'/items','POST',{entryId},cookie)).status).toBe(201);}
async function legacy(name:string,mime='image/jpeg',cookie=owner,query=''){
  const response=await fetch(base+'/api/upload?name='+encodeURIComponent(name)+query,{method:'PUT',headers:{'X-Openbacky':'1',Cookie:cookie,'Content-Type':mime,'X-Upload-Id':uuid()},body:'fixture'}),value=await response.json() as any;
  expect(response.status).toBe(201);identityFree(value);return value.entry.id as string;
}
async function start(name:string,cookie=owner,extra:Record<string,unknown>={},headers:Record<string,string>={}){const id=uuid(),result=await request('/uploads','POST',{id,name,size:0,mime:'image/jpeg',...extra},cookie,headers);expect(result.status).toBe(201);identityFree(result.value);return id;}
async function complete(id:string,cookie=owner,headers:Record<string,string>={}){const result=await request('/uploads/'+id+'/complete','POST',{},cookie,headers);expect(result.status).toBe(200);identityFree(result.value);return result.value.entry.id as string;}
function fixture(id:string,name:string,uploaderId:string|null=null,kind='unknown',mime='image/jpeg',entryOwner=ownerId,connector:string|null=null){const entry=uuid();db.prepare('INSERT INTO entries(id,owner,name,kind,size,mime,created,modified,connector_id,uploader_kind,uploader_user_id) VALUES(?,?,?,\'file\',0,?,?,?,?,?,?)').run(entry,entryOwner,name,mime,1,1,connector,kind,uploaderId);const position=db.prepare('SELECT COALESCE(MAX(position),0)+1 n FROM album_items WHERE album_id=?').get(id)!.n;db.prepare('INSERT INTO album_items(album_id,entry_id,contributor,created,position) VALUES(?,?,?,?,?)').run(id,entry,ownerId,1,position);return entry;}
async function batches(cookie=owner){for(let n=0;n<100;n++){const result=await request('/batches','GET',undefined,cookie);if(result.value.batches.every((batch:any)=>!['pending','running'].includes(batch.status)))return result.value.batches;await Bun.sleep(10);}throw Error('Synthetic copy batch did not finish.');}
async function startServer(){
  child=spawn(process.execPath,['server/index.ts'],{env:{...process.env,DATA_DIR:directory,PORT:'0',HOST:'127.0.0.1',SETUP_TOKEN:'album-uploaders-test-setup'},stdio:['ignore','pipe','pipe']});
  await new Promise<void>((resolve,reject)=>{let logs='';const timer=setTimeout(()=>reject(Error('Server startup timed out: '+logs)),10000);child.stderr!.on('data',data=>logs+=data);child.stdout!.on('data',data=>{const match=/listening on 127.0.0.1:(\d+)/.exec(String(data));if(match){base='http://127.0.0.1:'+match[1];clearTimeout(timer);resolve();}});child.once('error',error=>{clearTimeout(timer);reject(error);});});
}
beforeAll(async()=>{
  await startServer();
  const setup=await request('/auth/setup','POST',{email:'uploaders-owner@example.test',password:'uploaders-owner-password',setupToken:'album-uploaders-test-setup'});expect(setup.status).toBe(200);owner=setup.headers.get('set-cookie')!.split(';')[0];ownerId=setup.value.user.id;
  for(const label of ['member','viewer']){const created=await request('/users','POST',{email:'uploaders-'+label+'@example.test'});expect(created.status).toBe(201);const login=await request('/auth/login','POST',{email:'uploaders-'+label+'@example.test',password:created.value.temporaryPassword}),cookie=login.headers.get('set-cookie')!.split(';')[0],password=await request('/auth/password','POST',{currentPassword:created.value.temporaryPassword,newPassword:'uploaders-'+label+'-password'},cookie);expect(password.status).toBe(200);if(label==='member'){member=password.headers.get('set-cookie')!.split(';')[0];memberId=password.value.user.id;}else{viewer=password.headers.get('set-cookie')!.split(';')[0];viewerId=password.value.user.id;}}
  db=new Database(join(directory,'openbacky.sqlite'));db.exec('PRAGMA busy_timeout=5000');
});
afterAll(async()=>{db?.close();if(child&&child.exitCode===null)await new Promise<void>(resolve=>{child.once('exit',()=>resolve());child.kill('SIGTERM');});rmSync(directory,{recursive:true,force:true});});

test('self-hosted personal album copies follow the contributor’s choice across resume and repeated completion',async()=>{
  const albumId=await album('Personal copy'),name='album-keepsake.jpg',bytes=Buffer.from('album copy fixture');
  await grant(albumId);await legacy(name,'image/jpeg',member);
  const upload=await start(name,member,{albumId,size:bytes.length,alsoSaveToMyStorage:true});
  const same={id:upload,name,albumId,size:bytes.length,mime:'image/jpeg',alsoSaveToMyStorage:true};
  expect((await request('/uploads','POST',same,member)).value.alsoSaveToMyStorage).toBe(true);
  expect((await request('/uploads','POST',{...same,alsoSaveToMyStorage:false},member)).status).toBe(409);
  const incoming=await request('/uploads/'+upload);expect(incoming.value.canResume).toBe(false);expect(incoming.value.alsoSaveToMyStorage).toBeUndefined();
  expect((await request('/uploads/'+upload+'/complete','POST',{})).status).toBe(403);
  expect((await request('/uploads/'+upload+'/complete','POST',{},member)).status).toBe(409);
  expect(db.query('SELECT id FROM entries WHERE id=?').get(upload)).toBeNull();
  const part=await fetch(base+'/api/uploads/'+upload,{method:'PATCH',headers:{'X-Openbacky':'1',Cookie:member,'Upload-Offset':'0','Upload-Checksum':createHash('sha256').update(bytes).digest('hex'),'Content-Type':'application/octet-stream'},body:bytes});
  expect(part.status).toBe(200);await complete(upload,member);await complete(upload,member);
  const jobs=(await batches(member)).filter((job:any)=>job.albumUploadName===name);
  expect(jobs).toHaveLength(1);expect(jobs[0]).toMatchObject({status:'completed',completed:1});
  expect((await request('/batches/'+jobs[0].id+'/retry','POST',{},viewer)).status).toBe(404);
  const copy=db.query("SELECT * FROM entries WHERE owner=? AND name LIKE 'album-keepsake (%'").get(memberId) as any;
  expect(copy).toMatchObject({parent:null,connector_id:null,size:bytes.length});expect(copy.id).not.toBe(upload);
  expect(db.query('SELECT entry_id FROM album_items WHERE album_id=?').all(albumId)).toEqual([{entry_id:upload}]);
  await grant(albumId,memberId,null);expect((await request('/entries/'+upload,'DELETE',{})).status).toBe(200);
  const download=await fetch(base+'/api/entries/'+copy.id+'/download',{headers:{Cookie:member}});expect(download.status).toBe(200);expect(Buffer.from(await download.arrayBuffer())).toEqual(bytes);
  const denied={id:uuid(),name:'own-album.jpg',size:0,mime:'image/jpeg',albumId,alsoSaveToMyStorage:true};
  expect((await request('/uploads','POST',denied)).status).toBe(400);
});

test('self-hosted restarts finish a previously claimed personal copy without a browser session',async()=>{
  const albumId=await album('Copy recovery');await grant(albumId);
  const upload=await start('recover-personal.jpg',member,{albumId});await complete(upload,member);
  await new Promise<void>(resolve=>{child.once('exit',()=>resolve());child.kill('SIGTERM');});
  const batchId=uuid(),stamp=Date.now(),session=db.query('SELECT * FROM upload_sessions WHERE id=?').get(upload)!;
  // Recreate the durable state left by a worker that exited after claiming the job.
  db.transaction(()=>{
    db.query('UPDATE upload_sessions SET personal_copy_batch=? WHERE id=?').run(batchId,upload);
    for(const step of queueAlbumCopy({...session,personal_copy_batch:batchId},stamp))db.query(step.sql).run(...step.args);
    db.query("UPDATE batch_items SET status='processing' WHERE batch_id=?").run(batchId);
  })();
  await startServer();
  const job=()=>db.query('SELECT status,result_entry_id FROM batch_items WHERE batch_id=?').get(batchId) as any;
  for(let i=0;i<100&&job().status!=='completed';i++)await Bun.sleep(10);
  expect(job().status).toBe('completed');
  expect(db.query('SELECT id FROM entries WHERE owner=? AND name=?').all(memberId,'recover-personal.jpg')).toEqual([{id:job().result_entry_id}]);
});

test('owners discard recipient contributions without receiving the contributor grant',async()=>{
  const albumId=await album('Discard contributions'),folder=(await request('/folders','POST',{name:'Discard contributions'})).value.entry.id;
  for(const source of [{albumId},{entryId:folder}]){
    const shared=await request('/recipient-shares','POST',{...source,recipientId:memberId,permission:'CONTRIBUTE'});expect(shared.status).toBe(201);
    const input='albumId' in source?{albumShareId:shared.value.id}:{folderShareId:shared.value.id,parent:folder};
    const pending=await start('discard-'+uuid()+'.jpg',member,{...input,size:10});
    expect((await request('/uploads')).value.uploads.map((item:any)=>item.id)).toContain(pending);
    expect((await request('/uploads/'+pending,'DELETE',undefined,viewer)).status).not.toBe(200);
    expect((await request('/uploads/'+pending+'/complete','POST',{},member)).status).toBe(409);
    expect((await request('/uploads/'+pending,'DELETE')).status).toBe(200);
    expect(db.prepare('SELECT expires FROM upload_sessions WHERE id=?').get(pending)!.expires).toBe(0);
    expect(db.prepare('SELECT id FROM entries WHERE id=?').get(pending)).toBeNull();
    expect((await request('/uploads')).value.uploads.map((item:any)=>item.id)).not.toContain(pending);
    const revoked=await start('revoked-'+uuid()+'.jpg',member,{...input,size:10});
    db.prepare("UPDATE recipient_shares SET permission='VIEW' WHERE id=?").run(shared.value.id);
    expect([403,404]).toContain((await request('/uploads/'+revoked,'DELETE',undefined,member)).status);
    expect((await request('/uploads/'+revoked,'DELETE')).status).toBe(404);
    expect((await request('/uploads')).value.uploads.map((item:any)=>item.id)).not.toContain(revoked);
  }
});

test('completion records immutable authenticated actor, not album owner or request provenance',async()=>{
  const id=await album('Actor provenance');await grant(id);
  const upload=await start('actor.jpg',member,{albumId:id,uploader_user_id:ownerId,uploader_kind:'guest',uploaderId:ownerId});
  expect(ids(await request('/albums/'+id))).toEqual([]);expect((await request('/albums/'+id+'/uploaders')).value.uploaders).toEqual([]);
  const stored=db.prepare('SELECT owner,contributor,uploader_user_id FROM upload_sessions WHERE id=?').get(upload);
  expect(stored).toEqual({owner:ownerId,contributor:memberId,uploader_user_id:memberId});
  await complete(upload);expect(provenance(upload)).toEqual({uploader_kind:'account',uploader_user_id:memberId});
  await complete(upload,member);expect(provenance(upload)).toEqual({uploader_kind:'account',uploader_user_id:memberId});
  const listing=await request('/albums/'+id);expect(listing.value.entries[0].owner).toBe(ownerId);expect(listing.value.entries[0].album_contributor).toBe(memberId);expect(listing.value.entries[0].uploader.key).toBe('account:'+memberId);
  expect((await request('/albums/'+id,'GET',undefined,member)).value.entries[0].uploader.name).toBe('You');
  const own=await start('own-session.jpg');await complete(own);expect(provenance(own).uploader_user_id).toBe(ownerId);expect(db.prepare('SELECT contributed_by FROM entries WHERE id=?').get(own)!.contributed_by).toBeNull();
  const existing=await start('old-session.jpg',member,{albumId:id});db.prepare('UPDATE upload_sessions SET uploader_user_id=NULL WHERE id=?').run(existing);await complete(existing);expect(provenance(existing).uploader_user_id).toBe(memberId);
});

test('external album and folder contributions retain actor and incomplete bytes stay invisible',async()=>{
  const id=await album('External contributions'),share=await request('/recipient-shares','POST',{albumId:id,recipientId:memberId,permission:'CONTRIBUTE'});expect(share.status).toBe(201);
  const payload='synthetic',upload=await start('external-album.jpg',member,{albumShareId:share.value.id,size:payload.length});
  expect((await request('/uploads/'+upload+'/complete','POST',{},member)).status).toBe(409);expect(ids(await request('/albums/'+id))).toEqual([]);expect((await request('/albums/'+id+'/uploaders')).value.uploaders).toEqual([]);
  const patch=await fetch(base+'/api/uploads/'+upload,{method:'PATCH',headers:{'X-Openbacky':'1',Cookie:member,'Upload-Offset':'0','Upload-Checksum':createHash('sha256').update(payload).digest('hex')},body:payload});expect(patch.status).toBe(200);identityFree(await patch.json());await complete(upload,member);expect(provenance(upload).uploader_user_id).toBe(memberId);
  expect((await request('/albums/'+id)).value.entries[0].uploader.key).toBe('account:'+memberId);const received=(await request('/received/'+share.value.id,'GET',undefined,member)).value;expect(received.entries[0].uploader.key).toBe('account:'+memberId);for(const {uploader,...entry} of received.entries)identityFree(entry);await request('/recipient-shares/'+share.value.id,'PATCH',{permission:'VIEW'});identityFree((await request('/received/'+share.value.id,'GET',undefined,member)).value);await request('/recipient-shares/'+share.value.id,'PATCH',{permission:'CONTRIBUTE'});
  const folder=(await request('/folders','POST',{name:'Contributed folder'})).value.entry.id,folderShare=await request('/recipient-shares','POST',{entryId:folder,recipientId:memberId,permission:'CONTRIBUTE'});expect(folderShare.status).toBe(201);
  const folderUpload=await start('external-folder.jpg',member,{folderShareId:folderShare.value.id,parent:folder});await complete(folderUpload,member);expect(provenance(folderUpload).uploader_user_id).toBe(memberId);
  expect(db.prepare('SELECT owner,contributed_by,contribution_root FROM entries WHERE id=?').get(folderUpload)).toEqual({owner:ownerId,contributed_by:memberId,contribution_root:folder});await add(id,folderUpload);expect((await request('/albums/'+id)).value.entries.find((entry:any)=>entry.id===folderUpload).uploader.key).toBe('account:'+memberId);
});

test('uploader OR filters run before pagination, intersect other filters, and bind normalized cursor scope',async()=>{
  const id=await album('Pagination filters'),a=fixture(id,'a-first.jpg',ownerId,'account'),b=fixture(id,'b-match.jpg',memberId,'account'),c=fixture(id,'c-match.mp4',memberId,'account','video/mp4'),old=fixture(id,'d-match.jpg'),guest=fixture(id,'e-guest.jpg',null,'guest');
  const path='/albums/'+id+'?sort=name&direction=asc&limit=1&uploader=account:'+memberId,first=await request(path);
  expect(first.status).toBe(200);expect(ids(first)).toEqual([b]);expect(first.value.nextCursor).toBeTruthy();
  const second=await request(path+'&cursor='+encodeURIComponent(first.value.nextCursor));expect(ids(second)).toEqual([c]);expect(second.value.nextCursor).toBeNull();
  db.prepare('UPDATE entries SET created=2 WHERE id=?').run(b);const defaultPage=await request('/albums/'+id+'?limit=1&uploader=account:'+memberId);expect(ids(defaultPage)).toEqual([b]);expect(ids(await request('/albums/'+id+'?limit=1&uploader=account:'+memberId+'&cursor='+encodeURIComponent(defaultPage.value.nextCursor)))).toEqual([c]);
  const combined='/albums/'+id+'?sort=name&direction=asc&uploader=unknown&uploader=account:'+memberId+'&filterName=match';expect(ids(await request(combined))).toEqual([b,c,old]);
  expect(ids(await request(combined+'&type=video'))).toEqual([c]);expect(ids(await request(combined+'&type=image'))).toEqual([b,old]);
  expect((await request(path+'&type=video&cursor='+encodeURIComponent(first.value.nextCursor))).status).toBe(400);
  expect((await request(path.replace(memberId,ownerId)+'&cursor='+encodeURIComponent(first.value.nextCursor))).status).toBe(400);
  const normalized=await request(combined+'&limit=1'),reordered=combined.replace('uploader=unknown&uploader=account:'+memberId,'uploader=account:'+memberId+'&uploader=unknown&uploader=unknown');expect(ids(await request(reordered+'&limit=1&cursor='+encodeURIComponent(normalized.value.nextCursor)))).toEqual([c]);
  db.prepare('INSERT INTO entry_favourites(user_id,entry_id,created) VALUES(?,?,?)').run(ownerId,c,1);expect(ids(await request(combined+'&favourite=1'))).toEqual([c]);
  const tag=uuid();db.prepare('INSERT INTO tags(id,owner,album_id,name,normalized,created) VALUES(?,?,?,?,?,?)').run(tag,ownerId,id,'Special','special',1);db.prepare('INSERT INTO entry_tags(tag_id,entry_id,added_by,created) VALUES(?,?,?,?)').run(tag,old,ownerId,1);expect(ids(await request(combined+'&tag='+tag))).toEqual([old]);
  db.prepare('UPDATE entries SET created=? WHERE id=?').run(Date.parse('2026-10-01T12:00:00Z'),c);expect(ids(await request(combined+'&from=2026-10-01&to=2026-10-01'))).toEqual([c]);
  const facets=await request('/albums/'+id+'/uploaders?uploader=unknown&filterName=no-match&type=video&limit=1');expect(facets.value.uploaders.map((person:any)=>person.key)).toEqual(['account:'+ownerId,'account:'+memberId,'guest','unknown']);expect(JSON.stringify(facets.value)).not.toContain('@example.test');
  expect(ids(await request('/albums/'+id+'?uploader=account:'+uuid()))).toEqual([]);expect(ids(await request('/albums/'+id+'?uploader=guest'))).toEqual([guest]);expect(ids(await request('/albums/'+id+'?uploader=unknown'))).toEqual([old]);
  expect((await request('/albums/'+id)).value.album.item_count).toBe(5);expect(ids(await request('/albums/'+id+'?sort=name&direction=asc'))).toEqual([a,b,c,old,guest]);
});

test('album members see the owner’s stars, never other members’, and only where the highlight counts them',async()=>{
  const id=await album('Owner stars');await grant(id);await grant(id,viewerId,'VIEW');
  const ownerPick=fixture(id,'owner-pick.jpg'),memberPick=fixture(id,'member-pick.jpg'),plain=fixture(id,'plain.jpg');
  const star=(user:string,entry:string)=>db.prepare('INSERT INTO entry_favourites(user_id,entry_id,created) VALUES(?,?,?)').run(user,entry,1);
  star(ownerId,ownerPick);star(memberId,memberPick);star(viewerId,plain);
  const marks=async(cookie:string,path='/albums/'+id+'?sort=name&direction=asc')=>{const result=await request(path,'GET',undefined,cookie);expect(result.status).toBe(200);return Object.fromEntries(result.value.entries.map((entry:any)=>[entry.name,[!!entry.favourite,entry.owner_favourite===undefined?'-':entry.owner_favourite]]));};
  expect(await marks(viewer)).toEqual({'member-pick.jpg':[false,'-'],'owner-pick.jpg':[false,true],'plain.jpg':[true,'-']});
  expect(await marks(member)).toEqual({'member-pick.jpg':[true,'-'],'owner-pick.jpg':[false,true],'plain.jpg':[false,'-']});
  expect(await marks(viewer,'/albums/'+id)).toEqual({'owner-pick.jpg':[false,true],'member-pick.jpg':[false,'-'],'plain.jpg':[true,'-']});
  // The owner's own listing carries only their own stars.
  expect(await marks(owner)).toEqual({'member-pick.jpg':[false,'-'],'owner-pick.jpg':[true,'-'],'plain.jpg':[false,'-']});
  // The Favourites filter is yours plus the owner's; another member's star stays out.
  const favourites=async(cookie:string)=>(await request('/albums/'+id+'?sort=name&direction=asc&favourite=1','GET',undefined,cookie)).value.entries.map((entry:any)=>entry.name);
  expect(await favourites(viewer)).toEqual(['owner-pick.jpg','plain.jpg']);expect(await favourites(member)).toEqual(['member-pick.jpg','owner-pick.jpg']);expect(await favourites(owner)).toEqual(['owner-pick.jpg']);
  db.prepare('UPDATE albums SET archived=1 WHERE id=?').run(id);expect((await marks(viewer))['owner-pick.jpg']).toEqual([false,'-']);expect(await favourites(viewer)).toEqual(['plain.jpg']);
  db.prepare('UPDATE albums SET archived=0,hidden=1 WHERE id=?').run(id);expect((await marks(viewer))['owner-pick.jpg']).toEqual([false,'-']);
  // Later tests rely on the member and viewer sharing no album.
  db.prepare('DELETE FROM album_grants WHERE album_id=?').run(id);
});

test('album pages filter by date taken, not date added, in the viewer’s local days',async()=>{
  const id=await album('Taken dates'),june=Date.parse('2024-06-15T12:00:00Z'),taken=fixture(id,'taken-in-june.jpg'),added=fixture(id,'added-in-june.jpg'),clip=fixture(id,'clip-in-june.mp4',null,'unknown','video/mp4');
  db.prepare('UPDATE entries SET capture_time=?,created=? WHERE id=?').run(june,Date.parse('2026-01-01T00:00:00Z'),taken);
  db.prepare('UPDATE entries SET capture_time=?,created=? WHERE id=?').run(Date.parse('2020-01-01T00:00:00Z'),june,added);
  db.prepare('UPDATE entries SET created=? WHERE id=?').run(june,clip);
  const range='/albums/'+id+'?sort=name&direction=asc&takenFrom=2024-06-15&takenTo=2024-06-15';
  expect(ids(await request(range))).toEqual([clip,taken]);
  expect(ids(await request('/albums/'+id+'?sort=name&direction=asc&from=2024-06-15&to=2024-06-15'))).toEqual([added,clip]);
  // Thirteen hours ahead of UTC: the photo's camera clock stays on 15 June; the clip, at 01:00 on 16 June local time, moves a day.
  expect(ids(await request(range+'&takenFromOffset=-780&takenUntilOffset=-780'))).toEqual([taken]);
  expect(ids(await request('/albums/'+id+'?sort=name&direction=asc&takenFrom=2024-06-16&takenTo=2024-06-16&takenFromOffset=-780&takenUntilOffset=-780'))).toEqual([clip]);
  expect((await request('/albums/'+id+'?takenFrom=2024-06-16&takenTo=2024-06-15')).status).toBe(400);
  expect((await request('/albums/'+id+'?takenFrom=2024-06-15&takenFromOffset=9999')).status).toBe(400);
  const first=await request(range+'&limit=1');expect(ids(first)).toEqual([clip]);
  expect(ids(await request(range+'&limit=1&cursor='+encodeURIComponent(first.value.nextCursor)))).toEqual([taken]);
  expect((await request('/albums/'+id+'?sort=name&direction=asc&limit=1&cursor='+encodeURIComponent(first.value.nextCursor))).status).toBe(400);
});
test('album items show their folder only to the person who owns the file',async()=>{
  const id=await album('Reveal folders');await grant(id);const folder=uuid();
  db.prepare("INSERT INTO entries(id,owner,name,kind,size,created,modified) VALUES(?,?,?,'folder',0,1,1)").run(folder,ownerId,'Trips');
  const mine=fixture(id,'mine.jpg'),theirs=fixture(id,'theirs.jpg',memberId,'account','image/jpeg',memberId);db.prepare('UPDATE entries SET parent=? WHERE id=?').run(folder,mine);
  const item=(result:any,entry:string)=>result.value.entries.find((value:any)=>value.id===entry);
  for(const path of ['/albums/'+id,'/albums/'+id+'?sort=name']){
    const asOwner=await request(path);expect(item(asOwner,mine)).toMatchObject({parent:folder,connector_id:null});
    expect(item(asOwner,theirs)).not.toHaveProperty('parent');expect(item(asOwner,theirs)).not.toHaveProperty('connector_id');
    const asMember=await request(path,'GET',undefined,member);expect(item(asMember,theirs)).toMatchObject({parent:null,connector_id:null});
    expect(item(asMember,mine)).not.toHaveProperty('parent');expect(item(asMember,mine)).not.toHaveProperty('connector_id');
  }
});
test('legacy admin-space and device uploads record actual actor, replacements record new bytes actor',async()=>{
  const id=await album('Upload paths'),legacyId=await legacy('admin-space.jpg','image/jpeg',owner,'&space='+memberId);expect(provenance(legacyId).uploader_user_id).toBe(ownerId);await grant(id);await add(id,legacyId,member);
  const resumable=await start('admin-session.jpg',owner,{});await complete(resumable);expect(provenance(resumable).uploader_user_id).toBe(ownerId);
  const foreign=await request('/uploads?space='+memberId,'POST',{id:uuid(),name:'admin-foreign-session.jpg',size:0,mime:'image/jpeg'});expect(foreign.status).toBe(201);const foreignComplete=await request('/uploads/'+foreign.value.id+'/complete?space='+memberId,'POST',{});expect(foreignComplete.status).toBe(200);identityFree(foreignComplete.value);expect(provenance(foreign.value.id).uploader_user_id).toBe(ownerId);
  const replacement=await start('admin-space.jpg',member,{overwrite:true});await complete(replacement,member);expect(provenance(replacement).uploader_user_id).toBe(memberId);expect(provenance(legacyId)).toBeNull();
  const own=await legacy('replace-legacy.jpg');db.prepare("UPDATE entries SET uploader_kind='unknown',uploader_user_id=NULL WHERE id=?").run(own);const newer=await legacy('replace-legacy.jpg','image/jpeg',owner,'&overwrite=1');expect(provenance(newer).uploader_user_id).toBe(ownerId);
  const secret='synthetic-device-uploader-secret',device=uuid();db.prepare("INSERT INTO device_sessions(id,owner,secret_hash,platform,created) VALUES(?,?,?,'android',?)").run(device,memberId,createHash('sha256').update(secret).digest('hex'),Date.now());const headers={Authorization:'Bearer '+secret,Origin:base};
  const deviceUpload=await start('device.jpg','',{},headers);await complete(deviceUpload,'',headers);expect(provenance(deviceUpload).uploader_user_id).toBe(memberId);await add(id,deviceUpload,member);
  expect((await request('/albums/'+id)).value.entries.find((entry:any)=>entry.id===deviceUpload).uploader.key).toBe('account:'+memberId);
});

test('upgraded actor-null administrator-space sessions resume safely without guessing the original uploader',async()=>{
  const upload=uuid(),input={id:upload,name:'unproven-admin-session.jpg',size:0,mime:'image/jpeg'};
  expect((await request('/uploads?space='+memberId,'POST',input)).status).toBe(201);db.prepare('UPDATE upload_sessions SET uploader_user_id=NULL WHERE id=?').run(upload);
  expect((await request('/uploads?space='+memberId,'POST',input)).status).toBe(201);expect(db.prepare('SELECT uploader_user_id FROM upload_sessions WHERE id=?').get(upload)!.uploader_user_id).toBeNull();
  const completed=await request('/uploads/'+upload+'/complete?space='+memberId,'POST',{});expect(completed.status).toBe(200);identityFree(completed.value);expect(provenance(upload)).toEqual({uploader_kind:'unknown',uploader_user_id:null});
  const id=await album('Unproven session');await grant(id);await add(id,upload,member);expect((await request('/albums/'+id)).value.entries[0].uploader.key).toBe('unknown');
});

test('all copy paths inherit source provenance, old copies stay unknown, membership and moves do not rewrite',async()=>{
  const id=await album('Copies');await grant(id);const source=await start('copy-source.jpg',member,{albumId:id});await complete(source);
  const destination=(await request('/folders','POST',{name:'Copy destination'})).value.entry.id;
  const direct=await request('/entries/'+source+'/copy','POST',{parent:destination});expect(direct.status).toBe(201);identityFree(direct.value);expect(provenance(direct.value.entry.id)).toEqual(provenance(source));
  const treeDestination=(await request('/folders','POST',{name:'Tree destination'})).value.entry.id,tree=await request('/entries/'+destination+'/copy','POST',{parent:treeDestination});expect(tree.status).toBe(201);identityFree(tree.value);const treeFile=db.prepare('SELECT id FROM entries WHERE parent=? AND kind=\'file\'').get(tree.value.entry.id)!.id as string;expect(provenance(treeFile)).toEqual(provenance(source));
  const saved=await request('/albums/'+id+'/items/'+source+'/copy','POST',{name:'album-saved.jpg'});expect(saved.status).toBe(201);identityFree(saved.value);expect(provenance(saved.value.entry.id)).toEqual(provenance(source));await add(id,saved.value.entry.id);expect((await request('/albums/'+id)).value.entries.find((entry:any)=>entry.id===saved.value.entry.id).album_contributor).toBe(ownerId);
  expect((await request('/entries/'+saved.value.entry.id,'PATCH',{name:'renamed-saved.jpg',parent:destination})).status).toBe(200);expect(provenance(saved.value.entry.id)).toEqual(provenance(source));
  const batch=await request('/batches','POST',{kind:'copy',entryIds:[source],parent:treeDestination});expect(batch.status).toBe(202);await batches();const copied=db.prepare('SELECT result_entry_id FROM batch_items WHERE batch_id=?').get(batch.value.batch.id)!.result_entry_id as string;expect(provenance(copied)).toEqual(provenance(source));
  const share=await request('/recipient-shares','POST',{entryId:source,recipientId:viewerId});expect(share.status).toBe(201);const received=await request('/received/'+share.value.id+'/save','POST',{name:'recipient-save.jpg'},viewer);expect(received.status).toBe(201);identityFree(received.value);expect(provenance(received.value.entry.id)).toEqual(provenance(source));
  const recipientBatch=await request('/batches','POST',{sourceShare:share.value.id,entryIds:[source],name:'recipient-batch.jpg'},viewer);expect(recipientBatch.status).toBe(202);for(let n=0;n<100;n++){if(db.prepare('SELECT status FROM batch_operations WHERE id=?').get(recipientBatch.value.batch.id)!.status==='completed')break;await Bun.sleep(10);}const recipientCopied=db.prepare('SELECT result_entry_id FROM batch_items WHERE batch_id=?').get(recipientBatch.value.batch.id)!.result_entry_id as string;expect(provenance(recipientCopied)).toEqual(provenance(source));
  const old=await legacy('old-origin.jpg');db.prepare("UPDATE entries SET uploader_kind='unknown',uploader_user_id=NULL WHERE id=?").run(old);await add(id,old);const oldCopy=await request('/albums/'+id+'/items/'+old+'/copy','POST',{name:'old-copy.jpg'});expect(oldCopy.status).toBe(201);expect(provenance(oldCopy.value.entry.id)).toEqual({uploader_kind:'unknown',uploader_user_id:null});
});

test('availability and missing profiles use the same normalized keys in facets and paged listings',async()=>{
  const id=await album('Availability'),missing=fixture(id,'missing.jpg',uuid(),'account'),active=fixture(id,'active.jpg',memberId,'account'),deleted=fixture(id,'deleted.jpg',ownerId,'account');db.prepare('UPDATE entries SET deleted_at=1 WHERE id=?').run(deleted);
  const disabledOwner=fixture(id,'disabled-owner.jpg',ownerId,'account','image/jpeg',viewerId);db.prepare('UPDATE users SET disabled=1 WHERE id=?').run(viewerId);
  const connector=uuid();db.prepare("INSERT INTO connectors(id,owner,name,provider,bucket,prefix,region,credentials,created,checked) VALUES(?,?,?,'s3','synthetic','','test','not-real',1,1)").run(connector,ownerId,'Synthetic unavailable connector');fixture(id,'unassigned.jpg',ownerId,'account','image/jpeg',memberId,connector);fixture(id,'not-media.txt',ownerId,'account','text/plain');
  const page=await request('/albums/'+id+'?limit=1&uploader=unknown');expect(ids(page)).toEqual([missing]);expect(page.value.nextCursor).toBeNull();expect(page.value.entries[0].uploader.name).toBe('Unknown uploader');
  expect((await request('/albums/'+id+'/uploaders')).value.uploaders.map((person:any)=>person.key)).toEqual(['account:'+memberId,'unknown']);expect(ids(await request('/albums/'+id))).toEqual([missing,active]);expect(ids(await request('/albums/'+id+'?uploader=account:'+ownerId))).toEqual([]);
  db.prepare('UPDATE users SET disabled=1 WHERE id=?').run(memberId);expect(ids(await request('/albums/'+id+'?uploader=unknown')).sort()).toEqual([missing,active].sort());expect((await request('/albums/'+id+'/uploaders')).value.uploaders.map((person:any)=>person.key)).toEqual(['unknown']);
  db.prepare('UPDATE users SET disabled=0 WHERE id IN (?,?)').run(memberId,viewerId);expect(ids(await request('/albums/'+id))).not.toContain(deleted);expect(ids(await request('/albums/'+id))).toContain(disabledOwner);
});

test('facets and filters require Album view, retained attribution does not restore revoked rights or avatars',async()=>{
  const id=await album('Permissions');await grant(id);const source=await start('retained.jpg',member,{albumId:id});await complete(source);
  expect((await request('/albums/'+id+'/uploaders','GET',undefined,'')).status).toBe(401);expect((await request('/albums/'+id+'/uploaders','GET',undefined,viewer)).status).toBe(403);expect((await request('/albums/'+uuid()+'/uploaders')).status).toBe(404);
  await grant(id,viewerId,'VIEW');const filtered=await request('/albums/'+id+'?uploader=account:'+memberId,'GET',undefined,viewer);expect(filtered.status).toBe(200);expect(ids(filtered)).toEqual([source]);expect((await request('/albums/'+id+'/items/'+source,'DELETE',{},viewer)).status).toBe(403);
  await grant(id,memberId,null);expect((await request('/albums/'+id+'/uploaders','GET',undefined,member)).status).toBe(403);const retained=await request('/albums/'+id+'/uploaders','GET',undefined,viewer);expect(retained.status).toBe(200);expect(retained.value.uploaders[0].key).toBe('account:'+memberId);expect(retained.value.uploaders[0].avatar_id).toBeUndefined();expect(retained.value.uploaders[0].avatar_version).toBe(0);
  expect((await request('/albums/'+id+'?uploader=account:'+memberId,'GET',undefined,viewer)).value.entries[0].uploader.key).toBe('account:'+memberId);await grant(id,viewerId,null);expect((await request('/albums/'+id+'?uploader=account:'+memberId,'GET',undefined,viewer)).status).toBe(403);
});

test('equal sort values paginate stably and duplicate names keep authorized username disambiguation',async()=>{
  const id=await album('Stable names'),one=fixture(id,'same.jpg',memberId,'account'),two=fixture(id,'other.jpg',viewerId,'account');
  const path='/albums/'+id+'?sort=uploaded&direction=asc&limit=1&uploader=account:'+memberId+'&uploader=account:'+viewerId,first=await request(path),second=await request(path+'&cursor='+encodeURIComponent(first.value.nextCursor));expect([...ids(first),...ids(second)].sort()).toEqual([one,two].sort());expect(second.value.nextCursor).toBeNull();
  const names=db.prepare('SELECT id,display_name FROM users WHERE id IN (?,?)').all(memberId,viewerId);db.prepare('UPDATE users SET display_name=? WHERE id IN (?,?)').run('Same name',memberId,viewerId);
  const facets=(await request('/albums/'+id+'/uploaders')).value.uploaders;expect(facets.map((person:any)=>person.name)).toEqual(['Same name','Same name']);expect(new Set(facets.map((person:any)=>person.username)).size).toBe(2);for(const user of names)db.prepare('UPDATE users SET display_name=? WHERE id=?').run(user.display_name,user.id);
});

test('uploader query validation rejects malformed and oversized input on list and facets',async()=>{
  const id=await album('Validation');for(const suffix of ['uploader=','uploader=account:not-a-uuid','uploader=owner','uploader=account:'+ownerId.toUpperCase(),Array.from({length:51},()=> 'uploader=unknown').join('&')])for(const path of ['/albums/'+id,'/albums/'+id+'/uploaders'])expect((await request(path+'?'+suffix)).status).toBe(400);
  expect((await request('/albums/'+id+'?type=audio')).status).toBe(400);expect((await request('/albums/'+id+'/uploaders','POST',{})).status).toBe(405);
});

test('Library, received, public, mutation, retry and trash projections never expose raw or typed uploader identity',async()=>{
  const id=await album('Privacy'),source=await legacy('private-provenance.jpg');await add(id,source);
  for(const path of ['/entries','/entries?view=media','/entries/'+source+'/media','/albums/'+id+'/candidates']){const result=await request(path);expect(result.status).toBe(200);identityFree(result.value);}
  const mutation=await request('/entries/'+source,'PATCH',{name:'private-renamed.jpg'});expect(mutation.status).toBe(200);identityFree(mutation.value);
  const focal=await request('/entries/'+source+'/focal-point','PUT',{x:0.5,y:0.5});expect(focal.status).toBe(200);identityFree(focal.value);
  const share=await request('/recipient-shares','POST',{albumId:id,recipientId:viewerId});expect(share.status).toBe(201);identityFree((await request('/received/'+share.value.id,'GET',undefined,viewer)).value);identityFree((await request('/received/'+share.value.id+'?entry='+source,'GET',undefined,viewer)).value);
  const link=await request('/shares','POST',{albumId:id,hours:1});expect(link.status).toBe(201);const publicResult=await request('/public/'+link.value.path.slice(3),'GET',undefined,'');expect(publicResult.status).toBe(200);identityFree(publicResult.value);
  const resumable=await start('privacy-session.jpg');await complete(resumable);identityFree((await request('/uploads/'+resumable+'/complete','POST',{})).value);
  expect((await request('/entries/'+source,'DELETE',{})).status).toBe(200);identityFree((await request('/trash')).value);
});

test('hidden Share-files collections stay identity-free until explicitly promoted to Albums',async()=>{
  const photo=await legacy('hidden-origin.jpg'),document=await legacy('hidden-origin.txt','text/plain'),created=await request('/albums','POST',{title:'Hidden sharing collection',hidden:true,entryIds:[photo,document]});expect(created.status).toBe(201);const id=created.value.album.id;
  const listing=await request('/albums/'+id+'?type=video');expect(listing.status).toBe(200);expect(ids(listing).sort()).toEqual([photo,document].sort());identityFree(listing.value.entries);
  expect((await request('/albums/'+id+'/uploaders')).value.uploaders).toEqual([]);expect((await request('/albums/'+id+'?uploader=account:'+ownerId)).status).toBe(400);
  expect((await request('/albums/'+id+'/items/'+document,'DELETE',{})).status).toBe(200);expect((await request('/albums/'+id,'PATCH',{hidden:false})).status).toBe(200);expect((await request('/albums/'+id)).value.entries[0].uploader.key).toBe('account:'+ownerId);
});

test('self-hosted upload selections preserve their batch through commit and read revisions',async()=>{
 const id=await album('Batched additions'),notificationBatchId=uuid();await grant(id,viewerId,'VIEW');
 for(let i=0;i<20;i++){const upload=await start('batch-'+i+'.jpg',owner,{albumId:id,notificationBatchId});await complete(upload);}
 const result=await request('/notifications','GET',undefined,viewer);expect(result.status).toBe(200);
 const rows=result.value.notifications.filter((row:any)=>row.kind==='contribution'&&row.title==='Batched additions');
 expect(rows).toHaveLength(1);expect(rows[0]).toMatchObject({count:20,revision:20,read:false});expect(rows[0].message).toMatch(/added 20 photos$/);
 const marked=await request('/notifications/'+rows[0].id+'/read?revision='+rows[0].revision,'POST',{},viewer);expect(marked.value.readIds).toEqual([rows[0].id]);
 const last=await start('batch-last.jpg',owner,{albumId:id,notificationBatchId});await complete(last);
 expect((await request('/notifications/'+rows[0].id+'/read?revision=20','POST',{},viewer)).value.readIds).toEqual([]);
 const latest=(await request('/notifications','GET',undefined,viewer)).value.notifications.find((row:any)=>row.id===rows[0].id);expect(latest).toMatchObject({count:21,revision:21,read:false});
 expect((await request('/uploads','POST',{id:uuid(),name:'invalid-batch.jpg',size:0,mime:'image/jpeg',albumId:id,notificationBatchId:'../invalid'})).status).toBe(400);
});

test('self-hosted outside album accounts hear about new photos and the album reads as recently updated',async()=>{
 const id=await album('Shared outside'),notificationBatchId=uuid(),share=await request('/recipient-shares','POST',{albumId:id,recipientId:viewerId,permission:'CONTRIBUTE'});expect(share.status).toBe(201);
 db.prepare('UPDATE albums SET updated=1 WHERE id=?').run(id);const before=Date.now();
 for(let i=0;i<2;i++){const upload=await start('outside-'+i+'.jpg',owner,{albumId:id,notificationBatchId});await complete(upload);}
 const contributions=async()=>(await request('/notifications','GET',undefined,viewer)).value.notifications.filter((row:any)=>row.kind==='contribution'&&row.created>=before);
 const rows=await contributions();expect(rows).toHaveLength(1);
 expect(rows[0]).toMatchObject({count:2,target:'album',media:'photos',read:false,title:'Shared outside',path:'/received/'+share.value.id});
 for(const cookie of [owner,viewer])expect((await request('/albums','GET',undefined,cookie)).value.albums.find((item:any)=>item.id===id).updated).toBeGreaterThanOrEqual(before);
 // Adding a photo that is already in the Library (Add to album) moves the album up as well.
 db.prepare('UPDATE albums SET updated=1 WHERE id=?').run(id);const picked=await legacy('outside-library.jpg'),added=Date.now();await add(id,picked);
 expect((await request('/albums')).value.albums.find((item:any)=>item.id===id).updated).toBeGreaterThanOrEqual(added);
 expect((await contributions()).map((row:any)=>row.count).sort()).toEqual([1,2]);
 // Once the share ends, nothing new arrives and the old entry no longer opens the album.
 db.prepare('UPDATE recipient_shares SET expires_at=1 WHERE id=?').run(share.value.id);
 const late=await start('outside-late.jpg',owner,{albumId:id,notificationBatchId});await complete(late);
 expect((await contributions()).find((row:any)=>row.id===rows[0].id)).toMatchObject({count:2,path:null,title:'This content is no longer available to you'});expect(await contributions()).toHaveLength(2);
});

test('self-hosted outside View recipients see the owner named but not other contributors',async()=>{
 const id=await album('Named carefully'),share=await request('/recipient-shares','POST',{albumId:id,recipientId:viewerId,permission:'VIEW'});expect(share.status).toBe(201);await grant(id,memberId,'CONTRIBUTE');
 for(const [person,name] of [[ownerId,'Owner Ola'],[memberId,'Member Mo']])db.prepare('UPDATE users SET display_name=? WHERE id=?').run(name,person);
 const before=Date.now(),fromMember=await legacy('named-member.jpg','image/jpeg',member);await add(id,fromMember,member);await add(id,await legacy('named-owner.jpg'));
 const inbox=async()=>(await request('/notifications','GET',undefined,viewer)).value.notifications.filter((row:any)=>row.kind==='contribution'&&row.created>=before).map((row:any)=>[row.actorName,row.message]).sort();
 expect(await inbox()).toEqual([[null,'Someone added 1 photo'],['Owner Ola','Owner Ola added 1 photo']]);
 db.prepare("UPDATE recipient_shares SET permission='CONTRIBUTE' WHERE id=?").run(share.value.id);
 expect(await inbox()).toEqual([['Member Mo','Member Mo added 1 photo'],['Owner Ola','Owner Ola added 1 photo']]);
 // A hidden collection keeps contributors private even with Contribute, as the received view does.
 db.prepare('UPDATE albums SET hidden=1 WHERE id=?').run(id);
 expect(await inbox()).toEqual([[null,'Someone added 1 photo'],['Owner Ola','Owner Ola added 1 photo']]);
 db.prepare('UPDATE albums SET hidden=0 WHERE id=?').run(id);
});
