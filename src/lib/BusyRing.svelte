<script lang="ts">
  // The busy mark inside a button: a ring in the text colour that spins with transform only
  // (reduced motion holds it still). It sits in the flow beside the label, because themed
  // .primary and .secondary pills are painted with ::before and ::after.
  let {label='Loading'}:{label?:string}=$props();
</script>

<span class="busy-ring" role="status" aria-label={label}></span>

<style>
  .busy-ring{display:inline-block;flex:none;width:1em;height:1em;border:2px solid currentColor;border-right-color:transparent;border-radius:50%;animation:busy-spin .8s linear infinite}
  @keyframes busy-spin{to{transform:rotate(360deg)}}
  @media(prefers-reduced-motion:reduce){.busy-ring{animation:none;border-right-color:color-mix(in srgb,currentColor 35%,transparent)}}
</style>
