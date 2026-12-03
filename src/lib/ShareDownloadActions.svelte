<script lang="ts">
  import {Download} from '@lucide/svelte';
  export let count=0;
  export let fhdCount:number|undefined=undefined;
  export let originalCount:number|undefined=undefined;
  export let busy=false;
  export let onFhd:()=>void=()=>{};
  export let onOriginal:()=>void=()=>{};
  export let all=false;
</script>
<div class="quality-downloads" role="group" aria-label={all?'Download all shared media':'Download selected shared media'}>
  <button disabled={busy||!(fhdCount??count)} onclick={onFhd} title="Download image previews (up to 2048px)"><span>Preview</span><Download size={16}/>{#if all}<small>All</small>{/if}</button>
  <i aria-hidden="true"></i>
  <button disabled={busy||!(originalCount??count)} onclick={onOriginal} title="Download originals"><span>Original</span><Download size={16}/>{#if all}<small>All</small>{/if}</button>
</div>
{#if busy}<span role="status" class="download-status">Preparing downloads…</span>{/if}
<style>
  /* One pill with two halves: image previews (up to 2048px) and originals. */
  .download-status{font-size:.8125rem;color:var(--muted)}.quality-downloads{display:inline-flex;align-items:stretch;min-height:44px;padding:3px;border-radius:var(--radius-pill);background:var(--tint)}.quality-downloads button{display:flex;align-items:center;gap:6px;min-height:38px;padding:6px 14px;border:0;border-radius:var(--radius-pill);background:transparent;color:var(--accent);font-size:.8125rem;font-weight:650}.quality-downloads button:hover:not(:disabled){background:var(--surface)}.quality-downloads button:focus-visible{outline:3px solid var(--accent);outline-offset:1px}.quality-downloads button:disabled{color:var(--muted);opacity:.7}.quality-downloads small{color:var(--muted);font-size:max(10.5px,.6875rem);font-weight:600}.quality-downloads i{width:1px;margin:9px 2px;background:color-mix(in srgb,var(--accent) 25%,transparent)}
</style>
