<script lang="ts">
  import { onMount } from 'svelte';
  import { FileImage,FileVideo,FileText,Folder } from '@lucide/svelte';
  import { resource } from './api';
  import {mediaTrace,mediaTraceId} from './media-trace';
  import {previewAccountSignal,previewResponse} from './preview-cache';
  import type {ViewerPreviewSession} from './viewer-preview-session';
  import {visiblePreview,visiblePreviewGeneration,rememberVisiblePreview,forgetVisiblePreview,forgetVisiblePreviewAddress} from './visible-preview';
  export let path:string;
  export let spaceId='';
  export let variant:'auto'|'library'|'album'|'square'|'viewer'='auto';
  export let kind='image';
  export let focalX:number|null|undefined=null;
  export let focalY:number|null|undefined=null;
  export let highQuality=false;
  export let awaitUncropped=false;
  export let onVisible:(url:string,width:number,height:number,uncropped:boolean)=>void=()=>{};
  export let onSettled:(status:'ready'|'failed',path:string)=>void=()=>{};
  export let onPreviewSettled:(status:'ready'|'failed',path:string)=>void=()=>{};
  export let viewerSession:ViewerPreviewSession|undefined=undefined;
  let element:HTMLSpanElement,url='',pending=true,failed=false,upgrading=false,upgradeFailed=false,imageReady=false,resolvedX:number|null=null,resolvedY:number|null=null;
  let traceLive=false,traceGeneration=0;
  function traceMedia(stage:string,detail:Parameters<typeof mediaTrace>[2]={}){if(traceLive&&traceGeneration===visiblePreviewGeneration())mediaTrace(mediaTraceId(path),stage,detail);}
  $: requestedVariant=highQuality&&kind==='image'&&variant!=='viewer'?'viewer':variant==='auto'?'library':variant;
  onMount(()=>{
    let stopped=false,denied=false,running=false,nearViewport=false,needsLoad=true,timer:ReturnType<typeof setTimeout>|undefined;
    let pendingChecks=0,layoutChecks=0,transientAttempts=0,loadStarted=performance.now(),inflight:AbortController|undefined;
    let viewerGrant:Promise<void>|undefined;
    const controller=new AbortController(),owner=Symbol(),generation=visiblePreviewGeneration(),displayAddress=resource(path,spaceId);
    const variantAddress=(value:string)=>resource(path+(path.includes('?')?'&':'?')+'variant='+value,spaceId);
    traceLive=true;traceGeneration=generation;
    const viewed=variant==='viewer'?viewerSession?.get(displayAddress):undefined;
    const initial=variant==='viewer'?viewed?.blob||visiblePreview(displayAddress):undefined;
    if(initial){url=URL.createObjectURL(initial);pending=false;imageReady=true;rememberVisiblePreview(owner,displayAddress,initial,generation);}
    const accountSignal=previewAccountSignal();
    function invalidate(){denied=true;controller.abort();clearTimeout(timer);viewerSession?.forget(displayAddress);forgetVisiblePreviewAddress(displayAddress);if(url)URL.revokeObjectURL(url);url='';imageReady=false;pending=false;upgrading=false;failed=true;}
    const accessDenied=(status:number)=>[401,403,404,410].includes(status);
    function rejectPreview(){invalidate();onSettled('failed',path);onPreviewSettled('failed',path);}
    async function recheckViewerGrant(){
      let granted=false;
      try{granted=(await fetch(variantAddress('viewer'),{method:'HEAD',cache:'no-store',redirect:'error',signal:controller.signal})).ok;}
      catch{/* A missing small object needs a current grant for the larger image. */}
      if(!granted&&!stopped&&!denied)rejectPreview();
    }
    accountSignal?.addEventListener('abort',invalidate,{once:true});
    async function display(blob:Blob,uncropped=false,placeholder=false){
      const decodeStarted=performance.now(),next=URL.createObjectURL(blob),image=new Image();image.src=next;
      try{await image.decode();}catch{URL.revokeObjectURL(next);return false;}
      if(viewerGrant)await viewerGrant;
      if(stopped||denied||generation!==visiblePreviewGeneration()||placeholder&&url){URL.revokeObjectURL(next);return false;}
      const previous=url;url=next;pending=false;imageReady=true;rememberVisiblePreview(owner,displayAddress,blob,generation);traceMedia('thumbnail_visible',{variant:placeholder?'library':requestedVariant,decodeMs:Math.round(performance.now()-decodeStarted),visibleMs:Math.round(performance.now()-loadStarted)});onVisible(next,image.naturalWidth,image.naturalHeight,uncropped);if(previous)URL.revokeObjectURL(previous);return true;
    }
    // A new gallery item may not have a mounted tile yet. Fetch its small
    // thumbnail in parallel, without delaying the full viewer derivative.
    if(variant==='viewer'&&!initial)void (async()=>{try{
      const response=await previewResponse(variantAddress('library'),controller.signal);
      if(stopped||denied)return;
      // A connector can lose only the small object. Confirm the larger grant even if its bytes are still decoding.
      if(response.status===404)viewerGrant=recheckViewerGrant();
      else if(accessDenied(response.status))rejectPreview();
      else if(response.ok)await display(await response.blob(),false,true);
    }catch{/* The viewer request retains retry/error handling. */}})();
    function checkVisible(){
      if(!nearViewport||document.hidden){
        clearTimeout(timer);timer=undefined;
        // A first load the tile has scrolled away from (a scrub, a long jump) gives way to the tiles
        // now in view; it starts again when the tile comes back.
        if(!nearViewport&&!url&&variant!=='viewer')inflight?.abort();
        return;
      }
      if(!running&&needsLoad&&!timer)void load();
    }
    function retry(delay:number){
      if(stopped||denied)return;
      needsLoad=true;
      if(nearViewport&&!document.hidden)timer=setTimeout(()=>{timer=undefined;checkVisible();},delay);
    }
    // A queued preview can outlive a long import. Keep checking only where it can be seen.
    const checkPending=()=>retry(pendingChecks++<10?3000:30000);
    async function load(){if(stopped||denied)return;running=true;needsLoad=false;const request=new AbortController(),abort=()=>request.abort();inflight=request;controller.signal.addEventListener('abort',abort,{once:true});try{
      const address=variantAddress(requestedVariant),checking=upgrading&&!!url&&requestedVariant!=='library'&&requestedVariant!=='square';
      // A fallback is deliberately short-lived while its larger derivative is
      // rendered. Bypass any intermediary cache when checking for that upgrade.
      const started=performance.now();loadStarted=started;traceMedia('thumbnail_request',{checking});
      const response=await previewResponse(address,request.signal,checking);
      if(stopped||denied)return;
      traceMedia(response.status===202?'thumbnail_pending':'thumbnail_response',{requestMs:Math.round(performance.now()-started),status:response.status});
      if(checking&&response.status===200&&response.headers.get('x-preview-fallback')){
        transientAttempts=0;
        upgradeFailed=response.headers.get('x-preview-upgrade')==='failed';upgrading=!upgradeFailed;
        if(upgrading)checkPending();else onPreviewSettled('ready',path);return;
      }
      if(response.status===200){
        const uncropped=response.headers.get('x-preview-layout')==='uncropped',point=response.headers.get('x-preview-focal')?.split(',').map(Number),bytes=await response.arrayBuffer();
        if(stopped||denied)return;
        if(point?.length===2&&point.every(value=>Number.isFinite(value)&&value>=0&&value<=1)){resolvedX=point[0];resolvedY=point[1];}
        const blob=new Blob([bytes],{type:'image/webp'}),displayed=await display(blob,uncropped);
        if(stopped||denied)return;
        if(!displayed)throw Error('Preview decode failed');
        transientAttempts=0;
        const fallback=response.headers.has('x-preview-fallback');
        if(requestedVariant==='viewer'&&!fallback)viewerSession?.remember(displayAddress,blob,uncropped);
        upgradeFailed=response.headers.get('x-preview-upgrade')==='failed';
        upgrading=requestedVariant!=='library'&&requestedVariant!=='square'&&fallback&&!upgradeFailed;
        if(upgrading)checkPending();
        else if(awaitUncropped&&!uncropped&&layoutChecks++<60)retry(3000);
        else onPreviewSettled('ready',path);
      }
      else if(response.status===202){transientAttempts=0;checkPending();}
      else if([408,425,429,500,502,503,504].includes(response.status)&&transientAttempts++<5)retry(3000);
      else if(accessDenied(response.status))rejectPreview();
      else{pending=false;upgrading=false;if(!url)failed=true;onSettled('failed',path);onPreviewSettled('failed',path);}
    }catch(error){if(request.signal.aborted&&!controller.signal.aborted){needsLoad=true;return;}if(!stopped&&!denied){traceMedia('thumbnail_failed',{errorName:error instanceof Error?error.name:'Error',transientAttempt:transientAttempts+1});if(transientAttempts++<5)retry(3000);else{pending=false;upgrading=false;if(!url)failed=true;onSettled('failed',path);onPreviewSettled('failed',path);}}}
    finally{controller.signal.removeEventListener('abort',abort);if(inflight===request)inflight=undefined;running=false;if(needsLoad)checkVisible();}}
    const observer=new IntersectionObserver(records=>{nearViewport=records.at(-1)?.isIntersecting===true;checkVisible();},{rootMargin:'150px'});observer.observe(element);
    document.addEventListener('visibilitychange',checkVisible);
    return()=>{stopped=true;traceLive=false;controller.abort();accountSignal?.removeEventListener('abort',invalidate);clearTimeout(timer);observer.disconnect();document.removeEventListener('visibilitychange',checkVisible);forgetVisiblePreview(owner);if(url)URL.revokeObjectURL(url);};
  });
</script>
<span bind:this={element} class:large={variant==='viewer'} class="thumbnail" title={failed?'Preview unavailable':pending?'Generating preview…':''}>{#if url}<img class:ready={imageReady} src={url} alt="" decoding="async" draggable="false" style:object-position={variant==='viewer'?'center':`${Math.max(0,Math.min(1,focalX??resolvedX??.5))*100}% ${Math.max(0,Math.min(1,focalY??resolvedY??.5))*100}%`} onload={()=>{imageReady=true;traceMedia('thumbnail_visible',{variant:requestedVariant});onSettled('ready',path);}} onerror={()=>{traceMedia('thumbnail_decode_failed',{variant:requestedVariant});URL.revokeObjectURL(url);url='';imageReady=false;failed=true;onSettled('failed',path);}}/>{#if upgradeFailed}<small class="preview-upgrade" role="status">Sharper preview unavailable</small>{/if}{:else if kind==='folder'}<Folder size={24}/>{:else if pending&&variant!=='viewer'}<span class="thumbnail-placeholder" aria-hidden="true"></span>{:else if kind==='video'}<FileVideo size={24}/>{:else if kind==='pdf'}<FileText size={24}/>{:else}<FileImage size={24}/>{/if}</span>
<style>.thumbnail{position:relative;display:flex;align-items:center;justify-content:center;width:100%;height:100%;min-height:35px;border-radius:inherit;overflow:hidden}.thumbnail:not(.large)::after{position:absolute;inset:0;z-index:2;border:1px solid color-mix(in srgb,var(--ink,var(--canvas)) 20%,transparent);border-radius:inherit;pointer-events:none;content:""}.thumbnail img{width:100%;height:100%;object-fit:cover;opacity:0;transition:opacity var(--spring-fade-duration,.25s) var(--spring-fade,ease-out);user-select:none;-webkit-user-drag:none;-webkit-touch-callout:none}.thumbnail img.ready{opacity:1}
/* Grid photos resolve from a soft blur (blur-up); the viewer's large preview only fades. */
.thumbnail:not(.large) img{filter:blur(12px);transform:scale(1.06);transition:opacity var(--spring-fade-duration,.25s) var(--spring-fade,ease-out),filter var(--spring-space-duration,.5s) var(--spring-space,ease-out),transform var(--spring-space-duration,.5s) var(--spring-space,ease-out)}.thumbnail:not(.large) img.ready{filter:none;transform:none}
/* A decoded preview is often ready the moment it mounts, so it starts from the blur too. */
@media(prefers-reduced-motion:no-preference){@starting-style{.thumbnail:not(.large) img.ready{opacity:0;filter:blur(12px);transform:scale(1.06)}}}
.thumbnail-placeholder{width:100%;height:100%;background:linear-gradient(100deg,var(--bg) 30%,var(--tint) 48%,var(--bg) 66%);background-size:250% 100%;animation:thumbnail-shift 1.6s ease-in-out infinite}.thumbnail.large{min-height:250px;height:60vh;max-height:650px;background:var(--surface-raised);border-radius:9px}.thumbnail.large img{object-fit:contain}.preview-upgrade{position:absolute;left:12px;bottom:12px;padding:6px 9px;border-radius:7px;background:var(--media-chip);color:var(--ink);font-size:.7rem}@keyframes thumbnail-shift{to{background-position:-250% 0}}@media(prefers-reduced-motion:reduce){.thumbnail img,.thumbnail:not(.large) img{transition:opacity var(--spring-fade-fast-duration,.15s) linear;filter:none;transform:none}.thumbnail-placeholder{animation:none;background:var(--surface)}}</style>
