import type {DateGroup} from './media-presentation';

export const virtualGridThreshold=60;
export type GridNavigation<T>={scrollTarget:(id:string)=>number|undefined;entryAt:(pageY:number)=>T|undefined};
export type GridMetrics={columns:number;tile:number;gap:number;heading:number;groupGap:number};
type PhotoGroup<T>=DateGroup<T>&{top:number;gridTop:number;bottom:number;rows:number};
export type PinnedRow={key:string;row:number};

/** Offsets are relative to the grid. Only recompute when the data or dimensions change. */
export function photoGridLayout<T extends {id:string}>(groups:DateGroup<T>[],metrics:GridMetrics,headingHeights:ReadonlyMap<string,number>){
  const {columns,tile,gap,heading,groupGap}=metrics,pitch=tile+gap;
  let height=0;
  const sections:PhotoGroup<T>[]=groups.map((group,index)=>{
    const top=height+(index?groupGap:0),rows=Math.ceil(group.entries.length/columns);
    const gridTop=top+(group.key==='all'?0:headingHeights.get(group.key)??heading);
    height=gridTop+Math.max(0,rows*pitch-gap);
    return {...group,top,gridTop,bottom:height,rows};
  });
  const byKey=new Map(sections.map((group,index)=>[group.key,index]));
  function sectionAt(y:number){
    let lo=0,hi=sections.length-1;
    while(lo<hi){const mid=Math.ceil((lo+hi)/2);if(sections[mid].top<=y)lo=mid;else hi=mid-1;}
    return lo;
  }
  function rowAt(group:PhotoGroup<T>,y:number){return Math.max(0,Math.min(group.rows-1,Math.floor((y-group.gridTop)/pitch)));}
  function entryAt(y:number){
    const group=sections[sectionAt(y)];
    return group?.entries[rowAt(group,y)*columns];
  }
  function topFor(id:string){
    for(const group of sections){
      const index=group.entries.findIndex(entry=>entry.id===id);
      if(index>=0)return group.gridTop+Math.floor(index/columns)*pitch;
    }
  }
  function window(from:number,to:number,pins:(PinnedRow|undefined)[]){
    const rows=new Map<number,Set<number>>();
    for(let i=sectionAt(from);i<sections.length&&sections[i].top<=to;i++){
      const group=sections[i];if(group.bottom<from)continue;
      const visible=new Set<number>();
      for(let row=rowAt(group,from);row<=rowAt(group,to);row++)visible.add(row);
      rows.set(i,visible);
    }
    for(const pin of pins){
      if(!pin)continue;
      const i=byKey.get(pin.key);if(i===undefined)continue;
      const set=rows.get(i)??new Set<number>();if(pin.row>=0&&pin.row<sections[i].rows)set.add(pin.row);rows.set(i,set);
    }
    return [...rows].sort(([a],[b])=>a-b).map(([i,visible])=>({group:sections[i],rows:[...visible].sort((a,b)=>a-b)}));
  }
  return {height,pitch,columns,entryAt,topFor,window};
}
