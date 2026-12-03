import {resource} from './api';

export type PendingUpload={id:string;name:string;size:number;offset:number;alsoSaveToMyStorage?:boolean;canResume?:boolean;mime?:string|null;albumId?:string|null;albumShareId?:string|null;folderShareId?:string|null;parent?:string|null};
type FinishOptions={fetcher?:typeof fetch;delays?:number[];sleep?:(ms:number)=>Promise<void>;signal?:AbortSignal};

/** Sessions this tab is still sending; another finisher must not race their own completion. */
export const activeUploadIds=new Set<string>();
const finishing=new Set<string>();
const pause=(ms:number)=>new Promise<void>(resolve=>setTimeout(resolve,ms));

export const collectionUpload=(item:PendingUpload)=>!!(item.albumId||item.albumShareId||item.folderShareId);
export const fullyReceived=(item:PendingUpload)=>Number.isSafeInteger(item.size)&&item.size>0&&item.offset===item.size;

/** Completion is idempotent server-side, so a lost response or a concurrent finisher is retried rather than reported. */
export async function finishUpload(apiBase:string,id:string,options:FinishOptions={}){
  const send=options.fetcher||fetch,delays=options.delays||[1000,3000],sleep=options.sleep||pause;
  for(let attempt=0;;attempt++){
    options.signal?.throwIfAborted();
    let status=0,message='Could not save the upload.';
    try{
      const response=await send(resource(apiBase+'/'+id+'/complete'),{method:'POST',headers:{'X-Openbacky':'1','X-Openbacky-Trace':id,'Content-Type':'application/json'},body:'{}',signal:options.signal});
      const data=await response.json().catch(()=>({}));
      if(response.ok)return data;
      status=response.status;message=data.error||message;
    }catch(error){if(!(error instanceof TypeError))throw error;}
    if((status&&status!==409&&status<500)||attempt>=delays.length)throw Object.assign(Error(message),{status});
    await sleep(delays[attempt]);
  }
}

/** Saves uploads whose bytes all arrived but whose finish request never did, e.g. when Android closed the screen. */
export async function finishReceivedUploads(apiBase='/uploads',match:(item:PendingUpload)=>boolean=collectionUpload,options:FinishOptions={}){
  const send=options.fetcher||fetch,response=await send(resource(apiBase),{headers:{'X-Openbacky':'1'}});
  if(!response.ok)return [] as PendingUpload[];
  const {uploads=[]}=await response.json() as {uploads?:PendingUpload[]},done:PendingUpload[]=[];
  for(const item of uploads){
    if(item.canResume===false||!fullyReceived(item)||!match(item)||activeUploadIds.has(item.id)||finishing.has(item.id))continue;
    finishing.add(item.id);
    try{await finishUpload(apiBase,item.id,options);done.push(item);}catch{/* The pending session stays resumable by reselecting the file. */}
    finally{finishing.delete(item.id);}
  }
  return done;
}
