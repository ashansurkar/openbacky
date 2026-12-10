// TIFF tags from the image IFD and its single ExifIFD. Never traverse thumbnails, maker notes or other payloads.
const modified=0x0132,original=0x9003,digitized=0x9004,exifPointer=0x8769;
const subSecond=0x9290,subOriginal=0x9291,subDigitized=0x9292;
const maxEntries=512,maxAscii=32;

export function photoCaptureTime(exif?:Buffer){
  if(!exif)return null;
  const tiff=exif.subarray(exif.subarray(0,6).equals(Buffer.from('Exif\0\0'))?6:0);
  if(tiff.length<8)return null;
  const marker=tiff.readUInt16BE(0),little=marker===0x4949;
  if(!little&&marker!==0x4d4d)return null;
  const u16=(p:number)=>little?tiff.readUInt16LE(p):tiff.readUInt16BE(p);
  const u32=(p:number)=>little?tiff.readUInt32LE(p):tiff.readUInt32BE(p);
  if(u16(2)!==42)return null;
  const fields=new Map<number,string>();
  function directory(start:number,image:boolean){
    if(start<8||start+2>tiff.length)return 0;
    const count=u16(start);
    if(count>maxEntries||start+2+12*count>tiff.length)return 0;
    let child=0;
    for(let i=0;i<count;i++){
      const p=start+2+12*i,tag=u16(p),type=u16(p+2),size=u32(p+4);
      if(image&&tag===exifPointer&&type===4&&size===1){child=u32(p+8);continue;}
      if(image?tag!==modified:![original,digitized,subSecond,subOriginal,subDigitized].includes(tag))continue;
      if(type!==2||size===0||size>maxAscii)continue;
      const pos=size<=4?p+8:u32(p+8);
      if(pos+size<=tiff.length)fields.set(tag,tiff.toString('latin1',pos,pos+size).replace(/\0+$/,''));
    }
    return child;
  }
  const child=directory(u32(4),true);
  if(child)directory(child,false);
  for(const [tag,sub] of [[original,subOriginal],[digitized,subDigitized],[modified,subSecond]]){
    const date=fields.get(tag)?.match(/^(\d{4}):(\d\d):(\d\d) (\d\d:\d\d:\d\d)$/);
    if(!date)continue;
    const iso=date[1]+'-'+date[2]+'-'+date[3]+'T'+date[4],stamp=Date.parse(iso+'Z');
    if(!Number.isFinite(stamp)||new Date(stamp).toISOString().slice(0,19)!==iso)continue;
    const fraction=fields.get(sub)||'';
    return stamp+(/^\d+$/.test(fraction)?Number(fraction.slice(0,3).padEnd(3,'0')):0);
  }
  return null;
}
