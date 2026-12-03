<script lang="ts">
  // Where a Photos tile lives on the Android app: this phone, openBacky (Backy the whale), or both.
  // The pill lights the half that holds the item and dims the other; phone-only adds the apricot
  // dot. Decorative: the tile's accessible name carries the words (presenceLabels).
  import {Smartphone} from '@lucide/svelte';
  import type {Presence} from './phone-timeline';
  // Tiles draw it a little larger so it reads over a photo.
  let {presence,tile=false}:{presence:Exclude<Presence,'checking'>;tile?:boolean}=$props();
</script>

<span class="presence-mark pill" class:tile data-place={presence} aria-hidden="true">
  <span class="half" class:lit={presence!=='cloud'}><Smartphone size={9} strokeWidth={2.6}/></span><span class="half" class:lit={presence!=='phone'}><i class="whale"></i></span>
</span>

<style>
  /* The same dark blurred backing as the other tile marks, so it reads on any photo. */
  .presence-mark{position:relative;display:inline-flex;align-items:center;justify-content:center;color:#fff;background:rgb(14 32 34 / .62);box-shadow:0 0 0 1px rgb(255 255 255 / .28);-webkit-backdrop-filter:blur(6px);backdrop-filter:blur(6px);pointer-events:none}
  .pill{width:26px;height:14px;padding:0 1px;border-radius:7px}.pill.tile{width:30px;height:16px;border-radius:8px}
  .tile .half :global(svg){width:10px;height:10px}
  .half{display:grid;place-items:center;flex:1;height:100%;opacity:.38}.half.lit{opacity:1}
  .half+.half{box-shadow:-1px 0 0 rgb(255 255 255 / .3)}
  /* Backy is the existing whale artwork used as a silhouette, so it takes the mark's colour. */
  .whale{display:block;width:11px;height:9px;background:currentColor;-webkit-mask:url('/icons/brand/whale-64.png') center/contain no-repeat;mask:url('/icons/brand/whale-64.png') center/contain no-repeat}
  .tile .whale{width:13px;height:10px}
  /* Not backed up: an apricot dot with a white ring, a mark rather than words. */
  [data-place=phone]::after{content:'';position:absolute;top:-3px;right:-3px;width:7px;height:7px;border-radius:50%;background:var(--signal);box-shadow:0 0 0 1.5px #fff}
  .tile[data-place=phone]::after{width:8px;height:8px}
  @media(forced-colors:active){.presence-mark{border:1px solid CanvasText}.whale{background:CanvasText}[data-place=phone]::after{background:Highlight}}
</style>
