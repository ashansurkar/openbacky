import {albumSeriesSchema} from '../server/album-series-schema';
import {test} from 'bun:test';
import assert from 'node:assert/strict';
import {Database} from 'bun:sqlite';
import {migrateStorage} from '../server/storage.ts';
import {migrateUsers} from '../server/users.ts';
import {migrateCore,page,SCHEMA_VERSION} from '../server/core.ts';
import {readFileSync,readdirSync} from 'node:fs';
import {HOSTED_RUNTIME,RUNTIMES} from './runtimes';
for(const hosted of RUNTIMES)test((hosted?'D1':'SQLite')+' contact migration backfills deduplicated owners and preserves revoked contacts',()=>{
 const db=new Database(':memory:');db.exec(`PRAGMA foreign_keys=ON;
 CREATE TABLE schema_meta(version INTEGER);INSERT INTO schema_meta VALUES(46);
 CREATE TABLE users(id TEXT PRIMARY KEY);
 CREATE TABLE recipient_shares(id TEXT PRIMARY KEY,owner TEXT,recipient TEXT,created INTEGER);
 INSERT INTO users VALUES('owner'),('friend'),('other');
 INSERT INTO recipient_shares VALUES('album','owner','friend',10),('folder','owner','friend',20),('other-share','other','friend',30);
 PRAGMA user_version=34;`);
 if(hosted)db.exec(readFileSync('cloudflare/migrations/0047_account_contacts.sql','utf8'));else{migrateCore(db);migrateCore(db);}
 assert.deepEqual(db.query('SELECT * FROM account_contacts ORDER BY owner').all(),[{owner:'other',recipient:'friend',created:30,last_used:30},{owner:'owner',recipient:'friend',created:10,last_used:20}]);
 db.exec("DELETE FROM recipient_shares;INSERT INTO recipient_shares(id,owner,recipient,created) VALUES('renewed','owner','friend',40)");
 assert.deepEqual(db.query("SELECT created,last_used FROM account_contacts WHERE owner='owner'").get(),{created:10,last_used:40});
 db.exec("DELETE FROM recipient_shares;DELETE FROM users WHERE id='friend'");assert.equal(db.query('SELECT COUNT(*) n FROM account_contacts').get().n,0);db.close();
});
for(const version of [0,1,2,3])test('upgrades released SQLite schema '+version+' without losing shares or entry hierarchy',()=>{
  const db=new Database(':memory:');
  db.exec(`PRAGMA foreign_keys=ON;
    CREATE TABLE users(id TEXT PRIMARY KEY,email TEXT UNIQUE NOT NULL,password TEXT NOT NULL,created INTEGER NOT NULL);
    CREATE TABLE sessions(token TEXT PRIMARY KEY,user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,expires INTEGER NOT NULL);
    CREATE TABLE entries(id TEXT PRIMARY KEY,owner TEXT NOT NULL REFERENCES users(id),parent TEXT REFERENCES entries(id) ON DELETE CASCADE,name TEXT NOT NULL,kind TEXT NOT NULL,size INTEGER NOT NULL DEFAULT 0,mime TEXT,created INTEGER NOT NULL,modified INTEGER NOT NULL);
    CREATE UNIQUE INDEX sibling_names ON entries(owner,IFNULL(parent,''),name);
    CREATE TABLE shares(id TEXT PRIMARY KEY,token_hash TEXT UNIQUE NOT NULL,entry_id TEXT NOT NULL REFERENCES entries(id) ON DELETE CASCADE,owner TEXT NOT NULL REFERENCES users(id),expires INTEGER NOT NULL,created INTEGER NOT NULL);
    INSERT INTO users VALUES('owner','old@example.com','hash',1);
    INSERT INTO entries VALUES('folder','owner',NULL,'Legacy folder','folder',0,NULL,1,1);
    INSERT INTO entries VALUES('file','owner','folder','legacy.txt','file',42,'text/plain',1,1);
    INSERT INTO shares VALUES('link','tokenhash','file','owner',9999999999999,1);PRAGMA user_version=${version>1?1:version};`);
  if(version>=2)migrateStorage(db);if(version>=3)migrateUsers(db);
  migrateStorage(db);migrateUsers(db);migrateCore(db);migrateCore(db);
  assert.equal(db.prepare('PRAGMA user_version').get().user_version,SCHEMA_VERSION);
  assert.equal(db.prepare('SELECT parent FROM entries WHERE id=?').get('file').parent,'folder');
  assert.equal(db.prepare('SELECT token_hash FROM shares').get().token_hash,'tokenhash');
  assert.equal(db.prepare('PRAGMA foreign_key_check').all().length,0);
  const before=db.prepare('SELECT MAX(page_key) AS n FROM entries').get().n;
  db.prepare("INSERT INTO entries(id,owner,name,kind,created,modified) VALUES('new','owner','new','file',1,1)").run();
  assert.ok(db.prepare("SELECT page_key FROM entries WHERE id='new'").get().page_key>before);
  db.close();
});
// These fixtures skip migrateStorage and migrateUsers, so they must carry the columns those add: SQLite re-checks every
// trigger when v51 renames album_guest_files.gallery_id, and older Bun skipped that failure silently.
const assertV51=(db:Database)=>assert.ok(db.prepare("SELECT 1 FROM pragma_table_info('album_guest_files') WHERE name='collection_id'").get(),'v51 renames album_guest_files.gallery_id');
test('schema 4 upload records gain recovery state without losing offsets or provider IDs',()=>{
  const db=new Database(':memory:');
  db.exec(`CREATE TABLE users(id TEXT PRIMARY KEY,email TEXT NOT NULL,disabled INTEGER NOT NULL DEFAULT 0);
    INSERT INTO users(id,email) VALUES('owner','owner@example.test');
    CREATE TABLE upload_sessions(id TEXT PRIMARY KEY,owner TEXT NOT NULL,parent TEXT,connector_id TEXT,name TEXT NOT NULL,size INTEGER NOT NULL,mime TEXT NOT NULL,offset INTEGER NOT NULL DEFAULT 0,multipart_id TEXT,object_key TEXT,version_id TEXT,created INTEGER NOT NULL,expires INTEGER NOT NULL,status TEXT NOT NULL DEFAULT 'pending');
    INSERT INTO upload_sessions VALUES('upload','owner',NULL,'connector','old.bin',100,'application/octet-stream',50,'provider-upload','prefix/upload',NULL,1,9999999999999,'pending');
    CREATE TABLE shares(id TEXT PRIMARY KEY,expires INTEGER NOT NULL);
    INSERT INTO shares VALUES('already-expired',0);
    PRAGMA user_version=4;`);
  migrateCore(db);migrateCore(db);
  assertV51(db);
  const row=db.prepare('SELECT * FROM upload_sessions').get();
  assert.equal(row.offset,50);assert.equal(row.multipart_id,'provider-upload');assert.equal(row.cleanup_attempts,0);assert.equal(row.cleanup_error,null);assert.equal(row.replaces_id,null);
  assert.match(db.prepare('SELECT username FROM users').get().username,/^user_[a-z0-9]+$/);
  assert.equal(db.prepare('SELECT expires FROM shares').get().expires,1,'Migration must not revive old expired links');
  assert.equal(db.prepare('PRAGMA user_version').get().user_version,SCHEMA_VERSION);
  db.exec('PRAGMA user_version=999');assert.throws(()=>migrateCore(db),/newer/);db.close();
});
test('schema 5 users gain stable profile identities',()=>{
  const db=new Database(':memory:');db.exec(`CREATE TABLE users(id TEXT PRIMARY KEY,email TEXT NOT NULL,disabled INTEGER NOT NULL DEFAULT 0);INSERT INTO users(id,email) VALUES('12345678-1234-1234-1234-123456789012','family@example.test');PRAGMA user_version=5;`);
  migrateCore(db);migrateCore(db);
  assertV51(db);
  assert.deepEqual(db.prepare('SELECT display_name,username FROM users').get(),{display_name:'family',username:'user_123456781234'});
  assert.deepEqual(db.prepare('SELECT avatar_mime,avatar_version FROM users').get(),{avatar_mime:null,avatar_version:0});
  assert.equal(db.prepare("SELECT COUNT(*) AS count FROM sqlite_master WHERE type='table' AND name='recipient_shares'").get().count,1);
  assert.equal(db.prepare("SELECT COUNT(*) AS count FROM sqlite_master WHERE type='table' AND name='workspace_entitlements'").get().count,1);
  assert.equal(db.prepare('PRAGMA user_version').get().user_version,SCHEMA_VERSION);db.close();
});
test('schema 25 gains hashed device enrollment and session tables',()=>{
  const db=new Database(':memory:');
  db.exec(`PRAGMA foreign_keys=ON;
    CREATE TABLE users(id TEXT PRIMARY KEY,email TEXT NOT NULL);
    INSERT INTO users VALUES('owner','owner@example.test');
    PRAGMA user_version=25;`);
  migrateCore(db);migrateCore(db);
  assert.equal(db.prepare('PRAGMA user_version').get().user_version,SCHEMA_VERSION);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM sqlite_master WHERE type='table' AND name IN ('device_enrollments','device_sessions')").get().n,2);
  assert.equal(db.prepare("SELECT sql FROM sqlite_master WHERE name='device_enrollments'").get().sql.includes('token_hash'),true);
  assert.equal(db.prepare("SELECT sql FROM sqlite_master WHERE name='device_sessions'").get().sql.includes('secret_hash'),true);
  db.close();
});
test('schema 26 gains device push registrations bound to device sessions',()=>{
  const db=new Database(':memory:');
  db.exec(`PRAGMA foreign_keys=ON;
    CREATE TABLE users(id TEXT PRIMARY KEY,email TEXT NOT NULL,disabled INTEGER NOT NULL DEFAULT 0);
    INSERT INTO users(id,email) VALUES('owner','owner@example.test');
    CREATE TABLE device_enrollments(id TEXT PRIMARY KEY,owner TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,token_hash TEXT NOT NULL UNIQUE,label TEXT,platform TEXT NOT NULL CHECK(platform='android'),app_version TEXT NOT NULL,expires INTEGER NOT NULL,used_at INTEGER,created INTEGER NOT NULL);
    CREATE TABLE device_sessions(id TEXT PRIMARY KEY,owner TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,secret_hash TEXT NOT NULL UNIQUE,label TEXT,platform TEXT NOT NULL CHECK(platform='android'),app_version TEXT,created INTEGER NOT NULL,last_used INTEGER,revoked_at INTEGER);
    CREATE TABLE notifications(id INTEGER PRIMARY KEY,recipient TEXT,kind TEXT,created INTEGER);
    PRAGMA user_version=26;`);
  migrateCore(db);migrateCore(db);
  assertV51(db);
  assert.equal(db.prepare('PRAGMA user_version').get().user_version,SCHEMA_VERSION);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM sqlite_master WHERE type='table' AND name IN ('device_push_registrations','device_push_jobs')").get().n,2);
  assert.equal(db.prepare("SELECT sql FROM sqlite_master WHERE name='device_push_registrations'").get().sql.includes('token_hash'),true);
  assert.equal(db.prepare("SELECT sql FROM sqlite_master WHERE name='device_push_registrations'").get().sql.includes('token_cipher'),true);
  db.close();
});
test('schema 28 gains focal positions without changing existing photo records',()=>{
  const db=new Database(':memory:');
  db.exec("CREATE TABLE entries(id TEXT PRIMARY KEY,name TEXT,size INTEGER NOT NULL DEFAULT 0,connector_id TEXT,object_key TEXT,version_id TEXT);INSERT INTO entries(id,name) VALUES('photo','portrait.jpg');PRAGMA user_version=28;");
  migrateCore(db);migrateCore(db);
  assertV51(db);
  assert.equal(db.prepare('PRAGMA user_version').get().user_version,SCHEMA_VERSION);
  assert.deepEqual(db.prepare('SELECT id,name,focal_x,focal_y,focal_auto_x,focal_auto_y,focal_manual,thumbnail_uncropped FROM entries').get(),{id:'photo',name:'portrait.jpg',focal_x:null,focal_y:null,focal_auto_x:null,focal_auto_y:null,focal_manual:0,thumbnail_uncropped:0});
  db.close();
});
test('schema 29 preserves albums and adds a nullable upload folder',()=>{
  const db=new Database(':memory:');
  db.exec("PRAGMA foreign_keys=ON;CREATE TABLE entries(id TEXT PRIMARY KEY,owner TEXT,kind TEXT,size INTEGER NOT NULL DEFAULT 0,connector_id TEXT,object_key TEXT,version_id TEXT);INSERT INTO entries(id,owner,kind) VALUES('folder','owner','folder');CREATE TABLE albums(id TEXT PRIMARY KEY,owner TEXT,upload_connector_id TEXT);INSERT INTO albums VALUES('album','owner','remote');PRAGMA user_version=29;");
  migrateCore(db);migrateCore(db);
  assertV51(db);
  assert.equal(db.prepare('PRAGMA user_version').get().user_version,SCHEMA_VERSION);
  assert.deepEqual(db.prepare("SELECT upload_connector_id,upload_parent_id FROM albums WHERE id='album'").get(),{upload_connector_id:'remote',upload_parent_id:null});
  db.prepare("UPDATE albums SET upload_parent_id='folder' WHERE id='album'").run();
  db.prepare("DELETE FROM entries WHERE id='folder'").run();
  assert.equal(db.prepare("SELECT upload_parent_id FROM albums WHERE id='album'").get().upload_parent_id,'folder');
  assert.equal(db.prepare('PRAGMA foreign_key_check').all().length,0);
  db.close();
});
test('schema 30 keeps existing household album exports enabled',()=>{
  const db=new Database(':memory:');
  db.exec("CREATE TABLE album_grants(album_id TEXT NOT NULL,user_id TEXT NOT NULL,permission TEXT NOT NULL,PRIMARY KEY(album_id,user_id));INSERT INTO album_grants VALUES('album','member','VIEW');PRAGMA user_version=30;");
  migrateCore(db);migrateCore(db);
  assert.equal(db.prepare('PRAGMA user_version').get().user_version,SCHEMA_VERSION);
  assert.equal(db.prepare("SELECT allow_download FROM album_grants WHERE user_id='member'").get().allow_download,1);
  db.prepare("INSERT INTO album_grants(album_id,user_id,permission) VALUES('album','another','CONTRIBUTE')").run();
  assert.equal(db.prepare("SELECT allow_download FROM album_grants WHERE user_id='another'").get().allow_download,1);
  db.prepare("UPDATE album_grants SET allow_download=0 WHERE user_id='member'").run();
  assert.throws(()=>db.prepare("UPDATE album_grants SET allow_download=2 WHERE user_id='member'").run());
  db.close();
});
test('schema 32 backfills only proven uploaders and preserves sessions and shares idempotently',()=>{
  const db=new Database(':memory:');
  db.exec(`CREATE TABLE entries(id TEXT PRIMARY KEY,owner TEXT NOT NULL,size INTEGER NOT NULL,connector_id TEXT,object_key TEXT,contributed_by TEXT,version_id TEXT);
    INSERT INTO entries(id,owner,size,connector_id,object_key,contributed_by) VALUES('own-old','owner',3,NULL,NULL,NULL),('contribution','owner',3,NULL,NULL,'member'),('session-own','owner',3,NULL,NULL,NULL),('session-member','owner',3,'remote','object',NULL),('copied','owner',3,NULL,NULL,NULL),('incomplete','owner',3,NULL,NULL,NULL),('mismatch','owner',3,NULL,NULL,NULL);
    CREATE TABLE upload_sessions(id TEXT PRIMARY KEY,owner TEXT NOT NULL,size INTEGER NOT NULL,offset INTEGER NOT NULL,connector_id TEXT,object_key TEXT,contributor TEXT,status TEXT,multipart_id TEXT);
    INSERT INTO upload_sessions VALUES('session-own','owner',3,3,NULL,NULL,NULL,'complete',NULL),('session-member','owner',3,3,'remote','object','member','complete','provider-id'),('incomplete','owner',3,2,NULL,NULL,NULL,'pending','retained'),('mismatch','owner',4,4,NULL,NULL,NULL,'complete',NULL);
    CREATE TABLE shares(id TEXT PRIMARY KEY,token_hash TEXT,expires INTEGER);INSERT INTO shares VALUES('share','unchanged-hash',9999999999999);
    PRAGMA user_version=32;`);
  const sessions=db.prepare('SELECT * FROM upload_sessions ORDER BY id').all();
  migrateCore(db);
  assertV51(db);
  assert.deepEqual(db.prepare('SELECT id,uploader_kind,uploader_user_id FROM entries ORDER BY id').all(),[
    {id:'contribution',uploader_kind:'account',uploader_user_id:'member'},
    ...['copied','incomplete','mismatch','own-old'].map(id=>({id,uploader_kind:'unknown',uploader_user_id:null})),
    {id:'session-member',uploader_kind:'account',uploader_user_id:'member'},{id:'session-own',uploader_kind:'unknown',uploader_user_id:null},
  ]);
  assert.deepEqual(db.prepare('SELECT id,owner,size,offset,connector_id,object_key,contributor,status,multipart_id FROM upload_sessions ORDER BY id').all(),sessions);
  assert.equal(db.prepare('SELECT token_hash FROM shares').get().token_hash,'unchanged-hash');
  assert.equal(db.prepare("SELECT uploader_user_id FROM upload_sessions WHERE id='incomplete'").get().uploader_user_id,null);
  const before=db.prepare('SELECT * FROM entries ORDER BY id').all();migrateCore(db);assert.deepEqual(db.prepare('SELECT * FROM entries ORDER BY id').all(),before);
  assert.equal(db.prepare('PRAGMA user_version').get().user_version,SCHEMA_VERSION);
  assert.throws(()=>db.prepare("UPDATE entries SET uploader_kind='account' WHERE id='copied'").run());
  assert.throws(()=>db.prepare("UPDATE entries SET uploader_user_id='owner' WHERE id='copied'").run());
  assert.throws(()=>db.prepare("UPDATE entries SET uploader_kind='guest' WHERE id='contribution'").run());
  assert.throws(()=>db.prepare("UPDATE entries SET uploader_kind='invalid' WHERE id='copied'").run());
  db.prepare("UPDATE entries SET uploader_kind='guest' WHERE id='copied'").run();
  assert.equal(db.prepare("SELECT uploader_user_id FROM entries WHERE id='copied'").get().uploader_user_id,null);
  db.close();
});

for(const hosted of RUNTIMES)test((hosted?'D1':'SQLite')+' folder inviter migration preserves existing grants and nullable attribution',()=>{
 const db=new Database(':memory:');db.exec("PRAGMA foreign_keys=ON;CREATE TABLE users(id TEXT PRIMARY KEY);INSERT INTO users VALUES('owner'),('manager');CREATE TABLE recipient_shares(id TEXT PRIMARY KEY,owner TEXT,permission TEXT,expires_at INTEGER);INSERT INTO recipient_shares VALUES('grant','owner','CONTRIBUTE',12345);CREATE TABLE schema_meta(version INTEGER);INSERT INTO schema_meta VALUES(47);PRAGMA user_version=35;");
 if(hosted)db.exec(readFileSync('cloudflare/migrations/0048_folder_inviters.sql','utf8'));else{migrateCore(db);migrateCore(db);}
 assert.deepEqual(db.query('SELECT * FROM recipient_shares').get(),{id:'grant',owner:'owner',permission:'CONTRIBUTE',expires_at:12345,invited_by:null});
 db.exec("UPDATE recipient_shares SET invited_by='manager';DELETE FROM users WHERE id='manager'");assert.equal(db.query('SELECT invited_by FROM recipient_shares').get().invited_by,null);db.close();
});

test('passkey upgrade from schema 36 preserves users and existing browser sessions and is idempotent',()=>{
  const db=new Database(':memory:');
  db.exec(`PRAGMA foreign_keys=ON;CREATE TABLE users(id TEXT PRIMARY KEY,email TEXT NOT NULL);CREATE TABLE sessions(token TEXT PRIMARY KEY,user_id TEXT REFERENCES users(id),expires INTEGER);INSERT INTO users VALUES('owner','owner@example.test');INSERT INTO sessions VALUES('existing-session-hash','owner',9999999999999);PRAGMA user_version=36;`);
  migrateCore(db);migrateCore(db);
  assert.equal(db.prepare('PRAGMA user_version').get().user_version,SCHEMA_VERSION);
  assert.deepEqual(db.query('SELECT * FROM sessions').get(),{token:'existing-session-hash',user_id:'owner',expires:9999999999999});
  assert.equal(db.query("SELECT COUNT(*) n FROM sqlite_master WHERE type='table' AND name IN ('auth_passkeys','auth_passkey_verifications')").get().n,2);
  assert.deepEqual(db.query('PRAGMA foreign_key_check').all(),[]);db.close();
});

for(const hosted of RUNTIMES)test((hosted?'D1':'SQLite')+' notification event upgrade preserves old history without guessing permissions',()=>{
 const db=new Database(':memory:');db.exec(`
 CREATE TABLE schema_meta(version INTEGER);INSERT INTO schema_meta VALUES(52);
 CREATE TABLE notifications(id INTEGER PRIMARY KEY,recipient TEXT,actor TEXT,kind TEXT,target_kind TEXT,target_id TEXT,created INTEGER,read_at INTEGER);
 CREATE TABLE albums(id TEXT PRIMARY KEY,owner TEXT);
 CREATE TABLE album_grants(album_id TEXT,user_id TEXT,permission TEXT);
 CREATE TABLE recipient_shares(id TEXT,owner TEXT,recipient TEXT,permission TEXT,album_id TEXT);
 INSERT INTO notifications VALUES(1,'recipient','owner','album-access','album','album',123,456);
 INSERT INTO albums VALUES('album','owner');PRAGMA user_version=37;`);
 const upgrade=()=>{if(hosted){if((db.query('SELECT version FROM schema_meta').get() as any).version<53)db.exec(readFileSync('cloudflare/migrations/0053_notification_events.sql','utf8'));}else migrateCore(db);};
 upgrade();upgrade();
 assert.deepEqual(db.query('SELECT * FROM notifications WHERE id=1').get(),{id:1,recipient:'recipient',actor:'owner',kind:'album-access',target_kind:'album',target_id:'album',created:123,read_at:456,access_permission:null});
 db.exec("INSERT INTO album_grants VALUES('album','recipient','VIEW');UPDATE album_grants SET permission='CONTRIBUTE'");
 assert.deepEqual(db.query('SELECT kind,access_permission FROM notifications WHERE id>1 ORDER BY id').all(),[{kind:'album-shared',access_permission:'VIEW'},{kind:'album-access',access_permission:'CONTRIBUTE'}]);db.close();
});


for(const hosted of RUNTIMES)test((hosted?'D1':'SQLite')+' content fingerprint upgrade preserves files and resumable uploads without trusting historical checksums',()=>{
 const db=new Database(':memory:');const uploads=hosted?'uploads':'upload_sessions';
 db.exec(`PRAGMA foreign_keys=ON;CREATE TABLE schema_meta(version INTEGER);INSERT INTO schema_meta VALUES(53);
 CREATE TABLE entries(id TEXT PRIMARY KEY,owner TEXT,name TEXT,parent TEXT,size INTEGER,connector_id TEXT,object_key TEXT,version_id TEXT,deleted_at INTEGER);
 CREATE TABLE ${uploads}(id TEXT PRIMARY KEY,offset INTEGER,multipart_id TEXT,status TEXT);
 INSERT INTO entries VALUES('existing','owner','photo.jpg',NULL,12,NULL,'existing-bytes',NULL,NULL);
 INSERT INTO ${uploads} VALUES('pending',8,'provider-id','pending');PRAGMA user_version=38;`);
 const upgrade=()=>{if(hosted){if(db.query('SELECT version FROM schema_meta').get().version<54)db.exec(readFileSync('cloudflare/migrations/0054_content_fingerprints.sql','utf8'));}else migrateCore(db);};
 upgrade();upgrade();
 assert.equal(db.query('SELECT COUNT(*) n FROM entry_content_fingerprints').get().n,0);
 assert.equal(db.query('SELECT COUNT(*) n FROM verified_upload_parts').get().n,0);
 assert.deepEqual(db.query(`SELECT id,offset,multipart_id,status FROM ${uploads}`).get(),{id:'pending',offset:8,multipart_id:'provider-id',status:'pending'});
 if(hosted)assert.equal(db.query('SELECT fingerprint_direct FROM uploads').get().fingerprint_direct,1);
 assert.equal(db.query('SELECT object_key FROM entries').get().object_key,'existing-bytes');
 assert.equal(hosted?db.query('SELECT version FROM schema_meta').get().version:db.query('PRAGMA user_version').get().user_version,hosted?54:SCHEMA_VERSION);db.close();
});

for(const hosted of RUNTIMES)test((hosted?'D1':'SQLite')+' fingerprint lookup upgrade preserves verified vectors and adds bounded lookup indexes',()=>{
 const db=new Database(':memory:');db.exec(`CREATE TABLE schema_meta(version INTEGER);INSERT INTO schema_meta VALUES(57);
 CREATE TABLE entry_content_fingerprints(entry_id TEXT PRIMARY KEY,algorithm TEXT NOT NULL,size INTEGER NOT NULL,connector_id TEXT,object_key TEXT,version_id TEXT,storage_revision TEXT,digests TEXT NOT NULL);
 INSERT INTO entry_content_fingerprints VALUES('existing','sha256-8m-v1',0,NULL,'key',NULL,'revision','[]');PRAGMA user_version=39;`);
 const upgrade=()=>{if(hosted){if(db.query('SELECT version FROM schema_meta').get().version<58)db.exec(readFileSync('cloudflare/migrations/0058_fingerprint_lookup.sql','utf8'));}else migrateCore(db);};upgrade();upgrade();
 assert.deepEqual(db.query('SELECT * FROM entry_content_fingerprints').get(),{entry_id:'existing',algorithm:'sha256-8m-v1',size:0,connector_id:null,object_key:'key',version_id:null,storage_revision:'revision',digests:'[]',fingerprint:null});
 assert.equal(db.query("SELECT COUNT(*) n FROM sqlite_master WHERE type='index' AND name IN ('entry_fingerprint_lookup','entry_fingerprint_prefix')").get().n,2);db.close();
});


test.skipIf(!HOSTED_RUNTIME)('D1 received album reference upgrade preserves existing edges and requires an active own-file grant',()=>{
 const db=new Database(':memory:');db.exec('PRAGMA foreign_keys=ON');for(const file of readdirSync('cloudflare/migrations').filter(file=>file.endsWith('.sql')&&file<'0059').sort())db.exec(readFileSync('cloudflare/migrations/'+file,'utf8'));
 db.exec("INSERT INTO households VALUES('owner-house','Owner',1),('reader-house','Reader',1);INSERT INTO users(id,email,password,role,created,page_key,household_id) VALUES('owner','owner@example.test','unused','ADMIN',1,1,'owner-house'),('reader','reader@example.test','unused','ADMIN',1,2,'reader-house');INSERT INTO albums(id,owner,title,created,page_key) VALUES('album','owner','Album',1,1);INSERT INTO entries(id,owner,name,kind,mime,size,created,modified,page_key) VALUES('existing','owner','Existing.jpg','file','image/jpeg',1,1,1,1),('reference','reader','Reference.jpg','file','image/jpeg',1,1,1,2),('other','reader','Other.jpg','file','image/jpeg',1,1,1,3);INSERT INTO album_items(album_id,entry_id,contributor,created) VALUES('album','existing','owner',1)");
 const add=(id='reference')=>db.query('INSERT INTO album_items(album_id,entry_id,contributor,created,position) VALUES(?,?,?,1,(SELECT COALESCE(MAX(position),0)+1 FROM album_items WHERE album_id=\'album\'))').run('album',id,'reader');assert.throws(()=>add());
 const upgrade=()=>{if(db.query('SELECT version FROM schema_meta').get().version<59)db.exec(readFileSync('cloudflare/migrations/0059_received_album_references.sql','utf8'));};upgrade();upgrade();assert.equal(db.query('SELECT COUNT(*) n FROM album_items').get().n,1);assert.throws(()=>add());
 db.exec("INSERT INTO recipient_shares(id,owner,recipient,album_id,permission,allow_download,created,page_key) VALUES('grant','owner','reader','album','VIEW',0,1,1)");assert.throws(()=>add());db.exec("UPDATE recipient_shares SET permission='CONTRIBUTE' WHERE id='grant'");add();assert.equal(db.query('SELECT owner FROM entries WHERE id=?').get('reference').owner,'reader');
 db.exec("UPDATE recipient_shares SET expires_at=1 WHERE id='grant'");assert.throws(()=>add('other'));db.exec("UPDATE album_items SET position=5 WHERE entry_id='reference'");assert.equal(db.query('SELECT COUNT(*) n FROM album_items').get().n,2);assert.equal(db.query('SELECT version FROM schema_meta').get().version,59);db.close();
});

for(const hosted of RUNTIMES)test((hosted?'D1':'SQLite')+' album copy upgrade leaves existing upload sessions and file operations unchanged',()=>{
  const db=new Database(':memory:'),uploads=hosted?'uploads':'upload_sessions';
  db.exec(`CREATE TABLE ${uploads}(id TEXT PRIMARY KEY,offset INTEGER,status TEXT);
    INSERT INTO ${uploads} VALUES('original',5,'complete'),('partial',3,'pending');
    CREATE TABLE batch_operations(id TEXT PRIMARY KEY,status TEXT);INSERT INTO batch_operations VALUES('old-copy','running');
    CREATE TABLE schema_meta(version INTEGER);INSERT INTO schema_meta VALUES(61);PRAGMA user_version=41;`);
  if(hosted)db.exec(readFileSync('cloudflare/migrations/0062_album_upload_copies.sql','utf8'));else{migrateCore(db);migrateCore(db);}
  assert.deepEqual(db.query(`SELECT id,offset,status,personal_copy_batch FROM ${uploads} ORDER BY id`).all(),[
    {id:'original',offset:5,status:'complete',personal_copy_batch:null},{id:'partial',offset:3,status:'pending',personal_copy_batch:null}]);
  assert.deepEqual(db.query('SELECT * FROM batch_operations').get(),{id:'old-copy',status:'running',source_album_id:null});db.close();
});

test.skipIf(!HOSTED_RUNTIME)('D1 storage gift migration preserves previous allowances and gives existing households no bonus by default',()=>{
  const db=new Database(':memory:');
  try{
    db.exec('PRAGMA foreign_keys=ON');
    for(const file of readdirSync('cloudflare/migrations').filter(file=>file.endsWith('.sql')&&file<'0064').sort())db.exec(readFileSync('cloudflare/migrations/'+file,'utf8'));
    db.exec("INSERT INTO workspace_entitlements(workspace,definition_version,max_storage_bytes,max_members,updated) VALUES('legacy-household',1,123456,3,1)");
    db.exec(readFileSync('cloudflare/migrations/0064_household_storage_gifts.sql','utf8'));
    assert.deepEqual(db.query('SELECT max_storage_bytes,max_members FROM workspace_entitlements').get(),{max_storage_bytes:123456,max_members:3});
    assert.equal(db.query('SELECT COUNT(*) n FROM household_storage_gifts').get().n,0);
    assert.throws(()=>db.exec("INSERT INTO household_storage_gifts(household_id,bytes,updated) VALUES('unknown-household',1024,1)"));
    assert.deepEqual(db.query('PRAGMA foreign_key_check').all(),[]);
  }finally{db.close();}
});

for(const hosted of RUNTIMES)test('upgrading '+(hosted?'D1':'SQLite')+' preserves existing share digests',()=>{
  const db=new Database(':memory:');
  try{
    db.exec("CREATE TABLE shares(id TEXT PRIMARY KEY,token_hash TEXT);INSERT INTO shares VALUES('existing','original-digest');PRAGMA user_version=42;CREATE TABLE schema_meta(version INTEGER);INSERT INTO schema_meta VALUES(64)");
    const upgrade=()=>{if(!hosted)migrateCore(db);else if(db.query('SELECT version FROM schema_meta').get()!.version<65)db.exec(readFileSync('cloudflare/migrations/0065_saved_share_addresses.sql','utf8'));};
    upgrade();upgrade();assert.equal(db.query('SELECT token_hash FROM shares').get()!.token_hash,'original-digest');
    assert.equal(db.query('SELECT * FROM share_addresses').all().length,0);
  }finally{db.close();}
});

for(const hosted of RUNTIMES)test((hosted?'D1':'SQLite')+' album film members upgrade keeps existing videos and shares them with members by default',()=>{
  const db=new Database(':memory:');
  try{
    db.exec(`CREATE TABLE users(id TEXT PRIMARY KEY);CREATE TABLE albums(id TEXT PRIMARY KEY,owner TEXT);CREATE TABLE entries(id TEXT PRIMARY KEY);
      CREATE TABLE album_films(id TEXT PRIMARY KEY,album_id TEXT NOT NULL,owner TEXT NOT NULL,automatic INTEGER NOT NULL DEFAULT 0,title TEXT NOT NULL,revision INTEGER NOT NULL DEFAULT 1,
        status TEXT NOT NULL DEFAULT 'pending',due INTEGER NOT NULL DEFAULT 0,dispatched INTEGER NOT NULL DEFAULT 0,lease TEXT,attempts INTEGER NOT NULL DEFAULT 0,asset TEXT,manifest TEXT,created INTEGER NOT NULL);
      INSERT INTO users VALUES('owner');INSERT INTO albums VALUES('album','owner');INSERT INTO entries VALUES('photo');
      INSERT INTO album_films(id,album_id,owner,automatic,title,status,asset,manifest,created) VALUES('album','album','owner',1,'Favourites highlight','ready','asset','{}',1);`);
    if(hosted)db.exec('CREATE TABLE schema_meta(version INTEGER NOT NULL);INSERT INTO schema_meta VALUES(67);');else db.exec('PRAGMA user_version=45');
    const upgrade=()=>{if(!hosted)migrateCore(db);else if(db.query('SELECT version FROM schema_meta').get()!.version<68)db.exec(readFileSync('cloudflare/migrations/0068_album_film_members.sql','utf8'));};
    upgrade();upgrade();
    if(hosted)assert.equal(db.query('SELECT version FROM schema_meta').get()!.version,68);else assert.equal(db.prepare('PRAGMA user_version').get().user_version,SCHEMA_VERSION);
    assert.deepEqual(db.query('SELECT status,asset,members,played FROM album_films').get(),{status:'ready',asset:'asset',members:1,played:null});
    // Leaving a photo out queues the album's highlight again.
    db.exec("INSERT INTO album_film_exclusions(album_id,entry_id,created) VALUES('album','photo',1)");
    assert.deepEqual(db.query('SELECT status,revision FROM album_films').get(),{status:'pending',revision:2});
  }finally{db.close();}
});

test('SQLite 48 gains guest links without adopting older sessions or publishing partial originals',()=>{
  const db=new Database(':memory:');
  db.exec(`PRAGMA foreign_keys=ON;
    CREATE TABLE albums(id TEXT PRIMARY KEY,archived INTEGER NOT NULL DEFAULT 0,hidden INTEGER NOT NULL DEFAULT 0,upload_parent_id TEXT,upload_connector_id TEXT); INSERT INTO albums(id) VALUES('album');
    CREATE TABLE entries(id TEXT PRIMARY KEY); INSERT INTO entries VALUES('old-file');
    CREATE TABLE upload_sessions(id TEXT PRIMARY KEY,album_id TEXT REFERENCES albums(id) ON DELETE CASCADE,
      offset INTEGER,multipart_id TEXT,status TEXT,expires INTEGER);
    INSERT INTO upload_sessions VALUES('partial','album',123,'provider-id','pending',12345678);
    PRAGMA user_version=48;`);
  migrateCore(db);migrateCore(db);
  assertV51(db);
  assert.deepEqual(db.query('SELECT * FROM upload_sessions').get(),{id:'partial',album_id:'album',offset:123,multipart_id:'provider-id',status:'pending',expires:12345678,guest_key:null,guest_name:null,guest_collection_id:null,guest_display_name:null});
  assert.deepEqual(db.query('SELECT id FROM entries').all(),[{id:'old-file'}]);
  assert.equal(db.query('SELECT COUNT(*) n FROM album_upload_links').get().n,0);
  assert.equal(db.query('PRAGMA user_version').get().user_version,SCHEMA_VERSION);
  assert.deepEqual(db.query('PRAGMA foreign_key_check').all(),[]);db.close();
});

for(const hosted of RUNTIMES)test((hosted?'D1 75':'SQLite 49')+' preserves private guest uploads and links during the gallery upgrade',()=>{
  const db=new Database(':memory:');
  const links=hosted?'wedding_events':'album_upload_links',files=hosted?'wedding_filenames':'album_guest_files';
  db.exec(`CREATE TABLE schema_meta(version INTEGER); INSERT INTO schema_meta VALUES(75);
    PRAGMA user_version=49;
    CREATE TABLE shares(id TEXT PRIMARY KEY,created INTEGER);
    INSERT INTO shares VALUES('quick',123);
    CREATE TABLE activity(action TEXT,target TEXT,time INTEGER,outcome TEXT);
    INSERT INTO activity VALUES('POST /api/albums/[album]/event','album',456,'success'),
      ('POST /api/albums/[album]/event','album',789,'failure');
    CREATE TABLE ${links}(album_id TEXT PRIMARY KEY,title TEXT,closes INTEGER,${hosted?'collection_hash':'key_hash'} TEXT);
    CREATE TABLE ${files}(entry_id TEXT PRIMARY KEY,album_id TEXT);
    INSERT INTO ${links} VALUES('album','Trip',9999999999999,'original');
    INSERT INTO ${files} VALUES('private','album');
    CREATE TABLE upload_sessions(id TEXT PRIMARY KEY);
    INSERT INTO upload_sessions VALUES('pending');
    CREATE TABLE uploads(id TEXT PRIMARY KEY,wedding_guest TEXT,album_id TEXT,wedding_name TEXT,status TEXT);
    INSERT INTO uploads VALUES('pending','browser','album','photo.png','pending');
    CREATE TRIGGER wedding_filename AFTER UPDATE OF status ON uploads BEGIN SELECT 1; END;`);
  if(hosted)db.exec('ALTER TABLE wedding_filenames ADD COLUMN name TEXT');
  const upgrade=()=>{
    if(!hosted)migrateCore(db);
    else if(db.query('SELECT version FROM schema_meta').get().version===75)
      db.exec(readFileSync('cloudflare/migrations/0076_guest_gallery.sql','utf8'));
    if(hosted&&db.query('SELECT version FROM schema_meta').get().version===76)
      db.exec(readFileSync('cloudflare/migrations/0077_guest_link_visibility.sql','utf8'));
    if(hosted&&db.query('SELECT version FROM schema_meta').get().version===77)
      db.exec(readFileSync('cloudflare/migrations/0078_guest_upload_consent.sql','utf8'));
    if(hosted&&db.query('SELECT version FROM schema_meta').get().version===78)
      db.exec(readFileSync('cloudflare/migrations/0079_link_dates.sql','utf8'));
    if(hosted&&db.query('SELECT version FROM schema_meta').get().version===79)
      db.exec(readFileSync('cloudflare/migrations/0080_guest_display_names.sql','utf8'));
  };
  upgrade();upgrade();
  assert.equal(db.query(`SELECT guest_display_name FROM ${files} WHERE entry_id='private'`).get().guest_display_name,null);
  assert.equal(db.query(`SELECT guest_display_name FROM ${hosted?'uploads':'upload_sessions'} WHERE id='pending'`).get().guest_display_name,null);
  assert.deepEqual(db.query('SELECT created,updated FROM shares').get(),{created:123,updated:null});
  assert.deepEqual(db.query(`SELECT created,updated FROM ${links}`).get(),{created:null,updated:hosted?null:456});
  assert.deepEqual(db.query(`SELECT gallery_id,gallery_downloads,${hosted?'collection_hash':'key_hash'} digest FROM ${links}`).get(),
    {gallery_id:null,gallery_downloads:0,digest:'original'});
  const {collection_id}=db.query(`SELECT collection_id FROM ${links}`).get();
  assert.ok(collection_id);
  db.exec(`UPDATE ${links} SET gallery_id='new'`);
  if(hosted){
    db.exec("INSERT INTO uploads(id,wedding_guest,album_id,wedding_name,status,guest_collection_id) SELECT 'shared','browser','album','new.png','pending',collection_id FROM wedding_events; UPDATE uploads SET status='complete'");
    assert.equal(db.query('SELECT version FROM schema_meta').get().version,80);
  }else{
    db.exec("INSERT INTO album_guest_files(entry_id,album_id,collection_id) SELECT 'pending','album',guest_collection_id FROM upload_sessions; INSERT INTO album_guest_files(entry_id,album_id,collection_id) SELECT 'shared','album',collection_id FROM album_upload_links");
    assert.equal(db.query('PRAGMA user_version').get().user_version,SCHEMA_VERSION);
  }
  assert.deepEqual(db.query(`SELECT entry_id,collection_id FROM ${files} ORDER BY entry_id`).all(),
    [{entry_id:'pending',collection_id:null},{entry_id:'private',collection_id:null},{entry_id:'shared',collection_id}]);
  db.close();
});

for(const hosted of RUNTIMES)test((hosted?'D1 76':'SQLite 50')+' keeps only the current gallery attached when visibility becomes editable',()=>{
  const db=new Database(':memory:');
  const links=hosted?'wedding_events':'album_upload_links',files=hosted?'wedding_filenames':'album_guest_files';
  db.exec(`PRAGMA user_version=50;
    CREATE TABLE schema_meta(version INTEGER); INSERT INTO schema_meta VALUES(76);
    CREATE TABLE ${links}(album_id TEXT PRIMARY KEY,gallery_id TEXT,gallery_downloads INTEGER);
    CREATE TABLE ${files}(entry_id TEXT PRIMARY KEY,album_id TEXT,gallery_id TEXT);
    INSERT INTO ${links} VALUES('album','current',1);
    INSERT INTO ${files} VALUES('first','album','old'),('second','album',NULL),('third','album','current');
    CREATE TRIGGER guest_gallery_file AFTER INSERT ON ${files} BEGIN SELECT 1; END;`);
  if(hosted)db.exec(readFileSync('cloudflare/migrations/0077_guest_link_visibility.sql','utf8'));
  else{migrateCore(db);migrateCore(db);}
  assert.deepEqual(db.query(`SELECT collection_id,gallery_id,gallery_downloads FROM ${links}`).get(),
    {collection_id:'current',gallery_id:'current',gallery_downloads:1});
  db.exec(`UPDATE ${links} SET gallery_id='rotated'`);
  assert.deepEqual(db.query(`SELECT entry_id FROM ${files} JOIN ${links} USING(album_id,collection_id)`).all(),[{entry_id:'third'}]);
  db.close();
});

test('SQLite 55 records used setup keys and marks an owner from an earlier release once',()=>{
  for(const owner of [true,false]){
    // Only the tables this step reads; every earlier step is already applied at 54.
    const db=new Database(':memory:');db.exec('CREATE TABLE users(id TEXT PRIMARY KEY,email TEXT UNIQUE NOT NULL,password TEXT NOT NULL,created INTEGER NOT NULL);PRAGMA user_version=54');
    if(owner)db.query("INSERT INTO users(id,email,password,created) VALUES('owner','owner@example.test','salt:hash',1)").run();
    migrateCore(db);migrateCore(db);
    assert.equal(db.query('PRAGMA user_version').get().user_version,SCHEMA_VERSION);
    assert.deepEqual(db.query('SELECT key_hash FROM setup_keys').all(),owner?[{key_hash:'earlier-release'}]:[]);
    if(owner)assert.deepEqual(db.query('SELECT id,email,password FROM users').all(),[{id:'owner',email:'owner@example.test',password:'salt:hash'}]);
    db.close();
  }
});

for(const hosted of RUNTIMES)test((hosted?'D1 81':'SQLite 56')+' moves each album updated time up to its newest item once',()=>{
  // Only the tables this step reads; every earlier step is already applied.
  const db=new Database(':memory:');
  db.exec(`PRAGMA user_version=55;CREATE TABLE schema_meta(version INTEGER);INSERT INTO schema_meta VALUES(80);
    CREATE TABLE albums(id TEXT PRIMARY KEY,created INTEGER NOT NULL,updated INTEGER);
    CREATE TABLE album_items(album_id TEXT NOT NULL,entry_id TEXT NOT NULL,created INTEGER NOT NULL,PRIMARY KEY(album_id,entry_id));
    INSERT INTO albums VALUES('stale',10,100),('fresh',10,2000),('empty',50,NULL),('unset',50,NULL);
    INSERT INTO album_items VALUES('stale','a',500),('stale','b',900),('fresh','c',1500),('unset','d',700);`);
  const upgrade=()=>hosted?db.exec(readFileSync('cloudflare/migrations/0081_album_activity.sql','utf8')):migrateCore(db);
  upgrade();upgrade();
  assert.deepEqual(db.query('SELECT id,updated FROM albums ORDER BY id').all(),
    [{id:'empty',updated:null},{id:'fresh',updated:2000},{id:'stale',updated:900},{id:'unset',updated:700}]);
  if(hosted)assert.equal(db.query('SELECT version FROM schema_meta').get().version,81);
  else{
    assert.equal(db.query('PRAGMA user_version').get().user_version,SCHEMA_VERSION);
    db.exec("INSERT INTO album_items VALUES('fresh','e',3000),('stale','f',800)");
    assert.deepEqual(db.query("SELECT id,updated FROM albums WHERE id IN ('fresh','stale') ORDER BY id").all(),[{id:'fresh',updated:3000},{id:'stale',updated:900}]);
  }
  db.close();
});

test('SQLite 57 keeps direct shares and their original uniqueness when series are added',()=>{
 const db=new Database(':memory:');
 db.exec(`PRAGMA user_version=56;
 CREATE TABLE users(id TEXT PRIMARY KEY,disabled INTEGER);
 CREATE TABLE albums(id TEXT PRIMARY KEY,owner TEXT,hidden INTEGER,archived INTEGER);
 CREATE TABLE recipient_shares(id TEXT PRIMARY KEY,owner TEXT,recipient TEXT,entry_id TEXT,album_id TEXT,created INTEGER);
 CREATE TABLE account_contacts(owner TEXT,recipient TEXT,created INTEGER,last_used INTEGER,PRIMARY KEY(owner,recipient));
 CREATE UNIQUE INDEX recipient_share_target ON recipient_shares(recipient,IFNULL(entry_id,''),IFNULL(album_id,''));
 INSERT INTO recipient_shares VALUES('direct','one','two',NULL,'summer',100);`);
 migrateCore(db);migrateCore(db);
 assert.equal(db.query("SELECT series_source FROM recipient_shares WHERE id='direct'").get().series_source,null);
 assert.throws(()=>db.exec("INSERT INTO recipient_shares(id,owner,recipient,album_id) VALUES('other','one','two','summer')"),/UNIQUE/);
 assert.equal(db.query('PRAGMA user_version').get().user_version,SCHEMA_VERSION);
 db.close();
});
if(HOSTED_RUNTIME)test('D1 82 runs the shared series schema with D1 page keys',()=>{
 assert.equal(readFileSync('cloudflare/migrations/0082_album_series.sql','utf8').trim(),albumSeriesSchema(true).trim()+'\nUPDATE schema_meta SET version=82;');
});
