// "Send as link" from the Android share sheet: shared photos go into a new hidden collection with a quick link,
// and the person sends that one link in WhatsApp or any other app instead of the photos themselves.

/** The link lasts 30 days (the user's choice; links can also last until revoked) and lets recipients save the originals. */
export const SEND_LINK_MINUTES=43200;
export const SEND_LINK_ALLOWS_DOWNLOAD=true;
/** After the first file arrives, how long to wait for its preview before the chat preview stops waiting for a photo. */
export const COVER_WAIT_MS=30000;

/** The collection's name, which chat apps show as the link preview's title. */
export function sendLinkTitle(user:{displayName:string|null;username:string|null},now=new Date()){
  const name=(user.displayName||user.username||'').trim(),day=now.toLocaleDateString(undefined,{day:'numeric',month:'short'});
  // Album titles hold at most 200 UTF-16 units (as the server counts); trim whole characters of the name, never the date.
  const suffix=' · '+day;let head='';
  for(const character of name?'Shared by '+name:'Shared photos'){if(head.length+character.length+suffix.length>200)break;head+=character;}
  return head+suffix;
}

export type LinkProgress={expected:number;arrived:number;coverReady:boolean;firstArrivedAt:number|null};
/**
 * Sending never waits. A chat app builds its preview when the message is sent, so it can show a photo once the
 * first file is visible and its preview exists. A slow preview stops counting after COVER_WAIT_MS.
 */
export function previewReady(progress:LinkProgress,now=Date.now()){
  if(progress.arrived<1)return false;
  return progress.coverReady||(progress.firstArrivedAt!==null&&now-progress.firstArrivedAt>=COVER_WAIT_MS);
}
/** Nothing left to watch: every queued file has arrived and the preview question is settled. */
export const linkSettled=(progress:LinkProgress,now=Date.now())=>progress.arrived>=progress.expected&&previewReady(progress,now);

export type ImportMode='link'|'folder'|'album';
const MODE_KEY='openbacky.share-import.mode';
/** The last choice on this phone, so someone who always sends links starts there. */
export function rememberedImportMode():ImportMode{
  try{const value=localStorage.getItem(MODE_KEY);return value==='link'||value==='album'?value:'folder';}catch{return 'folder';}
}
export function rememberImportMode(mode:ImportMode){try{localStorage.setItem(MODE_KEY,mode);}catch{/* private mode */}}
