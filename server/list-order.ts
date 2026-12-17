import {photoPage} from './photo-page';
import {contentDateSQL} from '../src/lib/collection-query';

/** The SQL each sort orders by. Inputs used as SQL are internal constants only. */
export function orderFields({album=false,fileSize=false}:{album?:boolean;fileSize?:boolean}={}):Record<string,string>{
  return album?{uploaded:'created',created:'created',name:'lower(title)',type:"'album'"}:{uploaded:'created',created:contentDateSQL,name:'lower(name)',type:"COALESCE(mime,kind)",...(fileSize?{size:'COALESCE(size,0)'}:{})};
}

/** Shared SQLite/D1 keyset ordering. Inputs used as SQL are internal constants only. */
export function orderedPage({table,where,params=[],url,scope,columns='*',album=false,links=false,foldersFirst=false,fileSize=table==='entries',photoRuntime}:{table:string;where:string;params?:any[];url:URL;scope:string;columns?:string;album?:boolean;links?:boolean;foldersFirst?:boolean;fileSize?:boolean;photoRuntime?:'hosted'|'self-hosted'}){
  const sort=url.searchParams.get('sort')||(links?'updated':'uploaded'),direction=url.searchParams.get('direction')||'desc',limit=Number(url.searchParams.get('limit')||100);
  // Undated legacy upload links come last in either direction. Keep cursor keys non-null.
  const unknown=direction==='asc'?Number.MAX_SAFE_INTEGER:0;
  const fields:Record<string,string>=links?{updated:`COALESCE(updated,created,${unknown})`,created:`COALESCE(created,${unknown})`,
    uploaded:`COALESCE(created,${unknown})`,name:'lower(name)'}:orderFields({album,fileSize});
  const fail=()=>Object.assign(Error('Invalid sorting or page cursor. Refresh the list.'),{status:400});
  if(!Object.hasOwn(fields,sort)||!['asc','desc'].includes(direction)||!Number.isInteger(limit)||limit<1||limit>200)throw fail();
  if(photoRuntime&&sort==='created'){
    const page=photoPage(table,where,params,url,scope,limit,direction,photoRuntime==='hosted');
    if(page)return page;
  }
  const uploadTie=sort==='created'&&!album&&!links,key=fields[sort],op=direction==='asc'?'>':'<',rank=foldersFirst?"CASE WHEN kind='folder' THEN 0 ELSE 1 END":null;
  const context=JSON.stringify([scope,sort,direction,...(foldersFirst?['folders-first']:[]),...(uploadTie?['upload-tie']:[])]);
  let cursor:any=null;
  if(url.searchParams.has('cursor'))try{cursor=JSON.parse(decodeURIComponent(atob(url.searchParams.get('cursor')!.replaceAll('-','+').replaceAll('_','/'))));if(cursor.context!==context||typeof cursor.id!=='string'||!['string','number'].includes(typeof cursor.value)||typeof cursor.value==='number'&&!Number.isFinite(cursor.value)||rank&&cursor.rank!==0&&cursor.rank!==1||uploadTie&&!Number.isFinite(cursor.uploaded))throw fail();}catch{throw fail();}
  const keys=uploadTie?[key,'created','id']:[key,'id'];
  const after=`(${keys.join(',')}) ${op} (${keys.map(()=>'?').join(',')})`;
  const seek=cursor?(rank?`AND (${rank}>? OR (${rank}=? AND ${after}))`:`AND ${after}`):'';
  const sql=`SELECT ${columns},${key} AS sort_value${uploadTie?',created AS sort_uploaded':''}${rank?`,${rank} AS folder_rank`:''} FROM ${table} WHERE (${where}) ${seek} ORDER BY ${rank?`${rank} ASC,`:''}${keys.map(column=>`${column} ${direction}`).join(',')} LIMIT ?`;
  const position=cursor?[...(rank?[cursor.rank,cursor.rank]:[]),cursor.value,...(uploadTie?[cursor.uploaded]:[]),cursor.id]:[];
  return{sql,params:[...params,...position,limit+1],finish(rows:any[]){const items=rows.slice(0,limit),last=items.at(-1);return{items:items.map(({sort_value,sort_uploaded,folder_rank,...item})=>item),limit,nextCursor:rows.length>limit?btoa(encodeURIComponent(JSON.stringify({context,value:last.sort_value,id:last.id,...(uploadTie?{uploaded:last.sort_uploaded}:{}),...(rank?{rank:last.folder_rank}:{})}))).replaceAll('+','-').replaceAll('/','_').replaceAll('=',''):null};}};
}
