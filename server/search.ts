import type {OrganizationDB} from './organization';
import {documentFilesSQL} from '../src/lib/document-files';
const fail=(message:string)=>Object.assign(Error(message),{status:400});
/** Search is disposable metadata. Every result is joined to current authorization. */
export function searchQuery(url:URL,actor:{id:string;household_id?:string}){
  const q=(url.searchParams.get('q')||'').trim().replace(/[A-Z]/g,c=>c.toLowerCase()),type=url.searchParams.get('type')||'all',favourite=url.searchParams.get('favourite')||'',album=url.searchParams.get('album')||'',tag=url.searchParams.get('tag')||'',contributor=url.searchParams.get('contributor')||'';
  const limit=Number(url.searchParams.get('limit')||50);if(!Number.isInteger(limit)||limit<1||limit>100)throw fail('Choose a page size from 1 to 100.');
  if(q&&(q.length<3||q.length>100))throw fail('Search with 3–100 characters, or use filters.');if(!['all','image','video','pdf','documents'].includes(type))throw fail('Choose a supported media type.');if(favourite&&!['1'].includes(favourite))throw fail('Choose a supported favourite filter.');
  const date=(key:string)=>{const text=url.searchParams.get(key);if(!text)return null;const value=Date.parse(text+'T00:00:00Z');if(!/^\d{4}-\d{2}-\d{2}$/.test(text)||!Number.isFinite(value)||new Date(value).toISOString().slice(0,10)!==text)throw fail('Choose a valid date.');return value;};
  const from=date('from'),to=date('to');if(from!==null&&to!==null&&from>to)throw fail('The end date must follow the start date.');
  const scope=JSON.stringify([actor.id,q,type,favourite,album,tag,contributor,from,to]);let after=0;
  try{const value=url.searchParams.get('cursor');if(value){const decoded=JSON.parse(decodeURIComponent(atob(value)));if(decoded.scope!==scope||!Number.isSafeInteger(decoded.after)||decoded.after<0)throw Error();after=decoded.after;}}catch{throw fail('This search cursor is invalid. Refresh the results.');}
  const values:any[]=[];const bind=(value:any)=>{values.push(value);return '?';};
  const albumAccess=(alias:string)=>`${alias}.owner IN (SELECT id FROM users WHERE disabled=0) AND (${alias}.owner=${bind(actor.id)} OR EXISTS(SELECT 1 FROM album_grants g WHERE g.album_id=${alias}.id AND g.user_id=${bind(actor.id)}))`;
  const matching=(kind:string,id:string)=>`EXISTS(SELECT 1 FROM search_documents d WHERE d.kind='${kind}' AND d.resource_id=${id} AND d.resource_id IN (SELECT resource_id FROM search_terms WHERE term=${bind([...q].slice(0,3).join(''))} AND kind='${kind}') AND instr(d.text,${bind(q)})>0)`;
  const accessibleTag=(alias:string)=>`(${alias}.album_id IS NULL AND ${alias}.owner=${bind(actor.id)} OR ${alias}.album_id IN (SELECT a.id FROM albums a WHERE ${albumAccess('a')}) AND EXISTS(SELECT 1 FROM album_items ti WHERE ti.album_id=${alias}.album_id AND ti.entry_id=e.id))`;
  // Bind in the same order as the generated SQL, including the routing album.
  const routing=`CASE WHEN e.owner=${bind(actor.id)} THEN NULL ELSE (SELECT a.id FROM albums a JOIN album_items i ON i.album_id=a.id WHERE i.entry_id=e.id AND ${albumAccess('a')} ORDER BY a.id LIMIT 1) END`;
  const conditions=["e.kind='file'",'e.deleted_at IS NULL','EXISTS(SELECT 1 FROM users u WHERE u.id=e.owner AND u.disabled=0)',`(e.owner=${bind(actor.id)} OR EXISTS(SELECT 1 FROM album_items i JOIN albums a ON a.id=i.album_id WHERE i.entry_id=e.id AND ${albumAccess('a')}))`];
  conditions.push(actor.household_id?'(e.connector_id IS NULL OR EXISTS(SELECT 1 FROM connectors c WHERE c.id=e.connector_id AND c.household_id=e.household_id))':"(e.connector_id IS NULL OR EXISTS(SELECT 1 FROM connectors c JOIN users u ON u.id=e.owner WHERE c.id=e.connector_id AND (u.role='ADMIN' OR EXISTS(SELECT 1 FROM connector_access ca WHERE ca.connector_id=c.id AND ca.user_id=e.owner))))");
  if(actor.household_id)conditions.push(`e.household_id=${bind(actor.household_id)}`);
  if(type!=='all')conditions.push(type==='documents'?'('+documentFilesSQL+')':type==='pdf'?"e.mime='application/pdf'":`e.mime LIKE ${bind(type+'/%')}`);
  if(favourite)conditions.push(`EXISTS(SELECT 1 FROM entry_favourites f WHERE f.user_id=${bind(actor.id)} AND f.entry_id=e.id)`);
  if(from!==null)conditions.push(`COALESCE(e.capture_time,e.modified)>=${bind(from)}`);if(to!==null)conditions.push(`COALESCE(e.capture_time,e.modified)<${bind(to+86400000)}`);
  if(album)conditions.push(`EXISTS(SELECT 1 FROM album_items i JOIN albums a ON a.id=i.album_id WHERE i.entry_id=e.id AND a.id=${bind(album)} AND ${albumAccess('a')})`);
  if(contributor)conditions.push(`EXISTS(SELECT 1 FROM album_items i JOIN albums a ON a.id=i.album_id WHERE i.entry_id=e.id AND i.contributor=${bind(contributor)} AND ${albumAccess('a')}${album?` AND a.id=${bind(album)}`:''})`);
  if(tag)conditions.push(`EXISTS(SELECT 1 FROM entry_tags et JOIN tags t ON t.id=et.tag_id WHERE et.entry_id=e.id AND t.id=${bind(tag)} AND ${accessibleTag('t')})`);
  if(q)conditions.push(`(${matching('entry','e.id')} OR EXISTS(SELECT 1 FROM entry_tags et JOIN tags t ON t.id=et.tag_id WHERE et.entry_id=e.id AND ${accessibleTag('t')} AND ${matching('tag','t.id')}))`);
  let sql=`SELECT e.id,e.name,e.size,e.mime,e.created,e.modified,e.capture_time,e.page_key,'file' kind,${routing} album_id FROM entries e WHERE ${conditions.join(' AND ')}`;
  const albums=[albumAccess('a'),'a.hidden=0'];if(actor.household_id)albums.push(`a.household_id=${bind(actor.household_id)}`);if(q)albums.push(matching('album','a.id'));if(album)albums.push(`a.id=${bind(album)}`);
  if(type!=='all'||favourite||tag||contributor||from!==null||to!==null)albums.push('0=1');
  sql+=` UNION ALL SELECT a.id,a.title name,0 size,NULL mime,a.created,a.updated modified,NULL capture_time,a.page_key,'album' kind,a.id album_id FROM albums a WHERE ${albums.join(' AND ')}`;
  return{sql:`WITH results AS (${sql}) SELECT results.*,CASE WHEN kind='album' THEN 0 WHEN album_id IS NULL THEN 1 ELSE EXISTS(SELECT 1 FROM albums a WHERE a.id=results.album_id AND (a.owner=? OR EXISTS(SELECT 1 FROM album_grants g WHERE g.album_id=a.id AND g.user_id=? AND g.allow_download=1))) END can_download FROM results WHERE page_key>? ORDER BY page_key LIMIT ?`,values:[...values,actor.id,actor.id,after,limit+1],limit,scope};
}
export async function search(db:OrganizationDB,url:URL,actor:{id:string;household_id?:string}){
  const query=searchQuery(url,actor),rows=await db.all(query.sql,query.values),items=rows.slice(0,query.limit);
  return{results:items.map(({page_key,...item})=>({...item,can_download:!!item.can_download,preview_kind:item.mime?.startsWith('image/')?'image':item.mime?.startsWith('video/')?'video':item.mime==='application/pdf'?'pdf':null})),nextCursor:rows.length>query.limit?btoa(encodeURIComponent(JSON.stringify({scope:query.scope,after:items.at(-1)!.page_key}))):null,indexVersion:1};
}
export async function searchPeople(db:OrganizationDB,actor:{id:string;household_id?:string}){
  return{members:await db.all(`SELECT DISTINCT u.id,u.display_name,u.username FROM users u JOIN album_items i ON i.contributor=u.id JOIN albums a ON a.id=i.album_id JOIN users o ON o.id=a.owner AND o.disabled=0 WHERE u.disabled=0 ${actor.household_id?'AND a.household_id=? ':''}AND (a.owner=? OR EXISTS(SELECT 1 FROM album_grants g WHERE g.album_id=a.id AND g.user_id=?)) ORDER BY u.id LIMIT 200`,[...(actor.household_id?[actor.household_id]:[]),actor.id,actor.id])};
}
