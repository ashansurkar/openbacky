import {test,expect} from 'bun:test';
import sharp from 'sharp';
import {photoCaptureTime} from '../media-container/photo-capture-time';

test('photo capture dates read only bounded camera fields and skip invalid dates',async()=>{
  const image=sharp({create:{width:2,height:2,channels:3,background:'white'}});
  const tags={IFD0:{DateTime:'2020:06:01 07:30:00'},IFD2:{DateTimeOriginal:'2025:02:31 09:00:00',DateTimeDigitized:'2024:02:29 15:00:00',SubSecTimeDigitized:'123456789'}};
  const {exif}=await sharp(await image.jpeg().withExif(tags).toBuffer()).metadata();
  expect(photoCaptureTime(exif)).toBe(Date.UTC(2024,1,29,15,0,0,123));
  expect(photoCaptureTime(exif!.subarray(0,12))).toBeNull();
  // Bare big-endian TIFF with one ordinary image DateTime field.
  const tiff=Buffer.alloc(46);
  tiff.write('MM');tiff.writeUInt16BE(42,2);tiff.writeUInt32BE(8,4);tiff.writeUInt16BE(1,8);
  tiff.writeUInt16BE(0x0132,10);tiff.writeUInt16BE(2,12);tiff.writeUInt32BE(20,14);tiff.writeUInt32BE(26,18);
  tiff.write('1998:01:02 03:04:05',26);
  expect(photoCaptureTime(tiff)).toBe(Date.UTC(1998,0,2,3,4,5));
  for(const entries of [512,513]){
    const dateAt=8+2+12*entries+4,directory=Buffer.alloc(dateAt+20);
    tiff.copy(directory,0,0,22);directory.writeUInt16BE(entries,8);directory.writeUInt32BE(dateAt,18);
    tiff.copy(directory,dateAt,26);
    expect(photoCaptureTime(directory)).toBe(entries===512?Date.UTC(1998,0,2,3,4,5):null);
  }

  const oversized=await sharp(await image.jpeg().withExif({IFD2:{DateTimeOriginal:'2025:04:01 12:00:00',SubSecTimeOriginal:'5'.repeat(128)}}).toBuffer()).metadata();
  expect(photoCaptureTime(oversized.exif)).toBe(Date.UTC(2025,3,1,12));
});
import {processJob,validJob,type Job} from '../media-container/processor';

test('hosted processor stores an uncropped portrait and an attention suggestion',async()=>{
  const subject=await sharp({create:{width:180,height:180,channels:3,background:'#d69b75'}}).png().toBuffer();
  const source=await sharp({create:{width:600,height:1000,channels:3,background:'#68746e'}}).composite([{input:subject,left:210,top:90}]).withExif({IFD0:{DateTime:'2026:03:11 07:00:00'},IFD2:{DateTimeOriginal:'2025:03:11 16:40:11',SubSecTimeOriginal:'125'}}).png().toBuffer();
  const job:Job={sourceUrl:'http://source.openbacky.internal/source.bin',mime:'image/png',outputs:[{variant:'library',width:420,height:768,fit:'inside',quality:82,url:'http://preview.openbacky.internal/library.webp'}]};
  expect(validJob(job)).toBe(true);
  const stored:Uint8Array[]=[],events:Record<string,unknown>[]=[];
  const fetcher=(async(url:string,options?:RequestInit)=>{
    if(options?.method==='PUT'){stored.push(new Uint8Array(await (options.body as Blob).arrayBuffer()));return new Response(null,{status:200});}
    return new Response(source,{headers:{'Content-Length':String(source.length)}});
  }) as typeof fetch;
  const result=await processJob(job,fetcher,async(_variant,details)=>{events.push(details);});
  expect(result.status).toBe(200);
  expect(stored).toHaveLength(1);
  const metadata=await sharp(stored[0]).metadata();expect([metadata.width,metadata.height]).toEqual([420,700]);
  expect(events[0].captureTime).toBe(Date.UTC(2025,2,11,16,40,11,125));
  expect(Number(events[0].focalY)).toBeLessThan(.5);
});

test('hosted photo viewer recipe produces a 1440px q82 WebP and keeps legacy requests valid',async()=>{
  const source=await sharp({create:{width:2400,height:1600,channels:3,background:'#c98e65'}}).jpeg().toBuffer();
  const output={variant:'viewer',width:1440,height:1440,fit:'inside',quality:82,url:'http://preview.openbacky.internal/viewer.webp'} as const;
  const job:Job={sourceUrl:'http://source.openbacky.internal/source.bin',mime:'image/jpeg',outputs:[output]};
  expect(validJob(job)).toBe(true);expect(validJob({...job,mime:'video/mp4'})).toBe(false);expect(validJob({...job,mime:'application/pdf'})).toBe(false);
  expect(validJob({...job,outputs:[{...output,width:2048,height:2048,quality:87}]})).toBe(true);
  for(const invalid of [{...output,quality:87},{...output,height:2048},{...output,fit:'cover'}])expect(validJob({...job,outputs:[invalid]} as Job)).toBe(false);
  let saved:Blob|undefined;
  const result=await processJob(job,(async(_url:any,options:any)=>{if(options?.method==='PUT'){saved=options.body;return new Response(null,{status:204});}return new Response(source);}) as typeof fetch);
  expect(result.status).toBe(200);
  const bytes=await saved!.arrayBuffer(),metadata=await new Bun.Image(bytes).metadata();expect([metadata.width,metadata.height]).toEqual([1440,960]);
  const expected=await new Bun.Image(source,{maxPixels:60_000_000,autoOrient:true}).resize(1440,1440,{fit:'inside',withoutEnlargement:true}).webp({quality:82}).bytes();expect(new Uint8Array(bytes)).toEqual(expected);
});
