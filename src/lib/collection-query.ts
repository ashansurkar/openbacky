import {imageNameSQL} from '../../media-container/media-types';
import {readFileType,type FileTypeFilter} from './file-type-filter';

export function collectionFilters(url:URL,media=url.searchParams.get('view')==='media'){
  const name=(url.searchParams.get('filterName')||'').trim(),tag=url.searchParams.get('tag')||'',favourite=url.searchParams.get('favourite')==='1';
  const fail=()=>Object.assign(Error('Choose valid collection filters.'),{status:400});
  if(name.length>200||tag&&!/^[0-9a-f-]{36}$/.test(tag)||url.searchParams.has('favourite')&&!['0','1'].includes(url.searchParams.get('favourite')||''))throw fail();
  function day(key:string){const value=url.searchParams.get(key);if(!value)return null;if(!/^\d{4}-\d{2}-\d{2}$/.test(value))throw fail();const stamp=Date.parse(value+'T00:00:00Z');if(!Number.isFinite(stamp)||new Date(stamp).toISOString().slice(0,10)!==value)throw fail();return stamp;}
  const from=day('from'),to=day('to');if(from!==null&&to!==null&&from>to)throw fail();
  const requestedType=url.searchParams.get('fileType'),fileType=readFileType(requestedType);
  if(requestedType&&!fileType)throw fail();
  const offset=(key:string)=>{const minutes=Number(url.searchParams.get(key)||0);if(!Number.isInteger(minutes)||Math.abs(minutes)>840)throw fail();return minutes*60000;};
  const takenFrom=media?day('takenFrom'):null,takenTo=media?day('takenTo'):null;
  if(takenFrom!==null&&takenTo!==null&&takenFrom>takenTo)throw fail();
  const taken=takenFrom!==null||takenTo!==null?{from:takenFrom,to:takenTo,fromOffset:offset('takenFromOffset'),untilOffset:offset('takenUntilOffset')}:null;
  return{name,tag,favourite,from:from!==null&&media?from+offset('fromOffset'):from,to:to!==null&&media?to+offset('untilOffset'):to,...(taken?{taken}:{}),...(fileType?{fileType}:{})};
}

// Hosted Photos recognizes MIME types; the self-hosted previewer also recognizes image filenames.
export function cameraClockSQL(hosted:boolean){
  const image="mime LIKE 'image/%'";
  return "capture_time IS NOT NULL AND "+(hosted?image:"("+image+" OR ("+imageNameSQL+"))");
}

export const contentDateSQL='COALESCE(capture_time,created)';

/** EXIF image dates hold wall-clock fields. Other times are instants, bounded by the viewer's local midnight. */
export function libraryDateConditions(filters:ReturnType<typeof collectionFilters>,where:string[],params:unknown[],hosted=false){
  if(filters.from!==null){where.push('created>=?');params.push(filters.from);}
  if(filters.to!==null){where.push('created<?');params.push(filters.to+86400000);}
  takenDateConditions(filters,where,params,hosted);
}

/** Date taken alone, for album pages, which bound Date added themselves. Columns are unprefixed, so the FROM must be one table or subquery. */
export function takenDateConditions(filters:ReturnType<typeof collectionFilters>,where:string[],params:unknown[],hosted=false){
  if(!filters.taken)return;
  function captureBound(op:string,day:number,offset:number){
    if(offset){
      where.push(`${contentDateSQL}${op}(CASE WHEN ${cameraClockSQL(hosted)} THEN ? ELSE ? END)`);
      params.push(day,day+offset);
    }else{where.push(contentDateSQL+op+'?');params.push(day);}
  }
  const {from,to,fromOffset,untilOffset}=filters.taken;
  if(from!==null)captureBound('>=',from,fromOffset);
  if(to!==null)captureBound('<',to+86400000,untilOffset);
}

export function localDateBounds(from:string,to:string){
  const start=from?new Date(from+'T00:00:00'):undefined,end=to?new Date(to+'T00:00:00'):undefined;
  if(end)end.setDate(end.getDate()+1);
  return{from:start?.getTime(),until:end?.getTime()};
}

/** Album candidates opt in to members with `include=in-album`; other include values fail. */
export function albumCandidatesInAlbum(url:URL){
  const include=url.searchParams.get('include');
  if(include!==null&&include!=='in-album')throw Object.assign(Error('Choose a valid include option.'),{status:400});
  return include==='in-album';
}

/** Album candidates narrow to one storage with `connector=managed` or a connector id; absent or `all` keeps every storage. */
export function albumCandidatesConnector(url:URL){
  const value=url.searchParams.get('connector');
  if(value===null||value==='all')return null;
  if(value==='managed'||/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(value))return value;
  throw Object.assign(Error('Choose a valid storage location.'),{status:400});
}

/** The caller's own favourites and one storage, as SQL over `entries`; the caller checks a connector id is theirs first. */
export function albumCandidateFilterSQL(actorId:string,favourite:boolean,connector:string|null){
  const where:string[]=[],params:any[]=[];
  if(favourite){where.push('EXISTS(SELECT 1 FROM entry_favourites f WHERE f.user_id=? AND f.entry_id=entries.id)');params.push(actorId);}
  if(connector==='managed')where.push('connector_id IS NULL');
  else if(connector){where.push('connector_id=?');params.push(connector);}
  return{where,params};
}

export function hasCollectionFilters(url:URL){return['filterName','tag','favourite','from','to','takenFrom','takenTo','fileType'].some(key=>url.searchParams.has(key));}

/** `takenOffsets` sends the viewer's local-midnight offsets for Date taken outside the Photos view (album pages). */
export function addCollectionFilters(params:URLSearchParams,{name,tag,favourite,from,to,takenFrom='',takenTo='',uploaders,fileType}:{name:string;tag:string;favourite:boolean;from:string;to:string;takenFrom?:string;takenTo?:string;uploaders?:string[];fileType?:FileTypeFilter},{takenOffsets=false}:{takenOffsets?:boolean}={}){
  if(name.trim())params.set('filterName',name.trim());
  if(tag)params.set('tag',tag);
  if(favourite)params.set('favourite','1');
  if(from)params.set('from',from);
  if(to)params.set('to',to);
  if(takenFrom)params.set('takenFrom',takenFrom);
  if(takenTo)params.set('takenTo',takenTo);
  const media=params.get('view')==='media';
  if(media&&params.get('sort')==='created')params.set('timeZone',Intl.DateTimeFormat().resolvedOptions().timeZone||'UTC');
  for(const [start,end,startKey,endKey,local] of [[from,to,'fromOffset','untilOffset',media],[takenFrom,takenTo,'takenFromOffset','takenUntilOffset',media||takenOffsets]] as const){
    if(local){
      const bounds=localDateBounds(start,end);
      if(bounds.from!==undefined)params.set(startKey,String((bounds.from-Date.parse(start))/60000));
      if(bounds.until!==undefined)params.set(endKey,String((bounds.until-Date.parse(end)-86400000)/60000));
    }
  }
  if(fileType)params.set('fileType',fileType);
  if(uploaders){params.delete('uploader');for(const key of [...new Set(uploaders)].sort())params.append('uploader',key);}
  return params;
}
