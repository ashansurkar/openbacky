<script lang="ts">
  import {onMount,onDestroy} from 'svelte';
  import {api,resource} from './api';
  import {sha256Hex} from './sha256';
  import {finishUpload} from './upload-finish';
  import {fetchUploadChunk} from './upload-retry';
  import {cardPartSize,folderFiles,maxCardFiles,readSource,type Inventory,type SourceFile} from './studio-card';
  export let base:string;
  let data:Inventory|null=null,busy=false,error='',progress='',picker:HTMLInputElement;
  const controller=new AbortController();
  async function refresh(){data=await api(base);}
  onDestroy(()=>controller.abort());
  onMount(async()=>{try{
    const key=location.hash.slice(1);
    if(key){await api(base+'/join','POST',{key});history.replaceState(null,'',location.pathname+location.search);}
    await refresh();
  }catch(e){error=(e as Error).message;}});
  async function send(input:HTMLInputElement){
    const local=folderFiles(input.files||[]);input.value='';error='';busy=true;
    try{
      if(!local.size||local.size>maxCardFiles)throw Error('Choose a folder containing 1–2,000 files.');
      const inventory:SourceFile[]=[];
      for(const [path,file] of local){controller.signal.throwIfAborted();progress='Reading source '+(inventory.length+1)+' of '+local.size+' · '+path;inventory.push(await readSource(path,file));}
      const registered:Inventory=await api(base+'/manifest','POST',{files:inventory});data=registered;
      let received=registered.card.received;
      for(const item of registered.files){
        if(item.received)continue;
        const file=local.get(item.path)!;
        controller.signal.throwIfAborted();
        const endpoint=base+'/uploads/'+item.id;
        let session=await api(base+'/uploads','POST',{id:item.id});
        while(session.offset<item.size){
          const offset=session.offset,part=file.slice(offset,offset+cardPartSize),checksum=await sha256Hex(part);
          progress='Sending '+(received+1)+' of '+local.size+' · '+item.path;
          if(checksum!==item.parts[offset/cardPartSize])throw Error('Source file changed during upload: '+item.path);
          const res=await fetchUploadChunk(()=>fetch(resource(endpoint),{method:'PATCH',signal:controller.signal,headers:{'X-Openbacky':'1','Upload-Offset':String(offset),'Upload-Checksum':checksum},body:part}),{signal:controller.signal});
          session=await res.json();if(!res.ok)throw Error(session.error||'Transfer interrupted.');
        }
        await finishUpload(base+'/uploads',item.id,{signal:controller.signal});received++;
      }
      await refresh();
    }catch(e){error=(e as Error).message;try{await refresh();}catch{/* Preserve the transfer error when offline. */}}
    finally{busy=false;progress='';}
  }
</script>
<svelte:head><meta name="referrer" content="no-referrer"/><meta name="robots" content="noindex,nofollow"/></svelte:head>
<main class="crew"><article><small>openBacky · Photographer handoff <span class="beta-tag">Beta</span></small>
{#if data}<h1>{data.card.label}</h1><p>{data.card.photographer}</p>
  {#if data.card.verified}<h2>Studio copy verified</h2><p>All {data.card.total} source files matched the studio’s saved copy on {new Date(data.card.verified).toLocaleString()}.</p>
  {:else if data.files.some(f=>f.removed)}<h2>Studio action needed</h2><p>The studio removed a previously received original. Ask the organiser to restore it or issue a new card link.</p>
  {:else if data.card.total&&data.card.received===data.card.total}<h2>Card delivered</h2><p>All {data.card.total} files arrived. Waiting for the studio to verify its saved copy.</p>
  {:else}<p>Choose the card folder with its original subfolders, RAW files and sidecars. To resume, choose the same folder again.</p>
    <input class="picker" type="file" webkitdirectory multiple aria-label="Choose camera card folder" bind:this={picker} onchange={e=>void send(e.currentTarget)}/>
    <button class="primary" disabled={busy} onclick={()=>picker.click()}>{data.card.total?'Resume card upload':'Choose card folder'}</button>
  {/if}
  {#if data.card.total}<p>{data.card.received} of {data.card.total} files received</p>{/if}
  <button class="secondary" disabled={busy} onclick={async()=>{try{await refresh();error='';}catch(e){error=(e as Error).message;}}}>Refresh status</button>
{:else}<h1>Photographer handoff</h1>{#if !error}<p>Opening camera card…</p>{/if}{/if}
{#if progress}<p role="status">{progress}</p>{/if}{#if error}<p role="alert" class="error">{error}</p>{/if}
</article></main>
<style>.crew{min-height:100dvh;display:grid;justify-items:center;align-content:start;padding:clamp(2rem,8vh,6rem) 1.25rem;background:var(--surface);color:var(--ink)}article{width:min(100%,34rem);overflow-wrap:anywhere}small{font-weight:650}h1{font-size:clamp(2rem,6vw,3.5rem);line-height:1.08;margin:1.5rem 0 .5rem}p{line-height:1.55}.picker{display:none}button{margin:.3rem .5rem .3rem 0}</style>
