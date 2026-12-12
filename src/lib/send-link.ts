import {Capacitor,registerPlugin} from '@capacitor/core';
import type {ShareSheetPlugin} from './native-sync-contract';

const ShareSheet=registerPlugin<ShareSheetPlugin>('ShareSheet');

/** What happened when a link was handed on: sent to the share sheet, copied instead, dismissed, or neither. */
export type SendOutcome='sent'|'copied'|'cancelled'|'failed';

const webShare=()=>typeof navigator!=='undefined'&&typeof navigator.share==='function';
let nativeReady:Promise<boolean>|null=null;
/**
 * The Android sheet, only on builds that report it safe. Android 0.4.32 had the plugin but crashed the app when it
 * opened, so those builds copy the link instead.
 */
function nativeShareSheet(){
  if(!Capacitor.isPluginAvailable('ShareSheet'))return Promise.resolve(false);
  return nativeReady??=import('./native-sync').then(({NativeSync})=>NativeSync.getCapabilities()).then(capabilities=>capabilities.shareSheet===true).catch(()=>false);
}
/** True when the phone's share sheet (WhatsApp and the rest) can open; otherwise the link is only copied. */
export async function canOpenShareSheet(){return await nativeShareSheet()||webShare();}

/**
 * Hand a link to the phone's share sheet so people can send it in WhatsApp or any other app. The Android app
 * uses its native sheet; browsers use the Web Share API (the Android WebView has none). Apps installed before
 * the sheet was safe, and desktops without sharing, copy the link instead.
 */
export async function sendLink(url:string,title?:string):Promise<SendOutcome>{
  if(await nativeShareSheet()){
    try{await ShareSheet.sendText({text:url,...(title?{title}:{})});return 'sent';}catch{/* locked: fall back */}
  }
  if(webShare()){
    try{await navigator.share({url,...(title?{title}:{})});return 'sent';}
    catch(error){if((error as DOMException)?.name==='AbortError')return 'cancelled';}
  }
  try{await navigator.clipboard.writeText(url);return 'copied';}catch{return 'failed';}
}
