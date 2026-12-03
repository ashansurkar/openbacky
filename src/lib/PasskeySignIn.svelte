<script lang="ts">
  import {onMount} from 'svelte';
  import {KeyRound} from '@lucide/svelte';
  import {api} from './api';
  import {passkeysAvailable,signInWithPasskey} from './passkeys';
  export let disabled=false;
  export let onSignedIn:()=>Promise<void>;
  export let busy=false;
  let available=false,error='';
  onMount(()=>{let active=true;void passkeysAvailable().then(usable=>usable?api('/auth/passkeys/status'):null).then(value=>{if(active&&value)available=value.enabled;}).catch(()=>{});return()=>{active=false;};});
  async function signIn(){busy=true;error='';try{await signInWithPasskey();await onSignedIn();}catch(reason){error=(reason as Error).message;}finally{busy=false;}}
</script>
{#if available}
  <div class="passkey-sign-in">
    <button class="secondary wide" disabled={disabled||busy} onclick={signIn}><KeyRound size={18} aria-hidden="true"/>{busy?'Confirm on your device…':'Sign in with a passkey'}</button>
    {#if error}<p class="error" role="alert">{error}</p>{/if}
  </div>
{/if}
<style>.passkey-sign-in{margin-top:20px;padding-top:20px;border-top:1px solid var(--line)}button{min-height:48px}.error{margin:12px 0 0;line-height:1.5}</style>
