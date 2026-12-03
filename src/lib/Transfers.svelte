<script lang="ts">
  import {onMount} from 'svelte';
  import {randomUuid} from './diagnostic-id';
  import {Dialog} from 'bits-ui';
  import {App} from '@capacitor/app';
  import {X,Upload,Download,Smartphone,Pause,Play,Check,File,RefreshCw,ArrowUpRight,Wifi,TriangleAlert} from '@lucide/svelte';
  import {api,bytes} from './api';
  import {NativeSync,isNativeSyncAvailable,listenNativeSyncStatus,nativeCaughtMessage,nativeErrorMessage} from './native-sync';
  import type {NativeDownload,SyncStatus,UploadJobSummary,DeviceSyncDestinationsResponse} from './native-sync-contract';
  import {whaleStatus,statusLine,transferPercent,pendingJobStates,type BrowserTransfer} from './transfer-state';
  import {collectionUploads,recordFinishedUploads} from './upload-activity.svelte';
  import {finishReceivedUploads} from './upload-finish';
  import UploadStatusLine from './shell/UploadStatusLine.svelte';
  import NativeUploadRow from './NativeUploadRow.svelte';
  import TransferItem from './TransferItem.svelte';
  import BackupTransferSummary from './BackupTransferSummary.svelte';
  import {transferGroups,type TransferGroup} from './transfer-groups';
  export let open=false;
  export let uploads:BrowserTransfer[]=[];
  export let online=true;
  export let onCancel:(id:string)=>void;
  export let onRetry:(id:string,replace?:boolean)=>void;
  export let onDismiss:()=>void;
  export let onBackup:()=>void;
  let entryButton:HTMLButtonElement|null=null;
  let native=false,sync:SyncStatus|null=null,jobs:UploadJobSummary[]=[],downloads:NativeDownload[]=[],browserDownloads:{id:string;name:string}[]=[];
  let loaded=false,readError='',actionError='',busy='',downloadTracking=false,foreground=true;
  let labelsLoaded='',sourceName='Phone photos',destinationName='Backup folder',stop=()=>{},timer:ReturnType<typeof setTimeout>|undefined,disposed=false,reading=false;
  let completedJobs:UploadJobSummary[]=[],completedCount=-1,completedOwner:string|null=null,visibleRoutes=new Set<string>();
  let destinationLabels:Record<string,string>={},destinationLabelsKey='',labelRequest=0;
  $: allGroups=transferGroups([...completedJobs,...jobs],sync?.uploadProgress);
  $: if(open)visibleRoutes=new Set([...visibleRoutes,...allGroups.filter(group=>group.pending).map(group=>group.key)]);else visibleRoutes=new Set();
  $: activeGroups=allGroups.filter(group=>visibleRoutes.has(group.key));
  $: browserUploads=[...uploads,...collectionUploads.items];
  $: status=whaleStatus(browserUploads,sync,downloads,online,!!readError);
  $: line=statusLine(browserUploads,sync,downloads,online,!!readError);
  $: backupCounts=sync?.backupCounts??sync?.counts;
  $: backupJobs=jobs.filter(job=>job.source!=='picked');
  $: pending=(sync?sync.counts.queued+sync.counts.active+sync.counts.waiting+sync.counts.blocked+sync.counts.failed:0)+browserUploads.filter(t=>t.status==='queued'||t.status==='uploading'||t.status==='error').length+downloads.filter(t=>t.state!=='complete').length;
  $: backupSize=backupJobs.reduce((sum,job)=>sum+job.size,0);
  $: backupOffset=backupJobs.reduce((sum,job)=>sum+Math.min(job.size,job.confirmedOffset),0);
  $: backupProgress=transferPercent(backupOffset,backupSize);
  $: if(open&&native&&loaded)void refresh();
  $: if(open)void finishSaved();
  let finishedAt=0;
  async function finishSaved(){
    if(disposed||!online||Date.now()-finishedAt<30000)return;finishedAt=Date.now();
    try{const done=await finishReceivedUploads();if(!disposed)recordFinishedUploads(done);}catch{/* Unfinished uploads stay listed for a manual resume. */}
  }
  function schedule(){clearTimeout(timer);if(disposed||!native||!foreground||document.hidden)return;timer=setTimeout(()=>void refresh(),open||pending?2500:15000);}
  function readItems<T>(result:unknown,field:'jobs'|'downloads'):T[]{
    const items=result&&typeof result==='object'?(result as Record<string,unknown>)[field]:undefined;
    if(!Array.isArray(items))throw new Error(nativeCaughtMessage(result,'Could not load '+(field==='jobs'?'upload':'download')+' transfers.'));
    return items as T[];
  }
  async function refresh(){
    if(disposed||reading||!native||!foreground)return;reading=true;
    try{
      const next=await NativeSync.getStatus();
      if(disposed)return;
      sync=next;
      const nextDownloads=downloadTracking?readItems<NativeDownload>(await NativeSync.listDownloads(),'downloads'):[];
      const nextJobs:UploadJobSummary[]=[];
      if(open){let cursor:string|null=null;do{const page=await NativeSync.listJobs({states:[...pendingJobStates],cursor,limit:100});nextJobs.push(...readItems<UploadJobSummary>(page,'jobs'));cursor=page.nextCursor;}while(cursor&&!disposed);}
      // Completed rows stay out of Uploads, but supply confirmed totals for each route.
      // Cache history between completions instead of relisting it on every progress poll.
      const owner=JSON.stringify([next.origin,next.deviceSessionId]);
      if(owner!==completedOwner){completedOwner=owner;completedCount=-1;completedJobs=[];visibleRoutes=new Set();}
      let nextCompleted=completedJobs;
      if(open&&!next.uploadProgress&&completedCount!==next.counts.complete){
        const incremental=completedJobs.length>0&&completedJobs.length<=next.counts.complete&&completedJobs.every(job=>typeof job.updatedAt==='number'&&job.updatedAt>0);
        const since=incremental?completedJobs.reduce((latest,job)=>Math.max(latest,job.updatedAt!),0):undefined;
        const readCompleted=async(updatedAfter?:number)=>{
          const done:UploadJobSummary[]=[];let cursor:string|null=null;
          if(next.counts.complete)do{const page=await NativeSync.listJobs({states:['COMPLETE'],cursor,limit:200,updatedAfter});done.push(...readItems<UploadJobSummary>(page,'jobs'));cursor=page.nextCursor;}while(cursor&&!disposed);
          return done;
        };
        const changed=await readCompleted(since);
        nextCompleted=[...new Map([...(incremental?completedJobs:[]),...changed].map(job=>[job.id,job])).values()];
        // Clock rollback, pruned history and older bridges must still produce exact totals.
        if(incremental&&nextCompleted.length!==next.counts.complete)nextCompleted=await readCompleted();
      }
      if(disposed)return;
      downloads=nextDownloads;if(open){jobs=nextJobs;completedJobs=nextCompleted;completedCount=next.counts.complete;}readError='';loaded=true;
    }catch(error){if(!disposed){readError=nativeCaughtMessage(error,'Could not refresh transfers.');loaded=true;}}
    finally{reading=false;schedule();}
  }
  async function loadLabels(){
    try{
      const folders=await NativeSync.listMediaFolders();const chosen=sync?.settings.sourceFolders;
      sourceName=chosen?.length===1?folders.folders.find(f=>f.id===chosen[0])?.name||'Selected phone folder':chosen?.length?`${chosen.length} phone folders`:'All phone photos';
      let cursor:string|null=null;
      do{
        const data:DeviceSyncDestinationsResponse=await api('/device-sync/destinations'+(cursor?'?cursor='+encodeURIComponent(cursor):''));
        const target=sync?.settings.destination;
        if(target?.parentId){const folder=data.folders.find(f=>f.id===target.parentId&&f.connectorId===target.connectorId);if(folder){destinationName=folder.name;return;}}
        else if(target){destinationName=data.destinations.find(d=>d.connectorId===target.connectorId)?.name||'Backup folder';return;}
        cursor=data.nextCursor;
      }while(cursor&&!disposed);
    }catch{/* Names are optional; transfer state comes from the native worker. */}
  }
  $: labelsKey=sync?.settings.destination?JSON.stringify([sync.settings.destination,sync.settings.sourceFolders]):'';
  $: if(open&&labelsKey&&labelsKey!==labelsLoaded){labelsLoaded=labelsKey;void loadLabels();}
  function targetKey(target:TransferGroup['destination']){return JSON.stringify(target);}
  function groupDestination(group:TransferGroup){
    const target=group.destination;
    if(!target)return group.picked?'Upload destination':destinationName;
    return destinationLabels[targetKey(target)]||(target.albumShareId?'Shared album':target.albumId?'Selected album':target.parentId?'Upload folder':'Storage');
  }
  async function loadGroupLabels(groups:TransferGroup[],key:string){
    const request=++labelRequest,targets=groups.map(group=>group.destination).filter(Boolean);
    destinationLabels={};
    try{
      const names:Record<string,string>={};let cursor:string|null=null;
      do{
        const data:DeviceSyncDestinationsResponse=await api('/device-sync/destinations'+(cursor?'?cursor='+encodeURIComponent(cursor):''));
        for(const target of targets){
          if(!target||target.albumId||target.albumShareId)continue;
          const name=target.parentId?data.folders.find(folder=>folder.id===target.parentId&&folder.connectorId===target.connectorId)?.name:data.destinations.find(item=>item.connectorId===target.connectorId)?.name;
          if(name)names[targetKey(target)]=name;
        }
        cursor=data.nextCursor;
      }while(cursor&&!disposed);
      if(!disposed&&request===labelRequest&&key===destinationLabelsKey)destinationLabels=names;
    }catch{/* Keep neutral labels when a destination cannot be resolved. */}
  }
  $: groupLabelsKey=JSON.stringify(activeGroups.map(group=>group.destination));
  $: if(open&&activeGroups.length&&groupLabelsKey!==destinationLabelsKey){destinationLabelsKey=groupLabelsKey;void loadGroupLabels(activeGroups,groupLabelsKey);}
  async function command(id:string,operation:()=>Promise<{status:string;accepted:number}>){
    if(busy)return;busy=id;actionError='';
    try{const result=await operation();if(result.status==='ignored')actionError='This transfer has changed. Refresh and try again.';await refresh();}catch(error){actionError=nativeCaughtMessage(error,'That transfer action could not finish.');}finally{busy='';}
  }
  function viewBackup(){open=false;onBackup();}
  function downloaded(event:MouseEvent){
    if(native)return;const anchor=(event.target as Element)?.closest?.('a');
    if(!anchor?.hasAttribute('download'))return;
    queueMicrotask(()=>{if(event.defaultPrevented||disposed)return;browserDownloads=[{id:randomUuid(),name:anchor.download||'File'},...browserDownloads].slice(0,20);});
  }
  onMount(()=>{
    native=isNativeSyncAvailable();document.addEventListener('click',downloaded,true);
    const visibility=()=>{foreground=!document.hidden;if(foreground){void refresh();void finishSaved();}else clearTimeout(timer);};
    void finishSaved();
    document.addEventListener('visibilitychange',visibility);window.addEventListener('focus',visibility);
    let removeApp:(()=>void)|undefined;
    if(native){
      stop=listenNativeSyncStatus(()=>void refresh());
      void NativeSync.getCapabilities().then(caps=>{if(disposed)return;downloadTracking=caps.downloadTracking===true;return refresh();}).catch(()=>{readError='Could not load native transfer support.';loaded=true;});
      void App.addListener('appStateChange',({isActive})=>{foreground=isActive;if(isActive){void refresh();void finishSaved();}else clearTimeout(timer);}).then(handle=>{if(disposed)void handle.remove();else removeApp=()=>void handle.remove();});
    }else loaded=true;
    return()=>{disposed=true;stop();clearTimeout(timer);removeApp?.();document.removeEventListener('click',downloaded,true);document.removeEventListener('visibilitychange',visibility);window.removeEventListener('focus',visibility);collectionUploads.items=[];};
  });
</script>
<Dialog.Root bind:open>
<div class="transfers-entry-row">
  <button type="button" bind:this={entryButton} onclick={()=>open=true} aria-expanded={open} class="transfers-entry" data-state={line.tone==='idle'?'idle':status.state} aria-label={'Transfers: '+(line.tone==='idle'?status.label:line.text)} title={status.label} aria-haspopup="dialog">
    <UploadStatusLine tone={line.tone} text={line.text} progress={line.progress} motionAllowed={foreground}/>
    {#if status.state==='attention'}<span class="transfer-state-badge attention">!</span>{:else if status.state==='waiting'}<span class="transfer-state-badge waiting"><Pause size={10}/></span>{:else if pending}<span class="transfer-state-badge count">{pending>99?'99+':pending}</span>{/if}
  </button>
</div>
  <Dialog.Portal>
    <Dialog.Overlay class="transfers-backdrop"/>
    <Dialog.Content class="transfers-dialog" onCloseAutoFocus={event=>{event.preventDefault();requestAnimationFrame(()=>entryButton?.focus({preventScroll:true}));}}>
      <div class="transfer-sheet-handle" aria-hidden="true"></div>
      <header class="transfers-title"><div><Dialog.Title class="transfers-heading">Transfers</Dialog.Title><Dialog.Description class="transfers-summary">{loaded?status.label:'Checking transfers…'}</Dialog.Description></div><Dialog.Close class="icon-button" aria-label="Close transfers"><X size={20}/></Dialog.Close></header>
      <div class="transfers-body">
        {#if readError}<div class="transfer-notice attention" role="alert"><TriangleAlert size={17}/><div>{readError}<button class="text-action" onclick={()=>void refresh()}>Try again</button></div></div>{/if}
        {#if actionError}<p class="error" role="alert">{actionError}</p>{/if}
        {#if native}<section class="transfer-group" aria-label="Device transfers">
          <h3><Smartphone size={17}/>{activeGroups.some(group=>group.picked)?'Device uploads':'Device backup'}</h3>
          {#if sync?.enrolled&&activeGroups.length}
            {#each activeGroups as group (group.key)}
              <div class="backup-transfer-card"><BackupTransferSummary counts={group.counts} source={group.source==='Phone photos'?sourceName:group.source} destination={groupDestination(group)} progress={group.progress} completeLabel={group.picked?'Uploaded':'Backed up'}/>
                {#if group.counts.blocked||group.counts.failed}<div class="transfer-notice attention"><TriangleAlert size={16}/>Some files need attention. Review the uploads below.</div>
                {:else if sync.settings.paused}<div class="transfer-notice waiting"><Pause size={16}/>Transfers paused</div>
                {:else if group.counts.waiting}<div class="transfer-notice waiting"><Wifi size={16}/>Waiting for device conditions</div>{/if}
              </div>
            {/each}
            <div class="transfer-group-actions"><button class="primary small" onclick={viewBackup}>View backup</button><button class="secondary small" disabled={!!busy} onclick={()=>command('pause',()=>sync?.settings.paused?NativeSync.resume():NativeSync.pause())}>{#if sync.settings.paused}<Play size={15}/>Resume{:else}<Pause size={15}/>Pause transfers{/if}</button></div>
          {:else if sync?.enrolled&&sync.settings.enabled}
            <div class="backup-transfer-card"><BackupTransferSummary counts={backupCounts} source={sourceName} destination={destinationName} progress={sync?.uploadProgress} percent={backupProgress} showProgress={!!backupJobs.length&&backupProgress!==null} detail={backupProgress+'% of current batch uploaded · '+bytes(backupOffset)+' of '+bytes(backupSize)}/>
              {#if sync.counts.blocked||sync.counts.failed||sync.stopped}<div class="transfer-notice attention"><TriangleAlert size={16}/>{nativeErrorMessage(sync.lastErrorCode,'Some files need attention. Open Device backup to review.')}</div>
              {:else if sync.settings.paused}<div class="transfer-notice waiting"><Pause size={16}/>Transfers paused</div>
              {:else if sync.counts.waiting}<div class="transfer-notice waiting"><Wifi size={16}/>Waiting for device conditions</div>{/if}
              <div class="transfer-group-actions"><button class="primary small" onclick={viewBackup}>View backup</button><button class="secondary small" disabled={!!busy} onclick={()=>command('pause',()=>sync?.settings.paused?NativeSync.resume():NativeSync.pause())}>{#if sync.settings.paused}<Play size={15}/>Resume{:else}<Pause size={15}/>Pause transfers{/if}</button></div>
            </div>
          {:else}<p class="transfer-empty-detail">{!loaded?'Checking device backup…':sync?.enrolled?'Automatic backup is off.':'Connect this phone to enable device backup.'}<button class="text-action" onclick={viewBackup}>View backup</button></p>{/if}
        </section>{/if}
        <section class="transfer-group" aria-label="Upload transfers"><h3><Upload size={17}/>Uploads{#if browserUploads.length+jobs.length}<span>{browserUploads.length+jobs.length}</span>{/if}</h3>
          {#each browserUploads as t (t.id)}<TransferItem name={t.name} mime={t.mime||null} previewUrl={t.previewUrl} message={t.message} failed={t.status==='error'} percent={Math.min(99,t.progress)} showProgress={t.status==='uploading'} progressLabel={'Upload '+t.name}>{#snippet actions()}{#if t.status==='done'}<Check size={18}/>{:else if t.status==='error'||t.status==='cancelled'}{#if uploads.some(item=>item.id===t.id)}{#if t.canOverwrite}<button class="text-action" onclick={()=>onRetry(t.id,true)}>Replace</button>{/if}<button class="icon-button" aria-label={'Retry '+t.name} onclick={()=>onRetry(t.id)}><RefreshCw size={16}/></button>{/if}{:else}<button class="icon-button" aria-label={t.cancel?'Pause collection upload':'Cancel '+t.name} onclick={()=>t.cancel?t.cancel():onCancel(t.id)}><X size={16}/></button>{/if}{/snippet}</TransferItem>{/each}
          {#each jobs as job,index (job.id)}<NativeUploadRow {job} {index} retryPermanent paused={!!sync?.settings.paused} busy={!!busy} onRetry={id=>command(id,()=>NativeSync.retryJobs({ids:[id]}))} onCancel={id=>command(id,()=>NativeSync.cancelJobs({ids:[id]}))}/>{/each}
          {#if !browserUploads.length&&!jobs.length}<p class="transfer-empty-detail">No uploads in progress.</p>{/if}
          {#if browserUploads.length&&!browserUploads.some(t=>t.status==='uploading'||t.status==='queued')}<button class="text-action" onclick={()=>{onDismiss();collectionUploads.items=[];}}>Dismiss upload history</button>{/if}
        </section>
        <section class="transfer-group" aria-label="Download transfers"><h3><Download size={17}/>Downloads{#if downloads.length+browserDownloads.length}<span>{downloads.length+browserDownloads.length}</span>{/if}</h3>
          {#each downloads as t (t.id)}<div class="transfer-item"><div class="transfer-item-icon"><File size={21}/></div><div class="transfer-item-body"><strong>{t.name}</strong><p class:transfer-error={t.state==='failed'}>{t.state==='complete'?'Saved to Downloads':t.state==='failed'?'Download failed. Download the file again.':t.state==='waiting'?'Waiting for connection':t.state==='queued'?'Queued':t.total>0?bytes(t.received)+' of '+bytes(t.total):bytes(t.received)+' downloaded'}</p>{#if t.state==='running'}<div class:indeterminate={t.total<=0} class="transfer-progress" role="progressbar" aria-label={'Download '+t.name} aria-valuenow={transferPercent(t.received,t.total)??undefined} aria-valuemin="0" aria-valuemax="100"><i style:width={(transferPercent(t.received,t.total)??30)+'%'}></i></div>{/if}</div>{#if t.state==='complete'}<button class="icon-button" aria-label={'Open '+t.name} disabled={!!busy} onclick={()=>command(t.id,()=>NativeSync.openDownload({id:t.id}))}><ArrowUpRight size={18}/></button>{:else}<button class="icon-button" aria-label={(t.state==='failed'?'Dismiss ':'Cancel ')+t.name} disabled={!!busy} onclick={()=>command(t.id,()=>NativeSync.cancelDownload({id:t.id}))}><X size={16}/></button>{/if}</div>{/each}
          {#each browserDownloads as t (t.id)}<div class="transfer-item"><div class="transfer-item-icon"><Download size={20}/></div><div class="transfer-item-body"><strong>{t.name}</strong><p>Handed to your browser. Check its Downloads for progress.</p></div><button class="icon-button" aria-label={'Dismiss '+t.name} onclick={()=>browserDownloads=browserDownloads.filter(item=>item.id!==t.id)}><X size={16}/></button></div>{/each}
          {#if !downloads.length&&!browserDownloads.length}<p class="transfer-empty-detail">{native&&!downloadTracking?'Download progress needs the updated Android app. Check Android’s download notification.':'No downloads in progress.'}</p>{/if}
        </section>
      </div>
      <footer class="transfers-footer">{native?(browserUploads.some(t=>t.status==='queued'||t.status==='uploading')?'Keep the app open for these uploads. Phone backups and downloads can continue in the background.':'Phone backups and downloads can continue in the background.'):'Keep this tab open while uploading.'}</footer>
    </Dialog.Content>
  </Dialog.Portal>
</Dialog.Root>
