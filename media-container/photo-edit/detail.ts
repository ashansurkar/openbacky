// Detail and effects. Clarity and Sharpness compare each pixel with its neighbours, so a block of pixels
// needs rows and columns around it (its reach); Vignette and Grain depend on where a pixel sits in the
// finished picture. The browser preview and the saved render run this same code, so they match.
// Every size is relative to the photo, so a small preview shows what the full-size photo looks like
// at that size: fine sharpening is real but faint at fit-to-screen, and clear at 100%.
import type {PhotoRecipe} from './recipe';

/**
 * Where a block of pixels sits. `scale`: output pixels per pixel of the edit source (1 when saving at
 * full size). `edge`: the edit source's long side in its own pixels. `width` and `height`: the whole
 * finished picture at this scale. `x` and `y`: the block's top-left corner within it.
 */
export type DetailFrame={scale:number;edge:number;width:number;height:number;x:number;y:number};

const luma=(r:number,g:number,b:number)=>.2126*r+.7152*g+.0722*b;
// Sharpness works on fine edges, one source pixel wide. Clarity works on shapes, 1/150 of the long side.
const sharpSigma=(frame:Pick<DetailFrame,'scale'>)=>frame.scale;
const claritySigma=(frame:Pick<DetailFrame,'scale'|'edge'>)=>frame.edge/150*frame.scale;
// Below a fifth of a pixel the blur changes nothing visible, so the step is skipped.
const MIN_SIGMA=.2,EXACT_SIGMA=3;

export function hasDetail(r:Pick<PhotoRecipe,'adjust'>){
  const a=r.adjust;return !!a&&!!(a.sharpness||a.clarity||a.vignette||a.grain);
}

// Box radii whose three passes approximate a Gaussian of `sigma` (Kovesi, "Fast almost-Gaussian filtering").
function boxRadii(sigma:number){
  const ideal=Math.sqrt(4*sigma*sigma+1);
  let lower=Math.floor(ideal);if(lower%2===0)lower--;
  const passes=Math.round((12*sigma*sigma-3*lower*lower-12*lower-9)/(-4*lower-4));
  return [0,1,2].map(i=>((i<passes?lower:lower+2)-1)/2);
}
function kernel(sigma:number){
  const radius=Math.max(1,Math.ceil(sigma*3)),weights=new Float64Array(radius*2+1);let sum=0;
  for(let i=-radius;i<=radius;i++){const w=Math.exp(-i*i/(2*sigma*sigma));weights[i+radius]=w;sum+=w;}
  for(let i=0;i<weights.length;i++)weights[i]/=sum;
  return weights;
}
/** How many pixels a blur of `sigma` reads on each side. */
function blurReach(sigma:number){
  if(sigma<MIN_SIGMA)return 0;
  return sigma<=EXACT_SIGMA?Math.max(1,Math.ceil(sigma*3)):boxRadii(sigma).reduce((sum,r)=>sum+r,0);
}

/** Pixels of context a block needs on each side so that its own pixels come out as in the whole picture. */
export function detailReach(r:Pick<PhotoRecipe,'adjust'>,frame:Pick<DetailFrame,'scale'|'edge'>){
  const a=r.adjust??{};
  return (a.clarity?blurReach(claritySigma(frame)):0)+(a.sharpness?blurReach(sharpSigma(frame)):0);
}

// Working planes reused from one band to the next, so a full-size photo does not allocate new ones per band.
export type DetailWork=Map<string,Float32Array>;
function plane(work:DetailWork,name:string,size:number){
  let buffer=work.get(name);
  if(!buffer||buffer.length<size){buffer=new Float32Array(size);work.set(name,buffer);}
  return buffer.subarray(0,size);
}

// A Gaussian blur of `source` into `out`, with edges extended, using `spare` as scratch. Small blurs use
// the exact kernel; large ones three box passes each way.
function blur(source:Float32Array,out:Float32Array,spare:Float32Array,width:number,height:number,sigma:number){
  if(sigma<=EXACT_SIGMA){
    const k=kernel(sigma),r=(k.length-1)/2;
    for(let y=0;y<height;y++){
      const row=y*width;
      for(let x=0;x<width;x++){
        let sum=0;
        for(let i=-r;i<=r;i++){const at=x+i;sum+=source[row+(at<0?0:at>=width?width-1:at)]*k[i+r];}
        spare[row+x]=sum;
      }
    }
    const sum=new Float64Array(width);
    for(let y=0;y<height;y++){
      sum.fill(0);
      for(let i=-r;i<=r;i++){
        const at=y+i,row=(at<0?0:at>=height?height-1:at)*width,w=k[i+r];
        for(let x=0;x<width;x++)sum[x]+=spare[row+x]*w;
      }
      out.set(sum,y*width);
    }
    return;
  }
  // Six passes alternate between the two buffers and end in `out`.
  const [a,b,c]=boxRadii(sigma);
  boxAcross(source,spare,width,height,a);boxAcross(spare,out,width,height,b);boxAcross(out,spare,width,height,c);
  boxDown(spare,out,width,height,a);boxDown(out,spare,width,height,b);boxDown(spare,out,width,height,c);
}
function boxAcross(src:Float32Array,dst:Float32Array,width:number,height:number,r:number){
  if(!r){dst.set(src);return;}
  const norm=1/(2*r+1);
  for(let y=0;y<height;y++){
    const row=y*width;let sum=0;
    for(let i=-r;i<=r;i++)sum+=src[row+(i<0?0:i>=width?width-1:i)];
    for(let x=0;x<width;x++){
      dst[row+x]=sum*norm;
      sum+=src[row+Math.min(width-1,x+r+1)]-src[row+Math.max(0,x-r)];
    }
  }
}
function boxDown(src:Float32Array,dst:Float32Array,width:number,height:number,r:number){
  if(!r){dst.set(src);return;}
  const norm=1/(2*r+1),sum=new Float64Array(width);
  for(let i=-r;i<=r;i++){const row=(i<0?0:i>=height?height-1:i)*width;for(let x=0;x<width;x++)sum[x]+=src[row+x];}
  for(let y=0;y<height;y++){
    const row=y*width,add=Math.min(height-1,y+r+1)*width,drop=Math.max(0,y-r)*width;
    for(let x=0;x<width;x++){dst[row+x]=sum[x]*norm;sum[x]+=src[add+x]-src[drop+x];}
  }
}

// Repeatable noise for Grain: a value from -1 to 1 for each point of a grid.
function hash(x:number,y:number){
  let h=Math.imul(x,0x27d4eb2d)^Math.imul(y,0x165667b1);
  h=Math.imul(h^(h>>>15),0x85ebca6b);h^=h>>>13;h=Math.imul(h,0xc2b2ae35);h^=h>>>16;
  return (h>>>0)/2147483647.5-1;
}

/**
 * Applies Clarity, Sharpness, Vignette and Grain, in that order, to RGBA pixels already in their final
 * colour. Clarity and Sharpness change brightness only (the same amount in each channel), weighted by
 * opacity so colour hidden under transparent pixels never leaks into its neighbours.
 */
export function applyDetail(p:Uint8ClampedArray,width:number,height:number,recipe:Pick<PhotoRecipe,'adjust'>,frame:DetailFrame,work:DetailWork=new Map()){
  const a=recipe.adjust??{},n=width*height;
  const clarity=(a.clarity??0)/100,sharpness=(a.sharpness??0)/100;
  const cs=claritySigma(frame),ss=sharpSigma(frame);
  const useClarity=!!clarity&&cs>=MIN_SIGMA,useSharpness=!!sharpness&&ss>=MIN_SIGMA;
  if(useClarity||useSharpness){
    const lum=plane(work,'lum',n),shaped=plane(work,'shaped',n),base=plane(work,'base',n),spare=plane(work,'spare',n);
    let opaque=true;
    for(let i=0,j=0;j<n;i+=4,j++){if(p[i+3]<255)opaque=false;lum[j]=luma(p[i],p[i+1],p[i+2]);}
    const weight=opaque?lum:plane(work,'weight',n),carried=opaque?lum:plane(work,'carried',n),cover=opaque?lum:plane(work,'cover',n);
    if(!opaque)for(let i=3,j=0;j<n;i+=4,j++)weight[j]=p[i]/255;
    // The blurred brightness around each pixel, in `base`.
    const smooth=(source:Float32Array,sigma:number)=>{
      if(opaque){blur(source,base,spare,width,height,sigma);return;}
      for(let j=0;j<n;j++)carried[j]=source[j]*weight[j];
      blur(carried,base,spare,width,height,sigma);blur(weight,cover,spare,width,height,sigma);
      for(let j=0;j<n;j++)base[j]=cover[j]>1e-6?base[j]/cover[j]:source[j];
    };
    shaped.set(lum);
    // Clarity: local contrast in the midtones (negative softens), leaving blacks and whites alone.
    if(useClarity){
      smooth(lum,cs);const amount=clarity*.7;
      for(let j=0;j<n;j++){const y=lum[j],t=Math.min(1,y/255);shaped[j]=y+amount*4*t*(1-t)*(y-base[j]);}
    }
    // Sharpness: an unsharp mask on fine edges. The smallest differences (noise, skin, sky) are eased in.
    if(useSharpness){
      smooth(shaped,ss);const amount=sharpness*1.5;
      for(let j=0;j<n;j++){let d=shaped[j]-base[j];const size=Math.abs(d);if(size<3)d*=size/3;shaped[j]+=amount*d;}
    }
    for(let i=0,j=0;j<n;i+=4,j++){
      if(!p[i+3])continue;
      const change=shaped[j]-lum[j];
      if(change){p[i]+=change;p[i+1]+=change;p[i+2]+=change;}
    }
  }
  // Vignette: darkens (negative) or lightens (positive) towards the corners of the finished picture.
  const vignette=(a.vignette??0)/100;
  if(vignette){
    const across=new Float64Array(width);
    for(let col=0;col<width;col++){const u=(frame.x+col+.5)/frame.width*2-1;across[col]=u*u;}
    for(let row=0;row<height;row++){
      const v=(frame.y+row+.5)/frame.height*2-1,down=v*v,start=row*width*4;
      for(let col=0;col<width;col++){
        // Untouched inside 35% of the way from the centre to the corners.
        const r2=(across[col]+down)/2;
        if(r2<=.1225)continue;
        let m=(Math.sqrt(r2)-.35)/.65;if(m>1)m=1;
        const k=vignette*.7*m*m*(3-2*m),i=start+col*4;
        if(k<0){const f=1+k;p[i]*=f;p[i+1]*=f;p[i+2]*=f;}
        else{p[i]+=(255-p[i])*k;p[i+1]+=(255-p[i+1])*k;p[i+2]+=(255-p[i+2])*k;}
      }
    }
  }
  // Grain: fine monochrome noise sized to the photo, strongest in the midtones. Where a preview pixel
  // covers several grains they average out, so the noise is scaled down as it would be when shrinking.
  // Each grain is a point of a grid placed on the finished picture, smoothly blended between points.
  const grain=(a.grain??0)/100;
  if(grain){
    const cell=Math.max(1,frame.edge/1600)*frame.scale,strength=grain*22*Math.min(1,cell);
    const first=Math.floor((frame.x+.5)/cell),columns=Math.floor((frame.x+width-.5)/cell)-first+2;
    const index=new Int32Array(width),blend=new Float64Array(width),top=new Float64Array(columns),bottom=new Float64Array(columns);
    for(let col=0;col<width;col++){const x=(frame.x+col+.5)/cell,ix=Math.floor(x),f=x-ix;index[col]=ix-first;blend[col]=f*f*(3-2*f);}
    let lattice=Number.NaN;
    for(let row=0;row<height;row++){
      const y=(frame.y+row+.5)/cell,iy=Math.floor(y),f=y-iy,sy=f*f*(3-2*f),start=row*width*4;
      if(iy!==lattice){for(let c=0;c<columns;c++){top[c]=hash(first+c,iy);bottom[c]=hash(first+c,iy+1);}lattice=iy;}
      for(let col=0;col<width;col++){
        const i=start+col*4;
        if(!p[i+3])continue;
        const c=index[col],sx=blend[col],above=top[c]+(top[c+1]-top[c])*sx,below=bottom[c]+(bottom[c+1]-bottom[c])*sx;
        const t=luma(p[i],p[i+1],p[i+2])/255,d=(above+(below-above)*sy)*strength*(.45+2.2*t*(1-t));
        p[i]+=d;p[i+1]+=d;p[i+2]+=d;
      }
    }
  }
}
