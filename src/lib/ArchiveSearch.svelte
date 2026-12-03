<script lang="ts">
 import {onMount,tick} from 'svelte';
 import {ElementSpring,prefersReducedMotion} from './animation';
 import {registerBackLayer} from './native-back-navigation';
 import {requestSystemBars,type SystemBarsRequest} from './system-bars';
 import {Dialog} from 'bits-ui';
 import {Search,X} from '@lucide/svelte';
 import LibrarySearch from './LibrarySearch.svelte';
 import {readSearchViewState} from './search-view-state';
 export let albumId:string|null=null;
 export let onAlbum:(id:string)=>void;
 /** The shell's round search button opens this instead of the header trigger; the field grows out of it. */
 export let origin:HTMLElement|null=null;
 export let showTrigger=true;
 let open=false,state=readSearchViewState(new URLSearchParams()),content:HTMLDivElement|null=null,trigger:HTMLButtonElement;
 let removeBack:(()=>void)|undefined,systemBars:SystemBarsRequest|undefined,pendingAlbum:string|null=null;
 function hide(){open=false;removeBack?.();removeBack=undefined;systemBars?.release();systemBars=undefined;}
 function close(){if(history.state?.archiveSearch)history.back();else hide();}
 export function show(){state=readSearchViewState(new URLSearchParams(albumId?{album:albumId}:{}));history.pushState({...history.state,archiveSearch:true},'');open=true;removeBack?.();removeBack=registerBackLayer(close);systemBars??=requestSystemBars('light');void expand();}
 async function expand(){
  await tick();const from=origin?.isConnected?origin.getBoundingClientRect():null;
  if(!content||!from||prefersReducedMotion())return;
  const to=content.getBoundingClientRect(),spring=new ElementSpring(content,{},'space');
  spring.jump({clipTop:Math.max(0,from.top-to.top),clipRight:Math.max(0,to.right-from.right),clipBottom:Math.max(0,to.bottom-from.bottom),clipLeft:Math.max(0,from.left-to.left),clipRadius:from.height/2});
  void spring.to({clipTop:0,clipRight:0,clipBottom:0,clipLeft:0,clipRadius:0}).then(settled=>{if(settled)spring.clear();});
 }
 // Focus returns to whichever opener is on screen: the header trigger or the bar's button.
 function focusTrigger(){(trigger?.offsetParent?trigger:origin?.isConnected?origin:trigger)?.focus();}
 function chooseAlbum(id:string){if(history.state?.archiveSearch){pendingAlbum=id;close();}else{hide();onAlbum(id);}}
 onMount(()=>{const pop=(event:PopStateEvent)=>{if(!open)return;event.stopImmediatePropagation();hide();if(pendingAlbum){const id=pendingAlbum;pendingAlbum=null;onAlbum(id);}};window.addEventListener('popstate',pop,true);return()=>{window.removeEventListener('popstate',pop,true);removeBack?.();systemBars?.release();};});
</script>
{#if showTrigger}<button bind:this={trigger} class="icon-button archive-search-trigger" aria-label="Search your archive" aria-haspopup="dialog" onclick={show}><Search size={20}/></button>{/if}
<Dialog.Root {open} onOpenChange={next=>{if(!next)close();}}>{#if open}<Dialog.Portal><div class="modal-backdrop" role="presentation"><Dialog.Content bind:ref={content} onCloseAutoFocus={event=>{event.preventDefault();focusTrigger();}} onOpenAutoFocus={event=>{event.preventDefault();content?.querySelector<HTMLInputElement>('input')?.focus();}} class="archive-search-dialog" aria-labelledby="archive-search-title"><header><Dialog.Title id="archive-search-title">Search your archive</Dialog.Title><button class="icon-button" aria-label="Close search" onclick={close}><X size={22}/></button></header><p class="search-scope">{state.album?'Searching one album':'Searching your accessible archive'}{#if state.album}<button class="text-action" onclick={()=>state={...state,album:''}}>Search entire archive</button>{/if}</p><LibrarySearch {state} onViewChange={next=>state=next} onAlbum={chooseAlbum}/></Dialog.Content></div></Dialog.Portal>{/if}</Dialog.Root>
<style>
 /* Harbour search: a light full screen on phones (it asks for dark bar icons), a 28px dialog elsewhere. */
 .archive-search-trigger{margin-left:auto;min-width:48px;min-height:48px}
 :global(.archive-search-dialog){background:var(--bg);color:var(--ink);width:min(900px,calc(100vw - 48px));max-height:calc(100dvh - 64px);overflow:auto;overscroll-behavior:contain;border:0;border-radius:var(--radius-dialog);padding:24px 28px 28px;box-shadow:0 24px 64px color-mix(in srgb,var(--shade) 18%,transparent)}
 :global(.archive-search-dialog>header){display:flex;align-items:center;justify-content:space-between;gap:12px;margin-bottom:6px}
 :global(.archive-search-dialog>header .icon-button){width:44px;height:44px;border-radius:50%;background:var(--surface);box-shadow:0 0 0 1px var(--line)}
 :global(#archive-search-title){font-size:1.375rem;font-weight:650;letter-spacing:-.02em}
 .search-scope{display:flex;flex-wrap:wrap;gap:4px 12px;align-items:center;color:var(--muted);font-size:.875rem;margin:0 0 16px}.text-action{min-height:44px;padding:0;border:0;background:transparent;color:var(--accent);font-weight:600;text-decoration:underline;text-underline-offset:3px}
 @media(max-width:720px){:global(.archive-search-dialog){width:100%;height:100dvh;max-height:100dvh;border-radius:0;box-shadow:none;padding:calc(12px + env(safe-area-inset-top)) 16px calc(24px + env(safe-area-inset-bottom))}}
</style>
