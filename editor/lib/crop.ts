import type {Crop,Size,Aspect} from '../../media-container/photo-edit/recipe';
export type {Size,Aspect} from '../../media-container/photo-edit/recipe';

export type Corner='nw'|'ne'|'sw'|'se';
export type Point={x:number;y:number};
export const clamp=(value:number,min:number,max:number)=>Math.max(min,Math.min(max,value));

export function relativeAspect(aspect:Aspect,image:Size){
  if(aspect==='free')return null;
  if(aspect==='source')return 1;
  return aspect*image.height/image.width;
}

export function translate(c:Crop,dx:number,dy:number):Crop{
  return {...c,x:clamp(c.x+dx,0,1-c.width),y:clamp(c.y+dy,0,1-c.height)};
}

function centered(previous:Crop,width:number,height:number):Crop{
  return translate({x:0,y:0,width,height},previous.x+(previous.width-width)/2,previous.y+(previous.height-height)/2);
}

export function fitAspect(c:Crop,ratio:number|null):Crop{
  if(!ratio)return c;
  const height=Math.min(1,1/ratio)*.85;
  return centered(c,height*ratio,height);
}

export function scaleCrop(c:Crop,factor:number,image:Size):Crop{
  const max=Math.min(1/c.width,1/c.height);
  const min=Math.min(max,Math.max(1/(image.width*c.width),1/(image.height*c.height)));
  const scale=clamp(factor,min,max);
  return centered(c,c.width*scale,c.height*scale);
}

export function resizeCorner(c:Crop,corner:Corner,delta:Point,ratio:number|null,image:Size):Crop{
  const left=corner.endsWith('w'),top=corner.startsWith('n');
  const anchorX=left?c.x+c.width:c.x,anchorY=top?c.y+c.height:c.y;
  const maxW=left?anchorX:1-anchorX,maxH=top?anchorY:1-anchorY;
  let width=c.width+(left?-delta.x:delta.x),height=c.height+(top?-delta.y:delta.y);
  if(ratio){
    // Project the dragged corner onto the locked diagonal in displayed image pixels.
    const pixelRatio=ratio*image.width/image.height;
    const along=(width*image.width*pixelRatio+height*image.height)/(pixelRatio*pixelRatio+1);
    const max=Math.min(maxH,maxW/ratio);
    height=clamp(along/image.height,Math.min(max,Math.max(1/image.height,1/(ratio*image.width))),max);
    width=height*ratio;
  }else{
    width=clamp(width,Math.min(maxW,1/image.width),maxW);
    height=clamp(height,Math.min(maxH,1/image.height),maxH);
  }
  return {x:left?anchorX-width:anchorX,y:top?anchorY-height:anchorY,width,height};
}
