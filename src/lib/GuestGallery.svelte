<script lang="ts">
  import {onMount} from 'svelte';
  import {ChevronLeft,ChevronRight,Download,RefreshCw,Video,X} from '@lucide/svelte';
  import {api,resource} from './api';
  import AppDialog from './AppDialog.svelte';
  import Thumbnail from './Thumbnail.svelte';

  export let base:string,allowDownloads:boolean,onClosed:()=>void;
  type Item={id:string;video:boolean};
  let items:Item[]=[],next:string|null=null,selected=-1,busy=false,error='',generation=0;
  $: current=items[selected];
  const file=(item:Item)=>base+'/'+item.id;
  export async function refresh(more=false){
    const request=++generation;
    busy=true;error='';
    try{
      const page=await api(base+(more&&next?'?before='+encodeURIComponent(next):''));
      if(request!==generation)return;
      if(!more)selected=-1;
      items=more?[...items,...page.items]:page.items;
      next=page.next;
    }catch(reason){
      if(request!==generation)return;
      if([401,403,404,410].includes((reason as {status:number}).status)){onClosed();return;}
      error='Couldn’t load the gallery. Try refreshing it.';
    }finally{if(request===generation)busy=false;}
  }
  onMount(()=>{void refresh();return()=>{generation++;};});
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
      <button type="button" class="tile" aria-label={'Open '+(item.video?'video preview ':'photo ')+(i+1)} onclick={()=>selected=i}>
        <Thumbnail path={file(item)+'/thumbnail'} variant="square" kind={item.video?'video':'image'}/>
        {#if item.video}<span class="video"><Video size={16} aria-hidden="true"/></span>{/if}
      </button>
    {/each}
  </div>
  {#if next}<button type="button" class="secondary more" disabled={busy} onclick={()=>refresh(true)}>Show more</button>{/if}
</section>
{#if current}
  <AppDialog open={true} label="Guest preview" onOpenChange={open=>{if(!open)selected=-1;}}>
    <div class="modal-title">
      <h2 aria-live="polite">{current.video?'Video preview':'Photo'} {selected+1}</h2>
      <button type="button" class="icon-button" aria-label="Close preview" onclick={()=>selected=-1}><X size={20} aria-hidden="true"/></button>
    </div>
    <div class="preview">
      {#key current.id}
        <Thumbnail path={file(current)+'/thumbnail'} variant="viewer" kind={current.video?'video':'image'}/>
      {/key}
      <div class="actions">
        <button type="button" class="secondary" aria-label="Previous item" disabled={selected<=0} onclick={()=>selected--}><ChevronLeft aria-hidden="true"/></button>
        {#if allowDownloads}
          <a class="secondary" download href={resource(file(current)+'/download','')}><Download size={16} aria-hidden="true"/>Download original</a>
        {/if}
        <button type="button" class="secondary" aria-label="Next item" disabled={selected>=items.length-1} onclick={()=>selected++}><ChevronRight aria-hidden="true"/></button>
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
  .actions{margin-top:1rem}
  .actions button{padding:0;min-width:44px;min-height:44px}
  .actions a{display:inline-flex;align-items:center;gap:6px;text-decoration:none}
  @media(max-width:380px){.actions a{order:3;flex-basis:100%;justify-content:center}}
</style>
