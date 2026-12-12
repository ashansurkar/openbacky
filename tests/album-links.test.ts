import {test,expect,describe,beforeAll,afterAll} from 'bun:test';
import {spawn} from 'node:child_process';
import {existsSync,mkdtempSync,readFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {albumLinksSchema} from '../server/album-links-schema';
import {albumLinkPreviewTags} from '../server/share-preview';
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
    child=spawn(process.execPath,['server/index.ts'],{env:{...process.env,PORT:'0',HOST:'127.0.0.1',DATA_DIR:data,SETUP_TOKEN:'album-links-setup-long-enough-key',PUBLIC_ORIGIN:''}});
    await new Promise<void>((resolve,reject)=>{
      const timeout=setTimeout(()=>reject(new Error('Server startup timeout: '+logs)),10000);
      child.stderr.on('data',(d:any)=>logs+=d);
      child.stdout.on('data',(d:any)=>{logs+=d;const match=/listening on 127.0.0.1:(\d+)/.exec(String(d));if(match){base='http://127.0.0.1:'+match[1];clearTimeout(timeout);resolve();}});
      child.once('exit',(code:number)=>{clearTimeout(timeout);reject(new Error('Server exited '+code+': '+logs));});
    });
    owner=(await api('/auth/setup',{method:'POST',cookie:'',body:{email:'owner@example.com',password:'long-test-password',setupToken:'album-links-setup-long-enough-key'}})).headers.get('set-cookie')!.split(';')[0];
  });
  afterAll(async()=>{if(child?.exitCode===null)await new Promise(resolve=>{child.once('exit',resolve);child.kill('SIGTERM');});rmSync(data,{recursive:true,force:true});});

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
    const token=created.value.link.path.split('/').at(-1);
    // Signed out, and without the opt-in, the link says nothing about the album.
    expect((await api('/album-links/'+token,{cookie:''})).value).toEqual({signedIn:false,title:null,canRequest:true});
    expect((await api('/album-links/'+token+'/cover',{cookie:''})).status).toBe(404);
    expect((await api('/album-links/'+token,{cookie:asha.session})).value).toEqual({signedIn:true,access:'none',title:null,canRequest:true,request:null});
    if(existsSync('build/index.html')){const html=await (await fetch(base+'/a/'+token)).text();expect(meta(html,'og:title')).toBe('An openBacky album');}
    // With the opt-in, the title and cover show.
    expect((await api('/albums/'+album.id+'/member-link',{method:'PUT',body:{preview:true}})).value.link.preview).toBe(true);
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
