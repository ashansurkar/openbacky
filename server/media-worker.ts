import sharp from 'sharp';
import {photoCaptureTime} from '../media-container/photo-capture-time.ts';
import {posterFilter,posterFailure,posterErrorMessage,POSTER_PROBE_FIELDS} from '../media-container/poster.ts';
import {FFMPEG_INPUT_LIMITS} from '../media-container/video-contract.ts';
import {IMAGE_PIXEL_LIMIT,viewerRecipe} from '../media-container/preview-contract.ts';
import {suggestFocalPoint} from '../media-container/focal-point.ts';
import { spawn } from 'node:child_process';
import { openSync, readSync, closeSync, writeFileSync, existsSync, statSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import {rawRaster} from '../media-container/raw.ts';

const [source,requestedKind,destination,stage='all']=process.argv.slice(2),raw=requestedKind==='raw',kind=raw?'image':requestedKind;
const viewer=viewerRecipe(kind==='image');
sharp.cache(false);sharp.concurrency(1);
function run(command,args,timeoutMs=45000){return new Promise((resolve,reject)=>{
  const child=spawn(command,args,{stdio:['ignore','ignore','pipe'],env:{PATH:process.env.PATH,HOME:destination,LANG:'C'}});
  let detail='';child.stderr.on('data',data=>{if(detail.length<1000)detail+=data.toString();});
  const timer=setTimeout(()=>child.kill('SIGKILL'),timeoutMs);
  child.once('error',err=>{clearTimeout(timer);reject(err);});child.once('exit',code=>{clearTimeout(timer);code===0?resolve():reject(new Error(/No such filter/i.test(detail)?posterErrorMessage('decoder-capability'):'Media decoder failed.'));});
});}
function probe(source){return new Promise((resolve,reject)=>{const child=spawn('ffprobe',['-v','error',...FFMPEG_INPUT_LIMITS,'-show_entries',POSTER_PROBE_FIELDS,'-of','json',source],{stdio:['ignore','pipe','ignore'],env:{PATH:process.env.PATH,HOME:destination,LANG:'C'}});let output='';child.stdout.on('data',data=>{if(output.length<65536)output+=data});const timer=setTimeout(()=>child.kill('SIGKILL'),15000);child.once('error',reject);child.once('exit',code=>{clearTimeout(timer);if(code!==0)return reject(new Error('Media probe failed.'));try{resolve(JSON.parse(output));}catch{reject(new Error('Media probe failed.'));}});});}
function captured(value){const match=String(value||'').match(/(\d{4})[:-](\d{2})[:-](\d{2})[ T](\d{2}):(\d{2}):(\d{2})/);if(!match)return null;const stamp=Date.parse(`${match[1]}-${match[2]}-${match[3]}T${match[4]}:${match[5]}:${match[6]}Z`);return Number.isFinite(stamp)?stamp:null;}
try {
  if(!['library','viewer','all'].includes(stage))throw new Error('Invalid preview stage.');
  let image=source,rawDetails=null,details={captureTime:null,width:null,height:null,durationMs:null,orientation:null,codec:null,container:null};
  if(raw){const result=await rawRaster(source,destination);image=result.file;rawDetails=result.details;}
  else if(kind==='video'){
    const info=await probe(source),stream=info.streams?.find(item=>item.codec_type==='video')||{},creation=stream.tags?.creation_time||info.format?.tags?.creation_time;details={captureTime:captured(creation),width:stream.width||null,height:stream.height||null,durationMs:Number.isFinite(Number(info.format?.duration))?Math.round(Number(info.format.duration)*1000):null,orientation:Number(stream.tags?.rotate)||null,codec:stream.codec_name||null,container:info.format?.format_name?.split(',')[0]||null};
    image=join(destination,'poster.png');
    const seek=details.durationMs?Math.max(0,details.durationMs/10000):0;
    const seeks=seek>0?[seek,0]:[0];
    for(const [index,seconds] of seeks.entries()){
      try{
        await run('ffmpeg',['-hide_banner','-loglevel','error','-nostdin','-filter_threads','1','-threads','1',...FFMPEG_INPUT_LIMITS,'-ss',seconds.toFixed(3),'-i',source,'-map','0:v:0','-frames:v','1','-an','-vf',posterFilter(stream),'-pix_fmt','rgb24','-threads','1','-y',image],30000);
        const size=existsSync(image)?statSync(image).size:0,header=Buffer.alloc(33);if(size){const fd=openSync(image,'r');try{readSync(fd,header,0,33,0);}finally{closeSync(fd);}}
        const reason=posterFailure(header,size);if(reason)throw new Error(posterErrorMessage(reason));
        break;
      }catch(error){
        if(index===seeks.length-1||['raster-capacity','raster-invalid','decoder-capability'].some(reason=>error.message===posterErrorMessage(reason)))throw error;
        rmSync(image,{force:true});
      }
    }
  }else if(kind==='pdf'){
    const fd=openSync(source,'r'),handle=Buffer.alloc(5);try{readSync(fd,handle,0,5,0);}finally{closeSync(fd);}
    if(handle.toString()!=='%PDF-')throw new Error('Invalid PDF.');
    await run('pdftoppm',['-f','1','-l','1','-singlefile','-scale-to','2048','-png',source,join(destination,'page')]);
    image=join(destination,'page.png');
  }
  const metadata=await sharp(image,{limitInputPixels:IMAGE_PIXEL_LIMIT,failOn:'error'}).metadata();
  if(!['jpeg','png','webp','avif','heif','gif','tiff'].includes(metadata.format))throw new Error('Unsupported raster format.');
  if(rawDetails)details={...rawDetails,durationMs:null,codec:'raw',container:'raw'};
  else if(kind==='image'){const swap=[5,6,7,8].includes(metadata.orientation||0);details={captureTime:photoCaptureTime(metadata.exif),width:swap?metadata.height||null:metadata.width||null,height:swap?metadata.width||null:metadata.height||null,durationMs:null,orientation:metadata.orientation||null,codec:metadata.format||null,container:metadata.format||null};}
  else if(kind==='pdf'){details.width=metadata.width||null;details.height=metadata.height||null;details.container='pdf';}
  if(stage==='library'||stage==='all'){
    const library=join(destination,'library-420.webp');
    await sharp(image,{limitInputPixels:IMAGE_PIXEL_LIMIT,failOn:'error',page:0,pages:1}).rotate().resize({width:420,height:768,fit:'inside',withoutEnlargement:true}).webp({quality:82,effort:4,smartSubsample:true}).timeout({seconds:30}).toFile(library);
    if(kind==='image'){
      const {data,info}=await sharp(library).resize({width:64,height:64,fit:'inside'}).removeAlpha().raw().toBuffer({resolveWithObject:true});
      const focus=suggestFocalPoint(data,info.width,info.height,info.channels);details.focalX=focus.x;details.focalY=focus.y;
    }
  }
  if((stage==='viewer'||stage==='all')&&(kind!=='image'||!details.width||!details.height||details.width>420||details.height>315))await sharp(image,{limitInputPixels:IMAGE_PIXEL_LIMIT,failOn:'error',page:0,pages:1}).rotate().resize({width:viewer.width,height:viewer.height,fit:viewer.fit,withoutEnlargement:true}).webp({quality:viewer.quality,effort:6,smartSubsample:true}).timeout({seconds:45}).toFile(join(destination,viewer.filename));
  writeFileSync(join(destination,'metadata.json'),JSON.stringify(details),{mode:0o600});
}catch(err){process.stderr.write(err.code==='ENOENT'||err.reason==='decoder-start'?'Required media decoder is not installed.':['raster-missing','raster-capacity','raster-invalid','decoder-capability'].map(posterErrorMessage).includes(err.message)?err.message:'Preview could not be generated.');process.exitCode=1;}
