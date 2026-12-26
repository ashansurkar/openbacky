import {checkAlbumSeries,exerciseAlbumSeries,seriesChecks} from './helpers/album-series';
import {test,expect,describe,beforeAll,afterAll} from 'bun:test';
import {Database} from 'bun:sqlite';
import {fetchUploadChunk} from '../src/lib/upload-retry';
import {spawn} from 'node:child_process';
import {request as httpRequest} from 'node:http';
import {existsSync,mkdtempSync,readFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {albumLinksSchema} from '../server/album-links-schema';
import {albumLinkPreviewTags} from '../server/share-preview';
import {exerciseGuestGallery} from './helpers/guest-gallery';
import {HOSTED_RUNTIME} from './runtimes';

const meta=(html:string,name:string)=>new RegExp(`<meta (?:property|name)="${name.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')}" content="([^"]*)"/>`).exec(html)?.[1]??null;

// The public self-hosted source omits cloudflare/; the parity check runs where the hosted runtime exists.
test.skipIf(!HOSTED_RUNTIME)('the D1 migration and the self-hosted schema stay identical',()=>{
  const d1=readFileSync('cloudflare/migrations/0073_album_member_links.sql','utf8');
  expect(d1).toContain(albumLinksSchema);
  expect(d1.trim().endsWith('UPDATE schema_meta SET version=73;')).toBe(true);
});

test('album link previews stay generic unless the owner shows the title and cover',()=>{
  const token='T'.repeat(43);
  const generic=albumLinkPreviewTags(null,'https://photos.example',token);
  expect(meta(generic,'og:title')).toBe('An openBacky album');
  expect(meta(generic,'og:image')).toBe('https://photos.example/icons/brand/social-card-1200x630.png');
  const shown=albumLinkPreviewTags({title:'Family <trip>',cover:true},'https://photos.example',token);
  expect(meta(shown,'og:title')).toBe('Family &lt;trip&gt;');
  expect(meta(shown,'og:image')).toBe(`https://photos.example/api/album-links/${token}/cover`);
});

describe('self-hosted album links and access requests',()=>{
  const data=mkdtempSync(join(tmpdir(),'openbacky-album-links-'));
  let child:any,base='',owner='',logs='';
  async function api(path:string,{method='GET',body,raw,type,cookie=owner}:{method?:string;body?:any;raw?:Uint8Array;type?:string;cookie?:string}={}){
    const response=await fetch(base+'/api'+path,{method,headers:{'X-Openbacky':'1',...(cookie?{Cookie:cookie}:{}),...(raw?{'X-Upload-Id':crypto.randomUUID()}:{}),'Content-Type':type||'application/json'},body:raw??(body===undefined?undefined:JSON.stringify(body))});
    const text=await response.text();let value:any;try{value=JSON.parse(text);}catch{value=text;}
    return {status:response.status,value,headers:response.headers};
  }
  async function member(email:string){
    const created=await api('/users',{method:'POST',body:{email,role:'MEMBER'}});
    const login=await api('/auth/login',{method:'POST',cookie:'',body:{email,password:created.value.temporaryPassword}});
    const changed=await api('/auth/password',{method:'POST',cookie:login.headers.get('set-cookie')!.split(';')[0],body:{currentPassword:created.value.temporaryPassword,newPassword:'album-link-password-'+email}});
    const session=changed.headers.get('set-cookie')!.split(';')[0];
    return {session,user:(await api('/auth/status',{cookie:session})).value.user};
  }
  beforeAll(async()=>{
    child=spawn(process.execPath,['server/index.ts'],{env:{...process.env,PORT:'0',HOST:'127.0.0.1',DATA_DIR:data,SETUP_TOKEN:'album-links-setup-long-enough-key',PUBLIC_ORIGIN:'https://family.example.test'}});
    await new Promise<void>((resolve,reject)=>{
      const timeout=setTimeout(()=>reject(new Error('Server startup timeout: '+logs)),10000);
      child.stderr.on('data',(d:any)=>logs+=d);
      child.stdout.on('data',(d:any)=>{logs+=d;const match=/listening on 127.0.0.1:(\d+)/.exec(String(d));if(match){base='http://127.0.0.1:'+match[1];clearTimeout(timeout);resolve();}});
      child.once('exit',(code:number)=>{clearTimeout(timeout);reject(new Error('Server exited '+code+': '+logs));});
    });
    owner=(await api('/auth/setup',{method:'POST',cookie:'',body:{email:'owner@example.com',password:'long-test-password',setupToken:'album-links-setup-long-enough-key'}})).headers.get('set-cookie')!.split(';')[0];
  });
  afterAll(async()=>{if(child?.exitCode===null)await new Promise(resolve=>{child.once('exit',resolve);child.kill('SIGTERM');});rmSync(data,{recursive:true,force:true});});

  for(const [index,check] of seriesChecks.entries())test('album series '+check,async()=>{
    const account=async(name:string)=>{
      const {user,session}=await member('outing-'+name+index+'@example.test');
      return {id:user.id,session};
    };
    await checkAlbumSeries((actor,path,method,body)=>api(path,{method,body,cookie:actor.session}),check,{
      host:await account('host'),author:await account('author'),viewer:await account('viewer'),
      manager:await account('manager'),admin:{id:(await api('/auth/status')).value.user.id,session:owner}
    });
  });
  test('album series invitation, contributor ownership and separate direct grants',async()=>{
  const friend=await member('series-friend@example.test'),viewer=await member('series-viewer@example.test');
  const me=(await api('/auth/status')).value.user;
  expect((await api('/album-series',{cookie:''})).status).toBe(401);
  await exerciseAlbumSeries((actor,path,method,body)=>api(path,{method,body,cookie:actor.session}),{id:me.id,session:owner},{id:friend.user.id,session:friend.session},{id:viewer.user.id,session:viewer.session});
 });
 async function collection(title:string) {
    const id=(await api('/albums',{method:'POST',body:{title}})).value.album.id;
    const manager='/albums/'+id+'/event',visit='/events/'+id+'/collect',dest=visit+'/uploads';
    const setup={action:'setup',title,closes:Date.now()+86_400_000};
    const opened=await api(manager,{method:'POST',body:setup});
    expect(opened.status).toBe(200);expect(opened.value.event.origin).toBe('https://family.example.test');
    const key=opened.value.event.collectKey;
    async function join(cookie=''){
      const response=await api(visit+'/join',{cookie,method:'POST',body:{key}});
      expect(response.status).toBe(200);
      const header=response.headers.get('set-cookie')!;
      expect(header.includes('HttpOnly')&&header.includes('Secure')&&header.includes('Path=/api'+visit+';')).toBe(true);
      return header.split(';')[0];
    }
    return {id,manager,visit,dest,setup,key,join};
  }
  function patch(path:string,cookie:string,bytes:Buffer,offset=0,digest=new Bun.CryptoHasher('sha256').update(bytes).digest('hex')){
    return fetchUploadChunk(()=>fetch(base+'/api'+path,{method:'PATCH',headers:{Cookie:cookie,'X-Openbacky':'1','Upload-Offset':String(offset),'Upload-Checksum':digest},body:bytes}));
  }
  test('guest upload links are owner-only, album-scoped and excluded from hidden or archived albums',async()=>{
    const c=await collection('Guest permissions'),other=await collection('Second album'),guest=await c.join(),m=await member('guest-manager@example.test');
    expect((await c.join(guest))===guest).toBe(true);
    expect((await api('/albums/'+c.id+'/grants',{method:'PUT',body:{userId:m.user.id,permission:'MANAGE'}})).status).toBe(200);
    for(const mutation of [undefined,c.setup,{action:'close'}]){
      const options={method:mutation?'POST':'GET',body:mutation};
      expect((await api(c.manager,{...options,cookie:m.session})).status).toBe(404);
      expect((await api(c.manager,{...options,cookie:guest})).status).toBe(401);
    }
    const own=(await api('/albums',{method:'POST',cookie:m.session,body:{title:'Member album'}})).value.album.id;
    expect((await api('/albums/'+own+'/event',{method:'POST',body:c.setup})).status).toBe(404);
    expect((await api(other.visit+'/join',{cookie:'',method:'POST',body:{key:c.key}})).status).toBe(404);
    expect((await api(other.dest,{cookie:guest})).status).toBe(404);
    expect((await api('/albums/'+c.id,{cookie:guest})).status).toBe(401);
    expect((await api(c.manager,{method:'POST',body:{action:'publish'}})).status).toBe(400);
    expect((await api(c.visit,{cookie:guest})).value).toEqual({title:c.setup.title,closes:c.setup.closes,collectionId:expect.any(String),revision:0});
    expect((await api('/sharing/overview')).value.items.find(i=>i.id===c.id)?.addPhotosUntil).toBe(c.setup.closes);
    expect((await api('/sharing/overview',{cookie:m.session})).value.items.some(i=>i.id===c.id)).toBe(false);
    const cross=await fetch(base+'/api'+c.visit+'/join',{method:'POST',headers:{Origin:'https://other.example','X-Openbacky':'1'},body:JSON.stringify({key:c.key})});
    expect(cross.status).toBe(403);
    const hidden=(await api('/albums',{method:'POST',body:{title:'Hidden',hidden:true}})).value.album;
    expect((await api('/albums/'+hidden.id+'/event',{method:'POST',body:c.setup})).status).toBe(404);
    await api('/albums/'+c.id,{method:'PATCH',body:{archived:true}});
    expect((await api(c.dest,{cookie:guest})).status).toBe(404);
    expect((await api(c.manager,{method:'POST',body:c.setup})).status).toBe(404);
  });

  test('album editor includes active legacy manager links only while the manager has access',async()=>{
    const {session,user}=await member('former-issuer@example.test');
    const id=(await api('/albums',{method:'POST',body:{title:'Old view link'}})).value.album.id;
    const base='/albums/'+id;
    expect((await api(base+'/grants',{method:'PUT',body:{userId:user.id,permission:'MANAGE'}})).status).toBe(200);
    const link=(await api(base+'/links',{method:'POST',body:{minutes:0}})).value;
    const target=base+'/links/'+link.id,options={method:'PATCH',body:{previousUpdated:null,allowDownload:false}};
    const db=new Database(join(data,'openbacky.sqlite'));
    try{
      db.query("UPDATE shares SET owner=?,access_kind='standard' WHERE id=?").run(user.id,link.id);
      expect((await api(base+'/grants')).value.links).toMatchObject([{id:link.id,status:'active'}]);
      expect((await api(target,{...options,cookie:session})).status).toBe(403);
      expect((await api(target,options)).status).toBe(200);
      expect((await api(target+'/copy',{method:'POST',body:{}})).value.path===link.path).toBe(true);
      const [saved]=(await api(base+'/grants')).value.links;
      expect(saved.allow_download).toBe(0);
      db.query("UPDATE album_grants SET permission='VIEW' WHERE album_id=? AND user_id=?").run(id,user.id);
      expect((await api(base+'/grants')).value.links).toHaveLength(0);
      expect((await api(target,{method:'PATCH',body:{previousUpdated:saved.updated,allowDownload:true}})).status).toBe(409);
    }finally{db.close();}
  });

  test('Shared Links lists existing guest upload links alongside ordinary links only for their owner',async()=>{
    const c=await collection('Links inventory fixture'),m=await member('links-inventory@example.test');
    const share=await api('/shares',{method:'POST',body:{albumId:c.id,minutes:60}});expect(share.status).toBe(201);
    const path='/shares?include=guest-uploads&sort=name&filterName=Links%20inventory&limit=1';
    const first=(await api(path)).value;
    expect(first.nextCursor).toBeTruthy();
    const second=(await api(path+'&cursor='+encodeURIComponent(first.nextCursor))).value;
    const rows=[...first.shares,...second.shares];
    expect(new Set(rows.map(r=>r.id)).size).toBe(2);
    const upload=rows.find(r=>r.link_type==='guest-upload');
    expect(upload).toMatchObject({album_id:c.id,name:'Links inventory fixture',expires:c.setup.closes,owner:rows[0].owner});
    expect(JSON.stringify(upload).includes(c.key)).toBe(false);
    expect((await api('/shares/'+upload.id+'/files',{cookie:m.session})).status).toBe(404);
    expect((await api(path+'&all=1',{cookie:m.session})).value.shares).toHaveLength(0);
    expect((await api('/albums/'+c.id+'/event',{method:'POST',body:{action:'close'}})).status).toBe(200);
    expect((await api(path)).value.nextCursor).toBeNull();
    expect((await api(path)).value.shares[0].id).toBe(share.value.id);
  });

  test('self-hosted guest gallery isolates generations, previews and original downloads',async()=>{
    const id=(await api('/albums',{method:'POST',body:{title:'Guest gallery'}})).value.album.id;
    const {reader,path,download,final,close}=await exerciseGuestGallery(id,(path,method,body,cookie=owner,headers)=>
      fetch(base+'/api'+path,{method,headers:{Cookie:cookie,'X-Openbacky':'1','Content-Type':'application/json',...headers},
        body:Buffer.isBuffer(body)?body:JSON.stringify(body)}));
    const db=new Database(join(data,'openbacky.sqlite'));
    db.exec('PRAGMA busy_timeout=3000;PRAGMA foreign_keys=ON');
    try{
      const read=(suffix:string)=>fetch(base+'/api'+suffix,{headers:{Cookie:reader,Range:'bytes=0-3'}});
      db.query('DELETE FROM upload_sessions WHERE id=?').run(final);
      const manager=await member('guest-attribution@example.test');
      expect((await api('/albums/'+id+'/grants',{method:'PUT',body:{userId:manager.user.id,permission:'MANAGE'}})).status).toBe(200);
      const ownerView=(await api('/albums/'+id+'?uploader=guest')).value;
      expect(ownerView.entries.find(item=>item.id===final).uploader.name).toBe('Mia Chen');
      const memberView=(await api('/albums/'+id,{cookie:manager.session})).value;
      expect(memberView.entries.find(item=>item.id===final).uploader.name).toBe('Guest uploader');
      expect(JSON.stringify(memberView)).not.toContain('Mia Chen');
      expect((await read(download)).status).toBe(206);
      // A burst of camera shots can share a timestamp. Pagination still needs a stable tie-breaker.
      const ownerId=db.query('SELECT owner FROM albums WHERE id=?').get(id).owner;
      const created=Date.now();
      db.transaction(()=>{
        for(let i=0;i<37;i++){
          const entry=crypto.randomUUID();
          db.query("INSERT INTO entries(id,owner,name,kind,size,mime,created,modified,uploader_kind) VALUES(?,?,?,'file',1,'image/jpeg',?,?,'guest')").run(entry,ownerId,entry+'.jpg',created,created);
          db.query("INSERT INTO album_items(album_id,entry_id,contributor,created,position) VALUES(?,?,?,?,?)").run(id,entry,ownerId,created,100+i);
          db.query("INSERT INTO album_guest_files(album_id,entry_id,collection_id) SELECT album_id,?,collection_id FROM album_upload_links WHERE album_id=?").run(entry,id);
        }
      })();
      const page=await (await read(path)).json();
      expect(page.items).toHaveLength(36);
      const more=await (await read(path+'?before='+encodeURIComponent(page.next))).json();
      expect(more.next).toBeNull();
      expect(new Set([...page.items,...more.items].map(item=>item.id)).size).toBe(38);
      db.query("DELETE FROM entries WHERE id IN (SELECT entry_id FROM album_guest_files WHERE album_id=?) AND created=? AND id!=?").run(id,created,final);

      db.query('UPDATE entries SET deleted_at=1 WHERE id=?').run(final);
      expect((await read(download)).status).toBe(404);
      db.query('UPDATE entries SET deleted_at=NULL WHERE id=?').run(final);
      db.query('UPDATE albums SET archived=1 WHERE id=?').run(id);
      expect((await read(path)).status).toBe(404);
      db.query('UPDATE albums SET archived=0 WHERE id=?').run(id);
      db.query('UPDATE album_upload_links SET closes=1 WHERE album_id=?').run(id);
      expect((await read(download)).status).toBe(404);
      expect((await read(path)).status).toBe(404);
    }finally{db.close();await close();}
  },15000);

  test('twelve guest browsers save independent byte-identical originals with the same camera filename',async()=>{
    const c=await collection('A dozen cameras');
    const folder=(await api('/folders',{method:'POST',body:{name:'Family originals'}})).value.entry.id;
    expect((await api('/albums/'+c.id,{method:'PATCH',body:{uploadParentId:folder}})).status).toBe(200);
    const phones=await Promise.all(Array.from({length:12},async(_,i)=>({cookie:await c.join(),id:crypto.randomUUID(),bytes:Buffer.from([0,255,i,0]),name:'IMG_0001.HEIC',guestName:i?'Relative '+i:'   '})));
    expect(new Set(phones.map(p=>p.cookie)).size).toBe(12);
    const db=new Database(join(data,'openbacky.sqlite'),{readonly:true});
    try{
      await Promise.all(phones.map(async p=>{
        const created=await api(c.dest,{method:'POST',cookie:p.cookie,body:{id:p.id,name:p.name,guestName:p.guestName,size:p.bytes.length,mime:'',parent:'unused',connectorId:'unused'}});
        expect(created.status).toBe(201);
        expect(Object.keys(created.value).sort()).toEqual(['expires','id','name','offset','partSize','parts','size','status','transport'].sort());
        const pending=await api(c.dest,{cookie:p.cookie,method:'POST',body:{action:'resume',guestName:p.guestName}});
        expect(pending.value.uploads.map(u=>u.id)).toEqual([p.id]);
        const anonymous=await api(c.dest,{cookie:p.cookie});
        expect(anonymous.value.uploads.map(u=>u.id)).toEqual(p.guestName.trim()?[]:[p.id]);
      }));
      const p=phones[0],other=phones[1],path=c.dest+'/'+p.id;
      for(const method of ['GET','DELETE','PATCH'])expect((await api(path,{method,cookie:other.cookie})).status).toBe(404);
      expect((await api(path+'/complete',{method:'POST',cookie:other.cookie})).status).toBe(404);
      expect((await api(c.dest,{method:'POST',cookie:other.cookie,body:{id:p.id,name:p.name,size:4}})).status).toBe(409);
      expect((await api('/uploads/'+p.id)).status).toBe(404);
      expect((await api('/uploads')).value.uploads.some(u=>u.id===p.id)).toBe(false);
      expect((await api(path+'/complete',{method:'POST',cookie:p.cookie})).status).toBe(409);
      expect((await patch(path,p.cookie,p.bytes,0,'0'.repeat(64))).status).toBe(422);
      await Promise.all(phones.map(async p=>expect((await patch(c.dest+'/'+p.id,p.cookie,p.bytes)).status).toBe(200)));
      expect(db.query('SELECT COUNT(*) n FROM album_items WHERE album_id=?').get(c.id)).toEqual({n:0});
      expect((await patch(path,p.cookie,p.bytes)).status).toBe(200);
      for(const phone of phones){
        const receipt=()=>api(c.dest+'/'+phone.id+'/complete',{method:'POST',cookie:phone.cookie});
        expect((await receipt()).value).toEqual({entry:{id:phone.id,name:phone.name}});
        expect((await receipt()).value).toEqual({entry:{id:phone.id,name:phone.name}});
        const url=base+'/api/albums/'+c.id+'/items/'+phone.id+'/download';
        expect((await fetch(url,{headers:{Cookie:phone.cookie}})).status).toBe(401);
        const original=await fetch(url,{headers:{Cookie:owner}});
        expect(original.status).toBe(200);
        expect(Buffer.from(await original.arrayBuffer())).toEqual(phone.bytes);
        expect(db.query('SELECT parent,connector_id,mime,uploader_kind,uploader_user_id FROM entries WHERE id=?').get(phone.id)).toEqual({parent:folder,connector_id:null,mime:'image/heic',uploader_kind:'guest',uploader_user_id:null});
      }
      const entries=(await api('/albums/'+c.id)).value.entries;
      for(const phone of phones)expect(entries.find(item=>item.id===phone.id).uploader.name).toBe(phone.guestName.trim()||'Guest uploader');
      expect(db.query('SELECT COUNT(*) n,COUNT(DISTINCT name) names FROM entries WHERE parent=?').get(folder)).toEqual({n:12,names:12});
    }finally{db.close();}
  });

  test('completed guest receipts survive a destination change and stay bound to the original browser',async()=>{
    const c=await collection('Receipt replay'),guest=await c.join(),other=await c.join();
    const bytes=Buffer.from('camera'),body={id:crypto.randomUUID(),name:'original.jpg',size:bytes.length};
    const path=c.dest+'/'+body.id;
    const reserve=(cookie,details=body)=>api(c.dest,{method:'POST',cookie,body:details});
    const complete=cookie=>api(path+'/complete',{method:'POST',cookie});
    expect((await reserve(guest)).status).toBe(201);
    expect((await patch(path,guest,bytes)).status).toBe(200);
    const receipt=await complete(guest);expect(receipt.status).toBe(200);
    const pending={...body,id:crypto.randomUUID()};
    expect((await reserve(guest,pending)).status).toBe(201);
    const folder=(await api('/folders',{method:'POST',body:{name:'New receipt destination'}})).value.entry.id;
    expect((await api('/albums/'+c.id,{method:'PATCH',body:{uploadParentId:folder}})).status).toBe(200);
    expect((await complete(guest)).value).toEqual(receipt.value);
    const replay=await reserve(guest);expect(replay.status).toBe(201);expect(replay.value.status).toBe('complete');
    expect((await reserve(guest,{...body,name:'different.jpg'})).status).toBe(409);
    expect((await reserve(other)).status).toBe(409);
    expect((await complete(other)).status).toBe(404);
    expect((await patch(c.dest+'/'+pending.id,guest,bytes)).status).toBe(404);
    expect((await api('/entries/'+body.id,{method:'DELETE'})).status).toBe(200);
    expect((await complete(guest)).status).toBe(410);
    expect((await reserve(guest)).status).toBe(410);
    await api('/operations/retry',{method:'POST',body:{}});
  });

  test('pending guest slots leave room for other browsers, albums and signed-in uploads',async()=>{
    const family=await collection('Family slots'),friends=await collection('Friends slots');
    const reserve=(c,cookie)=>api(c.dest,{cookie,method:'POST',body:{id:crypto.randomUUID(),name:'phone.jpg',size:1}});
    try{
      // Twelve family browsers can each have four files in flight.
      for(let i=0;i<12;i++){
        const cookie=await family.join();
        for(let j=0;j<4;j++)expect((await reserve(family,cookie)).status).toBe(201);
        if(i===0)expect((await reserve(family,cookie)).status).toBe(429);
      }
      expect((await reserve(family,await family.join())).status).toBe(429);
      for(let i=0;i<6;i++){
        const cookie=await friends.join();
        for(let j=0;j<4;j++)expect((await reserve(friends,cookie)).status).toBe(201);
      }
      expect((await reserve(friends,await friends.join())).status).toBe(429);
      const ownerUpload=await api('/uploads',{method:'POST',body:{id:crypto.randomUUID(),name:'owners-camera.jpg',size:1}});
      expect(ownerUpload.status).toBe(201);
      expect((await api('/uploads/'+ownerUpload.value.id,{method:'DELETE'})).status).toBe(200);
    }finally{
      for(const c of [family,friends])await api(c.manager,{method:'POST',body:{action:'close'}});
      await api('/operations/retry',{method:'POST',body:{}});
    }
  });

  test('guest reservations enforce quotas and are reclaimed after expiry or closing',async()=>{
    const c=await collection('Guest quota'),guest=await c.join(),db=new Database(join(data,'openbacky.sqlite'));
    db.exec('PRAGMA busy_timeout=3000');
    const create=(body:any)=>api(c.dest,{method:'POST',cookie:guest,body:{id:crypto.randomUUID(),name:'A.mov',size:6,...body}});
    try{
      for(const name of ['../film.mov','card.svg','bad\nname.jpg','shell.html'])expect((await create({name})).status).toBe(400);
      expect((await create({size:-1})).status).toBe(413);
      expect((await create({size:11*1024**3})).status).toBe(413);
      const before=(await api('/storage')).value.managedUsed;
      db.query("INSERT INTO workspace_entitlements(workspace,definition_version,updated,max_storage_bytes) VALUES('installation',1,0,?) ON CONFLICT(workspace) DO UPDATE SET max_storage_bytes=excluded.max_storage_bytes").run(before+9);
      const one=await create({});expect(one.status).toBe(201);
      expect((await create({})).status).toBe(413);
      const pending=c.dest+'/'+one.value.id;
      expect((await patch(pending,guest,Buffer.from('abcdef'))).status).toBe(200);
      const extended=await api(c.manager,{method:'POST',body:{...c.setup,closes:c.setup.closes+60000}});
      expect(extended.value.event.collectKey===c.key).toBe(true);
      await api(c.manager,{method:'POST',body:{action:'close'}});
      expect((await api(pending+'/complete',{cookie:guest,method:'POST'})).status).toBe(404);
      expect((await patch(pending,guest,Buffer.from('def'),3)).status).toBe(404);
      await api('/operations/retry',{method:'POST',body:{}});
      expect(existsSync(join(data,'uploads',one.value.id))).toBe(false);
      expect(db.query('SELECT id FROM entries WHERE id=?').get(one.value.id)).toBeNull();
      const reopened=await api(c.manager,{method:'POST',body:c.setup});
      expect(reopened.value.event.collectKey===c.key).toBe(false);
      expect((await api(c.visit+'/join',{cookie:'',method:'POST',body:{key:c.key}})).status).toBe(404);
      const last=await collection('Expiring upload'),cookie=await last.join(),id=crypto.randomUUID();
      await api(last.dest,{method:'POST',cookie,body:{id,name:'last.png',size:3}});
      expect((await patch(last.dest+'/'+id,cookie,Buffer.from('abc'))).status).toBe(200);
      const closes=Date.now()+250;
      expect((await api(last.manager,{method:'POST',body:{...last.setup,closes}})).status).toBe(200);
      expect(db.query('SELECT expires FROM upload_sessions WHERE id=?').get(id)).toEqual({expires:closes});
      await Bun.sleep(Math.max(0,closes-Date.now()+1));
      expect((await api(last.dest+'/'+id+'/complete',{cookie,method:'POST'})).status).toBe(404);
      await api('/operations/retry',{method:'POST',body:{}});
      expect(db.query('SELECT id FROM upload_sessions WHERE id=?').get(id)).toBeNull();
      expect(existsSync(join(data,'uploads',id))).toBe(false);
    }finally{db.query("UPDATE workspace_entitlements SET max_storage_bytes=NULL WHERE workspace='installation'").run();db.close();}
  });

  test('closing while a local part is being received discards the bytes',async()=>{
    const c=await collection('Live transfer'),guest=await c.join(),id=crypto.randomUUID(),bytes=Buffer.from('123456');
    const path=c.dest+'/'+id;
    await api(c.dest,{cookie:guest,method:'POST',body:{id,name:'camera.mov',size:bytes.length}});
    const request=httpRequest(base+'/api'+path,{method:'PATCH',headers:{Cookie:guest,'X-Openbacky':'1','Content-Length':bytes.length,'Upload-Offset':'0','Upload-Checksum':new Bun.CryptoHasher('sha256').update(bytes).digest('hex')}});
    const status=new Promise<number|undefined>((resolve,reject)=>{request.on('error',reject);request.on('response',res=>{res.resume();resolve(res.statusCode);});});
    try{
      request.write(bytes.subarray(0,3));
      // Wait until the writer actually holds its session before closing the link.
      let busy=false;
      for(let i=0;i<100&&!busy;i++){busy=(await api(path,{cookie:guest})).status===503;if(!busy)await Bun.sleep(5);}
      expect(busy).toBe(true);
      expect((await api(c.manager,{method:'POST',body:{action:'close'}})).status).toBe(200);
      request.end(bytes.subarray(3));expect(await status).toBe(404);
      expect(existsSync(join(data,'uploads',id))).toBe(false);
    }finally{request.destroy();await status.catch(()=>{});}
  });

  test('deleting an album releases guest reservations for cleanup',async()=>{
    const c=await collection('Remove album'),cookie=await c.join(),id=crypto.randomUUID();
    await api(c.dest,{cookie,method:'POST',body:{id,name:'camera.mov',size:3}});
    expect((await patch(c.dest+'/'+id,cookie,Buffer.from('123'))).status).toBe(200);
    await api('/albums/'+c.id,{method:'DELETE'});
    expect((await api(c.dest+'/'+id+'/complete',{method:'POST',cookie})).status).toBe(404);
    await api('/operations/retry',{method:'POST',body:{}});
    expect(existsSync(join(data,'uploads',id))).toBe(false);
    const db=new Database(join(data,'openbacky.sqlite'),{readonly:true});
    try{expect(db.query('SELECT id FROM upload_sessions WHERE id=?').get(id)).toBeNull();}
    finally{db.close();}
  });

  test('the sharing overview lists every way something is shared, only for its owner',async()=>{
    const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=','base64');
    const photo=(await api('/upload?name=overview.png',{method:'PUT',raw:png,type:'image/png'})).value.entry;
    const album=(await api('/albums',{method:'POST',body:{title:'Overview album',entryIds:[photo.id]}})).value.album;
    const quiet=(await api('/albums',{method:'POST',body:{title:'Not shared',entryIds:[photo.id]}})).value.album;
    const folder=(await api('/folders',{method:'POST',body:{name:'Overview folder'}})).value.entry;
    const viewer=await member('overview@example.com');
    await api('/albums/'+album.id+'/grants',{method:'PUT',body:{userId:viewer.user.id,permission:'VIEW'}});
    await api('/albums/'+album.id+'/member-link',{method:'PUT',body:{}});
    await api('/albums/'+album.id+'/links',{method:'POST',body:{minutes:60}});
    await api('/shares',{method:'POST',body:{entryId:folder.id,minutes:0}});
    const expired=await api('/shares',{method:'POST',body:{entryId:photo.id,minutes:5}});
    const items=(await api('/sharing/overview')).value.items;
    expect(items.find((item:any)=>item.id===album.id)).toMatchObject({type:'album',household:1,links:1,albumLink:true,guests:0,addPhotosUntil:null});
    expect(items.find((item:any)=>item.id===folder.id)).toMatchObject({type:'folder',links:1});
    expect(items.find((item:any)=>item.id===photo.id)).toMatchObject({type:'file',links:1,parent:null});
    expect(items.some((item:any)=>item.id===quiet.id)).toBe(false);
    expect((await api('/sharing/overview',{cookie:viewer.session})).value.items).toEqual([]);
    await api('/shares/'+expired.value.id,{method:'DELETE'});
    expect((await api('/sharing/overview')).value.items.some((item:any)=>item.id===photo.id)).toBe(false);
  });
  test('one link opens the album for people with access and lets others ask',async()=>{
    const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=','base64');
    const photo=(await api('/upload?name=trip.png',{method:'PUT',raw:png,type:'image/png'})).value.entry;
    const album=(await api('/albums',{method:'POST',body:{title:'Family trip',entryIds:[photo.id]}})).value.album;
    const [asha,ravi]=[await member('asha@example.com'),await member('ravi@example.com')];
    // Only the owner (or an administrator with access) manages the link.
    expect((await api('/albums/'+album.id+'/member-link',{cookie:asha.session})).status).toBe(403);
    const created=await api('/albums/'+album.id+'/member-link',{method:'PUT',body:{}});
    expect(created.status).toBe(200);expect(created.value.link).toMatchObject({preview:false,requests:true});
    expect((await api('/albums/'+album.id+'/member-link',{method:'PUT',body:{createOnly:true,preview:true}})).status).toBe(409);
    const token=created.value.link.path.split('/').at(-1);
    // Signed out, and without the opt-in, the link says nothing about the album.
    expect((await api('/album-links/'+token,{cookie:''})).value).toEqual({signedIn:false,title:null,canRequest:true});
    expect((await api('/album-links/'+token+'/cover',{cookie:''})).status).toBe(404);
    expect((await api('/album-links/'+token,{cookie:asha.session})).value).toEqual({signedIn:true,access:'none',title:null,canRequest:true,request:null});
    if(existsSync('build/index.html')){const html=await (await fetch(base+'/a/'+token)).text();expect(meta(html,'og:title')).toBe('An openBacky album');}
    // With the opt-in, the title and cover show.
    expect((await api('/albums/'+album.id+'/member-link',{method:'PUT',body:{preview:true}})).value.link.preview).toBe(true);
    for(const change of [{requests:false},{replace:true}]){
      const stale=await api('/albums/'+album.id+'/member-link',{method:'PUT',body:{...change,previousUpdated:created.value.link.updated}});
      expect(stale.status).toBe(409);
    }
    expect((await api('/album-links/'+token,{cookie:''})).value.title).toBe('Family trip');
    expect([200,202]).toContain((await api('/album-links/'+token+'/cover',{cookie:''})).status);
    if(existsSync('build/index.html')){const html=await (await fetch(base+'/a/'+token)).text();expect(meta(html,'og:title')).toBe('Family trip');}
    // Asking notifies the owner once; asking again is not a second request.
    expect((await api('/album-links/'+token+'/requests',{method:'POST',cookie:asha.session,body:{}})).value).toEqual({request:'pending'});
    expect((await api('/album-links/'+token+'/requests',{method:'POST',cookie:asha.session,body:{}})).value).toEqual({request:'pending'});
    expect((await api('/album-links/'+token+'/requests',{method:'POST',cookie:'',body:{}})).status).toBe(401);
    const inbox=(await api('/notifications')).value.notifications.filter((item:any)=>item.kind==='access-request');
    expect(inbox).toHaveLength(1);
    const pending=(await api('/albums/'+album.id+'/access-requests')).value.requests;
    expect(pending.map((item:any)=>[item.person.id,item.household])).toEqual([[asha.user.id,true]]);
    expect((await api('/albums/'+album.id)).value.accessSummary.requestCount).toBe(1);
    // Approving needs real access first, given through the sheet's own sharing.
    expect((await api('/albums/'+album.id+'/access-requests/'+pending[0].id,{method:'POST',body:{status:'approved'}})).status).toBe(409);
    expect((await api('/albums/'+album.id+'/grants',{method:'PUT',body:{userId:asha.user.id,permission:'CONTRIBUTE'}})).status).toBe(200);
    expect((await api('/albums/'+album.id+'/access-requests/'+pending[0].id,{method:'POST',body:{status:'approved'}})).status).toBe(200);
    expect((await api('/album-links/'+token,{cookie:asha.session})).value).toEqual({signedIn:true,albumId:album.id,access:'member'});
    expect((await api('/album-links/'+token,{cookie:owner})).value).toMatchObject({access:'owner',albumId:album.id});
    // A declined request cannot be repeated straight away.
    await api('/album-links/'+token+'/requests',{method:'POST',cookie:ravi.session,body:{}});
    const second=(await api('/albums/'+album.id+'/access-requests')).value.requests[0];
    expect((await api('/albums/'+album.id+'/access-requests/'+second.id,{method:'POST',body:{status:'declined'}})).status).toBe(200);
    expect((await api('/album-links/'+token+'/requests',{method:'POST',cookie:ravi.session,body:{}})).status).toBe(409);
    expect((await api('/album-links/'+token,{cookie:ravi.session})).value.request).toBe('declined');
    // Requests can be switched off; replacing the link ends the old address; removing it ends the new one.
    await api('/albums/'+album.id+'/member-link',{method:'PUT',body:{requests:false}});
    expect((await api('/album-links/'+token,{cookie:''})).value.canRequest).toBe(false);
    const replaced=(await api('/albums/'+album.id+'/member-link',{method:'PUT',body:{replace:true}})).value.link;
    expect(replaced.path).not.toBe(created.value.link.path);expect(replaced).toMatchObject({preview:true,requests:false});
    expect((await api('/album-links/'+token,{cookie:''})).status).toBe(404);
    const next=replaced.path.split('/').at(-1);
    expect((await api('/albums/'+album.id+'/member-link',{method:'DELETE',body:{}})).value).toEqual({link:null});
    expect((await api('/album-links/'+next,{cookie:''})).status).toBe(404);
    expect((await api('/album-links/'+'x'.repeat(43),{cookie:''})).status).toBe(404);
  });
});
