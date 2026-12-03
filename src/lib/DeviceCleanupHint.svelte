<script lang="ts">
  import {onMount} from 'svelte';
  import {Recycle} from '@lucide/svelte';
  import {bytes} from './api';
  import {NativeSync,listenNativeSyncStatus} from './native-sync';
  import {cleanupState,startCleanup,stopCleanup,scanCleanup} from './device-cleanup';
  export let userId:string;
  export let onReview:()=>void;
  export let reviewing=false;
  /** False keeps only the scan running (the Backup page reads its state); the You page shows the entry itself. */
  export let show=true;
  $: size=$cleanupState.items.reduce((sum,item)=>sum+item.size,0);
  onMount(()=>{
    let initialized=false,hasBackground=false,background=false,lastMatch=0,disposed=false;
    void NativeSync.getCapabilities().then(cap=>{hasBackground=cap.backgroundMatching===true;background=hasBackground;initialized=true;if(!disposed)void startCleanup(userId,background&&!reviewing);}).catch(()=>{initialized=true;if(!disposed)void startCleanup(userId);});
    let session:string|null=null,complete=-1;
    const stopStatus=listenNativeSyncStatus(status=>{
      const changed=complete>=0&&(status.deviceSessionId!==session||status.counts.complete>complete);
      session=status.deviceSessionId;complete=status.counts.complete;
      if(!initialized)return;
      const previous=background;background=hasBackground&&status.matching?.state!=='unsupported';
      const ready=status.matching?.state==='complete'&&(status.matching.completedAt||0)!==lastMatch;
      if(ready)lastMatch=status.matching?.completedAt||0;
      if(!reviewing&&!$cleanupState.loading&&((changed&&!background)||ready||previous!==background))void scanCleanup(background);
    });
    const refresh=()=>{if(!reviewing&&document.visibilityState==='visible'&&!$cleanupState.loading&&Date.now()-last>300000){last=Date.now();void scanCleanup(background);}};
    let last=Date.now();const timer=setInterval(refresh,60000);document.addEventListener('visibilitychange',refresh);
    const changed=()=>{last=Date.now();void scanCleanup(background&&!reviewing);};window.addEventListener('openbacky:cleanup-changed',changed);
    return()=>{disposed=true;stopStatus();clearInterval(timer);document.removeEventListener('visibilitychange',refresh);window.removeEventListener('openbacky:cleanup-changed',changed);stopCleanup();};
  });
</script>
{#if show&&!reviewing&&!$cleanupState.loading&&!$cleanupState.error&&size>0}
  <button class="cleanup-hint" aria-label={'Review '+bytes(size)+' eligible for phone cleanup'} onclick={onReview}><Recycle size={17}/><span>Cleanup · {bytes(size)}</span></button>
{/if}
<style>
  .cleanup-hint{display:inline-flex;align-items:center;justify-content:center;gap:7px;min-height:44px;max-width:100%;padding:8px 14px;border:0;border-radius:var(--radius-pill);background:var(--tint);color:var(--accent);font:inherit;font-size:.875rem;font-weight:600;white-space:nowrap;cursor:pointer}.cleanup-hint:hover{background:var(--surface)}.cleanup-hint:focus-visible{outline:2px solid var(--accent);outline-offset:3px}
</style>
