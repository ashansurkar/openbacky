<script module lang="ts">
  export type DeviceFilter='all'|'not-backed-up'|'backed-up';
</script>
<script lang="ts">
  import {onMount,tick} from 'svelte';
  import {Check,Folder,Info,MoreHorizontal,RefreshCw,Search,Trash2,Upload,X} from '@lucide/svelte';
  import AppDialog from './AppDialog.svelte';
  import Dropdown from './Dropdown.svelte';
  import DestinationTree,{type DestinationFolder,type DestinationLocation} from './DestinationTree.svelte';
  import {rememberRecentDestination} from './upload-preference';
  import DeviceMediaThumbnail from './DeviceMediaThumbnail.svelte';
  import {createDeviceThumbnailLoader} from './device-thumbnails';
  import MediaCard from './MediaCard.svelte';
  import MediaViewer from './MediaViewer.svelte';
  import {phoneEntry} from './phone-timeline';
  import {mediaDragSelect} from './drag-select';
  import DeviceUploadHint from './DeviceUploadHint.svelte';
  import {bytes} from './api';
  import {NativeSync,nativeCaughtMessage,enrollNativeDevice,listenNativeSyncStatus} from './native-sync';
  import {backupFolderError,destinationValue,phoneFolderName} from './device-backup-setup';
  import {ownApi as requestAccountApi,ownsDevice as checkOwnsDevice,verifyDeviceMedia as checkDeviceMedia,nativeMissing,pendingDeviceMedia,selectionOf,unconfirmedCount,sameRevision,findDeviceCopies,deviceCopyDigests,recoverDeviceBackups,deviceMediaEntry,type DeviceCopyCandidate,type VerifiedDeviceMedia} from './device-library';
  import type {Capabilities,DeviceMediaSelection,DeviceMediaSort,LocalMediaFolder,SyncDestination,SyncStatus} from './native-sync-contract';
  export let userId:string;
  export let userName='';
  export let onCount:(count:number)=>void=()=>{};
  export let folderFilter='';
  export let initialFilter:DeviceFilter='all';
  let lastFolderFilter='';
  $: if(folderFilter!==lastFolderFilter){lastFolderFilter=folderFilter;changeFolder(folderFilter);}
  type Pending={sessionId:string;origin:string;items:DeviceMediaSelection[]};
  const labels={'backed-up':'Uploaded','not-backed-up':'Not uploaded',uploading:'Uploading or waiting',failed:'Upload failed',unknown:'Backup status unavailable',checking:'Checking backup…'};
  let capabilities:Capabilities|null=null,status:SyncStatus|null=null,items:VerifiedDeviceMedia[]=[],folders:LocalMediaFolder[]=[];
  let selected=new Set<string>(),folder='',search='',filter:DeviceFilter=initialFilter,sort:DeviceMediaSort='newest',cursor:string|null=null,total=0,limited=false,loading=true,busy=false,error='',notice='',owned=false;
  let matchItem:VerifiedDeviceMedia|null=null,matches:DeviceCopyCandidate[]=[],compareProgress=0;
  let detailItem:VerifiedDeviceMedia|null=null,viewing:VerifiedDeviceMedia|null=null;
  let selecting=false,mediaScroll:HTMLDivElement,selectionActions:HTMLDivElement;
  let dialog:'upload'|'trash'|'matches'|'details'|null=null,actionItems:VerifiedDeviceMedia[]=[],uploadAndTrash=false,trashItems:VerifiedDeviceMedia[]=[];
  let destinations:DestinationLocation[]=[],destinationFolders:DestinationFolder[]=[],choice='',choicePath='',preserveFolders=true,createAlbums=false,makeFolder=false,folderName='';
  let pending:Pending|null=null,checking=false,mounted=false,request=0,menuId='',refreshNeeded=false;
  let actionSessionId:string|null=null,folderSessionId:string|null=null,folderRequest=0,foldersReady=false;
  const recoveryChecked=new Set<string>();
  let recoveryContext='';
  const work=new AbortController();
  let verification:AbortController|null=null;
  const thumbnails=createDeviceThumbnailLoader(input=>NativeSync.deviceThumbnail(input));
  function assertActive(){if(!mounted)throw new Error('This device view closed. Select files again before continuing.');}
  async function ownApi(path:string,method='GET',body?:unknown){assertActive();const result=await requestAccountApi(path,method,body,work.signal);assertActive();return result;}
  async function ownsDevice(page:Parameters<typeof checkOwnsDevice>[0]){assertActive();const result=await checkOwnsDevice(page,work.signal);assertActive();return result;}
  async function verifyDeviceMedia(media:Parameters<typeof checkDeviceMedia>[0],account:boolean){assertActive();const result=await checkDeviceMedia(media,account,work.signal);assertActive();return result;}
  $: visible=items.filter(item=>filter==='all'||(filter==='backed-up'?item.backupState==='backed-up':item.backupState!=='backed-up'));
  $: viewerItems=visible.filter(item=>item.kind==='image'&&capabilities?.devicePhotoOriginal||item.kind==='video'&&capabilities?.deviceVideoPlayback);
  $: viewerIndex=viewing?viewerItems.findIndex(item=>sameRevision(item,viewing!)):-1;
  $: viewerCopy=owned&&viewing?.backupState==='backed-up'?(viewing.verifiedBackup?.entryId||viewing.cachedStatus?.entryId):null;
  $: viewerEntry=viewing?{...phoneEntry(viewing),...(viewerCopy?{id:viewerCopy,created:undefined}:{})}:null;
  $: availableFolders=filter==='not-backed-up'?foldersWithRemainingFiles(folders,items,owned):folders;
  $: if(filter==='not-backed-up'&&folder&&foldersReady&&!loading&&!verification&&!availableFolders.some(item=>item.id===folder))changeFolder('');
  $: selection=items.filter(item=>selected.has(item.id));
  $: unconfirmed=unconfirmedCount(trashItems);
  $: nameError=makeFolder?backupFolderError(folderName):'';
  const pendingKey='openbacky.device-cleanup.'+userId;
  function savePending(){try{if(pending)localStorage.setItem(pendingKey,JSON.stringify(pending));else localStorage.removeItem(pendingKey);}catch{}}
  function restorePending(){try{const value=JSON.parse(localStorage.getItem(pendingKey)||'null');if(value&&typeof value.sessionId==='string'&&typeof value.origin==='string'&&Array.isArray(value.items)&&value.items.length<=100&&value.items.every((item:DeviceMediaSelection)=>typeof item.id==='string'&&typeof item.revision==='string'))pending=value;}catch{}}
  function foldersWithRemainingFiles(folders:LocalMediaFolder[],items:VerifiedDeviceMedia[],owned:boolean){
    const remaining=new Set<string>(),verified=new Map<string,number>();
    for(const item of items){
      if(item.backupState!=='backed-up')remaining.add(item.folderId);
      else if(item.verifiedBackup)verified.set(item.folderId,(verified.get(item.folderId)??0)+1);
    }
    return folders.filter(folder=>{
      const count=folder.images+folder.videos;
      const cached=owned&&folder.uploaded?folder.uploaded.images+folder.uploaded.videos:0;
      return count>0&&(remaining.has(folder.id)||Math.max(verified.get(folder.id)??0,cached)<count);
    });
  }
  async function refreshFolders(){
    const token=++folderRequest;
    const query=filter==='not-backed-up'&&folderSessionId&&capabilities?.deviceStatusCache?
      {cacheAccountId:userId,deviceSessionId:folderSessionId}:undefined;
    const result=await NativeSync.listMediaFolders(query).catch(()=>null);
    if(result&&mounted&&token===folderRequest){folders=result.folders;foldersReady=true;}
  }
  function changeFolder(next:string){folder=next;selected=new Set();if(mounted)void refresh();}
  function changeStatusFilter(next:DeviceFilter){filter=next;if(next==='not-backed-up')void refreshFolders();}
  const statusFilters:[DeviceFilter,string][]=[['all','All'],['not-backed-up','Not uploaded'],['backed-up','Uploaded']];
  function statusFilterKey(event:KeyboardEvent){
    const step=event.key==='ArrowRight'||event.key==='ArrowDown'?1:event.key==='ArrowLeft'||event.key==='ArrowUp'?-1:0;if(!step)return;
    event.preventDefault();const index=(statusFilters.findIndex(([value])=>value===filter)+step+statusFilters.length)%statusFilters.length;
    changeStatusFilter(statusFilters[index][0]);void tick().then(()=>(event.currentTarget as HTMLElement|null)?.querySelector<HTMLButtonElement>('[aria-checked="true"]')?.focus());
  }
  function changeSort(next:DeviceMediaSort){sort=next;selected=new Set();void refresh();}
  async function refresh(more=false,loaded=false){
    if(!capabilities?.deviceLibrary)return;
    if(!more&&!loaded)recoveryChecked.clear();
    const token=++request;verification?.abort();const controller=new AbortController();verification=controller;
    const abort=()=>controller.abort();work.signal.addEventListener('abort',abort,{once:true});
    loading=true;error='';
    let folderCountsChanged=false;
    try{
      // Recheck every loaded card without returning a paginated gallery to its first page.
      const ids=loaded?items.map(item=>item.id):[];
      const page=await NativeSync.listDeviceMedia(ids.length?{ids:ids.slice(0,100),limit:100,cacheAccountId:userId}:{limit:50,cursor:more?cursor:null,folder,search,sort,cacheAccountId:userId});
      for(let offset=100;offset<ids.length;offset+=100){
        if(!mounted||token!==request)return;
        const next=await NativeSync.listDeviceMedia({ids:ids.slice(offset,offset+100),limit:100,cacheAccountId:userId});
        if(next.deviceSessionId!==page.deviceSessionId||next.origin!==page.origin)throw new Error('Your device connection changed. Refresh This device.');
        page.items.push(...next.items);
      }
      if(!mounted||token!==request)return;
      // ID lookups return newest first. Keep the active order when rechecking backup status.
      if(ids.length){
        const latest=new Map(page.items.map(item=>[item.id,item]));
        if(items.some(item=>!latest.has(item.id)||(sort!=='newest'&&latest.get(item.id)?.size!==item.size))){await refresh();return;}
        page.items=ids.map(id=>latest.get(id)!);
      }
      const local=pendingDeviceMedia(page.items);
      items=more?[...items,...local.filter(item=>!items.some(previous=>previous.id===item.id))]:local;
      loading=false;
      if(!ids.length){cursor=page.nextCursor;total=page.total;onCount(page.deviceTotal??total);}limited=page.limitedAccess;
      selected=new Set([...selected].filter(id=>items.some(item=>item.id===id)));
      if(menuId&&!items.some(item=>item.id===menuId))menuId='';
      const account=await checkOwnsDevice(page,controller.signal).catch(()=>false);
      if(!mounted||token!==request)return;owned=account;
      folderSessionId=account?page.deviceSessionId:null;
      if(!more&&(!loaded||filter==='not-backed-up'))void refreshFolders();
      // Resume unfinished checks even when an earlier card already displays a cached tick.
      const toCheck=more?[...page.items,...items.filter(item=>!item.verifiedBackup&&!page.items.some(current=>current.id===item.id))]:page.items;
      const applyBatch=(batch:VerifiedDeviceMedia[])=>{
        if(!mounted||token!==request)return;
        const checked=new Map(batch.map(item=>[item.id,item]));
        items=items.map(item=>{const updated=checked.get(item.id);return updated&&sameRevision(item,updated)?updated:item;});
      };
      const cacheStatuses=async(batch:VerifiedDeviceMedia[])=>{
        if(!capabilities?.deviceStatusCache||!account||controller.signal.aborted||!mounted||token!==request)return;
        const hints=batch.filter(item=>item.backupState==='backed-up'&&item.verifiedBackup||item.backupState==='not-backed-up');
        for(let offset=0;offset<hints.length;offset+=100){
          if(controller.signal.aborted||!mounted||token!==request)return;
          const chunk=hints.slice(offset,offset+100);
          const stored=await NativeSync.cacheDeviceMediaStatus({accountId:userId,origin:page.origin!,deviceSessionId:page.deviceSessionId!,
            items:chunk.map(item=>({...selectionOf(item),state:item.backupState as 'backed-up'|'not-backed-up',entryId:item.verifiedBackup?.entryId||null}))}).catch(()=>null);
          if(stored?.status==='accepted')folderCountsChanged||=chunk.some(item=>(item.cachedStatus?.state==='backed-up')!==(item.backupState==='backed-up'));
        }
      };
      const verified=await checkDeviceMedia(toCheck,account,controller.signal,applyBatch);
      await cacheStatuses(verified.filter(item=>item.verifiedBackup));
      // A reinstall, a rebuilt media index or an older upload can leave no current receipt.
      // Recover it from identical bytes while browsing, without queuing another upload.
      const context=JSON.stringify([page.deviceSessionId,page.origin,status?.counts.complete]);
      if(context!==recoveryContext){recoveryChecked.clear();recoveryContext=context;}
      const key=(item:VerifiedDeviceMedia)=>JSON.stringify([item.id,item.revision]);
      const missing=account?verified.filter(item=>item.backupState==='not-backed-up'&&!nativeMissing(item)&&!recoveryChecked.has(key(item))):[];
      if(missing.length){
        applyBatch(missing.map(item=>({...item,backupState:item.cachedStatus?.state==='not-backed-up'?'not-backed-up':'checking'})));
        try{
          const recovered=await recoverDeviceBackups(missing,async(item,candidate,digests)=>{
            if(!mounted||token!==request||controller.signal.aborted)throw new Error('Backup check cancelled.');
            const result=await NativeSync.verifyDeviceCopy({items:[selectionOf(item)],entryId:candidate.id,
              destination:{connectorId:candidate.connector_id,parentId:candidate.parent},deviceSessionId:page.deviceSessionId!,digests});
            return result.verified;
          },controller.signal,undefined,{preferredDestination:status?.settings.destination,onRecovered:async original=>{
            if(!mounted||token!==request||controller.signal.aborted)throw new Error('Backup check cancelled.');
            const current=await NativeSync.listDeviceMedia({ids:[original.id],limit:1});
            if(current.items.length!==1||!sameRevision(original,current.items[0]))throw new Error('A device file changed. Refresh This device.');
            if(current.deviceSessionId!==page.deviceSessionId||current.origin!==page.origin)throw new Error('Your device connection changed. Refresh This device.');
            const checked=await checkDeviceMedia(current.items,account,controller.signal,applyBatch);
            await cacheStatuses(checked);
          }});
          if(!mounted||token!==request||controller.signal.aborted)return;
          for(const item of missing)recoveryChecked.add(key(item));
          const unmatched=missing.filter(item=>!recovered.has(item.id));
          applyBatch(unmatched);await cacheStatuses(unmatched);
        }catch(reason){
          // An unavailable comparison must never turn into a confirmed upload badge.
          applyBatch(missing.filter(item=>!items.some(current=>sameRevision(item,current)&&current.verifiedBackup)).map(item=>({...item,backupState:'unknown',verifiedBackup:null})));
          if(!controller.signal.aborted)throw reason;
        }
      }
    }catch(reason){if(token===request&&!controller.signal.aborted)error=nativeCaughtMessage(reason);}finally{
      work.signal.removeEventListener('abort',abort);
      if(verification===controller)verification=null;
      if(token===request){
        loading=false;
        if(folderCountsChanged&&filter==='not-backed-up'&&!controller.signal.aborted)void refreshFolders();
      }
    }
  }
  async function access(settings=false){busy=true;error='';try{if(settings)await NativeSync.openMediaAccessSettings();else await NativeSync.requestMediaAccess({images:true,videos:true});await refresh();}catch(reason){error=nativeCaughtMessage(reason);}finally{busy=false;}}
  function toggle(item:VerifiedDeviceMedia){const next=new Set(selected);if(next.has(item.id))next.delete(item.id);else if(next.size<100)next.add(item.id);else notice='You can select up to 100 files.';selected=next;}
  // Drag across tiles to select them, as in Photos.
  const dragSelect=mediaDragSelect({order:()=>visible.map(item=>item.id),selected:()=>selected,apply:next=>selected=next,limit:100,onLimit:()=>notice='You can select up to 100 files.'});
  async function selectLoaded(){selected=new Set(visible.slice(0,100).map(item=>item.id));await tick();selectionActions?.scrollIntoView({block:'nearest',behavior:'instant'});}
  async function preview(item:VerifiedDeviceMedia){
    if(status?.enrolled&&viewerItems.includes(item)){viewing=item;return;}
    try{await NativeSync.openDeviceMedia({items:[selectionOf(item)]});}catch(reason){error=nativeCaughtMessage(reason);}
  }
  async function nextItem(){
    const current=viewing;if(!current||viewerIndex<0)return;
    while(!viewerItems[viewerIndex+1]&&cursor&&viewing===current){
      const before=cursor;await refresh(true);await tick();if(before===cursor)break;
    }
    if(viewing===current&&viewerIndex>=0&&viewerItems[viewerIndex+1])viewing=viewerItems[viewerIndex+1];
  }
  function viewerAction(action:(items:VerifiedDeviceMedia[])=>Promise<void>){const item=viewing;viewing=null;if(item)void action([item]);}
  function fromTree():SyncDestination|null{if(choice.startsWith('root:'))return {connectorId:choice.slice(5)==='managed'?null:choice.slice(5),parentId:null};const item=destinationFolders.find(item=>item.id===choice);return item?{connectorId:item.connector_id,parentId:item.id}:null;}
  async function openUpload(chosen:VerifiedDeviceMedia[],cleanup=false){
    if(!chosen.length||busy)return;error='';notice='';busy=true;
    try{
      status=await NativeSync.getStatus();
      assertActive();
      if(!status.enrolled){await enrollNativeDevice(phoneFolderName(userName).slice(0,80));status=await NativeSync.getStatus();}
      const page=await NativeSync.listDeviceMedia({ids:chosen.map(item=>item.id),limit:100});
      if(!await ownsDevice(page))throw new Error('This phone is connected to a different account. Reconnect it from Device backup before uploading.');
      actionItems=await verifyDeviceMedia(page.items,true);
      if(actionItems.length!==chosen.length||chosen.some(original=>!actionItems.some(current=>sameRevision(original,current))))throw new Error('A selected file changed. Refresh This device and select it again.');
      uploadAndTrash=cleanup;
      const data=await ownApi('/device-sync/destinations');
      destinations=data.destinations.filter((item:{writable:boolean})=>item.writable).map((item:{kind:string;connectorId:string|null;id:string;name:string})=>({id:item.kind==='managed'?'managed':item.connectorId||item.id,name:item.name}));
      destinationFolders=data.folders.map((item:{id:string;name:string;parentId:string|null;connectorId:string|null})=>({id:item.id,name:item.name,parent:item.parentId,connector_id:item.connectorId}));
      let next=data.nextCursor;while(next){const page=await ownApi('/device-sync/destinations?cursor='+encodeURIComponent(next));destinationFolders=[...destinationFolders,...page.folders.map((item:{id:string;name:string;parentId:string|null;connectorId:string|null})=>({id:item.id,name:item.name,parent:item.parentId,connector_id:item.connectorId}))];next=page.nextCursor;}
      choice=destinationValue(status.settings.destination)||(destinations[0]?'root:'+destinations[0].id:'');
      preserveFolders=status.settings.preserveFolders;createAlbums=status.settings.createAlbums;makeFolder=false;folderName=phoneFolderName(userName);
      try{const saved=JSON.parse(localStorage.getItem('openbacky.device-upload.'+userId)||'null');if(saved&&(destinations.some(item=>saved.choice==='root:'+item.id)||destinationFolders.some(item=>item.id===saved.choice))){choice=saved.choice||choice;preserveFolders=!!saved.preserveFolders;createAlbums=!!saved.createAlbums;}}catch{}
      actionSessionId=page.deviceSessionId;dialog='upload';
    }catch(reason){error=nativeCaughtMessage(reason);}finally{busy=false;}
  }
  async function upload(){
    if(busy||!fromTree()||nameError)return;busy=true;error='';
    try{
      assertActive();const expectedSession=actionSessionId;
      let destination=fromTree()!;
      if(makeFolder){const existing=destinationFolders.find(item=>item.name===folderName.trim()&&item.parent===destination.parentId&&item.connector_id===destination.connectorId);if(existing)destination={connectorId:destination.connectorId,parentId:existing.id};else{const data=await ownApi('/folders','POST',{name:folderName.trim(),parent:destination.parentId,connectorId:destination.connectorId});destination={connectorId:destination.connectorId,parentId:data.entry.id};}}
      const current=await NativeSync.listDeviceMedia({ids:actionItems.map(item=>item.id),limit:100,cacheAccountId:userId});
      if(!await ownsDevice(current)||!expectedSession||current.deviceSessionId!==expectedSession)throw new Error('Your device connection changed. Reconnect before uploading.');
      if(current.items.length!==actionItems.length||actionItems.some(item=>!current.items.some(value=>sameRevision(item,value))))throw new Error('A selected file changed. Refresh This device and select it again.');
      const verified=await verifyDeviceMedia(current.items,true);
      if(verified.some(item=>item.backupState==='unknown'))throw new Error('Could not confirm an existing backup. Try again before uploading another copy.');
      const needed=verified.filter(item=>!item.verifiedBackup&&item.backupState!=='uploading');
      // Files the native scan just found missing from the whole account need no second library search.
      const unscanned=needed.filter(item=>!(item.backups.length===0&&nativeMissing(item)));
      if(unscanned.length)notice='Checking existing backups before uploading…';
      const recovered=await recoverDeviceBackups(unscanned,async(item,candidate,digests)=>{
        assertActive();
        const result=await NativeSync.verifyDeviceCopy({items:[selectionOf(item)],entryId:candidate.id,
          destination:{connectorId:candidate.connector_id,parentId:candidate.parent},deviceSessionId:expectedSession,digests});
        assertActive();return result.verified;
      },work.signal,undefined,{preferredDestination:destination,preferredOnly:true});
      assertActive();
      const remaining=needed.filter(item=>!recovered.has(item.id));
      const result=remaining.length?await NativeSync.uploadDeviceMedia({items:remaining.map(selectionOf),destination,preserveFolders,createAlbums,deviceSessionId:expectedSession}):{jobs:[],skipped:0};
      assertActive();
      if(result.skipped)throw new Error('Some files could not be queued. They remain on your phone.');
      try{localStorage.setItem('openbacky.device-upload.'+userId,JSON.stringify({choice,preserveFolders,createAlbums}));}catch{}rememberRecentDestination(choice);
      notice=result.jobs.length?`${result.jobs.length} files queued. Uploads continue in the background.${status?.settings.paused?' Transfers are paused; resume them from Device backup.':''}`:verified.some(item=>item.backupState==='uploading')?'Existing uploads continue in the background.':'These files already have confirmed backups.';
      if(uploadAndTrash){pending={sessionId:current.deviceSessionId!,origin:current.origin!,items:verified.map(selectionOf)};savePending();}
      selected=new Set();selecting=false;dialog=null;await refresh();
    }catch(reason){error=nativeCaughtMessage(reason);}finally{busy=false;}
    if(pending)void checkPending();
  }
  async function findCopies(item:VerifiedDeviceMedia){
    if(busy)return;busy=true;error='';notice='';
    try{assertActive();matchItem=item;matches=await findDeviceCopies(item,work.signal,status?.settings.destination);assertActive();dialog='matches';}catch(reason){error=nativeCaughtMessage(reason);}finally{busy=false;}
  }
  async function verifyCopy(candidate:DeviceCopyCandidate){
    if(busy||!matchItem)return;busy=true;error='';compareProgress=0;
    try{
      const connected=await NativeSync.getStatus();assertActive();if(!connected.enrolled)await enrollNativeDevice(phoneFolderName(userName).slice(0,80));
      const current=await NativeSync.listDeviceMedia({ids:[matchItem.id],limit:1});
      if(!await ownsDevice(current)||!current.items.some(item=>sameRevision(item,matchItem!)))throw new Error('Device connection or file changed. Refresh before comparing.');
      const digests=await deviceCopyDigests(candidate,value=>compareProgress=value,work.signal);assertActive();
      const result=await NativeSync.verifyDeviceCopy({items:[selectionOf(matchItem)],entryId:candidate.id,
        destination:{connectorId:candidate.connector_id,parentId:candidate.parent},deviceSessionId:current.deviceSessionId!,digests});
      if(!result.verified)throw new Error('These files have different contents. This device file has no confirmed backup.');
      dialog=null;notice='Identical file contents confirmed. This file is backed up.';await refresh();
    }catch(reason){error=nativeCaughtMessage(reason);}finally{busy=false;}
  }
  async function prepareTrash(chosen:VerifiedDeviceMedia[]){
    if(!chosen.length||busy)return;busy=true;error='';
    try{
      const current=await NativeSync.listDeviceMedia({ids:chosen.map(item=>item.id),limit:100});
      if(current.items.length!==chosen.length||chosen.some(item=>!current.items.some(value=>sameRevision(item,value))))throw new Error('A selected file changed. Refresh This device before moving it to trash.');
      trashItems=await verifyDeviceMedia(current.items,await ownsDevice(current).catch(()=>false));dialog='trash';
    }catch(reason){error=nativeCaughtMessage(reason);}finally{busy=false;}
  }
  async function trash(){
    if(busy||!capabilities?.deviceTrash)return;busy=true;error='';
    try{
      const current=await NativeSync.listDeviceMedia({ids:trashItems.map(item=>item.id),limit:100});
      const account=await ownsDevice(current).catch(()=>false),verified=await verifyDeviceMedia(current.items,account);
      if(verified.length!==trashItems.length||trashItems.some(item=>!verified.some(value=>sameRevision(item,value))))throw new Error('A selected file changed. Files remain on your phone.');
      if(pending){if(!account||current.deviceSessionId!==pending.sessionId)throw new Error('Your device connection changed. Files remain on your phone.');if(verified.some(item=>!item.verifiedBackup))throw new Error('A backup could not be confirmed. Files remain on your phone.');}
      else if(unconfirmedCount(verified)>unconfirmed){trashItems=verified;error='Backup status changed. Review the warning and confirm again.';return;}
      const result=await NativeSync.trashDeviceMedia({items:trashItems.map(selectionOf)});
      if(result.code)throw new Error(result.code);
      notice=result.accepted?`${result.accepted} files moved to device trash. Uploaded copies are kept.`:'Device trash cancelled. Files remain on your phone.';
      if(pending){pending=null;savePending();}dialog=null;selected=new Set();selecting=false;await refresh();
    }catch(reason){error=nativeCaughtMessage(reason);}finally{busy=false;}
  }
  async function checkPending(){
    if(!pending||checking||busy||dialog||!mounted)return;checking=true;
    try{
      const intention=pending,page=await NativeSync.listDeviceMedia({ids:intention.items.map(item=>item.id),limit:100});
      if(!mounted||pending!==intention)return;
      if(page.deviceSessionId!==intention.sessionId||page.origin!==intention.origin||!await ownsDevice(page)){pending=null;savePending();throw new Error('Your device connection changed. Cleanup cancelled; files remain on your phone.');}
      const verified=await verifyDeviceMedia(page.items,true);
      if(!mounted||pending!==intention)return;
      const unchanged=verified.filter(item=>intention.items.some(original=>sameRevision(original,item)));
      const remaining=unchanged.filter(item=>!item.verifiedBackup&&item.backups.some(backup=>!['COMPLETE','CANCELLED','FAILED_PERMANENT'].includes(backup.state)));
      if(remaining.length)return;
      const ready=unchanged.filter(item=>item.verifiedBackup),kept=intention.items.length-ready.length;
      if(!ready.length){pending=null;savePending();notice='No backups could be confirmed. All files remain on your phone.';return;}
      notice=kept?`${kept} file${kept===1?'':'s'} could not be confirmed or changed. They will stay on your phone.`:'';
      trashItems=ready;dialog='trash';
    }catch(reason){error=nativeCaughtMessage(reason);}finally{checking=false;}
  }
  function updateBackups(){
    if(!mounted||document.visibilityState!=='visible'||busy||dialog||loading||verification)return;
    if(pending)void checkPending();
    if(refreshNeeded||items.some(item=>item.backupState==='uploading')){refreshNeeded=false;void refresh(false,true);}
  }
  function statusKey(value:SyncStatus|null){return value?JSON.stringify([value.deviceSessionId,value.origin,value.counts,value.permission,value.lastRunAt,value.stopped,value.matching?.completedAt]):'';}
  onMount(()=>{
    mounted=true;let timer:ReturnType<typeof setInterval>,stop=()=>{};restorePending();
    const onVisible=()=>{if(document.visibilityState==='visible'){refreshNeeded=true;updateBackups();}};
    document.addEventListener('visibilitychange',onVisible);
    void (async()=>{try{capabilities=await NativeSync.getCapabilities();if(!capabilities.deviceLibrary){loading=false;return;}status=await NativeSync.getStatus();void refreshFolders();await refresh();await checkPending();if(!mounted)return;stop=listenNativeSyncStatus(next=>{if(statusKey(next)!==statusKey(status))refreshNeeded=true;status=next;updateBackups();});timer=setInterval(updateBackups,5000);}catch(reason){error=nativeCaughtMessage(reason);loading=false;}})();
    return()=>{mounted=false;request++;work.abort();thumbnails.dispose();clearInterval(timer);stop();document.removeEventListener('visibilitychange',onVisible);};
  });
</script>

<section class="device-library" aria-label="On this phone files">
  <div class="device-intro"><div><div class="device-heading"><h2>Photos and videos</h2><small>{total.toLocaleString()} on this phone</small></div></div><div class="device-intro-actions">{#if capabilities?.deviceLibrary}<button class="secondary collection-action" aria-pressed={selecting} onclick={()=>{selecting=!selecting;if(!selecting)selected=new Set();}}>{selecting?'Done':'Select'}</button>{/if}<button class="icon-button" aria-label="Refresh device files" disabled={loading||busy} onclick={()=>refresh()}><RefreshCw size={18}/></button></div></div>
  {#if error}<p class="error" role="alert">{error}</p>{/if}{#if notice}<p class="device-notice" role="status">{notice}</p>{/if}
  {#if capabilities&&!capabilities.deviceLibrary}<div class="empty"><h2>Update your Android app</h2><p>Install the latest version to browse files on this device.</p></div>
  {:else}
    {#if limited}<p class="device-notice">Showing only photos and videos Android allows this app to access. <button class="text-button" disabled={busy} onclick={()=>access(true)}>Manage access</button></p>{/if}
    <div class="device-tools">
      <div class="device-search-tools" class:with-sort={capabilities?.deviceMediaSort}>
        <label><Search size={17} aria-hidden="true"/><input name="device-search" autocomplete="off" aria-label="Search device files" placeholder="Search device files" bind:value={search} onkeydown={event=>{if(event.key==='Enter')void refresh();}}/></label>
        {#if capabilities?.deviceMediaSort}
          <select name="device-sort" aria-label="Sort device files" value={sort} onchange={event=>changeSort(event.currentTarget.value as DeviceMediaSort)}>
            <option value="newest">Newest first</option><option value="largest">Largest first</option><option value="smallest">Smallest first</option>
          </select>
        {/if}
      </div>
      <select name="device-folder" aria-label="Device folder" value={folder} onchange={event=>changeFolder(event.currentTarget.value)}>
        <option value="">All local folders</option>{#each availableFolders as item (item.id)}<option value={item.id}>{item.path}</option>{/each}
      </select>
      <div class="device-status-chips" role="radiogroup" aria-label="Backup status filter" tabindex="-1" onkeydown={statusFilterKey}>{#each statusFilters as [value,label] (value)}<button type="button" role="radio" aria-checked={filter===value} tabindex={filter===value?0:-1} class:active={filter===value} onclick={()=>changeStatusFilter(value)}>{label}</button>{/each}</div>
    </div>
    {#if pending}<div class="cleanup-progress" role="status"><span>Waiting for confirmed uploads before device cleanup.</span><button class="secondary" disabled={checking||busy} onclick={checkPending}>Check uploads</button><button class="text-button" disabled={busy} onclick={()=>{pending=null;savePending();notice='Cleanup cancelled. Uploads continue; files stay on your phone.';}}>Keep files on device</button></div>{/if}
    {#if selection.length}<div bind:this={selectionActions} class="device-selection"><div class="device-selection-count"><strong>{selection.length} selected</strong><button class="icon-button" aria-label="Clear device selection" onclick={()=>{selected=new Set();selecting=false;}}><X size={18}/></button></div><div class="device-selection-actions"><button class="secondary" aria-label="Upload" disabled={busy} onclick={()=>openUpload(selection)}><Upload size={16}/><span>Upload</span></button><button class="secondary" aria-label="Upload and move to trash" disabled={busy||!capabilities?.deviceTrash||!!pending} onclick={()=>openUpload(selection,true)}><Upload size={16}/><span class="wide-label">Upload and move to trash</span><span class="narrow-label">Upload and trash</span></button><button class="secondary device-trash" aria-label="Move to device trash" disabled={busy||!capabilities?.deviceTrash||!!pending} onclick={()=>prepareTrash(selection)}><Trash2 size={16}/><span class="wide-label">Move to device trash</span><span class="narrow-label">Trash</span></button></div></div>{:else if selecting&&visible.length}<button class="text-button device-select-loaded" onclick={selectLoaded}>Select loaded files</button>{/if}
    {#if capabilities?.deviceLibrary&&!capabilities.deviceTrash}<p class="muted">Moving media to device trash requires Android 11 or later.</p>{/if}
    {#if loading&&!items.length}<p role="status">Loading device files…</p>{:else if !visible.length}<div class="empty"><Folder size={30}/><h2>{items.length?'No files match this filter':'No accessible photos or videos'}</h2><p>Choose local folders or allow photo and video access.</p><button class="secondary" disabled={busy} onclick={()=>access()}>Allow photos and videos</button></div>{/if}
    <!-- svelte-ignore a11y_no_noninteractive_tabindex (scroll region needs keyboard access) -->
    <div bind:this={mediaScroll} class="device-media-scroll" role="region" aria-label="Phone photos and videos" tabindex="0">
    <div class="media-grid album-style-grid device-shared-gallery">{#each visible as item (item.id+item.revision)}
      <MediaCard entry={deviceMediaEntry(item)} thumbnailPath="" square selectable selected={selected.has(item.id)} selectionMode={selecting||selection.length>0} onDragSelect={dragSelect} menuOpen={menuId===item.id} onOpen={()=>preview(item)} onSelect={()=>toggle(item)}>
        {#snippet thumbnail()}<DeviceMediaThumbnail {item} loadThumbnail={thumbnails.load}/>{/snippet}
        {#snippet statusHint()}<DeviceUploadHint state={item.backupState} name={item.name} disabled={busy} onUpload={()=>openUpload([item])}/>{/snippet}
        {#snippet actions()}<div class="row-menu"><Dropdown boundary={mediaScroll} open={menuId===item.id} mobileSheet sheetTitle={item.name} fitViewport label={'Actions for '+item.name} closeLabel="Close file actions" onClose={()=>menuId=''}><svelte:fragment slot="trigger"><button class="icon-button" type="button" aria-label={'Actions for '+item.name} aria-expanded={menuId===item.id} onclick={()=>menuId=menuId===item.id?'':item.id}><MoreHorizontal size={20}/></button></svelte:fragment><button type="button" disabled={busy} onclick={()=>{menuId='';void openUpload([item]);}}><Upload size={16}/>Upload</button>{#if item.backupState==='not-backed-up'||item.backupState==='failed'}<button type="button" disabled={busy} onclick={()=>{menuId='';void findCopies(item);}}><Search size={16} aria-hidden="true"/>Check for existing copy…</button>{/if}<button type="button" onclick={()=>{menuId='';detailItem=item;dialog='details';}}><Info size={16} aria-hidden="true"/>Details</button><button type="button" class="destructive" disabled={busy||!capabilities?.deviceTrash||!!pending} onclick={()=>{menuId='';void prepareTrash([item]);}}><Trash2 size={16}/>Move to device trash</button></Dropdown></div>{/snippet}
      </MediaCard>
    {/each}</div>
    {#if cursor}<div class="panel-footer"><button class="secondary" disabled={loading} onclick={()=>refresh(true)}>Load more device files</button></div>{/if}
    </div>
  {/if}
</section>
{#if viewing&&viewerEntry}<MediaViewer entry={viewerEntry} deviceItem={viewing} loadPhonePreview={thumbnails.load} phoneNavigation
  basePath={viewerCopy?'/entries/'+encodeURIComponent(viewerCopy):''} allowDownload={!!viewerCopy} context={[labels[viewing.backupState],viewing.folderPath].filter(Boolean).join(' · ')}
  onBackUpPhone={!viewerCopy&&!busy?()=>viewerAction(openUpload):undefined}
  onDeletePhone={!viewerCopy&&capabilities?.deviceTrash&&!busy?()=>viewerAction(prepareTrash):undefined}
  onRemoveFromPhone={viewerCopy&&capabilities?.deviceTrash&&!busy?()=>viewerAction(prepareTrash):undefined}
  onPrevious={viewerIndex>0?()=>{viewing=viewerItems[viewerIndex-1];}:undefined}
  onNext={viewerIndex>=0&&(viewerIndex<viewerItems.length-1||!!cursor)?nextItem:undefined} onClose={()=>viewing=null}/>{/if}
<AppDialog open={dialog!==null} label={dialog==='upload'?'Upload device files':dialog==='matches'?'Find an existing backup':dialog==='details'?'File details':'Move to device trash'} dismissable={!busy} onOpenChange={open=>{if(!open&&!busy)dialog=null;}} className="device-action-dialog">
  {#if dialog==='upload'}<h2>{uploadAndTrash?'Upload and move to device trash':'Upload device files'}</h2><p>{actionItems.length} selected files. Confirmed backups will be reused. Before uploading, files with the same size in the chosen folder are compared to recover backups from before a reinstall or reconnect.</p><DestinationTree bind:value={choice} bind:path={choicePath} locations={destinations} folders={destinationFolders}/><fieldset><legend>Folder organization</legend><label><input type="radio" name="device-organization" bind:group={preserveFolders} value={true}/>Keep phone folders</label><label><input type="radio" name="device-organization" bind:group={preserveFolders} value={false}/>Combine files</label></fieldset><label class="device-option"><input type="checkbox" bind:checked={createAlbums}/>Create matching albums</label><label class="device-option"><input type="checkbox" bind:checked={makeFolder}/>Create a folder for this phone</label>{#if makeFolder}<label>Phone folder<input bind:value={folderName} maxlength="100"/></label>{#if nameError}<p class="error">{nameError}</p>{/if}{/if}{#if uploadAndTrash}<p>Files move to device trash only after their backups are confirmed and you approve Android’s confirmation. Failed files stay on this device.</p>{/if}<div class="modal-actions"><button class="secondary" disabled={busy} onclick={()=>dialog=null}>Cancel</button><button class="primary" disabled={busy||!fromTree()||!!nameError} onclick={upload} aria-label={busy?'Checking backups…':uploadAndTrash?'Upload and move to trash':'Upload selected files'} aria-describedby={choicePath&&!busy?'device-upload-path':undefined}><span class="upload-here"><span>{busy?'Checking backups…':uploadAndTrash?'Upload and move to trash':'Upload selected files'}</span>{#if choicePath&&!busy}<small id="device-upload-path">to {choicePath}</small>{/if}</span></button></div>
  {:else if dialog==='matches'}<h2>Find an existing backup</h2><p>{matchItem?.name}</p><p>Files with the same size are possible copies, including renamed automatic backups. Names and dates help rank them. Verify contents before treating a match as backed up.</p><p>Verification checks the file contents using your current connection and compares every byte on this device.</p>{#if matches.length}{#each matches as candidate}<div class="copy-candidate"><span><strong>{candidate.name}</strong><small>{bytes(candidate.size)} · {new Date(candidate.capture_time??candidate.created).toLocaleDateString()}{candidate.dateMatch?' · Date matches':''}</small></span><button class="secondary" disabled={busy} onclick={()=>verifyCopy(candidate)}>Verify contents</button></div>{/each}{:else}<p>No possible copies found with the same size. You can upload this file to create a confirmed backup.</p>{/if}{#if busy}<p role="status">Comparing {bytes(compareProgress)} of {bytes(matchItem?.size||0)}…</p>{/if}<div class="modal-actions"><button class="secondary" disabled={busy} onclick={()=>dialog=null}>Close</button></div>
  {:else if dialog==='details'&&detailItem}<h2>{detailItem.name}</h2><p>{labels[detailItem.backupState]} · {bytes(detailItem.size)}</p><p>{detailItem.folderPath}</p>{#if detailItem.verifiedBackup}<p>Uploaded copy: {detailItem.verifiedBackup.destination?.connectorId?'Connected storage':'openBacky storage'}</p>{/if}<div class="modal-actions"><button class="secondary" onclick={()=>dialog=null}>Close</button></div>
  {:else if dialog==='trash'}<h2>Move {trashItems.length} files to device trash?</h2>{#if unconfirmed}<p class="error">{unconfirmed} of these {trashItems.length} files have no confirmed backup. After device trash is emptied, these files may be lost.</p>{:else}<p>These files have confirmed backups. Uploaded copies will remain in openBacky.</p>{/if}<p>Android will ask you to confirm. Files will go to device trash, where they can be restored until Android removes them.</p><div class="modal-actions"><button class="secondary" disabled={busy} onclick={()=>{dialog=null;if(pending){pending=null;savePending();}}}>Keep on device</button><button class="primary" disabled={busy} onclick={trash}>{busy?'Waiting for Android…':'Move to device trash'}</button></div>{/if}
  {#if error}<p class="error" role="alert">{error}</p>{/if}
</AppDialog>
<style>
.device-intro h2{font-size:1rem;line-height:1.3;font-weight:600}.device-intro .device-intro-actions{flex:none;gap:8px}.device-intro-actions .collection-action{min-height:44px;padding:8px 14px}.device-intro-actions .icon-button{width:44px;height:44px;min-height:44px}.device-heading{display:grid;gap:4px;min-width:0}
.device-media-scroll{min-width:0;max-height:min(60dvh,640px);overflow:auto;overscroll-behavior:contain;scrollbar-gutter:stable;scrollbar-color:var(--control) var(--surface);padding:4px}.device-media-scroll:focus-visible{outline:2px solid var(--accent);outline-offset:2px}
.device-library{display:grid;gap:18px;min-width:0}.device-intro,.device-intro>div{display:flex;align-items:center;gap:12px;min-width:0}.device-intro{justify-content:space-between}.device-intro small{color:var(--muted);font-size:.75rem;overflow-wrap:anywhere}.device-tools{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));grid-template-rows:auto minmax(44px,auto);gap:8px}
.device-search-tools{grid-column:1/-1;display:grid;gap:8px;min-width:0}.device-search-tools.with-sort{grid-template-columns:minmax(0,1fr) 8rem}.device-search-tools>label{display:flex;align-items:center;gap:8px;border:1px solid var(--line);border-radius:4px;padding:0 12px;min-width:0;min-height:44px;background:var(--surface)}.device-tools input{border:0!important;box-shadow:none;background:transparent!important;min-width:0;min-height:44px;padding:10px 0!important;outline:none}.device-search-tools>label:focus-within{outline:2px solid var(--accent);outline-offset:2px}.device-tools select{width:100%;height:100%;min-width:0;max-width:100%;min-height:44px;padding:10px 12px;font-size:.875rem}.device-notice,.cleanup-progress{padding:12px;background:var(--surface-raised);border-radius:12px;font-size:.85rem;line-height:1.6}.cleanup-progress{display:flex;gap:10px;flex-wrap:wrap;align-items:center}.device-selection{scroll-margin-bottom:calc(88px + var(--safe-bottom,0px));display:flex;align-items:center;gap:10px;flex-wrap:wrap;padding:12px;border:1px solid var(--line);border-radius:12px;background:var(--surface)}.device-selection>div{display:flex;gap:8px;flex-wrap:wrap;min-width:0}.device-select-loaded{min-height:44px;justify-self:start;justify-content:flex-start;padding:0}.narrow-label{display:none}.device-shared-gallery{display:grid;grid-template-columns:repeat(auto-fill,minmax(160px,1fr));gap:5px;width:100%;min-width:0}.device-shared-gallery::after{display:none}.text-button{padding:4px 0;border:0;background:none;color:var(--accent);font-size:.8rem;text-align:left;cursor:pointer;min-height:44px}.copy-candidate{display:flex;gap:12px;align-items:center;justify-content:space-between}.copy-candidate>span{display:grid;gap:5px;min-width:0;overflow-wrap:anywhere}.copy-candidate small{color:var(--muted)}.device-option{display:flex;align-items:center;gap:10px}.device-option input,fieldset input{width:18px;min-height:18px}.device-trash{color:var(--danger)!important}fieldset{display:grid;gap:10px;border:1px solid var(--line);padding:14px;border-radius:12px}fieldset label{display:flex;align-items:center;gap:10px}:global(.modal.sheet-portal.device-action-dialog){display:grid;gap:16px;position:fixed;z-index:var(--layer-dialog);top:50%;left:50%;right:auto;bottom:auto;translate:-50% -50%;width:calc(100vw - 40px);max-width:600px;max-height:calc(100dvh - 40px);overflow:auto}:global(.device-action-dialog .destination-tree){max-height:260px}
@media(max-width:720px){
.device-shared-gallery{grid-template-columns:repeat(3,minmax(0,1fr))}
:global(.modal.sheet-portal.device-action-dialog){top:auto;left:0;right:0;bottom:0;translate:none;width:100%;max-height:min(88dvh,calc(100dvh - 12px));border-radius:22px 22px 0 0}:global(.device-action-dialog .modal-actions){display:grid;grid-template-columns:1fr}:global(.device-action-dialog .modal-actions button),.copy-candidate>button{width:100%;min-height:48px;white-space:normal}.copy-candidate{flex-direction:column;align-items:stretch}.device-library{gap:12px}.device-intro .icon-button{width:44px;height:44px;min-height:44px}.cleanup-progress{display:grid}.cleanup-progress button{width:100%;min-height:44px;white-space:normal;justify-content:center}.device-select-loaded{justify-content:flex-start}.device-selection{position:sticky;top:calc(var(--page-header-height,64px) + 8px + var(--safe-top,0px));z-index:8;display:grid;align-items:stretch}.device-selection-count{justify-content:space-between}.device-selection-count .icon-button{width:44px;height:44px;min-height:44px}.device-selection-actions{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));width:100%}.device-selection-actions button{min-width:0;min-height:64px;padding:8px 6px;white-space:normal;font-size:.75rem;line-height:1.2;flex-direction:column;gap:4px}.wide-label{display:none}.narrow-label{display:inline}.device-library .panel-footer button{width:100%;min-height:44px}
}
@media(pointer:coarse){.device-tools{grid-template-rows:auto minmax(48px,auto)}.device-search-tools>label,.device-tools select{min-height:48px}}
@media(max-width:350px){.device-search-tools.with-sort{grid-template-columns:minmax(0,1fr) 7rem}.device-search-tools>label{gap:6px;padding-inline:8px}.device-search-tools>label input{font-size:.875rem}.device-search-tools select{padding-inline:8px}.device-intro-actions{gap:4px}.device-intro-actions .collection-action{padding:8px 10px}}
.device-tools{grid-template-columns:minmax(0,1fr)}.device-tools>select{grid-column:1/-1}
.device-status-chips{display:flex;gap:8px;flex-wrap:wrap;min-width:0}.device-status-chips:focus{outline:none}
.device-status-chips button{min-height:44px;padding:8px 16px;border:1.5px solid var(--control);border-radius:var(--radius-pill);background:var(--surface);color:var(--ink);font-size:.9375rem;font-weight:600;cursor:pointer}
.device-status-chips button.active{border-color:var(--accent);background:var(--tint);color:var(--accent)}.device-status-chips button:focus-visible{outline:2px solid var(--accent);outline-offset:2px}
@media(pointer:coarse){.device-status-chips button{min-height:48px}}
.device-search-tools>label{border-radius:var(--radius-field)}.device-notice,.cleanup-progress{border-radius:var(--radius-field)!important;background:var(--tint)!important}
  .upload-here{display:grid;justify-items:center;min-width:0;line-height:1.2}
  .upload-here small{max-width:100%;color:inherit;overflow:hidden;font-size:.75rem;font-weight:500;opacity:.88;white-space:nowrap;text-overflow:ellipsis}
</style>
