import type {LocalMediaFolder,MediaKind,SyncDestination,SyncStatus} from './native-sync-contract';

export function phoneFolderName(name:string){
  const clean=name.trim().replace(/[\\/\u0000-\u001f\u007f]/g,' ').replace(/\s+/g,' ').slice(0,80).trim();
  return clean?`${clean}'s phone`:'My phone';
}
export function destinationValue(destination:SyncDestination|null|undefined){
  return destination?destination.parentId||'root:'+(destination.connectorId||'managed'):'';
}
export function selectedMediaCount(folders:LocalMediaFolder[],selection:string[]|null,types:MediaKind[]){
  return folders.filter(folder=>selection===null||selection.includes(folder.id)).reduce((sum,folder)=>sum+(types.includes('image')?folder.images:0)+(types.includes('video')?folder.videos:0)+(types.includes('document')?folder.documents||0:0),0);
}

export function missingMediaAccess(permission:SyncStatus['permission']|null|undefined,types:MediaKind[]){
  return types.filter(kind=>kind!=='document'&&(!permission||permission[kind==='image'?'images':'videos']==='none'));
}
export function backupFolderError(value:string){
  const name=value.trim();
  if(!name)return 'Enter a folder name.';
  if(/[\\/]/.test(name))return 'Use a name without slashes.';
  if(/[\u0000-\u001f\u007f]/.test(name)||name==='.'||name==='..')return 'Choose a different folder name.';
  return new TextEncoder().encode(name).length>240?'Use a shorter folder name.':'';
}
export function backupDestinationPath(destination:SyncDestination|null,folders:{id:string;name:string;parent:string|null}[],locations:{id:string;name:string}[],fallback:string){
  if(!destination)return '';
  const parts:string[]=[],seen=new Set<string>();let id=destination.parentId;
  while(id&&!seen.has(id)){
    seen.add(id);const folder=folders.find(item=>item.id===id);
    if(!folder){parts.unshift('Saved folder');break;}
    parts.unshift(folder.name);id=folder.parent;
  }
  return [locations.find(item=>item.id===(destination.connectorId||'managed'))?.name||fallback,...parts].join(' / ');
}

export function uploadedMediaCount(folder:LocalMediaFolder,types:MediaKind[]):number|null{
  const counts=folder.uploaded;if(!counts)return null;
  const values=types.map(kind=>kind==='image'?counts.images:kind==='video'?counts.videos:counts.documents);
  return values.every(value=>Number.isSafeInteger(value)&&value>=0)?Math.min(selectedMediaCount([folder],null,types),values.reduce((sum,value)=>sum+value,0)):null;
}
