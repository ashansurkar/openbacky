<script lang="ts">
  // Album highlights as a full-screen photo story: favourite photos in album order, a few seconds each,
  // with one progress segment per photo. Tap the right of the photo for the next one and the left for
  // the previous; hold to pause; swipe sideways between albums (at either end it stays put); swipe down
  // or press Escape to close.
  // With reduced motion photos do not zoom. `albumId` plays one album; without it every highlight
  // plays in turn, as on the Photos strip.
  import {onMount} from 'svelte';
  import {ChevronLeft,ChevronRight,Pause,Play,X} from '@lucide/svelte';
  import {api,resource} from './api';
  import {loadStory,storyPhoto,type Story,type StoryPhoto} from './album-film-covers';
  let {albumId=''}:{albumId?:string}=$props();
  let albums=$state<string[]>([]),albumAt=$state(0),story=$state<Story|null>(null),index=$state(0),progress=$state(0);
  let paused=$state(false),held=$state(false),loaded=$state<Record<string,boolean>>({}),loading=$state(true),error=$state(''),reduced=$state(false);
  let stage=$state<HTMLElement>(),width=$state(390),height=$state(844);
  const photos=$derived(story?.photos??[]),current=$derived(photos[index]);
  const ready=$derived(!!current&&!!loaded[current.id]);
  // Long highlights show one bar and a count instead of hairline segments.
  const segmented=$derived(photos.length<=30);
  const nearby=$derived(photos.map((photo,i)=>({photo,i})).filter(({i})=>i>=index-1&&i<=index+2));
  const address=(photo:StoryPhoto,variant:'viewer'|'library')=>story?resource(storyPhoto(story,photo,variant),''):'';
  // Fill the screen when the photo's shape is close to it; otherwise show it whole over its blur.
  const fit=(photo:StoryPhoto)=>photo.width&&photo.height&&Math.abs(Math.log((photo.width/photo.height)/(width/height)))<Math.log(1.3)?'cover':'contain';
  // A cropped photo keeps its focal point in view; a whole photo sits in the centre.
  const origin=(photo:StoryPhoto)=>fit(photo)==='cover'?Math.round((photo.focalX??.5)*100)+'% '+Math.round((photo.focalY??.5)*100)+'%':'50% 50%';

  // Only the latest request opens: a quick swipe or key during a load cannot land on another album.
  let opening=0,closing=false;
  async function open(at:number){
    const request=++opening;loading=true;error='';progress=0;
    try{
      const next=await loadStory(albums[at]);
      if(request!==opening)return;
      albumAt=at;story=next;index=0;progress=0;
      if(!next.photos.length)error='This highlight has no photos yet.';
    }catch(e){
      if(request!==opening)return;
      // A failed album stops here rather than being retried; Close leaves.
      albumAt=at;story=null;error=e instanceof Error?e.message:'This highlight is unavailable.';
    }
    finally{if(request===opening)loading=false;}
  }
  function close(){if(closing)return;closing=true;if(history.length>1)history.back();else location.assign('/library');}
  async function nextAlbum(){if(albumAt+1<albums.length)await open(albumAt+1);else close();}
  async function previousAlbum(){if(albumAt>0)await open(albumAt-1);else{index=0;progress=0;}}
  function next(){if(index+1<photos.length){index++;progress=0;}else void nextAlbum();}
  function previous(){if(index>0){index--;progress=0;}else void previousAlbum();}
  function togglePause(){paused=!paused;}

  // Press and hold pauses; a short tap steps; a drag sideways changes album and down closes.
  let press:{x:number;y:number}|null=null,holdTimer:ReturnType<typeof setTimeout>|undefined;
  function down(event:PointerEvent){
    if(event.button!==0||(event.target as Element).closest('button,a'))return;
    press={x:event.clientX,y:event.clientY};clearTimeout(holdTimer);holdTimer=setTimeout(()=>held=true,220);
  }
  function up(event:PointerEvent){
    clearTimeout(holdTimer);
    if(!press)return;
    const dx=event.clientX-press.x,dy=event.clientY-press.y,wasHeld=held;press=null;held=false;
    if(dy>90&&dy>Math.abs(dx)){close();return;}
    if(Math.abs(dx)>70&&Math.abs(dx)>Math.abs(dy)){if(dx>0)void previousAlbum();else if(albumAt+1<albums.length)void open(albumAt+1);return;}
    if(wasHeld||Math.hypot(dx,dy)>12)return;
    const left=stage?event.clientX-stage.getBoundingClientRect().left<stage.clientWidth/3:false;
    if(left)previous();else next();
  }
  function cancel(){clearTimeout(holdTimer);press=null;held=false;}
  function key(event:KeyboardEvent){
    if(event.key==='Escape'){event.preventDefault();close();}
    else if(event.key==='ArrowRight'){event.preventDefault();next();}
    else if(event.key==='ArrowLeft'){event.preventDefault();previous();}
    else if(event.key===' '&&!(event.target as Element)?.closest?.('button,a')){event.preventDefault();togglePause();}
  }

  onMount(()=>{
    const motion=matchMedia('(prefers-reduced-motion: reduce)'),change=()=>reduced=motion.matches;change();motion.addEventListener('change',change);
    let frame=0,last=0,alive=true;
    // Time advances only while the photo is on screen, loaded, not held or paused, and the page visible.
    const step=(now:number)=>{
      frame=requestAnimationFrame(step);const elapsed=last?Math.min(now-last,250):0;last=now;
      if(closing||loading||!story||!ready||paused||held||document.hidden)return;
      progress=Math.min(1,progress+elapsed/(story.seconds*1000));
      if(progress>=1)next();
    };
    frame=requestAnimationFrame(step);
    void (async()=>{
      // A link's album must be an album id; anything else is simply unavailable.
      if(albumId){if(!/^[a-f0-9-]{36}$/.test(albumId)){loading=false;error='This highlight is unavailable.';return;}albums=[albumId];await open(0);return;}
      try{
        // Every page of highlights (40 per page), then yours first and those shared with you after.
        const videos:any[]=[];let after='';
        for(let page=0;page<10;page++){
          const data=await api('/highlights'+(after?'?after='+encodeURIComponent(after):''));if(!alive)return;
          videos.push(...data.videos);if(!data.next)break;after=data.next;
        }
        albums=videos.sort((a:any,b:any)=>Number(!!a.sharedBy)-Number(!!b.sharedBy)).map((video:any)=>video.albumId);
        if(albums.length)await open(0);else{loading=false;error='Your highlights will appear here when you star photos in an album.';}
      }catch(e){if(alive){loading=false;error=e instanceof Error?e.message:'Could not load highlights.';}}
    })();
    // The dialog takes focus, so keys and screen readers start inside it.
    stage?.focus({preventScroll:true});
    return()=>{alive=false;cancelAnimationFrame(frame);motion.removeEventListener('change',change);clearTimeout(holdTimer);};
  });
</script>

<svelte:window onkeydown={key}/>
<div class="story" role="dialog" aria-modal="true" tabindex="-1" aria-label={story?'Highlight: '+story.albumTitle:'Highlight'} bind:this={stage} bind:clientWidth={width} bind:clientHeight={height}
  onpointerdown={down} onpointerup={up} onpointercancel={cancel} style:--story-seconds={(story?.seconds??4)+'s'}>
  {#if story&&current}
    {#each nearby as {photo,i} (photo.id)}
      <div class="slide" class:current={i===index} aria-hidden="true">
        <img class="backdrop" src={address(photo,'library')} alt="" draggable="false"/>
        <img class="photo" class:zoom={!reduced&&i===index} class:fill={fit(photo)==='cover'} style:object-position={origin(photo)} style:transform-origin={origin(photo)}
          style:animation-play-state={i===index&&ready&&!paused&&!held?'running':'paused'} src={address(photo,'viewer')} alt="" draggable="false"
          onload={()=>loaded[photo.id]=true} onerror={()=>{loaded[photo.id]=true;if(i===index)next();}}/>
      </div>
    {/each}
  {/if}
  <div class="top">
    {#if story&&photos.length}
      {#if segmented}<div class="segments" aria-hidden="true">{#each photos as photo,i (photo.id)}<span><i style:width={(i<index?100:i===index?progress*100:0)+'%'}></i></span>{/each}</div>
      {:else}<div class="segments" aria-hidden="true"><span><i style:width={((index+progress)/photos.length*100)+'%'}></i></span></div>{/if}
    {/if}
    <div class="bar">
      <div class="title"><strong>{story?.albumTitle??'Highlights'}</strong><small>{story?.sharedBy?'Shared by '+story.sharedBy:'Highlight'}{photos.length?' · '+(index+1)+' / '+photos.length:''}</small></div>
      {#if story&&photos.length}<button type="button" aria-label={paused?'Play highlight':'Pause highlight'} title={paused?'Play':'Pause'} onclick={togglePause}>{#if paused}<Play size={20} fill="currentColor"/>{:else}<Pause size={20} fill="currentColor"/>{/if}</button>{/if}
      <button type="button" aria-label="Close highlight" title="Close" onclick={close}><X size={22}/></button>
    </div>
  </div>
  {#if story&&photos.length}
    <button type="button" class="side previous" aria-label="Previous photo" onclick={previous}><ChevronLeft size={26}/></button>
    <button type="button" class="side next" aria-label="Next photo" onclick={next}><ChevronRight size={26}/></button>
    <p class="visually-hidden" aria-live="polite">Photo {index+1} of {photos.length}{paused?', paused':''}</p>
  {/if}
  {#if loading&&!story}<p class="status" role="status">Loading highlight…</p>
  {:else if error}<div class="status"><p role="status">{error}</p><button type="button" class="leave" onclick={close}>Close</button></div>
  {:else if story&&current&&!ready}<p class="status" role="status">Loading photo…</p>{/if}
</div>

<style>
  .story{outline:none;position:fixed;inset:0;z-index:80;overflow:hidden;background:#05070a;color:#fff;touch-action:none;user-select:none;-webkit-user-select:none;-webkit-tap-highlight-color:transparent}
  .slide{position:absolute;inset:0;opacity:0;transition:opacity .35s ease-out}.slide.current{opacity:1}
  .backdrop{position:absolute;inset:-6%;width:112%;height:112%;object-fit:cover;filter:blur(28px) brightness(.5) saturate(1.2)}
  .photo{position:absolute;inset:0;width:100%;height:100%;object-fit:contain}.photo.fill{object-fit:cover}
  .photo.zoom{animation:story-zoom var(--story-seconds) linear forwards}
  @keyframes story-zoom{from{transform:scale(1)}to{transform:scale(1.07)}}
  .top{position:absolute;inset:0 0 auto;z-index:2;padding:calc(env(safe-area-inset-top,0px) + 10px) 12px 28px;background:linear-gradient(#000b calc(100% - 28px),transparent)}
  .segments{display:flex;gap:4px}.segments span{flex:1;height:3px;border-radius:2px;background:#ffffff59;overflow:hidden}.segments i{display:block;height:100%;background:#fff}
  .bar{display:flex;align-items:center;gap:6px;margin-top:10px}.title{flex:1;min-width:0;display:grid;line-height:1.25}
  .title strong{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:1rem}.title small{opacity:.85;font-size:.8125rem}
  .bar button{display:grid;place-items:center;min-width:var(--hit,44px);min-height:var(--hit,44px);border:0;border-radius:50%;background:transparent;color:#fff;cursor:pointer}
  .bar button:hover{background:#ffffff1f}
  .side{position:absolute;top:50%;z-index:2;display:grid;place-items:center;width:var(--hit,44px);height:var(--hit,44px);margin-top:-22px;border:0;border-radius:50%;background:#0009;color:#fff;cursor:pointer;opacity:0;transition:opacity .16s ease-out}
  .side.previous{left:12px}.side.next{right:12px}.story:hover .side,.side:focus-visible{opacity:1}
  @media(hover:none){.side{opacity:0;pointer-events:none}.side:focus-visible{opacity:1;pointer-events:auto}}
  button:focus-visible{outline:3px solid #fff;outline-offset:2px}
  .status{position:absolute;inset:auto 16px 40%;z-index:2;margin:0;text-align:center;display:grid;gap:14px;justify-items:center}
  p.status,.status p{justify-self:center;width:fit-content;max-width:calc(100% - 32px);margin-inline:auto;padding:6px 12px;border-radius:var(--radius-pill);background:#05070ad9;color:#fff}
  .leave{min-height:var(--hit,44px);padding:0 22px;border:0;border-radius:999px;background:#fff;color:#05070a;font-weight:700;cursor:pointer}
  @media(prefers-reduced-motion:reduce){.slide{transition:none}}
</style>
