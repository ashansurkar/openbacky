<script lang="ts">
  // An upload that is not in the Library yet. In the Photos grid it is a tile whose
  // centre says what is happening (the thumbnail rule's centre position): progress
  // while uploading, Paused, or Unfinished. Rows keep the compact list layout.
  import {Pause,CloudOff} from '@lucide/svelte';
  let {name,mode,paused=false,active=false,progress=null}:{name:string;mode:'media'|'grid'|'row';paused?:boolean;active?:boolean;progress?:number|null}=$props();
  let uploading=$derived(active&&!paused);
  let percent=$derived(uploading&&progress!==null?Math.max(0,Math.min(100,Math.round(progress))):null);
  let label=$derived(paused?'Paused':uploading?'Uploading…':'Unfinished upload');
</script>
<div class="pending-item" class:paused class:active class:row={mode==='row'} class:media={mode==='media'} role={mode==='media'?'group':'listitem'} aria-label={paused?'Paused upload: '+name:active?'Uploading '+name:'Unfinished upload: '+name} data-pending-upload>
  <span class="preview" aria-hidden="true">
    {#if mode!=='row'}<span class="centre">
      {#if paused}<Pause size={18} fill="currentColor"/>{:else if uploading}<span class="ring" style:--done={(percent??18)/100} class:indeterminate={percent===null}><i>{percent===null?'':percent+'%'}</i></span>{:else}<CloudOff size={18}/>{/if}
    </span>{/if}
  </span>
  <span class="caption"><strong title={name}>{name}</strong><small aria-live="polite">{label}</small></span>
</div>
<style>
  .pending-item{min-width:0;position:relative;color:var(--ink);overflow:hidden}
  .preview{position:relative;display:grid;place-items:center;aspect-ratio:1;overflow:hidden;border-radius:var(--radius-tile,6px);background:var(--tint)}
  /* Centre: a dark blurred disc, like every other tile mark. */
  .centre{display:grid;place-items:center;width:44px;height:44px;border-radius:50%;background:rgb(14 32 34 / .55);box-shadow:0 0 0 1px rgb(255 255 255 / .28);color:#fff;-webkit-backdrop-filter:blur(6px);backdrop-filter:blur(6px)}
  .ring{display:grid;place-items:center;width:38px;height:38px;border-radius:50%;background:conic-gradient(var(--signal) calc(var(--done) * 360deg),rgb(255 255 255 / .25) 0)}
  .ring i{display:grid;place-items:center;width:30px;height:30px;border-radius:50%;background:rgb(14 32 34 / .9);font-style:normal;font-size:10px;font-weight:800;font-variant-numeric:tabular-nums}
  .ring.indeterminate{animation:pending-spin 1.2s linear infinite}
  .caption{display:grid;padding:8px 4px;min-width:0}.caption strong{font-size:.9rem;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.caption small{color:var(--muted)}
  .media{aspect-ratio:1}
  .media .caption{position:absolute;inset:auto 0 6px;justify-items:center;padding:0;pointer-events:none}
  .media strong{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)}
  .media small{padding:2px 8px;border-radius:var(--radius-pill);background:rgb(255 255 255 / .9);color:var(--ink);font-size:.75rem;font-weight:700}
  :global(.media-group:has([data-pending-upload]) .media-group-heading),:global(.file-section:has([data-pending-upload]) .file-group-heading){min-height:48px}
  .row{display:flex;align-items:center;gap:12px;padding:8px 18px;min-height:70px;border-bottom:1px solid var(--line)}.row .preview{width:40px;flex:none}
  /* A soft apricot sheen only while a file is moving. */
  .active:not(.paused) .preview::after{content:'';position:absolute;inset:0;background:linear-gradient(100deg,transparent 15%,color-mix(in srgb,var(--signal) 22%,transparent),transparent 85%);animation:sweep 1.8s ease-in-out infinite}
  @keyframes sweep{from{transform:translateX(-100%)}to{transform:translateX(100%)}}
  @keyframes pending-spin{to{transform:rotate(360deg)}}
  @media(prefers-reduced-motion:reduce){.active .preview::after,.ring.indeterminate{animation:none}}
</style>
