<script lang="ts">
  // The You page: everything that is not a bottom-bar tab. Each row opens today's page;
  // gating comes from shell-destinations, the same rules as the wide-screen sidebar.
  import {ChevronDown,ChevronRight,UserRound,Smartphone,Bell,HardDrive,Copy,Trash2,House,CreditCard,Activity,ShieldCheck,Settings2,LogOut,MonitorSmartphone,MessageSquare,Lightbulb,ArrowUpRight} from '@lucide/svelte';
  import {Capacitor} from '@capacitor/core';
  import {App} from '@capacitor/app';
  import {onMount} from 'svelte';
  import type {Snippet} from 'svelte';
  import {youDestinations,type DestinationContext,type DestinationId} from '$lib/shell-destinations';
  import ThemePicker from './ThemePicker.svelte';
  import {choosePhotoDuration,photoDurations,slideshowSeconds} from '$lib/slideshow';
  import {feedbackHref,ideasBoardUrl} from '$lib/feedback';
  import {serverChoiceStatus} from '$lib/server-choice';

  let {user,context,unread=0,serverVersion=null,onOpen,onSignOut,after}:{
    user:{name:string;email:string;image?:string};context:DestinationContext;unread?:number;onOpen:(id:DestinationId)=>void;onSignOut:()=>void;
    /** The version this server runs, shown under Sign out in both editions. */
    serverVersion?:string|null;
    /** Extra content under a row, such as the phone cleanup entry under Free up space. */
    after?:Snippet<[DestinationId]>;
  }=$props();
  const icons:Partial<Record<DestinationId,typeof UserRound>>={account:UserRound,devices:MonitorSmartphone,inbox:Bell,storage:HardDrive,'free-up-space':Copy,trash:Trash2,'device-backup':Smartphone,users:House,billing:CreditCard,activity:Activity,operations:ShieldCheck,config:Settings2};
  let groups=$derived(youDestinations(context));
  // Help is for the hosted service; self-hosted people ask whoever runs their server. Both show the version.
  const hosted=$derived(context.authProvider==='magic');
  let appVersion=$state<string|null>(null);
  const feedback=$derived(feedbackHref({appVersion,userAgent:typeof navigator==='undefined'?'':navigator.userAgent}));
  // A self-hosted server reached over the home network instead of its public address (docs/HOME_NETWORK.md).
  let homeNetwork=$state(false);
  onMount(()=>{if(Capacitor.isNativePlatform())void App.getInfo().then(info=>appVersion=info.version+' ('+info.build+')').catch(()=>{});void serverChoiceStatus().then(status=>homeNetwork=!!status?.custom&&!!status.homeRoute);});
</script>

<div class="you-page">
  <button type="button" class="you-profile" onclick={()=>onOpen('account')}>
    <span class="avatar you-avatar">{#if user.image}<img src={user.image} alt=""/>{:else}{user.name.slice(0,1).toUpperCase()}{/if}</span>
    <span class="you-profile-text"><strong>{user.name}</strong><small>{user.email}</small></span>
    <ChevronRight size={20} aria-hidden="true"/>
  </button>
  {#each groups as group (group.label)}
    <section class="you-group" aria-labelledby={'you-group-'+group.label.replace(/\W+/g,'-').toLowerCase()}>
      <h2 id={'you-group-'+group.label.replace(/\W+/g,'-').toLowerCase()}>{group.label}</h2>
      <ul>{#each group.items as item (item.id)}{@const Icon=icons[item.id]??ChevronRight}
        <li><button type="button" class="you-row" data-destination={item.id} aria-label={item.id==='inbox'&&unread?`Inbox, ${unread} unread`:undefined} onclick={()=>onOpen(item.id)}>
          <span class="you-row-icon" aria-hidden="true"><Icon size={20}/></span>
          <span class="you-row-text"><strong>{item.label}</strong>{#if item.detail}<small>{item.detail}</small>{/if}</span>
          {#if item.id==='inbox'&&unread}<span class="you-row-count" aria-hidden="true">{unread>99?'99+':unread}</span>{/if}
          <ChevronRight size={18} aria-hidden="true"/>
        </button>{@render after?.(item.id)}</li>
      {/each}</ul>
    </section>
  {/each}
  {#if hosted}
    <section class="you-group" aria-labelledby="you-group-help">
      <h2 id="you-group-help">Help</h2>
      <ul>
        <li><a class="you-row" href={feedback}>
          <span class="you-row-icon" aria-hidden="true"><MessageSquare size={20}/></span>
          <span class="you-row-text"><strong>Send feedback</strong><small>Report a problem or ask a question by email</small></span>
          <ChevronRight size={18} aria-hidden="true"/>
        </a></li>
        <li><a class="you-row" href={ideasBoardUrl} target="_blank" rel="noopener noreferrer">
          <span class="you-row-icon" aria-hidden="true"><Lightbulb size={20}/></span>
          <span class="you-row-text"><strong>Suggest a feature</strong><small>Share and vote on ideas on our public board</small></span>
          <ArrowUpRight size={18} aria-hidden="true"/>
        </a></li>
      </ul>
    </section>
  {/if}
  <ThemePicker/>
  <section class="you-group slideshow" aria-labelledby="you-group-slideshow">
    <h2 id="you-group-slideshow">Slideshow</h2>
    <label for="photo-duration">Photo duration</label>
    <div class="duration-field">
      <select id="photo-duration" name="photo-duration" autocomplete="off" aria-describedby="slideshow-help" value={$slideshowSeconds} onchange={event=>choosePhotoDuration(Number(event.currentTarget.value))}>
        {#each photoDurations as seconds}
          <option value={seconds}>{seconds} {seconds===1?'second':'seconds'}</option>
        {/each}
      </select>
      <ChevronDown size={18} aria-hidden="true"/>
    </div>
    <p id="slideshow-help">In the viewer, choose More → Slideshow. Videos play in full.</p>
  </section>
  <button type="button" class="secondary you-sign-out" onclick={onSignOut}><LogOut size={18} aria-hidden="true"/>Sign out</button>
  {#if hosted||serverVersion||appVersion}<p class="you-about"><strong>openBacky</strong>{#if serverVersion}<span>{serverVersion}</span>{/if}{#if appVersion}<span>Android app {appVersion}</span>{/if}{#if homeNetwork}<span>Connected over your home network</span>{/if}</p>{/if}
</div>

<style>
  .slideshow label{display:block;margin:0 0 8px;color:var(--muted);font-size:var(--type-small);font-weight:600}
  .duration-field{display:grid;align-items:center;width:min(100%,20.5rem)}
  .duration-field select{grid-area:1/1;appearance:none;min-height:48px;width:100%;padding:10px 40px 10px 12px;cursor:pointer}
  .duration-field :global(svg){grid-area:1/1;justify-self:end;margin-inline-end:12px;pointer-events:none}
  .slideshow p{margin:8px 0 0;color:var(--muted);font-size:var(--type-small);text-wrap:pretty}
</style>
