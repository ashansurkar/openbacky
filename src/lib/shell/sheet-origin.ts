// Container transform maths for Sheet: where the sheet's clip lands so it shrinks into
// (or grows out of) its origin. No DOM beyond rects, so Bun tests can cover it.
import type {MotionStyle} from '$lib/animation';

type Box={top:number;right:number;bottom:number;left:number;width:number;height:number};

/**
 * The clip that shows only the origin's box, relative to the sheet's untransformed box.
 * `sheet` is the sheet's rect as measured now, which includes its current `offsetY`
 * (a drag or the medium detent); clip-path applies before the transform, and the close
 * animates `y` back to 0, so the offset comes off first. Measure both rects at close time:
 * the origin is fixed to the viewport, so page scroll never moves it.
 */
export function originClip(origin:Box,sheet:Box,offsetY=0):MotionStyle|null{
  if(!origin.width||!sheet.width)return null;
  const top=sheet.top-offsetY,bottom=sheet.bottom-offsetY;
  return {clipTop:Math.max(0,origin.top-top),clipRight:Math.max(0,sheet.right-origin.right),clipBottom:Math.max(0,bottom-origin.bottom),clipLeft:Math.max(0,origin.left-sheet.left),clipRadius:Math.min(origin.width,origin.height)/2};
}

/**
 * Whether a sheet can grow out of, or shrink back into, an origin with this box: it must have a
 * size, be visible (a faded scroll rail's calendar is not) and overlap the viewport. Otherwise
 * the sheet slides in and out from the bottom edge instead.
 */
export function canMorph(origin:Box,viewport:{width:number;height:number},visible=true){
  return visible&&origin.width>0&&origin.height>0&&origin.right>0&&origin.bottom>0&&origin.left<viewport.width&&origin.top<viewport.height;
}

/** `canMorph` for a live element, measured now. */
export function morphableOrigin(origin:HTMLElement|null):origin is HTMLElement{
  if(!origin?.isConnected)return false;
  const visible=typeof origin.checkVisibility==='function'?origin.checkVisibility({opacityProperty:true,visibilityProperty:true}):true;
  return canMorph(origin.getBoundingClientRect(),{width:innerWidth,height:innerHeight},visible);
}

/**
 * While a sheet shrinks back into its origin, the origin stays on top so the sheet passes under
 * it, wherever the origin lives. A fixed layer (the Add blob's wrapper, a fixed bar) is raised
 * above the dialog layer. An origin in the page flow (View options, an album's Add, a tile) sits
 * in stacking contexts that cap it below the dialog, so an inert copy of it is laid over its box
 * above the dialog instead. Returns the undo; Sheet calls it when the close ends.
 */
export function keepOriginOnTop(origin:HTMLElement|null):()=>void{
  if(!origin)return()=>{};
  let layer:HTMLElement|null=origin;
  while(layer&&getComputedStyle(layer).position!=='fixed')layer=layer.parentElement;
  return layer?raise(layer):ghost(origin);
}

function raise(layer:HTMLElement){
  const previous=layer.style.zIndex;
  layer.style.zIndex='calc(var(--layer-dialog) + 1)';
  return()=>{layer.style.zIndex=previous;};
}

/** Root styles the copy must not take over: its own box and place come from the origin's rect. */
const ghostRoot:Record<string,string>={position:'fixed',inset:'auto',margin:'0',transform:'none',translate:'none',scale:'none',rotate:'none',transition:'none',animation:'none','z-index':'calc(var(--layer-dialog) + 1)','pointer-events':'none','box-sizing':'border-box'};

function ghost(origin:HTMLElement){
  const box=origin.getBoundingClientRect(),copy=origin.cloneNode(true) as HTMLElement;
  // The copy leaves the origin's ancestors, so their scoped rules no longer reach it: it takes
  // every computed style with it, element by element.
  const sources=[origin,...origin.querySelectorAll<Element>('*')],copies=[copy,...copy.querySelectorAll<Element>('*')];
  sources.forEach((source,index)=>{
    const target=copies[index] as HTMLElement|SVGElement|undefined,style=getComputedStyle(source);
    if(!target?.style)return;
    for(let at=0;at<style.length;at++){const name=style[at];target.style.setProperty(name,style.getPropertyValue(name));}
    target.removeAttribute('id');
  });
  for(const [name,value] of Object.entries(ghostRoot))copy.style.setProperty(name,value);
  copy.style.left=box.left+'px';copy.style.top=box.top+'px';copy.style.width=box.width+'px';copy.style.height=box.height+'px';
  copy.setAttribute('aria-hidden','true');copy.setAttribute('data-sheet-origin-ghost','');copy.inert=true;
  document.body.append(copy);
  return()=>copy.remove();
}
