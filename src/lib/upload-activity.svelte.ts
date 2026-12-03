import type {BrowserTransfer} from './transfer-state';
import type {PendingUpload} from './upload-finish';
export const collectionUploads=$state({count:0,items:[] as BrowserTransfer[]});
export function updateCollectionTransfer(id:string,patch:Partial<BrowserTransfer>){collectionUploads.items=collectionUploads.items.map(t=>t.id===id?{...t,...patch}:t);}
export function recordFinishedUploads(done:PendingUpload[]){if(!done.length)return;const ids=new Set(done.map(item=>item.id));collectionUploads.items=[...collectionUploads.items.filter(t=>!ids.has(t.id)),...done.map(item=>({id:item.id,name:item.name,mime:item.mime||'',progress:100,status:'done' as const,message:'Finished saving'}))];}
