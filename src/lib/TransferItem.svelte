<script lang="ts">
  import {File,Image,Film} from '@lucide/svelte';
  import type {Snippet} from 'svelte';
  import TransferProgress from './TransferProgress.svelte';
  export let name:string;
  export let title:string|undefined=undefined;
  export let mime:string|null=null;
  export let message='';
  export let failed=false;
  export let percent:number|null=null;
  export let showProgress=true;
  export let progressLabel='Upload '+name;
  export let previewUrl:string|undefined=undefined;
  export let actions:Snippet|undefined=undefined;
</script>
<div class="transfer-item shared-transfer-item">
  <div class="transfer-item-icon">{#if previewUrl&&mime?.startsWith('image/')}<img src={previewUrl} alt="" width="42" height="42"/>{:else if mime?.startsWith('video/')}<Film size={21}/>{:else if mime?.startsWith('image/')}<Image size={21}/>{:else}<File size={21}/>{/if}</div>
  <div class="transfer-item-body"><strong title={title??name}>{name}</strong><p class:transfer-error={failed}>{message}</p>{#if showProgress}<TransferProgress {percent} label={progressLabel}/>{/if}</div>
  {#if actions}<div class="transfer-item-actions">{@render actions()}</div>{/if}
</div>
