<script lang="ts">
  import {bytes,type Connector} from './api';
  import {b2Pricing,estimateB2Storage,formatB2USD} from './storage-cost';

  export let connections:Connector[];
  export let native:boolean;

  const gb=new Intl.NumberFormat(undefined,{maximumFractionDigits:2});
  const checked=new Intl.DateTimeFormat(undefined,{dateStyle:'medium',timeZone:'UTC'}).format(new Date(b2Pricing.checked));
  const usage=(n:number)=>n>0 && n<0.01?'<0.01 GB':gb.format(n)+' GB';
  $: estimates=connections.flatMap(({id,name,provider,spaceUsed=0})=>{
    if(provider!=='b2'||spaceUsed<=0)return [];
    const estimate=estimateB2Storage(spaceUsed);
    return estimate?[{id,name,spaceUsed,estimate}]:[];
  });
  $: singleEstimate=estimates.length===1?estimates[0].estimate:null;
</script>

{#if estimates.length}
<section class="cost you-card" aria-labelledby="b2-cost-title">
  <h2 id="b2-cost-title">Estimated BYO storage cost</h2>
  <p>For files in this space saved to Backblaze B2, before its free allowance.</p>
  <dl>
    {#each estimates as {id,name,spaceUsed,estimate} (id)}
      <div><dt>{name}<small>{bytes(spaceUsed,'iec')} stored</small></dt>
        <dd>{formatB2USD(estimate.monthlyUSD)} / month</dd></div>
    {/each}
  </dl>
  <details>
    <summary>How this is estimated</summary>
    <p>Backblaze bills in decimal GB. At {formatB2USD(b2Pricing.usdPerTBMonth)} per 1,000 GB, each estimate covers 30 days of storage at the usage shown.</p>
    {#if singleEstimate}
      <p>Backblaze measures these files as {usage(singleEstimate.gb)}. If the account’s full {b2Pricing.freeGB} GB allowance is available, these files would cost {formatB2USD(singleEstimate.monthlyUSDAfterAccountAllowance)} for 30 days.</p>
    {/if}
    <p>Backblaze applies one {b2Pricing.freeGB} GB free allowance across all files in the provider account. Prices are in US dollars and exclude transfers, requests and taxes.</p>
    <p>Rate checked <time datetime={b2Pricing.checked}>{checked}</time>.</p>
    {#if !native}<a href={b2Pricing.url} target="_blank" rel="noreferrer">Backblaze B2 pricing</a>{/if}
  </details>
</section>
{/if}

<style>
  .cost{min-width:0;padding:20px;font-variant-numeric:tabular-nums}
  h2{margin:0;color:var(--ink);font-size:1.125rem;font-weight:650}
  p,small{color:var(--muted);font-size:.8125rem;line-height:1.5}
  p{margin:4px 0 0}dl{margin:14px 0}
  dl>div{display:grid;grid-template-columns:minmax(0,1fr) auto;align-items:baseline;gap:12px;padding:10px 0;border-top:1px solid var(--line)}
  dt,dd{margin:0;font-size:.9375rem;color:var(--ink);font-weight:600}
  dt{overflow-wrap:anywhere}dd{text-align:end}
  small{display:block;font-weight:400}
  summary,a{color:var(--accent);font-size:.875rem;font-weight:600}
  summary{cursor:pointer;padding:12px 0}
  a{display:inline-flex;align-items:center;min-height:44px;text-decoration:underline;text-underline-offset:3px}
  summary:focus-visible,a:focus-visible{outline:2px solid var(--accent);outline-offset:2px}
</style>
