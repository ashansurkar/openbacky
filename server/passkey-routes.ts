import {createAuthentication,browserToken,sessionCookie} from './authentication';
import type {PasskeyConfig,PasskeyProof} from './passkey-store';

const fail=(status:number,message:string)=>Object.assign(new Error(message),{status});
const methods:Record<string,{method:string;action:any;purpose:PasskeyProof['purpose']} >={
  '/api/auth/passkey/generate-register-options':{method:'GET',action:'generatePasskeyRegistrationOptions',purpose:'register'},
  '/api/auth/passkey/verify-registration':{method:'POST',action:'verifyPasskeyRegistration',purpose:'register'},
  '/api/auth/passkey/generate-authenticate-options':{method:'GET',action:'generatePasskeyAuthenticationOptions',purpose:'authenticate'},
  '/api/auth/passkey/verify-authentication':{method:'POST',action:'verifyPasskeyAuthentication',purpose:'authenticate'},
};
export function passkeyConfiguration(origin:string|undefined,secret:string|undefined,androidOrigins:string[]=[]):PasskeyConfig|null{
  try{const url=new URL(origin||'');if(origin!==url.origin||url.username||url.password||secret===undefined||secret.length<32||secret.length>1024)return null;if(url.protocol!=='https:'&&!(url.protocol==='http:'&&url.hostname==='localhost'))return null;return {origin,secret,androidOrigins};}catch{return null;}
}
export const isPasskeyPath=(path:string)=>path==='/api/auth/passkeys'||path.startsWith('/api/auth/passkeys/')||path.startsWith('/api/auth/passkey/');
const safeKey=(value:any)=>({id:value.id,name:value.name||'Passkey',createdAt:new Date(value.createdAt).getTime()});

export async function passkeyRoute({path,method,headers,data={},user,store,configuration,hosted=false,provider='native',safeUser,limit}:any){
  if(!isPasskeyPath(path))return null;
  if(path==='/api/auth/passkeys/status'&&method==='GET')return {status:200,body:{enabled:!!configuration},cookies:[]};
  const route=methods[path],remove=/^\/api\/auth\/passkeys\/([0-9a-f-]{36})$/.exec(path),list=path==='/api/auth/passkeys'&&method==='GET';
  if(!list&&!route&&!(remove&&method==='DELETE'))throw fail(404,'This passkey action is unavailable.');
  if(route&&route.method!==method)throw fail(405,'Method not allowed.');
  const purpose=route?.purpose||'manage';
  if(purpose!=='authenticate'&&(!user||user.kind==='device'))throw fail(401,'Sign in to manage your passkeys.');
  if(purpose!=='authenticate'&&user.must_change_password)throw fail(403,'Change your temporary password before adding a passkey.');
  if(!configuration){if(list)return {status:200,body:{enabled:false,passkeys:[]},cookies:[]};throw fail(503,'Passkeys are unavailable on this server. Use your usual sign-in method.');}
  if(!list){
    if(headers.get('x-openbacky')!=='1'||headers.get('sec-fetch-site')==='cross-site'||headers.get('origin')&&headers.get('origin')!==configuration.origin)throw fail(403,'Origin is not allowed.');
    await limit();
  }
  const token=purpose==='authenticate'?undefined:browserToken(headers.get('cookie'));
  const auth=createAuthentication(store,{hosted,provider,passkeys:configuration,passkeyProof:{purpose,token,credentialID:typeof data.response?.id==='string'?data.response.id:undefined}});
  let action=route?.action||(list?'listPasskeys':'deletePasskey'),input:any={};
  if(remove)input.body={id:remove[1]};
  else if(method==='POST'){
    if(!data.response||typeof data.response!=='object'||typeof data.response.id!=='string'||data.response.id.length>2048)throw fail(400,'Passkey verification was not completed. Try again.');
    input.body={response:data.response};
    if(purpose==='register'){
      if(data.createSession)throw fail(400,'Finish adding the passkey from your signed-in account.');
      const name=typeof data.name==='string'?data.name.trim():'Passkey';if(!name||name.length>80||/[\u0000-\u001f\u007f]/.test(name))throw fail(400,'Use a passkey name of 1–80 characters.');input.body.name=name;
    }
  }
  try{
    const result=await auth.passkeyCall(action,headers.get('cookie')||'',input);
    if(list)return {status:200,body:{enabled:true,passkeys:result.response.map(safeKey)},cookies:[]};
    if(remove)return {status:200,body:{ok:true},cookies:[]};
    if(action==='verifyPasskeyAuthentication'){
      // The framework cookie/session response never crosses the application API.
      const actor=await auth.actor(result.response.session.token);if(!actor)throw fail(401,'Passkey sign-in was not completed. Try again.');
      return {status:200,body:{user:safeUser(actor)},cookies:[sessionCookie(result.response.session.token,configuration.origin.startsWith('https:')),...result.challengeCookies]};
    }
    return {status:200,body:action==='verifyPasskeyRegistration'?{passkey:safeKey(result.response)}:result.response,cookies:result.challengeCookies};
  }catch(error:any){
    if(error.body?.code==='SESSION_NOT_FRESH')throw fail(403,'Sign in again before adding a passkey.');
    if(error.status===403||error.status===401)throw error;
    throw fail(400,purpose==='authenticate'?'Passkey sign-in was not completed. Try again, or use your usual sign-in method.':'The passkey could not be saved. Try again, or sign in again.');
  }
}

const requests=new Map<string,{expires:number;count:number}>();
export function limitLocalPasskeys(ip:string){
  const stamp=Date.now();for(const[key,value]of requests)if(value.expires<=stamp)requests.delete(key);
  const row=requests.get(ip)||{expires:stamp+900000,count:0};row.count++;requests.set(ip,row);if(requests.size>10000)requests.delete(requests.keys().next().value!);
  if(row.count>60)throw fail(429,'Too many passkey attempts. Try again later or use your usual sign-in method.');
}
