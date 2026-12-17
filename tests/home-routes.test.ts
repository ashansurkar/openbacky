import {test,expect,beforeAll,afterAll} from 'bun:test';
import {spawn,type ChildProcess} from 'node:child_process';
import {request as httpRequest} from 'node:http';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {homeCookieName,homeIdentity,homeRoutesConfig,isHomeNetworkClient,isPrivateHost,matchLocalOrigin,proxiedRequest,routeProof,sessionSubject,sessionSubjectMatches,subjectKey,validNonce,validSubject} from '../server/home-routes';
import {deviceMayCall} from '../server/device-sessions';

const PUBLIC='https://photos.example.test',HOME_ORIGIN='http://192.168.1.20:8090',HOME_HOST='192.168.1.20:8090';
const SETUP='home-routes-setup-key-long-enough';

test('only home-network addresses count as private',()=>{
  for(const host of ['10.0.0.5','172.16.0.1','172.31.255.255','192.168.1.20','[fd12:3456::1]','nas.local','server.lan','box.home.arpa','hp.internal','hp-prodesk'])expect(isPrivateHost(host)).toBe(true);
  for(const host of ['8.8.8.8','172.32.0.1','100.107.49.39','169.254.1.1','[2001:db8::1]','example.com','photos.example.test','localhost','127.0.0.1','.local'])expect(isPrivateHost(host)).toBe(false);
});

test('home routes are off without LOCAL_ORIGINS, default to port 8090, and half a setup is refused',()=>{
  expect(homeRoutesConfig({},PUBLIC)).toBeNull();
  expect(()=>homeRoutesConfig({HOME_PORT:'8090'},PUBLIC)).toThrow(/HOME_PORT is set but LOCAL_ORIGINS is empty/);
  expect(homeRoutesConfig({LOCAL_ORIGINS:HOME_ORIGIN},PUBLIC)).toEqual({port:8090,origins:[HOME_ORIGIN]});
  expect(()=>homeRoutesConfig({HOME_PORT:'8090',LOCAL_ORIGINS:HOME_ORIGIN},undefined)).toThrow(/needs PUBLIC_ORIGIN/);
  // Route keys are fetched from PUBLIC_ORIGIN, so it can't be plain HTTP.
  expect(()=>homeRoutesConfig({LOCAL_ORIGINS:HOME_ORIGIN},'http://photos.example.test')).toThrow(/needs an https PUBLIC_ORIGIN/);
  expect(homeRoutesConfig({HOME_PORT:'8090',LOCAL_ORIGINS:` ${HOME_ORIGIN}/ , https://nas.example.com,${HOME_ORIGIN}`},PUBLIC)).toEqual({port:8090,origins:[HOME_ORIGIN,'https://nas.example.com']});
});

test('local origins must be bare, private for plain HTTP, and distinct from the public address',()=>{
  const config=(LOCAL_ORIGINS:string,extra:Record<string,string>={})=>homeRoutesConfig({HOME_PORT:'8090',LOCAL_ORIGINS,...extra},PUBLIC);
  for(const value of ['http://192.168.1.20:8090/app','http://192.168.1.20:8090?x=1','http://user:pass@192.168.1.20','ftp://192.168.1.20','not an address'])expect(()=>config(value)).toThrow(/scheme, host and optional port|is not an address/);
  expect(()=>config('http://203.0.113.9:8090')).toThrow(/not private/);
  expect(()=>config('http://photos.example.com')).toThrow(/not private/);
  expect(()=>config('http://127.0.0.1:8090')).toThrow(/only works on the server itself/);
  expect(()=>config('https://localhost')).toThrow(/only works on the server itself/);
  expect(()=>config('https://0.0.0.0')).toThrow(/only works on the server itself/);
  expect(()=>config('https://[::]')).toThrow(/only works on the server itself/);
  expect(()=>config(PUBLIC)).toThrow(/same as PUBLIC_ORIGIN/);
  expect(()=>config(['http://10.0.0.1','http://10.0.0.2','http://10.0.0.3','http://10.0.0.4','http://10.0.0.5'].join(','))).toThrow(/more than 4/);
  expect(()=>config(HOME_ORIGIN,{PORT:'8090'})).toThrow(/must differ from PORT/);
  expect(()=>config(HOME_ORIGIN,{HOME_PORT:'eighty'})).toThrow(/port number/);
});

test('identity is stable per secret, keys differ per subject, and proofs are bound to the key and nonce',()=>{
  const one=homeIdentity('a'.repeat(43)),again=homeIdentity('a'.repeat(43)),other=homeIdentity('b'.repeat(43));
  expect(one).toEqual(again);expect(one.instanceId).not.toBe(other.instanceId);expect(one.routeSecret).not.toBe(other.routeSecret);
  expect(one.instanceId).toMatch(/^[A-Za-z0-9_-]{22}$/);expect(one.routeSecret).not.toContain(one.instanceId);
  const memberId='11111111-1111-4111-8111-111111111111',member=sessionSubject(one.routeSecret,memberId,'a'.repeat(64)),phone='device:22222222-2222-4222-8222-222222222222';
  expect(member).toMatch(/^session:11111111-1111-4111-8111-111111111111\.[A-Za-z0-9_-]{22}$/);expect(member).not.toContain('a'.repeat(22));
  expect(validSubject(member)).toBe(true);expect(validSubject(phone)).toBe(true);
  // A browser subject names one live session: another session, or the same session on another server, differs.
  expect(sessionSubject(one.routeSecret,memberId,'b'.repeat(64))).not.toBe(member);expect(sessionSubject(other.routeSecret,memberId,'a'.repeat(64))).not.toBe(member);
  expect(sessionSubjectMatches(one.routeSecret,member,memberId,['b'.repeat(64),'a'.repeat(64)])).toBe(true);
  expect(sessionSubjectMatches(one.routeSecret,member,memberId,['b'.repeat(64)])).toBe(false);
  expect(sessionSubjectMatches(one.routeSecret,member,'33333333-3333-4333-8333-333333333333',['a'.repeat(64)])).toBe(false);
  for(const value of ['user:'+memberId,'session:'+memberId,'session:x.'+'a'.repeat(22),'admin:'+memberId,'device:'+memberId+'x',member+'x',null])expect(validSubject(value)).toBe(false);
  const key=subjectKey(one.routeSecret,member);
  expect(key).toBe(subjectKey(again.routeSecret,member));expect(key).not.toBe(subjectKey(one.routeSecret,phone));expect(key).not.toBe(subjectKey(other.routeSecret,member));
  const nonce='n'.repeat(32);
  expect(routeProof(key,nonce)).toBe(routeProof(subjectKey(again.routeSecret,member),nonce));
  expect(routeProof(key,nonce)).not.toBe(routeProof(subjectKey(one.routeSecret,phone),nonce));
  expect(routeProof(key,nonce)).not.toBe(routeProof(key,'m'.repeat(32)));
  for(const value of ['short','x'.repeat(129),'has space in it padded',null,42])expect(validNonce(value)).toBe(false);
  expect(validNonce('A-z_09'.repeat(4))).toBe(true);
});

test('a request is matched to the home address it was sent to',()=>{
  expect(matchLocalOrigin([HOME_ORIGIN,'https://nas.local'],HOME_HOST)).toBe(HOME_ORIGIN);
  expect(matchLocalOrigin([HOME_ORIGIN,'https://nas.local'],'NAS.local')).toBe('https://nas.local');
  expect(matchLocalOrigin([HOME_ORIGIN],'192.168.1.20')).toBeNull();
  expect(matchLocalOrigin([HOME_ORIGIN],undefined)).toBeNull();
});

test('only clients on a private network, not through a proxy, may use the home listener',()=>{
  for(const address of ['127.0.0.1','::1','::ffff:192.168.1.30','10.1.2.3','172.20.0.1','192.168.1.30','169.254.3.4','fd00::5','fe80::1'])expect(isHomeNetworkClient(address)).toBe(true);
  // Tailscale addresses belong to every device in the tailnet, wherever it is.
  for(const address of ['8.8.8.8','::ffff:8.8.8.8','203.0.113.5','2001:db8::1','172.32.0.1','100.101.102.103','100.64.0.1','fd7a:115c:a1e0::1','fd7a:115c:a1e0:ab12:4843:cd96:6258:b240',undefined,''])expect(isHomeNetworkClient(address)).toBe(false);
  for(const name of ['Forwarded','X-Forwarded-For','x-forwarded-host','X-Real-IP','CF-Connecting-IP','Tailscale-User-Login','tailscale-funnel-request','Via'])expect(proxiedRequest({host:HOME_HOST,[name]:'x'})).toBe(true);
  expect(proxiedRequest({host:HOME_HOST,'x-openbacky':'1','x-openbacky-route':'read',cookie:'a=b'})).toBe(false);
  expect(homeCookieName(HOME_ORIGIN)).toBe('openbacky_home_8090');expect(homeCookieName('http://nas.local')).toBe('openbacky_home_80');expect(homeCookieName('https://nas.local')).toBe('openbacky_home_443');
});

test('devices may read home routes but nothing else new',()=>{
  expect(deviceMayCall('GET','/api/home-routes')).toBe(true);
  expect(deviceMayCall('POST','/api/home-routes')).toBe(false);
  expect(deviceMayCall('GET','/api/home-routes/proof')).toBe(false);
});

test('a half-configured server refuses to start',async()=>{
  const dir=mkdtempSync(join(tmpdir(),'openbacky-home-bad-'));
  try{
    const child=spawn(process.execPath,['--no-env-file','server/index.ts'],{env:{...process.env,DATA_DIR:dir,HOST:'127.0.0.1',PORT:'0',PUBLIC_ORIGIN:PUBLIC,HOME_PORT:'0',LOCAL_ORIGINS:''},stdio:['ignore','pipe','pipe']});
    let output='';child.stdout!.on('data',value=>output+=value);child.stderr!.on('data',value=>output+=value);
    const code=await new Promise<number|null>(resolve=>child.once('exit',resolve));
    expect(code).not.toBe(0);expect(output).toContain('HOME_PORT is set but LOCAL_ORIGINS is empty');
  }finally{rmSync(dir,{recursive:true,force:true});}
});

let child:ChildProcess|undefined,dir='',mainPort=0,homePort=0,ownerCookie='';
type Reply={status:number;headers:Record<string,string|string[]|undefined>;json:any};
function call(port:number,path:string,{method='GET',host,headers={},body}:{method?:string;host?:string;headers?:Record<string,string>;body?:unknown}={}):Promise<Reply>{
  return new Promise((resolve,reject)=>{
    const payload=body===undefined?undefined:JSON.stringify(body);
    const req=httpRequest({host:'127.0.0.1',port,path,method,headers:{...(host?{Host:host}:{}),...(payload?{'Content-Type':'application/json','Content-Length':String(Buffer.byteLength(payload))}:{}),...headers}},res=>{
      let text='';res.setEncoding('utf8');res.on('data',chunk=>text+=chunk);res.on('end',()=>{let json:any=text;try{json=JSON.parse(text);}catch{}resolve({status:res.statusCode||0,headers:res.headers,json});});
    });
    req.on('error',reject);if(payload)req.write(payload);req.end();
  });
}
const setCookie=(reply:Reply)=>[reply.headers['set-cookie']].flat().filter(Boolean).join('\n');

beforeAll(async()=>{
  dir=mkdtempSync(join(tmpdir(),'openbacky-home-'));
  child=spawn(process.execPath,['--no-env-file','server/index.ts'],{env:{...process.env,DATA_DIR:dir,HOST:'127.0.0.1',PORT:'0',PUBLIC_ORIGIN:PUBLIC,HOME_PORT:'0',LOCAL_ORIGINS:HOME_ORIGIN,SETUP_TOKEN:SETUP},stdio:['ignore','pipe','pipe']});
  let output='';child.stderr!.on('data',value=>output+=value);
  await new Promise<void>((resolve,reject)=>{
    const timer=setTimeout(()=>reject(Error('server did not start: '+output)),15000);
    child!.stdout!.on('data',value=>{output+=value;
      const main=/listening on 127\.0\.0\.1:(\d+)/.exec(output),home=/home network listener on 127\.0\.0\.1:(\d+)/.exec(output);
      if(main&&home){mainPort=Number(main[1]);homePort=Number(home[1]);clearTimeout(timer);resolve();}});
    child!.once('exit',code=>{clearTimeout(timer);reject(Error('exited '+code+': '+output));});
  });
  const setup=await call(mainPort,'/api/auth/setup',{method:'POST',headers:{'X-Openbacky':'1',Origin:PUBLIC},body:{email:'owner@example.test',password:'long-test-password',setupToken:SETUP}});
  expect(setup.status).toBe(200);
  ownerCookie=setCookie(setup).split(';')[0];
});
afterAll(async()=>{
  if(child&&child.exitCode===null)await new Promise<void>(resolve=>{child!.once('exit',()=>resolve());child!.kill('SIGTERM');});
  rmSync(dir,{recursive:true,force:true});
});

test('the public listener keeps Secure cookies and only accepts the public origin',async()=>{
  const login=await call(mainPort,'/api/auth/login',{method:'POST',headers:{'X-Openbacky':'1',Origin:PUBLIC},body:{email:'owner@example.test',password:'long-test-password'}});
  expect(login.status).toBe(200);expect(setCookie(login)).toContain('; Secure');
  const local=await call(mainPort,'/api/auth/login',{method:'POST',headers:{'X-Openbacky':'1',Origin:HOME_ORIGIN},body:{email:'owner@example.test',password:'long-test-password'}});
  expect(local.status).toBe(403);
});

test('server info reports home routes and turns passkeys off on a plain-HTTP home address',async()=>{
  const main=await call(mainPort,'/api/server-info');
  expect(main.json.origin).toBe(PUBLIC);expect(main.json.features.homeRoutes).toBe(true);expect(main.json.features.passkeys).toBe(true);
  const home=await call(homePort,'/api/server-info',{host:HOME_HOST});
  expect(home.json.origin).toBe(PUBLIC);expect(home.json.features.homeRoutes).toBe(true);expect(home.json.features.passkeys).toBe(false);
});

test('members get their own route key over the public listener only',async()=>{
  expect((await call(mainPort,'/api/home-routes')).status).toBe(401);
  const routes=await call(mainPort,'/api/home-routes',{headers:{Cookie:ownerCookie}});
  expect(routes.status).toBe(200);expect(routes.headers['cache-control']).toBe('no-store');
  expect(routes.json.routes).toEqual([HOME_ORIGIN]);expect(routes.json.instanceId).toMatch(/^[A-Za-z0-9_-]{22}$/);
  expect(routes.json.subject).toMatch(/^session:[0-9a-f-]{36}\.[A-Za-z0-9_-]{22}$/);expect(typeof routes.json.routeKey).toBe('string');
  expect((await call(homePort,'/api/home-routes',{host:HOME_HOST,headers:{Cookie:ownerCookie,'X-Openbacky-Route':'read'}})).status).toBe(404);
});

test('only the home listener proves the route, only for an active subject, and the proof checks out',async()=>{
  const nonce='proof-nonce-0123456789abcdef';
  const {json:routes}=await call(mainPort,'/api/home-routes',{headers:{Cookie:ownerCookie}});
  const query=`/api/home-routes/proof?nonce=${nonce}&subject=${routes.subject}`;
  expect((await call(mainPort,query)).status).toBe(404);
  expect((await call(homePort,'/api/home-routes/proof?nonce=bad&subject='+routes.subject,{host:HOME_HOST})).status).toBe(400);
  expect((await call(homePort,'/api/home-routes/proof?nonce='+nonce,{host:HOME_HOST})).status).toBe(400);
  expect((await call(homePort,`/api/home-routes/proof?nonce=${nonce}&subject=device:99999999-9999-4999-8999-999999999999`,{host:HOME_HOST})).status).toBe(404);
  expect((await call(homePort,`/api/home-routes/proof?nonce=${nonce}&subject=${routes.subject.slice(0,-1)}${routes.subject.endsWith('A')?'B':'A'}`,{host:HOME_HOST})).status).toBe(404);
  const proof=await call(homePort,query,{host:HOME_HOST});
  expect(proof.status).toBe(200);expect(proof.headers['cache-control']).toBe('no-store');
  expect(proof.json).toEqual({instanceId:routes.instanceId,proof:routeProof(routes.routeKey,nonce)});
});

test('signing out ends that session\'s route key',async()=>{
  const login=await call(mainPort,'/api/auth/login',{method:'POST',headers:{'X-Openbacky':'1',Origin:PUBLIC},body:{email:'owner@example.test',password:'long-test-password'}});
  const second=setCookie(login).split(';')[0],nonce='signout-nonce-0123456789abcdef';
  const {json:routes}=await call(mainPort,'/api/home-routes',{headers:{Cookie:second}});
  const {json:first}=await call(mainPort,'/api/home-routes',{headers:{Cookie:ownerCookie}});
  expect(routes.subject).not.toBe(first.subject);expect(routes.routeKey).not.toBe(first.routeKey);
  const query=`/api/home-routes/proof?nonce=${nonce}&subject=${routes.subject}`;
  expect((await call(homePort,query,{host:HOME_HOST})).json.proof).toBe(routeProof(routes.routeKey,nonce));
  expect((await call(mainPort,'/api/auth/logout',{method:'POST',headers:{'X-Openbacky':'1',Origin:PUBLIC,Cookie:second}})).status).toBe(200);
  expect((await call(homePort,query,{host:HOME_HOST})).status).toBe(404);
  // The other session keeps its own key.
  expect((await call(homePort,`/api/home-routes/proof?nonce=${nonce}&subject=${first.subject}`,{host:HOME_HOST})).status).toBe(200);
});

test('the home listener refuses addresses it does not serve, proxies and tunnels, and marks each refusal',async()=>{
  const {json:routes}=await call(mainPort,'/api/home-routes',{headers:{Cookie:ownerCookie}});
  const query=`/api/home-routes/proof?nonce=proof-nonce-0123456789abcdef&subject=${routes.subject}`;
  for(const host of ['rebind.evil.example:8090','192.168.1.20','photos.example.test',undefined]){
    const reply=await call(homePort,query,{host:host??''});
    expect(reply.status).toBe(421);expect(reply.headers['x-openbacky-route']).toBe('refused');
  }
  expect((await call(homePort,'/api/server-info',{host:'rebind.evil.example:8090'})).status).toBe(421);
  for(const header of ['X-Forwarded-For','Tailscale-User-Login','CF-Connecting-IP','Forwarded']){
    const reply=await call(homePort,query,{host:HOME_HOST,headers:{[header]:'203.0.113.5'}});
    expect(reply.status).toBe(403);expect(reply.headers['x-openbacky-route']).toBe('refused');
  }
  const served=await call(homePort,query,{host:HOME_HOST});
  expect(served.status).toBe(200);expect(served.headers['x-openbacky-route']).toBeUndefined();
});

test('a browser opened at the home address signs in with its own cookie, kept over HTTP',async()=>{
  const login=await call(homePort,'/api/auth/login',{method:'POST',host:HOME_HOST,headers:{'X-Openbacky':'1',Origin:HOME_ORIGIN},body:{email:'owner@example.test',password:'long-test-password'}});
  expect(login.status).toBe(200);
  const cookie=setCookie(login);expect(cookie).toStartWith('openbacky_home_8090=');expect(cookie).not.toContain('Secure');
  const home=cookie.split(';')[0],user=async(headers:Record<string,string>,method='GET')=>(await call(homePort,'/api/auth/status',{method,host:HOME_HOST,headers})).json.user?.email??null;
  expect(await user({Cookie:home})).toBe('owner@example.test');
  // The public session cookie only counts on the app's routed reads; a repeated home cookie may be planted.
  expect(await user({Cookie:ownerCookie})).toBeNull();
  expect(await user({Cookie:ownerCookie,'X-Openbacky-Route':'read'})).toBe('owner@example.test');
  expect(await user({Cookie:`${home}; ${home}`})).toBeNull();
  expect((await call(homePort,'/api/auth/passkeys/status',{host:HOME_HOST})).json.enabled).toBe(false);
  const logout=await call(homePort,'/api/auth/logout',{method:'POST',host:HOME_HOST,headers:{'X-Openbacky':'1',Origin:HOME_ORIGIN,Cookie:home}});
  expect(setCookie(logout)).toStartWith('openbacky_home_8090=;');expect(await user({Cookie:home})).toBeNull();
  const foreign=await call(homePort,'/api/auth/login',{method:'POST',host:HOME_HOST,headers:{'X-Openbacky':'1',Origin:'http://192.168.1.99:8090'},body:{email:'owner@example.test',password:'long-test-password'}});
  expect(foreign.status).toBe(403);
});

test('native transport reaches the home listener with the public origin, and devices may not claim the home origin',async()=>{
  const prepared=await call(mainPort,'/api/device-sessions/prepare',{method:'POST',headers:{'X-Openbacky':'1',Origin:PUBLIC,Cookie:ownerCookie},body:{label:'Pixel',platform:'android',appVersion:'0.3.0'}});
  expect(prepared.status).toBe(201);expect(prepared.json.enrollment.origin).toBe(PUBLIC);
  const token=prepared.json.enrollment.token;
  const activated=await call(mainPort,`/api/device-sessions/${prepared.json.enrollment.id}/activate`,{method:'POST',headers:{'X-Openbacky':'1',Origin:PUBLIC,Authorization:`Bearer ${token}`},body:{token,platform:'android',appVersion:'0.3.0'}});
  expect(activated.status).toBe(200);
  const secret=activated.json.deviceSession.secret,device={'X-Openbacky':'1',Authorization:`Bearer ${secret}`};
  const deviceRoutes=(await call(mainPort,'/api/home-routes',{headers:{...device,Origin:PUBLIC}})).json;
  expect(deviceRoutes.routes).toEqual([HOME_ORIGIN]);expect(deviceRoutes.subject).toBe('device:'+activated.json.deviceSession.id);
  expect((await call(homePort,'/api/home-routes',{host:HOME_HOST,headers:{...device,Origin:PUBLIC}})).status).toBe(404);
  const nonce='device-nonce-0123456789abcdef',query=`/api/home-routes/proof?nonce=${nonce}&subject=${deviceRoutes.subject}`;
  expect((await call(homePort,query,{host:HOME_HOST})).json.proof).toBe(routeProof(deviceRoutes.routeKey,nonce));
  expect((await call(homePort,'/api/device-sessions',{host:HOME_HOST,headers:{...device,Origin:PUBLIC}})).status).toBe(200);
  const claimed=await call(homePort,'/api/device-sessions',{host:HOME_HOST,headers:{...device,Origin:HOME_ORIGIN}});
  expect(claimed.status).toBe(403);expect(claimed.json.code).toBe('DEVICE_CLEARTEXT_DENIED');
  const other=await call(homePort,'/api/device-sessions',{host:HOME_HOST,headers:{...device,Origin:'https://nas.example.test'}});
  expect(other.status).toBe(403);expect(other.json.code).toBe('DEVICE_ORIGIN_DENIED');
  // A revoked phone can no longer make an impostor look like this server.
  expect((await call(mainPort,'/api/device-sessions/'+activated.json.deviceSession.id,{method:'DELETE',headers:{'X-Openbacky':'1',Origin:PUBLIC,Cookie:ownerCookie}})).status).toBeLessThan(300);
  expect((await call(homePort,query,{host:HOME_HOST})).status).toBe(404);
});
