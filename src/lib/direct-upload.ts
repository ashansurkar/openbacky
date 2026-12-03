import {fetchUploadChunk} from './upload-retry';
import {beginDirectUpload,markDirectUploadAvailable,markDirectUploadUnavailable,releaseDirectUploadProbe} from './direct-upload-capability';

export type UploadSession={id:string;offset:number;partSize:number;transport?:'direct'|'relay';[key:string]:any};
type Request=(path:string,method?:string,body?:BodyInit,headers?:Record<string,string>)=>Promise<any>;
type TraceValue=string|number|boolean|null|undefined;
type Trace=(event:string,detail:Record<string,TraceValue>)=>void;
async function probeDirect(send:(signal:AbortSignal)=>Promise<Response>,signal:AbortSignal){const controller=new AbortController(),cancel=()=>controller.abort(),timer=setTimeout(()=>controller.abort('timeout'),30_000);signal.addEventListener('abort',cancel,{once:true});try{return await send(controller.signal);}catch(error){if(!signal.aborted&&controller.signal.reason==='timeout')throw Object.assign(Error('Direct upload probe timed out.'),{code:'DIRECT_TIMEOUT'});throw error;}finally{clearTimeout(timer);signal.removeEventListener('abort',cancel);}}

export async function uploadPart(session:UploadSession,basePath:string,chunk:Blob,checksum:string,request:Request,signal:AbortSignal,trace:Trace){
 const offset=session.offset,part={offset,size:chunk.size,digest:checksum},connectorId=String(session.connectorId||''),decision=session.transport==='direct'?await beginDirectUpload(connectorId,signal):'direct';let fallback='',failureCategory='';
 if(decision==='relay'){session.transport='relay';fallback='capability';trace('direct_upload_bypassed',{reason:'connector_capability'});}
  if(session.transport==='direct'){
   let phase='sign';
   try{
   trace('direct_upload_started',{bytes:chunk.size,probe:decision==='probe'});
    const signStarted=performance.now(),signed=await request(`${basePath}/${session.id}/parts`,'POST',JSON.stringify(part),{'Content-Type':'application/json'});trace('direct_part_signed',{requestMs:Math.round(performance.now()-signStarted),bytes:chunk.size});
   if(signed.replay){markDirectUploadAvailable(connectorId);return signed.session;}
    phase='storage';const started=performance.now(),send=(uploadSignal=signal)=>fetch(signed.url,{method:'PUT',body:chunk,signal:uploadSignal}),response=decision==='probe'?await probeDirect(send,signal):await fetchUploadChunk(send,{signal,onRetry:({attempt,delayMs,status})=>trace('direct_upload_retry_scheduled',{attempt,delayMs,status:status||0})});
   trace('direct_chunk_sent',{requestMs:Math.round(performance.now()-started),status:response.status,bytes:chunk.size});
   if(!response.ok)throw Error(`Storage returned HTTP ${response.status}.`);
    markDirectUploadAvailable(connectorId);
    phase='confirm';
    const confirmStarted=performance.now(),confirmed=await request(`${basePath}/${session.id}/parts/${signed.partNumber}`,'POST',JSON.stringify(part),{'Content-Type':'application/json'});trace('direct_part_confirmed',{requestMs:Math.round(performance.now()-confirmStarted),bytes:chunk.size});return confirmed;
  }catch(error){
   if(signal.aborted){if(decision==='probe')releaseDirectUploadProbe(connectorId);throw error;}
    failureCategory=phase!=='storage'?'control_or_provider':(error as {code?:string})?.code==='DIRECT_TIMEOUT'||error instanceof TypeError?'network_or_cors':error instanceof Error&&/^Storage returned HTTP /.test(error.message)?'storage_http':'control_or_provider';fallback='failure';
    // Control failures and slow probes do not establish a broken direct-storage capability.
    if(failureCategory==='control_or_provider'||(error as {code?:string})?.code==='DIRECT_TIMEOUT')releaseDirectUploadProbe(connectorId);else markDirectUploadUnavailable(connectorId,failureCategory);
   trace('direct_upload_fallback',{category:failureCategory,reason:error instanceof Error?error.message.slice(0,120):'unknown'});
   session.transport='relay';
  }
 }
 trace('relay_upload_started',{bytes:chunk.size,reason:fallback||'configured'});
 const next=await request(`${basePath}/${session.id}`,'PATCH',chunk,{'Upload-Offset':String(offset),'Upload-Checksum':checksum,'Content-Type':'application/octet-stream',...(connectorId?{'X-Openbacky-Upload-Transport':fallback==='failure'?'relay-fallback':fallback==='capability'?'relay-capability':'relay','X-Openbacky-Direct-Failure':failureCategory||'none'}:{})});if(session.transport==='relay')next.transport='relay';return next;
}
