import type {MediaKind,SyncDestination} from './native-sync-contract';

export type InstantBackupSettings={destination:SyncDestination;mediaTypes:MediaKind[];sourceFolders:string[]|null;preserveFolders:boolean;createAlbums:boolean};
export const backupKinds:{id:MediaKind;label:string}[]=[{id:'image',label:'Photos'},{id:'video',label:'Videos'},{id:'document',label:'Documents'}];
export function backupTypesLabel(types:MediaKind[]){return backupKinds.filter(kind=>types.includes(kind.id)).map(kind=>kind.label).join(', ');}
function key(session:string){return 'openbacky.instant-backup.'+session;}
export function readInstantBackup(session:string|null):InstantBackupSettings|null{
  if(!session)return null;
  try{
    const value=JSON.parse(localStorage.getItem(key(session))||'null');
    const id=(input:unknown)=>input===null||typeof input==='string'&&input.length>0&&input.length<=128;
    if(!value||!value.destination||!id(value.destination.connectorId)||!id(value.destination.parentId)||!Array.isArray(value.mediaTypes)||!value.mediaTypes.length||!value.mediaTypes.every((kind:MediaKind)=>backupKinds.some(item=>item.id===kind))||!(value.sourceFolders===null||Array.isArray(value.sourceFolders)&&value.sourceFolders.length>0&&value.sourceFolders.every((folder:unknown)=>typeof folder==='string'&&folder.length>0&&folder.length<=1024))||typeof value.preserveFolders!=='boolean'||typeof value.createAlbums!=='boolean')return null;
    return value;
  }catch{return null;}
}
export function saveInstantBackup(session:string,value:InstantBackupSettings){localStorage.setItem(key(session),JSON.stringify(value));}
