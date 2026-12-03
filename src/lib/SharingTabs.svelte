<script lang="ts">
 import {tick} from 'svelte';
 import {Users,AtSign,Link2} from '@lucide/svelte';
 export let value:'household'|'external'|'link'='household';
 export let disabled=false;
 export let onChange:(next:'household'|'external'|'link')=>void=()=>{};
 const id='sharing-'+Math.random().toString(36).slice(2),tabs=[{value:'household' as const,label:'Household',icon:Users},{value:'external' as const,label:'People',icon:AtSign},{value:'link' as const,label:'Link',icon:Link2}];
 let root:HTMLDivElement;
 function select(next:typeof value){value=next;onChange(next);}
 async function keydown(event:KeyboardEvent,index:number){const next=event.key==='ArrowRight'?(index+1)%3:event.key==='ArrowLeft'?(index+2)%3:event.key==='Home'?0:event.key==='End'?2:null;if(next===null)return;event.preventDefault();select(tabs[next].value);await tick();root.querySelectorAll<HTMLButtonElement>('[role=tab]')[next]?.focus();}
</script>
<div class="sharing-tabs" role="tablist" aria-label="Share with" bind:this={root}>{#each tabs as tab,index}<button type="button" role="tab" {disabled} id={id+'-'+tab.value} aria-controls={id+'-panel'} aria-selected={value===tab.value} tabindex={value===tab.value?0:-1} class:active={value===tab.value} onclick={()=>select(tab.value)} onkeydown={event=>keydown(event,index)}><svelte:component this={tab.icon} size={16} aria-hidden="true"/>{tab.label}</button>{/each}</div>
<div class="sharing-panel" role="tabpanel" id={id+'-panel'} aria-labelledby={id+'-'+value}><slot/></div>
<style>
 .sharing-tabs{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:4px;padding:4px;border-radius:var(--radius-pill);background:var(--bg)}button{justify-content:center;gap:6px;min-height:44px;padding:8px 6px;border-radius:var(--radius-pill);color:var(--muted);font-size:.875rem;font-weight:600;white-space:normal;transition:background-color var(--spring-fade-fast-duration,.15s) var(--spring-fade-fast,ease),color var(--spring-fade-fast-duration,.15s) var(--spring-fade-fast,ease)}.active{background:var(--surface);color:var(--accent);box-shadow:0 1px 4px rgb(0 0 0 / .12)}button:focus-visible{outline:3px solid var(--accent);outline-offset:-3px}.sharing-panel{min-width:0;display:grid;gap:18px}@media(max-width:480px){button{font-size:.8125rem;min-height:48px}.sharing-tabs :global(svg){display:none}}
</style>
