import {resource} from './api';
import {previewAccountSignal,previewResponse} from './preview-cache';

// Call only after the active image derivative settles. Nothing is retained in
// visible-preview: navigating to prefetched bytes still requires fresh authorization.
export function schedulePreviewPrefetch(path:string,spaceId=''){
  const accountSignal=previewAccountSignal();
  if(!accountSignal||typeof caches==='undefined')return()=>{};
  const url=new URL(resource(path,spaceId),location.origin);
  if(url.origin!==location.origin||!/^\/api\/(?:entries\/[^/]+|albums\/[^/]+\/items\/[^/]+)\/thumbnail$/.test(url.pathname)||[...url.searchParams.keys()].some(key=>key!=='space'&&key!=='variant'))return()=>{};
  url.searchParams.set('variant','viewer');
  const controller=new AbortController();let idle:number|undefined,timer:ReturnType<typeof setTimeout>|undefined;
  const cancel=()=>{controller.abort();if(idle!==undefined)window.cancelIdleCallback(idle);clearTimeout(timer);accountSignal.removeEventListener('abort',cancel);};
  const run=async()=>{
    idle=undefined;timer=undefined;if(controller.signal.aborted)return;
    timer=setTimeout(cancel,15000);
    try{const response=await previewResponse(url.href,controller.signal);if(response.ok)await response.arrayBuffer();}catch{/* Speculation must never surface an error or retry. */}
    finally{cancel();}
  };
  accountSignal.addEventListener('abort',cancel,{once:true});
  if(accountSignal.aborted){cancel();return cancel;}
  if(typeof window.requestIdleCallback==='function')idle=window.requestIdleCallback(()=>void run(),{timeout:1500});
  else timer=setTimeout(()=>void run(),250);
  return cancel;
}
