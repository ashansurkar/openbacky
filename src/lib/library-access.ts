import type {Entry} from './api';
import type {LibraryShare} from './library-shares';

export type SharedEntry=Entry&{canRemove?:boolean;canRename?:boolean};
export type LibraryAccess={
  shareId:string;
  mixed?:boolean;
  upload:boolean;
  move:boolean;
  copy:boolean;
  album:boolean;
  share:boolean;
  download:boolean;
  saveCopy:boolean;
  managePeople:boolean;
  newFolder:boolean;
  details:boolean;
  tags:boolean;
  rename:(entry:SharedEntry)=>boolean;
  remove:(entry:SharedEntry)=>boolean;
};
type Grant={id:string;permission:LibraryShare['permission'];allowDownload:boolean;entry_id?:string|null};

export function ownerAccess():LibraryAccess{
  return {shareId:'',upload:true,move:true,copy:true,album:true,share:true,download:true,saveCopy:false,managePeople:false,newFolder:true,details:true,tags:true,rename:()=>true,remove:()=>true};
}

/** Members keep the grant they already have. Nothing here adds a capability. */
export function grantAccess(share:Grant):LibraryAccess{
  const manage=share.permission==='MANAGE',contribute=manage||share.permission==='CONTRIBUTE',download=!!share.allowDownload;
  return {
    shareId:share.id,upload:contribute,move:false,copy:false,album:false,share:false,download,saveCopy:download,managePeople:manage,newFolder:false,details:false,tags:false,
    rename:entry=>manage&&entry.kind==='file'&&!!entry.canRename,
    remove:entry=>entry.kind==='file'&&!!entry.canRemove
  };
}

/** Bulk actions require the capability on every selected original. */
export function selectionAccess(entries:SharedEntry[],fallback:LibraryAccess):LibraryAccess{
  if(!entries.length)return fallback;
  const rights=(entry:SharedEntry)=>entry.libraryShare?grantAccess(entry.libraryShare):fallback,accesses=entries.map(rights),sources=new Set(accesses.map(access=>access.shareId)),downloadSources=new Set(entries.map(entry=>entry.libraryShare?.downloadId||fallback.shareId));
  const every=(key:'upload'|'move'|'copy'|'album'|'share'|'download'|'saveCopy'|'managePeople'|'newFolder'|'details'|'tags')=>accesses.every(access=>access[key]);
  return {shareId:sources.size===1?accesses[0].shareId:'',mixed:sources.size>1,upload:every('upload'),move:every('move'),copy:every('copy'),album:every('album'),share:every('share'),download:every('download'),saveCopy:every('saveCopy')&&downloadSources.size===1,managePeople:every('managePeople'),newFolder:every('newFolder'),details:every('details'),tags:every('tags'),rename:entry=>rights(entry).rename(entry),remove:entry=>rights(entry).remove(entry)};
}

export function receivedItemAccess(item:{kind?:string;contributed_by?:string|null;contribution_root?:string|null},grant:{permission:string;entry_id?:string|null},actorId:string,parentKind:'folder'|'album'){
  const file=item.kind==='file';
  return {
    canRemove:file&&(parentKind==='album'?grant.permission==='CONTRIBUTE'&&item.contributed_by===actorId:grant.permission==='MANAGE'||grant.permission==='CONTRIBUTE'&&item.contributed_by===actorId&&item.contribution_root===grant.entry_id),
    canRename:file&&parentKind==='folder'&&grant.permission==='MANAGE'
  };
}

export function entryPaths(entry:{id:string},access:LibraryAccess,downloadShareId=''){
  const mediaShare=downloadShareId||access.shareId;
  if(!access.shareId)return {thumbnail:'/entries/'+entry.id+'/thumbnail',download:'/entries/'+entry.id+'/download',media:'/entries/'+entry.id+'/media',favourite:'/entries/'+entry.id+'/favourite',base:'/entries/'+entry.id,query:''};
  return {thumbnail:'/received/'+mediaShare+'/thumbnail?entry='+entry.id,download:'/received/'+mediaShare+'/download?entry='+entry.id,media:'/received/'+mediaShare+'/media?entry='+entry.id,favourite:'/received/'+access.shareId+'/favourite?entry='+entry.id,base:'/received/'+mediaShare,query:'entry='+entry.id};
}

export function fromReceivedEntry(item:any):SharedEntry{
  const kind=item.type==='folder'?'folder':'file',preview=item.kind==='image'||item.kind==='video'||item.kind==='pdf'?item.kind:null;
  return {id:item.id,parent:item.parent??null,name:item.name,kind,size:item.size||0,mime:item.mime??null,created:item.created||0,modified:item.modified||item.created||0,connector_id:item.connector_id??null,preview_kind:preview,capture_time:item.capture_time??null,media_width:item.media_width??null,media_height:item.media_height??null,favourite:!!item.favourite,folder_stats:item.folder_stats,canRemove:!!item.canRemove,canRename:!!item.canRename};
}
