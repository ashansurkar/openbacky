<script lang="ts">
  // The tablet and desktop sidebar's frame. Phones use the bottom bar and the You page
  // instead; tablets get a narrow rail and desktops the full sidebar (shell-layout.ts).
  import {onMount} from 'svelte';
  import {watchShellLayout,type ShellLayout} from './shell-layout';

  export let open=false;
  export let expanded=false;
  export let layout:ShellLayout='desktop';
  // Always 'expanded' for the older sidebar rules; the tablet rail is its own class.
  $: expanded=layout!=='phone';

  onMount(()=>watchShellLayout(next=>{layout=next;open=false;}));
</script>

{#if layout!=='phone'}
  <aside class="sidebar shell-sidebar" class:expanded class:sidebar-rail={layout==='tablet'}>
    <slot/>
  </aside>
{/if}
