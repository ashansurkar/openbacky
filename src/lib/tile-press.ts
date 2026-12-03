// A tile's touch press (docs/UI_UPGRADE_PLAN.md, "Thumbnail rule"), kept free of the DOM so
// Bun tests can drive it. Holding a tile for `holdDelay` enters selection and selects it at
// once; releasing keeps selection on and never opens the viewer, even when Android sends a
// pointercancel or a late click instead of a pointerup. A held finger that moves drags across
// tiles. While selecting, a mostly sideways start drags at once and a vertical one scrolls.

import {dragSelectIntent,type Point} from './drag-select';

export type TilePressState={selectable:boolean;selectionMode:boolean;canDrag:boolean;hasMore:boolean};
export type TilePressEvent={x:number;y:number;pointerType:string;button:number};

export function createTilePress({state,onPressing,onHold,onMore,onDrag,holdDelay=450,slop=10,schedule=setTimeout,unschedule=clearTimeout}:{
  state:()=>TilePressState;
  /** The press-in visual: true from the finger down until it lifts or scrolls. */
  onPressing:(value:boolean)=>void;
  /** A hold outside selection: select this tile, which enters selection mode. */
  onHold:()=>void;
  /** A hold and release on a tile that cannot be selected but has an action sheet. */
  onMore:()=>void;
  onDrag:(phase:'start'|'move'|'end',point:Point)=>void;
  holdDelay?:number;slop?:number;
  schedule?:(run:()=>void,ms:number)=>unknown;unschedule?:(timer:any)=>void;
}){
  let press:{timer:unknown;x:number;y:number;held:boolean;dragging:boolean}|null=null,skipOpen=false;
  function clear(){if(!press)return;unschedule(press.timer);press=null;onPressing(false);}
  return{
    get held(){return !!press?.held;},
    get dragging(){return !!press?.dragging;},
    down(event:TilePressEvent){
      // A held press that got no click afterwards (Android often sends none) must not swallow this tap.
      skipOpen=false;
      const {selectable,selectionMode,canDrag,hasMore}=state();
      if(event.button!==0||event.pointerType==='mouse'||!selectable&&!hasMore)return;
      if(selectionMode&&!canDrag)return;
      clear();
      const current={timer:undefined as unknown,x:event.x,y:event.y,held:false,dragging:false};press=current;
      if(!selectionMode)onPressing(true);
      current.timer=schedule(()=>{
        if(press!==current)return;
        current.held=true;
        const now=state();
        // The click (or none) that follows this hold is not a tap.
        if(!now.selectionMode&&now.selectable){skipOpen=true;onHold();}
      },holdDelay);
    },
    move(event:{x:number;y:number}){
      if(!press)return;
      const dx=event.x-press.x,dy=event.y-press.y,moved=Math.hypot(dx,dy),{selectionMode,canDrag}=state();
      if(!press.held){
        const intent=selectionMode&&canDrag?dragSelectIntent(dx,dy,slop):moved>slop?'scroll':'pending';
        if(intent==='pending')return;
        if(intent==='scroll'){clear();return;}
        unschedule(press.timer);press.held=true;
      }
      if(!canDrag)return;
      const point={x:event.x,y:event.y};
      if(!press.dragging&&moved>slop){press.dragging=true;onPressing(false);skipOpen=true;onDrag('start',point);}
      if(press.dragging)onDrag('move',point);
    },
    up(event:{x:number;y:number}){
      const current=press;clear();
      if(!current?.held)return;
      if(current.dragging){onDrag('end',{x:event.x,y:event.y});return;}
      const {selectable,selectionMode,hasMore}=state();
      if(!selectable&&hasMore&&!selectionMode){skipOpen=true;onMore();}
    },
    cancel(){
      const current=press;clear();
      if(current?.held)skipOpen=true;
      if(current?.dragging)onDrag('end',{x:current.x,y:current.y});
    },
    /** Whether a click should act (open, or toggle while selecting); false right after a hold or drag. */
    click(){if(skipOpen){skipOpen=false;return false;}return true;},
    dispose(){const current=press;clear();if(current?.dragging)onDrag('end',{x:current.x,y:current.y});},
  };
}
