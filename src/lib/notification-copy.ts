export type InboxPushSummary={kind:string;count?:number|string;media?:string;target?:string};
import {NATIVE_INBOX_KINDS} from './native-sync-contract';
const kinds=new Set<string>(NATIVE_INBOX_KINDS);
export function safeInboxSummary(value:InboxPushSummary){
  if(!kinds.has(value.kind))return null;
  const count=Number(value.count),media=['photos','videos','items'].includes(value.media||'')?value.media:'items';
  const target=['album','folder'].includes(value.target||'')?value.target:undefined;
  return{kind:value.kind,...(value.kind==='contribution'&&target?{target}:{}),...(value.kind==='contribution'&&Number.isSafeInteger(count)&&count>0&&count<=10000?{count:String(count),media}: {})};
}
export function inboxPushText(value?:InboxPushSummary){
  const summary=value&&safeInboxSummary(value),place=summary?.target?'a shared '+summary.target:'shared content';
  if(summary?.kind==='contribution'&&summary.count){const count=Number(summary.count),media=summary.media||'items';return count+' new '+(count===1?media.slice(0,-1):media)+' in '+place+'.';}
  return({'access-request':'Someone asked to see your album.','album-access':'Your album permissions changed.','album-shared':'An album was shared with you.','share-access':'Your shared-folder permissions changed.','access-removed':'Your access to shared content was removed.',reaction:'Someone reacted to an album item.','album-updated':'A shared album was updated.','private-share':'New content was shared with you.',contribution:'New items were added to '+place+'.'} as Record<string,string>)[summary?.kind||'']||'New sharing or album activity. Open Inbox for details.';
}
