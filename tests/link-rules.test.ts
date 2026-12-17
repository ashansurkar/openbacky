import {test,expect,describe,beforeAll,afterAll} from 'bun:test';
import {spawn} from 'node:child_process';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {LINK_MINUTES,activeLinkSQL,linkActive,linkDownloads,linkExpires,linkMinutes,linkPassword} from '../server/link-rules';

describe('one rule set for links',()=>{
  test('durations run from 5 minutes to 30 days or until revoked, from minutes or the older hours',()=>{
    for(const minutes of LINK_MINUTES)expect(linkMinutes({minutes})).toBe(minutes);
    expect(linkMinutes({minutes:'0'})).toBe(0);
    expect([0,1,24,168,720].map(hours=>linkMinutes({hours}))).toEqual([0,60,1440,10080,43200]);
    for(const input of [{},{minutes:31},{minutes:null},{minutes:''},{minutes:-5},{hours:2},{minutes:'5.5'}])expect(()=>linkMinutes(input as any)).toThrow(/5 minutes to 30 days/);
    expect(linkExpires(0,1000)).toBe(0);expect(linkExpires(5,1000)).toBe(301000);
  });
  test('passwords are optional and bounded; downloads are on unless turned off',()=>{
    expect(linkPassword({})).toBeNull();expect(linkPassword({password:''})).toBeNull();expect(linkPassword({password:'secret'})).toBe('secret');
    expect(()=>linkPassword({password:'x'.repeat(1025)})).toThrow();expect(()=>linkPassword({password:5})).toThrow();
    expect(linkDownloads({})).toBe(true);expect(linkDownloads({allowDownload:false})).toBe(false);expect(()=>linkDownloads({allowDownload:'no'})).toThrow();
  });
  test('a link that never expires stays live',()=>{
    expect(linkActive(0,Date.now())).toBe(true);expect(linkActive(1,2)).toBe(false);expect(activeLinkSQL('s.')).toBe('(s.expires=0 OR s.expires>?)');
  });
});

describe('self-hosted links follow the same rules for albums, folders and files',()=>{
  const data=mkdtempSync(join(tmpdir(),'openbacky-link-rules-'));
  let child:any,base='',cookie='',logs='';
  async function api(path:string,{method='GET',body,raw,type,auth=true,headers={}}:{method?:string;body?:any;raw?:Uint8Array;type?:string;auth?:boolean;headers?:Record<string,string>}={}){
    const response=await fetch(base+'/api'+path,{method,headers:{'X-Openbacky':'1',...(auth&&cookie?{Cookie:cookie}:{}),...(raw?{'X-Upload-Id':crypto.randomUUID()}:{}),'Content-Type':type||'application/json',...headers},body:raw??(body===undefined?undefined:JSON.stringify(body))});
    const text=await response.text();let value:any;try{value=JSON.parse(text);}catch{value=text;}
    return {status:response.status,value,headers:response.headers};
  }
  beforeAll(async()=>{
    child=spawn(process.execPath,['server/index.ts'],{env:{...process.env,PORT:'0',HOST:'127.0.0.1',DATA_DIR:data,SETUP_TOKEN:'link-rules-setup-long-enough-key'}});
    await new Promise<void>((resolve,reject)=>{
      const timeout=setTimeout(()=>reject(new Error('Server startup timeout: '+logs)),10000);
      child.stderr.on('data',(d:any)=>logs+=d);
      child.stdout.on('data',(d:any)=>{logs+=d;const match=/listening on 127.0.0.1:(\d+)/.exec(String(d));if(match){base='http://127.0.0.1:'+match[1];clearTimeout(timeout);resolve();}});
      child.once('exit',(code:number)=>{clearTimeout(timeout);reject(new Error('Server exited '+code+': '+logs));});
    });
    cookie=(await api('/auth/setup',{method:'POST',body:{email:'owner@example.com',password:'long-test-password',setupToken:'link-rules-setup-long-enough-key'}})).headers.get('set-cookie')!.split(';')[0];
  });
  afterAll(async()=>{if(child?.exitCode===null)await new Promise(resolve=>{child.once('exit',resolve);child.kill('SIGTERM');});rmSync(data,{recursive:true,force:true});});

  test('an album link can last until revoked, carry a password and allow downloads by default',async()=>{
    const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=','base64');
    const photo=(await api('/upload?name=link.png',{method:'PUT',raw:png,type:'image/png'})).value.entry;
    const album=(await api('/albums',{method:'POST',body:{title:'Links',entryIds:[photo.id]}})).value.album;
    const open=await api('/albums/'+album.id+'/links',{method:'POST',body:{minutes:0}});
    expect(open.status).toBe(201);expect(open.value.expires).toBe(0);
    const token=open.value.path.split('/').at(-1);
    expect((await api('/public/'+token+'/download?entry='+photo.id,{auth:false})).status).toBe(200);
    const locked=await api('/albums/'+album.id+'/links',{method:'POST',body:{minutes:60,password:'family-secret',allowDownload:false}});
    const lockedToken=locked.value.path.split('/').at(-1);
    expect((await api('/public/'+lockedToken,{auth:false})).status).toBe(401);
    const unlock=await api('/public/'+lockedToken+'/unlock',{method:'POST',auth:false,body:{password:'family-secret'}});expect(unlock.status).toBe(200);
    expect((await api('/public/'+lockedToken,{auth:false,headers:{Cookie:unlock.headers.get('set-cookie')!.split(';')[0]}})).status).toBe(200);
    // The older endpoint makes the same kind of album link.
    const legacy=await api('/shares',{method:'POST',body:{albumId:album.id,hours:24}});expect(legacy.status).toBe(201);
    const list=(await api('/albums/'+album.id+'/links')).value.links;
    expect(list.map((link:any)=>link.id).sort()).toEqual([open.value.id,locked.value.id,legacy.value.id].sort());
    expect(list.find((link:any)=>link.id===open.value.id)).toMatchObject({status:'active',expires:0,protected:false,allow_download:1});
    expect(list.find((link:any)=>link.id===locked.value.id)).toMatchObject({protected:true,allow_download:0});
    expect((await api('/albums/'+album.id)).value.accessSummary.linkCount).toBe(3);
    const target='/albums/'+album.id+'/links/'+locked.value.id;
    const access=(await api('/albums/'+album.id+'/grants')).value.links;
    expect(access.find(link=>link.id===locked.value.id)).toMatchObject({protected:true,status:'active'});
    expect(access.find(link=>link.id===open.value.id).status).toBe('active');
    expect((await api(target,{method:'PATCH',body:{previousUpdated:null,minutes:30,allowDownload:true}})).status).toBe(200);
    expect((await api(target+'/copy',{method:'POST',body:{}})).value.path===locked.value.path).toBe(true);
    expect((await api('/public/'+lockedToken,{auth:false})).status).toBe(401);
    // Copy keeps the address; Replace changes it.
    expect((await api('/albums/'+album.id+'/links/'+open.value.id+'/copy',{method:'POST',body:{}})).value.path).toBe(open.value.path);
    const replaced=await api('/albums/'+album.id+'/links/'+open.value.id+'/replace',{method:'POST',body:{}});
    expect(replaced.value.path).not.toBe(open.value.path);expect((await api('/public/'+token,{auth:false})).status).toBe(404);
  });
  test('file and folder links accept the album durations and default to downloads on',async()=>{
    const file=(await api('/upload?name=notes.txt',{method:'PUT',raw:new TextEncoder().encode('notes'),type:'text/plain'})).value.entry;
    const short=await api('/shares',{method:'POST',body:{entryId:file.id,minutes:5}});
    expect(short.status).toBe(201);expect(short.value.expires-Date.now()).toBeLessThanOrEqual(5*60_000);
    expect((await api('/public/'+short.value.path.split('/').at(-1)+'/download',{auth:false})).status).toBe(200);
    expect((await api('/shares',{method:'POST',body:{entryId:file.id,minutes:31}})).status).toBe(400);
  });
});
