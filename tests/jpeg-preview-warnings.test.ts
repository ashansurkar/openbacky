import {test,expect} from 'bun:test';
import sharp from 'sharp';
import {mkdtemp,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {processJob,type Job} from '../media-container/processor';
const job:Job={sourceUrl:'http://source.openbacky.internal/payload.signature',mime:'image/jpeg',outputs:[{variant:'library',width:420,height:768,fit:'inside',quality:82,url:'http://preview.openbacky.internal/a.signature'},{variant:'viewer',width:2048,height:2048,fit:'inside',quality:87,url:'http://preview.openbacky.internal/b.signature'}]};
async function jpeg(){const bytes=await sharp({create:{width:800,height:600,channels:3,background:'#567890'}}).jpeg().toBuffer();const marker=bytes.indexOf(Buffer.from([255,218]));expect(marker).toBeGreaterThan(0);bytes[marker+2+bytes.readUInt16BE(marker+2)-2]=0;return bytes;}
test('recoverable sequential JPEG scan warning generates hosted and self-hosted thumbnails',async()=>{
 const bytes=await jpeg();await expect(sharp(bytes,{failOn:'warning'}).webp().toBuffer()).rejects.toThrow('Invalid SOS');
 const stored:Blob[]=[];const result=await processJob(job,(async(_url:any,init:any)=>{if(init?.method==='PUT'){stored.push(init.body);return new Response(null,{status:204});}return new Response(bytes);}) as any);
 expect(result.status).toBe(200);expect(stored).toHaveLength(2);expect((await sharp(await stored[0].arrayBuffer()).metadata()).width).toBe(420);
 const dir=await mkdtemp(join(tmpdir(),'jpeg-warning-'));
 try{await Bun.write(join(dir,'source.jpg'),bytes);const child=Bun.spawn(['bun','server/media-worker.ts',join(dir,'source.jpg'),'image',dir,'library'],{stdout:'ignore',stderr:'pipe'});expect(await child.exited,await new Response(child.stderr).text()).toBe(0);expect((await sharp(join(dir,'library-420.webp')).metadata()).width).toBe(420);}finally{await rm(dir,{recursive:true,force:true});}
});
test('invalid JPEG bytes still fail without generating hosted previews',async()=>{
 let writes=0;const result=await processJob(job,(async(_url:any,init:any)=>{if(init?.method==='PUT')writes++;return new Response(new Uint8Array([255,216,0,1,2]));}) as any);expect(result.status).toBe(422);expect(writes).toBe(0);
});
test('truncated JPEG entropy data is not accepted as a completed hosted preview',async()=>{
 const bytes=await sharp({create:{width:800,height:600,channels:3,background:'#567890'}}).jpeg().toBuffer();let writes=0;
 const result=await processJob(job,(async(_url:any,init:any)=>{if(init?.method==='PUT')writes++;return new Response(bytes.subarray(0,Math.floor(bytes.length/2)));}) as any);
 expect(result.status).toBe(422);expect(writes).toBe(0);
});

test('the library preview still falls back to Bun.Image for a format sharp cannot read', async () => {
  // A 64×48 24-bit BMP: sharp has no BMP decoder, so the library preview must fall back to Bun.Image.
  const width = 64, height = 48, row = Math.ceil(width * 3 / 4) * 4, bmp = Buffer.alloc(54 + row * height);
  bmp.write('BM', 0); bmp.writeUInt32LE(bmp.length, 2); bmp.writeUInt32LE(54, 10); bmp.writeUInt32LE(40, 14); bmp.writeInt32LE(width, 18); bmp.writeInt32LE(height, 22);
  bmp.writeUInt16LE(1, 26); bmp.writeUInt16LE(24, 28); bmp.writeUInt32LE(row * height, 34);
  await expect(sharp(bmp).metadata()).rejects.toThrow();
  const stored: Blob[] = [], progress: any[] = [];
  const result = await processJob({ ...job, mime: 'image/bmp', outputs: [job.outputs[0]] }, (async (_url: any, init: any) => { if (init?.method === 'PUT') { stored.push(init.body); return new Response(null, { status: 204 }); } return new Response(bmp); }) as any, async (_variant, details) => { progress.push(details); });
  expect(result.status).toBe(200);
  expect(stored).toHaveLength(1);
  expect((await sharp(await stored[0].arrayBuffer()).metadata()).width).toBe(64);
  expect(progress[0].timings.libraryFallback).toBe(1);
});
