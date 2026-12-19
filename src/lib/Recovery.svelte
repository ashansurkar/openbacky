<script lang="ts">
  import PullToRefresh from '$lib/PullToRefresh.svelte';
  import { onDestroy, onMount } from 'svelte';
  import { api,bytes,date } from './api';
  import { Trash2, RotateCcw, RefreshCw, Folder, File as FileIcon, Clock3, Share2, KeyRound, UserCog, ShieldCheck, Check, TriangleAlert, CloudUpload, Image as ImageIcon, Database } from '@lucide/svelte';
  import CountRoll from './CountRoll.svelte';
  import './you-sections.css';
  import ContentSkeleton from './ContentSkeleton.svelte';
  import AppDialog from './AppDialog.svelte';
  export let mode:'trash'|'activity'|'operations';
  export let admin=false;
  export let transfers:{id:string;file:File;progress:number;status:'queued'|'uploading'|'done'|'error'|'cancelled';error:string}[]=[];
  export let onRetryTransfer:(transfer:any)=>void=()=>{};
  let all=false,emptyTrigger:HTMLButtonElement,refreshTrigger:HTMLButtonElement;
  function restoreTrashFocus(event:Event){event.preventDefault();(emptyTrigger?.isConnected?emptyTrigger:refreshTrigger)?.focus();}
  function actionLabel(action:string){const [method,path]=action.split(' ');if(path?.includes('/auth/login'))return 'Sign-in attempt';if(path?.includes('/auth/admin-reset'))return 'Administrator password reset';if(path?.includes('/auth/password'))return 'Password changed';if(path?.includes('/restore'))return 'Item restored';if(path==='/api/trash'||path?.startsWith('/api/trash/'))return 'Permanent deletion';if(path?.startsWith('/api/entries/'))return method==='DELETE'?'Moved to trash':'File or folder updated';if(path?.startsWith('/api/shares'))return method==='DELETE'?'Share link revoked':'Share link created';if(path?.startsWith('/api/users'))return 'Household account changed';if(path?.startsWith('/api/connectors'))return 'Storage connection changed';if(path?.startsWith('/api/uploads'))return path.endsWith('/complete')?'Upload completed':'Upload session changed';if(path?.startsWith('/api/albums'))return 'Album access or content changed';if(path?.startsWith('/api/folders'))return 'Folder created';return 'Account or system change';}
  type Kind='files'|'sharing'|'signin'|'account';
  const kinds:[('all'|Kind),string][]=[['all','All'],['files','Files'],['sharing','Sharing'],['signin','Sign-ins'],['account','Account']];
  function actionKind(action:string):Kind{const path=action.split(' ')[1]||'';return path.includes('/auth/')?'signin':/^\/api\/(shares|albums)/.test(path)?'sharing':/^\/api\/(entries|uploads|folders|trash)/.test(path)?'files':'account';}
  function dayLabel(time:number){const day=new Date(time),today=new Date(),yesterday=new Date(Date.now()-86400000);return day.toDateString()===today.toDateString()?'Today':day.toDateString()===yesterday.toDateString()?'Yesterday':day.toLocaleDateString(undefined,{weekday:'long',day:'numeric',month:'long',...(day.getFullYear()===today.getFullYear()?{}:{year:'numeric'})});}
  let filter:'all'|Kind='all',checked=0;
  $: shown=filter==='all'?records:records.filter(item=>actionKind(item.action)===filter);
  $: days=mode==='activity'?shown.reduce((list:{label:string;items:any[]}[],item)=>{const label=dayLabel(item.time);if(list.at(-1)?.label===label)list.at(-1)!.items.push(item);else list.push({label,items:[item]});return list;},[]):[];
  $: uploadTrouble=transfers.filter(transfer=>transfer.status==='error').length;
  $: uploadBusy=transfers.some(transfer=>transfer.status==='uploading'||transfer.status==='queued');
  $: previewBusy=!!operations?.previews.some((item:any)=>['pending','processing','thumbnail_ready'].includes(item.status));
  $: cleanupTrouble=operations?operations.remoteFailures.length+operations.localCleanup.filter((item:any)=>item.error).length+operations.uploadFailures.length:0;
  $: cleanupPending=operations?operations.remoteCleanup+operations.localCleanupCount+operations.expiredUploads:0;
  $: attention=!!operations&&(uploadTrouble>0||operations.previewFailures.length>0||cleanupTrouble>0);
  // Whole days before an item leaves Trash for good.
  const daysLeft=(deleted:number)=>Math.ceil((deleted+retention*86400000-Date.now())/86400000);
  let records:any[]=[],nextCursor:string|null=null,error='',loading=false,retention=30,operations:any=null,confirmId='',emptyConfirm=false,status='',retrying='',timer:ReturnType<typeof setTimeout>|undefined,retryCounts:Record<string,number>={};
  $: processingItems=operations?.previewItems||operations?.previewFailures||[];
  async function load(more=false){clearTimeout(timer);loading=true;error='';try{const result=await api('/'+mode+'?'+new URLSearchParams({...(all?{all:'1'}:{}),...(more&&(mode==='operations'?operations?.previewNextCursor:nextCursor)?{cursor:mode==='operations'?operations.previewNextCursor:nextCursor}:{})}));records=more?[...records,...(result.entries||result.events||[])]:result.entries||result.events||[];nextCursor=result.nextCursor;retention=result.retentionDays||30;checked=Date.now();operations=mode==='operations'?{...result,previewFailures:more?[...operations.previewFailures,...result.previewFailures]:result.previewFailures}:null;}catch(e){error=(e as Error).message;}finally{loading=false;if(mode==='operations'&&operations?.previewItems?.some((item:any)=>['pending','processing','thumbnail_ready'].includes(item.status)))timer=setTimeout(()=>void load(),1500);}}
  async function act(id:string,restore:boolean){loading=true;error='';try{await api('/trash/'+id+(restore?'/restore':''),restore?'POST':'DELETE');confirmId='';await load();}catch(e){error=(e as Error).message;}finally{loading=false;}}
  async function emptyTrash(){loading=true;error='';try{await api('/trash','DELETE');confirmId='';emptyConfirm=false;await load();}catch(e){error=(e as Error).message;}finally{loading=false;}}
  async function retry(){loading=true;error='';try{await api('/operations/retry','POST');await load();}catch(e){error=(e as Error).message;}finally{loading=false;}}
  async function retryPreview(id:string){if(retrying||(retryCounts[id]||0)>=3)return;retrying=id;error='';status='';try{await api('/operations/previews/'+id+'/retry','POST');retryCounts={...retryCounts,[id]:(retryCounts[id]||0)+1};status='Preview queued. The original file is still available.';await load();}catch(e){error=(e as Error).message;}finally{retrying='';}}
  async function retryFailedPreviews(){if(retrying)return;retrying='batch';error='';status='';try{const result=await api('/operations/previews/retry-failed','POST');status=`${result.queued} failed preview${result.queued===1?'':'s'} queued${result.skipped?`; ${result.skipped} skipped because storage or access is unavailable`:''}. Originals remain available.`;await load();}catch(e){error=(e as Error).message;}finally{retrying='';}}
  onMount(()=>{void load();});
  onDestroy(()=>clearTimeout(timer));
  function previewProgress(item:any){return item.status==='thumbnail_ready'?75:item.status==='processing'?45:item.status==='pending'?15:100;}
  function previewStatus(item:any){return item.status==='thumbnail_ready'?'Thumbnail ready · preparing full preview':item.status==='processing'?'Preparing thumbnail':item.status==='pending'?'Waiting to process':item.status==='unsupported'?'Failed':item.status==='failed'?'Failed':item.status;}
</script>
<PullToRefresh refresh={()=>load()} disabled={loading||!!confirmId||emptyConfirm||!!retrying}/>
<section class="file-panel recovery-panel trash-panel you-reveal" class:status-panel={mode==='operations'}>
  <div class="panel-toolbar"><h2>{mode==='trash'?'Recently deleted':mode==='activity'?'Your activity':'Background work'}</h2>{#if mode==='trash'&&records.length}<p class="trash-summary"><CountRoll value={records.length}/>{nextCursor?'+':''} item{records.length===1?'':'s'} · {bytes(records.reduce((sum,item)=>sum+(item.size||0),0))} still counts towards your storage</p>{/if}{#if mode==='activity'&&records.length}<div class="album-scope activity-kinds" role="group" aria-label="Show activity">{#each kinds as [value,label] (value)}<button type="button" class:active={filter===value} aria-pressed={filter===value} onclick={()=>filter=value}>{label}</button>{/each}</div>{/if}<div class="toolbar-actions">{#if mode==='trash'&&records.length}<button bind:this={emptyTrigger} class="secondary small empty-trash you-danger-action" disabled={loading} onclick={()=>emptyConfirm=true}><Trash2 size={16}/>Empty Trash</button>{/if}<button bind:this={refreshTrigger} class="secondary small" disabled={loading} onclick={()=>load()}><RefreshCw size={16}/>Refresh</button></div></div>
  {#if mode==='activity'&&admin}<label class="recovery-note activity-all"><input type="checkbox" bind:checked={all} onchange={()=>load()}/> Show activity across the household</label>{/if}
  {#if error&&!emptyConfirm}<div class="error you-error" role="alert">{error}</div>{/if}
  {#if loading&&!operations&&!records.length}<ContentSkeleton mode="rows" label={mode==='operations'?'Loading background work…':mode==='trash'?'Loading trash…':'Loading activity…'}/>
  {:else if operations}
    <div class="status-card">
     <div class="status-head"><span class="trash-icon you-icon" aria-hidden="true"><ShieldCheck size={20}/></span><div><strong>Background work</strong><small>Checked {new Date(checked).toLocaleTimeString(undefined,{hour:'numeric',minute:'2-digit'})}</small></div><span class="status-chip you-chip" class:warn={attention}>{#if attention}<TriangleAlert size={14} aria-hidden="true"/>Needs attention{:else}<Check size={14} aria-hidden="true"/>Running normally{/if}</span></div>
     <section class="recovery-note"><div class="status-title"><CloudUpload size={18} aria-hidden="true"/><h3>Uploads and previews</h3><span class="status-chip you-chip" class:warn={uploadTrouble>0}>{uploadTrouble?uploadTrouble+' failed':uploadBusy||processingItems.some((item:any)=>!item.error&&item.status!=='failed')?'Working':'All clear'}</span></div>
      {#if transfers.length}<ul class="operation-files">
        {#each transfers as transfer (transfer.id)}
          <li><div class="operation-file-heading"><strong>{transfer.file.name}</strong><span>{transfer.status==='done'?'Uploaded':transfer.status==='uploading'?`Uploading · ${transfer.progress}%`:transfer.status==='queued'?'Waiting to upload':transfer.status==='cancelled'?'Cancelled':'Failed'}</span></div><div class="meter" role="progressbar" aria-label={'Upload progress for '+transfer.file.name} aria-valuemin="0" aria-valuemax="100" aria-valuenow={transfer.progress}><i style:--fill={Math.min(100,Math.max(0,transfer.progress))/100}></i></div>{#if transfer.status==='error'}<p class="file-failure">{transfer.error}</p>{/if}{#if transfer.status==='error'||transfer.status==='cancelled'}<button class="secondary small" onclick={()=>onRetryTransfer(transfer)}><RefreshCw size={15}/>Retry upload</button>{/if}</li>
        {/each}
      </ul>{/if}
      {#if processingItems.length}<ul class="operation-files">
        {#each processingItems as item (item.entry_id)}
          <li><div class="operation-file-heading"><strong>{item.name}</strong><span>{previewStatus(item)}</span></div><div class="meter" role="progressbar" aria-label={'Preview progress for '+item.name} aria-valuemin="0" aria-valuemax="100" aria-valuenow={previewProgress(item)}><i style:--fill={Math.min(100,Math.max(0,previewProgress(item)))/100}></i></div>{#if item.error}<p class="file-failure">{item.error}</p>{/if}{#if item.status==='failed'||(item.status==='thumbnail_ready'&&item.error)}{@const used=retryCounts[item.entry_id]||0}{#if used<3}<button class="secondary small" disabled={loading||!!retrying} aria-label={'Retry preview for '+item.name} onclick={()=>retryPreview(item.entry_id)}><RefreshCw size={15}/>{retrying===item.entry_id?'Queuing…':`Retry preview · ${3-used} remaining`}</button>{:else}<p class="file-failure">Retry limit reached.</p>{/if}{/if}</li>
        {/each}
      </ul>{:else if !transfers.length}<p>No uploads or previews need attention.</p>{/if}
     </section>
     <section class="recovery-note"><div class="status-title"><ImageIcon size={18} aria-hidden="true"/><h3>Preview summary</h3><span class="status-chip you-chip" class:warn={operations.previewFailures.length>0}>{operations.previewFailures.length?'Some failed':previewBusy?'Working':'All clear'}</span></div>
      {#each operations.previews as item}<p>{item.status==='thumbnail_ready'?'Thumbnail ready':item.status}: {item.count}</p>{/each}
      {#if !operations.previews.length}<p>No previews waiting to be processed.</p>{/if}
      {#if operations.previewFailures.length}<button class="secondary small" disabled={loading||!!retrying} onclick={retryFailedPreviews}><RefreshCw size={16}/>{retrying==='batch'?'Queuing…':'Retry up to 20 failed previews'}</button>{/if}
      <div role="status" aria-live="polite">{#if status}<p class="operation-status you-note">{status}</p>{/if}</div>
      {#if operations.previewNextCursor}<button class="secondary" disabled={loading||!!retrying} onclick={()=>load(true)}>{loading?'Loading…':'Load more failed previews'}</button>{/if}
     </section>
     <section class="recovery-note"><div class="status-title"><Database size={18} aria-hidden="true"/><h3>Storage cleanup</h3><span class="status-chip you-chip" class:warn={cleanupTrouble>0}>{cleanupTrouble?'Needs attention':cleanupPending?'Pending':'Idle'}</span></div>
      <p>{operations.remoteCleanup} cloud objects and {operations.localCleanupCount} local files awaiting removal.</p>
      <p>{operations.expiredUploads} unfinished uploads awaiting cleanup.</p><p>{operations.trashed} item{operations.trashed===1?'':'s'} in trash.</p>
      <button class="secondary" disabled={loading} onclick={retry}><RotateCcw size={16}/>Retry cleanup</button>
      {#each operations.remoteFailures as failure}<p>Cloud removal attempt {failure.attempts}: {failure.error}</p>{/each}
      {#each operations.localCleanup.filter((item:any)=>item.error) as failure}<p>Local removal attempt {failure.attempts}: {failure.error}</p>{/each}
      {#each operations.uploadFailures as failure}<p>Upload cleanup attempt {failure.attempts}: {failure.error}</p>{/each}
     </section>
    </div>
  {:else if !records.length&&!loading&&!error}<div class="empty you-empty"><span class="you-backy" aria-hidden="true"><img class="backy-mark" src="/icons/brand/whale-128.png" alt="" width="48" height="48"/></span>{#if mode==='trash'}<h2>Nothing in trash</h2><p>Deleted files will appear here before they are removed for good.</p>{:else}<h2>No activity yet</h2><p>Account, sharing, and file changes will appear here.</p>{/if}</div>
  {:else if mode==='activity'}
    {#each days as day (day.label)}<h3 class="activity-day">{day.label}</h3><div class="share-list you-list">{#each day.items as item}{@const kind=actionKind(item.action)}<div class="share-row activity-row you-item"><span class="trash-icon you-icon" aria-hidden="true">{#if kind==='sharing'}<Share2 size={19}/>{:else if kind==='signin'}<KeyRound size={19}/>{:else if kind==='account'}<UserCog size={19}/>{:else}<FileIcon size={19}/>{/if}</span><div class="share-info you-item-text"><strong>{actionLabel(item.action)}</strong>{#if item.target_name}<small class="activity-target">{item.target_name}</small>{:else if item.target}<small>Item reference · {item.target}</small>{/if}<small>{new Date(item.time).toLocaleTimeString(undefined,{hour:'numeric',minute:'2-digit'})}{item.outcome&&item.outcome!=='success'?' · '+item.outcome:''}</small></div><details class="activity-reference"><summary>Technical reference</summary><small>{item.request_id}</small></details></div>{/each}</div>{/each}
    {#if !shown.length}<p class="recovery-note">Nothing of this kind in the activity loaded so far.</p>{/if}
  {:else}<div class="share-list you-list">{#each records as item}{@const left=daysLeft(item.deleted_at)}<div class="share-row you-item"><span class="trash-icon you-icon" aria-hidden="true">{#if item.kind==='folder'}<Folder size={20}/>{:else}<FileIcon size={20}/>{/if}</span><div class="share-info you-item-text"><strong>{item.name}</strong><small>{bytes(item.size)+' · Deleted '+date(item.deleted_at)}</small></div><span class="trash-left you-chip quiet" class:soon={left<=3}>{#if left<=3}<Clock3 size={13} aria-hidden="true"/>{/if}{left<=0?'Removed today':left+' day'+(left===1?'':'s')+' left'}</span><button class="secondary small" disabled={loading} onclick={()=>act(item.id,true)}><RotateCcw size={15}/>Restore</button>{#if confirmId===item.id}<button class="primary danger small" disabled={loading} onclick={()=>act(item.id,false)}>Delete forever</button><button class="secondary small" onclick={()=>confirmId=''}>Cancel</button>{:else}<button class="secondary small you-danger-action" disabled={loading} onclick={()=>confirmId=item.id}>Delete permanently…</button>{/if}</div>{/each}</div><p class="recovery-note">Items stay here for {retention} days and continue to use storage. Restore a folder to recover its contents. Old share links stay revoked.</p>{/if}
  {#if nextCursor}<div class="panel-footer"><button class="secondary" disabled={loading} onclick={()=>load(true)}>Load more</button></div>{/if}
</section>
<AppDialog open={emptyConfirm} role="alertdialog" onCloseAutoFocus={restoreTrashFocus} className="recovery-confirm" labelledBy="empty-trash-title" dismissable={!loading} onOpenChange={open=>{if(!loading)emptyConfirm=open;}}><h2 id="empty-trash-title">Delete everything in Trash permanently?</h2><p>This removes all items in Trash. It cannot be undone.</p>{#if error}<p class="error you-error" role="alert">{error}</p>{/if}<div class="modal-actions"><button class="secondary" disabled={loading} onclick={()=>emptyConfirm=false}>Cancel</button><button class="primary danger" disabled={loading} onclick={emptyTrash}>{loading?'Deleting…':'Delete all forever'}</button></div></AppDialog>
<style>
  .trash-panel{border:0!important;border-radius:0!important;background:transparent!important}
  .trash-panel .panel-toolbar{height:auto;min-height:0;padding:0 0 16px;border-bottom:0;background:transparent;flex-wrap:wrap;gap:10px 12px}
  .status-panel .panel-toolbar{max-width:760px;justify-content:flex-end}
  .trash-panel .panel-toolbar h2{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap}
  .trash-summary{margin:0 auto 0 0;color:var(--muted);font-size:.9375rem;font-variant-numeric:tabular-nums}.trash-summary :global(.you-count){color:var(--ink);font-weight:650}
  .activity-kinds{display:flex;flex-wrap:wrap;gap:6px;margin:0 auto 0 0;min-width:0}
  /* The filter chips match Albums' scope chips, so the chosen one is visible and every chip is a 44px target. */
  .activity-kinds button{min-width:44px;min-height:44px;padding:0 14px;border-radius:var(--radius-pill);background:var(--surface);box-shadow:0 0 0 1px var(--line);color:var(--ink);font-size:.875rem;font-weight:600}
  .activity-kinds button.active{background:var(--accent);box-shadow:none;color:var(--on-accent)}
  @media(forced-colors:active){.activity-kinds button{border:1px solid ButtonText}.activity-kinds button.active{outline:2px solid Highlight;outline-offset:1px}}.toolbar-actions{display:flex;align-items:center;gap:8px;margin-left:auto}
  .trash-panel .activity-all{display:flex;align-items:center;gap:10px;min-height:44px;margin:0 0 8px;padding:0 4px;color:var(--ink);font-size:.9375rem}
  .trash-panel .share-list{max-width:760px}
  .trash-panel .share-row{flex-wrap:wrap;gap:10px 14px;padding:10px;border-bottom:0}
  .trash-panel .share-info{flex:1 1 200px;min-width:0}.trash-panel .share-info strong{white-space:normal;font-size:1rem;font-weight:600}.trash-panel .share-info small{margin-top:2px;font-size:.8125rem;overflow-wrap:anywhere}
  .trash-icon{flex:0 0 40px}
  .trash-left.soon{background:var(--gold-wash);color:var(--gold)}
  .activity-day{margin:22px 4px 8px;font-size:1rem;font-weight:650;color:var(--ink)}.activity-day:first-of-type{margin-top:4px}
  .activity-row{align-items:flex-start;flex-wrap:nowrap}.activity-row .activity-reference{flex:none;max-width:40%;text-align:right;overflow-wrap:anywhere}.activity-target{color:var(--ink)!important;overflow-wrap:anywhere}.activity-reference summary{min-height:44px;align-content:center;cursor:pointer;font-size:.75rem;color:var(--muted)}
  @media(max-width:720px){.activity-row{flex-wrap:wrap}.activity-row .activity-reference{flex:0 0 calc(100% - 54px);max-width:none;margin:-8px 0 0 54px;text-align:left}.trash-summary,.activity-kinds{flex-basis:100%}.trash-panel .share-row>button{flex:1 1 auto}.trash-panel .share-row>.trash-left{margin-left:54px}}
  .status-card{display:grid;gap:12px;max-width:760px}
  .status-head{display:flex;align-items:center;gap:14px;padding:16px 20px;border:1px solid var(--line);border-radius:var(--radius-card);background:var(--surface)}.status-head>div{flex:1;min-width:0}.status-head strong,.status-head small{display:block}.status-head strong{font-size:1.125rem;font-weight:650}.status-head small{color:var(--muted);font-size:.8125rem}
  .trash-panel .status-card .recovery-note{margin:0;padding:18px 20px;max-width:none;border:1px solid var(--line);border-radius:var(--radius-card);background:var(--surface);color:var(--muted);font-size:.875rem}.status-card .recovery-note p{margin:4px 0}.status-card .recovery-note>button{margin-top:10px}
  .status-title{display:flex;align-items:center;gap:10px;margin-bottom:8px;color:var(--accent)}.status-title h3{flex:1;margin:0;font-size:1rem;font-weight:650;color:var(--ink)}
  .trash-panel .recovery-note{margin:16px 4px 0;padding:0;color:var(--muted);font-size:.8125rem;line-height:1.6;max-width:60ch}
  :global(.modal.sheet-portal.recovery-confirm){position:fixed;z-index:var(--layer-dialog);top:50%;left:50%;right:auto;bottom:auto;translate:-50% -50%;width:min(480px,calc(100vw - 32px));max-height:calc(100dvh - 32px);border-radius:var(--radius-dialog)}@media(max-width:720px){:global(.modal.sheet-portal.recovery-confirm){top:auto;left:0;right:0;bottom:0;translate:none;width:100%;max-width:none;max-height:calc(100dvh - var(--safe-top,0px));padding-bottom:calc(24px + var(--safe-bottom,0px));border-radius:var(--radius-sheet) var(--radius-sheet) 0 0}}
  .recovery-panel .error{margin:0 0 12px}
  .operation-status{margin-top:12px;animation:operation-status-in var(--spring-fade-duration) var(--spring-fade) backwards}@keyframes operation-status-in{from{opacity:0;transform:translateY(4px)}}
  .operation-files{list-style:none;margin:8px 0 16px;padding:0}.operation-files li{padding:12px 0;border-bottom:1px solid var(--line)}.operation-file-heading{display:flex;justify-content:space-between;gap:16px;color:var(--ink)}.operation-file-heading strong{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-weight:600}.operation-file-heading span{flex:none;color:var(--muted);font-size:.8125rem}.operation-files .meter{height:6px;margin:10px 0}.file-failure{margin:0 0 10px;color:var(--danger);font-size:.8125rem;overflow-wrap:anywhere}
  @media(prefers-reduced-motion:reduce){.operation-status{animation:you-fade var(--spring-fade-fast-duration) linear backwards}}
</style>
