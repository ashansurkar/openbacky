import type {Entry} from './api';
import {contentFingerprint,FINGERPRINT_ALGORITHM,FINGERPRINT_CHUNK} from './content-fingerprint';
import {ownApi} from './device-library';
export type DuplicateGroup={key:string;entries:Entry[];potentialBytes:number};
export type DuplicateScan={groups:DuplicateGroup[];files:number;compared:number;unavailable:number;checkedAt:number};
export type ScanProgress={phase:'listing'|'comparing';files:number;compared:number;candidates:number};
type Request=(path:string,method?:string,body?:unknown,signal?:AbortSignal)=>Promise<any>;
export function fingerprintKey(value:any,size:number){
 const fingerprint=value?.algorithm===FINGERPRINT_ALGORITHM&&value.chunkSize===FINGERPRINT_CHUNK&&value.size===size?contentFingerprint(size,value.digests):null;
 if(!fingerprint)throw Error('This file could not be compared.');
 return JSON.stringify([fingerprint.algorithm,fingerprint.size,fingerprint.digests]);
}
/** Only the signed-in account. Never inherit the administrator's current browsing space. */
export async function scanDuplicates(owner:string,location:string,signal:AbortSignal,onProgress:(progress:ScanProgress)=>void=()=>{},request:Request=ownApi):Promise<DuplicateScan>{
 const files=new Map<string,Entry>(),cursors=new Set<string>();let cursor:string|null=null;
 do{
  signal.throwIfAborted();
  const params=new URLSearchParams({view:'recent',connector:'all',limit:'200',...(cursor?{cursor}:{})});
  const page=await request('/entries?'+params,'GET',undefined,signal);
  for(const entry of page.entries as Entry[])if(entry.owner===owner&&entry.kind==='file'&&!entry.libraryShare&&Number.isSafeInteger(entry.size)&&entry.size>=0&&(location==='all'||(entry.connector_id||'managed')===location))files.set(entry.id,entry);
  onProgress({phase:'listing',files:files.size,compared:0,candidates:0});
  cursor=page.nextCursor||null;
  if(cursor&&cursors.has(cursor))throw Error('The file listing changed. Scan again to finish the review.');
  if(cursor)cursors.add(cursor);
 }while(cursor);
 const sizes=new Map<number,Entry[]>();for(const entry of files.values()){const group=sizes.get(entry.size)||[];group.push(entry);sizes.set(entry.size,group);}
 const candidates=[...sizes.values()].filter(entries=>entries.length>1).flat(),matches=new Map<string,Entry[]>();let compared=0,unavailable=0;
 onProgress({phase:'comparing',files:files.size,compared,candidates:candidates.length});
 // Two original reads at most. Older files can require provider I/O; the browser only receives fingerprints.
 for(let start=0;start<candidates.length;start+=2){
  signal.throwIfAborted();
  await Promise.all(candidates.slice(start,start+2).map(async entry=>{
   try{const value=await request('/entries/'+encodeURIComponent(entry.id)+'/fingerprint','GET',undefined,signal),key=fingerprintKey(value,entry.size);signal.throwIfAborted();const group=matches.get(key)||[];group.push(entry);matches.set(key,group);}
   catch(reason){if(signal.aborted)throw reason;unavailable++;}finally{compared++;}
  }));
  onProgress({phase:'comparing',files:files.size,compared,candidates:candidates.length});
 }
 signal.throwIfAborted();
 const groups=[...matches].filter(([,entries])=>entries.length>1).map(([key,entries])=>({key,entries:entries.sort((a,b)=>a.created-b.created||a.id.localeCompare(b.id)),potentialBytes:entries[0].size*(entries.length-1)})).sort((a,b)=>b.potentialBytes-a.potentialBytes||a.key.localeCompare(b.key));
 return {groups,files:files.size,compared,unavailable,checkedAt:Date.now()};
}
export function duplicatePath(entry:Pick<Entry,'parent'>,folders:{id:string;parent:string|null;name:string}[]){
 const byId=new Map(folders.map(folder=>[folder.id,folder])),seen=new Set<string>(),names:string[]=[];let id=entry.parent;
 while(id){if(seen.has(id))return 'Folder path unavailable';seen.add(id);const folder=byId.get(id);if(!folder)return 'Folder path unavailable';names.unshift(folder.name);id=folder.parent;}
 return names.length?'/'+names.join('/'):'Storage root';
}
