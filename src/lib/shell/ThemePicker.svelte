<script lang="ts">
  import {Monitor,Sun,Moon} from '@lucide/svelte';
  import {appearance,chooseTheme} from '$lib/theme';
  const options=[
    {mode:'system',name:'System',palette:'Automatic',icon:Monitor},
    {mode:'light',name:'Light',palette:'Ink',icon:Sun},
    {mode:'dark',name:'Dark',palette:'Charcoal',icon:Moon}
  ] as const;
</script>

<section class="you-group" aria-labelledby="you-group-appearance">
  <h2 id="you-group-appearance">Appearance</h2>
  <fieldset>
    <legend>Colour mode</legend>
    <div class="mode-options">
      {#each options as option}
        <label><input type="radio" class="visually-hidden" name="appearance" checked={$appearance===option.mode} onchange={()=>chooseTheme(option.mode)}/><option.icon size={17} aria-hidden="true"/><span class="mode-label"><strong>{option.name}</strong><small>{option.palette}</small></span></label>
      {/each}
    </div>
  </fieldset>
</section>

<style>
  fieldset{min-width:0;border:0;margin:0;padding:0}
  legend{padding:0;margin-bottom:8px;color:var(--muted);font-size:.875rem;font-weight:600}
  .mode-options{display:inline-flex;max-width:100%;padding:3px;gap:2px;border:1px solid var(--line);border-radius:var(--radius-field);background:var(--surface)}
  label{position:relative;display:flex;align-items:center;justify-content:center;gap:6px;min-height:var(--hit,44px);padding:0 clamp(8px,2vw,16px);margin:0;color:var(--muted);font-size:.875rem;cursor:pointer;border-radius:10px}
  .mode-label{display:grid;text-align:left;gap:2px;line-height:1.2}
  .mode-label small{font-weight:400}
  label:hover{color:var(--ink);background:var(--tint)}
  label:has(:checked){background:var(--tint);color:var(--accent);font-weight:650;box-shadow:inset 0 0 0 1px var(--accent)}
  label:has(:focus-visible){outline:3px solid var(--accent);outline-offset:2px}
  @media(forced-colors:active){label:has(:checked){outline:2px solid Highlight}}
</style>
