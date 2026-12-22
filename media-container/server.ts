import {filmLayout,filmStyle,legacyFilmStyle} from './album-film-contract';
import {renderAlbumFilm} from './album-film';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {renderPhoto} from './render-photo';
import {rawEditSource} from './raw';
import {maxEditorBytes} from './photo-edit/library-copy';
import {validRecipe} from './photo-edit/validate';
import { processJob, internalUrl, boundedSource, type Job } from './processor';
import {processVideo} from './video';
const encoder=new TextEncoder();
export function mediaServerOptions(run:typeof processJob=processJob,readSource:typeof fetch=fetch){
let tail=Promise.resolve(),queueDepth=0;
const enqueue=async<T>(task:()=>Promise<T>)=>{let release!:()=>void;const previous=tail;tail=new Promise<void>(resolve=>release=resolve);queueDepth++;await previous;try{return await task();}finally{queueDepth--;release();}};
return {
  maxRequestBodySize: 131_072,
  routes: {
    '/health': () => Response.json({ ok: true, queueDepth, decoders: ['bun-image', 'ffmpeg', 'pdftoppm'] }),
    '/album-film': {POST:async(request,server)=>{
      let job;try{job=await request.json();}catch{return new Response(null,{status:400});}
      const style=job&&filmStyle(job,legacyFilmStyle);
      if(!style||!Array.isArray(job?.frames)||job.frames.length>15||!job.frames.every(frame=>internalUrl(frame?.url,'source.openbacky.internal')))return new Response(null,{status:400});
      if(queueDepth>=2)return new Response(null,{status:429});
      server.timeout(request,0);
      return enqueue(async()=>{try{
        const bytes=await renderAlbumFilm(job.frames,job.seconds,i=>readSource(job.frames[i].url,{redirect:'error',signal:AbortSignal.timeout(15000)}),style);
        return new Response(bytes,{headers:{'Content-Type':'video/mp4','Content-Length':String(bytes.length),'X-Film-Layout':String(filmLayout)}});
      }catch{return new Response(null,{status:422});}});
    }},
    '/photo-edit': {POST:async (request,server)=>{
      if(queueDepth>=4)return new Response(null,{status:429});
      let job;try{job=await request.json();}catch{return new Response(null,{status:400});}
      if(!internalUrl(job?.sourceUrl,'source.openbacky.internal')||!validRecipe(job.recipe)||!Number.isSafeInteger(job.size)||job.size<1||job.size>maxEditorBytes||(job.raw!==undefined&&typeof job.raw!=='boolean'))return new Response(null,{status:400});
      server.timeout(request,0);
      return enqueue(async()=>{
        const dir=await mkdtemp(join(tmpdir(),'openbacky-photo-')),input=join(dir,'source');
        try{
          const bytes=await boundedSource(await readSource(job.sourceUrl,{redirect:'error',signal:AbortSignal.timeout(90000)}),input,job.size);
          if(bytes!==job.size)return new Response(null,{status:409});
          // A camera RAW is rendered from the same picture the editor showed.
          const photo=await renderPhoto(job.raw?(await rawEditSource(input,dir)).file:input,job.recipe);
          return new Response(photo,{headers:{'Content-Type':photo[0]===137?'image/png':'image/jpeg','Content-Length':String(photo.byteLength)}});
        }catch{return new Response(null,{status:422});}
        finally{await rm(dir,{recursive:true,force:true});}
      });
    }},
    // The picture the editor works on for a camera RAW (see rawEditSource).
    '/photo-source': {POST:async (request,server)=>{
      if(queueDepth>=4)return new Response(null,{status:429});
      let job;try{job=await request.json();}catch{return new Response(null,{status:400});}
      if(!internalUrl(job?.sourceUrl,'source.openbacky.internal')||!Number.isSafeInteger(job.size)||job.size<1||job.size>maxEditorBytes)return new Response(null,{status:400});
      server.timeout(request,0);
      return enqueue(async()=>{
        const dir=await mkdtemp(join(tmpdir(),'openbacky-photo-')),input=join(dir,'source');
        try{
          const bytes=await boundedSource(await readSource(job.sourceUrl,{redirect:'error',signal:AbortSignal.timeout(90000)}),input,job.size);
          if(bytes!==job.size)return new Response(null,{status:409});
          const photo=await Bun.file((await rawEditSource(input,dir)).file).bytes();
          return new Response(photo,{headers:{'Content-Type':'image/jpeg','Content-Length':String(photo.byteLength)}});
        }catch{return new Response(null,{status:422});}
        finally{await rm(dir,{recursive:true,force:true});}
      });
    }},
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
  fetch: () => new Response('Not found', { status: 404 }),
  // Whether a job is running or queued; serveMedia waits for this before exiting on SIGTERM.
  busy: () => queueDepth > 0
};}
// The container entrypoint. Cloudflare sends SIGTERM on image rollouts and host maintenance (idle sleep uses SIGKILL).
// Bun is PID 1 there and ignored SIGTERM without a handler, so even an idle instance waited for the platform's SIGKILL.
// On SIGTERM keep serving, as the old image did until SIGKILL, until no job is running or queued; then a graceful stop
// lets in-flight requests and response bodies finish before the exit. A rollout allows 15 minutes after SIGTERM, so give
// up just before that. A second signal exits at once.
export function serveMedia(port=8080,{busy=()=>false,...options}:ReturnType<typeof mediaServerOptions>=mediaServerOptions()){
  // development:false keeps uncaught errors to a plain 500. Without NODE_ENV, Bun 1.4 would serve its HTML error page,
  // which includes the error message.
  const server=Bun.serve({...options,port,development:false});
  let stopping=false;
  const shutdown=()=>{
    if(stopping)process.exit(1);
    stopping=true;console.info(JSON.stringify({event:'media_container_stopping',busy:busy()}));
    setTimeout(()=>{console.error(JSON.stringify({event:'media_container_stop_timeout'}));process.exit(1);},840_000).unref();
    const idle=setInterval(()=>{if(busy())return;clearInterval(idle);server.stop().then(()=>process.exit(0),()=>process.exit(1));},250);
  };
  process.on('SIGTERM',shutdown);process.on('SIGINT',shutdown);
  return server;
}
if(import.meta.main)serveMedia();
