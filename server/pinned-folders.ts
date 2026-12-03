import {entryAvailableSQL} from './policy';
import type {OrganizationDB} from './organization';
import {sharedFolder} from './shared-folder';

export const PINNED_FOLDER_LIMIT=50;
// SQLite version 41 and D1 migration 0060 share these shapes; D1 adds a household trigger.
export const keepOutColumn='ALTER TABLE entries ADD COLUMN keep_out_of_photos INTEGER NOT NULL DEFAULT 0 CHECK(keep_out_of_photos IN (0,1))';
export const keptOutIndex='CREATE INDEX entries_kept_out ON entries(owner,connector_id) WHERE keep_out_of_photos=1';
export const pinnedFolderSchema=`CREATE TABLE pinned_folders(user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,entry_id TEXT NOT NULL REFERENCES entries(id) ON DELETE CASCADE,created INTEGER NOT NULL,PRIMARY KEY(user_id,entry_id));
CREATE INDEX pinned_folders_entry ON pinned_folders(entry_id);`;
const fail=(status:number,message:string)=>Object.assign(Error(message),{status});
type Actor={id:string;household_id?:string};

/** Entries the actor owns or receives through a folder grant on the entry or an ancestor. Targets supply (id,pinned,seq). */
function visibleSQL(targets:string,hosted:boolean){
 return `WITH RECURSIVE targets(id,pinned,seq) AS (${targets}),
 chain(target,id,parent,owner,connector_id,depth) AS (
  SELECT e.id,e.id,e.parent,e.owner,e.connector_id,0 FROM targets t JOIN entries e ON e.id=t.id AND e.deleted_at IS NULL
  UNION ALL SELECT c.target,p.id,p.parent,p.owner,p.connector_id,c.depth+1 FROM chain c JOIN entries p ON p.id=c.parent AND p.owner=c.owner AND p.connector_id IS c.connector_id AND p.deleted_at IS NULL WHERE c.depth<128
 ),visible AS (
  SELECT e.id,e.name,e.kind,e.parent,e.connector_id,e.owner,e.keep_out_of_photos,t.pinned,t.seq,o.display_name,o.username,o.avatar_version,
  (SELECT r.id FROM chain c JOIN recipient_shares r ON r.entry_id=c.id AND r.owner=e.owner JOIN entries root ON root.id=r.entry_id AND root.kind='folder' JOIN users recipient ON recipient.id=r.recipient AND recipient.disabled=0
   WHERE c.target=e.id AND r.recipient=? AND (r.expires_at IS NULL OR r.expires_at>?) ${hosted?'AND recipient.household_id=o.household_id':''}
   ORDER BY CASE r.permission WHEN 'MANAGE' THEN 2 WHEN 'CONTRIBUTE' THEN 1 ELSE 0 END DESC,r.allow_download DESC,r.id LIMIT 1) share_id
  FROM targets t JOIN entries e ON e.id=t.id AND e.deleted_at IS NULL JOIN users o ON o.id=e.owner AND o.disabled=0 LEFT JOIN connectors storage ON storage.id=e.connector_id
  WHERE EXISTS(SELECT 1 FROM chain c WHERE c.target=e.id AND c.parent IS NULL) AND ${hosted?'e.household_id=? AND o.household_id=e.household_id AND (storage.id IS NULL OR storage.household_id=e.household_id)':entryAvailableSQL('e')}
 ) SELECT v.*,r.entry_id share_root,r.permission share_permission,r.allow_download share_download FROM visible v LEFT JOIN recipient_shares r ON r.id=v.share_id WHERE v.owner=? OR v.share_id IS NOT NULL ORDER BY v.pinned DESC,v.seq DESC`;
}
const visible=(db:OrganizationDB,actor:Actor,targets:string,args:any[],hosted:boolean)=>db.all(visibleSQL(targets,hosted),[...args,actor.id,Date.now(),...(hosted?[actor.household_id]:[]),actor.id]);
function folder(row:Record<string,any>){
 const shared=!!row.share_id;
 return{id:row.id,name:row.name,parent:shared&&row.share_root===row.id?null:row.parent,connector_id:row.connector_id,keep_out_of_photos:row.keep_out_of_photos?1:0,pinned:row.pinned,
  owner:{id:row.owner,display_name:row.display_name,username:row.username,avatar_version:row.avatar_version},shared,
  libraryShare:shared?{id:row.share_id,entryId:row.share_root,permission:row.share_permission,allowDownload:!!row.share_download}:null};
}
const pinnedRows=(db:OrganizationDB,actor:Actor,hosted:boolean)=>visible(db,actor,'SELECT entry_id,created,rowid FROM pinned_folders WHERE user_id=?',[actor.id],hosted);

/** Pins are personal; folders the actor can no longer open are skipped, not reported. */
export async function pinnedFolders(db:OrganizationDB,actor:Actor,hosted=false){
 return{folders:(await pinnedRows(db,actor,hosted)).filter(row=>row.kind==='folder').map(folder)};
}

export async function pinFolder(db:OrganizationDB,actor:Actor,id:string,hosted=false){
 const row=(await visible(db,actor,'SELECT ?,0,0',[id],hosted))[0];
 if(!row)throw fail(404,'Folder not found.');
 if(row.kind!=='folder')throw fail(400,'Only folders can be pinned.');
 if(row.share_id)await sharedFolder(db,actor,row.share_id,id);
 const insert=()=>db.run('INSERT INTO pinned_folders(user_id,entry_id,created) SELECT ?,?,? WHERE NOT EXISTS(SELECT 1 FROM pinned_folders WHERE user_id=? AND entry_id=?) AND (SELECT COUNT(*) FROM pinned_folders WHERE user_id=?)<?',[actor.id,id,Date.now(),actor.id,id,actor.id,PINNED_FOLDER_LIMIT]);
 const pinned=async()=>await db.get('SELECT created FROM pinned_folders WHERE user_id=? AND entry_id=?',[actor.id,id]);
 await insert();let created=await pinned();
 if(!created){
  // Pins that became unreachable are invisible, so they must not hold a place under the limit.
  const checked=Date.now(),keep=(await pinnedRows(db,actor,hosted)).filter(item=>item.kind==='folder').map(item=>item.id);
  await db.run(`DELETE FROM pinned_folders WHERE user_id=? AND created<=?${keep.length?` AND entry_id NOT IN (${keep.map(()=>'?').join(',')})`:''}`,[actor.id,checked,...keep]);
  await insert();created=await pinned();
  if(!created)throw fail(409,`You can pin up to ${PINNED_FOLDER_LIMIT} folders. Unpin one to pin another.`);
 }
 return{pinned:true,folder:folder({...row,pinned:created.created})};
}

export async function pinnedFolderRoute(db:OrganizationDB,actor:Actor,path:string,method:string,hosted=false){
 if(path==='/api/pinned-folders'){if(method!=='GET')throw fail(405,'Method not allowed.');return pinnedFolders(db,actor,hosted);}
 const match=/^\/api\/pinned-folders\/([^/]+)$/.exec(path);if(!match)return null;
 if(!/^[0-9a-f-]{36}$/.test(match[1]))throw fail(404,'Folder not found.');
 if(method==='PUT')return pinFolder(db,actor,match[1],hosted);
 // Unpinning never checks access, so people can remove folders they can no longer open.
 if(method==='DELETE'){await db.run('DELETE FROM pinned_folders WHERE user_id=? AND entry_id=?',[actor.id,match[1]]);return{pinned:false};}
 throw fail(405,'Method not allowed.');
}

/** Only the owner switches a folder out of Photos; subfolders inherit it through the Library feed query. */
export async function keepOutOfPhotos(db:OrganizationDB,actor:Actor,entry:Record<string,any>,method:string,hosted=false){
 if(entry.kind!=='folder')throw fail(400,'Choose a folder to keep out of Photos.');
 if(['PUT','DELETE'].includes(method)){
  if(entry.owner!==actor.id)throw fail(403,'Only the folder owner can keep it out of Photos.');
  await db.run(`UPDATE entries SET keep_out_of_photos=? WHERE id=? AND owner=? AND kind='folder' AND deleted_at IS NULL${hosted?' AND household_id=?':''}`,[method==='PUT'?1:0,entry.id,actor.id,...(hosted?[actor.household_id]:[])]);
 }else if(method!=='GET')throw fail(405,'Method not allowed.');
 const row=await db.get(`WITH RECURSIVE ancestors(id,parent,keep,depth) AS (SELECT id,parent,keep_out_of_photos,0 FROM entries WHERE id=? AND owner=? AND deleted_at IS NULL
  UNION ALL SELECT e.id,e.parent,e.keep_out_of_photos,a.depth+1 FROM entries e JOIN ancestors a ON e.id=a.parent WHERE e.owner=? AND e.connector_id IS ? AND e.deleted_at IS NULL AND a.depth<128)
  SELECT MAX(CASE WHEN depth=0 THEN keep END) own,MAX(CASE WHEN depth>0 THEN keep ELSE 0 END) inherited FROM ancestors`,[entry.id,entry.owner,entry.owner,entry.connector_id]);
 return{keepOutOfPhotos:!!row?.own,inherited:!!row?.inherited};
}
