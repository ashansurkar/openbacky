<script lang="ts">
  import {onMount,tick} from 'svelte';
  import {Capacitor} from '@capacitor/core';
  import {RefreshCw,Download,Search,HardDrive} from '@lucide/svelte';
  import {api,bytes} from './api';
  import {allowanceLabel} from './hosted-plans';
  import StorageSpaceEditor from './StorageSpaceEditor.svelte';
  import type {GiftSummary,SpaceAccount} from './admin-config';
  import {b2Pricing,estimateB2Storage,formatB2USD} from './storage-cost';
  import ByoStorageChart from './ByoStorageChart.svelte';
  import StorageTrendChart from './StorageTrendChart.svelte';
  import type {StorageReport,StorageUser} from './admin-reports';
  import {accountLabel,accountTotal,filterCounts,planName,relativeDay,storageCsv,visibleAccounts,type AccountFilter,type AccountSort} from './admin-storage-view';
  import './you-sections.css';

  const native=Capacitor.isNativePlatform();
  const number=(n:number)=>n.toLocaleString();
  const count=(n:number,unit:string)=>number(n)+' '+unit+(n===1?'':'s');
  const clock=new Intl.DateTimeFormat(undefined,{hour:'numeric',minute:'2-digit'});
  let storage=$state<StorageReport>(),loading=$state(false),error=$state(''),updated=$state(0);
  let query=$state(''),filter=$state<AccountFilter>('all'),sort=$state<AccountSort>('total');
  // Space: one editor open at a time, keyed by where it opened (an account card or the extra-space list).
  let editing=$state(''),spaceNotice=$state<{key:string;text:string}|null>(null),gifts=$state<GiftSummary[]>(),giftTotal=$state(0);

  async function load(){
    if(loading)return;
    loading=true;error='';
    try{const report:StorageReport=await api('/admin/storage');storage=report;updated=report.generated??Date.now();}
    catch(e){error=(e as Error).message;}
    finally{loading=false;}
  }
  // The extra-space list is an extra; a failure there leaves the report and the editors working.
  async function loadGifts(){try{const result=await api('/admin/storage-gift') as {gifts?:GiftSummary[];total?:number};if(Array.isArray(result?.gifts)){gifts=result.gifts;giftTotal=result.total??result.gifts.length;}}catch{gifts=undefined;}}
  onMount(()=>{void load();void loadGifts();});
  function editSpace(key:string){spaceNotice=null;editing=key;}
  // The editor closes on save, so focus returns to the button that opened it, beside the saved message.
  function spaceSaved(key:string,saved:SpaceAccount){editing='';spaceNotice={key,text:`Saved. ${saved.householdName} now has ${allowanceLabel(saved.limitBytes)} of managed space.`};void (async()=>{await tick();focusSpace(key);await Promise.all([load(),loadGifts()]);await tick();focusSpace(key);})();}
  // A household whose extra space went to 0 leaves the list; its saved message then shows under the heading and takes focus.
  function focusSpace(key:string){const target=document.querySelector<HTMLElement>(`[data-space-key="${CSS.escape(key)}"]`)??document.querySelector<HTMLElement>('[data-space-notice]');if(target&&document.activeElement!==target)target.focus();}
  const listedNotice=$derived(!!spaceNotice&&spaceNotice.key.startsWith('household:')&&!!gifts?.some(gift=>'household:'+gift.householdId===spaceNotice!.key));

  const rows=$derived(storage?visibleAccounts(storage.users,{filter,query,sort}):[]);
  const largest=$derived(Math.max(1,...(storage?.users??[]).map(accountTotal)));
  // Reports from a Worker without the account details leave these fields out; the page then skips them.
  const details=$derived(!!storage?.users.some(u=>u.trashBytes!==undefined));
  const chips=$derived.by(()=>{
    if(!storage)return [];
    // Past the report's account limit the chips count the listed rows, so a chip never promises rows it can't show.
    const s=storage.summary,listed=storage.users.length<s.users?filterCounts(storage.users):null;
    const n=(filter:AccountFilter,total:number)=>listed?listed[filter]:total;
    const list:[AccountFilter,string,number][]=[['all','All',n('all',s.users)],['managed','openBacky only',n('managed',s.managedOnly)],['own','BYO only',n('own',s.ownOnly)],['both','openBacky and BYO',n('both',s.both)],['none','No files yet',n('none',s.none)]];
    if(s.disabled!==undefined)list.push(['disabled','Disabled',n('disabled',s.disabled)]);
    return list;
  });
  const sorts=$derived<[AccountSort,string][]>([['total','Most storage'],['managed','openBacky storage'],['own','BYO storage'],['album','Album uploads by others'],['files','Most files'],
    ...(details?[['trash','Most in Trash'],['lastUpload','Latest upload']] as [AccountSort,string][]:[]),['name','Name']]);

  function parts(u:StorageUser){
    const where=[u.managedBytes?bytes(u.managedBytes)+' openBacky':'',u.ownBytes?bytes(u.ownBytes)+' BYO':''].filter(Boolean).join(' · ');
    return where+(u.albumContributionBytes?', including '+bytes(u.albumContributionBytes)+' uploaded to albums by others':'');
  }
  function clearView(){query='';filter='all';}
  function exportCsv(){
    const url=URL.createObjectURL(new Blob([storageCsv(rows)],{type:'text/csv;charset=utf-8'})),link=document.createElement('a');
    link.href=url;link.download='openbacky-storage-'+new Date().toISOString().slice(0,10)+'.csv';
    document.body.append(link);link.click();link.remove();
    setTimeout(()=>URL.revokeObjectURL(url),10_000);
  }
</script>

<section class="admin-storage you-reveal" aria-labelledby="storage-heading" aria-busy={loading}>
  <header class="head">
    <div><h2 id="storage-heading">Hosted storage</h2>
      <p>{[storage?count(storage.summary.users,'account'):'','includes Trash'].filter(Boolean).join(' · ')}{#if storage&&updated}{' · Updated '}<time datetime={new Date(updated).toISOString()}>{clock.format(updated)}</time>{/if}</p></div>
    <button class="secondary" disabled={loading} onclick={load}><RefreshCw size={16} aria-hidden="true"/>Refresh</button>
  </header>
  {#if error}<p class="you-error" role="alert">{error}</p>{/if}
  {#if !storage}
    {#if loading}<p class="visually-hidden" role="status">Loading storage…</p>
      <div class="skeleton" aria-hidden="true"><i class="tall"></i><i></i><i></i><i></i></div>{/if}
  {:else}
    {@const s=storage.summary}
    {@const total=s.managedBytes+s.ownBytes}
    {@const estimate=estimateB2Storage(s.managedBytes)}
    {@const households=storage.households}
    <div class="summary">
      <p class="total"><strong>{bytes(total)}</strong>{' '}<span>stored in {count(s.files,'file')}</span></p>
      {#if total>0}<div class="split" role="img" aria-label={'openBacky managed storage '+bytes(s.managedBytes)+', BYO storage '+bytes(s.ownBytes)}>
        <i class="managed" style:width={s.managedBytes/total*100+'%'}></i><i class="byo" style:width={s.ownBytes/total*100+'%'}></i></div>{/if}
      <dl class="storage-breakdown" aria-label="Storage by location">
        <div><dt><i class="swatch managed" aria-hidden="true"></i>openBacky managed storage</dt><dd>{estimate?bytes(s.managedBytes):'Usage unavailable'}
          {#if estimate}<small>About <strong>{formatB2USD(estimate.monthlyUSDAfterAccountAllowance)} USD/month</strong> at B2 rates, after the {b2Pricing.freeGB} GB free allowance</small>{/if}
        </dd></div>
        <div><dt><i class="swatch byo" aria-hidden="true"></i>BYO storage</dt><dd>{bytes(s.ownBytes)}<small>Users pay their storage provider</small></dd></div>
        {#if s.trashBytes!==undefined}<div><dt>In Trash</dt><dd>{bytes(s.trashBytes)}<small>Already counted above, until Trash is emptied</small></dd></div>{/if}
        {#if households?.plans.length}
          {@const notes=[households.nearLimit?count(households.nearLimit,'household')+' at 90% of the managed limit or more':'',households.recovering?count(households.recovering,'household')+' in storage recovery':'',households.resolved<households.total?'The '+number(households.resolved)+' households with the largest accounts':''].filter(Boolean)}
          <div class="plans"><dt>Plans</dt><dd>{households.plans.map(p=>planName(p.plan)+' '+number(p.households)).join(' · ')}<small>{notes.length?notes.join(' · '):'Across '+count(households.total,'household')}</small></dd></div>
        {/if}
      </dl>
      {#if s.media}<p class="types">By type: photos {bytes(s.media.photoBytes)} · videos {bytes(s.media.videoBytes)} · other files {bytes(s.media.otherBytes)}</p>{/if}
      {#if estimate}
        <details class="storage-pricing"><summary>B2 pricing and the {b2Pricing.freeGB} GB free allowance</summary>
          <p>At {formatB2USD(b2Pricing.usdPerTBMonth)} USD per 1,000 GB, storing these files for 30 days costs {formatB2USD(estimate.monthlyUSD)} USD before the allowance. The estimate assumes the managed B2 account’s {b2Pricing.freeGB} GB free allowance is available for these files.</p>
          <p>Backblaze bills by the hour. Previews, retained file versions and other buckets can add to the bill. Transfers, requests and taxes are separate.</p>
          {#if !native}<a href={b2Pricing.url} target="_blank" rel="noreferrer">Backblaze B2 pricing</a>{/if}
        </details>
      {/if}
      {#if storage.trend}<StorageTrendChart snapshots={storage.trend}/>{/if}
      {#if s.albumContributionBytes}<p class="foot">Includes {bytes(s.albumContributionBytes)} uploaded to albums by other people.</p>{/if}
    </div>

    <section aria-labelledby="byo-connectors-heading">
      <h3 id="byo-connectors-heading">BYO storage by connector</h3>
      {#if !storage.byoByProvider}<p>Connector breakdown unavailable.</p>
      {:else if storage.byoByProvider.length}
        <ByoStorageChart providers={storage.byoByProvider} totalBytes={s.ownBytes}/>
        {#if storage.byoByProvider.length>1}<p class="note">An account with files on more than one provider counts once under each.</p>{/if}
      {:else}<p>No BYO storage connections yet.</p>{/if}
    </section>

    {#if gifts}
      <section aria-labelledby="extra-space-heading">
        <h3 id="extra-space-heading">Extra space{' '}<span class="count">{number(giftTotal)}</span></h3>
        {#if spaceNotice&&spaceNotice.key.startsWith('household:')&&!listedNotice}<p class="you-note space-saved" role="status" tabindex="-1" data-space-notice>{spaceNotice.text}</p>{/if}
        {#if gifts.length}
          <ul class="account-list" aria-label="Households with extra space">
            {#each gifts as gift (gift.householdId)}
              {@const key='household:'+gift.householdId}
              <li>
                <div class="line"><span class="name">{gift.householdName}</span>{' '}<strong class="amount">+{allowanceLabel(gift.giftBytes)}</strong></div>
                <div class="line meta"><span class="email">{gift.email??'No active account'}</span>{' '}<span>{allowanceLabel(gift.limitBytes)} in total · {relativeDay(gift.updated)}</span></div>
                {#if gift.email}
                  {#if editing===key}<StorageSpaceEditor email={gift.email} name={gift.householdName} onSaved={saved=>spaceSaved(key,saved)} onClose={()=>editing=''}/>
                  {:else}<div class="space-row"><button type="button" class="secondary small" data-space-key={key} aria-label={'Change space for '+gift.householdName} onclick={()=>editSpace(key)}><HardDrive size={16} aria-hidden="true"/>Change space</button></div>{/if}
                {/if}
                {#if spaceNotice?.key===key}<p class="you-note space-saved" role="status">{spaceNotice.text}</p>{/if}
              </li>
            {/each}
          </ul>
          {#if giftTotal>gifts.length}<p class="note">Showing the {number(gifts.length)} largest of {number(giftTotal)}.</p>{/if}
        {:else}<p class="note">No household has extra space yet. Use Change space on an account below.</p>{/if}
      </section>
    {/if}

    <section aria-labelledby="accounts-heading">
      <div class="section-head">
        <h3 id="accounts-heading">Accounts{' '}<span>{rows.length===storage.users.length?number(rows.length):number(rows.length)+' of '+number(storage.users.length)}</span></h3>
        {#if !native&&rows.length}<button class="secondary" onclick={exportCsv}><Download size={16} aria-hidden="true"/>Export CSV</button>{/if}
      </div>
      {#if storage.users.length}
        <div class="toolbar">
          <label class="search"><Search size={18} aria-hidden="true"/><input type="search" bind:value={query} placeholder="Search name or email" aria-label="Search accounts" autocomplete="off" maxlength="200" enterkeyhint="search"/></label>
          <label class="sort"><span>Sort</span><select bind:value={sort} aria-label="Sort accounts">{#each sorts as [id,label] (id)}<option value={id}>{label}</option>{/each}</select></label>
        </div>
        <div class="chips" role="group" aria-label="Filter accounts">
          {#each chips as [id,label,n] (id)}<button type="button" class:chosen={filter===id} aria-pressed={filter===id} onclick={()=>filter=id}>{label}{' '}<span>{number(n)}</span></button>{/each}
        </div>
      {/if}
      {#if rows.length}
        <ul class="account-list" aria-label="Storage by account">
          {#each rows as u (u.id)}
            {@const amount=accountTotal(u)}
            <li>
              <div class="line"><span class="name">{accountLabel(u)}{#if u.disabled}<span class="you-chip warn">Disabled</span>{/if}</span>{' '}<strong class="amount">{amount?bytes(amount):'—'}</strong></div>
              <div class="line meta"><span class="email">{u.displayName?u.email:''}</span>{' '}<span>{u.files?count(u.files,'file'):'No files yet'}</span></div>
              {#if amount}
                <div class="bar" aria-hidden="true"><i class="managed" style:width={u.managedBytes/largest*100+'%'}></i><i class="byo" style:width={u.ownBytes/largest*100+'%'}></i></div>
                <p class="parts">{parts(u)}</p>
              {/if}
              {#if details&&(u.household||u.files)}
                <p class="extra">
                  {#if u.household}<span class="you-chip quiet">{planName(u.household.plan)}</span>{/if}
                  {#if u.trashBytes}<span>{bytes(u.trashBytes)} in Trash</span>{/if}
                  {#if u.files&&u.lastUpload}<span>Last upload {relativeDay(u.lastUpload)}</span>{/if}
                  {#if u.household}
                    {@const h=u.household}
                    {@const share=h.limitBytes?h.managedBytes/h.limitBytes:0}
                    <span class="quota" class:warn={share>=.9&&share<=1&&!h.recovering} class:over={share>1||h.recovering}>Household {bytes(h.managedBytes)} of {bytes(h.limitBytes)} managed{h.giftBytes?' · '+allowanceLabel(h.giftBytes)+' extra':''}{h.recovering?' · in recovery':share>1?' · over limit':''}<i aria-hidden="true"><b style:width={Math.min(1,share)*100+'%'}></b></i></span>
                  {/if}
                </p>
              {/if}
              {#if !u.disabled}
                {@const key='account:'+u.id}
                {#if editing===key}<StorageSpaceEditor email={u.email} name={accountLabel(u)} onSaved={saved=>spaceSaved(key,saved)} onClose={()=>editing=''}/>
                {:else}<div class="space-row"><button type="button" class="secondary small" data-space-key={key} aria-label={'Change space for '+accountLabel(u)} onclick={()=>editSpace(key)}><HardDrive size={16} aria-hidden="true"/>Change space</button></div>{/if}
                {#if spaceNotice?.key===key}<p class="you-note space-saved" role="status">{spaceNotice.text}</p>{/if}
              {/if}
            </li>
          {/each}
        </ul>
      {:else}
        <div class="no-match"><p>{storage.users.length?'No accounts match.':'No accounts yet.'}</p>{#if storage.users.length}<button class="secondary" onclick={clearView}>Clear search and filters</button>{/if}</div>
      {/if}
      {#if storage.users.length<s.users}<p class="note">Showing the {number(storage.users.length)} accounts using the most storage, of {number(s.users)}. Search, filter counts and sorting cover these accounts only.</p>{/if}
    </section>
  {/if}
</section>

<style>
  .admin-storage{max-width:56rem}
  .head{display:flex;align-items:flex-start;justify-content:space-between;gap:1rem;margin-bottom:12px}
  h2{margin:0;font-size:1.125rem;font-weight:650}.head p{margin:2px 0 0;font-size:var(--type-small)}
  p{color:var(--muted);line-height:1.5}
  h3{margin:24px 4px 10px;font-size:1rem;font-weight:650}
  .summary{padding:18px 20px;border-radius:var(--radius-card);background:var(--tint)}
  .total{display:flex;flex-wrap:wrap;align-items:baseline;gap:2px 10px;margin:0}
  .total strong{font-size:1.75rem;font-weight:700;color:var(--ink);font-variant-numeric:tabular-nums}.total span{font-size:var(--type-small)}
  .split{display:flex;gap:2px;height:10px;margin:12px 0 0;overflow:hidden;border-radius:var(--radius-pill);background:var(--surface)}
  .split i,.bar i{display:block;height:100%;flex:none}
  .managed{background:var(--accent)}.byo{background:color-mix(in srgb,var(--accent) 38%,var(--surface))}
  .swatch{display:inline-block;width:10px;height:10px;margin-right:7px;border-radius:3px;vertical-align:-1px}
  .storage-breakdown{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,14rem),1fr));gap:14px 24px;margin:14px 0 0;padding-top:14px;border-top:1px solid var(--line)}
  .storage-breakdown dt{color:var(--muted);font-size:var(--type-small);font-weight:600}
  .storage-breakdown dd{margin:2px 0 0;color:var(--ink);font-size:var(--type-heading);font-weight:700;font-variant-numeric:tabular-nums}
  .storage-breakdown .plans dd{font-size:1rem;font-weight:650;line-height:1.5}
  .storage-breakdown small,.storage-pricing{font-size:var(--type-small);line-height:1.45}
  small{display:block;color:var(--muted);font-weight:400}.storage-breakdown small strong{color:var(--ink)}
  .types{margin:12px 0 0;font-size:var(--type-small);font-variant-numeric:tabular-nums}
  .storage-pricing{margin-top:4px}.storage-pricing summary,.storage-pricing a{width:fit-content;padding:12px 0;color:var(--accent);font-weight:600}.storage-pricing summary{cursor:pointer}.storage-pricing a{display:inline-block}
  .storage-pricing p{margin:0 0 6px}.storage-pricing :is(summary,a):focus-visible{outline:2px solid var(--accent);outline-offset:2px}
  .foot{margin:12px 0 0;padding-top:12px;border-top:1px solid var(--line);font-size:var(--type-small)}
  .note{margin:8px 4px 0;font-size:var(--type-small)}
  .section-head{display:flex;align-items:center;justify-content:space-between;gap:12px;margin:24px 0 10px}
  .section-head h3{margin:0 4px}.section-head h3 span{margin-left:4px;color:var(--muted);font-weight:500;font-variant-numeric:tabular-nums}
  .toolbar{display:flex;flex-wrap:wrap;gap:8px;margin-bottom:10px}
  .search,.sort{display:flex;align-items:center;gap:8px;min-height:var(--hit);margin:0;padding:0 14px;border-radius:var(--radius-pill);background:var(--surface);box-shadow:0 0 0 1px var(--line);color:var(--muted);font-weight:500}
  .search{flex:1 1 16rem}.search:focus-within,.sort:focus-within{box-shadow:0 0 0 2px var(--accent)}
  .search input{flex:1;min-width:0;min-height:42px;margin:0;padding:0;border:0!important;background:transparent!important;box-shadow:none!important;outline:0;color:var(--ink);font-size:.9375rem}
  .sort{padding-right:6px}.sort select{display:inline-block;width:auto;min-height:42px;margin:0;padding:0 4px;border:0!important;background:transparent!important;box-shadow:none;color:var(--ink);font-size:.9375rem;font-weight:600;outline:0}
  .chips{display:flex;flex-wrap:wrap;gap:6px;margin-bottom:12px}
  .chips button{gap:6px;min-height:var(--hit);padding:8px 14px;border:1px solid var(--line);border-radius:var(--radius-pill);background:var(--surface);color:var(--muted);font-size:var(--type-small);font-weight:550;white-space:nowrap}
  .chips button:hover{background:var(--surface-raised)}
  .chips button.chosen{border-color:var(--accent);background:var(--selection);color:var(--accent)}
  .chips span{font-weight:650;font-variant-numeric:tabular-nums}
  .account-list{margin:0;padding:4px 18px;list-style:none;border:1px solid var(--line);border-radius:var(--radius-card);background:var(--surface)}
  .account-list li{min-width:0;padding:13px 0}.account-list li+li{border-top:1px solid var(--line)}
  .line{display:flex;align-items:baseline;justify-content:space-between;gap:4px 12px;min-width:0}
  .name{min-width:0;color:var(--ink);font-weight:600;overflow-wrap:anywhere}.name :global(.you-chip){margin-left:8px;vertical-align:1px}
  .amount{flex:none;color:var(--ink);font-weight:700;font-variant-numeric:tabular-nums}
  .meta{margin-top:1px;color:var(--muted);font-size:var(--type-small)}
  .email{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.meta>span:last-child{flex:none;font-variant-numeric:tabular-nums}
  .bar{display:flex;gap:1px;height:6px;margin:8px 0 6px;overflow:hidden;border-radius:var(--radius-pill);background:var(--line)}
  .parts,.extra{margin:0;font-size:var(--type-small);font-variant-numeric:tabular-nums}
  .extra{display:flex;flex-wrap:wrap;align-items:center;gap:4px 12px;margin-top:6px}
  .quota{display:inline-flex;align-items:center;gap:8px}
  .quota i{display:inline-block;width:48px;height:5px;overflow:hidden;border-radius:var(--radius-pill);background:var(--line)}.quota b{display:block;height:100%;background:var(--accent)}
  .quota.warn{color:var(--gold)}.quota.warn b{background:var(--gold)}
  .quota.over{color:var(--danger);font-weight:600}.quota.over b{background:var(--danger)}
  .space-row{display:flex;justify-content:flex-end;margin-top:8px}.space-row button{display:inline-flex;align-items:center;gap:6px;min-height:var(--hit)}
  .space-saved{margin:8px 0 0;font-size:var(--type-small)}
  h3 .count{margin-left:4px;color:var(--muted);font-weight:500;font-variant-numeric:tabular-nums}
  .no-match{padding:28px 18px;border:1px solid var(--line);border-radius:var(--radius-card);background:var(--surface);text-align:center}.no-match p{margin:0 0 12px}
  .skeleton{display:grid;gap:12px}.skeleton i{display:block;height:64px;border-radius:var(--radius-card);background:var(--line)}.skeleton .tall{height:180px}
  @media(prefers-reduced-motion:no-preference){.skeleton i{animation:pulse 1.4s ease-in-out infinite alternate}}
  @keyframes pulse{from{opacity:.55}to{opacity:1}}
  @media(max-width:520px){
    .summary{padding:16px}.account-list{padding:2px 16px}
    .chips{flex-wrap:nowrap;overflow-x:auto;scrollbar-width:none}
    .sort{flex:0 1 auto}
  }
  @media(forced-colors:active){
    .split,.bar,.quota i{forced-color-adjust:none;outline:1px solid CanvasText;background:Canvas}
    .managed,.swatch.managed,.quota b{background:CanvasText}.byo,.swatch.byo{background:GrayText}
    .chips button.chosen{outline:2px solid Highlight}
  }
</style>
