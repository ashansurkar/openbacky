<script lang="ts">
  import {onMount,tick} from 'svelte';
  import {ChevronLeft,ChevronRight,Download,Image as ImageIcon,RefreshCw,Video,X,ZoomIn,ZoomOut} from '@lucide/svelte';
  import {api,resource} from './api';
  import {fetchViewerOriginal} from './original-cache';
  import AppDialog from './AppDialog.svelte';
  import Thumbnail from './Thumbnail.svelte';

  export let base:string,allowDownloads:boolean,onClosed:()=>void;
  type Item={id:string;video:boolean};
  let items:Item[]=[],next:string|null=null,selected=-1,busy=false,error='',generation=0;
  $: current=items[selected];
  const file=(item:Item)=>base+'/'+item.id;
  let viewport:HTMLDivElement,zoomed=false,original='',originalError='';
  let loading:AbortController|null=null;
  function clearOriginal(){
    loading?.abort();loading=null;
    if(original)URL.revokeObjectURL(original);
    original='';originalError='';
  }
  function select(index:number){
    clearOriginal();zoomed=false;selected=index;
  }
  async function toggleOriginal(){
    if(original||loading){clearOriginal();return;}
    if(!allowDownloads||!current||current.video)return;
    const request=new AbortController();
    loading=request;originalError='';
    let url='';
    try{
      // Use the existing guest download grant. Never retain an original in the account cache.
      const address=resource(file(current)+'/download','');
      const {bytes}=await fetchViewerOriginal(address,'',request.signal,0,false);
      request.signal.throwIfAborted();
      url=URL.createObjectURL(bytes);
      const photo=new Image();
      photo.src=url;
      await photo.decode();
      if(request.signal.aborted)return;
      original=url;url='';
    }catch{
      if(!request.signal.aborted)originalError='Couldn’t display the original. Try again or download it instead.';
    }finally{
      if(url)URL.revokeObjectURL(url);
      if(loading===request)loading=null;
    }
  }
  async function toggleZoom(event:MouseEvent){
    const area=viewport,bounds=area.getBoundingClientRect();
    const x=event.detail?event.clientX-bounds.left:bounds.width/2;
    const y=event.detail?event.clientY-bounds.top:bounds.height/2;
    zoomed=!zoomed;
    await tick();
    area.scrollTo(zoomed?2*x-bounds.width/2:0,zoomed?2*y-bounds.height/2:0);
  }
  export async function refresh(more=false){
    const request=++generation;
    busy=true;error='';
    try{
      const page=await api(base+(more&&next?'?before='+encodeURIComponent(next):''));
      if(request!==generation)return;
      if(!more)select(-1);
      items=more?[...items,...page.items]:page.items;
      next=page.next;
    }catch(reason){
      if(request!==generation)return;
      if([401,403,404,410].includes((reason as {status:number}).status)){onClosed();return;}
      error='Couldn’t load the gallery. Try refreshing it.';
    }finally{if(request===generation)busy=false;}
  }
  onMount(()=>{void refresh();return()=>{generation++;clearOriginal();};});
</script>

<section aria-label="Guest gallery">
  <header>
    <h2>Guest gallery</h2>
    <button type="button" class="secondary" disabled={busy} aria-busy={busy} onclick={()=>refresh()}><RefreshCw size={16} aria-hidden="true"/>Refresh</button>
  </header>
  {#if error}<p role="alert">{error}</p>{/if}
  {#if !items.length&&!error}
    <p role="status">{busy?'Loading gallery…':'Photos and video previews will appear here as guests upload them.'}</p>
  {/if}
  <div class="grid">
    {#each items as item,i (item.id)}
      <button type="button" class="tile" aria-label={'Open '+(item.video?'video preview ':'photo ')+(i+1)} onclick={()=>select(i)}>
        <Thumbnail path={file(item)+'/thumbnail'} variant="square" kind={item.video?'video':'image'}/>
        {#if item.video}<span class="video"><Video size={16} aria-hidden="true"/></span>{/if}
      </button>
    {/each}
  </div>
  {#if next}<button type="button" class="secondary more" disabled={busy} onclick={()=>refresh(true)}>Show more</button>{/if}
</section>
{#if current}
  <AppDialog open={true} label="Guest preview" onOpenChange={open=>{if(!open)select(-1);}}>
    <div class="modal-title">
      <h2 aria-live="polite">{current.video?'Video preview':'Photo'} {selected+1}</h2>
      {#if allowDownloads&&!current.video}
        <button type="button" class="quality" aria-busy={!!loading} onclick={toggleOriginal}>
          <ImageIcon size={16} aria-hidden="true"/>{loading?'Cancel loading':original?'Show preview':'View original'}
        </button>
      {/if}
      <button type="button" class="icon-button" aria-label="Close preview" onclick={()=>select(-1)}><X size={20} aria-hidden="true"/></button>
    </div>
    <div class="preview">
      {#key current.id}
        {#if current.video}
          <Thumbnail path={file(current)+'/thumbnail'} variant="viewer" kind="video"/>
        {:else}
          <div class="photo">
            <div class="viewport" bind:this={viewport}>
              <button type="button" class="image" class:zoomed aria-label={zoomed?'Zoom out':'Zoom in'} onclick={toggleZoom}>
                <Thumbnail path={file(current)+'/thumbnail'} variant="viewer" kind="image"/>
                {#if original}<img class="original" src={original} alt="Full resolution original" draggable="false"/>{/if}
              </button>
            </div>
            <span class="zoom" aria-hidden="true">{#if zoomed}<ZoomOut size={18}/>{:else}<ZoomIn size={18}/>{/if}</span>
          </div>
          {#if originalError}<p role="alert">{originalError}</p>{/if}
        {/if}
      {/key}
      <div class="actions">
        <button type="button" class="secondary" aria-label="Previous item" disabled={selected<=0} onclick={()=>select(selected-1)}><ChevronLeft aria-hidden="true"/></button>
        {#if allowDownloads}
          <a class="secondary" download href={resource(file(current)+'/download','')}><Download size={16} aria-hidden="true"/>Download original</a>
        {/if}
        <button type="button" class="secondary" aria-label="Next item" disabled={selected>=items.length-1} onclick={()=>select(selected+1)}><ChevronRight aria-hidden="true"/></button>
      </div>
    </div>
  </AppDialog>
{/if}

<style>
  section{border-top:1px solid var(--line);margin-top:1.5rem;padding-top:1rem}
  header,.actions{display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap}
  h2{margin:0;font-size:1.125rem}
  p{color:var(--muted);line-height:1.5}
  .grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:6px;margin-top:1rem}
  .tile{display:block;position:relative;aspect-ratio:1;width:100%;padding:0;border:0;overflow:hidden;border-radius:10px;background:var(--bg);cursor:pointer}
  .tile:focus-visible{outline:3px solid var(--accent);outline-offset:2px}
  .video{position:absolute;bottom:6px;left:6px;display:flex;border-radius:6px;background:#000a;color:white;padding:4px}
  .more{margin:1rem auto;display:flex}
  .preview{padding:0 1rem 1rem;min-height:0;overflow:auto}
  .quality{display:inline-flex;align-items:center;gap:6px;padding:0 .25rem;margin-left:auto;min-height:44px;color:var(--accent);border:0;background:none;font:inherit;font-weight:650;cursor:pointer}
  .quality:hover{text-decoration:underline}
  .photo{position:relative}
  .viewport{height:min(60dvh,650px);border-radius:9px;overflow:auto;overscroll-behavior:contain;background:var(--surface-raised)}
  .image{position:relative;display:block;width:100%;height:100%;padding:0;border:0;border-radius:0;background:none;cursor:zoom-in}
  .image.zoomed{width:200%;height:200%;cursor:zoom-out}
  .image :global(.thumbnail.large){width:100%;height:100%;min-height:0;max-height:none;border-radius:0}
  .original{position:absolute;inset:0;width:100%;height:100%;object-fit:contain;background:var(--surface-raised)}
  .zoom{position:absolute;bottom:10px;right:10px;pointer-events:none;display:grid;place-items:center;width:32px;height:32px;border-radius:50%;color:white;background:rgb(0 0 0 / .65)}
  .viewport:focus-within{outline:2px solid var(--accent);outline-offset:2px}
  .actions{margin-top:1rem}
  .actions button{padding:0;min-width:44px;min-height:44px}
  .actions a{display:inline-flex;align-items:center;gap:6px;text-decoration:none}
  @media(max-width:380px){.actions a{order:3;flex-basis:100%;justify-content:center}}
</style>
