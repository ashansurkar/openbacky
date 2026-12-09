/** Convert a camera wall clock to an instant. Prefer the earlier instant in an overlap.
 * Place skipped clock times at the transition so even cameras set in a DST gap sort monotonically. */
export function cameraInstant(wall:number,offsetAt:(instant:number)=>number){
  const before=offsetAt(wall-2*86400000),first=wall-before;
  if(offsetAt(first)===before)return first;
  const after=offsetAt(wall+2*86400000),last=wall-after;
  if(offsetAt(last)===after)return last;
  let lo=last,hi=first;
  while(hi-lo>1){const mid=lo+Math.floor((hi-lo)/2);if(offsetAt(mid)===before)lo=mid;else hi=mid;}
  return hi;
}
