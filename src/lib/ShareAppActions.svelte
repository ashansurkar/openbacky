<script lang="ts">
  // The app actions on public link and guest pages, where the app's header has its bell and avatar.
  // Wide screens show both as pills; phones fold them into one button that opens a small sheet.
  import {ArrowUpRight,LayoutGrid,Smartphone} from '@lucide/svelte';
  import Sheet from './shell/Sheet.svelte';
  let {showAndroid=false}:{showAndroid?:boolean}=$props();
  let open=$state(false),trigger=$state<HTMLButtonElement|null>(null);
  const play='https://play.google.com/store/apps/details?id=app.openbacky.android';
</script>

<nav class="public-app-links" aria-label="openBacky apps">
  <a class="button public-app-link" href="/" data-sveltekit-reload referrerpolicy="no-referrer">Open app</a>
  {#if showAndroid}<a class="button public-app-link" href={play} target="_blank" rel="noopener noreferrer" referrerpolicy="no-referrer"><Smartphone size={16} aria-hidden="true"/>Get the Android app</a>{/if}
</nav>
<button type="button" class="public-app-menu" bind:this={trigger} aria-label="openBacky apps" title="openBacky apps" aria-haspopup="dialog" aria-expanded={open} onclick={()=>open=true}><LayoutGrid size={21} aria-hidden="true"/></button>
<Sheet bind:open title="openBacky" description="Keep your photos in your own cloud." origin={trigger} className="public-apps-sheet" closeLabel="Close openBacky apps">
  <div class="public-apps-list">
    <a href="/" data-sveltekit-reload referrerpolicy="no-referrer"><span class="public-apps-icon"><img class="backy-mark" src="/icons/brand/whale-64.png" srcset="/icons/brand/whale-128.png 2x" alt="" width="28" height="28"/></span><span><strong>Open app</strong><small>Sign in, or continue in your browser</small></span><ArrowUpRight size={18} aria-hidden="true"/></a>
    {#if showAndroid}<a href={play} target="_blank" rel="noopener noreferrer" referrerpolicy="no-referrer"><span class="public-apps-icon"><Smartphone size={20} aria-hidden="true"/></span><span><strong>Get the Android app</strong><small>Back up your phone automatically</small></span><ArrowUpRight size={18} aria-hidden="true"/></a>{/if}
  </div>
</Sheet>

<style>
  .public-app-links{display:flex;align-items:center;gap:8px}
  .public-app-link{display:inline-flex;align-items:center;gap:7px;min-height:44px;padding:0 16px;border:0;border-radius:var(--radius-pill);background:var(--surface)!important;box-shadow:0 0 0 1px var(--line);color:var(--ink)!important;font-size:.875rem;font-weight:650;text-decoration:none;white-space:nowrap}
  .public-app-link:hover{background:var(--surface-raised)!important}
  .public-app-link:focus-visible,.public-app-menu:focus-visible{outline:3px solid var(--accent);outline-offset:2px}
  .public-app-menu{display:none;place-items:center;width:44px;height:44px;min-height:44px;padding:0;border:0;border-radius:50%;background:transparent;color:var(--on-shell)}
  .public-app-menu:hover{background:rgb(255 255 255 / .14)}
  /* Over a cover, the pills sit on the hero's ink scrim like the app's header controls. */
  :global(.shell-header.has-backdrop) .public-app-link{background:var(--hero-scrim)!important;box-shadow:none;color:var(--on-shell)!important;-webkit-backdrop-filter:blur(14px);backdrop-filter:blur(14px)}
  :global(.shell-header.has-backdrop) .public-app-link:hover{background:color-mix(in srgb,var(--shade) 84%,transparent)!important}
  :global(.shell-header.has-backdrop) :is(.public-app-link,.public-app-menu):focus-visible{outline-color:var(--on-shell);box-shadow:0 0 0 2px var(--ink)}
  :global(.shell-header.has-backdrop) .public-app-menu{background:var(--hero-scrim)}
  @media(max-width:720px){
    .public-app-links{display:none}
    .public-app-menu{display:grid}
    .public-app-menu:focus-visible{outline-color:var(--on-shell)}
    /* Compact phones (2026-11-29): an --icon-btn circle inside the full --hit touch box. */
    .public-app-menu{width:var(--hit);height:var(--hit);min-height:var(--hit);padding:calc((var(--hit) - var(--icon-btn)) / 2);background-clip:content-box!important}
  }
  .public-apps-list{display:grid;padding:4px 0 8px}
  .public-apps-list a{display:flex;align-items:center;gap:14px;min-height:64px;padding:8px 4px;color:var(--ink);text-decoration:none}
  .public-apps-list a+a{border-top:1px solid var(--line)}
  .public-apps-list a>span:nth-child(2){display:grid;gap:2px;flex:1;min-width:0}
  .public-apps-list strong{font-size:1rem;font-weight:650}.public-apps-list small{color:var(--muted);font-size:.8125rem}
  .public-apps-list a>:global(svg:last-child){flex:none;color:var(--muted)}
  .public-apps-list a:focus-visible{outline:3px solid var(--accent);outline-offset:-3px;border-radius:14px}
  .public-apps-icon{display:grid;place-items:center;flex:none;width:44px;height:44px;border-radius:var(--radius-well);background:var(--tint);color:var(--accent)}
</style>
