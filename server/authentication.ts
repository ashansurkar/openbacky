import {betterAuth,type DBAdapter,type Where} from 'better-auth';
import {createAuthEndpoint} from 'better-auth/api';
import {z} from 'zod';
import {passkey} from '@better-auth/passkey';
import {serializeSignedCookie} from 'better-call';
import {createPasskeyStore,type PasskeyConfig,type PasskeyProof} from './passkey-store';

type Store={get:(sql:string,args?:any[])=>Promise<any>;all?:(sql:string,args?:any[])=>Promise<any[]>;run:(sql:string,args?:any[])=>Promise<any>};
type Options={hosted?:boolean;provider?:'native'|'magic';password?:{hash:(password:string)=>Promise<string>;verify:(data:{password:string;hash:string})=>Promise<boolean>};passkeys?:PasskeyConfig;passkeyProof?:PasskeyProof};
const lifetime=604800;
const fail=()=>Object.assign(new Error('Sign in to continue.'),{status:401});
export const sessionDigest=async(value:string)=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value))),byte=>byte.toString(16).padStart(2,'0')).join('');
const secret=()=>{const bytes=crypto.getRandomValues(new Uint8Array(32));return btoa(String.fromCharCode(...bytes)).replaceAll('+','-').replaceAll('/','_').replaceAll('=','');};
export const browserToken=(cookie:string|null|undefined)=>cookie?.split(';').map(value=>value.trim()).find(value=>value.startsWith('openbacky_session='))?.slice(18);
export const sessionCookie=(token:string,secure=true,seconds=lifetime)=>`openbacky_session=${token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${seconds}${secure?'; Secure':''}`;

// The same liveness predicate is used by Better Auth and synchronous commit-time
// authorization checks. Legacy rows and cookies remain the source of truth.
export function browserSessionQuery({hosted=false,provider='native'}:Options={}){
  return `SELECT u.*,s.expires AS session_expires FROM users u JOIN sessions s ON s.user_id=u.id WHERE s.${hosted?'token_hash':'token'}=? AND s.expires>? AND u.disabled=0${hosted?` AND s.auth_provider='${provider}' AND u.household_id IS NOT NULL AND u.household_id=s.household_id`:''}`;
}

/** Compatibility adapter for the existing user, credential and hashed-session
 * records. Unsupported Better Auth operations fail closed. No HTTP handler is
 * mounted: only the existing, policy-checked application routes call this API.
 * Passkey operations use an explicit, policy-constrained adapter extension. */
export function createAuthentication(store:Store,options:Options={}){
  const {hosted=false,provider='native'}=options,tokenColumn=hosted?'token_hash':'token';
  const active=`disabled=0${hosted?' AND household_id IS NOT NULL':''}`;
  // Raw domain fields stay server-side for policy checks and password changes.
  // Every HTTP response still uses the existing safeUser projection.
  const userRecord=(row:any)=>({...row,name:row.display_name||row.email,emailVerified:false,image:null,createdAt:new Date(row.created),updatedAt:new Date(row.created)});
  const credential=(row:any)=>({id:row.id,accountId:row.id,providerId:'credential',userId:row.id,password:row.password,createdAt:new Date(row.created),updatedAt:new Date(row.created)});
  function equality(where:Where[],allowed:string[]){
    if(where.length!==1||!allowed.includes(where[0].field)||(where[0].operator&&where[0].operator!=='eq')||where[0].connector==='OR'||typeof where[0].value!=='string')throw Error('Unsupported authentication query.');
    return {field:where[0].field,value:where[0].value as string};
  }
  const unsupported=async():Promise<any>=>{throw Error('Unsupported authentication operation.');};
  const passkeyStore=options.passkeys&&options.passkeyProof?createPasskeyStore(store,{...options,passkeys:options.passkeys,passkeyProof:options.passkeyProof},sessionDigest):null;
  const adapter:DBAdapter={
    id:'openbacky-existing-auth',
    // D1 has no interactive transactions. The plugin's supported consumption
    // flow ends in our atomic consumeOne; multi-write registration is unexposed.
    transaction:passkeyStore?async callback=>callback(adapter):unsupported,
    async create({model,data}:any){
      if(passkeyStore&&(model==='passkey'||model==='verification'))return passkeyStore.create({model,data});
      if(model!=='session')return unsupported();
      const digest=await sessionDigest(data.token),expires=data.expiresAt.getTime();
      // Recheck eligibility in the write, after any asynchronous verification.
      const proof=options.passkeyProof?.purpose==='authenticate',extra=proof?' AND must_change_password=0 AND EXISTS(SELECT 1 FROM auth_passkeys p WHERE p.user_id=users.id AND p.credential_id=? AND p.rp_id=?)':'';
      const row=await store.get(`INSERT INTO sessions(${tokenColumn},user_id,expires${hosted?',auth_provider':''}) SELECT ?,id,?${hosted?',?':''} FROM users WHERE id=? AND ${active}${extra} RETURNING user_id`,[digest,expires,...(hosted?[provider]:[]),data.userId,...(proof?[options.passkeyProof?.credentialID||'',new URL(options.passkeys!.origin).hostname]:[])]);
      if(!row)throw fail();
      return {...data,id:digest};
    },
    async findOne({model,where,join}:any){
      if(passkeyStore&&(model==='passkey'||model==='verification'))return passkeyStore.findOne({model,where,join});
      if(model==='user'){
        const clause=equality(where,['id','email']);
        const row=await store.get(`SELECT * FROM users WHERE ${clause.field}=? AND ${active}`,[clause.value]);
        return row?{...userRecord(row),...(join?.account?{account:options.password?[credential(row)]:[]}:{} )}:null;
      }
      if(model==='session'){
        const clause=equality(where,['token']);
        const digest=await sessionDigest(clause.value);
        // Delete hooks must also be able to find expired or disabled sessions.
        const row=join?.user?await store.get(browserSessionQuery(options),[digest,Date.now()]):await store.get(`SELECT user_id AS id,expires AS session_expires FROM sessions WHERE ${tokenColumn}=?`,[digest]);
        if(!row)return null;
        return {id:digest,token:clause.value,userId:row.id,expiresAt:new Date(row.session_expires),createdAt:new Date(row.session_expires-lifetime*1000),updatedAt:new Date(row.session_expires-lifetime*1000),ipAddress:null,userAgent:null,...(join?.user?{user:userRecord(row)}:{})};
      }
      return unsupported();
    },
    async delete({model,where}:any){
      if(passkeyStore&&model==='passkey')return passkeyStore.delete({model,where});
      if(model!=='session')return unsupported();
      const clause=equality(where,['token']);
      await store.run(`DELETE FROM sessions WHERE ${tokenColumn}=?`,[await sessionDigest(clause.value)]);
    },
    async findMany(query:any){
      if(passkeyStore&&(query.model==='passkey'||query.model==='verification'))return passkeyStore.findMany(query);
      // Better Auth's delete hooks read the matching row before deletion.
      if(query.model!=='session'||query.limit!==1)return unsupported();
      const row=await adapter.findOne(query);return row?[row]:[];
    },
    count:unsupported,update:passkeyStore?.update||unsupported,updateMany:unsupported,deleteMany:passkeyStore?.deleteMany||unsupported,consumeOne:passkeyStore?.consumeOne||unsupported,incrementOne:unsupported,
  };
  const auth=betterAuth({
    database:()=>adapter,
    // Framework cookies are never sent or accepted in this compatibility slice.
    // This private instance secret does not sign the opaque application cookie.
    secret:options.passkeys?.secret||secret(),baseURL:options.passkeys?.origin||'https://openbacky.invalid',appName:'openBacky',telemetry:{enabled:false},logger:{disabled:true},
    ...(options.passkeys?{advanced:{cookiePrefix:'openbacky-passkey',useSecureCookies:options.passkeys.origin.startsWith('https:'),defaultCookieAttributes:{sameSite:'strict' as const,path:'/api/auth'}}}:{}),
    emailAndPassword:{enabled:!!options.password,disableSignUp:true,minPasswordLength:12,maxPasswordLength:1024,password:options.password},
    session:{expiresIn:lifetime,disableSessionRefresh:true,cookieCache:{enabled:false}},
    databaseHooks:{session:{create:{before:async data=>({data:{...data,token:secret()}})}}},
    plugins:[{id:'openbacky-credentials',endpoints:{openbackyPasswordSignIn:createAuthEndpoint('/openbacky/password-sign-in',{method:'POST',body:z.object({email:z.string(),password:z.string()})},async ctx=>{
      // Keep the existing account/email rules; the framework's default sign-in
      // would reject some addresses accepted by earlier openBacky versions.
      const {email,password}=ctx.body as {email:string;password:string};
      if(!options.password||typeof email!=='string'||typeof password!=='string')throw fail();
      const record=await ctx.context.internalAdapter.findUserByEmail(email.toLowerCase(),{includeAccounts:true});
      const account=record?.accounts.find(value=>value.providerId==='credential'&&value.accountId===record.user.id);
      if(!record||!account?.password){await ctx.context.password.hash(password);throw fail();}
      if(!await ctx.context.password.verify({password,hash:account.password}))throw fail();
      const session=await ctx.context.internalAdapter.createSession(record.user.id);
      if(!session)throw fail();
      return {token:session.token};
    })}},...(options.passkeys?[passkey({rpName:'openBacky',rpID:new URL(options.passkeys.origin).hostname,origin:[options.passkeys.origin,...options.passkeys.androidOrigins||[]],authenticatorSelection:{residentKey:'required',userVerification:'required'},advanced:{webAuthnChallengeCookie:'challenge'},registration:{afterVerification:({verification})=>{if(!verification.registrationInfo?.userVerified)throw fail();}},authentication:{afterVerification:({verification})=>{if(!verification.authenticationInfo.userVerified)throw fail();}}})]:[])],
  });
  return {
    async issue(userId:string){
      const context=await auth.$context,session=await context.internalAdapter.createSession(userId);
      if(!session)throw fail();
      return session.token;
    },
    async signIn(email:string,password:string){
      if(!options.password)throw fail();
      try{return (await auth.api.openbackyPasswordSignIn({body:{email,password}})).token;}
      catch(error:any){if((error.statusCode>=400&&error.statusCode<500)||error.status===401)throw Object.assign(new Error('Email or password is incorrect.'),{status:401});throw error;}
    },
    async actor(token:string|undefined){
      if(!token)return null;
      const context=await auth.$context,result=await context.adapter.findOne<any>({model:'session',where:[{field:'token',value:token}],join:{user:true}});
      if(!result||result.expiresAt.getTime()<=Date.now())return null;
      return result.user;
    },
    async revoke(token:string|undefined){if(token)await(await auth.$context).internalAdapter.deleteSession(token);},
    async passkeyCall(method:'generatePasskeyRegistrationOptions'|'verifyPasskeyRegistration'|'generatePasskeyAuthenticationOptions'|'verifyPasskeyAuthentication'|'listPasskeys'|'deletePasskey',cookie:string,input:any={}){
      if(!options.passkeys||!passkeyStore)throw fail();
      const context=await auth.$context,challenge=context.createAuthCookie('challenge').name;
      const cookies=cookie.split(';').map(value=>value.trim()).filter(value=>value.startsWith(challenge+'='));
      if(options.passkeyProof?.token&&options.passkeyProof.purpose!=='authenticate')cookies.push((await serializeSignedCookie(context.authCookies.sessionToken.name,options.passkeyProof.token,context.secret)).split(';')[0]);
      const result=await (auth.api as any)[method]({...input,headers:new Headers({cookie:cookies.join('; '),origin:options.passkeys.origin}),returnHeaders:true});
      return {response:result.response,challengeCookies:result.headers.getSetCookie().filter((value:string)=>value.startsWith(challenge+'='))};
    },
  };
}
