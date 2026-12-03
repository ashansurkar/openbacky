import {test,expect} from 'bun:test';
import {readFileSync,mkdtempSync,rmSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {FFMPEG_INPUT_LIMITS,VIDEO_DECODERS} from '../media-container/video-contract';

// Uploaded media reaches FFmpeg in both runtimes; every run that reads an input must carry the shared limits.
test('every FFmpeg and ffprobe run on an input uses the shared protocol, format and decoder limits',()=>{
 const offenders:string[]=[];
 for(const file of ['server/media-worker.ts','media-container/video.ts','media-container/processor.ts']){
  read(file).split('\n').forEach((line,index)=>{
   if(/(spawn|command|run|decoder|Bun\.spawn)\(\s*\[?\s*(['"]ff(mpeg|probe)['"]|executable\('ffmpeg'\))/.test(line)&&/source/.test(line)&&!line.includes('...FFMPEG_INPUT_LIMITS'))offenders.push(`${file}:${index+1}`);
  });
 }
 expect(offenders).toEqual([]);
 expect(FFMPEG_INPUT_LIMITS).toEqual(['-protocol_whitelist','file,pipe','-format_whitelist',expect.any(String),'-codec_whitelist',VIDEO_DECODERS]);
 for(const risky of ['vvc','cfhd','rasc','dirac','huffyuv','ffvhuff','png'])expect(VIDEO_DECODERS.split(',')).not.toContain(risky);
});

test.skipIf(spawnSync('ffmpeg',['-version']).status!==0)('FFmpeg refuses a decoder outside the allowlist and accepts an allowed one',()=>{
 const dir=mkdtempSync(join(tmpdir(),'openbacky-ffmpeg-limits-'));
 try{
  const make=(codec:string,name:string)=>spawnSync('ffmpeg',['-hide_banner','-loglevel','error','-f','lavfi','-i','testsrc2=size=64x48:rate=5:duration=1','-c:v',codec,'-y',join(dir,name)]).status;
  expect(make('mpeg4','allowed.avi')).toBe(0);expect(make('huffyuv','blocked.avi')).toBe(0);
  const decode=(name:string)=>spawnSync('ffmpeg',['-hide_banner','-loglevel','error','-nostdin',...FFMPEG_INPUT_LIMITS,'-i',join(dir,name),'-frames:v','1','-f','null','-']);
  expect(decode('allowed.avi').status).toBe(0);
  const blocked=decode('blocked.avi');expect(blocked.status).not.toBe(0);expect(String(blocked.stderr)).toContain('not on whitelist');
 }finally{rmSync(dir,{recursive:true,force:true});}
});

function read(path:string){return readFileSync(new URL(`../${path}`,import.meta.url),'utf8');}
