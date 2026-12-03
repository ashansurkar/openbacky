import {createAuthClient} from 'better-auth/client';
import {passkeyClient} from '@better-auth/passkey/client';
import {serverChoiceStatus} from './server-choice';

export const passkeysSupported=()=>typeof window!=='undefined'&&window.isSecureContext&&typeof PublicKeyCredential!=='undefined';
/**
 * The Android app only offers passkeys on hosted openBacky. A self-hosted page must never use the app's
 * credential access, which could otherwise reach passkeys for app.openbacky.com.
 */
export async function passkeysAvailable(){
  if(!passkeysSupported())return false;
  return !(await serverChoiceStatus())?.custom;
}
export async function platformPasskeysAvailable(){
  try{return await passkeysAvailable()&&await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable();}catch{return false;}
}
const client=()=>createAuthClient({baseURL:location.origin,basePath:'/api/auth',plugins:[passkeyClient()],fetchOptions:{credentials:'include',headers:{'X-Openbacky':'1'}}});
function check(result:{error?:{code?:string;message?:string;status?:number}|null}){
  if(!result.error)return;
  if(result.error.code==='AUTH_CANCELLED'||result.error.code?.includes('CEREMONY_ABORTED')||result.error.code?.includes('PASSTHROUGH_SEE_CAUSE'))throw Error('Passkey confirmation was cancelled or unavailable. Try again, or use your usual sign-in method.');
  throw Error(result.error.status===403?'Sign in again before adding a passkey.':result.error.message||'The passkey could not be confirmed. Try again, or use your usual sign-in method.');
}
export async function addPasskey(name='Passkey'){check(await client().passkey.addPasskey({name}));}
export async function signInWithPasskey(){check(await client().signIn.passkey());}
