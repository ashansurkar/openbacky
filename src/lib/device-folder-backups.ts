import {backupCheckOperation} from './backup-check-operation';
import {MATCH_MAX_AGE,deviceCopyTraversal,nativeMissing,ownsDevice,recoverDeviceBackups,sameRevision,selectionOf,verifyDeviceMedia,type VerifiedDeviceMedia,type ReceiptChecks} from './device-library';
import type {MediaKind,DeviceMedia,DeviceMediaBackup,DeviceMediaPage,DeviceMediaQuery,DeviceMediaSelection,SyncDestination} from './native-sync-contract';

type Bridge={
  listDeviceMedia(query:DeviceMediaQuery):Promise<DeviceMediaPage>;
  verifyDeviceCopy(input:{items:DeviceMediaSelection[];entryId:string;destination:SyncDestination;deviceSessionId:string;digests:string[]}):Promise<{verified:boolean}>;
};
type CompareFailure='unreadable'|'changed'|'checksums'|'connection'|'destination'|'invalid-input';
/** Counts and timings only, for diagnostics: shows which path an Upload check took and where the time went. */
export type FolderCheckStats={native:boolean;files:number;catalogMs:number;batches:number;nativeBackedUp:number;nativeMissing:number;receiptProbes:number;verifyMs:number;searched:number;searchMs:number;queueMs:number;totalMs:number};
let lastStats:FolderCheckStats|undefined;
export const folderCheckStats=()=>lastStats&&Object.fromEntries(Object.entries(lastStats).map(([key,value])=>[key,typeof value==='number'?Math.round(value):value])) as FolderCheckStats;
export type FolderCheckProgress={stage:FolderCheckStage;scanned:number;checked:number;total:number};
export type FolderCheckStage='device-catalog'|'account-ownership'|'catalog-pagination'|'verify-receipts'|'find-saved-copies'|'read-fingerprint'|'compare-device-file'|'verify-recovered-copy'|`compare-device-file-${CompareFailure}`;

function compareFailure(error:unknown):CompareFailure|undefined{
  if(!error||typeof error!=='object')return;
  if('code' in error){
    if(error.code==='DESTINATION_UNAVAILABLE')return 'destination';
    if(error.code==='SYNC_BLOCKED_PERMISSION'||error.code==='PERMISSION_REQUIRED')return 'unreadable';
    if(error.code==='DEVICE_AUTH_REQUIRED'||error.code==='DEVICE_AUTH_INVALID'||error.code==='DEVICE_AUTH_REVOKED'||error.code==='DEVICE_AUTH_EXPIRED'||error.code==='DEVICE_ORIGIN_DENIED')return 'connection';
  }
  switch('message' in error?error.message:undefined){
    case 'Device file is no longer accessible.':
    case 'A selected file is no longer accessible. Refresh This device.':return 'unreadable';
    case 'Device file changed during comparison.':
    case 'A selected file changed. Refresh This device before continuing.':return 'changed';
    case 'Compare this copy first.':
    case 'Invalid copy checksums.':return 'checksums';
    case 'Device connection changed.':
    case 'Device connection changed during verification.':return 'connection';
    case 'Choose an OpenBacky file.':
    case 'Select device files.':
    case 'Select 1–100 files.':
    case 'Invalid device file.':return 'invalid-input';
  }
}

/** The native scan just confirmed this receipt's remote entry in bulk, so the per-file HEAD round trip would repeat that work. */
const nativeBackedUp=(item:DeviceMedia,now=Date.now())=>{
  const cache=item.cachedStatus,age=cache?now-cache.checkedAt:Infinity;
  if(cache?.state!=='backed-up'||!cache.entryId||age<0||age>=MATCH_MAX_AGE)return;
  return item.backups.find(backup=>backup.state==='COMPLETE'&&backup.entryId===cache.entryId);
};

/** While the native scan is still running, files it has already classified as missing and that were never queued can start uploading; the full check later skips them as in progress. */
export async function nativeMissingFiles(bridge:Bridge,session:string,signal:AbortSignal,folder:string,mediaTypes:MediaKind[],accountId:string,skip:ReadonlySet<string>):Promise<DeviceMedia[]>{
  const found:DeviceMedia[]=[],seen=new Set<string>(),ids=new Set<string>();let cursor:string|null=null,origin:string|null=null,snapshot:string|undefined;
  do{
    if(signal.aborted)throw new Error('Backup check cancelled.');
    const page=await backupCheckOperation(()=>bridge.listDeviceMedia({folder,cursor,limit:100,cacheAccountId:accountId}),signal,'Reading phone files');
    if(page.deviceSessionId!==session||origin&&origin!==page.origin||!origin&&!await backupCheckOperation(()=>ownsDevice(page,signal),signal,'Checking your account'))throw new Error('Your device connection changed. Reconnect before checking backups.');
    if(cursor&&snapshot!==page.snapshot)throw new Error('This folder changed. Refresh before uploading.');
    origin=page.origin;snapshot=page.snapshot;
    for(const item of page.items){
      if(ids.has(item.id))throw new Error('This folder changed. Refresh before uploading.');
      ids.add(item.id);
      if(mediaTypes.includes(item.kind)&&!skip.has(item.id)&&!item.backups.length&&nativeMissing(item))found.push(item);
    }
    cursor=page.nextCursor;
    if(cursor&&seen.has(cursor))throw new Error('Could not finish checking this folder. Refresh before uploading.');
    if(cursor)seen.add(cursor);
  }while(cursor);
  return found;
}

/** Folder summaries and instant uploads use the gallery's account-wide content matching. */
export async function checkDeviceFolderBackups(bridge:Bridge,session:string,signal:AbortSignal,folder?:string,preferredDestination?:SyncDestination|null,mediaTypes:MediaKind[]=['image','video'],onStage?:(stage:FolderCheckStage)=>void,onBatch?:(items:VerifiedDeviceMedia[])=>Promise<void>,onProgress?:(progress:FolderCheckProgress)=>void,nativeAccountId?:string):Promise<VerifiedDeviceMedia[]>{
  let scanned=0,completed=0,total=0;
  const clock=()=>performance.now(),began=clock(),stats:FolderCheckStats={native:!!nativeAccountId,files:0,catalogMs:0,batches:0,nativeBackedUp:0,nativeMissing:0,receiptProbes:0,verifyMs:0,searched:0,searchMs:0,queueMs:0,totalMs:0};lastStats=stats;
  const stage=(value:FolderCheckStage)=>{onStage?.(value);onProgress?.({stage:value,scanned,checked:completed,total});};
  const wait=<T>(work:()=>Promise<T>,label:string)=>backupCheckOperation(work,signal,label);
  const items:DeviceMedia[]=[],seen=new Set<string>(),ids=new Set<string>();let cursor:string|null=null,origin:string|null=null,snapshot:string|undefined;
  const guard=()=>{if(signal.aborted)throw new Error('Backup check cancelled.');};
  do{
    stage('device-catalog');
    guard();const page=await wait(()=>bridge.listDeviceMedia({folder,cursor,limit:100,...(nativeAccountId?{cacheAccountId:nativeAccountId}:{})}),'Reading phone files');guard();
    stage('account-ownership');
    if(page.deviceSessionId!==session||origin&&origin!==page.origin||!await wait(()=>ownsDevice(page,signal),'Checking your account'))throw new Error('Your device connection changed. Reconnect before checking backups.');
    stage('catalog-pagination');
    if(cursor&&snapshot!==page.snapshot)throw new Error('This folder changed. Refresh before uploading.');
    origin=page.origin;snapshot=page.snapshot;
    for(const item of page.items){
      if(ids.has(item.id))throw new Error('This folder changed. Refresh before uploading.');
      ids.add(item.id);items.push(item);
    }
    scanned=items.length;total=page.total;onProgress?.({stage:'device-catalog',scanned,checked:completed,total});
    cursor=page.nextCursor;
    if(cursor&&seen.has(cursor))throw new Error('Could not finish checking this folder. Refresh before uploading.');
    if(cursor)seen.add(cursor);
  }while(cursor);
  const selected=items.filter(item=>mediaTypes.includes(item.kind)),result:VerifiedDeviceMedia[]=[];
  const receipts:ReceiptChecks=new Map();
  stats.files=selected.length;stats.catalogMs=clock()-began;
  const candidates=onBatch?deviceCopyTraversal(signal,preferredDestination):undefined;
  const batchSize=onBatch?100:Math.max(1,selected.length);
  for(let offset=0;offset<selected.length;offset+=batchSize){
  guard();stage('verify-receipts');
  const batch=selected.slice(offset,offset+batchSize),confirmed=new Map<string,DeviceMediaBackup>();
  if(nativeAccountId)for(const item of batch){const backup=nativeBackedUp(item);if(backup)confirmed.set(item.id,backup);}
  stats.batches++;stats.nativeBackedUp+=confirmed.size;stats.receiptProbes+=batch.length-confirmed.size;
  let verifiedCount=confirmed.size;
  const verifyStart=clock();
  if(verifiedCount)onProgress?.({stage:'verify-receipts',scanned,checked:completed+verifiedCount,total:selected.length});
  const probed=new Map((await verifyDeviceMedia(batch.filter(item=>!confirmed.has(item.id)),true,signal,()=>{verifiedCount++;onProgress?.({stage:'verify-receipts',scanned,checked:completed+verifiedCount,total:selected.length});},receipts)).map(item=>[item.id,item]));
  const checked=batch.map(item=>{const backup=confirmed.get(item.id);return backup?{...item,backupState:'backed-up' as const,verifiedBackup:backup}:probed.get(item.id)!;});
  stats.verifyMs+=clock()-verifyStart;
  const missing=checked.filter(item=>item.backupState==='not-backed-up'&&!(nativeAccountId&&nativeMissing(item)));
  stats.nativeMissing+=checked.filter(item=>item.backupState==='not-backed-up').length-missing.length;stats.searched+=missing.length;
  const searchStart=clock();
  await recoverDeviceBackups(missing,async(item,candidate,digests)=>{
    stage('compare-device-file');
    guard();
    try{
      return (await wait(()=>bridge.verifyDeviceCopy({items:[selectionOf(item)],entryId:candidate.id,
        destination:{connectorId:candidate.connector_id,parentId:candidate.parent},deviceSessionId:session,digests}),'Comparing phone file')).verified;
    }catch(error){
      const reason=compareFailure(error);
      if(reason)stage(`compare-device-file-${reason}`);
      throw error;
    }
  },signal,undefined,{candidatePages:candidates,preferredDestination,onStage:stage,onRecovered:async original=>{
    stage('verify-recovered-copy');
    guard();const current=await wait(()=>bridge.listDeviceMedia({ids:[original.id],limit:1}),'Rechecking phone file');guard();
    if(current.deviceSessionId!==session||current.origin!==origin||current.items.length!==1||!sameRevision(original,current.items[0]))throw new Error('A device file changed. Refresh before checking backups.');
    const [verified]=await verifyDeviceMedia(current.items,true,signal);checked[checked.findIndex(item=>item.id===original.id)]=verified;
  }});
  stats.searchMs+=clock()-searchStart;
  guard();const queueStart=clock();await onBatch?.(checked);stats.queueMs+=clock()-queueStart;stats.totalMs=clock()-began;result.push(...checked);completed+=checked.length;total=selected.length;stage('verify-receipts');
  }
  guard();return result;
}
