// The scroll rail's month bubble: what it says, and whether a press on it was a tap
// (open Jump to a date) or the start of a scrub.

/** A press that moves this far, in CSS pixels, scrubs instead of tapping. */
export const tapSlop=10;

/** Once a press has moved past the slop it stays a drag, even if it comes back. */
export function pressKind(start:{x:number;y:number},at:{x:number;y:number},dragging=false):'tap'|'drag'{
  return dragging||Math.hypot(at.x-start.x,at.y-start.y)>tapSlop?'drag':'tap';
}

/** The stamp of the section at `marker` (a page offset): the last item starting at or above it. */
export function stampAt(points:{top:number;stamp:number}[],marker:number){
  let current=points[0];
  for(const point of points){if(point.top>marker)break;current=point;}
  return current?.stamp;
}

/** "Jul 2026" for the section at the top. With Recently added the stamps are dates added, so the
 *  month is the one the items were added in. */
export function bubbleLabel(stamp:number|undefined,{format=new Intl.DateTimeFormat(undefined,{month:'short',year:'numeric'})}:{format?:Intl.DateTimeFormat}={}){
  if(stamp===undefined||!Number.isFinite(stamp))return {text:'',name:'Jump to a date'};
  const month=format.format(stamp);
  return {text:month,name:'Jump to a date, currently '+month};
}
