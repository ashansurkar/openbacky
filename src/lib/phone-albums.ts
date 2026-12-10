import type {DeviceMedia,DeviceMediaPage,DeviceMediaQuery,LocalMediaFolder,SyncStatus} from './native-sync-contract';
import {uploadedMediaCount} from './device-backup-setup';

/**
 * Phone albums are the phone's own media folders (Android MediaStore buckets: Camera,
 * Screenshots, WhatsApp Images…). Curated Google Photos or gallery albums are not readable.
 * Albums lists them beside openBacky albums; /albums/phone?folder=<id> opens one.
 */
export const phoneAlbumPath='/albums/phone';

/** The folder id is a native key (volume:path); it is untrusted text, resolved only by native. */
export function readPhoneAlbumFolder(value:string|null){
  return value&&value.length<=1024&&!/[\u0000-\u001f\u007f]/.test(value)?value:'';
}
export function phoneAlbumAddress(folder:string,params=new URLSearchParams()){
  const next=new URLSearchParams(params);next.set('folder',folder);
  return phoneAlbumPath+'?'+next;
}

/** Folders with photos or videos; document-only folders are not albums. */
export function phoneAlbumFolders(folders:LocalMediaFolder[]){
  return folders.filter(folder=>folder.images+folder.videos>0);
}

/** Newest first by each album's newest item; albums without a known cover keep size order after them. */
export function orderPhoneAlbums(folders:LocalMediaFolder[],covers:ReadonlyMap<string,DeviceMedia>){
  const stamp=(folder:LocalMediaFolder)=>{const item=covers.get(folder.id);return item?item.takenAt??item.addedAt:null;};
  return [...folders].sort((a,b)=>{
    const left=stamp(a),right=stamp(b);
    if(left!==null&&right!==null&&left!==right)return right-left;
    if((left===null)!==(right===null))return left===null?1:-1;
    return b.images+b.videos-(a.images+a.videos)||a.name.localeCompare(b.name);
  });
}

/**
 * One cover per album. Each native listing reads the whole phone catalog once and pages from a
 * short-lived snapshot, so walk the newest-first listing page by page, and look up the few
 * albums still missing one at a time instead of one full scan per album.
 */
export async function findPhoneAlbumCovers(list:(query:DeviceMediaQuery)=>Promise<DeviceMediaPage>,folders:string[],options:{pages?:number;lookups?:number;signal?:AbortSignal}={}){
  const covers=new Map<string,DeviceMedia>(),wanted=new Set(folders);
  let cursor:string|null=null;
  for(let page=0;page<(options.pages??10)&&covers.size<wanted.size;page++){
    if(options.signal?.aborted)return covers;
    const result=await list({limit:100,cursor,sort:'newest'});
    for(const item of result.items)if(wanted.has(item.folderId)&&!covers.has(item.folderId))covers.set(item.folderId,item);
    cursor=result.nextCursor;if(!cursor)break;
  }
  let lookups=options.lookups??12;
  for(const folder of folders){
    if(covers.has(folder))continue;
    if(options.signal?.aborted||lookups--<=0)break;
    const result=await list({folder,limit:1,sort:'newest'}).catch(()=>null);
    const item=result?.items.find(item=>item.folderId===folder);if(item)covers.set(folder,item);
  }
  return covers;
}

export type PhoneAlbumState={total:number;uploaded:number|null};
export function phoneAlbumState(folder:LocalMediaFolder):PhoneAlbumState{
  return {total:folder.images+folder.videos,uploaded:uploadedMediaCount(folder,['image','video'])};
}
/** Short card line. Unknown counts say nothing rather than guess. */
export function phoneAlbumSummary({total,uploaded}:PhoneAlbumState){
  const items=`${total.toLocaleString()} ${total===1?'item':'items'}`;
  if(uploaded===null)return {items,status:'',complete:false};
  const left=Math.max(0,total-uploaded);
  return {items,status:left?`${left.toLocaleString()} not backed up`:'Backed up',complete:!left};
}

/**
 * Whether this phone's account match is already under way or finished in the last two minutes, so
 * opening Albums or a phone album need not start another one. Another account's match never counts.
 */
export function backupMatchFresh(status:Pick<SyncStatus,'matching'|'deviceSessionId'>,userId:string,now=Date.now(),maxAge=120000){
  const scan=status.matching;
  if(!scan||!status.deviceSessionId||scan.deviceSessionId!==status.deviceSessionId||scan.accountId&&scan.accountId!==userId)return false;
  return scan.state==='queued'||scan.state==='running'||scan.state==='waiting'||scan.state==='complete'&&now-(scan.completedAt??0)<maxAge;
}

/** Albums whose cover must be read again: new ones, and ones whose size changed since the last read. */
export function staleCovers(folders:LocalMediaFolder[],previous:LocalMediaFolder[],covers:ReadonlyMap<string,DeviceMedia>){
  const sizes=new Map(previous.map(folder=>[folder.id,folder.images+folder.videos]));
  return folders.filter(folder=>!covers.has(folder.id)||sizes.get(folder.id)!==folder.images+folder.videos).map(folder=>folder.id);
}
