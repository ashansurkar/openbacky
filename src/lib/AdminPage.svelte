<script lang="ts">
  import SuperadminConfig from './SuperadminConfig.svelte';
  import {api,bytes} from './api';
  import {Capacitor} from '@capacitor/core';
  import {b2Pricing,estimateB2Storage,formatB2USD} from './storage-cost';
  import ByoStorageChart from './ByoStorageChart.svelte';
  import {Settings2,ChartNoAxesColumn,HardDrive} from '@lucide/svelte';
  import './you-sections.css';
  import type {PeriodReport,StorageReport} from './admin-reports';
  const number=(n:number|null)=>n===null?'—':n.toLocaleString();
  const ratio=(n:number,d:number)=>d?n+' of '+d+' ('+Math.round(100*n/d)+'%)':'No eligible accounts';
  let tab:'Configuration'|'Analytics'|'Storage'='Configuration',loading=false,error='';
  let storage:StorageReport|undefined,storageLoading=false,storageError='';
  async function loadStorage(){
    if(storageLoading)return;
    storageLoading=true;storageError='';
    try{storage=await api('/admin/storage');}
    catch(e){storageError=(e as Error).message;}
    finally{storageLoading=false;}
  }
  type TrafficFailure={status:number|null;code:string|null;errorName:string;reason:string|null;keyLooksValid:boolean};
  let traffic:{connected:boolean;current?:PeriodReport;previous?:PeriodReport;failure?:TrafficFailure}|undefined;
  function failureMessage(f:TrafficFailure){
    const detail=f.status?`HTTP ${f.status}${f.code?' · '+f.code:''}`:f.reason||f.errorName;
    if(f.status===401||f.status===403)return `PostHog rejected the query key (${detail}). Check POSTHOG_QUERY_API_KEY on the hosted Worker and that the key has Query Read for this project.`;
    if(f.errorName==='TimeoutError')return 'PostHog didn’t answer within 20 seconds. Try Refresh in a minute.';
    if(f.status===429)return `PostHog is rate limiting the report (${detail}). Try Refresh in a few minutes.`;
    return `PostHog couldn’t run the report (${detail}).`;
  }
  async function load(){
    if(loading)return;
    loading=true;error='';
    try{traffic=await api('/admin/analytics');}
    catch(e){error=(e as Error).message;}
    finally{loading=false;}
  }
</script>
<nav aria-label="Admin sections">
  <button class:active={tab==='Configuration'} aria-pressed={tab==='Configuration'} onclick={()=>tab='Configuration'}><Settings2 size={17} aria-hidden="true"/>Configuration</button>
  <button class:active={tab==='Analytics'} aria-pressed={tab==='Analytics'} onclick={()=>{tab='Analytics';if(!traffic)void load();}}><ChartNoAxesColumn size={17} aria-hidden="true"/>Analytics</button>
  <button class:active={tab==='Storage'} aria-pressed={tab==='Storage'} onclick={()=>{tab='Storage';if(!storage)void loadStorage();}}><HardDrive size={17} aria-hidden="true"/>Storage</button>
</nav>
<div hidden={tab!=='Configuration'}><SuperadminConfig/></div>
{#if tab==='Analytics'}
  <section class="you-reveal" aria-labelledby="traffic-heading">
    <header><div><h2 id="traffic-heading">Weekly analytics</h2><p>Last 7 days · PostHog</p></div><button class="secondary" disabled={loading} onclick={load}>Refresh</button></header>
    {#if loading}<p role="status">Loading traffic…</p>
    {:else if error}<p class="you-error" role="alert">{error}</p>
    {:else if traffic?.failure}<p class="you-error" role="alert">{failureMessage(traffic.failure)}{#if !traffic.failure.keyLooksValid} The stored value doesn’t look like a PostHog personal API key (phx_…): check for quotes, spaces or a “Bearer” prefix.{/if}</p>
    {:else if traffic?.connected && traffic.current && traffic.previous}
      {@const periods=[traffic.current,traffic.previous]}
      <div class="activation"><strong>First backup within 7 days</strong>
        <div>{ratio(traffic.current.activated,traffic.current.signups)}</div>
        <small>Signups this week · Prior week: {ratio(traffic.previous.activated,traffic.previous.signups)}</small>
      </div>
      <div class="table-card"><table><thead><tr><th scope="col">Traffic</th><th scope="col">Last 7 days</th><th scope="col">Prior 7 days</th></tr></thead><tbody>
        {#each traffic.current.sites as site,i}
          <tr><th scope="row">{site.host}<small>Daily visitors, summed / pageviews</small></th>{#each periods as period}<td>{number(period.sites[i].visitors)} / {number(period.sites[i].pageviews)}</td>{/each}</tr>
        {/each}
        <tr><th scope="row">Daily visitors who clicked through to the app</th>{#each periods as period}<td>{number(period.clicks)}</td>{/each}</tr>
      </tbody></table></div>
      <h3>Marketing traffic sources</h3>
      <div class="source-columns">{#each periods as period,i}<div><strong>{i?'Prior':'Last'} 7 days</strong>
        {#each period.sources as source}<p>{source.name} · {number(source.visits)} views</p>{:else}<p>No recorded views.</p>{/each}
      </div>{/each}</div>
      <div class="table-card"><table><thead><tr><th scope="col">Account activity</th><th scope="col">Last 7 days</th><th scope="col">Prior 7 days</th></tr></thead><tbody>
        <tr><th scope="row">Signups</th>{#each periods as p}<td>{number(p.signups)}</td>{/each}</tr>
        <tr><th scope="row">Signups with a first backup</th>{#each periods as p}<td>{number(p.activated)}</td>{/each}</tr>
        <tr><th scope="row">Backed up again the following week</th>{#each periods as p}<td>{ratio(p.retained,p.eligible)}</td>{/each}</tr>
      </tbody></table></div>
      <p>Recent signups are still within their first week. Returning accounts completed a backup in both the selected week and the week before it.</p>
      <div class="table-card"><table><thead><tr><th scope="col">Backup reliability</th><th scope="col">Last 7 days</th><th scope="col">Prior 7 days</th></tr></thead><tbody>
        <tr><th scope="row">Reported file failures</th>{#each periods as p}<td>{number(p.failed)}</td>{/each}</tr>
        <tr><th scope="row">Accounts affected</th>{#each periods as p}<td>{number(p.affected)}</td>{/each}</tr>
        <tr><th scope="row">Browser uploads completed after retry</th>{#each periods as p}<td>{number(p.retried)}</td>{/each}</tr>
      </tbody></table></div>
      <p>A dash means retry reporting was unavailable. Backup totals include browser uploads and Android work observed by the opted-in app. Background jobs can go unreported.</p>
      <p>Counts exclude labeled test events and your identified account. Anonymous visits can still include yours.</p>
    {:else}<p class="you-note" role="status">Traffic reporting isn’t connected. Set the PostHog query key in the hosted Worker to see counts here.</p>{/if}
  </section>
{/if}
{#if tab==='Storage'}
  <section class="you-reveal" aria-labelledby="storage-heading">
    <header><div><h2 id="storage-heading">Storage by account</h2><p>All hosted accounts · includes Trash</p></div><button class="secondary" disabled={storageLoading} onclick={loadStorage}>Refresh</button></header>
    {#if storageLoading}<p role="status">Loading storage…</p>
    {:else if storageError}<p class="you-error" role="alert">{storageError}</p>
    {:else if storage}
      {@const s=storage.summary}
      {@const managedEstimate=estimateB2Storage(s.managedBytes)}
      <div class="activation"><strong>Stored across {number(s.users)} {s.users===1?'account':'accounts'}</strong>
        <div>{bytes(s.managedBytes+s.ownBytes)}</div>
        <small>{number(s.files)} files · <span>Includes {bytes(s.albumContributionBytes)} uploaded to albums by other people.</span></small>
        <dl class="storage-breakdown" aria-label="Storage by location">
          <div><dt>openBacky managed storage</dt><dd>{managedEstimate?bytes(s.managedBytes):'Usage unavailable'}
            {#if managedEstimate}<small>Estimated <strong>{formatB2USD(managedEstimate.monthlyUSDAfterAccountAllowance)} USD/month</strong> at B2 rates</small>{/if}
          </dd></div>
          <div><dt>BYO storage</dt><dd>{bytes(s.ownBytes)}<small>Users pay their storage provider</small></dd></div>
        </dl>
        {#if managedEstimate}
          <details class="storage-pricing"><summary>B2 pricing and the {b2Pricing.freeGB} GB free allowance</summary>
            <p>At {formatB2USD(b2Pricing.usdPerTBMonth)} USD per 1,000 GB, storing these files for 30 days costs {formatB2USD(managedEstimate.monthlyUSD)} USD before the allowance. The estimate assumes the managed B2 account’s {b2Pricing.freeGB} GB free allowance is available for these files.</p>
            <p>Backblaze bills by the hour. Previews, retained file versions and other buckets can add to the bill. Transfers, requests and taxes are separate.</p>
            {#if !Capacitor.isNativePlatform()}<a href={b2Pricing.url} target="_blank" rel="noreferrer">Backblaze B2 pricing</a>{/if}
          </details>
        {/if}
      </div>
      <section aria-labelledby="byo-connectors-heading">
        <h3 id="byo-connectors-heading">BYO storage by connector</h3>
        {#if !storage.byoByProvider}
          <p>Connector breakdown unavailable.</p>
        {:else if storage.byoByProvider.length}
          <ByoStorageChart providers={storage.byoByProvider} totalBytes={s.ownBytes}/>
          {#if storage.byoByProvider.length>1}<p>An account with files on multiple providers counts once under each.</p>{/if}
        {:else}<p>No BYO storage connections yet.</p>{/if}
      </section>
      <h3>Where accounts store their files</h3>
      <ul class="location-tiles">
        <li><strong>{number(s.managedOnly)}</strong>openBacky storage only</li>
        <li><strong>{number(s.ownOnly)}</strong>BYO only</li>
        <li><strong>{number(s.both)}</strong>openBacky and BYO</li>
        <li><strong>{number(s.none)}</strong>No files yet</li>
      </ul>
      <p>Album uploads by others are already included in each account’s storage totals.</p>
      <div class="table-card"><table aria-label="Storage by account"><thead><tr><th scope="col">Account</th><th scope="col">openBacky storage</th><th scope="col">BYO storage</th><th scope="col">Album uploads by others</th><th scope="col">Files</th></tr></thead><tbody>
        {#each storage.users as account (account.id)}
          <tr><th scope="row">{account.displayName||account.email}{#if account.displayName||account.disabled}<small>{account.displayName?account.email:''}{account.displayName&&account.disabled?' · ':''}{account.disabled?'Disabled':''}</small>{/if}</th>
            <td>{account.managedBytes?bytes(account.managedBytes):'—'}</td><td>{account.ownBytes?bytes(account.ownBytes):'—'}</td><td>{bytes(account.albumContributionBytes)}</td><td>{number(account.files)}</td></tr>
        {:else}<tr><th scope="row">No accounts yet.</th><td colspan="4"></td></tr>{/each}
      </tbody></table></div>
      {#if storage.users.length<s.users}<p>Showing the {number(storage.users.length)} accounts using the most storage, of {number(s.users)}.</p>{/if}
    {/if}
  </section>
{/if}
<style>
  nav{display:inline-flex;gap:2px;margin-bottom:20px;padding:4px;border-radius:var(--radius-pill);background:var(--surface);box-shadow:inset 0 0 0 1px var(--line)}
  nav button{display:inline-flex;align-items:center;gap:8px;min-height:44px;padding:8px 18px;background:none;border:0;border-radius:var(--radius-pill);font:inherit;font-weight:600;color:var(--muted)}
  nav button.active{background:var(--tint);color:var(--accent)}nav button:focus-visible{outline:3px solid var(--accent);outline-offset:2px}
  section{max-width:48rem}header{display:flex;align-items:center;justify-content:space-between;gap:1rem;margin-bottom:12px}
  h2{margin:0;font-size:1.125rem;font-weight:650}header p{margin:2px 0 0}p{color:var(--muted);line-height:1.5}
  .activation{margin:0 0 20px;padding:18px 20px;border-radius:var(--radius-card);background:var(--tint)}.activation>div{margin-top:4px;font-size:1.75rem;font-weight:700;color:var(--ink);font-variant-numeric:tabular-nums}.activation small{margin-top:.25rem}
  .storage-breakdown{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,14rem),1fr));gap:14px 24px;margin:16px 0 0;padding-top:14px;border-top:1px solid var(--line)}
  .storage-breakdown dt{color:var(--muted);font-size:.875rem;font-weight:600}.storage-breakdown dd{margin:2px 0 0;font-size:1.25rem;font-weight:700;font-variant-numeric:tabular-nums}
  .storage-breakdown small,.storage-pricing{font-size:.875rem;line-height:1.45}.storage-breakdown small strong{color:var(--ink)}
  .storage-pricing{margin-top:4px}.storage-pricing summary,.storage-pricing a{width:fit-content;padding:12px 0;color:var(--accent);font-weight:600}.storage-pricing summary{cursor:pointer}.storage-pricing a{display:inline-block}
  .storage-pricing p{margin:0 0 6px}.storage-pricing :is(summary,a):focus-visible{outline:2px solid var(--accent);outline-offset:2px}
  small{display:block;color:var(--muted);font-weight:400}.source-columns{display:grid;grid-template-columns:1fr 1fr;gap:12px;margin-bottom:20px;overflow-wrap:anywhere}.source-columns>div{padding:16px 18px;border:1px solid var(--line);border-radius:var(--radius-card);background:var(--surface)}.source-columns p{margin:.4rem 0}h3{margin:24px 4px 10px;font-size:1rem;font-weight:650}
  .table-card{margin:0 0 16px;padding:4px 16px;border:1px solid var(--line);border-radius:var(--radius-card);background:var(--surface);overflow-x:auto}
  table{width:100%;border-collapse:collapse;font-variant-numeric:tabular-nums}
  th,td{text-align:right;padding:.8rem .3rem;border-bottom:1px solid var(--line)}tbody tr:last-child>*{border-bottom:0}
  th:first-child{text-align:left;overflow-wrap:anywhere}thead th{font-size:.8125rem;color:var(--muted);font-weight:600}tbody th{font-weight:600}
  .location-tiles{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:12px;margin:0 0 12px;padding:0;list-style:none}
  .location-tiles li{padding:14px 16px;border:1px solid var(--line);border-radius:var(--radius-card);background:var(--surface);color:var(--muted);font-size:.875rem;line-height:1.35}
  .location-tiles strong{display:block;margin-bottom:2px;font-size:1.5rem;font-weight:700;color:var(--ink);font-variant-numeric:tabular-nums}
  td{white-space:nowrap}
  @media(max-width:720px){.location-tiles{grid-template-columns:repeat(2,minmax(0,1fr))}}
  @media(max-width:520px){.source-columns{grid-template-columns:1fr}nav{display:flex;max-width:100%;overflow-x:auto;scrollbar-width:none}nav button{flex:1 0 auto;justify-content:center;padding:8px 10px;gap:6px}}
  /* Three labelled tabs still fit a 320px phone once the icons step aside. */
  @media(max-width:400px){nav button :global(svg){display:none}nav button{padding:8px;font-size:.9375rem}}
</style>
