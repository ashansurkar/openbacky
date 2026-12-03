export const VIDEO_INPUT_FORMATS='mov,matroska,webm,avi,mpeg,ogg,mpegts,flv,asf';
// Decoders FFmpeg may use on uploaded media. Rare decoders with recent memory-safety bugs
// (VVC, CFHD, RASC, Dirac, Huffyuv, PNG inside video) are left out.
export const VIDEO_DECODERS='h264,hevc,av1,libdav1d,vp8,libvpx,vp9,libvpx-vp9,mpeg4,msmpeg4v1,msmpeg4v2,msmpeg4,mpeg1video,mpeg2video,mpegvideo,mjpeg,prores,dnxhd,ffv1,rawvideo,dvvideo,theora,flv,h263,vp6f,wmv1,wmv2,wmv3,vc1,'
  +'aac,aac_fixed,ac3,ac3_fixed,eac3,alac,flac,mp2,mp2float,mp3,mp3float,opus,libopus,vorbis,libvorbis,wmav1,wmav2,pcm_s16le,pcm_s16be,pcm_s24le,pcm_u8,pcm_f32le';
/** Input options for every FFmpeg and ffprobe run on uploaded media: local files, known containers and decoders only. */
export const FFMPEG_INPUT_LIMITS=['-protocol_whitelist','file,pipe','-format_whitelist',VIDEO_INPUT_FORMATS,'-codec_whitelist',VIDEO_DECODERS];
export const videoAsset=(name:string)=>/^(master|v[0-2])\.m3u8$|^v[0-2]-[0-9]{5}\.ts$/.test(name);
export const videoType=(name:string)=>name.endsWith('.m3u8')?'application/vnd.apple.mpegurl':'video/mp2t';
export type VideoTimings={sourceReadMs?:number;storeMs?:number;startupMs?:number;requestMs?:number;failedHeight?:number;failedElapsedMs?:number;renditions:{height:number;elapsedMs:number}[]};
export type VideoManifest={files:{name:string;size:number}[];qualities:number[];timings?:VideoTimings};
export function playbackHeights(sourceHeight:number){
  const heights=[720,1080].filter(height=>height<=sourceHeight);
  if(!heights.length)heights.push(Math.max(2,Math.floor(sourceHeight/2)*2));
  return heights;
}
export function playbackURL(requestURL:string,version:string,asset='master.m3u8'){
  const url=new URL(requestURL);url.pathname=url.pathname.replace(/\/playback$/,'/stream');url.searchParams.set('video',version);url.searchParams.set('asset',asset);return url.pathname+url.search;
}
export function playlist(body:string,requestURL:string,version:string){
  return body.split('\n').map(line=>line&&!line.startsWith('#')?playbackURL(requestURL,version,line.trim()):line).join('\n');
}
export const videoSchema=`CREATE TABLE video_jobs(
  entry_id TEXT PRIMARY KEY REFERENCES entries(id) ON DELETE CASCADE,
  version TEXT NOT NULL,status TEXT NOT NULL DEFAULT 'pending',
  attempts INTEGER NOT NULL DEFAULT 0,next_attempt INTEGER NOT NULL DEFAULT 0,
  updated INTEGER NOT NULL,manifest TEXT,error TEXT
);`;
