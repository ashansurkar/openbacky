<script lang="ts">
  export let mode:'rows'|'cards'|'media'='rows';
  export let count=mode==='rows'?4:6;
  export let label='Loading content…';
</script>

<div class="content-skeleton" class:cards={mode==='cards'} class:media={mode==='media'} role="status" aria-label={label} aria-busy="true">
  {#each Array(count) as _,index}
    <div class="placeholder" aria-hidden="true">
      {#if mode==='rows'}<i></i><span><b></b><em></em></span><small></small>
      {:else}<i></i><span><b></b><em></em></span>{/if}
    </div>
  {/each}
</div>

<style>
  /* Harbour placeholders: rows in one rounded card, square tiles for media. They breathe with
     opacity only, never a moving background. */
  .content-skeleton{display:grid;gap:2px;overflow:hidden;padding:6px;border:1px solid var(--line);border-radius:var(--radius-card);background:var(--surface)}
  .placeholder{display:flex;align-items:center;gap:14px;min-height:64px;padding:8px 10px}.placeholder span{display:grid;flex:1;gap:9px;min-width:0}
  .placeholder i,.placeholder b,.placeholder em,.placeholder small{display:block;border-radius:var(--radius-pill);background:var(--tint);animation:breathe 1.6s ease-in-out infinite alternate}
  .placeholder:nth-child(2n) :is(i,b,em,small){animation-delay:.2s}.placeholder:nth-child(3n) :is(i,b,em,small){animation-delay:.4s}
  .placeholder i{flex:0 0 48px;width:48px;height:48px;border-radius:var(--radius-well)}.placeholder b{width:52%;height:12px}.placeholder em{width:32%;height:10px;opacity:.8}.placeholder small{width:66px;height:11px}
  .cards,.media{grid-template-columns:repeat(auto-fill,minmax(175px,1fr));gap:16px;padding:0;border:0;border-radius:0;background:transparent}.cards .placeholder,.media .placeholder{display:grid;gap:11px;min-height:0;padding:0}.cards .placeholder i{width:100%;height:auto;aspect-ratio:1.2;border-radius:var(--radius-card)}.cards .placeholder span,.media .placeholder span{gap:8px}.cards .placeholder b{width:76%}.cards .placeholder em{width:45%}
  /* Media matches the photo grid: square tiles with a hairline gap, no captions. */
  .media{grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:4px}.media .placeholder i{width:100%;height:auto;aspect-ratio:1;border-radius:var(--radius-tile)}.media .placeholder span{display:none}
  @keyframes breathe{from{opacity:1}to{opacity:.5}}
  @media(max-width:720px){.placeholder small{display:none}.cards{grid-template-columns:repeat(2,minmax(0,1fr));gap:12px}.media{grid-template-columns:repeat(3,minmax(0,1fr));gap:3px}}
  @media(prefers-reduced-motion:reduce){.placeholder i,.placeholder b,.placeholder em,.placeholder small{animation:none}}
</style>
