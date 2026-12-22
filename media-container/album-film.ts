import sharp, {type Sharp} from 'sharp';
import {mkdtemp,rm,stat,writeFile,readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {fileURLToPath} from 'node:url';
import {defaultFilmStyle,filmStyle,type FilmStyle} from './album-film-contract';
import {boundedSource} from './processor';

const fps=24,ground='#182023';
const happyLoop=fileURLToPath(new URL('./happy-loop.ogg',import.meta.url));
type Size={width:number;height:number};

// Mostly portrait photos make a vertical film that fills a phone held upright.
// Squares do not vote; a tie stays landscape.
export function filmCanvas(photos:Size[]):Size{
  let portrait=0,landscape=0;
  for(const {width,height} of photos){if(height>width*1.05)portrait++;else if(width>height*1.05)landscape++;}
  return portrait>landscape?{width:720,height:1280}:{width:1280,height:720};
}

// The whole photo sits over a soft, dimmed copy of itself instead of flat bars. The upright copy is
// uncompressed (libvips' own format), so reading it for both layers costs no decode and the frame's
// JPEG is the only lossy step before the video encode.
async function compose(photo:string,canvas:Size,output:string){
  const pixels=(image:Sharp)=>image.raw().toBuffer({resolveWithObject:true});
  const [back,front]=await Promise.all([
    pixels(sharp(photo).resize(Math.ceil(canvas.width/16),Math.ceil(canvas.height/16),{fit:'cover'}).blur(2.5).modulate({brightness:0.6,saturation:1.15})),
    pixels(sharp(photo).resize(canvas.width,canvas.height,{fit:'inside'})),
  ]);
  await sharp(back.data,{raw:back.info}).resize(canvas.width,canvas.height,{fit:'fill',kernel:'cubic'})
    .composite([{input:front.data,raw:front.info,gravity:'centre'}]).jpeg({quality:88}).toFile(output);
}

function timeline(count:number,seconds:number,transition:FilmStyle['transition']){
  // Each still holds until just before the boundary. FFmpeg blends between the
  // two surrounding keyframes, or via a black keyframe exactly on the boundary.
  const keys=[{at:0,file:'0.jpg'}],step=seconds*fps,halfFade=2*seconds+1;
  for(let i=1;i<count;i++){
    const at=i*step;
    if(transition!=='cut'){
      keys.push({at:at-halfFade,file:(i-1)+'.jpg'});
      if(transition==='dip')keys.push({at,file:'black.jpg'});
    }
    keys.push({at:transition==='cut'?at:at+halfFade,file:i+'.jpg'});
  }
  keys.push({at:count*step,file:(count-1)+'.jpg'});
  const lines=['ffconcat version 1.0'];
  for(const [i,key] of keys.entries()){
    lines.push('file '+key.file);
    if(i+1<keys.length)lines.push('duration '+((keys[i+1].at-key.at)/fps).toFixed(6));
  }
  return lines.join('\n')+'\n';
}

export async function renderAlbumFilm(frames:{size:number}[],seconds:number,read:(index:number)=>Promise<Response>,style:FilmStyle=defaultFilmStyle){
  if(!filmStyle(style)||!Array.isArray(frames)||frames.length<1||frames.length>15||![1,2,3].includes(seconds)||
    !frames.every(frame=>Number.isSafeInteger(frame.size)&&frame.size>0&&frame.size<=64*1024*1024))throw Error('Invalid album film.');
  const dir=await mkdtemp(join(tmpdir(),'openbacky-film-')),source=join(dir,'source'),output=join(dir,'film.mp4');
  try{
    const deadline=AbortSignal.timeout(150000),upright:Size[]=[];
    for(const [i,frame] of frames.entries()){
      deadline.throwIfAborted();
      const response=await read(i);
      if(!response.ok||!response.body)throw Error('Source unavailable.');
      const stream=response.body.pipeThrough(new TransformStream(),{signal:deadline});
      if(await boundedSource(new Response(stream,{headers:response.headers}),source,frame.size)!==frame.size)throw Error('Source changed.');
      const image=sharp(source,{limitInputPixels:48_000_000,failOn:'error'});
      if(!['jpeg','png','webp'].includes((await image.metadata()).format??''))throw Error('Unsupported image.');
      // Keep a bounded, lossless upright copy (at most about 5 MB). The frame shape depends on every photo.
      const {width,height}=await image.autoOrient().resize(1280,1280,{fit:'inside',withoutEnlargement:true}).flatten({background:ground})
        .toFile(join(dir,'upright-'+i+'.v'));
      upright.push({width,height});
      await rm(source);
    }
    const canvas=filmCanvas(upright);
    for(const i of frames.keys()){
      deadline.throwIfAborted();
      await compose(join(dir,'upright-'+i+'.v'),canvas,join(dir,i+'.jpg'));
      await rm(join(dir,'upright-'+i+'.v'));
    }
    if(style.transition==='dip'&&frames.length>1)await sharp({create:{...canvas,channels:3,background:'#000'}}).jpeg().toFile(join(dir,'black.jpg'));
    await writeFile(join(dir,'frames.txt'),timeline(frames.length,seconds,style.transition));
    const duration=frames.length*seconds,fade=Math.min(0.65,duration/3),music=style.soundtrack==='happy';
    const motion=style.transition==='cut'||frames.length===1?'fps=24':'framerate=fps=24:interp_start=0:interp_end=255:flags=0';
    const child=Bun.spawn(['ffmpeg','-nostdin','-v','error','-filter_threads','2','-threads','1','-protocol_whitelist','file','-f','concat','-safe','1','-i','frames.txt',
      ...(music?['-stream_loop','-1','-i',happyLoop]:[]),'-t',String(duration),'-map','0:v:0',
      ...(music?['-map','1:a:0','-af',`afade=t=in:d=0.08,afade=t=out:st=${duration-fade}:d=${fade}`,'-c:a','aac','-b:a','128k','-ar','48000',
        '-metadata','comment=Music: Happy Loop by wipics (CC0 1.0), https://opengameart.org/content/happy-loop']:['-an']),
      '-vf','scale=in_range=full:out_range=limited:out_color_matrix=bt709,format=yuv420p,settb=1/24,'+motion,
      '-color_range','tv','-colorspace','bt709','-color_primaries','bt709','-color_trc','bt709','-c:v','libx264','-threads','2','-preset','veryfast',
      '-crf','23','-maxrate','1600k','-bufsize','3200k','-movflags','+faststart',output],{cwd:dir,stdout:'ignore',stderr:'ignore'});
    const timer=setTimeout(()=>child.kill('SIGKILL'),90000);
    try{if(await child.exited!==0)throw Error('Video encoding failed.');}finally{clearTimeout(timer);}
    const size=(await stat(output)).size;if(size<=0||size>12*1024*1024)throw Error('Video too large.');
    return await readFile(output);
  }finally{await rm(dir,{recursive:true,force:true});}
}
