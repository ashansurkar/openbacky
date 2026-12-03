<script lang="ts">
  import {RefreshCw,X} from '@lucide/svelte';
  import {bytes} from './api';
  import {nativeErrorMessage} from './native-sync';
  import {nativeJobLabel,transferPercent} from './transfer-state';
  import type {UploadJobSummary} from './native-sync-contract';
  import TransferItem from './TransferItem.svelte';
  export let job:UploadJobSummary;
  export let index=0;
  export let paused=false;
  export let busy=false;
  export let retryPermanent=false;
  export let onRetry:(id:string)=>void;
  export let onCancel:(id:string)=>void;
  $: kind=job.mime?.startsWith('video/')?'Video':job.mime?.startsWith('image/')?'Photo':'File';
  $: picked=job.source==='picked';
  $: name=job.name?.trim()||null;
  $: title=name??(kind+' '+(picked?'upload':'backup'));
  $: actionName=name??(picked?'phone upload':'backup '+kind+' '+(index+1));
  $: failed=job.state==='FAILED_RETRYABLE'||job.state==='FAILED_PERMANENT';
</script>
<TransferItem title={title+(picked?'':' · '+bytes(job.size))} name={title+(picked?'':' · '+bytes(job.size))} mime={job.mime} message={nativeErrorMessage(job.errorCode,nativeJobLabel(job,paused))} {failed} percent={transferPercent(job.confirmedOffset,job.size)} progressLabel={name?'Upload '+name:picked?'Phone upload':'Backup '+kind+' '+(index+1)}>
  {#snippet actions()}{#if job.state==='FAILED_RETRYABLE'||(retryPermanent&&job.state==='FAILED_PERMANENT')}<button class="icon-button" disabled={busy} aria-label={'Retry '+actionName} onclick={()=>onRetry(job.id)}><RefreshCw size={16}/></button>{/if}<button class="icon-button" disabled={busy} aria-label={'Cancel '+actionName} onclick={()=>onCancel(job.id)}><X size={16}/></button>{/snippet}
</TransferItem>
