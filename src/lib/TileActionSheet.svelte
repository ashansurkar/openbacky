<script lang="ts">
  // The long-press sheet (and every tile's accessible More actions): one photo's
  // actions in a shell Sheet that grows out of the tile. Each action is offered only
  // when its callback is given, so the page gates them exactly like the old tile menu.
  import {tick} from 'svelte';
  import {Star,Share2,ImagePlus,FolderInput,Copy,Pencil,Download,Info,Trash2} from '@lucide/svelte';
  import Sheet from './shell/Sheet.svelte';
  import Thumbnail from './Thumbnail.svelte';
  import {api,bytes,type Entry} from './api';

  type Action=(()=>void)|undefined;
  let {open=$bindable(false),entry,origin=null,thumbnailPath='',spaceId='',favouritePath='',downloadHref='',removeLabel='Move to Trash',onFavourite=()=>{},onShare,onAlbum,onMove,onCopy,onRename,onDetails,onRemove,onDownload=()=>{},onError=()=>{}}:{
    open?:boolean;entry:Entry|null;origin?:HTMLElement|null;thumbnailPath?:string;spaceId?:string;favouritePath?:string;downloadHref?:string;removeLabel?:string;
    onFavourite?:(entry:Entry,value:boolean)=>void;onShare?:Action;onAlbum?:Action;onMove?:Action;onCopy?:Action;onRename?:Action;onDetails?:Action;onRemove?:Action;onDownload?:()=>void;onError?:(message:string)=>void;
  }=$props();

  let favourite=$state(false),busy=$state(false),popped=$state(false),moveChoice=$state(false),shownId='';
  $effect(()=>{if(entry&&entry.id!==shownId){shownId=entry.id;favourite=!!entry.favourite;moveChoice=false;popped=false;}});
  let kind=$derived(entry?.preview_kind==='video'?'Video':entry?.preview_kind==='image'?'Photo':'File');
  let meta=$derived(entry?[kind,new Date(entry.capture_time??entry.created).toLocaleDateString(undefined,{day:'numeric',month:'short',year:'numeric'}),bytes(entry.size)].join(' · '):'');

  /** Closes the sheet first, so its dialog never competes with the one the action opens. */
  async function run(action:Action){if(!action)return;open=false;await tick();action();}
  async function toggleFavourite(){
    if(!entry||!favouritePath||busy)return;
    const current=entry;busy=true;
    try{const result=await api(favouritePath,favourite?'DELETE':'PUT',{});favourite=!!result.favourite;onFavourite(current,favourite);if(favourite){popped=false;await tick();popped=true;}}
    catch(error){onError((error as Error).message);}
    finally{busy=false;}
  }
</script>

<Sheet bind:open title={entry?.name||'Photo'} description={meta} {origin} className="tile-action-sheet" closeLabel="Close photo actions">
  {#if entry}
    {#if thumbnailPath}<div class="tile-sheet-preview" aria-hidden="true"><Thumbnail path={thumbnailPath} {spaceId} kind={entry.preview_kind||undefined} focalX={entry.focal_x} focalY={entry.focal_y}/></div>{/if}
    <div class="tile-sheet-quick">
      {#if favouritePath}<button type="button" class="tile-sheet-favourite" class:chosen={favourite} class:popped aria-pressed={favourite} disabled={busy} onclick={toggleFavourite}><Star size={22} fill={favourite?'currentColor':'none'}/><span>Favourite</span></button>{/if}
      {#if onShare}<button type="button" onclick={()=>run(onShare)}><Share2 size={22}/><span>Share</span></button>{/if}
      {#if onAlbum}<button type="button" onclick={()=>run(onAlbum)}><ImagePlus size={22}/><span>Add to album</span></button>{/if}
    </div>
    <div class="tile-sheet-list">
      {#if onMove||onCopy}<button type="button" aria-expanded={onMove&&onCopy?moveChoice:undefined} onclick={()=>{if(onMove&&onCopy)moveChoice=!moveChoice;else void run(onMove||onCopy);}}><FolderInput size={20}/><span>{onMove&&onCopy?'Move or copy':onMove?'Move':'Copy'}</span></button>
        {#if moveChoice&&onMove&&onCopy}<div class="tile-sheet-choice" role="group" aria-label="Move or copy"><button type="button" class="secondary" onclick={()=>run(onMove)}><FolderInput size={18}/>Move to a folder</button><button type="button" class="secondary" onclick={()=>run(onCopy)}><Copy size={18}/>Copy to a folder</button></div>{/if}
      {/if}
      {#if onRename}<button type="button" onclick={()=>run(onRename)}><Pencil size={20}/><span>Rename</span></button>{/if}
      {#if downloadHref}<a href={downloadHref} download={entry.name} data-sveltekit-reload onclick={()=>{open=false;onDownload();}}><Download size={20}/><span>Download</span></a>{/if}
      {#if onDetails}<button type="button" onclick={()=>run(onDetails)}><Info size={20}/><span>Details</span></button>{/if}
      {#if onRemove}<button type="button" class="destructive" onclick={()=>run(onRemove)}><Trash2 size={20}/><span>{removeLabel}</span></button>{/if}
    </div>
  {/if}
</Sheet>

<style>
  /* The thumbnail sits beside the title. It is placed against the sheet itself (the header
     is outside the scrolling body), just below the grip, so it never scrolls away. */
  :global(.tile-action-sheet .shell-sheet-header){min-height:60px;padding-left:76px}
  :global(.tile-action-sheet .shell-sheet-title){overflow-wrap:anywhere;font-size:1.125rem}
  .tile-sheet-preview{position:absolute;left:20px;top:28px;width:60px;height:60px;overflow:hidden;border-radius:16px;background:var(--bg)}
  .tile-sheet-preview :global(.thumbnail img){width:100%;height:100%;object-fit:cover}
  .tile-sheet-quick{display:grid;grid-template-columns:repeat(auto-fit,minmax(0,1fr));gap:8px;margin:4px 0 10px}
  .tile-sheet-quick button{display:flex;flex-direction:column;align-items:center;gap:6px;min-height:72px;padding:12px 4px;border-radius:20px;background:var(--tint);color:var(--accent);font-size:.875rem;font-weight:650}
  .tile-sheet-favourite{position:relative}.tile-sheet-favourite.chosen :global(svg){fill:var(--signal);stroke:var(--on-signal);paint-order:stroke}
  .tile-sheet-list{display:grid;padding:2px 14px;border-radius:20px;background:var(--bg)}
  .tile-sheet-list>button,.tile-sheet-list>a{display:flex;align-items:center;justify-content:flex-start;gap:14px;min-height:52px;padding:0;color:var(--ink);font-size:1rem;font-weight:500;text-decoration:none;text-align:left}
  .tile-sheet-list>:is(button,a,div)+:is(button,a,div){border-top:1px solid var(--line)}
  .tile-sheet-list .destructive{color:var(--danger)}
  .tile-sheet-choice{display:flex;flex-wrap:wrap;gap:8px;padding:10px 0}
  .tile-sheet-choice button{flex:1 1 140px}
  @media(prefers-reduced-motion:no-preference){
    .popped :global(svg){animation:sheet-star-pop var(--spring-reward-duration,.6s) var(--spring-reward,ease-out)}
    .popped::after{content:'';position:absolute;left:50%;top:22px;width:34px;height:34px;margin:-17px 0 0 -17px;border-radius:50%;box-shadow:0 -16px 0 -13px var(--signal),11px -11px 0 -13px var(--signal),16px 0 0 -13px var(--signal),11px 11px 0 -13px var(--signal),0 16px 0 -13px var(--signal),-11px 11px 0 -13px var(--signal),-16px 0 0 -13px var(--signal),-11px -11px 0 -13px var(--signal);pointer-events:none;animation:sheet-star-burst 520ms var(--spring-fade,ease-out) both}
    .tile-sheet-quick button,.tile-sheet-list>*{animation:sheet-item-in var(--spring-space-fast-duration,.35s) var(--spring-space-fast,ease-out) both}
    .tile-sheet-quick button:nth-child(2){animation-delay:30ms}.tile-sheet-quick button:nth-child(3){animation-delay:60ms}.tile-sheet-list>*{animation-delay:80ms}
  }
  @keyframes sheet-star-pop{0%{transform:scale(.6) rotate(-20deg)}100%{transform:none}}
  @keyframes sheet-star-burst{from{opacity:1;transform:scale(.5)}to{opacity:0;transform:scale(1.5)}}
  @keyframes sheet-item-in{from{opacity:0;transform:translateY(8px)}}
</style>
