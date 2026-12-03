import {addressRoute,nativeHomePath,readBackupOrigins,sharedPath,writeBackupOrigins,youSections} from './shell-routes';

const backLayers:Array<()=>void>=[];

/**
 * Android Back closes the newest open layer (a sheet, the viewer, search) before the page
 * changes. A layer registers as it opens and calls the returned function as it closes;
 * a layer that stays open (a slideshow stopping) simply keeps its registration.
 */
export function registerBackLayer(close:()=>void){
  backLayers.push(close);
  return ()=>{const index=backLayers.lastIndexOf(close);if(index>=0)backLayers.splice(index,1);};
}

export const hasBackLayer=()=>backLayers.length>0;

/** Closes the topmost layer; false when none is open, so Back can move through pages. */
export function closeTopBackLayer(){
  const close=backLayers.at(-1);
  if(!close)return false;
  close();
  return true;
}

let initialNavigation:{url:string;entry:unknown}|null=null;
/** SvelteKit's client-only startup replaces history state before mounting the app. */
export function captureNavigationHistory(){initialNavigation={url:location.href,entry:history.state?.openbackyNavigation};}
export function restoreNavigationHistory(){
  const initial=initialNavigation;initialNavigation=null;
  if(initial?.url===location.href&&initial.entry)history.replaceState({...history.state,openbackyNavigation:initial.entry},'',location.href);
}

function historyEntry(state:unknown,scope:string){
  if(!state||typeof state!=='object')return null;
  const entry=(state as Record<string,unknown>).openbackyNavigation;
  if(!entry||typeof entry!=='object')return null;
  const {scope:entryScope,depth,phoneFolder,tab}=entry as Record<string,unknown>;
  return entryScope===scope&&typeof depth==='number'&&Number.isSafeInteger(depth)&&depth>=0?{depth,phoneFolder,tab:tab===true}:null;
}

/**
 * Mark only routes visited by this account and space, preserving router state. `tab` marks the
 * one entry a tab switch pushes from Photos; replacing that entry (the next tab switch) keeps it,
 * so the browser's Back returns to Photos instead of retracing every tab.
 */
export function navigationHistoryState(state:unknown,scope:string,push=false,phoneFolder='',tab=false){
  const entry=historyEntry(state,scope);
  return {...(state&&typeof state==='object'?state:{}),openbackyNavigation:{scope,depth:entry?entry.depth+(push?1:0):0,...(phoneFolder?{phoneFolder}:{}),...(tab||(!push&&entry?.tab)?{tab:true}:{})}};
}

export function hasNavigationBack(state:unknown,scope:string){return (historyEntry(state,scope)?.depth??0)>0;}
/** True on the entry a tab switch pushed from Photos: the entry beneath it is Photos. */
export function isTabEntry(state:unknown,scope:string){return !!historyEntry(state,scope)?.tab&&hasNavigationBack(state,scope);}

export function navigationPhoneFolder(state:unknown,scope:string){
  const folder=historyEntry(state,scope)?.phoneFolder;
  return typeof folder==='string'?folder:'';
}

export type BackState={
  pathname:string;search?:string;
  /** A viewer, sheet, dialog, menu or search is open. */
  layer?:boolean;
  /** Selection mode is on. */
  selecting?:boolean;
  /** False on sign-in, public share and guest pages, which have no app pages to return through. */
  signedIn?:boolean;
  /** The open folder's parent, when its breadcrumbs are loaded; null or unknown means the Files root. */
  folderParent?:string|null;
};
export type BackTarget={kind:'layer'}|{kind:'parent'|'home';path:string}|{kind:'exit'};

const uuid=/^[0-9a-f-]{36}$/;
// Sort, grouping and layout are how Photos is shown, not a place: Back from them exits.
const photosPreferences=new Set(['mode','sort','direction','group','layout']);
const originPaths={you:'/you',storage:'/storage','free-up-space':'/storage/free-up-space'} as const;

/**
 * Android Back, following Android's navigation principles: Photos is the fixed start
 * destination. Back closes the topmost layer, then selection, then goes up one level inside
 * the tab, then from any other tab's root to Photos, and from Photos it exits. The answer
 * depends only on the address (plus the folder's parent), never on history, so a deep link
 * behaves as if the person had come from its section's root and Back can never loop.
 */
export function backTarget({pathname,search='',layer=false,selecting=false,signedIn=true,folderParent=null}:BackState):BackTarget{
  if(layer||selecting)return {kind:'layer'};
  if(!signedIn)return {kind:'exit'};
  const path=pathname.length>1?pathname.replace(/\/+$/,''):pathname,params=new URLSearchParams(search),route=addressRoute(path,search);
  const parent=(to:string,next?:URLSearchParams):BackTarget=>({kind:'parent',path:to+(next?.size?'?'+next:'')});
  const home:BackTarget={kind:'home',path:nativeHomePath};
  const share=params.get('share')||'';
  if(/^\/received\/[0-9a-f-]{36}$/.test(path))return parent(sharedPath);
  if(route.view==='files'&&route.parent){
    const mode=route.libraryMode==='documents'?'documents':'files',next=new URLSearchParams({mode});
    for(const key of ['storage','household','folderShare','share'])if(params.get(key))next.set(key,params.get(key)!);
    if(folderParent&&uuid.test(folderParent))return parent(`/library/${folderParent}`,next);
    if(uuid.test(share))return parent(sharedPath);
    next.delete('household');next.delete('folderShare');
    return parent('/library',next);
  }
  if((route.view==='files'||route.view==='albums')&&uuid.test(share))return parent(sharedPath);
  if(route.view==='albums'&&path!=='/albums'){
    // The album keeps the list's own view as `list.*`; the list reads it back unprefixed.
    const next=new URLSearchParams();
    for(const [key,value] of params)if(key.startsWith('list.'))next.append(key.slice(5),value);
    return parent('/albums',next);
  }
  if(route.view==='files'&&route.libraryMode==='media'){
    return [...params.keys()].every(key=>photosPreferences.has(key))&&['','media'].includes(params.get('mode')??'')&&(path==='/'||path===nativeHomePath)?{kind:'exit'}:home;
  }
  if(route.view==='free-up-space')return parent('/storage');
  if(route.view==='device-backup'||route.view==='device-cleanup'){
    const origins=readBackupOrigins(route.view,params);
    if(route.view==='device-cleanup'){
      if(origins.cleanup!=='device-backup')return parent(originPaths[origins.cleanup]);
      const next=new URLSearchParams();writeBackupOrigins('device-backup',origins,next);
      return parent('/device-backup',next);
    }
    if(params.get('tab')==='phone'){
      const next=new URLSearchParams();writeBackupOrigins('device-backup',origins,next);
      if(params.get('task'))next.set('tab','phone');
      return parent('/device-backup',next);
    }
    return origins.backup==='tab'?home:parent(originPaths[origins.backup]);
  }
  if(route.view!=='you'&&youSections.has(route.view))return parent('/you');
  return home;
}
