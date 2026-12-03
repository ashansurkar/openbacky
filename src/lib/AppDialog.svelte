<script lang="ts">
  // The app's dialog: Bits UI owns focus, Escape and outside clicks; the motion library moves it.
  // Phones show it as a bottom sheet that rises, and a dismissable one closes by dragging its grip
  // or title down. Wider screens centre it and let it settle in place. Each open dialog is an
  // Android Back layer, so Back closes it before whatever lies beneath (such as the viewer).
  import {onDestroy} from 'svelte';
  import {Dialog,AlertDialog} from 'bits-ui';
  import {ElementSpring,drag,nearestDetent,prefersReducedMotion,type MotionStyle} from './animation';
  import {dialogBackLayer} from './dialog';
  import {dragIgnores} from './sheet-drag';
  $: Root=role==='alertdialog'?AlertDialog.Root:Dialog.Root;

  export let open=false;
  export let role:'dialog'|'alertdialog'='dialog';
  export let label:string|undefined=undefined;
  export let labelledBy:string|undefined=undefined;
  export let className='';
  export let dismissable=true;
  export let onOpenChange:(open:boolean)=>void=()=>{};
  export let onKeydownCapture:(event:KeyboardEvent)=>void=()=>{};
  export let onCloseAutoFocus:(event:Event)=>void=()=>{};
  export let onOpenAutoFocus:(event:Event)=>void=()=>{};
  /** Content that brings its own full-bleed layout (a header, a scrolling body and a footer): it
   * fills the sheet edge to edge as one frame, with no inner card, under the grip. */
  export let flush=false;

  let content:HTMLElement|null=null,overlay:HTMLElement|null=null,entered:HTMLElement|null=null,leaving:HTMLElement|null=null;
  let panel:ElementSpring|undefined,shade:ElementSpring|undefined;
  const back=dialogBackLayer(()=>close());
  $: back.update(open);
  onDestroy(()=>back.destroy());

  function preventDismiss(event:Event){if(!dismissable)event.preventDefault();}
  function close(){if(!dismissable)return;open=false;onOpenChange(false);}

  const phone=()=>matchMedia('(max-width:720px)').matches;
  const still=(node:HTMLElement)=>node.classList.contains('media-viewer');
  /** Where the dialog rests while closed: below the screen on phones, a little low and faded on wider screens. */
  function closedStyle(node:HTMLElement):MotionStyle{
    if(prefersReducedMotion())return {opacity:0};
    return phone()?{y:node.offsetHeight||innerHeight}:{y:16,scale:.98,opacity:0};
  }
  function enter(node:HTMLElement){
    // Bits locks the body with pointer-events:none and marks its content auto; restore auto (not just
    // drop releaseInput's none), or the panel and backdrop inherit the body's lock and ignore taps.
    entered=node;leaving=null;node.style.pointerEvents='auto';if(overlay)overlay.style.pointerEvents='auto';if(still(node))return;
    panel=new ElementSpring(node,{},prefersReducedMotion()?'fade-fast':'space');panel.jump(closedStyle(node));
    void panel.to({y:0,scale:1,opacity:1}).then(settled=>{if(settled&&entered===node)panel?.clear();});
    if(overlay){shade=new ElementSpring(overlay,{opacity:0},'fade');shade.jump({opacity:0});void shade.to({opacity:1}).then(settled=>{if(settled)shade?.clear();});}
  }
  // Bits keeps a closing dialog mounted until its animations finish, so the exit runs in full. Motion
  // never delays input: the exit is short, and the moment it starts the panel and backdrop let
  // taps through and, unless another dialog is still open, the page scrolls again.
  function leave(node:HTMLElement){
    leaving=node;if(still(node))return;
    releaseInput(node);
    panel??=new ElementSpring(node,{},'space');void panel.to(closedStyle(node),{spring:prefersReducedMotion()?'fade-fast':'space-fast'});
    if(overlay){shade??=new ElementSpring(overlay,{},'fade');void shade.to({opacity:0},{spring:'fade-fast'});}
  }
  function releaseInput(node:HTMLElement){
    node.style.pointerEvents='none';if(overlay)overlay.style.pointerEvents='none';
    const others=Array.from(document.querySelectorAll('[role=dialog][data-state=open],[role=alertdialog][data-state=open]')).some(other=>other!==node&&!node.contains(other));
    // Bits restores the body's own style when the content unmounts; this only lifts its lock early.
    if(!others)document.body.style.removeProperty('overflow');
  }
  $: if(content&&open&&content!==entered)enter(content);
  $: if(content&&!open&&content!==leaving)leave(content);
  $: if(!content){entered=leaving=null;panel=shade=undefined;}

  // Drag the grip or the title down to close; a short drag springs back.
  function dragArea(node:HTMLElement){
    const sheet=node.closest<HTMLElement>('.modal')!,handles=[node,...Array.from(sheet.querySelectorAll<HTMLElement>(':scope>.modal-title'))];
    const stops=handles.map(handle=>drag(handle,{axis:'y',bounds:()=>({minY:0}),
      origin:()=>({x:0,y:panel?.value.y??0}),
      accept:event=>dismissable&&phone()&&!prefersReducedMotion()&&!(event.target as Element).closest(dragIgnores),
      start:()=>{panel??=new ElementSpring(sheet,{},'space');},
      move:({y})=>panel?.jump({y}),
      end:({y,vy,cancelled})=>{
        const height=sheet.offsetHeight,next=cancelled?0:nearestDetent([0,height],y,vy);
        if(next===height&&dismissable){close();return;}
        void panel?.to({y:0},{velocity:{y:vy}}).then(settled=>{if(settled)panel?.clear();});
      }}));
    return {destroy(){for(const stop of stops)stop();}};
  }
</script>

<svelte:component this={Root} bind:open onOpenChange={onOpenChange}>
  <Dialog.Portal>
    <Dialog.Overlay class="modal-backdrop app-dialog-backdrop" bind:ref={overlay}/>
    <Dialog.Content {role} class={'modal sheet-portal app-dialog '+(flush?'app-dialog-flush ':'')+className} aria-label={label} aria-labelledby={labelledBy} onEscapeKeydown={preventDismiss} onInteractOutside={preventDismiss} onkeydowncapture={onKeydownCapture} {onCloseAutoFocus} {onOpenAutoFocus} bind:ref={content}>
      {#if dismissable&&role==='dialog'}<div class="app-dialog-grip" aria-hidden="true" use:dragArea><span></span></div>{/if}
      <slot/>
    </Dialog.Content>
  </Dialog.Portal>
</svelte:component>

<style>
  /* Harbour dialogs: 28px corners on wider screens, a 36px-top sheet on phones (app.css), Archivo titles. */
  /* The springs above replace the older CSS sheet keyframes. */
  :global(.modal.app-dialog),:global(.app-dialog-backdrop){animation:none!important}
  :global(.modal.app-dialog:not(.media-viewer)){border:0;border-radius:var(--radius-dialog);box-shadow:0 24px 64px color-mix(in srgb,var(--shade) 18%,transparent)}
  :global(.modal.app-dialog:not(.media-viewer) .modal-title h2),:global(.modal.app-dialog:not(.media-viewer)>h2){font-size:1.375rem;font-weight:650;letter-spacing:-.02em;line-height:1.25}
  :global(.modal.app-dialog:not(.media-viewer) .modal-actions){gap:10px}
  .app-dialog-grip{display:none}
  /* Bits portals the content beside the backdrop, not inside it, so wider screens centre it here.
     `:where` keeps this a default that a dialog's own placement rule overrides. */
  @media(min-width:721px){:global(.app-dialog:where(.modal.sheet-portal:not(.media-viewer))){position:fixed;z-index:var(--layer-dialog);top:50%;left:50%;translate:-50% -50%;width:calc(100vw - 40px);max-height:calc(100dvh - 40px);overflow:auto}}
  /* Flush dialogs: one frame. The content fills the sheet below the grip, and any card it draws for
     the page loses its edge, corners, shadow and margins inside the sheet. */
  :global(.modal.app-dialog.app-dialog-flush){display:flex;flex-direction:column;padding:0!important;overflow:hidden}
  :global(.modal.app-dialog.app-dialog-flush>:not(.app-dialog-grip)){flex:1;min-height:0;margin:0!important;border:0!important;border-radius:0!important;box-shadow:none!important}
  @media(max-width:720px){
    /* Every phone dialog keeps its last button above the system navigation area. */
    :global(.modal.app-dialog:not(.media-viewer):not(.app-dialog-flush)){padding-bottom:calc(24px + var(--safe-bottom,0px))!important}
    /* A real grip replaces the drawn one, so a finger can drag it (44px tall). */
    :global(.modal.app-dialog:not(.media-viewer)::before){display:none}
    :global(.modal.app-dialog:not(.media-viewer)){box-shadow:0 -12px 40px color-mix(in srgb,var(--shade) 16%,transparent)}
    .app-dialog-grip{display:grid;place-items:center;height:44px;margin:-24px -20px 4px;cursor:grab;user-select:none;-webkit-user-select:none}
    .app-dialog-grip span{width:40px;height:5px;border-radius:var(--radius-pill);background:var(--line)}
    :global(.app-dialog-flush)>.app-dialog-grip{flex:none;height:32px;margin:0;padding-top:4px}
  }
</style>
