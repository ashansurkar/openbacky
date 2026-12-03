import type {Entry} from './api';
import {PHONE_PREFIX,phoneEntry,type TimelineSlot} from './phone-timeline';
import {nativeMissing,recoverDeviceBackups,sameRevision,selectionOf,type DeviceCopyCandidate,type VerifiedDeviceMedia} from './device-library';
import type {CommandResult,DeviceMedia,DeviceMediaPage,DeviceMediaQuery,DeviceUploadRequest,DeviceUploadResult,SyncDestination} from './native-sync-contract';

/**
 * Photos on the Android app, step 2: what a selection of timeline tiles can do (rules in phone-timeline.ts).
 *
 * The planner is pure; the page only renders what it returns. A tile is one of:
 * - `phone`: only on this phone, on a positive verdict; `checking`: on this phone, no verdict yet;
 * - `both`: a server tile with its phone item (`phoneCopy`), or a phone tile whose copy answered (`copyId`);
 * - `cloud`: in openBacky only (or not yet compared with the phone).
 *
 * Actions:
 * - Back up: `phone` + `checking` tiles. The upload re-checks receipts and same-size copies first.
 * - Free up: `both` tiles with a phone item, verified again at the moment of action (never from the mark).
 * - Share: the openBacky tiles only; phone tiles are counted out.
 * - Delete… From this phone (needs device trash): `both` verified like Free up; `phone`/`checking` warn first.
 *   From openBacky: the page's own Photos delete (permissions, impact, Trash). Everywhere: the phone step
 *   first; only items the phone really trashed, plus openBacky-only tiles, then go to openBacky Trash.
 * Every phone call takes 1–100 distinct items, and only one device trash request runs at a time.
 */
export type SlotKind='phone'|'checking'|'both'|'cloud';
export const slotKind=(slot:TimelineSlot):SlotKind=>slot.phone?(slot.presence==='phone'?'phone':slot.presence==='both'?'both':'checking'):slot.phoneCopy?'both':'cloud';
/** The phone item behind a tile, when it is on this phone. */
export const phoneItem=(slot:TimelineSlot)=>slot.phone??slot.phoneCopy;
/** The openBacky entry behind a tile, when it is in openBacky. */
export const openBackyId=(slot:TimelineSlot)=>slot.phone?slot.copyId:slot.id;
export const isPhoneId=(id:string)=>id.startsWith(PHONE_PREFIX);
/** Server calls never see phone tiles: selection ids pass through this before any API path. */
export function serverIds(ids:Iterable<string>){return [...ids].filter(id=>!isPhoneId(id));}

export type DeleteChoice='phone'|'openbacky'|'everywhere';
export type PhonePlan={
  counts:Record<SlotKind,number>&{selected:number};
  summary:string;
  backUp:DeviceMedia[];
  freeUp:DeviceMedia[];
  /** openBacky tiles a share or the existing bulk actions can use; phone tiles are left out. */
  share:{ids:string[];left:number};
  /** Delete choices that fit, in sheet order, with what each would touch. */
  delete:{choice:DeleteChoice;phone:DeviceMedia[];openBacky:string[];unbacked:number}[];
  /** Why a choice or action is missing. */
  notes:string[];
};
const unique=(items:DeviceMedia[])=>[...new Map(items.map(item=>[item.id,item])).values()];
const plural=(count:number,one:string,many=one+'s')=>count.toLocaleString()+' '+(count===1?one:many);

export function planPhoneActions(slots:TimelineSlot[],options:{deviceTrash:boolean}):PhonePlan{
  const counts={selected:slots.length,phone:0,checking:0,both:0,cloud:0};
  for(const slot of slots)counts[slotKind(slot)]++;
  const onPhone=slots.filter(slot=>phoneItem(slot)),inOpenBacky=slots.filter(slot=>openBackyId(slot));
  const unbacked=onPhone.filter(slot=>slotKind(slot)!=='both');
  const phoneOf=(list:TimelineSlot[])=>unique(list.map(slot=>phoneItem(slot)!));
  const openBackyOf=(list:TimelineSlot[])=>[...new Set(list.map(slot=>openBackyId(slot)!))];
  const notes:string[]=[];
  const choices:PhonePlan['delete']=[];
  if(onPhone.length&&!options.deviceTrash)notes.push('Deleting from this phone needs Android 11 or later. You can still delete from openBacky.');
  if(onPhone.length&&options.deviceTrash)choices.push({choice:'phone',phone:phoneOf(onPhone),openBacky:[],unbacked:unbacked.length});
  if(inOpenBacky.length)choices.push({choice:'openbacky',phone:[],openBacky:openBackyOf(inOpenBacky),unbacked:0});
  if(onPhone.length&&inOpenBacky.length&&options.deviceTrash)choices.push({choice:'everywhere',phone:phoneOf(onPhone),openBacky:openBackyOf(inOpenBacky),unbacked:unbacked.length});
  const parts=[counts.phone+counts.checking?(counts.phone+counts.checking).toLocaleString()+' phone only':'',counts.both?counts.both.toLocaleString()+' on both':'',counts.cloud?counts.cloud.toLocaleString()+' only in openBacky':''].filter(Boolean);
  const share=slots.filter(slot=>!slot.phone).map(slot=>slot.id);
  return {
    counts,summary:parts.join(' · '),
    backUp:phoneOf(unbacked),
    freeUp:options.deviceTrash?phoneOf(onPhone.filter(slot=>slotKind(slot)==='both')):[],
    share:{ids:share,left:slots.length-share.length},
    delete:choices,notes,
  };
}

/** "Delete 3 photos?" and the line under it. */
export function deleteHeading(slots:TimelineSlot[]){
  const kinds=new Set(slots.map(slot=>slot.preview_kind)),noun=kinds.size===1&&kinds.has('video')?'video':kinds.size===1&&kinds.has('image')?'photo':'item';
  const counts={phone:0,checking:0,both:0,cloud:0};for(const slot of slots)counts[slotKind(slot)]++;
  const all=slots.length===1?'It is':slots.length===2?'Both are':`All ${slots.length.toLocaleString()} are`;
  const where=counts.both===slots.length?`${all} on this phone and in openBacky.`:counts.cloud===slots.length?`${all} only in openBacky.`:counts.phone+counts.checking===slots.length?`${all} only on this phone.`:
    [counts.phone+counts.checking?`${(counts.phone+counts.checking).toLocaleString()} only on this phone`:'',counts.both?`${counts.both.toLocaleString()} on both`:'',counts.cloud?`${counts.cloud.toLocaleString()} only in openBacky`:''].filter(Boolean).join(', ')+'.';
  return {title:`Delete ${plural(slots.length,noun)}?`,where,noun};
}

/** The only-copy warning before any phone delete that includes items not confirmed in openBacky. */
export function onlyCopyWarning(unbacked:DeviceMedia[],checking:number){
  const count=unbacked.length;
  return checking?`${count.toLocaleString()} ${count===1?'isn’t':'aren’t'} confirmed in openBacky. Deleting ${count===1?'it':'them'} from this phone may remove the only copy (recoverable from the phone's trash for about 30 days).`:
    `${count.toLocaleString()} ${count===1?'isn’t':'aren’t'} backed up. Deleting ${count===1?'it':'them'} from this phone removes the only copy (recoverable from the phone's trash for about 30 days).`;
}

export type PhoneDeps={
  list:(query:DeviceMediaQuery)=>Promise<DeviceMediaPage>;
  owns:(page:DeviceMediaPage)=>Promise<boolean>;
  verify:(items:DeviceMedia[],owned:boolean)=>Promise<VerifiedDeviceMedia[]>;
  trash:(input:{items:{id:string;revision:string}[]})=>Promise<CommandResult>;
};

/**
 * Free up and Remove from this phone: the check Backup runs before trashing (DeviceLibrary
 * prepareTrash/trash), at the moment of action. Only items whose openBacky copy answers with the
 * same size, on this account's device, are `confirmed`; anything changed or unconfirmed stays.
 */
export async function confirmPhoneCopies(items:DeviceMedia[],deps:Pick<PhoneDeps,'list'|'owns'|'verify'>){
  const chosen=unique(items).slice(0,100);
  const page=await deps.list({ids:chosen.map(item=>item.id),limit:100});
  const current=chosen.map(item=>page.items.find(value=>sameRevision(item,value))).filter((item):item is DeviceMedia=>!!item);
  const changed=chosen.filter(item=>!current.some(value=>value.id===item.id));
  const owned=await deps.owns(page).catch(()=>false);
  const verified=current.length?await deps.verify(current,owned):[];
  return {confirmed:verified.filter(item=>item.verifiedBackup) as DeviceMedia[],unconfirmed:verified.filter(item=>!item.verifiedBackup) as DeviceMedia[],changed};
}

export type PhoneTrashResult={trashed:DeviceMedia[];kept:DeviceMedia[];cancelled:boolean;error:string;unsure:boolean};
/**
 * The one way this page moves phone items to the phone's trash: `trashDeviceMedia`, which opens
 * Android's own confirmation. A cancel resolves `ignored`; only items the phone no longer lists
 * afterwards count as trashed. If that re-read fails, nothing counts as trashed (`unsure`).
 */
export async function trashPhoneItems(items:DeviceMedia[],deps:Pick<PhoneDeps,'list'|'trash'>):Promise<PhoneTrashResult>{
  const chosen=unique(items).slice(0,100);
  if(!chosen.length)return {trashed:[],kept:[],cancelled:false,error:'',unsure:false};
  let result:CommandResult;
  try{result=await deps.trash({items:chosen.map(selectionOf)});}
  catch(error){return {trashed:[],kept:chosen,cancelled:false,error:(error as Error).message||'Could not move files to the phone’s trash.',unsure:false};}
  if(result.code)return {trashed:[],kept:chosen,cancelled:false,error:result.code,unsure:false};
  if(result.status!=='accepted'||!result.accepted)return {trashed:[],kept:chosen,cancelled:true,error:'',unsure:false};
  try{
    const left=new Set((await deps.list({ids:chosen.map(item=>item.id),limit:100})).items.map(item=>item.id));
    return {trashed:chosen.filter(item=>!left.has(item.id)),kept:chosen.filter(item=>left.has(item.id)),cancelled:false,error:'',unsure:false};
  }catch{return {trashed:[],kept:chosen,cancelled:false,error:'',unsure:true};}
}

/** One openBacky delete target, with the phone item it pairs with on a `both` tile. */
export type EverywhereTarget={id:string;phoneId?:string};
/**
 * Delete everywhere: the phone step runs first. A cancelled, failed or unconfirmed phone step
 * deletes nothing in openBacky, not even openBacky-only tiles. After it, an openBacky copy goes to
 * Trash only when its phone item was really trashed (or it had none on this phone).
 */
export async function deleteEverywhere(phone:DeviceMedia[],targets:EverywhereTarget[],steps:{trashPhone:(items:DeviceMedia[])=>Promise<PhoneTrashResult>;trashOpenBacky:(ids:string[])=>Promise<{done:string[];failed:string[]}>}){
  const phoneStep=phone.length?await steps.trashPhone(phone):null;
  if(phoneStep&&(phoneStep.cancelled||phoneStep.error||phoneStep.unsure||!phoneStep.trashed.length))return {phone:phoneStep,openBacky:null,skipped:targets.map(target=>target.id)};
  const trashed=new Set(phoneStep?.trashed.map(item=>item.id)??[]);
  const ready=targets.filter(target=>!target.phoneId||trashed.has(target.phoneId)),skipped=targets.filter(target=>!ready.includes(target)).map(target=>target.id);
  const openBacky=ready.length?await steps.trashOpenBacky([...new Set(ready.map(target=>target.id))]):{done:[],failed:[]};
  return {phone:phoneStep,openBacky,skipped};
}

/** An openBacky entry the feed has not loaded (a `both` phone tile): enough for the delete dialog. */
export function copyEntry(slot:TimelineSlot):Entry{return {...phoneEntry(slot.phone!),id:slot.copyId!};}

export type BackupDeps=Pick<PhoneDeps,'list'|'owns'|'verify'>&{
  upload:(input:DeviceUploadRequest)=>Promise<DeviceUploadResult>;
  copies:(item:DeviceMedia,candidate:DeviceCopyCandidate,digests:string[])=>Promise<boolean>;
  /** Tests only: the openBacky listing searched for same-size copies. */
  pages?:()=>AsyncIterable<DeviceCopyCandidate[]>;
  signal?:AbortSignal;
};
/**
 * Back up: the upload path of DeviceLibrary (upload): re-read the selection, confirm existing
 * receipts, recover same-size copies in the chosen destination, then queue only what is left.
 * A receipt whose copy is in openBacky Trash answers 404, so that item is uploaded again.
 */
export async function backUpPhoneItems(items:DeviceMedia[],choice:{destination:SyncDestination;preserveFolders:boolean;createAlbums:boolean;deviceSessionId:string},deps:BackupDeps){
  const chosen=unique(items).slice(0,100);
  const current=await deps.list({ids:chosen.map(item=>item.id),limit:100});
  if(!await deps.owns(current)||current.deviceSessionId!==choice.deviceSessionId)throw new Error('Your device connection changed. Reconnect before uploading.');
  if(current.items.length!==chosen.length||chosen.some(item=>!current.items.some(value=>sameRevision(item,value))))throw new Error('A selected photo changed. Try again.');
  const verified=await deps.verify(current.items,true);
  if(verified.some(item=>item.backupState==='unknown'))throw new Error('Could not confirm an existing backup. Try again before uploading another copy.');
  const needed=verified.filter(item=>!item.verifiedBackup&&item.backupState!=='uploading');
  // Files the native scan just found missing from the whole account need no second library search.
  const unscanned=needed.filter(item=>!(item.backups.length===0&&nativeMissing(item)));
  const recovered=await recoverDeviceBackups(unscanned,deps.copies,deps.signal,undefined,{preferredDestination:choice.destination,preferredOnly:true,candidatePages:deps.pages});
  const remaining=needed.filter(item=>!recovered.has(item.id));
  const result=remaining.length?await deps.upload({items:remaining.map(selectionOf),destination:choice.destination,preserveFolders:choice.preserveFolders,createAlbums:choice.createAlbums,deviceSessionId:choice.deviceSessionId}):{jobs:[],skipped:0};
  if(result.skipped)throw new Error('Some photos could not be queued. They remain on your phone.');
  return {queued:result.jobs.length,already:verified.filter(item=>item.verifiedBackup).length+recovered.size,uploading:verified.filter(item=>item.backupState==='uploading').length};
}
