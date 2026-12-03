<script lang="ts">
  // Photos' selection bar. It replaces the bottom bar while selecting: the count and
  // Select all on top, then Share, Album, Move, Download, Trash and More, all visible
  // at 320px. An action is enabled only when its callback is given; More holds the rest.
  // With phone tiles selected on the Android app (`phone`), the row is Back up, Free up, Share and
  // Delete…, as phone-actions.ts plans them, and Album, Move and Download move to More.
  import {X,Share2,ImagePlus,FolderInput,Download,Trash2,Ellipsis,Copy,Save,CheckCheck,CloudUpload,Smartphone} from '@lucide/svelte';
  import Sheet from './shell/Sheet.svelte';
  import {tick} from 'svelte';

  type Action=(()=>void)|undefined;
  let {count,summary='',selectLoadedDisabled=true,onSelectLoaded,onClear,onShare,onAlbum,onMove,onDownload,onTrash,trashLabel='Trash',onCopy,onSaveCopies,shareHint='',shareLabel='Share',phone}:{
    count:number;summary?:string;selectLoadedDisabled?:boolean;onSelectLoaded:()=>void;onClear:()=>void;
    onShare?:Action;onAlbum?:Action;onMove?:Action;onDownload?:Action;onTrash?:Action;trashLabel?:string;onCopy?:Action;onSaveCopies?:Action;shareHint?:string;shareLabel?:string;
    phone?:{backUp:number;freeUp:number;onBackUp?:Action;onFreeUp?:Action;onDelete?:Action;hint?:string};
  }=$props();
  let more=$state(false),moreButton=$state<HTMLButtonElement|null>(null),bar=$state<HTMLElement|null>(null);
  const empty=$derived(count===0);
  async function fromMore(action:Action){more=false;await tick();action?.();}
  // The page keeps this much room at its foot (the grid's padding, the scroll rail's end) so the
  // last row scrolls fully above the bar. Measured from its untransformed box (height plus its
  // bottom offset), so its rise-in and its drag-select slide never skew the number.
  $effect(()=>{
    if(!bar)return;
    const node=bar,root=document.documentElement,measure=()=>root.style.setProperty('--selection-bar-space',Math.ceil(node.offsetHeight+(parseFloat(getComputedStyle(node).bottom)||0)+16)+'px');
    const observer=new ResizeObserver(measure);observer.observe(node,{box:'border-box'});addEventListener('resize',measure);measure();
    return()=>{observer.disconnect();removeEventListener('resize',measure);root.style.removeProperty('--selection-bar-space');};
  });
</script>

<div class="selection-bar" bind:this={bar} role="region" aria-label="Selected file actions">
  <div class="selection-bar-top" class:phone-summary={!!phone}>
    <button type="button" class="selection-bar-close" aria-label="Clear selection" title="Done selecting" onclick={onClear}><X size={20}/></button>
    <strong class="selection-bar-count" aria-live="polite" aria-atomic="true"><span class="selection-roll">{#key count}<span class="selection-number">{count}</span>{/key}</span> selected</strong>
    {#if summary}<small class="selection-bar-summary">{summary}</small>{/if}
    <button type="button" class="selection-bar-all library-select-loaded" aria-describedby="library-selection-scope" disabled={selectLoadedDisabled} onclick={onSelectLoaded}>Select all</button>
  </div>
  {#if phone}
  <div class="selection-bar-actions phone-actions" role="group" aria-label="Selection actions">
    <button type="button" disabled={!phone.backUp||!phone.onBackUp} title={phone.hint||undefined} onclick={()=>phone.onBackUp?.()}><CloudUpload size={20}/><span>Back up{phone.backUp?' '+phone.backUp.toLocaleString():''}</span></button>
    <button type="button" disabled={!phone.freeUp||!phone.onFreeUp} title={phone.hint||undefined} onclick={()=>phone.onFreeUp?.()}><Smartphone size={20}/><span>Free up{phone.freeUp?' '+phone.freeUp.toLocaleString():''}</span></button>
    <button type="button" disabled={empty||!onShare} title={shareHint||undefined} onclick={()=>onShare?.()}><Share2 size={20}/><span>{shareLabel}</span></button>
    <button type="button" class="danger-action" disabled={empty||!phone.onDelete} title={phone.hint||undefined} onclick={()=>phone.onDelete?.()}><Trash2 size={20}/><span>Delete…</span></button>
    <button type="button" bind:this={moreButton} aria-haspopup="dialog" aria-expanded={more} onclick={()=>more=true}><Ellipsis size={20}/><span>More</span></button>
  </div>
  {:else}
  <div class="selection-bar-actions" role="group" aria-label="Selection actions">
    <button type="button" disabled={empty||!onShare} title={shareHint||undefined} onclick={()=>onShare?.()}><Share2 size={20}/><span>{shareLabel}</span></button>
    <button type="button" disabled={empty||!onAlbum} onclick={()=>onAlbum?.()}><ImagePlus size={20}/><span>Album</span></button>
    <button type="button" disabled={empty||!onMove} onclick={()=>onMove?.()}><FolderInput size={20}/><span>Move</span></button>
    <button type="button" disabled={empty||!onDownload} onclick={()=>onDownload?.()}><Download size={20}/><span>Download</span></button>
    <button type="button" class="danger-action" disabled={empty||!onTrash} aria-label={trashLabel==='Trash'?'Move to trash':trashLabel} onclick={()=>onTrash?.()}><Trash2 size={20}/><span>{trashLabel}</span></button>
    <button type="button" bind:this={moreButton} aria-haspopup="dialog" aria-expanded={more} onclick={()=>more=true}><Ellipsis size={20}/><span>More</span></button>
  </div>
  {/if}
</div>

<Sheet bind:open={more} title={count===1?'1 selected':count+' selected'} description={summary} origin={moreButton} className="selection-more-sheet" closeLabel="Close more selection actions">
  <div class="selection-more-list">
    {#if phone}
      {#if onAlbum}<button type="button" disabled={empty} onclick={()=>fromMore(onAlbum)}><ImagePlus size={20}/><span>Add to album</span></button>{/if}
      {#if onMove}<button type="button" disabled={empty} onclick={()=>fromMore(onMove)}><FolderInput size={20}/><span>Move to a folder</span></button>{/if}
      {#if onDownload}<button type="button" disabled={empty} onclick={()=>fromMore(onDownload)}><Download size={20}/><span>Download</span></button>{/if}
    {/if}
    {#if onCopy}<button type="button" disabled={empty} onclick={()=>fromMore(onCopy)}><Copy size={20}/><span>Copy to a folder</span></button>{/if}
    {#if onSaveCopies}<button type="button" disabled={empty} onclick={()=>fromMore(onSaveCopies)}><Save size={20}/><span>Save copies</span></button>{/if}
    <button type="button" disabled={selectLoadedDisabled} onclick={()=>fromMore(onSelectLoaded)}><CheckCheck size={20}/><span>Select loaded files</span></button>
    <button type="button" onclick={()=>fromMore(onClear)}><X size={20}/><span>Clear selection</span></button>
  </div>
</Sheet>

<style>
  .selection-bar{position:fixed;left:max(12px,var(--safe-left));right:max(12px,var(--safe-right));bottom:calc(12px + var(--safe-bottom));z-index:40;display:grid;gap:2px;width:auto;max-width:560px;margin:0 auto;padding:6px;border-radius:28px;background:var(--surface);color:var(--ink);box-shadow:0 10px 28px rgb(0 0 0 / .18),0 0 0 1px var(--line)}
  .selection-bar-top{display:flex;align-items:center;gap:8px;min-width:0;padding:0 6px 0 2px}
  .selection-bar-close{display:grid;place-items:center;flex:none;width:44px;height:44px;min-height:44px;padding:0;border-radius:50%;color:var(--ink)}
  .selection-bar-close:hover{background:var(--tint)}
  .selection-bar-count{display:flex;align-items:baseline;gap:5px;font-size:1.0625rem;font-weight:700;white-space:nowrap;font-variant-numeric:tabular-nums}
  .selection-roll{display:inline-grid;overflow:hidden;line-height:1.2}
  .selection-bar-summary{min-width:0;overflow:hidden;color:var(--muted);text-overflow:ellipsis;white-space:nowrap}
  .selection-bar-all{flex:none;min-height:44px;margin-left:auto;padding:0 12px;border-radius:var(--radius-pill);color:var(--accent);font-weight:650}
  .selection-bar-all:hover:not(:disabled){background:var(--tint)}
  .selection-bar-actions{display:grid;grid-template-columns:repeat(6,minmax(0,1fr));gap:2px}
  .selection-bar-actions.phone-actions{grid-template-columns:repeat(5,minmax(0,1fr))}
  /* The phone counts ("2 phone only · 3 on both") get their own line under the count rather than an ellipsis. */
  .selection-bar-top.phone-summary{flex-wrap:wrap;row-gap:0}
  .phone-summary .selection-bar-summary{order:3;flex-basis:100%;margin:-6px 0 4px 46px;white-space:normal}
  .selection-bar-actions button{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:3px;min-width:0;min-height:56px;padding:6px 0;border-radius:22px;color:var(--ink);font-size:.75rem;font-weight:650;line-height:1.1}
  .selection-bar-actions button span{max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
  .selection-bar-actions button:hover:not(:disabled){background:var(--tint)}
  .selection-bar-actions .danger-action{color:var(--danger)}
  .selection-bar button:focus-visible{outline:3px solid var(--accent);outline-offset:-3px}
  .selection-bar button:disabled{opacity:.42;cursor:default}
  .selection-more-list{display:grid;padding:2px 14px;border-radius:20px;background:var(--bg)}
  .selection-more-list button{display:flex;align-items:center;justify-content:flex-start;gap:14px;min-height:52px;padding:0;color:var(--ink);font-size:1rem;font-weight:500}
  .selection-more-list button+button{border-top:1px solid var(--line)}
  /* Wide screens: centred over the content column, clear of the rail or sidebar (shell.css sets its width). */
  @media(width > 720px){.selection-bar{left:calc(var(--sidebar-width,0px) + 24px);right:24px;bottom:24px;width:auto;max-width:600px;margin:0 auto}}
  @media(max-width:340px){.selection-bar{left:6px;right:6px;padding:4px}.selection-bar-actions button{font-size:max(10.5px,.6875rem)}}
  /* The bar rises from where the bottom bar was; the count rolls to each new number. */
  @media(prefers-reduced-motion:no-preference){
    .selection-bar{animation:selection-bar-in var(--spring-space-duration,.5s) var(--spring-space,ease-out) both}
    .selection-number{animation:selection-roll var(--spring-space-fast-duration,.35s) var(--spring-space-fast,ease-out) both}
  }
  /* While a drag-select runs the bar slides out of the way, and comes back on release. */
  :global(html[data-drag-selecting]) .selection-bar{translate:0 calc(100% + 24px + var(--safe-bottom));pointer-events:none}
  @media(prefers-reduced-motion:no-preference){.selection-bar{transition:translate var(--spring-space-fast-duration,.35s) var(--spring-space-fast,ease-out)}}
  @keyframes selection-bar-in{from{opacity:0;transform:translateY(40px) scale(.96)}}
  @keyframes selection-roll{from{opacity:0;transform:translateY(70%)}}
  @media(forced-colors:active){.selection-bar{border:1px solid CanvasText}}
</style>
