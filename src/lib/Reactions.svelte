<script lang="ts">
  import {fly} from 'svelte/transition';
  import {api} from './api';
  import {Plus} from '@lucide/svelte';
  import {prefersReducedMotion} from './animation';
  export let path:string;
  export let canReact=false;
  export let overlay=false;
  export let onChanged:(reactions:{reaction:string;count:number;mine:number}[])=>void=()=>{};
  const choices=['❤️','👍','😂','😮','😢','🎉','🙏'];
  let launcher:HTMLButtonElement;
  function dismissOutside(node:HTMLElement){
    const outside=(event:Event)=>{if(expanded&&!event.composedPath().includes(node))expanded=false;};
    const escape=(event:KeyboardEvent)=>{if(expanded&&event.key==='Escape'){event.preventDefault();event.stopPropagation();expanded=false;launcher?.focus();}};
    document.addEventListener('pointerdown',outside,true);document.addEventListener('focusin',outside,true);document.addEventListener('keydown',escape,true);
    return{destroy(){document.removeEventListener('pointerdown',outside,true);document.removeEventListener('focusin',outside,true);document.removeEventListener('keydown',escape,true);}};
  }
  let reactions:{reaction:string;count:number;mine:number}[]=[],busy=false,error='',loaded='',expanded=false;
  $: if(path!==loaded){loaded=path;expanded=false;void load(path);}
  async function load(target:string){reactions=[];error='';try{const result=await api(target);if(path===target)reactions=result.reactions;}catch(reason){if(path===target)error=(reason as Error).message;}}
  async function toggle(reaction:string){if(busy||!reaction)return;const target=path;busy=true;error='';try{const mine=reactions.some(item=>item.reaction===reaction&&item.mine),result=await api(target,mine?'DELETE':'PUT',{reaction});if(path===target){reactions=result.reactions;expanded=false;onChanged(reactions);}}catch(reason){if(path===target)error=(reason as Error).message;}finally{busy=false;}}
  $: shown=reactions.filter(item=>item.count>0);
</script>
<div use:dismissOutside class="reaction-control" class:overlay role="presentation" onpointerdown={(event)=>event.stopPropagation()} ondblclick={(event)=>event.stopPropagation()}>
{#each shown as item (item.reaction)}<button class="reaction-chip summary" class:chosen={!!item.mine} aria-label={item.reaction+' '+item.count+(item.mine?', including yours':'')} aria-pressed={!!item.mine} disabled={busy||(!canReact&&!item.mine)} onclick={()=>toggle(item.reaction)}><b>{item.reaction}</b><span>{item.count}</span></button>{/each}
<button bind:this={launcher} class="reaction-launcher" aria-label="Choose a reaction" aria-expanded={expanded} disabled={busy} title={canReact?'Choose a reaction':'View reactions'} onclick={()=>expanded=!expanded}><Plus size={17}/></button>
{#if expanded}<div class="reaction-picker" role="group" aria-label="Choose a reaction" transition:fly={{y:prefersReducedMotion()?0:6,duration:prefersReducedMotion()?0:180}}>{#each choices as choice}{@const selected=reactions.find(item=>item.reaction===choice)}<button class="reaction-chip" class:chosen={!!selected?.mine} aria-label={'React with '+choice} aria-pressed={!!selected?.mine} disabled={busy||(!canReact&&!selected?.mine)} onclick={()=>toggle(choice)}><b>{choice}</b>{#if selected?.count}<span>{selected.count}</span>{/if}</button>{/each}</div>{/if}
{#if error}<p class="reaction-error error" role="alert">{error}</p>{/if}
</div>
<style>
  .reaction-control{position:relative;display:flex;align-items:center;gap:6px}.reaction-control.overlay{position:absolute;right:12px;bottom:12px;z-index:5}
  .reaction-chip,.reaction-launcher{display:inline-flex;align-items:center;justify-content:center;gap:4px;min-width:44px;min-height:44px;padding:0 11px;border:0;border-radius:999px;background:var(--surface);box-shadow:0 0 0 1px var(--line);color:var(--ink)}
  .reaction-chip b{font-size:1.05rem;font-weight:400}.reaction-chip span{font-size:.9375rem;font-weight:700;font-variant-numeric:tabular-nums}
  .reaction-chip.chosen{background:var(--tint);box-shadow:0 0 0 1.5px var(--accent)}.reaction-chip:hover:not(:disabled),.reaction-launcher:hover:not(:disabled){background:var(--tint)}
  .reaction-launcher{width:44px;padding:0}
  .reaction-picker{position:absolute;right:0;bottom:calc(100% + 10px);z-index:4;display:flex;gap:2px;padding:4px;border-radius:999px;background:var(--surface);box-shadow:0 0 0 1px var(--line),0 10px 28px color-mix(in srgb,var(--shade) 16%,transparent);white-space:nowrap}
  .reaction-picker .reaction-chip{min-width:40px;min-height:44px;padding:0 6px;box-shadow:none;background:transparent}.reaction-picker .reaction-chip.chosen{background:var(--tint)}
  .reaction-error{position:absolute;right:0;bottom:calc(100% + 8px);width:max-content;max-width:min(330px,calc(100vw - 48px));margin:0;padding:8px 10px;border-radius:12px}
  @media(max-width:600px){.reaction-control.overlay{right:8px;bottom:8px}.reaction-picker .reaction-chip{min-width:36px;padding:0 4px}}
</style>
