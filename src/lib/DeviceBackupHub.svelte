<script module lang="ts">
  export type PhoneTask='gallery'|'album';
</script>
<script lang="ts">
  import {tick} from 'svelte';
  import {RefreshCw,Smartphone} from '@lucide/svelte';
  import type {DeviceFilter} from './DeviceLibrary.svelte';
  import DeviceBackupSettings from './DeviceBackupSettings.svelte';
  import DeviceLibrary from './DeviceLibrary.svelte';
  import {isNativeSyncAvailable} from './native-sync';
  export let userId:string;
  export let userName='';
  export let managedName='openBacky storage';
  export let tab:'backup'|'phone';
  export let task:PhoneTask|null;
  export let onTab:(tab:'backup'|'phone')=>void;
  export let folder='';
  export let onTask:(task:PhoneTask,folder?:string)=>void;
  export let onTaskBack:()=>void;
  export let onCleanup:()=>void=()=>{};
  const native=isNativeSyncAvailable();
  let browseTrigger:HTMLButtonElement|null=null,previousTask:PhoneTask|null=null,galleryFilter:DeviceFilter='all';
  // The landing stays mounted under a gallery or picker it opened, so a running folder check and focus survive.
  $: showUpload=native&&tab==='phone'&&!task;
  $: keepUpload=showUpload||!!task&&!!browseTrigger;
  $: if(task!==previousTask){
    const previous=previousTask;previousTask=task;
    if(tab==='phone')void focusView(task,previous);
  }
  async function focusView(next:PhoneTask|null,previous:PhoneTask|null){
    await tick();
    if(!next&&browseTrigger?.isConnected){browseTrigger.focus({preventScroll:true});return;}
    if(next||previous)document.getElementById('device-backup-content')?.focus();
  }
  function keyTab(event:KeyboardEvent){
    if(!['ArrowLeft','ArrowRight','Home','End'].includes(event.key))return;
    event.preventDefault();
    const next=event.key==='Home'?'backup':event.key==='End'?'phone':tab==='backup'?'phone':'backup';
    onTab(next);document.getElementById('device-tab-'+next)?.focus();
  }
  function browseFolder(id:string,trigger:HTMLButtonElement,filter:DeviceFilter='all'){browseTrigger=trigger;galleryFilter=filter;onTask('gallery',id);}
  function pickAlbum(trigger:HTMLButtonElement){browseTrigger=trigger;onTask('album');}
</script>
{#if native}<div class="library-tabs backup-tabs" role="tablist" aria-label="Device backup views"><button id="device-tab-backup" role="tab" aria-selected={tab==='backup'} aria-controls="device-backup-content" tabindex={tab==='backup'?0:-1} class:active={tab==='backup'} onclick={()=>onTab('backup')} onkeydown={keyTab}><RefreshCw size={18} aria-hidden="true"/>Auto Backup</button><button id="device-tab-phone" role="tab" aria-selected={tab==='phone'} aria-controls="device-backup-content" tabindex={tab==='phone'?0:-1} class:active={tab==='phone'} onclick={()=>onTab('phone')} onkeydown={keyTab}><Smartphone size={18} aria-hidden="true"/>On this phone</button></div>{/if}
{#snippet content()}
  {#if native&&tab==='phone'&&keepUpload}
    <div hidden={!showUpload}><DeviceBackupSettings showPageHeading={false} section="phone" {managedName} {userId} {userName} onBack={onTaskBack} onBrowse={browseFolder} onAlbum={pickAlbum}/></div>
  {/if}
  {#if native&&tab==='phone'&&task==='gallery'}
    <DeviceLibrary {userId} {userName} folderFilter={folder} initialFilter={galleryFilter}/>
  {:else if !native||tab==='backup'||task==='album'}
    {#key task}<DeviceBackupSettings showPageHeading={false} section={tab} albumImport={task==='album'} {managedName} {userId} {userName} onBack={onTaskBack} onCleanup={native&&tab==='backup'?onCleanup:null}/>{/key}
  {/if}
{/snippet}
{#if native}<div id="device-backup-content" role="tabpanel" aria-labelledby={'device-tab-'+tab} tabindex="0">{@render content()}</div>{:else}{@render content()}{/if}
<style>
.backup-tabs{max-width:640px;margin-bottom:16px}
#device-backup-content{min-width:0}#device-backup-content:focus-visible{outline:2px solid var(--accent);outline-offset:4px}
</style>
