<script lang="ts">
  // The Backup page's lead card: confirmed counts, the route from this phone to its destination, and the steps Found,
  // Uploading and Safe. Every figure comes from backupTracking(); motion only follows confirmed changes.
  import {onMount,type Snippet} from 'svelte';
  import {HardDrive,Smartphone} from '@lucide/svelte';
  import {ElementSpring,SpringValue,prefersReducedMotion} from '$lib/animation';
  import TransferProgress from './TransferProgress.svelte';
  import type {Tracking,TrackingMode} from './device-backup-progress';
  let {tracking,noun,timeLeft='',detail=[],announce='',device,destination,children}:{tracking:Tracking;noun:string;timeLeft?:string;detail?:string[];announce?:string;device:string;destination:string;children?:Snippet}=$props();

  const badges:Record<TrackingMode,string>={setup:'Not set up','other-account':'Different account',permission:'Needs access',auth:'Reconnect needed',paused:'Paused',failed:'Needs attention',waiting:'Waiting',uploading:'On the way',safe:'All safe',idle:'Watching for new photos'};
  const ROUTE='M36 74 C 116 78, 150 18, 284 22';
  let route=$state<SVGPathElement|null>(null),dot=$state<HTMLElement|null>(null),box=$state<HTMLElement|null>(null),check=$state<HTMLElement|null>(null);
  let pulse=$state<HTMLElement|null>(null),steps=$state<HTMLElement[]>([]);
  let fraction=$derived(tracking.total?tracking.complete/tracking.total:tracking.mode==='safe'?1:0);
  let uploading=$derived(tracking.mode==='uploading'),safe=$derived(tracking.mode==='safe');
  let attention=$derived(['other-account','permission','auth','failed'].includes(tracking.mode));
  let headline=$derived(tracking.total?`${tracking.complete.toLocaleString()} of ${tracking.total.toLocaleString()} ${noun}`:tracking.mode==='idle'?'Ready for new '+noun:badges[tracking.mode]);

  let position:SpringValue<{at:number}>|undefined,mounted=false,previousSafe=false,previousSteps:string[]=[];
  function place(at:number){
    if(!route||!dot||!box)return;
    // The stroke does not scale with the box, so its dashes are measured in screen pixels along the stretched curve.
    const length=route.getTotalLength(),scaleX=box.clientWidth/320,scaleY=(box.clientHeight-34)/96,end=Math.max(0,Math.min(1,at));
    let drawn=0,total=0,previous=route.getPointAtLength(0);
    for(let i=1;i<=48;i++){const next=route.getPointAtLength(length*i/48),step=Math.hypot((next.x-previous.x)*scaleX,(next.y-previous.y)*scaleY);total+=step;if(i/48<=end)drawn+=step;else if((i-1)/48<end)drawn+=step*(end*48-(i-1));previous=next;}
    const point=route.getPointAtLength(length*end);
    dot.style.transform=`translate(${point.x*scaleX}px,${point.y*scaleY}px)`;
    route.style.strokeDasharray=`${drawn} ${total+8}`;
  }

  onMount(()=>{
    position=new SpringValue({at:fraction},value=>place(value.at),'space-slow');
    place(fraction);previousSafe=tracking.mode==='safe';previousSteps=tracking.steps.map(step=>step.state);mounted=true;
    const resize=new ResizeObserver(()=>place(position?.value.at??fraction));if(box)resize.observe(box);
    return()=>{resize.disconnect();position?.stop();};
  });

  // The dot follows confirmed progress along the curve, never ahead of it.
  $effect(()=>{const at=fraction;if(mounted)void position?.to({at});});

  // Steps fill in order when they change after the page opened; opening the page never replays them.
  $effect(()=>{
    const now=tracking.steps.map(step=>step.state);
    if(!mounted){return;}
    const changed=now.map((state,i)=>state==='done'&&previousSteps[i]!=='done');previousSteps=now;
    if(prefersReducedMotion())return;
    changed.forEach((on,i)=>{const fill=steps[i];if(on&&fill){const spring=new ElementSpring(fill,{scale:0.2,opacity:0},'space-fast');setTimeout(()=>void spring.to({scale:1,opacity:1}),i*90);}});
  });

  // Safe draws its check with a reward spring, only when it becomes safe while watching.
  $effect(()=>{
    const now=safe;
    if(!mounted||now===previousSafe){previousSafe=now;return;}
    previousSafe=now;
    if(!now||!check)return;
    if(!prefersReducedMotion()){const spring=new ElementSpring(check,{clipRight:28},'reward');void spring.to({clipRight:0});}
  });

  // A soft pulse on the dot while files are moving; it stops when the page is hidden or the batch settles.
  $effect(()=>{
    if(!uploading||!pulse||prefersReducedMotion())return;
    const ring=new ElementSpring(pulse,{scale:1,opacity:0},'fade');let live=true;
    const loop=async()=>{while(live){if(document.visibilityState!=='visible'){await new Promise(resolve=>setTimeout(resolve,1000));continue;}ring.jump({scale:1,opacity:.55});if(!await ring.to({scale:2.4,opacity:0},{spring:'space-slow'}))break;await new Promise(resolve=>setTimeout(resolve,900));}};
    void loop();
    return()=>{live=false;ring.stop();};
  });
</script>

<section class="backup-tracking" class:attention aria-labelledby="backup-tracking-title" data-mode={tracking.mode}>
  <div class="tracking-top"><span class="tracking-badge" class:safe={tracking.mode==='safe'} class:quiet={tracking.mode==='idle'}>{badges[tracking.mode]}</span>{#if timeLeft&&tracking.mode==='uploading'}<span class="tracking-muted">{timeLeft}</span>{/if}</div>
  <h2 id="backup-tracking-title" class="tracking-headline">{headline}</h2>
  {#if detail.length}<p class="tracking-muted tracking-detail">{#each detail as part,i}{#if i}<span aria-hidden="true"> · </span>{/if}<span>{part}</span>{/each}</p>{/if}
  <span class="sr-only" role="status">{announce}</span>
  <div class="tracking-route" bind:this={box} aria-hidden="true">
    <svg viewBox="0 0 320 96" preserveAspectRatio="none"><path d={ROUTE} class="route-base"/><path bind:this={route} d={ROUTE} class="route-done" stroke-dasharray="0 1000"/></svg>
    <span class="route-dot" bind:this={dot}><span class="route-pulse" bind:this={pulse}></span></span>
    <span class="route-node from"><span><Smartphone size={20}/></span><em>{device}</em></span>
    <span class="route-node to"><span><HardDrive size={20}/></span><em>{destination}</em></span>
  </div>
  <div class="tracking-progress"><TransferProgress percent={tracking.percent} label="Overall upload progress"/></div>
  <ol class="tracking-steps" aria-label="Backup steps">
    {#each tracking.steps as step,i (step.id)}
      <li class={'step-'+step.state} aria-current={step.state==='current'?'step':undefined}>
        <i class="step-mark"><span class="step-fill" bind:this={steps[i]}></span>{#if step.id==='safe'}<span class="step-check" bind:this={check}><svg viewBox="0 0 16 16"><path d="M3.5 8.5l3 3 6-7"/></svg></span>{/if}</i>
        <span>{step.label}<span class="sr-only">{step.state==='done'?', done':step.state==='current'?', in progress':', not yet'}</span></span><span class="step-detail">{step.detail}</span>
      </li>
    {/each}
  </ol>
  {#if children}<div class="tracking-actions">{@render children()}</div>{/if}
</section>

<style>
  .backup-tracking{padding:20px;border-radius:var(--radius-card);background:var(--surface);box-shadow:0 0 0 1px var(--line);font-variant-numeric:tabular-nums;min-width:0}
  .backup-tracking.attention{box-shadow:0 0 0 1px color-mix(in srgb,var(--danger) 40%,var(--line))}
  .tracking-top{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap}
  .tracking-badge{display:inline-flex;align-items:center;min-height:26px;padding:3px 11px;border-radius:var(--radius-pill);background:var(--signal);color:var(--on-signal);font-size:.8125rem;font-weight:700}
  .tracking-badge.safe{background:var(--tint);color:var(--accent)}.tracking-badge.quiet{background:var(--tint);color:var(--ink)}
  .attention .tracking-badge{background:var(--coral-wash);color:var(--danger)}
  .tracking-muted{color:var(--muted);font-size:.875rem}
  .tracking-headline{margin:12px 0 2px;font-size:2rem;font-weight:700;line-height:1.1;letter-spacing:-.02em;text-wrap:balance;overflow-wrap:anywhere}
  .tracking-detail{margin:4px 0 0;line-height:1.45}
  .tracking-route{position:relative;height:104px;margin:14px 0 6px}
  .tracking-route svg{position:absolute;inset:4px 0 30px;width:100%;height:calc(100% - 34px);overflow:visible}
  .tracking-route path{fill:none;stroke-width:6;stroke-linecap:round;vector-effect:non-scaling-stroke}
  .route-base{stroke:var(--line)}.route-done{stroke:var(--accent)}
  .route-dot{position:absolute;left:0;top:4px;width:0;height:0;will-change:transform}
  .route-dot::before,.route-pulse{content:'';position:absolute;left:-9px;top:-9px;width:18px;height:18px;border-radius:50%}
  /* Apricot needs a dark ring to reach 3:1 on surface. */
  .route-dot::before{z-index:1;background:var(--signal);box-shadow:0 0 0 3px var(--surface),0 0 0 4.5px var(--on-signal)}
  .route-pulse{background:var(--signal);opacity:0}
  /* Apricot marks work in progress; a settled batch rests in teal. */
  [data-mode='safe'] .route-dot::before,[data-mode='idle'] .route-dot::before{background:var(--accent);box-shadow:0 0 0 3px var(--surface)}
  .route-node{position:absolute;display:flex;flex-direction:column;align-items:center;gap:4px;max-width:46%;font-size:.78rem;font-weight:600;color:var(--ink)}
  .route-node>span{display:grid;place-items:center;width:40px;height:40px;border-radius:var(--radius-well);background:var(--tint);color:var(--accent)}
  .route-node em{font-style:normal;max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
  .route-node.from{left:0;bottom:0;align-items:flex-start}.route-node.to{right:0;top:-6px;align-items:flex-end}
  .route-node.from>span{margin-top:0}.route-node.to{flex-direction:column-reverse}
  .tracking-progress{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)}
  .tracking-steps{display:grid;gap:12px;margin:14px 0 0;padding:0;list-style:none}
  .tracking-steps li{display:grid;grid-template-columns:22px minmax(0,1fr) auto;align-items:center;gap:10px;font-size:.9375rem;color:var(--muted)}
  .step-mark{position:relative;display:block;width:18px;height:18px;border-radius:50%;box-shadow:inset 0 0 0 2px var(--control)}
  .step-fill{position:absolute;inset:0;border-radius:50%;opacity:0}
  .step-done,.step-current{color:var(--ink)}.step-current{font-weight:650}
  .step-done .step-mark{box-shadow:none}.step-done .step-fill{opacity:1;background:var(--accent)}
  .step-current .step-mark{box-shadow:inset 0 0 0 2px var(--on-signal)}.step-current .step-fill{opacity:1;inset:2px;background:var(--signal)}
  .step-check{position:absolute;inset:0;display:none;color:var(--on-accent)}.step-done .step-check{display:block}
  .step-check svg{width:100%;height:100%;fill:none;stroke:currentColor;stroke-width:2.2;stroke-linecap:round;stroke-linejoin:round}
  .step-detail{color:var(--muted);font-size:.875rem;font-weight:400}
  .tracking-actions{display:flex;flex-wrap:wrap;gap:8px;margin-top:18px}
  .tracking-actions :global(button){flex:1 1 auto;min-height:44px}
  .sr-only{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap}
  @media(max-width:480px){.backup-tracking{padding:18px 16px}.tracking-headline{font-size:1.75rem}}
  @media(forced-colors:active){.route-done{stroke:Highlight}.step-done .step-fill{background:Highlight}}
</style>
