<script lang="ts">
  import {onMount} from 'svelte';
  import {restoreTheme} from '$lib/theme';
  let {children}=$props();
  onMount(restoreTheme);
</script>

{@render children()}
