<script lang="ts">
  // "Shared" and "Link copied": the check draws (a clip-path reveal) and settles with
  // the reward spring. Reduced motion shows it at once. It is a status, so it never
  // takes focus.
  import {Check} from '@lucide/svelte';
  let {label}:{label:string}=$props();
</script>

<p class="share-check" role="status"><span class="share-check-mark" aria-hidden="true"><Check size={18} strokeWidth={3}/></span>{label}</p>

<style>
  .share-check{display:inline-flex;align-items:center;gap:10px;margin:0;color:var(--accent);font-weight:650}
  .share-check-mark{display:grid;place-items:center;width:30px;height:30px;border-radius:50%;background:var(--accent);color:var(--on-accent)}
  @media(prefers-reduced-motion:no-preference){
    .share-check-mark{animation:share-check-pop var(--spring-reward-duration,.6s) var(--spring-reward,ease-out) both}
    .share-check-mark :global(svg){animation:share-check-draw 260ms var(--spring-fade,ease-out) 80ms both}
  }
  @keyframes share-check-pop{from{transform:scale(.4);opacity:0}}
  @keyframes share-check-draw{from{clip-path:inset(0 100% 0 0)}to{clip-path:inset(0 0 0 0)}}
</style>
