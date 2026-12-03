<script lang="ts">
  // The tablet and desktop sidebar (Phase 9). Photos and Files sit under Library, then
  // Albums and Shared, then the You sections with You's gating (shell-destinations).
  // Tablets show a narrow rail with the tabs, Inbox and You; desktops add the You
  // sections, the storage card, sign out and the shortcut list. One pill marks the
  // active row and springs between rows, moving only with transform and opacity.
  import type {Snippet} from 'svelte';
  import {Image,FolderOpen,Images,UsersRound,UserRound,MonitorSmartphone,Bell,HardDrive,Copy,Trash2,Smartphone,House,CreditCard,Activity,ShieldCheck,Settings2,LogOut,Keyboard,RefreshCw} from '@lucide/svelte';
  import {ElementSpring} from '$lib/animation';
  import {opensInPlace,sidebarHref,type SidebarEntry} from '$lib/shell-destinations';

  let {sections,active,unread=0,account,youActive=false,onSelect,onYou,onHome,onSignOut,onShortcuts,onRefresh,storage}:{
    sections:{label:string;you:boolean;items:SidebarEntry[]}[];active:string|null;unread?:number;
    account:{name:string;image?:string};youActive?:boolean;
    onSelect:(entry:SidebarEntry)=>void;onYou:()=>void;onHome:()=>void;onSignOut:()=>void;onShortcuts:()=>void;onRefresh?:()=>void;
    /** The storage card's contents; the card itself opens Storage. */
    storage:{open:()=>void;body:Snippet};
  }=$props();
  const icons:Record<string,typeof Image>={photos:Image,files:FolderOpen,albums:Images,shared:UsersRound,account:UserRound,devices:MonitorSmartphone,inbox:Bell,storage:HardDrive,'free-up-space':Copy,trash:Trash2,'device-backup':Smartphone,users:House,billing:CreditCard,activity:Activity,operations:ShieldCheck,config:Settings2};
  const headingId=(label:string)=>'sidebar-group-'+label.replace(/\W+/g,'-').toLowerCase();
  // Where rows remain below the fold (an administrator in a short window), the list fades out at the bottom.
  let nav=$state<HTMLElement|null>(null),moreBelow=$state(false);
  function measureMore(){if(nav)moreBelow=nav.scrollTop+nav.clientHeight<nav.scrollHeight-1;}
  let list=$state<HTMLElement|null>(null),pill=$state<HTMLElement|null>(null),spring:ElementSpring|undefined,placed=false;

  function place(animate=true){
    if(!list||!pill)return;
    const button=active?list.querySelector<HTMLElement>(`[data-key="${CSS.escape(active)}"]`):null;
    spring??=new ElementSpring(pill,{y:0,opacity:0},'space-fast');
    // A row hidden in the rail (a You section) has no box; the pill fades out there.
    if(!button||!button.offsetHeight){void spring.to({opacity:0},{spring:'fade-fast'});placed=false;return;}
    pill.style.height=button.offsetHeight+'px';pill.style.width=button.offsetWidth+'px';pill.style.left=button.offsetLeft+'px';
    const y=button.offsetTop;
    if(!placed||!animate){spring.jump({y});placed=true;void spring.to({opacity:1},{spring:'fade-fast'});}
    else void spring.to({y,opacity:1});
  }
  $effect(()=>{void active;void sections;place();});
  // The rail and the full sidebar lay rows out differently, so a resize re-places the pill at once.
  $effect(()=>{if(!list)return;const observer=new ResizeObserver(()=>{place(false);measureMore();});observer.observe(list);if(nav)observer.observe(nav);return()=>observer.disconnect();});
</script>

<!-- Rows are links, so Ctrl or Cmd click opens a new tab. Sixteen rows can sit before the page, so keyboard users can jump past them. -->
<a class="skip-link" href="#workspace" onclick={event=>{event.preventDefault();document.getElementById('workspace')?.focus();}}>Skip to content</a>
<div class="sidebar-header">
  <a class="brand" href="/" title="openBacky" onclick={event=>{event.preventDefault();onHome();}}><img class="brand-whale backy-mark" src="/icons/brand/whale-64.png" srcset="/icons/brand/whale-128.png 2x" alt="" width="64" height="64"/><span class="brand-name">open<span>Backy</span></span></a>
</div>
<nav class="sidebar-nav" class:more-below={moreBelow} aria-label="Main navigation" bind:this={nav} onscroll={measureMore}>
  <div class="sidebar-list" bind:this={list}>
    <span class="sidebar-pill" bind:this={pill} aria-hidden="true"></span>
    {#if onRefresh}<button type="button" class="sidebar-item sidebar-refresh" title="Refresh page" onclick={onRefresh}><RefreshCw size={19} aria-hidden="true"/><span class="sidebar-label">Refresh page</span></button>{/if}
    {#each sections as section,index (section.label||index)}
      <div class="sidebar-section" class:sidebar-you={section.you}>
        {#if section.label}<span class="sidebar-heading" id={headingId(section.label)}>{section.label}</span>{/if}
        <ul aria-labelledby={section.label?headingId(section.label):undefined}>
          {#each section.items as item (item.key)}{@const Icon=icons[item.key]??UserRound}
            <li class:sidebar-rail-keep={item.key==='inbox'||item.key==='device-backup'}><a class="sidebar-item" class:active={item.key===active} href={sidebarHref(item)} data-key={item.key} aria-current={item.key===active?'page':undefined} title={item.label} aria-label={item.key==='inbox'&&unread?`Inbox, ${unread} unread`:undefined} onclick={event=>{if(!opensInPlace(event))return;event.preventDefault();onSelect(item);}}>
              <Icon size={19} aria-hidden="true"/><span class="sidebar-label">{item.label}</span>
              {#if item.key==='inbox'&&unread}<span class="nav-count nav-unread" aria-hidden="true">{unread>99?'99+':unread}</span>{/if}
            </a></li>
          {/each}
        </ul>
      </div>
    {/each}
  </div>
</nav>
<div class="sidebar-bottom">
  <button type="button" class="storage-card" title="Storage usage" aria-label="Storage usage" onclick={storage.open}>{@render storage.body()}</button>
  <div class="account">
    <button type="button" class="account-profile" class:active={youActive} title="You" aria-label="You" aria-current={youActive?'page':undefined} onclick={onYou}><span class="avatar">{#if account.image}<img src={account.image} alt="" width="32" height="32"/>{:else}{account.name.slice(0,1).toUpperCase()}{/if}</span><span class="account-name">You</span></button>
    <button type="button" class="icon-button sidebar-shortcuts" title="Keyboard shortcuts (?)" aria-label="Keyboard shortcuts" aria-keyshortcuts="Shift+?" onclick={onShortcuts}><Keyboard size={18} aria-hidden="true"/></button>
    <button type="button" class="icon-button sidebar-sign-out" title="Sign out" aria-label="Sign out" onclick={onSignOut}><LogOut size={17} aria-hidden="true"/></button>
  </div>
</div>
