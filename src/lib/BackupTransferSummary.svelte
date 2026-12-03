<script lang="ts">
  import {ArrowRight} from '@lucide/svelte';
  import {bytes} from './api';
  import type {SyncCounts,UploadProgress} from './native-sync-contract';
  import TransferProgress from './TransferProgress.svelte';
  import OverallUploadProgress from './OverallUploadProgress.svelte';
  export let progress:UploadProgress|undefined=undefined;
  $: shownCounts=progress?.counts??counts;
  export let counts:SyncCounts|undefined=undefined;
  export let queuedBytes:number|undefined=undefined;
  export let source='';
  export let destination='';
  export let routeLabel='';
  export let percent:number|null=null;
  export let showProgress=false;
  export let progressLabel='Current backup batch';
  export let detail='';
  export let completeLabel='Backed up';
</script>
<div class="shared-backup-summary">
  {#if source||destination}{#if routeLabel}<p class="transfer-route-label">{routeLabel}</p>{/if}<div class="transfer-destination"><span>{source}</span><ArrowRight size={15} aria-hidden="true"/><strong>{destination}</strong></div>{/if}
  <div class="transfer-counts" aria-label="Transfer status">
    <span><strong>{(shownCounts?.queued??0).toLocaleString()}</strong>Queued{#if shownCounts?.queued&&queuedBytes!==undefined}<small>{bytes(queuedBytes).replace(' ','\u00a0')}</small>{/if}</span>
    <span><strong>{(shownCounts?.active??0).toLocaleString()}</strong>Uploading</span>
    <span><strong>{(shownCounts?.complete??0).toLocaleString()}</strong>{completeLabel}</span>
  </div>
  {#if progress}<OverallUploadProgress {progress}/>{:else if showProgress}<TransferProgress {percent} label={progressLabel}/>{#if detail}<p class="transfer-detail">{detail}</p>{/if}{/if}
</div>
<style>
  .transfer-route-label{margin:14px 0 4px;color:var(--muted);font-size:.75rem;font-weight:600}
  .transfer-counts small{display:block;font-size:inherit}
</style>
