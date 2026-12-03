<script lang="ts">
  import {onDestroy,onMount,tick} from 'svelte';
  import {ArrowLeft,ArrowRight,Check,ChevronRight,FileUp,Folder,FolderTree,HardDrive,Images,RefreshCw,Smartphone,Trash2,Upload,Wifi,X} from '@lucide/svelte';
  import DestinationTree,{type DestinationFolder,type DestinationLocation} from './DestinationTree.svelte';
  import {rememberRecentDestination} from './upload-preference';
  import AppDialog from './AppDialog.svelte';
  import ContentSkeleton from './ContentSkeleton.svelte';
  import './you-sections.css';
  import FolderUploadStatus from './FolderUploadStatus.svelte';
  import NativeUploadRow from './NativeUploadRow.svelte';
  import BackupTransferSummary from './BackupTransferSummary.svelte';
  import BackupTrackingCard from './BackupTrackingCard.svelte';
  import BackupArrivals from './BackupArrivals.svelte';
  import {cleanupState} from './device-cleanup';

  import {api,bytes} from './api';
  import {relativeTime} from './media-presentation';
  import {enrollNativeDevice,isNativeSyncAvailable,listenNativeSyncStatus,nativeCaughtMessage,nativeErrorMessage,NativeSync,pickedUploadMessage} from './native-sync';
  import {backupDestinationPath,backupFolderError,destinationValue,missingMediaAccess,phoneFolderName,selectedMediaCount,uploadedMediaCount} from './device-backup-setup';
  import {backupCheckOperation} from './backup-check-operation';
  import {checkDeviceFolderBackups,folderCheckStats,nativeMissingFiles,type FolderCheckProgress,type FolderCheckStage} from './device-folder-backups';
  import {selectionOf} from './device-library';
  import {nextSamples,remainingMs,remainingText,type MatchSample} from './matching-eta';
  import {backupKinds,backupTypesLabel,readInstantBackup,saveInstantBackup,type InstantBackupSettings} from './instant-backup';
  import {arrivalGroups,backupTracking,batchNoun,uploadSamples,type Arrival,type ArrivalDay} from './device-backup-progress';
  import type {BackupConstraint,LocalMediaFolder,MediaKind,SyncDestination,SyncStatus,UploadJobState,UploadJobSummary} from './native-sync-contract';
  export let showPageHeading=true;
  export let section:'backup'|'phone'='backup';
  export let onBrowse:(folder:string,trigger:HTMLButtonElement,filter?:'all'|'not-backed-up')=>void=()=>{};
  export let onAlbum:(trigger:HTMLButtonElement)=>void=()=>{};
  export let managedName='openBacky storage';
  export let userName='';
  export let userId='';
  export let albumImport=false;
  export let onBack:()=>void=()=>{};
  export let onCleanup:(()=>void)|null=null;
  const native=isNativeSyncAvailable();
  const unfinished:UploadJobState[]=['DISCOVERED','QUEUED','WAITING_CONSTRAINTS','BLOCKED_PERMISSION','BLOCKED_AUTH','NEEDS_DESTINATION','CREATING_SESSION','UPLOADING_PARTS','COMPLETING','FAILED_RETRYABLE','FAILED_PERMANENT'];
  const queueOrder:UploadJobState[]=['UPLOADING_PARTS','CREATING_SESSION','COMPLETING','FAILED_RETRYABLE','FAILED_PERMANENT','QUEUED','DISCOVERED','WAITING_CONSTRAINTS','BLOCKED_PERMISSION','BLOCKED_AUTH','NEEDS_DESTINATION'];
  let libraryReady=false,nativeBackgroundMatching=false,countController:AbortController|null=null,uploadController:AbortController|null=null;
  let countReady=false,countUnavailable=false,countLoading=false,countDeferred=false,countRequest=0,countKey='',countContext='',instantCounts:LocalMediaFolder[]=[],wizardCounts:LocalMediaFolder[]=[];
  let countDiagnostic:{owner:string;result:string}|null=null;
  let queue:UploadJobSummary[]=[],queueMore=false;
  let status:SyncStatus|null=null,ready=false,loaded=false,busy='',error='',noticeText='',stop=()=>{};
  let moreOpen=false,moreInitialized=false,disposed=false;
  let progressRequest=0,online=true,connectionType='';
  let view:'home'|'setup'|'import'='home',step=0,editing=false;
  const stepLabels=['What','Where','Organize','Review'],stepTitles=['What to back up','Where to save','How to organize','Ready to back up'];
  let wizardHeading:HTMLHeadingElement,wizardBody:HTMLDivElement,nameInput:HTMLInputElement;
  let returnToReview=false,folderTouched=false;
  let setupTrigger:HTMLButtonElement;
  let setupFocusPending=false;
  let setupMode:'automatic'|'instant'='automatic',instant:InstantBackupSettings|null=null,instantOwner:string|null=null,instantReady=false,documentReady=false;
  let instantTrigger:HTMLButtonElement,instantSetupTrigger:HTMLButtonElement,instantOpener:HTMLElement|null=null;
  let folderProgress:FolderCheckProgress|null=null,folderQueued=0,folderSubmitting=false,folderRunning=false,folderHidden=false;
  const folderStageText=(stage:FolderCheckStage)=>stage==='device-catalog'||stage==='catalog-pagination'?'Reading phone files':stage==='account-ownership'?'Checking your account':stage==='find-saved-copies'?'Looking for saved copies':stage==='read-fingerprint'?'Reading saved file fingerprints':stage.startsWith('compare-device-file')?'Comparing a phone file':'Verifying saved backups';
  async function submitFolderBatch<T>(work:()=>Promise<T>):Promise<T>{folderSubmitting=true;try{return await work();}finally{folderSubmitting=false;}}
  function cancelFolderCheck(){if(folderSubmitting)return;if(uploadController){uploadController.abort();return;}folderConfirm=null;folderHidden=false;error='';}
  let confirmClear=false,folderConfirm:({folder:LocalMediaFolder;count:number;size:number;revision:string;session:string;profile:InstantBackupSettings;documents?:{count:number;size:number;revision:string}})|null=null;
  let folders:DestinationFolder[]=[],locations:DestinationLocation[]=[],localFolders:LocalMediaFolder[]=[],limitedAccess=false;
  let choice='',folderName='',createSubfolder=true,sourceFolders:string[]|null=null,mediaTypes:MediaKind[]=['image','video'];
  let preserveFolders=true,createAlbums=false,includeExisting=false,constraints:BackupConstraint[]=['unmetered'];
  $: settings=status?.settings;
  $: backgroundMatching=nativeBackgroundMatching&&status?.matching?.state!=='unsupported';
  $: matching=status?.matching&&status.matching.deviceSessionId===status.deviceSessionId&&status.matching.origin===status.origin&&
    (!status.matching.accountId||status.matching.accountId===userId)?status.matching:null;
  $: matchingBusy=!!(backgroundMatching&&matching&&['queued','running','waiting'].includes(matching.state));
  let matchSamples:MatchSample[]=[],matchTotal=0;
  $: if(matching){matchSamples=matching.state==='running'?nextSamples(matchSamples,matching.checked,matching.total,matchTotal):[];matchTotal=matching.total;}
  $: matchingLeft=matching?.state==='running'?remainingText(remainingMs(matchSamples,matching.total)):'';
  $: matchingCount=(noun:string)=>matching&&matching.total>0?`${matching.checked.toLocaleString()} of ${matching.total.toLocaleString()} ${noun}${matchingLeft?' · '+matchingLeft:''}`:'';
  // A phone connection belongs to the account that created it; switching accounts in the app leaves it in place.
  let ownSessions:Set<string>|null=null,ownSessionsRequest=0;
  async function loadOwnSessions(){const request=++ownSessionsRequest;try{const value=await api('/device-sessions');if(request===ownSessionsRequest)ownSessions=new Set((value.deviceSessions||[]).map((item:{id:string})=>item.id));}catch{if(request===ownSessionsRequest)ownSessions=null;}}
  $: otherAccount=!!(native&&status?.enrolled&&status.deviceSessionId&&(ownSessions&&!ownSessions.has(status.deviceSessionId)||
    status.matching?.deviceSessionId===status.deviceSessionId&&status.matching.accountId&&userId&&status.matching.accountId!==userId));
  let recheckedSession='';
  // A connection made elsewhere after the list loaded is confirmed against the server once before it is flagged.
  $: if(native&&status?.deviceSessionId&&ownSessions&&!ownSessions.has(status.deviceSessionId)&&recheckedSession!==status.deviceSessionId){recheckedSession=status.deviceSessionId;void loadOwnSessions();}
  const otherAccountText='This phone is connected to a different account. Reconnect it to back up to this account.';
  function requireThisAccount(){if(otherAccount)throw new Error(otherAccountText);}
  $: wifiOnly=!!settings?.constraints.includes('unmetered');
  $: savedSources=settings?.sourceFolders===null?'All local folders':settings?.sourceFolders?.map(id=>localFolders.find(folder=>folder.id===id)?.name||'Saved folder').join(', ')||'No folders selected';
  $: waitingText=settings?.enabled&&!settings.paused&&((counts?.queued||0)+(counts?.waiting||0)>0)?wifiOnly&&(!online||connectionType==='cellular')?'Waiting for Wi-Fi':counts?.waiting?wifiOnly?'Waiting for Wi-Fi or device conditions':'Waiting for device conditions':!online?'Waiting for a connection':'':'';
  $: if(loaded&&!moreInitialized){moreOpen=!configured;moreInitialized=true;}
  $: configured=!!settings?.destination;
  $: counts=status?.counts;
  $: hasAccess=!!status&&(status.permission.images!=='none'||status.permission.videos!=='none');
  $: automaticAccessMissing=missingMediaAccess(status?.permission,settings?.mediaTypes||[]).length>0;
  $: automaticLimitedAccess=!!status?.permission.limitedAccess&&!!settings?.mediaTypes.some(kind=>kind!=='document');
  $: existingRoot=editing&&choice===destinationValue(setupMode==='instant'&&view==='setup'?instant?.destination:settings?.destination);
  $: reuseFolder=view==='setup'&&!!fromTree(choice)?.parentId;
  $: makeFolder=!existingRoot&&!reuseFolder&&createSubfolder;
  $: selectedCount=selectedMediaCount(localFolders,sourceFolders,mediaTypes);
  $: sourceLabel=sourceFolders===null?'All local folders':`${sourceFolders.length} selected folder${sourceFolders.length===1?'':'s'}`;
  $: missingSelection=(sourceFolders||[]).filter(id=>!localFolders.some(folder=>folder.id===id)).length;
  $: missingAccess=missingMediaAccess(status?.permission,mediaTypes);
  $: permissionLabel=missingAccess.length===2?'photo and video':missingAccess[0]==='video'?'video':'photo';
  $: nameError=makeFolder?backupFolderError(folderName):'';
  $: hasDocumentFolders=localFolders.some(folder=>folder.documents!==undefined);
  $: validSources=missingAccess.length===0&&mediaTypes.length>0&&(!mediaTypes.includes('document')||hasDocumentFolders)&&(sourceFolders===null||sourceFolders.length>0);
  $: canContinue=step===0?validSources:step===1?!!fromTree(choice):!nameError;
  $: destinationLabel=labelFor(fromTree(choice));
  $: destinationPath=backupDestinationPath(fromTree(choice),folders,locations,managedName);
  $: targetPath=destinationPath+(makeFolder?' / '+(folderName.trim()||'…'):'');
  $: selectedFolders=localFolders.filter(item=>sourceFolders===null||sourceFolders.includes(item.id));
  $: selectedNames=sourceFolders===null?'All folders':selectedFolders.map(item=>item.name).join(', ')||sourceLabel;
  $: selectedTypes=backupTypesLabel(mediaTypes);
  $: instantFolders=localFolders.filter(folder=>instant&&selectedMediaCount([folder],null,instant.mediaTypes)>0);
  $: draftBase=fromTree(choice);
  $: draftDestination=makeFolder?(folders.find(item=>item.name===folderName.trim()&&(item.parent||null)===draftBase?.parentId&&(item.connector_id||null)===draftBase?.connectorId)?{connectorId:draftBase?.connectorId||null,parentId:folders.find(item=>item.name===folderName.trim()&&(item.parent||null)===draftBase?.parentId&&(item.connector_id||null)===draftBase?.connectorId)!.id}:null):draftBase;
  $: nextCountContext=countReady&&loaded&&status?.deviceSessionId?JSON.stringify([userId,backgroundMatching,status.deviceSessionId,status.origin,status.permission,section,localFolders.map(folder=>[folder.id,folder.images,folder.videos,folder.documents]),instant?.destination,view==='setup'?draftDestination:null,view]):'';
  $: nextCountKey=nextCountContext?JSON.stringify([nextCountContext,status?.lastRunAt,status?.counts,status?.matching?.updatedAt]):'';
  $: if(nextCountKey!==countKey){
    const reset=nextCountContext!==countContext;countKey=nextCountKey;countContext=nextCountContext;
    // Matching creates completed receipts itself. Let it finish before coalescing status updates.
    if(countLoading&&!reset)countDeferred=true;
    else{countDeferred=false;void refreshCounts(reset);}
  }
  // Only account-wide matching counts uploads to every destination. These are local receipts, so the copy says uploaded, not verified.
  $: phoneMedia=localFolders.reduce((sum,folder)=>sum+folder.images+folder.videos,0);
  $: phoneUploaded=section==='phone'&&backgroundMatching&&!matchingBusy&&!countLoading&&!countUnavailable&&instantCounts.length?localFolders.reduce<number|null>((sum,folder)=>{const value=uploadedMediaCount(instantCounts.find(item=>item.id===folder.id)||{...folder,uploaded:undefined},['image','video']);return sum===null||value===null?null:sum+value;},0):null;
  $: phoneRemaining=phoneUploaded===null||!phoneMedia?null:Math.max(0,phoneMedia-phoneUploaded);
  $: wizardUploaded=selectedFolders.reduce<number|null>((sum,folder)=>{const value=backgroundMatching||libraryReady||draftDestination?uploadedMediaCount(wizardCounts.find(item=>item.id===folder.id)||{...folder,uploaded:undefined},mediaTypes):makeFolder?0:null;return sum===null||value===null?null:sum+value;},0);
  function folderUploaded(folder:LocalMediaFolder,stats:LocalMediaFolder[],types:MediaKind[],newDestination=false){
    if(newDestination&&!libraryReady&&!backgroundMatching)return 0;
    return uploadedMediaCount(stats.find(item=>item.id===folder.id)||{...folder,uploaded:undefined},types);
  }
  async function refreshCounts(reset=true){
    countController?.abort();const controller=new AbortController();countController=controller;
    const request=++countRequest;if(reset){instantCounts=[];wizardCounts=[];}countUnavailable=!countReady;countLoading=false;
    const owner=status?.deviceSessionId;if(!countReady||!owner)return;
    const saved=instant?.destination,draft=view==='setup'?draftDestination:null;
    if(!saved&&view!=='setup'&&!backgroundMatching)return;
    countLoading=true;
    let stage:FolderCheckStage|'native-folder-counts'='native-folder-counts',nativeFailed=false;
    countDiagnostic={owner,result:stage};
    const loadCounts=(destination?:SyncDestination)=>NativeSync.listMediaFolders({destination,deviceSessionId:owner,...(backgroundMatching?{matchAccountId:userId}:{})}).catch(error=>{nativeFailed=true;throw error;});
    try{
      const [one,two,checked]=await Promise.all([saved||backgroundMatching?loadCounts(saved):null,draft||backgroundMatching?loadCounts(draft||undefined):null,
        libraryReady&&!backgroundMatching?checkDeviceFolderBackups(NativeSync,owner,controller.signal,undefined,draft||saved,undefined,value=>{
          stage=value;if(request===countRequest&&owner===status?.deviceSessionId)countDiagnostic={owner,result:stage};
        }):null]);
      if(request!==countRequest||owner!==status?.deviceSessionId)return;
      let incomplete='';
      function merge(stats:LocalMediaFolder[]|undefined){return localFolders.map(folder=>{
        if(!checked){
          const item=stats?.find(item=>item.id===folder.id);
          if(stats&&!item?.uploaded&&!backgroundMatching)incomplete||='native-counts-missing';
          return item||{...folder,uploaded:undefined};
        }
        const media=checked.filter(item=>item.folderId===folder.id);
        if(media.length!==folder.images+folder.videos){incomplete='catalog-count-mismatch';return {...folder,uploaded:undefined};}
        if(media.some(item=>item.backupState==='unknown')){incomplete||='unverified-receipt';return {...folder,uploaded:undefined};}
        const complete=media.filter(item=>item.verifiedBackup);
        return {...folder,uploaded:{images:complete.filter(item=>item.kind==='image').length,videos:complete.filter(item=>item.kind==='video').length,
          documents:stats?.find(item=>item.id===folder.id)?.uploaded?.documents||0}};
      });}
      instantCounts=merge(one?.folders);wizardCounts=merge(two?.folders);countUnavailable=false;countLoading=false;
      countDiagnostic={owner,result:backgroundMatching?'background-'+(matching?.state||'pending'):incomplete||'finished'};
      if(incomplete)console.warn('[openBacky backup count]',incomplete);
    }catch{
      if(request===countRequest&&owner===status?.deviceSessionId){
        countUnavailable=true;countLoading=false;countDiagnostic={owner,result:nativeFailed?'native-folder-counts':stage};
        console.warn('[openBacky backup count]',countDiagnostic.result);
        controller.abort();
      }
    }finally{
      if(request===countRequest&&countDeferred&&!disposed){countDeferred=false;void refreshCounts(false);}
    }
  }
  // The header's cleanup hint owns the scan; this row only reads its result.
  $: cleanupSize=!$cleanupState.loading&&!$cleanupState.error?$cleanupState.items.reduce((sum,item)=>sum+item.size,0):0;
  // The tracking card: confirmed counts and steps, time left from confirmed bytes, and today's arrivals.
  $: tracking=backupTracking({status,configured,otherAccount,accessMissing:automaticAccessMissing,waiting:!!waitingText});
  $: trackingVisible=configured||!!status?.enrolled&&(!!settings?.paused||tracking.total>0||!!counts?.complete);
  let uploadEta:ReturnType<typeof uploadSamples>={samples:[],key:{batch:null,total:0}};
  $: uploadEta=uploadSamples(uploadEta.samples,status?.uploadProgress,uploadEta.key);
  $: uploadLeft=tracking.mode==='uploading'&&status?.uploadProgress?remainingText(remainingMs(uploadEta.samples,status.uploadProgress.totalBytes)):'';
  $: bytesLeft=status?.uploadProgress&&tracking.pending?Math.max(0,status.uploadProgress.totalBytes-status.uploadProgress.confirmedBytes):0;
  $: trackingProblem=tracking.mode==='other-account'?'Connected to a different account':tracking.mode==='permission'?(status?.lastErrorCode&&/PERMISSION/.test(status.lastErrorCode)?nativeErrorMessage(status.lastErrorCode):'Allow photo and video access to keep backing up.'):tracking.mode==='auth'&&status?.lastErrorCode?nativeErrorMessage(status.lastErrorCode):'';
  $: trackingDetail=trackingProblem?[trackingProblem]:[waitingText||(settings?.paused?'Transfers paused':settings?.enabled?'Automatic backup on':configured?'Automatic backup off':'One-time uploads'),settings?.enabled&&wifiOnly&&!waitingText?'Wi-Fi only':'',bytesLeft?bytes(bytesLeft)+' to go':''].filter(Boolean);
  let arrivals:{today:Arrival[];history:ArrivalDay[]}={today:[],history:[]},arrivalsLoaded=false,arrivalsKey='',arrivalsRequest=0;
  $: nextArrivalsKey=native&&section==='backup'&&configured&&!otherAccount&&status?.deviceSessionId?status.deviceSessionId+':'+(counts?.complete||0):'';
  $: if(nextArrivalsKey!==arrivalsKey){arrivalsKey=nextArrivalsKey;void loadArrivals(nextArrivalsKey);}
  async function loadArrivals(key:string){
    const request=++arrivalsRequest;if(!key){arrivals={today:[],history:[]};arrivalsLoaded=false;return;}
    const since=new Date();since.setHours(0,0,0,0);since.setDate(since.getDate()-7);
    try{
      const jobs:UploadJobSummary[]=[];let cursor:string|null=null,pages=0;
      do{const page=await NativeSync.listJobs({states:['COMPLETE'],cursor,limit:200,updatedAfter:since.getTime()});jobs.push(...page.jobs);cursor=page.nextCursor;}while(cursor&&++pages<3&&request===arrivalsRequest);
      if(request===arrivalsRequest){arrivals=arrivalGroups(jobs);arrivalsLoaded=true;}
    }catch{if(request===arrivalsRequest)arrivalsLoaded=true;}
  }
  $: pendingCount=(counts?.queued||0)+(counts?.active||0)+(counts?.waiting||0)+(counts?.blocked||0)+(counts?.failed||0);
  $: if(setupFocusPending&&!busy){setupFocusPending=false;void focusSetupTrigger();}
  function setupButton(){return setupMode==='instant'?(instantOpener?.isConnected?instantOpener:instantTrigger||instantSetupTrigger):setupTrigger;}
  async function focusSetupTrigger(){await tick();if(view==='home'&&document.activeElement===document.body)setupButton()?.focus({preventScroll:true});}
  function restoreSetupFocus(event:Event){event.preventDefault();if(busy)setupFocusPending=true;else{setupButton()?.focus({preventScroll:true});
    // A press on the backdrop finishes after the dialog closes and would leave focus on the page.
    setTimeout(()=>{if(view==='home'&&document.activeElement===document.body)setupButton()?.focus({preventScroll:true});});}}
  function labelFor(destination:SyncDestination|null|undefined){
    if(!destination)return 'Choose a destination';
    if(destination.parentId)return folders.find(item=>item.id===destination.parentId)?.name||'Saved folder';
    return locations.find(item=>item.id===(destination.connectorId||'managed'))?.name||managedName;
  }
  function fromTree(value:string):SyncDestination|null{
    if(!value)return null;
    if(value.startsWith('root:'))return {connectorId:value.slice(5)==='managed'?null:value.slice(5),parentId:null};
    const folder=folders.find(item=>item.id===value);
    return folder?{connectorId:folder.connector_id||null,parentId:folder.id}:null;
  }
  function createdDestinationFolder(folder:DestinationFolder){folders=[...folders,folder];}
  function receiveStatus(next:SyncStatus){status=next;if(instantOwner!==next.deviceSessionId){instantOwner=next.deviceSessionId;instant=readInstantBackup(instantOwner);}void refreshProgress(next);}
  async function refresh(){receiveStatus(await NativeSync.getStatus());}
  async function refreshProgress(next:SyncStatus){
    const request=++progressRequest;
    const pending=(next.counts.queued||0)+(next.counts.active||0)+(next.counts.waiting||0)+(next.counts.blocked||0)+(next.counts.failed||0);
    if(!pending){queue=[];queueMore=false;return;}
    try{
      const jobs:UploadJobSummary[]=[];let cursor:string|null=null;
      do{const page=await NativeSync.listJobs({states:unfinished,cursor,limit:100});jobs.push(...page.jobs);cursor=page.nextCursor;}while(cursor&&request===progressRequest&&jobs.length<300);
      if(request!==progressRequest)return;
      queue=jobs.filter(job=>job.state!=='COMPLETE'&&job.state!=='CANCELLED').sort((a,b)=>queueOrder.indexOf(a.state)-queueOrder.indexOf(b.state)||a.id.localeCompare(b.id));
      queueMore=!!cursor;
    }catch{/* Keep the last confirmed queue while the next status refresh retries. */}
  }
  async function retryJob(id:string){await run('retry',async()=>{await NativeSync.retryJobs({ids:[id]});await refresh();});}
  async function cancelJob(id:string){await run('cancel',async()=>{const result=await NativeSync.cancelJobs({ids:[id]});if(result.status==='ignored')throw new Error('This transfer has changed. Refresh and try again.');await refresh();});}
  async function run(label:string,work:()=>Promise<unknown>){
    if(busy)return false;
    busy=label;error='';noticeText='';
    try{await work();return true;}
    catch(reason){
      error=nativeCaughtMessage(reason);
      if(view==='setup'){await tick();wizardBody?.scrollTo({top:0});}
      return false;
    }finally{busy='';}
  }
  async function loadDestinations(){
    const data=await api('/device-sync/destinations');
    locations=(data.destinations||[]).filter((item:{writable:boolean})=>item.writable).map((item:{id:string;name:string;kind:string;connectorId:string|null})=>({id:item.kind==='managed'?'managed':item.connectorId||item.id,name:item.name}));
    folders=(data.folders||[]).map((item:{id:string;name:string;parentId:string|null;connectorId:string|null})=>({id:item.id,name:item.name,parent:item.parentId,connector_id:item.connectorId}));
    let cursor=data.nextCursor;
    while(cursor){const next=await api('/device-sync/destinations?cursor='+encodeURIComponent(cursor));folders=[...folders,...next.folders.map((item:{id:string;name:string;parentId:string|null;connectorId:string|null})=>({id:item.id,name:item.name,parent:item.parentId,connector_id:item.connectorId}))];cursor=next.nextCursor;}
    if(!choice)choice=destinationValue(status?.settings.destination)||(locations[0]?'root:'+locations[0].id:'');
  }
  async function loadLocalFolders(){const result=await NativeSync.listMediaFolders();localFolders=result.folders;limitedAccess=result.limitedAccess;}
  async function requestAccess(){await run('permission',async()=>{const types=view==='setup'?mediaTypes:settings?.mediaTypes||mediaTypes;await NativeSync.requestMediaAccess({images:types.includes('image'),videos:types.includes('video')});await refresh();await loadLocalFolders();});}
  async function changeAccess(){await run('permission',async()=>{await NativeSync.openMediaAccessSettings();await refresh();await loadLocalFolders();});}
  async function openSetup(mode:'automatic'|'instant'='automatic',opener:HTMLElement|null=null){
    setupMode=mode;const saved=mode==='instant'?instant||settings:settings;
    // Safari does not focus a clicked button, so the opener is passed in.
    if(mode==='instant')instantOpener=opener;
    editing=!!(mode==='instant'?instant:configured);view='setup';step=0;returnToReview=false;folderTouched=false;error='';noticeText='';
    mediaTypes=saved?[...saved.mediaTypes]:['image','video'];sourceFolders=saved?.sourceFolders?[...saved.sourceFolders]:null;
    preserveFolders=saved?.destination?!!saved.preserveFolders:true;createAlbums=!!saved?.createAlbums;includeExisting=false;
    constraints=settings?[...settings.constraints]:['unmetered'];choice=destinationValue(saved?.destination)||(locations[0]?'root:'+locations[0].id:'');
    createSubfolder=true;folderName=phoneFolderName(userName);
    await run('folders',async()=>{await loadDestinations();if(missingMediaAccess(status?.permission,mediaTypes).length){await NativeSync.requestMediaAccess({images:mediaTypes.includes('image'),videos:mediaTypes.includes('video')});await refresh();}await loadLocalFolders();});
    if(view==='setup')await focusStep();
  }
  function selectFolder(id:string,on:boolean){const current=sourceFolders??localFolders.map(item=>item.id);sourceFolders=on?[...new Set([...current,id])]:current.filter(item=>item!==id);}
  function selectMedia(kind:MediaKind,on:boolean){mediaTypes=on?[...new Set([...mediaTypes,kind])]:mediaTypes.filter(item=>item!==kind);}
  function selectConstraint(value:BackupConstraint,on:boolean){constraints=on?[...new Set([...constraints,value])]:constraints.filter(item=>item!==value);}
  async function connect(){if(!(await NativeSync.getStatus()).enrolled||otherAccount){await enrollNativeDevice(phoneFolderName(userName).slice(0,80));await loadOwnSessions();}}
  async function destination():Promise<SyncDestination>{
    const base=fromTree(choice);if(!base)throw new Error('Choose a destination folder.');
    if(!makeFolder)return base;
    const name=folderName.trim();if(!name)throw new Error('Give this folder a name.');
    const existing=folders.find(item=>item.name===name&&(item.parent||null)===base.parentId&&(item.connector_id||null)===base.connectorId);
    if(existing)return {connectorId:base.connectorId,parentId:existing.id};
    const result=await api('/folders','POST',{name,parent:base.parentId,connectorId:base.connectorId});
    const entry=result.entry||result;
    if(!entry.id)throw new Error('Could not create the backup folder.');
    folders=[...folders,{id:entry.id,name,parent:base.parentId,connector_id:base.connectorId}];
    return {connectorId:base.connectorId,parentId:entry.id};
  }
  async function save(){
    if(busy)return;
    if(!validSources){await goStep(0,true);return;}
    if(!fromTree(choice)){await goStep(1,true);return;}
    if(nameError){folderTouched=true;await goStep(2,true);nameInput?.focus();return;}
    await run('save',async()=>{
    const target=await destination();await connect();rememberRecentDestination(choice);
    if(setupMode==='instant'){
      await refresh();if(!status?.deviceSessionId)throw new Error('Reconnect this device before saving upload settings.');
      const profile={destination:target,mediaTypes:[...mediaTypes],sourceFolders:sourceFolders?[...sourceFolders]:null,preserveFolders,createAlbums};
      saveInstantBackup(status.deviceSessionId,profile);instant=profile;view='home';noticeText='Upload settings saved. Pick files or upload a folder.';return;
    }
    await NativeSync.updateSettings({enabled:true,paused:false,destination:target,mediaTypes,sourceFolders,preserveFolders,createAlbums,constraints,scanAfterSave:!includeExisting});
    await refresh();view='home';moreOpen=false;noticeText=editing?'Backup settings saved.':'Automatic backup is on.';
    if(includeExisting){const result=await NativeSync.enqueueExisting({images:mediaTypes.includes('image'),videos:mediaTypes.includes('video'),documents:mediaTypes.includes('document')});if(result.code)throw Object.assign(new Error(),{code:result.code});noticeText+=` ${result.accepted} existing items queued.`;await refresh();}
  });}
  async function importPhotos(){await run('import',async()=>{const target=await destination();await connect();rememberRecentDestination(choice);const result=await NativeSync.pickUploads({destination:target,picker:'photos',mimeTypes:['image/*','video/*']});await refresh();noticeText=pickedUploadMessage(result)||'No photos selected.';});}
  async function pauseOrResume(){await run('pause',async()=>{if(settings?.paused)await NativeSync.resume();else await NativeSync.pause();await refresh();});}
  async function toggleBackup(event:Event){
    const control=event.currentTarget as HTMLInputElement,enabled=control.checked;
    await run('settings',async()=>{if(enabled){const types=settings?.mediaTypes||['image','video'];if(missingMediaAccess(status?.permission,types).length){await NativeSync.requestMediaAccess({images:types.includes('image'),videos:types.includes('video')});await refresh();if(missingMediaAccess(status?.permission,types).length)throw new Error('Allow photo and video access to enable backup. You can manage denied access in Android settings.');}if(types.includes('document')&&!hasDocumentFolders)throw new Error('Choose a document folder before enabling backup.');await connect();}await NativeSync.updateSettings({enabled});await refresh();});
    control.checked=!!settings?.enabled;
  }
  async function toggleWifi(event:Event){
    const control=event.currentTarget as HTMLInputElement,next:BackupConstraint[]=(settings?.constraints||[]).filter(value=>value!=='unmetered');if(control.checked)next.push('unmetered');
    await run('settings',async()=>{await NativeSync.updateSettings({constraints:next});await refresh();});control.checked=!!settings?.constraints.includes('unmetered');
  }
  async function existing(){await run('existing',async()=>{const result=await NativeSync.enqueueExisting({images:!!settings?.mediaTypes.includes('image'),videos:!!settings?.mediaTypes.includes('video'),documents:!!settings?.mediaTypes.includes('document')});noticeText=result.code?nativeErrorMessage(result.code):`${result.accepted} existing items queued.`;await refresh();});}
  async function scan(){await run('scan',async()=>{const result=await NativeSync.scanNow();if(result.code)throw Object.assign(new Error(),{code:result.code});await refresh();noticeText='Checked for new photos and videos.';});}
  async function retry(){await run('retry',async()=>{await NativeSync.retryJobs({allFailed:true});await refresh();});}
  async function reconnect(){await run('connect',async()=>{await enrollNativeDevice(phoneFolderName(userName).slice(0,80));await loadOwnSessions();await refresh();});}
  async function copyDiagnostics(){await run('diagnostics',async()=>{
    const backupCountCheck=countDiagnostic&&countDiagnostic.owner===status?.deviceSessionId?countDiagnostic.result:'not-started';
    const progress=matching?{state:matching.state,total:matching.total,checked:matching.checked,matched:matching.matched,reused:matching.reused,updatedAt:matching.updatedAt,completedAt:matching.completedAt,errorCode:matching.errorCode,metrics:matching.metrics}:undefined;
    const encoded=JSON.stringify({...await NativeSync.exportDiagnostics(),backupCountCheck,backgroundMatching:progress,uploadCheck:{nativeScan:nativeScanOutcome,folder:folderCheckStats()}});
    if(/secret|token|signedUrl|objectKey|filename|content:\/\//i.test(encoded))throw new Error('Could not safely export diagnostics.');
    await navigator.clipboard.writeText(encoded);noticeText='Diagnostics copied.';
  });}
  async function cancelUnfinished(){await run('cancel',async()=>{
    let accepted=0;
    if(instantReady){const result=await NativeSync.cancelJobs({allUnfinished:true});if(result.code)throw Object.assign(new Error(),{code:result.code});accepted=result.accepted;}
    else{const ids:string[]=[];let cursor:string|null=null;do{const page=await NativeSync.listJobs({states:unfinished,cursor,limit:100});ids.push(...page.jobs.map(job=>job.id));cursor=page.nextCursor;}while(cursor);for(let i=0;i<ids.length;i+=100){const result=await NativeSync.cancelJobs({ids:ids.slice(i,i+100)});if(result.code)throw Object.assign(new Error(),{code:result.code});accepted+=result.accepted;}}
    await refresh();confirmClear=false;noticeText=accepted?`${accepted} unfinished transfers cancelled.`:'Nothing to clear.';
  });}
  async function addDocumentFolder(){await run('documents',async()=>{
    const before=new Set(localFolders.map(folder=>folder.id)),result=await NativeSync.chooseDocumentFolder();
    if(result.accepted){await loadLocalFolders();const added=localFolders.filter(folder=>folder.documents!==undefined&&!before.has(folder.id)).map(folder=>folder.id);
      if(view==='setup'){if(sourceFolders!==null)sourceFolders=[...new Set([...sourceFolders,...added])];}
      else if(settings?.sourceFolders!==null&&settings?.mediaTypes.includes('document')&&added.length){await NativeSync.updateSettings({sourceFolders:[...new Set([...(settings?.sourceFolders||[]),...added])]});await refresh();}
      noticeText='Document folder access saved.';
    }
  });}
  async function toggleKind(kind:MediaKind,event:Event){
    const control=event.currentTarget as HTMLInputElement,on=control.checked;
    await run('settings',async()=>{
      if(on&&kind==='document'&&!hasDocumentFolders){const result=await NativeSync.chooseDocumentFolder();if(!result.accepted)return;await loadLocalFolders();}
      const types=on?[...new Set([...(settings?.mediaTypes||[]),kind])]:(settings?.mediaTypes||[]).filter(item=>item!==kind);
      if(!types.length)throw new Error('Keep at least one file type selected.');
      if(on&&missingMediaAccess(status?.permission,[kind]).length){await NativeSync.requestMediaAccess({images:kind==='image',videos:kind==='video'});await refresh();if(missingMediaAccess(status?.permission,[kind]).length)throw new Error('Allow access before adding this file type.');}
      const documentSources=on&&kind==='document'&&settings?.sourceFolders!==null?{sourceFolders:[...new Set([...(settings?.sourceFolders||[]),...localFolders.filter(folder=>folder.documents!==undefined).map(folder=>folder.id)])]}:{};
      await NativeSync.updateSettings({mediaTypes:types,...documentSources});await refresh();
    });control.checked=!!settings?.mediaTypes.includes(kind);
  }
  async function chooseInstantFiles(){await run('instant-files',async()=>{requireThisAccount();if(!instant)throw new Error('Set up uploads first.');const result=await NativeSync.pickUploads({destination:instant.destination,picker:'files'});await refresh();noticeText=pickedUploadMessage(result)||'No files selected.';});}
  async function confirmFolder(folder:LocalMediaFolder){if(folderRunning){noticeText='Finish or cancel the current folder upload first.';return;}await run('folder-preview',async()=>{requireThisAccount();if(!instant||!status?.deviceSessionId)throw new Error('Reconnect this device before uploading.');const documents=libraryReady&&instant.mediaTypes.includes('document')?await NativeSync.previewFolderUpload({folderId:folder.id,mediaTypes:['document']}):undefined;const preview=await NativeSync.previewFolderUpload({folderId:folder.id,mediaTypes:instant.mediaTypes});if(!preview.count){await loadLocalFolders();noticeText='No accessible files in this folder.';return;}folderConfirm={folder,...preview,documents,session:status.deviceSessionId,profile:structuredClone(instant)};});}
  /** Rerun the native account match (about a second when cached) so Upload trusts its verdicts. Any other outcome falls back to the full check. */
  let nativeScanOutcome:{attempted:boolean;used:boolean;state:string;ms:number}|undefined;
  async function nativeScanReady(owner:string,signal:AbortSignal,whileRunning?:()=>Promise<void>){
    const started=Date.now();
    const outcome=(used:boolean,state:string)=>{nativeScanOutcome={attempted:true,used,state,ms:Date.now()-started};return used;};
    try{
      await backupCheckOperation(()=>NativeSync.checkDeviceBackups({deviceSessionId:owner}),signal,'Starting backup check');
      for(;;){
        const next=await backupCheckOperation(()=>NativeSync.getStatus(),signal,'Reading backup status');receiveStatus(next);
        const scan=next.matching;
        if(!scan||scan.deviceSessionId!==owner||scan.accountId&&scan.accountId!==userId)return outcome(false,scan?'other-account-or-device':'no-status');
        if(scan.state==='complete')return outcome(!!userId&&(scan.completedAt??0)>=started,'complete');
        if(scan.state!=='queued'&&scan.state!=='running')return outcome(false,scan.state);
        noticeText=scan.total?`Checking uploaded files… ${scan.checked.toLocaleString()} of ${scan.total.toLocaleString()}`:'Checking uploaded files…';
        await whileRunning?.();
        await new Promise(resolve=>setTimeout(resolve,500));
      }
    }catch(error){if(signal.aborted)throw error;return outcome(false,'error');}
  }
  async function uploadFolder(){const confirm=folderConfirm;if(!confirm||folderRunning||busy)return;folderRunning=true;folderHidden=false;error='';noticeText='';await (async()=>{
    folderProgress=null;folderQueued=0;
    const controller=new AbortController();uploadController=controller;
    try{
    let accepted=0,continuing=false,code:Parameters<typeof nativeErrorMessage>[0]|undefined;
    if(libraryReady&&confirm.profile.mediaTypes.some(kind=>kind!=='document')){
      noticeText='Checking existing backups before uploading…';
      const current=await backupCheckOperation(()=>NativeSync.previewFolderUpload({folderId:confirm.folder.id,mediaTypes:confirm.profile.mediaTypes}),controller.signal,'Reading phone files');
      if(current.revision!==confirm.revision||current.count!==confirm.count||current.size!==confirm.size)throw new Error('This folder changed. Review its files and confirm again.');
      // Queue files the scan has already found missing instead of waiting for it to finish.
      const early=new Set<string>();let earlyOff=!userId,earlyAt=0;
      const queueEarly=async()=>{
        if(earlyOff||Date.now()-earlyAt<3000)return;
        try{
          const files=await nativeMissingFiles(NativeSync,confirm.session,controller.signal,confirm.folder.id,confirm.profile.mediaTypes,userId,early);
          for(let offset=0;offset<files.length;offset+=100){
            const batch=files.slice(offset,offset+100);
            const result=await submitFolderBatch(()=>NativeSync.uploadDeviceMedia({items:batch.map(selectionOf),destination:confirm.profile.destination,preserveFolders:confirm.profile.preserveFolders,createAlbums:confirm.profile.createAlbums,deviceSessionId:confirm.session}));
            for(const item of batch)early.add(item.id);
            accepted+=result.jobs.filter(job=>job.state!=='COMPLETE').length;folderQueued=accepted;
          }
        }catch(reason){if(controller.signal.aborted)throw reason;earlyOff=true;}
        earlyAt=Date.now();
        if(accepted)noticeText=`${accepted} files queued. Still checking uploaded files…`;
      };
      const nativeScan=backgroundMatching&&await nativeScanReady(confirm.session,controller.signal,queueEarly);
      try{
        await checkDeviceFolderBackups(NativeSync,confirm.session,controller.signal,confirm.folder.id,confirm.profile.destination,confirm.profile.mediaTypes,undefined,async checked=>{
          if(checked.some(item=>item.backupState==='unknown'))throw new Error('Could not confirm an existing backup. Try again before uploading another copy.');
          continuing ||= checked.some(item=>item.backupState==='uploading');
          const needed=checked.filter(item=>!item.verifiedBackup&&item.backupState!=='uploading');
          if(!needed.length)return;
          if(controller.signal.aborted)throw new Error('Backup check cancelled.');
          const result=await submitFolderBatch(()=>NativeSync.uploadDeviceMedia({items:needed.map(selectionOf),destination:confirm.profile.destination,
            preserveFolders:confirm.profile.preserveFolders,createAlbums:confirm.profile.createAlbums,deviceSessionId:confirm.session}));
          accepted+=result.jobs.filter(job=>job.state!=='COMPLETE').length;folderQueued=accepted;
          noticeText=`${accepted} files queued. Checking the remaining files…`;
          if(result.skipped)throw new Error('Some files could not be queued. They remain on your phone.');
        },progress=>{folderProgress=progress;},nativeScan?userId:undefined);
      }catch(error){
        if(controller.signal.aborted){noticeText=`Preparation cancelled. ${accepted} files were queued and can be paused or cancelled in Transfers.`;folderConfirm=null;return;}
        if(accepted)throw new Error(`${accepted} files were queued. ${error instanceof Error?error.message:'Could not finish checking the remaining files.'}`);
        throw error;
      }
    }
    // Documents use their native catalog; the gallery only exposes photos and videos.
    if(controller.signal.aborted){folderConfirm=null;noticeText='Preparation cancelled.';return;}
    const types=libraryReady?confirm.profile.mediaTypes.filter(kind=>kind==='document'):confirm.profile.mediaTypes;
    if(types.length){
      const preview=libraryReady?confirm.documents!:confirm;
      if(preview.count){const result=await submitFolderBatch(()=>NativeSync.uploadFolder({folderId:confirm.folder.id,mediaTypes:types,count:preview.count,size:preview.size,revision:preview.revision,destination:confirm.profile.destination,preserveFolders:confirm.profile.preserveFolders,createAlbums:confirm.profile.createAlbums,deviceSessionId:confirm.session}));accepted+=result.accepted;code=result.code;}
    }
    await refresh();folderConfirm=null;noticeText=code?nativeErrorMessage(code):accepted?`${accepted} files queued. Uploads continue in the background.`:continuing?'Existing uploads continue in the background.':'These files already have confirmed backups.';
    void refreshCounts();
    }catch(reason){if(controller.signal.aborted){folderConfirm=null;noticeText=`Preparation cancelled. ${folderQueued} files were queued and can be paused or cancelled in Transfers.`;}else throw reason;}finally{controller.abort();if(uploadController===controller)uploadController=null;}
  })().catch(reason=>{error=nativeCaughtMessage(reason);}).finally(()=>{folderRunning=false;folderHidden=false;});}
  function closeSetup(){if(busy)return;view='home';error='';noticeText='';}
  async function focusStep(){await tick();wizardBody?.scrollTo({top:0});wizardHeading?.focus({preventScroll:true});}
  async function goStep(next:number,review=false){if(busy)return;step=next;returnToReview=review;error='';await focusStep();}
  async function nextStep(){if(busy)return;folderTouched=step===2||folderTouched;if(!canContinue){if(step===2)nameInput?.focus();return;}await goStep(returnToReview?3:step+1);}
  function back(){if(view==='import'){onBack();return;}if(view==='setup'&&(step>0||returnToReview))void goStep(returnToReview?3:step-1);else closeSetup();error='';noticeText='';}
  onMount(()=>{
    const connection=(navigator as Navigator&{connection?:EventTarget&{type?:string}}).connection;
    const network=()=>{online=navigator.onLine;connectionType=connection?.type||'';};network();window.addEventListener('online',network);window.addEventListener('offline',network);connection?.addEventListener('change',network);
    if(native){stop=listenNativeSyncStatus(receiveStatus);void loadOwnSessions();void run('load',async()=>{const capabilities=await NativeSync.getCapabilities();ready=capabilities.folderBackup===true;instantReady=capabilities.instantFolderBackup===true;documentReady=capabilities.documentBackup===true;libraryReady=capabilities.deviceLibrary===true;nativeBackgroundMatching=capabilities.backgroundMatching===true;countReady=capabilities.folderUploadCounts===true||libraryReady;await refresh();
      if(nativeBackgroundMatching&&status?.deviceSessionId)await NativeSync.checkDeviceBackups({deviceSessionId:status.deviceSessionId});
      if(albumImport){view='import';editing=!!status?.settings.destination;createSubfolder=!editing;folderName=phoneFolderName(userName);}
      await loadDestinations();if(!albumImport&&(hasAccess||documentReady))await loadLocalFolders();
    }).then(()=>{loaded=true;});}
    return()=>{window.removeEventListener('online',network);window.removeEventListener('offline',network);connection?.removeEventListener('change',network);};
  });
  onDestroy(()=>{disposed=true;uploadController?.abort();countController?.abort();stop();progressRequest++;countRequest++;});
</script>

{#snippet wizard()}
  <div class="surface wizard" class:setup-wizard={view==='setup'}>
    <header class="wizard-header"><button class="back secondary" aria-label="Go back" disabled={!!busy} onclick={back}><ArrowLeft size={20}/></button><span>{view==='import'?'One-time upload':setupMode==='instant'?'Upload setup':editing?'Edit backup':'Automatic backup'}</span>{#if view==='setup'}<button class="icon-button wizard-close" aria-label="Close backup setup" disabled={!!busy} onclick={closeSetup}><X size={20}/></button>{/if}</header>
    {#if view==='setup'}<ol class="steps" aria-label="Setup progress">{#each stepLabels as label,i}<li class:current={step===i} class:done={step>i} aria-current={step===i?'step':undefined}><span aria-hidden="true">{step>i?'✓':i+1}</span>{label}</li>{/each}</ol>{/if}
    <div class="wizard-body" bind:this={wizardBody}>
      {#if view==='setup'}
        <h2 tabindex="-1" aria-describedby="backup-step-number" bind:this={wizardHeading}>{stepTitles[step]}</h2><span id="backup-step-number" class="sr-only">Step {step+1} of 4</span>
        {#if error}<div class="error" role="alert">{error}</div>{/if}
        {#if otherAccount}<p class="muted" role="status">{otherAccountText} Finishing setup reconnects it.</p>{/if}
      {/if}
      {#if view==='setup'&&step===0}
        <div class="media-types">{#each backupKinds as kind}<label class:selected={mediaTypes.includes(kind.id)}><input type="checkbox" checked={mediaTypes.includes(kind.id)} disabled={!!busy||(kind.id==='document'&&!documentReady)||(mediaTypes.length===1&&mediaTypes.includes(kind.id))} onchange={event=>selectMedia(kind.id,event.currentTarget.checked)}/>{kind.label}</label>{/each}</div>
        {#if mediaTypes.includes('document')}<div class="document-access"><p>Documents come from folders you allow.</p><button class="secondary small" disabled={!!busy} onclick={addDocumentFolder}><Folder size={16}/>Choose document folder</button>{#if !hasDocumentFolders}<p class="field-error">Choose a document folder to continue.</p>{/if}</div>{/if}
        {#if missingAccess.length}<div class="guidance"><p>Allow {permissionLabel} access to continue.</p><div class="actions"><button class="primary" disabled={!!busy} onclick={requestAccess}>Allow access</button><button class="secondary" disabled={!!busy} onclick={changeAccess}>Android settings</button></div></div>{:else if limitedAccess}<div class="guidance"><p>Only selected photos and videos.</p><button class="secondary small" disabled={!!busy} onclick={changeAccess}>Change access</button></div>{/if}
        {#if setupMode==='automatic'}<label class="option"><span><strong>Back up existing and new items</strong><small>{includeExisting?'Existing items will also be queued after you enable backup.':'Off: only new items will be backed up.'}</small></span><input class="you-switch" type="checkbox" role="switch" bind:checked={includeExisting} disabled={!!busy}/></label>{:else}<p class="muted">Choose which folders to show. Uploads start only when you choose them.</p>{/if}
        <label class="option all-folders"><span><strong>All local folders</strong><small>{setupMode==='instant'?'Show every available folder':'Includes future folders'}</small></span><input type="checkbox" checked={sourceFolders===null} disabled={!!busy} onchange={event=>sourceFolders=event.currentTarget.checked?null:[]}/></label>
        <div class="folder-list">{#each localFolders as folder}<label class="local-folder"><Folder size={20}/><span><strong>{folder.name}</strong><small>{folder.path}</small></span><span class="folder-count"><small>{selectedMediaCount([folder],null,mediaTypes).toLocaleString()} files</small><FolderUploadStatus {otherAccount} total={selectedMediaCount([folder],null,mediaTypes)} uploaded={folderUploaded(folder,wizardCounts,mediaTypes,!draftDestination&&makeFolder)} unavailable={!countReady||countUnavailable||!countLoading&&!matchingBusy}/></span><input type="checkbox" aria-label={folder.path} checked={sourceFolders===null||sourceFolders.includes(folder.id)} disabled={!!busy} onchange={event=>selectFolder(folder.id,event.currentTarget.checked)}/></label>{/each}</div>
        {#if !missingAccess.length&&!localFolders.length&&!busy}<p class="muted">New photos and videos will appear here.</p>{/if}
        {#if missingSelection}<p class="muted">{missingSelection} saved folders unavailable.</p>{/if}
      {:else if view==='import'}
        <h2>Pick photos and videos</h2><p class="muted intro">Choose up to 100 photos and videos in your phone’s picker.</p>
        <details class="destination"><summary><span><small>Save to</small><strong><Folder size={18}/>{destinationLabel}</strong></span><ChevronRight size={18}/></summary><DestinationTree bind:value={choice} {locations} {folders} onCreated={createdDestinationFolder}/></details>
        {#if !existingRoot}<label class="option"><span>Create a folder for this phone</span><input class="you-switch" type="checkbox" role="switch" bind:checked={createSubfolder} disabled={!!busy}/></label>{/if}
        {#if makeFolder}<label class="folder-name">Folder name<input type="text" bind:value={folderName} maxlength="100" disabled={!!busy} autocomplete="off"/></label>{/if}
        <div class="destination-preview"><small>Destination preview</small><div><HardDrive size={16}/><span>{targetPath}</span></div></div>
      {:else if step===1}
        <DestinationTree bind:value={choice} {locations} {folders} onCreated={createdDestinationFolder} scrollable={false} emptyMessage="Ready to use."/>
      {:else if step===2}
        <div class="organization" role="radiogroup" aria-label="Folder organization">
          <label class:selected={preserveFolders}><FolderTree size={22}/><span><strong>Keep phone folders</strong><small>Recommended</small></span><input type="radio" name="backup-organization" bind:group={preserveFolders} value={true} disabled={!!busy}/></label>
          <label class:selected={!preserveFolders}><Folder size={22}/><span><strong>Combine files</strong></span><input type="radio" name="backup-organization" bind:group={preserveFolders} value={false} disabled={!!busy}/></label>
        </div>
        {#if makeFolder}<label class="folder-name">Phone folder<input type="text" bind:this={nameInput} bind:value={folderName} maxlength="100" disabled={!!busy} autocomplete="off" aria-invalid={folderTouched&&!!nameError} aria-describedby={folderTouched&&nameError?'backup-folder-error':undefined} oninput={()=>folderTouched=true} onblur={()=>folderTouched=true}/></label>{/if}
        {#if folderTouched&&nameError}<p id="backup-folder-error" class="field-error" role="alert">{nameError}</p>{/if}
        <div class="destination-preview"><div><HardDrive size={18}/><span>{targetPath}</span></div>{#if preserveFolders}{#each selectedFolders.slice(0,2) as folder}<div class="preview-child"><Folder size={16}/><span>{folder.path}</span></div>{/each}{#if selectedFolders.length>2}<details class="preview-more"><summary>{selectedFolders.length-2} more folders</summary>{#each selectedFolders.slice(2) as folder}<div class="preview-child"><Folder size={16}/><span>{folder.path}</span></div>{/each}</details>{:else if !selectedFolders.length}<div class="preview-child"><FolderTree size={16}/><span>New phone folders</span></div>{/if}{/if}</div>
        <details class="more-settings"><summary>More options</summary>
          <label class="option"><span><strong>Create matching albums</strong><small>Photos and videos only</small></span><input class="you-switch" type="checkbox" role="switch" bind:checked={createAlbums} disabled={!!busy}/></label>
          {#if !existingRoot&&!reuseFolder}<label class="option"><span>Create a folder for this phone</span><input class="you-switch" type="checkbox" role="switch" bind:checked={createSubfolder} disabled={!!busy}/></label>{/if}
        </details>
      {:else}
        <div class="review-list">
          <div><span><strong>{selectedTypes}</strong><small>{selectedNames}</small><small>{setupMode==='instant'?'Upload only when you choose':includeExisting?'Existing and new items':'New items only'}</small></span><button class="edit-step" disabled={!!busy} onclick={()=>goStep(0,true)} aria-label="Edit what to back up">Edit</button></div>
          <div><span><strong>Save to</strong><small>{targetPath}</small></span><button class="edit-step" disabled={!!busy} onclick={()=>goStep(1,true)} aria-label="Edit destination">Edit</button></div>
          <div><span><strong>{preserveFolders?'Keep phone folders':'Combine files'}</strong><small>{createAlbums?'Matching albums on':'Matching albums off'}</small></span><button class="edit-step" disabled={!!busy} onclick={()=>goStep(2,true)} aria-label="Edit organization">Edit</button></div>
        </div>
        {#if setupMode==='automatic'}<label class="option"><span><strong>Wi-Fi only</strong><small>Unmetered connections</small></span><input class="you-switch" type="checkbox" role="switch" checked={constraints.includes('unmetered')} disabled={!!busy} onchange={event=>selectConstraint('unmetered',event.currentTarget.checked)}/></label>
        <details class="more-settings"><summary>More settings</summary>{#each [{id:'charging' as const,label:'Only while charging'},{id:'battery_not_low' as const,label:'Wait when battery is low'},{id:'storage_not_low' as const,label:'Wait when phone storage is low'}] as item}<label class="option"><span>{item.label}</span><input type="checkbox" checked={constraints.includes(item.id)} disabled={!!busy} onchange={event=>selectConstraint(item.id,event.currentTarget.checked)}/></label>{/each}</details>{:else}<p class="muted">Manual uploads use your current connection, including mobile data. Automatic backup stays {settings?.enabled?'on':'off'}.</p>{/if}
      {/if}
    </div>
    {#if view==='setup'&&step===0}
      <div class="selection-summary">
        <div aria-live="polite">
          {#if busy==='folders'}Loading folders…{:else}
            {sourceLabel} · {selectedCount.toLocaleString()} existing items available
            {#if !matchingBusy||wizardUploaded!==null}<FolderUploadStatus {otherAccount} total={selectedCount} uploaded={wizardUploaded} unavailable={!countReady||countUnavailable||!countLoading&&!matchingBusy}/>{/if}
          {/if}
        </div>
        <div class="setup-matching-status" role="status">
          {#if matchingBusy&&matching}
            <span>{matching.state==='waiting'?'Waiting to continue checking uploaded files.':'Checking uploaded files…'} {#if matchingCount('files checked')}{matchingCount('files checked')}.{/if}</span>
            {#if matching.total>0}<progress aria-label="Uploaded file check" value={matching.checked} max={matching.total}></progress>{/if}
          {/if}
        </div>
      </div>
    {/if}
    <footer>{#if view==='import'}<button class="primary" disabled={!!busy||!choice||(makeFolder&&!folderName.trim())} onclick={importPhotos}><Upload size={17}/>{busy==='import'?'Opening picker…':'Choose photos'}</button>{:else if step<3}<button class="primary" disabled={!!busy||!canContinue} onclick={nextStep} aria-label={returnToReview?'Review':'Next'} aria-describedby={view==='setup'&&step===1?'backup-next-path':undefined}><span class="next-label"><span>{returnToReview?'Review':'Next'}</span>{#if view==='setup'&&step===1}<small id="backup-next-path">{destinationPath||'Choose a storage or folder'}</small>{/if}</span><ArrowRight size={17}/></button>{:else}<button class="primary" disabled={!!busy} onclick={save}>{busy==='save'?'Setting up…':setupMode==='instant'?'Save upload settings':editing?'Save changes':'Enable backup'}<Check size={17}/></button>{/if}</footer>
  </div>
{/snippet}

<section class="device-backup" class:phone-options={section==='phone'} aria-label="Device backup">
  {#if showPageHeading}<header class="backup-page-heading"><button type="button" class="backup-back" aria-label="Back to Library" onclick={onBack}><ArrowLeft size={23}/></button><h1>Device backup</h1></header>{/if}
  {#if !native}
    <div class="surface empty"><HardDrive size={32}/><h2>Use the Android app</h2><p>Automatically back up photos and videos from your phone.</p></div>
  {:else}
    {#if error&&view!=='setup'&&!folderConfirm&&!confirmClear}<div class="error" role="alert">{error}</div>{/if}
    {#if folderRunning&&folderHidden&&folderConfirm}<div class="notice" role="status"><Upload size={18}/><span>Preparing {folderConfirm.folder.name}… {folderQueued.toLocaleString()} queued{folderProgress?` · ${folderProgress.checked.toLocaleString()} of ${folderProgress.total.toLocaleString()} checked`:''}</span><button class="secondary" onclick={()=>folderHidden=false}>Show</button><button class="secondary" disabled={folderSubmitting} onclick={cancelFolderCheck}>Cancel</button></div>{/if}
    {#if noticeText}<div class="notice" role="status"><Check size={18}/><span>{noticeText}</span></div>{/if}
    {#if matchingBusy&&matching}<div class="matching-progress" class:waiting={matching.state==='waiting'} role="status">
      <span class="matching-icon" aria-hidden="true"><RefreshCw size={20}/></span>
      <div><strong>{matching.state==='waiting'?'Waiting to continue checking uploaded files':'Checking uploaded files'}</strong>
        <p>{matchingCount('checked')?matchingCount('checked')+'. ':''}You can leave this screen; the check keeps going.</p>
        {#if matching.total>0}<progress aria-label="Uploaded file check" value={matching.checked} max={matching.total}></progress>{/if}
      </div>
    </div>{/if}
    {#if !loaded||!status}
      <div class="surface"><ContentSkeleton mode="rows" count={3} label="Loading device backup…"/></div>
    {:else if !ready}
      <div class="surface empty"><Smartphone size={32}/><h2>Update your Android app</h2><p>Install the latest app to use folder backup and album imports.</p></div>
    {:else if view==='home'||view==='setup'}
      {#if otherAccount}<div class="error" role="alert">{otherAccountText}<button disabled={!!busy} onclick={reconnect}>{busy==='connect'?'Reconnecting…':'Reconnect'}</button></div>{/if}
      {#if section==='backup'}
      {#if !configured}
        <div class="surface overview setup-card">
          <div class="device-heading"><span class="device-icon"><Smartphone size={26}/></span><div><h2>{phoneFolderName(userName)}</h2><span class:active={settings?.enabled&&!settings?.paused} class="status">{settings?.paused?'Transfers paused':settings?.enabled?'Automatic backup on':'Automatic backup off'}</span></div></div>
          <h3>{settings?.enabled?'Ready for new photos.':'Back up photos from this phone.'}</h3><p class="muted">Choose what to back up and where to save it. Review your choices before enabling automatic backup.</p>
          <button class="primary start" disabled={!!busy} bind:this={setupTrigger} onclick={()=>openSetup()}>Set up automatic backup<ArrowRight size={17}/></button>
        </div>
      {/if}
      {#if trackingVisible}
        <BackupTrackingCard {tracking} noun={batchNoun(tracking.total,settings?.mediaTypes?.length?settings.mediaTypes:['image','video'])} timeLeft={uploadLeft} detail={trackingDetail} announce={trackingProblem||waitingText} device={phoneFolderName(userName)} destination={configured?labelFor(settings?.destination):'openBacky'}>
          {#if tracking.mode==='auth'}<button class="primary" disabled={!!busy} onclick={reconnect}>{busy==='connect'?'Reconnecting…':'Reconnect'}</button>
          {:else if tracking.mode==='permission'}<button class="primary" disabled={!!busy} onclick={requestAccess}>Allow access</button><button class="secondary" disabled={!!busy} onclick={changeAccess}>Android settings</button>{/if}
          {#if counts?.failed}<button class="secondary" disabled={!!busy} onclick={retry}><RefreshCw size={16}/>Retry failed</button>{/if}
          {#if tracking.pending||settings?.paused}<button class="secondary" disabled={!!busy} onclick={pauseOrResume}>{settings?.paused?'Resume transfers':'Pause transfers'}</button>{/if}
        </BackupTrackingCard>
        {#if status.lastErrorCode&&tracking.mode!=='permission'&&tracking.mode!=='auth'}<div class="error" role="alert">{nativeErrorMessage(status.lastErrorCode)}</div>{/if}
        {#if pendingCount}
          <section class="surface transfers-card" aria-labelledby="backup-transfers-title">
            <div class="queue-tools"><h3 id="backup-transfers-title">Transfers</h3><button class="text-button" disabled={!!busy} onclick={()=>confirmClear=true}><Trash2 size={15}/>Clear queue</button></div>
            <BackupTransferSummary {counts} queuedBytes={status.queuedBytes} completeLabel={configured?'Backed up':'Imported'}/>
            {#if counts?.waiting||counts?.blocked||counts?.failed}<p class="muted queue-states">{counts.waiting} waiting · {counts.blocked} blocked · {counts.failed} failed</p>{/if}
            <p class="transfer-scope">Transfer totals include automatic and one-time uploads.</p>
            {#if queue.length}
              <ul class="backup-queue shared-backup-queue" aria-label="Waiting and uploading files">{#each queue as job,index (job.id)}<li><NativeUploadRow {job} {index} paused={!!settings?.paused} busy={!!busy} onRetry={retryJob} onCancel={cancelJob}/></li>{/each}</ul>
              {#if queueMore}<p class="queue-more">More files are still waiting.</p>{/if}
            {/if}
          </section>
        {/if}
      {/if}
      {#if configured}
        {#if !otherAccount}<BackupArrivals today={arrivals.today} history={arrivals.history} loaded={arrivalsLoaded}/>{/if}
        <section class="surface backup-settings" aria-labelledby="backup-settings-title">
          <div class="backed-up-head"><span class="backed-up-icon"><FolderTree size={20} aria-hidden="true"/></span><span><h2 id="backup-settings-title">What’s backed up</h2><small>{backupTypesLabel(settings?.mediaTypes||[])} from {savedSources} · {labelFor(settings?.destination)}</small></span><button class="secondary small" disabled={!!busy} bind:this={setupTrigger} onclick={()=>openSetup()} aria-label="Edit backup">Edit</button></div>
          <label class="backup-setting"><RefreshCw size={22}/><span>Automatic backup</span><input class="you-switch" type="checkbox" role="switch" checked={settings?.enabled} disabled={!!busy||status.stopped||!configured} onchange={toggleBackup}/></label>
          <fieldset class="backup-file-types"><legend>Back up</legend>{#each backupKinds as kind}<label><input type="checkbox" aria-label={'Back up '+kind.label.toLowerCase()} checked={settings?.mediaTypes.includes(kind.id)} disabled={!!busy||status.stopped||(kind.id==='document'&&!documentReady)||(settings?.mediaTypes.length===1&&settings.mediaTypes.includes(kind.id))} onchange={event=>toggleKind(kind.id,event)}/>{kind.label}</label>{/each}</fieldset>
          {#if settings?.mediaTypes.includes('document')}<button class="text-button document-folder-button" disabled={!!busy} onclick={addDocumentFolder}><Folder size={16}/>Choose document folder</button>{/if}
          <label class="backup-setting"><Wifi size={22}/><span>Wi-Fi only</span><input class="you-switch" type="checkbox" role="switch" checked={wifiOnly} disabled={!!busy||status.stopped} onchange={toggleWifi}/></label>
          {#if automaticAccessMissing||automaticLimitedAccess}<div class="permission-note"><p>{automaticAccessMissing?'Access to your selected photos and videos is needed.':'Only selected photos and videos can be backed up.'}</p>{#if automaticAccessMissing&&tracking.mode!=='permission'}<button class="secondary small" disabled={!!busy} onclick={requestAccess}>Allow access</button>{/if}</div>{/if}
        </section>
        <p class="last-run">{status.lastRunAt?'Last checked '+(relativeTime(status.lastRunAt)==='now'?'just now':relativeTime(status.lastRunAt)):'Not checked yet'}</p>
      {/if}
      {#if onCleanup}<div class="cleanup-row"><button type="button" class="cleanup-entry" aria-describedby="cleanup-entry-description" onclick={onCleanup}><span class="cleanup-icon"><Trash2 size={20} aria-hidden="true"/></span><span><strong>Free up phone space</strong><small id="cleanup-entry-description">Review backed-up files first</small></span>{#if cleanupSize}<em class="cleanup-size">{bytes(cleanupSize)}</em>{/if}<ChevronRight size={18} aria-hidden="true"/></button></div>{/if}
      {/if}
      {#if section==='phone'}
      <p class="phone-lede">{settings?.enabled?'Auto Backup uploads new photos and videos by itself. Come here to check what has not been uploaded yet, or to send something right now.':'Automatic backup is off, so nothing leaves this phone unless you send it from here.'}</p>
      <div class="phone-layout">
        <div class="phone-main">
          <section class="surface phone-summary" aria-labelledby="phone-summary-title">
            <h2 id="phone-summary-title">{phoneRemaining===null?'Photos and videos on this phone':phoneRemaining?`${phoneRemaining.toLocaleString()} ${phoneRemaining===1?'photo or video has':'photos and videos have'} not been uploaded yet`:'Every photo and video on this phone has been uploaded'}</h2>
            <p class="muted">{phoneRemaining===null?'See what has been uploaded and choose what to send.':phoneRemaining?(phoneUploaded?`The other ${phoneUploaded.toLocaleString()} ${phoneUploaded===1?'was':'were'} uploaded from this phone.`:'Nothing from this phone has been uploaded yet.'):`All ${phoneMedia.toLocaleString()} were uploaded from this phone.`}</p>
            <div class="actions">{#if phoneRemaining}<button class="primary" onclick={event=>onBrowse('',event.currentTarget,'not-backed-up')}>Review the {phoneRemaining.toLocaleString()}<ArrowRight size={17}/></button>{/if}<button class={phoneRemaining?'secondary':'primary'} onclick={event=>onBrowse('',event.currentTarget,'all')}>Browse everything on this phone</button></div>
          </section>
          <section class="surface phone-once" aria-labelledby="phone-once-title">
            <h2 id="phone-once-title">Send something once</h2><p class="muted">A one-time upload. It does not change what Auto Backup covers.</p>
            <button type="button" class="phone-row" onclick={event=>onAlbum(event.currentTarget)}><Images size={20} aria-hidden="true"/><span><strong>Pick photos and videos</strong><small>Opens your phone’s photo picker · up to 100 at a time</small></span><ChevronRight size={18} aria-hidden="true"/></button>
            {#if instantReady}
              <button type="button" class="phone-row" disabled={!!busy} onclick={event=>instant?chooseInstantFiles():openSetup('instant',event.currentTarget)}><FileUp size={20} aria-hidden="true"/><span><strong>{busy==='instant-files'?'Opening picker…':'Pick files'}</strong><small>{instant?'Documents, downloads and anything else in Files':'Choose where to save uploads first'}</small></span><ChevronRight size={18} aria-hidden="true"/></button>
              <button type="button" class="phone-row" disabled={!!busy} bind:this={instantTrigger} onclick={event=>openSetup('instant',event.currentTarget)}><HardDrive size={20} aria-hidden="true"/><span><strong>Saved to</strong><small>{instant?backupDestinationPath(instant.destination,folders,locations,managedName):'Not chosen yet'}</small></span><em>{instant?'Change':'Choose'}</em></button>
              {#if instant}{#if settings?.paused}<p class="guidance instant-condition">Transfers are paused. Resume transfers to start uploading.</p>{:else}<p class="instant-condition">Uses your current connection, including mobile data.</p>{/if}{/if}
            {:else}<p class="muted">Update your Android app to upload files or folders.</p>{/if}
          </section>
        </div>
        {#if instantReady}
        <section class="surface instant-backup">
          <h2 id="instant-backup-title">Phone folders</h2>
          {#if instant}
            <p class="muted">Send a whole folder, or open one to choose from it.</p>
            <!-- svelte-ignore a11y_no_noninteractive_tabindex (scroll region needs keyboard access) -->
            <div class="instant-folder-scroll" role="region" aria-labelledby="instant-backup-title" tabindex="0"><ul class="instant-folders" aria-label="Folders for instant backup">{#each instantFolders as folder}<li><Folder size={20}/><span><strong>{folder.name}</strong><small>{folder.path} · {selectedMediaCount([folder],null,instant.mediaTypes).toLocaleString()} files</small><FolderUploadStatus {otherAccount} total={selectedMediaCount([folder],null,instant.mediaTypes)} uploaded={folderUploaded(folder,instantCounts,instant.mediaTypes)} unavailable={!countReady||countUnavailable||!countLoading&&!matchingBusy}/><button class="text-button browse-folder" onclick={event=>onBrowse(folder.id,event.currentTarget,'all')}>Browse files</button></span><button class="secondary small" aria-label={'Upload '+folder.path} disabled={!!busy} onclick={()=>confirmFolder(folder)}>Upload</button></li>{/each}</ul></div>
            {#if !instantFolders.length}<p class="muted">No accessible files match your selected file types. Change the upload setup to pick other file types, or allow access.</p>{/if}
          {:else}
            <p class="muted">Choose where to save your uploads. You can use that destination again next time.</p>
            <button class="primary" disabled={!!busy} bind:this={instantSetupTrigger} onclick={event=>openSetup('instant',event.currentTarget)}>Set up uploads<ArrowRight size={17}/></button>
          {/if}
        </section>
        {/if}
      </div>
      {/if}
      {#if section==='backup'}<details class="backup-more" bind:open={moreOpen}><summary>More backup options</summary><div class="more-content">
        {#if configured||status.enrolled}
          <div class="surface settings"><div class="detail-content">
            <div class="access-row"><div><strong>Photo library access</strong><small>{status.permission.limitedAccess?'Selected photos and videos':status.permission.images==='full'&&status.permission.videos==='full'?'Photos and videos':status.permission.images==='full'?'Photos only':status.permission.videos==='full'?'Videos only':'Not allowed'}</small></div><button class="secondary small" disabled={!!busy} onclick={changeAccess}>Android settings</button></div>
            {#if status.permission.limitedAccess}<button class="secondary small" disabled={!!busy} onclick={requestAccess}>Select more photos</button>{/if}
            {#if configured}<div class="actions"><button class="secondary small" disabled={!!busy||!settings?.enabled} onclick={existing}>Back up existing media</button><button class="secondary small" disabled={!!busy||!settings?.enabled} onclick={scan}>Check for new media</button></div>
              <p class="muted backup-timing">openBacky schedules a background check about every 15 minutes. Power saving can pause backup even on Wi-Fi; turn it off for timely background uploads. Your connection and battery settings may also delay uploads. Wi-Fi only uses unmetered connections.</p>
            {/if}
            <details class="troubleshooting"><summary>Troubleshooting</summary><div class="actions"><button class="secondary small" disabled={!!busy} onclick={reconnect}>Reconnect device</button><button class="secondary small" disabled={!!busy} onclick={copyDiagnostics}>Copy diagnostics</button></div></details>
          </div></div>
        {:else}
          <p class="field-help">Set up automatic backup to connect this phone and see more backup options.</p>
        {/if}
      </div></details>{/if}
    {:else}
      {@render wizard()}
    {/if}
  {/if}
</section>
{#if view==='setup'}<AppDialog open label={setupMode==='instant'?'Upload setup':editing?'Edit backup':'Automatic backup'} className="backup-setup-dialog" flush dismissable={!busy} onOpenChange={open=>{if(!open)closeSetup();}} onOpenAutoFocus={event=>{event.preventDefault();void focusStep();}} onCloseAutoFocus={restoreSetupFocus}>{@render wizard()}</AppDialog>{/if}
<AppDialog open={confirmClear} label="Clear upload queue" className="backup-confirm-dialog" dismissable={!busy} onOpenChange={open=>{if(!open){confirmClear=false;error='';}}}>
  <h2>Clear the queue?</h2><p>Cancel {pendingCount.toLocaleString()} unfinished transfers, including uploads in progress. Phone files and completed backups are kept. An upload already finishing may complete.</p><p class="muted">Automatic backup stays {settings?.enabled?'on':'off'}. Use “On this phone” or “Back up existing media” to add cancelled files again.</p>
  {#if error}<p class="error" role="alert">{error}</p>{/if}<div class="actions confirm-actions"><button class="secondary" disabled={!!busy} onclick={()=>{confirmClear=false;error='';}}>Keep queue</button><button class="primary danger" disabled={!!busy} onclick={cancelUnfinished}>{busy==='cancel'?'Clearing…':'Clear queue'}</button></div>
</AppDialog>
<AppDialog open={!!folderConfirm&&!folderHidden} label="Confirm folder upload" className="backup-confirm-dialog" dismissable={!busy&&!folderSubmitting} onOpenChange={open=>{if(!open){if(folderRunning)folderHidden=true;else{folderConfirm=null;error='';}}}}>
  {#if folderConfirm}<h2>Upload {folderConfirm.folder.name}?</h2><p>{folderConfirm.count.toLocaleString()} files · {bytes(folderConfirm.size)}</p><div class="confirmation-route"><span>{folderConfirm.folder.path}</span><ArrowRight size={18}/><strong>{backupDestinationPath(folderConfirm.profile.destination,folders,locations,managedName)}</strong></div><p class="muted">{folderConfirm.profile.preserveFolders?'Keep phone folders.':'Combine files.'} Files already backed up here are skipped. {settings?.paused?'Transfers are paused. Resume them to start uploading.':'Uploads use your current connection, including mobile data.'}</p>{#if error}<p class="error" role="alert">{error}</p>{/if}<div aria-live="polite" class="folder-check-progress">{#if folderRunning}<p>{folderSubmitting?'Queuing this batch':folderProgress?folderStageText(folderProgress.stage):'Reading phone files'}…</p>{#if folderProgress}<p>{folderProgress.scanned.toLocaleString()} files found · {folderProgress.checked.toLocaleString()} checked · {folderQueued.toLocaleString()} queued</p><progress aria-label="Files checked" max={Math.max(1,folderProgress.total)} value={folderProgress.checked}></progress>{:else if folderQueued}<p>{folderQueued.toLocaleString()} queued while the phone scan continues</p>{/if}<p class="muted">Hide keeps preparing in the background. Cancel stops between batches; files already queued remain in Transfers.</p>{/if}</div><div class="actions"><button class="secondary" disabled={folderSubmitting||!!busy} onclick={cancelFolderCheck}>Cancel</button>{#if folderRunning}<button class="secondary" onclick={()=>folderHidden=true}>Hide</button>{/if}<button class="primary" disabled={!!busy||folderRunning} onclick={uploadFolder}><Upload size={17}/>{folderRunning?'Preparing…':'Upload folder'}</button></div>{/if}
</AppDialog>
<style>
  .folder-check-progress progress{width:100%;height:6px;accent-color:var(--accent)}
  .folder-check-progress p{margin:8px 0;font-variant-numeric:tabular-nums}
  .setup-matching-status:not(:empty){display:grid;gap:4px;margin-top:4px;font-variant-numeric:tabular-nums}
  .setup-matching-status progress{width:100%;height:6px;accent-color:var(--accent)}
  .matching-progress{display:grid;grid-template-columns:auto minmax(0,1fr);gap:12px;align-items:start;margin:0;padding:16px;border:0;border-radius:var(--radius-card);background:var(--tint);color:var(--ink);font-variant-numeric:tabular-nums}
  .matching-progress strong{display:block;font-size:1rem;font-weight:600;line-height:1.4}
  .matching-progress p{margin:2px 0 0;font-size:.875rem;line-height:1.5;max-width:65ch}
  .matching-progress progress{display:block;width:100%;height:6px;margin-top:10px;accent-color:var(--accent)}
  .matching-icon{display:grid;place-items:center;width:36px;height:36px;border-radius:50%;background:var(--surface);color:var(--accent)}
  @media (forced-colors:active){.matching-progress{border-color:CanvasText}}
  .device-backup.phone-options{max-width:1180px}.phone-options>:global(:not(.phone-layout)){max-width:640px}
  .phone-lede{margin:0;max-width:68ch;color:var(--muted);font-size:.9375rem;line-height:1.5}
  .phone-layout{display:grid;gap:20px;align-items:start;min-width:0}.phone-main{display:grid;gap:20px;min-width:0}
  @media(min-width:1100px){.phone-layout{grid-template-columns:minmax(0,1.35fr) minmax(300px,1fr);gap:28px}}
  .phone-layout .surface{padding:20px;border-radius:var(--radius-card);min-width:0}.phone-layout h2{font-size:1.0625rem;font-weight:600}.phone-layout h2+.muted{margin:4px 0 0;font-size:.875rem;line-height:1.5}
  .phone-summary h2{font-size:1.5rem;line-height:1.2;letter-spacing:-.025em;text-wrap:balance;font-variant-numeric:tabular-nums}.phone-summary h2+.muted{margin-top:8px;font-size:1rem}.phone-summary .actions{margin-top:20px;flex-wrap:wrap}
  .phone-once h2+.muted{margin-bottom:10px}
  .phone-row{display:flex;align-items:center;gap:12px;width:100%;min-height:56px;padding:10px 0;border:0;border-top:1px solid var(--line);border-radius:0;background:transparent;color:var(--ink);text-align:left;white-space:normal}
  .phone-row:hover:not(:disabled){background:var(--tint)}.phone-row:focus-visible{outline:2px solid var(--accent);outline-offset:-2px}
  .phone-row>span{flex:1;min-width:0;display:grid;gap:2px}.phone-row strong{font-size:.9375rem;font-weight:600}.phone-row small{color:var(--muted);font-size:.8125rem;font-weight:400;line-height:1.45;overflow-wrap:anywhere}
  .phone-row> :global(svg){flex:none;color:var(--accent)}.phone-row em{flex:none;color:var(--accent);font-size:.875rem;font-style:normal;font-weight:600}
  .phone-options .instant-condition{line-height:1.5;margin:10px 0 0}.phone-options .instant-folders{max-height:none;overflow:visible;margin-top:0}.instant-folder-scroll{max-height:min(45dvh,360px);margin-top:12px;overflow:auto;overscroll-behavior:contain;scrollbar-gutter:stable;scrollbar-color:var(--control) var(--surface)}.instant-folder-scroll:focus-visible{outline:2px solid var(--accent);outline-offset:2px}.phone-options .instant-folders li:first-child{border-top:0}.phone-options .instant-backup>.primary{margin-top:14px}
  .phone-options .instant-folders li{align-items:flex-start;gap:8px}.phone-options .instant-folders li:first-child{border-top:0}.phone-options .instant-folders li> :global(svg){margin-top:4px;width:18px;height:18px}.phone-options .instant-folders .browse-folder{justify-content:flex-start;text-align:left;padding:0;min-height:44px}.phone-options .instant-folders li>button{padding:8px 10px;margin-top:2px}

  .transfer-scope{margin:16px 0 8px;color:var(--muted);font-size:.8125rem}
  .folder-count{display:grid;gap:2px;text-align:right;flex:0 1 190px}.folder-count :global(.folder-upload-status){justify-content:flex-end}.browse-folder{justify-content:flex-start;padding:0;min-height:36px}.shared-backup-queue :global(.shared-transfer-item){width:100%}.shared-backup-queue li{display:block;padding:0;border:0}

  :global(.modal.sheet-portal.backup-confirm-dialog){position:fixed;top:50%;left:50%;right:auto;bottom:auto;translate:-50% -50%;z-index:var(--layer-dialog);width:calc(100vw - 40px);max-width:480px;max-height:calc(100dvh - 40px);overflow:auto}.confirm-actions{margin-top:20px;justify-content:flex-end}.confirm-actions .danger{background:var(--danger)!important;border-color:var(--danger)!important;color:var(--on-accent)!important}@media(max-width:720px){:global(.modal.sheet-portal.backup-confirm-dialog){top:auto;left:0;right:0;bottom:0;translate:none;width:100%;max-width:none;max-height:calc(100dvh - var(--safe-top,0px) - 12px)}}
  .queue-tools{display:flex;align-items:center;justify-content:space-between;gap:12px}.queue-tools h3{margin:0;font-size:.875rem}.queue-tools{margin:4px 0 2px}.text-button{display:inline-flex;align-items:center;justify-content:center;gap:6px;min-height:44px;padding:8px 4px;color:var(--ink);font-size:.8125rem;text-decoration:underline;text-underline-offset:3px}.text-button:hover{color:var(--accent)}.backup-file-types{display:flex;flex-wrap:wrap;gap:0 16px;padding:0 0 8px;margin:10px 0 0;border:0;border-bottom:1px solid var(--line)}.backup-file-types legend{font-size:.75rem;color:var(--muted);padding:0}.backup-file-types label{display:flex;align-items:center;gap:7px;min-height:44px;font-size:.8125rem}.document-folder-button{margin-top:4px}.document-access{margin-bottom:12px}.document-access p{margin:0 0 8px;font-size:.8125rem}.instant-backup{padding:16px}.instant-condition{display:flex;align-items:center;gap:7px;font-size:.75rem;color:var(--muted);margin:12px 0}.instant-folders{list-style:none;margin:14px 0 0;padding:0;max-height:360px;overflow:auto;overscroll-behavior:contain}.instant-folders li{display:flex;align-items:center;gap:10px;padding:12px 0;border-top:1px solid var(--line)}.instant-folders li>span{flex:1;min-width:0;display:grid;gap:2px}.instant-folders strong{font-size:.875rem;font-weight:600;overflow-wrap:anywhere}.instant-folders small{overflow-wrap:anywhere}.instant-folders :global(svg){flex:none}.instant-folders button{flex:none;min-height:44px}.confirmation-route{display:grid;gap:8px;overflow-wrap:anywhere;padding:12px 0;font-size:.875rem}
  .sr-only{position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap;border:0}

  :global(.modal.sheet-portal.backup-setup-dialog){position:fixed;top:50%;left:50%;right:auto;bottom:auto;translate:-50% -50%;z-index:var(--layer-dialog);width:calc(100vw - 48px);max-width:640px;height:min(720px,calc(100dvh - 48px));max-height:calc(100dvh - 48px);padding:0!important;overflow:hidden}
  :global(.modal.backup-setup-dialog)::before{display:none!important}
  /* AppDialog's flush mode fills the sheet with the wizard as one frame under the grip. */
  .wizard.setup-wizard{display:flex;flex-direction:column;min-height:0;border:0}
  /* On phones the grip sits right above the header. */
  @media(max-width:720px){.setup-wizard .wizard-header{padding-top:4px}}
  .setup-wizard .wizard-header,.setup-wizard .steps,.setup-wizard .selection-summary,.setup-wizard footer{flex:none}
  .setup-wizard .wizard-body{flex:1;min-height:0;overflow-y:auto;overscroll-behavior:contain}.setup-wizard h2:focus{outline:none}
  .setup-wizard footer{position:static;padding-bottom:calc(20px + var(--safe-bottom,0px))}
  .wizard-close{flex:none;width:44px;height:44px}
  @media(max-width:1023px){
    :global(.modal.sheet-portal.backup-setup-dialog){top:auto;left:0;right:0;bottom:0;translate:none;width:100%;max-width:none!important;height:min(760px,calc(100dvh - var(--safe-top,0px) - 12px));max-height:calc(100dvh - var(--safe-top,0px) - 12px)!important;border-radius:var(--radius-sheet) var(--radius-sheet) 0 0!important}
  }

  .backup-page-heading{display:flex;align-items:center;gap:10px;margin-bottom:2px}.backup-page-heading h1{font-size:1.3rem;letter-spacing:-.45px;line-height:1.25}.backup-back{display:grid;place-items:center;width:24px;min-height:36px;padding:0;color:var(--ink)}
  .backup-settings{padding:8px 20px 12px}.backup-settings h2{font-size:1rem;margin:0}.backup-setting{display:flex;align-items:center;gap:13px;min-height:52px;margin:0;border-bottom:1px solid var(--line);cursor:pointer;font-size:.9375rem}.backup-setting:last-of-type{border-bottom:0}.backup-setting>span{flex:1;min-width:0}.backup-setting>:global(svg){flex:none;color:var(--accent)}.backup-setting input[type=checkbox]:not([role=switch]){appearance:none;position:relative;width:21px;height:21px;border:1px solid var(--line);border-radius:5px;background:var(--surface-raised)!important}.backup-setting input[type=checkbox]:not([role=switch]):checked{background:var(--accent)!important;border-color:var(--accent)}.backup-setting input[type=checkbox]:not([role=switch]):checked::after{content:'';position:absolute;left:6px;top:3px;width:5px;height:10px;border:solid var(--ink);border-width:0 2px 2px 0;transform:rotate(45deg)}
  .permission-note{padding:10px 0}.permission-note p{margin:0 0 8px;font-size:.78rem;color:var(--muted)}
  .backup-more>summary{min-height:44px;font-size:.875rem;color:var(--muted);padding:0 4px;align-content:center}.more-content{display:grid;gap:12px;padding-top:10px}.last-run{margin:-6px 4px 0;color:var(--muted);font-size:.8125rem}
  .backup-queue{list-style:none;margin:0 0 14px;padding:0;max-height:min(42vh,360px);overflow:auto;overscroll-behavior:contain}.backup-queue li{display:flex;align-items:center;gap:10px;padding:10px 0;border-bottom:1px solid var(--line)}.backup-queue li:last-child{border-bottom:0}.backup-queue :global(.icon-button){flex:none;width:44px;height:44px;min-height:44px;padding:0}.queue-more{margin:0 0 12px;color:var(--muted);font-size:.75rem}

  .device-backup{max-width:640px;display:grid;gap:16px;padding-bottom:24px;min-width:0}
  .surface{border:0;border-radius:var(--radius-card);background:var(--surface);box-shadow:0 0 0 1px var(--line);overflow:hidden}
  .overview{padding:20px}.empty{padding:24px}.empty{display:grid;justify-items:center;text-align:center;gap:12px}
  h2{margin:0;font-size:1.125rem;font-weight:650;letter-spacing:-.01em}h3{font-size:var(--type-heading);font-weight:650;margin:24px 0 8px}p{font-size:.875rem;line-height:1.6}
  .muted,small{color:var(--muted)}small{font-size:.75rem;line-height:1.5}.muted{margin:8px 0 16px}
  .device-heading{display:flex;gap:13px;align-items:center}.device-heading>div{min-width:0}.device-heading h2{overflow-wrap:anywhere}.device-icon{display:grid;place-items:center;flex-shrink:0;width:48px;height:48px;border-radius:var(--radius-well);background:var(--tint);color:var(--accent)}
  .status{display:inline-flex;align-items:center;gap:7px;font-size:.75rem;color:var(--muted);margin-top:5px}.status::before{content:"";width:8px;height:8px;flex:none;border-radius:50%;background:var(--muted)}.status.active::before{background:var(--accent)}
  .start{margin-top:8px}.actions{display:flex;flex-wrap:wrap;gap:8px}.actions button{min-height:42px}.backup-timing{font-size:.8125rem;margin:14px 0 0}


  .detail-content{padding:0 16px 16px}summary{cursor:pointer;font-size:.875rem;min-height:44px}summary::marker{color:var(--muted)}
  .access-row{display:flex;align-items:center;justify-content:space-between;gap:12px;margin:14px 0 20px}.access-row>div{display:grid;gap:5px}.access-row strong{font-size:.8125rem}.troubleshooting{border-top:1px solid var(--line);margin-top:20px;padding-top:12px}.troubleshooting .actions{padding-top:4px}
  .wizard{overflow:clip}
  .wizard-header{display:flex;align-items:center;gap:12px;padding:16px 20px}.wizard-header>span{flex:1;font-size:1.125rem;font-weight:650}.back{width:44px;min-height:44px;padding:10px}
  .steps{display:flex;list-style:none;gap:6px;margin:0;padding:4px 24px 0}.steps li{display:flex;gap:6px;align-items:center;flex:1;min-width:0;padding:12px 0;border-top:4px solid var(--line);font-size:.8125rem;color:var(--muted)}.steps li.current{border-color:var(--signal);color:var(--ink);font-weight:650}.steps li.done{border-color:var(--accent);color:var(--ink)}.steps li>span{flex:none;font-size:max(10.5px,.6875rem);width:20px;height:20px;border-radius:50%;box-shadow:inset 0 0 0 1.5px var(--control);display:grid;place-items:center}.steps li.done>span{background:var(--accent);box-shadow:none;color:var(--on-accent)}.steps li.current>span{background:var(--signal);box-shadow:inset 0 0 0 1.5px var(--on-signal);color:var(--on-signal)}
  .wizard-body{padding:26px 24px 18px}.wizard-body h2{font-size:1.5rem;font-weight:700;letter-spacing:-.015em;margin-bottom:20px}.wizard-body .intro{margin-top:-10px}.setup-wizard small{font-size:.8125rem}.setup-wizard .option,.setup-wizard .local-folder{font-size:.875rem}.media-types{display:flex;flex-wrap:wrap;gap:8px;margin-bottom:20px}.media-types label{display:flex;align-items:center;gap:8px;padding:10px 16px;border:1.5px solid var(--control);border-radius:var(--radius-pill);min-height:44px;font-size:.9375rem;font-weight:600;cursor:pointer}
  input[type=checkbox]{width:19px;height:19px;min-height:19px;padding:0;flex:0 0 auto;margin:0;accent-color:var(--accent);cursor:pointer}.option{display:flex;align-items:center;justify-content:space-between;gap:16px;min-height:64px;padding:14px 0;border-bottom:1px solid var(--line);font-size:.8125rem}.option>span{display:grid;gap:5px}.option strong{font-weight:550}.option small{max-width:340px}.all-folders{margin-bottom:4px}
  .folder-list{max-height:none;overflow:visible}.local-folder{display:flex;align-items:center;gap:12px;min-height:68px;border-bottom:1px solid var(--line);padding:10px 2px;font-size:.8125rem}.local-folder>:global(svg){color:var(--muted);flex-shrink:0}.local-folder>span{flex:1;min-width:0;display:grid;gap:3px}.local-folder strong{font-weight:500}.local-folder>span small{overflow-wrap:anywhere}.selection-summary{font-size:.875rem;line-height:1.5;color:var(--muted);margin:0;padding:10px 24px;background:var(--tint)}
  .guidance{padding:16px;background:var(--gold-wash);border-radius:var(--radius-field);margin-bottom:14px}.guidance p{margin:0 0 10px;font-size:.8125rem}
  .destination{border:1px solid var(--line);border-radius:var(--radius-field);overflow:hidden;margin-bottom:10px}.destination summary{list-style:none;display:flex;align-items:center;gap:12px;padding:14px 16px}.destination summary::-webkit-details-marker{display:none}.destination summary>span{display:grid;gap:6px;flex:1;min-width:0}.destination summary strong{display:flex;gap:8px;align-items:center;font-size:.875rem;overflow-wrap:anywhere}.destination[open] summary{border-bottom:1px solid var(--line)}
  .destination[open]{position:relative;z-index:3}
  .folder-name{display:grid;gap:8px;font-size:.75rem;margin:18px 0}.folder-name input{width:100%;font-size:max(16px,1rem);min-height:46px;padding:11px 14px;border-radius:var(--radius-field)}.destination-preview{display:grid;gap:11px;padding:16px;margin-top:20px;background:var(--tint);border-radius:var(--radius-field)}.destination-preview>small{font-size:.8125rem}.destination-preview>div{display:flex;gap:8px;align-items:center;font-size:.8125rem;overflow-wrap:anywhere}.destination-preview :global(svg){flex-shrink:0;color:var(--muted)}.preview-child{padding-left:24px;color:var(--muted)}
  .more-settings{padding-top:16px}.more-settings summary{color:var(--muted)}
  footer{position:sticky;bottom:0;z-index:2;background:var(--surface);border-top:1px solid var(--line);display:flex;justify-content:flex-end;padding:16px 24px 20px}footer button{min-width:140px;min-height:46px;justify-content:center}.notice{display:flex;gap:10px;align-items:flex-start;border:0;border-radius:var(--radius-field);background:var(--tint);padding:14px 18px;font-size:.875rem}.notice>:global(svg){flex-shrink:0;color:var(--accent)}.error{margin:0;padding:14px 18px;border-radius:var(--radius-field);font-size:.875rem}
  button:focus-visible,summary:focus-visible,input:focus-visible{outline:2px solid var(--accent);outline-offset:3px}
  @media(max-width:720px){footer{bottom:calc(68px + env(safe-area-inset-bottom,0px))}}
  @media(max-width:480px){.overview,.empty{padding:16px}.wizard-header{padding:16px}.wizard-body{padding:22px 18px 12px}.steps{padding:0 18px;gap:8px}.detail-content{padding:0 18px 18px}footer{padding:16px 18px 20px}footer button{width:100%}.wizard-header>span{font-size:.875rem}.device-heading h2{font-size:1.025rem}.selection-summary{padding:9px 18px}}
  .media-types label.selected{border-color:var(--accent);background:var(--tint);color:var(--accent)}
  .next-label{display:grid;justify-items:center;min-width:0;line-height:1.2}
  .next-label small{max-width:100%;color:inherit;overflow:hidden;font-size:.75rem;font-weight:500;opacity:.88;white-space:nowrap;text-overflow:ellipsis}
  .organization{display:grid;gap:10px}.organization label{display:flex;align-items:center;gap:12px;min-height:68px;padding:14px 16px;border:1.5px solid var(--line);border-radius:var(--radius-field);cursor:pointer}.organization label.selected{border-color:var(--accent);background:var(--tint)}.organization label> :global(svg){color:var(--accent);flex:none}.organization label>span{flex:1;display:grid;gap:4px;font-size:.875rem}.organization label strong{font-weight:550}.organization input{width:20px;height:20px;min-height:20px;padding:0;margin:0;accent-color:var(--accent);flex:none}
  .field-error{margin:-8px 0 16px;font-size:.8125rem;color:var(--danger)}.option>span{min-width:0}.destination-preview span{min-width:0}.preview-more>summary{padding-left:24px;font-size:.8125rem}.preview-more .preview-child{display:flex;gap:8px;font-size:.8125rem;overflow-wrap:anywhere;margin-top:10px}
  .review-list>div{display:flex;align-items:flex-start;gap:16px;padding:16px 0;border-bottom:1px solid var(--line)}.review-list>div:first-child{padding-top:0}.review-list>div>span{flex:1;min-width:0;display:grid;gap:5px;overflow-wrap:anywhere}.review-list strong{font-size:.875rem;font-weight:550}.edit-step{min-width:44px;min-height:44px;padding:0 14px;border-radius:var(--radius-pill);background:var(--tint);color:var(--accent);font-size:.875rem;font-weight:600}
  .setup-card .start{margin-top:4px}
  .transfers-card{padding:16px 20px}.transfers-card .queue-tools h3{font-size:1rem;font-weight:650}.transfers-card .transfer-scope{margin:10px 0 4px}.queue-states{margin:8px 0 0}
  .transfers-card :global(.transfer-counts){margin-top:6px}
  .backed-up-head{display:flex;align-items:center;gap:12px;padding:12px 0;border-bottom:1px solid var(--line)}.backed-up-head>span:nth-child(2){flex:1;min-width:0;display:grid;gap:3px}.backed-up-head small{font-size:.8125rem;overflow-wrap:anywhere}
  .backed-up-icon{display:grid;place-items:center;flex:none;width:40px;height:40px;border-radius:var(--radius-well);background:var(--tint);color:var(--accent)}
  .cleanup-row{display:grid}.cleanup-entry{display:flex;align-items:center;gap:12px;width:100%;min-height:64px;padding:12px 16px;border:0;border-radius:var(--radius-card);background:var(--surface);box-shadow:0 0 0 1px var(--line);color:var(--ink);text-align:left;white-space:normal;cursor:pointer}
  .cleanup-entry:hover{background:var(--tint)}.cleanup-entry>span:nth-child(2){display:grid;gap:3px;flex:1;min-width:0}.cleanup-entry strong{font-size:.9375rem;font-weight:600}.cleanup-entry small{font-size:.8125rem;color:var(--muted)}.cleanup-entry> :global(svg){flex:none;color:var(--muted)}
  .cleanup-icon{display:grid;place-items:center;flex:none;width:40px;height:40px;border-radius:var(--radius-well);background:var(--tint);color:var(--accent)}
  .cleanup-size{flex:none;padding:3px 10px;border-radius:var(--radius-pill);background:var(--tint);color:var(--accent);font-size:.8125rem;font-style:normal;font-weight:650}
</style>
