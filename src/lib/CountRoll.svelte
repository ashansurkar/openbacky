<script lang="ts">
  // A count that rolls in when it first appears and whenever it changes; the text stays the plain number.
  import './you-sections.css';
  let {value}:{value:number|string}=$props();
</script>
{#key value}<span class="you-count">{value}</span>{/key}
