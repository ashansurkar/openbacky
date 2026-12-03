// Where the phone shell gives way to the sidebar (docs/UI_UPGRADE_PLAN.md, Phase 9).
// Phones (up to 720px) use the bottom bar and the You page; tablets (720 to 1024px) a
// narrow rail with the bar's tabs, Inbox and You; desktops (1024px and up) the full
// sidebar with the You sections, the storage card and sign out. The ranges meet with
// no gap, so a fractional width (zoom, device pixel ratio) always matches exactly one.
export type ShellLayout='phone'|'tablet'|'desktop';

export const phoneMaxWidth=720,desktopMinWidth=1024;
export const phoneQuery=`(width <= ${phoneMaxWidth}px)`;
export const tabletQuery=`(${phoneMaxWidth}px < width < ${desktopMinWidth}px)`;
export const desktopQuery=`(width >= ${desktopMinWidth}px)`;

export function shellLayout(width:number):ShellLayout{
  return width<=phoneMaxWidth?'phone':width<desktopMinWidth?'tablet':'desktop';
}

/** Follows the layout as the window changes; returns a stop function. */
export function watchShellLayout(onChange:(layout:ShellLayout)=>void){
  const queries=[phoneQuery,desktopQuery].map(query=>matchMedia(query));
  const update=()=>onChange(queries[0].matches?'phone':queries[1].matches?'desktop':'tablet');
  update();
  for(const query of queries)query.addEventListener('change',update);
  return()=>{for(const query of queries)query.removeEventListener('change',update);};
}
