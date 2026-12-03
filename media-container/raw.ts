import { open, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import sharp from 'sharp';
import {IMAGE_PIXEL_LIMIT,LEGACY_VIEWER} from './preview-contract';

/** Camera RAW previews follow Immich: take the JPEG the camera embedded and decode the sensor data only when that JPEG is too small. */
export const RAW_PREVIEW_MIN_LONG_SIDE=1440;
export const RAW_DECODE_PIXEL_LIMIT=100_000_000;
const EMBEDDED_TAGS=['JpgFromRaw','JpgFromRaw2','PreviewImage'] as const;
const EMBEDDED_LIMIT=64*1024*1024;
export type RawFailureReason='decoder-start'|'decoder-timeout'|'raster-missing'|'raster-capacity'|'raster-invalid';
export class RawFailure extends Error{constructor(readonly reason:RawFailureReason){super(reason);}}
export type RawDetails={captureTime:number|null;width:number|null;height:number|null;orientation:number|null};
export type RawRaster={file:string;details:RawDetails;embedded:boolean};

async function run(command:string,args:string[],environment:string,timeoutMs:number,output?:{file:string;limit:number}){
  const limit=output?.limit??EMBEDDED_LIMIT;
  const file=output?await open(output.file,'wx',0o600):null;
  try{
    let child;
    try{child=Bun.spawn([command,...args],{stdin:'ignore',stdout:'pipe',stderr:'ignore',env:{PATH:process.env.PATH,HOME:environment,LANG:'C'}});}
    catch{throw new RawFailure('decoder-start');}
    let size=0,timedOut=false;
    const chunks:Buffer[]=[],timer=setTimeout(()=>{timedOut=true;child.kill('SIGKILL');},timeoutMs);
    try{
      for await(const chunk of child.stdout){
        size+=chunk.byteLength;
        if(size>limit)throw new RawFailure('raster-capacity');
        if(file)await file.writeFile(chunk);else chunks.push(Buffer.from(chunk));
      }
      const code=await child.exited;
      if(timedOut)throw new RawFailure('decoder-timeout');
      if(code!==0)throw new RawFailure('raster-invalid');
      if(file&&!size)throw new RawFailure('raster-missing');
      return Buffer.concat(chunks);
    }finally{clearTimeout(timer);if(child.exitCode===null)child.kill('SIGKILL');await child.exited;}
  }finally{await file?.close();}
}
const stamp=(value:unknown)=>{const match=String(value||'').match(/(\d{4})[:-](\d{2})[:-](\d{2})[ T](\d{2}):(\d{2}):(\d{2})/);if(!match)return null;const time=Date.parse(`${match[1]}-${match[2]}-${match[3]}T${match[4]}:${match[5]}:${match[6]}Z`);return Number.isFinite(time)?time:null;};
const dimension=(value:unknown)=>{const number=Number(value);return Number.isSafeInteger(number)&&number>0?number:null;};
const swapped=(orientation:number|null)=>!!orientation&&orientation>=5&&orientation<=8;

async function tags(source:string,environment:string){
  try{
    const [row]=JSON.parse((await run('exiftool',['-json','-n','-m','-DateTimeOriginal','-CreateDate','-ImageWidth','-ImageHeight','-ExifImageWidth','-ExifImageHeight','-Orientation',source],environment,20_000)).toString('utf8'));
    return row||{};
  }catch{return {};}
}
/** LibRaw reports its unpacker's full sensor frame before allocating the decoded image. */
async function verifySensorFrame(source:string,directory:string){
  const report=await run('raw-identify',['-u','-f',source],directory,20_000);
  const text=report.toString('utf8');
  const frame=text.startsWith(source+'\t')&&/^[^\t\n]+\tF=\d+x\d+x\d+x\d+ RS=(\d+)x(\d+)\t/.exec(text.slice(source.length+1));
  if(!frame||!dimension(frame[1])||!dimension(frame[2]))throw new RawFailure('raster-invalid');
  const width=Number(frame[1]),height=Number(frame[2]);
  if(width*height>RAW_DECODE_PIXEL_LIMIT)throw new RawFailure('raster-capacity');
  return {width,height};
}

/** Largest embedded JPEG the camera stored, preferring the first one that is already big enough. */
async function embedded(source:string,environment:string){
  let best:{bytes:Buffer;long:number}|null=null;
  for(const tag of EMBEDDED_TAGS){
    let bytes:Buffer;
    try{bytes=await run('exiftool',['-b','-m','-'+tag,source],environment,30_000);}catch(error){if(error instanceof RawFailure&&error.reason==='decoder-start')break;continue;}
    if(bytes.length<4||bytes[0]!==0xff||bytes[1]!==0xd8||bytes[2]!==0xff)continue;
    try{
      const metadata=await sharp(bytes,{limitInputPixels:RAW_DECODE_PIXEL_LIMIT,failOn:'error'}).metadata(),long=Math.max(metadata.width||0,metadata.height||0);
      if(long>(best?.long||0))best={bytes,long};
      if(long>=RAW_PREVIEW_MIN_LONG_SIDE)break;
    }catch{}
  }
  return best;
}
/**
 * Returns a raster sharp can read plus the capture metadata read from the RAW itself.
 * Falls back to LibRaw (half-size, camera white balance) when no embedded JPEG reaches RAW_PREVIEW_MIN_LONG_SIDE,
 * and keeps a smaller embedded JPEG when LibRaw is unavailable or fails.
 */
export async function rawRaster(source:string,directory:string):Promise<RawRaster>{
  const row=await tags(source,directory),rawOrientation=dimension(row.Orientation),rawWidth=dimension(row.ExifImageWidth)||dimension(row.ImageWidth),rawHeight=dimension(row.ExifImageHeight)||dimension(row.ImageHeight);
  if(rawWidth&&rawHeight&&rawWidth*rawHeight>RAW_DECODE_PIXEL_LIMIT)throw new RawFailure('raster-capacity');
  const preview=await embedded(source,directory);
  let file=join(directory,'raw-preview.jpg'),usedEmbedded=true;
  let embeddedWidth:number|null=null,embeddedHeight:number|null=null;
  if(!preview||preview.long<RAW_PREVIEW_MIN_LONG_SIDE){
    const decoded=join(directory,'raw-decoded.tiff');
    try{
      const sensor=await verifySensorFrame(source,directory);
      // Bound scratch writes while draining the decoder. Allow room for the TIFF header,
      // color profile and up to four bytes per sensor pixel, with an absolute 128 MiB cap.
      const limit=Math.min(128*1024*1024,1024*1024+sensor.width*sensor.height*4);
      await run('dcraw_emu',['-w','-h','-T','-Z','-',source],directory,90_000,{file:decoded,limit});
      // LibRaw's TIFF is large and uncompressed; hand the pipeline the same JPEG shape the embedded path produces.
      file=join(directory,'raw-decoded.jpg');await sharp(decoded,{limitInputPixels:RAW_DECODE_PIXEL_LIMIT,failOn:'error'}).jpeg({quality:95}).toFile(file);usedEmbedded=false;
    }catch(error){
      if(!preview||error instanceof RawFailure&&error.reason==='raster-capacity')throw error;
    }
  }
  let orientation=rawOrientation;
  if(usedEmbedded){
    let bytes=preview!.bytes;
    const jpeg=sharp(bytes,{limitInputPixels:RAW_DECODE_PIXEL_LIMIT,failOn:'error'}),metadata=await jpeg.metadata();
    orientation=metadata.orientation||rawOrientation;
    embeddedWidth=swapped(orientation)?metadata.height:metadata.width;
    embeddedHeight=swapped(orientation)?metadata.width:metadata.height;
    const resize=metadata.width*metadata.height>IMAGE_PIXEL_LIMIT;
    if(resize)jpeg.resize({width:LEGACY_VIEWER.width,height:LEGACY_VIEWER.height,fit:'inside',withoutEnlargement:true});
    if(resize||(!metadata.orientation&&orientation&&orientation>1)){
      if(orientation&&orientation>=1&&orientation<=8)jpeg.withMetadata({orientation});
      bytes=await jpeg.jpeg({quality:95}).toBuffer();
    }
    await writeFile(file,bytes,{mode:0o600});
  }else orientation=null;
  const output=await sharp(file,{limitInputPixels:RAW_DECODE_PIXEL_LIMIT,failOn:'error'}).metadata();
  const previewWidth=swapped(output.orientation||null)?output.height:output.width,previewHeight=swapped(output.orientation||null)?output.width:output.height;
  let width=embeddedWidth||previewWidth||null,height=embeddedHeight||previewHeight||null;
  if(rawWidth&&rawHeight&&previewWidth&&previewHeight){
    const [w,h]=swapped(rawOrientation)?[rawHeight,rawWidth]:[rawWidth,rawHeight];
    // The RAW's own size is the real photo size, but only when it describes the same frame as the raster we are about to resize.
    if(Math.abs(w/h-previewWidth/previewHeight)<=0.03*(previewWidth/previewHeight)){width=w;height=h;}
  }
  return{file,embedded:usedEmbedded,details:{captureTime:stamp(row.DateTimeOriginal)??stamp(row.CreateDate),width,height,orientation:orientation||output.orientation||null}};
}
