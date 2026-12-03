import {mediaDiagnostic,type MediaDiagnostic} from './media-diagnostic-contract';
type TraceDetail=Record<string,string|number|boolean|null|undefined>;
type TraceState={started:number;last:number;upload?:number;totals:Record<string,number>;kind?:string;bytes?:number};
const starts=new Map<string,TraceState>();
let account='',pending:MediaDiagnostic[]=[],timer:ReturnType<typeof setTimeout>|undefined,sending:AbortController|undefined,windowStarted=0,sent=0,batches=0;
export function setMediaDiagnosticsAccount(id:string){
  if(account===id)return;account=id;starts.clear();pending=[];clearTimeout(timer);timer=undefined;sending?.abort();sending=undefined;windowStarted=0;sent=0;batches=0;
}
function queueDiagnostic(value:unknown){
  if(!account||typeof window==='undefined')return;
  const event=mediaDiagnostic(value);if(!event)return;
  const stamp=Date.now();if(stamp-windowStarted>=60_000){windowStarted=stamp;sent=0;batches=0;}
  if(batches>=10||sent+pending.length>=60||pending.length>=20)return;
  pending.push(event);if(!timer)timer=setTimeout(()=>void flushMediaDiagnostics(),2000);
}
export async function flushMediaDiagnostics(){
  clearTimeout(timer);timer=undefined;
  if(!account||!pending.length||sending)return;
  if(batches>=10){pending=[];return;}
  const controller=new AbortController();sending=controller;
  const events=pending.splice(0,10);while(events.length>1&&JSON.stringify({events}).length>4000)pending.unshift(events.pop()!);sent+=events.length;batches++;
  try{await fetch('/api/diagnostics/media',{method:'POST',headers:{'X-Openbacky':'1','Content-Type':'application/json'},body:JSON.stringify({events}),credentials:'same-origin',keepalive:true,signal:controller.signal});}catch{/* Diagnostics must never interrupt media or uploads. */}
  finally{if(sending===controller){sending=undefined;if(pending.length&&!timer)timer=setTimeout(()=>void flushMediaDiagnostics(),2000);}}
}

function enabled(){
  if(typeof window==='undefined')return false;
  try{
    const requested=new URLSearchParams(location.search).get('traceMedia');
    if(requested==='1')sessionStorage.setItem('openbacky:trace-media','1');
    if(requested==='0')sessionStorage.removeItem('openbacky:trace-media');
    return sessionStorage.getItem('openbacky:trace-media')==='1';
  }catch{return false;}
}

export function mediaTrace(id:string,stage:string,detail:TraceDetail={}){
  if(typeof window==='undefined'||!/^[0-9a-f-]{36}$/.test(id))return;
  const current=performance.now(),state=starts.get(id)||{started:current,last:current,totals:{}};
  if(stage==='upload_started'){state.upload=current;state.totals={chunkCount:0,retryCount:0};state.bytes=Number(detail.bytes||0);state.kind=String(detail.kind||'other');}
  const phase:Record<string,[string,string]>={chunk_hashed:['hashTotalMs','hashMs'],upload_resume_verified:['resumeHashMs','hashMs'],direct_chunk_sent:['directTotalMs','requestMs'],direct_part_signed:['signTotalMs','requestMs'],direct_part_confirmed:['confirmTotalMs','requestMs'],chunk_stored:['relayTotalMs','requestMs']};
  if(state.upload!==undefined&&phase[stage]){const [total,field]=phase[stage];state.totals[total]=(state.totals[total]||0)+Number(detail[field]||0);if(stage==='chunk_hashed')state.totals.chunkCount++;}
  if(state.upload!==undefined&&(stage==='upload_retry_scheduled'||stage==='direct_upload_retry_scheduled'))state.totals.retryCount++;
  const event={event:'media_trace',traceId:id,stage,elapsedMs:Math.round(current-state.started),stageMs:Math.round(current-state.last),...detail};
  state.last=current;starts.delete(id);starts.set(id,state);if(starts.size>128)starts.delete(starts.keys().next().value!);
  if(state.upload!==undefined&&['upload_committed','upload_failed','upload_paused'].includes(stage)){
    const outcome=stage==='upload_committed'?'completed':stage==='upload_paused'?'paused':'failed';
    queueDiagnostic({traceId:id,stage:outcome==='completed'?'upload_summary':stage,elapsedMs:Math.round(current-state.upload),bytes:state.bytes,kind:state.kind,...state.totals,commitMs:outcome==='completed'?Number(detail.requestMs||0):0,outcome});delete state.upload;
  }else if(['direct_upload_fallback','upload_retry_scheduled','thumbnail_failed','thumbnail_decode_failed','preview_cache_write_failed','preview_cache_trim_failed'].includes(stage)||['thumbnail_response','thumbnail_visible','preview_cache_probe','preview_cache_hit','preview_cache_miss','preview_cache_fetch','preview_cache_write','preview_cache_trim'].includes(stage)&&Math.max(Number(detail.requestMs||0),Number(detail.visibleMs||0),Number(detail.writeMs||0),Number(detail.trimMs||0),Number(detail.cacheMs||0),Number(detail.queueMs||0))>=1000)queueDiagnostic(event);
  if(!enabled())return;
  performance.mark(`openbacky:${id}:${stage}`);
  console.info(JSON.stringify(event));
  window.dispatchEvent(new CustomEvent('openbacky:media-trace',{detail:event}));
}

export function mediaTraceId(path:string){return path.match(/[0-9a-f]{8}-[0-9a-f-]{27}/g)?.at(-1)||'';}
