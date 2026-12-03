// Sheets inside the photo and video viewer (Details, More, Playback). The outer
// element enters and leaves through `presence`; an inner `.viewer-sheet-panel`
// carries the detent offset, so the two moves never share one transform. Only
// elements marked `data-sheet-handle` start a drag, so sheet bodies keep scrolling.
// An open sheet is the top layer for Android Back, so Back closes it before the viewer.
import {drag,nearestDetent,presence,present,SpringValue} from './animation';
import {registerBackLayer} from './native-back-navigation';

export type ViewerSheetOptions={
  open:boolean;
  /** Called when a drag, the scrim or Android Back dismisses the sheet; the owner sets `open` to false. */
  onClose:()=>void;
  /** A tall sheet opens at a medium height and can be dragged to full height. */
  tall?:boolean;
  /** 0 when closed, 1 at the opening height; `animate` is false while following a finger. */
  onLift?:(progress:number,animate:boolean)=>void;
};

const focusable='button:not(:disabled),input:not(:disabled),select:not(:disabled),textarea:not(:disabled),a[href],[tabindex]:not([tabindex="-1"])';

/** Keeps Tab inside `root`, skipping inert and hidden controls. */
export function trapWithin(event:KeyboardEvent,root:HTMLElement){
  if(event.key!=='Tab')return;
  const nodes=[...root.querySelectorAll<HTMLElement>(focusable)].filter(node=>!node.closest('[inert]')&&node.getClientRects().length>0);
  const first=nodes[0],last=nodes.at(-1);
  if(!first)return;
  if(!root.contains(document.activeElement)){event.preventDefault();first.focus();}
  else if(event.shiftKey&&document.activeElement===first){event.preventDefault();last?.focus();}
  else if(!event.shiftKey&&document.activeElement===last){event.preventDefault();first.focus();}
}

export function viewerSheet(node:HTMLElement,initial:ViewerSheetOptions){
  let options=initial,shown=false,restore:HTMLElement|null=null,releaseBack:(()=>void)|undefined;
  const panel=node.querySelector<HTMLElement>('.viewer-sheet-panel')!;
  presence(node,'sheet');
  const height=()=>panel.offsetHeight||(options.tall?innerHeight-64:innerHeight);
  // A tall sheet rests with about 58% of the window showing; the full height is one drag away.
  const medium=()=>options.tall?Math.max(0,height()-Math.round(innerHeight*.58)):0;
  const progress=(y:number)=>Math.max(0,Math.min(1,1-(y-medium())/Math.max(1,height()-medium())));
  const offset=new SpringValue({y:0},({y})=>{panel.style.transform=y?`translate3d(0,${y}px,0)`:'';},'space');
  const settle=(y:number,velocity=0)=>{options.onLift?.(progress(y),true);return offset.to({y},{velocity:{y:velocity}});};
  const stops:(()=>void)[]=[];
  for(const handle of node.querySelectorAll<HTMLElement>('[data-sheet-handle]'))stops.push(drag(handle,{
    axis:'y',
    origin:()=>({x:0,y:offset.value.y}),
    bounds:()=>({minY:0}),
    accept:event=>!(event.target as Element).closest('button:not([data-sheet-handle]),a,input'),
    move:({y})=>{offset.jump({y});options.onLift?.(progress(y),false);},
    end:({y,vy,cancelled})=>{
      const closed=height(),target=cancelled?offset.value.y<medium()/2?0:medium():nearestDetent(options.tall?[0,medium(),closed]:[0,closed],y,vy);
      if(target>=closed){void settle(closed,vy);options.onClose();}
      else void settle(target,vy);
    },
  }));
  // Scrolling a resting tall sheet's body brings it to full height so nothing stays below the fold.
  const body=node.querySelector<HTMLElement>('.viewer-sheet-body');
  const expand=()=>{if(options.tall&&body&&body.scrollTop>4&&offset.value.y>0&&!offset.animating)void settle(0);};
  body?.addEventListener('scroll',expand,{passive:true});

  function apply(open:boolean){
    if(open===shown)return;
    shown=open;
    releaseBack?.();releaseBack=open?registerBackLayer(()=>options.onClose()):undefined;
    if(open){
      // WebKit does not focus a clicked button, so fall back to the control that names this sheet.
      const active=document.activeElement;
      restore=active instanceof HTMLElement&&!node.contains(active)&&active.matches('button,a[href],input,select,textarea')?active:node.id?document.querySelector<HTMLElement>(`[aria-controls="${CSS.escape(node.id)}"]`):null;
      // A closed sheet has no layout yet; tall panels are sized from the window, so the estimate holds.
      offset.jump({y:medium()});
      void present(node,true);
      options.onLift?.(1,true);
      requestAnimationFrame(()=>{
        if(!shown)return;
        if(!offset.animating)offset.jump({y:medium()});
        if(body)body.scrollTop=0;
        (node.querySelector<HTMLElement>('[data-sheet-focus]')||panel).focus({preventScroll:true});
      });
    }else{
      options.onLift?.(0,true);
      void present(node,false).then(settled=>{if(settled&&!shown)offset.jump({y:0});});
      // Return focus to whatever opened the sheet, unless the viewer has moved it elsewhere on purpose.
      // It waits a frame: the opener sits in a region that is inert until this update lands.
      const target=restore;restore=null;
      requestAnimationFrame(()=>{const active=document.activeElement;if(!shown&&target?.isConnected&&(!active||active===document.body||node.contains(active)))target.focus({preventScroll:true});});
    }
  }
  apply(initial.open);
  return{
    update(next:ViewerSheetOptions){options=next;apply(next.open);},
    destroy(){releaseBack?.();for(const stop of stops)stop();body?.removeEventListener('scroll',expand);offset.stop();}
  };
}
