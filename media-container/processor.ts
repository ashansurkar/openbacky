import { mkdtemp, rm, statfs } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import sharp from 'sharp';
import {photoCaptureTime} from './photo-capture-time.ts';
import {suggestFocalPoint} from './focal-point';
import {rawRaster,RawFailure,type RawDetails} from './raw';
import {isRawMime} from './media-types';
import {IMAGE_PIXEL_LIMIT,PHOTO_VIEWER} from './preview-contract';
import {posterFilter,posterFailure,POSTER_PROBE_FIELDS,type PosterColor} from './poster';
import {FFMPEG_INPUT_LIMITS} from './video-contract';

export const SOURCE_FETCH_MS = 240_000;
export const SOURCE_DISK_RESERVE = 256 * 1024 * 1024;
export {IMAGE_PIXEL_LIMIT};
export type PreviewVariant='library'|'viewer';
export type Job = { traceId?:string; sourceUrl: string; mime: string; outputs: Array<{ variant:PreviewVariant; width:420|1440|2048; height:768|1440|2048; fit:'cover'|'inside'; quality:82|87; url: string }> };
type FailureReason = 'source-unavailable'|'source-timeout'|'source-capacity'|'decoder-start'|'decoder-timeout'|'decoder-exit'|'raster-missing'|'raster-capacity'|'raster-invalid'|'decoder-capability'|'image-decode'|'image-encode';
type RasterInput = string | Uint8Array;
class MediaProcessFailure extends Error { constructor(readonly reason: FailureReason,readonly diagnostic?:string,readonly exitCode?:number) { super(reason); } }
const executable = (name: 'ffmpeg' | 'pdftoppm') => process.platform === 'darwin' ? name : `/usr/bin/${name}`;
export function internalUrl(value: unknown, host: string) {
  if (typeof value !== 'string') return false;
  try { const url = new URL(value); return url.protocol === 'http:' && url.host === host && !url.username && !url.password && !url.search && !url.hash && /^\/[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(url.pathname); } catch { return false; }
}
export function validJob(job: Job) {
  return !!job && typeof job.mime === 'string' && (/^(image|video)\//.test(job.mime) || job.mime === 'application/pdf')
    && (job.traceId===undefined||/^[0-9a-f-]{36}$/.test(job.traceId))
    && internalUrl(job.sourceUrl, 'source.openbacky.internal') && Array.isArray(job.outputs) && job.outputs.length >= 1 && job.outputs.length <= 2
    && new Set(job.outputs.map(output => output?.variant)).size === job.outputs.length
    && job.outputs.every(output => output && (({library:'420:768:inside:82',viewer:'2048:2048:inside:87'} as Record<string,string>)[output.variant]===`${output.width}:${output.height}:${output.fit}:${output.quality}`||job.mime.startsWith('image/')&&output.variant==='viewer'&&`${output.width}:${output.height}:${output.fit}:${output.quality}`===`${PHOTO_VIEWER.width}:${PHOTO_VIEWER.height}:${PHOTO_VIEWER.fit}:${PHOTO_VIEWER.quality}`) && internalUrl(output.url, 'preview.openbacky.internal'));
}
async function sourceCapacity(destination:string){const storage=await statfs(dirname(destination));return Math.max(0,Number(storage.bavail)*Number(storage.bsize)-SOURCE_DISK_RESERVE);}
export async function boundedSource(response: Response, destination: string, maximum?:number) {
  if (!response.ok || !response.body) throw new MediaProcessFailure('source-unavailable');
  const capacity=maximum??await sourceCapacity(destination),declared=Number(response.headers.get('content-length'));
  if (!Number.isSafeInteger(capacity)||capacity<=0||Number.isFinite(declared)&&declared>capacity) { await response.body.cancel(); throw new MediaProcessFailure('source-capacity'); }
  const reader = response.body.getReader(), writer = Bun.file(destination).writer();
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > capacity) throw new MediaProcessFailure('source-capacity');
      await writer.write(value);
    }
    return size;
  } finally { try { await writer.end(); } catch {} await reader.cancel(); reader.releaseLock(); }
}
async function decoder(command: string[],timeoutMs=45_000) {
  let child: ReturnType<typeof Bun.spawn>;
  try { child = Bun.spawn(command, { stdin: 'ignore', stdout: 'ignore', stderr: 'pipe', env: { PATH: process.platform === 'darwin' ? process.env.PATH : '/usr/local/bin:/usr/bin:/bin', LANG: 'C' } }); }
  catch { throw new MediaProcessFailure('decoder-start'); }
  // Consume stderr to avoid blocking FFmpeg, but retain only a small tail for fixed-code classification.
  const diagnostic=(async()=>{const decoder=new TextDecoder();let tail='';for await(const chunk of child.stderr as ReadableStream<Uint8Array>)tail=(tail+decoder.decode(chunk,{stream:true})).slice(-4096);return(tail+decoder.decode()).slice(-4096);})();
  let timedOut = false;
  const timer = setTimeout(() => { timedOut = true; child.kill('SIGKILL'); }, timeoutMs);
  try {
    const exit = await child.exited,stderr=await diagnostic;
    if (timedOut) throw new MediaProcessFailure('decoder-timeout');
    if (exit !== 0){if(/No such filter/i.test(stderr))throw new MediaProcessFailure('decoder-capability');const code=/Invalid data found when processing input/i.test(stderr)?'invalid-input':/Unknown decoder|Decoder .* not found|Unsupported codec/i.test(stderr)?'unsupported-codec':/No space left on device/i.test(stderr)?'disk-full':/Cannot allocate memory|Out of memory/i.test(stderr)?'memory-exhausted':/Error (while|during) decoding|Invalid NAL unit|corrupt/i.test(stderr)?'decode-error':/Error (reinitializing|configuring) filters|Failed to configure output pad/i.test(stderr)?'filter-error':'process-exit';throw new MediaProcessFailure('decoder-exit',code,exit);}
  } finally { clearTimeout(timer); }
}
function captureTime(value: unknown) { const match=String(value||'').match(/(\d{4})[:-](\d{2})[:-](\d{2})[ T](\d{2}):(\d{2}):(\d{2})/);if(!match)return null;const stamp=Date.parse(`${match[1]}-${match[2]}-${match[3]}T${match[4]}:${match[5]}:${match[6]}Z`);return Number.isFinite(stamp)?stamp:null; }
async function filePrefix(path: string, bytes: number) { return new Uint8Array(await Bun.file(path).slice(0, bytes).arrayBuffer()); }
async function videoMetadata(source: string) {
  const child=Bun.spawn([executable('ffmpeg').replace(/ffmpeg$/,'ffprobe'),'-v','error',...FFMPEG_INPUT_LIMITS,'-show_entries',POSTER_PROBE_FIELDS,'-of','json',source],{stdin:'ignore',stdout:'pipe',stderr:'ignore',env:{PATH:process.platform==='darwin'?process.env.PATH:'/usr/local/bin:/usr/bin:/bin',LANG:'C'}});
  const timer=setTimeout(()=>child.kill('SIGKILL'),15_000);
  try{
    const output=await new Response(child.stdout).text(),exit=await child.exited;if(exit!==0)throw new Error('probe');
    const info=JSON.parse(output),stream=info.streams?.find((item:any)=>item.codec_type==='video')||{},creation=stream.tags?.creation_time||info.format?.tags?.creation_time;
    return{color:stream,details:{captureTime:captureTime(creation),width:stream.width||null,height:stream.height||null,durationMs:Number.isFinite(Number(info.format?.duration))?Math.round(Number(info.format.duration)*1000):null,orientation:Number(stream.tags?.rotate)||null,codec:stream.codec_name||null,container:info.format?.format_name?.split(',')[0]||null}};
  }finally{clearTimeout(timer);}
}
export async function raster(source: string, mime: string, seekSeconds=0,traceId?:string,color:PosterColor={}): Promise<RasterInput> {
  if (mime.startsWith('image/')) return source;
  const directory = await mkdtemp(join(tmpdir(), 'openbacky-preview-'));
  try {
    const output = join(directory, 'frame.png');
    if (mime.startsWith('video/')) {
      const seeks=seekSeconds>0?[seekSeconds,0]:[0];
      for(const [index,seconds] of seeks.entries()){
        const started=performance.now();
        try{
          await decoder([executable('ffmpeg'), '-hide_banner', '-loglevel', 'error', '-nostdin', '-filter_threads', '1', '-threads', '1', ...FFMPEG_INPUT_LIMITS, '-ss', seconds.toFixed(3), '-i', source, '-map', '0:v:0', '-frames:v', '1', '-an', '-vf', posterFilter(color), '-pix_fmt', 'rgb24', '-threads', '1', '-y', output],30_000);
          const frame=Bun.file(output),size=await frame.exists()?frame.size:0,reason=posterFailure(size?await filePrefix(output,33):new Uint8Array(),size);if(reason)throw new MediaProcessFailure(reason);
          if(index>0)console.info(JSON.stringify({event:'poster_frame_fallback_succeeded',traceId,elapsedMs:Math.round(performance.now()-started)}));
          return new Uint8Array(await frame.arrayBuffer());
        }catch(error){
          const failure=error instanceof MediaProcessFailure?error:null;
          console.error(JSON.stringify({event:'poster_frame_attempt_failed',traceId,attempt:index+1,elapsedMs:Math.round(performance.now()-started),reason:failure?.reason||'unknown',diagnostic:failure?.diagnostic||null,exitCode:failure?.exitCode??null}));
          if(index===seeks.length-1||failure?.reason==='decoder-start'||failure?.reason==='decoder-capability'||failure?.reason==='raster-capacity'||failure?.reason==='raster-invalid')throw error;
          await rm(output,{force:true});
        }
      }
    } else if (mime === 'application/pdf' && new TextDecoder().decode(await filePrefix(source, 5)) === '%PDF-') {
      await decoder([executable('pdftoppm'), '-f', '1', '-l', '1', '-singlefile', '-scale-to', '2048', '-png', source, join(directory, 'frame')]);
    } else throw new Error('Unsupported media');
    const result = Bun.file(output); if (!(await result.exists()) || result.size < 1 || result.size > 8 * 1024 * 1024) throw new MediaProcessFailure('raster-missing');
    return new Uint8Array(await result.arrayBuffer());
  } finally { await rm(directory, { recursive: true, force: true }); }
}
// Whether sharp reads this file as cut short: it decodes once told to ignore damage, but fails when truncation counts.
// Formats and codecs sharp lacks (BMP, HEVC-coded HEIC) fail both ways, so they keep their Bun.Image fallback.
const sharpDecodes=(input:RasterInput,failOn:'none'|'truncated')=>sharp(input,{limitInputPixels:IMAGE_PIXEL_LIMIT,failOn,page:0,pages:1}).resize(8).png().timeout({seconds:30}).toBuffer().then(()=>true,()=>false);
const sharpSeesTruncation=async(input:RasterInput)=>!await sharpDecodes(input,'truncated')&&await sharpDecodes(input,'none');
async function libraryPreview(input:RasterInput,timings:Record<string,number>){
  const started=performance.now();let phase=started;
  try{
    const bytes=await sharp(input,{limitInputPixels:IMAGE_PIXEL_LIMIT,failOn:'error',page:0,pages:1}).rotate().resize({width:420,height:768,fit:'inside',withoutEnlargement:true}).webp({quality:82,effort:4,smartSubsample:true}).toBuffer();
    timings.libraryDirectMs=Math.round(performance.now()-phase);timings.libraryFallback=0;timings.libraryEncodeMs=Math.round(performance.now()-started);return new Blob([bytes],{type:'image/webp'});
  }catch(error){
    timings.libraryDirectMs=Math.round(performance.now()-phase);
    // Bun.Image rescues formats sharp cannot decode and files sharp's strict mode rejects for recoverable damage, such as
    // a bad PNG checksum. A file sharp reads as truncated must fail, as it does self-hosted: newer Bun.Image decodes part of it.
    if(await sharpSeesTruncation(input))throw error;
    timings.libraryFallback=1;
    phase=performance.now();const normalized=await new Bun.Image(input,{maxPixels:IMAGE_PIXEL_LIMIT,autoOrient:true}).png().bytes();timings.libraryNormalizeMs=Math.round(performance.now()-phase);
    phase=performance.now();const bytes=await sharp(normalized,{limitInputPixels:IMAGE_PIXEL_LIMIT,failOn:'error'}).resize({width:420,height:768,fit:'inside',withoutEnlargement:true}).webp({quality:82,effort:4,smartSubsample:true}).toBuffer();timings.libraryFallbackTransformMs=Math.round(performance.now()-phase);timings.libraryEncodeMs=Math.round(performance.now()-started);return new Blob([bytes],{type:'image/webp'});
  }
}
export async function processJob(job: Job, fetcher: typeof fetch = fetch, onPreview?: (variant:PreviewVariant, details:Record<string,unknown>)=>Promise<void>) {
  if (!validJob(job)) return Response.json({ error: 'Unsupported media job.' }, { status: 415 });
  const started=performance.now(),cpuStarted=process.cpuUsage(),timings:Record<string,number>={},metrics=()=>{const cpu=process.cpuUsage(cpuStarted);return{...timings,totalMs:Math.round(performance.now()-started),cpuUserMs:Math.round(cpu.user/1000),cpuSystemMs:Math.round(cpu.system/1000),rssMb:Math.ceil(process.memoryUsage().rss/1024/1024)};};let stage = 'source';
  const directory = await mkdtemp(join(tmpdir(), 'openbacky-source-'));
  try {
    const source = join(directory, job.mime === 'application/pdf' ? 'source.pdf' : job.mime.startsWith('video/') ? 'source.mp4' : 'source.bin');
    let phase=performance.now();await boundedSource(await fetcher(job.sourceUrl, { redirect: 'error', signal: AbortSignal.timeout(SOURCE_FETCH_MS) }), source);timings.sourceMs=Math.round(performance.now()-phase);
    phase=performance.now();const probe=job.mime.startsWith('video/')?await videoMetadata(source).catch(()=>null):null,videoDetails=probe?.details;timings.metadataMs=Math.round(performance.now()-phase);
    stage = 'decode';phase=performance.now();let rawDetails:RawDetails|null=null;
    const input = isRawMime(job.mime)?await rawRaster(source,directory).then(result=>{rawDetails=result.details;return result.file;},error=>{throw error instanceof RawFailure?new MediaProcessFailure(error.reason):error;}):await raster(source, job.mime,videoDetails?.durationMs?videoDetails.durationMs/10000:0,job.traceId,probe?.color);timings.rasterMs=Math.round(performance.now()-phase);
    let metadata: Awaited<ReturnType<Bun.Image['metadata']>>;
    try { phase=performance.now();metadata = await new Bun.Image(input, { maxPixels: IMAGE_PIXEL_LIMIT, autoOrient: true }).metadata();timings.imageMetadataMs=Math.round(performance.now()-phase); }
    catch { throw new MediaProcessFailure('image-decode'); }
    let details:{captureTime:number|null;width:number|null;height:number|null;durationMs:number|null;orientation:number|null;codec:string|null;container:string|null}=job.mime.startsWith('video/')?videoDetails||{captureTime:null,width:metadata.width,height:metadata.height,durationMs:null,orientation:null,codec:null,container:null}:rawDetails?{...(rawDetails as RawDetails),durationMs:null,codec:'raw',container:'raw'}:job.mime.startsWith('image/')?{captureTime:photoCaptureTime(await sharp(source,{limitInputPixels:IMAGE_PIXEL_LIMIT}).metadata().then(meta=>meta.exif).catch(()=>undefined)),width:metadata.width,height:metadata.height,durationMs:null,orientation:(metadata as any).orientation||null,codec:(metadata as any).format||job.mime.slice(6),container:(metadata as any).format||job.mime.slice(6)}:{captureTime:null,width:metadata.width,height:metadata.height,durationMs:null,orientation:null,codec:null,container:'pdf'};
    for (const output of [...job.outputs].sort((a,b)=>a.width-b.width)) {
      if(output.variant==='viewer'&&job.mime.startsWith('image/')&&metadata.width<=420&&metadata.height<=315){await onPreview?.(output.variant,{...details,reusedVariant:'library',timings:metrics()});continue;}
      stage = 'decode';
      let preview: Blob;
      try {phase=performance.now();
        if(output.variant==='library')preview=await libraryPreview(input,timings);
        else if(job.mime.startsWith('image/'))preview=new Blob([await sharp(input,{limitInputPixels:IMAGE_PIXEL_LIMIT,failOn:'error',page:0,pages:1}).rotate().resize({width:output.width,height:output.height,fit:'inside',withoutEnlargement:true}).webp({quality:output.quality}).toBuffer()],{type:'image/webp'});
        else preview = await new Bun.Image(input, { maxPixels: IMAGE_PIXEL_LIMIT, autoOrient: true }).resize(output.width, output.height, { fit:'inside', withoutEnlargement: true }).webp({ quality:output.quality }).blob();
        if(output.variant!=='library')timings[`${output.variant}EncodeMs`]=Math.round(performance.now()-phase);
      }
      catch { throw new MediaProcessFailure('image-encode'); }
      stage = 'store';
      phase=performance.now();const saved = await fetcher(output.url, { method: 'PUT', redirect: 'error', signal: AbortSignal.timeout(30_000), headers: { 'Content-Type': 'image/webp' }, body: preview });timings[`${output.variant}StoreMs`]=Math.round(performance.now()-phase);
      if (!saved.ok) throw new Error('Preview storage failed');
      let focus:{x:number;y:number}|null=null;
      if(output.variant==='library'&&job.mime.startsWith('image/')){const {data,info}=await sharp(await preview.arrayBuffer()).resize({width:64,height:64,fit:'inside'}).removeAlpha().raw().toBuffer({resolveWithObject:true});focus=suggestFocalPoint(data,info.width,info.height,info.channels);}
      await onPreview?.(output.variant,{...details,...(focus?{focalX:focus.x,focalY:focus.y}:{}),timings:metrics()});
    }
    return Response.json({...details,timings:metrics()});
  } catch (error) {
    const reason=error instanceof MediaProcessFailure?error.reason:error instanceof DOMException&&error.name==='TimeoutError'?'source-timeout':'decode-failed';
    return Response.json({ error: 'Preview could not be generated.', stage, reason,timings:metrics() }, { status: 422 });
  }
  finally { await rm(directory, { recursive: true, force: true }); }
}
