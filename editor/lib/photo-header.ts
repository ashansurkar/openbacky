import {MAX_PHOTO_EDGE,MAX_PHOTO_PIXELS} from '../../media-container/photo-edit/recipe';
import {maxEditorBytes} from '../../media-container/photo-edit/library-copy';

function verifySize(width:number,height:number){
  if(!width||!height)throw Error('Choose a valid JPEG or PNG photo.');
  if(Math.max(width,height)>MAX_PHOTO_EDGE||width*height>MAX_PHOTO_PIXELS)throw Error('Choose a photo up to 48 megapixels and 16,384 pixels per side.');
}

// Inspect the frame header before handing untrusted image dimensions to the browser decoder.
export async function photoType(blob:Blob){
  if(blob.size>maxEditorBytes)throw Error('Choose a photo up to 256 MB.');
  let start=0,bytes=new Uint8Array(await blob.slice(0,65536).arrayBuffer());
  if([137,80,78,71,13,10,26,10].every((v,i)=>bytes[i]===v)){
    const header=new DataView(bytes.buffer);
    if(bytes.length<24||header.getUint32(8)!==13||header.getUint32(12)!==0x49484452)throw Error('Choose a valid PNG photo.');
    verifySize(header.getUint32(16),header.getUint32(20));return 'image/png';
  }
  if(bytes[0]!==255||bytes[1]!==216)throw Error('Choose a JPEG or PNG photo.');
  // JPEG metadata segments can precede the frame, including EXIF and ICC profiles.
  for(let offset=2;offset+8<blob.size;){
    if(offset+9>start+bytes.length){start=offset;bytes=new Uint8Array(await blob.slice(start,start+65536).arrayBuffer());}
    const i=offset-start,marker=bytes[i+1];
    if(bytes[i]!==255||marker===0xda||marker===0xd9)break;
    if(marker===255||marker===1){offset+=marker===255?1:2;continue;}
    const length=bytes[i+2]*256+bytes[i+3];
    if(length<2||offset+2+length>blob.size)break;
    if(marker>=0xc0&&marker<=0xcf&&![0xc4,0xc8,0xcc].includes(marker)){
      if(length<8)break;
      verifySize(bytes[i+7]*256+bytes[i+8],bytes[i+5]*256+bytes[i+6]);return 'image/jpeg';
    }
    offset+=2+length;
  }
  throw Error('Choose a valid JPEG photo.');
}
