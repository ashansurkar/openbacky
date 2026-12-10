<script lang="ts">
  import {onMount} from 'svelte';
  import {eventLink} from './event-links';
  import {api} from './api';
  import EventUpload from './EventUpload.svelte';
  import EventDownload from './EventDownload.svelte';
  import type {EventAlbum} from './event-album';
  export let albumId:string,mode:'collect'|'card'|'album',base:string,legacy:boolean;
  let title='',closes=0,album:EventAlbum|null=null,loaded=false,error='',qr='',guestUrl='';
  onMount(async()=>{try{
    const key=location.hash.slice(1);
    if(key)await api(base+'/join','POST',{key});
    const data=await api(base);title=data.title;closes=data.closes;
    if(mode==='album')album=data;
    if(mode==='card'){
      if(!key)throw Error('Open the QR sign from the event collection.');
      guestUrl=eventLink(location.origin,albumId,'collect',key,legacy);
      const {default:qrcode}=await import('qrcode-generator');const code=qrcode(0,'M');code.addData(guestUrl);code.make();qr=code.createDataURL(8,32);
    }
    // The printable sign needs its guest link to redraw the QR after a reload.
    if(key&&mode!=='card')history.replaceState(null,'',location.pathname+location.search);
    loaded=true;
  }catch(e){error=(e as Error).message;}});
</script>
<svelte:head><meta name="referrer" content="no-referrer"/><meta name="robots" content="noindex,nofollow"/></svelte:head>
<main class="event-page">
  <article><div class="event-identity"><div class="brand">openBacky</div><span class="feature">Event collection <span class="beta-tag">Beta</span></span></div>
    {#if error}<h1>Event collection</h1><p class="error" role="alert">{error}</p>
    {:else if !loaded}<p role="status">Opening event collection…</p>
    {:else}<h1>{title}</h1>
      {#if mode==='card'}<p>Share your photos and videos from this event.</p><img width="260" height="260" src={qr} alt="QR code for guest uploads"/><p>Scan to upload from your phone.</p><div class="screen"><button class="primary" onclick={()=>window.print()}>Print QR sign</button><a target="_blank" rel="noreferrer" href={guestUrl}>Test guest link</a></div>
      {:else if mode==='collect'}<p>Add your photos and videos to the event album. No account needed.</p><EventUpload base={base+'/uploads'}/><small>Uploads close {new Date(closes).toLocaleString()}.</small>
      {:else if album}<EventDownload {album} {base}/>{/if}
    {/if}
  </article>
</main>
<style>
.event-page{min-height:100dvh;display:grid;place-items:start center;padding:clamp(2rem,9vh,6rem) 1.25rem;background:var(--surface);color:var(--ink)}article{width:min(100%,34rem);overflow-wrap:anywhere}.event-identity{display:flex;flex-wrap:wrap;align-items:center;gap:.4rem .75rem;margin-bottom:2.5rem}.brand{font-weight:700}.feature{font-size:.875rem;font-weight:600}h1{font-size:clamp(2rem,7vw,3.4rem);line-height:1.08;letter-spacing:-.035em;margin:0 0 1.25rem}p{line-height:1.55}img{display:block;max-width:100%;height:auto;image-rendering:pixelated}small{display:block;margin-top:1.5rem}.screen{display:flex;align-items:center;gap:1rem;flex-wrap:wrap}
@media print{.feature,.screen{display:none}.event-page{background:white;color:black;min-height:0;text-align:center}.event-page img{margin:auto}.event-identity{justify-content:center;margin-bottom:1rem}}
</style>
