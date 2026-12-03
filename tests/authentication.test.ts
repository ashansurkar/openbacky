import {describe,test,expect} from 'bun:test';
import {Database} from 'bun:sqlite';
import {scryptSync,timingSafeEqual} from 'node:crypto';
import {readFileSync,readdirSync} from 'node:fs';
import {createAuthentication,sessionDigest,sessionCookie,browserToken} from '../server/authentication';
import {RUNTIMES} from './runtimes';

const password='existing-password-123',salt='0123456789abcdef0123456789abcdef';
const hash=async(value:string)=>`${salt}:${scryptSync(value,salt,64).toString('hex')}`;
const verify=async({password,hash}:{password:string;hash:string})=>{const[salt,key]=hash.split(':');return timingSafeEqual(scryptSync(password,salt,64),Buffer.from(key,'hex'));};
for(const hosted of RUNTIMES)describe(hosted?'Better Auth / D1 compatibility':'Better Auth / Bun compatibility',()=>{
  function fixture(){
    const db=new Database(':memory:');db.exec('PRAGMA foreign_keys=ON');
    if(hosted)for(const file of readdirSync('cloudflare/migrations').filter(name=>/^\d{4}_.*\.sql$/.test(name)).sort())db.exec(readFileSync('cloudflare/migrations/'+file,'utf8'));
    else db.exec('CREATE TABLE users(id TEXT PRIMARY KEY,email TEXT,password TEXT,created INTEGER,display_name TEXT,disabled INTEGER DEFAULT 0);CREATE TABLE sessions(token TEXT PRIMARY KEY,user_id TEXT REFERENCES users(id) ON DELETE CASCADE,expires INTEGER);');
    const store={get:async(sql:string,args:any[]=[])=>db.query(sql).get(...args),run:async(sql:string,args:any[]=[])=>db.query(sql).run(...args)};
    const options={hosted,provider:hosted?'magic' as const:'native' as const,password:{hash,verify}};
    async function user(email='owner@example.test',id='owner'){
      if(hosted)db.query("INSERT INTO users(id,email,password,created,role,page_key,household_id) VALUES(?,?,?,1,'ADMIN',?,'legacy-household')").run(id,email,await hash(password),id==='owner'?1:2);
      else db.query('INSERT INTO users(id,email,password,created) VALUES(?,?,?,1)').run(id,email,await hash(password));
    }
    const auth=createAuthentication(store,options),column=hosted?'token_hash':'token';
    return {db,store,options,user,auth,column};
  }
  test('pre-migration cookies remain valid across instances without renewal or rehashing passwords',async()=>{
    const f=fixture();try{
      await f.user();const token='A'.repeat(43),digest=await sessionDigest(token),expires=Date.now()+100000;
      f.db.query(`INSERT INTO sessions(${f.column},user_id,expires${hosted?',auth_provider':''}) VALUES(?,'owner',?${hosted?",'magic'":''})`).run(digest,expires);
      const stored=f.db.query('SELECT password FROM users').get();
      expect((await f.auth.actor(token))?.id).toBe('owner');
      expect((await createAuthentication(f.store,f.options).actor(token))?.id).toBe('owner');
      expect(f.db.query('SELECT expires FROM sessions').get()).toEqual({expires});
      expect(f.db.query('SELECT password FROM users').get()).toEqual(stored);
      await f.auth.revoke(token);expect(await f.auth.actor(token)).toBeNull();
    }finally{f.db.close();}
  });
  test('password sign-in keeps the old credential, fixed lifetime and hashed-only sessions',async()=>{
    const f=fixture();try{
      await f.user();const stamp=Date.now(),token=await f.auth.signIn('owner@example.test',password);
      expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
      const row:any=f.db.query('SELECT * FROM sessions').get();expect(row[f.column]).toBe(await sessionDigest(token));expect(JSON.stringify(row)).not.toContain(token);
      expect(row.expires-stamp).toBeGreaterThanOrEqual(604800000);expect(row.expires-stamp).toBeLessThan(604802000);
      expect((await f.auth.actor(token))?.id).toBe('owner');
      await expect(f.auth.signIn('owner@example.test','incorrect')).rejects.toMatchObject({status:401});
      await expect(f.auth.signIn('absent@example.test',password)).rejects.toMatchObject({status:401});
      expect(f.db.query('SELECT COUNT(*) n FROM sessions').get()).toEqual({n:1});
    }finally{f.db.close();}
  });
  test('legacy account email syntax is accepted without imposing new registration validation',async()=>{
    const f=fixture();try{await f.user('legacy..name@example.test');expect((await f.auth.actor(await f.auth.signIn('legacy..name@example.test',password)))?.id).toBe('owner');}finally{f.db.close();}
  });
  test('expiry, logout, direct account revocation and disabling invalidate every instance',async()=>{
    const f=fixture();try{
      await f.user();const other=createAuthentication(f.store,f.options),token=await f.auth.issue('owner');
      await other.revoke(token);expect(await f.auth.actor(token)).toBeNull();
      const expired=await f.auth.issue('owner');f.db.exec('UPDATE sessions SET expires=1');expect(await other.actor(expired)).toBeNull();
      await f.auth.revoke(expired);expect(f.db.query('SELECT COUNT(*) n FROM sessions').get()).toEqual({n:0});
      const disabled=await f.auth.issue('owner');f.db.exec('UPDATE users SET disabled=1');expect(await other.actor(disabled)).toBeNull();
      await expect(other.issue('owner')).rejects.toMatchObject({status:401});await expect(other.signIn('owner@example.test',password)).rejects.toMatchObject({status:401});
      await f.auth.revoke(disabled);expect(f.db.query('SELECT COUNT(*) n FROM sessions').get()).toEqual({n:0});
      f.db.exec('UPDATE users SET disabled=0');const fresh=await f.auth.issue('owner');f.db.exec("DELETE FROM sessions WHERE user_id='owner'");expect(await other.actor(fresh)).toBeNull();
    }finally{f.db.close();}
  });
  test('session creation rejects an account disabled after asynchronous verification',async()=>{
    const f=fixture();try{
      await f.user();const auth=createAuthentication(f.store,{...f.options,password:{hash,verify:async(data)=>{const result=await verify(data);f.db.exec('UPDATE users SET disabled=1');return result;}}});
      await expect(auth.signIn('owner@example.test',password)).rejects.toMatchObject({status:401});expect(f.db.query('SELECT COUNT(*) n FROM sessions').get()).toEqual({n:0});
    }finally{f.db.close();}
  });
  if(hosted)test('provider switches and changed household memberships cannot reuse existing sessions',async()=>{
    const f=fixture();try{
      await f.user();const token=await f.auth.issue('owner'),native=createAuthentication(f.store,{hosted:true,provider:'native'});
      expect(await native.actor(token)).toBeNull();await native.revoke(token);expect(await f.auth.actor(token)).toBeNull();
      const scopedToken=await f.auth.issue('owner');
      f.db.exec("INSERT INTO households(id,name,created) VALUES('another','Other',1)");
      expect(()=>f.db.exec("UPDATE users SET household_id='another' WHERE id='owner'")).toThrow('household is immutable');
      // Simulate an invalid historical row; normal writes reject this mismatch.
      f.db.exec("DROP TRIGGER sessions_scope_update;UPDATE sessions SET household_id='another'");
      expect(await f.auth.actor(scopedToken)).toBeNull();await f.auth.revoke(scopedToken);expect(f.db.query('SELECT COUNT(*) n FROM sessions').get()).toEqual({n:0});
    }finally{f.db.close();}
  });
});
test('cookie name, lifetime, security and HTTP self-hosting stay compatible',()=>{
  expect(sessionCookie('value')).toBe('openbacky_session=value; Path=/; HttpOnly; SameSite=Strict; Max-Age=604800; Secure');
  expect(sessionCookie('value',false)).not.toContain('Secure');expect(sessionCookie('',true,0)).toContain('Max-Age=0');
  expect(browserToken('other=x; openbacky_session=value; last=y')).toBe('value');expect(browserToken(null)).toBeUndefined();
});
