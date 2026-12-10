<script lang="ts">
  import '$lib/animation/tokens.css';
  import '../../app.css';
  import '../../daylight.css';
  import {page} from '$app/state';
  import HighlightStory from '$lib/HighlightStory.svelte';
</script>
<svelte:head><title>Highlights · openBacky</title></svelte:head>
<!-- One album's story (?album=) or every highlight in turn. -->
<main>{#key page.url.search}<HighlightStory albumId={page.url.searchParams.get('album')||''}/>{/key}</main>
