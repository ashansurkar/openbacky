<script lang="ts">
  import {Check,Upload,LoaderCircle,TriangleAlert,HelpCircle} from '@lucide/svelte';
  import type {DeviceBackupState} from './device-library';
  export let state:DeviceBackupState;
  export let name='';
  export let disabled=false;
  export let onUpload:(()=>void)|undefined=undefined;
  const labels={'backed-up':'Uploaded','not-backed-up':'Not uploaded',uploading:'Uploading or waiting',failed:'Upload failed',unknown:'Upload status unavailable',checking:'Checking backup…'};
  $: actionable=!!onUpload&&(state==='not-backed-up'||state==='failed');
</script>
{#snippet icon()}
  <span class="device-upload-hint" class:uploaded={state==='backed-up'} class:failed={state==='failed'} class:moving={state==='uploading'||state==='checking'} role="img" aria-label={labels[state]} title={labels[state]}>
    {#if state==='backed-up'}<Check size={16} aria-hidden="true"/>{:else if state==='not-backed-up'}<Upload size={16} aria-hidden="true"/>{:else if state==='uploading'||state==='checking'}<LoaderCircle size={16} aria-hidden="true"/>{:else if state==='failed'}<TriangleAlert size={16} aria-hidden="true"/>{:else}<HelpCircle size={16} aria-hidden="true"/>{/if}
  </span>
{/snippet}
{#if actionable}<button type="button" class="device-upload-action" aria-label={'Upload '+name} title="Review upload options" {disabled} onclick={onUpload}>{@render icon()}</button>{:else}<span class="device-status">{@render icon()}</span>{/if}
<style>
.device-upload-action,.device-status{position:relative;display:block;width:48px;height:48px;min-height:48px;padding:0;background:transparent!important}
.device-upload-action{pointer-events:auto}
/* Thumbnail rule: top right shows backup state on a small dark blurred disc that reads on receipts and dark photos. */
.device-upload-hint{position:absolute;right:6px;top:6px;display:grid;place-items:center;width:var(--card-control-face,28px);height:var(--card-control-face,28px);border-radius:50%;background:color-mix(in srgb,var(--shade) 55%,transparent);color:#fff;-webkit-backdrop-filter:blur(8px);backdrop-filter:blur(8px);box-shadow:0 0 0 1px rgb(255 255 255 / .18)}
.device-upload-hint :global(svg){width:var(--card-control-icon,16px);height:var(--card-control-icon,16px);stroke-width:2.4}
.device-upload-hint.uploaded{background:var(--accent);color:var(--on-accent)}.device-upload-hint.failed{background:var(--danger);color:var(--on-accent)}.device-upload-hint.moving{background:var(--signal);color:var(--on-signal);box-shadow:0 0 0 1.5px var(--on-signal)}
@media(forced-colors:active){.device-upload-hint{border:1px solid CanvasText}}
.device-upload-action:focus-visible{outline:2px solid var(--accent);outline-offset:2px}
</style>
