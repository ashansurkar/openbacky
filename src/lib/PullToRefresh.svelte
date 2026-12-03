<script lang="ts">
  import {onMount} from 'svelte';
  import {getPageRefresh} from './page-refresh';
  import {Capacitor} from '@capacitor/core';
  import {pull} from './animation';

  export let disabled=false;
  export let refresh:()=>Promise<void>;
  const threshold=80;
  const editable='input,textarea,select,[contenteditable]:not([contenteditable="false"])';
  let distance=0,refreshing=false;
  // The rubber band slows the pull past the refresh point.
  $: band=pull(distance,threshold);

  const pageRefresh=getPageRefresh();
  let mounted=false;
  onMount(()=>{mounted=Capacitor.getPlatform()==='android';return ()=>{if(mounted)pageRefresh.set(null);};});
  $: if(mounted)pageRefresh.set(disabled||refreshing?null:refreshFromMenu);
  function refreshFromMenu(){return run(true);}
  function available(fromMenu=false){
    return !disabled&&!refreshing&&navigator.onLine&&(fromMenu||!document.querySelector('#mobile-navigation'))&&!document.querySelector(
      '[role="dialog"]:not(#mobile-navigation),[role="alertdialog"],dialog[open],[role="listbox"],.dropdown-panel,.global-search-form.expanded'
    );
  }
  async function run(fromMenu=false){
    if(!available(fromMenu))return;
    refreshing=true;
    try{await refresh();}finally{refreshing=false;}
  }
  function gesture(node:HTMLElement){
    const workspace=node.closest('main');
    if(!workspace)return;
    let origin:{id:number;x:number;y:number;url:string}|null=null;
    function reset(){origin=null;distance=0;}
    function start(event:TouchEvent){
      reset();
      const target=event.target;
      if(event.touches.length!==1||window.scrollY>0||!available()||!(target instanceof Element)||
        target.closest(editable+',form,nav,[role="slider"],video,audio,.mobile-timeline')||
        document.activeElement?.matches(editable))return;
      // Leave nested scroll panes and horizontal strips to their own gestures.
      for(let el:Element|null=target;el&&el!==workspace;el=el.parentElement){
        const style=getComputedStyle(el);
        if((el.scrollHeight>el.clientHeight&&/auto|scroll/.test(style.overflowY))||
          (el.scrollWidth>el.clientWidth&&/auto|scroll/.test(style.overflowX)))return;
      }
      const touch=event.touches[0];
      if(touch.clientX<20||touch.clientX>innerWidth-20)return;
      origin={id:touch.identifier,x:touch.clientX,y:touch.clientY,url:location.href};
    }
    function move(event:TouchEvent){
      if(!origin)return;
      const touch=event.touches[0];
      if(event.touches.length!==1||touch.identifier!==origin.id||window.scrollY>0||disabled||!event.cancelable){reset();return;}
      const dy=touch.clientY-origin.y,dx=Math.abs(touch.clientX-origin.x);
      if(Math.max(dx,Math.abs(dy))<6&&!distance)return;
      if(dy<=0||dx>dy){reset();return;}
      event.preventDefault();
      distance=dy;
    }
    function end(event:TouchEvent){
      const armed=origin&&event.changedTouches[0]?.identifier===origin.id&&event.touches.length===0&&
        location.href===origin.url&&window.scrollY<=0&&distance>=threshold;
      reset();
      if(armed)void run();
    }
    workspace.addEventListener('touchstart',start,{passive:true});
    workspace.addEventListener('touchmove',move,{passive:false});
    workspace.addEventListener('touchend',end);
    workspace.addEventListener('touchcancel',reset);
    return {destroy(){
      workspace.removeEventListener('touchstart',start);
      workspace.removeEventListener('touchmove',move);
      workspace.removeEventListener('touchend',end);
      workspace.removeEventListener('touchcancel',reset);
    }};
  }
</script>

{#if Capacitor.getPlatform()==='android'}
  <div use:gesture class="pull-status" role="status">
    {#if refreshing||distance>0}
      <span class="indicator" class:armed={band.armed||refreshing} class:refreshing style:--pull={refreshing?1:Math.min(1,distance/threshold)} style:--offset={refreshing?threshold*.5+'px':band.offset*.5+'px'}>
        <span class="pull-disc" aria-hidden="true"><img class="pull-backy backy-mark" src="/icons/brand/whale-64.png" srcset="/icons/brand/whale-128.png 2x" alt="" width="28" height="28"/></span>
        <span class="pull-label">{refreshing?'Refreshing…':band.armed?'Release to refresh':'Pull to refresh'}</span>
      </span>
    {/if}
  </div>
{/if}

<style>
  .pull-status{position:fixed;z-index:30;top:calc(var(--safe-top,0px) + var(--page-header-height,56px) + 6px);left:50%;transform:translateX(-50%);pointer-events:none}
  /* Backy rides a white disc that follows the finger with a rubber band, then swims while refreshing. */
  .indicator{display:flex;flex-direction:column;align-items:center;gap:6px;transform:translateY(var(--offset,0px))}
  .pull-disc{display:grid;place-items:center;width:48px;height:48px;border-radius:50%;background:var(--surface);box-shadow:0 6px 18px color-mix(in srgb,var(--shade) 18%,transparent),0 0 0 1px var(--line)}
  .armed .pull-disc{background:var(--tint);box-shadow:0 6px 18px color-mix(in srgb,var(--shade) 18%,transparent),0 0 0 2px var(--accent)}
  .pull-backy{width:28px;height:28px;opacity:calc(.4 + var(--pull,0) * .6);transform:rotate(calc((1 - var(--pull,0)) * -40deg)) scale(calc(.75 + var(--pull,0) * .25))}
  .pull-label{padding:4px 10px;border-radius:var(--radius-pill);background:var(--surface);box-shadow:0 0 0 1px var(--line);color:var(--ink);font-size:.8125rem;font-weight:650;white-space:nowrap}
  .armed .pull-label{color:var(--accent)}
  @media(prefers-reduced-motion:no-preference){
    .indicator{animation:pull-arrive var(--spring-fade-duration,.25s) var(--spring-fade,ease-out)}
    .indicator:not(.refreshing){transition:transform 60ms linear}
    .armed .pull-disc{animation:pull-settle var(--spring-reward-duration,.6s) var(--spring-reward,ease-out)}
    .refreshing .pull-backy{animation:pull-swim 1.4s ease-in-out infinite}
    @keyframes pull-arrive{from{opacity:0}}
    @keyframes pull-settle{from{transform:scale(.86)}}
    @keyframes pull-swim{0%,100%{transform:translateY(-2px) rotate(-8deg)}50%{transform:translateY(2px) rotate(8deg)}}
  }
  @media(prefers-reduced-motion:reduce){.indicator{transform:none}.pull-backy{transform:none}}
  :global(html:has(.pull-status)){overscroll-behavior-y:contain}
</style>
