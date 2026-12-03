<script lang="ts">
  import SuperadminConfig from './SuperadminConfig.svelte';
  import AdminStorage from './AdminStorage.svelte';
  import AdminAnalytics from './AdminAnalytics.svelte';
  import {Settings2,ChartNoAxesColumn,HardDrive} from '@lucide/svelte';
  let tab:'Configuration'|'Analytics'|'Storage'='Configuration';
  // Analytics and Storage load on first open and stay mounted, so switching tabs keeps their state.
  let analyticsOpened=false,storageOpened=false;
</script>
<nav aria-label="Admin sections">
  <button class:active={tab==='Configuration'} aria-pressed={tab==='Configuration'} onclick={()=>tab='Configuration'}><Settings2 size={17} aria-hidden="true"/>Configuration</button>
  <button class:active={tab==='Analytics'} aria-pressed={tab==='Analytics'} onclick={()=>{tab='Analytics';analyticsOpened=true;}}><ChartNoAxesColumn size={17} aria-hidden="true"/>Analytics</button>
  <button class:active={tab==='Storage'} aria-pressed={tab==='Storage'} onclick={()=>{tab='Storage';storageOpened=true;}}><HardDrive size={17} aria-hidden="true"/>Storage</button>
</nav>
<div hidden={tab!=='Configuration'}><SuperadminConfig/></div>
{#if analyticsOpened}<div hidden={tab!=='Analytics'}><AdminAnalytics/></div>{/if}
{#if storageOpened}<div hidden={tab!=='Storage'}><AdminStorage/></div>{/if}
<style>
  nav{display:inline-flex;gap:2px;margin-bottom:20px;padding:4px;border-radius:var(--radius-pill);background:var(--surface);box-shadow:inset 0 0 0 1px var(--line)}
  nav button{display:inline-flex;align-items:center;gap:8px;min-height:44px;padding:8px 18px;background:none;border:0;border-radius:var(--radius-pill);font:inherit;font-weight:600;color:var(--muted)}
  nav button.active{background:var(--tint);color:var(--accent)}nav button:focus-visible{outline:3px solid var(--accent);outline-offset:2px}
  @media(max-width:520px){nav{display:flex;max-width:100%;overflow-x:auto;scrollbar-width:none}nav button{flex:1 0 auto;justify-content:center;padding:8px 10px;gap:6px}}
  /* Three labelled tabs still fit a 320px phone once the icons step aside. */
  @media(max-width:400px){nav button :global(svg){display:none}nav button{padding:8px;font-size:.9375rem}}
</style>
