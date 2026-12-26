import {fingerprintSchema,verifiedPartsSchema,fingerprintIndexSchema} from './content-fingerprints';
import {notificationPermissionColumn,albumSharedTrigger,albumAccessTrigger,folderAccessTrigger} from './notification-events';
import {passkeySchema} from './passkey-store';
import {albumLinksSchema} from './album-links-schema.ts';
import {orderedPage} from './list-order.ts';
import {pushSchema} from './push.ts';
import {folderSchema} from './folder-schema.ts';
import {notificationSchema,notificationSourceTriggers} from './notification-schema.ts';
import {notificationGroupColumns,notificationGroupRetention,notificationGroupTrigger,browserGroupPush,nativeGroupPush,albumActivityTrigger,albumActivityBackfill,albumRecipientTrigger} from './notification-groups.ts';
import {organizationSchema,organizationSourceTriggers} from './organization-schema.ts';
import {sqliteDeviceSessionSchema} from './device-sessions.ts';
import {sqliteDevicePushSchema} from './device-push.ts';
import { randomUUID,createHash } from 'node:crypto';
import {videoSchema} from '../media-container/video-contract';
import {accountContactSchema} from './contact-schema.ts';
import {keepOutColumn,keptOutIndex,pinnedFolderSchema} from './pinned-folders.ts';
import {sharedFilmSchema} from './shared-film-schema';
import {albumFilmSchema} from './album-film-schema';
import {filmMembersSchema} from './film-members-schema';
import {albumSeriesSchema} from './album-series-schema';
export const SCHEMA_VERSION=57;
export function migrateCore(db) {
  const version=db.prepare('PRAGMA user_version').get().user_version;
  if(version>SCHEMA_VERSION)throw Error('Database schema is newer than this application. Restore a compatible backup.');
  if(version>=4){migrateRecovery(db);migrateIdentity(db);migrateAvatars(db);migrateRecipients(db);migrateEntitlements(db);migrateAlbumLifecycle(db);migrateAlbumOrder(db);migrateAlbumUploads(db);migrateBatches(db);migrateMediaMetadata(db);migrateReactions(db);migrateOrganization(db);migrateNotifications(db);migrateFolderContributions(db);migratePush(db);migrateMediaSocial(db);migrateRecipientExpiry(db);migrateAccessDelivery(db);migrateAlbumDescriptions(db);migrateExternalContributions(db);migrateReceivedMediaSocial(db);migrateDeviceSessions(db);migrateDevicePush(db);migrateVideo(db);migrateFocalPoint(db);migrateAlbumDestination(db);migrateAlbumExports(db);migrateHiddenCollections(db);migrateUploaders(db);migrateNotificationGroups(db);migrateAccountContacts(db);migrateFolderInviters(db);migratePasskeys(db);migrateNotificationEvents(db);migrateContentFingerprints(db);migrateFingerprintIndex(db);migrateFolderPreferences(db);migrateAlbumUploadCopies(db);migrateShareAddresses(db);migrateAlbumFilms(db);migrateSharedFilms(db);migrateFilmMembers(db);migrateEntryEdits(db);migrateAlbumLinks(db);migrateAlbumGuestUploads(db);migrateGuestGallery(db);migrateGuestLinkVisibility(db);migrateGuestConsent(db);migrateLinkDates(db);migrateGuestNames(db);migrateSetupKeys(db);migrateAlbumActivity(db);migrateAlbumSeries(db);return;}
  db.transaction(()=>{db.exec(`
    ALTER TABLE entries ADD COLUMN deleted_at INTEGER;
    ALTER TABLE entries ADD COLUMN trash_root TEXT;
    DROP INDEX sibling_names;
    CREATE UNIQUE INDEX sibling_names ON entries(owner,IFNULL(connector_id,''),IFNULL(parent,''),name) WHERE deleted_at IS NULL;
    ALTER TABLE shares ADD COLUMN password_hash TEXT;
    ALTER TABLE shares ADD COLUMN allow_download INTEGER NOT NULL DEFAULT 1;
    CREATE TABLE albums(id TEXT PRIMARY KEY,owner TEXT NOT NULL REFERENCES users(id),title TEXT NOT NULL,description TEXT NOT NULL DEFAULT '',created INTEGER NOT NULL);
    CREATE TABLE album_grants(album_id TEXT NOT NULL REFERENCES albums(id) ON DELETE CASCADE,user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,permission TEXT NOT NULL CHECK(permission IN ('VIEW','CONTRIBUTE','MANAGE')),PRIMARY KEY(album_id,user_id));
    CREATE TABLE album_items(album_id TEXT NOT NULL REFERENCES albums(id) ON DELETE CASCADE,entry_id TEXT NOT NULL REFERENCES entries(id) ON DELETE CASCADE,contributor TEXT NOT NULL REFERENCES users(id),created INTEGER NOT NULL,PRIMARY KEY(album_id,entry_id));
    ALTER TABLE shares RENAME TO shares_legacy;
    CREATE TABLE shares(id TEXT PRIMARY KEY,token_hash TEXT UNIQUE NOT NULL,entry_id TEXT REFERENCES entries(id) ON DELETE CASCADE,owner TEXT NOT NULL REFERENCES users(id),expires INTEGER NOT NULL,created INTEGER NOT NULL,password_hash TEXT,allow_download INTEGER NOT NULL DEFAULT 1,album_id TEXT REFERENCES albums(id) ON DELETE CASCADE,CHECK((entry_id IS NULL)!=(album_id IS NULL)));
    INSERT INTO shares(id,token_hash,entry_id,owner,expires,created,password_hash,allow_download) SELECT id,token_hash,entry_id,owner,expires,created,password_hash,allow_download FROM shares_legacy;
    DROP TABLE shares_legacy;
    CREATE TABLE share_sessions(token_hash TEXT PRIMARY KEY,share_id TEXT NOT NULL REFERENCES shares(id) ON DELETE CASCADE,expires INTEGER NOT NULL);
    CREATE TABLE activity(id INTEGER PRIMARY KEY AUTOINCREMENT,actor TEXT,space TEXT,action TEXT NOT NULL,target TEXT,time INTEGER NOT NULL,outcome TEXT NOT NULL,request_id TEXT NOT NULL);
    CREATE INDEX activity_space ON activity(space,id);
    ALTER TABLE pending_objects ADD COLUMN attempts INTEGER NOT NULL DEFAULT 0;
    ALTER TABLE pending_objects ADD COLUMN next_attempt INTEGER NOT NULL DEFAULT 0;
    ALTER TABLE pending_objects ADD COLUMN error TEXT;
    CREATE TABLE local_cleanup(id TEXT PRIMARY KEY,attempts INTEGER NOT NULL DEFAULT 0,error TEXT);
    CREATE TABLE upload_sessions(id TEXT PRIMARY KEY,owner TEXT NOT NULL REFERENCES users(id),parent TEXT,connector_id TEXT REFERENCES connectors(id) ON DELETE SET NULL,name TEXT NOT NULL,size INTEGER NOT NULL,mime TEXT NOT NULL,offset INTEGER NOT NULL DEFAULT 0,multipart_id TEXT,object_key TEXT,version_id TEXT,created INTEGER NOT NULL,expires INTEGER NOT NULL,status TEXT NOT NULL DEFAULT 'pending');
    CREATE TABLE upload_parts(session_id TEXT NOT NULL REFERENCES upload_sessions(id) ON DELETE CASCADE,offset INTEGER NOT NULL,size INTEGER NOT NULL,digest TEXT NOT NULL,etag TEXT,PRIMARY KEY(session_id,offset));
    CREATE INDEX entries_page ON entries(owner,connector_id,parent,created,id);
    PRAGMA user_version=4;`);
  db.exec('CREATE TABLE page_sequence(id INTEGER PRIMARY KEY AUTOINCREMENT)');for(const table of ['users','entries','shares','connectors','albums']){db.exec(`ALTER TABLE ${table} ADD COLUMN page_key INTEGER NOT NULL DEFAULT 0`);for(const item of db.prepare(`SELECT id FROM ${table} ORDER BY created,id`).all()){const result=db.prepare('INSERT INTO page_sequence DEFAULT VALUES').run();db.prepare(`UPDATE ${table} SET page_key=? WHERE id=?`).run(Number(result.lastInsertRowid),item.id);}db.exec(`CREATE INDEX ${table}_page_key ON ${table}(page_key);CREATE TRIGGER ${table}_page_insert AFTER INSERT ON ${table} BEGIN INSERT INTO page_sequence VALUES(NULL); UPDATE ${table} SET page_key=last_insert_rowid() WHERE id=NEW.id; DELETE FROM page_sequence; END;`);}db.exec('DELETE FROM page_sequence');})();
  migrateRecovery(db);migrateIdentity(db);migrateAvatars(db);migrateRecipients(db);migrateEntitlements(db);migrateAlbumLifecycle(db);migrateAlbumOrder(db);migrateAlbumUploads(db);migrateBatches(db);migrateMediaMetadata(db);migrateReactions(db);migrateOrganization(db);migrateNotifications(db);migrateFolderContributions(db);migratePush(db);migrateMediaSocial(db);migrateRecipientExpiry(db);migrateAccessDelivery(db);migrateAlbumDescriptions(db);migrateExternalContributions(db);migrateReceivedMediaSocial(db);migrateDeviceSessions(db);migrateDevicePush(db);migrateVideo(db);migrateFocalPoint(db);migrateAlbumDestination(db);migrateAlbumExports(db);migrateHiddenCollections(db);migrateUploaders(db);migrateNotificationGroups(db);migrateAccountContacts(db);migrateFolderInviters(db);migratePasskeys(db);migrateNotificationEvents(db);migrateContentFingerprints(db);migrateFingerprintIndex(db);migrateFolderPreferences(db);migrateAlbumUploadCopies(db);migrateShareAddresses(db);migrateAlbumFilms(db);migrateSharedFilms(db);migrateFilmMembers(db);migrateEntryEdits(db);migrateAlbumLinks(db);migrateAlbumGuestUploads(db);migrateGuestGallery(db);migrateGuestLinkVisibility(db);migrateGuestConsent(db);migrateLinkDates(db);migrateGuestNames(db);migrateSetupKeys(db);migrateAlbumActivity(db);migrateAlbumSeries(db);
}
function migratePasskeys(db){if(db.prepare('PRAGMA user_version').get().user_version>=37)return;db.transaction(()=>{db.exec(passkeySchema);db.exec('PRAGMA user_version=37');})();}
function migrateFolderInviters(db){if(db.prepare('PRAGMA user_version').get().user_version>=36)return;db.transaction(()=>{if(db.prepare("SELECT 1 FROM sqlite_master WHERE name='recipient_shares'").get())db.exec('ALTER TABLE recipient_shares ADD COLUMN invited_by TEXT REFERENCES users(id) ON DELETE SET NULL');db.exec('PRAGMA user_version=36');})();}
function migrateAccountContacts(db){if(db.prepare('PRAGMA user_version').get().user_version>=35)return;db.transaction(()=>{if(db.prepare("SELECT 1 FROM sqlite_master WHERE name='recipient_shares'").get())db.exec(accountContactSchema);db.exec('PRAGMA user_version=35');})();}
function migrateIdentity(db) {
  if(db.prepare('PRAGMA user_version').get().user_version>=6)return;
  db.transaction(()=>db.exec(`
    ALTER TABLE users ADD COLUMN display_name TEXT;
    ALTER TABLE users ADD COLUMN username TEXT;
    UPDATE users SET display_name=substr(email,1,instr(email,'@')-1),username='user_'||substr(replace(id,'-',''),1,12);
    CREATE UNIQUE INDEX users_username_unique ON users(username COLLATE NOCASE);
    PRAGMA user_version=6;
  `))();
}
function migrateAvatars(db) {
  if(db.prepare('PRAGMA user_version').get().user_version>=7)return;
  db.transaction(()=>db.exec(`
    ALTER TABLE users ADD COLUMN avatar_mime TEXT;
    ALTER TABLE users ADD COLUMN avatar_version INTEGER NOT NULL DEFAULT 0;
    PRAGMA user_version=7;
  `))();
}
function migrateRecipients(db) {
  if(db.prepare('PRAGMA user_version').get().user_version>=8)return;
  db.transaction(()=>db.exec(`
    CREATE TABLE recipient_shares(id TEXT PRIMARY KEY,owner TEXT NOT NULL REFERENCES users(id),recipient TEXT NOT NULL REFERENCES users(id),entry_id TEXT REFERENCES entries(id) ON DELETE CASCADE,album_id TEXT REFERENCES albums(id) ON DELETE CASCADE,allow_download INTEGER NOT NULL DEFAULT 1,created INTEGER NOT NULL,page_key INTEGER NOT NULL DEFAULT 0,CHECK(owner!=recipient),CHECK((entry_id IS NULL)!=(album_id IS NULL)));
    CREATE UNIQUE INDEX recipient_share_target ON recipient_shares(recipient,IFNULL(entry_id,''),IFNULL(album_id,''));
    CREATE INDEX recipient_share_received ON recipient_shares(recipient,page_key,id);
    CREATE INDEX recipient_share_sent ON recipient_shares(owner,page_key,id);
    PRAGMA user_version=8;
  `))();
}
function migrateEntitlements(db) {
  if(db.prepare('PRAGMA user_version').get().user_version>=9)return;
  db.transaction(()=>db.exec(`
    CREATE TABLE workspace_entitlements(workspace TEXT PRIMARY KEY,definition_version INTEGER NOT NULL,max_storage_bytes INTEGER,max_upload_bytes INTEGER,max_members INTEGER,max_connectors INTEGER,max_private_shares INTEGER,updated INTEGER NOT NULL,updated_by TEXT REFERENCES users(id));
    PRAGMA user_version=9;
  `))();
}
function migrateAlbumLifecycle(db) {
  if(db.prepare('PRAGMA user_version').get().user_version>=10)return;
  if(!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='albums'").get()){db.exec('PRAGMA user_version=10');return;}
  db.transaction(()=>db.exec(`
    ALTER TABLE albums ADD COLUMN updated INTEGER;
    ALTER TABLE albums ADD COLUMN archived INTEGER NOT NULL DEFAULT 0 CHECK(archived IN (0,1));
    ALTER TABLE albums ADD COLUMN cover_entry_id TEXT;
    UPDATE albums SET updated=created;
    CREATE INDEX albums_owner_archived ON albums(owner,archived,page_key,id);
    PRAGMA user_version=10;
  `))();
}
function migrateAlbumOrder(db) {
  if(db.prepare('PRAGMA user_version').get().user_version>=11)return;
  if(!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='album_items'").get()){db.exec('PRAGMA user_version=11');return;}
  db.transaction(()=>db.exec(`
    ALTER TABLE album_items ADD COLUMN position INTEGER NOT NULL DEFAULT 0;
    UPDATE album_items SET position=(SELECT COUNT(*) FROM album_items earlier WHERE earlier.album_id=album_items.album_id AND (earlier.created<album_items.created OR (earlier.created=album_items.created AND earlier.entry_id<=album_items.entry_id)));
    CREATE UNIQUE INDEX album_items_position ON album_items(album_id,position);
    PRAGMA user_version=11;
  `))();
}
function migrateAlbumUploads(db) {
  if(db.prepare('PRAGMA user_version').get().user_version>=12)return;
  if(!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='albums'").get()||!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='upload_sessions'").get()){db.exec('PRAGMA user_version=12');return;}
  db.transaction(()=>db.exec(`
    ALTER TABLE albums ADD COLUMN upload_connector_id TEXT REFERENCES connectors(id) ON DELETE SET NULL;
    ALTER TABLE upload_sessions ADD COLUMN album_id TEXT REFERENCES albums(id) ON DELETE CASCADE;
    ALTER TABLE upload_sessions ADD COLUMN contributor TEXT REFERENCES users(id);
    CREATE INDEX upload_album_contributor ON upload_sessions(album_id,contributor,status,expires);
    PRAGMA user_version=12;
  `))();
}
function migrateBatches(db) {
  if(db.prepare('PRAGMA user_version').get().user_version>=13)return;
  db.transaction(()=>db.exec(`
    CREATE TABLE batch_operations(id TEXT PRIMARY KEY,owner TEXT NOT NULL REFERENCES users(id),kind TEXT NOT NULL CHECK(kind IN ('move','copy')),destination_parent TEXT,destination_connector TEXT,status TEXT NOT NULL CHECK(status IN ('pending','running','completed','completed_with_errors','cancelled')),total INTEGER NOT NULL,completed INTEGER NOT NULL DEFAULT 0,failed INTEGER NOT NULL DEFAULT 0,cancel_requested INTEGER NOT NULL DEFAULT 0,created INTEGER NOT NULL,updated INTEGER NOT NULL);
    CREATE TABLE batch_items(batch_id TEXT NOT NULL REFERENCES batch_operations(id) ON DELETE CASCADE,entry_id TEXT NOT NULL,source_modified INTEGER NOT NULL,status TEXT NOT NULL CHECK(status IN ('pending','processing','completed','failed')),error TEXT,result_entry_id TEXT,position INTEGER NOT NULL,updated INTEGER NOT NULL,PRIMARY KEY(batch_id,entry_id));
    CREATE INDEX batch_owner_created ON batch_operations(owner,created DESC);
    CREATE INDEX batch_items_work ON batch_items(batch_id,status,position);
    PRAGMA user_version=13;
  `))();
}
function migrateMediaMetadata(db) {
  if(db.prepare('PRAGMA user_version').get().user_version>=14)return;
  db.transaction(()=>{
    db.exec(`
    ALTER TABLE batch_operations ADD COLUMN source_share TEXT;
    ALTER TABLE batch_operations ADD COLUMN reserved_bytes INTEGER NOT NULL DEFAULT 0;
    ALTER TABLE batch_items ADD COLUMN requested_name TEXT;
    `);
    if(db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='entries'").get())db.exec(`
      ALTER TABLE entries ADD COLUMN capture_time INTEGER;
      ALTER TABLE entries ADD COLUMN media_width INTEGER;
      ALTER TABLE entries ADD COLUMN media_height INTEGER;
      ALTER TABLE entries ADD COLUMN duration_ms INTEGER;
      ALTER TABLE entries ADD COLUMN orientation INTEGER;
      ALTER TABLE entries ADD COLUMN codec TEXT;
      ALTER TABLE entries ADD COLUMN container TEXT;
      CREATE INDEX entries_media_capture ON entries(owner,capture_time,page_key);
    `);
    db.exec('PRAGMA user_version=14');
  })();
}
function migrateFolderContributions(db){
  if(db.prepare('PRAGMA user_version').get().user_version>=18)return;
  db.transaction(()=>{if(db.prepare("SELECT 1 FROM sqlite_master WHERE name='entries'").get()&&db.prepare("SELECT 1 FROM sqlite_master WHERE name='upload_sessions'").get())db.exec(folderSchema('upload_sessions'));db.exec('PRAGMA user_version=18');})();
}
function migrateNotifications(db){
  if(db.prepare('PRAGMA user_version').get().user_version>=17)return;
  db.transaction(()=>{db.exec(notificationSchema);if(db.prepare("SELECT 1 FROM sqlite_master WHERE name='album_items'").get())db.exec(notificationSourceTriggers);db.exec('PRAGMA user_version=17');})();
}
function migrateOrganization(db){
  if(db.prepare('PRAGMA user_version').get().user_version>=16)return;
  db.transaction(()=>{db.exec(organizationSchema);if(db.prepare("SELECT 1 FROM sqlite_master WHERE name='album_items'").get())db.exec(organizationSourceTriggers);db.exec('PRAGMA user_version=16');})();
}
function migrateReactions(db) {
  if(db.prepare('PRAGMA user_version').get().user_version>=15)return;
  db.transaction(()=>{
    db.exec("CREATE TABLE album_reactions(album_id TEXT NOT NULL REFERENCES albums(id) ON DELETE CASCADE,target TEXT NOT NULL DEFAULT '',user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,reaction TEXT NOT NULL CHECK(reaction IN ('love','like','celebrate')),created INTEGER NOT NULL,PRIMARY KEY(album_id,target,user_id,reaction))");
    if(db.prepare("SELECT 1 FROM sqlite_master WHERE name='album_items'").get())db.exec("CREATE TRIGGER reaction_item_removed AFTER DELETE ON album_items BEGIN DELETE FROM album_reactions WHERE album_id=OLD.album_id AND target=OLD.entry_id; END");
    db.exec('PRAGMA user_version=15');
  })();
}
function migrateRecovery(db) {
  if(db.prepare('PRAGMA user_version').get().user_version>=5)return;
  db.transaction(()=>db.exec(`
    ALTER TABLE upload_sessions ADD COLUMN cleanup_attempts INTEGER NOT NULL DEFAULT 0;
    ALTER TABLE upload_sessions ADD COLUMN cleanup_next_attempt INTEGER NOT NULL DEFAULT 0;
    ALTER TABLE upload_sessions ADD COLUMN cleanup_error TEXT;
    ALTER TABLE upload_sessions ADD COLUMN replaces_id TEXT;
    ALTER TABLE upload_sessions ADD COLUMN replaces_modified INTEGER;
    CREATE INDEX upload_cleanup ON upload_sessions(expires,cleanup_next_attempt);
    UPDATE shares SET expires=1 WHERE expires=0;
    PRAGMA user_version=5;
  `))();
}
export function audit(db,{actor=null,space=null,action,target=null,outcome='success',requestId=randomUUID()}) {
  db.prepare('INSERT INTO activity(actor,space,action,target,time,outcome,request_id) VALUES(?,?,?,?,?,?,?)').run(actor,space,action,target,Date.now(),outcome,requestId);
}
/** Keyset over immutable creation keys; cursor is bound to its listing context. */
export function page(db,{table,where='1=1',params=[],url,scope,columns='*',key='page_key',direction='ASC',foldersFirst=false,photoRuntime=undefined}) {
  if(url.searchParams.has('sort')&&['entries','albums'].includes(table)){const query=orderedPage({table,where,params,url,scope,columns,album:table==='albums',foldersFirst,photoRuntime});return query.finish(db.prepare(query.sql).all(...query.params));}
  const limit=Number(url.searchParams.get('limit')||100);
  if(!Number.isInteger(limit)||limit<1||limit>200)throw Object.assign(new Error('Choose a page size from 1 to 200.'),{status:400});
  const signature=createHash('sha256').update(scope).digest('hex').slice(0,24);
  let cursor=null;
  try {if(url.searchParams.has('cursor')){cursor=JSON.parse(Buffer.from(url.searchParams.get('cursor'),'base64url').toString());if(cursor.scope!==signature||!Number.isSafeInteger(cursor.value)||typeof cursor.id!=='string')throw Error();}}
  catch{throw Object.assign(new Error('This page cursor is invalid. Refresh the list.'),{status:400});}
  const compare=direction==='DESC'?'<':'>';
  const rows=db.prepare(`SELECT ${columns}${columns==='*'?'':','+key} FROM ${table} WHERE (${where}) ${cursor?`AND (${key} ${compare} ? OR (${key}=? AND id ${compare} ?))`:''} ORDER BY ${key} ${direction},id ${direction} LIMIT ?`).all(...params,...(cursor?[cursor.value,cursor.value,cursor.id]:[]),limit+1);
  const hasMore=rows.length>limit;const items=rows.slice(0,limit);const last=items.at(-1);
  return {items,limit,nextCursor:hasMore?Buffer.from(JSON.stringify({scope:signature,value:last[key],id:String(last.id)})).toString('base64url'):null};
}

function migratePush(db){if(db.prepare('PRAGMA user_version').get().user_version>=19)return;db.transaction(()=>{if(db.prepare("SELECT 1 FROM sqlite_master WHERE name='sessions'").get())db.exec(pushSchema('token'));db.exec('PRAGMA user_version=19');})();}
function migrateMediaSocial(db){
  if(db.prepare('PRAGMA user_version').get().user_version>=20)return;
  db.transaction(()=>{
    db.exec(`
    DROP TRIGGER IF EXISTS reaction_item_removed;
    DROP TRIGGER IF EXISTS notify_reaction;
    ALTER TABLE album_reactions RENAME TO album_reactions_legacy;
    CREATE TABLE album_reactions(album_id TEXT NOT NULL REFERENCES albums(id) ON DELETE CASCADE,target TEXT NOT NULL DEFAULT '',user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,reaction TEXT NOT NULL,created INTEGER NOT NULL,PRIMARY KEY(album_id,target,user_id));
    INSERT INTO album_reactions(album_id,target,user_id,reaction,created)
      SELECT album_id,target,user_id,CASE reaction WHEN 'love' THEN '❤️' WHEN 'like' THEN '👍' WHEN 'celebrate' THEN '🎉' ELSE reaction END,created FROM (
        SELECT *,ROW_NUMBER() OVER(PARTITION BY album_id,target,user_id ORDER BY created DESC,reaction DESC) rank FROM album_reactions_legacy WHERE target<>''
      ) WHERE rank=1;
    DROP TABLE album_reactions_legacy;
    CREATE TABLE entry_favourites(user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,entry_id TEXT NOT NULL REFERENCES entries(id) ON DELETE CASCADE,created INTEGER NOT NULL,PRIMARY KEY(user_id,entry_id));
    CREATE INDEX entry_favourites_entry ON entry_favourites(entry_id);
    `);
    const exists=name=>!!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(name);
    if(exists('album_items'))db.exec("CREATE TRIGGER reaction_item_removed AFTER DELETE ON album_items BEGIN DELETE FROM album_reactions WHERE album_id=OLD.album_id AND target=OLD.entry_id; END");
    if(exists('albums')&&exists('album_items')&&exists('notifications'))db.exec("CREATE TRIGGER notify_reaction AFTER INSERT ON album_reactions BEGIN INSERT INTO notifications(recipient,actor,kind,target_kind,target_id,created) SELECT DISTINCT u.id,NEW.user_id,'reaction','album',NEW.album_id,NEW.created FROM users u WHERE u.disabled=0 AND u.id!=NEW.user_id AND (u.id IN (SELECT owner FROM albums WHERE id=NEW.album_id) OR u.id IN (SELECT contributor FROM album_items WHERE album_id=NEW.album_id AND entry_id=NEW.target)); END");
    db.exec('PRAGMA user_version=20');
  })();
}
function migrateRecipientExpiry(db){
  if(db.prepare('PRAGMA user_version').get().user_version>=21)return;
  db.transaction(()=>{
    if(db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='recipient_shares'").get())db.exec(`
      ALTER TABLE recipient_shares ADD COLUMN expires_at INTEGER;
      CREATE INDEX recipient_share_expiry ON recipient_shares(recipient,expires_at);
    `);
    if(db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='upload_sessions'").get()&&db.prepare("SELECT 1 FROM pragma_table_info('upload_sessions') WHERE name='folder_share_id'").get())db.exec(`
      DROP TRIGGER IF EXISTS folder_upload_commit;
      CREATE TRIGGER folder_upload_commit BEFORE UPDATE OF status ON upload_sessions WHEN NEW.status='complete' AND NEW.folder_share_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM recipient_shares r JOIN users u ON u.id=r.recipient AND u.disabled=0 JOIN users o ON o.id=r.owner AND o.disabled=0 JOIN entries e ON e.id=r.entry_id AND e.deleted_at IS NULL AND e.kind='folder' WHERE r.id=NEW.folder_share_id AND r.recipient=NEW.contributor AND r.owner=NEW.owner AND r.entry_id=NEW.contribution_root AND r.permission IN ('CONTRIBUTE','MANAGE') AND (r.expires_at IS NULL OR r.expires_at>CAST(unixepoch('subsec')*1000 AS INTEGER)) AND NEW.expires>CAST(strftime('%s','now') AS INTEGER)*1000 AND EXISTS(WITH RECURSIVE ancestors(id,parent,depth) AS (SELECT id,parent,0 FROM entries WHERE id=NEW.parent AND owner=NEW.owner AND connector_id IS NEW.connector_id AND deleted_at IS NULL UNION ALL SELECT p.id,p.parent,a.depth+1 FROM entries p JOIN ancestors a ON p.id=a.parent WHERE p.owner=NEW.owner AND p.connector_id IS NEW.connector_id AND p.deleted_at IS NULL AND a.depth<128) SELECT 1 FROM ancestors WHERE id=r.entry_id)) BEGIN SELECT RAISE(ABORT,'Folder contribution access was revoked'); END;
      CREATE TRIGGER folder_share_expire AFTER UPDATE OF expires_at ON recipient_shares WHEN NEW.expires_at IS NOT NULL AND NEW.expires_at<=CAST(unixepoch('subsec')*1000 AS INTEGER) BEGIN UPDATE upload_sessions SET expires=0 WHERE folder_share_id=NEW.id AND status!='complete'; END;
    `);
    db.exec('PRAGMA user_version=21');
  })();
}
function migrateAccessDelivery(db){
  if(db.prepare('PRAGMA user_version').get().user_version>=22)return;
  db.transaction(()=>{
    if(db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='shares'").get()){
      db.exec("ALTER TABLE shares ADD COLUMN access_kind TEXT NOT NULL DEFAULT 'standard' CHECK(access_kind IN ('standard','quick'))");
      if(db.prepare("SELECT 1 FROM pragma_table_info('shares') WHERE name='album_id'").get())db.exec('CREATE INDEX album_quick_links ON shares(album_id,access_kind,expires)');
    }
    db.exec('PRAGMA user_version=22');
  })();
}
function migrateAlbumDescriptions(db){
  if(db.prepare('PRAGMA user_version').get().user_version>=23)return;
  db.transaction(()=>{
    if(db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='albums'").get()){
      db.exec(`
        UPDATE albums SET description='';
        DROP TRIGGER IF EXISTS albums_search_insert;
        DROP TRIGGER IF EXISTS albums_search_update;
        DROP TRIGGER IF EXISTS notify_album_change;
      `);
      if(db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='search_documents'").get())db.exec(`
        DELETE FROM search_documents WHERE kind='album';
        CREATE TRIGGER albums_search_insert AFTER INSERT ON albums BEGIN INSERT INTO search_documents(kind,resource_id,text) VALUES('album',NEW.id,lower(NEW.title)); END;
        CREATE TRIGGER albums_search_update AFTER UPDATE OF title ON albums BEGIN DELETE FROM search_documents WHERE kind='album' AND resource_id=OLD.id; INSERT INTO search_documents(kind,resource_id,text) VALUES('album',NEW.id,lower(NEW.title)); END;
        INSERT INTO search_documents(kind,resource_id,text) SELECT 'album',id,lower(title) FROM albums;
      `);
      if(db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='notifications'").get())db.exec("CREATE TRIGGER notify_album_change AFTER UPDATE OF title,archived ON albums WHEN OLD.title!=NEW.title OR OLD.archived!=NEW.archived BEGIN INSERT INTO notifications(recipient,actor,kind,target_kind,target_id,created) SELECT u.id,NULL,'album-updated','album',NEW.id,CAST(unixepoch('subsec')*1000 AS INTEGER) FROM album_grants g JOIN users u ON u.id=g.user_id AND u.disabled=0 WHERE g.album_id=NEW.id; END");
    }
    db.exec('PRAGMA user_version=23');
  })();
}

function migrateExternalContributions(db){
  if(db.prepare('PRAGMA user_version').get().user_version>=24)return;
  db.transaction(()=>{
    const hasUploadSessions=!!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='upload_sessions'").get();
    const hasRecipientShares=!!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='recipient_shares'").get();
    const hasAlbums=!!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='albums'").get();
    if(hasUploadSessions&&hasRecipientShares&&hasAlbums&&!db.prepare("SELECT 1 FROM pragma_table_info('upload_sessions') WHERE name='album_share_id'").get())db.exec(`
      ALTER TABLE upload_sessions ADD COLUMN album_share_id TEXT;
      CREATE INDEX upload_album_share ON upload_sessions(album_share_id,status,expires);
      CREATE TRIGGER album_share_upload_revoke AFTER DELETE ON recipient_shares BEGIN UPDATE upload_sessions SET expires=0 WHERE album_share_id=OLD.id AND status!='complete'; END;
      CREATE TRIGGER album_share_upload_downgrade AFTER UPDATE OF permission ON recipient_shares WHEN NEW.permission='VIEW' BEGIN UPDATE upload_sessions SET expires=0 WHERE album_share_id=OLD.id AND status!='complete'; END;
      CREATE TRIGGER album_share_upload_expire AFTER UPDATE OF expires_at ON recipient_shares WHEN NEW.expires_at IS NOT NULL AND NEW.expires_at<=CAST(unixepoch('subsec')*1000 AS INTEGER) BEGIN UPDATE upload_sessions SET expires=0 WHERE album_share_id=NEW.id AND status!='complete'; END;
      CREATE TRIGGER album_share_upload_commit BEFORE UPDATE OF status ON upload_sessions WHEN NEW.status='complete' AND NEW.album_share_id IS NOT NULL AND NOT EXISTS(
        SELECT 1 FROM recipient_shares r JOIN users recipient ON recipient.id=r.recipient AND recipient.disabled=0 JOIN users owner ON owner.id=r.owner AND owner.disabled=0 JOIN albums a ON a.id=r.album_id AND a.owner=r.owner AND a.archived=0
        WHERE r.id=NEW.album_share_id AND r.recipient=NEW.contributor AND r.owner=NEW.owner AND r.album_id=NEW.album_id AND r.permission IN ('CONTRIBUTE','MANAGE') AND (r.expires_at IS NULL OR r.expires_at>CAST(unixepoch('subsec')*1000 AS INTEGER)) AND NEW.expires>CAST(strftime('%s','now') AS INTEGER)*1000
      ) BEGIN SELECT RAISE(ABORT,'Album contribution access was revoked'); END;
    `);
    db.exec('PRAGMA user_version=24');
  })();
}

function migrateReceivedMediaSocial(db){
  if(db.prepare('PRAGMA user_version').get().user_version>=25)return;
  db.transaction(()=>{db.exec('DROP TRIGGER IF EXISTS reaction_household; DROP TRIGGER IF EXISTS favourite_household; PRAGMA user_version=25;');})();
}
function migrateDeviceSessions(db){
  if(db.prepare('PRAGMA user_version').get().user_version>=26)return;
  db.transaction(()=>{db.exec(sqliteDeviceSessionSchema);db.exec('PRAGMA user_version=26');})();
}
function migrateDevicePush(db){
  if(db.prepare('PRAGMA user_version').get().user_version>=27)return;
  db.transaction(()=>{if(db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='device_sessions'").get()&&db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='notifications'").get())db.exec(sqliteDevicePushSchema);db.exec('PRAGMA user_version=27');})();
}

function migrateVideo(db){if(db.prepare('PRAGMA user_version').get().user_version>=28)return;db.transaction(()=>{if(db.prepare("SELECT 1 FROM sqlite_master WHERE name='entries'").get())db.exec(videoSchema);db.exec('PRAGMA user_version=28');})();}
function migrateFocalPoint(db){if(db.prepare('PRAGMA user_version').get().user_version>=29)return;db.transaction(()=>{if(db.prepare("SELECT 1 FROM sqlite_master WHERE name='entries'").get())db.exec(`ALTER TABLE entries ADD COLUMN focal_x REAL;ALTER TABLE entries ADD COLUMN focal_y REAL;ALTER TABLE entries ADD COLUMN focal_auto_x REAL;ALTER TABLE entries ADD COLUMN focal_auto_y REAL;ALTER TABLE entries ADD COLUMN focal_manual INTEGER NOT NULL DEFAULT 0 CHECK(focal_manual IN (0,1));ALTER TABLE entries ADD COLUMN thumbnail_uncropped INTEGER NOT NULL DEFAULT 0 CHECK(thumbnail_uncropped IN (0,1));`);db.exec('PRAGMA user_version=29');})();}
function migrateAlbumDestination(db){if(db.prepare('PRAGMA user_version').get().user_version>=30)return;db.transaction(()=>{if(db.prepare("SELECT 1 FROM sqlite_master WHERE name='albums'").get())db.exec('ALTER TABLE albums ADD COLUMN upload_parent_id TEXT');db.exec('PRAGMA user_version=30');})();}
function migrateHiddenCollections(db){if(db.prepare('PRAGMA user_version').get().user_version>=32)return;db.transaction(()=>{if(db.prepare("SELECT 1 FROM sqlite_master WHERE name='albums'").get())db.exec('ALTER TABLE albums ADD COLUMN hidden INTEGER NOT NULL DEFAULT 0 CHECK(hidden IN (0,1))');db.exec('PRAGMA user_version=32');})();}
function migrateAlbumExports(db){if(db.prepare('PRAGMA user_version').get().user_version>=31)return;db.transaction(()=>{if(db.prepare("SELECT 1 FROM sqlite_master WHERE name='album_grants'").get())db.exec('ALTER TABLE album_grants ADD COLUMN allow_download INTEGER NOT NULL DEFAULT 1 CHECK(allow_download IN (0,1))');db.exec('PRAGMA user_version=31');})();}
function migrateUploaders(db){
  if(db.prepare('PRAGMA user_version').get().user_version>=33)return;
  db.transaction(()=>{
    const has=table=>!!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(table),column=(table,name)=>!!db.prepare(`SELECT 1 FROM pragma_table_info('${table}') WHERE name=?`).get(name);
    if(has('entries')){
      db.exec(`ALTER TABLE entries ADD COLUMN uploader_kind TEXT NOT NULL DEFAULT 'unknown' CHECK(uploader_kind IN ('account','guest','unknown'));
        ALTER TABLE entries ADD COLUMN uploader_user_id TEXT CHECK((uploader_kind='account' AND uploader_user_id IS NOT NULL) OR (uploader_kind IN ('guest','unknown') AND uploader_user_id IS NULL));
        CREATE INDEX entries_uploader ON entries(uploader_kind,uploader_user_id);`);
      // Storage ownership and album membership are not evidence of original upload.
      if(column('entries','contributed_by'))db.exec("UPDATE entries SET uploader_kind='account',uploader_user_id=contributed_by WHERE contributed_by IS NOT NULL");
      if(has('upload_sessions')&&['id','owner','status','contributor'].every(name=>column('upload_sessions',name))){
        const actor='s.contributor';
        const evidence=["s.id=entries.id","s.status='complete'",...['owner','size','object_key','connector_id'].filter(name=>column('entries',name)&&column('upload_sessions',name)).map(name=>`s.${name} IS entries.${name}`),...(column('upload_sessions','offset')&&column('upload_sessions','size')?['s.offset=s.size']:[])].join(' AND ');
        db.exec(`UPDATE entries SET uploader_kind='account',uploader_user_id=(SELECT ${actor} FROM upload_sessions s WHERE ${evidence}) WHERE uploader_kind='unknown' AND EXISTS(SELECT 1 FROM upload_sessions s WHERE ${evidence} AND ${actor} IS NOT NULL)`);
      }
    }
    if(has('upload_sessions'))db.exec('ALTER TABLE upload_sessions ADD COLUMN uploader_user_id TEXT');
    db.exec('PRAGMA user_version=33');
  })();
}

function migrateNotificationGroups(db){
  if(db.prepare('PRAGMA user_version').get().user_version>=34)return;
  db.transaction(()=>{
    const has=table=>!!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(table);
    if(has('notifications')){
      db.exec(notificationGroupColumns.split('CREATE INDEX notifications_batch')[0]);db.exec(notificationGroupRetention);
      if(['recipient','actor','target_id','created'].every(name=>db.prepare("SELECT 1 FROM pragma_table_info('notifications') WHERE name=?").get(name)))db.exec('CREATE INDEX notifications_batch ON notifications(recipient,actor,target_id,batch_key,created);CREATE INDEX notifications_feed ON notifications(recipient,COALESCE(updated,created) DESC,id DESC)');
      if(has('album_items')){db.exec('ALTER TABLE album_items ADD COLUMN notification_batch TEXT');if(has('entries')&&has('albums')&&has('album_grants'))db.exec(notificationGroupTrigger);}
      if(has('push_jobs'))db.exec(browserGroupPush);
      if(has('device_push_jobs'))db.exec(nativeGroupPush);
    }
    if(has('upload_sessions'))db.exec('ALTER TABLE upload_sessions ADD COLUMN notification_batch TEXT');
    db.exec('PRAGMA user_version=34');
  })();
}

function migrateNotificationEvents(db){
  if(db.prepare('PRAGMA user_version').get().user_version>=38)return;
  db.transaction(()=>{
    const has=(table,column)=>!!db.prepare("SELECT 1 FROM pragma_table_info(?) WHERE name=?").get(table,column);
    if(has('notifications','id')){
      db.exec(notificationPermissionColumn);
      if(has('album_grants','permission')&&has('albums','owner')){db.exec(albumSharedTrigger);db.exec(albumAccessTrigger);}
      if(has('recipient_shares','permission'))db.exec(folderAccessTrigger);
    }
    db.exec('PRAGMA user_version=38');
  })();
}

function migrateContentFingerprints(db){
  if(db.prepare('PRAGMA user_version').get().user_version>=39)return;
  db.transaction(()=>{
    if(db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='entries'").get())db.exec(fingerprintSchema);
    if(db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='upload_sessions'").get())db.exec(verifiedPartsSchema('upload_sessions'));
    db.exec('PRAGMA user_version=39');
  })();
}

function migrateFingerprintIndex(db){
  if(db.prepare('PRAGMA user_version').get().user_version>=40)return;
  db.transaction(()=>{
    if(db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='entry_content_fingerprints'").get())db.exec(fingerprintIndexSchema);
    db.exec('PRAGMA user_version=40');
  })();
}

function migrateFolderPreferences(db){
  if(db.prepare('PRAGMA user_version').get().user_version>=41)return;
  db.transaction(()=>{
    const has=(table,column)=>!!db.prepare("SELECT 1 FROM pragma_table_info(?) WHERE name=?").get(table,column);
    if(has('entries','id')){db.exec(keepOutColumn);if(has('entries','owner')&&has('entries','connector_id'))db.exec(keptOutIndex);if(has('users','id'))db.exec(pinnedFolderSchema);}
    db.exec('PRAGMA user_version=41');
  })();
}

function migrateAlbumUploadCopies(db){
  if(db.prepare('PRAGMA user_version').get().user_version>=42)return;
  db.transaction(()=>{
    const has=table=>db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(table);
    if(has('upload_sessions'))db.exec('ALTER TABLE upload_sessions ADD COLUMN personal_copy_batch TEXT');
    if(has('batch_operations'))db.exec(`ALTER TABLE batch_operations ADD COLUMN source_album_id TEXT;
      CREATE INDEX pending_album_copies ON batch_operations(id) WHERE source_album_id IS NOT NULL AND status IN ('pending','running')`);
    db.exec('PRAGMA user_version=42');
  })();
}

function migrateShareAddresses(db){
  if(db.prepare('PRAGMA user_version').get().user_version>=43)return;
  db.transaction(()=>{
    db.exec(`CREATE TABLE share_addresses(
  share_id TEXT PRIMARY KEY REFERENCES shares(id) ON DELETE CASCADE,
  source_hash TEXT NOT NULL,
  address_hash TEXT UNIQUE NOT NULL,
  cipher TEXT NOT NULL
);`);
    db.exec('PRAGMA user_version=43');
  })();
}

function migrateAlbumFilms(db){
  if(db.prepare('PRAGMA user_version').get().user_version>=44)return;
  db.transaction(()=>{
    // Some historical SQLite layouts have no album subsystem.
    const tables=db.prepare("SELECT count(*) n FROM sqlite_master WHERE type='table' AND name IN ('entry_favourites','album_items','albums','entries')").get();
    if(tables.n===4)db.exec(albumFilmSchema);
    db.exec('PRAGMA user_version=44');
  })();
}


function migrateSharedFilms(db){
  if(db.prepare('PRAGMA user_version').get().user_version>=45)return;
  db.transaction(()=>{
    if(db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='album_films'").get())db.exec(sharedFilmSchema(false));
    db.exec('PRAGMA user_version=45');
  })();
}

// Edit in place: the original bytes never change. The recipe is the source of truth and the full-size
// edited version (edits/<id>/<file>) is a durable, rebuildable rendition beside it.
export const entryEditColumns=['edit_recipe TEXT','edit_key TEXT','edit_size INTEGER','edit_mime TEXT','edited INTEGER'];
function migrateEntryEdits(db){
  if(db.prepare('PRAGMA user_version').get().user_version>=47)return;
  db.transaction(()=>{
    if(db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='entries'").get()){
      const existing=new Set(db.prepare('PRAGMA table_info(entries)').all().map(column=>column.name));
      for(const column of entryEditColumns)if(!existing.has(column.split(' ')[0]))db.exec(`ALTER TABLE entries ADD COLUMN ${column}`);
    }
    db.exec('PRAGMA user_version=47');
  })();
}

function migrateAlbumLinks(db){
  if(db.prepare('PRAGMA user_version').get().user_version>=48)return;
  db.transaction(()=>{
    const has=table=>!!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(table);
    if(has('albums')&&has('users')&&has('notifications')&&!has('album_member_links'))db.exec(albumLinksSchema);
    db.exec('PRAGMA user_version=48');
  })();
}

function migrateFilmMembers(db){
  if(db.prepare('PRAGMA user_version').get().user_version>=46)return;
  db.transaction(()=>{
    if(db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='album_films'").get())db.exec(filmMembersSchema);
    db.exec('PRAGMA user_version=46');
  })();
}

function migrateAlbumGuestUploads(db){
  if(db.prepare('PRAGMA user_version').get().user_version>=49)return;
  db.transaction(()=>{
    db.exec(`CREATE TABLE album_upload_links(album_id TEXT PRIMARY KEY REFERENCES albums(id) ON DELETE CASCADE,
      title TEXT NOT NULL, closes INTEGER NOT NULL, key_hash TEXT NOT NULL, key_cipher TEXT NOT NULL);
      CREATE TABLE album_guest_files(entry_id TEXT PRIMARY KEY REFERENCES entries(id) ON DELETE CASCADE,
        album_id TEXT NOT NULL REFERENCES albums(id) ON DELETE CASCADE);
      CREATE INDEX album_guest_files_album ON album_guest_files(album_id);`);
    const columns=db.prepare('PRAGMA table_info(upload_sessions)').all().map(c=>c.name);
    if(columns.length)db.exec('ALTER TABLE upload_sessions ADD COLUMN guest_key TEXT; ALTER TABLE upload_sessions ADD COLUMN guest_name TEXT');
    if(columns.includes('album_id'))db.exec(`CREATE INDEX uploads_by_guest ON upload_sessions(album_id,guest_key) WHERE guest_key IS NOT NULL;
      CREATE TRIGGER expire_guest_uploads AFTER UPDATE OF archived,hidden,upload_parent_id,upload_connector_id ON albums
      WHEN NEW.archived=1 OR NEW.hidden=1 OR NEW.upload_parent_id IS NOT OLD.upload_parent_id OR NEW.upload_connector_id IS NOT OLD.upload_connector_id BEGIN
        UPDATE upload_sessions SET expires=0 WHERE album_id=NEW.id AND guest_key IS NOT NULL AND status!='complete';
      END;
      CREATE TRIGGER unlink_guest_uploads BEFORE DELETE ON albums BEGIN
        UPDATE upload_sessions SET album_id=NULL,expires=0 WHERE album_id=OLD.id AND guest_key IS NOT NULL AND status!='complete';
      END;`);
    db.exec('PRAGMA user_version=49');
  })();
}

function migrateGuestGallery(db){
  if(db.prepare('PRAGMA user_version').get().user_version>=50)return;
  db.transaction(()=>{
    db.exec(`ALTER TABLE album_upload_links ADD COLUMN gallery_id TEXT;
      ALTER TABLE album_upload_links ADD COLUMN gallery_downloads INTEGER NOT NULL DEFAULT 0 CHECK(gallery_downloads IN (0,1));
      ALTER TABLE album_guest_files ADD COLUMN gallery_id TEXT;
      CREATE INDEX guest_gallery_files ON album_guest_files(album_id,gallery_id);
      CREATE TRIGGER guest_gallery_file AFTER INSERT ON album_guest_files BEGIN
        UPDATE album_guest_files SET gallery_id=(SELECT gallery_id FROM album_upload_links WHERE album_id=NEW.album_id)
        WHERE entry_id=NEW.entry_id;
      END;
      PRAGMA user_version=50;`);
  })();
}

function migrateGuestLinkVisibility(db){
  if(db.prepare('PRAGMA user_version').get().user_version>=51)return;
  db.transaction(()=>{
    db.exec(`-- Track a link independently of its current visibility. Older private files have
      -- no proof of which link received them and must remain unassigned.
      ALTER TABLE album_upload_links ADD COLUMN collection_id TEXT;
      UPDATE album_upload_links SET collection_id=COALESCE(gallery_id,lower(hex(randomblob(16))));
      DROP TRIGGER guest_gallery_file;
      ALTER TABLE album_guest_files RENAME COLUMN gallery_id TO collection_id;
      CREATE TRIGGER guest_gallery_file AFTER INSERT ON album_guest_files BEGIN
        UPDATE album_guest_files SET collection_id=(SELECT collection_id FROM album_upload_links WHERE album_id=NEW.album_id)
        WHERE entry_id=NEW.entry_id;
      END;
      PRAGMA user_version=51;`);
  })();
}

function migrateGuestConsent(db){
  if(db.prepare('PRAGMA user_version').get().user_version>=52)return;
  db.transaction(()=>{
    // No association is inferred for uploads started before the guest notice.
    db.exec(`ALTER TABLE album_upload_links ADD COLUMN visibility_revision INTEGER NOT NULL DEFAULT 0;
      DROP TRIGGER guest_gallery_file;`);
    if(db.prepare('PRAGMA table_info(upload_sessions)').all().length)
      db.exec('ALTER TABLE upload_sessions ADD COLUMN guest_collection_id TEXT');
    db.exec('PRAGMA user_version=52');
  })();
}

function migrateLinkDates(db){
  if(db.prepare('PRAGMA user_version').get().user_version>=53)return;
  db.transaction(()=>{
    if(db.prepare('PRAGMA table_info(shares)').all().length)db.exec('ALTER TABLE shares ADD COLUMN updated INTEGER');
    db.exec(`ALTER TABLE album_upload_links ADD COLUMN created INTEGER;
      ALTER TABLE album_upload_links ADD COLUMN updated INTEGER;`);
    // The last successful settings change is known, but earlier changes may refer to a different link.
    if(db.prepare('PRAGMA table_info(activity)').all().length)db.exec(`UPDATE album_upload_links SET updated=history.stamp
      FROM (SELECT target,MAX(time) stamp FROM activity WHERE action='POST /api/albums/[album]/event'
        AND outcome='success' GROUP BY target) history WHERE album_id=history.target`);
    db.exec('PRAGMA user_version=53');
  })();
}

function migrateSetupKeys(db){
  if(db.prepare('PRAGMA user_version').get().user_version>=55)return;
  db.transaction(()=>{
    // Each SETUP_TOKEN value works once: to create the owner or to reset one administrator password.
    db.exec('CREATE TABLE IF NOT EXISTS setup_keys(key_hash TEXT PRIMARY KEY,used INTEGER NOT NULL)');
    // An owner made by an earlier release used whatever key is still set; the server records it at its next start.
    if(db.prepare('PRAGMA table_info(users)').all().length&&db.prepare('SELECT 1 FROM users LIMIT 1').get())db.prepare("INSERT INTO setup_keys(key_hash,used) VALUES('earlier-release',?)").run(Date.now());
    db.exec('PRAGMA user_version=55');
  })();
}

function migrateAlbumActivity(db){
  if(db.prepare('PRAGMA user_version').get().user_version>=56)return;
  db.transaction(()=>{
    const columns=(table,...names)=>names.every(name=>db.prepare('SELECT 1 FROM pragma_table_info(?) WHERE name=?').get(table,name));
    // Adding photos makes the album recently updated, including albums whose items arrived before this step.
    if(columns('albums','updated','created')&&columns('album_items','album_id','created')){db.exec(albumActivityTrigger);db.exec(albumActivityBackfill);}
    if(columns('notifications','batch_key','updated','revision')&&columns('albums','owner')&&columns('album_items','notification_batch')&&columns('recipient_shares','album_id','expires_at')&&columns('album_grants','user_id')&&columns('entries','mime')&&columns('users','disabled'))db.exec(albumRecipientTrigger);
    db.exec('PRAGMA user_version=56');
  })();
}

function migrateGuestNames(db){
  if(db.prepare('PRAGMA user_version').get().user_version>=54)return;
  db.transaction(()=>{
    if(db.prepare('PRAGMA table_info(upload_sessions)').all().length)db.exec('ALTER TABLE upload_sessions ADD COLUMN guest_display_name TEXT');
    db.exec('ALTER TABLE album_guest_files ADD COLUMN guest_display_name TEXT; PRAGMA user_version=54');
  })();
}

function migrateAlbumSeries(db){
 if(db.prepare('PRAGMA user_version').get().user_version>=57)return;
 db.transaction(()=>{
  const columns=db.prepare('PRAGMA table_info(recipient_shares)').all().map(row=>row.name);
  if(columns.includes('entry_id')&&columns.includes('album_id')&&!columns.includes('series_source'))db.exec(albumSeriesSchema(false));
  db.exec('PRAGMA user_version=57');
 })();
}
