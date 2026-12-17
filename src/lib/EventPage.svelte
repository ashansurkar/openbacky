<script lang="ts">
  import {onMount} from 'svelte';
  import {eventLink} from './event-links';
  import {api} from './api';
  import GuestGallery from './GuestGallery.svelte';
  import EventUpload from './EventUpload.svelte';
  import EventDownload from './EventDownload.svelte';
  import type {EventAlbum} from './event-album';
  export let albumId:string,mode:'collect'|'card'|'album',base:string,legacy:boolean;
  let title='',closes=0,album:EventAlbum|null=null,loaded=false,error='',qr='',guestUrl='';
  let gallery:{id:string;allowDownloads:boolean}|undefined,viewer:GuestGallery|undefined;
  let collectionId='',revision=0,checkAccess:()=>void=()=>{};
  function closeGallery(){error='This guest link has closed or changed. Ask the owner for a current link.';}
  onMount(()=>{
    let stopped=false,timer:ReturnType<typeof setTimeout>,generation=0;
    function schedule(){
      clearTimeout(timer);
      if(!stopped&&!error&&mode==='collect')timer=setTimeout(checkAccess,Math.max(1000,Math.min(15000,closes-Date.now())));
    }
    checkAccess=async()=>{
      if(stopped||error||!loaded||mode!=='collect')return;
      const request=++generation;
      clearTimeout(timer);
      try{
        const latest=await api(base);
        if(stopped||request!==generation)return;
        if(latest.collectionId!==collectionId){closeGallery();return;}
        gallery=latest.gallery;revision=latest.revision;closes=latest.closes;
      }catch(reason){
        if(stopped||request!==generation)return;
        if(Date.now()>=closes||[401,403,404,410].includes((reason as {status:number}).status))closeGallery();
      }
      schedule();
    };
    function visible(){if(!document.hidden)checkAccess();}
    document.addEventListener('visibilitychange',visible);
    window.addEventListener('focus',visible);
    void open().then(schedule);
    return()=>{stopped=true;clearTimeout(timer);document.removeEventListener('visibilitychange',visible);window.removeEventListener('focus',visible);};
  });
  async function open(){try{
    const key=location.hash.slice(1);
    if(key)await api(base+'/join','POST',{key});
    const data=await api(base);title=data.title;closes=data.closes;
    if(mode==='collect'){gallery=data.gallery;collectionId=data.collectionId;revision=data.revision;}
    if(mode==='album')album=data;
    if(mode==='card'){
      if(!key)throw Error('Open the QR sign from the event collection.');
      guestUrl=eventLink(location.origin,albumId,'collect',key,legacy);
      const {default:qrcode}=await import('qrcode-generator');const code=qrcode(0,'M');code.addData(guestUrl);code.make();qr=code.createDataURL(8,32);
    }
    // The printable sign needs its guest link to redraw the QR after a reload.
    if(key&&mode!=='card')history.replaceState(null,'',location.pathname+location.search);
    loaded=true;
  }catch(e){error=(e as Error).message;}}
</script>
<svelte:head><meta name="referrer" content="no-referrer"/><meta name="robots" content="noindex,nofollow"/></svelte:head>
<main class="event-page">
  <article><div class="event-identity"><div class="brand">openBacky</div><span class="feature">{#if mode==='collect'}Guest uploads{:else}Event collection <span class="beta-tag">Beta</span>{/if}</span></div>
    {#if error}<h1>{mode==='collect'?'Guest uploads':'Event collection'}</h1><p class="error" role="alert">{error}</p>
    {:else if !loaded}<p role="status">Opening event collection…</p>
    {:else}<h1>{title}</h1>
      {#if mode==='card'}<p>Share your photos and videos from this event.</p><img width="260" height="260" src={qr} alt="QR code for guest uploads"/><p>Scan to upload from your phone.</p><div class="screen"><button class="primary" onclick={()=>window.print()}>Print QR sign</button><a target="_blank" rel="noreferrer" href={guestUrl}>Test guest link</a></div>
      {:else if mode==='collect'}
        <p aria-live="polite">{#if gallery}Anyone with this link can see previews of the photos and videos you add.{gallery.allowDownloads?' They can also download the originals.':' The owner can allow original downloads later.'}
          {:else}Uploads are private now. The owner can later share everything you add, including originals, with anyone who has this link.{/if}</p>
        <EventUpload base={base+'/uploads'} {collectionId} {revision} galleryId={gallery?.id??null} onSaved={()=>void viewer?.refresh()}/>
        <small>{gallery?'Uploads and gallery access end':'Uploads close'} {new Date(closes).toLocaleString()}.</small>
        {#if gallery}
          {#key gallery.id}
            <GuestGallery bind:this={viewer} base={base+'/gallery/'+gallery.id} allowDownloads={gallery.allowDownloads} onClosed={()=>{gallery=undefined;checkAccess();}}/>
          {/key}
        {/if}
      {:else if album}<EventDownload {album} {base}/>{/if}
    {/if}
  </article>
</main>
<style>
.event-page{min-height:100dvh;display:grid;place-items:start center;padding:clamp(2rem,9vh,6rem) 1.25rem;background:var(--surface);color:var(--ink)}article{width:min(100%,34rem);overflow-wrap:anywhere}.event-identity{display:flex;flex-wrap:wrap;align-items:center;gap:.4rem .75rem;margin-bottom:2.5rem}.brand{font-weight:700}.feature{font-size:.875rem;font-weight:600}h1{font-size:clamp(2rem,7vw,3.4rem);line-height:1.08;letter-spacing:-.035em;margin:0 0 1.25rem}p{line-height:1.55;margin-bottom:1rem}img{display:block;max-width:100%;height:auto;image-rendering:pixelated}small{display:block;margin-top:1.5rem}.screen{display:flex;align-items:center;gap:1rem;flex-wrap:wrap}
@media print{.feature,.screen{display:none}.event-page{background:white;color:black;min-height:0;text-align:center}.event-page img{margin:auto}.event-identity{justify-content:center;margin-bottom:1rem}}
</style>
