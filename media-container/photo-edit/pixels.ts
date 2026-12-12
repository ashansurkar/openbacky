// Applies a recipe's colour, detail and effects to a picture in bands of rows, so a full-size photo needs
// only a band-sized second buffer. The browser preview (canvas bands) and the saved render (a raw buffer)
// both use it.
import type {PhotoRecipe} from './recipe';
import {applyColor} from './color';
import {applyDetail,detailReach,hasDetail,type DetailFrame,type DetailWork} from './detail';

/**
 * `read(top, rows)` returns a copy of those full-width rows; `write(band, top, y, rows)` stores rows
 * y to y+rows of a band that was read from `top`. Detail needs neighbouring rows, so each band is read
 * with its reach on both sides, and written only after the next band has been read: every band then
 * sees unedited pixels, and its own rows come out exactly as if the whole picture were edited at once.
 */
export function editPixels<T extends {data:Uint8ClampedArray}>(width:number,height:number,recipe:PhotoRecipe,frame:DetailFrame,
  read:(top:number,rows:number)=>T,write:(band:T,top:number,y:number,rows:number)=>void){
  // Bands of at least 256 rows and twice the reach, so little of each band is margin.
  const detail=hasDetail(recipe),reach=detail?detailReach(recipe,frame):0,step=Math.max(256,2*reach),work:DetailWork=new Map();
  let pending:[T,number,number,number]|null=null;
  for(let y=0;y<height;y+=step){
    const rows=Math.min(step,height-y),top=Math.max(0,y-reach),bottom=Math.min(height,y+rows+reach);
    const band=read(top,bottom-top);
    if(pending)write(...pending);
    applyColor(band.data,recipe);
    if(detail)applyDetail(band.data,width,bottom-top,recipe,{...frame,y:frame.y+top},work);
    pending=[band,top,y,rows];
  }
  if(pending)write(...pending);
}
