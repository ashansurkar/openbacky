<script lang="ts">
  import type {StorageSnapshot} from './admin-reports';
  import {bytes} from './api';
  import {estimateB2Storage,formatB2USD} from './storage-cost';
  import {projectionMinimumDays,storageTrend,trendMinimumDays} from './admin-storage-view';

  let {snapshots}:{snapshots:StorageSnapshot[]}=$props();
  // Days are UTC calendar days, so they are shown in UTC to keep the label on the recorded date.
  const shortDay=new Intl.DateTimeFormat(undefined,{day:'numeric',month:'short',timeZone:'UTC'});
  const longDay=new Intl.DateTimeFormat(undefined,{day:'numeric',month:'short',year:'numeric',timeZone:'UTC'});
  const asDate=(day:string)=>new Date(day+'T00:00:00Z');
  const signed=(n:number)=>(n<0?'−':'+')+bytes(Math.abs(n));
  const height=120,pad={top:14,right:12,bottom:22,left:12};

  const trend=$derived(storageTrend(snapshots));
  let width=$state(0),active=$state<number|null>(null);
  const plot=$derived.by(()=>{
    if(!trend||trend.points.length<trendMinimumDays||width<=0)return null;
    const points=trend.points,first=asDate(points[0].day).getTime(),span=Math.max(1,asDate(points.at(-1)!.day).getTime()-first);
    const values=points.map(p=>p.managedBytes),low=Math.min(...values),high=Math.max(...values),range=high-low||Math.max(1,high*.1);
    const x=(p:StorageSnapshot)=>pad.left+(asDate(p.day).getTime()-first)/span*(width-pad.left-pad.right);
    const y=(v:number)=>pad.top+(1-(v-(high===low?low-range/2:low))/range)*(height-pad.top-pad.bottom);
    const coords=points.map(p=>({x:x(p),y:y(p.managedBytes)}));
    const line=coords.map((c,i)=>(i?'L':'M')+c.x.toFixed(1)+' '+c.y.toFixed(1)).join(' ');
    const base=height-pad.bottom;
    return {coords,line,area:line+` L ${coords.at(-1)!.x.toFixed(1)} ${base} L ${coords[0].x.toFixed(1)} ${base} Z`,top:pad.top,base,high,low};
  });
  // A refresh can bring fewer days than the highlighted index, so an out-of-range highlight falls back to none.
  const current=$derived(trend&&active!==null&&active<trend.points.length?active:null);
  const shown=$derived(trend?current??trend.points.length-1:null);

  function nearest(event:PointerEvent){
    if(!plot)return;
    const box=(event.currentTarget as HTMLElement).getBoundingClientRect(),px=event.clientX-box.left;
    let best=0;for(let i=1;i<plot.coords.length;i++)if(Math.abs(plot.coords[i].x-px)<Math.abs(plot.coords[best].x-px))best=i;
    active=best;
  }
  function keys(event:KeyboardEvent){
    if(!trend)return;
    const last=trend.points.length-1,from=current??last;
    const next={ArrowLeft:from-1,ArrowRight:from+1,Home:0,End:last}[event.key];
    if(next===undefined)return;
    event.preventDefault();active=Math.max(0,Math.min(last,next));
  }
</script>

<div class="trend">
  {#if !trend}
    <p><strong>Growth</strong>Daily totals are recorded once a day. The growth line appears after {trendMinimumDays} days.</p>
  {:else if trend.points.length<trendMinimumDays}
    <p><strong>Growth</strong>Recording daily totals since {longDay.format(asDate(trend.since))}: {trend.points.length} of {trendMinimumDays} days so far. The growth line appears after {trendMinimumDays} days.</p>
  {:else}
    {@const last=trend.points.at(-1)!}
    {@const projectedCost=trend.projected?estimateB2Storage(trend.projected.managedBytes):null}
    {@const reading=trend.points[shown??trend.points.length-1]}
    <div class="trend-head" id="storage-trend-heading"><strong>openBacky managed storage, last {trend.days} days</strong><span>{signed(trend.change)} since {shortDay.format(asDate(trend.since))}</span></div>
    <!-- Arrow keys step through the recorded days, so assistive technology reads each day's total. -->
    <div class="plot" bind:clientWidth={width} role="slider" tabindex="0" aria-labelledby="storage-trend-heading"
      aria-valuemin={0} aria-valuemax={trend.points.length-1} aria-valuenow={shown??trend.points.length-1}
      aria-valuetext={longDay.format(asDate(reading.day))+': '+bytes(reading.managedBytes)}
      onpointermove={nearest} onpointerleave={()=>active=null} onblur={()=>active=null} onkeydown={keys}>
      {#if plot}
        <svg width={width} height={height} aria-hidden="true">
          <line class="grid" x1={pad.left} x2={width-pad.right} y1={plot.top} y2={plot.top}/>
          <line class="grid" x1={pad.left} x2={width-pad.right} y1={plot.base} y2={plot.base}/>
          <text class="axis" x={pad.left} y={plot.top-4}>{bytes(plot.high)}</text>
          <text class="axis" x={pad.left} y={height-6}>{shortDay.format(asDate(trend.since))}</text>
          <text class="axis" x={width-pad.right} y={height-6} text-anchor="end">{shortDay.format(asDate(last.day))}</text>
          <path class="area" d={plot.area}/>
          <path class="line" d={plot.line}/>
          {#if shown!==null}
            {@const c=plot.coords[shown]}
            {#if current!==null}<line class="cross" x1={c.x} x2={c.x} y1={plot.top} y2={plot.base}/>{/if}
            <circle class="dot" cx={c.x} cy={c.y} r="4"/>
          {/if}
        </svg>
        {#if current!==null}
          {@const point=trend.points[current]}
          {@const x=plot.coords[current].x}
          <!-- Beside the crosshair, inside the plot, so the title and axis values stay readable. -->
          <div class="tip" class:flip={x>width/2} style:left={(x>width/2?x-10:x+10)+'px'}>
            <span>{longDay.format(asDate(point.day))}</span><strong>{bytes(point.managedBytes)}</strong><span>BYO {bytes(point.ownBytes)}</span>
          </div>
        {/if}
      {/if}
    </div>
    <p class="projection">
      {#if trend.projected&&projectedCost}At this pace, openBacky storage reaches about {bytes(trend.projected.managedBytes)} by {longDay.format(asDate(trend.projected.day))}: about {formatB2USD(projectedCost.monthlyUSDAfterAccountAllowance)} USD/month at B2 rates.
      {:else if !trend.growing}openBacky storage has not grown over this period.
      {:else}A cost projection appears after {projectionMinimumDays} days.{/if}
    </p>
    <details class="table-view"><summary>Daily totals</summary>
      <div class="table-scroll"><table><thead><tr><th scope="col">Day (UTC)</th><th scope="col">openBacky</th><th scope="col">BYO</th><th scope="col">Files</th><th scope="col">Accounts</th></tr></thead><tbody>
        {#each [...trend.points].reverse() as point (point.day)}<tr><th scope="row">{longDay.format(asDate(point.day))}</th><td>{bytes(point.managedBytes)}</td><td>{bytes(point.ownBytes)}</td><td>{point.files.toLocaleString()}</td><td>{point.users.toLocaleString()}</td></tr>{/each}
      </tbody></table></div>
    </details>
  {/if}
</div>

<style>
  .trend{margin-top:14px;padding:12px 14px;border-radius:var(--radius-menu);background:var(--surface)}
  .trend>p,.projection{margin:0;color:var(--muted);font-size:var(--type-small);line-height:1.45}
  .trend>p strong{display:block;color:var(--ink);font-weight:650}
  .trend-head{display:flex;flex-wrap:wrap;justify-content:space-between;gap:2px 12px;font-size:var(--type-small)}
  .trend-head strong{color:var(--ink);font-weight:650}.trend-head span{color:var(--ink);font-weight:650;font-variant-numeric:tabular-nums}
  .plot{position:relative;height:120px;margin:6px 0 4px;border-radius:8px;touch-action:pan-y}
  .plot:focus-visible{outline:2px solid var(--accent);outline-offset:3px}
  svg{display:block;overflow:visible}
  .grid{stroke:var(--line);stroke-width:1}
  .axis{fill:var(--muted);font-size:11px;font-variant-numeric:tabular-nums}
  .area{fill:color-mix(in srgb,var(--accent) 10%,transparent)}
  .line{fill:none;stroke:var(--accent);stroke-width:2;stroke-linejoin:round;stroke-linecap:round}
  .cross{stroke:var(--muted);stroke-width:1}
  .dot{fill:var(--accent);stroke:var(--surface);stroke-width:2}
  .tip{position:absolute;top:18px;display:grid;justify-items:start;gap:1px;padding:6px 10px;border-radius:10px;background:var(--ink);color:var(--surface);font-size:.8125rem;white-space:nowrap;pointer-events:none;z-index:1}
  .tip.flip{transform:translateX(-100%);justify-items:end}.tip span{color:color-mix(in srgb,var(--surface) 78%,var(--ink))}.tip strong{color:var(--surface);font-variant-numeric:tabular-nums}
  .table-view summary{width:fit-content;padding:10px 0 2px;color:var(--accent);font-size:var(--type-small);font-weight:600;cursor:pointer}
  .table-scroll{max-height:240px;margin-top:6px;overflow:auto}
  table{width:100%;border-collapse:collapse;font-size:.8125rem;font-variant-numeric:tabular-nums}
  th,td{padding:6px 4px;text-align:right;border-bottom:1px solid var(--line);white-space:nowrap}
  th:first-child{text-align:left}thead th{position:sticky;top:0;background:var(--surface);color:var(--muted);font-weight:600}tbody th{font-weight:500}
  @media(forced-colors:active){.line{stroke:CanvasText}.area{fill:none}.dot{fill:CanvasText}.grid{stroke:GrayText}}
</style>
