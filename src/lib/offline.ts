import type {Entry} from './api';
import {clearPreviewCache} from './preview-cache';
import {clearRecentSearches} from './search-view-state';
const PREFIX='openbacky-metadata-v1:';
type Snapshot={saved:number;entries:Entry[];breadcrumbs:{id:string;name:string}[]};
/** Session-only, bounded metadata. Never store originals, object keys or capabilities. */
export function saveSnapshot(user:string,key:string,entries:Entry[],breadcrumbs:{id:string;name:string}[]){
  const safe=entries.slice(0,100).map(({id,parent,name,kind,size,mime,created,modified,connector_id,preview_kind,capture_time})=>({id,parent,name,kind,size,mime,created,modified,connector_id,preview_kind,capture_time}));
  try{const existing=Object.keys(sessionStorage).filter(item=>item.startsWith(PREFIX+user+':'));if(existing.length>=20)sessionStorage.removeItem(existing[0]);sessionStorage.setItem(PREFIX+user+':'+key,JSON.stringify({saved:Date.now(),entries:safe,breadcrumbs:breadcrumbs.map(({id,name})=>({id,name}))}));}catch{/* Storage refusal cannot prevent online access. */}
}
export function readSnapshot(user:string,key:string):Snapshot|null{try{const data=JSON.parse(sessionStorage.getItem(PREFIX+user+':'+key)||'null');return data&&Array.isArray(data.entries)&&Number.isFinite(data.saved)?data:null;}catch{return null;}}
/** Clears saved metadata, cached previews and recent searches; sign-out calls this. */
export function clearSnapshots(){const cleared=clearPreviewCache().catch(()=>{});clearRecentSearches();try{for(const key of Object.keys(sessionStorage))if(key.startsWith(PREFIX))sessionStorage.removeItem(key);}catch{/* Storage may be unavailable. */}return cleared;}

export function latestSnapshot():Snapshot|null{try{return Object.keys(sessionStorage).filter(key=>key.startsWith(PREFIX)).map(key=>JSON.parse(sessionStorage.getItem(key)||'null')).filter(data=>data&&Array.isArray(data.entries)&&Number.isFinite(data.saved)).sort((a,b)=>b.saved-a.saved)[0]||null;}catch{return null;}}

/** The offline banner's text after "You’re offline." */
export function offlineMessage(snapshotAt:number){return (snapshotAt?'Showing a metadata snapshot saved '+new Date(snapshotAt).toLocaleString()+'. This is not current server state.':'No saved metadata for this view.')+' Reconnect to open files or make changes.';}
