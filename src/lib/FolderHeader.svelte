<script lang="ts">
  // The open folder's header in Files: breadcrumbs that slide by direction (deeper slides
  // in from the right, an ancestor from the left), Pin, and Folder settings. Only transform
  // and opacity move, and reduced motion swaps the path at once.
  import {House,ChevronRight,Pin,PinOff,Settings2} from '@lucide/svelte';
  import {crumbDirection} from './folder-preferences';

  let {crumbs,homeLabel,onHome,onCrumb,accessLabel='',pinned=false,canPin=false,pinBusy=false,onPin,onSettings}:{
    crumbs:{id:string;name:string}[];homeLabel:string;onHome:()=>void;onCrumb:(id:string)=>void;
    /** “Contribute access” inside a folder shared with you. */
    accessLabel?:string;
    pinned?:boolean;canPin?:boolean;pinBusy?:boolean;onPin?:(on:boolean)=>void;onSettings?:(origin:HTMLElement)=>void;
  }=$props();

  let path=$derived(crumbs.map(crumb=>crumb.id)),key=$derived(path.join('/'));
  let previous:string[]=[],direction=$state<'forward'|'back'|'sideways'|'none'>('none'),trail=$state<HTMLElement|null>(null);
  $effect.pre(()=>{const next=path;direction=previous.length||next.length?crumbDirection(previous,next):'none';previous=next;});
  // Long paths keep the current folder in view.
  $effect(()=>{void key;if(trail)trail.scrollLeft=trail.scrollWidth;});
</script>

<div class="folder-header">
  <nav class="breadcrumb folder-crumbs" aria-label="Folder path" bind:this={trail}>
    {#key key}
      <div class="crumb-trail" data-direction={direction}>
        <button type="button" onclick={onHome}><House size={14}/>{homeLabel}</button>
        {#each crumbs.slice(0,-1) as crumb (crumb.id)}<ChevronRight size={14} aria-hidden="true"/><button type="button" onclick={()=>onCrumb(crumb.id)}>{crumb.name}</button>{/each}
        <ChevronRight size={14} aria-hidden="true"/><span aria-current="location">{crumbs.at(-1)?.name}</span>
      </div>
    {/key}
  </nav>
  <div class="folder-header-actions">
    {#if accessLabel}<span class="shared-access-chip">{accessLabel}</span>{/if}
    {#if canPin&&onPin}<button type="button" class="secondary folder-pin" class:chosen={pinned} aria-pressed={pinned} aria-label={pinned?'Unpin folder':'Pin folder'} disabled={pinBusy} title={pinned?'Unpin this folder':'Pin this folder to the top of Files'} onclick={()=>onPin(!pinned)}>{#if pinned}<PinOff size={17}/><span>Unpin</span>{:else}<Pin size={17}/><span>Pin</span>{/if}</button>{/if}
    {#if onSettings}<button type="button" class="secondary folder-settings" aria-label="Folder settings" title="Folder settings" aria-haspopup="dialog" onclick={event=>onSettings(event.currentTarget)}><Settings2 size={17}/><span>Folder settings</span></button>{/if}
  </div>
</div>

<style>
  .folder-header{display:flex;flex-wrap:nowrap;align-items:center;justify-content:space-between;gap:10px 12px;margin:0 0 16px}
  .folder-crumbs{flex:1 1 0;min-width:0;overflow-x:auto;scrollbar-width:none;mask-image:linear-gradient(90deg,transparent 0,#000 12px,#000 calc(100% - 4px))}
  .folder-crumbs::-webkit-scrollbar{display:none}
  .crumb-trail{display:flex;align-items:center;gap:4px;width:max-content;min-height:44px;padding-left:4px;color:var(--muted);font-size:.875rem;font-weight:600;white-space:nowrap}
  .crumb-trail button{display:inline-flex;align-items:center;gap:6px;min-height:44px;padding:0 6px;border-radius:12px;color:var(--muted);font-weight:600}
  .crumb-trail button:hover{color:var(--ink);background:var(--tint)}
  .crumb-trail [aria-current]{padding:0 6px;color:var(--ink);font-weight:700}
  .folder-header-actions{display:flex;align-items:center;gap:8px;margin-left:auto}
  .folder-header-actions button{display:inline-flex;align-items:center;gap:6px;min-height:44px;padding:0 14px;border-radius:var(--radius-pill);font-weight:650}
  .folder-pin.chosen{background:var(--tint);color:var(--accent);box-shadow:0 0 0 1px color-mix(in srgb,var(--accent) 30%,transparent)}
  /* On phones the shared-folder note below already names the access. */
  @media(max-width:720px){.folder-header-actions button{width:44px;padding:0;justify-content:center}.folder-header-actions button span{display:none}.folder-header-actions .shared-access-chip{display:none}}
  @media(prefers-reduced-motion:no-preference){
    .crumb-trail[data-direction=forward]{animation:crumb-forward var(--spring-space-fast-duration,.35s) var(--spring-space-fast,ease-out) both}
    .crumb-trail[data-direction=back]{animation:crumb-back var(--spring-space-fast-duration,.35s) var(--spring-space-fast,ease-out) both}
    .crumb-trail[data-direction=sideways]{animation:crumb-fade var(--spring-fade-duration,.25s) var(--spring-fade,ease) both}
  }
  @keyframes crumb-forward{from{opacity:0;transform:translateX(18px)}}
  @keyframes crumb-back{from{opacity:0;transform:translateX(-18px)}}
  @keyframes crumb-fade{from{opacity:0}}
</style>
