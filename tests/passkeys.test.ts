import {describe,test,expect} from 'bun:test';
import {Database} from 'bun:sqlite';
import {readFileSync,readdirSync} from 'node:fs';
import {createAuthentication,sessionDigest,browserToken} from '../server/authentication';
import {passkeySchema} from '../server/passkey-store';
import {passkeyConfiguration,passkeyRoute} from '../server/passkey-routes';
import {androidPasskeyOrigins} from '../server/android-assetlinks';
import {authenticator} from './helpers/passkey-authenticator';
import {RUNTIMES} from './runtimes';

for(const hosted of RUNTIMES)describe(hosted?'Hosted passkeys':'Self-hosted passkeys',()=>{
  async function fixture(){
    const db=new Database(':memory:');db.exec('PRAGMA foreign_keys=ON');
    if(hosted)for(const file of readdirSync('cloudflare/migrations').filter(name=>/^\d{4}_.*\.sql$/.test(name)).sort())db.exec(readFileSync('cloudflare/migrations/'+file,'utf8'));
    else db.exec(`CREATE TABLE users(id TEXT PRIMARY KEY,email TEXT,password TEXT,created INTEGER,display_name TEXT,role TEXT DEFAULT 'ADMIN',disabled INTEGER DEFAULT 0,must_change_password INTEGER DEFAULT 0);CREATE TABLE sessions(token TEXT PRIMARY KEY,user_id TEXT REFERENCES users(id) ON DELETE CASCADE,expires INTEGER);${passkeySchema}`);
    if(hosted)db.exec("INSERT INTO households VALUES('other-household','Other',1)");
    for(const [index,id] of ['owner','other'].entries()){
      if(hosted)db.query("INSERT INTO users(id,email,password,role,created,page_key,household_id) VALUES(?,?,'unused','ADMIN',1,?,?)").run(id,id+'@example.test',index+1,index?'other-household':'legacy-household');
      else db.query("INSERT INTO users(id,email,password,created) VALUES(?,?,'unused',1)").run(id,id+'@example.test');
    }
    const store={get:async(sql:string,args:any[]=[])=>db.query(sql).get(...args),all:async(sql:string,args:any[]=[])=>db.query(sql).all(...args),run:async(sql:string,args:any[]=[])=>db.query(sql).run(...args)},provider=hosted?'magic' as const:'native' as const;
    const auth=createAuthentication(store,{hosted,provider}),owner=await auth.issue('owner'),other=await auth.issue('other'),origin='https://example.test',configuration=passkeyConfiguration(origin,'synthetic stable secret for passkey tests 12345');
    async function call(path:string,method='GET',data:any={},context:{session?:string;challenge?:string;origin?:string}={}){
      const cookie=[context.session?'openbacky_session='+context.session:'',context.challenge].filter(Boolean).join('; '),headers=new Headers({'x-openbacky':'1',origin:context.origin||origin,cookie});
      try{return await passkeyRoute({path:'/api/auth/'+path,method,headers,data,user:context.session?await auth.actor(context.session):null,store,hosted,provider,configuration,safeUser:(user:any)=>({id:user.id,role:user.role}),limit:()=>{}});}catch(error:any){return {status:typeof error.status==='number'?error.status:error.statusCode||500,body:{error:error.message},cookies:[]};}
    }
    async function enroll(key=authenticator(),session=owner){
      const options=await call('passkey/generate-register-options','GET',{}, {session});expect(options.status).toBe(200);
      const challenge=options.cookies[0]?.split(';')[0],response=key.register(options.body,origin);
      const result=await call('passkey/verify-registration','POST',{response,name:'My phone'},{session,challenge});expect(result.status).toBe(200);return{key,challenge,result,response};
    }
    async function login(key:ReturnType<typeof authenticator>,counter=1,verified=true,claimedOrigin=origin){
      const options=await call('passkey/generate-authenticate-options');expect(options.status).toBe(200);
      const challenge=options.cookies[0].split(';')[0],response=key.authenticate(options.body,claimedOrigin,counter,verified);
      return {challenge,response,result:await call('passkey/verify-authentication','POST',{response},{challenge})};
    }
    return {db,store,auth,owner,other,origin,configuration,call,enroll,login};
  }
  test('enrollment and signed authentication create the existing session without changing account roles',async()=>{
    const f=await fixture();try{
      const {key,result}=await f.enroll();expect(result.body.passkey.name).toBe('My phone');expect(JSON.stringify(result.body)).not.toMatch(/publicKey|credentialID|userId|counter/);
      const list=await f.call('passkeys','GET',{}, {session:f.owner});expect(list.body.passkeys).toHaveLength(1);
      const signed=await f.login(key);expect(signed.result.status).toBe(200);expect(signed.result.body.user).toEqual({id:'owner',role:'ADMIN'});
      const token=browserToken(signed.result.cookies[0].split(';')[0]);expect((await f.auth.actor(token))?.id).toBe('owner');
      const row:any=f.db.query(`SELECT * FROM sessions WHERE ${hosted?'token_hash':'token'}=?`).get(await sessionDigest(token!));expect(JSON.stringify(row)).not.toContain(token!);
      expect((await f.call('passkey/verify-authentication','POST',{response:signed.response},{challenge:signed.challenge})).status).toBe(400);
    }finally{f.db.close();}
  });
  test('requires the signed-in owner and keeps foreign household keys private',async()=>{
    const f=await fixture();try{
      const enrolled=await f.enroll(),id=enrolled.result.body.passkey.id;
      expect((await f.call('passkeys')).status).toBe(401);
      expect((await f.call('passkey/generate-register-options')).status).toBe(401);
      expect((await f.call('passkeys','GET',{}, {session:f.other})).body.passkeys).toEqual([]);
      expect((await f.call('passkeys/'+id,'DELETE',{}, {session:f.other})).status).not.toBe(200);
      expect((await f.call('passkeys/'+id,'DELETE',{}, {session:f.owner,origin:'https://evil.test'})).status).toBe(403);
      expect((await f.call('passkeys/'+id,'DELETE',{}, {session:f.owner})).status).toBe(200);
      expect((await f.login(enrolled.key)).result.status).not.toBe(200);
    }finally{f.db.close();}
  });
  test('binds registration challenges to the live browser session',async()=>{
    const f=await fixture();try{
      const options=await f.call('passkey/generate-register-options','GET',{}, {session:f.owner}),key=authenticator(),response=key.register(options.body,f.origin),challenge=options.cookies[0].split(';')[0];
      expect((await f.call('passkey/verify-registration','POST',{response},{session:f.other,challenge})).status).not.toBe(200);
      expect((await f.call('passkey/verify-registration','POST',{response},{session:f.owner})).status).not.toBe(200);
      await f.store.run(`DELETE FROM sessions WHERE ${hosted?'token_hash':'token'}=?`,[await sessionDigest(f.owner)]);
      expect((await f.call('passkey/verify-registration','POST',{response},{session:f.owner,challenge})).status).toBe(401);
      expect(f.db.query('SELECT COUNT(*) n FROM auth_passkeys').get()).toEqual({n:0});
    }finally{f.db.close();}
  });
  test('requires device user verification when registering and authenticating',async()=>{
    const f=await fixture();try{
      const options=await f.call('passkey/generate-register-options','GET',{}, {session:f.owner});
      expect(options.body.authenticatorSelection).toMatchObject({residentKey:'required',userVerification:'required'});
      const challenge=options.cookies[0].split(';')[0];
      expect((await f.call('passkey/verify-registration','POST',{response:authenticator().register(options.body,f.origin,false)},{session:f.owner,challenge})).status).not.toBe(200);
      const enrolled=await f.enroll();expect((await f.login(enrolled.key,1,false)).result.status).not.toBe(200);
      expect((await f.login(enrolled.key)).result.status).toBe(200);
    }finally{f.db.close();}
  });
  test('rejects wrong origins, RP hashes, expired challenges and replayed counters',async()=>{
    const f=await fixture();try{
      const {key}=await f.enroll();
      expect((await f.login(key,1,true,'https://evil.test')).result.status).not.toBe(200);
      const options=await f.call('passkey/generate-authenticate-options'),challenge=options.cookies[0].split(';')[0];
      expect((await f.call('passkey/verify-authentication','POST',{response:key.authenticate({...options.body,rpId:'evil.test'},f.origin)},{challenge})).status).not.toBe(200);
      const expired=await f.call('passkey/generate-authenticate-options');f.db.exec('UPDATE auth_passkey_verifications SET expires=1');
      expect((await f.call('passkey/verify-authentication','POST',{response:key.authenticate(expired.body,f.origin)},{challenge:expired.cookies[0].split(';')[0]})).status).not.toBe(200);
      expect((await f.login(key)).result.status).toBe(200);
      expect((await f.login(key)).result.status).not.toBe(200);
      expect((await f.login(key,2)).result.status).toBe(200);
    }finally{f.db.close();}
  });
  test('only one concurrent verification can consume a challenge',async()=>{
    const f=await fixture();try{
      const {key}=await f.enroll(),options=await f.call('passkey/generate-authenticate-options'),challenge=options.cookies[0].split(';')[0],response=key.authenticate(options.body,f.origin);
      const replies=await Promise.all([f.call('passkey/verify-authentication','POST',{response},{challenge}),f.call('passkey/verify-authentication','POST',{response},{challenge})]);
      expect(replies.filter(reply=>reply.status===200)).toHaveLength(1);
    }finally{f.db.close();}
  });
  test('account disable, forced password replacement and tenant reassignment block passkey access',async()=>{
    const f=await fixture();try{
      const {key}=await f.enroll();
      for(const field of ['disabled','must_change_password']){
        f.db.exec(`UPDATE users SET ${field}=1 WHERE id='owner'`);
        expect((await f.login(key)).result.status).not.toBe(200);
        expect((await f.call('passkey/generate-register-options','GET',{}, {session:f.owner})).status).not.toBe(200);
        f.db.exec(`UPDATE users SET ${field}=0 WHERE id='owner'`);
      }
      if(hosted)expect(()=>f.db.exec("UPDATE users SET household_id='other-household' WHERE id='owner'")).toThrow('household is immutable');
      f.db.exec("UPDATE users SET role='MEMBER' WHERE id='owner'");expect((await f.login(key)).result.body.user.role).toBe('MEMBER');
    }finally{f.db.close();}
  });
  test('rechecks credential and account eligibility at session issuance',async()=>{
    const f=await fixture();try{
      const {key}=await f.enroll(),get=f.store.get;
      f.store.get=async(sql,args=[])=>{if(sql.startsWith('INSERT INTO sessions'))f.db.exec('DELETE FROM auth_passkeys');return get(sql,args);};
      const before=f.db.query('SELECT COUNT(*) n FROM sessions').get();
      expect((await f.login(key)).result.status).not.toBe(200);
      expect(f.db.query('SELECT COUNT(*) n FROM sessions').get()).toEqual(before);
    }finally{f.db.close();}
  });
  test('caps credentials per account and rejects stale enrollment sessions',async()=>{
    const f=await fixture();try{
      const {result}=await f.enroll(),id=result.body.passkey.id;
      for(let index=1;index<10;index++)f.db.query("INSERT INTO auth_passkeys SELECT ?,user_id,rp_id,name,?,public_key,counter,device_type,backed_up,transports,created,aaguid FROM auth_passkeys WHERE id=?").run(crypto.randomUUID(),'other-credential-'+index,id);
      const options=await f.call('passkey/generate-register-options','GET',{}, {session:f.owner});
      expect((await f.call('passkey/verify-registration','POST',{response:authenticator().register(options.body,f.origin)},{session:f.owner,challenge:options.cookies[0].split(';')[0]})).status).not.toBe(200);
      expect(f.db.query('SELECT COUNT(*) n FROM auth_passkeys').get()).toEqual({n:10});
      f.db.query(`UPDATE sessions SET expires=? WHERE ${hosted?'token_hash':'token'}=?`).run(Date.now()+1000,await sessionDigest(f.owner));
      expect((await f.call('passkey/generate-register-options','GET',{}, {session:f.owner})).status).toBe(403);
    }finally{f.db.close();}
  });

  test('accepts only configured Android app certificate origins and supports zero-counter synced credentials',async()=>{
    const f=await fixture();try{
      const android=androidPasskeyOrigins()[0];f.configuration!.androidOrigins=[android];
      const options=await f.call('passkey/generate-register-options','GET',{}, {session:f.owner}),key=authenticator();
      const added=await f.call('passkey/verify-registration','POST',{response:key.register(options.body,android)},{session:f.owner,challenge:options.cookies[0].split(';')[0]});expect(added.status).toBe(200);
      expect((await f.login(key,0,true,android)).result.status).toBe(200);
      expect((await f.login(key,0,true,android)).result.status).toBe(200);
      expect((await f.login(key,0,true,'android:apk-key-hash:untrusted-debug-certificate')).result.status).not.toBe(200);
    }finally{f.db.close();}
  });

});

test('passkeys require a stable secret and a secure exact origin',()=>{
  const secret='synthetic long passkey secret value';
  for(const origin of ['http://example.test','http://127.0.0.1','https://example.test/path','https://user:pw@example.test'])expect(passkeyConfiguration(origin,secret)).toBeNull();
  expect(passkeyConfiguration('https://example.test',undefined)).toBeNull();
  expect(passkeyConfiguration('https://example.test','short')).toBeNull();
  expect(passkeyConfiguration('http://localhost:1234',secret)).not.toBeNull();
});
