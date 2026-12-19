<script lang="ts">
  // One photo or video tile. At rest it shows only facts, and each corner always
  // means the same (docs/UI_UPGRADE_PLAN.md, "Thumbnail rule"): top left the selection
  // circle while selecting (at rest on the Android app's Photos, where it lives: this phone,
  // openBacky or both), top right the favourite star (or a status such as backup state),
  // bottom left who it belongs to plus reactions, bottom right the video length.
  // Actions live in selection (a long press selects), the action sheet (`onMore`, from
  // More actions or a right-click) and the viewer.
  import {Play,UserRound,Star,Ellipsis} from '@lucide/svelte';
  import type {Snippet} from 'svelte';
  import type {Entry} from './api';
  import Thumbnail from './Thumbnail.svelte';
  import FavouriteButton from './FavouriteButton.svelte';
  import OwnerAvatar from './OwnerAvatar.svelte';
  import {onDestroy} from 'svelte';
  import {createEdgeScroll,markDragSelecting} from './drag-select';
  import {createTilePress} from './tile-press';
  import PresenceMark from './PresenceMark.svelte';
  import {presenceLabels,type Presence} from './phone-timeline';

  type Point={x:number;y:number};
  let {entry,thumbnailPath,spaceId='',square=false,selected=false,selectable=false,selectionMode=false,menuOpen=false,favouritePath='',ownerFavourite='',uploader,uploaderCue,owner=null,presence,onOpen=()=>{},onSelect=()=>{},onFavourite=()=>{},onMore,onDragSelect,actions,thumbnail,statusHint}:{entry:Entry;thumbnailPath:string;spaceId?:string;square?:boolean;selected?:boolean;selectable?:boolean;selectionMode?:boolean;menuOpen?:boolean;favouritePath?:string;/** Album pages: how to name the owner's star, e.g. "Favourite of Sam". */ownerFavourite?:string;presence?:Presence;owner?:{id?:string;display_name?:string|null;username?:string|null;avatar_version?:number}|null;uploader?:Entry['uploader'];uploaderCue?:{colour:string;name:string};onOpen?:(entry:Entry)=>void;onSelect?:(entry:Entry)=>void;onFavourite?:(value:boolean)=>void;
    /** Opens the tile's action sheet (More actions, right-click). On touch a long press selects instead. */
    onMore?:(entry:Entry,origin:HTMLElement)=>void;
    /** Long press, then drag across tiles to select them; while selecting, a sideways drag starts at once. */
    onDragSelect?:(phase:'start'|'move'|'end',entry:Entry,point:Point)=>void;
    actions?:Snippet;thumbnail?:Snippet;statusHint?:Snippet}=$props();

  let frame=$state<HTMLElement|null>(null),preview=$state<HTMLButtonElement|null>(null),pressing=$state(false);
  function ratio(item:Entry){const value=(item.media_width||4)/(item.media_height||3);return Math.max(.62,Math.min(2.1,value));}
  function reactionSummary(item:Entry){const reactions=(item.reaction_summaries||[]).filter(value=>value.count>0).sort((a,b)=>b.count-a.count||a.reaction.localeCompare(b.reaction));return{reactions:reactions.slice(0,2),total:reactions.reduce((sum,value)=>sum+value.count,0)};}
  function length(ms:number|null|undefined){if(!ms||ms<0)return '';const total=Math.round(ms/1000),hours=Math.floor(total/3600),minutes=Math.floor(total/60)%60,seconds=String(total%60).padStart(2,'0');return hours?`${hours}:${String(minutes).padStart(2,'0')}:${seconds}`:`${minutes}:${seconds}`;}
  let summary=$derived(reactionSummary(entry));
  let favourite=$derived(!!entry.favourite);
  // The album owner's star, when it isn't yours too: an outlined star, so it differs from yours by shape as well as colour.
  let ownerStar=$derived(!favourite&&!!entry.owner_favourite&&!!ownerFavourite);
  let video=$derived(entry.preview_kind==='video');
  let duration=$derived(video?length(entry.duration_ms):'');
  const describedId=$props.id();
  let namedGuest=$derived(uploader?.kind==='guest'&&uploader.name!=='Guest uploader');
  let uploaderDescription=$derived(uploader?'Uploaded by '+uploader.name+(namedGuest?' (guest)':'')+(uploader.username?' (@'+uploader.username+')':''):undefined);
  let placeLabel=$derived(presence&&presence!=='checking'?presenceLabels[presence]:'');
  let description=$derived([uploader&&!selectionMode?uploaderDescription:'',favourite?'Favourite':ownerStar?ownerFavourite:'',video?(duration?'Video, '+duration:'Video'):''].filter(Boolean).join('. '));

  // Near the top or bottom edge the page scrolls under a still finger, which keeps selecting.
  const edge=createEdgeScroll(point=>{if(press.dragging)onDragSelect?.('move',entry,point);});
  let unmark:(()=>void)|undefined;
  const press=createTilePress({
    state:()=>({selectable,selectionMode,canDrag:!!onDragSelect,hasMore:!!onMore}),
    onPressing:value=>{pressing=value;if(!value)edge.stop();},
    // A hold selects at once (entering selection); without a selection, the sheet waits for the release.
    onHold:()=>onSelect(entry),
    onMore:()=>{if(frame)onMore?.(entry,frame);},
    onDrag:(phase,point)=>{
      if(phase==='start'){unmark?.();unmark=markDragSelecting();if(preview)edge.start(preview,point);}
      if(phase==='move')edge.move(point);
      if(phase==='end'){edge.stop();unmark?.();unmark=undefined;}
      onDragSelect?.(phase,entry,point);
    },
  });
  const at=(event:PointerEvent)=>({x:event.clientX,y:event.clientY,pointerType:event.pointerType,button:event.button});
  function contextMenu(event:MouseEvent){event.preventDefault();if(onMore&&!selectionMode&&frame&&(event as PointerEvent).pointerType!=='touch'&&!press.held&&!pressing)onMore(entry,frame);}
  function open(){if(!press.click())return;selectionMode&&selectable?onSelect(entry):onOpen(entry);}
  onDestroy(()=>{press.dispose();edge.stop();unmark?.();});
  // Once a drag-select starts (long press, or sideways while selecting), the finger drags across tiles instead of scrolling the page.
  $effect(()=>{
    if(!preview)return;
    const node=preview,hold=(event:TouchEvent)=>{if(press.held&&onDragSelect&&event.cancelable)event.preventDefault();};
    node.addEventListener('touchmove',hold,{passive:false});
    return()=>node.removeEventListener('touchmove',hold);
  });
</script>

<article class:square-card={square} class:selected-card={selected} class:selection-mode={selectionMode} class:menu-open={menuOpen} class:pressing class:owner-labelled={!!owner} class:has-more={!!onMore} class="media-card" data-entry-id={entry.id} style={`--media-ratio:${ratio(entry)}`}>
  <div class="media-frame" bind:this={frame}>
    <button bind:this={preview} class="media-preview" aria-label={(selectionMode&&selectable?(selected?'Deselect ':'Select '):'Preview ')+entry.name+(placeLabel?', '+placeLabel:'')+(uploaderCue&&!uploader&&!selectionMode?' - Uploaded by '+uploaderCue.name:'')} aria-describedby={description?describedId:undefined} title={!selectionMode?uploaderDescription:undefined} aria-pressed={selectionMode&&selectable?selected:undefined} onclick={open} onpointerdown={event=>press.down(at(event))} onpointermove={event=>press.move(at(event))} onpointerup={event=>press.up(at(event))} onpointercancel={()=>press.cancel()} oncontextmenu={contextMenu}>
      {#if thumbnail}{@render thumbnail()}{:else}{#key `${entry.focal_x}-${entry.focal_y}-${entry.focal_manual}-${entry.edited??''}`}<Thumbnail path={thumbnailPath} {spaceId} kind={entry.preview_kind||undefined} focalX={entry.focal_x} focalY={entry.focal_y} highQuality={!!entry.focal_manual&&entry.preview_kind==='image'} awaitUncropped={!!entry.focal_refresh_pending||!!entry.focal_manual&&!entry.thumbnail_uncropped}/>{/key}{/if}
    </button>
    {#if description}<span id={describedId} hidden>{description}</span>{/if}
    {#if presence&&presence!=='checking'}<span class="tile-place" class:beside-selector={selectionMode&&selectable}><PresenceMark {presence} tile/></span>{/if}
    {#if statusHint}<span class="media-status-hint">{@render statusHint()}</span>
    {:else if favourite}<span class="tile-mark tile-star" aria-hidden="true"><Star size={15} fill="currentColor" strokeWidth={2.25}/></span>
    {:else if ownerStar}<span class="tile-mark tile-star owner-star" aria-hidden="true" title={ownerFavourite}><Star size={15} strokeWidth={2.25}/></span>{/if}
    {#if (owner||uploader||summary.total)&&!selectionMode}<span class="tile-who" class:guest-photo={!video&&uploader?.kind==='guest'}>
      {#if owner}<span class="owner-cue"><OwnerAvatar person={owner}/></span>
      {:else if uploader}<span class="uploader-badge" class:named-guest={namedGuest} data-initials={uploader.initials||uploader.name.slice(0,1).toUpperCase()} title={uploaderDescription} aria-hidden="true">
          {#if namedGuest}<strong>Guest</strong>{:else}<UserRound size={11}/>{/if}
          <span dir="auto">{uploader.name}</span>
        </span>{/if}
      {#if summary.total&&!selected}<span class="card-reactions" aria-label={`${summary.total} ${summary.total===1?'reaction':'reactions'}`}>{#each summary.reactions as item}<b>{item.reaction}</b>{/each}<small>{summary.total}</small></span>{/if}
    </span>{/if}
    {#if video}<span class="tile-mark media-kind" class:timed={!!duration} aria-hidden="true"><Play size={11} fill="currentColor"/>{#if duration}<span>{duration}</span>{/if}</span>{/if}
    {#if uploaderCue&&!selectionMode}<span class="uploader-strip" style:background={uploaderCue.colour} aria-hidden="true"></span>{/if}
    {#if selectable}<button class="item-selector" aria-label={(selected?'Deselect ':'Select ')+entry.name+(selectionMode?' using checkbox':'')} aria-pressed={selected} onclick={()=>onSelect(entry)}><span class="selector-face" aria-hidden="true"><svg viewBox="0 0 24 24"><polyline points="5.5 12.5 10 17 18.5 7.5"/></svg></span></button>{/if}
    {#if !selectionMode&&(favouritePath||onMore)}<span class="tile-controls">
      {#if favouritePath}<FavouriteButton path={favouritePath} initial={favourite} compact onChanged={onFavourite}/>{/if}
      {#if onMore}<button class="tile-more" aria-label={'More actions for '+entry.name} aria-haspopup="dialog" onclick={()=>frame&&onMore(entry,frame)}><Ellipsis size={18}/></button>{/if}
    </span>{/if}
  </div>
  {#if actions}{@render actions()}{/if}
</article>

<style>
  .media-card{position:relative;flex-grow:var(--media-ratio);flex-basis:calc(var(--media-ratio) * var(--media-card-height,190px));height:var(--media-card-height,190px);min-width:var(--media-card-min-width,120px);border-radius:var(--radius-tile,6px);--tile-scale:1}
  .media-card.square-card{flex:none;width:100%;min-width:0;height:auto;aspect-ratio:1}
  .media-card.menu-open{z-index:200}
  .media-card::after{content:none!important}
  .media-frame{position:relative;width:100%;height:100%;border-radius:var(--radius-tile,6px);overflow:hidden;background:var(--bg);transform:scale(var(--tile-scale));transition:transform var(--spring-space-fast-duration,.35s) var(--spring-space-fast,ease-out)}
  /* Selected tiles shrink inside a teal ring; a press sinks the tile under the finger. */
  .selected-card{--tile-scale:.88;background:var(--tint)}
  .pressing{--tile-scale:.95}.pressing.selected-card{--tile-scale:.85}
  .media-frame::after{content:'';position:absolute;inset:0;z-index:6;border-radius:inherit;box-shadow:inset 0 0 0 3px var(--accent);opacity:0;pointer-events:none;transition:opacity var(--spring-fade-fast-duration,.15s) var(--spring-fade-fast,ease)}
  .selected-card .media-frame{border-radius:12px}.selected-card .media-frame::after{opacity:1}
  .media-preview{display:block;width:100%;height:100%;padding:0;border:0;border-radius:inherit;overflow:hidden;background:var(--bg);touch-action:manipulation;-webkit-touch-callout:none;-webkit-user-select:none;user-select:none}
  .media-preview :global(.thumbnail),.media-preview :global(img){width:100%;height:100%;object-fit:cover}
  /* While selecting, sideways moves never pan, so a sideways drag reaches drag-select instead of a pointercancel. */
  .selection-mode .media-preview{touch-action:pan-y}
  .media-preview:focus-visible{outline:3px solid var(--accent);outline-offset:-3px}
  /* Marks sit on small dark blurred discs so they read on white receipts and dark photos. */
  .tile-mark,.uploader-badge,.card-reactions,.selector-face,.tile-more{display:grid;place-items:center;color:#fff;background:rgb(14 32 34 / .55);box-shadow:0 0 0 1px rgb(255 255 255 / .28);-webkit-backdrop-filter:blur(6px);backdrop-filter:blur(6px)}
  .tile-mark{position:absolute;z-index:3;width:26px;height:26px;border-radius:50%;pointer-events:none}
  .tile-star{top:6px;right:6px}
  /* Top left at rest; while selecting, it moves beside the selection circle. */
  .tile-place{position:absolute;top:8px;left:8px;z-index:3;display:flex;pointer-events:none}.tile-place.beside-selector{left:38px;top:11px}
  /* Apricot is 1.6:1 on light surfaces, so the star carries an on-signal outline (3:1 and more). */
  .tile-star :global(svg){fill:var(--signal);stroke:var(--on-signal);paint-order:stroke}
  .tile-star.owner-star :global(svg){fill:none;stroke:var(--signal)}
  /* Text marks (a video's length, initials) need 4.5:1 even over a white photo. */
  .media-kind.timed,.uploader-badge,.card-reactions{background:rgb(14 32 34 / .72)}
  .media-kind{right:6px;bottom:6px}.media-kind.timed{width:auto;gap:3px;padding:0 8px 0 7px;border-radius:13px;grid-auto-flow:column;font-size:12px;font-weight:700;font-variant-numeric:tabular-nums;line-height:1}
  .media-status-hint{position:absolute;right:0;top:0;z-index:5;pointer-events:none}.selection-mode .media-status-hint{display:none}
  .tile-who{position:absolute;left:6px;bottom:6px;right:44px;z-index:3;display:flex;align-items:center;gap:4px;min-width:0;pointer-events:none}
  .tile-who.guest-photo{right:6px}
  .owner-cue{display:flex;flex:none}
  .owner-cue :global(.owner-avatar){width:26px;height:26px;border-radius:9px;border:0;box-shadow:0 0 0 2px #fff}
  .uploader-badge{display:flex;align-items:center;gap:4px;min-width:0;max-width:100%;height:24px;padding:0 8px 0 3px;border-radius:12px;font-size:max(10.5px,.6875rem);font-weight:650;line-height:1;text-align:left}
  .uploader-badge:not(.named-guest)::before,.uploader-badge strong{content:attr(data-initials);display:grid;place-items:center;flex:none;width:18px;height:18px;border-radius:7px;background:var(--accent);color:var(--on-accent);font-size:10px;font-weight:700}
  .uploader-badge strong{width:auto;padding:0 4px;font-weight:700}
  .uploader-badge :global(svg){display:none}.uploader-badge span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
  .card-reactions{display:flex;flex:none;align-items:center;gap:2px;height:24px;padding:0 7px;border-radius:12px;font-size:12px;line-height:1;font-variant-numeric:tabular-nums}
  .card-reactions b{font-weight:400}.card-reactions b+b{margin-left:-3px}.card-reactions small{margin-left:3px;font-size:12px;font-weight:700;color:inherit}
  .uploader-strip{position:absolute;left:4px;right:4px;bottom:3px;height:2px;z-index:2;border-radius:1px;pointer-events:none}
  /* Top left: a 44px target around a 26px circle, shown only while selecting. */
  .media-frame .item-selector{position:absolute;top:0;left:0;right:auto;bottom:auto;z-index:7;display:grid;place-items:start;width:44px;height:44px;min-height:44px;padding:6px;border:0!important;border-radius:0;background:transparent!important;box-shadow:none;color:#fff!important;opacity:0;pointer-events:none;transition:opacity var(--spring-fade-fast-duration,.15s) var(--spring-fade-fast,ease)}
  .selector-face{width:26px;height:26px;border-radius:50%;background:rgb(14 32 34 / .35);box-shadow:inset 0 0 0 2px #fff,0 1px 4px rgb(0 0 0 / .3)}
  .selector-face svg{width:16px;height:16px;fill:none;stroke:currentColor;stroke-width:3;stroke-linecap:round;stroke-linejoin:round;clip-path:inset(0 100% 0 0);transition:clip-path var(--spring-fade-duration,.25s) var(--spring-fade,ease)}
  .item-selector[aria-pressed=true] .selector-face{background:var(--accent);color:var(--on-accent)}.item-selector[aria-pressed=true] .selector-face svg{clip-path:inset(0 0 0 0)}
  .selection-mode .media-frame .item-selector,.selected-card .media-frame .item-selector{opacity:1;pointer-events:auto}
  .selection-mode .tile-star{opacity:.9}
  /* Desktop: hover reveals the favourite toggle and More actions; keyboard focus does too. */
  .tile-controls{position:absolute;top:6px;right:6px;z-index:7;display:flex;flex-direction:row-reverse;gap:6px}
  .media-frame .tile-more,.media-frame .tile-controls :global(.favourite-button){position:relative;inset:auto;width:30px!important;height:30px!important;min-width:30px!important;min-height:30px!important;padding:0!important;border:0!important;border-radius:50%!important;opacity:0;pointer-events:none;transition:opacity var(--spring-fade-fast-duration,.15s) var(--spring-fade-fast,ease)}
  .media-card:has(:focus-visible) .media-frame :is(.tile-more,.item-selector),.media-card:has(:focus-visible) .media-frame .tile-controls :global(.favourite-button){opacity:1;pointer-events:auto}
  .media-card:has(.tile-controls :focus-visible) .tile-star{opacity:0}
  @media(hover:hover) and (pointer:fine){
    .media-card:hover .media-frame :is(.tile-more,.item-selector),.media-card:hover .media-frame .tile-controls :global(.favourite-button){opacity:1;pointer-events:auto}
    .media-card:hover .tile-star{opacity:0}
  }
  /* Phones: the star and the "…" leave the tile. More actions stays for screen readers and keyboards. */
  @media(hover:none),(pointer:coarse){
    .media-frame .tile-controls :global(.favourite-button){display:none!important}
    .media-frame .tile-more:not(:focus-visible){position:absolute;width:1px!important;height:1px!important;min-width:0!important;min-height:0!important;overflow:hidden;clip-path:inset(50%);box-shadow:none}
  }
  @media(prefers-reduced-motion:reduce){.media-frame,.media-frame::after,.selector-face svg,.item-selector,.tile-more{transition:none}}
  /* Forced colours drop box-shadows, so the selected ring and the check's circle are outlines there. */
  @media(forced-colors:active){.selected-card .media-frame{outline:3px solid Highlight;outline-offset:-3px}.selector-face{outline:2px solid ButtonText;outline-offset:-2px}}
  @media(max-width:720px){.media-card{height:var(--media-card-height,135px);flex-basis:calc(var(--media-ratio) * var(--media-card-height,135px));min-width:var(--media-card-min-width,96px);flex-grow:max(1,var(--media-ratio))}}
</style>
