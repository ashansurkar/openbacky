<script lang="ts">
  import {onMount,tick} from 'svelte';
  import {X} from '@lucide/svelte';
  import AppDialog from './AppDialog.svelte';
  import Thumbnail from './Thumbnail.svelte';

  export let open=false;
  export let align:'start'|'end'='end';
  export let fill=false;
  export let fitViewport=false;
  export let boundary:HTMLElement|undefined=undefined;
  export let mobileSheet=false;
  export let sheetTitle='';
  export let sheetThumbnail:{path:string;spaceId:string;kind:string;focalX?:number|null;focalY?:number|null}|undefined=undefined;
  export let closeLabel='Close file actions';
  export let label='Options';
  export let onClose:()=>void=()=>{};

  let root:HTMLDivElement,panel:HTMLDivElement;
  let above=false,maxHeight='',mobile=false,offsetX=0;
  function positionPanel(){
    if(!open||!fitViewport||!root||!panel)return;
    const anchor=root.getBoundingClientRect(),nav=document.querySelector<HTMLElement>('.bottom-nav');
    const navTop=nav&&getComputedStyle(nav).display!=='none'?nav.getBoundingClientRect().top:Infinity;
    const bounds=boundary?.getBoundingClientRect();
    const top=Math.max(20,bounds?bounds.top+8:0),bottom=Math.min(window.innerHeight-12,navTop-8,bounds?bounds.bottom-8:Infinity);
    const below=Math.max(0,bottom-anchor.bottom-8),aboveSpace=Math.max(0,anchor.top-top);
    const left=align==='end'?anchor.right-panel.offsetWidth:anchor.left;
    const minLeft=Math.max(16,bounds?bounds.left+8:0),maxRight=Math.min(window.innerWidth-16,bounds?bounds.right-8:Infinity);
    offsetX=Math.max(minLeft-left,Math.min(0,maxRight-left-panel.offsetWidth));
    const desired=mobileSheet?panel.scrollHeight:168;
    above=below<desired&&aboveSpace>below;
    maxHeight=Math.floor(Math.min(mobileSheet?440:168,above?aboveSpace:below))+'px';
  }
  $: if(open&&fitViewport)void tick().then(positionPanel);
  function close(){if(!open)return;open=false;onClose();}
  function sheetKeydown(event:KeyboardEvent){
    if(event.key==='Escape'){event.preventDefault();event.stopPropagation();close();return;}
    if(event.key!=='Tab')return;
    // WebKit can skip buttons during native Tab navigation and leave the scope.
    const actions=Array.from((event.currentTarget as HTMLElement).querySelectorAll<HTMLElement>('button:not(:disabled),a[href]')).filter(node=>node.tabIndex>=0&&node.getClientRects().length);
    if(!actions.length)return;
    event.preventDefault();event.stopPropagation();
    const index=actions.indexOf(document.activeElement as HTMLElement),next=index<0?(event.shiftKey?actions.length-1:0):(index+(event.shiftKey?-1:1)+actions.length)%actions.length;
    actions[next].focus();
  }
  function restoreSheetFocus(event:Event){event.preventDefault();root.querySelector<HTMLButtonElement>('button[aria-expanded]')?.focus();}
  onMount(()=>{const query=matchMedia('(max-width:720px)'),update=()=>{mobile=query.matches;void tick().then(positionPanel);};update();query.addEventListener('change',update);const outside=(event:PointerEvent)=>{if(mobileSheet&&mobile)return;if(open&&!root.contains(event.target as Node)&&!((event.target as Element).closest('.select-content')&&root.querySelector('.select-trigger[aria-expanded="true"]')))close();},escape=(event:KeyboardEvent)=>{if(event.key==='Escape'&&open&&!(mobileSheet&&mobile)){event.stopPropagation();close();}};document.addEventListener('pointerdown',outside);document.addEventListener('keydown',escape);window.addEventListener('resize',positionPanel);return()=>{query.removeEventListener('change',update);document.removeEventListener('pointerdown',outside);document.removeEventListener('keydown',escape);window.removeEventListener('resize',positionPanel);};});
</script>

<div bind:this={root} class:fill class="dropdown-root">
  <slot name="trigger"/>
  {#if mobileSheet&&mobile}
    <AppDialog {open} {label} className="item-action-sheet" onKeydownCapture={sheetKeydown} onCloseAutoFocus={restoreSheetFocus} onOpenChange={value=>{if(!value)close();}}>
      <header class="action-sheet-header">{#if sheetThumbnail}<span class="action-sheet-thumbnail" aria-hidden="true"><Thumbnail path={sheetThumbnail.path} spaceId={sheetThumbnail.spaceId} kind={sheetThumbnail.kind} focalX={sheetThumbnail.focalX} focalY={sheetThumbnail.focalY} variant="library"/></span>{/if}<h2>{sheetTitle||label}</h2><button type="button" aria-label={closeLabel} onclick={close}><X size={20}/></button></header>
      <div class="sheet-actions"><slot/></div>
    </AppDialog>
  {:else if open}<div bind:this={panel} class:end={align==='end'} class:above={fitViewport&&above} class="dropdown-panel" style:transform={fitViewport?`translateX(${offsetX}px)`:undefined} style:max-height={fitViewport?maxHeight:undefined} style:overflow-y={fitViewport?'auto':undefined} aria-label={label}><slot/></div>{/if}
</div>

<style>
  .action-sheet-header{position:sticky;top:0;z-index:1;background:var(--surface);display:flex;align-items:flex-start;gap:16px;padding-bottom:16px;border-bottom:1px solid var(--line)}.action-sheet-thumbnail{flex:none;width:48px;height:48px;border-radius:8px;background:var(--surface-raised)}.action-sheet-header:has(.action-sheet-thumbnail){align-items:center;gap:12px}.action-sheet-header h2{flex:1;min-width:0;overflow-wrap:anywhere;font-size:1rem;line-height:1.4}.action-sheet-header>button{flex:none;width:44px;min-height:44px;padding:0;border-radius:10px;background:var(--surface-raised)}.sheet-actions{display:grid;padding-top:8px}.sheet-actions :global(button),.sheet-actions :global(a){display:flex;align-items:center;justify-content:flex-start;gap:12px;min-height:48px;width:100%;padding:12px;border-radius:10px;color:var(--ink);text-decoration:none;text-align:left;font-size:.875rem}.sheet-actions :global(button:hover),.sheet-actions :global(a:hover){background:var(--surface-raised)}.sheet-actions :global(.destructive){margin-top:8px;border-top:1px solid var(--line);border-radius:0;color:var(--coral,var(--ink))}
  .dropdown-root{position:relative;display:inline-flex}.dropdown-root.fill{display:flex;width:100%;min-width:0}.dropdown-panel{position:absolute;left:0;top:calc(100% + 8px);z-index:150;width:max-content;min-width:100%;max-width:calc(100vw - 32px);padding:6px;border:1px solid var(--line);border-radius:var(--radius-menu);background:var(--surface);box-shadow:0 8px 24px color-mix(in srgb,var(--shade) 12%,transparent)}.dropdown-panel.end{right:0;left:auto}.dropdown-panel.above{top:auto;bottom:calc(100% + 8px)}.dropdown-panel :global(button),.dropdown-panel :global(a),.dropdown-panel :global(.collection-upload>button){display:flex;align-items:center;justify-content:flex-start;width:100%;min-height:36px;padding:6px 10px;border:0!important;border-radius:9px;background:transparent!important;color:var(--ink)!important;text-align:left;text-decoration:none}.dropdown-panel :global(button:hover:not(:disabled)),.dropdown-panel :global(a:hover),.dropdown-panel :global(button:focus-visible),.dropdown-panel :global(a:focus-visible){background:var(--surface-raised)!important}.dropdown-panel :global(.collection-upload){display:block}.dropdown-panel :global(.collection-upload>button.secondary){box-shadow:none!important}.dropdown-panel :global(strong),.dropdown-panel :global(small){display:block}.dropdown-panel :global(small){margin-top:2px;color:var(--muted);font-weight:400}.dropdown-panel :global(.destructive){color:var(--danger)!important}
  /* Menus unfold from their trigger. Individual `scale` leaves the viewport-fit `transform` untouched. */
  @media(prefers-reduced-motion:no-preference){
    .dropdown-panel{transform-origin:top left;animation:menu-unfold var(--spring-space-fast-duration) var(--spring-space-fast)}
    .dropdown-panel.end{transform-origin:top right}.dropdown-panel.above{transform-origin:bottom left;animation-name:menu-unfold-up}.dropdown-panel.above.end{transform-origin:bottom right}
  }
  /* No clip-path: clipped areas would let taps fall through the menu while it opens. */
  @keyframes menu-unfold{from{opacity:0;scale:.94 .86}to{opacity:1;scale:1}}
  @keyframes menu-unfold-up{from{opacity:0;scale:.94 .86}to{opacity:1;scale:1}}
</style>
