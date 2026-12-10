<script lang="ts">
  // The arched page header: shell colour with an elliptical bottom edge, the page
  // title, the Inbox bell, the avatar that opens You, and the upload status line.
  // On phones it condenses as the page scrolls, moving only with transform, opacity and the
  // arch's clip path (its curve flattens into rounded corners); its empty area lets taps through to the page beneath. A long title (a section
  // page with a back arrow) shrinks to --type-title-min (22px, 19px on compact phones), then wraps to two lines, before it truncates.
  // A backdrop (an album's cover) grows the arch by `backdropExtent` and fills it; the header
  // then condenses at every width, the backdrop fading as the arch rises. Over a backdrop the title
  // sits large at the cover's bottom-left on a scrim, wrapping to two lines; the top row keeps the
  // back button and icons, and a compact copy of the title fades in there as the header condenses.
  // A `heroAction` (an album highlight's play control) sits under the title on the same scrim and
  // leaves with it.
  // A page can add a detail line and an aside (an album's count line and people): over a backdrop the
  // line sits under the title and the aside at the cover's bottom-right; on the plain header both take a
  // row under the title. Either way they fade as the header condenses.
  import {onMount,type Snippet} from 'svelte';
  import {Bell,RefreshCw} from '@lucide/svelte';
  import {condenseHeader,prefersReducedMotion} from '$lib/animation';

  // Pages outside the signed-in shell (public links, guest invitations) have no Inbox or You: they pass
  // `actions` instead, which take the bell and avatar's place and condense with them.
  let {title,subtitle='',detail='',className='',heading=$bindable(),avatar,unread=0,youActive=false,inboxActive=false,onYou,onInbox,onRefresh,leading,status,backdrop,backdropExtent,heroAction,aside,actions,children}:{
    title:string;subtitle?:string;detail?:string;className?:string;heading?:HTMLHeadingElement;
    avatar?:{name:string;image?:string};unread?:number;youActive?:boolean;inboxActive?:boolean;
    onYou?:()=>void;onInbox?:()=>void;onRefresh?:()=>void;leading?:Snippet;status?:Snippet;
    backdrop?:Snippet;backdropExtent?:{phone:string;wide:string};heroAction?:Snippet;aside?:Snippet;actions?:Snippet;children?:Snippet;
  }=$props();
  let header:HTMLElement,arch:HTMLElement,titleBlock:HTMLElement,lead=$state<HTMLElement|null>(null),compact=$state<HTMLElement|null>(null),statusRow=$state<HTMLElement|null>(null),backdropLayer=$state<HTMLElement|null>(null),scrim=$state<HTMLElement|null>(null),meta=$state<HTMLElement|null>(null),asideWidth=$state(0),condensed=$state(false);
  const phoneQuery='(max-width:720px)';
  // Density tokens from daylight.css, read where they are used so a phone and a wider window each get theirs.
  const token=(element:Element,name:string,fallback:number)=>parseFloat(getComputedStyle(element).getPropertyValue(name))||fallback;
  // Hyphenated words ("sign-in") stay whole when a long title wraps; the heading's text is unchanged.
  const titleParts=$derived(title.split(/(\S+-\S+)/));

  function fitTitle(){
    if(!heading)return;
    heading.style.removeProperty('font-size');heading.classList.remove('shell-title-wrap');
    // A hero title has the cover's full width and wraps to two lines at full size (shell.css).
    if(backdrop||!matchMedia(phoneQuery).matches)return;
    const overflows=()=>heading!.scrollWidth>heading!.clientWidth;
    let size=parseFloat(getComputedStyle(heading).fontSize);const smallestTitle=token(heading,'--type-title-min',22);
    while(overflows()&&size>smallestTitle){size=Math.max(smallestTitle,size-1);heading.style.setProperty('font-size',size+'px','important');}
    if(overflows())heading.classList.add('shell-title-wrap');
  }
  $effect(()=>{void title;void backdrop;fitTitle();});
  // A detail row or aside can arrive without changing the header's height, so it re-runs the condense.
  let resync=()=>{};
  $effect(()=>{void meta;resync();});

  onMount(()=>{
    const phone=matchMedia(phoneQuery);let effects:{destroy():void}[]=[],height=-1,width=-1,pinned=-1,span=96,quick=72;
    // Each page gives the header a different height, so the condense distance follows it. Under a
    // hero, what stays pinned is the condensed bar, so controls and the date rail measure from that.
    const publish=()=>header.parentElement?.style.setProperty('--page-header-height',(backdropLayer&&pinned>=0?pinned:header.offsetHeight)+'px');
    // The cover's bottom scrim stays solid up to the top of the hero title, whatever its line count.
    const cover=()=>{if(backdropLayer)header.style.setProperty('--hero-title-cover',Math.ceil(header.offsetHeight-titleBlock.offsetTop)+'px');};
    const measure=()=>{const next=header.offsetHeight;if(next!==height){height=next;sync();}cover();publish();},observer=new ResizeObserver(measure);
    const sync=()=>{
      for(const effect of effects)effect.destroy();effects=[];condensed=false;pinned=-1;
      const hero=!!backdropLayer;
      header.parentElement?.style.removeProperty('--hero-lift');
      if(!phone.matches&&!hero)return;
      // The arch rises to just below the title row. The title shrinks about its middle and lifts
      // 4px, so its condensed bottom is offsetTop + 0.87 × height - 4; the arch is cut 16px beneath
      // that. Under a hero the title row is the top row (back button, compact title, icons), measured the
      // same way so the condensed height every page reads stays what it was.
      const row=hero&&lead?lead:titleBlock,lift=Math.max(0,Math.round(header.offsetHeight-(row.offsetTop+row.offsetHeight*.87+12)));
      // Sticky page controls (such as the selection bar) pin under the condensed arch.
      header.parentElement?.style.setProperty('--shell-condensed-height',header.offsetHeight-lift+'px');
      pinned=header.offsetHeight-lift;
      // A highlight's tall hero scrolls away with the page: it condenses over its own lift, so no blank
      // band opens between the pinned bar and the content. Other headers, cover heroes included, keep
      // their short 96px condense. Rows anchored to the header rather than the cover (the aside, a
      // status line) fade within 72px either way.
      // Reduced motion snaps rather than follows the scroll, so it keeps the short condense.
      const tall=hero&&!!heroAction&&!prefersReducedMotion();
      span=tall?Math.max(96,lift):96;quick=tall?Math.max(72,Math.round(span*.75)):72;
      // A short album still gets the scroll room to finish condensing (shell.css, --hero-lift).
      if(tall)header.parentElement?.style.setProperty('--hero-lift',lift+'px');
      // Reduced motion snaps a hero straight to its condensed bar instead of following the scroll.
      const snap=(frames:Keyframe[])=>hero&&prefersReducedMotion()?frames.map(frame=>({...frame,easing:'step-end'})):frames;
      // The arch's curve flattens into rounded corners as it rises (shell.css, --arch-rest and
      // --arch-condensed); reduced motion snaps it on every page.
      const shape=(name:string)=>getComputedStyle(arch).getPropertyValue(name).trim(),reduced=prefersReducedMotion();
      // With a flat bottom, each row of the condensed bar centres between the status bar and that bottom:
      // `centre` is how far a box (its condensed top and height) moves so the gaps above and below match.
      const statusBar=phone.matches?parseFloat(getComputedStyle(header).paddingTop)-token(header,'--header-pad-top',14):0;
      const centre=(top:number,height:number)=>Math.round(((pinned-top-height)-(top-statusBar))/2);
      const account=header.querySelector<HTMLElement>('.shell-header-account'),idle=!!header.querySelector('.transfers-entry[data-state=idle]');
      const accountShift=account?centre(account.offsetTop,account.offsetHeight):0,leadShift=hero&&lead?centre(lead.offsetTop,lead.offsetHeight):0;
      const titleShift=centre(titleBlock.offsetTop+titleBlock.offsetHeight*.13-4,titleBlock.offsetHeight*.74)-4;
      const slide=(element:Element|null|undefined,shift:number)=>element&&shift?[condenseHeader(element,snap([{transform:'translateY(0)'},{transform:`translateY(${shift}px)`}]),{distance:span})]:[];
      effects=[
        condenseHeader(arch,snap([{transform:'translateY(0)'},{transform:`translateY(${-lift}px)`}]),{distance:span,onProgress:value=>condensed=value>.5}),
        condenseHeader(arch,[{clipPath:shape('--arch-rest')},{clipPath:shape('--arch-condensed')}].map(frame=>reduced?{...frame,easing:'step-end'}:frame),{distance:span}),
        ...(hero&&compact?heroTitle(snap,leadShift):[condenseHeader(titleBlock,snap([{transform:'translateY(0) scale(1)'},{transform:`translateY(${titleShift}px) scale(.74)`}]),{distance:span})]),
        ...slide(account,accountShift),...slide(hero?lead:null,leadShift),
        // An idle status sits in the title row and moves with the icons; a status line folds away.
        ...(phone.matches&&statusRow&&idle?slide(statusRow,accountShift):[]),
        ...(phone.matches&&statusRow&&!idle?[condenseHeader(statusRow,snap([{transform:'translateY(0)',opacity:1},{transform:'translateY(-24px)',opacity:0}]),{distance:72})]:[]),
        // The cover rises with the arch and fades out; the title's scrim fades as the title leaves it.
        ...(backdropLayer?[condenseHeader(backdropLayer,snap([{opacity:1},{opacity:0}]),{distance:span})]:[]),
        ...(scrim?[condenseHeader(scrim,snap([{opacity:1},{opacity:0}]),{distance:quick})]:[]),
        // The detail row or the cover's aside fades away early; reduced motion snaps it at any width.
        ...(meta?[condenseHeader(meta,[{transform:'translateY(0)',opacity:1},{transform:`translateY(${hero?8:-24}px)`,opacity:0}].map(frame=>reduced?{...frame,easing:'step-end'}:frame),{distance:72})]:[]),
      ];
    };
    // The hero title glides from the cover's bottom onto its compact copy in the top row, shrinking to
    // the copy's size and fading out as the copy fades in.
    const heroTitle=(snap:(frames:Keyframe[])=>Keyframe[],shift:number)=>{
      const from=titleBlock.getBoundingClientRect(),to=compact!.getBoundingClientRect(),size=parseFloat(getComputedStyle(heading!).fontSize),scale=parseFloat(getComputedStyle(compact!).fontSize)/size;
      const x=Math.round(to.left-from.left),y=Math.round(to.top+shift+to.height/2-(from.top+size*.55*scale));
      return[
        condenseHeader(titleBlock,snap([{transform:'translate(0,0) scale(1)',opacity:1},{transform:`translate(${x*.6}px,${y*.6}px) scale(${1-(1-scale)*.6})`,opacity:.9,offset:.6},{transform:`translate(${x}px,${y}px) scale(${scale})`,opacity:0}]),{distance:span}),
        condenseHeader(compact!,snap([{opacity:0},{opacity:0,offset:.6},{opacity:1}]),{distance:span}),
      ];
    };
    const refit=()=>{fitTitle();sync();};resync=()=>{if(height>=0)sync();};
    // The title's room changes with the header and with the icons beside it (a badge, the status).
    const room=new ResizeObserver(()=>{if(titleBlock.offsetWidth!==width){width=titleBlock.offsetWidth;fitTitle();}cover();});
    // The border box, since a backdrop grows the header's padding rather than its content.
    observer.observe(header,{box:'border-box'});room.observe(titleBlock);measure();phone.addEventListener('change',refit);void document.fonts?.ready.then(()=>{if(header.isConnected)fitTitle();});
    return()=>{resync=()=>{};header.parentElement?.style.removeProperty('--hero-lift');observer.disconnect();room.disconnect();phone.removeEventListener('change',refit);for(const effect of effects)effect.destroy();};
  });
</script>

<header class={'app-page-header shell-header '+className} class:condensed class:has-backdrop={!!backdrop} class:has-hero-action={!!backdrop&&!!heroAction} style:--hero-aside-width={backdrop&&aside?asideWidth+'px':undefined} style:--backdrop-extent-phone={backdropExtent?.phone} style:--backdrop-extent-wide={backdropExtent?.wide} bind:this={header}>
  <span class="shell-header-arch" bind:this={arch} aria-hidden="true">{#if backdrop}<span class="shell-header-backdrop" bind:this={backdropLayer}>{@render backdrop()}<span class="shell-title-scrim" bind:this={scrim}></span></span>{/if}</span>
  {#if backdrop}<div class="shell-header-lead" bind:this={lead}>{@render leading?.()}<span class="shell-header-compact" bind:this={compact} aria-hidden="true">{title}</span></div>{/if}
  <div class="app-page-title shell-header-title" bind:this={titleBlock}>{#if !backdrop}{@render leading?.()}{/if}<h1 bind:this={heading} tabindex="-1">{#each titleParts as part,index (index)}{#if index%2}<span class="shell-title-word">{part}</span>{:else}{part}{/if}{/each}</h1>{#if subtitle}<p class="page-subtitle">{subtitle}</p>{/if}{#if backdrop&&detail}<p class="shell-header-detail">{detail}</p>{/if}{#if backdrop&&heroAction}<div class="shell-header-hero-action">{@render heroAction()}</div>{/if}</div>
  {#if backdrop&&aside}<div class="shell-header-meta shell-header-aside" bind:this={meta} bind:clientWidth={asideWidth}>{@render aside()}</div>
  {:else if !backdrop&&(detail||aside)}<div class="shell-header-meta" bind:this={meta}>{#if detail}<p class="shell-header-detail">{detail}</p>{/if}{@render aside?.()}</div>{/if}
  {@render children?.()}
  <div class="shell-header-account">
    {#if actions}{@render actions()}{:else}
    <!-- The Android app's tappable alternative to pull to refresh. -->
    {#if onRefresh}<button type="button" class="shell-header-refresh" aria-label="Refresh page" title="Refresh page" onclick={onRefresh}><RefreshCw size={20} aria-hidden="true"/></button>{/if}
    <button type="button" class="shell-header-bell" class:active={inboxActive} aria-current={inboxActive?'page':undefined} aria-label={unread?`Inbox, ${unread} unread`:'Inbox'} title="Inbox" onclick={onInbox}><Bell size={21} aria-hidden="true"/>{#if unread}<span class="shell-header-unread" aria-hidden="true">{unread>99?'99+':unread}</span>{/if}</button>
    {#if avatar}<button type="button" class="shell-header-avatar" class:active={youActive} aria-current={youActive?'page':undefined} aria-label="You" title="You" onclick={onYou}><span class="avatar">{#if avatar.image}<img src={avatar.image} alt=""/>{:else}{avatar.name.slice(0,1).toUpperCase()}{/if}</span></button>{/if}
    {/if}
  </div>
  {#if status}<div class="shell-header-status" bind:this={statusRow}>{@render status()}</div>{/if}
</header>
