// Shared by the hosted processor and self-hosted media worker.
export const POSTER_SIDE=2048;
// RGB8 needs at most 3 bytes/pixel. One extra byte/pixel covers PNG scanlines,
// deflate overhead and headers even for an incompressible square frame.
export const POSTER_BYTES=POSTER_SIDE*POSTER_SIDE*4;
export const POSTER_PROBE_FIELDS='format=format_name,duration:format_tags=creation_time:stream=index,codec_type,codec_name,width,height,color_transfer,color_primaries,color_space,color_range:stream_tags=rotate,creation_time';
export type PosterColor={color_transfer?:unknown;color_primaries?:unknown;color_space?:unknown;color_range?:unknown};
export function posterFilter(color:PosterColor={}){
  const scale=`scale=w='min(${POSTER_SIDE},iw)':h='min(${POSTER_SIDE},ih)':force_original_aspect_ratio=decrease`;
  const hdr=color.color_transfer==='smpte2084'||color.color_transfer==='arib-std-b67';
  if(!hdr)return `${scale},format=rgb24`;
  // Never interpolate arbitrary probe metadata into a filter graph. Missing HDR
  // gamut/range tags use the usual BT.2020 limited-range camera defaults.
  const primaryCodes:Record<string,number>={bt709:1,bt470m:4,bt470bg:5,smpte170m:6,smpte240m:7,film:8,bt2020:9,smpte428:10,smpte431:11,smpte432:12,'jedec-p22':22};
  const matrixCodes:Record<string,number>={gbr:0,bt709:1,fcc:4,bt470bg:5,smpte170m:6,smpte240m:7,bt2020nc:9,bt2020c:10};
  const primaries=typeof color.color_primaries==='string'&&Object.hasOwn(primaryCodes,color.color_primaries)?primaryCodes[color.color_primaries]:9,matrix=typeof color.color_space==='string'&&Object.hasOwn(matrixCodes,color.color_space)?matrixCodes[color.color_space]:9,range=color.color_range==='pc'?'full':'limited';
  // Linearize PQ/HLG, map the gamut and highlights, then encode sRGB for PNG/WebP.
  // https://ffmpeg.org/ffmpeg-filters.html#tonemap
  return `${scale},zscale=t=linear:npl=100:tin=${color.color_transfer}:pin=${primaries}:min=${matrix}:rin=${range}:p=${primaries}:m=gbr:r=full,format=gbrpf32le,zscale=p=bt709,tonemap=mobius:desat=2,zscale=t=iec61966-2-1:m=gbr:r=full,format=rgb24`;
}
export type PosterFailure='raster-missing'|'raster-capacity'|'raster-invalid';
export function posterFailure(header:Uint8Array,size:number):PosterFailure|null{
  if(size<1)return 'raster-missing';
  if(size>POSTER_BYTES)return 'raster-capacity';
  if(header.length<33||![137,80,78,71,13,10,26,10].every((byte,index)=>header[index]===byte))return 'raster-invalid';
  const view=new DataView(header.buffer,header.byteOffset,header.byteLength),width=view.getUint32(16),height=view.getUint32(20);
  return view.getUint32(8)!==13||view.getUint32(12)!==0x49484452||width<1||height<1||width>POSTER_SIDE||height>POSTER_SIDE||header[24]!==8||header[25]!==2?'raster-invalid':null;
}
export function posterErrorMessage(reason:string):string|null{
  const messages:Record<string,string>={'raster-missing':'No video frame could be extracted.','raster-capacity':'The extracted preview frame exceeds the processing limit.','raster-invalid':'The extracted preview frame has an unsupported format.','decoder-capability':'The preview decoder needs HDR tone-mapping support.'};
  return Object.hasOwn(messages,reason)?messages[reason]:null;
}
