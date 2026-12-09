import {safeInboxSummary,type InboxPushSummary} from '../src/lib/notification-copy';
const encoder=new TextEncoder();
const TOKEN_URI=new Set(['https://oauth2.googleapis.com/token','https://www.googleapis.com/oauth2/v4/token']);
const FCM_SCOPE='https://www.googleapis.com/auth/firebase.messaging';
const b64=(bytes:Uint8Array)=>btoa(String.fromCharCode(...bytes)).replaceAll('+','-').replaceAll('/','_').replaceAll('=','');
const accessCache=new Map<string,{token:string;expires:number}>();
type FcmStage='oauth-sign'|'oauth-token'|'fcm-send';
type FcmCode='SIGNING_FAILED'|'NETWORK_ERROR'|'TIMEOUT'|'HTTP_ERROR'|'INVALID_RESPONSE';
const providerCodes=new Set(['invalid_grant','invalid_client','unauthorized_client','invalid_scope','access_denied','invalid_request','server_error','temporarily_unavailable','INVALID_ARGUMENT','UNAUTHENTICATED','PERMISSION_DENIED','NOT_FOUND','UNREGISTERED','SENDER_ID_MISMATCH','QUOTA_EXCEEDED','RESOURCE_EXHAUSTED','INTERNAL','UNAVAILABLE','THIRD_PARTY_AUTH_ERROR']);
export class FcmDeliveryError extends Error{
  constructor(readonly stage:FcmStage,readonly code:FcmCode,readonly status?:number,readonly providerCode?:string){super('Native push delivery failed');}
}
// Only fixed categories and numeric status cross the diagnostic boundary; never messages or causes.
export function safeFcmFailure(error:unknown){
  if(!(error instanceof FcmDeliveryError))return {stage:'fcm-send',code:'UNKNOWN_ERROR'};
  return {
    stage:['oauth-sign','oauth-token','fcm-send'].includes(error.stage)?error.stage:'fcm-send',
    code:['SIGNING_FAILED','NETWORK_ERROR','TIMEOUT','HTTP_ERROR','INVALID_RESPONSE'].includes(error.code)?error.code:'UNKNOWN_ERROR',
    ...(Number.isInteger(error.status)&&error.status!>=100&&error.status!<=599?{status:error.status}:{}),
    ...(typeof error.providerCode==='string'&&providerCodes.has(error.providerCode)?{providerCode:error.providerCode}:{})
  };
}
function providerCode(body:string){
  try{
    const error=JSON.parse(body)?.error;
    const candidates=typeof error==='string'?[error]:[...(Array.isArray(error?.details)?error.details.map((item:any)=>item?.errorCode):[]),error?.status];
    return candidates.find(value=>typeof value==='string'&&providerCodes.has(value));
  }catch{return undefined;}
}
async function fcmResponse(stage:'oauth-token'|'fcm-send',url:string,options:RequestInit,send:typeof fetch){
  try{const response=await send(url,options);return {response,text:await response.text()};}
  catch(error){throw new FcmDeliveryError(stage,error instanceof Error&&['AbortError','TimeoutError'].includes(error.name)?'TIMEOUT':'NETWORK_ERROR');}
}
// High priority wakes a dozing phone; every message shows a notification, as FCM requires.
export const NATIVE_FCM_PAYLOAD={data:{category:'inbox_changed',route:'/inbox'},android:{ttl:'300s',collapse_key:'openbacky-inbox',priority:'high'}};
export function fcmConfig(env:Record<string,any>){
  try{
    const raw=env.FCM_SERVICE_ACCOUNT;if(!raw||typeof raw!=='string')return null;
    const account=JSON.parse(raw);
    if(account?.type!=='service_account'||typeof account.project_id!=='string'||!/^[a-z0-9-]+$/i.test(account.project_id)||typeof account.client_email!=='string'||!account.client_email.includes('@')||typeof account.private_key!=='string'||!account.private_key.includes('BEGIN PRIVATE KEY'))return null;
    const tokenUri=String(account.token_uri||'https://oauth2.googleapis.com/token');
    if(!TOKEN_URI.has(tokenUri))return null;
    return{projectId:account.project_id,clientEmail:account.client_email,privateKey:account.private_key,tokenUri};
  }catch{return null;}
}
function pemBytes(pem:string){return Uint8Array.from(atob(pem.replace(/-----BEGIN [^-]+-----/,'').replace(/-----END [^-]+-----/,'').replace(/\s/g,'')),c=>c.charCodeAt(0));}
async function signJwt(email:string,pem:string,audience:string){
  const key=await crypto.subtle.importKey('pkcs8',pemBytes(pem),{name:'RSASSA-PKCS1-v1_5',hash:'SHA-256'},false,['sign']);
  const now=Math.floor(Date.now()/1000),header=b64(encoder.encode(JSON.stringify({alg:'RS256',typ:'JWT'}))),claims=b64(encoder.encode(JSON.stringify({iss:email,sub:email,aud:audience,scope:FCM_SCOPE,iat:now,exp:now+3600}))),unsigned=header+'.'+claims;
  const signature=new Uint8Array(await crypto.subtle.sign({name:'RSASSA-PKCS1-v1_5'},key,encoder.encode(unsigned)));
  return unsigned+'.'+b64(signature);
}
async function accessToken(config:NonNullable<ReturnType<typeof fcmConfig>>,send:typeof fetch){
  const cached=accessCache.get(config.clientEmail);if(cached&&cached.expires>Date.now()+60000)return cached.token;
  let assertion:string;
  try{assertion=await signJwt(config.clientEmail,config.privateKey,config.tokenUri);}
  catch{throw new FcmDeliveryError('oauth-sign','SIGNING_FAILED');}
  const {response,text}=await fcmResponse('oauth-token',config.tokenUri,{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:'grant_type='+encodeURIComponent('urn:ietf:params:oauth:grant-type:jwt-bearer')+'&assertion='+encodeURIComponent(assertion),redirect:'manual',signal:AbortSignal.timeout(5000)},send);
  if(!response.ok)throw new FcmDeliveryError('oauth-token','HTTP_ERROR',response.status,providerCode(text));
  let data:any;try{data=JSON.parse(text);}catch{throw new FcmDeliveryError('oauth-token','INVALID_RESPONSE',response.status);}
  if(typeof data?.access_token!=='string'||!data.access_token)throw new FcmDeliveryError('oauth-token','INVALID_RESPONSE',response.status);
  accessCache.set(config.clientEmail,{token:data.access_token,expires:Date.now()+Math.max(60,Number(data.expires_in)||3600)*1000});
  return data.access_token;
}
export function fcmUnregistered(status:number,body:string){
  if(status===404||status===410)return true;
  try{const error=JSON.parse(body)?.error;if(!error)return false;if(error.status==='NOT_FOUND'||error.status==='UNREGISTERED')return true;return Array.isArray(error.details)&&error.details.some((item:any)=>item?.errorCode==='UNREGISTERED');}catch{return false;}
}
export async function sendFcm(env:Record<string,any>,token:string,send:typeof fetch,summary?:InboxPushSummary){
  const config=fcmConfig(env);if(!config)return{ok:false,invalid:false,skipped:true as const};
  const bearer=await accessToken(config,send);
  const {response,text}=await fcmResponse('fcm-send','https://fcm.googleapis.com/v1/projects/'+encodeURIComponent(config.projectId)+'/messages:send',{method:'POST',headers:{Authorization:'Bearer '+bearer,'Content-Type':'application/json; charset=utf-8'},body:JSON.stringify({message:{token,...NATIVE_FCM_PAYLOAD,data:{...NATIVE_FCM_PAYLOAD.data,...(summary?safeInboxSummary(summary):null)}}}),redirect:'manual',signal:AbortSignal.timeout(5000)},send);
  if(response.ok)return{ok:true,invalid:false,skipped:false as const};
  const failure=new FcmDeliveryError('fcm-send','HTTP_ERROR',response.status,providerCode(text));
  if(fcmUnregistered(response.status,text))return{ok:false,invalid:true,skipped:false as const,failure};
  throw failure;
}
export function resetFcmAccessCache(){accessCache.clear();}
