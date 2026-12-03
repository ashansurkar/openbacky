<script context="module" lang="ts">
  import type {Component} from 'svelte';
  export type SelectOption={value:string|number;label:string;group?:string;disabled?:boolean;icon?:Component<any>;hint?:string};
</script>

<script lang="ts">
  import {Check,ChevronDown} from '@lucide/svelte';
  import {Select} from 'bits-ui';

  export let value:string|number='';
  export let options:SelectOption[]=[];
  export let label='Select an option';
  export let disabled=false;
  export let placeholder='Choose an option';
  export let compact=false;
  export let bare=false;
  export let align:'start'|'end'='start';
  export let side:'top'|'bottom'='bottom';
  export let onChange:(value:string|number)=>void=()=>{};

  $: selected=options.find(option=>option.value===value);
  $: selectedIcon=selected?.icon;
  $: groups=options.reduce<{label:string;options:SelectOption[]}[]>((result,option)=>{const groupLabel=option.group||'';let group=result.find(item=>item.label===groupLabel);if(!group){group={label:groupLabel,options:[]};result.push(group);}group.options.push(option);return result;},[]);
  $: items=options.map(option=>({value:String(option.value),label:option.label,disabled:option.disabled}));
  $: stringValue=String(value);

  function change(next:string){const option=options.find(item=>String(item.value)===next);if(!option)return;value=option.value;onChange(value);}
</script>

{#snippet optionIcon(Icon:Component<any>|undefined,size:number)}{#if Icon}<Icon {size}/>{/if}{/snippet}

<Select.Root type="single" value={stringValue} onValueChange={change} {items} {disabled}>
  <div class:bare class:compact class="select-menu">
    <Select.Trigger class={'select-trigger '+(bare?'bare ':'')+(compact?'compact':'')} aria-label={label}>
      <span class="select-trigger-label">{@render optionIcon(selectedIcon,15)}<span>{selected?.label||placeholder}</span></span><ChevronDown size={17}/>
    </Select.Trigger>
  </div>
  <Select.Portal>
    <Select.Content class={'dropdown-panel select-content '+(align==='end'?'end':'')} {side} {align} sideOffset={8} collisionPadding={12}>
      <Select.Viewport class="select-options" aria-label={label+' options'}>
        {#each groups as group}
          {#if group.label}<Select.Group><Select.GroupHeading class="select-group">{group.label}</Select.GroupHeading>
            {#each group.options as option (String(option.value))}
              <Select.Item value={String(option.value)} label={option.label} disabled={option.disabled}>
                {#snippet children({selected})}<span class:selected class="select-option">{#if selected}<Check size={16}/>{:else if option.icon}{@render optionIcon(option.icon,16)}{:else}<i></i>{/if}<span class="select-option-text"><span>{option.label}</span>{#if option.hint}<small>{option.hint}</small>{/if}</span></span>{/snippet}
              </Select.Item>
            {/each}
          </Select.Group>{:else}
            {#each group.options as option (String(option.value))}
              <Select.Item value={String(option.value)} label={option.label} disabled={option.disabled}>
                {#snippet children({selected})}<span class:selected class="select-option">{#if selected}<Check size={16}/>{:else if option.icon}{@render optionIcon(option.icon,16)}{:else}<i></i>{/if}<span class="select-option-text"><span>{option.label}</span>{#if option.hint}<small>{option.hint}</small>{/if}</span></span>{/snippet}
              </Select.Item>
            {/each}
          {/if}
        {/each}
      </Select.Viewport>
    </Select.Content>
  </Select.Portal>
</Select.Root>

<style>
  :global(.select-content.dropdown-panel){z-index:var(--layer-select)}
  @media(prefers-reduced-motion:no-preference){:global(.select-content.dropdown-panel[data-state=open]){transform-origin:var(--bits-floating-transform-origin,top);animation:select-unfold var(--spring-space-fast-duration) var(--spring-space-fast)}}
  @keyframes -global-select-unfold{from{opacity:0;scale:.95}to{opacity:1;scale:1}}
  .select-menu{width:100%;min-width:0}.select-menu.compact{width:auto}.select-menu :global(.select-trigger){display:flex;align-items:center;justify-content:space-between;width:100%;min-height:48px;padding:10px 12px;border:1px solid var(--line);border-radius:12px;background:var(--surface-raised);color:var(--ink);font:inherit;text-align:left}.select-menu :global(.select-trigger-label){display:flex;align-items:center;gap:7px;min-width:0;flex:1}.select-menu :global(.select-trigger-label>span){min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.select-menu :global(.select-trigger svg){color:var(--muted)}.select-menu :global(.select-trigger.compact){min-height:40px;padding:7px 9px;border-radius:10px;font-size:.82rem}.select-menu :global(.select-trigger.bare){padding:0;border:0;border-radius:0;background:transparent}:global(.select-content){z-index:70;min-width:230px;max-width:min(320px,calc(100vw - 24px));padding:7px;border:1px solid var(--line);border-radius:14px;background:var(--surface);box-shadow:0 18px 45px #0007}:global(.select-options){display:grid;gap:1px;max-height:min(320px,50dvh,calc(var(--bits-select-content-available-height,100dvh) - 14px));overflow:auto;overscroll-behavior:contain}:global(.select-option){display:flex;align-items:center;justify-content:flex-start;gap:8px;width:100%;min-height:44px;padding:9px 11px;border-radius:10px;color:var(--ink);text-align:left}:global(.select-option[data-highlighted]),:global(.select-option:hover){background:var(--surface-raised)}:global(.select-option.selected){background:var(--selection,var(--soft));color:var(--ink)}:global(.select-option>i){display:block;width:16px;height:16px;flex:0 0 16px}:global(.select-option>svg){color:var(--accent)}:global(.select-option-text){display:grid;gap:1px;flex:1;min-width:0}:global(.select-option-text>span){min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}:global(.select-option-text small){color:var(--muted);font-size:max(10.5px,.68rem);line-height:1.25}:global(.select-group){margin:7px 10px 3px;color:var(--muted);font-size:.7rem;font-weight:650}
</style>
