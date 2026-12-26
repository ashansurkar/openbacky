import type {Entry} from './api';
import type {DeviceMedia} from './native-sync-contract';
import {photoCalendarTime,type MediaSort,type SortDirection} from './media-presentation';
import {deviceMediaEntry,nativeMissing,pendingDeviceMedia} from './device-library';
import type {FileTypeFilter} from './file-type-filter';

/**
 * Photos on the Android app: phone media and openBacky media in one timeline. Step 1 is the view;
 * step 2 (src/lib/phone-actions.ts) adds the actions: phone tiles select, and Back up, Free up,
 * Share and Delete… act on what the selection holds.
 *
 * Merge: server feed items keep their order; phone items slot in by `takenAt ?? addedAt`. A phone
 * item whose openBacky copy (a COMPLETE backup's `entryId`, or a backed-up `cachedStatus.entryId`)
 * is in the loaded feed with the same size is one tile: the server entry, marked `both`.
 *
 * Presence is backup truth, never "is it in the loaded window": an unmatched phone item is `both`
 * when its copy answers a HEAD check (or a fresh native match says so), and `phone` only on a
 * positive verdict: a fresh native "not backed up" (`nativeMissing`) or every receipt's copy gone
 * (404/403). No receipt and no native verdict is the absence of a check, so it is `checking` (no
 * mark), as are stale verdicts and uploads in flight; a phone album page searches the account
 * before calling those missing. Server items are `cloud` unless matched; with limited photo access,
 * or older than the phone has been read, they carry no mark.
 *
 * Rules (see `phoneScope`):
 * | Photos state | Marks | Phone-only tiles |
 * |---|---|---|
 * | Date taken, newest first (created, desc), any grouping, root or All locations | yes | yes |
 * | + Date taken (bridges with content-date paging) | yes | matching captures only |
 * | + Photos or Videos file type | yes | matching kind only |
 * | + Favourites, tag, name, date added range, or one storage location | yes | no |
 * | Recently added, oldest first, name/type/size sorts | no | no (server-only Photos) |
 * | Shared folders, another person's space, search, received shares | no | no |
 * Show: Everything; Not backed up = `phone`; On this phone = `phone` + `both`; Only in openBacky = `cloud`.
 *
 * A `both` server tile carries its phone item as `phoneCopy` (never `phone`: that makes a phone tile);
 * a `both` phone tile whose copy is not loaded carries that entry as `copyId`. Phone ids (`phone:`)
 * may sit in a selection, but server calls only ever see `serverIds()`. Marks never authorise a
 * delete: Free up and Delete from this phone check the copy again at the moment of action.
 *
 * Paging: current native pages use the content timestamp; older bridges page by date added, so the timeline renders only down to a horizon
 * that both sources have covered; the rest waits for Load more. The phone library is never loaded
 * whole: each step reads at most a few pages of 100.
 */
export type Presence='phone'|'cloud'|'both'|'checking';
export type PhoneShow='all'|'not-backed-up'|'on-phone'|'cloud-only';
export type ReceiptVerdict='present'|'missing'|'unknown';
/** `phone`: a phone tile. `phoneCopy`: the phone item behind a `both` server tile (never `phone`, which
 *  would turn the tile into a phone tile). `copyId`: the openBacky entry behind a `both` phone tile
 *  whose copy is not in the loaded feed. */
export type TimelineSlot=Entry&{presence?:Presence;phone?:DeviceMedia;phoneCopy?:DeviceMedia;copyId?:string;pendingUpload?:true};

export const PHONE_PREFIX='phone:';
export const phoneShows:[PhoneShow,string][]=[['all','Everything'],['not-backed-up','Not backed up'],['on-phone','On this phone'],['cloud-only','Only in openBacky']];
/** Show choices that still make sense; without phone-only tiles, only Everything and Only in openBacky do. */
export const phoneShowChoices=(phoneOnly:boolean)=>phoneOnly?phoneShows:phoneShows.filter(([key])=>key==='all'||key==='cloud-only');
export function readPhoneShow(value:string|null,phoneOnly=true):PhoneShow{return phoneShowChoices(phoneOnly).some(([key])=>key===value)?value as PhoneShow:'all';}
const PHONE_ONLY_KEY='openbacky.photos.phone-only';
const deviceStorage=()=>{try{return typeof localStorage==='undefined'?null:localStorage;}catch{return null;}};
/** Whether Photos on this device mixes in photos that are only on the phone (not backed up). On unless turned off here. */
export function phoneOnlyShown(storage:Pick<Storage,'getItem'>|null=deviceStorage()){try{return storage?.getItem(PHONE_ONLY_KEY)!=='hidden';}catch{return true;}}
export function setPhoneOnlyShown(shown:boolean,storage:Pick<Storage,'setItem'|'removeItem'>|null=deviceStorage()){
  try{if(shown)storage?.removeItem(PHONE_ONLY_KEY);else storage?.setItem(PHONE_ONLY_KEY,'hidden');}catch{/* Storage unavailable: the choice lasts until the app closes. */}
}
export const presenceLabels:Record<Exclude<Presence,'checking'>,string>={phone:'On this phone only, not backed up',cloud:'In openBacky only',both:'On this phone and in openBacky'};

export const deviceStamp=(item:Pick<DeviceMedia,'takenAt'|'addedAt'>)=>item.takenAt??item.addedAt;
/** Server photo capture times are the EXIF wall clock stored as UTC (server/media-worker.ts);
 *  phone times are true instants, so photos shift by the local offset to sort and group alike. */
export const timelineStamp=(item:Pick<DeviceMedia,'takenAt'|'addedAt'|'kind'>)=>{const stamp=deviceStamp(item);return item.kind==='image'?stamp-new Date(stamp).getTimezoneOffset()*60000:stamp;};
export const isPhoneSlot=(slot:Pick<TimelineSlot,'id'>&{phone?:unknown})=>!!slot.phone||slot.id.startsWith(PHONE_PREFIX);

/** openBacky entries this phone item may already be: receipts first, then the native content match. */
export function entryCandidates(item:DeviceMedia){
  const ids=item.backups.filter(backup=>backup.state==='COMPLETE'&&backup.entryId).map(backup=>backup.entryId!);
  if(item.cachedStatus?.state==='backed-up'&&item.cachedStatus.entryId)ids.push(item.cachedStatus.entryId);
  return [...new Set(ids)];
}

/** Presentation only: a phone tile never gets stored-file actions or API paths. */
export function phoneEntry(item:DeviceMedia):Entry{
  return {...deviceMediaEntry(item),id:PHONE_PREFIX+item.id,capture_time:timelineStamp(item)};
}

const inFlight=(item:DeviceMedia)=>item.backups.some(backup=>!['COMPLETE','CANCELLED','FAILED_PERMANENT'].includes(backup.state));
/** Presence of a phone item whose copy is not in the loaded feed. */
export function phonePresence(item:DeviceMedia,receipts:ReadonlyMap<string,ReceiptVerdict>):Presence{
  const candidates=entryCandidates(item),verdicts=candidates.map(id=>receipts.get(id));
  if(verdicts.includes('present'))return 'both';
  if(inFlight(item))return 'checking';
  // Every receipt's copy answered 404 or 403: it is gone.
  if(candidates.length&&verdicts.every(verdict=>verdict==='missing'))return 'phone';
  if(nativeMissing(item))return 'phone';
  // A fresh native match with its receipt; pendingDeviceMedia drops stale ones.
  const [pending]=pendingDeviceMedia([item]);
  if(pending.backupState==='backed-up'&&!verdicts.includes('missing'))return 'both';
  return 'checking';
}
/** The openBacky entry a `both` phone tile stands for: the receipt whose HEAD passed, else the fresh native match. */
export function phoneCopyId(item:DeviceMedia,receipts:ReadonlyMap<string,ReceiptVerdict>){
  const present=entryCandidates(item).find(id=>receipts.get(id)==='present');
  if(present)return present;
  return phonePresence(item,receipts)==='both'?item.cachedStatus?.entryId||undefined:undefined;
}

export type PhoneScope={marks:boolean;phoneTiles:boolean;kind:'image'|'video'|''};
/** Where the merged timeline applies; anything else is today's server-only Photos. `phoneOnly` false keeps
 *  photos that are only on this phone out while backed-up photos keep their marks. */
export function phoneScope(state:{available:boolean;photosFeed:boolean;sort:MediaSort;direction:SortDirection;location:string;favourite:boolean;tag:string;name:string;from:string;to:string;fileType:FileTypeFilter;phoneOnly?:boolean}):PhoneScope{
  const marks=state.available&&state.photosFeed&&state.sort==='created'&&state.direction==='desc';
  const kind=state.fileType==='image'||state.fileType==='video'?state.fileType:'';
  const narrowed=state.favourite||!!state.tag||!!state.name.trim()||!!state.from||!!state.to||!['root','all'].includes(state.location)||(!!state.fileType&&!kind);
  return {marks,phoneTiles:marks&&!narrowed&&state.phoneOnly!==false,kind};
}

/** The oldest stamp both sources have fully covered; slots below it wait for the next page. */
export function timelineHorizon(server:{more:boolean;oldest:number},device:{more:boolean;oldest:number}){
  return Math.max(server.more?server.oldest:-Infinity,device.more?device.oldest:-Infinity);
}

/** `horizon` drops what is not yet covered when phone tiles are inserted; `covered` is how far the
 *  phone has been read, so older unmatched server items are not yet called "only in openBacky". */
export function mergeTimeline(entries:TimelineSlot[],device:DeviceMedia[],options:{receipts:ReadonlyMap<string,ReceiptVerdict>;horizon:number;covered?:number;phoneTiles:boolean;kind?:'image'|'video'|'';limited:boolean;pendingJobs?:ReadonlySet<string>}):TimelineSlot[]{
  const horizon=options.phoneTiles?options.horizon:-Infinity,covered=options.covered??-Infinity;
  const byId=new Map(entries.filter(entry=>!entry.pendingUpload).map(entry=>[entry.id,entry])),matched=new Map<string,DeviceMedia>(),loose:TimelineSlot[]=[];
  for(const item of device){
    const copy=entryCandidates(item).map(id=>byId.get(id)).find(entry=>entry&&entry.size===item.size);
    if(copy){if(!matched.has(copy.id))matched.set(copy.id,item);continue;}
    // A pending upload tile already stands for this item.
    if(!options.phoneTiles||options.pendingJobs&&item.backups.some(backup=>options.pendingJobs!.has(backup.jobId)))continue;
    if(options.kind&&item.kind!==options.kind||deviceStamp(item)<horizon)continue;
    const presence=phonePresence(item,options.receipts),copyId=presence==='both'?phoneCopyId(item,options.receipts):undefined;
    loose.push({...phoneEntry(item),phone:item,presence,...(copyId?{copyId}:{})});
  }
  loose.sort((a,b)=>deviceStamp(b.phone!)-deviceStamp(a.phone!)||a.id.localeCompare(b.id));
  const result:TimelineSlot[]=[];let next=0;
  for(const entry of entries){
    const stamp=photoCalendarTime(entry);
    if(stamp<horizon)continue;
    while(next<loose.length&&deviceStamp(loose[next].phone!)>stamp)result.push(loose[next++]);
    const copy=matched.get(entry.id);
    result.push(entry.pendingUpload?entry:copy?{...entry,presence:'both',phoneCopy:copy}:{...entry,presence:options.limited||stamp<covered?'checking':'cloud'});
  }
  while(next<loose.length)result.push(loose[next++]);
  return result;
}

export function showSlots<T extends {presence?:Presence}>(slots:T[],show:PhoneShow){
  if(show==='all')return slots;
  return slots.filter(slot=>show==='not-backed-up'?slot.presence==='phone':show==='on-phone'?slot.presence==='phone'||slot.presence==='both':slot.presence==='cloud');
}

/** Copies to confirm with a HEAD request: unmatched, not yet checked, and inside the covered window. */
export function receiptTargets(device:DeviceMedia[],loaded:ReadonlySet<string>,receipts:ReadonlyMap<string,ReceiptVerdict>,horizon:number){
  const targets=new Map<string,number>();
  for(const item of device){
    if(deviceStamp(item)<horizon)continue;
    const candidates=entryCandidates(item);
    if(candidates.some(id=>loaded.has(id)))continue;
    for(const id of candidates)if(!receipts.has(id)&&!targets.has(id))targets.set(id,item.size);
  }
  return [...targets].map(([id,size])=>({id,size}));
}

/** Bounded like the backup checks: four at a time, only 404 and 403 count as gone. */
export async function checkReceipts(targets:{id:string;size:number}[],head:(id:string,signal?:AbortSignal)=>Promise<{status:number;size:string|null}>,signal?:AbortSignal){
  const verdicts=new Map<string,ReceiptVerdict>();let next=0;
  await Promise.all(Array.from({length:Math.min(4,targets.length)},async()=>{
    while(next<targets.length&&!signal?.aborted){
      const target=targets[next++];
      try{const response=await head(target.id,signal);verdicts.set(target.id,response.status>=200&&response.status<300&&Number(response.size)===target.size?'present':response.status===404||response.status===403?'missing':'unknown');}
      catch{verdicts.set(target.id,'unknown');}
    }
  }));
  return verdicts;
}
