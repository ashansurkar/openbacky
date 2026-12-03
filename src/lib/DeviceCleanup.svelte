<script lang="ts">
  import {onMount,onDestroy,tick} from 'svelte';
  import {Recycle,RefreshCw,ShieldCheck,ChevronLeft} from '@lucide/svelte';
  import {get} from 'svelte/store';
  import {bytes} from './api';
  import {NativeSync} from './native-sync';
  import DeviceMediaThumbnail from './DeviceMediaThumbnail.svelte';
  import {createDeviceThumbnailLoader} from './device-thumbnails';
  const thumbnails=createDeviceThumbnailLoader(input=>NativeSync.deviceThumbnail(input));
  import {cleanupState,cleanupCutoff,saveCleanup,scanCleanup,runCleanup} from './device-cleanup';
  import type {VerifiedDeviceMedia} from './device-library';
  export let onBack:()=>void;
  export let onBackups:()=>void;
  let years=2,months=0,reminders=true,edited=false,saving=false,busy=false,review=false,error='',notice='',selected=new Set<string>(),moved=0,skipped=0;
  let outcome:HTMLDivElement|undefined,failure:HTMLParagraphElement|undefined,reviewHeading:HTMLHeadingElement|undefined;
  const work=new AbortController();onDestroy(()=>{work.abort();thumbnails.dispose();});
  onMount(()=>{if(get(cleanupState).hintOnly)void scanCleanup();});
  $: if(!edited){years=Math.floor($cleanupState.settings.retentionMonths/12);months=$cleanupState.settings.retentionMonths%12;reminders=$cleanupState.settings.reminders;}
  $: duration=years*12+months;
  $: valid=Number.isInteger(years)&&Number.isInteger(months)&&years>=0&&months>=0&&months<12&&duration>0&&duration<=1200;
  $: cutoff=valid?new Date(cleanupCutoff(duration)).toLocaleDateString(undefined,{day:'numeric',month:'long',year:'numeric'}):'';
  $: chosen=$cleanupState.items.filter(i=>selected.has(i.id));
  $: chosenSize=chosen.reduce((sum,i)=>sum+i.size,0);
  $: eligibleSize=$cleanupState.items.reduce((sum,i)=>sum+i.size,0);
  $: groups=group($cleanupState.items);
  function group(items:VerifiedDeviceMedia[]){const groups=new Map<string,{name:string;items:VerifiedDeviceMedia[]}>();for(const item of [...items].sort((a,b)=>(b.takenAt||0)-(a.takenAt||0))){const date=new Date(item.takenAt!);const key=date.getFullYear()+'-'+date.getMonth();if(!groups.has(key))groups.set(key,{name:date.toLocaleDateString(undefined,{month:'long',year:'numeric'}),items:[]});groups.get(key)!.items.push(item);}return [...groups.values()];}
  function toggle(items:VerifiedDeviceMedia[]){const next=new Set(selected),all=items.every(i=>next.has(i.id));for(const item of items)if(all)next.delete(item.id);else next.add(item.id);selected=next;}
  async function begin(){selected=new Set(get(cleanupState).items.map(i=>i.id));review=true;notice='';await tick();reviewHeading?.focus({preventScroll:true});reviewHeading?.scrollIntoView({block:'start'});}
  async function save(){if(!valid)return;saving=true;error='';review=false;try{await saveCleanup({retentionMonths:duration,reminders});edited=false;}catch(e){error=(e as Error).message;}finally{saving=false;}}
  async function clean(){busy=true;error='';notice='';moved=0;skipped=0;
    try{const result=await runCleanup(chosen,(a,b)=>{moved=a;skipped=b;},work.signal);notice=result.cancelled?`${result.moved} files moved. Remaining files stayed on your phone.`:`${result.moved} files moved to this phone’s recycle bin. ${result.skipped?result.skipped+' files changed or could not be verified and stayed on your phone.':''}`;}
    catch(e){error=(e as Error).message;if(moved||skipped)notice=`${moved} files moved; ${skipped} skipped. Remaining files stayed on your phone.`;}
    finally{busy=false;if(!work.signal.aborted){review=false;selected=new Set();window.dispatchEvent(new Event('openbacky:cleanup-changed'));await tick();if(!work.signal.aborted){const target=error?failure:outcome;target?.focus({preventScroll:true});target?.scrollIntoView({block:'center'});}}}
  }
</script>
<section class="device-cleanup" aria-label="Phone cleanup">
  <div class="cleanup-intro"><p>Review older photos and videos with confirmed backups. Your openBacky copies stay available.</p></div>
  {#if !$cleanupState.supported&&!$cleanupState.loading&&!$cleanupState.error}
    <div class="empty"><h2>Cleanup needs the latest Android app</h2><p>Review and move local photos and videos to the phone’s recycle bin on Android 11 or later.</p></div>
  {:else}
    <form class="cleanup-rule" onsubmit={e=>{e.preventDefault();void save();}}>
      <div><h2>Keep on this phone for at least</h2><div class="age-fields"><label>Years<input name="years" autocomplete="off" inputmode="numeric" type="number" min="0" max="100" step="1" bind:value={years} oninput={()=>edited=true} disabled={busy||saving}/></label><label>Months<input name="months" autocomplete="off" inputmode="numeric" type="number" min="0" max="11" step="1" bind:value={months} oninput={()=>edited=true} disabled={busy||saving}/></label></div>
      {#if valid}<p class="field-help">Taken and last modified before {cutoff}.</p>{:else}<p class="error" role="alert">Choose an age between 1 month and 100 years. Months must be between 0 and 11.</p>{/if}</div>
      <div class="rule-actions"><details class="cleanup-reminders"><summary>Cleanup reminders · {reminders?'On':'Off'}</summary><div class="reminder-settings"><label class="reminder-option"><input type="checkbox" bind:checked={reminders} onchange={()=>edited=true} disabled={busy||saving}/>Suggest cleanup in phone notifications</label><button class="secondary" type="button" disabled={busy||saving} onclick={()=>void NativeSync.snoozeDeviceCleanup().then(()=>notice='Cleanup reminders paused for 7 days.').catch(e=>error=e.message)}>Remind me next week</button></div></details>{#if edited}<button class="primary" type="submit" disabled={!valid||saving||busy}>{saving?'Saving…':'Save rule'}</button>{/if}</div>
    </form>
    {#if error||$cleanupState.error}<p class="error" role="alert" tabindex="-1" bind:this={failure}>{error||$cleanupState.error}</p>{/if}
    {#if notice}<div class="cleanup-result" role="status" tabindex="-1" bind:this={outcome}><p>{notice}</p><button class="text-button" onclick={onBackups}>View backed-up files</button></div>{/if}
    {#if $cleanupState.limited}<p class="field-help">Only photos and videos this app can access are included. Manage photo access in Device backup to include more.</p>{/if}
    {#if $cleanupState.loading}<p role="status">Checking dates and backups… {$cleanupState.checked} files scanned.</p>
    {:else if !$cleanupState.error}
      <div class="cleanup-summary"><div><h2>{bytes(eligibleSize)} eligible for cleanup</h2><p>{$cleanupState.items.length} photos and videos · <ShieldCheck size={16}/> Backups checked</p></div>{#if !review&&$cleanupState.items.length}<button class="primary" disabled={edited||busy||saving} onclick={begin}>Review files</button>{/if}</div>
      <p class="field-help">Files move to this phone’s recycle bin. Storage is recovered when the phone removes them from the bin.</p>
      {#if !$cleanupState.items.length}<div class="empty"><h3>No files ready for cleanup</h3><p>Files must meet your age rule and have an accessible backup. Nothing will be removed.</p></div>{/if}
      <details class="kept-files"><summary>Files we’re keeping</summary><ul><li>{$cleanupState.excluded.recent} within your age rule or recently modified</li><li>{$cleanupState.excluded.backup} without a confirmed, accessible backup</li><li>{$cleanupState.excluded.date} with an uncertain date</li></ul></details>
      {#if review}
        <div class="review-heading"><h2 tabindex="-1" bind:this={reviewHeading}>Review files</h2><button class="secondary" disabled={busy} onclick={()=>toggle($cleanupState.items)}>{selected.size===$cleanupState.items.length?'Deselect all':'Select all'}</button></div>
        {#each groups as group}
          <section class="cleanup-month" aria-label={group.name}><label class="month-select"><input type="checkbox" checked={group.items.every(i=>selected.has(i.id))} indeterminate={group.items.some(i=>selected.has(i.id))&&!group.items.every(i=>selected.has(i.id))} disabled={busy} onchange={()=>toggle(group.items)}/><h3>{group.name}</h3><span>{group.items.length} files</span></label>
          <div class="cleanup-grid">{#each group.items as item (item.id)}<article class:selected={selected.has(item.id)}><div class="cleanup-image"><button class="media-preview" aria-label={'Preview '+item.name} disabled={busy} onclick={()=>void NativeSync.openDeviceMedia({items:[{id:item.id,revision:item.revision}]}).catch(e=>error=e.message)}><DeviceMediaThumbnail {item} loadThumbnail={thumbnails.load}/></button><label class="media-select-target"><input class="media-check" type="checkbox" aria-label={'Select '+item.name} checked={selected.has(item.id)} disabled={busy} onchange={()=>toggle([item])}/></label></div><div class="cleanup-caption"><strong title={item.name}>{item.name}</strong><span>{bytes(item.size)} · Backed up</span></div></article>{/each}</div></section>
        {/each}
        <div class="cleanup-action"><div><strong>{chosen.length} selected · {bytes(chosenSize)}</strong><span>Your openBacky backups stay available.</span>{#if chosen.length>100}<span>Android confirms up to 100 files at a time. You can cancel remaining batches.</span>{/if}{#if busy}<span role="status">Checking backups and waiting for Android… {moved} moved, {skipped} skipped.</span>{/if}</div><button class="primary" disabled={busy||!chosen.length||edited||$cleanupState.loading} onclick={clean}><Recycle size={18}/>{busy?'Cleaning up…':'Move to recycle bin'}</button></div>
      {/if}
    {/if}
  {/if}
  {#if $cleanupState.supported||$cleanupState.error}<button class="secondary" disabled={busy||saving||$cleanupState.loading} onclick={()=>{review=false;void scanCleanup();}}><RefreshCw size={16}/>Scan again</button>{/if}
  <button class="text-button" disabled={busy} onclick={onBack}><ChevronLeft size={17}/>Device backup</button>
</section>
<style>
  .device-cleanup{padding-bottom:100px;display:grid;gap:24px;max-width:1000px;min-width:0}.cleanup-intro,.cleanup-summary,.review-heading{display:flex;align-items:center;justify-content:space-between;gap:16px;flex-wrap:wrap}.cleanup-intro p{max-width:65ch;color:var(--muted);line-height:1.5;margin:0}.cleanup-rule{display:flex;justify-content:space-between;gap:24px;flex-wrap:wrap;padding:24px 0;border-block:1px solid var(--line)}h2{scroll-margin-top:100px;text-wrap:balance;font-size:1.25rem;margin:0 0 12px}h3{font-size:1rem;margin:0}.age-fields{display:flex;gap:12px}.age-fields label{display:grid;gap:6px;width:100px}.age-fields input{min-height:46px;width:100%}.rule-actions{display:grid;align-content:center;gap:16px}.reminder-settings{display:grid;gap:12px;padding:8px 0 12px}.reminder-settings button{width:fit-content}.cleanup-reminders summary{color:var(--muted)}.reminder-option,.month-select{display:flex;gap:12px;align-items:center;min-height:44px}.reminder-option input,.month-select input,.media-check{width:24px;height:24px;min-height:24px;accent-color:var(--accent);flex-shrink:0}.cleanup-summary p{display:flex;align-items:center;gap:6px;flex-wrap:wrap;margin:0;color:var(--muted)}.cleanup-summary h2{margin-bottom:6px}.kept-files{padding-block:12px;border-block:1px solid var(--line);color:var(--muted)}summary{cursor:pointer;min-height:44px;display:list-item;align-content:center}.kept-files li{margin-block:8px}.cleanup-month{display:grid;gap:12px}.month-select span{color:var(--muted);font-size:.875rem}.cleanup-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:16px}.cleanup-grid article{content-visibility:auto;contain-intrinsic-size:auto 180px;min-width:0;background:var(--surface);border-radius:8px;overflow:hidden}.cleanup-grid article.selected{outline:2px solid var(--accent);outline-offset:2px}.cleanup-image{position:relative;aspect-ratio:4/3}.media-preview{display:block;width:100%;height:100%;padding:0;border:0;background:var(--surface-sunken)}.media-select-target{position:absolute;top:0;left:0;display:flex;align-items:center;justify-content:center;width:48px;height:48px;cursor:pointer}.media-check{margin:0;cursor:pointer}.media-preview:focus-visible{outline:2px solid var(--accent);outline-offset:-4px}.cleanup-result,.error{scroll-margin-top:100px}.cleanup-caption{display:grid;gap:4px;padding:10px}.cleanup-caption strong{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:.875rem}.cleanup-caption span{font-size:.8125rem;color:var(--muted)}.cleanup-action{position:sticky;bottom:0;z-index:5;background:var(--surface);border-top:1px solid var(--line);padding:16px;display:flex;align-items:center;justify-content:space-between;gap:16px;flex-wrap:wrap}.cleanup-action>div{display:grid;gap:4px}.cleanup-action span{font-size:.875rem;color:var(--muted)}.cleanup-result{padding:16px;background:var(--selection);border-radius:8px}.cleanup-result p{margin:0 0 8px}.text-button{display:inline-flex;align-items:center;gap:4px;width:fit-content;border:0;background:none;color:var(--accent);padding:8px 0;min-height:44px;font:inherit;cursor:pointer}.field-help{margin:8px 0 0;line-height:1.5}button:focus-visible,input:focus-visible,summary:focus-visible{outline:2px solid var(--accent);outline-offset:3px}
  @media(max-width:700px){.cleanup-rule{padding-block:16px;gap:16px}.rule-actions{width:100%}.cleanup-grid{grid-template-columns:repeat(2,minmax(0,1fr));gap:12px}.cleanup-action{bottom:calc(72px + env(safe-area-inset-bottom,0px));margin-inline:-8px;padding:12px}.cleanup-action button{width:100%}.cleanup-summary>button{width:100%}.reminder-option{font-size:.9375rem}.media-check{width:28px;height:28px}.age-fields input{font-size:max(16px,1rem)}}
  /* Harbour cards: the rule, the summary and the kept files each sit on their own rounded surface. */
  .device-cleanup{max-width:920px;gap:16px}.cleanup-intro p{font-size:1rem}
  .cleanup-rule,.cleanup-summary{padding:20px;border:0;border-radius:var(--radius-card);background:var(--surface);box-shadow:0 0 0 1px var(--line)}
  .cleanup-summary h2{font-size:1.75rem;font-weight:700;letter-spacing:-.02em}.cleanup-summary p :global(svg){color:var(--accent)}
  .kept-files{padding:4px 20px;border:0;border-radius:var(--radius-card);background:var(--surface);box-shadow:0 0 0 1px var(--line)}
  .cleanup-grid article{border-radius:var(--radius-tile)}.cleanup-image{border-radius:var(--radius-tile);overflow:hidden}
  .cleanup-grid article.selected{outline:3px solid var(--accent);outline-offset:-3px}
  .cleanup-action{border-radius:var(--radius-card);border-top:0;box-shadow:0 0 0 1px var(--line),0 8px 24px color-mix(in srgb,var(--shade) 12%,transparent)}
  .cleanup-result{border-radius:var(--radius-field);background:var(--tint)}
  .age-fields input{border-radius:var(--radius-field)}
  .media-select-target .media-check{border-radius:50%}
  @media(max-width:700px){.cleanup-rule,.cleanup-summary{padding:16px}.kept-files{padding-inline:16px}.cleanup-summary h2{font-size:1.5rem}}
</style>
