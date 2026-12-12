import {cameraClockSQL,contentDateSQL} from '../src/lib/collection-query';
import {cameraInstant} from '../src/lib/photo-calendar';

type Position=[number,number,string];
type Positions=[Position|null,Position|null];
const invalid=()=>Object.assign(Error('Invalid photo time zone or page cursor. Refresh the list.'),{status:400});

function readPositions(cursor:string|null,context:string):Positions{
  if(cursor===null)return [null,null];
  try{
    const data=JSON.parse(decodeURIComponent(atob(cursor.replaceAll('-','+').replaceAll('_','/'))));
    if(data.context===context&&Array.isArray(data.positions)&&data.positions.length===2&&data.positions.every((p:unknown)=>
      p===null||Array.isArray(p)&&p.length===3&&Number.isFinite(p[0])&&Number.isFinite(p[1])&&typeof p[2]==='string'))return data.positions;
  }catch{/* Report the same validation error for malformed and mismatched cursors. */}
  throw invalid();
}

export function photoTimeZone(zone:string){
  let format:Intl.DateTimeFormat;
  try{
    if(zone.length>96)throw invalid();
    format=new Intl.DateTimeFormat('en-US',{timeZone:zone,timeZoneName:'longOffset'});
  }catch{throw invalid();}
  const offsetAt=(stamp:number)=>{
    const offset=format.formatToParts(stamp).find(part=>part.type==='timeZoneName')!.value;
    if(offset==='GMT')return 0;
    const [,sign,h,m,s]=/^GMT([+-])(\d{2}):(\d{2})(?::(\d{2}))?$/.exec(offset)!;
    return (sign==='-'?-1:1)*(Number(h)*3600+Number(m)*60+Number(s||0))*1000;
  };
  return {name:format.resolvedOptions().timeZone,offsetAt};
}

/** Fetch up to a page from each clock, then merge by actual instant. The two keysets
 * advance only past rows returned to the caller, including when one clock fills the page. */
export function photoPage(table:string,where:string,params:any[],url:URL,scope:string,limit:number,direction:string,hosted:boolean){
  const zone=url.searchParams.get('timeZone');
  if(!zone||zone==='UTC')return null;
  const {name,offsetAt}=photoTimeZone(zone);
  const context=JSON.stringify(['photo-clocks',scope,direction,name]);
  const positions=readPositions(url.searchParams.get('cursor'),context);
  const factor=direction==='asc'?1:-1,op=direction==='asc'?'>':'<';
  const args=[...params];
  const pages=positions.map((position,i)=>{
    const seek=position?` AND (photo_raw,created,id) ${op} (?,?,?)`:'';
    if(position)args.push(...position);
    args.push(limit+1);
    return `SELECT * FROM (SELECT * FROM visible WHERE photo_clock=${i}${seek} ORDER BY photo_raw ${direction},created ${direction},id ${direction} LIMIT ?)`;
  });
  const sql=`WITH visible AS (SELECT *,${contentDateSQL} AS photo_raw,CASE WHEN ${cameraClockSQL(hosted)} THEN 1 ELSE 0 END AS photo_clock
    FROM ${table} WHERE (${where})) ${pages.join(' UNION ALL ')} ORDER BY photo_clock,photo_raw ${direction},created ${direction},id ${direction}`;
  return {sql,params:args,finish(rows:any[]){
    const instants=rows.filter(row=>!row.photo_clock),photos=rows.filter(row=>row.photo_clock);
    const captureInstants=photos.map(row=>cameraInstant(row.photo_raw,offsetAt));
    let i=0,p=0;
    const items=[];
    while(items.length<limit&&(i<instants.length||p<photos.length)){
      const instant=instants[i],photo=photos[p];
      let useInstant=!photo;
      if(instant&&photo){
        // A skipped wall time and the first valid time after it share an instant.
        // Retain wall order there, then apply the usual upload-time and ID ties.
        const order=instant.photo_raw-captureInstants[p]||
          instant.photo_raw+offsetAt(instant.photo_raw)-photo.photo_raw||
          instant.created-photo.created||(instant.id<photo.id?-1:1);
        useInstant=order*factor<0;
      }
      const row=useInstant?instants[i++]:photos[p++];
      const {photo_clock,photo_raw,...item}=row;
      positions[photo_clock as 0|1]=[photo_raw,row.created,row.id];
      items.push(item);
    }
    const nextCursor=rows.length>items.length?btoa(encodeURIComponent(JSON.stringify({context,positions}))).replaceAll('+','-').replaceAll('/','_').replaceAll('=',''):null;
    return {items,limit,nextCursor};
  }};
}
