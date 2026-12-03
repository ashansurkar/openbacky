<script lang="ts" generics="T extends string">
  // A two-to-four way choice as one pill (View options Layout: List and Grid). Equal segments,
  // icon plus label, 44px targets, and a selected pill that slides under the chosen option. It
  // is a radio group: one tab stop, arrow keys (and Home/End) move and choose.
  import type {Component} from 'svelte';
  let {label,options,value,onChange}:{label:string;options:{value:T;label:string;icon?:Component<{size?:number;'aria-hidden'?:boolean|'true'}>}[];value:T;onChange:(value:T)=>void}=$props();
  let index=$derived(Math.max(0,options.findIndex(option=>option.value===value)));
  let group=$state<HTMLElement|null>(null);
  function keys(event:KeyboardEvent){
    // Arrows step from the focused radio, which is the chosen one unless focus was moved by script or pointer.
    const radios=[...group?.querySelectorAll<HTMLElement>('[role=radio]')??[]],at=radios.indexOf(document.activeElement as HTMLElement),from=at<0?index:at;
    const last=options.length-1,step:Record<string,number>={ArrowRight:1,ArrowDown:1,ArrowLeft:-1,ArrowUp:-1};
    const next=event.key==='Home'?0:event.key==='End'?last:event.key in step?(from+step[event.key]+options.length)%options.length:-1;
    if(next<0)return;
    event.preventDefault();onChange(options[next].value);
    radios[next]?.focus();
  }
</script>

<div class="segmented" bind:this={group} role="radiogroup" aria-label={label} style={`--segments:${options.length};--chosen:${index}`} tabindex="-1" onkeydown={keys}>
  <span class="segmented-pill" aria-hidden="true"></span>
  {#each options as option,at (option.value)}
    {@const Icon=option.icon}
    <button type="button" role="radio" aria-checked={at===index} tabindex={at===index?0:-1} class:chosen={at===index} onclick={()=>onChange(option.value)}>{#if Icon}<Icon size={18} aria-hidden="true"/>{/if}<span>{option.label}</span></button>
  {/each}
</div>

<style>
  .segmented{position:relative;display:grid;grid-template-columns:repeat(var(--segments),minmax(0,1fr));width:100%;padding:4px;border-radius:var(--radius-pill);background:var(--tint);isolation:isolate}
  .segmented:focus{outline:none}
  .segmented-pill{position:absolute;z-index:-1;top:4px;bottom:4px;left:4px;width:calc((100% - 8px) / var(--segments));border-radius:var(--radius-pill);background:var(--surface);box-shadow:0 1px 3px color-mix(in srgb,var(--shade) 14%,transparent),0 0 0 1px var(--selection-edge,var(--line));transform:translateX(calc(var(--chosen) * 100%))}
  .segmented button{display:flex;align-items:center;justify-content:center;gap:8px;min-width:0;min-height:44px;height:44px;padding:0 12px;border:0;border-radius:var(--radius-pill);background:transparent;color:var(--muted);font-size:.9375rem;font-weight:600;white-space:nowrap}
  .segmented button span{overflow:hidden;text-overflow:ellipsis}
  .segmented button :global(svg){flex:none}
  .segmented button.chosen{color:var(--accent)}
  .segmented button:hover:not(.chosen){color:var(--ink)}
  .segmented button:focus-visible{outline:2px solid var(--accent);outline-offset:-2px}
  @media(prefers-reduced-motion:no-preference){.segmented-pill{transition:transform var(--spring-space-fast-duration,.35s) var(--spring-space-fast,ease-out)}.segmented button{transition:color var(--spring-fade-fast-duration,.15s) var(--spring-fade-fast,ease)}}
  @media(forced-colors:active){.segmented-pill{border:2px solid Highlight}}
</style>
