// The phone shell's route table (docs/UI_UPGRADE_PLAN.md, "Navigation and routes"):
// which bottom-bar tab each address belongs to, where old addresses now live, and
// the native home. The page keeps its own view state; this module only names it.
export type ShellTab='photos'|'albums'|'files'|'shared'|'backup';
export type SharedSide='received'|'links';
export type ShellRoute={view:string;libraryMode?:'media'|'documents'|'files';parent?:string|null};

/** The Android app opens on Photos (user decision, 2026-11-26), and Back there exits. */
export const nativeHomePath='/library';
export const nativeHomeTab:ShellTab='photos';
/** True only for the plain Photos home: no folder, storage, filters or other mode. */
export function isNativeHome(pathname:string,search=''){
  const path=pathname.length>1?pathname.replace(/\/+$/,''):pathname,params=new URLSearchParams(search);
  if(path!=='/'&&path!==nativeHomePath)return false;
  params.delete('mode');
  return !params.size&&['','media'].includes(new URLSearchParams(search).get('mode')??'');
}

/** The Shared tab hosts today's received and shared-links pages as its two sides. */
export const sharedPath='/shared';
export const sharedSideParam='show';
export const sharedSideOf=(params:URLSearchParams):SharedSide=>params.get(sharedSideParam)==='links'?'links':'received';
export const sharedAddress=(side:SharedSide,params=new URLSearchParams())=>{
  const next=new URLSearchParams(side==='links'?{[sharedSideParam]:'links'}:{});
  for(const [key,value] of params)if(key!==sharedSideParam)next.append(key,value);
  return sharedPath+(next.size?'?'+next:'');
};

/** The Recent page became Photos with Recently added on: Photos sorted by date added. */
export const recentPath='/recent';
export const recentSort='uploaded';
export const recentAddress=(params=new URLSearchParams())=>{
  const next=new URLSearchParams(params);next.delete('mode');next.set('sort',recentSort);next.delete('direction');
  return '/library?'+next;
};

/** Pages listed on You. They highlight no tab. */
export const youSections=new Set(['you','account','storage','free-up-space','trash','users','billing','activity','operations','config','inbox','connectors']);

export function barTabs(nativeSync:boolean):ShellTab[]{return nativeSync?['photos','albums','files','shared','backup']:['photos','albums','files','shared'];}

/** Reads an address into the view the page would open, without any account state. */
export function addressRoute(pathname:string,search=''):ShellRoute{
  const path=pathname.length>1?pathname.replace(/\/+$/,''):pathname,params=new URLSearchParams(search);
  const mode=params.get('mode')==='documents'?'documents':params.get('mode')==='files'?'files':'media';
  const folder=/^\/library\/([0-9a-f-]{36})$/.exec(path);
  if(folder)return {view:'files',libraryMode:mode==='media'?'files':mode,parent:folder[1]};
  if(path==='/'||path==='/library')return {view:'files',libraryMode:mode,parent:null};
  if(path===recentPath)return {view:'files',libraryMode:'media',parent:null};
  if(path==='/storage/free-up-space')return {view:'free-up-space'};
  if(/^\/albums(\/[0-9a-f-]{36})?$/.test(path))return {view:'albums'};
  if(/^\/received(\/[0-9a-f-]{36})?$/.test(path))return {view:'received'};
  if(path===sharedPath)return {view:sharedSideOf(params)==='links'?'shares':'received'};
  const page=/^\/([a-z-]+)$/.exec(path);
  return {view:page?page[1]:'files',libraryMode:'media',parent:null};
}

/** The tab a view belongs to, or null for You sections, search and unknown pages. */
export function shellTab(route:ShellRoute,nativeSync=false):ShellTab|null{
  switch(route.view){
    case 'files':return route.libraryMode==='media'&&!route.parent?'photos':'files';
    case 'albums':return 'albums';
    case 'received':case 'shares':case 'shared':return 'shared';
    case 'device-backup':case 'device-cleanup':return nativeSync?'backup':null;
    default:return null;
  }
}

export const tabForAddress=(pathname:string,search='',nativeSync=false)=>shellTab(addressRoute(pathname,search),nativeSync);

/** Old addresses that now have a new canonical home; null when the address is current. */
export function canonicalAddress(pathname:string,search=''):string|null{
  const path=pathname.length>1?pathname.replace(/\/+$/,''):pathname,params=new URLSearchParams(search);
  if(path==='/received')return sharedAddress('received',params);
  if(path==='/shares')return sharedAddress('links',params);
  if(path===recentPath)return recentAddress(params);
  if(/^\/library\/[0-9a-f-]{36}$/.test(path)&&!['files','documents'].includes(params.get('mode')||'')){params.set('mode','files');return path+'?'+params;}
  return null;
}

/** Which way a tab change moves, following the bar's order. */
export function tabDirection(from:ShellTab|null,to:ShellTab|null):'forward'|'back'|'sideways'{
  const order=barTabs(true);
  if(!from||!to||from===to)return 'sideways';
  return order.indexOf(to)>order.indexOf(from)?'forward':'back';
}

/** Where the Backup page or phone cleanup was opened from; the Backup tab itself is 'tab'. */
export type BackupOrigin='tab'|'you'|'storage'|'free-up-space';
export const backupOrigin=(from:string):BackupOrigin=>from==='you'||from==='storage'||from==='free-up-space'?from:'tab';
/** Where phone cleanup was opened from; 'device-backup' when it came from the Backup page. */
export type CleanupOrigin='free-up-space'|'you'|'device-backup';
export type BackupOrigins={backup:BackupOrigin;cleanup:CleanupOrigin};
const knownOrigin=(value:string|null):BackupOrigin=>value==='you'||value==='storage'||value==='free-up-space'?value:'tab';
/**
 * Backup's and phone cleanup's origins live in the address, so the back arrow survives a reload
 * and Backup keeps its own origin through Backup, cleanup and back. Backup: `from=you|storage|
 * free-up-space` (none for the tab). Cleanup: `from=storage` (Free up space, its older spelling)
 * or `from=you`; opened from Backup it carries Backup's origin as `backup=`. Anything else reads
 * as the Backup tab, so an edited address can never point the arrow somewhere unexpected.
 */
export function readBackupOrigins(view:string,params:URLSearchParams):BackupOrigins{
  if(view==='device-backup')return {backup:knownOrigin(params.get('from')),cleanup:'device-backup'};
  if(view==='device-cleanup'){
    const from=params.get('from');
    if(from==='storage')return {backup:'tab',cleanup:'free-up-space'};
    if(from==='you')return {backup:'tab',cleanup:'you'};
    return {backup:knownOrigin(params.get('backup')),cleanup:'device-backup'};
  }
  return {backup:'tab',cleanup:'device-backup'};
}
export function writeBackupOrigins(view:string,origins:BackupOrigins,params:URLSearchParams){
  if(view==='device-backup'&&origins.backup!=='tab')params.set('from',origins.backup);
  if(view!=='device-cleanup')return;
  if(origins.cleanup==='free-up-space')params.set('from','storage');
  else if(origins.cleanup==='you')params.set('from','you');
  else if(origins.backup!=='tab')params.set('backup',origins.backup);
}
/** Where a page opened from `from` sends phone cleanup's back arrow. */
export const cleanupOrigin=(from:string):CleanupOrigin=>from==='free-up-space'||from==='you'?from:'device-backup';

/**
 * The back arrow on Backup and phone cleanup. Opened as the Backup tab, Backup has none (the
 * tab is a home); reached from You or Storage, it leads back there. A phone task inside
 * Backup always returns to On this phone, and cleanup returns to where it was opened.
 */
export function backupBack(view:'device-backup'|'device-cleanup',from:BackupOrigin,phoneTask=false):{label:string;to:'phone'|'you'|'storage'|'free-up-space'|'device-backup'}|null{
  if(view==='device-backup'){
    if(phoneTask)return {label:'Back to On this phone',to:'phone'};
    return from==='you'?{label:'Back to You',to:'you'}:from==='storage'?{label:'Back to Storage',to:'storage'}:null;
  }
  return from==='free-up-space'?{label:'Back to Free up space',to:'free-up-space'}:from==='you'?{label:'Back to You',to:'you'}:from==='storage'?{label:'Back to Storage',to:'storage'}:{label:'Back to Backup',to:'device-backup'};
}
