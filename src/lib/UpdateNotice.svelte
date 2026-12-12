<script lang="ts">
  import {ArrowUpRight,CircleArrowUp} from '@lucide/svelte';
  import type {AvailableUpdate} from './release-updates';
  // Only administrators receive an update from the server; they choose when to redeploy.
  let {current,update}:{current:string;update:AvailableUpdate}=$props();
</script>

<section class="update-notice" aria-labelledby="update-notice-title">
  <span class="update-well" aria-hidden="true"><CircleArrowUp size={20}/></span>
  <span class="update-text">
    <strong id="update-notice-title">openBacky {update.version} is available</strong>
    <small>This server runs {current}. To update, set <code>OPENBACKY_VERSION={update.version}</code> and redeploy.</small>
  </span>
  {#if update.url}<a class="secondary button small" href={update.url} target="_blank" rel="noopener noreferrer">Release notes<ArrowUpRight size={16} aria-hidden="true"/></a>{/if}
</section>

<style>
  /* The same quiet row as the install prompt: an icon well, a line of text and one pill action. */
  .update-notice{display:flex;align-items:center;gap:14px;flex-wrap:wrap;max-width:720px;margin:0 0 18px;padding:12px 12px 12px 14px;border:1px solid var(--line);border-radius:var(--radius-card);background:var(--surface)}
  .update-well{display:grid;place-items:center;flex:none;width:40px;height:40px;border-radius:var(--radius-well);background:var(--tint);color:var(--accent)}
  .update-text{display:grid;gap:2px;flex:1;min-width:180px}
  .update-text strong{font-size:.9375rem;font-weight:600}
  .update-text small{color:var(--muted);font-size:.8125rem;line-height:1.35;overflow-wrap:anywhere}
  .update-text code{font-size:.75rem}
  .update-notice a{display:inline-flex;align-items:center;gap:6px;min-height:44px;border-radius:var(--radius-pill)}
</style>
