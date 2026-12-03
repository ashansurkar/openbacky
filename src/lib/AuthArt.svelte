<script module lang="ts">
  // Three fixed tide lines, built once: two sine periods over the 1600-wide strip, so drifting it by half loops seamlessly.
  const tide=(y:number,amplitude:number)=>{let d=`M0 ${y}`;for(let x=0;x<=1600;x+=25)d+=` L${x} ${(y+Math.sin(x/800*Math.PI*4)*amplitude).toFixed(1)}`;return d;};
  const tides=[tide(40,10),tide(70,8),tide(98,6)];
</script>

<!--
  The wide-screen panel beside sign-in, password change and onboarding (user decision 2026-12-04):
  the theme's shell with ink Backy and openbacky.com's headline, its first word rolling through
  photos, videos and files. Decorative, so hidden from assistive technology; the form's h1 leads.
  Backy is a CSS background (vector), so phones never fetch it while the panel is hidden, and it
  shrinks into the space above the headline so the two never overlap on short windows.
-->
<div class="auth-art" aria-hidden="true">
  <svg class="auth-art-tides" viewBox="0 0 1600 120" preserveAspectRatio="none">
    <path class="tide tide-1" d={tides[0]}/><path class="tide tide-2" d={tides[1]}/><path class="tide tide-3" d={tides[2]}/>
  </svg>
  <div class="auth-art-swim"><div class="auth-art-whale"></div></div>
  <p class="auth-art-title"><span class="line l1">Your <span class="roll"><span class="roll-track"><span>photos.</span><span>videos.</span><span>files.</span><span>photos.</span></span></span></span><span class="line l2">Your own</span><span class="line l3">cloud.</span></p>
</div>

<style>
  .auth-art-tides{position:absolute;left:0;bottom:22%;width:200%;height:120px;pointer-events:none;animation:auth-tide 38s linear infinite}
  .tide{fill:none;stroke:var(--on-shell);stroke-width:2;vector-effect:non-scaling-stroke}
  .tide-1{opacity:.16}.tide-2{opacity:.11}.tide-3{opacity:.07}
  .auth-art-swim{position:relative;flex:1 1 auto;min-height:0;margin:9% 12% 3%;animation:auth-rise .9s cubic-bezier(.2,.8,.2,1) .1s both}
  .auth-art-whale{position:absolute;inset:0;max-width:420px;margin:auto;background:url(/icons/brand/whale-ink.svg) center/contain no-repeat;animation:auth-bob 5.5s ease-in-out 1s infinite}
  .auth-art-title{position:relative;flex:none;margin:0;padding:0 44px 44px;color:var(--on-shell);font-size:clamp(2.75rem,3.6vw,4.25rem);font-weight:800;font-stretch:116%;line-height:.98;letter-spacing:-.035em}
  .line{display:block;animation:auth-rise .9s cubic-bezier(.2,.8,.2,1) both}
  .l1{white-space:nowrap;animation-delay:.2s}.l2{animation-delay:.32s}.l3{color:var(--shell-accent);animation-delay:.42s}
  /* Each word gets a 1.2em box so descenders never peek into the next; the negative margin keeps the line height. */
  .roll{display:inline-block;height:1.2em;margin-bottom:-.22em;overflow:hidden;vertical-align:top}
  .roll-track{display:flex;flex-direction:column;animation:auth-roll 7.8s infinite 1.4s}
  .roll-track span{display:block;height:1.2em;line-height:.98}
  /* Each word shows for 2.6s like the website's; the last "photos." matches the first, so the loop is seamless. */
  @keyframes auth-roll{
    0%,23%{transform:translateY(0);animation-timing-function:cubic-bezier(.65,0,.35,1)}
    33.3%,56.4%{transform:translateY(-1.2em);animation-timing-function:cubic-bezier(.65,0,.35,1)}
    66.7%,89.7%{transform:translateY(-2.4em);animation-timing-function:cubic-bezier(.65,0,.35,1)}
    100%{transform:translateY(-3.6em)}
  }
  @keyframes auth-rise{from{opacity:0;transform:translateY(22px)}}
  @keyframes auth-bob{0%,100%{transform:translateY(0) rotate(-2deg)}50%{transform:translateY(-9px) rotate(2deg)}}
  @keyframes auth-tide{to{transform:translateX(-50%)}}
  @media(prefers-reduced-motion:reduce){.auth-art-tides,.auth-art-swim,.auth-art-whale,.line,.roll-track{animation:none}}
</style>
