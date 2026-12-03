<script lang="ts">
  export let fullscreen = true;
  export let size = 154;
  export let text = '';
</script>

<div class="whale-loader" class:fullscreen class:with-text={!!text} role="status" aria-live="polite" aria-label={text || 'Loading'}>
  <div class="whale-stage" aria-hidden="true" style:width={size+'px'} style:height={size+'px'}>
    <span class="bubble bubble-one"></span>
    <span class="bubble bubble-two"></span>
    <span class="bubble bubble-three"></span>
    <img class="visible" src="/icons/splash/splash-transparent-512.png" alt="" width="512" height="512" />
    <span class="waterline"></span>
  </div>
  {#if text}<p>{text}<span class="ellipsis" aria-hidden="true"><i>.</i><i>.</i><i>.</i></span></p>{/if}
</div>

<style>
  /* A calm loader: Backy floats slowly on the waterline and a bubble rises now and then.
     Only transform and opacity move; reduced motion holds Backy still. */
  .whale-loader{display:inline-flex;align-items:center;gap:8px;line-height:1}
  .whale-loader.fullscreen{min-height:100dvh;display:grid;place-content:center;justify-items:center;gap:12px;padding:calc(24px + var(--safe-top,0px)) 24px calc(24px + var(--safe-bottom,0px));background:var(--bg,var(--surface))}
  .whale-stage{position:relative;overflow:hidden;flex:none}
  img{position:absolute;inset:0;width:100%;height:100%;object-fit:contain;opacity:0;transition:opacity var(--spring-fade-duration,.25s) linear}
  img{animation:whale-float 4.8s ease-in-out infinite}
  .visible{opacity:1}
  .waterline{position:absolute;left:27px;right:22px;bottom:19px;height:12px;border-top:2px solid var(--accent);border-radius:50%;opacity:.5}
  .bubble{position:absolute;border:1.5px solid var(--accent);border-radius:50%;opacity:0;animation:bubble-up 3.6s ease-out infinite}
  .bubble-one{width:7px;height:7px;right:25px;bottom:23px}
  .bubble-two{width:4px;height:4px;right:17px;bottom:31px;animation-delay:1.2s}
  .bubble-three{width:5px;height:5px;right:32px;bottom:27px;animation-delay:2.4s}
  p{margin:0;color:var(--muted);font-size:.9375rem;font-weight:500;letter-spacing:-.01em}
  .ellipsis{display:inline-flex;width:1.2em}.ellipsis i{font-style:normal;animation:dot 1.8s ease-in-out infinite;opacity:.3}.ellipsis i:nth-child(2){animation-delay:.3s}.ellipsis i:nth-child(3){animation-delay:.6s}
  @keyframes whale-float{0%,100%{transform:translateY(-2px) rotate(-1.5deg)}50%{transform:translateY(3px) rotate(1.5deg)}}
  @keyframes bubble-up{0%{transform:translate(0,0) scale(.7);opacity:0}25%{opacity:.6}100%{transform:translate(6px,-36px) scale(1);opacity:0}}
  @keyframes dot{0%,70%,100%{opacity:.3}35%{opacity:1}}
  .whale-loader:not(.fullscreen) .bubble,.whale-loader:not(.fullscreen) .waterline{display:none}
  @media(prefers-reduced-motion:reduce){img{animation:none;transform:none}.bubble,.ellipsis i{animation:none}.ellipsis i{opacity:1}}
</style>
