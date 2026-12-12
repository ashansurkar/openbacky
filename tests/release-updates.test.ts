import {test,expect,mock} from 'bun:test';
import {mkdtempSync,readFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {availableUpdate,compareVersions,fetchLatestRelease,parseLatestRelease,readBuildInfo,releasesAddress,releaseVersion,updateCheckEnabled,LATEST_RELEASE_URL} from '../src/lib/release-updates';
import {gitBlob,paxPath,readTarLayer} from '../scripts/verify-release';

// A PAX record: "<length> <key>=<value>\n", where the length counts its own digits.
const paxRecord=(key:string,value:Uint8Array)=>{const body=new Uint8Array([...new TextEncoder().encode(' '+key+'='),...value,10]);let digits=String(body.length).length;if(String(body.length+digits).length>digits)digits++;return new Uint8Array([...new TextEncoder().encode(String(body.length+digits)),...body]);};

let apiCalls=0;
mock.module('../src/lib/api',()=>({api:async()=>{apiCalls++;return {edition:'self-hosted',version:'0.3.'+apiCalls};}}));
const {serverRelease}=await import('../src/lib/server-release');

const version=JSON.parse(readFileSync(new URL('../package.json',import.meta.url),'utf8')).version;

test('release versions follow semantic version order, with pre-releases before their release',()=>{
 const ordered=['0.2.9','0.3.0-alpha','0.3.0-rc.1','0.3.0-rc.2','0.3.0-rc.10','0.3.0','0.3.1','0.10.0','1.0.0'];
 for(let i=0;i<ordered.length-1;i++){expect(compareVersions(ordered[i],ordered[i+1])).toBe(-1);expect(compareVersions(ordered[i+1],ordered[i])).toBe(1);}
 expect(compareVersions('v0.3.0','0.3.0')).toBe(0);expect(compareVersions('0.3.0+build.7','0.3.0')).toBe(0);
 for(const bad of ['0.3','latest','01.2.3','0.3.0-','0.3.0-rc..1',''])expect(compareVersions(bad,'0.3.0')).toBeNull();
 expect(releaseVersion('v0.3.1')).toBe('0.3.1');expect(releaseVersion('0.3.1+abc')).toBe('0.3.1');
 for(const bad of [undefined,3,'v0.3','0.3.0 ','x'.repeat(80)])expect(releaseVersion(bad)).toBeNull();
});

test('only a published, newer release with a safe link is offered as an update',()=>{
 const release={tag_name:'v0.3.1',html_url:'https://github.com/ashansurkar/openbacky/releases/tag/v0.3.1',published_at:'2026-12-20T01:02:03Z',draft:false,prerelease:false};
 const latest=parseLatestRelease(release)!;
 expect(latest).toEqual({version:'0.3.1',url:'https://github.com/ashansurkar/openbacky/releases/tag/v0.3.1',published:'2026-12-20T01:02:03.000Z'});
 expect(availableUpdate('0.3.0-rc.1',latest)).toEqual(latest);
 expect(availableUpdate('0.3.1',latest)).toBeNull();expect(availableUpdate('0.4.0',latest)).toBeNull();
 expect(availableUpdate('development',latest)).toBeNull();expect(availableUpdate('0.3.0',null)).toBeNull();
 expect(parseLatestRelease({...release,prerelease:true})).toBeNull();expect(parseLatestRelease({...release,draft:true})).toBeNull();
 expect(parseLatestRelease({...release,tag_name:'nightly'})).toBeNull();expect(parseLatestRelease(null)).toBeNull();expect(parseLatestRelease('v0.3.1')).toBeNull();
 for(const url of ['javascript:alert(1)','http://github.com/x','https://user:pass@example.com/','not a url',7])expect(parseLatestRelease({...release,html_url:url})!.url).toBeNull();
 expect(parseLatestRelease({...release,published_at:'soon'})!.published).toBeNull();
});

test('the release check identifies itself, follows GitHub\'s format and rejects failures',async()=>{
 const seen:Request[]=[];
 const fetcher=(async(input:RequestInfo|URL,init?:RequestInit)=>{seen.push(new Request(input,init));return Response.json({tag_name:'v9.0.0',html_url:'https://example.test/r',draft:false,prerelease:false});}) as typeof fetch;
 expect(await fetchLatestRelease('https://releases.example.test/latest',fetcher)).toMatchObject({version:'9.0.0'});
 expect(seen[0].headers.get('user-agent')).toBe('openBacky-update-check');expect(seen[0].headers.get('cookie')).toBeNull();
 await expect(fetchLatestRelease('https://releases.example.test/latest',(async()=>new Response('no',{status:403})) as unknown as typeof fetch)).rejects.toThrow('403');
});

test('the release verifier reads image layers, including long names and whiteouts',async()=>{
 const block=(bytes:Uint8Array)=>{const out=new Uint8Array(Math.ceil(bytes.length/512)*512);out.set(bytes);return out;};
 const header=(name:string,size:number,type='0')=>{const h=new Uint8Array(512),put=(at:number,text:string)=>h.set(new TextEncoder().encode(text),at);
  put(0,name.slice(0,99));put(100,'0000644\0');put(124,size.toString(8).padStart(11,'0')+'\0');h[156]=type.charCodeAt(0);put(257,'ustar\0');return h;};
 const file=(name:string,text:string)=>{const data=new TextEncoder().encode(text);return [header(name,data.length),block(data)];};
 const long='app/server/'+'n'.repeat(120)+'.ts',pax=paxRecord('path',new TextEncoder().encode(long));
 const tar=(parts:Uint8Array[])=>new Blob([...parts,new Uint8Array(1024)]).stream();
 const files=new Map<string,string>();
 await readTarLayer(tar([...file('app/server/index.ts','one'),...file('app/old.ts','gone'),...file('app/node_modules/x.js','skip'),...file('etc/passwd','outside'),header('pax',pax.length,'x'),block(pax),...file('ignored-name','long')]),'app/',files);
 expect([...files.keys()].sort()).toEqual(['old.ts','server/index.ts','server/'+'n'.repeat(120)+'.ts']);
 expect(files.get('server/index.ts')).toBe(gitBlob(new TextEncoder().encode('one')));
 // A later layer deletes a file with a whiteout marker.
 await readTarLayer(tar([header('app/.wh.old.ts',0)]),'app/',files);
 expect(files.has('old.ts')).toBe(false);
});

test('only images from the release pipeline count as published releases',()=>{
 expect(readBuildInfo('{"version":"0.3.1","revision":"0f33091ec92e987ee586bc04236ddcc366a66193","channel":"release"}','0.3.0')).toEqual({published:true,version:'0.3.1',revision:'0f33091ec92e987ee586bc04236ddcc366a66193'});
 // An image built from source by compose.yaml gets the Dockerfile defaults, and the rc.1 image has no channel.
 expect(readBuildInfo('{"version":"0.3.0-dev","revision":"unknown","channel":"source"}','0.3.0')).toEqual({published:false,version:'0.3.0-dev',revision:null});
 expect(readBuildInfo('{"version":"0.3.0-rc.1","revision":"0f33091e"}','0.3.0').published).toBe(false);
 expect(readBuildInfo('{"version":"nightly","channel":"release"}','0.3.0').published).toBe(false);
 for(const text of [null,'not json','[]','{"version":""}'])expect(readBuildInfo(text,'0.3.0')).toEqual({published:false,version:'0.3.0',revision:null});
 expect(updateCheckEnabled(undefined,true)).toBe(true);expect(updateCheckEnabled('',false)).toBe(false);
 expect(updateCheckEnabled('1',false)).toBe(true);expect(updateCheckEnabled('0',true)).toBe(false);expect(updateCheckEnabled(' off ',true)).toBe(false);
 expect(()=>updateCheckEnabled('sometimes',true)).toThrow('OPENBACKY_UPDATE_CHECK');
});

test('the release address must be https, except on this machine',()=>{
 expect(releasesAddress(undefined)).toBe(LATEST_RELEASE_URL);expect(releasesAddress('')).toBe(LATEST_RELEASE_URL);
 expect(releasesAddress('https://releases.example.test/latest')).toBe('https://releases.example.test/latest');
 for(const local of ['http://127.0.0.1:8151/latest','http://localhost/x','http://[::1]:9/x'])expect(releasesAddress(local)).toBe(new URL(local).href);
 for(const bad of ['http://releases.example.test/latest','ftp://x/','https://user:pass@example.test/','file:///etc/passwd','not a url'])expect(()=>releasesAddress(bad)).toThrow('OPENBACKY_RELEASES_URL');
});

test('an oversized release answer is refused without reading it all',async()=>{
 let sent=0;
 const endless=new ReadableStream<Uint8Array>({pull(controller){sent+=65536;controller.enqueue(new Uint8Array(65536).fill(32));if(sent>50_000_000)controller.close();}});
 await expect(fetchLatestRelease('https://releases.example.test/latest',(async()=>new Response(endless)) as unknown as typeof fetch)).rejects.toThrow('too large');
 expect(sent).toBeLessThan(2_000_000);
});

test('the app asks for the release again once its answer is stale, and for each person',async()=>{
 apiCalls=0;
 expect((await serverRelease('a',1_000))?.version).toBe('0.3.1');
 expect((await serverRelease('a',1_000+9*60_000))?.version).toBe('0.3.1');
 expect((await serverRelease('a',1_000+10*60_000))?.version).toBe('0.3.2');
 expect((await serverRelease('b',1_000+10*60_000))?.version).toBe('0.3.3');
});

test('the layer reader keeps whiteouts to earlier layers and to the image folder, and reads GNU and PAX names',async()=>{
 const block=(bytes:Uint8Array)=>{const out=new Uint8Array(Math.ceil(bytes.length/512)*512);out.set(bytes);return out;};
 const header=(name:string,size:number,{type='0',gnu=false,prefix=''}={})=>{const h=new Uint8Array(512),put=(at:number,text:string)=>h.set(new TextEncoder().encode(text),at);
  put(0,name.slice(0,99));put(100,'0000644\0');put(124,size.toString(8).padStart(11,'0')+'\0');h[156]=type.charCodeAt(0);put(257,gnu?'ustar  \0':'ustar\0');put(345,prefix);return h;};
 const file=(name:string,text:string,options={})=>{const data=new TextEncoder().encode(text);return [header(name,data.length,options),block(data)];};
 const tar=(parts:Uint8Array[])=>new Blob([...parts,new Uint8Array(1024)]).stream();
 const files=new Map<string,string>();
 await readTarLayer(tar([...file('app/server/a.ts','a'),...file('app/server/b.ts','b'),...file('app/keep.ts','k'),...file('server/x.ts','x',{gnu:true,prefix:'app'})]),'app/',files);
 // A GNU header's bytes 345-500 hold times, not a name prefix.
 expect([...files.keys()].sort()).toEqual(['keep.ts','server/a.ts','server/b.ts']);
 // A whiteout outside app/ leaves app/ alone; an opaque app/server/ hides only earlier files there.
 await readTarLayer(tar([...file('app/server/c.ts','c'),header('app/server/.wh..wh..opq',0),header('opt/.wh.keep.ts',0)]),'app/',files);
 expect([...files.keys()].sort()).toEqual(['keep.ts','server/c.ts']);
 // PAX records may hold binary values before the path.
 const pax=new Uint8Array([...paxRecord('SCHILY.xattr.user.x',new Uint8Array([0,1,2,10,3])),...paxRecord('path',new TextEncoder().encode('app/pax/long.ts'))]);
 expect(paxPath(pax)).toBe('app/pax/long.ts');
 await readTarLayer(tar([header('pax',pax.length,{type:'x'}),block(pax),...file('ignored','p')]),'app/',files);
 expect(files.has('pax/long.ts')).toBe(true);
 // Removing the image folder itself removes everything below it.
 await readTarLayer(tar([header('.wh.app',0)]),'app/',files);
 expect(files.size).toBe(0);
});

async function selfHosted(env:Record<string,string>,check:(request:(path:string,session?:string,body?:unknown,method?:string)=>Promise<{status:number;value:any;headers:Headers}>)=>Promise<void>){
 const directory=mkdtempSync(join(tmpdir(),'openbacky-release-'));
 const child=Bun.spawn(['bun','--no-env-file','server/index.ts'],{env:{...process.env,DATA_DIR:directory,HOST:'127.0.0.1',PORT:'0',SETUP_TOKEN:'release-check-setup-long-enough-key',...env},stdout:'pipe',stderr:'pipe'});
 try{
  const reader=child.stdout.getReader();let logs='';while(!/listening on 127.0.0.1:(\d+)/.test(logs)){const chunk=await reader.read();if(chunk.done)throw Error('server exited');logs+=new TextDecoder().decode(chunk.value);}
  const base='http://127.0.0.1:'+logs.match(/listening on 127.0.0.1:(\d+)/)![1];
  await check(async(path,session='',body,method=body===undefined?'GET':'POST')=>{const response=await fetch(base+'/api'+path,{method,headers:{'X-Openbacky':'1',Cookie:session,...(body===undefined?{}:{'Content-Type':'application/json'})},body:body===undefined?undefined:JSON.stringify(body)});const text=await response.text();let value:any;try{value=JSON.parse(text);}catch{value=text;}return {status:response.status,value,headers:response.headers};});
 }finally{child.kill();await child.exited;rmSync(directory,{recursive:true,force:true});}
}

test('a self-hosted server tells administrators, and only administrators, about a newer release',async()=>{
 let asked=0;
 const feed=Bun.serve({port:0,hostname:'127.0.0.1',fetch(request){asked++;expect(request.headers.get('user-agent')).toBe('openBacky-update-check');
  return Response.json({tag_name:'v99.0.0',html_url:'https://github.com/ashansurkar/openbacky/releases/tag/v99.0.0',published_at:'2026-12-20T00:00:00Z',draft:false,prerelease:false});}});
 try{
  await selfHosted({OPENBACKY_UPDATE_CHECK:'1',OPENBACKY_RELEASES_URL:`http://127.0.0.1:${feed.port}/releases/latest`},async request=>{
   expect((await request('/release')).status).toBe(401);
   const setup=await request('/auth/setup','',{email:'release-owner@example.test',password:'release-owner-password',setupToken:'release-check-setup-long-enough-key'});expect(setup.status).toBe(200);
   const owner=setup.headers.get('set-cookie')!.split(';')[0];
   let admin:any;for(let i=0;i<50;i++){admin=(await request('/release',owner)).value;if(admin.update)break;await Bun.sleep(100);}
   expect(asked).toBe(1);
   expect(admin).toEqual({edition:'self-hosted',version,update:{version:'99.0.0',url:'https://github.com/ashansurkar/openbacky/releases/tag/v99.0.0',published:'2026-12-20T00:00:00.000Z'}});
   const created=await request('/users',owner,{email:'release-member@example.test',role:'MEMBER'});expect(created.status).toBe(201);
   const login=await request('/auth/login','',{email:'release-member@example.test',password:created.value.temporaryPassword});
   const changed=await request('/auth/password',login.headers.get('set-cookie')!.split(';')[0],{currentPassword:created.value.temporaryPassword,newPassword:'release-member-password'});expect(changed.status).toBe(200);
   const member=await request('/release',changed.headers.get('set-cookie')!.split(';')[0]);
   expect(member.status).toBe(200);expect(member.value).toEqual({edition:'self-hosted',version});
   // The public description never says whether a server is out of date.
   expect(JSON.stringify((await request('/server-info')).value)).not.toContain('99.0.0');
  });
 }finally{feed.stop(true);}
},30000);

test('a source checkout does not contact GitHub unless asked, and an administrator sees no update',async()=>{
 let asked=0;const feed=Bun.serve({port:0,hostname:'127.0.0.1',fetch(){asked++;return Response.json({tag_name:'v99.0.0'});}});
 try{
  await selfHosted({OPENBACKY_RELEASES_URL:`http://127.0.0.1:${feed.port}/`},async request=>{
   const setup=await request('/auth/setup','',{email:'release-owner@example.test',password:'release-owner-password',setupToken:'release-check-setup-long-enough-key'});
   await Bun.sleep(300);
   expect((await request('/release',setup.headers.get('set-cookie')!.split(';')[0])).value).toEqual({edition:'self-hosted',version,update:null});
   expect(asked).toBe(0);
  });
 }finally{feed.stop(true);}
},30000);
