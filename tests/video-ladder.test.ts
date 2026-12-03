import {describe,expect,test} from 'bun:test';
import {playbackHeights} from '../media-container/video-contract';
import {mkdtemp,mkdir,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {encodeVideo,processVideo} from '../media-container/video';

describe('playback heights',()=>{
  test('keeps 720p and 1080p for a full-hd source',()=>{
    expect(playbackHeights(1080)).toEqual([720,1080]);
  });
  test('omits a taller rung than the source',()=>{
    expect(playbackHeights(720)).toEqual([720]);
  });
  test('keeps one even copy when the source is below 720p',()=>{
    expect(playbackHeights(640)).toEqual([640]);
  });
});

test('video source failures identify the processing stage without exposing the source URL',async()=>{
  const sourceUrl='http://source.openbacky.internal/source.token';
  const response=await processVideo({sourceUrl,outputUrl:'http://video.openbacky.internal/output.token'},async()=>new Response(null,{status:503}) as typeof fetch);
  expect(response.status).toBe(422);
  const body=await response.json();
  expect(body.stage).toBe('source_read');
  expect(body.reason).toBe('source_unavailable');
  expect(JSON.stringify(body)).not.toContain(sourceUrl);
});

for(const [container,codec] of [['mpegts','mpeg2video'],['flv','flv'],['asf','wmv2']]){
  test.skipIf(!Bun.which('ffmpeg')||!Bun.which('ffprobe'))('prepares adaptive playback for '+container,async()=>{
    const dir=await mkdtemp(join(tmpdir(),'openbacky-video-format-'));
    try{
      const source=join(dir,'source'),output=join(dir,'output');await mkdir(output);
      const fixture=Bun.spawn(['ffmpeg','-loglevel','error','-f','lavfi','-i','color=size=96x64:rate=25:duration=1','-c:v',codec,'-f',container,source],{stderr:'pipe'});
      expect(await fixture.exited,await new Response(fixture.stderr).text()).toBe(0);
      const manifest=await encodeVideo(source,output);
      expect(manifest.qualities).toEqual([64]);
      expect(manifest.files.some(file=>file.name.endsWith('.ts')&&file.size>0)).toBe(true);
    }finally{await rm(dir,{recursive:true,force:true});}
  });
}
