<script lang="ts">
  import {onMount} from 'svelte';
  import {RefreshCw,TrendingUp,TrendingDown} from '@lucide/svelte';
  import {api} from './api';
  import type {AnalyticsReport,PeriodReport,TrafficFailure} from './admin-reports';
  import {change,conversion,rate,type Change} from './admin-analytics-view';
  import './you-sections.css';

  const number=(n:number|null|undefined)=>n===null||n===undefined?'—':n.toLocaleString();
  const percent=(value:number|null)=>value===null?'—':Math.round(value)+'%';
  const clock=new Intl.DateTimeFormat(undefined,{hour:'numeric',minute:'2-digit'});
  const shortDay=new Intl.DateTimeFormat(undefined,{day:'numeric',month:'short'});
  const WEEK=7*86_400_000;
  let days=$state<7|28>(7),report=$state<AnalyticsReport>(),loading=$state(false),error=$state(''),hovered=$state<number|null>(null);
  // Only the latest request may update the page, so switching the period mid-load can't show the older range.
  let latest=0;
  async function load(next:7|28=days){
    const mine=++latest,before=days;days=next;loading=true;error='';
    try{const result:AnalyticsReport=await api('/admin/analytics?days='+next);if(mine===latest)report=result;}
    // A failed switch goes back to the range the numbers on screen belong to.
    catch(e){if(mine===latest){error=(e as Error).message;days=report?.days??before;}}
    finally{if(mine===latest)loading=false;}
  }
  onMount(()=>{void load();});

  function failureMessage(f:TrafficFailure){
    const detail=f.status?`HTTP ${f.status}${f.code?' · '+f.code:''}`:f.reason||f.errorName;
    if(f.status===401||f.status===403)return `PostHog rejected the query key (${detail}). Check POSTHOG_QUERY_API_KEY on the hosted Worker and that the key has Query Read for this project.`;
    if(f.errorName==='TimeoutError')return 'PostHog didn’t answer within 20 seconds. Try Refresh in a minute.';
    if(f.status===429)return `PostHog is rate limiting the report (${detail}). Try Refresh in a few minutes.`;
    return `PostHog couldn’t run the report (${detail}).`;
  }
  const ranges=[7,28] as const;
  // The range of the numbers on screen; the switch shows the requested one while it loads.
  const shown=$derived(report?.days??days);
  const period=$derived(shown===28?'4 weeks':'week');
  const weekMax=$derived(Math.max(1,...(report?.database?.weeks??[])));
  const features=(cur:PeriodReport,prev:PeriodReport):[string,number|undefined,number|undefined][]=>[
    ['Storage connected',cur.storageConnected,prev.storageConnected],['Albums created',cur.albums,prev.albums],
    ['Shares created',cur.shares,prev.shares],['Onboarding finished',cur.onboarded,prev.onboarded]];
  const weekLabel=(i:number,generated:number,count:number)=>i===count-1?'Last 7 days':'Week to '+shortDay.format(generated-(count-1-i)*WEEK);
</script>

{#snippet delta(c:Change)}
  <span class="delta {c.tone}">{#if c.direction==='up'}<TrendingUp size={13} aria-hidden="true"/>{:else if c.direction==='down'}<TrendingDown size={13} aria-hidden="true"/>{/if}{c.label}{#if c.direction}<span class="visually-hidden">{' compared with the prior '+period}</span>{/if}</span>
{/snippet}
{#snippet kpi(label:string,value:string,c:Change|null,sub:string,note='')}
  <li><div class="kpi-text"><strong>{label}</strong>{#if note}<small>{note}</small>{/if}</div>
    <div class="kpi-value"><span><b>{value}</b>{#if c}{@render delta(c)}{/if}</span><small>{sub}</small></div></li>
{/snippet}

<section class="admin-analytics you-reveal" aria-labelledby="analytics-heading" aria-busy={loading}>
  <header class="head">
    <div><h2 id="analytics-heading">Analytics</h2>
      <p>{`Last ${shown} days vs the ${shown} days before`}{#if report}{' · Updated '}<time datetime={new Date(report.generated).toISOString()}>{clock.format(report.generated)}</time>{/if}</p></div>
    <div class="actions">
      <div class="range" role="group" aria-label="Period">
        {#each ranges as d (d)}<button type="button" class:chosen={days===d} aria-pressed={days===d} disabled={loading} onclick={()=>{if(days!==d)void load(d);}}>{d} days</button>{/each}
      </div>
      <button class="secondary" disabled={loading} onclick={()=>load()}><RefreshCw size={16} aria-hidden="true"/>Refresh</button>
    </div>
  </header>
  {#if error}<p class="you-error" role="alert">{error}</p>{/if}
  {#if !report}
    {#if loading}<p class="visually-hidden" role="status">Loading analytics…</p><div class="skeleton" aria-hidden="true"><i class="tall"></i><i></i><i></i></div>{/if}
  {:else}
    {@const r=report}
    <div class="report" class:stale={loading}>
      {#if r.failure}<p class="you-error" role="alert">{failureMessage(r.failure)}{#if !r.failure.keyLooksValid} The stored value doesn’t look like a PostHog personal API key (phx_…): check for quotes, spaces or a “Bearer” prefix.{/if}</p>
      {:else if !r.connected}<p class="you-note" role="status">Traffic reporting isn’t connected. Set the PostHog query key in the hosted Worker to see website and in-app counts here.</p>{/if}

      {#if r.current&&r.previous}
        {@const cur=r.current}
        {@const prev=r.previous}
        {@const steps=[
          {label:'Website visitors',value:cur.sites[0].visitors,prior:'Prior '+number(prev.sites[0].visitors),c:change(cur.sites[0].visitors,prev.sites[0].visitors),conv:''},
          {label:'Clicked through to the app',value:cur.clicks,prior:'Prior '+number(prev.clicks),c:change(cur.clicks,prev.clicks),conv:conversion(cur.clicks,cur.sites[0].visitors)},
          // Clicks include anonymous visitors but signups count only opted-in people, so no conversion between them.
          {label:'Signups',value:cur.signups,prior:'Prior '+number(prev.signups),c:change(cur.signups,prev.signups),conv:''},
          {label:'First backup within 7 days',value:cur.activated,prior:percent(rate(cur.activated,cur.signups))+' of signups · prior '+percent(rate(prev.activated,prev.signups)),c:change(cur.activated,prev.activated,{settling:true}),conv:conversion(cur.activated,cur.signups)},
        ]}
        <section class="funnel" aria-labelledby="funnel-heading">
          <div class="card-head"><h3 id="funnel-heading">From visit to first backup</h3><span>this {period}</span></div>
          <ol class="steps">
            {#each steps as step,i (step.label)}
              <li>{#if step.conv}<span class="conv">{step.conv}<span class="visually-hidden"> of the previous step</span></span>{/if}
                <span class="step-label">{step.label}</span><span class="step-value"><b>{number(step.value)}</b>{@render delta(step.c)}</span><small>{step.prior}</small></li>
            {/each}
          </ol>
          <p class="note">Signups and backups here count only people who opted in to analytics. Recent signups can still back up within their first week.</p>
        </section>
      {/if}

      <section class="card database" aria-labelledby="database-heading">
        <div class="card-head"><h3 id="database-heading">Signups from the database</h3><span>all accounts</span></div>
        {#if !r.database}<p class="you-error" role="alert">Database signup counts couldn’t be loaded. Try Refresh.</p>
        {:else}
        {@const db=r.database}
        <ul class="kpis three">
          {@render kpi('New households',number(db.current.signups),change(db.current.signups,db.previous.signups),'Prior '+number(db.previous.signups))}
          {@render kpi('First backup within 7 days',number(db.current.activated),change(db.current.activated,db.previous.activated,{settling:true}),percent(rate(db.current.activated,db.current.signups))+' of new households · prior '+percent(rate(db.previous.activated,db.previous.signups)))}
          {@render kpi('Members added',number(db.current.members),change(db.current.members,db.previous.members),'Prior '+number(db.previous.members),'Accounts joining an existing household')}
        </ul>
        <div class="weeks">
          <p class="weeks-head"><span>New households per week, last {db.weeks.length} weeks</span><strong>{hovered===null?number(db.weeks.at(-1))+' in the last 7 days':weekLabel(hovered,r.generated,db.weeks.length)+': '+number(db.weeks[hovered])}</strong></p>
          <ol class="bars" aria-label="New households per week, oldest first" onpointerleave={()=>hovered=null}>
            {#each db.weeks as n,i (i)}<li onpointerenter={()=>hovered=i} class:current={i===db.weeks.length-1}><i style:height={n/weekMax*100+'%'}></i><span class="visually-hidden">{weekLabel(i,r.generated,db.weeks.length)+': '+n}</span></li>{/each}
          </ol>
          <p class="axis"><span>{db.weeks.length} weeks ago</span><span>Last 7 days</span></p>
        </div>
        <p class="note">Counts every account, whether or not it opted in to analytics, including test accounts. Households from the last {shown} days can still back up within their first week. Permanently deleted files don’t count.</p>
        {/if}
      </section>

      {#if r.current&&r.previous}
        {@const cur=r.current}
        {@const prev=r.previous}
        <div class="grid">
          <section class="card" aria-labelledby="accounts-heading">
            <div class="card-head"><h3 id="accounts-heading">Accounts</h3><span>vs prior {period}</span></div>
            <ul class="kpis">
              {@render kpi('Backed up again',percent(rate(cur.retained,cur.eligible)),change(rate(cur.retained,cur.eligible),rate(prev.retained,prev.eligible),{rate:true}),number(cur.retained)+' of '+number(cur.eligible),`Backed up in this ${period} and the one before`)}
              {#if cur.active!==undefined}{@render kpi('Active accounts',number(cur.active),change(cur.active,prev.active),'Prior '+number(prev.active),'Signed in or used the app')}{/if}
            </ul>
            {#if cur.storageConnected!==undefined}
              <dl class="features" aria-label="Features used">
                {#each features(cur,prev) as [label,value,before] (label)}
                  <div><dt>{label}</dt><dd>{number(value)}<small>Prior {number(before)}</small></dd></div>
                {/each}
              </dl>
            {/if}
          </section>
          <section class="card" aria-labelledby="reliability-heading">
            <div class="card-head"><h3 id="reliability-heading">Backup reliability</h3><span>vs prior {period}</span></div>
            <ul class="kpis">
              {@render kpi('Files that failed',number(cur.failed),change(cur.failed,prev.failed,{lowerIsBetter:true}),'Prior '+number(prev.failed),'Reported by browsers and the Android app')}
              {@render kpi('Accounts affected',number(cur.affected),change(cur.affected,prev.affected,{lowerIsBetter:true}),'Prior '+number(prev.affected))}
              {@render kpi('Uploads saved by a retry',number(cur.retried),change(cur.retried,prev.retried),prev.retried===null?'Prior not recorded':'Prior '+number(prev.retried),'Browser uploads only')}
              {#if cur.errors!==undefined}{@render kpi('App errors',number(cur.errors),change(cur.errors,prev.errors,{lowerIsBetter:true}),number(cur.errorAccounts)+' '+(cur.errorAccounts===1?'account':'accounts')+' · prior '+number(prev.errors),'Frontend error reports')}{/if}
            </ul>
            <p class="note">Android work counts only while the opted-in app is watching sync. Background jobs can go unreported.</p>
          </section>
        </div>

        <h3 class="section-title">Website</h3>
        <div class="grid">
          <section class="card" aria-labelledby="sources-heading">
            <div class="card-head"><h3 id="sources-heading">Traffic sources</h3><span>page views</span></div>
            {#if r.sources?.length}
              {@const top=Math.max(1,...r.sources.map(s=>Math.max(s.current,s.previous)))}
              <table class="sources" aria-labelledby="sources-heading"><thead><tr><th scope="col">Source</th><th scope="col">This {period}</th><th scope="col">Prior</th></tr></thead><tbody>
                {#each r.sources as source (source.name)}
                  <tr><th scope="row"><span class="source-name">{source.name}{#if source.current&&!source.previous}<span class="you-chip warn">New</span>{/if}</span><span class="bar" aria-hidden="true"><i style:width={source.current/top*100+'%'}></i></span></th>
                    <td>{number(source.current)}</td><td>{number(source.previous)}</td></tr>
                {/each}
              </tbody></table>
            {:else}<p>No recorded views.</p>{/if}
          </section>
          <section class="card" aria-labelledby="sites-heading">
            <div class="card-head"><h3 id="sites-heading">Sites</h3><span>vs prior {period}</span></div>
            <ul class="kpis">
              {#each cur.sites as site,i (site.host)}
                {@render kpi(site.host,number(site.visitors),change(site.visitors,prev.sites[i]?.visitors),'daily visitors, summed',number(site.pageviews)+' page views')}
              {/each}
              {#if cur.pricing!==undefined}{@render kpi('Website intent',`${number(cur.pricing)} · ${number(cur.android)} · ${number(cur.selfHost)}`,null,`Prior ${number(prev.pricing)} · ${number(prev.android)} · ${number(prev.selfHost)}`,'Pricing views · Android clicks · self-host clicks')}{/if}
            </ul>
          </section>
        </div>
        <p class="note">Counts leave out labelled test events and your identified account. Anonymous website visits can still include yours.</p>
      {/if}
    </div>
  {/if}
</section>

<style>
  .admin-analytics{max-width:60rem}
  .head{display:flex;flex-wrap:wrap;align-items:flex-start;justify-content:space-between;gap:12px;margin-bottom:12px}
  h2{margin:0;font-size:1.125rem;font-weight:650}.head p{margin:2px 0 0;font-size:var(--type-small)}
  p{color:var(--muted);line-height:1.5}
  .actions{display:flex;flex-wrap:wrap;align-items:center;gap:8px}
  .range{display:inline-flex;gap:2px;padding:3px;border-radius:var(--radius-pill);background:var(--surface);box-shadow:inset 0 0 0 1px var(--line)}
  .range button{min-height:38px;padding:6px 14px;border-radius:var(--radius-pill);color:var(--muted);font-size:var(--type-small);font-weight:600}
  .range button.chosen{background:var(--tint);color:var(--accent)}.range button:disabled{opacity:1;cursor:progress}
  .report.stale{opacity:.6;transition:opacity .2s}
  .card-head{display:flex;align-items:baseline;justify-content:space-between;gap:12px;margin-bottom:10px}
  .card-head h3{margin:0;font-size:1rem;font-weight:650}.card-head span{color:var(--muted);font-size:var(--type-small)}
  .section-title{margin:24px 4px 10px;font-size:1rem;font-weight:650}
  .note{margin:10px 2px 0;font-size:var(--type-small)}
  .funnel{margin-bottom:14px;padding:16px 18px;border-radius:var(--radius-card);background:var(--tint)}
  .steps{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:44px;margin:0;padding:0;list-style:none}
  .steps li{position:relative;display:grid;align-content:start;gap:2px;min-width:0;padding:10px 12px;border-radius:var(--radius-menu);background:var(--surface)}
  .step-label{color:var(--muted);font-size:var(--type-small);font-weight:600}
  .step-value{display:flex;flex-wrap:wrap;align-items:center;gap:4px 8px}.step-value b{color:var(--ink);font-size:1.5rem;font-weight:750;font-variant-numeric:tabular-nums}
  .steps small,.kpi-value small,.kpi-text small{color:var(--muted);font-size:.8125rem;font-variant-numeric:tabular-nums}
  .conv{position:absolute;top:50%;right:100%;width:44px;transform:translateY(-50%);color:var(--accent);font-size:.75rem;font-weight:650;text-align:center;font-variant-numeric:tabular-nums}
  .delta{display:inline-flex;align-items:center;gap:3px;padding:0 8px;border-radius:var(--radius-pill);font-size:.75rem;font-weight:650;line-height:22px;white-space:nowrap;font-variant-numeric:tabular-nums}
  /* Worse than before is a warning, not an error: gold stays distinct from the accent in every theme, Dark ink included. */
  .delta.good{background:var(--tint);color:var(--accent)}.delta.bad{background:var(--gold-wash);color:var(--gold)}
  .delta.flat{color:var(--muted);box-shadow:inset 0 0 0 1px var(--line)}
  .card{min-width:0;padding:14px 18px;border:1px solid var(--line);border-radius:var(--radius-card);background:var(--surface)}
  .database{margin-bottom:14px}
  .grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,22rem),1fr));gap:14px}
  .kpis{display:grid;margin:0;padding:0;list-style:none}
  .kpis li{display:flex;align-items:flex-start;justify-content:space-between;gap:4px 14px;padding:10px 0;border-top:1px solid var(--line)}
  .kpis li:first-child{border-top:0;padding-top:0}
  .kpis.three{grid-template-columns:repeat(auto-fit,minmax(min(100%,13rem),1fr));column-gap:24px}
  .kpis.three li{flex-direction:column;border-top:0;padding:0 0 4px}
  .kpis.three .kpi-value{justify-items:start;text-align:left}
  .kpi-text{display:grid;gap:1px;min-width:0}.kpi-text strong{color:var(--ink);font-weight:600;overflow-wrap:anywhere}
  .kpi-value{display:grid;justify-items:end;gap:1px;flex:none;text-align:right}
  .kpi-value>span{display:flex;align-items:center;gap:8px}.kpi-value b{color:var(--ink);font-size:1.125rem;font-weight:700;font-variant-numeric:tabular-nums}
  .features{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px 16px;margin:12px 0 0;padding-top:12px;border-top:1px solid var(--line)}
  .features dt{color:var(--muted);font-size:var(--type-small);font-weight:600}
  .features dd{margin:0;color:var(--ink);font-size:1.125rem;font-weight:700;font-variant-numeric:tabular-nums}.features dd small{display:block;color:var(--muted);font-size:.8125rem;font-weight:400}
  .weeks{margin-top:14px;padding-top:12px;border-top:1px solid var(--line)}
  .weeks-head,.axis{max-width:none;display:flex;flex-wrap:wrap;justify-content:space-between;gap:4px 12px;margin:0;font-size:var(--type-small)}
  .weeks-head strong{color:var(--ink);font-variant-numeric:tabular-nums}
  .bars{display:flex;align-items:flex-end;gap:4px;height:64px;margin:8px 0 4px;padding:0;list-style:none;border-bottom:1px solid var(--line)}
  .bars li{display:flex;align-items:flex-end;flex:1;height:100%}
  .bars i{display:block;width:100%;max-width:28px;margin:0 auto;border-radius:4px 4px 0 0;background:color-mix(in srgb,var(--accent) 40%,var(--surface))}
  .bars li.current i,.bars li:hover i{background:var(--accent)}
  .sources{width:100%;border-collapse:collapse;font-variant-numeric:tabular-nums}
  .sources th,.sources td{padding:8px 4px;border-bottom:1px solid var(--line);text-align:right;white-space:nowrap}
  .sources tbody tr:last-child>*{border-bottom:0}
  .sources th:first-child{width:55%;text-align:left}.sources thead th{color:var(--muted);font-size:.8125rem;font-weight:600}
  .sources tbody th{font-weight:600;white-space:normal}
  .source-name{display:flex;align-items:center;gap:6px;min-width:0;overflow-wrap:anywhere}
  .bar{display:block;height:5px;margin-top:5px;overflow:hidden;border-radius:var(--radius-pill);background:var(--line)}.bar i{display:block;height:100%;background:var(--accent)}
  .skeleton{display:grid;gap:12px}.skeleton i{display:block;height:96px;border-radius:var(--radius-card);background:var(--line)}.skeleton .tall{height:180px}
  @media(prefers-reduced-motion:no-preference){.skeleton i{animation:pulse 1.4s ease-in-out infinite alternate}}
  @keyframes pulse{from{opacity:.55}to{opacity:1}}
  @media(max-width:720px){
    .steps{grid-template-columns:1fr;gap:26px}
    .conv{top:auto;right:0;bottom:100%;left:0;width:auto;height:26px;transform:none;line-height:26px}
  }
  @media(max-width:520px){.funnel{padding:14px}.card{padding:14px 16px}}
  @media(forced-colors:active){.bars i,.bar i{forced-color-adjust:none;background:CanvasText}.delta{border:1px solid CanvasText}}
</style>
