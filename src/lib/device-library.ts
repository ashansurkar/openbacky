import {contentFingerprint,FINGERPRINT_ALGORITHM,FINGERPRINT_CHUNK} from './content-fingerprint';
import type {Entry} from './api';
import {sha256Hex} from './sha256';
import type {DeviceMedia,DeviceMediaBackup,DeviceMediaPage,DeviceMediaSelection,SyncDestination} from './native-sync-contract';

export type DeviceBackupState='backed-up'|'not-backed-up'|'uploading'|'failed'|'unknown'|'checking';
export type VerifiedDeviceMedia=DeviceMedia&{backupState:DeviceBackupState;verifiedBackup:DeviceMediaBackup|null};
export const selectionOf=(item:DeviceMedia):DeviceMediaSelection=>({id:item.id,revision:item.revision});

/** Retry read-only transport failures, never HTTP errors, invalid content, or cancelled checks. */
async function backupFetch(path:string,options:RequestInit):Promise<Response>{
  const signal=AbortSignal.any([...(options.signal?[options.signal]:[]),AbortSignal.timeout(120_000)]);
  options={...options,signal};
  for(let attempt=0;;attempt++){
    if(signal?.aborted)throw signal.reason||new DOMException('Backup check cancelled.','AbortError');
    try{return await fetch(path,options);}catch(error){
      if(signal?.aborted||attempt>=2||!['GET','HEAD'].includes(options.method||'GET')||
        !(error instanceof TypeError||error instanceof DOMException&&error.name==='NetworkError'))throw error;
      await new Promise<void>((resolve,reject)=>{
        const abort=()=>{clearTimeout(timer);signal?.removeEventListener('abort',abort);reject(signal?.reason||new DOMException('Backup check cancelled.','AbortError'));};
        const timer=setTimeout(()=>{signal?.removeEventListener('abort',abort);resolve();},attempt===0?250:1000);
        signal?.addEventListener('abort',abort,{once:true});if(signal?.aborted)abort();
      });
    }
  }
}

/** Own browser account only: never inherit a household/admin browsing space. */
export async function ownApi(path:string,method='GET',body?:unknown,signal?:AbortSignal){
  const response=await backupFetch('/api'+path,{method,headers:{'X-Openbacky':'1',...(body?{'Content-Type':'application/json'}:{})},body:body?JSON.stringify(body):undefined,signal});
  const value=await response.json();if(!response.ok)throw new Error(value.error||'Could not verify this account.');return value;
}
export async function ownsDevice(page:Pick<DeviceMediaPage,'deviceSessionId'|'origin'>,signal?:AbortSignal){
  if(!page.deviceSessionId||!page.origin)return false;
  if(new URL(page.origin).origin!==location.origin)return false;
  const data=await ownApi('/device-sessions','GET',undefined,signal);return data.deviceSessions.some((session:{id:string})=>session.id===page.deviceSessionId);
}
/** Native matches are re-proven daily; a miss lasts a week unless same-size remote files change, which the native scan checks itself. */
export const MATCH_MAX_AGE=86_400_000,MISSING_MAX_AGE=7*MATCH_MAX_AGE;
/** Render local media immediately; a pending receipt is never cleanup confirmation. */
export function pendingDeviceMedia(items:DeviceMedia[]):VerifiedDeviceMedia[]{return items.map(item=>{
  const cache=item.cachedStatus,age=cache?Date.now()-cache.checkedAt:Infinity;
  const usable=cache&&age>=0&&age<(cache.state==='not-backed-up'?MISSING_MAX_AGE:MATCH_MAX_AGE)&&(cache.state==='not-backed-up'||item.backups.some(backup=>backup.state==='COMPLETE'&&backup.entryId===cache.entryId));
  return {...item,verifiedBackup:null,backupState:usable?cache.state:item.backups.length?'checking':'not-backed-up'};
});}
/** The native scan already searched the account for this exact file revision; a fresh "not backed up" verdict needs no second library search. */
export const nativeMissing=(item:DeviceMedia,now=Date.now())=>{
  const cache=item.cachedStatus,age=cache?now-cache.checkedAt:Infinity;
  return cache?.state==='not-backed-up'&&!cache.entryId&&age>=0&&age<MISSING_MAX_AGE;
};
export type ReceiptChecks=Map<string,Promise<{status:number;size:string|null}>>;
/** Whether an openBacky copy still exists, read-only: status and Content-Length of its download. */
export async function entryReceipt(entryId:string,signal?:AbortSignal){
  const response=await backupFetch('/api/entries/'+encodeURIComponent(entryId)+'/download',{method:'HEAD',headers:{'X-Openbacky':'1'},signal});
  return {status:response.status,size:response.headers.get('Content-Length')};
}
export async function verifyDeviceMedia(items:DeviceMedia[],owned:boolean,signal?:AbortSignal,onBatch?:(items:VerifiedDeviceMedia[])=>void,receipts:ReceiptChecks=new Map()):Promise<VerifiedDeviceMedia[]>{
  // Bound network concurrency; offline/unavailable responses never become confirmed backup badges.
  const result:VerifiedDeviceMedia[]=[];
  let next=0;
  await Promise.all(Array.from({length:Math.min(4,items.length)},async()=>{
    while(next<items.length){
      if(signal?.aborted)throw new Error('Backup check cancelled.');
      const index=next++,item=items[index];
      let verifiedBackup:DeviceMediaBackup|null=null,uncertain=false;
      if(owned)for(const backup of item.backups.filter(value=>value.state==='COMPLETE'&&value.entryId)){
        try{
          let check=receipts.get(backup.entryId!);
          if(!check){check=backupFetch('/api/entries/'+encodeURIComponent(backup.entryId!)+'/download',{method:'HEAD',headers:{'X-Openbacky':'1'},signal}).then(response=>({status:response.status,size:response.headers.get('Content-Length')}));receipts.set(backup.entryId!,check);}
          const response=await check;
          if(response.status>=200&&response.status<300&&response.size!==null&&Number(response.size)===item.size){verifiedBackup=backup;break;}
          if(response.status!==404&&response.status!==403)uncertain=true;
        }catch{uncertain=true;}
      }
      const uploading=item.backups.some(value=>!['COMPLETE','CANCELLED','FAILED_PERMANENT'].includes(value.state));
      const failed=item.backups.some(value=>value.state==='FAILED_PERMANENT'||value.state==='FAILED_RETRYABLE');
      const backupState:DeviceBackupState=verifiedBackup?'backed-up':!owned&&item.backups.length||uncertain?'unknown':failed?'failed':uploading?'uploading':'not-backed-up';
      const checked={...item,backupState,verifiedBackup};result[index]=checked;
      if(!signal?.aborted)onBatch?.([checked]);
    }
  }));
  return result;
}
export function unconfirmedCount(items:VerifiedDeviceMedia[]){return items.filter(item=>!item.verifiedBackup).length;}
export function sameRevision(original:DeviceMediaSelection,current:DeviceMediaSelection){return original.id===current.id&&original.revision===current.revision;}

export type DeviceCopyCandidate={id:string;name:string;size:number;created:number;capture_time?:number|null;parent:string|null;connector_id:string|null;dateMatch:boolean;kind?:string;preferred?:boolean};
/** Names and dates only rank candidates. Auto backup names differ and local receipts can be lost. */
async function* candidatePages(signal?:AbortSignal,preferred?:SyncDestination|null,preferredOnly=false):AsyncGenerator<DeviceCopyCandidate[]>{
  const seenEntries=new Set<string>();
  async function* pages(params:URLSearchParams,priority:boolean):AsyncGenerator<DeviceCopyCandidate[]>{
    let cursor:string|null=null;const seen=new Set<string>();
    do{
      if(signal?.aborted)throw new Error('Backup check cancelled.');
      const query=new URLSearchParams(params);if(cursor)query.set('cursor',cursor);
      const page=await ownApi('/entries?'+query,'GET',undefined,signal);
      const entries=page.entries.filter((entry:DeviceCopyCandidate)=>!seenEntries.has(entry.id));
      for(const entry of entries)seenEntries.add(entry.id);
      yield entries.map((entry:DeviceCopyCandidate)=>({...entry,preferred:priority}));
      cursor=page.nextCursor;
      if(cursor&&seen.has(cursor))throw new Error('Could not finish checking existing backups. Try again before uploading.');
      if(cursor)seen.add(cursor);
    }while(cursor);
  }
  if(preferred){
    // Folder organization can place photos several levels below the selected destination.
    // A removed destination must not prevent searching the rest of the owned library.
    try{
      if(preferred.parentId){
        const folders=[preferred.parentId],visited=new Set(folders);
        for(let index=0;index<folders.length;index++)for await(const entries of pages(new URLSearchParams({view:'files',parent:folders[index],limit:'200'}),true)){
          for(const entry of entries)if(entry.kind==='folder'&&!visited.has(entry.id)){visited.add(entry.id);folders.push(entry.id);}
          yield entries.filter(entry=>entry.kind!=='folder');
        }
      }else yield* pages(new URLSearchParams({view:'media',connector:preferred.connectorId||'',limit:'200'}),true);
    }catch(error){if(signal?.aborted||preferredOnly)throw error;}
  }
  // A chosen upload folder is searched alone: a copy elsewhere must not stop a deliberate upload here.
  if(!preferredOnly)yield* pages(new URLSearchParams({view:'media',connector:'all',limit:'200'}),false);
}
/** Reuse a bounded remote traversal within one folder check; fingerprints are still verified live. */
export function deviceCopyTraversal(signal?:AbortSignal,preferred?:SyncDestination|null){
  const source=candidatePages(signal,preferred),saved:DeviceCopyCandidate[][]=[];let done=false,count=0,overflow=false;
  return async function*():AsyncGenerator<DeviceCopyCandidate[]>{
    if(overflow){yield* candidatePages(signal,preferred);return;}
    for(const entries of saved){if(signal?.aborted)throw new Error('Backup check cancelled.');yield entries;}
    while(!done){
      const next=await source.next();done=!!next.done;if(done)break;
      const entries=next.value;count+=entries.length;
      if(count<=10000)saved.push(entries);else overflow=true;
      yield entries;
    }
  };
}
export async function deviceCopyCandidates(items:DeviceMedia[],signal?:AbortSignal,preferred?:SyncDestination|null):Promise<Map<number,DeviceCopyCandidate[]>>{
  const sizes=new Set(items.map(item=>item.size)),matches=new Map<number,DeviceCopyCandidate[]>();
  for await(const entries of candidatePages(signal,preferred))for(const entry of entries)if(sizes.has(entry.size)){
    const group=matches.get(entry.size)||[];group.push(entry);matches.set(entry.size,group);
  }
  return matches;
}
function rankDeviceCopies(item:DeviceMedia,candidates:DeviceCopyCandidate[]){
  return candidates.map(entry=>({...entry,dateMatch:Math.abs((entry.capture_time??entry.created)-item.addedAt)<1000}))
    .sort((a,b)=>Number(!!b.preferred)-Number(!!a.preferred)||Number(b.name===item.name)-Number(a.name===item.name)||Number(b.dateMatch)-Number(a.dateMatch));
}
export async function findDeviceCopies(item:DeviceMedia,signal?:AbortSignal,preferred?:SyncDestination|null):Promise<DeviceCopyCandidate[]>{
  return rankDeviceCopies(item,(await deviceCopyCandidates([item],signal,preferred)).get(item.size)||[]);
}
/** Compare each catalog page immediately; a match need not wait for unrelated storage. */
export async function recoverDeviceBackups(items:DeviceMedia[],verify:(item:DeviceMedia,candidate:DeviceCopyCandidate,digests:string[])=>Promise<boolean>,signal?:AbortSignal,onProgress:(bytes:number)=>void=()=>{},options:{candidatePages?:()=>AsyncIterable<DeviceCopyCandidate[]>;preferredDestination?:SyncDestination|null;preferredOnly?:boolean;onRecovered?:(item:DeviceMedia)=>Promise<void>;onStage?:(stage:'find-saved-copies'|'read-fingerprint')=>void}={}){
  const recovered=new Set<string>();if(!items.length)return recovered;
  options.onStage?.('find-saved-copies');
  for await(const candidates of (options.candidatePages?.()??candidatePages(signal,options.preferredDestination,options.preferredOnly))){
    const digests=new Map<string,string[]>();
    for(const item of items){
      if(recovered.has(item.id))continue;
      for(const candidate of rankDeviceCopies(item,candidates.filter(entry=>entry.size===item.size))){
        let hashes=digests.get(candidate.id);
        if(!hashes){options.onStage?.('read-fingerprint');hashes=await deviceCopyDigests(candidate,onProgress,signal);digests.set(candidate.id,hashes);}
        if(signal?.aborted)throw new Error('Backup check cancelled.');
        if(await verify(item,candidate,hashes)){recovered.add(item.id);await options.onRecovered?.(item);break;}
      }
    }
    if(recovered.size===items.length)break;
    options.onStage?.('find-saved-copies');
  }
  return recovered;
}
/** Stored, server-verified fingerprints avoid downloading the original to this phone. */
export async function deviceCopyDigests(entry:Pick<DeviceCopyCandidate,'id'|'size'>,onProgress:(bytes:number)=>void=()=>{},signal?:AbortSignal):Promise<string[]>{
  const response=await backupFetch('/api/entries/'+encodeURIComponent(entry.id)+'/fingerprint',{headers:{'X-Openbacky':'1'},signal});
  if([404,405,501].includes(response.status))return copyDigests(entry,onProgress,signal); // Older server fallback.
  if(!response.ok)throw new Error('Could not check the saved file fingerprint.');
  const value=await response.json(),fingerprint=contentFingerprint(entry.size,value.digests);
  if(value.algorithm!==FINGERPRINT_ALGORITHM||value.chunkSize!==FINGERPRINT_CHUNK||value.size!==entry.size||!fingerprint)throw new Error('The saved file fingerprint is unavailable or changed.');
  return fingerprint.digests;
}
export const DEVICE_COMPARE_CHUNK=FINGERPRINT_CHUNK;
/** Keep downloads bounded even if a provider ignores Range or supplies a bad response body. */
export async function copyDigests(entry:Pick<DeviceCopyCandidate,'id'|'size'>,onProgress:(bytes:number)=>void=()=>{},signal?:AbortSignal):Promise<string[]>{
  if(!Number.isSafeInteger(entry.size)||entry.size<=0||Math.ceil(entry.size/DEVICE_COMPARE_CHUNK)>4096)throw new Error('This file is too large to compare.');
  const digests:string[]=[];
  for(let offset=0;offset<entry.size;offset+=DEVICE_COMPARE_CHUNK){
    const length=Math.min(DEVICE_COMPARE_CHUNK,entry.size-offset),end=offset+length-1;
    const response=await backupFetch('/api/entries/'+encodeURIComponent(entry.id)+'/download',{headers:{'X-Openbacky':'1',Range:`bytes=${offset}-${end}`},signal});
    const range=`bytes ${offset}-${end}/${entry.size}`;
    if(!response.ok||response.status===206&&response.headers.get('Content-Range')!==range||response.status!==206&&!(offset===0&&length===entry.size&&response.status===200)) {await response.body?.cancel();throw new Error('The remote file changed or could not be compared.');}
    const reader=response.body?.getReader();if(!reader)throw new Error('The remote file could not be read.');
    const chunks:Uint8Array[]=[];let received=0;
    try{while(true){const next=await reader.read();if(next.done)break;received+=next.value.byteLength;if(received>length)throw new Error('The remote file size changed.');chunks.push(next.value);}}catch(reason){await reader.cancel();throw reason;}finally{reader.releaseLock();}
    if(received!==length)throw new Error('The remote file size changed.');
    const bytes=new Uint8Array(length);let index=0;for(const chunk of chunks){bytes.set(chunk,index);index+=chunk.byteLength;}
    digests.push(await sha256Hex(bytes));onProgress(end+1);
  }
  return digests;
}

/** Presentation adapter only: local tiles never receive stored-file actions or API paths. */
export function deviceMediaEntry(item:DeviceMedia):Entry{return {id:item.id,parent:null,name:item.name,kind:'file',size:item.size,mime:item.kind==='video'?'video/mp4':'image/jpeg',created:item.addedAt,modified:item.modifiedAt,connector_id:null,preview_kind:item.kind==='video'?'video':'image'};}
