<script lang="ts">
  // The frame of a public link or guest invitation, built from the app's own pieces: the arched header
  // (an album's cover as its hero), the brand where the app has its back button, and the app actions
  // where it has its bell and avatar. Pages say "Shared with you" and never name who shared.
  import {onMount,type Snippet} from 'svelte';
  import {ArrowLeft,ArrowUpRight} from '@lucide/svelte';
  import ArchedHeader from './shell/ArchedHeader.svelte';
  import Thumbnail from './Thumbnail.svelte';
  import ShareAppActions from './ShareAppActions.svelte';
  import {albumHeroExtentCss,type AlbumHeroCover} from './album-hero';
  import {registerBackLayer} from './native-back-navigation';
  let {title,detail='',cover=null,back=null,showAndroid=false,invitation=false,children}:{
    title:string;detail?:string;cover?:AlbumHeroCover|null;
    /** Inside a shared folder: the way up, which Android Back also takes. */
    back?:{label:string;onBack:()=>void}|null;
    showAndroid?:boolean;
    /** The page shows content, so it may carry the quiet invitation (hosted only). */
    invitation?:boolean;children:Snippet;
  }=$props();
  // The invitation is for visitors to the hosted service; self-hosted installs and signed-in people never see it.
  let hosted=$state(false);
  onMount(()=>{
    const controller=new AbortController();
    void fetch('/api/auth/status',{signal:controller.signal}).then(async response=>{if(!response.ok)return;const status=await response.json();hosted=status.authProvider==='magic'&&!status.user;}).catch(()=>{});
    return()=>controller.abort();
  });
  $effect(()=>{const current=back;if(!current)return;return registerBackLayer(()=>current.onBack());});
</script>

{#snippet brand()}<a class="public-brand" href="https://openbacky.com/" referrerpolicy="no-referrer" aria-label="openBacky"><span class="public-brand-mark" aria-hidden="true"><img class="backy-mark" src="/icons/brand/whale-64.png" srcset="/icons/brand/whale-128.png 2x" alt="" width="64" height="64"/></span><span class="public-brand-name" aria-hidden="true">open<span>Backy</span></span></a>{/snippet}
{#snippet leading()}{#if back}<button type="button" class="page-back icon-only" aria-label={back.label} title={back.label} onclick={back.onBack}><ArrowLeft size={23} aria-hidden="true"/></button>{/if}{@render brand()}{/snippet}
{#snippet actions()}<ShareAppActions {showAndroid}/>{/snippet}
<!-- The cover is decorative, since the title names the album. -->
{#snippet backdrop()}{#if cover}<span class="album-hero-cover" data-entry={cover.entryId}>{#key cover.entryId+':'+cover.focalX+':'+cover.focalY}<Thumbnail path={cover.path} kind={cover.kind} focalX={cover.focalX} focalY={cover.focalY} highQuality={cover.highQuality}/>{/key}</span>{/if}{/snippet}

<main class="workspace albums-workspace public-workspace" class:has-hero={!!cover}>
  <ArchedHeader {title} {detail} className="public-header" backdrop={cover?backdrop:undefined} backdropExtent={albumHeroExtentCss} {leading} {actions}/>
  <div class="album-detail public-body">{@render children()}</div>
  {#if invitation&&hosted}<aside class="public-invitation" aria-labelledby="public-invitation-title">
    <span class="public-invitation-mark" aria-hidden="true"><img class="backy-mark" src="/icons/brand/whale-64.png" srcset="/icons/brand/whale-128.png 2x" alt="" width="32" height="32"/></span>
    <p><strong id="public-invitation-title">Shared with openBacky</strong><span>Keep your photos in your own cloud</span></p>
    <a href="https://openbacky.com/" referrerpolicy="no-referrer">Start free<ArrowUpRight size={16} aria-hidden="true"/></a>
  </aside>{/if}
</main>

<style>
  /* No sidebar or bottom bar here: the page is the app's content column, centred. */
  .public-workspace{--workspace-gutter:16px;width:100%;max-width:1320px;min-height:100dvh;margin:0 auto;padding:18px var(--workspace-gutter) calc(32px + var(--safe-bottom,0px))!important}
  @media(width > 720px){.public-workspace{--workspace-gutter:32px;padding-top:0!important}}
  .public-body{min-width:0}
  /* The brand sits where the app's back button does: the whale in a white disc, the wordmark beside it on
     wide screens and above a cover. */
  .public-brand{display:inline-flex;align-items:center;gap:10px;flex:none;min-height:44px;margin:0 4px 0 -2px;border-radius:var(--radius-pill);color:inherit;font-size:1.125rem;font-weight:700;letter-spacing:-.02em;text-decoration:none}
  .public-brand-mark{display:grid;place-items:center;flex:none;width:36px;height:36px;border-radius:50%;background:var(--surface);box-shadow:0 0 0 1px var(--line)}
  .public-brand-mark img{width:27px;height:27px}
  .public-brand-name{color:var(--ink)}.public-brand-name>span{color:var(--accent)}
  .public-brand:focus-visible{outline:3px solid var(--accent);outline-offset:2px}
  :global(.public-header .shell-header-title) .public-brand-name{display:none}
  :global(.public-header.has-backdrop) .public-brand{padding-right:14px;background:var(--hero-scrim);-webkit-backdrop-filter:blur(14px);backdrop-filter:blur(14px)}
  :global(.public-header.has-backdrop) .public-brand-mark{box-shadow:none}
  :global(.public-header.has-backdrop) .public-brand-name{color:var(--on-shell)}:global(.public-header.has-backdrop) .public-brand-name>span{color:var(--shell-muted)}
  :global(.public-header.has-backdrop) .public-brand:focus-visible{outline-color:var(--on-shell);box-shadow:0 0 0 2px var(--ink)}
  /* Wide screens: the app's plain header row, with the actions at its end; over a cover, the app's hero. */
  @media(width > 720px){
    :global(.public-workspace>.app-page-header .shell-header-account){display:flex;align-items:center;gap:8px;margin-left:auto}
    :global(.public-header:not(.has-backdrop) .shell-header-title) .public-brand-name{display:inline}
    :global(.public-workspace>.app-page-header.public-header:not(.has-backdrop)){flex-wrap:wrap;row-gap:2px}
    :global(.public-header:not(.has-backdrop) .shell-header-title){flex:1 1 0;gap:14px;min-width:0}
    :global(.public-header:not(.has-backdrop) .shell-header-title h1){min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
    :global(.public-header:not(.has-backdrop) .shell-header-title) .public-brand{padding-right:16px;border-right:1px solid var(--line);border-radius:0}
  }
  @media(max-width:720px){
    /* The album page's icon row sits 14px under the arch (the header's own 18px margin does not apply there). */
    .public-body{margin-top:-18px}
    .public-body :global(.public-state){margin-top:18px}
    /* No status line here, so the header keeps the app's settled shape: one row, the tighter arch. */
    :global(.workspace>.app-page-header.shell-header.public-header){grid-template-areas:'title account';padding-bottom:var(--header-pad-bottom)!important}
    :global(.workspace>.app-page-header.shell-header.public-header:has(>.shell-header-meta:not(.shell-header-aside))){grid-template-areas:'title account' 'meta meta'}
    :global(.workspace>.app-page-header.shell-header.public-header.has-backdrop){padding-bottom:calc(var(--header-pad-bottom) + var(--backdrop-extent-phone,0px))!important}
    :global(.public-header) .public-brand{color:var(--on-shell)}
    /* Compact phones (2026-11-29): the brand pill is drawn --icon-btn tall inside its --hit touch box. */
    .public-brand{min-height:var(--hit);border-block:calc((var(--hit) - var(--icon-btn)) / 2) solid transparent;background-clip:padding-box!important}
    :global(.public-header:not(.has-backdrop)) .public-brand-mark{box-shadow:none}
    :global(.public-header:not(.has-backdrop)) .public-brand:focus-visible{outline-color:var(--on-shell)}
  }
  /* Password, code, expired and unavailable states: one card under the header, as the app's entry screens. */
  .public-body :global(.public-state){display:grid;gap:12px;width:100%;max-width:560px;margin:8px 0 0;padding:24px;border-radius:var(--radius-card);background:var(--surface);box-shadow:0 0 0 1px var(--line)}
  .public-body :global(.public-state>p){margin:0;color:var(--muted);line-height:1.5}
  .public-body :global(.public-state>p.public-state-lead){color:var(--ink);font-size:1.0625rem;font-weight:650}
  .public-body :global(.public-state form){display:grid;gap:12px;margin:4px 0 0}
  .public-body :global(.public-state label){margin:0}
  .public-body :global(.public-state .error){margin:0}
  .public-body :global(.public-state-icon){display:grid;place-items:center;width:56px;height:56px;border-radius:var(--radius-well);background:var(--tint);color:var(--accent)}
  .public-body :global(.public-trust){display:flex;align-items:flex-start;gap:8px;margin:20px 0 0;color:var(--muted);font-size:.8125rem;line-height:1.5}
  .public-body :global(.public-trust svg){flex:none;color:var(--accent)}
  @media(max-width:720px){.public-body :global(.public-state){padding:22px 18px}}
  /* A quiet line at the end of the content: never over it, never styled like an advert. */
  .public-invitation{display:flex;align-items:center;flex-wrap:wrap;gap:12px 14px;margin:40px auto 0;padding:14px 16px;max-width:560px;border-radius:var(--radius-card);background:var(--surface);box-shadow:0 0 0 1px var(--line)}
  .public-invitation-mark{display:grid;place-items:center;flex:none;width:40px;height:40px;border-radius:var(--radius-well);background:var(--tint)}
  .public-invitation-mark img{width:28px;height:28px}
  .public-invitation p{display:grid;gap:2px;flex:1;min-width:12rem;margin:0}
  .public-invitation strong{font-size:.9375rem;font-weight:650}.public-invitation p span{color:var(--muted);font-size:.8125rem;line-height:1.4}
  /* When the line wraps, Start free lines up under the text. */
  .public-invitation a{margin-left:auto;display:inline-flex;align-items:center;gap:6px;min-height:44px;padding:0 14px;border-radius:var(--radius-pill);color:var(--accent);font-size:.875rem;font-weight:650;text-decoration:none}
  .public-invitation a:hover{background:var(--tint)}
  .public-invitation a:focus-visible{outline:3px solid var(--accent);outline-offset:2px}
</style>
