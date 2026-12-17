<script lang="ts">
  import {onMount} from 'svelte';
  import {ChevronRight,FileText} from '@lucide/svelte';
  import {api,bytes,type Share} from './api';
  import Sheet from './shell/Sheet.svelte';
  import Thumbnail from './Thumbnail.svelte';

  type FileItem={id:string;name:string;size:number;mime:string|null};
  export let share:Share;
  export let albumPreview=false;
  let strip:HTMLButtonElement,open=false,files:FileItem[]=[],total:number|null=null,cursor:string|null=null,pending=false,error='',alive=true;
  let retryCursor:string|null=null;
  const kind=(file:FileItem)=>file.mime?.startsWith('image/')?'image':file.mime?.startsWith('video/')?'video':'file';
  async function load(after:string|null=null){
    if(pending)return;
    pending=true;error='';
    try{
      const page=await api('/shares/'+share.id+'/files?limit='+(open?60:4)+(after?'&cursor='+encodeURIComponent(after):''));
      if(!alive)return;
      if(!Array.isArray(page.files))throw Error('Couldn’t load the files in this share.');
      files=after?[...new Map([...files,...page.files].map(file=>[file.id,file])).values()]:page.files;
      if(!after)total=page.total;
      cursor=page.nextCursor;
    }catch(reason){retryCursor=after;error=(reason as Error).message;}
    finally{pending=false;}
  }
  function show(){strip.focus({preventScroll:true});open=true;if(!pending)void load();}
  onMount(()=>{
    const observer=new IntersectionObserver(entries=>{if(entries.some(e=>e.isIntersecting)){observer.disconnect();if(total===null)void load();}},{rootMargin:'100px'});
    observer.observe(strip);return()=>{alive=false;observer.disconnect();};
  });
</script>

{#snippet tile(file:FileItem)}
  {#if kind(file)==='file'}<FileText size={21} aria-hidden="true"/>
  {:else}<Thumbnail path={share.album_id?'/albums/'+share.album_id+'/items/'+file.id+'/thumbnail':'/entries/'+file.id+'/thumbnail'} kind={kind(file)} variant="square"/>{/if}
{/snippet}

<button type="button" class="file-strip" aria-label={'View files in '+share.name} aria-haspopup="dialog" bind:this={strip} onclick={show}>
  {#each files.slice(0,4) as file (file.id)}<span class="sample" title={file.name}>{@render tile(file)}</span>{/each}
  <span class="strip-label">{total===null?'View files':total>4?'+'+(total-4)+' more':total+' '+(total===1?'file':'files')}</span><ChevronRight size={15} aria-hidden="true"/>
</button>
<Sheet readOnly bind:open title={share.name} description={albumPreview?'Album contents visible to you as owner':total===null?'Shared files':total+' shared '+(total===1?'file':'files')} origin={strip} closeLabel="Close shared files">
  {#if files.length}<ul class="contents-grid">{#each files as file (file.id)}<li>
    <div class="tile">{@render tile(file)}</div><strong>{file.name}</strong><small>{bytes(file.size)}</small>
  </li>{/each}</ul>{/if}
  {#if error}<p role="alert">{error}</p><button class="secondary" onclick={()=>load(retryCursor)}>Try again</button>
  {:else if pending}<p role="status">Loading shared files…</p>
  {:else if total===0}<p>{albumPreview?'No files in this album.':'No files in this share.'}</p>
  {:else if cursor}<button class="secondary more" onclick={()=>load(cursor)}>Load more files</button>{/if}
</Sheet>
<style>
  .file-strip{display:inline-flex;align-items:center;gap:4px;min-height:44px;max-width:100%;padding:3px 0;background:transparent;color:var(--accent);font-weight:600}
  .file-strip:hover .strip-label{text-decoration:underline}.strip-label{flex:none;margin-left:4px;font-size:.8125rem}
  .sample,.tile{display:grid;place-items:center;overflow:hidden;background:var(--tint);color:var(--accent)}
  .sample{width:46px;min-width:0;aspect-ratio:1;border-radius:var(--radius-tile)}.tile{width:100%;aspect-ratio:1;border-radius:var(--radius-well)}
  .contents-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(112px,100%),1fr));gap:18px 12px;margin:0;padding:0;list-style:none}
  li{min-width:0}li strong,li small{display:block;overflow-wrap:anywhere}li strong{margin-top:6px;font-size:.875rem}li small{margin-top:2px;color:var(--muted);font-size:.75rem}
  .tile :global(.thumbnail),.sample :global(.thumbnail){height:100%;width:100%;min-height:0;border-radius:inherit}.more{margin:16px 0 0;min-height:44px}
</style>
