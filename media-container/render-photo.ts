import sharp from 'sharp';
import {validRecipe} from './photo-edit/validate';
import {hasColor} from './photo-edit/color';
import {editPixels} from './photo-edit/pixels';
import {composition,cropPixels,canStraighten} from './photo-edit/geometry';
import {MAX_PHOTO_EDGE,MAX_PHOTO_PIXELS,editSource,type PhotoRecipe} from './photo-edit/recipe';
import {warpPerspective} from './photo-edit/perspective';

// Called with source bytes selected by the host. The host can also supply a local source file.
export async function renderPhoto(input:Buffer|string,recipe:PhotoRecipe){
  if(!validRecipe(recipe))throw Error('Invalid photo edit recipe.');
  let pipeline=sharp(input,{limitInputPixels:MAX_PHOTO_PIXELS,failOn:'error'});
  const metadata=await pipeline.metadata();
  if(metadata.format!=='jpeg'&&metadata.format!=='png')throw Error('Choose a JPEG or PNG photo.');
  const upright=metadata.autoOrient;
  if(Math.max(upright.width,upright.height)>MAX_PHOTO_EDGE)throw Error('Photo exceeds the editor size limit.');
  // A perspective fix comes first: the print is straightened into a rectangle that every later step uses.
  let source=editSource(upright,recipe);
  if(recipe.perspective){
    // The warp holds the photo twice as raw pixels, so very large photos are warped at up to 24 MP to
    // stay within the media container's memory. Every later step works in fractions of the result.
    const scale=Math.min(1,Math.sqrt(24_000_000/(upright.width*upright.height)));
    const base=scale<1?{width:Math.max(3,Math.round(upright.width*scale)),height:Math.max(3,Math.round(upright.height*scale))}:upright;
    source=editSource(base,recipe);
    const {data,info}=await sharp(input,{limitInputPixels:MAX_PHOTO_PIXELS,failOn:'error'}).autoOrient().resize(base.width,base.height,{fit:'fill'}).ensureAlpha().raw().toBuffer({resolveWithObject:true});
    const warped=warpPerspective(data,info.width,info.height,recipe.perspective,source.width,source.height);
    pipeline=sharp(Buffer.from(warped.buffer,warped.byteOffset,warped.byteLength),{raw:{width:source.width,height:source.height,channels:4}});
  }
  if(recipe.angle&&!canStraighten(source))throw Error('Straightening needs at least three pixels on each side.');
  const size=composition(source,recipe),crop=cropPixels(size,recipe.crop);
  const angle=recipe.turns*90+(recipe.angle??0);
  const left=size.left+crop.x;
  const top=size.top+crop.y;
  // Establish the upright input region first. Sharp then extracts the output region
  // after all mirrors and rotations, including a mirror with zero rotation.
  if(!recipe.perspective)pipeline.autoOrient();
  pipeline.extract({left:0,top:0,width:source.width,height:source.height});
  if(recipe.flipX)pipeline.flop();
  if(recipe.flipY)pipeline.flip();
  pipeline.rotate(angle,{background:'#00000000'}).extract({left,top,width:crop.width,height:crop.height}).toColourspace('srgb');
  let output=pipeline;
  if(hasColor(recipe)){
    const {data,info}=await pipeline.ensureAlpha().raw().toBuffer({resolveWithObject:true});
    // Colour, detail and effects run in bands of rows, with the same code as the browser preview.
    // Two band buffers take turns: one holds the band waiting to be written while the next is read.
    const pixels=new Uint8ClampedArray(data.buffer,data.byteOffset,data.byteLength),row=info.width*4,buffers:Uint8ClampedArray[]=[];let turn=0;
    editPixels(info.width,info.height,recipe,{scale:1,edge:Math.max(source.width,source.height),width:info.width,height:info.height,x:0,y:0},
      (top,rows)=>{
        const size=rows*row;turn^=1;
        if(!buffers[turn]||buffers[turn].length<size)buffers[turn]=new Uint8ClampedArray(size);
        const band=buffers[turn].subarray(0,size);band.set(pixels.subarray(top*row,top*row+size));return {data:band};
      },
      (band,top,y,rows)=>pixels.set(band.data.subarray((y-top)*row,(y-top+rows)*row),y*row));
    output=sharp(data,{raw:{width:info.width,height:info.height,channels:4}});
  }
  return metadata.format==='png'?output.png().toBuffer():output.jpeg({quality:93}).toBuffer();
}
