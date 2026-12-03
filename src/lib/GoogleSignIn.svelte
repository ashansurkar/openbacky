<script lang="ts">
 import {onMount} from 'svelte';
 import {Capacitor} from '@capacitor/core';
 import {api} from './api';
 import {googleSignIn as bridge} from './google-sign-in';
 export let disabled=false,busy=false;
 export let onSignedIn:()=>Promise<void>;
 const native=Capacitor.isNativePlatform();
 let clientId='',error='',holder:HTMLDivElement,active=true;
 let nonce='',refreshing=false;
 let timer:ReturnType<typeof setInterval>|undefined;
 function stopRefresh(){if(timer){clearInterval(timer);timer=undefined;}}
 async function finish(credential:string){if(!active||busy||disabled)return;busy=true;error='';try{await api('/auth/google/verify','POST',{credential,nonce});await onSignedIn();}catch(e){error=(e as Error).message;if(!native)await prepare().catch(()=>{error='Google sign-in expired. Reload or use an email code.';});}finally{busy=false;}}
 async function prepare(){
  if(!active)return;
  refreshing=true;try{
  const challenge=await api('/auth/google/challenge','POST',{});if(!active)return;nonce=challenge.nonce;
  const google=(window as any).google;
  google.accounts.id.initialize({client_id:clientId,nonce,auto_select:false,callback:(result:{credential:string})=>{stopRefresh();void finish(result.credential);}});
  holder.replaceChildren();google.accounts.id.renderButton(holder,{theme:'outline',size:'large',text:'continue_with',shape:'rectangular',click_listener:stopRefresh,width:Math.min(376,holder.clientWidth||300)});
  }finally{refreshing=false;}
 }
 async function signIn(){if(busy||disabled)return;error='';busy=true;try{nonce=(await api('/auth/google/challenge','POST',{})).nonce;const result=await bridge.signIn({clientId,nonce});busy=false;await finish(result.credential);}catch(e){if((e as any).code!=='CANCELLED')error='Google sign-in could not finish. Try again or use an email code.';}finally{busy=false;}}
 onMount(()=>{
  active=true;
  void (async()=>{
   if(native&&!Capacitor.isPluginAvailable('GoogleSignIn'))return;
   const result=await api('/auth/google/status');if(!active||!result.clientId)return;clientId=result.clientId;
   if(native)return;
   if(!(window as any).google?.accounts?.id)await new Promise<void>((resolve,reject)=>{const script=document.createElement('script');script.src='https://accounts.google.com/gsi/client';script.async=true;script.onload=()=>resolve();script.onerror=()=>{script.remove();reject(Error('Google sign-in could not load. Use an email code or reload to try again.'));};document.head.append(script);});
   if(!active)return;await prepare();if(!active)return;timer=setInterval(()=>{if(!busy)void prepare().catch(()=>{error='Google sign-in expired. Reload or use an email code.';});},240000);
  })().catch(e=>{error=(e as Error).message;});
  return()=>{active=false;stopRefresh();};
 });
</script>
<div class="google-sign-in" class:available={!!clientId}>
 {#if clientId&&native}<button class="google-native wide" disabled={disabled||busy} onclick={signIn}><svg width="20" height="20" viewBox="0 0 48 48" aria-hidden="true"><path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5Z"/><path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65Z"/><path fill="#FBBC05" d="M10.53 28.59A14.4 14.4 0 0 1 9.75 24c0-1.59.27-3.13.78-4.59l-7.98-6.19A23.87 23.87 0 0 0 0 24c0 3.87.93 7.53 2.56 10.78l7.97-6.19Z"/><path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.91-5.8l-7.73-6c-2.15 1.45-4.92 2.3-8.18 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48Z"/></svg>{busy?'Connecting to Google…':'Continue with Google'}</button>{/if}
 <div bind:this={holder} class:blocked={busy||disabled||refreshing} inert={busy||disabled||refreshing} aria-busy={busy}></div>
 {#if error}<p class="error" role="alert">{error}</p>{/if}
</div>
<style>.available{margin-top:20px}.blocked{pointer-events:none;opacity:.6}.error{margin:12px 0;line-height:1.5}button{min-height:48px}.google-native{display:flex;align-items:center;justify-content:center;gap:12px;border:1px solid #747775;border-radius:4px;background:#fff;color:#1f1f1f;font:500 14px Arial,sans-serif;letter-spacing:.25px}.google-native:hover{background:#f2f2f2}.google-native:focus-visible{outline:2px solid #1f1f1f;outline-offset:3px}</style>
