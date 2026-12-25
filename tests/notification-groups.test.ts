import {test,expect,spyOn} from 'bun:test';
import {Database} from 'bun:sqlite';
import {readFileSync,readdirSync} from 'node:fs';
import {migrateCore,SCHEMA_VERSION} from '../server/core';
import {notificationSchema,notificationSourceTriggers} from '../server/notification-schema';
import {pushSchema,deliverPush,pushRoute} from '../server/push';
import {sqliteDevicePushSchema,deliverDevicePush,encryptDevicePushToken} from '../server/device-push';
import {notifications} from '../server/notifications';
import {resetFcmAccessCache} from '../server/fcm';
import {notificationBatch,albumActivityTrigger,albumActivityBackfill,albumRecipientTrigger} from '../server/notification-groups';
import {inboxPushText} from '../src/lib/notification-copy';
import {RUNTIMES,HOSTED_RUNTIME} from './runtimes';

const rsa=await crypto.subtle.generateKey({name:'RSASSA-PKCS1-v1_5',modulusLength:2048,publicExponent:new Uint8Array([1,0,1]),hash:'SHA-256'},true,['sign']);
const ec=await crypto.subtle.generateKey({name:'ECDSA',namedCurve:'P-256'},true,['sign','verify']);
const pkcs8=new Uint8Array(await crypto.subtle.exportKey('pkcs8',rsa.privateKey));
const env={PUSH_ENCRYPTION_KEY:'a'.repeat(64),PUSH_PRIVATE_JWK:JSON.stringify(await crypto.subtle.exportKey('jwk',ec.privateKey)),PUSH_CONTACT:'mailto:test@example.test',FCM_SERVICE_ACCOUNT:JSON.stringify({type:'service_account',project_id:'openbacky-test',client_email:'fcm@example.test',private_key:'-----BEGIN PRIVATE KEY-----\n'+btoa(String.fromCharCode(...pkcs8))+'\n-----END PRIVATE KEY-----\n'})};
async function fixture(hosted:boolean,upgrade=true){
 const sql=new Database(':memory:');sql.exec('PRAGMA foreign_keys=ON');
 if(hosted){for(const name of readdirSync('cloudflare/migrations').filter(name=>/^\d{4}_.*\.sql$/.test(name)&&(upgrade||name<'0045_notification_groups.sql')).sort())sql.exec(readFileSync('cloudflare/migrations/'+name,'utf8'));}
 else{
  sql.exec(`CREATE TABLE users(id TEXT PRIMARY KEY,display_name TEXT,disabled INTEGER DEFAULT 0);
   CREATE TABLE entries(id TEXT PRIMARY KEY,owner TEXT,name TEXT,kind TEXT,size INTEGER,mime TEXT,created INTEGER,modified INTEGER,connector_id TEXT,object_key TEXT,version_id TEXT,page_key INTEGER DEFAULT 0);
   CREATE TABLE albums(id TEXT PRIMARY KEY,owner TEXT,title TEXT,created INTEGER,updated INTEGER,archived INTEGER DEFAULT 0,page_key INTEGER DEFAULT 0);
   CREATE TABLE album_items(album_id TEXT,entry_id TEXT,contributor TEXT,created INTEGER,position INTEGER,PRIMARY KEY(album_id,entry_id));
   CREATE TABLE album_grants(album_id TEXT,user_id TEXT,permission TEXT,PRIMARY KEY(album_id,user_id));
   CREATE TABLE album_reactions(album_id TEXT,target TEXT,user_id TEXT,created INTEGER);
   CREATE TABLE recipient_shares(id TEXT,recipient TEXT,owner TEXT,entry_id TEXT,album_id TEXT,created INTEGER,permission TEXT DEFAULT 'VIEW',page_key INTEGER DEFAULT 0,expires_at INTEGER);
   CREATE TABLE sessions(token TEXT PRIMARY KEY,user_id TEXT,expires INTEGER);
   CREATE TABLE device_sessions(id TEXT PRIMARY KEY,owner TEXT,revoked_at INTEGER);
   CREATE TABLE upload_sessions(id TEXT PRIMARY KEY,status TEXT);
   PRAGMA user_version=33;`);
  sql.exec(notificationSchema);sql.exec(notificationSourceTriggers);sql.exec(pushSchema('token'));sql.exec(sqliteDevicePushSchema);
  // entries carries the columns migrateStorage adds: v51's RENAME COLUMN re-checks the content-fingerprint trigger that reads them.
  if(upgrade){migrateCore(sql);migrateCore(sql);expect(sql.query("SELECT 1 AS renamed FROM pragma_table_info('album_guest_files') WHERE name='collection_id'").get()).toEqual({renamed:1});}expect(sql.query('PRAGMA user_version').get()).toEqual({user_version:upgrade?SCHEMA_VERSION:33});
 }
 let pageKey=1;for(const [id,name] of [['owner','Alex'],['recipient','Sam'],['other','Other']]){
  if(hosted){sql.query('INSERT OR IGNORE INTO households(id,name,created) VALUES(?,?,?)').run('home','Home',Date.now());sql.query('INSERT INTO users(id,email,password,role,created,display_name,household_id,page_key) VALUES(?,?,?,?,?,?,?,?)').run(id,id+'@example.test','unused','MEMBER',Date.now(),name,'home',pageKey++);}
  else sql.query('INSERT INTO users(id,display_name) VALUES(?,?)').run(id,name);
 }
 sql.query('INSERT INTO albums(id,owner,title,created,page_key) VALUES(?,?,?,?,?)').run('album','owner','Weekend trip',Date.now(),2);
 sql.query('INSERT INTO album_grants(album_id,user_id,permission) VALUES(?,?,?)').run('album','recipient','VIEW');sql.exec('DELETE FROM notifications');
 if(hosted)sql.query('INSERT INTO device_sessions(id,owner,secret_hash,platform,created) VALUES(?,?,?,?,?)').run('phone','recipient','synthetic-hash','android',Date.now());
 else sql.query('INSERT INTO device_sessions VALUES(?,?,NULL)').run('phone','recipient');
 sql.query('INSERT INTO device_push_registrations(device_session_id,owner,provider,token_hash,token_cipher,created) VALUES(?,?,?,?,?,?)').run('phone','recipient','fcm','synthetic-token-hash',await encryptDevicePushToken(env,'synthetic-token','phone'),Date.now());
 sql.query(`INSERT INTO sessions(${hosted?'token_hash':'token'},user_id,expires) VALUES(?,?,?)`).run('browser','recipient',Date.now()+86400000);
 const db={all:async(q:string,p:any[]=[])=>sql.query(q).all(...p),get:async(q:string,p:any[]=[])=>sql.query(q).get(...p),run:async(q:string,p:any[]=[])=>sql.query(q).run(...p)};
 await pushRoute(db,env,'recipient','browser','POST',{endpoint:'https://fcm.googleapis.com/fcm/send/synthetic-browser'});
 const add=(id:string,batch:string|null,created=Date.now(),contributor='owner',album='album',mime='image/jpeg')=>{
  sql.query('INSERT INTO entries(id,owner,name,kind,size,mime,created,modified,object_key,page_key) VALUES(?,?,?,?,?,?,?,?,?,?)').run(id,'owner',id+'.jpg','file',1,mime,created,created,'managed/owner/'+id,pageKey++);
  sql.query('INSERT INTO album_items(album_id,entry_id,contributor,created,position,notification_batch) VALUES(?,?,?,?,?,?)').run(album,id,contributor,created,pageKey++,batch);
 };
 const list=(recipient='recipient',resolve=true)=>notifications(db,new URL('https://example.test/api/notifications'),'GET',{id:recipient},async()=>resolve?{title:'Weekend trip',path:'/albums/album'}:null);
 const read=(path:string,recipient='recipient')=>notifications(db,new URL('https://example.test/api/notifications/'+path),'POST',{id:recipient},async()=>null);
 return{sql,db,add,list,read};
}
for(const hosted of RUNTIMES){
 const edition=hosted?'D1':'SQLite';
 test(edition+': one photo selection creates one Inbox entry and one job per device, even over slow uploads',async()=>{
  const f=await fixture(hosted);try{
   const batch=crypto.randomUUID(),start=Date.now();for(let i=0;i<20;i++)f.add('photo'+i,batch,start+i*90000);
   const list=await f.list();expect(list.notifications).toHaveLength(1);expect(list.unread).toBe(1);expect(list.notifications[0]).toMatchObject({message:'Alex added 20 photos',count:20,revision:20,read:false,title:'Weekend trip'});
   expect(f.sql.query('SELECT COUNT(*) n FROM device_push_jobs').get()).toEqual({n:1});expect(f.sql.query('SELECT COUNT(*) n FROM push_jobs').get()).toEqual({n:1});
   expect(f.sql.query('SELECT next_attempt FROM device_push_jobs').get()).toEqual({next_attempt:start+19*90000+60000});
   expect((await f.list('other')).notifications).toEqual([]);expect((await f.list('owner')).notifications).toEqual([]);
   // Retried completion inserts are idempotent at the album membership boundary.
   f.sql.query('INSERT OR IGNORE INTO album_items(album_id,entry_id,contributor,created,position,notification_batch) VALUES(?,?,?,?,?,?)').run('album','photo0','owner',start,start,batch);expect((await f.list()).notifications[0].count).toBe(20);
  }finally{f.sql.close();}
 });
 test(edition+': distinct batches and senders remain separate; older clients coalesce only a short burst',async()=>{
  const f=await fixture(hosted);try{
   const now=Date.now(),batch=crypto.randomUUID();f.add('one',batch,now);f.add('two',crypto.randomUUID(),now+1);f.add('three',batch,now+2,'other');f.add('legacy1',null,now+3);f.add('legacy2',null,now+1000);f.add('legacy3',null,now+200000);
   expect((await f.list()).notifications).toHaveLength(5);
   expect((await f.list()).notifications.find(row=>row.count===2)?.message).toBe('Alex added 2 photos');
   f.sql.exec("UPDATE users SET disabled=1 WHERE id='recipient'");f.add('disabled',crypto.randomUUID());expect(f.sql.query("SELECT COUNT(*) n FROM notifications WHERE recipient='recipient'").get()).toEqual({n:5});
  }finally{f.sql.close();}
 });
 test(edition+': visible read is recipient- and revision-scoped, preserving newer activity and unseen rows',async()=>{
  const f=await fixture(hosted);try{
   const batch=crypto.randomUUID();f.add('first',batch);const before=(await f.list()).notifications[0];f.add('second',batch);
   expect((await f.read(before.id+'/read?revision='+before.revision)).readIds).toEqual([]);expect((await f.list()).unread).toBe(1);
   const current=(await f.list()).notifications[0];expect((await f.read('read?items='+current.id+':'+current.revision,'other')).readIds).toEqual([]);
   for(let i=0;i<40;i++)f.add('extra'+i,crypto.randomUUID());
   const loaded=await f.list();expect(loaded.notifications).toHaveLength(30);
   const result=await f.read('read?items='+loaded.notifications.map(row=>row.id+':'+row.revision).join(','));expect(result.readIds).toHaveLength(30);expect(result.unread).toBe(11);
   expect((await f.list('recipient',false)).notifications.every(row=>row.actorName===null&&row.path===null&&row.title==='This content is no longer available to you')).toBe(true);
   await expect(f.read('read?items=1:0')).rejects.toMatchObject({status:400});await expect(f.read('read?items='+Array(41).fill('1:1').join(','))).rejects.toMatchObject({status:400});
  }finally{f.sql.close();}
 });
 test(edition+': a delivered batch does not alert again when another photo commits',async()=>{
  const f=await fixture(hosted),clock=spyOn(Date,'now');try{
   const start=Date.now(),batch=crypto.randomUUID();f.add('first',batch,start);clock.mockReturnValue(start+61000);resetFcmAccessCache();let native=0,browser=0;
   const send=(async(url:any,options:any)=>{if(String(url).includes('oauth2'))return Response.json({access_token:'synthetic-access',expires_in:3600});native++;const message=JSON.parse(options.body).message;expect(message.data).toMatchObject({category:'inbox_changed',route:'/inbox',kind:'contribution',count:'1',media:'photos'});expect(JSON.stringify(message)).not.toContain('Weekend trip');return Response.json({name:'synthetic-message'});}) as typeof fetch;
   await deliverDevicePush(f.db,env,send);await deliverPush(f.db,env,(async()=>{browser++;return new Response(null,{status:201});}) as typeof fetch);
   f.add('second',batch,start+62000);clock.mockReturnValue(start+200000);await deliverDevicePush(f.db,env,send);await deliverPush(f.db,env,(async()=>{browser++;return new Response(null,{status:201});}) as typeof fetch);
   expect(native).toBe(1);expect(browser).toBe(1);expect((await f.list()).notifications[0].count).toBe(2);
   expect(f.sql.query('SELECT delivered FROM device_push_jobs').get()).toEqual({delivered:1});
  }finally{clock.mockRestore();f.sql.close();}
 });
}
test('batch IDs are bounded untrusted identifiers',()=>{for(const value of ['../secret','',42,{},'a'.repeat(300)])expect(()=>notificationBatch(value)).toThrow();expect(notificationBatch(null)).toBeNull();expect(notificationBatch(crypto.randomUUID())).toBeString();});

for(const hosted of RUNTIMES){
 test((hosted?'D1':'SQLite')+': a renewed older batch moves into the first page with stable activity cursors',async()=>{
  const f=await fixture(hosted);try{
   const stamp=Date.now(),batch=crypto.randomUUID();f.add('older',batch,stamp-60000);
   const old=(await f.list()).notifications[0];await f.read(old.id+'/read?revision=1');
   for(let i=0;i<35;i++)f.add('recent'+i,crypto.randomUUID(),stamp+i);
   f.add('renewed',batch,stamp+1000);
   const first=await f.list();expect(first.notifications[0]).toMatchObject({id:old.id,revision:2,count:2,read:false});expect(first.nextCursor).toContain(':');
   const second=await notifications(f.db,new URL('https://example.test/api/notifications?cursor='+first.nextCursor),'GET',{id:'recipient'},async()=>({title:'Weekend trip',path:'/albums/album'}));
   expect(second.notifications).toHaveLength(6);expect(new Set([...first.notifications,...second.notifications].map(row=>row.id)).size).toBe(36);
  }finally{f.sql.close();}
 });
 test((hosted?'D1':'SQLite')+': upgrade preserves history and pending jobs; legacy additions update exactly one row',async()=>{
  const f=await fixture(hosted,false);try{
   const stamp=Date.now();
   f.sql.query("INSERT INTO notifications(recipient,actor,kind,target_kind,target_id,created,read_at) VALUES('recipient','owner','contribution','album','album',?,?)").run(stamp-1000,stamp-500);
   f.sql.query("INSERT INTO notifications(recipient,actor,kind,target_kind,target_id,created) VALUES('recipient','owner','contribution','album','album',?)").run(stamp-500);
   const before=f.sql.query('SELECT id,recipient,actor,created,read_at FROM notifications ORDER BY id').all();
   f.sql.exec('UPDATE device_push_jobs SET attempts=2,next_attempt=12345,lease_until=23456');
   const jobs=f.sql.query('SELECT notification_id,attempts,next_attempt,lease_until FROM device_push_jobs ORDER BY notification_id').all();
   const upgrade=()=>{if(hosted){for(const name of readdirSync('cloudflare/migrations').filter(name=>/^\d{4}_.*\.sql$/.test(name)&&Number(name.slice(0,4))>(f.sql.query('SELECT version FROM schema_meta').get() as any).version).sort())f.sql.exec(readFileSync('cloudflare/migrations/'+name,'utf8'));}else migrateCore(f.sql);};
   upgrade();upgrade();expect(f.sql.query('SELECT id,recipient,actor,created,read_at FROM notifications ORDER BY id').all()).toEqual(before);
   expect(f.sql.query('SELECT notification_id,attempts,next_attempt,lease_until FROM device_push_jobs ORDER BY notification_id').all()).toEqual(jobs);
   f.add('after-upgrade',null,stamp);
   const rows=f.sql.query('SELECT id,item_count,revision,read_at FROM notifications ORDER BY id').all() as any[];
   expect(rows).toHaveLength(2);expect(rows[0]).toMatchObject({item_count:1,revision:1,read_at:stamp-500});expect(rows[1]).toMatchObject({item_count:2,revision:2,read_at:null});
  }finally{f.sql.close();}
 });
}

for(const hosted of RUNTIMES)test((hosted?'D1':'SQLite')+': retention keeps renewed batches among the 500 most recent updates',async()=>{
 const f=await fixture(hosted);try{
  const stamp=Date.now(),batch=crypto.randomUUID();f.add('oldest',batch,stamp);const id=(await f.list()).notifications[0].id;
  for(let i=1;i<500;i++)f.add('retention'+i,crypto.randomUUID(),stamp+i);
  f.add('renewed-at-limit',batch,stamp+1000);f.add('new-at-limit',crypto.randomUUID(),stamp+1001);
  expect(f.sql.query("SELECT COUNT(*) n FROM notifications WHERE recipient='recipient'").get()).toEqual({n:500});
  expect(f.sql.query('SELECT item_count FROM notifications WHERE id=?').get(id)).toEqual({item_count:2});
 }finally{f.sql.close();}
});

for(const hosted of RUNTIMES)test((hosted?'D1':'SQLite')+': invitation and permission events preserve their cause and permission snapshot',async()=>{
 const f=await fixture(hosted);try{
  f.sql.exec("DELETE FROM album_grants;DELETE FROM notifications;INSERT INTO album_grants(album_id,user_id,permission) VALUES('album','recipient','VIEW')");
  expect((await f.list()).notifications[0].message).toBe('Alex shared an album with you. Access granted: view only.');
  f.sql.exec("UPDATE album_grants SET permission='CONTRIBUTE' WHERE user_id='recipient'");
  const album=(await f.list()).notifications;expect(album.map(row=>row.kind).sort()).toEqual(['album-access','album-shared']);
  expect(album.find(row=>row.kind==='album-access')?.message).toBe('Alex changed your album permissions. Access granted: view and add files.');
  expect(album.find(row=>row.kind==='album-shared')?.message).toBe('Alex shared an album with you. Access granted: view only.');
  f.add('folder',null);f.sql.exec("UPDATE entries SET kind='folder' WHERE id='folder';DELETE FROM notifications");
  f.sql.query('INSERT INTO recipient_shares(id,recipient,owner,entry_id,created,permission,page_key) VALUES(?,?,?,?,?,?,?)').run('folder-share','recipient','owner','folder',Date.now(),'VIEW',9000);
  f.sql.exec("DELETE FROM notifications;UPDATE recipient_shares SET permission='MANAGE' WHERE id='folder-share'");
  const folder=(await f.list()).notifications;expect(folder).toHaveLength(1);expect(folder[0]).toMatchObject({kind:'share-access',message:'Alex changed your shared-folder permissions. Access granted: view, add and manage files.'});
  expect((await f.list('other')).notifications).toEqual([]);
  const hidden=(await f.list('recipient',false)).notifications[0];expect(hidden.actorName).toBeNull();expect(hidden.path).toBeNull();expect(hidden.title).toBe('This content is no longer available to you');
 }finally{f.sql.close();}
});

for(const hosted of RUNTIMES)test((hosted?'D1':'SQLite')+': external album permission edits stay album events',async()=>{
 const f=await fixture(hosted);try{
  f.sql.query('INSERT INTO recipient_shares(id,recipient,owner,album_id,created,permission,page_key) VALUES(?,?,?,?,?,?,?)').run('external-album','recipient','owner','album',Date.now(),'VIEW',9001);
  f.sql.exec("DELETE FROM notifications;UPDATE recipient_shares SET permission='CONTRIBUTE' WHERE id='external-album'");
  const rows=(await f.list()).notifications;expect(rows).toHaveLength(1);
  expect(rows[0]).toMatchObject({kind:'album-access',message:'Alex changed your album permissions. Access granted: view and add files.'});
  expect(inboxPushText(rows[0])).toBe('Your album permissions changed.');
  expect((await f.list('other')).notifications).toEqual([]);
  f.sql.exec("UPDATE recipient_shares SET permission='CONTRIBUTE' WHERE id='external-album'");
  expect((await f.list()).notifications).toHaveLength(1);
 }finally{f.sql.close();}
});

for(const hosted of RUNTIMES)test((hosted?'D1':'SQLite')+': an album shared with an outside account reads and pushes as an album share',async()=>{
 const f=await fixture(hosted);try{
  f.sql.exec('DELETE FROM notifications;DELETE FROM device_push_jobs');resetFcmAccessCache();
  f.sql.query('INSERT INTO recipient_shares(id,recipient,owner,album_id,created,permission,page_key) VALUES(?,?,?,?,?,?,?)').run('external-album','recipient','owner','album',Date.now(),'VIEW',9002);
  const rows=(await f.list()).notifications;expect(rows).toHaveLength(1);
  expect(rows[0]).toMatchObject({kind:'album-shared',message:'Alex shared an album with you'});
  expect(inboxPushText(rows[0])).toBe('An album was shared with you.');
  const kinds:string[]=[];
  await deliverDevicePush(f.db,env,(async(url:any,options:any)=>{if(String(url).includes('oauth2'))return Response.json({access_token:'synthetic-access',expires_in:3600});const message=JSON.parse(options.body).message;kinds.push(message.data.kind);expect(message.android.priority).toBe('high');expect(JSON.stringify(message)).not.toContain('Weekend trip');return Response.json({name:'synthetic-message'});}) as typeof fetch);
  expect(kinds).toEqual(['album-shared']);
 }finally{f.sql.close();}
});

for(const hosted of RUNTIMES)test((hosted?'D1':'SQLite')+': outside accounts with current album access get one batched entry, never their own',async()=>{
 const f=await fixture(hosted);try{
  if(hosted)f.sql.query('INSERT INTO households(id,name,created) VALUES(?,?,?)').run('away','Away',Date.now());
  for(const [id,name,key] of [['friend','Pat',9201],['lapsed','Lee',9202]] as const){
   if(hosted)f.sql.query('INSERT INTO users(id,email,password,role,created,display_name,household_id,page_key) VALUES(?,?,?,?,?,?,?,?)').run(id,id+'@example.test','unused','MEMBER',Date.now(),name,'away',key);
   else f.sql.query('INSERT INTO users(id,display_name) VALUES(?,?)').run(id,name);
  }
  const share=(id:string,recipient:string,expires:number|null,key:number)=>f.sql.query('INSERT INTO recipient_shares(id,recipient,owner,album_id,created,permission,page_key,expires_at) VALUES(?,?,?,?,?,?,?,?)').run(id,recipient,'owner','album',Date.now(),'CONTRIBUTE',key,expires);
  // The household member also holds an account share; the share must not add a second entry.
  share('friend-share','friend',null,9301);share('lapsed-share','lapsed',1,9302);share('both-share','recipient',null,9303);
  if(hosted)f.sql.query('INSERT INTO device_sessions(id,owner,secret_hash,platform,created) VALUES(?,?,?,?,?)').run('friend-phone','friend','synthetic-hash-2','android',Date.now());
  else f.sql.query('INSERT INTO device_sessions VALUES(?,?,NULL)').run('friend-phone','friend');
  f.sql.query('INSERT INTO device_push_registrations(device_session_id,owner,provider,token_hash,token_cipher,created) VALUES(?,?,?,?,?,?)').run('friend-phone','friend','fcm','synthetic-token-hash-2',await encryptDevicePushToken(env,'synthetic-token-2','friend-phone'),Date.now());
  f.sql.exec('DELETE FROM notifications;DELETE FROM device_push_jobs');
  const start=Date.now(),batch=crypto.randomUUID();f.add('p1',batch,start);f.add('p2',batch,start+1000);f.add('v1',batch,start+2000,'owner','album','video/mp4');
  const friend=(await f.list('friend')).notifications;expect(friend).toHaveLength(1);
  expect(friend[0]).toMatchObject({kind:'contribution',target:'album',count:3,media:'items',revision:3,read:false,message:'Alex added 3 items'});
  expect(inboxPushText(friend[0])).toBe('3 new items in a shared album.');
  // The outside account's phone gets one alert for the batch.
  expect(f.sql.query("SELECT COUNT(*) n FROM device_push_jobs j JOIN notifications n ON n.id=j.notification_id WHERE n.recipient='friend'").get()).toEqual({n:1});
  expect((await f.list('lapsed')).notifications).toEqual([]);
  expect(f.sql.query("SELECT COUNT(*) n,MAX(item_count) items FROM notifications WHERE recipient='recipient'").get()).toEqual({n:1,items:3});
  // An outside contributor is not told about their own additions; the album's own people are.
  f.add('from-friend',crypto.randomUUID(),start+3000,'friend');
  expect((await f.list('friend')).notifications).toHaveLength(1);
  expect((await f.list('owner')).notifications.map(row=>row.message)).toEqual(['Pat added 1 photo']);
  // A disabled account and an ended share stop receiving entries.
  f.sql.exec("UPDATE users SET disabled=1 WHERE id='lapsed'");f.sql.exec("UPDATE recipient_shares SET expires_at=1 WHERE id='friend-share'");
  f.add('after',crypto.randomUUID(),start+4000);
  expect(f.sql.query("SELECT COUNT(*) n FROM notifications WHERE recipient IN ('friend','lapsed')").get()).toEqual({n:1});
 }finally{f.sql.close();}
});

for(const hosted of RUNTIMES)test((hosted?'D1':'SQLite')+': adding items moves the album updated time forward, never back',async()=>{
 const f=await fixture(hosted);try{
  f.sql.exec('UPDATE albums SET created=1000,updated=2000');
  const start=Date.now(),batch=crypto.randomUUID();f.add('first',batch,start);f.add('second',batch,start+5000);
  expect(f.sql.query('SELECT updated FROM albums').get()).toEqual({updated:start+5000});
  f.add('backdated',crypto.randomUUID(),start+1000);
  f.sql.query('INSERT OR IGNORE INTO album_items(album_id,entry_id,contributor,created,position,notification_batch) VALUES(?,?,?,?,?,?)').run('album','first','owner',start+90000,1,batch);
  expect(f.sql.query('SELECT updated FROM albums').get()).toEqual({updated:start+5000});
 }finally{f.sql.close();}
});

// The public self-hosted source omits cloudflare/; the parity check runs where the hosted runtime exists.
test.skipIf(!HOSTED_RUNTIME)('the D1 album activity migration matches the self-hosted SQL',()=>{
 const d1=readFileSync('cloudflare/migrations/0081_album_activity.sql','utf8');
 for(const part of [albumActivityTrigger,albumActivityBackfill,albumRecipientTrigger])expect(d1).toContain(part);
 expect(d1.trim().endsWith('UPDATE schema_meta SET version=81;')).toBe(true);
});

for(const hosted of RUNTIMES)test((hosted?'D1':'SQLite')+': through an outside share, View recipients see who added photos only when it is the owner',async()=>{
 const f=await fixture(hosted);try{
  f.sql.exec('DELETE FROM notifications');
  const start=Date.now();f.add('by-owner',crypto.randomUUID(),start);f.add('by-member',crypto.randomUUID(),start+1,'other');
  f.sql.query("INSERT INTO notifications(recipient,actor,kind,target_kind,target_id,created,updated) VALUES('recipient','other','reaction','album','album',?,?)").run(start+2,start+2);
  // 'recipient' holds a household grant here; the resolver stands in for the outside-share fallback.
  const via=(contributors:boolean)=>notifications(f.db,new URL('https://example.test/api/notifications'),'GET',{id:'recipient'},async()=>({title:'Weekend trip',path:'/received/share',people:{owner:'owner',contributors}}));
  const view=(await via(false)).notifications,contribute=(await via(true)).notifications,messages=(rows:any[])=>rows.map(row=>row.message).sort();
  expect(messages(view)).toEqual(['Alex added 1 photo','Someone added 1 photo','Someone reacted to an album item']);
  expect(view.find((row:any)=>row.message==='Someone added 1 photo')?.actorName).toBeNull();
  // Contribute shows the people who added photos, but reactions stay as private as the received album keeps them.
  expect(messages(contribute)).toEqual(['Alex added 1 photo','Other added 1 photo','Someone reacted to an album item']);
  // Household access is unchanged: everyone is named.
  expect(messages((await f.list()).notifications)).toEqual(['Alex added 1 photo','Other added 1 photo','Other reacted to an album item']);
 }finally{f.sql.close();}
});
