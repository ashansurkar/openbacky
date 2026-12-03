const stages=new Set(['upload_summary','upload_failed','upload_paused','upload_retry_scheduled','direct_upload_fallback','thumbnail_response','thumbnail_visible','thumbnail_failed','thumbnail_decode_failed','preview_cache_probe','preview_cache_hit','preview_cache_miss','preview_cache_fetch','preview_cache_write','preview_cache_trim','preview_cache_write_failed','preview_cache_trim_failed']);
const timings=['elapsedMs','stageMs','requestMs','hashMs','writeMs','trimMs','cacheMs','queueMs','decodeMs','fetchMs','probeMs','visibleMs','hashTotalMs','resumeHashMs','directTotalMs','signTotalMs','confirmTotalMs','relayTotalMs','commitMs'];
const enums:Record<string,readonly string[]>={variant:['library','album','square','viewer'],kind:['image','video','pdf','other'],category:['network_or_cors','storage_http','control_or_provider'],outcome:['completed','failed','paused'],cache:['hit','miss','bypass']};
export type MediaDiagnostic={traceId:string;stage:string;[key:string]:string|number};
export function mediaDiagnostic(value:unknown):MediaDiagnostic|null{
  if(!value||typeof value!=='object'||Array.isArray(value))return null;
  const input=value as Record<string,unknown>;
  if(typeof input.traceId!=='string'||! /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(input.traceId)||typeof input.stage!=='string'||!stages.has(input.stage))return null;
  const result:MediaDiagnostic={traceId:input.traceId,stage:input.stage};
  const numbers:Record<string,number>=Object.fromEntries(timings.map(key=>[key,86_400_000]));
  Object.assign(numbers,{bytes:1024**4,offset:1024**4,chunkCount:1_000_000,retryCount:1_000_000,attempt:1000,status:599});
  for(const [key,max] of Object.entries(numbers))if(input[key]!==undefined){const number=input[key];if(typeof number!=='number'||!Number.isFinite(number)||number<0||number>max)return null;result[key]=Math.round(number);}
  for(const [key,values] of Object.entries(enums))if(input[key]!==undefined){if(typeof input[key]!=='string'||!values.includes(input[key] as string))return null;result[key]=input[key] as string;}
  return result;
}
