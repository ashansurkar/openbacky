<script lang="ts">
  import {onMount} from 'svelte';
  import GuestGallerySettings from './GuestGallerySettings.svelte';
  import GuestGalleryOptions from './GuestGalleryOptions.svelte';
  import StudioManager from './StudioManager.svelte';
  import AppDialog from './AppDialog.svelte';
  import {api,bytes} from './api';
  import {eventLink} from './event-links';
  import {X} from '@lucide/svelte';
  export let albumId:string, albumTitle:string, onClose:()=>void;
  type EventInfo={title:string;closes:number;count:number;collectionId:string;revision:number;uploadCount:number;gallery?:{id:string;allowDownloads:boolean};remaining:number;received:number|null;collectKey:string;albumKey:string|null};
  let sharedGallery=false,allowDownloads=false,now=Date.now();
  let event:EventInfo|null=null,title=albumTitle,deadline='',busy=true,error='',notice='';
  const localTime=(n:number)=>new Date(n-new Date(n).getTimezoneOffset()*60000).toISOString().slice(0,16);
  deadline=localTime(Date.now()+7*86400000);
  const path='/albums/'+albumId+'/event';
  async function refresh(action?:string){
    busy=true;error='';notice='';fallback='';
    try{const result=action?await api(path,'POST',{action,title,closes:new Date(deadline).getTime(),...(action==='extend'||action==='close'?{collectionId:event?.collectionId}:action==='setup'?{createOnly:true,sharedGallery,allowDownloads:sharedGallery&&allowDownloads}:{})}):await api(path);
      now=Date.now();event=result.event;if(event){sharedGallery=false;allowDownloads=false;title=event.title;deadline=localTime(event.closes);}
      if(action)notice=action==='publish'?'Album ready to share.':action==='withdraw'?'Album link withdrawn.':'Collection updated.';
    }catch(e){error=(e as Error).message;}finally{busy=false;}
  }
  async function copy(url:string){try{await navigator.clipboard.writeText(url);notice='Link copied.';}catch{notice='Select and copy the link below.';fallback=url;}}
  let fallback='';
  onMount(()=>{void refresh();const timer=setInterval(()=>now=Date.now(),1000);return()=>clearInterval(timer);});
</script>
<AppDialog open={true} labelledBy="event-settings-title" onOpenChange={open=>{if(!open)onClose();}}>
  <div class="modal-title"><h2 id="event-settings-title">Event collection <span class="beta-tag">Beta</span></h2><button class="icon-button" aria-label="Close event collection" onclick={onClose}><X size={20}/></button></div>
  <section class="event-settings" aria-busy={busy}>
    <form onsubmit={e=>{e.preventDefault();void refresh(event&&event.closes>now?'extend':'setup');}}>
      <label>Event name<input name="eventName" autocomplete="off" required maxlength="160" bind:value={title}/></label>
      <label>Guests can upload until<input name="deadline" type="datetime-local" required bind:value={deadline}/></label>
      {#if !busy&&(!event||event.closes<=now)}<GuestGalleryOptions bind:sharedGallery bind:allowDownloads disabled={busy}/>{/if}
      <button class="primary" disabled={busy}>{event&&event.closes>now?'Save collection settings':'Create guest link'}</button>
    </form>
    {#if event}
      <section><h3>Guest collection</h3><p>{event.count} items in the album · {bytes(event.remaining)} available for guest uploads</p>
        {#if event.closes>now}
          <GuestGallerySettings {path} {event} bind:busy onUpdated={latest=>{event=latest;notice='Visibility updated. Your link and QR code are unchanged.';}}/>
        {/if}
        <div class="actions"><a class="secondary" target="_blank" rel="noopener noreferrer" href={eventLink(location.origin,albumId,'card',event.collectKey)}>Print QR sign</a>
          <a target="_blank" rel="noopener noreferrer" href={eventLink(location.origin,albumId,'collect',event.collectKey)}>Test as a guest</a>
          <button class="secondary" onclick={()=>copy(eventLink(location.origin,albumId,'collect',event!.collectKey))}>Copy guest link</button>
          {#if event.closes>now}<button class="secondary" disabled={busy} onclick={()=>refresh('close')}>Close uploads</button>{:else}<span>Uploads closed</span>{/if}
        </div></section>
      <section><h3>Offline album</h3><p>Review the photos and videos before publishing. Anyone with the album link can download the originals in album order.</p>
        {#if event.albumKey}<p>{event.received?'First receipt confirmed '+new Date(event.received).toLocaleDateString():'Waiting for a recipient to confirm their copy.'}</p>{/if}
        <div class="actions">
        {#if event.albumKey}<button class="primary" onclick={()=>copy(eventLink(location.origin,albumId,'album',event!.albumKey!))}>Copy album link</button><button class="secondary" disabled={busy} onclick={()=>refresh('withdraw')}>Withdraw album link</button>
        {:else}<button class="primary" disabled={busy||!event.count} onclick={()=>refresh('publish')}>Publish album</button>{/if}
        </div></section>
    {/if}
    <StudioManager {albumId}/>
    {#if fallback}<label>Link<input readonly value={fallback} onfocus={e=>e.currentTarget.select()}/></label>{/if}
    {#if error}<p role="alert" class="error">{error}</p>{/if}{#if notice}<p role="status">{notice}</p>{/if}
  </section>
</AppDialog>
<style>
.event-settings,.event-settings form,.event-settings section{display:grid;gap:1rem}.event-settings{max-height:70dvh;overflow:auto;padding:0 1.25rem 1.5rem}.event-settings section{border-top:1px solid var(--line,#aaa);padding-top:1rem}.event-settings :is(h3,p){margin:0}.actions{display:flex;gap:.65rem;align-items:center;flex-wrap:wrap}.actions a{padding:.5rem}.event-settings label{display:grid;gap:.35rem}.event-settings input{min-width:0;width:100%}
</style>
