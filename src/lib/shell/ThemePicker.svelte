<script lang="ts">
  // You > Appearance > Colour (Phase 11): four light themes and one dark one as a native radio
  // group, so arrow keys move the choice and screen readers announce "1 of 5". A choice applies at
  // once with a crossfade and is stored on this device only (src/lib/theme.ts).
  import {Check} from '@lucide/svelte';
  import {themes,currentTheme,chooseTheme,type ThemeId} from '$lib/theme';
  let chosen=$state<ThemeId>(typeof document==='undefined'?'harbour':currentTheme());
</script>

<section class="you-group" aria-labelledby="you-group-appearance">
  <h2 id="you-group-appearance">Appearance</h2>
  <fieldset class="theme-picker" role="radiogroup" aria-labelledby="theme-picker-legend">
    <legend id="theme-picker-legend">Colour</legend>
    <div class="theme-options">
      {#each themes as theme (theme.id)}
        <label class="theme-option" data-theme-option={theme.id} data-surface={theme.pageSurface} style:--swatch-shell={theme.shell} style:--swatch-accent={theme.accent} style:--swatch-signal={theme.signal} style:--swatch-bg={theme.bg}>
          <input class="visually-hidden" type="radio" name="colour-theme" value={theme.id} bind:group={chosen} onchange={()=>chooseTheme(theme.id)} aria-labelledby={'theme-name-'+theme.id} aria-describedby={'theme-note-'+theme.id}/>
          <span class="theme-swatch" aria-hidden="true"><span class="theme-swatch-shell"><i class="theme-swatch-signal"></i></span><i class="theme-swatch-line"></i><i class="theme-swatch-line short"></i><i class="theme-swatch-accent"></i></span>
          <span class="theme-option-text"><strong id={'theme-name-'+theme.id}>{theme.name}</strong><small id={'theme-note-'+theme.id}>{theme.character}</small></span>
          <span class="theme-option-check" aria-hidden="true"><Check size={14} strokeWidth={3}/></span>
        </label>
      {/each}
    </div>
  </fieldset>
</section>

<style>
  .theme-picker{min-width:0;margin:0;padding:0;border:0}
  .theme-picker legend{margin:0 0 10px 4px;padding:0;color:var(--muted);font-size:.875rem;font-weight:600}
  .theme-options{display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:10px}
  .theme-option{position:relative;display:grid;align-content:start;gap:10px;min-width:0;margin:0;padding:8px 8px 12px;border:1px solid var(--line);border-radius:var(--radius-card);background:var(--surface);color:var(--ink);font-size:inherit;font-weight:400;cursor:pointer}
  .theme-option:hover{border-color:var(--control)}
  .theme-option:has(input:checked){border-color:var(--accent);box-shadow:inset 0 0 0 1px var(--accent)}
  .theme-option:has(input:focus-visible){outline:3px solid var(--accent);outline-offset:3px}
  /* A small picture of the theme: its header with the highlight mark, two lines of page and the main button. */
  .theme-swatch{position:relative;display:block;height:84px;overflow:hidden;border-radius:16px;background:var(--swatch-bg);box-shadow:inset 0 0 0 1px color-mix(in srgb,var(--shade) 8%,transparent)}
  .theme-swatch-shell{position:absolute;inset:0 0 auto;height:40px;border-radius:0 0 50% 50%/0 0 12px 12px;background:var(--swatch-shell)}
  .theme-swatch-signal{position:absolute;top:13px;left:12px;width:14px;height:14px;border-radius:50%;background:var(--swatch-signal)}
  .theme-swatch-line{position:absolute;left:12px;bottom:26px;width:52%;height:6px;border-radius:var(--radius-pill);background:rgb(20 24 32 / .16)}
  /* Each swatch pictures its own theme's page, so its lines follow that page, not the one showing the picker. */
  .theme-option[data-surface=dark] .theme-swatch-line{background:rgb(241 238 234 / .24)}
  .theme-swatch-line.short{bottom:14px;width:34%}
  .theme-swatch-accent{position:absolute;right:10px;bottom:10px;width:26px;height:26px;border-radius:50%;background:var(--swatch-accent)}
  .theme-option-text{display:grid;gap:3px;padding:0 4px;min-width:0}
  .theme-option-text strong{font-size:.9375rem;font-weight:650;line-height:1.25}
  .theme-option-text small{color:var(--muted);font-size:.8125rem;line-height:1.35}
  .theme-option-check{position:absolute;top:14px;right:14px;display:grid;place-items:center;width:24px;height:24px;border-radius:50%;background:var(--accent);color:var(--on-accent);box-shadow:0 0 0 2px var(--surface);opacity:0;transform:scale(.6);transition:opacity var(--spring-fade-fast-duration) var(--spring-fade-fast),transform var(--spring-space-fast-duration) var(--spring-space-fast)}
  .theme-option:has(input:checked) .theme-option-check{opacity:1;transform:none}
  @media(forced-colors:active){.theme-option:has(input:checked){border:3px solid Highlight}.theme-option-check{forced-color-adjust:none;background:Highlight;color:HighlightText}.theme-swatch{forced-color-adjust:none}}
</style>
