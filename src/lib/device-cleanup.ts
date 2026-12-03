import {get,writable} from 'svelte/store';
import {NativeSync} from './native-sync';
import type {DeviceCleanupSettings,DeviceMedia} from './native-sync-contract';
import {ownsDevice,verifyDeviceMedia,pendingDeviceMedia,sameRevision,selectionOf,type VerifiedDeviceMedia} from './device-library';

export const DEFAULT_CLEANUP:DeviceCleanupSettings={retentionMonths:24,reminders:true};
export function cleanupCutoff(months:number,now=new Date()){
  if(!Number.isInteger(months)||months<1||months>1200)throw new Error('Choose an age between 1 month and 100 years.');
  const result=new Date(now.getFullYear(),now.getMonth()-months,1);
  const last=new Date(result.getFullYear(),result.getMonth()+1,0).getDate();
  result.setDate(Math.min(now.getDate(),last));return result.getTime();
}
export function cleanupAgeReason(item:DeviceMedia,cutoff:number):'date'|'recent'|null{
  if(!Number.isFinite(item.takenAt)||!item.takenAt||item.takenAt<=0||!Number.isFinite(item.modifiedAt)||item.modifiedAt<=0)return 'date';
  return item.takenAt>=cutoff||item.modifiedAt>=cutoff?'recent':null;
}
export type CleanupState={supported:boolean;loading:boolean;hintOnly?:boolean;settings:DeviceCleanupSettings;items:VerifiedDeviceMedia[];limited:boolean;error:string;checked:number;session:string|null;excluded:{date:number;recent:number;backup:number}};
const empty=():CleanupState=>({supported:false,loading:false,settings:{...DEFAULT_CLEANUP},items:[],limited:false,error:'',checked:0,session:null,excluded:{date:0,recent:0,backup:0}});
export const cleanupState=writable<CleanupState>(empty());
let active:AbortController|undefined,owner='',scanId=0,running=false;
export function stopCleanup(){owner='';scanId++;active?.abort();active=undefined;cleanupState.set(empty());}
export async function startCleanup(userId:string,hintOnly=false){stopCleanup();owner=userId;await scanCleanup(hintOnly);}
export async function scanCleanup(hintOnly=false){
  if(!owner||running)return;
  const id=++scanId;active?.abort();const controller=new AbortController();active=controller;
  const current=()=>id===scanId&&!controller.signal.aborted&&!!owner;
  cleanupState.update(s=>({...s,loading:true,hintOnly,items:[],error:'',checked:0}));
  try{
    const cap=await NativeSync.getCapabilities();if(!current())return;
    if(!cap.deviceCleanup||!cap.deviceTrash){cleanupState.set(empty());return;}
    const settings=await NativeSync.getDeviceCleanupSettings();if(!current())return;
    const cutoff=cleanupCutoff(settings.retentionMonths),items:VerifiedDeviceMedia[]=[],excluded={date:0,recent:0,backup:0};
    let cursor:string|null=null,session:string|null=null,snapshot:string|undefined,total=-1,checked=0,limited=false;
    const cursors=new Set<string>(),ids=new Set<string>();
    do{
      const page=await NativeSync.listDeviceMedia({limit:100,cursor,...(hintOnly?{cacheAccountId:owner}:{})});if(!current())return;
      if(total<0){
        if(!await ownsDevice(page,controller.signal))throw new Error('Connect this phone to your account in Device backup before cleanup.');
        session=page.deviceSessionId;snapshot=page.snapshot;total=page.total;
      }else if(session!==page.deviceSessionId||page.origin!==location.origin||snapshot!==page.snapshot||total!==page.total)throw new Error('Files or the device connection changed. Scan again before cleanup.');
      limited ||= page.limitedAccess;
      const candidates:DeviceMedia[]=[];
      for(const item of page.items){
        if(ids.has(item.id))throw new Error('The device library changed during scanning. Scan again.');
        ids.add(item.id);const reason=cleanupAgeReason(item,cutoff);
        if(reason)excluded[reason]++;else if(!item.backups.some(b=>b.state==='COMPLETE'&&b.entryId))excluded.backup++;else candidates.push(item);
      }
      if(hintOnly){
        // The header advertises a review opportunity. Cached hints never become cleanup approval.
        for(const item of pendingDeviceMedia(candidates))if(item.backupState==='backed-up')items.push(item);else excluded.backup++;
      }else{
        const verified=await verifyDeviceMedia(candidates,true,controller.signal);if(!current())return;
        for(const item of verified)if(item.verifiedBackup)items.push(item);else excluded.backup++;
      }
      checked+=page.items.length;cleanupState.update(s=>({...s,supported:true,settings,checked,limited}));
      cursor=page.nextCursor;if(cursor){if(cursors.has(cursor))throw new Error('Could not finish scanning. Try again.');cursors.add(cursor);}
    }while(cursor);
    if(checked!==total)throw new Error('The device library changed during scanning. Scan again.');
    if(current())cleanupState.set({supported:true,loading:false,hintOnly,settings,items,limited,error:'',checked,session,excluded});
  }catch(error){if(current())cleanupState.update(s=>({...s,loading:false,items:[],error:(error as Error).message}));}
}
export async function saveCleanup(settings:DeviceCleanupSettings){
  cleanupCutoff(settings.retentionMonths);
  await NativeSync.updateDeviceCleanupSettings(settings);await scanCleanup();
}
/** Fail closed for changed, unconfirmed and inaccessible files. Each Android prompt has at most 100 items. */
export async function runCleanup(chosen:VerifiedDeviceMedia[],onProgress:(moved:number,skipped:number)=>void,signal:AbortSignal){
  const start=get(cleanupState),expectedOwner=owner;
  if(!chosen.length||!start.session||start.loading||start.error||start.hintOnly)throw new Error('Review eligible files before cleanup.');
  const guard=()=>{if(signal.aborted||owner!==expectedOwner||get(cleanupState).session!==start.session)throw new Error('Cleanup stopped because this account or page changed.');};
  let moved=0,skipped=0,cancelled=false;running=true;
  try{for(let offset=0;offset<chosen.length;offset+=100){
    guard();const batch=chosen.slice(offset,offset+100);
    const settings=await NativeSync.getDeviceCleanupSettings();guard();
    if(settings.retentionMonths!==start.settings.retentionMonths)throw new Error('Cleanup age changed. Review the files again.');
    const page=await NativeSync.listDeviceMedia({ids:batch.map(i=>i.id),limit:100});guard();
    if(page.deviceSessionId!==start.session||!await ownsDevice(page,signal))throw new Error('Device connection changed. Review cleanup again.');
    const cutoff=cleanupCutoff(settings.retentionMonths);
    const matching=page.items.filter(i=>batch.some(old=>sameRevision(old,i))&&!cleanupAgeReason(i,cutoff));
    const verified=await verifyDeviceMedia(matching,true,signal);guard();
    const ready=verified.filter(i=>i.verifiedBackup);skipped+=batch.length-ready.length;
    if(ready.length){
      const result=await NativeSync.cleanupDeviceMedia({items:ready.map(selectionOf),deviceSessionId:start.session,retentionMonths:settings.retentionMonths});
      if(result.code)throw new Error(result.code);
      moved+=result.accepted;onProgress(moved,skipped);
      if(result.accepted<ready.length){cancelled=true;break;}
    }else onProgress(moved,skipped);
  }
  return {moved,skipped,cancelled};
  }finally{running=false;}
}
