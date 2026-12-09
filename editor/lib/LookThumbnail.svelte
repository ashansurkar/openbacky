<script lang="ts">
  import {draw,type PhotoRecipe} from './recipe';
  import type {Look} from '../../media-container/photo-edit/color';
  export let image:HTMLImageElement, recipe:PhotoRecipe, name:Look['name'];
  let canvas:HTMLCanvasElement;
  $: if(canvas)draw(canvas,image,{...recipe,look:{name,amount:100}},150);
</script>
<canvas bind:this={canvas} aria-hidden="true"></canvas>
<style>canvas{display:block;width:100%;height:auto;aspect-ratio:1;object-fit:cover;border-radius:12px;background:color-mix(in srgb,currentColor 8%,transparent)}</style>
