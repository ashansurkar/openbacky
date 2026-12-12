import {Capacitor,registerPlugin} from '@capacitor/core';
import type {SharedImportPlugin,PickedUploadDestination} from './native-sync-contract';
import type {DestinationFolder,DestinationLocation} from './DestinationTree.svelte';
import type {ReceivedShare} from './received';
export const SharedImport=registerPlugin<SharedImportPlugin>('SharedImport');
export const sharedImportAvailable=()=>Capacitor.isPluginAvailable('SharedImport');
export type ImportAlbum={value:string;title:string;shared:boolean;owner?:string;destination:PickedUploadDestination};
export function importAlbums(albums:{id:string;title:string;owner?:string;permission?:string;archived?:boolean|number}[],shares:ReceivedShare[],userId:string):ImportAlbum[]{
  return [
    ...albums.filter(album=>!album.archived&&(album.owner===userId||['OWNER','CONTRIBUTE','MANAGE'].includes(album.permission||''))).map(album=>({value:'album:'+album.id,title:album.title,shared:album.owner!==userId,owner:album.owner,destination:{connectorId:null,parentId:null,albumId:album.id}})),
    ...shares.filter(share=>share.type==='album'&&['CONTRIBUTE','MANAGE'].includes(share.permission)&&(share.expires_at===null||share.expires_at>Date.now())).map(share=>({value:'share:'+share.id,title:share.name,shared:true,destination:{connectorId:null,parentId:null,albumShareId:share.id}})),
  ];
}
export function importDestination(mode:'folder'|'album',value:string,locations:DestinationLocation[],folders:DestinationFolder[],albums:ImportAlbum[]):PickedUploadDestination|null{
  if(mode==='album')return albums.find(album=>album.value===value)?.destination||null;
  if(value.startsWith('root:')){const location=locations.find(item=>'root:'+item.id===value);return location?{connectorId:location.id==='managed'?null:location.id,parentId:null}:null;}
  const folder=folders.find(item=>item.id===value);
  return folder&&locations.some(item=>item.id===(folder.connector_id||'managed'))?{connectorId:folder.connector_id,parentId:folder.id}:null;
}
