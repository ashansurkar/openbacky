import {photoTimeZone} from './photo-page';
import {fileTypeSQL} from '../src/lib/file-type-filter';
import {entryAvailableSQL} from './policy';
import type {OrganizationDB} from './organization';
import {orderFields,orderedPage} from './list-order';
import {cameraClockSQL,libraryDateConditions,collectionFilters} from '../src/lib/collection-query';
import {documentFilesSQL} from '../src/lib/document-files';
import {hostedMediaSQL,libraryMediaSQL} from '../src/lib/library-listing';
import {receivedItemAccess} from '../src/lib/library-access';

/** The originals the Library feed may show this member, narrowed by its view, location and filters. */
function feedSource(actor:{id:string;household_id?:string},url:URL,hosted:boolean){
 const view=url.searchParams.get('view')||'media',location=url.searchParams.get('connector')||'',filters=collectionFilters(url,view==='media');
 if(!['media','documents'].includes(view)||location!=='all'&&location!==''&&!/^[0-9a-f-]{36}$/.test(location)||url.searchParams.get('parent'))throw Object.assign(Error('Choose a Library view and storage location.'),{status:400});
 // Folders kept out of Photos hide their subtree for every viewer; the Favourites filter still shows them.
 const keepOut=!filters.favourite;
 const table=`(WITH RECURSIVE grants AS (
  SELECT r.*,o.display_name,o.username,o.avatar_version FROM recipient_shares r
  JOIN users o ON o.id=r.owner AND o.disabled=0 JOIN users recipient ON recipient.id=r.recipient AND recipient.disabled=0
  JOIN entries root ON root.id=r.entry_id AND root.owner=r.owner AND root.deleted_at IS NULL
  LEFT JOIN connectors c ON c.id=root.connector_id
  WHERE r.recipient=? AND (r.expires_at IS NULL OR r.expires_at>?)
  AND EXISTS(WITH RECURSIVE ancestors(id,parent,depth) AS (SELECT root.id,root.parent,0 UNION ALL SELECT p.id,p.parent,a.depth+1 FROM entries p JOIN ancestors a ON p.id=a.parent WHERE p.owner=root.owner AND p.connector_id IS root.connector_id AND p.deleted_at IS NULL AND a.depth<128) SELECT 1 FROM ancestors WHERE parent IS NULL) ${hosted?'AND o.household_id=recipient.household_id AND recipient.household_id=? AND root.household_id=recipient.household_id AND (c.id IS NULL OR c.household_id=recipient.household_id)':'AND '+entryAvailableSQL('root')}
 ),tree(share_id,id,owner,connector_id,kind,depth) AS (
  SELECT g.id,e.id,e.owner,e.connector_id,e.kind,0 FROM grants g JOIN entries e ON e.id=g.entry_id
  UNION ALL SELECT t.share_id,e.id,e.owner,e.connector_id,e.kind,t.depth+1 FROM entries e JOIN tree t ON e.parent=t.id AND t.kind='folder'
  WHERE e.owner=t.owner AND e.connector_id IS t.connector_id AND e.deleted_at IS NULL AND t.depth<128 ${hosted?'AND e.household_id=?':''}
 )${keepOut?`,kept(id,owner,connector_id) AS (
  SELECT k.id,k.owner,k.connector_id FROM entries k WHERE k.keep_out_of_photos=1 AND k.kind='folder' AND k.deleted_at IS NULL AND (k.owner=? OR k.owner IN (SELECT owner FROM grants)) ${hosted?'AND k.household_id=?':''}
  UNION SELECT e.id,e.owner,e.connector_id FROM entries e JOIN kept k ON e.parent=k.id AND e.owner=k.owner AND e.connector_id IS k.connector_id WHERE e.kind='folder' AND e.deleted_at IS NULL
 )`:''} SELECT e.*,g.id feed_share_id,g.entry_id feed_root,g.permission feed_permission,g.allow_download feed_download,g.display_name feed_name,g.username feed_username,g.avatar_version feed_avatar,
 (SELECT t.share_id FROM tree t JOIN grants d ON d.id=t.share_id WHERE t.id=e.id AND d.allow_download=1 ORDER BY d.id LIMIT 1) feed_download_id
 FROM entries e LEFT JOIN grants g ON e.owner!=? AND g.id=(SELECT t.share_id FROM tree t JOIN grants a ON a.id=t.share_id WHERE t.id=e.id ORDER BY CASE a.permission WHEN 'MANAGE' THEN 2 WHEN 'CONTRIBUTE' THEN 1 ELSE 0 END DESC,a.allow_download DESC,a.id LIMIT 1)
 WHERE (e.owner=? OR g.id IS NOT NULL) ${hosted?'AND e.household_id=?':'AND '+entryAvailableSQL('e')}${keepOut?' AND NOT EXISTS(SELECT 1 FROM kept WHERE kept.id=e.parent)':''}) AS entries`;
 const where=['deleted_at IS NULL',view==='documents'?documentFilesSQL:hosted?hostedMediaSQL:libraryMediaSQL],params:any[]=[actor.id,Date.now(),...(hosted?[actor.household_id,actor.household_id]:[]),...(keepOut?[actor.id,...(hosted?[actor.household_id]:[])]:[]),actor.id,actor.id,...(hosted?[actor.household_id]:[])];
 if(filters.fileType)where.push(fileTypeSQL(filters.fileType));
 if(location!=='all'){where.push('connector_id IS ?');params.push(location||null);}
 if(filters.name){where.push('instr(lower(name),lower(?))>0');params.push(filters.name);}
 if(filters.favourite){where.push('EXISTS(SELECT 1 FROM entry_favourites f WHERE f.user_id=? AND f.entry_id=entries.id)');params.push(actor.id);}
 if(filters.tag){where.push('EXISTS(SELECT 1 FROM entry_tags et JOIN tags t ON t.id=et.tag_id WHERE et.entry_id=entries.id AND t.id=? AND t.owner=? AND t.album_id IS NULL)');params.push(filters.tag,actor.id);}
 libraryDateConditions(filters,where,params,hosted);
 return {table,where:where.join(' AND '),params,scope:JSON.stringify(['library-feed',actor.id,actor.household_id,view,location,filters])};
}

/** One ordered Library page containing originals owned by or shared with this member. */
export async function libraryFeed(db:OrganizationDB,actor:{id:string;household_id?:string},url:URL,hosted=false){
 const {table,where,params,scope}=feedSource(actor,url,hosted);
 let diagnosticStage='page_query';
 try{
 const query=orderedPage({table,fileSize:true,where,params,url,scope,photoRuntime:(url.searchParams.get('view')||'media')==='media'?(hosted?'hosted':'self-hosted'):undefined}),result=query.finish(await db.all(query.sql,query.params));
 diagnosticStage='favourites';
 const ids=result.items.map(item=>item.id),favourites=new Set<string>();
 // D1 permits 100 bound parameters, including the viewer ID.
 for(let offset=0;offset<ids.length;offset+=80){const batch=ids.slice(offset,offset+80);for(const row of await db.all(`SELECT entry_id FROM entry_favourites WHERE user_id=? AND entry_id IN (${batch.map(()=>'?').join(',')})`,[actor.id,...batch]))favourites.add(row.entry_id);}
 diagnosticStage='serialize';
 const entries=result.items.map(item=>{
  const {id,parent,name,kind,size,mime,created,modified,connector_id,capture_time,media_width,media_height,focal_x,focal_y,focal_auto_x,focal_auto_y,focal_manual,edited,edit_size,focal_refresh_pending,thumbnail_uncropped,duration_ms,orientation,codec,container}=item;
  return {id,parent,name,kind,size,mime,created,modified,connector_id,capture_time,media_width,media_height,focal_x,focal_y,focal_auto_x,focal_auto_y,focal_manual,edited,edit_size,focal_refresh_pending,thumbnail_uncropped,duration_ms,orientation,codec,container,favourite:favourites.has(id),
   ...(item.feed_share_id?{libraryShare:{id:item.feed_share_id,downloadId:item.feed_download_id||item.feed_share_id,permission:item.feed_permission,allowDownload:!!item.feed_download_id,person:{id:item.owner,display_name:item.feed_name,username:item.feed_username,avatar_version:item.feed_avatar}},...receivedItemAccess(item,{permission:item.feed_permission,entry_id:item.feed_root},actor.id,'folder')}:{})};
 });
 return {entries,breadcrumbs:[],limit:result.limit,nextCursor:result.nextCursor};
 }catch(error){if(error&&typeof error==='object')try{Object.assign(error,{diagnosticStage});}catch{/* Preserve non-extensible errors. */}throw error;}
}

/** Count calendar months under the same clock used to order the feed. */
export async function libraryFeedMonths(db:OrganizationDB,actor:{id:string;household_id?:string},url:URL,hosted=false){
 const sort=url.searchParams.get('sort')||'uploaded',offset=Number(url.searchParams.get('offset')||0);
 if(!['uploaded','created'].includes(sort)||!Number.isInteger(offset)||Math.abs(offset)>840)throw Object.assign(Error('Choose a date sort and time zone.'),{status:400});
 const {table,where,params}=feedSource(actor,url,hosted),key=orderFields()[sort];
 const zone=url.searchParams.get('timeZone'),camera=sort==='created'&&(url.searchParams.get('view')||'media')==='media'?cameraClockSQL(hosted):'0';
 let source=`WITH visible AS (SELECT ${key} AS stamp, (${camera}) AS camera FROM ${table} WHERE (${where}))`;
 let clockTable='visible',localStamp='stamp+?',zoneParam:string|number=zone?0:-offset*60000;
 if(zone&&zone!=='UTC'){
  const {offsetAt}=photoTimeZone(zone);
  // Only the first and last UTC day can move to a different calendar month.
  const day="date(stamp/1000.0,'unixepoch')";
  const days=await db.all(`${source} SELECT DISTINCT ${day} AS day FROM visible WHERE camera IS NOT TRUE
   AND (strftime('%d',stamp/1000.0,'unixepoch')='01' OR strftime('%d',stamp/1000.0,'unixepoch','+1 day')='01')`,params);
  const rules:Record<string,[number,number,number]>={};
  for(const row of days){
   const start=Date.parse(row.day+'T00:00:00Z'),end=start+86400000-1;
   const before=offsetAt(start),after=offsetAt(end);
   // A midnight rollback can briefly put the viewer back in the previous month.
   let lo=start,hi=end;
   if(before!==after)while(hi-lo>1){const mid=lo+Math.floor((hi-lo)/2);if(offsetAt(mid)===before)lo=mid;else hi=mid;}
   rules[row.day]=[hi,before,after];
  }
  source+=', rules AS MATERIALIZED (SELECT key AS day,value AS rule FROM json_each(?))';
  clockTable='visible LEFT JOIN rules ON rules.day='+day;zoneParam=JSON.stringify(rules);
  localStamp='stamp+COALESCE(CASE WHEN stamp<(rule->>0) THEN rule->>1 ELSE rule->>2 END,0)';
 }
 const rows=await db.all(`${source} SELECT strftime('%Y-%m',(CASE WHEN camera THEN stamp ELSE ${localStamp} END)/1000.0,'unixepoch') AS month,COUNT(*) AS count FROM ${clockTable} GROUP BY month ORDER BY month DESC`,[...params,zoneParam]);
 return {months:rows.filter(row=>typeof row.month==='string').map(row=>({month:row.month as string,count:Number(row.count)}))};
}
