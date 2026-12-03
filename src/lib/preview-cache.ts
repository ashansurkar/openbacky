// Private, disposable preview storage shared by browsers and Capacitor WebViews.
// Every reuse first checks the authenticated endpoint; cached bytes confer no access.
import {mediaTrace,mediaTraceId,setMediaDiagnosticsAccount} from './media-trace';
import {clearVisiblePreviews} from './visible-preview';
import {clearOriginalCache} from './original-cache';
const PREFIX='openbacky-previews-v1-';
const BUDGET=64*1024*1024;
let account='',epoch=0;
// Bearer-link URLs and guest bytes stay in this page's memory, never Cache Storage.
const sharedRecords=new Map<string,{bytes:ArrayBuffer;headers:Headers}>();
let sharedBytes=0;
const sharedCache={
  async match(key:string|Request){const item=sharedRecords.get(typeof key==="string"?key:key.url);return item?new Response(item.bytes.slice(0),{headers:item.headers}):undefined;},
  async delete(input:string|Request){const key=typeof input==="string"?input:input.url,item=sharedRecords.get(key);if(!item)return false;sharedBytes-=item.bytes.byteLength;return sharedRecords.delete(key);},
  async put(input:string|Request,response:Response){const key=typeof input==="string"?input:input.url,bytes=await response.arrayBuffer();await this.delete(key);if(bytes.byteLength>BUDGET)return;while(sharedBytes+bytes.byteLength>BUDGET||sharedRecords.size>=128){const oldest=sharedRecords.keys().next().value;if(oldest===undefined)break;await this.delete(oldest);}sharedRecords.set(key,{bytes,headers:new Headers(response.headers)});sharedBytes+=bytes.byteLength;},
  async keys(){return [...sharedRecords.keys()].map(key=>new Request(key));}
};
let accountController=new AbortController(),maintenance=Promise.resolve(),trimming=Promise.resolve(),trimTimer:ReturnType<typeof setTimeout>|undefined;
export function previewAccountSignal(){return account?accountController.signal:undefined;}
export function previewAccountId(){return account;}
export function setPreviewAccount(id:string){
  setMediaDiagnosticsAccount(id);
  if(account===id)return;
  const previous=account;account=id;epoch++;sharedRecords.clear();sharedBytes=0;accountController.abort();accountController=new AbortController();clearTimeout(trimTimer);trimTimer=undefined;clearVisiblePreviews();
  if(previous)void clearOriginalCache(previous);
  if(previous&&typeof caches!=='undefined')void Promise.all([maintenance,trimming]).then(()=>caches.delete(PREFIX+previous)).catch(()=>{});
}
export async function clearPreviewCache(){
  setMediaDiagnosticsAccount('');account='';epoch++;sharedRecords.clear();sharedBytes=0;accountController.abort();accountController=new AbortController();clearTimeout(trimTimer);trimTimer=undefined;clearVisiblePreviews();
  await clearOriginalCache();
  if(typeof caches==='undefined')return;
  await Promise.all([maintenance,trimming]).catch(()=>{});
  await Promise.all((await caches.keys()).filter(key=>key.startsWith(PREFIX)).map(key=>caches.delete(key)));
}
type PreviewCache=Pick<Cache,'match'|'put'|'delete'|'keys'>;
async function trim(cache:PreviewCache){
  const records=await Promise.all((await cache.keys()).map(async key=>{const value=await cache.match(key);return{key,size:Number(value?.headers.get('content-length')||0),used:Number(value?.headers.get('x-cache-used')||0)};}));
  let total=records.reduce((sum,item)=>sum+item.size,0);
  for(const item of records.sort((a,b)=>a.used-b.used)){if(total<=BUDGET)break;await cache.delete(item.key);total-=item.size;}
}
function scheduleTrim(cache:PreviewCache,generation:number,traceId:string){
  if(trimTimer!==undefined)return;
  // Coalesce fills, and never put an O(n) scan in the durable-write queue.
  trimTimer=setTimeout(()=>{trimTimer=undefined;trimming=trimming.catch(()=>{}).then(async()=>{
    if(generation!==epoch)return;
    const started=performance.now();await trim(cache);if(generation===epoch)mediaTrace(traceId,'preview_cache_trim',{trimMs:Math.round(performance.now()-started)});
  }).catch(error=>{if(generation===epoch)mediaTrace(traceId,'preview_cache_trim_failed',{errorName:error instanceof Error?error.name:'Error'});});},250);
}
export async function previewResponse(address:string,signal?:AbortSignal,skipFallbackBody=false):Promise<Response>{
  const scope=account,generation=epoch,url=new URL(address,location.origin),traceId=mediaTraceId(url.pathname);
  const trace=(stage:string,detail:Parameters<typeof mediaTrace>[2])=>{if(generation===epoch&&!signal?.aborted)mediaTrace(traceId,stage,detail);};
  const check=()=>{if(generation!==epoch)throw new DOMException('Account changed','AbortError');signal?.throwIfAborted();};
  const sameOrigin=url.origin===location.origin&&url.pathname.endsWith('/thumbnail');
  const shared=sameOrigin&&/^\/api\/(public|guest|folder-guest)\//.test(url.pathname);
  const eligible=scope&&sameOrigin&&/^\/api\/(entries|albums|received)\//.test(url.pathname);
  const cacheable=shared||eligible&&typeof caches!=='undefined';
  if(!cacheable&&!skipFallbackBody)return fetch(address,{cache:'no-store',signal});
  let cache:PreviewCache|undefined,hit:Response|undefined;
  const cacheStarted=performance.now();
  if(cacheable)try{cache=shared?sharedCache:await caches.open(PREFIX+scope);check();hit=await cache.match(url.href);}catch(error){check();}
  check();
  const cacheMs=Math.round(performance.now()-cacheStarted),version=hit?.headers.get('etag');
  const reusable=hit?.status===200&&!!version&&hit.headers.get('x-preview-cache')==='private'&&!hit.headers.has('x-preview-fallback')&&hit.headers.get('content-type')==='image/webp';
  // A cold view needs one GET. A retained preview needs one freshly authorized
  // conditional GET; cached bytes are never displayed on a local match alone.
  const started=performance.now();
  let descriptor=await fetch(address,{method:skipFallbackBody?'HEAD':'GET',cache:'no-store',signal,...(!skipFallbackBody&&reusable?{headers:{'If-None-Match':version!}}:{})});
  trace('preview_cache_probe',{status:descriptor.status,requestMs:Math.round(performance.now()-started)});check();
  let reused=false,response:Response;
  if(skipFallbackBody){
    if(!descriptor.ok||descriptor.status!==200||descriptor.headers.has('x-preview-fallback'))return descriptor;
    reused=!!reusable&&descriptor.headers.get('etag')===version&&descriptor.headers.get('x-preview-cache')==='private';
  }else if(descriptor.status===304){
    reused=!!reusable&&descriptor.headers.get('etag')===version&&descriptor.headers.get('x-preview-cache')==='private'&&!descriptor.headers.has('x-preview-fallback');
    if(!reused){descriptor=await fetch(address,{method:'GET',cache:'no-store',signal});check();}
  }
  if(reused){
    const headers=new Headers(hit!.headers);
    for(const key of ['etag','x-preview-layout','x-preview-focal','x-preview-upgrade','x-preview-cache','cache-control','vary','server-timing','x-preview-edge-cache']){
      const value=descriptor.headers.get(key);if(value===null)headers.delete(key);else headers.set(key,value);
    }
    response=new Response(hit!.body,{status:200,headers});
  }else{
    if(hit)void hit.body?.cancel().catch(()=>{});
    response=skipFallbackBody?await fetch(address,{method:'GET',cache:'no-store',signal}):descriptor;check();
    if(cache)await cache.delete(url.href).catch(()=>{});check();
  }
  trace(reused?'preview_cache_hit':'preview_cache_miss',{variant:url.searchParams.get('variant')||'library',cacheMs});
  if(!reused)trace('preview_cache_fetch',{status:response.status,requestMs:Math.round(performance.now()-started)});
  const fresh=response.status===200&&response.headers.get('etag')&&response.headers.get('x-preview-cache')==='private'&&!response.headers.has('x-preview-fallback')&&response.headers.get('content-type')==='image/webp';
  if(cache&&fresh&&(!reused||Date.now()-Number(response.headers.get('x-cache-used')||0)>60000)){
    const destination=cache,copy=response.clone(),queued=performance.now();
    maintenance=maintenance.catch(()=>{}).then(async()=>{
      if(generation!==epoch)return;
      const writeStarted=performance.now(),bytes=await copy.arrayBuffer();if(bytes.byteLength>BUDGET||generation!==epoch)return;
      const headers=new Headers(copy.headers);headers.delete('vary');headers.set('content-length',String(bytes.byteLength));headers.set('x-cache-used',String(Date.now()));
      await destination.put(url.href,new Response(bytes,{headers}));
      trace('preview_cache_write',{writeMs:Math.round(performance.now()-writeStarted),queueMs:Math.round(writeStarted-queued),bytes:bytes.byteLength});
      if(generation!==epoch){if(shared)await destination.delete(url.href);else await caches.delete(PREFIX+scope);}
      else if(!reused)scheduleTrim(destination,generation,traceId);
    }).catch(error=>{trace('preview_cache_write_failed',{errorName:error instanceof Error?error.name:'Error'});});
    // WebKit needs a miss to be durable before a decode-triggered reload.
    if(!reused)await maintenance;
  }
  check();return response;
}
