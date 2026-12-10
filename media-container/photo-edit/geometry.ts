import type {PhotoRecipe} from './recipe';
import type {Size} from './recipe';

export function canStraighten(size:Size){return size.width>=3&&size.height>=3;}

// The largest centred rectangle of the upright aspect that fits inside the tilted
// source. Leave a pixel of sampling room at angled edges for interpolation.
export function composition(source:Size,recipe:PhotoRecipe){
  const w=recipe.turns%2?source.height:source.width,h=recipe.turns%2?source.width:source.height;
  const angle=recipe.angle??0,radians=angle*Math.PI/180;
  const sine=Math.abs(Math.sin(radians)),cosine=Math.cos(radians);
  const scale=angle?Math.min(Math.max(1,w-2)/(w*cosine+h*sine),Math.max(1,h-2)/(w*sine+h*cosine)):1;
  const width=Math.max(1,Math.floor(w*scale)),height=Math.max(1,Math.floor(h*scale));
  const rotatedWidth=Math.round(w*cosine+h*sine),rotatedHeight=Math.round(h*cosine+w*sine);
  const rotation=(recipe.turns*90+angle)*Math.PI/180;
  const cos=Math.cos(rotation),sin=Math.sin(rotation);
  // libvips rounds the rotated bounding-box origin and maps integer pixel centres.
  // Canvas uses pixel edges. Translate its source centre to the same sample grid.
  const minX=Math.round(Math.min(0,source.width*cos)+Math.min(0,-source.height*sin));
  const minY=Math.round(Math.min(0,source.width*sin)+Math.min(0,source.height*cos));
  const cx=(source.width-1)/2,cy=(source.height-1)/2;
  const rotatedCenterX=cos*cx-sin*cy-minX+.5,rotatedCenterY=sin*cx+cos*cy-minY+.5;
  const left=angle?Math.max(0,Math.min(rotatedWidth-width,Math.round(rotatedCenterX-width/2))):0;
  const top=angle?Math.max(0,Math.min(rotatedHeight-height,Math.round(rotatedCenterY-height/2))):0;
  const centerX=angle?rotatedCenterX-left:width/2,centerY=angle?rotatedCenterY-top:height/2;
  return {width,height,left,top,rotation,centerX,centerY};
}

export function cropPixels(size:Size,crop:PhotoRecipe['crop']){
  const x=Math.max(0,Math.min(size.width-1,Math.round(crop.x*size.width)));
  const y=Math.max(0,Math.min(size.height-1,Math.round(crop.y*size.height)));
  const right=Math.min(size.width,Math.round((crop.x+crop.width)*size.width));
  const bottom=Math.min(size.height,Math.round((crop.y+crop.height)*size.height));
  return {x,y,width:Math.max(1,right-x),height:Math.max(1,bottom-y)};
}
