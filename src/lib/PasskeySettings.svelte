<script lang="ts">
  import {onMount,tick} from 'svelte';
  import {KeyRound} from '@lucide/svelte';
  import {api,date} from './api';
  import {addPasskey,passkeysAvailable,passkeysSupported} from './passkeys';
  import './you-sections.css';
  type Passkey={id:string;name:string;createdAt:number};
  let keys:Passkey[]=[],enabled=false,loading=true,busy=false,error='',message='',name='',removing='',addButton:HTMLButtonElement,confirmButton:HTMLButtonElement,heading:HTMLHeadingElement;
  let supported=passkeysSupported(),appOnly=false;
  async function load(){loading=true;try{const value=await api('/auth/passkeys');enabled=value.enabled;keys=value.passkeys;}catch(reason){error=(reason as Error).message;}finally{loading=false;}}
  onMount(()=>{void load();void passkeysAvailable().then(value=>{appOnly=supported&&!value;supported=value;});});
  async function add(event:SubmitEvent){event.preventDefault();busy=true;error='';message='';try{await addPasskey(name.trim()||'Passkey');name='';message='Passkey added. You can use it the next time you sign in.';await load();}catch(reason){error=(reason as Error).message;}finally{busy=false;}}
  async function requestRemove(id:string){removing=id;error='';message='';await tick();confirmButton?.focus();}
  async function cancelRemove(){const id=removing;removing='';await tick();document.getElementById('passkey-remove-'+id)?.focus();}
  async function remove(id:string){busy=true;error='';message='';let removed=false;try{await api('/auth/passkeys/'+id,'DELETE');removing='';message='Passkey removed. Your usual sign-in method is still available.';await load();removed=true;}catch(reason){error=(reason as Error).message;}finally{busy=false;}if(removed){await tick();(addButton?.isConnected?addButton:heading)?.focus();}}
</script>
<section class="passkey-settings you-reveal" aria-label="Passkeys" aria-busy={busy||loading}>
  <div class="you-card-head"><span class="you-icon" aria-hidden="true"><KeyRound size={20}/></span><div><h2 bind:this={heading} tabindex="-1">Passkeys</h2></div></div>
  <p>Sign in with fingerprint, face or device unlock. Passkeys are optional; your usual sign-in method stays available.</p>
  {#if loading}<p role="status">Checking your passkeys…</p>
  {:else if !enabled}<p class="you-note quiet">Passkeys are unavailable on this server.</p>
  {:else}
    {#if keys.length}<ul class="you-list">{#each keys as key (key.id)}<li><div class="you-item"><span class="you-icon" aria-hidden="true"><KeyRound size={18}/></span><div class="key-detail you-item-text"><strong>{key.name}</strong><small>Added {date(key.createdAt)}</small></div>{#if removing!==key.id}<button id={'passkey-remove-'+key.id} class="secondary you-danger-action" disabled={busy} aria-label={'Remove '+key.name} onclick={()=>requestRemove(key.id)}>Remove</button>{/if}</div>{#if removing===key.id}<div class="removal you-danger"><p>Remove this passkey? You’ll need another sign-in method to return.</p><div class="you-actions"><button bind:this={confirmButton} class="primary danger" disabled={busy} onclick={()=>remove(key.id)}>Confirm removal</button><button class="secondary" disabled={busy} onclick={cancelRemove}>Keep passkey</button></div></div>{/if}</li>{/each}</ul>{:else}<p>No passkeys yet. Add one on a device you trust.</p>{/if}
    {#if appOnly}<p class="you-note warn">In the openBacky app, passkeys work with the hosted service only. Add a passkey for this server in a browser instead.</p>{:else if !supported}<p class="you-note warn">This browser cannot add passkeys. Use a current browser on a device with a screen lock.</p>
    {:else if keys.length>=10}<p class="you-note">You have 10 passkeys. Remove one before adding another.</p>
    {:else}<form onsubmit={add}><label class="you-field">Passkey name <span class="optional">(optional)</span><input bind:value={name} maxlength={80} placeholder="For example, Personal phone" autocomplete="off" disabled={busy}/></label><button bind:this={addButton} class="primary" disabled={busy}>{busy?'Confirm on your device…':'Add a passkey'}</button></form>{/if}
  {/if}
  {#if message}<p class="you-note" role="status">{message}</p>{/if}
  {#if error}<p class="error you-error" role="alert">{error}</p>{#if !enabled}<button class="secondary" disabled={loading} onclick={()=>{error='';void load();}}>Try again</button>{/if}{/if}
</section>
<style>
  .passkey-settings{display:grid;gap:14px;min-width:0}.passkey-settings h2{margin:0;font-size:1.125rem;font-weight:650}.passkey-settings>p{margin:0}.passkey-settings h2:focus-visible{outline:3px solid var(--accent);outline-offset:4px}.you-list li{display:grid;gap:8px}.removal{margin:0 4px 6px}.removal p{margin:0 0 12px}form{display:flex;flex-wrap:wrap;gap:12px;align-items:end}form label{flex:1 1 260px}.optional{color:var(--muted);font-weight:400}button{min-height:48px}
  @media(max-width:480px){form>button{width:100%}}
</style>
