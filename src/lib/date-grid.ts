export type MonthState='has'|'empty'|'unknown';
export type DateGrid={years:number[];months:Map<number,MonthState[]>};

const monthIndex=(stamp:number)=>{const date=new Date(stamp);return date.getFullYear()*12+date.getMonth();};

/** The server's `{month:'2026-11',count}` rows as month indexes, skipping anything malformed. */
export function knownMonths(rows:unknown):Set<number>|null{
  if(!Array.isArray(rows))return null;
  const months=new Set<number>();
  for(const row of rows){const match=/^(\d{4})-(\d{2})$/.exec(row?.month);if(match&&Number(row.count)>0)months.add(Number(match[1])*12+Number(match[2])-1);}
  return months;
}

export function dateGrid(stamps:number[],{now=Date.now(),hasMore=false,direction='desc',known=null,unindexed=false}:{now?:number;hasMore?:boolean;direction?:'asc'|'desc';known?:Set<number>|null;unindexed?:boolean}={}):DateGrid{
  const loaded=new Set(stamps.filter(Number.isFinite).map(monthIndex)),current=monthIndex(now);
  const indexes=[...loaded],newest=indexes.length?Math.max(...indexes):current,oldest=indexes.length?Math.min(...indexes):current;
  // Server counts cover the full feed. Device-only items can still be waiting on a local page.
  const unknown=(month:number)=>hasMore&&(!known||unindexed)&&(!indexes.length||(direction==='desc'?month<oldest:month>newest));
  if(known){
    const filled=new Set([...known,...loaded]),years=[...new Set([...filled,current].map(month=>Math.floor(month/12)))].sort((a,b)=>b-a);
    return{years,months:new Map(years.map(year=>[year,Array.from({length:12},(_,month):MonthState=>{const index=year*12+month;return filled.has(index)?'has':index>current?'empty':unknown(index)?'unknown':'empty';})]))};
  }
  const firstYear=Math.floor(Math.min(oldest,current)/12),lastYear=Math.floor(Math.max(newest,current)/12);
  const years:number[]=[],months=new Map<number,MonthState[]>();
  for(let year=lastYear;year>=firstYear;year--){
    years.push(year);
    months.set(year,Array.from({length:12},(_,month)=>{const index=year*12+month;return loaded.has(index)?'has':index>current?'empty':unknown(index)?'unknown':'empty';}));
  }
  return{years,months};
}

/** The day a month jump aims for: the month's last day when newest comes first, else its first. */
export function monthTarget(year:number,month:number,direction:'asc'|'desc'='desc'){
  const day=direction==='desc'?new Date(year,month+1,0).getDate():1;
  return `${year}-${String(month+1).padStart(2,'0')}-${String(day).padStart(2,'0')}`;
}
