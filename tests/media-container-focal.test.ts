import {test,expect} from 'bun:test';
import sharp from 'sharp';
import {processJob,validJob,type Job} from '../media-container/processor';

test('hosted processor stores an uncropped portrait and an attention suggestion',async()=>{
  const subject=await sharp({create:{width:180,height:180,channels:3,background:'#d69b75'}}).png().toBuffer();
  const source=await sharp({create:{width:600,height:1000,channels:3,background:'#68746e'}}).composite([{input:subject,left:210,top:90}]).png().toBuffer();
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
