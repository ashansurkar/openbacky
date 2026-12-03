import {readFileType,type FileTypeFilter} from './file-type-filter';

export function collectionFilters(url:URL){
  const name=(url.searchParams.get('filterName')||'').trim(),tag=url.searchParams.get('tag')||'',favourite=url.searchParams.get('favourite')==='1';
  const fail=()=>Object.assign(Error('Choose valid collection filters.'),{status:400});
  if(name.length>200||tag&&!/^[0-9a-f-]{36}$/.test(tag)||url.searchParams.has('favourite')&&!['0','1'].includes(url.searchParams.get('favourite')||''))throw fail();
  function day(key:string){const value=url.searchParams.get(key);if(!value)return null;if(!/^\d{4}-\d{2}-\d{2}$/.test(value))throw fail();const stamp=Date.parse(value+'T00:00:00Z');if(!Number.isFinite(stamp)||new Date(stamp).toISOString().slice(0,10)!==value)throw fail();return stamp;}
  const from=day('from'),to=day('to');if(from!==null&&to!==null&&from>to)throw fail();
  const requestedType=url.searchParams.get('fileType'),fileType=readFileType(requestedType);
  if(requestedType&&!fileType)throw fail();
  return{name,tag,favourite,from,to,...(fileType?{fileType}:{})};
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

export function hasCollectionFilters(url:URL){return['filterName','tag','favourite','from','to','fileType'].some(key=>url.searchParams.has(key));}

export function addCollectionFilters(params:URLSearchParams,{name,tag,favourite,from,to,uploaders,fileType}:{name:string;tag:string;favourite:boolean;from:string;to:string;uploaders?:string[];fileType?:FileTypeFilter}){
  if(name.trim())params.set('filterName',name.trim());
  if(tag)params.set('tag',tag);
  if(favourite)params.set('favourite','1');
  if(from)params.set('from',from);
  if(to)params.set('to',to);
  if(fileType)params.set('fileType',fileType);
  if(uploaders){params.delete('uploader');for(const key of [...new Set(uploaders)].sort())params.append('uploader',key);}
  return params;
}
