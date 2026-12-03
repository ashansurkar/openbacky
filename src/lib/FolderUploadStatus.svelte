<script lang="ts">
  import {Check} from '@lucide/svelte';
  export let total=0;
  export let uploaded:number|null=null;
  export let unavailable=false;
  /** Counts for another account's phone connection would describe the wrong library. */
  export let otherAccount=false;
  $: count=uploaded===null?null:Math.max(0,Math.min(total,uploaded));
</script>
<span class="folder-upload-status" class:complete={count!==null&&count===total&&total>0}>
  {#if otherAccount}Connected to a different account{:else if count===null}{unavailable?'Uploaded count unavailable':'Checking uploaded files…'}{:else}{#if count>0}<Check size={13} aria-hidden="true"/>{/if}{#if count===total&&total>0}All {total.toLocaleString()} files uploaded{:else}{count.toLocaleString()} uploaded · {(total-count).toLocaleString()} remaining{/if}{/if}
</span>
<style>
.folder-upload-status{display:flex;align-items:center;gap:4px;color:var(--muted);font-size:.75rem;line-height:1.5;font-variant-numeric:tabular-nums;overflow-wrap:anywhere}.folder-upload-status.complete{color:var(--accent)}.folder-upload-status :global(svg){flex:none}
</style>
