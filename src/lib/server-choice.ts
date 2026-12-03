import {Capacitor,registerPlugin} from '@capacitor/core';
import {SERVER_CHOICE_PLUGIN_VERSION,type ServerChoicePlugin,type ServerChoiceStatus} from './native-sync-contract';

export const ServerChoice=registerPlugin<ServerChoicePlugin>('ServerChoice');

/** Android builds from before self-hosted support have no plugin; the link stays hidden there. */
export async function serverChoiceStatus():Promise<ServerChoiceStatus|null>{
  if(Capacitor.getPlatform()!=='android'||!Capacitor.isPluginAvailable('ServerChoice'))return null;
  try{
    const status=await ServerChoice.current();
    return status.version>=SERVER_CHOICE_PLUGIN_VERSION&&typeof status.origin==='string'?status:null;
  }catch{return null;}
}

export function serverLabel(origin:string){
  try{const url=new URL(origin);return url.host+(url.protocol==='http:'?' (not encrypted)':'');}catch{return origin;}
}
