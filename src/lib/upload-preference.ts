// Where an upload from Photos is saved (docs/UI_UPGRADE_PLAN.md, "Library model"):
// the storage chip's location, else the last destination used (with its folder),
// else a top-level Uploads folder in openBacky storage, created on first use.
export type UploadFolder={id:string;parent:string|null;name:string;connector_id:string|null;keep_out_of_photos?:number|boolean|null};
/** A connector ID, or '' for openBacky storage; `folder` is null for the top level. */
export type RememberedUpload={connector:string;folder:string|null};
/** `root:<connector|managed>`, a folder ID, or `uploads` for the Uploads folder still to be made. */
export type UploadDestination=string;

export const uploadsFolderName='Uploads';
export const uploadsDestination='uploads';
export function uploadPreferenceKey(userId:string){return `openbacky-upload-location:${userId}`;}
export function validUploadDestination(value:string,connectorIds:Iterable<string>){return value===''||new Set(connectorIds).has(value)?value:'';}

/**
 * Reads the stored last destination. Older builds stored only a connector ID (and
 * '' for openBacky storage), which still means a top-level choice was made. A folder
 * that is gone, or whose storage was removed, falls back to its location's top level.
 */
export function readUploadPreference(raw:string|null,connectorIds:Iterable<string>,folders?:UploadFolder[]):RememberedUpload|null{
  if(raw===null)return null;
  const ids=[...connectorIds];
  let value:unknown=raw;
  if(raw.startsWith('{'))try{value=JSON.parse(raw);}catch{return null;}
  if(typeof value==='string')return{connector:validUploadDestination(value,ids),folder:null};
  if(!value||typeof value!=='object')return null;
  const {connector,folder}=value as Record<string,unknown>;
  if(typeof connector!=='string')return null;
  const location=validUploadDestination(connector,ids);
  if(location!==connector)return{connector:'',folder:null};
  const known=typeof folder==='string'&&(!folders||folders.some(item=>item.id===folder&&(item.connector_id||'')===location));
  return{connector:location,folder:known?folder as string:null};
}
export const writeUploadPreference=(value:RememberedUpload)=>JSON.stringify({connector:value.connector,folder:value.folder});

/** The Photos destination. `chip` is the storage chip's location ('' for openBacky storage), or null for All storage. */
export function photosUploadDestination(chip:string|null,remembered:RememberedUpload|null):UploadDestination{
  if(chip!==null)return 'root:'+(chip||'managed');
  if(remembered)return remembered.folder||'root:'+(remembered.connector||'managed');
  return uploadsDestination;
}

/** The existing top-level Uploads folder in openBacky storage, preferring the exact name. */
export function findUploadsFolder(folders:UploadFolder[]){
  const top=folders.filter(folder=>!folder.parent&&!folder.connector_id);
  return top.find(folder=>folder.name===uploadsFolderName)||top.find(folder=>folder.name.toLowerCase()===uploadsFolderName.toLowerCase())||null;
}

const creating=new Map<string,Promise<UploadFolder>>();
/**
 * Reuses or creates the Uploads folder. Calls with the same key share one request,
 * so two quick uploads cannot both create it; if the server already has one (another
 * tab won the race), the name conflict is resolved by listing again.
 */
export function ensureUploadsFolder(key:string,{list,create}:{list:()=>Promise<UploadFolder[]>;create:()=>Promise<UploadFolder>}):Promise<UploadFolder>{
  const running=creating.get(key);
  if(running)return running;
  const next=(async()=>{
    const found=findUploadsFolder(await list());
    if(found)return found;
    try{return await create();}
    catch(error){const raced=findUploadsFolder(await list());if(raced)return raced;throw error;}
  })().finally(()=>creating.delete(key));
  creating.set(key,next);
  return next;
}

/** True when the folder or one of its ancestors is kept out of Photos. */
export function keptOutOfPhotos(id:string|null,folders:UploadFolder[]){
  const byId=new Map(folders.map(folder=>[folder.id,folder]));
  for(let folder=id?byId.get(id):undefined,depth=0;folder&&depth<256;folder=folder.parent?byId.get(folder.parent):undefined,depth++)if(folder.keep_out_of_photos)return true;
  return false;
}

/** "openBacky storage / Holiday / Beach" for a destination. */
export function destinationPath(destination:UploadDestination,{managedName,locations,folders}:{managedName:string;locations:{id:string;name:string}[];folders:UploadFolder[]}){
  const location=(id:string)=>id&&id!=='managed'?locations.find(item=>item.id===id)?.name||'Storage':managedName;
  if(destination===uploadsDestination)return managedName+' / '+uploadsFolderName;
  if(destination.startsWith('root:'))return location(destination.slice(5));
  const byId=new Map(folders.map(folder=>[folder.id,folder])),names:string[]=[];
  let folder=byId.get(destination);const root=folder?.connector_id||'';
  for(let depth=0;folder&&depth<256;folder=folder.parent?byId.get(folder.parent):undefined,depth++)names.unshift(folder.name);
  return [location(root),...(names.length?names:['Folder'])].join(' / ');
}

// Recent destinations for the location picker: up to five places a person last saved,
// moved or uploaded to on this device, kept per signed-in user like the upload preference.
// Only opaque IDs are stored, and the picker shows one only when the host offers that place.
export const recentDestinationsKey=(userId:string)=>'openbacky-recent-destinations:'+userId;
export const recentDestinationLimit=5;
let recentScope='';
/** The signed-in user whose recents are read and written; none means nothing is remembered. */
export function setRecentScope(userId:string){recentScope=userId;}
const recentPlace=(value:unknown):value is string=>typeof value==='string'&&value.length>0&&value.length<=300&&value!==uploadsDestination;
export function readRecentDestinations(raw:string|null):string[]{
  if(!raw)return [];
  try{const value=JSON.parse(raw);return Array.isArray(value)?[...new Set(value.filter(recentPlace))].slice(0,20):[];}catch{return [];}
}
/** The list with `place` first. Twenty are kept so a place offered elsewhere is not lost. */
export function withRecentDestination(list:string[],place:string){return recentPlace(place)?[place,...list.filter(item=>item!==place)].slice(0,20):list;}
export function loadRecentDestinations(){if(!recentScope)return [];try{return readRecentDestinations(localStorage.getItem(recentDestinationsKey(recentScope)));}catch{return [];}}
/** Hosts call this when a destination is used (saved, moved, uploaded), not while browsing. */
export function rememberRecentDestination(place:string){if(!recentScope)return;try{localStorage.setItem(recentDestinationsKey(recentScope),JSON.stringify(withRecentDestination(loadRecentDestinations(),place)));}catch{/* The picker works without recents. */}}
