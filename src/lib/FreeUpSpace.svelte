<script lang="ts">
 import {onMount,onDestroy,tick} from 'svelte';
 import {Copy,RefreshCw,Smartphone,FolderOpen,ArrowRight,File,Trash2,ShieldCheck} from '@lucide/svelte';
 import {bytes,type Entry} from './api';
 import {ownApi} from './device-library';
 import {scanDuplicates,duplicatePath,fingerprintKey,type DuplicateGroup,type DuplicateScan,type ScanProgress} from './storage-duplicates';
 import AppDialog from './AppDialog.svelte';
 import DeleteImpact from './DeleteImpact.svelte';
 import CountRoll from './CountRoll.svelte';
 import './you-sections.css';
 export let userId:string;
 export let managedName='Local disk';
 export let native=false;
 export let onPhone:()=>void;
 export let onLibrary:(entry:Entry)=>void;
 export let onTrash:()=>void;
 let locations:{id:string;name:string}[]=[],folders:{id:string;parent:string|null;name:string}[]=[],location='all',loading=false,error='',metadataError='',result:DuplicateScan|null=null,progress:ScanProgress|null=null,controller:AbortController|null=null,dismissed=new Set<string>(),visible=10;
 let metadataController=new AbortController(),summary:HTMLDivElement|undefined,announcement='';
 $: groups=result?.groups.filter(group=>!dismissed.has(group.key))||[];
 $: potential=groups.reduce((sum,group)=>sum+group.potentialBytes,0);
 const locationName=(id:string|null)=>id?locations.find(item=>item.id===id)?.name||'Connected storage':managedName;
 type TrashPlan={key:string;keeper:Entry;copies:Entry[]};
 let plans:TrashPlan[]=[],impactReady=false,trashing=false,trashNotice='';
 $: targetIds=plans.flatMap(plan=>plan.copies.map(entry=>entry.id));
 function reviewTrash(selected:DuplicateGroup[],single?:Entry){
  plans=selected.map(group=>({
   key:group.key,
   keeper:group.entries.find(entry=>entry.id!==single?.id)!,
   copies:single?[single]:group.entries.slice(1)
  }));
  impactReady=false;
 }
 async function verifyCopy(entry:Entry,key:string){
  const value=await ownApi('/entries/'+entry.id+'/fingerprint','GET',undefined,metadataController.signal);
  if(fingerprintKey(value,entry.size)!==key)throw Error('A file has changed.');
 }
 async function moveToTrash(){
  if(!impactReady||trashing||!result)return;
  trashing=true;error='';const moved=new Set<string>();
  try{
   for(const plan of plans){
    await verifyCopy(plan.keeper,plan.key);
    for(const copy of plan.copies){
     await verifyCopy(copy,plan.key);
     await ownApi('/entries/'+copy.id,'DELETE',{},metadataController.signal);
     moved.add(copy.id);
    }
   }
  }catch{
   error='Cleanup stopped. Scan again to check the remaining copies.';
  }finally{
   const remaining=result.groups.flatMap(group=>{
    const entries=group.entries.filter(entry=>!moved.has(entry.id));
    return entries.length>1?[{...group,entries,potentialBytes:entries[0].size*(entries.length-1)}]:[];
   });
   result={...result,groups:remaining};
   trashNotice=`${moved.size} ${moved.size===1?'file':'files'} moved to library Trash.`;
   announcement=trashNotice;plans=[];trashing=false;await tick();summary?.focus();
  }
 }
 async function pages(path:string,key:string){const all:any[]=[],seen=new Set<string>();let cursor='';do{const page=await ownApi(path+(cursor?'&cursor='+encodeURIComponent(cursor):''),'GET',undefined,metadataController.signal);all.push(...page[key]);cursor=page.nextCursor||'';if(cursor&&seen.has(cursor))throw Error('The listing changed.');seen.add(cursor);}while(cursor);return all;}
 async function metadata(){metadataError='';try{[locations,folders]=await Promise.all([pages('/connectors?limit=200','connectors'),pages('/folders?connector=all&limit=200','folders')]);}catch{if(!metadataController.signal.aborted)metadataError='Storage locations or folder paths could not be loaded.';}}
 async function scan(){trashNotice='';controller?.abort();const request=new AbortController();controller=request;loading=true;error='';announcement='';result=null;dismissed=new Set();visible=10;try{const next=await scanDuplicates(userId,location,request.signal,value=>{if(controller===request)progress=value;});if(controller===request){result=next;announcement=`Scan complete. ${next.groups.length} duplicate groups found. ${next.unavailable} files could not be compared.`;await tick();if(controller===request&&!request.signal.aborted)summary?.focus();}}catch(reason){if(!request.signal.aborted)error=(reason as Error).message;}finally{if(controller===request){loading=false;progress=null;}}}
 function cancel(){controller?.abort();controller=null;loading=false;progress=null;result=null;error='Scan cancelled. Scan again when you’re ready.';}
 function changeLocation(){cancel();error='';const url=new URL(window.location.href);if(location==='all')url.searchParams.delete('location');else url.searchParams.set('location',location);history.replaceState(history.state,'',url.pathname+url.search);}
 async function keep(key:string){dismissed=new Set([...dismissed,key]);announcement=`Group kept. ${result?.groups.filter(group=>!dismissed.has(group.key)).length||0} groups remain in this review.`;await tick();summary?.focus();}
 onMount(()=>{const scope=new URLSearchParams(window.location.search).get('location');if(scope==='managed'||scope==='all'||/^[a-f0-9-]{36}$/.test(scope||''))location=scope!;void metadata();});
 onDestroy(()=>{controller?.abort();metadataController.abort();});
</script>

<div class="free-space you-reveal">
 <p class="free-intro">Review exact copies before moving files to library Trash.{#if native} Library and phone storage are counted separately.{/if}</p>
 {#snippet phone()}
  <section class="phone-space" aria-labelledby="phone-space-heading"><div class="free-card-title"><span class="free-chip you-icon" aria-hidden="true"><Smartphone size={20}/></span><h2 id="phone-space-heading">On this phone</h2></div><div><p>Review older photos and videos with a confirmed, accessible library backup.</p><p class="field-help">Android asks before moving selected files to its recycle bin. Phone and library storage are counted separately.</p></div><button class="secondary" onclick={onPhone}><ShieldCheck size={18} aria-hidden="true"/>Review phone cleanup</button></section>
 {/snippet}
 <div class="free-columns" class:native>
 {#if native}{@render phone()}{/if}
 <section aria-labelledby="duplicate-heading" class="duplicate-section">
  <div class="free-card-title"><span class="free-chip you-icon" aria-hidden="true"><Copy size={20}/></span><div><h2 id="duplicate-heading">Exact duplicates</h2><small>In your library</small></div></div><p class="free-lede">Files with identical contents, even when their names or folders differ.</p>
  <div class="duplicate-controls"><label for="duplicate-location">Storage location<select id="duplicate-location" name="storage-location" bind:value={location} onchange={changeLocation} disabled={loading}><option value="all">All my storage</option><option value="managed">{managedName}</option>{#each locations as item}<option value={item.id}>{item.name}</option>{/each}</select></label><button class="primary" onclick={scan} disabled={loading}><RefreshCw size={18} aria-hidden="true"/>{result?'Scan again':'Find duplicates'}</button>{#if loading}<button class="secondary" onclick={cancel}>Cancel scan</button>{/if}</div>
  <p class="field-help">Older files may take longer and use storage-provider data transfer.</p>
  {#if metadataError}<div class="error you-error" role="alert">{metadataError}<button class="secondary" onclick={metadata}>Retry locations</button></div>{/if}
  {#if error}<p class="error you-error" role="alert">{error}</p>{/if}
  <div aria-live="polite" aria-atomic="true" role="status">{#if loading}<p>{progress?.phase==='comparing'?`Comparing ${progress.compared} of ${progress.candidates} same-size files…`:`Reading your library… ${progress?.files||0} files found.`}</p>{:else}<span class="visually-hidden">{announcement}</span>{/if}</div>
  {#if result}
   <div class="duplicate-summary" bind:this={summary} tabindex="-1" aria-label="Duplicate review results"><h3>{#if groups.length}<CountRoll value={groups.length}/>{` duplicate ${groups.length===1?'group':'groups'} to review`}{:else}{dismissed.size||trashNotice?'All matching groups reviewed':result.unavailable?'No duplicates confirmed in checked files':'No exact duplicates found'}{/if}</h3><p>{result.files.toLocaleString()} library files listed · {result.compared.toLocaleString()} same-size files checked · {new Date(result.checkedAt).toLocaleTimeString(undefined,{hour:'numeric',minute:'2-digit'})}</p>{#if groups.length}<p><strong>{bytes(potential)} in extra copies</strong> if you keep one file in each group.</p>{/if}{#if trashNotice}<p>{trashNotice}</p>{/if}{#if groups.length}<button class="secondary" onclick={()=>reviewTrash(groups)}><Trash2 size={17} aria-hidden="true"/>Trash all extra copies</button>{/if}{#if result.unavailable}<p class="notice">{result.unavailable} {result.unavailable===1?'file could':'files could'} not be compared. Results are incomplete; scan again to retry.</p>{/if}{#if dismissed.size}<p>{dismissed.size} {dismissed.size===1?'group':'groups'} marked Keep all for this review. A new scan includes them again.</p>{/if}</div>
   {#if groups.length}<p class="duplicate-caution you-note warn">Copies in different locations may be intentional backups. Removing a file can affect albums and shared links.</p>{/if}
   {#each groups.slice(0,visible) as group (group.key)}
    <section class="duplicate-group" aria-label={'Duplicate group: '+group.entries[0].name}>
     <div class="duplicate-group-heading"><h3>{group.entries.length} identical files <small>{bytes(group.entries[0].size)} each</small></h3><button class="secondary" onclick={()=>keep(group.key)}>Keep all</button></div>
     <ul>{#each group.entries as entry (entry.id)}<li class:large-group={group.entries.length>50}><div class="duplicate-preview">{#if entry.preview_kind==='image'||entry.preview_kind==='video'}<img src={'/api/entries/'+entry.id+'/thumbnail'} alt="" width="64" height="64" loading="lazy"/>{:else}<File size={26} aria-hidden="true"/>{/if}</div><div class="duplicate-file"><strong>{entry.name}</strong><span>{locationName(entry.connector_id)}</span><span>{duplicatePath(entry,folders)}</span></div><button class="secondary" onclick={()=>onLibrary(entry)} aria-label={'Review '+entry.name+' in Library'}><FolderOpen size={17} aria-hidden="true"/><span>Review in Library</span></button><button class="secondary" aria-label={'Trash '+entry.name} onclick={()=>reviewTrash([group],entry)}><Trash2 size={17} aria-hidden="true"/>Trash</button></li>{/each}</ul>
    </section>
   {/each}
   {#if groups.length>visible}<button class="secondary" onclick={()=>visible+=10}>Show more groups</button>{/if}
  {/if}
  <details class="review-help"><summary>About this review</summary><p class="field-help">Only your library files are checked. Shared files owned by others and files in Trash are excluded. Using one file in several albums does not create duplicates.</p><p class="field-help">Reviewing does not remove files. Library removal uses the existing sharing check and Trash confirmation. Storage usage includes Trash until files are permanently deleted.</p></details><button class="secondary trash-link" onclick={onTrash}>Review library Trash<ArrowRight size={17} aria-hidden="true"/></button>
 </section>

 </div>
</div>

{#if plans.length}
 <AppDialog open label="Move duplicates to Trash?" dismissable={!trashing} onOpenChange={open=>{if(!open&&!trashing)plans=[];}}>
  <div class="modal-title"><h2>Move {targetIds.length===1?'one copy':targetIds.length+' copies'} to Trash?</h2></div>
  <p class="trash-description">{#if targetIds.length===1}{plans[0].copies[0].name} will move to library Trash. You’ll keep {plans[0].keeper.name}.{:else}The oldest file in each group stays in your library. You can restore the extra copies from Trash.{/if}</p>
  <DeleteImpact ids={targetIds} requestApi={ownApi} bind:ready={impactReady}/>
  <div class="modal-actions"><button class="secondary" disabled={trashing} onclick={()=>plans=[]}>Cancel</button><button class="primary danger" disabled={trashing||!impactReady} onclick={moveToTrash}>{trashing?'Moving…':'Move to Trash'}</button></div>
 </AppDialog>
{/if}

<style>
 .trash-description{overflow-wrap:anywhere}.duplicate-summary button{margin-top:10px}
 .free-space{max-width:1120px;padding-bottom:24px}.free-intro{max-width:65ch;margin:0 0 16px;color:var(--muted);line-height:1.5}.free-columns{display:grid;gap:16px;align-items:start}
 .duplicate-section,.phone-space{min-width:0;padding:20px;background:var(--surface);border:1px solid var(--line);border-radius:var(--radius-card)}
 .free-card-title{display:flex;align-items:center;gap:14px;margin-bottom:12px}.free-card-title h2{font-size:1.125rem;font-weight:650;margin:0}.free-card-title small{display:block;color:var(--muted);font-size:.8125rem;margin-top:2px}
 .free-lede,.phone-space p{margin:0 0 12px;line-height:1.5;color:var(--muted)}
 .duplicate-controls{display:flex;align-items:flex-end;gap:10px;flex-wrap:wrap;margin:18px 0 10px}.duplicate-controls label{display:grid;gap:7px;font-size:.875rem;font-weight:600;min-width:220px}.duplicate-controls select{width:100%;height:3rem;min-height:3rem;border-radius:var(--radius-field);font:inherit}
 .field-help{max-width:72ch;color:var(--muted);font-size:.8125rem;line-height:1.5}
 .duplicate-summary{margin:24px 0 14px;padding:18px;border-radius:var(--radius-field);background:var(--tint);font-variant-numeric:tabular-nums;scroll-margin-top:100px}.duplicate-summary h3{font-size:1.375rem;font-weight:650;letter-spacing:-.015em;margin:0 0 6px}.duplicate-summary:focus-visible{outline:3px solid var(--accent);outline-offset:4px}.duplicate-summary p{margin:4px 0;line-height:1.5;color:var(--ink);font-size:.875rem}.duplicate-summary .notice{color:var(--gold)}
 .duplicate-caution{max-width:none;margin:0 0 4px}
 .duplicate-group{border:1px solid var(--line);background:var(--surface);border-radius:var(--radius-card);margin:14px 0;padding:6px}.duplicate-group-heading{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:10px 10px 8px}.duplicate-group h3{font-size:1rem;font-weight:650;margin:0}.duplicate-group h3 small{display:block;color:var(--muted);font-size:.8125rem;font-weight:400;margin-top:2px}
 .duplicate-group ul{list-style:none;padding:0;margin:0}.duplicate-group li.large-group{content-visibility:auto;contain-intrinsic-size:auto 88px}.duplicate-group li{display:flex;gap:14px;align-items:center;padding:10px;border-top:1px solid var(--line)}
 .duplicate-preview{width:56px;height:56px;flex-shrink:0;display:grid;place-items:center;background:var(--tint);color:var(--accent);border-radius:var(--radius-tile);overflow:hidden}.duplicate-preview img{width:100%;height:100%;object-fit:cover}
 .duplicate-file{display:grid;gap:2px;flex:1;min-width:0;overflow-wrap:anywhere}.duplicate-file span{font-size:.8125rem;color:var(--muted)}.duplicate-file strong{font-weight:600}
 .phone-space .field-help{margin-bottom:0}.phone-space button{margin-top:14px}.error button{margin-left:auto}
 .review-help{margin:16px 0 8px;border-top:1px solid var(--line);padding-top:4px}.review-help summary{min-height:44px;align-content:center;cursor:pointer;font-weight:600}h2,h3{text-wrap:balance;scroll-margin-top:100px}
 @media(min-width:1100px){.free-columns.native{grid-template-columns:minmax(0,1fr) 340px}.duplicate-section{grid-column:1;grid-row:1}.phone-space{grid-column:2;grid-row:1}}
 @media(max-width:640px){.duplicate-controls{align-items:stretch}.duplicate-controls label{width:100%}.duplicate-controls button{flex:1}.duplicate-group li{display:grid;grid-template-columns:48px minmax(0,1fr);gap:10px}.duplicate-preview{width:48px;height:48px}.duplicate-group li>button{grid-column:2;justify-self:start;max-width:100%;white-space:normal}.duplicate-section,.phone-space{padding:16px}.duplicate-group-heading{align-items:flex-start}.duplicate-group-heading button{flex-shrink:0}}
</style>
