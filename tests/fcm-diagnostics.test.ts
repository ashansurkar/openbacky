import {beforeEach,expect,test} from 'bun:test';
import {FcmDeliveryError,resetFcmAccessCache,safeFcmFailure,sendFcm} from '../server/fcm';

const pair=await crypto.subtle.generateKey({name:'RSASSA-PKCS1-v1_5',modulusLength:2048,publicExponent:new Uint8Array([1,0,1]),hash:'SHA-256'},true,['sign']);
const bytes=new Uint8Array(await crypto.subtle.exportKey('pkcs8',pair.privateKey));
const account={type:'service_account',project_id:'synthetic-test',client_email:'synthetic@example.test',private_key:'-----BEGIN PRIVATE KEY-----\n'+btoa(String.fromCharCode(...bytes))+'\n-----END PRIVATE KEY-----'};
const env={FCM_SERVICE_ACCOUNT:JSON.stringify(account)},privateValue='private-registration-token-and-response';
beforeEach(resetFcmAccessCache);

test.each([
  ['oauth rejection',400,JSON.stringify({error:'invalid_grant',error_description:privateValue}),{stage:'oauth-token',code:'HTTP_ERROR',status:400,providerCode:'invalid_grant'}],
  ['untrusted oauth code',401,JSON.stringify({error:privateValue}),{stage:'oauth-token',code:'HTTP_ERROR',status:401}],
  ['malformed oauth response',200,privateValue,{stage:'oauth-token',code:'INVALID_RESPONSE',status:200}],
  ['missing oauth token',200,JSON.stringify({message:privateValue}),{stage:'oauth-token',code:'INVALID_RESPONSE',status:200}],
] as const)('%s keeps only safe failure categories',async(_name,status,body,expected)=>{
  let failure:unknown;
  try{await sendFcm(env,privateValue,(async()=>new Response(body,{status})) as typeof fetch);}catch(error){failure=error;}
  expect(safeFcmFailure(failure)).toEqual(expected);
  expect(JSON.stringify(failure)).not.toContain(privateValue);
  expect(String(failure)).not.toContain(privateValue);
});

test('bad signing material is classified without exporting the key',async()=>{
  let failure:unknown;
  try{await sendFcm({FCM_SERVICE_ACCOUNT:JSON.stringify({...account,private_key:'-----BEGIN PRIVATE KEY-----'+privateValue})},privateValue);}catch(error){failure=error;}
  expect(safeFcmFailure(failure)).toEqual({stage:'oauth-sign',code:'SIGNING_FAILED'});
  expect(JSON.stringify(failure)).not.toContain(privateValue);
});

test.each(['oauth-token','fcm-send'] as const)('%s network and timeout failures never copy exception text',async(stage)=>{
  for(const name of ['Error','TimeoutError']){
    resetFcmAccessCache();let failure:unknown;
    try{await sendFcm(env,privateValue,(async(url)=>{
      if(stage==='fcm-send'&&String(url).includes('oauth2'))return new Response(JSON.stringify({access_token:privateValue,expires_in:3600}));
      const error=new Error(privateValue);error.name=name;throw error;
    }) as typeof fetch);}catch(error){failure=error;}
    expect(safeFcmFailure(failure)).toEqual({stage,code:name==='TimeoutError'?'TIMEOUT':'NETWORK_ERROR'});
    expect(JSON.stringify(failure)).not.toContain(privateValue);
  }
});

test('diagnostic projection rejects arbitrary exception properties',()=>{
  expect(safeFcmFailure({stage:privateValue,code:privateValue,status:403,message:privateValue})).toEqual({stage:'fcm-send',code:'UNKNOWN_ERROR'});
  const failure=new FcmDeliveryError('fcm-send','HTTP_ERROR',403,privateValue);
  expect(safeFcmFailure(failure)).toEqual({stage:'fcm-send',code:'HTTP_ERROR',status:403});
});
