<script lang="ts">
  import {onMount} from 'svelte';
  import {KeyRound} from '@lucide/svelte';
  import {api} from './api';
  import {addPasskey,platformPasskeysAvailable} from './passkeys';
  import './you-sections.css';
  export let userId:string;
  let visible=false,busy=false,error='';
  const preference=()=>`openbacky:passkey-dismissed:${userId}`;
  function dismiss(){try{localStorage.setItem(preference(),'1');}catch{/* The browser may disallow preferences. */}visible=false;}
  onMount(()=>{let active=true;void(async()=>{try{if(localStorage.getItem(preference())==='1')return;}catch{/* Preferences are optional. */}try{if(!await platformPasskeysAvailable())return;const value=await api('/auth/passkeys');if(active)visible=value.enabled&&value.passkeys.length===0;}catch{/* Ordinary sign-in already succeeded. */}})();return()=>{active=false;};});
  async function enable(){busy=true;error='';try{await addPasskey();visible=false;}catch(reason){error=(reason as Error).message;}finally{busy=false;}}
</script>
{#if visible}
  <section class="passkey-prompt you-card you-reveal" aria-label="Set up passkey sign-in" aria-busy={busy}>
    <span class="you-icon" aria-hidden="true"><KeyRound size={20}/></span>
    <div class="prompt-copy"><h2>Make your next sign-in easier</h2><p>Add a passkey to sign in with fingerprint, face or device unlock. You can keep using your usual sign-in method.</p></div>
    <div class="you-actions"><button class="primary" disabled={busy} onclick={enable}>{busy?'Confirm on your device…':'Add a passkey'}</button><button class="secondary" disabled={busy} onclick={dismiss}>Not now</button></div>
    {#if error}<p class="error you-error" role="alert">{error}</p>{/if}
  </section>
{/if}
<style>
  .passkey-prompt{display:flex;flex-wrap:wrap;align-items:center;gap:14px 16px;margin-bottom:20px}.prompt-copy{flex:1 1 280px;min-width:0}h2{margin:0;font-size:1.125rem;font-weight:650}.prompt-copy p{margin:4px 0 0}.error{flex-basis:100%}button{min-height:48px}
  @media(max-width:480px){.passkey-prompt .you-actions{flex:1 1 100%}.passkey-prompt .you-actions button{flex:1}}
</style>
