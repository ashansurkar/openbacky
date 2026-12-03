<script module lang="ts">
  export type SharedItem={id:string;name:string;size:number;type:'file'|'folder';kind:string|null;media_width?:number|null;media_height?:number|null;created?:number|null;capture_time?:number|null;canRemove?:boolean};
</script>

<script lang="ts">
  // The body of a shared album, folder or invitation, drawn as the app's album page: the option B icon
  // row (Add, Download, Select, View options, the media type chip), folders and files, then the square
  // grid under date headings with the scroll rail. The page owns loading, permissions and the viewer;
  // this only shows what the link already returned, and offers each action only where the page allows it.
  import type {Snippet} from 'svelte';
  import {CalendarDays,Check,ChevronRight,Download,File,Folder,Images,LayoutGrid,List,SquareDashed,Trash2,X} from '@lucide/svelte';
  import {bytes,type Entry} from './api';
  import MediaCard from './MediaCard.svelte';
  import Thumbnail from './Thumbnail.svelte';
  import CollectionControls from './CollectionControls.svelte';
  import SegmentedControl from './SegmentedControl.svelte';
  import BulkActionBar from './BulkActionBar.svelte';
  import GroupSelectionCheckbox from './GroupSelectionCheckbox.svelte';
  import MobileTimeline from './MobileTimeline.svelte';
  import ShareDownloadSheet from './ShareDownloadSheet.svelte';
  import {mediaDragSelect} from './drag-select';
  import {toggleSectionSelection} from './section-selection';
  import {groupEntries,sortEntries,openDatePicker,relativeTime,type DateGrouping,type MediaSort,type SortDirection} from './media-presentation';
  import {seekMediaDate} from './media-date-navigation';
  import {isPreviewImage} from './collection-downloads';
  import {registerBackLayer} from './native-back-navigation';
  import {albumViewChanged,readAlbumViewState} from './album-view-state';
  import type {FileTypeFilter} from './file-type-filter';

  let {items,thumbnail,allowDownload,more=false,busy=false,downloading=false,suspended=false,context,label,empty,onOpen,onLoadMore,onComplete,onDownload,onRemove,add,ordered=$bindable([])}:{
    items:SharedItem[];thumbnail:(item:SharedItem)=>string;allowDownload:boolean;
    /** Later pages exist; `onLoadMore` fetches the next, `onComplete` all of them (a full sort needs every item). */
    more?:boolean;busy?:boolean;downloading?:boolean;suspended?:boolean;
    /** Changes when the page opens another folder, which clears the selection. */
    context:string;label:string;empty:string;
    onOpen:(item:SharedItem)=>void;onLoadMore:()=>Promise<unknown>;onComplete:()=>Promise<unknown>;
    /** `null` downloads everything the link holds, loading later pages first. */
    onDownload:(items:SharedItem[]|null,quality:'fhd'|'original')=>void;
    /** Guests remove their own uploads; the page confirms first. */
    onRemove?:(items:SharedItem[])=>void;
    add?:Snippet;
    /** The media in the order shown, for the viewer's previous and next. */
    ordered?:(Entry&SharedItem)[];
  }=$props();

  // The app's album defaults (newest content first, by month); nothing is written to the address, which holds the link's token.
  const defaults=readAlbumViewState(new URLSearchParams(),true);
  let sort=$state<MediaSort>(defaults.sort),direction=$state<SortDirection>(defaults.direction),grouping=$state<DateGrouping>(defaults.grouping),fileType=$state<FileTypeFilter>(''),layout=$state<'list'|'grid'>('list');
  let selecting=$state(false),selected=$state(new Set<string>()),controlsOpen=$state(false),downloadOpen=$state(false),downloadChosen=$state(false),downloadOrigin=$state<HTMLElement|null>(null),timeline=$state<MobileTimeline>();

  const isMedia=(item:SharedItem)=>item.type!=='folder'&&(item.kind==='image'||item.kind==='video');
  const toEntry=(item:SharedItem)=>({...item,kind:item.type==='folder'?'folder':'file',parent:null,mime:null,created:item.created||0,modified:item.created||0,connector_id:null,preview_kind:item.kind}) as unknown as Entry&SharedItem;
  const canSelect=(item:{type?:string;canRemove?:boolean})=>(allowDownload&&item.type!=='folder')||!!item.canRemove;
  let byId=$derived(new Map(items.map(item=>[item.id,item])));
  let media=$derived(items.filter(isMedia));
  let shown=$derived(media.filter(item=>!fileType||item.kind===fileType));
  let groups=$derived(groupEntries(sortEntries(shown.map(toEntry),sort,direction),grouping,direction,sort));
  let rows=$derived(sortEntries(items.filter(item=>!isMedia(item)).map(toEntry),sort,direction,true));
  let files=$derived(items.filter(item=>item.type!=='folder'));
  let selectionAllowed=$derived(items.some(canSelect));
  let selectionMode=$derived(selecting||selected.size>0);
  let chosen=$derived(items.filter(item=>selected.has(item.id)));
  let chosenFiles=$derived(chosen.filter(item=>item.type!=='folder'));
  let viewChanged=$derived(albumViewChanged({...defaults,sort,direction,grouping,fileType})||layout!=='list');
  let typeChip=$derived(fileType==='image'?'Photos':fileType==='video'?'Videos':'');
  let downloadList=$derived(downloadChosen?chosenFiles:files);
  $effect(()=>{ordered=groups.flatMap(group=>group.entries);});
  // Another folder starts with nothing selected; items that leave (a removed upload) leave the selection too.
  $effect.pre(()=>{void context;selected=new Set();selecting=false;});
  $effect.pre(()=>{const present=byId;const kept=[...selected].filter(id=>present.has(id));if(kept.length!==selected.size)selected=new Set(kept);});
  // While selecting, Android Back (and the viewer-style Escape) ends the selection first.
  $effect(()=>{if(!selectionMode)return;return registerBackLayer(endSelection);});

  const dragSelect=mediaDragSelect({order:()=>ordered.filter(canSelect).map(item=>item.id),selected:()=>selected,apply:next=>selected=next});
  function toggle(item:{id:string}){const next=new Set(selected);if(next.has(item.id))next.delete(item.id);else next.add(item.id);selected=next;}
  function endSelection(){selected=new Set();selecting=false;}
  function openDownload(origin:HTMLElement,onlyChosen:boolean){downloadOrigin=origin;downloadChosen=onlyChosen;downloadOpen=true;}
  function download(quality:'fhd'|'original'){onDownload(downloadChosen?chosenFiles:null,quality);}
  function remove(list:SharedItem[]){onRemove?.(list.filter(item=>item.canRemove));}
  // Jump to a date loads later pages until the day is reached, like the album page.
  async function jump(value:string,signal?:AbortSignal,month=false){
    if(!value||busy)return false;
    return seekMediaDate({value,items:()=>ordered,cursor:()=>more?String(items.length):null,loadMore:async()=>{await onLoadMore();},sort,direction,target:'.album-date-groups',signal,month});
  }
</script>

<div class="album-tools album-detail-tools shared-tools" role="group" aria-label={label}>
  {@render add?.()}
  {#if allowDownload&&files.length}<button type="button" class="album-tool shared-download" class:solid={!add} aria-label="Download" title="Download" aria-haspopup="dialog" disabled={downloading} onclick={event=>openDownload(event.currentTarget,false)}><Download size={20} aria-hidden="true"/><span class="album-tool-label">Download</span></button>{/if}
  {#if selectionAllowed}<button type="button" class="album-tool shared-select" aria-label={selectionMode?'Done':'Select'} title={selectionMode?'Done':'Select'} aria-pressed={selectionMode} disabled={busy&&!items.length} onclick={()=>{if(selectionMode)endSelection();else selecting=true;}}>{#if selectionMode}<Check size={20} aria-hidden="true"/>{:else}<SquareDashed size={19} aria-hidden="true"/>{/if}<span class="album-tool-label">{selectionMode?'Done':'Select'}</span></button>{/if}
  {#if items.length}<CollectionControls compact marked={viewChanged} filters={false} tagsEnabled={false} uploadersEnabled={false} doneLabel="Done" bind:sort bind:direction bind:grouping bind:fileType fileTypeScope={media.length?'media':''} context={media.length?'album':'files'} showLayout={rows.length>0} bind:open={controlsOpen} onChange={kind=>{if(kind==='sort')void onComplete();}} onJumpToDate={media.length?origin=>timeline?.openJump(origin):null}>{#snippet layoutControl()}<SegmentedControl label="Layout" options={[{value:'list',label:'List',icon:List},{value:'grid',label:'Grid',icon:LayoutGrid}]} value={layout} onChange={value=>layout=value}/>{/snippet}</CollectionControls>{/if}
  {#if typeChip}<button type="button" class="album-type-chip" aria-label={'Remove '+typeChip+' filter'} title="Show everything" onclick={()=>fileType=''}><span>{typeChip}</span><X size={14} aria-hidden="true"/></button>{/if}
</div>
{#if downloading}<p class="shared-status" role="status">Preparing downloads…</p>{/if}

{#if selected.size}<BulkActionBar compact count={selected.size} label="Selected shared item actions" onClear={endSelection}>
  {#if allowDownload&&chosenFiles.length}<button class="bulk-labeled" aria-label="Download selected" title="Download" disabled={downloading} onclick={event=>openDownload(event.currentTarget,true)}><Download size={16} aria-hidden="true"/><span>Download</span></button>{/if}
  {#if onRemove&&chosen.some(item=>item.canRemove)}<button class="bulk-danger bulk-labeled" disabled={busy} onclick={()=>remove(chosen)}><Trash2 size={16} aria-hidden="true"/><span>Remove my upload{chosen.filter(item=>item.canRemove).length===1?'':'s'}</span></button>{/if}
</BulkActionBar>{/if}

{#if rows.length}<section class="shared-rows" class:grid={layout==='grid'} aria-label={media.length?'Folders and files':undefined}>
  {#if media.length}<h2 class="shared-rows-title">Folders and files <span>{rows.length}</span></h2>{/if}
  <div class="shared-row-list">{#each rows as entry (entry.id)}{@const item=byId.get(entry.id)!}
    <article class="shared-row" class:chosen={selected.has(item.id)}>
      {#if selectionMode&&canSelect(item)}<label class="shared-pick"><input type="checkbox" aria-label={'Select '+item.name} checked={selected.has(item.id)} onchange={()=>toggle(item)}/></label>{/if}
      <button type="button" class="shared-open" onclick={()=>selectionMode&&canSelect(item)?toggle(item):onOpen(item)}>
        <span class="shared-well">{#if item.type==='folder'}<Folder size={22} aria-hidden="true"/>{:else if item.kind}<Thumbnail path={thumbnail(item)} variant="square" kind={item.kind}/>{:else}<File size={22} aria-hidden="true"/>{/if}</span>
        <span class="shared-name"><strong>{item.name}</strong><small>{item.type==='folder'?'Folder':bytes(item.size)}{#if item.created}{' · '}Uploaded {relativeTime(item.created)}{/if}</small></span>
        {#if item.type==='folder'}<ChevronRight size={18} aria-hidden="true"/>{/if}
      </button>
      {#if !selectionMode&&item.type!=='folder'&&allowDownload}<button type="button" class="icon-button shared-row-action" aria-label={'Download '+item.name} title="Download" disabled={downloading} onclick={()=>onDownload([item],'original')}><Download size={18} aria-hidden="true"/></button>{/if}
      {#if !selectionMode&&item.canRemove&&onRemove}<button type="button" class="icon-button shared-row-action" aria-label={'Remove '+item.name} title="Remove my upload" disabled={busy} onclick={()=>remove([item])}><Trash2 size={18} aria-hidden="true"/></button>{/if}
    </article>
  {/each}</div>
</section>{/if}

{#if shown.length}<div class="album-date-groups">{#each groups as group (group.key)}<section id={'shared-group-'+group.key} class="album-date-group">
  {#if group.key!=='all'}<div class="album-group-heading"><button type="button" class="group-date-jump" aria-label={'Jump to date from '+group.label} title="Jump to date" onclick={openDatePicker}><CalendarDays size={14} aria-hidden="true"/></button><h2>{group.label}</h2><span>{group.entries.length} item{group.entries.length===1?'':'s'}</span><input type="date" aria-label={'Jump from '+group.label+' to date'} onchange={event=>void jump(event.currentTarget.value)}/>{#if selectionAllowed}<GroupSelectionCheckbox ids={group.entries.filter(canSelect).map(entry=>entry.id)} {selected} label={group.label} disabled={busy||downloading} onToggle={()=>selected=toggleSectionSelection(selected,group.entries.filter(canSelect).map(entry=>entry.id)).selected}/>{/if}</div>{/if}
  <div class="album-media">{#each group.entries as entry (entry.id)}<div class="album-tile"><MediaCard {entry} square thumbnailPath={thumbnail(byId.get(entry.id)!)} selected={selected.has(entry.id)} selectable={canSelect(entry)} {selectionMode} onDragSelect={dragSelect} onOpen={()=>onOpen(byId.get(entry.id)!)} onSelect={toggle}/></div>{/each}</div>
</section>{/each}</div>
<MobileTimeline bind:this={timeline} target=".album-date-groups" items={ordered.map(entry=>({id:entry.id,stamp:sort==='created'?(entry.capture_time||entry.created):entry.created}))} context={context+':'+sort+':'+direction} hasMore={more} {busy} suspended={suspended||controlsOpen||downloadOpen} chronological={sort==='created'||sort==='uploaded'} {direction} onJump={(value,signal,month)=>jump(value,signal,month)}/>
{:else if media.length}<div class="album-empty"><span><Images size={40} aria-hidden="true"/></span><h3>No {typeChip.toLowerCase()||'media'} here yet.</h3><p>Show everything to see the rest of this collection.</p><button type="button" class="secondary" onclick={()=>fileType=''}>Show everything</button></div>{/if}

{#if !items.length&&!busy}<div class="album-empty"><span><Images size={40} aria-hidden="true"/></span><h3>{empty}</h3></div>{/if}
{#if more}<div class="album-more"><button type="button" class="secondary" disabled={busy} onclick={()=>void onLoadMore()}>{busy?'Loading…':'Load more'}</button></div>{/if}

{#if allowDownload}<ShareDownloadSheet bind:open={downloadOpen} origin={downloadOrigin} count={downloadList.length} photos={downloadList.filter(isPreviewImage).length} more={!downloadChosen&&more} busy={downloading} onPreview={()=>download('fhd')} onOriginal={()=>download('original')}/>{/if}

<style>
  .shared-status{margin:-6px 0 12px;color:var(--muted);font-size:.875rem}
  .shared-rows{margin:0 0 22px}
  .shared-rows-title{display:flex;align-items:center;gap:8px;min-height:44px;margin:0 0 8px;font-size:var(--type-heading);font-weight:600;letter-spacing:-.01em}.shared-rows-title span{color:var(--muted);font-size:.8125rem;font-weight:500}
  /* List: the Files list in one card; Grid: the same rows as cards, as View options Layout chooses. */
  .shared-row-list{display:grid;padding:6px;border-radius:var(--radius-card);background:var(--surface);box-shadow:0 0 0 1px var(--line)}
  .shared-row{display:flex;align-items:center;gap:4px;min-width:0;padding-left:8px;border-radius:18px}
  .shared-row:hover,.shared-row.chosen{background:var(--tint)}
  .shared-pick{display:grid;place-items:center;flex:none;width:44px;height:44px;margin:0 -4px 0 -8px;cursor:pointer}.shared-pick input{width:18px;height:18px;min-height:0;margin:0;accent-color:var(--accent)}
  .shared-open{display:flex;align-items:center;justify-content:flex-start;gap:12px;flex:1;min-width:0;min-height:64px;padding:8px 4px;border:0;background:transparent;color:var(--ink);text-align:left}
  .shared-open>:global(svg:last-child){flex:none;color:var(--muted)}
  .shared-well{display:grid;place-items:center;flex:none;width:48px;height:48px;overflow:hidden;border-radius:var(--radius-well);background:var(--tint);color:var(--accent)}
  .shared-well :global(.thumbnail){width:100%;height:100%}
  .shared-name{display:grid;gap:3px;flex:1;min-width:0}
  .shared-name strong{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-weight:600}
  .shared-name small{color:var(--muted);font-size:.8125rem}
  .shared-row-action{display:grid;place-items:center;flex:none;width:44px;height:44px;min-height:44px;padding:0;color:var(--ink)}
  .shared-open:focus-visible,.shared-row-action:focus-visible{outline:3px solid var(--accent);outline-offset:-3px;border-radius:14px}
  .shared-rows.grid .shared-row-list{grid-template-columns:repeat(auto-fill,minmax(min(100%,240px),1fr));gap:10px;padding:0;background:transparent;box-shadow:none}
  .shared-rows.grid .shared-row{padding:4px 4px 4px 12px;border-radius:20px;background:var(--surface);box-shadow:0 0 0 1px var(--line)}
  .shared-rows.grid .shared-row.chosen{box-shadow:0 0 0 2px var(--accent)}
  @media(max-width:720px){.shared-row-list{margin:0 -4px}}
</style>
