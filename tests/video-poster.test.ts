import {test,expect} from 'bun:test';
import {mkdtemp,rm,mkdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {randomFillSync} from 'node:crypto';
import sharp from 'sharp';
import {processJob,raster,type Job} from '../media-container/processor';
import {POSTER_BYTES,POSTER_SIDE,posterFailure,posterFilter,posterErrorMessage} from '../media-container/poster';

async function command(args:string[]){const child=Bun.spawn(args,{stdout:'ignore',stderr:'pipe'}),detail=await new Response(child.stderr).text();expect(await child.exited,detail).toBe(0);}
const job:Job={sourceUrl:'http://source.openbacky.internal/payload.signature',mime:'video/x-matroska',outputs:[{variant:'library',width:420,height:768,fit:'inside',quality:82,url:'http://preview.openbacky.internal/library.signature'},{variant:'viewer',width:2048,height:2048,fit:'inside',quality:87,url:'http://preview.openbacky.internal/viewer.signature'}]};
async function previews(source:string,directory:string){
  const bytes=new Uint8Array(await Bun.file(source).arrayBuffer()),hash=Bun.hash(bytes),hosted:Uint8Array[]=[];
  const result=await processJob(job,(async(_url:any,init:any)=>{if(init?.method==='PUT'){hosted.push(new Uint8Array(await init.body.arrayBuffer()));return new Response(null,{status:204});}return new Response(bytes);}) as any);
  const details=await result.json();expect(result.status,JSON.stringify(details)).toBe(200);expect(hosted).toHaveLength(2);
  const local=join(directory,'local');await mkdir(local);
  await command([process.execPath,resolve('server/media-worker.ts'),source,'video',local]);
  const self=[new Uint8Array(await Bun.file(join(local,'library-420.webp')).arrayBuffer()),new Uint8Array(await Bun.file(join(local,'viewer-2048.webp')).arrayBuffer())];
  expect(Bun.hash(await Bun.file(source).arrayBuffer())).toBe(hash);
  return {hosted,self,details,local};
}
test('10-bit SDR, PQ and HLG videos publish consistent library and viewer posters in both runtimes',async()=>{
  const directory=await mkdtemp(join(tmpdir(),'openbacky-poster-colors-'));
  try{
    for(const transfer of ['bt709','smpte2084','arib-std-b67']){
      const work=join(directory,transfer);await mkdir(work);const source=join(work,'ramp.mp4');
      await command(['ffmpeg','-hide_banner','-loglevel','error','-filter_threads','1','-f','lavfi','-i',"nullsrc=s=320x180:d=0.04,format=yuv420p10le,geq=lum='64+876*X/W':cb=512:cr=512",'-frames:v','1','-c:v','libx265','-x265-params',`lossless=1:pools=1:frame-threads=1:log-level=error:transfer=${transfer}:colorprim=${transfer==='bt709'?'bt709':'bt2020'}:colormatrix=${transfer==='bt709'?'bt709':'bt2020nc'}`,'-threads','1','-pix_fmt','yuv420p10le','-color_trc',transfer,'-color_primaries',transfer==='bt709'?'bt709':'bt2020','-colorspace',transfer==='bt709'?'bt709':'bt2020nc','-y',source]);
      const {hosted,self,details,local}=await previews(source,work);
      expect([details.width,details.height]).toEqual([320,180]);
      expect((await sharp(await Bun.file(join(local,'poster.png')).arrayBuffer()).metadata()).depth).toBe('uchar');
      for(const bytes of [...hosted,...self]){const meta=await sharp(bytes).metadata();expect([meta.width,meta.height,meta.format]).toEqual([320,180,'webp']);}
      expect(self[0]).toEqual(hosted[0]);
      const pixels=await sharp(hosted[0]).removeAlpha().raw().toBuffer();
      const sample=(x:number)=>pixels[(90*320+x)*3];
      expect(sample(2)).toBeLessThan(10);expect(sample(315)).toBeGreaterThan(230);expect(sample(80)).toBeLessThan(sample(160));expect(sample(160)).toBeLessThan(sample(240));
      if(transfer==='smpte2084')expect(sample(160)).toBeGreaterThan(180); // 50% PQ is ~92 nits, not 50% SDR.
      if(transfer==='arib-std-b67')expect(sample(160)).toBeGreaterThan(170);
    }
  }finally{await rm(directory,{recursive:true,force:true});}
},60000);

test('HDR frames with missing gamut tags use the documented defaults rather than failing color conversion',async()=>{
  const directory=await mkdtemp(join(tmpdir(),'openbacky-poster-hdr-defaults-'));
  try{
    for(const transfer of ['smpte2084','arib-std-b67']){
      const output=join(directory,transfer+'.png');
      await command(['ffmpeg','-hide_banner','-loglevel','error','-filter_threads','1','-f','lavfi','-i',"nullsrc=s=320x180:d=0.04,format=yuv420p10le,geq=lum='64+876*X/W':cb=512:cr=512",'-frames:v','1','-vf',posterFilter({color_transfer:transfer}),'-pix_fmt','rgb24','-threads','1','-y',output]);
      const bytes=new Uint8Array(await Bun.file(output).arrayBuffer());expect(posterFailure(bytes.subarray(0,33),bytes.length)).toBeNull();
      const pixels=await sharp(bytes).removeAlpha().raw().toBuffer();expect(pixels[(90*320+160)*3]).toBeGreaterThan(170);
    }
  }finally{await rm(directory,{recursive:true,force:true});}
});

test('incompressible RGB8 square posters above the old 8 MiB cap remain valid and bounded',async()=>{
  const directory=await mkdtemp(join(tmpdir(),'openbacky-poster-noise-'));
  try{
    const source=join(directory,'noise.mkv'),raw=join(directory,'noise.rgb');await Bun.write(raw,randomFillSync(Buffer.alloc(POSTER_SIDE*POSTER_SIDE*3)));
    await command(['ffmpeg','-hide_banner','-loglevel','error','-f','rawvideo','-pixel_format','rgb24','-video_size',`${POSTER_SIDE}x${POSTER_SIDE}`,'-i',raw,'-frames:v','1','-c:v','ffv1','-pix_fmt','bgr0','-threads','1','-y',source]);
    const frame=await raster(source,'video/x-matroska') as Uint8Array;
    expect(frame.byteLength).toBeGreaterThan(8*1024*1024);expect(frame.byteLength).toBeLessThan(POSTER_BYTES);
    const meta=await sharp(frame).metadata();expect([meta.width,meta.height,meta.depth]).toEqual([2048,2048,'uchar']);
    expect(posterFailure(frame.subarray(0,33),frame.byteLength)).toBeNull();
  }finally{await rm(directory,{recursive:true,force:true});}
},30000);

test('poster validation separates absent, oversized and unexpected rasters and rejects metadata injection',async()=>{
  const bytes=new Uint8Array(await sharp({create:{width:1,height:1,channels:3,background:'blue'}}).png().toBuffer());
  expect(posterFailure(new Uint8Array(),0)).toBe('raster-missing');expect(posterFailure(bytes,POSTER_BYTES+1)).toBe('raster-capacity');
  const wrongDepth=bytes.slice();wrongDepth[24]=16;expect(posterFailure(wrongDepth,wrongDepth.length)).toBe('raster-invalid');
  const tooWide=bytes.slice();new DataView(tooWide.buffer).setUint32(16,POSTER_SIDE+1);expect(posterFailure(tooWide,tooWide.length)).toBe('raster-invalid');
  expect(posterFilter({color_transfer:'smpte2084',color_primaries:'bt2020,evil',color_space:'x;movie=secret',color_range:'pc:evil'})).not.toMatch(/evil|secret/);
  expect(posterErrorMessage('constructor')).toBeNull();
});
