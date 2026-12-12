<script lang="ts">
  // The arched shell header for standalone app routes (contacts, share import) that sit outside
  // the shell. It runs under the status bar like the shell's header, so those routes ask for
  // light Android bar icons while it shows.
  import {onMount,type Snippet} from 'svelte';
  import {setSystemBarsOverShell} from './system-bars';
  import {shellBarsSurface} from './theme';
  // `compact` is for task screens such as share import, where the actions matter more than the arch.
  let {title,subtitle='',titleId,leading,trailing,compact=false}:{title:string;subtitle?:string;titleId?:string;leading?:Snippet;trailing?:Snippet;compact?:boolean}=$props();
  onMount(()=>setSystemBarsOverShell(shellBarsSurface()));
</script>

<header class="harbour-header" class:compact>
  {#if leading||trailing}<div class="harbour-header-bar">{#if leading}<div class="harbour-header-leading">{@render leading()}</div>{/if}{#if trailing}<div class="harbour-header-trailing">{@render trailing()}</div>{/if}</div>{/if}
  <h1 id={titleId}>{title}</h1>
  {#if subtitle}<p>{subtitle}</p>{/if}
</header>

<style>
  .harbour-header{display:grid;gap:8px;margin:0 calc(-1 * var(--harbour-gutter,20px));padding:calc(var(--safe-top,0px) + 16px) var(--harbour-gutter,20px) 40px;background:var(--shell);color:var(--on-shell);border-radius:0 0 50% 50%/0 0 30px 30px}
  .harbour-header-bar{display:flex;align-items:center;justify-content:space-between;gap:12px;margin:0 0 4px}
  .harbour-header-leading{display:flex;margin-left:-10px}.harbour-header-trailing{display:flex;margin-right:-10px}
  .harbour-header-trailing :global(button){display:inline-grid;place-items:center;min-width:48px;min-height:48px;padding:0;border:0;border-radius:50%;background:transparent;color:var(--on-shell)}
  .harbour-header-trailing :global(button:hover){background:rgb(255 255 255 / .14)}.harbour-header-trailing :global(:focus-visible){outline:3px solid var(--on-shell);outline-offset:2px}
  .harbour-header-leading :global(a),.harbour-header-leading :global(button){display:inline-flex;align-items:center;gap:8px;min-height:44px;padding:0 10px;border:0;border-radius:var(--radius-pill);background:transparent;color:var(--on-shell)!important;font-weight:600;text-decoration:none}
  .harbour-header-leading :global(a:hover),.harbour-header-leading :global(button:hover){background:rgb(255 255 255 / .14)}
  .harbour-header-leading :global(:focus-visible){outline:3px solid var(--on-shell);outline-offset:2px}
  h1{margin:0;color:var(--on-shell);font-size:1.875rem;font-weight:700;line-height:1.15;letter-spacing:-.025em;overflow-wrap:anywhere;text-wrap:balance}
  p{margin:0;color:var(--shell-muted);font-size:.9375rem;line-height:1.5}
  .harbour-header.compact{gap:4px;padding-bottom:22px;border-radius:0 0 50% 50%/0 0 18px 18px}.harbour-header.compact h1{font-size:1.5rem}.harbour-header.compact p{font-size:.875rem}
  /* Wider screens hang it from the top edge of the column, still flush with the status bar. */
  @media(min-width:721px){.harbour-header{margin:0;padding:calc(var(--safe-top,0px) + 24px) 28px 48px;border-radius:0 0 var(--radius-card) var(--radius-card)/0 0 var(--radius-card) var(--radius-card)}}
</style>
