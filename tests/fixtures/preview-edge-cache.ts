// In-memory Cloudflare Cache API double. Consume the stream before publishing
// a fill, like an edge cache, so interrupted fills never become cache hits.
export function previewEdgeCache(){
  const records=new Map<string,Response>();let matches=0,puts=0;
  return {records,get matches(){return matches;},get puts(){return puts;},
    async match(request:Request){matches++;return records.get(request.url)?.clone();},
    async put(request:Request,response:Response){puts++;const bytes=await response.arrayBuffer();records.set(request.url,new Response(bytes,{status:response.status,headers:response.headers}));},
  };
}
export function installPreviewEdgeCache(cache:ReturnType<typeof previewEdgeCache>){
  const previous=Object.getOwnPropertyDescriptor(globalThis,'caches');
  Object.defineProperty(globalThis,'caches',{value:{default:cache},configurable:true});
  return()=>{if(previous)Object.defineProperty(globalThis,'caches',previous);else delete (globalThis as any).caches;};
}
