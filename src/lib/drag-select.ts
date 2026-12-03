// Drag to select across tiles while selecting (docs/UI_UPGRADE_PLAN.md, "Thumbnail rule").
// A press that moves mostly sideways first starts selecting at once; one that moves mostly
// up or down is left to scroll. Once selecting, the finger can go up and down across rows,
// and holding it near the top or bottom edge scrolls the page under it.

import {dragSelection} from './section-selection';

export type Point={x:number;y:number};

/** What a press that has moved (dx, dy) should become. */
export function dragSelectIntent(dx:number,dy:number,slop=10):'pending'|'select'|'scroll'{
  if(Math.hypot(dx,dy)<slop)return 'pending';
  return Math.abs(dx)>Math.abs(dy)?'select':'scroll';
}

/** How tall the auto-scroll zone is at each edge of a scroller `height` px tall. */
export const edgeSize=(height:number)=>Math.max(56,Math.min(140,height*.15));

/**
 * Auto-scroll speed in px/s for a finger at `y` in a scroller showing `top` to `bottom`:
 * negative near the top, positive near the bottom, zero in between. It eases in, so the
 * page creeps at the zone's inner edge and reaches `max` at the screen edge or beyond.
 */
export function edgeScrollSpeed(y:number,top:number,bottom:number,max=1200){
  const edge=edgeSize(bottom-top),depth=(value:number)=>Math.min(1,Math.max(0,value/edge))**2;
  if(y<top+edge)return -max*depth(top+edge-y);
  if(y>bottom-edge)return max*depth(y-(bottom-edge));
  return 0;
}

/** Fixed and sticky chrome that covers the grid: the edge zones start where it ends. */
export const edgeObstacles='.app-page-header.shell-header,.selection-bar,.shell-bar-dock,.bulk-bar';

/**
 * The part of `view` that shows content: bars in its top half push the top down, bars in its
 * bottom half pull the bottom up, so the auto-scroll zone never sits under a bar. Boxes outside
 * the view (a bar slid away) are ignored; a band under 120px falls back to the whole view.
 */
export function visibleBand(view:{top:number;bottom:number},boxes:{top:number;bottom:number}[]){
  let {top,bottom}=view;const middle=(view.top+view.bottom)/2;
  for(const box of boxes){
    if(box.bottom<=view.top||box.top>=view.bottom||box.bottom<=box.top)continue;
    if((box.top+box.bottom)/2<middle)top=Math.max(top,box.bottom);else bottom=Math.min(bottom,box.top);
  }
  return bottom-top>=120?{top,bottom}:view;
}

/**
 * Marks the document while a drag-select runs, so the selection bars step aside and the scroll
 * rail stops taking touches. Returns the undo; the last drag to end clears the mark.
 */
let dragSelects=0;
export function markDragSelecting(){
  dragSelects++;document.documentElement.dataset.dragSelecting='';
  let done=false;
  return()=>{if(done)return;done=true;dragSelects=Math.max(0,dragSelects-1);if(!dragSelects)delete document.documentElement.dataset.dragSelecting;};
}

/** The nearest scrolling ancestor, or null for the page itself. */
export function scrollParent(node:Element|null):HTMLElement|null{
  for(let current=node?.parentElement;current&&current!==document.body&&current!==document.documentElement;current=current.parentElement){
    const overflow=getComputedStyle(current).overflowY;
    if((overflow==='auto'||overflow==='scroll')&&current.scrollHeight>current.clientHeight)return current;
  }
  return null;
}

/**
 * Auto-scroll while drag-selecting. `move` passes the latest finger point; each frame near an
 * edge scrolls and calls `onScroll(point)` so the item now under the still finger gets selected.
 */
export function createEdgeScroll(onScroll:(point:Point)=>void){
  let frame:number|undefined,point:Point|null=null,scroller:HTMLElement|null=null,last=0;
  const view=()=>{
    const box=scroller?.getBoundingClientRect(),whole={top:Math.max(0,box?.top??0),bottom:Math.min(innerHeight,box?.bottom??innerHeight)};
    return visibleBand(whole,Array.from(document.querySelectorAll<HTMLElement>(edgeObstacles)).filter(node=>Number(getComputedStyle(node).opacity)>.1).map(node=>node.getBoundingClientRect()));
  };
  const step=(time:number)=>{
    frame=undefined;if(!point)return;
    const {top,bottom}=view(),speed=edgeScrollSpeed(point.y,top,bottom);
    if(speed){
      const elapsed=last?Math.min(48,time-last):16,distance=speed*elapsed/1000;last=time;
      if(scroller)scroller.scrollTop+=distance;else scrollBy(0,distance);
      onScroll(point);
    }else last=0;
    frame=requestAnimationFrame(step);
  };
  return{
    start(from:Element,at:Point){scroller=scrollParent(from);point=at;last=0;if(frame===undefined)frame=requestAnimationFrame(step);},
    move(at:Point){point=at;},
    stop(){point=null;if(frame!==undefined)cancelAnimationFrame(frame);frame=undefined;},
  };
}

/**
 * The tile under the finger. Near the edges the finger often rests on a fixed bar (the header
 * or the selection bar); then the nearest tile just above or below it counts.
 */
export function tileAt(point:Point,selector:string,reach=160){
  for(let offset=0;offset<=reach;offset+=16)for(const sign of offset?[-1,1]:[1]){
    const y=Math.max(0,Math.min(innerHeight-1,point.y+sign*offset));
    const tile=document.elementFromPoint(point.x,y)?.closest<HTMLElement>(selector);
    if(tile)return tile;
  }
  return null;
}

/**
 * A MediaCard `onDragSelect` handler for a grid: everything selected before the drag, plus the
 * items in `order()` from the drag's first tile to the tile under the finger, up to `limit`.
 */
export function mediaDragSelect({order,selected,apply,limit,onLimit,start}:{order:()=>string[];selected:()=>ReadonlySet<string>;apply:(next:Set<string>)=>void;limit?:number;onLimit?:()=>void;start?:()=>void}){
  let anchor='',base=new Set<string>();
  return (phase:'start'|'move'|'end',entry:{id:string},point:Point)=>{
    if(phase==='start'){if(!order().includes(entry.id))return;anchor=entry.id;base=new Set(selected());base.delete(entry.id);start?.();}
    if(!anchor)return;
    if(phase==='end'){anchor='';return;}
    const ids=order(),over=tileAt(point,'.media-card[data-entry-id]')?.dataset.entryId;
    const result=dragSelection(base,ids,anchor,over&&ids.includes(over)?over:anchor,limit);
    apply(result.selected);if(result.limited)onLimit?.();
  };
}
