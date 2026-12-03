// Pinned folders and Keep out of Photos on the client (docs/UI_UPGRADE_PLAN.md, "Files,
// pinned folders and keep out of Photos" and decision 5). The server owns both rules;
// this module orders, gates and words what the Files screens show, and calls the
// Phase 1 routes exactly as they are.
import {api} from './api';
import type {LibraryShare} from './library-shares';
import type {SharePerson} from './received';

export type PinnedFolder={id:string;name:string;parent:string|null;connector_id:string|null;keep_out_of_photos?:number|boolean;pinned:number;
  owner:SharePerson;shared:boolean;libraryShare:{id:string;entryId:string;permission:LibraryShare['permission'];allowDownload:boolean}|null};
export type KeepOutState={keepOutOfPhotos:boolean;inherited:boolean};
/** What the settings sheet knows about a folder before asking the server anything. */
export type FolderSubject={id:string;name:string;connector_id:string|null;owner?:string|null;shared:boolean;ownerName?:string};

export const pinnedFolderLimit=50;

/** Most recently pinned first, as the server lists them (`ORDER BY pinned DESC`), one row per folder. */
export function orderPinned(folders:PinnedFolder[]){
  const seen=new Set<string>();
  return [...folders].sort((a,b)=>b.pinned-a.pinned||a.name.localeCompare(b.name)).filter(folder=>!seen.has(folder.id)&&!!seen.add(folder.id));
}
/** Puts a newly pinned folder at the front at once; the server's copy replaces it. */
export function withPinned(folders:PinnedFolder[],folder:PinnedFolder){return orderPinned([{...folder,pinned:Math.max(folder.pinned,...folders.map(item=>item.pinned+1),0)},...folders.filter(item=>item.id!==folder.id)]);}
export const withoutPinned=(folders:PinnedFolder[],id:string)=>folders.filter(folder=>folder.id!==id);
/** Pinned folders for the storage chip: every one for All storage, else only that location's. */
export function pinnedForLocation(folders:PinnedFolder[],location:string){return location==='root'||location==='all'?folders:folders.filter(folder=>(folder.connector_id||'')===location);}

export const listPinnedFolders=async()=>orderPinned((await api('/pinned-folders')).folders as PinnedFolder[]);
export const pinFolder=async(id:string)=>(await api('/pinned-folders/'+id,'PUT')).folder as PinnedFolder;
export const unpinFolder=async(id:string)=>{await api('/pinned-folders/'+id,'DELETE');};
export const readKeepOut=async(id:string)=>await api('/entries/'+id+'/keep-out-of-photos') as KeepOutState;
export const writeKeepOut=async(id:string,on:boolean)=>await api('/entries/'+id+'/keep-out-of-photos',on?'PUT':'DELETE') as KeepOutState;

/**
 * Who may see and switch Keep out of Photos. Only the owner writes it (the server
 * returns 403 otherwise and 404 on a read), so a shared folder shows it locked with
 * the reason, and an administrator browsing someone else's space does not see it.
 */
export function keepOutGate({folder,userId,spaceId='',state}:{folder:FolderSubject;userId:string;spaceId?:string;state?:KeepOutState|null}){
  if(spaceId&&spaceId!==userId)return{visible:false,enabled:false,checked:false,reason:''};
  if(folder.shared||(folder.owner&&folder.owner!==userId))return{visible:true,enabled:false,checked:false,reason:`Only ${folder.ownerName||'the folder’s owner'} can change this.`};
  if(state?.inherited)return{visible:true,enabled:false,checked:true,reason:'A folder above this one is kept out of Photos, so this one is too.'};
  return{visible:true,enabled:!!state,checked:!!state?.keepOutOfPhotos,reason:''};
}
export const keepOutCopy={
  title:'Keep out of Photos',
  description:'Hides this folder’s photos and videos from Photos and Recently added for everyone who sees the folder. Its subfolders are included.',
  unaffected:'Favourites, Search, Albums and Files still show them.',
  on:'This folder is kept out of Photos.',
  off:'This folder’s photos are back in Photos.',
};
/** Pins are personal but still belong to a signed-in person browsing their own space. */
export const canPin=(userId:string,spaceId='')=>!spaceId||spaceId===userId;

/**
 * Move or copy destinations: pinned folders first (only those the tree offers, so a
 * folder never moves into itself or to another storage), then the whole tree.
 */
export function moveDestinations<T extends {id:string}>(pinned:PinnedFolder[],allowed:T[]){
  const byId=new Map(allowed.map(folder=>[folder.id,folder]));
  return{pinned:orderPinned(pinned).filter(folder=>!folder.shared&&byId.has(folder.id)),tree:allowed};
}

/** Which way the folder path moved: deeper is forward, an ancestor is back, anything else sideways. */
export function crumbDirection(before:string[],after:string[]):'forward'|'back'|'sideways'|'none'{
  const same=(length:number)=>before.slice(0,length).every((id,index)=>after[index]===id);
  if(before.length===after.length&&same(before.length))return 'none';
  if(after.length>before.length&&same(before.length))return 'forward';
  if(after.length<before.length&&after.every((id,index)=>before[index]===id))return 'back';
  return 'sideways';
}

/** Adds each share's owner from the received list, joined by the share's ID. */
export function withShareOwners(shares:LibraryShare[],received:{id:string;person?:SharePerson|null;expires_at?:number|null}[]){
  const people=new Map(received.map(share=>[share.id,share]));
  return shares.map(share=>({...share,person:people.get(share.id)?.person||share.person||null,expiresAt:people.get(share.id)?.expires_at??share.expiresAt??null}));
}
