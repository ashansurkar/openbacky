<script lang="ts">
  // The phone's floating bottom bar: one frosted-glass pill with the tabs, a thin divider and a
  // 46px search button at its end. The active tab is in the accent colour, with a short apricot mark
  // that springs between tabs (styled in shell.css, "Active tab"); pages with no tab hide the mark.
  import {Image,Images,FolderOpen,UsersRound,Smartphone,Search} from '@lucide/svelte';
  import {ElementSpring} from '$lib/animation';
  import type {ShellTab} from '$lib/shell-routes';

  let {tabs,active,onSelect,onSearch,searchButton=$bindable(null),hidden=false}:{
    tabs:ShellTab[];active:ShellTab|null;onSelect:(tab:ShellTab)=>void;onSearch:()=>void;searchButton?:HTMLButtonElement|null;
    /** Photos' selection bar takes the bar's place while selecting. */
    hidden?:boolean;
  }=$props();
  const labels:Record<ShellTab,string>={photos:'Photos',albums:'Albums',files:'Files',shared:'Shared',backup:'Backup'};
  const icons={photos:Image,albums:Images,files:FolderOpen,shared:UsersRound,backup:Smartphone};
  let list=$state<HTMLElement|null>(null),mark=$state<HTMLElement|null>(null),spring:ElementSpring|undefined,placed=false;

  $effect(()=>{
    const index=active?tabs.indexOf(active):-1;
    if(!list||!mark)return;
    const button=list.querySelectorAll<HTMLElement>('.shell-tab')[index];
    spring??=new ElementSpring(mark,{x:0,opacity:0},'space-fast');
    if(!button){void spring.to({opacity:0},{spring:'fade-fast'});placed=false;return;}
    const x=button.offsetLeft;
    // The first placement and a return from a page with no tab appear in place.
    if(!placed){spring.jump({x});placed=true;void spring.to({opacity:1},{spring:'fade-fast'});}
    else void spring.to({x,opacity:1});
  });
  function choose(tab:ShellTab){onSelect(tab);}
</script>

<div class="shell-bar-dock" class:selection-hidden={hidden} inert={hidden}>
  <nav class="shell-bar" aria-label="Main">
    <div class="shell-bar-tabs" bind:this={list} style:--tab-count={tabs.length}>
      <span class="shell-bar-mark" bind:this={mark} aria-hidden="true"></span>
      {#each tabs as tab (tab)}{@const Icon=icons[tab]}
        <button type="button" class="shell-tab" class:active={tab===active} data-tab={tab} aria-current={tab===active?'page':undefined} onclick={()=>choose(tab)}><Icon size={21} aria-hidden="true"/><span>{labels[tab]}</span></button>
      {/each}
    </div>
    <span class="shell-bar-divider" aria-hidden="true"></span>
    <button type="button" class="shell-search" bind:this={searchButton} aria-label="Search" title="Search" aria-haspopup="dialog" onclick={onSearch}><Search size={21} aria-hidden="true"/></button>
  </nav>
</div>
