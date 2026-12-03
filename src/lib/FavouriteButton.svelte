<script lang="ts">
  import {Star} from '@lucide/svelte';
  import {api} from './api';
  export let path:string;
  export let initial=false;
  export let compact=false;
  export let onChanged:(value:boolean)=>void=()=>{};
  let favourite=initial,busy=false,error='',lastInitial=initial,popped=false,popTimer:ReturnType<typeof setTimeout>|undefined;
  $: if(initial!==lastInitial){lastInitial=initial;favourite=initial;}
  async function toggle(event:MouseEvent){event.stopPropagation();if(busy)return;busy=true;error='';try{const result=await api(path,favourite?'DELETE':'PUT',{});favourite=!!result.favourite;onChanged(favourite);if(favourite){popped=true;clearTimeout(popTimer);popTimer=setTimeout(()=>popped=false,700);}}catch(reason){error=(reason as Error).message;}finally{busy=false;}}
</script>
<button class:compact class:chosen={favourite} class:popped class="favourite-button" aria-label={favourite?'Remove from favourites':'Add to favourites'} aria-pressed={favourite} disabled={busy} title={error||undefined} onclick={toggle}><Star size={compact?16:20} fill={favourite?'currentColor':'none'}/>{#if !compact}<span>{favourite?'Favourite':'Add to favourites'}</span>{/if}</button>
<style>.favourite-button{display:inline-flex;align-items:center;justify-content:center;gap:8px;min-height:42px;padding:8px 12px;border:1px solid var(--line);border-radius:12px;background:var(--surface-raised,var(--surface));color:var(--muted);font-weight:700}.favourite-button:hover,.favourite-button:focus-visible,.favourite-button.chosen{color:var(--gold);border-color:color-mix(in srgb,var(--gold) 55%,var(--line))}.favourite-button:focus-visible{outline:2px solid var(--blue);outline-offset:2px}.favourite-button>span{color:var(--ink)}
/* The tile toggle: a small dark blurred disc. An apricot star carries an on-signal outline to reach 3:1. */
.favourite-button.compact{width:30px;height:30px;min-height:0;padding:0;border:0;border-radius:50%;background:rgb(14 32 34 / .55);color:#fff;box-shadow:0 0 0 1px rgb(255 255 255 / .28);-webkit-backdrop-filter:blur(6px);backdrop-filter:blur(6px)}
.favourite-button.compact:hover,.favourite-button.compact:focus-visible{border:0;color:#fff;background:rgb(14 32 34 / .72)}
.favourite-button.compact.chosen :global(svg){fill:var(--signal);stroke:var(--on-signal);paint-order:stroke}
.favourite-button.compact:focus-visible{outline:3px solid var(--accent);outline-offset:2px}
/* Choosing a favourite springs the star once with a small apricot spark; loading a chosen one stays still. */
.favourite-button{position:relative}
@media(prefers-reduced-motion:no-preference){.popped :global(svg){animation:star-pop var(--spring-reward-duration,.6s) var(--spring-reward,ease-out)}.popped::after{content:'';position:absolute;left:50%;top:50%;width:34px;height:34px;margin:-17px 0 0 -17px;border-radius:50%;box-shadow:0 -16px 0 -13px var(--signal),11px -11px 0 -13px var(--signal),16px 0 0 -13px var(--signal),11px 11px 0 -13px var(--signal),0 16px 0 -13px var(--signal),-11px 11px 0 -13px var(--signal),-16px 0 0 -13px var(--signal),-11px -11px 0 -13px var(--signal);pointer-events:none;animation:star-burst 520ms var(--spring-fade,ease-out) both}.favourite-button:not(.compact).popped::after{left:24px}}
@keyframes star-pop{0%{transform:scale(.6) rotate(-20deg)}100%{transform:none}}
@keyframes star-burst{from{opacity:1;transform:scale(.5)}to{opacity:0;transform:scale(1.5)}}
</style>
