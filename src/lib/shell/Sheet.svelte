<script lang="ts">
  // The shell's bottom sheet: Bits UI owns focus, Escape and scroll locking; the motion
  // library moves it. With an `origin`, it grows out of that element (a container
  // transform) and returns there. Drag the grip or the header to snap between detents or
  // close; a tap on the backdrop or Android Back closes it too. Every sheet built on this
  // gets all of that without wiring anything itself.
  import {Dialog} from 'bits-ui';
  import {tick,type Snippet} from 'svelte';
  import {X} from '@lucide/svelte';
  import {ElementSpring,drag,nearestDetent,prefersReducedMotion,type MotionStyle} from '$lib/animation';
  import {registerBackLayer} from '$lib/native-back-navigation';
  import {dragIgnores} from '$lib/sheet-drag';
  import {keepOriginOnTop,morphableOrigin,originClip} from './sheet-origin';

  type Detent='medium'|'full';
  let {open=$bindable(false),title,description='',origin=null,detents=['full'],className='',closeLabel='Close',onClose=()=>{},readOnly=false,children}:{
    open?:boolean;title:string;description?:string;origin?:HTMLElement|null;detents?:Detent[];className?:string;closeLabel?:string;onClose?:()=>void;
    /** Content with nothing to focus (a reference list): the body takes focus so keys can scroll it. */
    readOnly?:boolean;children:Snippet;
  }=$props();

  let shown=$state(false),dialogOpen=$state(false),sheet=$state<HTMLElement|null>(null),body=$state<HTMLElement|null>(null),handle=$state<HTMLElement|null>(null),backdrop=$state<HTMLElement|null>(null);
  // fade is the sheet's opacity under reduced motion: its own spring, so no keyframe carries the transform.
  let motion:ElementSpring|undefined,content:ElementSpring|undefined,shade:ElementSpring|undefined,fade:ElementSpring|undefined,run=0,detent=$state<Detent>('full');
  let releaseBack:(()=>void)|undefined,lowerOrigin:(()=>void)|undefined,leaveTimer:ReturnType<typeof setTimeout>|undefined,returnTo:HTMLElement|null=null;

  $effect(()=>{if(open)void enter();else if(shown)void leave();});

  /** The sheet clipped down to its origin's box, both measured now, in viewport coordinates. */
  function clipToOrigin():MotionStyle|null{
    if(!sheet||!morphableOrigin(origin))return null;
    return originClip(origin.getBoundingClientRect(),sheet.getBoundingClientRect(),motion?.value.y??0);
  }
  const mediumOffset=()=>detents.includes('medium')&&detents.includes('full')&&sheet?Math.round(sheet.offsetHeight*0.42):0;

  async function enter(){
    const current=++run;
    clearTimeout(leaveTimer);
    releaseBack??=registerBackLayer(close);
    detent=detents.includes('medium')?'medium':'full';
    // Reopened while still leaving (a quick second tap), it records the new opener too, so focus returns there.
    const active=document.activeElement,opener=active instanceof HTMLElement&&active!==document.body&&!sheet?.contains(active)?active:null;
    if(!shown){returnTo=opener;shown=true;dialogOpen=true;await tick();}
    else{if(!dialogOpen&&opener)returnTo=opener;dialogOpen=true;}
    if(current!==run||!sheet||!body||!backdrop)return;
    motion??=new ElementSpring(sheet,{},'space');content??=new ElementSpring(body,{},'fade');shade??=new ElementSpring(backdrop,{},'fade');fade??=new ElementSpring(sheet,{},'fade');
    lowerOrigin?.();lowerOrigin=undefined;
    const reduced=prefersReducedMotion(),clip=reduced?null:clipToOrigin(),rest=detent==='medium'?mediumOffset():0;
    // Reduced motion fades the whole sheet in place; fading only its contents left an empty panel on screen.
    if(reduced){motion.jump({y:rest});content.jump({opacity:1});if(!fade.animating){fade.jump({opacity:0});shade.jump({opacity:0});}void fade.to({opacity:1});}
    else if(!motion.animating){
      if(clip){motion.jump({...clip,y:0});content.jump({opacity:0});}
      else{motion.jump({y:sheet.offsetHeight});content.jump({opacity:1});}
      shade.jump({opacity:0});
    }
    void shade.to({opacity:1});void content.to({opacity:1});
    const settled=await motion.to({y:rest,...(clip?{clipTop:0,clipRight:0,clipBottom:0,clipLeft:0,clipRadius:36}:{})});
    if(settled&&current===run&&rest===0)motion.clear();
  }

  async function leave(){
    const current=++run;
    dialogOpen=false;releaseBack?.();releaseBack=undefined;
    const hide=()=>{if(current!==run)return;clearTimeout(leaveTimer);lowerOrigin?.();lowerOrigin=undefined;motion=content=shade=fade=undefined;shown=false;};
    if(!sheet||!motion||!content||!shade||!fade){hide();return;}
    // A closing sheet never lingers visible but inert, even when frames stop (the app in the background).
    leaveTimer=setTimeout(hide,900);
    const clip=prefersReducedMotion()?null:clipToOrigin();
    // The sheet shrinks under its origin, so the button stays on top until it is gone, wherever it lives.
    if(clip){lowerOrigin?.();lowerOrigin=keepOriginOnTop(origin);}
    void shade.to({opacity:0});
    const done=clip?Promise.all([content.to({opacity:0},{spring:'fade-fast'}),motion.to({...clip,y:0})]).then(([,settled])=>settled):prefersReducedMotion()?fade.to({opacity:0},{spring:'fade-fast'}):motion.to({y:sheet.offsetHeight});
    await done;
    hide();
  }

  function close(){if(!open)return;open=false;onClose();}

  // Bits returns focus with a plain focus(), which scrolls the page to that element. A tap on the
  // scroll rail's month bubble takes no focus, so that was a tile far up the page and closing
  // Jump to a date jumped to the top. Focus goes back to the same element, else the origin, in place.
  function restoreFocus(event:Event){
    event.preventDefault();
    for(const target of [returnTo,origin])if(target?.isConnected){target.focus({preventScroll:true});if(document.activeElement===target)break;}
    returnTo=null;
  }

  $effect(()=>()=>{clearTimeout(leaveTimer);releaseBack?.();lowerOrigin?.();});

  $effect(()=>{
    if(!handle||!sheet)return;
    const target=sheet;
    const stop=drag(handle,{axis:'y',origin:()=>({x:0,y:motion?.value.y??0}),bounds:()=>({minY:0}),
      accept:event=>!(event.target as Element).closest(dragIgnores),
      start:()=>{motion??=new ElementSpring(target,{},'space');},
      move:({y})=>motion?.jump({y}),
      end:({y,vy,cancelled})=>{
        const medium=mediumOffset(),stops=[0,...(medium?[medium]:[]),target.offsetHeight],next=cancelled?(detent==='medium'?medium:0):nearestDetent(stops,y,vy);
        if(next>=target.offsetHeight-1){close();return;}
        detent=next===0?'full':'medium';
        void motion?.to({y:next},{velocity:{y:vy}}).then(settled=>{if(settled&&next===0)motion?.clear();});
      }});
    return stop;
  });
</script>

{#if shown}
  <Dialog.Root open={dialogOpen} onOpenChange={next=>{if(!next)close();}}>
    <Dialog.Portal>
      <Dialog.Overlay forceMount>{#snippet child({props})}<div {...props} class="shell-sheet-backdrop" class:closing={!dialogOpen} bind:this={backdrop} onclick={close}></div>{/snippet}</Dialog.Overlay>
      <Dialog.Content forceMount onCloseAutoFocus={restoreFocus}>{#snippet child({props})}
        <div {...props} bind:this={sheet} class={'shell-sheet '+className} class:closing={!dialogOpen} inert={!dialogOpen} aria-hidden={dialogOpen?undefined:'true'} data-detent={detent} aria-describedby={description?props['aria-describedby'] as string|undefined:undefined}>
          <div class="shell-sheet-content" bind:this={body}>
            <!-- The drag area: the grip and the header, never shorter than 44px. -->
            <div class="shell-sheet-drag" bind:this={handle}>
              <div class="shell-sheet-handle" aria-hidden="true"><span></span></div>
              <header class="shell-sheet-header"><div><Dialog.Title class="shell-sheet-title">{title}</Dialog.Title>{#if description}<Dialog.Description class="shell-sheet-description">{description}</Dialog.Description>{/if}</div><Dialog.Close class="icon-button shell-sheet-close" aria-label={closeLabel}><X size={20}/></Dialog.Close></header>
            </div>
            <!-- svelte-ignore a11y_no_noninteractive_tabindex (scroll region needs keyboard access) -->
            <div class="shell-sheet-body" tabindex={readOnly?0:undefined}>{@render children()}</div>
          </div>
        </div>
      {/snippet}</Dialog.Content>
    </Dialog.Portal>
  </Dialog.Root>
{/if}
