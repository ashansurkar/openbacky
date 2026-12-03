import {Database} from 'bun:sqlite';
import {test,expect,afterEach} from 'bun:test';
import {mkdtemp,rm,writeFile,readFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import sharp from 'sharp';
import {isRawName,isRawMime,mimeForName,resolveMediaMime,imageNameSQL,videoNameSQL} from '../media-container/media-types';
import {rawRaster,RawFailure} from '../media-container/raw';
import {processJob,type Job} from '../media-container/processor';
import {mediaKind,videoMime} from '../server/media';

const originalPath=process.env.PATH,cleanup:string[]=[];
afterEach(async()=>{process.env.PATH=originalPath;for(const directory of cleanup.splice(0))await rm(directory,{recursive:true,force:true});});
const scratch=async()=>{const directory=await mkdtemp(join(tmpdir(),'openbacky-raw-'));cleanup.push(directory);return directory;};
const picture=(width:number,height:number)=>sharp({create:{width,height,channels:3,background:{r:200,g:60,b:30}}});

/** Stands in for exiftool: prints the JSON for `-json` and the JPEG for each requested embedded tag, or fails when none was supplied. */
async function fakeTools(directory:string,options:{json:object;tags:Record<string,Uint8Array>;dcraw?:Uint8Array;sensor?:string}){
  const bin=join(directory,'bin');await Bun.write(join(bin,'.keep'),'');
  await writeFile(join(directory,'tags.json'),JSON.stringify([options.json]));
  for(const [tag,bytes] of Object.entries(options.tags))await writeFile(join(directory,tag),bytes);
  await writeFile(join(bin,'exiftool'),`#!/bin/sh\nfor arg in "$@"; do case "$arg" in -json) cat "${directory}/tags.json"; exit 0;; -JpgFromRaw|-JpgFromRaw2|-PreviewImage) f="${directory}/\${arg#-}"; [ -f "$f" ] && cat "$f" && exit 0; exit 1;; esac; done\nexit 1\n`,{mode:0o755});
  if(options.sensor!==undefined){
    await writeFile(join(bin,'raw-identify'),`#!/bin/sh\nprintf '%s\\t%s\\t%s\\t%s\\n' "$3" unpack 'F=0x0x0x0 RS=${options.sensor}' camera\n`,{mode:0o755});
  }
  if(options.dcraw){
    await writeFile(join(directory,'decoded.tiff'),options.dcraw);
    await writeFile(join(bin,'dcraw_emu'),`#!/bin/sh\n[ "$5" = "-" ] || exit 1\ntouch "${directory}/decoder-started"\ncat "${directory}/decoded.tiff"\n`,{mode:0o755});
  }
  process.env.PATH=bin+':/bin:/usr/bin';
}

test('RAW extensions resolve to MIME types and browser-blank uploads are repaired',()=>{
  expect(isRawName('DSC0001.ARW')).toBe(true);expect(isRawName('photo.jpg')).toBe(false);
  expect(['3fr','cr2','cr3','dng','nef','orf','raf','rw2','x3f','srw'].every(extension=>isRawName('a.'+extension))).toBe(true);
  expect(resolveMediaMime('DSC0001.ARW','')).toBe('image/x-sony-arw');
  expect(resolveMediaMime('DSC0001.ARW','application/octet-stream')).toBe('image/x-sony-arw');
  expect(resolveMediaMime('DSC0001.ARW','image/tiff')).toBe('image/x-sony-arw');
  expect(resolveMediaMime('clip.M2TS','')).toBe('video/mp2t');
  expect(resolveMediaMime('clip.3gp','application/octet-stream')).toBe('video/3gpp');
  expect(resolveMediaMime('a.jpg','image/jpeg')).toBe('image/jpeg');
  expect(resolveMediaMime('notes.pdf','application/pdf')).toBe('application/pdf');
  expect(resolveMediaMime('server.ts','')).toBe('application/octet-stream');
  expect(resolveMediaMime('mystery.bin',undefined)).toBe('application/octet-stream');
  expect(isRawMime('image/x-sony-arw')).toBe(true);expect(isRawMime('image/jpeg')).toBe(false);expect(mimeForName('x.hif')).toBe('image/heif');
  expect(imageNameSQL).toContain("lower(name) GLOB '*.arw'");expect(videoNameSQL).toContain("lower(name) GLOB '*.m2ts'");expect(videoNameSQL).not.toContain("'*.ts'");
});

test('self-hosted classification treats RAW as an image and extra containers as video',()=>{
  expect(mediaKind({kind:'file',name:'DSC0001.ARW',mime:''})).toBe('image');
  expect(mediaKind({kind:'file',name:'IMG.cr3',mime:'application/octet-stream'})).toBe('image');
  expect(mediaKind({kind:'file',name:'blank',mime:'image/x-sony-arw'})).toBe('image');
  expect(mediaKind({kind:'file',name:'clip.m2ts',mime:''})).toBe('video');
  expect(videoMime({kind:'file',name:'clip.wmv',mime:''})).toBe('video/x-ms-wmv');
  expect(mediaKind({kind:'file',name:'server.ts',mime:''})).toBe(null);
});

test('a large embedded JPEG is used as-is, with the RAW orientation, size and capture time',async()=>{
  const directory=await scratch(),work=await scratch(),preview=await picture(1920,1280).jpeg().toBuffer();
  await fakeTools(directory,{json:{ExifImageWidth:6000,ExifImageHeight:4000,Orientation:6,DateTimeOriginal:'2024:05:06 07:08:09'},tags:{JpgFromRaw:new Uint8Array(),PreviewImage:preview}});
  const result=await rawRaster(join(directory,'source.bin'),work);
  expect(result.embedded).toBe(true);
  expect(result.details).toEqual({captureTime:Date.UTC(2024,4,6,7,8,9),width:4000,height:6000,orientation:6});
  expect((await sharp(result.file).metadata()).orientation).toBe(6);
});

test('a too-small embedded JPEG falls back to the LibRaw decode',async()=>{
  const directory=await scratch(),work=await scratch(),tiff=await picture(3000,2000).tiff().toBuffer();
  await fakeTools(directory,{json:{ImageWidth:6000,ImageHeight:4000,Orientation:1},tags:{PreviewImage:await picture(640,427).jpeg().toBuffer()},sensor:'6000x4000',dcraw:tiff});
  const result=await rawRaster(join(directory,'source.bin'),work);
  expect(await Bun.file(join(directory,'decoder-started')).exists()).toBe(true);
  expect(result.embedded).toBe(false);expect((await sharp(result.file).metadata()).format).toBe('jpeg');
  expect(result.details).toMatchObject({width:6000,height:4000});
});

test('a small embedded JPEG is kept when LibRaw is unavailable, and a missing exiftool is reported',async()=>{
  const directory=await scratch(),work=await scratch();
  await fakeTools(directory,{json:{},tags:{PreviewImage:await picture(800,533).jpeg().toBuffer()}});
  const result=await rawRaster(join(directory,'source.bin'),work);expect(result.embedded).toBe(true);expect(result.details).toMatchObject({width:800,height:533});
  process.env.PATH=join(directory,'empty');
  await expect(rawRaster(join(directory,'source.bin'),work)).rejects.toMatchObject({reason:'decoder-start'});
  await expect(rawRaster(join(directory,'source.bin'),work)).rejects.toBeInstanceOf(RawFailure);
});

test('a RAW with no usable preview and no decoder fails instead of producing an empty preview',async()=>{
  const directory=await scratch(),work=await scratch();
  await fakeTools(directory,{json:{},tags:{}});
  await expect(rawRaster(join(directory,'source.bin'),work)).rejects.toBeInstanceOf(RawFailure);
});

test('both renderers preview a 60–100 MP embedded JPEG and report the RAW size',async()=>{
  const directory=await scratch();
  await fakeTools(directory,{json:{ExifImageWidth:9504,ExifImageHeight:6336,Orientation:1,DateTimeOriginal:'2023:01:02 03:04:05'},tags:{PreviewImage:await picture(9504,6336).jpeg().toBuffer()}});
  const job:Job={sourceUrl:'http://source.openbacky.internal/payload.signature',mime:'image/x-sony-arw',outputs:[{variant:'library',width:420,height:768,fit:'inside',quality:82,url:'http://preview.openbacky.internal/library.signature'},{variant:'viewer',width:1440,height:1440,fit:'inside',quality:82,url:'http://preview.openbacky.internal/viewer.signature'}] as any};
  const stored:Record<string,Uint8Array>={};
  const response=await processJob(job,(async(url:any,init:any)=>{if(init?.method==='PUT'){stored[String(url)]=new Uint8Array(await init.body.arrayBuffer());return new Response(null,{status:204});}return new Response('not a real raw file');}) as any);
  const details=await response.json() as any;
  expect(response.status,JSON.stringify(details)).toBe(200);
  expect(details).toMatchObject({width:9504,height:6336,codec:'raw',captureTime:Date.UTC(2023,0,2,3,4,5)});
  const library=await sharp(stored['http://preview.openbacky.internal/library.signature']).metadata(),viewer=await sharp(stored['http://preview.openbacky.internal/viewer.signature']).metadata();
  expect(library.format).toBe('webp');expect(library.width).toBe(420);expect(viewer.width).toBe(1440);
  const work=await scratch();
  const worker=Bun.spawn([process.execPath,'server/media-worker.ts',join(directory,'source.bin'),'raw',work,'all'],{env:{...process.env},stderr:'pipe'});
  expect(await worker.exited,await new Response(worker.stderr).text()).toBe(0);
  expect((await sharp(join(work,'viewer-1440-q82.webp')).metadata()).width).toBe(1440);
  expect(JSON.parse(await readFile(join(work,'metadata.json'),'utf8'))).toMatchObject({width:9504,height:6336});
},15000);

test('a RAW job without exiftool fails with a decode-class error rather than crashing the container',async()=>{
  const directory=await scratch();process.env.PATH=join(directory,'empty');
  const job:Job={sourceUrl:'http://source.openbacky.internal/payload.signature',mime:'image/x-sony-arw',outputs:[{variant:'library',width:420,height:768,fit:'inside',quality:82,url:'http://preview.openbacky.internal/library.signature'}] as any};
  const response=await processJob(job,(async()=>new Response('not a real raw file')) as any);
  expect(response.status).toBe(422);expect(await response.json()).toMatchObject({stage:'decode',reason:'decoder-start'});
});

test('explicit types on RAW filenames survive storage, preview routing and Library filtering',()=>{
  const db=new Database(':memory:');
  try{
    const media=db.query(`SELECT ${imageNameSQL} AS image FROM (SELECT ? AS name,? AS mime)`);
    const capture='application/vnd.tcpdump.pcap';
    expect(resolveMediaMime('network.cap',capture)).toBe(capture);
    expect(mediaKind({name:'network.cap',mime:capture,kind:'file'})).toBeNull();
    expect(media.get('network.cap',capture)).toEqual({image:0});
    expect(media.get('photo.cap','application/octet-stream')).toEqual({image:1});
    expect(mediaKind({name:'photo.cap',mime:'image/tiff',kind:'file'})).toBe('image');
  }finally{db.close();}
});

test('MIME type normalization preserves case-sensitive parameter values',()=>{
  expect(resolveMediaMime('archive.mht','Multipart/Related; boundary="ArchivePartA"')).toBe('multipart/related; boundary="ArchivePartA"');
  expect(isRawMime('Image/X-Sony-ARW; profile=CameraA')).toBe(true);
});

test('sensor decode requires full LibRaw frame dimensions within the pixel budget',async()=>{
  const raster=await picture(32,32).tiff().toBuffer();
  for(const sensor of ['unknown','12000x10000']){
    const directory=await scratch(),work=await scratch();
    await fakeTools(directory,{json:{ExifImageWidth:32,ExifImageHeight:32},tags:{},sensor,dcraw:raster});
    await expect(rawRaster(join(directory,'source.bin'),work)).rejects.toBeInstanceOf(RawFailure);
    expect(await Bun.file(join(directory,'decoder-started')).exists()).toBe(false);
  }
});

test('the decoder cannot write past the verified sensor output budget',async()=>{
  const directory=await scratch(),work=await scratch(),budget=1024*1024+32*32*4;
  await fakeTools(directory,{json:{},tags:{},sensor:'32x32',dcraw:new Uint8Array(budget+1)});
  await expect(rawRaster(join(directory,'source.bin'),work)).rejects.toMatchObject({reason:'raster-capacity'});
  expect(Bun.file(join(work,'raw-decoded.tiff')).size).toBeLessThanOrEqual(budget);
});
