<script lang="ts">
  import {X} from '@lucide/svelte';
  export let count=0;
  export let compact=false;
  export let label='Selected items';
  export let clearLabel='';
  export let onClear:()=>void=()=>{};
</script>
<div class="bulk-bar" class:compact role="region" aria-label={label}>
  <div class="bulk-selection">
    <label class="bulk-count"><input type="checkbox" checked={count>0} disabled={!count} aria-label="Selected items; uncheck to clear selection" onchange={onClear}/><strong aria-live="polite" aria-atomic="true">{#key count}<span class="bulk-number">{count}</span>{/key} selected</strong></label>
    <div class="bulk-summary"><slot name="summary"/></div>
    <button class="bulk-clear" aria-label="Clear selection" title="Clear selection" disabled={!count} onclick={onClear}><X size={16} aria-hidden="true"/><span>{clearLabel||'Clear'}</span></button>
  </div>
  <div class="bulk-actions" role="group" aria-label="Selection actions" onfocusin={event=>{if(event.target instanceof HTMLElement)event.target.scrollIntoView({block:'nearest',inline:'nearest'});}}><slot/></div>
</div>
<style>
  .bulk-bar{position:sticky;top:12px;z-index:24;display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px 16px;margin:12px 0;padding:8px 10px;border:1px solid var(--control);border-radius:12px;background:var(--surface);box-shadow:none;backdrop-filter:none}
  /* While a drag-select runs the bar fades out of the way, and comes back on release. */
  :global(html[data-drag-selecting]) .bulk-bar{opacity:0;pointer-events:none}
  @media(prefers-reduced-motion:no-preference){.bulk-bar{transition:opacity var(--spring-fade-fast-duration,.15s) var(--spring-fade-fast,ease)}}
  .bulk-bar .bulk-selection{display:flex;align-items:center;flex-wrap:nowrap;gap:10px;min-width:0;min-height:44px}
  .bulk-bar .bulk-count{display:flex;align-items:center;gap:10px;min-width:0;min-height:44px;margin:0;white-space:nowrap;cursor:pointer}
  .bulk-count strong{font-size:.875rem;font-weight:600;color:var(--ink);font-variant-numeric:tabular-nums}
  .bulk-bar .bulk-summary{margin:0;white-space:nowrap;color:var(--muted);font-size:.8125rem;font-variant-numeric:tabular-nums}
  .bulk-summary:empty{display:none}
  .bulk-bar .bulk-clear{display:flex;align-items:center;justify-content:center;gap:5px;width:auto;min-width:44px;min-height:44px;margin-left:auto;padding:0 8px;border-radius:6px;color:var(--muted);font-size:.8125rem}
  .bulk-clear:hover:not(:disabled){background:var(--selection);color:var(--accent)}.bulk-clear:disabled{opacity:.5;cursor:default}
  .bulk-bar .bulk-actions{display:flex;align-items:center;justify-content:flex-start;flex-wrap:nowrap;gap:4px;min-width:0;width:auto;max-width:100%;overflow-x:auto;overflow-y:hidden;overscroll-behavior-x:contain;scrollbar-width:thin;scrollbar-color:var(--control) transparent;padding:2px}
  .bulk-actions :global(button){display:flex;flex:none;align-items:center;justify-content:center;gap:7px;white-space:nowrap;min-width:44px;min-height:44px;padding:8px 10px;border-radius:6px;color:var(--ink);font-size:.8125rem;font-weight:600;line-height:1.25}
  .bulk-actions :global(button:hover:not(:disabled)){background:var(--selection)}
  .bulk-actions :global(button.bulk-danger){color:var(--danger)}
  .bulk-actions :global(button.bulk-danger:hover:not(:disabled)){background:var(--coral-wash)!important}
  .bulk-actions :global(button:disabled){opacity:.5;cursor:default}
  .bulk-actions :global(button svg){flex:none}
  .bulk-actions :global(.quality-downloads){background:var(--surface);border-radius:8px}
  .bulk-bar :is(input,button):focus-visible,.bulk-actions :global(button:focus-visible){outline:2px solid var(--accent);outline-offset:0}
  @media(max-width:720px){
    .bulk-bar{top:8px;flex-direction:column;align-items:stretch;gap:6px;padding:6px;border-radius:12px}
    .bulk-bar .bulk-selection{width:100%;padding:0 6px;border-radius:7px;background:var(--selection)}
    .bulk-bar .bulk-actions{width:100%;gap:4px;justify-content:flex-start}
    .bulk-actions :global(button){gap:4px;padding:8px 10px;font-size:.8125rem;text-align:center}
    .bulk-actions :global(button.bulk-labeled){flex-direction:column;min-width:72px;min-height:56px;padding:8px 12px}
    .bulk-actions :global(.quality-downloads){flex:none;justify-content:center}
  }
  @media(prefers-reduced-motion:no-preference){.bulk-bar{animation:selection-actions-in var(--spring-space-fast-duration) var(--spring-space-fast)}.bulk-number{display:inline-block;animation:count-roll var(--spring-reward-duration) var(--spring-reward)}@keyframes selection-actions-in{from{opacity:0;transform:translateY(-8px) scale(.98)}to{opacity:1;transform:translateY(0)}}@keyframes count-roll{from{opacity:0;transform:translateY(55%)}to{opacity:1;transform:none}}}
  @media(forced-colors:active){.bulk-bar{border-color:ButtonText}}
</style>
