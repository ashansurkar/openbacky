import type {Entry} from './api';
import type {SharePerson} from './received';
/** `person` and `expiresAt` come from the received shares list, joined by ID (see folder-preferences). */
export type LibraryShare={id:string;entryId:string;location:{id:string;name:string};path:{id:string;name:string}[];permission:'VIEW'|'CONTRIBUTE'|'MANAGE';allowDownload:boolean;person?:SharePerson|null;expiresAt?:number|null};
export type LibraryFolder=Entry&{householdShared?:boolean;sharedBy?:SharePerson|null;sharedPermission?:LibraryShare['permission']};
/** Build only the next navigation level on paths granted to this member. */
export function sharedLibraryFolders(shares:LibraryShare[],location:string,parent:string|null):LibraryFolder[]{
 const folders=new Map<string,LibraryFolder>();
 for(const share of shares){
  if(location!=='root'&&location!=='all'&&share.location.id!==location)continue;
  const index=parent?share.path.findIndex(item=>item.id===parent)+1:0;
  if(parent&&index===0)continue;const folder=share.path[index];if(!folder)continue;
  folders.set(folder.id,{id:folder.id,name:folder.name,parent,connector_id:share.location.id||null,kind:'folder',size:0,mime:null,created:0,modified:0,householdShared:true,sharedBy:share.person||null,sharedPermission:share.permission});
 }
 return [...folders.values()];
}
/** A narrower share must not hide access already granted through an ancestor. */
export function libraryFolderAccess(shares:LibraryShare[],path:string[]){
 const rank={VIEW:0,CONTRIBUTE:1,MANAGE:2};
 return shares.filter(share=>path.includes(share.entryId)).sort((a,b)=>rank[b.permission]-rank[a.permission]||Number(b.allowDownload)-Number(a.allowDownload)||path.indexOf(b.entryId)-path.indexOf(a.entryId))[0];
}
