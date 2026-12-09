// Perspective fix for photographed prints and documents. The four corners of the print, as fractions
// of the upright original, are mapped to a rectangle before any other edit. The same warp runs in the
// browser preview and in the renderer, so the saved photo matches what was shown.
import type {Size} from './recipe';

export type Point=[number,number];
export type Quad={tl:Point;tr:Point;br:Point;bl:Point};
const corners=['tl','tr','br','bl'] as const;

const distance=(a:Point,b:Point)=>Math.hypot(a[0]-b[0],a[1]-b[1]);
const cross=(o:Point,a:Point,b:Point)=>(a[0]-o[0])*(b[1]-o[1])-(a[1]-o[1])*(b[0]-o[0]);
const pixels=(quad:Quad,source:Size):Quad=>Object.fromEntries(corners.map(k=>[k,[quad[k][0]*source.width,quad[k][1]*source.height]])) as Quad;

/** A usable print outline: corners inside the photo, convex, in order, and covering a fair area. */
export function validQuad(value:unknown):value is Quad{
  const quad=value as Quad;
  if(!quad||typeof quad!=='object'||Object.keys(quad).length!==4)return false;
  if(!corners.every(k=>Array.isArray(quad[k])&&quad[k].length===2&&quad[k].every(v=>typeof v==='number'&&Number.isFinite(v)&&v>=0&&v<=1)))return false;
  const p=corners.map(k=>quad[k]);
  const turns=p.map((_,i)=>cross(p[i],p[(i+1)%4],p[(i+2)%4]));
  if(!turns.every(t=>t>1e-6))return false;
  const area=Math.abs(turns.reduce((sum,_,i)=>sum+(p[i][0]*p[(i+1)%4][1]-p[(i+1)%4][0]*p[i][1]),0))/2;
  return area>=.04;
}

type Vector=[number,number,number];
const crossV=(a:Vector,b:Vector):Vector=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const dot=(a:Vector,b:Vector)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
/**
 * The print's true width-to-height ratio, recovered from the perspective (Zhang & He, "Whiteboard
 * scanning and image enhancement", 2007), with the camera centre at the middle of the photo. Null
 * when the outline does not fit a real camera; the caller then uses the edge lengths.
 */
export function printRatio(source:Size,quad:Quad):number|null{
  const q=pixels(quad,source),h=(p:Point):Vector=>[p[0],p[1],1];
  const m1=h(q.tl),m2=h(q.tr),m3=h(q.bl),m4=h(q.br),u0=source.width/2,v0=source.height/2;
  const k2=dot(crossV(m1,m4),m3)/dot(crossV(m2,m4),m3),k3=dot(crossV(m1,m4),m2)/dot(crossV(m3,m4),m2);
  if(!Number.isFinite(k2)||!Number.isFinite(k3))return null;
  const n2=m2.map((v,i)=>k2*v-m1[i]) as Vector,n3=m3.map((v,i)=>k3*v-m1[i]) as Vector;
  const level=(n:Vector)=>Math.abs(n[2])<=1e-7*Math.hypot(n[0],n[1]);
  // Both pairs of edges parallel: no perspective, so the edges give the ratio directly.
  if(level(n2)&&level(n3))return Math.sqrt((n2[0]**2+n2[1]**2)/(n3[0]**2+n3[1]**2));
  // One pair parallel (a print tilted about one axis) hides the focal length: assume a typical phone
  // camera, whose horizontal field of view is about 70 degrees.
  const f2=level(n2)||level(n3)?(.75*Math.max(source.width,source.height))**2:
    -((n2[0]*n3[0]-(n2[0]*n3[2]+n2[2]*n3[0])*u0+n2[2]*n3[2]*u0*u0)+(n2[1]*n3[1]-(n2[1]*n3[2]+n2[2]*n3[1])*v0+n2[2]*n3[2]*v0*v0))/(n2[2]*n3[2]);
  if(!(f2>0))return null;
  // |A^-1 n|² with A the camera matrix [[f,0,u0],[0,f,v0],[0,0,1]].
  const norm=(n:Vector)=>{const x=(n[0]-u0*n[2])/Math.sqrt(f2),y=(n[1]-v0*n[2])/Math.sqrt(f2);return x*x+y*y+n[2]*n[2];};
  const ratio=Math.sqrt(norm(n2)/norm(n3));
  return Number.isFinite(ratio)&&ratio>.05&&ratio<20?ratio:null;
}

/**
 * The straightened print's size in original pixels. Its width is the longer of the top and bottom
 * edges; its height follows the print's recovered proportions, or the longer side edge without them.
 */
export function perspectiveSize(source:Size,quad:Quad):Size{
  const q=pixels(quad,source),width=Math.max(distance(q.tl,q.tr),distance(q.bl,q.br)),ratio=printRatio(source,quad);
  const height=ratio?width/ratio:Math.max(distance(q.tl,q.bl),distance(q.tr,q.br));
  return {width:Math.max(3,Math.round(width)),height:Math.max(3,Math.round(height))};
}

// The projective transform from the output rectangle (0..w, 0..h) to the quad, by the standard
// square-to-quad construction. Returns [a,b,c,d,e,f,g,h] for x'=(ax+by+c)/(gx+hy+1), y'=(dx+ey+f)/(gx+hy+1)
// with x,y in 0..1.
function squareToQuad(q:Quad){
  const [x0,y0]=q.tl,[x1,y1]=q.tr,[x2,y2]=q.br,[x3,y3]=q.bl;
  const dx1=x1-x2,dx2=x3-x2,dy1=y1-y2,dy2=y3-y2,sx=x0-x1+x2-x3,sy=y0-y1+y2-y3;
  if(Math.abs(sx)<1e-9&&Math.abs(sy)<1e-9)return [x1-x0,x3-x0,x0,y1-y0,y3-y0,y0,0,0];
  const det=dx1*dy2-dx2*dy1,g=(sx*dy2-dx2*sy)/det,h=(dx1*sy-sx*dy1)/det;
  return [x1-x0+g*x1,x3-x0+h*x3,x0,y1-y0+g*y1,y3-y0+h*y3,y0,g,h];
}

/**
 * Warps RGBA pixels: every output pixel centre is mapped into the source quad and sampled bilinearly
 * (edges clamped). `quad` is in fractions of the source; the output is width × height.
 */
export function warpPerspective(source:Uint8ClampedArray|Uint8Array,sourceWidth:number,sourceHeight:number,quad:Quad,width:number,height:number){
  const q=pixels(quad,{width:sourceWidth,height:sourceHeight}),[a,b,c,d,e,f,g,h]=squareToQuad(q);
  const out=new Uint8ClampedArray(width*height*4),maxX=sourceWidth-1,maxY=sourceHeight-1;
  for(let y=0;y<height;y++){
    const v=(y+.5)/height;
    for(let x=0;x<width;x++){
      const u=(x+.5)/width,w=g*u+h*v+1;
      let sx=(a*u+b*v+c)/w-.5,sy=(d*u+e*v+f)/w-.5;
      sx=sx<0?0:sx>maxX?maxX:sx;sy=sy<0?0:sy>maxY?maxY:sy;
      const x0=Math.floor(sx),y0=Math.floor(sy),x1=Math.min(x0+1,maxX),y1=Math.min(y0+1,maxY),fx=sx-x0,fy=sy-y0;
      const i00=(y0*sourceWidth+x0)*4,i10=(y0*sourceWidth+x1)*4,i01=(y1*sourceWidth+x0)*4,i11=(y1*sourceWidth+x1)*4,o=(y*width+x)*4;
      for(let k=0;k<4;k++){
        const top=source[i00+k]+(source[i10+k]-source[i00+k])*fx,bottom=source[i01+k]+(source[i11+k]-source[i01+k])*fx;
        out[o+k]=top+(bottom-top)*fy;
      }
    }
  }
  return out;
}

/** A starting outline a little inside the photo's edges, for the person to drag onto the print. */
export const defaultQuad=():Quad=>({tl:[.08,.08],tr:[.92,.08],br:[.92,.92],bl:[.08,.92]});
