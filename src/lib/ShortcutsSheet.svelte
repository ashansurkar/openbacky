<script lang="ts">
  // The keyboard shortcut list (Phase 9), opened with "?" or from the sidebar. The rows
  // come from shortcuts.ts, beside the handlers they describe.
  import Sheet from './shell/Sheet.svelte';
  import {shortcutGroups} from './shortcuts';

  let {open=$bindable(false)}:{open?:boolean}=$props();
</script>

<Sheet bind:open readOnly title="Keyboard shortcuts" description="Shortcuts never take keys from a text field." className="shortcuts-sheet" closeLabel="Close keyboard shortcuts">
  <div class="shortcut-groups">
    {#each shortcutGroups as group (group.label)}
      <section aria-label={group.label}>
        <h3>{group.label}</h3>
        <dl>{#each group.rows as row (row.label)}
          <div><dt>{#each row.keys as key,index}{#if index}<span class="shortcut-then">{row.keys[0]==='g'?'then':'or'}</span>{/if}<kbd>{key}</kbd>{/each}</dt><dd>{row.label}</dd></div>
        {/each}</dl>
      </section>
    {/each}
  </div>
</Sheet>

<style>
  .shortcut-groups{display:grid;gap:18px;padding-bottom:4px}
  h3{margin:0 0 6px;font-size:.875rem;font-weight:650;color:var(--muted)}
  dl{display:grid;margin:0;padding:2px 14px;border-radius:20px;background:var(--bg)}
  dl>div{display:flex;align-items:center;justify-content:space-between;gap:16px;min-height:44px;padding:6px 0}
  dl>div+div{border-top:1px solid var(--line)}
  dt{display:flex;flex:none;align-items:center;gap:6px;order:2}
  dd{margin:0;color:var(--ink);font-size:.9375rem}
  kbd{display:inline-grid;place-items:center;min-width:28px;height:28px;padding:0 7px;border-radius:8px;background:var(--surface);box-shadow:0 0 0 1px var(--line),0 1px 0 1px var(--line);color:var(--ink);font:600 .8125rem/1 var(--font-ui);font-variant-numeric:tabular-nums}
  .shortcut-then{color:var(--muted);font-size:.75rem}
  @media(forced-colors:active){kbd{border:1px solid CanvasText}}
</style>
