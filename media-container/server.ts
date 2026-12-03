import { processJob, type Job } from './processor';
import {processVideo} from './video';
const encoder=new TextEncoder();
export function mediaServerOptions(run:typeof processJob=processJob){
let tail=Promise.resolve(),queueDepth=0;
const enqueue=async<T>(task:()=>Promise<T>)=>{let release!:()=>void;const previous=tail;tail=new Promise<void>(resolve=>release=resolve);queueDepth++;await previous;try{return await task();}finally{queueDepth--;release();}};
return {
  port: 8080,
  maxRequestBodySize: 16_384,
  routes: {
    '/health': () => Response.json({ ok: true, queueDepth, decoders: ['bun-image', 'ffmpeg', 'pdftoppm'] }),
    '/video': { POST: async (request,server)=>{server.timeout(request,0);let job;try{job=await request.json();}catch{return Response.json({error:'Invalid video job.'},{status:400});}return enqueue(()=>processVideo(job));} },
    '/process': { POST: async request => {
      let job:Job;try{job=await request.json() as Job;}catch{return Response.json({error:'Invalid media job.'},{status:400});}
      return enqueue(async()=>{try{return await run(job);}catch{return Response.json({error:'Invalid media job.'},{status:400});}});
    } },
    '/process-stream': { POST: async (request,server) => {
      server.timeout(request,0);
      let job:Job;try{job=await request.json() as Job;}catch{return Response.json({error:'Invalid media job.'},{status:400});}
      let open=true;const stream=new ReadableStream<Uint8Array>({start(controller){const send=(value:unknown)=>{if(!open)return;try{controller.enqueue(encoder.encode(JSON.stringify(value)+'\n'));}catch{open=false;}};void enqueue(async()=>{if(!open)return;try{const result=await run(job,fetch,async(variant,details)=>send({variant,details}));if(!result.ok)send({error:await result.json()});}catch{send({error:{stage:'decode',reason:'decode-failed'}});}finally{if(open)try{controller.close();}catch{}open=false;}});},cancel(){open=false;}});
      return new Response(stream,{headers:{'Content-Type':'application/x-ndjson','Cache-Control':'no-store'}});
    } }
  },
  fetch: () => new Response('Not found', { status: 404 })
};}
if(import.meta.main)Bun.serve(mediaServerOptions());
