import {hasColor} from '../../media-container/photo-edit/color';
import {detailReach} from '../../media-container/photo-edit/detail';
import {editPixels} from '../../media-container/photo-edit/pixels';
import {composition,cropPixels} from '../../media-container/photo-edit/geometry';
import {editSource,type PhotoRecipe,type Size} from '../../media-container/photo-edit/recipe';
import {warpPerspective,type Quad} from '../../media-container/photo-edit/perspective';
export {fullCrop,original,flip,rotateRight,type PhotoRecipe,type Crop} from '../../media-container/photo-edit/recipe';

function imageSize(image:HTMLImageElement){return {width:image.naturalWidth,height:image.naturalHeight};}
export function frame(image:HTMLImageElement,recipe:PhotoRecipe){
  return cropPixels(composition(editSource(imageSize(image),recipe),recipe),recipe.crop);
}
// The straightened print as a canvas at a fraction of full size, kept while only colours change. The five
// most recently used are kept: the fitted preview, its lighter size while a slider moves, the zoomed view,
// the histogram and the subject sample each draw at their own size.
const warps=new WeakMap<HTMLImageElement,{key:string;canvas:HTMLCanvasElement}[]>();
function straightened(image:HTMLImageElement,quad:Quad,width:number,height:number,scale:number){
  const key=JSON.stringify([quad,width,height,scale]),kept=warps.get(image)??[],at=kept.findIndex(warp=>warp.key===key);
  if(at>=0){const [hit]=kept.splice(at,1);warps.set(image,[hit,...kept]);return hit.canvas;}
  const sw=Math.max(1,Math.round(image.naturalWidth*scale)),sh=Math.max(1,Math.round(image.naturalHeight*scale));
  const ow=Math.max(1,Math.round(width*scale)),oh=Math.max(1,Math.round(height*scale));
  const input=document.createElement('canvas');input.width=sw;input.height=sh;
  const read=input.getContext('2d',{willReadFrequently:true})!;read.imageSmoothingQuality='high';read.drawImage(image,0,0,sw,sh);
  const pixels=warpPerspective(read.getImageData(0,0,sw,sh).data,sw,sh,quad,ow,oh);input.width=input.height=1;
  const canvas=document.createElement('canvas');canvas.width=ow;canvas.height=oh;
  canvas.getContext('2d')!.putImageData(new ImageData(pixels,ow,oh),0,0);
  // The least recently used warp is let go, and its pixels released at once.
  for(const old of kept.slice(4))old.canvas.width=old.canvas.height=1;
  warps.set(image,[{key,canvas},...kept.slice(0,4)]);return canvas;
}

type Layout={source:Size;size:ReturnType<typeof composition>;crop:ReturnType<typeof cropPixels>;scale:number;width:number;height:number};
// The finished picture at `scale` output pixels per source pixel.
function layout(image:HTMLImageElement,recipe:PhotoRecipe,scale:number):Layout{
  const source=editSource(imageSize(image),recipe),size=composition(source,recipe),crop=cropPixels(size,recipe.crop);
  return {source,size,crop,scale,width:Math.max(1,Math.round(crop.width*scale)),height:Math.max(1,Math.round(crop.height*scale))};
}

export function draw(canvas:HTMLCanvasElement,image:HTMLImageElement,recipe:PhotoRecipe,maxEdge=Infinity){
  const {crop}=layout(image,recipe,1),plan=layout(image,recipe,Math.min(1,maxEdge/Math.max(crop.width,crop.height)));
  canvas.width=plan.width;canvas.height=plan.height;
  paint(canvas,image,recipe,plan,0,0);
}

/**
 * Draws one part of the finished picture, for the zoomed view: `region` is in pixels of the whole picture
 * at `scale`. The part is drawn with room around it for Clarity and Sharpness, so its pixels match the
 * same pixels of a full drawing.
 */
export function drawRegion(canvas:HTMLCanvasElement,image:HTMLImageElement,recipe:PhotoRecipe,scale:number,region:{x:number;y:number;width:number;height:number}){
  const plan=layout(image,recipe,scale),x=Math.round(region.x),y=Math.round(region.y);
  const width=Math.max(1,Math.min(plan.width-x,Math.round(region.width))),height=Math.max(1,Math.min(plan.height-y,Math.round(region.height)));
  const reach=hasColor(recipe)?detailReach(recipe,{scale:plan.width/plan.crop.width,edge:Math.max(plan.source.width,plan.source.height)}):0;
  const left=Math.max(0,x-reach),top=Math.max(0,y-reach),right=Math.min(plan.width,x+width+reach),bottom=Math.min(plan.height,y+height+reach);
  const work=document.createElement('canvas');work.width=Math.max(1,right-left);work.height=Math.max(1,bottom-top);
  paint(work,image,recipe,plan,left,top);
  canvas.width=width;canvas.height=height;
  const ctx=canvas.getContext('2d');
  if(!ctx)throw Error('Your browser could not create an image canvas.');
  ctx.drawImage(work,x-left,y-top,width,height,0,0,width,height);
  work.width=work.height=1;
}

// Draws the part of the picture whose top-left corner is (left, top) into `canvas`, then edits its pixels.
function paint(canvas:HTMLCanvasElement,image:HTMLImageElement,recipe:PhotoRecipe,plan:Layout,left:number,top:number){
  const {source,size,crop,scale}=plan;
  const ctx=canvas.getContext('2d',{willReadFrequently:true});
  if(!ctx) throw Error('Your browser could not create an image canvas.');
  ctx.translate(-left,-top);
  ctx.scale(plan.width/crop.width,plan.height/crop.height);
  ctx.translate(size.centerX-crop.x,size.centerY-crop.y);
  if(recipe.angle)ctx.rotate(size.rotation);
  else{
    const cosine=[1,0,-1,0][recipe.turns],sine=[0,1,0,-1][recipe.turns];
    ctx.transform(cosine,sine,-sine,cosine,0,0);
  }
  ctx.scale(recipe.flipX?-1:1,recipe.flipY?-1:1);
  // A perspective fix is warped at the preview's own scale (exactly, at full size) and drawn at full size.
  if(recipe.perspective)ctx.drawImage(straightened(image,recipe.perspective,source.width,source.height,scale<1?Math.min(1,scale*1.25):1),-source.width/2,-source.height/2,source.width,source.height);
  else ctx.drawImage(image,-image.naturalWidth/2,-image.naturalHeight/2);
  if(!hasColor(recipe))return;
  // Process bands so a full-resolution export only needs a small second pixel buffer.
  const width=canvas.width;
  editPixels(width,canvas.height,recipe,{scale:plan.width/crop.width,edge:Math.max(source.width,source.height),width:plan.width,height:plan.height,x:left,y:top},
    (from,rows)=>ctx.getImageData(0,from,width,rows),
    (band,from,y,rows)=>ctx.putImageData(band,0,from,0,y-from,width,rows));
}
