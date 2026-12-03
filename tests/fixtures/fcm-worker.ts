import {resetFcmAccessCache,safeFcmFailure,sendFcm} from '../../server/fcm';

// Real Workers Request validation, synthetic keys and responses; no network or provider credentials.
export default {async fetch(request:Request){
  resetFcmAccessCache();
  const pair=await crypto.subtle.generateKey({name:'RSASSA-PKCS1-v1_5',modulusLength:2048,publicExponent:new Uint8Array([1,0,1]),hash:'SHA-256'},true,['sign']);
  const bytes=new Uint8Array(await crypto.subtle.exportKey('pkcs8',pair.privateKey));
  const account={type:'service_account',project_id:'synthetic-test',client_email:'synthetic@example.test',private_key:'-----BEGIN PRIVATE KEY-----\n'+btoa(String.fromCharCode(...bytes))+'\n-----END PRIVATE KEY-----'};
  const modes:string[]=[],path=new URL(request.url).pathname;
  const send=(async(url,options)=>{
    const outgoing=new Request(url,options); // Rejects redirect:error in the actual Workers runtime.
    modes.push(outgoing.redirect);
    const oauth=String(url).includes('oauth2.googleapis.com');
    if((oauth&&path==='/oauth-redirect')||(!oauth&&path==='/fcm-redirect'))
      return new Response('untrusted response ignored',{status:302,headers:{Location:'https://untrusted.example.test'}});
    return Response.json(oauth?{access_token:'synthetic-access-token',expires_in:3600}:{});
  }) as typeof fetch;
  try{const result=await sendFcm({FCM_SERVICE_ACCOUNT:JSON.stringify(account)},'synthetic-registration-token',send);return Response.json({ok:result.ok,modes});}
  catch(error){return Response.json({ok:false,failure:safeFcmFailure(error),modes});}
}};
