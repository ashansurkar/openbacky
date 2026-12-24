<script lang="ts">
  // Add to an album "From your library": a full-page picker that looks like Photos
  // already in selection mode. Storage, Favourites and Recently added chips, search,
  // day groups and the scroll rail. Photos already in the album stay in place,
  // dimmed with an In album mark, so the timeline keeps its shape. Nothing is copied.
  import {onDestroy,onMount,tick} from 'svelte';
  import {Check,Search,Star,Clock3,HardDrive,X} from '@lucide/svelte';
  import {api,allPages,type Connector,type Entry} from './api';
  import Thumbnail from './Thumbnail.svelte';
  import ContentSkeleton from './ContentSkeleton.svelte';
  import BusyRing from './BusyRing.svelte';
  import MobileTimeline from './MobileTimeline.svelte';
  import SelectMenu from './SelectMenu.svelte';
  import {groupEntries} from './media-presentation';
  import {seekMediaDate} from './media-date-navigation';
  import {registerBackLayer} from './native-back-navigation';
  import {addingLabel,pickerAddLabel,pickerItemState} from './album-add';
  import {dragSelection} from './section-selection';
  import {createEdgeScroll,dragSelectIntent,markDragSelecting,tileAt,type Point} from './drag-select';

  type Candidate=Entry&{in_album?:boolean};
  let {albumId,albumTitle,shareId='',busy=false,progress=null,onAdd,onClose}:{albumId:string;albumTitle:string;shareId?:string;busy?:boolean;/** Photos added so far while busy. */progress?:{done:number;total:number}|null;onAdd:(items:Candidate[])=>Promise<void>;onClose:()=>void}=$props();

  let entries=$state<Candidate[]>([]),cursor=$state<string|null>(null),loading=$state(true),error=$state(''),query=$state(''),favourite=$state(false),recent=$state(true),storage=$state('all'),locations=$state<Connector[]>([]),selected=$state(new Set<string>()),request=$state(0),timer:ReturnType<typeof setTimeout>|undefined,sentinel=$state<HTMLElement|null>(null),root=$state<HTMLElement|null>(null);
  const sort=$derived(recent?'uploaded':'created');
  const groups=$derived(groupEntries(entries,'day','desc',sort));
  const chosen=$derived(entries.filter(entry=>selected.has(entry.id)&&!entry.in_album));
  const storageOptions=$derived([{value:'all',label:'All storage'},{value:'managed',label:'openBacky storage'},...locations.map(location=>({value:location.id,label:location.name}))]);
  const filtered=$derived(!!(query.trim()||favourite||storage!=='all'));

  function params(next=''){const value=new URLSearchParams({include:'in-album',sort,direction:'desc',limit:'100'});if(query.trim())value.set('filterName',query.trim());if(favourite)value.set('favourite','1');if(storage!=='all')value.set('connector',storage);if(next)value.set('cursor',next);return value;}
  async function load(reset=true){
    const current=reset?++request:request,next=reset?'':cursor;if(!reset&&!next)return;
    loading=true;error='';
    try{const result=await api((shareId?'/received/'+shareId:'/albums/'+albumId)+'/candidates?'+params(next||''));if(current!==request)return;entries=reset?result.entries:[...entries,...result.entries];cursor=result.nextCursor;}
    catch(reason){if(current===request)error=(reason as Error).message;}
    finally{if(current===request)loading=false;}
  }
  function refilter(){clearTimeout(timer);request++;entries=[];cursor=null;void load();}
  function search(value:string){query=value;clearTimeout(timer);timer=setTimeout(refilter,250);}
  function toggle(entry:Candidate){if(skipClick){skipClick=false;return;}if(!pickerItemState(entry,false).selectable||busy)return;const next=new Set(selected);if(next.has(entry.id))next.delete(entry.id);else{next.add(entry.id);}selected=next;}
  // The picker is always selecting, so a sideways drag across tiles selects them; up or down scrolls.
  let drag:{id:number;x:number;y:number;anchor:string;base:Set<string>;active:boolean}|null=null,skipClick=false,unmark:(()=>void)|undefined;
  const edge=createEdgeScroll(point=>dragOver(point));
  const dragOrder=()=>groups.flatMap(group=>group.entries).filter(entry=>pickerItemState(entry,false).selectable).map(entry=>entry.id);
  function dragDown(event:PointerEvent){
    skipClick=false;
    const tile=(event.target as Element).closest<HTMLElement>('[data-pick-id]');
    if(!tile||event.pointerType==='mouse'||event.button!==0||busy)return;
    drag={id:event.pointerId,x:event.clientX,y:event.clientY,anchor:tile.dataset.pickId||'',base:new Set(),active:false};
  }
  function dragMove(event:PointerEvent){
    if(!drag||event.pointerId!==drag.id)return;
    const point={x:event.clientX,y:event.clientY};
    if(!drag.active){
      const intent=dragSelectIntent(point.x-drag.x,point.y-drag.y);
      if(intent==='pending')return;
      if(intent==='scroll'||!dragOrder().includes(drag.anchor)){drag=null;return;}
      drag.active=true;drag.base=new Set(selected);drag.base.delete(drag.anchor);unmark?.();unmark=markDragSelecting();edge.start(event.currentTarget as Element,point);
    }
    dragOver(point);edge.move(point);
  }
  function dragOver(point:Point){
    if(!drag?.active)return;
    const order=dragOrder(),over=tileAt(point,'[data-pick-id]')?.dataset.pickId;
    selected=dragSelection(drag.base,order,drag.anchor,over&&order.includes(over)?over:drag.anchor).selected;
  }
  function dragEnd(event:PointerEvent){if(!drag||event.pointerId!==drag.id)return;if(drag.active)skipClick=event.type==='pointerup';drag=null;edge.stop();unmark?.();unmark=undefined;}
  // Once dragging, the finger moves across rows instead of scrolling the page.
  function holdScroll(node:HTMLElement){const hold=(event:TouchEvent)=>{if(drag?.active&&event.cancelable)event.preventDefault();};node.addEventListener('touchmove',hold,{passive:false});return{destroy(){node.removeEventListener('touchmove',hold);edge.stop();unmark?.();}};}
  async function add(){if(!chosen.length||busy)return;await onAdd(chosen);}
  async function jump(value:string,signal?:AbortSignal){const current=request;return seekMediaDate({value,items:()=>entries,cursor:()=>cursor,loadMore:()=>load(false),sort,direction:'desc',target:'.album-picker-groups',current:()=>current===request,signal});}
  const day=(stamp:number)=>new Date(stamp).toLocaleDateString(undefined,{weekday:'short',day:'numeric',month:'short'});

  let releaseBack:(()=>void)|undefined;
  onMount(()=>{
    releaseBack=registerBackLayer(onClose);void load();
    void allPages('/connectors','connectors').then(items=>locations=items).catch(()=>{});
    void tick().then(()=>{root?.scrollIntoView({block:'start'});root?.querySelector<HTMLElement>('.album-picker-close')?.focus();});
  });
  // Loads the next page before the end comes into view.
  $effect(()=>{if(!sentinel)return;const observer=new IntersectionObserver(items=>{if(items.some(item=>item.isIntersecting)&&cursor&&!loading)void load(false);},{rootMargin:'600px'});observer.observe(sentinel);return()=>observer.disconnect();});
  onDestroy(()=>{releaseBack?.();clearTimeout(timer);request++;});
</script>

<svelte:window onkeydown={event=>{if(event.key==='Escape'&&!event.defaultPrevented&&!(event.target as HTMLElement)?.closest?.('[role="dialog"],[role="listbox"]')){event.preventDefault();onClose();}}}/>

<section class="album-picker" aria-label={'Add photos to '+albumTitle} bind:this={root}>
  <div class="album-picker-top">
    <button type="button" class="album-picker-close icon-button" aria-label="Close without adding" onclick={onClose}><X size={22}/></button>
    <div class="album-picker-heading"><h2>From your library</h2><p>Pick photos you’ve already uploaded. Nothing is copied.</p></div>
  </div>
  <div class="album-picker-tools">
    <label class="album-picker-search"><Search size={18} aria-hidden="true"/><input type="search" aria-label="Search available media" value={query} oninput={event=>search(event.currentTarget.value)} placeholder="Search your photos"/></label>
    <div class="album-picker-chips" role="group" aria-label="Show">
      <span class="chip-select"><HardDrive size={16} aria-hidden="true"/><SelectMenu label="Storage" compact value={storage} options={storageOptions} onChange={value=>{storage=String(value);refilter();}}/></span>
      <button type="button" class="chip favourite" class:on={favourite} aria-pressed={favourite} onclick={()=>{favourite=!favourite;refilter();}}><Star size={16} aria-hidden="true"/>Favourites</button>
      <button type="button" class="chip" class:on={recent} aria-pressed={recent} onclick={()=>{recent=!recent;refilter();}}><Clock3 size={16} aria-hidden="true"/>Recently added</button>
    </div>
  </div>
  {#if error}<div class="error" role="alert">{error}<button type="button" onclick={()=>load(!entries.length)}>Try again</button></div>{/if}
  {#if loading&&!entries.length}<ContentSkeleton mode="media" label="Loading your photos…"/>
  {:else if !entries.length&&!error}<p class="album-picker-empty" role="status">{filtered?'No photos match. Try another search or chip.':'There are no photos or videos in your library yet.'}</p>
  {:else}
    <div class="album-picker-groups" role="presentation" onpointerdown={dragDown} onpointermove={dragMove} onpointerup={dragEnd} onpointercancel={dragEnd} use:holdScroll>{#each groups as group (group.key)}<section class="album-picker-group" id={'album-picker-group-'+group.key}>
      <h3>{group.key==='all'?'All photos':day(group.stamp)}</h3>
      <div class="album-picker-grid">{#each group.entries as entry (entry.id)}{@const state=pickerItemState(entry,selected.has(entry.id))}
        <button type="button" class="album-picker-tile" data-pick-id={entry.id} class:dimmed={state.dimmed} class:selected={state.selected} aria-pressed={state.selected} aria-disabled={!state.selectable} aria-label={entry.name+(state.inAlbum?', already in this album':'')} onclick={()=>toggle(entry)}>
          <Thumbnail path={'/entries/'+entry.id+'/thumbnail'} variant="square" kind={entry.preview_kind||undefined} focalX={entry.focal_x} focalY={entry.focal_y}/>
          {#if state.inAlbum}<span class="in-album-mark">{state.mark}</span>{:else}<span class="pick-circle" aria-hidden="true">{#if state.selected}<Check size={15} strokeWidth={3}/>{/if}</span>{/if}
        </button>
      {/each}</div>
    </section>{/each}</div>
    <div bind:this={sentinel} class="album-picker-sentinel"></div>
    {#if cursor}<div class="album-picker-more"><button type="button" class="secondary" disabled={loading} onclick={()=>load(false)}>{loading?'Loading…':'Load more photos'}</button></div>{/if}
    <MobileTimeline target=".album-picker-groups" items={entries.map(entry=>({id:entry.id,stamp:sort==='created'?(entry.capture_time||entry.created):entry.created}))} context={'picker:'+albumId+':'+request} hasMore={!!cursor} busy={loading} chronological onJump={jump}/>
  {/if}
  <div class="album-picker-bar" role="region" aria-label="Selected photos">
    <strong aria-live="polite">{chosen.length?chosen.length+' selected':'Nothing selected'}</strong>
    <button type="button" class="primary" disabled={busy||!chosen.length} aria-busy={busy||undefined} onclick={add}>{#if busy}<BusyRing/>{/if}{busy?addingLabel(progress):pickerAddLabel(chosen.length,albumTitle)}</button>
  </div>
</section>

<style>
  .album-picker{display:grid;gap:14px;min-width:0;padding-bottom:110px}
  .album-picker-top{display:flex;align-items:flex-start;gap:10px}
  .album-picker-close{display:grid;place-items:center;flex:none;width:44px;height:44px;min-height:44px;padding:0;border-radius:50%;background:var(--surface);color:var(--ink);box-shadow:0 0 0 1px var(--line)}
  .album-picker-heading h2{margin:0;font-size:1.125rem;font-weight:650}.album-picker-heading p{margin:2px 0 0;color:var(--muted);font-size:.875rem}
  .album-picker-tools{display:grid;gap:10px}
  .album-picker-search{display:flex;align-items:center;gap:8px;min-height:48px;margin:0;padding:0 14px;border-radius:var(--radius-pill);background:var(--surface);box-shadow:0 0 0 1px var(--line);color:var(--muted)}
  .album-picker-search input{flex:1;min-width:0;min-height:44px;padding:0;border:0!important;background:transparent!important;box-shadow:none!important;color:var(--ink);font:inherit;outline:0}
  .album-picker-search:focus-within{box-shadow:0 0 0 2px var(--accent)}
  .album-picker-chips{display:flex;flex-wrap:wrap;gap:8px}
  .chip,.chip-select{display:inline-flex;align-items:center;gap:6px;min-height:40px;padding:0 14px;border-radius:var(--radius-pill);background:var(--surface);box-shadow:0 0 0 1px var(--line);color:var(--ink);font-size:.875rem;font-weight:600}
  .chip-select{padding:0 4px 0 12px}.chip-select :global(.dropdown-root),.chip-select :global(button){min-height:38px;border:0!important;background:transparent!important;box-shadow:none!important}
  .chip.on{background:var(--tint);box-shadow:0 0 0 1px var(--accent);color:var(--accent)}
  .chip.favourite.on :global(svg){fill:var(--signal);stroke:var(--on-signal)}
  .album-picker-groups{display:grid;gap:18px}
  .album-picker-group h3{margin:0 0 8px;font-size:.875rem;font-weight:650}
  .album-picker-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(110px,1fr));gap:3px}
  .album-picker-tile{position:relative;display:block;aspect-ratio:1;min-height:0;padding:0;overflow:hidden;border-radius:6px;background:var(--line);touch-action:pan-y;-webkit-touch-callout:none;user-select:none;-webkit-user-select:none}
  .album-picker-tile :global(.thumbnail){width:100%;height:100%;transition:transform var(--spring-space-fast-duration,.35s) var(--spring-space-fast,ease-out)}
  .album-picker-tile.selected :global(.thumbnail){transform:scale(.86);border-radius:10px;overflow:hidden}
  .album-picker-tile.selected{box-shadow:inset 0 0 0 3px var(--accent);background:var(--tint)}
  .album-picker-tile.dimmed :global(.thumbnail){filter:grayscale(.4) brightness(.62)}
  .album-picker-tile[aria-disabled='true']{cursor:default}
  .pick-circle{position:absolute;left:6px;top:6px;display:grid;place-items:center;width:24px;height:24px;border:2px solid #fff;border-radius:50%;background:color-mix(in srgb,var(--shade) 28%,transparent);color:var(--on-accent);box-shadow:0 1px 4px rgb(0 0 0 / .3)}
  .selected .pick-circle{border-color:var(--accent);background:var(--accent)}
  .in-album-mark{position:absolute;left:6px;bottom:6px;padding:3px 8px;border-radius:var(--radius-pill);background:color-mix(in srgb,var(--shade) 72%,transparent);backdrop-filter:blur(6px);color:#fff;font-size:.75rem;font-weight:650}
  .album-picker-tile:focus-visible{outline:3px solid var(--accent);outline-offset:2px}
  .album-picker-empty{padding:40px 0;color:var(--muted);text-align:center}
  .album-picker-sentinel{height:1px}.album-picker-more{display:flex;justify-content:center}
  .album-picker-bar{position:fixed;left:max(12px,var(--safe-left,0px));right:max(12px,var(--safe-right,0px));bottom:calc(12px + var(--safe-bottom,0px));z-index:40;display:flex;align-items:center;justify-content:space-between;gap:12px;max-width:560px;margin:0 auto;padding:8px 8px 8px 20px;border-radius:28px;background:var(--surface);box-shadow:0 10px 28px rgb(0 0 0 / .18),0 0 0 1px var(--line)}
  .album-picker-bar strong{font-size:.9375rem;white-space:nowrap}
  .album-picker-bar .primary{min-width:0;min-height:48px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
  @media(min-width:721px){.album-picker-grid{grid-template-columns:repeat(auto-fill,minmax(150px,1fr))}.album-picker-bar{left:auto;right:24px;bottom:24px;width:min(560px,calc(100vw - 308px))}}
  @media(prefers-reduced-motion:no-preference){.album-picker-bar{animation:picker-bar-in var(--spring-space-duration,.5s) var(--spring-space,ease-out) both}}
  @media(prefers-reduced-motion:reduce){.album-picker-tile :global(.thumbnail){transition:none}}
  @keyframes picker-bar-in{from{opacity:0;transform:translateY(40px)}}
</style>
