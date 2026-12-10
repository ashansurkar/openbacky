// Photo zoom maths and tap timing for MediaViewer. No DOM, so Bun tests cover it.
// The picture's transform is translate(x, y) scale(s) about the centre of its box.

export type Zoom={scale:number;x:number;y:number};
export type Point={x:number;y:number};
export const minZoom=1,maxZoom=4,doubleTapZoom=2.5;
/** The scales a zoom may settle at. The viewer uses 1 to 4; the photo editor goes up to twice 100%. */
export type ZoomLimits={min:number;max:number};
const viewerLimits:ZoomLimits={min:minZoom,max:maxZoom};

/** A wheel movement in pixels, whatever unit the browser reports (Firefox often reports lines). */
export const wheelPixels=(delta:number,mode:number,page:number)=>mode===1?delta*16:mode===2?delta*page:delta;
/** The zoom factor for a Ctrl or Cmd wheel or a trackpad pinch: about a quarter per mouse notch, capped per event. */
export const wheelZoom=(pixels:number)=>2**(-Math.max(-120,Math.min(120,pixels))/240);

/** How far a picture of `size` px can pan at `scale` before an edge comes inside the box. */
export const panLimit=(size:number,scale:number)=>Math.max(0,size*(scale-1)/2);

/** The zoom kept inside its limits (1 to 4 unless given) with pans that keep the picture covering its box. */
export function clampZoom(zoom:Zoom,box:{width:number;height:number},limits=viewerLimits):Zoom{
  const scale=Math.min(limits.max,Math.max(limits.min,zoom.scale)),lx=panLimit(box.width,scale),ly=panLimit(box.height,scale);
  return scale===1?{scale,x:0,y:0}:{scale,x:Math.max(-lx,Math.min(lx,zoom.x)),y:Math.max(-ly,Math.min(ly,zoom.y))};
}

/** Zooms to `scale` keeping the picture point under `point` (relative to the box centre) where it is. */
export function zoomAt(zoom:Zoom,scale:number,point:Point):Zoom{
  const qx=(point.x-zoom.x)/zoom.scale,qy=(point.y-zoom.y)/zoom.scale;
  return {scale,x:point.x-scale*qx,y:point.y-scale*qy};
}

/**
 * Pinch that tracks both fingers 1:1: the picture point first under the fingers' midpoint stays
 * under it as they spread and move. Points are relative to the box centre. Past the limits the
 * scale resists (a soft rubber band); the release springs it back with `clampZoom`.
 */
export function pinchZoom(start:Zoom,startMid:Point,startDistance:number,mid:Point,distance:number,limits=viewerLimits):Zoom{
  let scale=start.scale*(startDistance>0?distance/startDistance:1);
  if(scale<limits.min)scale=limits.min-(limits.min-scale)*.35;
  else if(scale>limits.max)scale=limits.max+(scale-limits.max)*.35;
  const qx=(startMid.x-start.x)/start.scale,qy=(startMid.y-start.y)/start.scale;
  return {scale,x:mid.x-scale*qx,y:mid.y-scale*qy};
}

/** Double tap: zoom to about 2.5x around the tapped point, or back to fit when zoomed. */
export function toggleZoomAt(zoom:Zoom,point:Point,box:{width:number;height:number}):Zoom{
  return zoom.scale>1.01?{scale:1,x:0,y:0}:clampZoom(zoomAt({scale:1,x:0,y:0},doubleTapZoom,point),box);
}

type Timers={now:()=>number;set:(run:()=>void,ms:number)=>unknown;clear:(handle:unknown)=>void};
/**
 * Tells a single tap from a double tap. The single tap waits only for the short window
 * (it shows or hides the controls); a second tap close by inside it cancels that and is a
 * double tap. A tap too far away starts a new pair.
 */
export function createTapRouter(onSingle:(point:Point)=>void,onDouble:(point:Point)=>void,{window=250,slop=40,timers}:{window?:number;slop?:number;timers?:Timers}={}){
  const clock:Timers=timers??{now:()=>performance.now(),set:(run,ms)=>setTimeout(run,ms),clear:handle=>clearTimeout(handle as ReturnType<typeof setTimeout>)};
  let last:{at:number;point:Point}|null=null,pending:unknown;
  const cancel=()=>{if(pending!==undefined)clock.clear(pending);pending=undefined;last=null;};
  return {
    tap(point:Point){
      const at=clock.now();
      if(last&&at-last.at<=window&&Math.hypot(point.x-last.point.x,point.y-last.point.y)<=slop){cancel();onDouble(point);return 'double' as const;}
      cancel();last={at,point};
      pending=clock.set(()=>{pending=undefined;last=null;onSingle(point);},window);
      return 'single' as const;
    },
    /** Forget a waiting tap, such as when a drag or pinch starts. */
    cancel,
  };
}
