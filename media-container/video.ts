import {mkdtemp,rm,readdir,stat} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
export const VIDEO_LIMIT=2*1024**3;
export const OUTPUT_LIMIT=2*1024**3;
import {FFMPEG_INPUT_LIMITS,playbackHeights,videoAsset,videoType,type VideoManifest,type VideoTimings} from './video-contract';
async function command(args:string[],timeout:number,signal?:AbortSignal){
  if(signal?.aborted)throw Error('Video processing interrupted.');
  const child=Bun.spawn(args,{stdin:'ignore',stdout:'pipe',stderr:'pipe',env:{PATH:process.env.PATH,LANG:'C'}});
  // Drain stderr without retaining arbitrary metadata or source paths from untrusted files.
  const diagnostic=(async()=>{let tail='';for await(const chunk of child.stderr){tail=(tail+new TextDecoder().decode(chunk)).slice(-4096);}return tail;})();
  const kill=()=>child.kill('SIGKILL');let timedOut=false;
  const timer=setTimeout(()=>{timedOut=true;kill();},timeout);signal?.addEventListener('abort',kill,{once:true});
  try{
    const output=await new Response(child.stdout).text(),exitCode=await child.exited,stderr=await diagnostic;
    if(exitCode!==0||signal?.aborted){
      const reason=timedOut?'timeout':signal?.aborted?'interrupted':/Invalid data found when processing input/i.test(stderr)?'invalid_input':/Unknown decoder|Decoder .* not found|Unsupported codec/i.test(stderr)?'unsupported_codec':/No space left on device/i.test(stderr)?'disk_full':/Cannot allocate memory|Out of memory/i.test(stderr)?'memory_exhausted':'process_exit';
      throw Object.assign(Error(timedOut?'Video processing timed out.':'Video processing failed or was interrupted.'),{reason,exitCode});
    }
    return output;
  }
  finally{clearTimeout(timer);signal?.removeEventListener('abort',kill);}
}
// Each invocation owns a temporary directory. Originals are read-only.
export async function encodeVideo(source:string,output:string,signal?:AbortSignal):Promise<VideoManifest>{
  const probe=JSON.parse(await command(['ffprobe','-v','error',...FFMPEG_INPUT_LIMITS,'-show_streams','-show_format','-of','json',source],15000,signal));
  const video=probe.streams?.find((item:any)=>item.codec_type==='video'),duration=Number(probe.format?.duration);
  if(!video||!Number.isFinite(duration)||duration<=0||duration>7200||video.width*video.height>40_000_000)throw Error('Video exceeds supported playback preparation limits.');
  const audio=probe.streams.some((item:any)=>item.codec_type==='audio');
  const heights=playbackHeights(video.height);
  const deadline=Date.now()+600000,qualities:number[]=[],renditions:VideoTimings['renditions']=[],trace=crypto.randomUUID();
  for(const [index,height] of heights.entries()){
    if(signal?.aborted||Date.now()>=deadline)throw Error('Video processing interrupted.');
    const bitrate=height<=720?2000:4000;
    const started=Date.now();console.info(JSON.stringify({event:'video_encode_start',trace,height,duration}));
    try{await command(['ffmpeg','-hide_banner','-loglevel','error','-nostdin',...FFMPEG_INPUT_LIMITS,'-i',source,'-map','0:v:0',...(audio?['-map','0:a:0']:[]),'-vf',`scale=-2:${height},fps=30`,'-c:v','libx264','-preset','veryfast','-pix_fmt','yuv420p','-b:v',bitrate+'k','-maxrate',Math.round(bitrate*1.1)+'k','-bufsize',bitrate*2+'k','-g','120','-keyint_min','120','-sc_threshold','0','-threads','2',...(audio?['-c:a','aac','-b:a','128k','-ac','2']:['-an']),'-f','hls','-hls_time','4','-hls_playlist_type','vod','-hls_flags','independent_segments','-hls_segment_filename',join(output,`v${index}-%05d.ts`),'-y',join(output,`v${index}.m3u8`)],Math.max(1,deadline-Date.now()),signal);}
    catch(reason){const elapsedMs=Date.now()-started;console.error(JSON.stringify({event:'video_encode_failed',trace,height,elapsedMs,reason:(reason as {reason?:string})?.reason||'failed',exitCode:(reason as {exitCode?:number})?.exitCode??null}));throw Object.assign(reason instanceof Error?reason:Error('Video processing failed.'),{height,elapsedMs});}
    const elapsedMs=Date.now()-started;renditions.push({height,elapsedMs});
    console.info(JSON.stringify({event:'video_encode_done',trace,height,elapsedMs}));
    qualities.push(height);
    let bytes=0;for(const name of await readdir(output))bytes+=(await stat(join(output,name))).size;
    if(bytes>OUTPUT_LIMIT)throw Error('Playback copies exceed the storage limit.');
  }
  const master='#EXTM3U\n#EXT-X-VERSION:3\n'+qualities.map((height,index)=>`#EXT-X-STREAM-INF:BANDWIDTH=${(height<=720?2400:4700)*1000},RESOLUTION=${Math.round(video.width*height/video.height/2)*2}x${height}\nv${index}.m3u8\n`).join('');
  await Bun.write(join(output,'master.m3u8'),master);
  const files=await Promise.all((await readdir(output)).map(async name=>{if(!videoAsset(name))throw Error('Unexpected playback asset.');return{name,size:(await stat(join(output,name))).size};}));
  return{files,qualities,timings:{renditions}};
}
export async function processVideo(job:{sourceUrl:string;outputUrl:string},fetcher:typeof fetch=fetch){
  const valid=(value:string,host:string)=>{try{const url=new URL(value);return url.protocol==='http:'&&url.host===host&&!url.username&&!url.password&&!url.search&&!url.hash&&/^\/[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(url.pathname);}catch{return false;}};
  if(!valid(job?.sourceUrl,'source.openbacky.internal')||!valid(job?.outputUrl,'video.openbacky.internal'))return Response.json({error:'Invalid video job.'},{status:400});
  const directory=await mkdtemp(join(tmpdir(),'openbacky-video-'));
  const timings:VideoTimings={renditions:[]};
  let stage='source_read';
  try{
    const sourceStarted=Date.now();
    const response=await fetcher(job.sourceUrl,{redirect:'error',signal:AbortSignal.timeout(120000)});
    if(!response.ok||!response.body||Number(response.headers.get('content-length'))>VIDEO_LIMIT)throw Error('Video source unavailable.');
    const source=join(directory,'source'),writer=Bun.file(source).writer();let size=0;
    try{for await(const chunk of response.body as any){size+=chunk.length;if(size>VIDEO_LIMIT)throw Error('Video source exceeds limit.');writer.write(chunk);}}finally{await writer.end();}
    timings.sourceReadMs=Date.now()-sourceStarted;
    const {mkdir}=await import('node:fs/promises'),output=join(directory,'hls');await mkdir(output);stage='encode';
    const manifest=await encodeVideo(source,output);
    timings.renditions=manifest.timings?.renditions||[];
    const storeStarted=Date.now();stage='asset_store';
    // Publish the manifest only after every asset is durable.
    for(const file of manifest.files){const url=new URL(job.outputUrl);url.searchParams.set('asset',file.name);const saved=await fetcher(url,{method:'PUT',redirect:'error',headers:{'Content-Type':videoType(file.name),'Content-Length':String(file.size)},body:Bun.file(join(output,file.name)),signal:AbortSignal.timeout(30000)});if(!saved.ok)throw Error('Video output unavailable.');}
    timings.storeMs=Date.now()-storeStarted;
    return Response.json({...manifest,timings});
  }catch(error){const failed=error as {height?:number;elapsedMs?:number;reason?:string;exitCode?:number;message?:string};if(Number.isInteger(failed.height))timings.failedHeight=failed.height;if(Number.isInteger(failed.elapsedMs))timings.failedElapsedMs=failed.elapsedMs;const reason=failed.reason||({'Video source unavailable.':'source_unavailable','Video source exceeds limit.':'source_limit','Video output unavailable.':'output_unavailable','Video exceeds supported playback preparation limits.':'unsupported_media','Playback copies exceed the storage limit.':'output_limit'} as Record<string,string>)[failed.message||'']||'failed';console.error(JSON.stringify({event:'video_container_failed',stage,reason,exitCode:failed.exitCode??null,...timings}));return Response.json({error:'Video playback preparation failed.',stage,reason,timings},{status:422});}
  finally{await rm(directory,{recursive:true,force:true});}
}
