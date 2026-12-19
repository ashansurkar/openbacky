<script lang="ts">
  // Self-hosted only: the server's SETUP_TOKEN proves the person may reset an administrator password.
  import { ArrowUpRight } from '@lucide/svelte';
  import { api } from './api';
  import WhaleLoader from './WhaleLoader.svelte';
  export let disabled=false;
  export let onReset:()=>void|Promise<void>;
  export let onCancel:()=>void;
  let setupToken='',email='',password='',repeat='',error='',busy=false;
  async function submit(event:SubmitEvent){
    event.preventDefault();error='';
    if(password!==repeat){error='The new passwords do not match.';return;}
    busy=true;
    try{await api('/auth/admin-reset','POST',{setupToken,email,password});setupToken='';password='';repeat='';await onReset();}
    catch(e){error=(e as Error).message;}
    finally{busy=false;}
  }
</script>
<form aria-busy={busy} onsubmit={submit}>
  <label>Setup key<input type="password" bind:value={setupToken} required autocomplete="off" spellcheck={false} placeholder="Your SETUP_TOKEN value"/></label>
  <p class="field-help">The SETUP_TOKEN value in your server’s settings. Each key works once; to reset again later, set a new one and restart openBacky.</p>
  <label>Administrator email<input type="email" bind:value={email} required autocomplete="username" autocapitalize="none" spellcheck={false} placeholder="you@example.com"/></label>
  <label>New password<input type="password" bind:value={password} required minlength={12} maxlength={1024} autocomplete="new-password" placeholder="At least 12 characters"/></label>
  <label>Repeat new password<input type="password" bind:value={repeat} required minlength={12} maxlength={1024} autocomplete="new-password"/></label>
  {#if error}<div class="error" role="alert">{error}</div>{/if}
  <button class="primary wide" disabled={busy||disabled}>{#if busy}<WhaleLoader fullscreen={false} size={20}/>{/if}{busy?'Resetting…':'Reset password'}<ArrowUpRight size={18}/></button>
  <button type="button" class="secondary wide" disabled={busy} onclick={onCancel}>Back to sign in</button>
</form>
<p class="auth-help">Members can ask an administrator to reset their password in Users.</p>
