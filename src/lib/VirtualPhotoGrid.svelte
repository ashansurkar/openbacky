<script lang="ts" generics="T extends {id:string}">
  import {flushSync,onMount,untrack,type Snippet} from 'svelte';
  import type {DateGroup} from './media-presentation';
  import {photoGridLayout,type GridMetrics,type PinnedRow} from './photo-grid-layout';

  let {groups,heading,tile,gridClass='media-grid album-style-grid',idPrefix='library-group-',scrollport,groupGap=18}:
    {groups:DateGroup<T>[];heading?:Snippet<[DateGroup<T>]>;tile:Snippet<[T]>;gridClass?:string;idPrefix?:string;scrollport?:HTMLElement;groupGap?:number}=$props();
  let root:HTMLElement,probe:HTMLElement;
  let metrics=$state.raw<GridMetrics>({columns:3,tile:128,gap:3,heading:57,groupGap:18});
  let headings=$state.raw(new Map<string,number>());
  let top=$state(0),viewport=$state(800),focused=$state.raw<PinnedRow>(),pressed=$state.raw<PinnedRow>();
  let layout=$derived(photoGridLayout(groups,{...metrics,groupGap},headings));
  // Keep a viewport above and below the screen for quick flings and keyboard navigation.
  let visible=$derived(layout.window(top-viewport,top+2*viewport,[focused,pressed]));
  const pageTop=()=>root.getBoundingClientRect().top+window.scrollY;
  export function scrollTarget(id:string){
    const y=layout.topFor(id);if(y===undefined)return;
    return pageTop()+y-(parseFloat(getComputedStyle(root).scrollMarginTop)||0);
  }
  export function entryAt(pageY:number){return layout.entryAt(pageY-pageTop());}

  // Measure actual headings too: a long localized date or larger text may wrap.
  function measureHeading(node:HTMLElement,key:string){
    const observer=new ResizeObserver(()=>{
      const height=node.getBoundingClientRect().height;
      if(height&&height!==(headings.get(key)??metrics.heading))headings=new Map(headings).set(key,height);
    });
    observer.observe(node);return {destroy:()=>observer.disconnect()};
  }
  function pin(target:EventTarget|null):PinnedRow|undefined{
    if(!(target instanceof Element)||!root.contains(target))return;
    const group=target.closest<HTMLElement>('[data-photo-group]');if(!group)return;
    return {key:group.dataset.photoGroup!,row:Number(target.closest<HTMLElement>('[data-photo-row]')?.dataset.photoRow??-1)};
  }
  // A column change can move the focused entry into another keyed row, replacing its DOM.
  function focusForColumns(columns:number){
    const active=document.activeElement;
    if(!(active instanceof HTMLElement)||!root.contains(active))return;
    const card=active.closest<HTMLElement>('[data-entry-id]'),id=card?.dataset.entryId;
    const key=card?.closest<HTMLElement>('[data-photo-group]')?.dataset.photoGroup;
    if(!card||!id||key===undefined)return;
    const index=groups.find(group=>group.key===key)?.entries.findIndex(entry=>entry.id===id)??-1;
    const controls='button,a[href],input,select,textarea,[tabindex]';
    const control=Array.from(card.querySelectorAll<HTMLElement>(controls)).indexOf(active);
    if(index<0||control<0)return;
    const y=layout.topFor(id);
    const visible=y!==undefined&&y+metrics.tile>top&&y<top+viewport;
    return {anchor:visible?id:undefined,pin:{key,row:Math.floor(index/columns)},restore(){
      if(active.isConnected||document.activeElement!==document.body)return;
      const replacement=root.querySelector<HTMLElement>('[data-entry-id="'+CSS.escape(id)+'"]');
      replacement?.querySelectorAll<HTMLElement>(controls)[control]?.focus({preventScroll:true});
    }};
  }
  function viewportTop(){return scrollport?scrollport.getBoundingClientRect().top+scrollport.clientTop:0;}
  function readViewport(){top=viewportTop()-root.getBoundingClientRect().top;viewport=scrollport?.clientHeight??window.innerHeight;}
  onMount(()=>{
    let frame=0,frameReady=false,reflowing=false;
    function schedule(){if(!frame)frame=requestAnimationFrame(()=>{frame=0;readViewport();});}
    function measure(){
      const css=getComputedStyle(probe),tracks=css.gridTemplateColumns.split(/\s+/),tile=probe.getBoundingClientRect().height||parseFloat(tracks[0]);
      if(!(tile>0))return;
      const columns=tracks.length,gap=parseFloat(css.rowGap)||0;
      // Preserve the row under the header on rotation or a change of desktop grid density.
      if(columns!==metrics.columns||tile!==metrics.tile||gap!==metrics.gap){
        // Browsers can change the scroll position before firing resize. Use the last measured viewport.
        const offset=top+(scrollport?0:96);
        const focusMove=columns!==metrics.columns?focusForColumns(columns):undefined;
        const anchor=focusMove?.anchor??(frameReady&&offset>=0&&offset<layout.height?layout.entryAt(offset)?.id:undefined);
        const oldY=anchor?layout.topFor(anchor):undefined;
        const screenY=oldY===undefined?undefined:oldY-top;
        reflowing=!!focusMove;
        flushSync(()=>{
          if(focusMove)focused=focusMove.pin;
          metrics={...metrics,columns,tile,gap};headings=new Map();
        });
        reflowing=false;
        if(focusMove){focusMove.restore();focused=pin(document.activeElement);}
        const newY=anchor?layout.topFor(anchor):undefined;
        if(screenY!==undefined&&newY!==undefined){
          const delta=root.getBoundingClientRect().top-viewportTop()+newY-screenY;
          (scrollport??window).scrollBy({top:delta,behavior:'instant'});
        }
      }
      frameReady=true;readViewport();
    }
    const observer=new ResizeObserver(measure);observer.observe(probe);if(scrollport)observer.observe(scrollport);
    const pageObserver=new ResizeObserver(schedule);pageObserver.observe(document.body);
    const focus=(event:FocusEvent)=>focused=pin(event.target);
    const blur=(event:FocusEvent)=>{if(!reflowing)focused=pin(event.relatedTarget);};
    const down=(event:PointerEvent)=>pressed=pin(event.target);
    const up=()=>pressed=undefined;
    function keyboard(event:KeyboardEvent){
      if(event.key!=='Tab'||!(event.target instanceof HTMLElement))return;
      const rect=event.target.getBoundingClientRect();
      if(rect.bottom<viewportTop()||rect.top>viewportTop()+viewport){
        // A wheel scroll can leave keyboard focus on a distant, pinned row.
        // Mount its neighbours before the browser chooses the next tab stop.
        event.target.scrollIntoView({block:'center',behavior:'instant'});flushSync(readViewport);
      }
    }
    root.addEventListener('focusin',focus);root.addEventListener('focusout',blur);root.addEventListener('pointerdown',down,true);root.addEventListener('keydown',keyboard);
    window.addEventListener('pointerup',up);window.addEventListener('pointercancel',up);window.addEventListener('blur',up);
    const scroller=scrollport??window;
    scroller.addEventListener('scroll',schedule,{passive:true});window.addEventListener('resize',measure);
    measure();
    return ()=>{
      observer.disconnect();pageObserver.disconnect();cancelAnimationFrame(frame);
      root.removeEventListener('focusin',focus);root.removeEventListener('focusout',blur);root.removeEventListener('pointerdown',down,true);root.removeEventListener('keydown',keyboard);
      window.removeEventListener('pointerup',up);window.removeEventListener('pointercancel',up);window.removeEventListener('blur',up);
      scroller.removeEventListener('scroll',schedule);window.removeEventListener('resize',measure);
    };
  });
  $effect(()=>{groups;untrack(()=>{if(root)readViewport();});});
</script>

<div class="photo-window" bind:this={root} style:height={layout.height+'px'}>
  <div class={gridClass+' metrics'} bind:this={probe} aria-hidden="true"></div>
  {#each visible as part (part.group.key)}
    {@const group=part.group}
    <section data-photo-group={group.key} id={idPrefix+group.key} class="photo-section" style:top={group.top+'px'}>
      {#if group.key!=='all'&&heading}
        <div class="photo-heading" use:measureHeading={group.key}>{@render heading(group)}</div>
      {/if}
      {#each part.rows as row (row)}
        <div class={gridClass+' photo-row'} data-photo-row={row} style:top={group.gridTop-group.top+row*layout.pitch+'px'}>
          {#each group.entries.slice(row*layout.columns,(row+1)*layout.columns) as entry (entry.id)}
            {@render tile(entry)}
          {/each}
        </div>
      {/each}
    </section>
  {/each}
</div>

<style>
  .photo-window{position:relative;overflow-anchor:none}
  .photo-section,.metrics,.photo-row{position:absolute;inset-inline:0}
  .metrics,.photo-row{margin-block:0!important}
  .metrics{visibility:hidden;pointer-events:none}
  .photo-heading{display:flow-root}
</style>
