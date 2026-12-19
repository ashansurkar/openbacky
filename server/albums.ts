import {saveAddressSQL} from './share-management';
import {accessRequests,albumLinkState,decideAccessRequest,removeAlbumLink,replaceAlbumLink,saveAlbumLink} from './album-links.ts';
import {activeLinkSQL,linkActive,linkDownloads,linkExpires,linkMinutes,linkPassword,albumViewLinks,viewLinkUpdate} from './link-rules.ts';
import {fileTypeSQL} from '../src/lib/file-type-filter';
import {receivedAlbumAccessSQL,receivedAlbumCard} from './album-listing';
import {recipientPublicIdentity} from './recipient-directory';
import {notificationBatch} from './notification-groups.ts';
import {reactionAccessSQL,reactionSummarySQL,reactionValue} from './reactions.ts';
import { randomUUID,randomBytes,createHash } from 'node:crypto';
import { authorize,permits,entryAvailable,entryAvailableSQL } from './policy.ts';
import { page } from './core.ts';
import {orderedPage} from './list-order.ts';
import {collectionFilters,hasCollectionFilters,takenDateConditions,albumCandidatesInAlbum,albumCandidatesConnector,albumCandidateFilterSQL} from '../src/lib/collection-query';
import {albumAvatarInitials,albumAvatarAccessSQL} from '../src/lib/album-people';
import {albumUploaderFilters} from '../src/lib/album-uploaders';
import {albumUploader,withoutUploader} from './uploader.ts';
const fail=(status,message)=>Object.assign(Error(message),{status});
export function createAlbums(db,{storage,media,json,body,download,mediaRequest,session,saveCopy,hashPassword,copyAddress,albumLinks}){
  function permission(actor,album,action,entry=null){const current=db.prepare('SELECT * FROM albums WHERE id=?').get(album.id);if(!current)throw fail(404,'Album not found.');const owner=db.prepare('SELECT disabled FROM users WHERE id=?').get(current.owner),grant=actor&&db.prepare('SELECT permission,allow_download FROM album_grants WHERE album_id=? AND user_id=?').get(current.id,actor.id);authorize({actor:actor&&db.prepare('SELECT * FROM users WHERE id=?').get(actor.id),album:current,entry,grant:grant?.permission,action,exportAllowed:current.owner===actor?.id||!!grant?.allow_download,connectorAllowed:owner&&!owner.disabled});}
  async function mutationBody(req){const input=await body(req),actor=session(req);if(!actor)throw fail(401,'Sign in to continue.');authorize({actor,space:actor.id,action:'write'});return {input,actor};}
  const available=entry=>entryAvailable(db,entry);
  function summary(album,actor){const {description:_description,...safeAlbum}=album,cover=db.prepare(`SELECT e.id,e.kind,e.name,e.mime,e.focal_x,e.focal_y,e.focal_manual FROM entries e JOIN album_items i ON i.entry_id=e.id WHERE i.album_id=? AND e.deleted_at IS NULL AND ${entryAvailableSQL('e')} AND (e.mime LIKE 'image/%' OR e.mime LIKE 'video/%' OR e.mime='application/pdf') ORDER BY CASE WHEN e.id=? THEN 0 ELSE 1 END,i.created,e.id LIMIT 1`).get(album.id,album.cover_entry_id),count=db.prepare(`SELECT COUNT(*) count FROM album_items i JOIN entries e ON e.id=i.entry_id WHERE i.album_id=? AND e.deleted_at IS NULL AND ${entryAvailableSQL('e')}`).get(album.id)?.count||0,grantRow=album.owner===actor.id?null:db.prepare('SELECT permission,allow_download FROM album_grants WHERE album_id=? AND user_id=?').get(album.id,actor.id),grant=album.owner===actor.id?'OWNER':grantRow?.permission,location=album.upload_connector_id?db.prepare('SELECT name FROM connectors WHERE id=?').get(album.upload_connector_id)?.name:null,folder=album.upload_parent_id?db.prepare("SELECT name FROM entries WHERE id=? AND owner=? AND kind='folder' AND deleted_at IS NULL").get(album.upload_parent_id,album.owner)?.name:null;return{...safeAlbum,item_count:count,cover_entry_id:cover?.id||null,cover_kind:cover?media.info(cover).kind:null,cover_focal_x:cover?.focal_x??null,cover_focal_y:cover?.focal_y??null,cover_focal_manual:!!cover?.focal_manual,permission:grant,allow_download:grant==='OWNER'||!!grantRow?.allow_download,upload_location_name:location||'OpenBacky storage',upload_parent_id:grant==='OWNER'?album.upload_parent_id:null,upload_parent_name:grant==='OWNER'?folder||null:null};}
  function listSummary(album,actor){
    let direct=false;try{permission(actor,album,'view');direct=true;}catch{}if(direct)return summary(album,actor);
    const share=db.prepare('SELECT r.id,r.permission FROM recipient_shares r JOIN users o ON o.id=r.owner AND o.disabled=0 WHERE r.album_id=? AND r.owner=? AND r.recipient=? AND (r.expires_at IS NULL OR r.expires_at>?)').get(album.id,album.owner,actor.id,Date.now());
    if(!share)return null;const person=db.prepare('SELECT display_name,username FROM users WHERE id=?').get(album.owner);return receivedAlbumCard(summary(album,actor),share,person);
  }
  function contributors(album){const stamp=Date.now(),where="u.disabled=0 AND (u.id=? OR EXISTS(SELECT 1 FROM album_grants g WHERE g.album_id=? AND g.user_id=u.id AND g.permission IN ('CONTRIBUTE','MANAGE')) OR EXISTS(SELECT 1 FROM recipient_shares r WHERE r.album_id=? AND r.recipient=u.id AND r.permission IN ('CONTRIBUTE','MANAGE') AND (r.expires_at IS NULL OR r.expires_at>?)))",args=[album.owner,album.id,album.id,stamp],people=db.prepare(`SELECT u.id,u.display_name,u.username,u.email,COALESCE(u.avatar_version,0) avatar_version FROM users u WHERE ${where} ORDER BY CASE WHEN u.id=? THEN 0 ELSE 1 END,COALESCE(u.display_name,u.username),u.id LIMIT 6`).all(...args,album.owner).map(({email,...person})=>({...person,initials:albumAvatarInitials(person.display_name,email)})),contributorCount=db.prepare(`SELECT COUNT(*) n FROM users u WHERE ${where}`).get(...args)?.n||0;return{contributors:people,contributorCount};}
  function accessSummary(album,actor){const manage=album.owner===actor.id||db.prepare("SELECT 1 FROM album_grants WHERE album_id=? AND user_id=? AND permission='MANAGE'").get(album.id,actor.id);if(!manage&&actor.role!=='ADMIN')return null;const stamp=Date.now(),household=db.prepare("SELECT u.id,u.display_name,u.username,u.avatar_version FROM album_grants g JOIN users u ON u.id=g.user_id AND u.disabled=0 WHERE g.album_id=? ORDER BY COALESCE(u.display_name,u.username),u.id LIMIT 5").all(album.id),accounts=db.prepare("SELECT u.id,u.display_name,u.username,u.avatar_version FROM recipient_shares r JOIN users u ON u.id=r.recipient AND u.disabled=0 WHERE r.album_id=? AND (r.expires_at IS NULL OR r.expires_at>?) ORDER BY r.created,r.id LIMIT 5").all(album.id,stamp);return{household,accounts,householdCount:db.prepare('SELECT COUNT(*) n FROM album_grants g JOIN users u ON u.id=g.user_id AND u.disabled=0 WHERE g.album_id=?').get(album.id)?.n||0,accountCount:db.prepare('SELECT COUNT(*) n FROM recipient_shares r JOIN users u ON u.id=r.recipient AND u.disabled=0 WHERE r.album_id=? AND (r.expires_at IS NULL OR r.expires_at>?)').get(album.id,stamp)?.n||0,emailCount:0,linkCount:db.prepare(`SELECT COUNT(*) n FROM shares WHERE album_id=? AND ${activeLinkSQL()}`).get(album.id,stamp)?.n||0,requestCount:album.owner===actor.id||actor.role==='ADMIN'?db.prepare("SELECT COUNT(*) n FROM album_access_requests WHERE album_id=? AND status='pending'").get(album.id)?.n||0:0};}
  const shareToken=()=>randomBytes(32).toString('base64url'),shareHash=value=>createHash('sha256').update(value).digest('hex');
  function uploaderTable(album,mediaOnly=false,showGuestNames=false){
    const guestAttribution=showGuestNames
      ?'(SELECT f.guest_display_name FROM album_guest_files f WHERE f.album_id=i.album_id AND f.entry_id=e.id AND e.owner=(SELECT owner FROM albums WHERE id=i.album_id))'
      :'NULL';
    return `(SELECT e.*,i.contributor album_contributor,i.position album_position,${guestAttribution} guest_display_name,
    CASE WHEN e.uploader_kind='guest' THEN 'guest' WHEN e.uploader_kind='account' AND u.id IS NOT NULL THEN 'account:'||u.id ELSE 'unknown' END uploader_key,
    u.display_name uploader_name,u.username uploader_username,u.avatar_version uploader_avatar_version
    FROM album_items i JOIN entries e ON e.id=i.entry_id LEFT JOIN users u ON u.id=e.uploader_user_id AND u.disabled=0
    WHERE i.album_id=? AND e.deleted_at IS NULL ${mediaOnly||!album.hidden?"AND e.kind='file' AND (e.mime LIKE 'image/%' OR e.mime LIKE 'video/%')":''}
    AND EXISTS(SELECT 1 FROM users o WHERE o.id=e.owner AND o.disabled=0 AND (e.connector_id IS NULL OR (EXISTS(SELECT 1 FROM connectors c WHERE c.id=e.connector_id) AND (o.role='ADMIN' OR EXISTS(SELECT 1 FROM connector_access ca WHERE ca.user_id=o.id AND ca.connector_id=e.connector_id)))))) AS entries`;}
  function uploader(row,actor){const {avatar_id,...person}=albumUploader(row,actor.id);if(!avatar_id)return person;const stamp=Date.now(),maySee=avatar_id===actor.id||actor.role==='ADMIN'||db.prepare('SELECT 1 FROM recipient_shares WHERE ((owner=? AND recipient=?) OR (owner=? AND recipient=?)) AND (expires_at IS NULL OR expires_at>?)').get(avatar_id,actor.id,actor.id,avatar_id,stamp)||db.prepare(albumAvatarAccessSQL).get(actor.id,actor.id,actor.id,stamp,avatar_id,avatar_id,avatar_id,stamp);return maySee?{...person,avatar_id}:{...person,avatar_version:0};}
  function pruneHidden(owner,stamp){db.prepare("DELETE FROM albums WHERE owner=? AND hidden=1 AND created<? AND NOT EXISTS(SELECT 1 FROM album_grants WHERE album_id=albums.id) AND NOT EXISTS(SELECT 1 FROM recipient_shares WHERE album_id=albums.id AND (expires_at IS NULL OR expires_at>?)) AND NOT EXISTS(SELECT 1 FROM shares WHERE album_id=albums.id AND (expires=0 OR expires>?))").run(owner,stamp-86_400_000,stamp,stamp);}
  function selectedItems(actor,input,hidden){const ids=input.entryIds===undefined?[]:input.entryIds;if(!Array.isArray(ids)||ids.length>100||ids.some(id=>typeof id!=='string')||new Set(ids).size!==ids.length)throw fail(400,'Choose up to 100 different files.');return ids.map(entryId=>{const entry=db.prepare('SELECT * FROM entries WHERE id=? AND owner=? AND deleted_at IS NULL').get(entryId,actor.id);if(!entry||entry.kind!=='file'||!available(entry))throw fail(404,'Choose available files from your own space.');if(!hidden&&!['image','video'].includes(media.info(entry).kind))throw fail(400,'Albums accept photos and videos.');return entry;});}
  /** Creates an anyone-with-the-link link to an album. /api/shares with albumId uses this too. */
  async function createLink(req,actor,album,input){
    permission(actor,album,'share-external');
    const minutes=linkMinutes(input),password=linkPassword(input),allowDownload=linkDownloads(input);
    const protectedPassword=password?await hashPassword(password):null;
    const latest=session(req);if(!latest)throw fail(401,'Sign in again.');permission(latest,album,'share-external');
    const token=shareToken(),link=randomUUID(),digest=shareHash(token),created=Date.now(),expires=linkExpires(minutes,created);
    db.transaction(()=>{
      db.prepare("INSERT INTO shares(id,token_hash,album_id,owner,expires,created,password_hash,allow_download,access_kind) VALUES(?,?,?,?,?,?,?,?,'quick')")
        .run(link,digest,album.id,album.owner,expires,created,protectedPassword,allowDownload?1:0);
      db.prepare(saveAddressSQL).run(digest,storage.shareVault.seal(token,link),link,digest);
    })();
    return {id:link,path:'/s/'+token,expires};
  }
  return {permission,available,createLink,async handle(req,res,url,actor,match){
    const id=match?.[1],action=match?.[2];
    if(!id){
      if(req.method==='GET'){pruneHidden(actor.id,Date.now());const archived=url.searchParams.get('archived')==='1'?1:0,filters=collectionFilters(url),where=['archived=?','hidden=0',`(owner=? OR EXISTS(SELECT 1 FROM album_grants WHERE album_id=albums.id AND user_id=?) OR ${receivedAlbumAccessSQL})`],params:any[]=[archived,actor.id,actor.id,actor.id,Date.now()];if(filters.name){where.push('instr(lower(title),lower(?))>0');params.push(filters.name);}if(filters.from!==null){where.push('created>=?');params.push(filters.from);}if(filters.to!==null){where.push('created<?');params.push(filters.to+86400000);}if(filters.favourite){where.push('EXISTS(SELECT 1 FROM album_items i JOIN entry_favourites f ON f.entry_id=i.entry_id WHERE i.album_id=albums.id AND f.user_id=?)');params.push(actor.id);}if(filters.tag){where.push('EXISTS(SELECT 1 FROM album_items i JOIN entry_tags et ON et.entry_id=i.entry_id JOIN tags t ON t.id=et.tag_id WHERE i.album_id=albums.id AND t.id=? AND t.owner=? AND t.album_id IS NULL)');params.push(filters.tag,actor.id);}const result=page(db,{table:'albums',where:where.join(' AND '),params,url,scope:JSON.stringify(['albums',actor.id,archived,filters])});return json(res,200,{albums:result.items.map(album=>listSummary(album,actor)).filter(Boolean),nextCursor:result.nextCursor});}
      if(req.method==='POST'){const {input,actor:latest}=await mutationBody(req),title=String(input.title||'').trim();if(!title||title.length>200)throw fail(400,'Use an album title of 1–200 characters.');if(input.hidden!==undefined&&typeof input.hidden!=='boolean')throw fail(400,'Choose whether the collection is hidden.');const hidden=input.hidden===true,items=selectedItems(latest,input,hidden),id=randomUUID(),created=Date.now();pruneHidden(latest.id,created);db.transaction(()=>{db.prepare('INSERT INTO albums(id,owner,title,description,created,updated,hidden) VALUES(?,?,?,?,?,?,?)').run(id,latest.id,title,'',created,created,Number(hidden));items.forEach((entry,index)=>db.prepare('INSERT INTO album_items(album_id,entry_id,contributor,created,position) VALUES(?,?,?,?,?)').run(id,entry.id,latest.id,created,index+1));})();return json(res,201,{album:summary(db.prepare('SELECT * FROM albums WHERE id=?').get(id),latest)});}
    }
    const album=db.prepare('SELECT * FROM albums WHERE id=?').get(id);if(!album)throw fail(404,'Album not found.');
    if(action==='candidates'){
      if(req.method!=='GET')throw fail(405,'Method not allowed.');permission(actor,album,'contribute');
      // include=in-album keeps members in place with a flag; the column's album id binds first.
      const inAlbum=albumCandidatesInAlbum(url),member='EXISTS(SELECT 1 FROM album_items i WHERE i.album_id=? AND i.entry_id=entries.id)',filters=collectionFilters(url),where=["owner=?","kind='file'","deleted_at IS NULL","(mime LIKE 'image/%' OR mime LIKE 'video/%')",...(inAlbum?[]:['NOT '+member]),"(connector_id IS NULL OR EXISTS(SELECT 1 FROM connectors c WHERE c.id=entries.connector_id AND (?='ADMIN' OR EXISTS(SELECT 1 FROM connector_access ca WHERE ca.connector_id=c.id AND ca.user_id=?))))"],params:any[]=inAlbum?[id,actor.id,actor.role,actor.id]:[actor.id,id,actor.role,actor.id];
      if(filters.name){where.push('instr(lower(name),lower(?))>0');params.push(filters.name);}
      // Favourites are the caller's own; a connector must be one the caller can use, or the request fails.
      const connector=albumCandidatesConnector(url);if(connector&&connector!=='managed'&&!db.prepare("SELECT 1 FROM connectors c WHERE c.id=? AND (?='ADMIN' OR EXISTS(SELECT 1 FROM connector_access ca WHERE ca.connector_id=c.id AND ca.user_id=?))").get(connector,actor.role,actor.id))throw fail(400,'Choose a valid storage location.');
      const narrow=albumCandidateFilterSQL(actor.id,filters.favourite,connector);where.push(...narrow.where);params.push(...narrow.params);
      const query=orderedPage({table:'entries',where:where.join(' AND '),params,url,scope:JSON.stringify(['album-candidates',actor.id,id,filters.name,...(inAlbum?['in-album']:[]),...(filters.favourite?['favourite']:[]),...(connector?['connector',connector]:[])]),columns:'id,owner,parent,name,kind,size,mime,created,modified,connector_id,media_width,media_height,focal_x,focal_y'+(inAlbum?','+member+' AS in_album':'')}),result=query.finish(db.prepare(query.sql).all(...query.params));
      return json(res,200,{entries:result.items.map(entry=>({...entry,preview_kind:media.info(entry).kind,...(inAlbum?{in_album:!!entry.in_album}:{})})),nextCursor:result.nextCursor});
    }
    if(action==='reactions'){
      permission(actor,album,'view');const target=url.searchParams.get('entry')||'';if(!target)throw fail(400,'Choose an album item.');
      const checkTarget=()=>{const entry=db.prepare('SELECT e.*,i.contributor album_contributor FROM entries e JOIN album_items i ON i.entry_id=e.id WHERE i.album_id=? AND e.id=?').get(id,target);if(!available(entry))throw fail(404,'Album item is unavailable.');};checkTarget();
      if(req.method==='PUT'){const {input,actor:latest}=await mutationBody(req);permission(latest,album,'react');checkTarget();const reaction=reactionValue(input.reaction);db.prepare(`INSERT OR REPLACE INTO album_reactions(album_id,target,user_id,reaction,created) SELECT ?,?,?,?,? WHERE EXISTS(${reactionAccessSQL})`).run(id,target,latest.id,reaction,Date.now(),latest.id,id,target,target);}
      else if(req.method==='DELETE'){const {actor:latest}=await mutationBody(req);permission(latest,album,'view');checkTarget();db.prepare('DELETE FROM album_reactions WHERE album_id=? AND target=? AND user_id=?').run(id,target,latest.id);}
      else if(req.method!=='GET')throw fail(405,'Method not allowed.');
      return json(res,200,{reactions:db.prepare(reactionSummarySQL).all(actor.id,id,target)});
    }
    if(action==='uploaders'){
      if(req.method!=='GET')throw fail(405,'Method not allowed.');permission(actor,album,'view');albumUploaderFilters(url);if(album.hidden)return json(res,200,{uploaders:[]});
      const people=db.prepare(`SELECT DISTINCT uploader_key,uploader_name,uploader_username,uploader_avatar_version FROM ${uploaderTable(album,true)}`).all(id).map(row=>uploader(row,actor));
      const rank=person=>person.key==='account:'+actor.id?0:person.kind==='account'?1:person.kind==='guest'?2:3;
      people.sort((a,b)=>rank(a)-rank(b)||a.name.localeCompare(b.name)||String(a.username||'').localeCompare(String(b.username||''))||a.key.localeCompare(b.key));
      return json(res,200,{uploaders:people});
    }
    if(!action&&req.method==='GET'){
      permission(actor,album,'view');const filters=collectionFilters(url,true),uploaders=albumUploaderFilters(url),type=url.searchParams.get('type')||'',where=['1=1'],params:any[]=[id];
      if(filters.fileType)where.push(fileTypeSQL(filters.fileType));
      if(album.hidden&&uploaders.length)throw fail(400,'Uploader filters are unavailable for this collection.');if(type&&!['image','video'].includes(type))throw fail(400,'Choose a valid media type.');if(type&&!album.hidden){where.push('mime LIKE ?');params.push(type+'/%');}
      if(filters.name){where.push('instr(lower(name),lower(?))>0');params.push(filters.name);}
      if(filters.from!==null){where.push('created>=?');params.push(filters.from);}
      if(filters.to!==null){where.push('created<?');params.push(filters.to+86400000);}
      takenDateConditions(filters,where,params);
      // Favourites in an album are yours plus the owner's, as the Favourites highlight counts them.
      if(filters.favourite){const owner=album.owner!==actor.id&&!album.hidden&&!album.archived;where.push(`EXISTS(SELECT 1 FROM entry_favourites f WHERE f.user_id IN (?${owner?',?':''}) AND f.entry_id=entries.id)`);params.push(actor.id,...(owner?[album.owner]:[]));}
      if(filters.tag){where.push('EXISTS(SELECT 1 FROM entry_tags et JOIN tags t ON t.id=et.tag_id WHERE et.entry_id=entries.id AND t.id=? AND t.owner=? AND t.album_id=?)');params.push(filters.tag,album.owner,id);}
      if(uploaders.length){where.push(`uploader_key IN (${uploaders.map(()=>'?').join(',')})`);params.push(...uploaders);}
      const table=uploaderTable(album,false,actor.id===album.owner&&!album.hidden),scope=JSON.stringify(['album',actor.id,id,filters,uploaders,type]),result=url.searchParams.has('sort')||hasCollectionFilters(url)||uploaders.length||type?(()=>{const query=orderedPage({table,fileSize:true,where:where.join(' AND '),params,url,scope});return query.finish(db.prepare(query.sql).all(...query.params));})():page(db,{table,where:where.join(' AND '),params,url,scope,key:'album_position'}),raw=result.items;
      const favourites=new Set(raw.length?db.prepare(`SELECT entry_id FROM entry_favourites WHERE user_id=? AND entry_id IN (${raw.map(()=>'?').join(',')})`).all(actor.id,...raw.map(e=>e.id)).map(row=>row.entry_id):[]),reactionRows=raw.length?db.prepare(`SELECT r.target,r.reaction,COUNT(*) count FROM album_reactions r JOIN users u ON u.id=r.user_id AND u.disabled=0 JOIN albums a ON a.id=r.album_id WHERE r.album_id=? AND (r.user_id=a.owner OR EXISTS(SELECT 1 FROM album_grants g WHERE g.album_id=a.id AND g.user_id=r.user_id)) AND r.target IN (${raw.map(()=>'?').join(',')}) GROUP BY r.target,r.reaction ORDER BY count DESC,r.reaction`).all(id,...raw.map(e=>e.id)):[];
      // Members see the album owner's stars, as the Favourites highlight counts them; other members' stars stay private.
      const ownerStars=new Set(raw.length&&album.owner!==actor.id&&!album.hidden&&!album.archived?db.prepare(`SELECT entry_id FROM entry_favourites WHERE user_id=? AND entry_id IN (${raw.map(()=>'?').join(',')})`).all(album.owner,...raw.map(e=>e.id)).map(row=>row.entry_id):[]);
      // Your own files carry their folder and storage, for Reveal in Files; nobody else's location is exposed.
      const entries=raw.map(e=>{const info=media.info(e);return{id:e.id,owner:e.owner,...(e.owner===actor.id?{parent:e.parent??null,connector_id:e.connector_id??null}:{}),album_contributor:e.album_contributor,name:e.name,size:e.size,kind:e.kind,created:e.created,capture_time:e.capture_time,preview_kind:info.kind,media_width:e.media_width,media_height:e.media_height,focal_x:e.focal_x,focal_y:e.focal_y,focal_manual:e.focal_manual,edited:e.edited??null,edit_size:e.edit_size??null,thumbnail_uncropped:e.thumbnail_uncropped,duration_ms:e.duration_ms,favourite:favourites.has(e.id),...(ownerStars.has(e.id)?{owner_favourite:true}:{}),...(!album.hidden?{uploader:uploader(e,actor)}:{}),reaction_summaries:reactionRows.filter(row=>row.target===e.id).map(row=>({reaction:row.reaction,count:Number(row.count)}))}});
      return json(res,200,{album:summary(album,actor),accessSummary:accessSummary(album,actor),...contributors(album),entries,nextCursor:result.nextCursor});
    }
    if(!action&&req.method==='PATCH'){permission(actor,album,'edit-album');const {input,actor:latest}=await mutationBody(req);permission(latest,album,'edit-album');const title=input.title===undefined?album.title:String(input.title).trim(),archived=input.archived===undefined?album.archived:Number(!!input.archived),cover=input.coverEntryId===undefined?album.cover_entry_id:input.coverEntryId;let uploadConnector=album.upload_connector_id,uploadParent=album.upload_parent_id;if(Object.hasOwn(input,'uploadConnectorId')||Object.hasOwn(input,'uploadParentId')){permission(latest,album,'delete-album');uploadConnector=storage.assertConnector(input.uploadConnectorId||null,album.owner);uploadParent=input.uploadParentId||null;if(uploadParent){const folder=db.prepare("SELECT * FROM entries WHERE id=? AND owner=? AND kind='folder' AND deleted_at IS NULL").get(uploadParent,album.owner);if(!available(folder)||folder.connector_id!==uploadConnector)throw fail(400,'Choose a folder in the selected storage location.');}else if(input.uploadParentId!==undefined&&input.uploadParentId!==null)throw fail(400,'Choose a destination folder.');}let hidden=album.hidden;if(input.hidden!==undefined){if(input.hidden!==false)throw fail(400,'Albums cannot be hidden again.');permission(latest,album,'delete-album');if(db.prepare("SELECT 1 FROM album_items i JOIN entries e ON e.id=i.entry_id WHERE i.album_id=? AND e.deleted_at IS NULL AND NOT (COALESCE(e.mime,'') LIKE 'image/%' OR COALESCE(e.mime,'') LIKE 'video/%')").get(id))throw fail(409,'Albums hold photos and videos only. Remove other files before keeping this as an album.');hidden=0;}if(!title||title.length>200)throw fail(400,'Use an album title of 1–200 characters.');if(cover!==null&&(typeof cover!=='string'||!db.prepare('SELECT 1 FROM album_items WHERE album_id=? AND entry_id=?').get(id,cover)))throw fail(400,'Choose an item from this album as its cover.');db.prepare('UPDATE albums SET title=?,archived=?,cover_entry_id=?,upload_connector_id=?,upload_parent_id=?,hidden=?,updated=? WHERE id=?').run(title,archived,cover,uploadConnector,uploadParent,hidden,Date.now(),id);return json(res,200,{album:summary(db.prepare('SELECT * FROM albums WHERE id=?').get(id),latest)});}
    if(!action&&req.method==='DELETE'){permission(actor,album,'delete-album');db.prepare('DELETE FROM albums WHERE id=?').run(id);return json(res,200,{ok:true});}
    // The album link and its access requests: the owner, or an administrator with album access.
    if(action==='member-link'&&!match?.[3]){
      permission(actor,album,'share-external');const deps=albumLinks();
      if(req.method==='GET')return json(res,200,{...await albumLinkState(deps,album),...await accessRequests(deps,album)});
      const writeGuard=()=>{
        const latest=session(req);
        if(!latest||latest.id!==actor.id)throw fail(401,'Sign in again.');
        permission(latest,album,'share-external');
        return {sql:'1',args:[]};
      };
      const writer={...deps,writeGuard};
      if(req.method==='PUT'){
        const {input,actor:latest}=await mutationBody(req);
        permission(latest,album,'share-external');
        return json(res,200,input.replace===true?await replaceAlbumLink(writer,album,input.previousUpdated):await saveAlbumLink(writer,album,input));
      }
      if(req.method==='DELETE')return json(res,200,await removeAlbumLink(writer,album));
    }
    if(action==='access-requests'&&!match?.[4]){
      permission(actor,album,'share-external');const deps=albumLinks();
      if(!match?.[3]&&req.method==='GET')return json(res,200,await accessRequests(deps,album));
      if(match?.[3]&&req.method==='POST'){const {input,actor:latest}=await mutationBody(req);permission(latest,album,'share-external');return json(res,200,await decideAccessRequest(deps,album,match[3],input));}
    }
    if(action==='links'){
      permission(actor,album,'share-external');
      const linkId=match?.[3],operation=match?.[4],stamp=Date.now();
      // Every link to this album, however it was made, follows one rule set and can be revoked here.
      if(!linkId&&req.method==='GET'){
        const links=db.prepare(albumViewLinks(false,true)).all(id,album.owner)
          .map(link=>({...link,protected:!!link.protected,status:linkActive(link.expires,stamp)?'active':'expired'}));
        return json(res,200,{links});
      }
      if(!linkId&&req.method==='POST'){const input=await body(req);return json(res,201,await createLink(req,actor,album,input));}
      const existing=linkId&&db.prepare('SELECT * FROM shares WHERE id=? AND album_id=?').get(linkId,album.id);
      if(!existing)throw fail(404,'Link not found.');
      // Copy returns the link's current address; Replace issues a new one and the old address stops working.
      if(operation==='copy'&&req.method==='POST'){
        const {actor:latest}=await mutationBody(req);permission(latest,album,'share-external');
        return json(res,200,await copyAddress(existing.owner,existing.id));
      }
      if(operation==='replace'&&req.method==='POST'){
        const {actor:latest}=await mutationBody(req);permission(latest,album,'share-external');
        if(!linkActive(existing.expires,Date.now()))throw fail(410,'This link expired. Create another link.');
        const token=shareToken(),digest=shareHash(token);
        db.transaction(()=>{
          const result=db.prepare('UPDATE shares SET token_hash=?,updated=MAX(COALESCE(updated,created)+1,?) WHERE id=?').run(digest,Date.now(),existing.id);
          if(!result.changes)throw fail(404,'Link not found.');
          db.prepare(saveAddressSQL).run(digest,storage.shareVault.seal(token,existing.id),existing.id,digest);
        })();
        return json(res,200,{path:'/s/'+token,expires:existing.expires});
      }
      if(!operation&&req.method==='PATCH'){
        const {input,actor:latest}=await mutationBody(req);permission(latest,album,'share-external');
        const update=viewLinkUpdate(input,linkId,id,album.owner,false);
        if(!db.prepare(update.sql).run(...update.args).changes)throw fail(409,'This link changed or expired. Reopen its settings.');
        return json(res,200,{ok:true});
      }
      if(!operation&&req.method==='DELETE'){db.prepare('DELETE FROM shares WHERE id=?').run(existing.id);return json(res,200,{ok:true});}
    }
    if(action==='grants'&&req.method==='GET'){permission(actor,album,'read-grants');const stamp=Date.now(),grants=db.prepare("SELECT g.user_id,g.permission,g.allow_download,u.display_name,u.username,u.avatar_version FROM album_grants g JOIN users u ON u.id=g.user_id AND u.disabled=0 WHERE g.album_id=? ORDER BY COALESCE(u.display_name,u.username),u.id").all(id),members=db.prepare("SELECT id,display_name,username FROM users WHERE disabled=0 AND id!=? AND id NOT IN (SELECT user_id FROM album_grants WHERE album_id=?) ORDER BY COALESCE(display_name,username),id").all(album.owner,id),recipients=db.prepare('SELECT r.id,r.recipient,r.allow_download,r.permission,r.expires_at,r.created,u.display_name,u.username,u.avatar_version,u.email,u.avatar_mime FROM recipient_shares r JOIN users u ON u.id=r.recipient AND u.disabled=0 WHERE r.album_id=? AND r.owner=? ORDER BY r.created,r.id').all(id,album.owner).map(recipient=>({...recipientPublicIdentity(recipient),status:recipient.expires_at!==null&&recipient.expires_at<=stamp?'expired':'active'})),canManageExternal=permits({actor,album,grant:db.prepare('SELECT permission FROM album_grants WHERE album_id=? AND user_id=?').get(id,actor.id)?.permission,action:'share-external'}),
      links=db.prepare(albumViewLinks(false,canManageExternal)).all(id,album.owner).map(link=>({...link,protected:!!link.protected,status:linkActive(link.expires,stamp)?'active':'expired'}));return json(res,200,{grants,members,recipients,guests:[],links,canManageExternal});}
    if(action==='grants'&&req.method==='PUT'){permission(actor,album,'manage-grants');const {input,actor:latest}=await mutationBody(req);permission(latest,album,'manage-grants');const target=db.prepare('SELECT id FROM users WHERE id=? AND disabled=0').get(input.userId),existingGrant=db.prepare('SELECT permission,allow_download FROM album_grants WHERE album_id=? AND user_id=?').get(id,input.userId),existing=existingGrant?.permission,isOwner=latest.id===album.owner;if(!['VIEW','CONTRIBUTE','MANAGE',null].includes(input.permission)||typeof input.userId!=='string'||!target||input.userId===album.owner)throw fail(400,'Choose an active household member and a valid permission.');if(!isOwner&&(input.permission==='MANAGE'||existing==='MANAGE'))throw fail(403,'Only the album owner can change manager access.');if(input.allowDownload!==undefined&&typeof input.allowDownload!=='boolean')throw fail(400,'Choose whether downloads and copies are allowed.');const allowDownload=input.allowDownload===undefined?(existingGrant?.allow_download??1):Number(input.allowDownload);db.transaction(()=>{if(input.permission===null)db.prepare('DELETE FROM album_grants WHERE album_id=? AND user_id=?').run(id,input.userId);else db.prepare('INSERT INTO album_grants(album_id,user_id,permission,allow_download) VALUES(?,?,?,?) ON CONFLICT(album_id,user_id) DO UPDATE SET permission=excluded.permission,allow_download=excluded.allow_download').run(id,input.userId,input.permission,allowDownload);if(input.permission!=='MANAGE')db.prepare('DELETE FROM shares WHERE album_id=? AND owner=?').run(id,input.userId);})();return json(res,200,{ok:true});}
    if(action==='items'&&!match?.[3]&&req.method==='POST'){permission(actor,album,'contribute');const {input,actor:latest}=await mutationBody(req);permission(latest,album,'contribute');const entry=db.prepare('SELECT * FROM entries WHERE id=? AND owner=? AND deleted_at IS NULL').get(input.entryId,latest.id);if(!entry||entry.kind!=='file'||!available(entry))throw fail(404,'Choose an available file from your own space.');if(!album.hidden&&!['image','video'].includes(media.info(entry).kind))throw fail(400,'Albums accept photos and videos.');const position=(db.prepare('SELECT COALESCE(MAX(position),0)+1 value FROM album_items WHERE album_id=?').get(id)?.value||1);db.prepare('INSERT OR IGNORE INTO album_items(album_id,entry_id,contributor,created,position,notification_batch) VALUES(?,?,?,?,?,?)').run(id,entry.id,latest.id,Date.now(),position,notificationBatch(input.notificationBatchId));return json(res,201,{ok:true});}
    if(action==='order'&&req.method==='POST'){permission(actor,album,'edit-album');const {input,actor:latest}=await mutationBody(req);permission(latest,album,'edit-album');if(typeof input.entryId!=='string'||!['earlier','later'].includes(input.direction))throw fail(400,'Choose an album item and direction.');const current=db.prepare('SELECT position FROM album_items WHERE album_id=? AND entry_id=?').get(id,input.entryId);if(!current)throw fail(404,'Album item not found.');const compare=input.direction==='earlier'?'<':'>',order=input.direction==='earlier'?'DESC':'ASC',other=db.prepare(`SELECT entry_id,position FROM album_items WHERE album_id=? AND position ${compare} ? ORDER BY position ${order} LIMIT 1`).get(id,current.position);if(other)db.transaction(()=>{db.prepare('UPDATE album_items SET position=-1 WHERE album_id=? AND entry_id=?').run(id,input.entryId);db.prepare('UPDATE album_items SET position=? WHERE album_id=? AND entry_id=?').run(current.position,id,other.entry_id);db.prepare('UPDATE album_items SET position=? WHERE album_id=? AND entry_id=?').run(other.position,id,input.entryId);db.prepare('UPDATE albums SET updated=? WHERE id=?').run(Date.now(),id);})();return json(res,200,{ok:true,moved:!!other});}
    const entryId=match?.[3],mediaAction=match?.[4];
    if(action==='items'&&entryId){const entry=db.prepare('SELECT e.*,i.contributor album_contributor FROM entries e JOIN album_items i ON i.entry_id=e.id WHERE i.album_id=? AND e.id=?').get(id,entryId);if(!available(entry))throw fail(404,'Album item is unavailable.');
      if(mediaAction==='copy'&&req.method==='POST'){const {input,actor:latest}=await mutationBody(req);const current=db.prepare('SELECT e.*,i.contributor album_contributor FROM entries e JOIN album_items i ON i.entry_id=e.id WHERE i.album_id=? AND e.id=?').get(id,entryId);if(!available(current))throw fail(404,'Album item is unavailable.');permission(latest,album,'copy',current);if(current.kind!=='file')throw fail(400,'Save individual files from this album.');const saved=await saveCopy(current,latest,input,()=>{const fresh=session(req),collection=db.prepare('SELECT * FROM albums WHERE id=?').get(id),item=db.prepare('SELECT e.*,i.contributor album_contributor FROM entries e JOIN album_items i ON i.entry_id=e.id WHERE i.album_id=? AND e.id=?').get(id,entryId);if(!fresh||fresh.id!==latest.id||!collection||!available(item))throw fail(403,'Album access changed.');permission(fresh,collection,'copy',item);});return json(res,201,{entry:withoutUploader(saved)});}
      if(mediaAction==='copy')throw fail(405,'Method not allowed.');
      if(mediaAction==='favourite'){
        permission(actor,album,'view',entry);
        const kind=media.info(entry).kind;if(!['image','video'].includes(kind))throw fail(400,'Only photos and videos can be favourited.');
        if(req.method==='PUT')db.prepare('INSERT OR IGNORE INTO entry_favourites(user_id,entry_id,created) VALUES(?,?,?)').run(actor.id,entry.id,Date.now());
        else if(req.method==='DELETE')db.prepare('DELETE FROM entry_favourites WHERE user_id=? AND entry_id=?').run(actor.id,entry.id);
        else if(req.method!=='GET')throw fail(405,'Method not allowed.');
        return json(res,200,{favourite:!!db.prepare('SELECT 1 FROM entry_favourites WHERE user_id=? AND entry_id=?').get(actor.id,entry.id)});
      }
      if(req.method==='DELETE'&&!mediaAction){permission(actor,album,'remove-item',entry);db.prepare('DELETE FROM album_items WHERE album_id=? AND entry_id=?').run(id,entry.id);return json(res,200,{ok:true});}
      if(['GET','HEAD'].includes(req.method)&&mediaAction){permission(actor,album,mediaAction==='download'?'download':mediaAction==='stream'?'stream':mediaAction==='thumbnail'?'thumbnail':'view',entry);if(mediaAction==='download')return await download(req,res,entry);return await mediaRequest(req,res,url,entry,'/'+mediaAction,true,actor?.id||'');}
    }
    throw fail(405,'Method not allowed.');
  }};
}
