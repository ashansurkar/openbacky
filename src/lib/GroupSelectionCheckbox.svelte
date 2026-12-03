<script lang="ts">
  import {flushSync} from 'svelte';
  import {Check,Minus} from '@lucide/svelte';
  let {ids,selected,label,disabled=false,onToggle}:{ids:string[];selected:ReadonlySet<string>;label:string;disabled?:boolean;onToggle:()=>void}=$props();
  let count=$derived(ids.filter(id=>selected.has(id)).length);
  let checked=$derived(ids.length>0&&count===ids.length);
  let mixed=$derived(count>0&&!checked);
  function indeterminate(node:HTMLInputElement,value:boolean){node.indeterminate=value;return{update(value:boolean){node.indeterminate=value;}};}
</script>

{#if ids.length}<label class="group-selector" title={'Select items in '+label}>
  <input type="checkbox" aria-label={'Select items in '+label} {checked} {disabled} use:indeterminate={mixed} onchange={event=>{flushSync(onToggle);event.currentTarget.checked=checked;event.currentTarget.indeterminate=mixed;}}/>
  <span class="group-selector-face" class:chosen={checked||mixed} aria-hidden="true">{#if mixed}<Minus size={15}/>{:else if checked}<Check size={15}/>{/if}</span>
</label>{/if}

<style>
  .group-selector{position:relative;display:grid;place-items:center;flex:0 0 48px;width:48px;height:48px;margin:0 0 0 auto;gap:0;align-self:center;cursor:pointer}
  .group-selector input[type=checkbox]{position:absolute;inset:0;z-index:1;width:100%!important;height:100%!important;min-height:0;margin:0;padding:0;opacity:0;cursor:pointer}
  .group-selector .group-selector-face{display:grid;place-items:center;box-sizing:border-box;width:22px;height:22px;border:2px solid var(--control);border-radius:50%;background:var(--media-chip);color:var(--on-accent);pointer-events:none}
  .group-selector .group-selector-face.chosen{background:var(--accent);border-color:var(--accent)}
  @media(prefers-reduced-motion:no-preference){.group-selector .group-selector-face{transition:background-color var(--spring-fade-fast-duration) var(--spring-fade-fast),border-color var(--spring-fade-fast-duration) var(--spring-fade-fast)}.group-selector .group-selector-face.chosen :global(svg){animation:face-crease var(--spring-reward-duration) var(--spring-reward)}}
  @keyframes face-crease{from{opacity:0;transform:scale(.4) rotate(-14deg)}}
  .group-selector:has(input:disabled){opacity:.5;cursor:default}.group-selector input:disabled{cursor:default}
  .group-selector input:focus{outline:none}
  .group-selector input:focus-visible+.group-selector-face{outline:2px solid var(--accent);outline-offset:3px}
  @media(forced-colors:active){.group-selector input[type=checkbox]{inset:auto;width:22px!important;height:22px!important;opacity:1}.group-selector-face{visibility:hidden}.group-selector input:focus-visible{outline:2px solid Highlight;outline-offset:3px}}
</style>
