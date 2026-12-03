// Read-only audience snapshot. Callers must authorize ownership and storage access first.
const inputSQL=`WITH RECURSIVE input(entry,owner,stamp) AS (VALUES(?,?,?)),
 ancestors(id,parent,connector_id,depth) AS (SELECT e.id,e.parent,e.connector_id,0 FROM entries e,input c WHERE e.id=c.entry AND e.owner=c.owner AND e.deleted_at IS NULL
 UNION ALL SELECT e.id,e.parent,e.connector_id,a.depth+1 FROM entries e JOIN ancestors a ON e.id=a.parent,input c WHERE e.owner=c.owner AND e.connector_id IS a.connector_id AND e.deleted_at IS NULL AND a.depth<128)`;
// Deletion reaches everything inside a folder; viewing one entry only inherits from folders above it.
const scopeSQL=inputSQL+`,
 tree(id) AS (SELECT e.id FROM entries e,input c WHERE e.id=c.entry AND e.owner=c.owner AND e.deleted_at IS NULL
 UNION SELECT e.id FROM entries e JOIN tree t ON e.parent=t.id,input c WHERE e.owner=c.owner AND e.deleted_at IS NULL),
 targets(id) AS (SELECT id FROM tree UNION SELECT id FROM ancestors),
 collections(id) AS (SELECT DISTINCT a.id FROM albums a JOIN album_items i ON i.album_id=a.id JOIN tree t ON t.id=i.entry_id,input c WHERE a.owner=c.owner)`;
const viewScopeSQL=inputSQL+`,
 tree(id) AS (SELECT id FROM ancestors WHERE depth=0),
 targets(id) AS (SELECT id FROM ancestors),
 collections(id) AS (SELECT DISTINCT a.id FROM albums a JOIN album_items i ON i.album_id=a.id JOIN tree t ON t.id=i.entry_id,input c WHERE a.owner=c.owner)`;
const audienceSQL=`SELECT 'account' kind,u.id,u.display_name,u.username FROM recipient_shares r JOIN users u ON u.id=r.recipient AND u.disabled=0,input c
 WHERE r.owner=c.owner AND (r.expires_at IS NULL OR r.expires_at>c.stamp) AND (r.entry_id IN targets OR r.album_id IN collections)
 UNION SELECT 'account',u.id,u.display_name,u.username FROM album_grants g JOIN users u ON u.id=g.user_id AND u.disabled=0 WHERE g.album_id IN collections
 UNION SELECT 'link',s.id,NULL,NULL FROM shares s,input c WHERE s.owner=c.owner AND (s.expires=0 OR s.expires>c.stamp) AND (s.entry_id IN targets OR s.album_id IN collections)`;
// Report membership in someone else's album without exposing its private audience.
const otherAlbumsSQL=`SELECT 'other-album',NULL,NULL,NULL WHERE EXISTS(
 SELECT 1 FROM album_items i JOIN albums a ON a.id=i.album_id JOIN tree t ON t.id=i.entry_id
 JOIN users u ON u.id=a.owner AND u.disabled=0,input c WHERE a.owner<>c.owner)`;
const guestsSQL=`UNION SELECT 'guest',lower(i.email),i.email,NULL FROM folder_guest_invites i,input c WHERE i.owner=c.owner AND i.access_expires>c.stamp AND i.entry_id IN targets
 UNION SELECT 'guest',lower(i.email),i.email,NULL FROM album_guest_invites i,input c WHERE i.access_expires>c.stamp AND i.album_id IN collections`;
export async function deletionImpact(db:{all:(sql:string,args:any[])=>any},entry:{id:string;owner:string},hosted=false){
 // D1 permits at most five branches in a compound SELECT. Keep the private
 // album-membership probe separate; either failure must still block deletion.
 const args=[entry.id,entry.owner,Date.now()];
 const rows=await db.all(scopeSQL+' '+audienceSQL+(hosted?' '+guestsSQL:''),args);
 const otherAlbums=await db.all(scopeSQL+' '+otherAlbumsSQL,args);
 const people=new Map<string,{id:string;name:string}>(),links=new Set<string>();
 for(const row of rows){if(row.kind==='link')links.add(row.id);else if(row.kind!=='other-album'&&row.id!==entry.owner){const id=row.kind+':'+row.id;people.set(id,{id,name:row.display_name||row.username||'OpenBacky account'});}}
 return{people:[...people.values()].sort((a,b)=>a.name.localeCompare(b.name)),linkIds:[...links],...(otherAlbums.length>0?{inOtherAlbums:true}:{})};
}

// Who can see one entry, with the route each person, guest or link uses. Names
// only the owner's own folders and albums; tokens and their hashes never leave.
const routeSQL=(column:string,table:string)=>`CASE WHEN ${column}.entry_id=c.entry THEN 'direct' WHEN ${column}.entry_id IS NOT NULL THEN 'folder' WHEN ${table}.hidden=1 THEN 'collection' ELSE 'album' END route,
 COALESCE(${column}.entry_id,${column}.album_id) source_id,CASE WHEN ${column}.entry_id=c.entry THEN NULL WHEN ${column}.entry_id IS NOT NULL THEN fe.name ELSE ${table}.title END source_name`;
const sourceJoinSQL=(column:string,table:string)=>`LEFT JOIN entries fe ON fe.id=${column}.entry_id LEFT JOIN albums ${table} ON ${table}.id=${column}.album_id`;
const viewPeopleSQL=`SELECT u.id,u.display_name,u.username,${routeSQL('r','ra')},r.permission,r.expires_at,r.allow_download FROM recipient_shares r JOIN users u ON u.id=r.recipient AND u.disabled=0 ${sourceJoinSQL('r','ra')},input c
 WHERE r.owner=c.owner AND u.id<>c.owner AND (r.expires_at IS NULL OR r.expires_at>c.stamp) AND (r.entry_id IN targets OR r.album_id IN collections)
 UNION ALL SELECT u.id,u.display_name,u.username,CASE WHEN a.hidden=1 THEN 'collection-member' ELSE 'album-member' END,a.id,a.title,g.permission,NULL,g.allow_download FROM album_grants g JOIN albums a ON a.id=g.album_id JOIN users u ON u.id=g.user_id AND u.disabled=0,input c WHERE g.album_id IN collections AND u.id<>c.owner`;
const viewLinksSQL=`SELECT s.id,${routeSQL('s','sa')},s.expires,s.allow_download FROM shares s ${sourceJoinSQL('s','sa')},input c
 WHERE s.owner=c.owner AND (s.expires=0 OR s.expires>c.stamp) AND (s.entry_id IN targets OR s.album_id IN collections)`;
const viewGuestsSQL=`SELECT lower(i.email) email,CASE WHEN i.entry_id=c.entry THEN 'direct' ELSE 'folder' END route,i.entry_id source_id,fe.name source_name,i.permission,i.access_expires,i.allow_download FROM folder_guest_invites i JOIN entries fe ON fe.id=i.entry_id,input c WHERE i.owner=c.owner AND i.access_expires>c.stamp AND i.entry_id IN targets
 UNION ALL SELECT lower(i.email),CASE WHEN a.hidden=1 THEN 'collection' ELSE 'album' END,a.id,a.title,i.permission,i.access_expires,i.allow_download FROM album_guest_invites i JOIN albums a ON a.id=i.album_id,input c WHERE i.access_expires>c.stamp AND i.album_id IN collections`;
const viewAlbumsSQL=`SELECT a.id,a.title FROM albums a WHERE a.id IN collections AND a.hidden=0 ORDER BY lower(a.title),a.id`;
type Access={route:string;source:{id:string;name:string}|null;permission:string|null;expiresAt:number|null;allowDownload:boolean};
const access=(row:any,expires:number|null):Access=>({route:row.route,source:row.route==='direct'?null:{id:row.source_id,name:row.source_name||''},permission:row.permission??null,expiresAt:expires,allowDownload:!!row.allow_download});
const byAccess=(a:Access,b:Access)=>a.route.localeCompare(b.route)||String(a.source?.name||'').localeCompare(String(b.source?.name||''))||String(a.source?.id||'').localeCompare(String(b.source?.id||''));
export async function entryAudience(db:{all:(sql:string,args:any[])=>any},entry:{id:string;owner:string},hosted=false){
 // Separate statements keep every D1 compound SELECT within five branches.
 const args=[entry.id,entry.owner,Date.now()],query=(sql:string)=>db.all(viewScopeSQL+' '+sql,args);
 const [albums,personRows,linkRows,guestRows,otherAlbums]=await Promise.all([query(viewAlbumsSQL),query(viewPeopleSQL),query(viewLinksSQL),hosted?query(viewGuestsSQL):[],query(otherAlbumsSQL)]);
 const people=new Map<string,{id:string;name:string;username:string|null;access:Access[]}>(),guests=new Map<string,{email:string;access:Access[]}>();
 for(const row of personRows){const person=people.get(row.id)||{id:row.id,name:row.display_name||row.username||'OpenBacky account',username:row.username??null,access:[]};person.access.push(access(row,row.expires_at??null));people.set(row.id,person);}
 for(const row of guestRows){const guest=guests.get(row.email)||{email:row.email,access:[]};guest.access.push(access(row,row.access_expires));guests.set(row.email,guest);}
 return{
  albums:albums.map((album:any)=>({id:album.id,title:album.title})),
  inOtherAlbums:otherAlbums.length>0,
  people:[...people.values()].map(person=>({...person,access:person.access.sort(byAccess)})).sort((a,b)=>a.name.localeCompare(b.name)||a.id.localeCompare(b.id)),
  guests:[...guests.values()].map(guest=>({...guest,access:guest.access.sort(byAccess)})).sort((a,b)=>a.email.localeCompare(b.email)),
  links:linkRows.map((row:any)=>({id:row.id,...access(row,row.expires===0?null:row.expires)})).sort((a:any,b:any)=>byAccess(a,b)||a.id.localeCompare(b.id))
 };
}
