import {test,expect,afterAll} from 'bun:test';
import {spawn,type ChildProcess} from 'node:child_process';
import {request as httpRequest} from 'node:http';
import {createHash} from 'node:crypto';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {Database} from 'bun:sqlite';

const PUBLIC='https://photos.example.test',HOME_ORIGIN='http://192.168.1.20:8090',HOME_HOST='192.168.1.20:8090';
const KEY='admin-reset-setup-key-long-enough',NEW_KEY='admin-reset-second-key-long-enough',OWNER='owner@example.test',MEMBER='member@example.test';
const WRONG='The setup key or administrator email is incorrect.';
const dirs:string[]=[];let child:ChildProcess|undefined,mainPort=0,homePort=0;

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
const cookieOf=(reply:Reply)=>[reply.headers['set-cookie']].flat().filter(Boolean).join('\n').split(';')[0];
const post=(path:string,body:unknown,cookie='')=>call(mainPort,'/api'+path,{method:'POST',headers:{'X-Openbacky':'1',Origin:PUBLIC,...(cookie?{Cookie:cookie}:{})},body});
const status=(cookie='')=>call(mainPort,'/api/auth/status',{headers:cookie?{Cookie:cookie}:{}});
const reset=(body:Record<string,unknown>)=>post('/auth/admin-reset',{email:OWNER,password:'brand-new-password',setupToken:NEW_KEY,...body});
const login=(password:string,email=OWNER)=>post('/auth/login',{email,password});
const digest=(value:string)=>createHash('sha256').update(value).digest('hex');

async function start(dir:string,setupToken:string){
  await stop();
  child=spawn(process.execPath,['--no-env-file','server/index.ts'],{env:{...process.env,DATA_DIR:dir,HOST:'127.0.0.1',PORT:'0',PUBLIC_ORIGIN:PUBLIC,HOME_PORT:'0',LOCAL_ORIGINS:HOME_ORIGIN,SETUP_TOKEN:setupToken},stdio:['ignore','pipe','pipe']});
  let output='';child.stderr!.on('data',value=>output+=value);
  await new Promise<void>((resolve,reject)=>{
    const timer=setTimeout(()=>reject(Error('server did not start: '+output)),15000);
    child!.stdout!.on('data',value=>{output+=value;
      const main=/listening on 127\.0\.0\.1:(\d+)/.exec(output),home=/home network listener on 127\.0\.0\.1:(\d+)/.exec(output);
      if(main&&home){mainPort=Number(main[1]);homePort=Number(home[1]);clearTimeout(timer);resolve();}});
    child!.once('exit',code=>{clearTimeout(timer);reject(Error('exited '+code+': '+output));});
  });
  return ()=>output;
}
async function stop(){if(child&&child.exitCode===null)await new Promise<void>(resolve=>{child!.once('exit',()=>resolve());child!.kill('SIGTERM');});child=undefined;}
function directory(){const dir=mkdtempSync(join(tmpdir(),'openbacky-admin-reset-'));dirs.push(dir);return dir;}
afterAll(async()=>{await stop();for(const dir of dirs)rmSync(dir,{recursive:true,force:true});});

const server=directory();

test('creating the owner uses the key for good, and the reset never runs before an owner exists',async()=>{
  await start(directory(),KEY);
  expect((await reset({setupToken:KEY})).status).toBe(409);
  await start(server,KEY);
  const setup=await post('/auth/setup',{email:OWNER,password:'original-password',setupToken:KEY});expect(setup.status).toBe(200);
  expect((await status()).json.adminReset).toBeUndefined();
  const used=await reset({setupToken:KEY});expect(used.status).toBe(409);expect(used.json.error).toMatch(/already used\. Set a new SETUP_TOKEN/);
  expect((await post('/users',{email:MEMBER,role:'MEMBER'},cookieOf(setup))).status).toBe(201);
  // Restarting does not bring the same key back.
  const logs=await start(server,KEY);
  expect(logs()).toContain('SETUP_TOKEN has already been used');
  expect((await status()).json.adminReset).toBeUndefined();
  expect((await reset({setupToken:KEY})).status).toBe(409);
  expect((await login('original-password')).status).toBe(200);
},30000);

test('a new key resets an administrator password once, from the public listener only',async()=>{
  const logs=await start(server,NEW_KEY);
  expect(logs()).toContain('SETUP_TOKEN is set and unused');
  expect((await status()).json.adminReset).toBe(true);
  const home=await call(homePort,'/api/auth/status',{host:HOME_HOST});expect(home.status).toBe(200);expect(home.json.adminReset).toBeUndefined();
  expect((await call(homePort,'/api/auth/admin-reset',{method:'POST',host:HOME_HOST,headers:{'X-Openbacky':'1',Origin:HOME_ORIGIN},body:{email:OWNER,password:'brand-new-password',setupToken:NEW_KEY}})).status).toBe(404);
  const before=cookieOf(await login('original-password'));
  // A wrong key and a member's email get the same answer and change nothing.
  for(const attempt of [{setupToken:'not-the-setup-key-at-all-sorry'},{setupToken:KEY},{email:MEMBER}]){const reply=await reset(attempt);expect(reply.status).toBe(401);expect(reply.json.error).toBe(WRONG);}
  expect((await reset({password:'too-short'})).status).toBe(400);
  expect((await status(before)).json.user.email).toBe(OWNER);
  const done=await reset({email:'  Owner@Example.test '});
  expect(done.status).toBe(200);expect(done.json.user.email).toBe(OWNER);expect(done.json.user.mustChangePassword).toBeFalsy();
  expect(JSON.stringify(done.json)).not.toMatch(/"password"|token|hash/i);
  expect((await status(cookieOf(done))).json.user.email).toBe(OWNER);
  expect((await status(before)).json.user).toBeNull();
  expect((await login('original-password')).status).toBe(401);
  expect((await login('brand-new-password')).status).toBe(200);
  expect((await status()).json.adminReset).toBeUndefined();
  const again=await reset({password:'another-new-password'});expect(again.status).toBe(409);expect(again.json.error).toMatch(/already used/);
  expect(logs()).toContain('An administrator password was reset with the setup key.');
  expect(logs()).not.toContain(NEW_KEY);
  await start(server,NEW_KEY);
  expect((await status()).json.adminReset).toBeUndefined();
  expect((await reset({password:'another-new-password'})).status).toBe(409);
  const database=new Database(join(server,'openbacky.sqlite'),{readonly:true});
  try{expect(database.query('SELECT key_hash FROM setup_keys ORDER BY used').all()).toEqual([{key_hash:digest(KEY)},{key_hash:digest(NEW_KEY)}]);}finally{database.close();}
},30000);

test('wrong keys share one budget that does not block signing in',async()=>{
  await start(server,'admin-reset-third-key-long-enough');
  // Parallel guesses all count against the budget.
  for(const reply of await Promise.all([0,1,2,3].map(i=>reset({setupToken:'guess-'+i+'-of-the-setup-key-value'}))))expect(reply.status).toBe(401);
  expect((await reset({setupToken:'guess-4-of-the-setup-key-value'})).status).toBe(401);
  expect((await reset({setupToken:'admin-reset-third-key-long-enough',password:'third-new-password'})).status).toBe(429);
  expect((await login('brand-new-password')).status).toBe(200);
},30000);

test('without a usable SETUP_TOKEN the reset stays off',async()=>{
  for(const [key,message] of [['',/Set SETUP_TOKEN/],['too-short-key',/at least 24 characters/]] as const){
    await start(server,key);
    expect((await status()).json.adminReset).toBeUndefined();
    const reply=await reset({setupToken:key});expect(reply.status).toBe(503);expect(reply.json.error).toMatch(message);
  }
  expect((await login('brand-new-password')).status).toBe(200);
},30000);

test('after upgrading from an earlier release, the key set at that first start counts as used',async()=>{
  const upgraded=directory();
  await start(upgraded,KEY);
  expect((await post('/auth/setup',{email:OWNER,password:'original-password',setupToken:KEY})).status).toBe(200);
  await stop();
  // Schema 54 had no record of used keys.
  const database=new Database(join(upgraded,'openbacky.sqlite'));database.exec('DROP TABLE setup_keys;PRAGMA user_version=54');database.close();
  await start(upgraded,NEW_KEY);
  expect((await status()).json.adminReset).toBeUndefined();
  expect((await reset({})).status).toBe(409);
  const fresh='admin-reset-after-upgrade-key-long';
  await start(upgraded,fresh);
  expect((await status()).json.adminReset).toBe(true);
  expect((await reset({setupToken:fresh})).status).toBe(200);
  const after=new Database(join(upgraded,'openbacky.sqlite'),{readonly:true});
  try{expect(after.query('SELECT key_hash FROM setup_keys ORDER BY used').all()).toEqual([{key_hash:digest(NEW_KEY)},{key_hash:digest(fresh)}]);}finally{after.close();}
},30000);
