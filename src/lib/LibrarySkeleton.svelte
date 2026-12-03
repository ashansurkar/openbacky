<script lang="ts">
  let {mode='media',grid=true,grouped=true,folders=true}:{mode?:'media'|'files';grid?:boolean;grouped?:boolean;folders?:boolean}=$props();
</script>

<div class="library-skeleton" class:media={mode==='media'} class:files={mode==='files'} aria-hidden="true">
  {#if mode==='files'&&folders}
    {#if grouped}<div class="skeleton-heading"><span></span><i></i></div>{/if}
    <div class="skeleton-folders">{#each Array(2) as _}<div class="skeleton-folder"><b></b><span><i></i><em></em></span></div>{/each}</div>
  {/if}
  {#if grouped}<div class="skeleton-heading" class:media-heading={mode==='media'}><span></span><i></i></div>{/if}
  {#if mode==='media'}
    <div class="skeleton-media">{#each Array(10) as _}<div class="skeleton-preview"></div>{/each}</div>
  {:else if grid}
    <div class="skeleton-files grid">{#each Array(10) as _}<div class="skeleton-card"><b class="skeleton-preview"></b><span class="skeleton-caption"><i></i><em></em></span></div>{/each}</div>
  {:else}
    <div class="skeleton-table-head"><span></span><i></i></div>
    <div class="skeleton-files">{#each Array(6) as _}<div class="skeleton-file-row"><b></b><span><i></i></span><em></em><small></small></div>{/each}</div>
  {/if}
</div>

<style>
  .library-skeleton{display:grid;gap:8px;min-width:0}.library-skeleton.media{gap:10px}
  .skeleton-heading,.skeleton-table-head{display:flex;align-items:center;gap:12px;min-height:18px}.skeleton-heading span{width:70px;height:12px}.skeleton-heading i{width:38px;height:10px}.media-heading{min-height:44px}
  .skeleton-preview,.skeleton-heading span,.skeleton-heading i,.skeleton-folder b,.skeleton-folder i,.skeleton-folder em,.skeleton-caption i,.skeleton-caption em,.skeleton-table-head span,.skeleton-table-head i,.skeleton-file-row b,.skeleton-file-row i,.skeleton-file-row em,.skeleton-file-row small{display:block;border-radius:var(--library-tile-radius,8px);background:linear-gradient(100deg,var(--surface-raised) 30%,color-mix(in srgb,var(--surface-raised) 72%,var(--muted)) 48%,var(--surface-raised) 66%);background-size:250% 100%;animation:skeleton-shift 1.4s cubic-bezier(.2,0,0,1) infinite}
  .skeleton-folders{display:grid;gap:8px}.skeleton-folder{display:flex;align-items:center;gap:12px;min-height:74px;padding:8px;border:1px solid var(--line);border-radius:10px;background:var(--surface)}.skeleton-folder b{flex:none;width:44px;height:44px}.skeleton-folder span{display:grid;gap:7px;flex:1;min-width:0}.skeleton-folder i{width:min(180px,65%);height:13px}.skeleton-folder em{width:min(120px,45%);height:10px}
  .skeleton-media,.skeleton-files.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(var(--library-grid-min,180px),1fr));gap:var(--library-grid-gap,8px)}.skeleton-media{grid-template-columns:repeat(auto-fill,minmax(160px,1fr));gap:3px}.skeleton-media .skeleton-preview{border-radius:0}.skeleton-preview{width:100%;height:auto;aspect-ratio:1}.skeleton-card{min-width:0}.skeleton-files.grid{gap:10px}.skeleton-files.grid .skeleton-card{padding:8px;border-radius:20px;background:var(--surface)}.skeleton-files.grid .skeleton-preview{border-radius:var(--radius-tile)}.skeleton-caption{display:grid;grid-template-rows:21px 18px;align-items:center;gap:3px;padding:9px 3px 6px}.skeleton-caption i{width:75%;height:12px}.skeleton-caption em{width:45%;height:10px}
  .skeleton-table-head{height:42px;padding:0 23px;background:var(--surface-raised)}.skeleton-table-head span{width:90px;height:12px}.skeleton-table-head i{width:70px;height:10px;margin-left:auto}.skeleton-files:not(.grid){display:grid}.skeleton-file-row{display:flex;align-items:center;gap:12px;min-height:74px;padding:0 23px;border-bottom:1px solid var(--line)}.skeleton-file-row b{flex:none;width:46px;height:46px;border-radius:12px}.skeleton-file-row span{flex:1;min-width:0}.skeleton-file-row i{width:min(210px,70%);height:12px}.skeleton-file-row em{width:90px;height:10px}.skeleton-file-row small{width:62px;height:10px}
  @keyframes skeleton-shift{to{background-position:-250% 0}}
  @media(max-width:720px){.skeleton-media,.skeleton-files.grid{grid-template-columns:repeat(2,minmax(0,1fr))}.skeleton-files.grid{padding-inline:14px 6px}.skeleton-media{grid-template-columns:repeat(3,minmax(0,1fr))}.skeleton-table-head,.skeleton-file-row{padding:0 13px}.skeleton-file-row em{display:none}.skeleton-file-row small{width:45px}}
  @media(max-width:339px){.skeleton-media{grid-template-columns:repeat(2,minmax(0,1fr))}}
  @media(prefers-reduced-motion:reduce){.library-skeleton :is(.skeleton-preview,span,i,b,em,small){animation:none}}
  :global(.library-load-reveal){animation:library-load-reveal var(--spring-fade-fast-duration) var(--spring-fade) both}@keyframes library-load-reveal{from{opacity:0}to{opacity:1}}@media(prefers-reduced-motion:reduce){:global(.library-load-reveal){animation:none}}
</style>
