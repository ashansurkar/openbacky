<script lang="ts">
  // The scroll rail for Photos, Files and albums, shown whenever the content scrolls. It floats
  // over the content with no gutter and a transparent track. A thin rail fades in while scrolling and
  // fades about 1.6s after; its apricot handle can be dragged and grows when grabbed. Beside it
  // rides the month bubble: the month at the top of the view, and a tap on it opens Jump to a
  // date (year chips and a month grid with known-empty months greyed); a drag from it scrubs.
  // `openJump()` opens the same sheet from elsewhere, such as View options for keyboards. With
  // `months` (the months the server says hold items) the sheet offers years not loaded yet.
  import {onMount,untrack} from 'svelte';
  import {ChevronDown,X} from '@lucide/svelte';
  import Sheet from './shell/Sheet.svelte';
  import {dateGrid,monthTarget} from './date-grid';
  import {bubbleLabel,pressKind,stampAt} from './timeline-bubble';
  let {target,items,stampForOffset,context,hasMore=false,busy=false,suspended=false,chronological=true,direction='desc',months=null,unindexed=false,dateBasis,onJump}:{target:string;items:{id:string;stamp:number}[];stampForOffset?:(y:number)=>number|undefined;context:string;hasMore?:boolean;busy?:boolean;suspended?:boolean;chronological?:boolean;direction?:'asc'|'desc';months?:Set<number>|null;unindexed?:boolean;dateBasis?:'taken'|'added';onJump:(date:string,signal:AbortSignal,month?:boolean)=>Promise<boolean>}=$props();
  let position=$state(0),scrollable=$state(false),inView=$state(false),revealed=$state(false),active=$state(false),jumping=$state(false),status=$state(''),stamp=$state<number|undefined>();
  let controller:AbortController|undefined,timer:ReturnType<typeof setTimeout>,idleTimer:ReturnType<typeof setTimeout>,statusTimer:ReturnType<typeof setTimeout>|undefined,refresh=()=>{};
  let lift=$state(0),rail=$state<HTMLElement|null>(null),dragging=$state(false),keyboardFocus=$state(false),sheetOpen=$state(false),year=$state(0),track=$state<HTMLElement|null>(null),bubble=$state<HTMLButtonElement|null>(null),opener=$state<HTMLElement|null>(null);
  // Jump to a date keeps the rail up until it closes; then the usual fade starts.
  let visible=$derived((revealed||dragging||keyboardFocus||jumping||sheetOpen)&&inView&&!suspended);
  let start=0,end=0,lastScroll=0,points:{top:number;stamp:number}[]=[];
  const monthNames=Array.from({length:12},(_,index)=>new Intl.DateTimeFormat(undefined,{month:'short'}).format(new Date(2026,index,1)));
  let grid=$derived(dateGrid(items.map(item=>item.stamp),{hasMore,direction,known:months,unindexed}));
  let shownYear=$derived(grid.years.includes(year)?year:grid.years[0]);
  let label=$derived(bubbleLabel(stamp));
  const idle=1600;
  function showRail(){revealed=true;clearTimeout(idleTimer);idleTimer=setTimeout(()=>revealed=false,idle);}
  function reveal(){showRail();active=true;clearTimeout(timer);timer=setTimeout(()=>active=false,idle);}
  function release(){if(dragging){dragging=false;showRail();}}
  function focus(event:FocusEvent){keyboardFocus=(event.target as HTMLElement).matches(':focus-visible');showRail();}
  function blur(event:FocusEvent){if(!(event.currentTarget as HTMLElement).contains(event.relatedTarget as Node|null)){keyboardFocus=false;showRail();}}
  function seek(value:number){position=Math.max(0,Math.min(1000,value));window.scrollTo({top:start+(end-start)*position/1000,behavior:'instant'});reveal();}
  function move(event:Event){seek(Number((event.currentTarget as HTMLInputElement).value));}
  // The rail floats over photos, so only the handle and the bubble grab: a press anywhere else
  // on the track reaches the tile under it. The range input stays for keyboards and screen readers.
  // A press on the handle scrubs at once; one on the bubble scrubs only once it moves past the
  // tap slop, and otherwise opens Jump to a date. iOS WebKit sends no click for a tap on this
  // fixed rail, and treats a press that changes anything visible as a hover, so a bubble press
  // changes nothing until it moves and the sheet opens on release. Its touchend is then
  // cancelled so no compatibility click lands on the new backdrop; any click that still comes,
  // or ends a mouse drag, is ignored. Keyboards click it as usual.
  let tappedAt=-Infinity,draggedAt=-Infinity;
  function grab(event:PointerEvent,fromBubble=false){
    if(event.button!==0||!track)return;
    const box=track,element=event.currentTarget as HTMLElement,at=(y:number)=>{const rect=box.getBoundingClientRect();return (y-rect.top-22)/Math.max(1,rect.height-44)*1000;};
    const press={id:event.pointerId,x:event.clientX,y:event.clientY,grip:at(event.clientY)-position,drag:!fromBubble};
    if(!fromBubble||event.pointerType==='mouse')event.preventDefault();
    try{element.setPointerCapture?.(event.pointerId);}catch{/* a pointer the browser no longer tracks */}
    if(press.drag){dragging=true;reveal();}
    const follow=(next:PointerEvent)=>{
      if(next.pointerId!==press.id)return;
      if(!press.drag&&pressKind(press,{x:next.clientX,y:next.clientY})==='drag'){press.drag=true;dragging=true;reveal();}
      if(press.drag)seek(at(next.clientY)-press.grip);
    };
    const stop=(end:PointerEvent)=>{
      if(end.pointerId!==press.id)return;
      element.removeEventListener('pointermove',follow);element.removeEventListener('pointerup',stop);element.removeEventListener('pointercancel',stop);
      if(press.drag){draggedAt=performance.now();release();}
      else if(fromBubble&&end.type==='pointerup'){tappedAt=performance.now();if(!busy&&!jumping)openJump(element);}
    };
    element.addEventListener('pointermove',follow);element.addEventListener('pointerup',stop);element.addEventListener('pointercancel',stop);
  }
  function clickBubble(){if(performance.now()-Math.max(tappedAt,draggedAt)>800&&!busy&&!jumping)openJump(bubble);}
  function stop(){controller?.abort();controller=undefined;jumping=false;status='Date jump stopped.';reveal();}
  async function go(date:string,whole=false){
    if(!date||busy||jumping)return;
    controller?.abort();clearTimeout(statusTimer);const request=new AbortController();controller=request;jumping=true;status='Finding date…';reveal();
    try{const found=await onJump(date,request.signal,whole);if(!request.signal.aborted)status=found?(whole?'Showing that month.':'Nearest available date.'):'Couldn’t reach that date. Try again.';}
    catch{if(!request.signal.aborted)status='Couldn’t reach that date. Try again.';}
    finally{if(controller===request){jumping=false;controller=undefined;refresh();reveal();statusTimer=setTimeout(()=>{if(!jumping)status='';},4000);}}
  }
  function chooseMonth(index:number){sheetOpen=false;void go(monthTarget(shownYear,index,direction),true);}
  function chooseDay(event:Event){const input=event.currentTarget as HTMLInputElement,date=input.value;input.value='';if(!date)return;sheetOpen=false;void go(date);}
  /** Opens Jump to a date, growing out of `from` (the month bubble by default, while it shows). */
  export function openJump(from:HTMLElement|null=null){opener=from||(visible?bubble:null);year=new Date(currentStamp()??items[0]?.stamp??Date.now()).getFullYear();sheetOpen=true;}
  let sheetWasOpen=false;
  $effect(()=>{if(sheetOpen)sheetWasOpen=true;else if(sheetWasOpen){sheetWasOpen=false;untrack(showRail);}});
  // The section at the top of the view, just under the page header.
  function currentStamp(){const y=window.scrollY+112;return stampForOffset?.(y)??stampAt(points,y);}
  $effect(()=>{context;controller?.abort();controller=undefined;clearTimeout(timer);clearTimeout(idleTimer);jumping=false;status='';active=false;revealed=false;dragging=false;keyboardFocus=false;lastScroll=window.scrollY;});
  $effect(()=>{items;target;stampForOffset;queueMicrotask(()=>refresh());});
  onMount(()=>{
    const mobile=matchMedia('(max-width:720px)');let frame=0,root:HTMLElement|null=null,observer:ResizeObserver|undefined;
    function measure(){
      const next=document.querySelector<HTMLElement>(target);
      if(root!==next){observer?.disconnect();root=next;if(root){observer=new ResizeObserver(schedule);observer.observe(root);}}
      const top=window.scrollY;
      const stamps=root&&!stampForOffset?new Map(items.map(item=>[item.id,item.stamp])):null;
      points=root&&stamps?Array.from(root.querySelectorAll<HTMLElement>('[data-entry-id]')).flatMap(node=>{const stamp=stamps.get(node.dataset.entryId!);return stamp===undefined?[]:[{top:node.getBoundingClientRect().top+top,stamp}];}):[];
      if(!mobile.matches||!root){scrollable=false;inView=false;return;}
      const rect=root.getBoundingClientRect();
      start=Math.max(0,rect.top+top-96);end=Math.max(start,rect.bottom+top-window.innerHeight+112);
      scrollable=end-start>24;
      inView=rect.top<window.innerHeight-120&&rect.bottom>112;
      position=end>start?Math.max(0,Math.min(1000,(top-start)/(end-start)*1000)):0;
      updateMonth();updateLift(rect);
    }
    function updateMonth(){stamp=currentStamp();}
    // The rail starts no higher than the collection, so the bubble never covers the controls above it (held while dragging).
    function updateLift(rect:DOMRect){if(dragging||!rail)return;const box=rail.getBoundingClientRect();lift=Math.max(0,Math.min(Math.round(rect.top-(box.top-lift)),Math.round(box.height+lift-200)));}
    function scroll(){if(!mobile.matches)return;
      // An open fallback date field shifts the page; revealing the rail would hide the field being typed in.
      if(!suspended&&scrollable&&window.scrollY!==lastScroll&&!document.activeElement?.matches('input[type=date]'))showRail();lastScroll=window.scrollY;if(frame)return;frame=requestAnimationFrame(()=>{frame=0;if(!root)return;const rect=root.getBoundingClientRect();inView=rect.top<innerHeight-120&&rect.bottom>112;position=end>start?Math.max(0,Math.min(1000,(scrollY-start)/(end-start)*1000)):0;updateMonth();updateLift(rect);});}
    function schedule(){if(frame)cancelAnimationFrame(frame);frame=requestAnimationFrame(()=>{frame=0;measure();});}
    refresh=schedule;measure();window.addEventListener('scroll',scroll,{passive:true});window.addEventListener('resize',schedule);window.addEventListener('pointerup',release);window.addEventListener('pointercancel',release);
    return()=>{controller?.abort();clearTimeout(timer);clearTimeout(idleTimer);clearTimeout(statusTimer);cancelAnimationFrame(frame);observer?.disconnect();window.removeEventListener('scroll',scroll);window.removeEventListener('resize',schedule);window.removeEventListener('pointerup',release);window.removeEventListener('pointercancel',release);refresh=()=>{};};
  });
</script>

{#if items.length>1&&scrollable}
  <nav class="mobile-timeline" class:in-view={visible} class:expanded={active||jumping} class:grabbed={dragging} aria-label="Fast collection navigation" bind:this={rail} style:--rail-lift={lift+'px'} inert={!visible} onfocusin={focus} onfocusout={blur}>
    <div class="timeline-track" bind:this={track}>
      <input class="timeline-range" type="range" min="0" max="1000" step="1" value={position} aria-label="Fast scroll through loaded items" aria-valuetext={chronological&&label.text?label.text:Math.round(position/10)+'% of loaded items'} oninput={move} onfocus={reveal}/>
      <span class="timeline-grab" style:top={`calc(${position/10}% - ${position*.044}px - 6px)`} aria-hidden="true" onpointerdown={event=>grab(event)}></span>
      {#if chronological&&label.text}<button type="button" class="rail-bubble" bind:this={bubble} style:top={`calc(${position/10}% - ${position*.044}px + 22px)`} aria-label={label.name} aria-haspopup="dialog" aria-expanded={sheetOpen} aria-disabled={busy||jumping||undefined} onpointerdown={event=>grab(event,true)} ontouchend={event=>{if(performance.now()-tappedAt<300&&event.cancelable)event.preventDefault();}} onclick={clickBubble}><span class="bubble-pill"><span class="bubble-text">{label.text}{#if hasMore}<small>Loaded items</small>{/if}</span><ChevronDown size={14} strokeWidth={2.5} aria-hidden="true"/></span></button>
      {:else}<output class="timeline-label" style:top={`calc(${position/10}% - ${position*.044}px + 22px)`} aria-hidden="true">{Math.round(position/10)+'%'}{#if hasMore}<small>Loaded items</small>{/if}</output>{/if}
    </div>
    {#if jumping}<button class="timeline-stop" aria-label="Stop date jump" onclick={stop}><X size={18}/></button>{/if}
    {#if status}<span class="timeline-status" role="status">{status}</span>{/if}
  </nav>
{:else if jumping||status}
  <div class="timeline-floating-status" role="status">{status}{#if jumping}<button type="button" class="timeline-stop" aria-label="Stop date jump" onclick={stop}><X size={18}/></button>{/if}</div>
{/if}

{#if chronological}
  <Sheet bind:open={sheetOpen} title="Jump to a date" description={dateBasis==='taken'?'Jump by date taken.':dateBasis==='added'?'Jump by date added to openBacky.':hasMore?'Choose a month to load its items.':''} origin={opener} className="jump-date-sheet" closeLabel="Close Jump to a date">
    <div class="jump-years" role="group" aria-label="Year">{#each grid.years as value (value)}<button type="button" class="jump-year" aria-pressed={value===shownYear} onclick={()=>year=value}>{value}</button>{/each}</div>
    <div class="jump-months" role="group" aria-label={'Months in '+shownYear}>
      {#each grid.months.get(shownYear)||[] as state,index (index)}<button type="button" class="jump-month" class:has={state==='has'} disabled={state==='empty'||busy||jumping} aria-label={monthNames[index]+' '+shownYear+(state==='empty'?', nothing here':'')} onclick={()=>chooseMonth(index)}>{monthNames[index]}</button>{/each}
    </div>
    <label class="jump-day">Or pick a day<input type="date" disabled={busy||jumping} onchange={chooseDay}/></label>
  </Sheet>
{/if}

<style>
  .mobile-timeline{display:none}
  @media(max-width:720px){
    .mobile-timeline{position:fixed;right:max(0px,var(--safe-right));top:calc(max(80px,var(--page-header-height,80px)) + var(--safe-top) + var(--rail-lift,0px));bottom:calc(96px + var(--safe-bottom));z-index:23;display:flex;align-items:center;flex-direction:column;width:32px;opacity:0;visibility:hidden;pointer-events:none;transition:opacity var(--spring-fade-duration,.25s) var(--spring-fade,ease),visibility 0s var(--spring-fade-duration,.25s)}
    .mobile-timeline.in-view{opacity:1;visibility:visible;transition-delay:0s}
    /* Only the bubble, Stop and the handle take touches; the rest of the rail lets them reach the tiles. */
    .mobile-timeline.in-view :is(.rail-bubble,.timeline-stop,.timeline-grab){pointer-events:auto}
    /* End above the floating Add button so the handle is never under it. */
    :global(.app-shell:has(.shell-blob)) .mobile-timeline{bottom:calc(164px + var(--safe-bottom))}
    /* And above the selection bar, whose measured height SelectionActionBar publishes. */
    :global(html:has(.selection-bar)) .mobile-timeline{bottom:var(--selection-bar-space,calc(150px + var(--safe-bottom)))}
    /* A drag-select near the right edge must reach the tiles, not the rail. */
    :global(html[data-drag-selecting]) .mobile-timeline{opacity:0}:global(html[data-drag-selecting]) .mobile-timeline *{pointer-events:none!important}
    .timeline-track{position:relative;width:32px;min-height:0;flex:1}
    .timeline-range{writing-mode:vertical-lr;direction:ltr;appearance:none;-webkit-appearance:none;display:block;width:32px;height:100%;min-height:0!important;padding:0;margin:0;border:0!important;border-radius:0;background:transparent!important;touch-action:none;pointer-events:none}
    /* The rail floats over the content with no gutter: the track is transparent, and only the
       handle and the bubble show, with an edge and a shadow that read over any photo. */
    /* The handle's touch area: 44px wide (reaching over the content's edge) and 56px tall. */
    .timeline-grab{position:absolute;right:0;width:44px;height:56px;touch-action:none;cursor:ns-resize}
    .timeline-range::-webkit-slider-runnable-track{width:3px;border-radius:3px;background:transparent}
    .timeline-range::-moz-range-track{width:3px;border-radius:3px;background:transparent}
    /* The apricot handle; an on-signal edge keeps it visible on the light page (3:1). */
    .timeline-range::-webkit-slider-thumb{appearance:none;-webkit-appearance:none;width:8px;height:44px;margin-left:-2.5px;border:0;border-radius:8px;background:var(--signal);box-shadow:0 0 0 1.5px var(--on-signal),0 0 0 3px rgb(255 255 255 / .7),0 2px 8px rgb(0 0 0 / .35);transition:transform var(--spring-space-fast-duration,.35s) var(--spring-space-fast,ease-out)}
    .timeline-range::-moz-range-thumb{width:8px;height:44px;border:0;border-radius:8px;background:var(--signal);box-shadow:0 0 0 1.5px var(--on-signal),0 0 0 3px rgb(255 255 255 / .7),0 2px 8px rgb(0 0 0 / .35);transition:transform var(--spring-space-fast-duration,.35s) var(--spring-space-fast,ease-out)}
    .grabbed .timeline-range::-webkit-slider-thumb,.timeline-range:active::-webkit-slider-thumb{transform:scale(1.6,1.25)}
    .grabbed .timeline-range::-moz-range-thumb,.timeline-range:active::-moz-range-thumb{transform:scale(1.6,1.25)}
    .timeline-range:focus{outline:none}
    .timeline-range:focus-visible{outline:2px solid var(--accent);outline-offset:-4px;border-radius:10px}
    .timeline-label{position:absolute;right:38px;display:block;width:max-content;max-width:170px;padding:8px 14px;border-radius:var(--radius-pill);background:var(--ink);color:var(--on-accent);font-size:.875rem;font-weight:650;line-height:1.25;pointer-events:none;font-variant-numeric:tabular-nums;box-shadow:0 0 0 1px rgb(255 255 255 / .35),0 4px 14px rgb(0 0 0 / .3);opacity:0;transform:translate(8px,-50%) scale(.9);transform-origin:right center;transition:opacity var(--spring-fade-fast-duration,.15s) var(--spring-fade-fast,ease),transform var(--spring-space-fast-duration,.35s) var(--spring-space-fast,ease-out)}
    .expanded .timeline-label,.timeline-track:focus-within .timeline-label{opacity:1;transform:translate(0,-50%)}.timeline-label small{display:block;margin-top:2px;color:inherit;font-size:.75rem;font-weight:500}
    /* The month bubble: a 44px-tall target around a dark pill that reads over any photo. It shows
       whenever the rail does and rides beside the handle. */
    .rail-bubble{position:absolute;right:30px;display:flex;align-items:center;width:max-content;max-width:190px;height:auto;min-height:44px!important;padding:0;border:0;border-radius:var(--radius-pill);background:transparent!important;box-shadow:none;color:var(--on-accent);touch-action:none;cursor:pointer;-webkit-tap-highlight-color:transparent;-webkit-touch-callout:none;user-select:none;transform:translateY(-50%)}
    .bubble-pill{display:flex;align-items:center;gap:6px;min-height:34px;padding:6px 10px 6px 14px;border-radius:var(--radius-pill);background:var(--ink);box-shadow:0 0 0 1px color-mix(in srgb,var(--on-accent) 35%,transparent),0 4px 14px color-mix(in srgb,var(--shade) 40%,transparent);font-size:.875rem;font-weight:650;line-height:1.2;font-variant-numeric:tabular-nums;white-space:nowrap;transform-origin:right center;transition:transform var(--spring-space-fast-duration,.35s) var(--spring-space-fast,ease-out)}
    .bubble-text small{display:block;margin-top:1px;color:inherit;font-size:.75rem;font-weight:500}
    .mobile-timeline:not(.expanded) .bubble-text small{display:none}
    .grabbed .bubble-pill{transform:scale(1.04)}
    .rail-bubble[aria-disabled=true]{cursor:default}.rail-bubble[aria-disabled=true] :global(svg){opacity:.5}
    .rail-bubble:focus{outline:none}
    .rail-bubble:focus-visible .bubble-pill{outline:3px solid var(--accent);outline-offset:2px}
    .timeline-stop{position:relative;display:grid;place-items:center;flex:none;width:36px;height:36px;min-height:36px!important;margin:6px 0;padding:0;border:0;border-radius:50%;background:var(--surface);box-shadow:0 2px 10px color-mix(in srgb,var(--shade) 18%,transparent),0 0 0 1px var(--line);color:var(--accent);cursor:pointer}
    .timeline-stop::before{content:'';position:absolute;inset:-4px}
    .timeline-status{position:absolute;right:44px;bottom:0;width:max-content;max-width:min(240px,calc(100vw - 72px));padding:8px 12px;border-radius:14px;background:var(--surface);box-shadow:0 0 0 1px var(--line);color:var(--ink);font-size:.875rem}
    .mobile-timeline:not(.expanded) .timeline-status{clip-path:inset(50%);width:1px;height:1px;padding:0;border:0;overflow:hidden}
    /* Hidden or suspended rails must not lift page controls above open menus. */
    :global(.workspace:has(.mobile-timeline.in-view) :is(.album-share-icon,.album-media-select,.library-select,.library-select-loaded,.controls-trigger,.uploader-trigger)){position:relative;z-index:24}
    :global(.workspace:has(.mobile-timeline) :is([data-entry-id],.photo-window)){scroll-margin-top:96px;scroll-margin-bottom:112px}
    /* The month bubble stands in for the headings' calendars while the rail shows. */
    :global(.workspace:has(.mobile-timeline.in-view) :is(.group-date-jump,.album-group-heading>input[type=date])){display:none}
  }
  .timeline-floating-status{position:fixed;left:50%;bottom:calc(100px + var(--safe-bottom));z-index:30;display:flex;align-items:center;gap:6px;padding:6px 8px 6px 14px;border-radius:var(--radius-pill);background:var(--ink);color:var(--on-accent);font-size:.875rem;transform:translateX(-50%)}
  .timeline-floating-status:not(:has(button)){padding-right:14px}
  .timeline-floating-status .timeline-stop{display:grid;place-items:center;width:32px;height:32px;min-height:32px!important;padding:0;border-radius:50%;color:inherit}
  .jump-years{display:flex;gap:8px;margin:-4px -20px 10px;padding:6px 20px;overflow-x:auto;scrollbar-width:none}
  .jump-year{flex:none;min-height:40px;padding:0 16px;border-radius:var(--radius-pill);background:var(--surface);box-shadow:0 0 0 1px var(--line);color:var(--muted);font-weight:650;font-variant-numeric:tabular-nums}
  .jump-year[aria-pressed=true]{background:var(--tint);box-shadow:0 0 0 1.5px var(--accent);color:var(--accent)}
  .jump-months{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:8px}
  .jump-month{min-height:52px;border-radius:16px;background:var(--bg);color:var(--ink);font-size:.9375rem;font-weight:500}
  .jump-month.has{background:var(--tint);color:var(--accent);font-weight:700}
  .jump-month:disabled{opacity:1;background:transparent;box-shadow:inset 0 0 0 1px var(--line);color:color-mix(in srgb,var(--muted) 55%,transparent);cursor:default}
  .jump-day{display:grid;gap:6px;margin-top:16px;color:var(--muted);font-size:.875rem;font-weight:600}
  .jump-year:focus-visible,.jump-month:focus-visible{outline:3px solid var(--accent);outline-offset:2px}
  @media(prefers-reduced-motion:no-preference){.jump-month,.jump-year{transition:background-color var(--spring-fade-fast-duration,.15s) var(--spring-fade-fast,ease)}}
  @media(prefers-reduced-motion:reduce){.mobile-timeline,.timeline-label,.bubble-pill{transition:none}.grabbed .bubble-pill{transform:none}.timeline-range::-webkit-slider-thumb{transition:none}}
  @media(forced-colors:active){.timeline-range{appearance:auto}.bubble-pill,.timeline-stop{border:1px solid ButtonText}.jump-month:disabled{color:GrayText}}
</style>
