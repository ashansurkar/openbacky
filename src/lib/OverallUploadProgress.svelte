<script lang="ts">
  import type {UploadProgress} from './native-sync-contract';
  import {bytes} from './api';
  import {transferPercent} from './transfer-state';
  import TransferProgress from './TransferProgress.svelte';
  export let progress:UploadProgress;
  $: remaining=Math.max(0,progress.totalFiles-progress.counts.complete);
  $: percent=transferPercent(progress.confirmedBytes,progress.totalBytes,progress.totalFiles>0&&remaining===0);
</script>
{#if progress.totalFiles>0}
  <div class="overall-upload-progress">
    <div class="progress-heading"><strong>Overall upload progress</strong><span>{percent===null?'Preparing…':percent+'%'}</span></div>
    <TransferProgress {percent} label="Overall upload progress"/>
    <p>{bytes(progress.confirmedBytes)} of {bytes(progress.totalBytes)} uploaded</p>
    <p class="file-progress">{progress.counts.complete.toLocaleString()} of {progress.totalFiles.toLocaleString()} files uploaded · {remaining.toLocaleString()} remaining</p>
  </div>
{/if}
<style>
  .overall-upload-progress{margin-top:20px;font-variant-numeric:tabular-nums}
  .progress-heading{display:flex;justify-content:space-between;gap:16px;align-items:baseline}
  .progress-heading strong{font-weight:600}
  p{margin:8px 0 0;color:var(--muted);font-size:.875rem;overflow-wrap:anywhere}
  .file-progress{margin-top:4px}
</style>
