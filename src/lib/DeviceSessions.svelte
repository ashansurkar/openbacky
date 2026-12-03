<script lang="ts">
  import {onMount} from 'svelte';
  import AppDialog from './AppDialog.svelte';
  import ContentSkeleton from './ContentSkeleton.svelte';
  import {RefreshCw,Smartphone,Trash2} from '@lucide/svelte';
  import {api,date} from './api';
  import {isNativeSyncAvailable,nativeCaughtMessage,NativeSync,signOutNativeDevice} from './native-sync';
  import type {DeviceSessionListResponse,DeviceSessionSummary} from './native-sync-contract';
  import './you-sections.css';
  const native=isNativeSyncAvailable();
  let revokeTrigger:HTMLButtonElement,refreshTrigger:HTMLButtonElement;
  function restoreDeviceFocus(event:Event){event.preventDefault();(revokeTrigger?.isConnected?revokeTrigger:refreshTrigger)?.focus();}
  let sessions:DeviceSessionSummary[]=[],currentId:string|null=null,busy='',error='',loading=true,target:DeviceSessionSummary|null=null;
  async function load(){
    loading=true;error='';
    try{
      const listed=await api('/device-sessions') as DeviceSessionListResponse;
      sessions=listed.deviceSessions;
      if(native){
        const status=await NativeSync.getStatus();
        currentId=status.deviceSessionId;
      }
    }catch(reason){error=nativeCaughtMessage(reason);}finally{loading=false;}
  }
  async function revoke(session:DeviceSessionSummary){
    busy=session.id;error='';
    try{
      await api('/device-sessions/'+session.id,'DELETE');
      if(session.id===currentId||session.current)await signOutNativeDevice({forget:true});
      await load();target=null;
    }catch(reason){error=nativeCaughtMessage(reason);}
    finally{busy='';}
  }
  onMount(()=>{void load();});
</script>
<section class="device-sessions you-card you-reveal">
  <div class="you-card-head"><span class="you-icon" aria-hidden="true"><Smartphone size={20}/></span><div><h2>Devices</h2></div><button bind:this={refreshTrigger} class="secondary small" disabled={!!busy||loading} onclick={()=>load()}><RefreshCw size={16}/>Refresh</button></div>
  <div class="session-intro">
    <p>Connected Android apps can back up photos in the background. Connect this phone from Device backup. Revoke a device to stop it starting new uploads. To stop backup immediately, pause it on the phone. Your backed-up files and phone photos stay in place.</p>
    {#if !native}<p class="you-help">Connect an Android app from the installed openBacky application.</p>{/if}
  </div>
  {#if error&&!target}<div class="error you-error" role="alert">{error}</div>{/if}
  {#if loading&&!sessions.length}<ContentSkeleton mode="rows" label="Loading devices…"/>{:else if !sessions.length&&!error}<div class="empty compact you-empty"><span class="you-backy" aria-hidden="true"><img class="backy-mark" src="/icons/brand/whale-128.png" alt="" width="48" height="48"/></span><p>No Android devices are connected.</p></div>
  {:else}<div class="session-list you-list">{#each sessions as session (session.id)}
    <article class="session-row you-item">
      <span class="you-icon" aria-hidden="true"><Smartphone size={20}/></span>
      <div class="share-info you-item-text">
        <strong>{session.label||'Android device'}{#if session.current||session.id===currentId}{' · '}This device{/if}</strong>
        <small>{session.platform}{session.appVersion?' · '+session.appVersion:''} · Connected {date(session.created)}{#if session.lastUsed}{' · '}Last used {date(session.lastUsed)}{/if}</small>
      </div>
      <button class="secondary small you-danger-action" disabled={!!busy} onclick={event=>{revokeTrigger=event.currentTarget;error='';target=session;}}><Trash2 size={15}/>Revoke</button>
    </article>
  {/each}</div>{/if}
</section>
<AppDialog open={!!target} role="alertdialog" onCloseAutoFocus={restoreDeviceFocus} labelledBy="revoke-device-title" className="revoke-device-dialog" dismissable={!busy} onOpenChange={open=>{if(!open&&!busy)target=null;}}><h2 id="revoke-device-title">Revoke {target?.label||'Android device'}?</h2><p>This device will no longer be allowed to start uploads. To use backup again, reconnect it from Device backup. Files already backed up and photos on the phone stay in place.</p>{#if target?.current||target?.id===currentId}<p>This is the device you are using now.</p>{/if}{#if error}<p class="error" role="alert">{error}</p>{/if}<div class="modal-actions"><button class="secondary" disabled={!!busy} onclick={()=>target=null}>Cancel</button><button class="primary danger" disabled={!!busy} onclick={()=>target&&revoke(target)}>{busy?'Revoking…':'Revoke device'}</button></div></AppDialog>
<style>
  :global(.modal.sheet-portal.revoke-device-dialog){position:fixed;z-index:var(--layer-dialog);top:50%;left:50%;right:auto;bottom:auto;translate:-50% -50%;width:min(480px,calc(100vw - 32px));max-height:calc(100dvh - 32px);border-radius:var(--radius-dialog)}@media(max-width:720px){:global(.modal.sheet-portal.revoke-device-dialog){top:auto;left:0;right:0;bottom:0;translate:none;width:100%;max-width:none;max-height:calc(100dvh - var(--safe-top,0px));padding-bottom:calc(24px + var(--safe-bottom,0px));border-radius:var(--radius-sheet) var(--radius-sheet) 0 0}}
  .device-sessions{display:grid;gap:16px;max-width:640px}
  .session-intro p{margin:0;font-size:.9375rem}.session-intro p+p{margin-top:8px}
  .empty.compact{min-height:0}
  @media(max-width:520px){.session-row{flex-wrap:wrap}.session-row .share-info{flex-basis:calc(100% - 54px)}.session-row>button{margin-left:54px}}
</style>
