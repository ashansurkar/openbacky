/**
 * Section checkbox: a full section clears itself; otherwise it fills. A partly selected
 * section that cannot grow because the limit is reached clears instead, so its minus
 * deselects rather than repeating the limit warning.
 */
export function toggleSectionSelection(selected:ReadonlySet<string>,ids:string[],limit=Infinity){
  const next=new Set(selected);
  const full=ids.length>0&&ids.every(id=>next.has(id)),stuck=next.size>=limit&&ids.some(id=>next.has(id));
  if(full||stuck){for(const id of ids)next.delete(id);return{selected:next,limited:false};}
  for(const id of ids){if(next.size>=limit)break;next.add(id);}
  return{selected:next,limited:ids.some(id=>!next.has(id))};
}

/**
 * Long-press-and-drag selection: everything selected before the drag, plus the
 * loaded items from where the drag started to where the finger is now, up to the limit.
 */
export function dragSelection(base:ReadonlySet<string>,order:string[],anchor:string,current:string,limit=Infinity){
  const from=order.indexOf(anchor),to=order.indexOf(current),next=new Set(base);
  if(from<0||to<0)return{selected:next,limited:false};
  const range=order.slice(Math.min(from,to),Math.max(from,to)+1);
  // Grow outward from the anchor so the limit keeps the items nearest the finger's start.
  if(to<from)range.reverse();
  for(const id of range){if(next.size>=limit&&!next.has(id))break;next.add(id);}
  return{selected:next,limited:range.some(id=>!next.has(id))};
}
