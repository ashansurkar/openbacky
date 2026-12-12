<script lang="ts">
  // A public link (/s/<token>): an album, a folder, one file or a hidden collection, drawn as the app
  // draws them. It shows only what the link's API returns and offers downloads only where the link does.
  import {onMount,tick} from 'svelte';
  import {Capacitor} from '@capacitor/core';
  import {Download,Eye,File as FileIcon,Link2Off,LockKeyhole} from '@lucide/svelte';
  import {focusDialog,trapFocus} from './dialog';
  import {bytes,date,type Entry} from './api';
  import MediaViewer from './MediaViewer.svelte';
  import Thumbnail from './Thumbnail.svelte';
  import ContentSkeleton from './ContentSkeleton.svelte';
  import PublicPage from './PublicPage.svelte';
  import SharedCollection,{type SharedItem} from './SharedCollection.svelte';
  import {downloadFiles,remainingItems} from './collection-downloads';
  import {albumCountLine,albumHeroCover} from './album-hero';
  let {token}:{token:string}=$props();
  let base=$derived('/api/public/'+token);
  let data=$state<any>(null),error=$state(''),password=$state(''),locked=$state(false),busy=$state(false),downloading=$state(false),preview=$state<any>(null),entry=$state(''),trail=$state<{id:string;name:string}[]>([]),native=$state(false),ordered=$state<(Entry&SharedItem)[]>([]);
  let collection=$derived(!!data&&(data.type==='folder'||data.type==='album'));
  let items=$derived((data?.entries||[]) as SharedItem[]);
  // Anonymity (user decision): "Shared with you" and the expiry, never who shared.
  let until=$derived(data?.expires?' · Until '+date(data.expires):'');
  let cover=$derived(data?.type==='album'&&!trail.length?albumHeroCover(data,id=>'/public/'+token+'/thumbnail?entry='+id):null);
  let title=$derived(locked?'A little privacy.':data?data.name:!busy&&error?'Link unavailable':'Shared with you');
  let detail=$derived(locked?'Shared with you':collection?albumCountLine({count:items.length,more:!!data.nextCursor,received:true})+until:data?'Shared with you'+until:'');
  let parent=$derived(trail.at(-1));
  let position=$derived(preview?ordered.findIndex(item=>item.id===preview.id):-1);
  // A collection that is still filling (Send as link): say so and look again every few seconds.
  let arriving=$derived(!!data?.arriving&&data?.type==='album'&&!trail.length);
  const ARRIVAL_POLL_MS=5000,ARRIVAL_POLL_LIMIT_MS=30*60*1000;

  async function load(id='',more=false){busy=true;error='';try{const response=await fetch(base+'?'+new URLSearchParams({...(id?{entry:id}:{}),...(more&&data?.nextCursor?{cursor:data.nextCursor}:{})}));const value=await response.json();locked=response.status===401;if(!response.ok){data=null;preview=null;trail=[];if(locked)return;throw Error(value.error);}data=more?{...value,entries:[...data.entries,...value.entries]}:value;entry=id;}catch(reason){error=(reason as Error).message;}finally{busy=false;}}
  async function completeCollection(){if(busy||!data?.nextCursor)return;const previous=data;busy=true;try{const all=await remainingItems(base+'?entry='+encodeURIComponent(entry),data.entries,data.nextCursor);if(data===previous)data={...data,entries:all,nextCursor:null};}catch(reason){error=(reason as Error).message;}finally{busy=false;}}
  async function download(list:SharedItem[]|null,quality:'fhd'|'original'){if(downloading||!data?.allowDownload)return;downloading=true;error='';try{const files=list||await remainingItems(base+'?entry='+encodeURIComponent(entry),items,data.nextCursor);await downloadFiles(files,quality,item=>base+'/download?entry='+item.id);}catch(reason){error=(reason as Error).message;}finally{downloading=false;}}
  async function unlock(event:SubmitEvent){event.preventDefault();busy=true;try{const response=await fetch(base+'/unlock',{method:'POST',headers:{'X-Openbacky':'1','Content-Type':'application/json'},body:JSON.stringify({password})});if(!response.ok)throw Error((await response.json()).error);password='';await load();}catch(reason){error=(reason as Error).message;}finally{busy=false;}}
  function open(item:SharedItem){if(item.type==='folder'){trail=[...trail,{id:data.id,name:data.name}];void load(item.id);}else preview=item;}
  function up(){const previous=trail.at(-1);if(!previous||busy)return;trail=trail.slice(0,-1);void load(previous.id);}
  async function adjacentPreview(direction:-1|1){const current=preview?.id;let index=ordered.findIndex(item=>item.id===current),next=ordered[index+direction];while(!next&&direction===1&&data?.nextCursor){const cursor=data.nextCursor;await load(entry,true);await tick();index=ordered.findIndex(item=>item.id===current);next=ordered[index+1];if(cursor===data?.nextCursor)break;}if(next&&preview?.id===current)preview=next;}
  async function refreshArrivals(){
    if(!arriving||busy||preview||document.visibilityState!=='visible')return;
    try{
      const response=await fetch(base);if(!response.ok)return;const value=await response.json();
      // Replace only a listing that has not loaded further pages; a Send-as-link collection fits on one page.
      if(!data||trail.length||entry)return;
      data=data.entries.length<=value.entries.length?value:{...data,arriving:value.arriving};
    }catch{/* the next look may succeed */}
  }
  onMount(()=>{
    native=Capacitor.isNativePlatform();void load();
    const started=Date.now(),timer=setInterval(()=>{if(Date.now()-started>ARRIVAL_POLL_LIMIT_MS)clearInterval(timer);else void refreshArrivals();},ARRIVAL_POLL_MS);
    return ()=>clearInterval(timer);
  });
</script>

<PublicPage {title} {detail} {cover} back={parent?{label:'Back to '+parent.name,onBack:up}:null} showAndroid={!!data&&!native} invitation={!!data}>
  {#if locked}<section class="public-state">
    <span class="public-state-icon"><LockKeyhole size={26} aria-hidden="true"/></span>
    <p>Enter the password provided with this link.</p>
    <form onsubmit={unlock}><label>Link password<input type="password" bind:value={password} required maxlength={1024} autocomplete="current-password"/></label><button class="primary wide" disabled={busy}>Open shared content</button></form>
    {#if error}<div class="error" role="alert">{error}</div>{/if}
  </section>
  {:else if data&&collection}
    {#if error}<div class="error" role="alert">{error}</div>{/if}
    {#if arriving&&items.length}<p class="field-help public-note" role="status">More photos are on the way. This page updates by itself.</p>{/if}
    <SharedCollection {items} thumbnail={item=>'/public/'+token+'/thumbnail?entry='+item.id} allowDownload={!!data.allowDownload} more={!!data.nextCursor} {busy} {downloading} suspended={!!preview} context={entry} label={data.type==='album'?'Shared album actions':'Shared folder actions'} empty={data.type==='album'?(arriving?'Photos are on the way. This page updates by itself.':'This album has no shared items yet.'):'This folder has no shared items.'} onOpen={open} onLoadMore={()=>load(entry,true)} onComplete={completeCollection} onDownload={download} bind:ordered/>
    {#if !data.allowDownload}<p class="field-help public-note">The owner has turned off downloads. Previewing still sends media to your browser.</p>{/if}
  {:else if data}
    <section class="public-state public-file">
      {#if data.kind}<button type="button" class="public-file-preview" aria-label={'Preview '+data.name} onclick={()=>preview=data}><Thumbnail path={'/public/'+token+'/thumbnail?entry='+data.id} kind={data.kind}/></button>{:else}<span class="public-state-icon"><FileIcon size={26} aria-hidden="true"/></span>{/if}
      <p class="public-file-meta"><strong>{data.name}</strong><span>{bytes(data.size)}</span></p>
      <div class="public-file-actions">{#if data.kind}<button class="secondary" onclick={()=>preview=data}><Eye size={18} aria-hidden="true"/>Preview</button>{/if}{#if data.allowDownload}<a class="button primary" href={base+'/download?entry='+data.id} data-sveltekit-reload><Download size={18} aria-hidden="true"/>Download file</a>{/if}</div>
      {#if !data.allowDownload}<p class="field-help">The owner has turned off downloads. Previewing still sends media to your browser.</p>{/if}
      {#if error}<div class="error" role="alert">{error}</div>{/if}
    </section>
  {:else if busy}<ContentSkeleton mode="media" label="Opening shared content…"/>
  {:else if error}<section class="public-state">
    <span class="public-state-icon"><Link2Off size={26} aria-hidden="true"/></span>
    <p class="public-state-lead" role="alert">{error}</p>
    <p>Ask the person who shared it for a new link.</p>
  </section>{/if}
</PublicPage>

{#if preview}{#if preview.kind}<MediaViewer entry={preview} basePath={'/public/'+token} query={'entry='+preview.id} allowDownload={!!data?.allowDownload} onPrevious={position>0?()=>void adjacentPreview(-1):undefined} onNext={position>=0&&(position<ordered.length-1||!!data?.nextCursor)?()=>adjacentPreview(1):undefined} onClose={()=>preview=null}/>{:else}<div class="modal-backdrop" role="presentation"><div class="modal share-file-modal" role="dialog" aria-modal="true" aria-label="Shared file" tabindex="-1" use:focusDialog={()=>preview=null} onkeydown={(event:KeyboardEvent)=>{trapFocus(event);if(event.key==='Escape')preview=null;}}><h2>{preview.name}</h2><p>No preview is available for this file.</p>{#if data?.allowDownload}<a class="button primary" href={base+'/download?entry='+preview.id} data-sveltekit-reload>Download file</a>{/if}<button class="secondary" onclick={()=>preview=null}>Close</button></div></div>{/if}{/if}

<style>
  .public-note{margin-top:20px}
  .public-file{gap:14px}
  .public-file-preview{display:block;width:100%;aspect-ratio:4/3;max-height:min(56vh,440px);padding:0;overflow:hidden;border-radius:20px;background:var(--tint)}
  .public-file-preview :global(.thumbnail){width:100%;height:100%}
  .public-file-preview:focus-visible{outline:3px solid var(--accent);outline-offset:2px}
  .public-file-meta{display:grid;gap:4px;margin:0}.public-file-meta strong{font-size:1.0625rem;font-weight:650;overflow-wrap:anywhere}.public-file-meta span{color:var(--muted);font-size:.875rem}
  .public-file-actions{display:flex;flex-wrap:wrap;gap:8px}.public-file-actions>*{flex:1 1 10rem}
</style>
