import {test,expect} from 'bun:test';
import {Database} from 'bun:sqlite';
import {readFileSync} from 'node:fs';
import {HOSTED_RUNTIME} from './runtimes';
import {albumFilmSchema} from '../server/album-film-schema';
import {sharedFilmSchema} from '../server/shared-film-schema';
import {filmMembersSchema} from '../server/film-members-schema';
import {albumFilms,FilmDeferred,filmPath,filmResponse} from '../server/album-films';

function fixture(db:Database){
 db.exec(`CREATE TABLE users(id TEXT PRIMARY KEY,role TEXT,disabled INTEGER,must_change_password INTEGER DEFAULT 0,household_id TEXT DEFAULT 'home',display_name TEXT,username TEXT);
    CREATE TABLE albums(id TEXT PRIMARY KEY,owner TEXT,archived INTEGER,hidden INTEGER DEFAULT 0,title TEXT DEFAULT 'Album',household_id TEXT DEFAULT 'home',cover_entry_id TEXT);
    CREATE TABLE entries(id TEXT PRIMARY KEY,owner TEXT,name TEXT,mime TEXT,kind TEXT,size INTEGER,modified INTEGER,object_key TEXT,version_id TEXT,connector_id TEXT,deleted_at INTEGER,household_id TEXT DEFAULT 'home',focal_x REAL,focal_y REAL,media_width INTEGER,media_height INTEGER);
    CREATE TABLE album_items(album_id TEXT,entry_id TEXT,position INTEGER,contributor TEXT,created INTEGER DEFAULT 0);CREATE TABLE entry_favourites(user_id TEXT,entry_id TEXT);
    CREATE TABLE connector_access(connector_id TEXT,user_id TEXT);
    CREATE TABLE album_grants(album_id TEXT,user_id TEXT,permission TEXT,allow_download INTEGER NOT NULL DEFAULT 1); CREATE TABLE connectors(id TEXT,household_id TEXT);
    CREATE TABLE recipient_shares(id TEXT,album_id TEXT,owner TEXT,recipient TEXT,expires_at INTEGER,permission TEXT,allow_download INTEGER NOT NULL DEFAULT 1);
    INSERT INTO users(id,role,disabled) VALUES('owner','MEMBER',0),('other','MEMBER',0);`);
}

const sqlite=(db:Database)=>({all:async(sql:string,args:any[]=[])=>db.query(sql).all(...args),get:async(sql:string,args:any[]=[])=>db.query(sql).get(...args),run:async(sql:string,args:any[]=[])=>db.query(sql).run(...args)});
// Highlights play as photo stories: their job only counts photos, and must never reach a renderer.
const neverRender=async():Promise<number>=>{throw Error('Highlights never render');};
const keep=async()=>{};
const ids=(story:any)=>story.photos.map((photo:any)=>photo.id);

test('existing albums backfill highlights as photo stories and release the videos they used to render',async()=>{
 const db=new Database(':memory:');
 try{
   fixture(db);
   const id=crypto.randomUUID(),path=filmPath.exec('/api/albums/'+id+'/videos')!,actor={id:'owner'};
   db.query('INSERT INTO albums(id,owner,archived) VALUES(?,?,0)').run(id,actor.id);
   const keys=Array.from({length:20},()=>crypto.randomUUID());
   for(const [i,key] of keys.entries()){
     // Stories show server previews, so a HEIC photo counts although no video could read it.
     db.query("INSERT INTO entries(id,owner,name,mime,kind,size,modified,object_key,focal_x,focal_y,media_width,media_height) VALUES(?,'owner',?,?,'file',100,1,?,.5,.25,3000,4000)").run(key,String(i),i===19?'image/heic':'image/jpeg',key);
     db.query('INSERT INTO album_items(album_id,entry_id,position) VALUES(?,?,?)').run(id,key,i);
     db.query('INSERT INTO entry_favourites VALUES(?,?)').run(actor.id,key);
   }
   // The D1 forward migrations install the same triggers, backfill and columns.
   if(HOSTED_RUNTIME)expect(readFileSync('cloudflare/migrations/0066_album_films.sql','utf8').split('UPDATE schema_meta')[0].trim()).toBe(albumFilmSchema.trim());
   db.exec(albumFilmSchema);db.exec(sharedFilmSchema(false));db.exec(filmMembersSchema);
   if(HOSTED_RUNTIME)expect(readFileSync('cloudflare/migrations/0067_shared_film_chapters.sql','utf8').split('UPDATE schema_meta')[0].trim()).toBe(sharedFilmSchema(true).trim());
   if(HOSTED_RUNTIME)expect(readFileSync('cloudflare/migrations/0068_album_film_members.sql','utf8').split('UPDATE schema_meta')[0].trim()).toBe(filmMembersSchema.trim());
   const api=albumFilms(sqlite(db),false),due=()=>db.query('UPDATE album_films SET due=0 WHERE id=?').run(id);
   await expect(api.route({id:'other'},path,'GET',{})).rejects.toMatchObject({status:404});
   await expect(api.highlight({id:'other'},id)).rejects.toMatchObject({status:404});
   due();await api.run(id,neverRender,keep);
   expect(db.query('SELECT status,asset,manifest FROM album_films WHERE id=?').get(id)).toEqual({status:'ready',asset:null,manifest:JSON.stringify({count:20,story:true})});
   expect(db.query('SELECT COUNT(*) n FROM album_film_assets').get().n).toBe(0);
   // The story is read live in album order, with each photo's focal point and shape.
   const story=await api.highlight(actor,id);
   expect(story).toMatchObject({albumId:id,seconds:4,more:false});expect(story.sharedBy).toBeUndefined();
   expect(ids(story)).toEqual(keys);expect(story.photos[0]).toEqual({id:keys[0],focalX:.5,focalY:.25,width:3000,height:4000});
   db.query("DELETE FROM entry_favourites WHERE user_id='owner' AND entry_id=?").run(keys[0]);
   expect(db.query('SELECT status FROM album_films WHERE id=?').get(id).status).toBe('pending');
   expect(ids(await api.highlight(actor,id))).toEqual(keys.slice(1));
   due();await api.run(id,neverRender,keep);
   const list=await api.route(actor,path,'GET',{});
   expect(list.films[0]).toMatchObject({automatic:true,status:'ready',photoCount:19,members:true});
   expect(list.starred.map((photo:any)=>photo.id)).toEqual(keys.slice(1));
   expect(list.photos.some((photo:any)=>photo.id===keys[19])).toBe(false);
   // A story has no video file.
   await expect(api.route(actor,filmPath.exec('/api/albums/'+id+'/videos/'+id+'/play')!,'GET',{})).rejects.toMatchObject({status:404});
   // A highlight rendered before stories is released: cleanup queues it, the story drops its files,
   // and the next cleanup removes them.
   const oldAsset=crypto.randomUUID(),oldPart=crypto.randomUUID(),removed:string[]=[],remove=async(_owner:string,key:string)=>{removed.push(key);};
   db.query("INSERT INTO album_film_assets(id,owner,size,created) VALUES(?,'owner',100,1),(?,'owner',100,1)").run(oldAsset,oldPart);
   db.query("UPDATE album_films SET asset=?,manifest='{}' WHERE id=?").run(oldAsset,id);
   db.query("INSERT INTO album_film_parts(film_id,position,manifest,asset) VALUES(?,0,'[]',?)").run(id,oldPart);
   await api.clean(remove);expect(removed).toEqual([]);
   expect(db.query('SELECT status FROM album_films WHERE id=?').get(id).status).toBe('pending');
   await api.run(id,neverRender,remove);
   expect(db.query('SELECT status,asset FROM album_films WHERE id=?').get(id)).toEqual({status:'ready',asset:null});
   expect(db.query('SELECT COUNT(*) n FROM album_film_parts').get().n).toBe(0);
   await api.clean(remove);expect(removed.sort()).toEqual([oldAsset,oldPart].sort());
   expect(db.query('SELECT COUNT(*) n FROM album_film_assets').get().n).toBe(0);
   // Invalid orphan metadata must never reach a filesystem or object removal callback.
   const cleanable=crypto.randomUUID(),cleaned:string[]=[];
   db.query("INSERT INTO album_film_assets(id,owner,size,created) VALUES(?,'owner',1,0),('invalid-id','owner',1,0)").run(cleanable);
   await api.clean(async(_owner,key)=>{cleaned.push(key);});expect(cleaned).toEqual([cleanable]);
   expect(db.query("SELECT 1 FROM album_film_assets WHERE id='invalid-id'").get()).toBeNull();
   // With nothing starred the highlight is empty.
   db.query("DELETE FROM entry_favourites WHERE user_id='owner'").run();due();await api.run(id,neverRender,keep);
   expect(db.query('SELECT status FROM album_films WHERE id=?').get(id).status).toBe('empty');
   expect((await api.highlight(actor,id)).photos).toEqual([]);
 }finally{db.close();}
});

test('custom videos render in chapters, keep their recipe, and a superseded render cannot publish',async()=>{
 const db=new Database(':memory:');
 try{
   fixture(db);db.exec(albumFilmSchema);db.exec(sharedFilmSchema(false));db.exec(filmMembersSchema);
   const id=crypto.randomUUID(),path=filmPath.exec('/api/albums/'+id+'/videos')!,actor={id:'owner'};
   db.query('INSERT INTO albums(id,owner,archived) VALUES(?,?,0)').run(id,actor.id);
   const keys=Array.from({length:20},()=>crypto.randomUUID());
   for(const [i,key] of keys.entries()){
     db.query("INSERT INTO entries(id,owner,name,mime,kind,size,modified,object_key) VALUES(?,'owner',?,'image/jpeg','file',100,1,?)").run(key,String(i),key);
     db.query('INSERT INTO album_items(album_id,entry_id,position) VALUES(?,?,?)').run(id,key,i);
     db.query('INSERT INTO entry_favourites VALUES(?,?)').run(actor.id,key);
   }
   const api=albumFilms(sqlite(db),false),removed:string[]=[],remove=async(_owner:string,key:string)=>{removed.push(key);};
   const {film}=await api.route(actor,path,'POST',{requestId:crypto.randomUUID(),title:'All of it',selection:'favourites'});
   const due=()=>db.query('UPDATE album_films SET due=0 WHERE id=?').run(film.id);
   // A render overtaken by a newer job (a new revision) must not publish its file.
   let unblock!:()=>void,started!:()=>void;
   const wait=new Promise<void>(r=>unblock=r),start=new Promise<void>(r=>started=r);
   due();const old=api.run(film.id,async rows=>{expect(rows).toHaveLength(15);started();await wait;return 100;},remove);
   await start;
   db.query("UPDATE album_films SET revision=revision+1,status='pending',lease=NULL,due=0 WHERE id=?").run(film.id);
   await api.run(film.id,async rows=>{expect(rows[0].id).toBe(keys[0]);return 123;},remove);
   await api.run(film.id,async rows=>{expect(rows.map(row=>row.id)).toEqual(keys.slice(15));return 111;},remove);
   await api.run(film.id,async()=>{throw Error('Unexpected extra render');},remove);
   const current=db.query('SELECT asset,manifest,revision FROM album_films WHERE id=?').get(film.id);
   unblock();await old;expect(removed).toHaveLength(1);
   expect(db.query('SELECT asset,manifest,revision FROM album_films WHERE id=?').get(film.id)).toEqual(current);
   expect((await api.route(actor,path,'GET',{})).films.find((f:any)=>f.id===film.id)).toMatchObject({status:'ready',photoCount:20,chapters:2});
   const play=(part:number)=>api.route(actor,filmPath.exec('/api/albums/'+id+'/videos/'+film.id+'/play')!,'GET',{},0,false,part);
   expect(new Set([(await play(0)).asset,(await play(1)).asset]).size).toBe(2);
   await expect(play(2)).rejects.toMatchObject({status:404});
   // Checkpoints from before layouts were recorded hold a bare photo list and are encoded again.
   const chapters=db.query('SELECT position,manifest FROM album_film_parts WHERE film_id=? ORDER BY position').all(film.id);
   for(const row of chapters)db.query('UPDATE album_film_parts SET manifest=? WHERE film_id=? AND position=?').run(JSON.stringify(JSON.parse(row.manifest).photos),film.id,row.position);
   db.query("UPDATE album_films SET status='pending',due=0 WHERE id=?").run(film.id);
   let encoded=0;await api.run(film.id,async rows=>{encoded=rows.length;return 100;},remove);expect(encoded).toBe(15);
   // Custom cuts requested before the style options existed keep their original recipe on retry.
   const legacy={requestId:crypto.randomUUID(),selection:[keys[1]],title:'Earlier edit',seconds:2};
   const {film:earlier}=await api.route(actor,path,'POST',legacy);
   const stored=JSON.parse(db.query('SELECT selection FROM album_films WHERE id=?').get(earlier.id).selection);
   stored.recipe=JSON.stringify({selection:legacy.selection,seconds:2,title:legacy.title});
   db.query('UPDATE album_films SET selection=? WHERE id=?').run(JSON.stringify(stored),earlier.id);
   expect((await api.route(actor,path,'POST',legacy)).film.id).toBe(earlier.id);
   await expect(api.route(actor,path,'POST',{...legacy,transition:'dissolve'})).rejects.toMatchObject({status:409});
   let legacyStyle;
   await api.run(earlier.id,async(_rows,_seconds,_owner,_key,style)=>{legacyStyle=style;return 100;},remove);
   expect(legacyStyle).toEqual({soundtrack:'none',transition:'cut'});
 }finally{db.close();}
});

test('a long custom video from an older encoder keeps its chapters instead of encoding them forever',async()=>{
 const db=new Database(':memory:');
 try{
   fixture(db);db.exec(albumFilmSchema);db.exec(sharedFilmSchema(false));db.exec(filmMembersSchema);
   const id=crypto.randomUUID(),actor={id:'owner'},keys=Array.from({length:16},()=>crypto.randomUUID());
   db.query('INSERT INTO albums(id,owner,archived) VALUES(?,?,0)').run(id,actor.id);
   for(const [i,key] of keys.entries()){
     db.query("INSERT INTO entries(id,owner,name,mime,kind,size,modified,object_key) VALUES(?,'owner',?,'image/jpeg','file',100,1,?)").run(key,String(i),key);
     db.query('INSERT INTO album_items(album_id,entry_id,position) VALUES(?,?,?)').run(id,key,i);
     db.query('INSERT INTO entry_favourites VALUES(?,?)').run(actor.id,key);
   }
   const api=albumFilms(sqlite(db),false);
   const {film}=await api.route(actor,filmPath.exec('/api/albums/'+id+'/videos')!,'POST',{requestId:crypto.randomUUID(),title:'Long',selection:'favourites'});
   const renders:number[]=[],stale=async(rows:any[])=>{renders.push(rows.length);return {size:100,layout:1};};
   db.query('UPDATE album_films SET due=0 WHERE id=?').run(film.id);
   for(let job=0;job<5;job++)await api.run(film.id,stale,keep);
   expect(renders).toEqual([15,1]);
   expect(db.query('SELECT status FROM album_films WHERE id=?').get(film.id).status).toBe('ready');
   expect(db.query('SELECT manifest FROM album_film_parts WHERE film_id=? ORDER BY position').all(film.id).map((row:any)=>JSON.parse(row.manifest).rendered)).toEqual([1,1]);
   const play=(part:number)=>api.route(actor,filmPath.exec('/api/albums/'+id+'/videos/'+film.id+'/play')!,'GET',{},0,false,part);
   expect((await play(0)).asset).toBeTruthy();expect((await play(1)).asset).toBeTruthy();
 }finally{db.close();}
});

for(const hosted of [false,true])test((hosted?'Hosted':'Self-hosted')+' shared stars and contributor photos in a story, and revoked contributor references',async()=>{
 const db=new Database(':memory:');
 try{
   fixture(db);db.exec(albumFilmSchema);db.exec(sharedFilmSchema(hosted));db.exec(filmMembersSchema);
   const id=crypto.randomUUID(),owner={id:'owner',household_id:'home'},path=filmPath.exec('/api/albums/'+id+'/videos')!;
   db.query('INSERT INTO albums(id,owner,archived) VALUES(?,?,0)').run(id,owner.id);
   db.exec("UPDATE users SET household_id='away' WHERE id='other'; INSERT INTO users(id,role,disabled) VALUES('viewer','MEMBER',0),('outsider','MEMBER',0)");
   db.query("INSERT INTO recipient_shares(id,album_id,owner,recipient,expires_at,permission) VALUES('share-other',?,'owner','other',NULL,'CONTRIBUTE')").run(id);
   db.query("INSERT INTO album_grants(album_id,user_id,permission) VALUES(?,'viewer','VIEW')").run(id);
   const keys=Array.from({length:31},()=>crypto.randomUUID());
   const star=db.query('INSERT INTO entry_favourites VALUES(?,?)');
   for(const [i,key] of keys.entries()){
     const source=i===30?'other':'owner';
     db.query("INSERT INTO entries(id,owner,household_id,kind,name,mime,size,modified,object_key) VALUES(?,?,?,'file',?,'image/jpeg',12,1,?)").run(key,source,i===30?'away':'home',String(i),key);
     db.query('INSERT INTO album_items(album_id,entry_id,position,contributor,created) VALUES(?,?,?,?,?)').run(id,key,i,source,i);
     star.run('outsider',key);
   }
   // Stars from people outside the album do not start a highlight.
   db.query('UPDATE entries SET modified=modified+1 WHERE id=?').run(keys[0]);
   expect(db.query('SELECT id FROM album_films').all()).toEqual([]);
   for(const [i,key] of keys.entries())star.run(i%2?'viewer':'other',key);
   const revision=()=>db.query('SELECT revision FROM album_films WHERE id=?').get(id).revision;
   const before=revision();star.run(owner.id,keys[0]);expect(revision()).toBe(before);
   db.query('UPDATE entries SET modified=modified WHERE id=?').run(keys[0]);expect(revision()).toBe(before);
   db.query('UPDATE entries SET modified=modified+1 WHERE id=?').run(keys[0]);expect(revision()).toBe(before+1);
   const api=albumFilms(sqlite(db),hosted),due=()=>db.query('UPDATE album_films SET due=0 WHERE id=?').run(id);
   due();await api.run(id,neverRender,keep);
   // Everyone's stars count once, including the contributor's own photo while their access lasts.
   expect(ids(await api.highlight(owner,id))).toEqual(keys);
   const feed=async()=>api.playlist(owner,null);
   expect((await feed()).videos).toMatchObject([{id,albumId:id,automatic:true,photoCount:31,revision:expect.any(Number),cover:{id:keys[0],kind:'image',focalX:null,focalY:null}}]);
   // The Photos strip shows the album card's cover: a chosen cover wins over the first item added.
   db.query('UPDATE albums SET cover_entry_id=? WHERE id=?').run(keys[4],id);db.query('UPDATE entries SET focal_x=.25,focal_y=.75 WHERE id=?').run(keys[4]);
   expect((await feed()).videos[0].cover).toEqual({id:keys[4],kind:'image',focalX:.25,focalY:.75});
   // A household member sees the shared story; people outside the album and devices do not.
   expect((await api.playlist({id:'viewer',household_id:'home'},null)).videos).toMatchObject([{id,automatic:true,sharedBy:'openBacky member'}]);
   expect((await api.playlist({id:'viewer',household_id:'home'},null)).videos[0].shareId).toBeUndefined();
   expect((await api.playlist({id:'outsider',household_id:'home'},null)).videos).toEqual([]);
   await expect(api.playlist({...owner,kind:'device'},null)).rejects.toMatchObject({status:403});
   db.query('UPDATE albums SET hidden=1 WHERE id=?').run(id);expect((await feed()).videos).toEqual([]);
   db.query('UPDATE albums SET hidden=0 WHERE id=?').run(id);
   // A custom video borrowing the contributor's photo stops playing when their access ends, and the
   // story drops that photo.
   const play=(key:string)=>api.route(owner,filmPath.exec('/api/albums/'+id+'/videos/'+key+'/play')!,'GET',{});
   const custom=(await api.route(owner,path,'POST',{requestId:crypto.randomUUID(),title:'A trip',selection:[keys[30]]})).film.id;
   await api.run(custom,async()=>200,keep);expect((await play(custom)).asset).toBeTruthy();
   // Model time passing without another grant mutation: playback and the story recheck access.
   db.exec('DROP TRIGGER film_recipient_shares_update');db.exec("UPDATE recipient_shares SET expires_at=1");
   await expect(play(custom)).rejects.toMatchObject({status:404});
   // The contributor's own stars stop counting too: only the owner's and the viewer's remain.
   expect(ids(await api.highlight(owner,id))).toEqual(keys.filter((_,i)=>i===0||i%2===1));
   // A PDF can be the album card's cover, so the Photos strip shows the same one.
   const pdf=crypto.randomUUID();
   db.query("INSERT INTO entries(id,owner,household_id,kind,name,mime,size,modified,object_key) VALUES(?,'owner','home','file','Plan.pdf','application/pdf',12,1,?)").run(pdf,pdf);
   db.query("INSERT INTO album_items(album_id,entry_id,position,contributor,created) VALUES(?,?,99,'owner',99)").run(id,pdf);
   db.query('UPDATE albums SET cover_entry_id=? WHERE id=?').run(pdf,id);
   expect((await feed()).videos.find((video:any)=>video.id===id).cover).toEqual({id:pdf,kind:'pdf',focalX:null,focalY:null});
 }finally{db.close();}
});

// Builds an album with starred photos and its highlight story for the member tests below.
async function memberAlbum(db:Database,hosted:boolean,owner='owner',photos=2){
  const id=crypto.randomUUID(),keys=Array.from({length:photos},()=>crypto.randomUUID());
  db.query('INSERT INTO albums(id,owner,archived) VALUES(?,?,0)').run(id,owner);
  for(const [i,key] of keys.entries()){
    db.query("INSERT INTO entries(id,owner,name,mime,kind,size,modified,object_key) VALUES(?,?,?,'image/jpeg','file',100,1,?)").run(key,owner,'Photo '+i,key);
    db.query('INSERT INTO album_items(album_id,entry_id,position,created) VALUES(?,?,?,?)').run(id,key,i,i);
    db.query('INSERT INTO entry_favourites VALUES(?,?)').run(owner,key);
  }
  const api=albumFilms(sqlite(db),hosted);
  db.query('UPDATE album_films SET due=0 WHERE id=?').run(id);await api.run(id,neverRender,keep);
  expect(db.query('SELECT status FROM album_films WHERE id=?').get(id).status).toBe('ready');
  return {id,keys,api};
}
const filmDb=()=>{const db=new Database(':memory:');fixture(db);db.exec(albumFilmSchema);db.exec(sharedFilmSchema(false));db.exec(filmMembersSchema);return db;};

for(const hosted of [false,true])test((hosted?'Hosted':'Self-hosted')+' album members play the shared highlight story, and only the owner manages it',async()=>{
 const db=filmDb();
 try{
   db.exec("INSERT INTO users(id,role,disabled,household_id,display_name,username) VALUES('viewer','MEMBER',0,'home',NULL,'vee'),('guest','MEMBER',0,'away','Gus',NULL),('outsider','MEMBER',0,'home',NULL,NULL)");
   const {id,keys,api}=await memberAlbum(db,hosted),owner={id:'owner',household_id:'home'};
   const viewer={id:'viewer',household_id:'home'},guest={id:'guest',household_id:'away'},outsider={id:'outsider',household_id:'home'};
   db.query("INSERT INTO album_grants(album_id,user_id,permission,allow_download) VALUES(?,'viewer','VIEW',0)").run(id);
   db.query("INSERT INTO recipient_shares(id,album_id,owner,recipient,expires_at,permission,allow_download) VALUES('share-guest',?,'owner','guest',NULL,'VIEW',1)").run(id);
   const story=(actor:any)=>api.highlight(actor,id);
   const post=(actor:any,suffix:string,input:any)=>api.route(actor,filmPath.exec('/api/albums/'+id+'/videos/'+id+suffix)!,'POST',input);
   // The owner and members read the same photos; an account share reads them through /received.
   expect(ids(await story(owner))).toEqual(keys);
   expect(await story(viewer)).toMatchObject({sharedBy:'openBacky member',photos:keys.map(key=>({id:key}))});
   expect((await story(viewer)).shareId).toBeUndefined();
   expect(await story(guest)).toMatchObject({sharedBy:'openBacky member',shareId:'share-guest'});
   await expect(story(outsider)).rejects.toMatchObject({status:404});
   await expect(story({...viewer,kind:'device'})).rejects.toMatchObject({status:403});
   db.query("UPDATE users SET display_name='Ash' WHERE id='owner'").run();
   expect((await api.playlist(viewer,null)).videos).toMatchObject([{id,sharedBy:'Ash'}]);
   expect((await api.playlist(guest,null,id)).videos).toMatchObject([{id,shareId:'share-guest'}]);
   // Hosted household grants never cross households; self-hosted accounts share one instance.
   db.exec("INSERT INTO users(id,role,disabled,household_id) VALUES('stranger','MEMBER',0,'away')");
   db.query("INSERT INTO album_grants(album_id,user_id,permission) VALUES(?,'stranger','MANAGE')").run(id);
   const stranger={id:'stranger',household_id:'away'};
   if(hosted){await expect(story(stranger)).rejects.toMatchObject({status:404});expect((await api.playlist(stranger,null)).videos).toEqual([]);}
   else expect(ids(await story(stranger))).toEqual(keys);
   db.query("DELETE FROM album_grants WHERE user_id='stranger'").run();
   // Members never reach the owner's controls or custom videos.
   await expect(api.route(viewer,filmPath.exec('/api/albums/'+id+'/videos')!,'GET',{})).rejects.toMatchObject({status:404});
   await expect(post(viewer,'/members',{shared:false})).rejects.toMatchObject({status:404});
   await expect(post(guest,'/photos/'+keys[0],{excluded:true})).rejects.toMatchObject({status:404});
   const {film:custom}=await api.route(owner,filmPath.exec('/api/albums/'+id+'/videos')!,'POST',{requestId:crypto.randomUUID(),title:'Just mine',selection:'all'});
   await api.run(custom.id,async()=>100,keep);
   const play=(actor:any)=>api.route(actor,filmPath.exec('/api/albums/'+id+'/videos/'+custom.id+'/play')!,'GET',{});
   expect(await play(owner)).toMatchObject({owner:'owner',download:true});
   await expect(play(viewer)).rejects.toMatchObject({status:404});
   expect((await api.playlist(viewer,null)).videos.map((v:any)=>v.id)).toEqual([id]);
   expect((await api.playlist(owner,null)).videos.map((v:any)=>v.id)).toEqual([id]);
   // The owner can keep the highlight to themselves, and share it again.
   await expect(post(owner,'/members',{shared:'yes'})).rejects.toMatchObject({status:400});
   expect(await post(owner,'/members',{shared:false})).toEqual({ok:true,members:false});
   await expect(story(viewer)).rejects.toMatchObject({status:404});
   expect((await api.playlist(guest,null)).videos).toEqual([]);
   expect(ids(await story(owner))).toEqual(keys);
   expect((await api.route(owner,filmPath.exec('/api/albums/'+id+'/videos')!,'GET',{})).films.find((f:any)=>f.automatic)).toMatchObject({members:false});
   await post(owner,'/members',{shared:true});expect(ids(await story(viewer))).toEqual(keys);
   // Access ends with the share, and hidden collections have no story at all.
   db.query("UPDATE recipient_shares SET expires_at=1 WHERE id='share-guest'").run();
   await expect(story(guest)).rejects.toMatchObject({status:404});
   expect((await api.playlist(guest,null)).videos).toEqual([]);
   db.query('UPDATE albums SET hidden=1 WHERE id=?').run(id);
   await expect(story(viewer)).rejects.toMatchObject({status:404});
   await expect(story(owner)).rejects.toMatchObject({status:404});
 }finally{db.close();}
});

test('the owner leaves a starred photo out of the story without changing stars',async()=>{
 const db=filmDb();
 try{
   db.exec("INSERT INTO users(id,role,disabled) VALUES('viewer','MEMBER',0)");
   const {id,keys,api}=await memberAlbum(db,false,'owner',3),owner={id:'owner'};
   db.query("INSERT INTO album_grants(album_id,user_id,permission) VALUES(?,'viewer','CONTRIBUTE')").run(id);
   const photo=(actor:any,key:string,input:any)=>api.route(actor,filmPath.exec('/api/albums/'+id+'/videos/'+id+'/photos/'+key)!,'POST',input);
   await expect(photo(owner,keys[1],{})).rejects.toMatchObject({status:400});
   await expect(photo(owner,crypto.randomUUID(),{excluded:true})).rejects.toMatchObject({status:404});
   await expect(photo({id:'viewer'},keys[1],{excluded:true})).rejects.toMatchObject({status:404});
   expect(await photo(owner,keys[1],{excluded:true})).toEqual({ok:true,excluded:true});
   expect(db.query('SELECT COUNT(*) n FROM entry_favourites WHERE entry_id=?').get(keys[1]).n).toBe(1);
   expect(ids(await api.highlight(owner,id))).toEqual([keys[0],keys[2]]);
   expect(ids(await api.highlight({id:'viewer'},id))).toEqual([keys[0],keys[2]]);
   db.query('UPDATE album_films SET due=0 WHERE id=?').run(id);await api.run(id,neverRender,keep);
   const list=await api.route(owner,filmPath.exec('/api/albums/'+id+'/videos')!,'GET',{});
   expect(list.starred.find((p:any)=>p.id===keys[1])).toEqual({id:keys[1],name:'Photo 1',excluded:true});
   expect(list.films[0]).toMatchObject({status:'ready',photoCount:2});
   await photo(owner,keys[1],{excluded:false});
   expect(ids(await api.highlight(owner,id))).toEqual(keys);
 }finally{db.close();}
});

test('a full video cache drops the least recently played custom video and makes it again when played',async()=>{
 const db=filmDb();
 try{
   const {id,api}=await memberAlbum(db,false,'owner',3),owner={id:'owner'},path=filmPath.exec('/api/albums/'+id+'/videos')!;
   const cut=async(title:string)=>{const {film}=await api.route(owner,path,'POST',{requestId:crypto.randomUUID(),title,selection:'all'});await api.run(film.id,async()=>100,keep);return film.id as string;};
   const a=await cut('Old'),b=await cut('Recent');
   const asset=(key:string)=>db.query('SELECT asset FROM album_films WHERE id=?').get(key).asset;
   const [oldAsset,recentAsset]=[asset(a),asset(b)];
   // Fill the 256 MiB cache: the next 12 MiB reservation no longer fits.
   db.query('UPDATE album_film_assets SET size=? WHERE id=?').run(130*1024*1024,oldAsset);
   db.query('UPDATE album_film_assets SET size=? WHERE id=?').run(120*1024*1024,recentAsset);
   db.query('UPDATE album_films SET played=? WHERE id=?').run(Date.now()-86400000,a);
   db.query('UPDATE album_films SET played=? WHERE id=?').run(Date.now()-60000,b);
   const {film:c}=await api.route(owner,path,'POST',{requestId:crypto.randomUUID(),title:'New',selection:'all'});
   const removed:string[]=[];
   await api.run(c.id,async()=>100,async(_owner,key)=>{removed.push(key);});
   expect(removed).toEqual([oldAsset]);
   expect(db.query('SELECT status,asset FROM album_films WHERE id=?').get(a)).toEqual({status:'evicted',asset:null});
   expect(db.query('SELECT status FROM album_films WHERE id=?').get(b).status).toBe('ready');
   expect(db.query('SELECT status FROM album_films WHERE id=?').get(c.id).status).toBe('ready');
   expect(db.query('SELECT COUNT(*) n FROM album_film_assets WHERE id=?').get(oldAsset).n).toBe(0);
   // A video just made counts as just played, so it is not the next one dropped.
   expect(db.query('SELECT played FROM album_films WHERE id=?').get(c.id).played).toBeGreaterThan(Date.now()-60000);
   expect((await api.route(owner,path,'GET',{})).films.find((f:any)=>f.id===a)).toMatchObject({status:'evicted'});
   // Trying to play it makes it again.
   await expect(api.route(owner,filmPath.exec('/api/albums/'+id+'/videos/'+a+'/play')!,'GET',{})).rejects.toMatchObject({status:409});
   expect(db.query('SELECT status FROM album_films WHERE id=?').get(a).status).toBe('pending');
   // A recently played video is never dropped: with nothing older, the render waits for space.
   db.query('UPDATE album_films SET played=? WHERE id IN (?,?)').run(Date.now(),b,c.id);
   db.query('UPDATE album_film_assets SET size=? WHERE id=?').run(240*1024*1024,recentAsset);
   db.query('UPDATE album_films SET due=0 WHERE id=?').run(a);
   await api.run(a,async()=>{throw Error('Unexpected render');},async()=>{throw Error('Unexpected removal');});
   expect(db.query('SELECT status FROM album_films WHERE id=?').get(b).status).toBe('ready');
   expect(db.query('SELECT status,attempts FROM album_films WHERE id=?').get(a)).toMatchObject({status:'pending',attempts:1});
   // Nothing is dropped when dropping everything that may go would still not make room.
   db.query('UPDATE album_films SET played=? WHERE id=?').run(Date.now()-86400000,c.id);
   db.query('UPDATE album_film_assets SET size=? WHERE id=?').run(1024*1024,asset(c.id));
   db.query('UPDATE album_film_assets SET size=? WHERE id=?').run(250*1024*1024,recentAsset);
   db.query('UPDATE album_films SET due=0 WHERE id=?').run(a);
   await api.run(a,async()=>{throw Error('Unexpected render');},async()=>{throw Error('Unexpected removal');});
   expect(db.query('SELECT status FROM album_films WHERE id=?').get(c.id).status).toBe('ready');
 }finally{db.close();}
});

test('MP4 streaming supports suffix ranges and rejects malformed or unsatisfiable requests',async()=>{
 const bytes=new Uint8Array([0,1,2,3,4]);
 const read=async(start:number,length:number)=>new Response(bytes.slice(start,start+length)).body!;
 const last=await filmResponse('bytes=-2',false,true,5,read,'Summer / ☀');
 expect(last.headers.get('Content-Disposition')).toContain('Summer%20%20%20%E2%98%80.mp4');
 expect(last.status).toBe(206);expect(last.headers.get('Content-Range')).toBe('bytes 3-4/5');
 expect(new Uint8Array(await last.arrayBuffer())).toEqual(new Uint8Array([3,4]));
 for(const range of ['bytes=8-','bytes=4-2','bytes=-0','bytes=-','bytes=1-2,4-'])expect((await filmResponse(range,false,false,5,read)).status).toBe(416);
});

test('the FFmpeg export preserves scene order, portrait framing and the requested duration',async()=>{
 const {default:sharp}=await import('sharp'),{renderAlbumFilm}=await import('../media-container/album-film');
 const red=await sharp({create:{width:24,height:48,channels:3,background:'#ff0000'}}).png().toBuffer();
 const blue=await sharp({create:{width:48,height:24,channels:3,background:'#0000ff'}}).png().toBuffer();
 const inputs=[blue,red],frames=inputs.map(bytes=>({size:bytes.length}));
 const bytes=await renderAlbumFilm(frames,1,async i=>new Response(inputs[i]));
 const proc=Bun.spawn(['ffmpeg','-v','error','-i','pipe:0','-vf','fps=1,scale=80:45','-pix_fmt','rgb24','-f','rawvideo','pipe:1'],{stdin:new Blob([bytes]),stdout:'pipe',stderr:'ignore'});
 const rgb=new Uint8Array(await new Response(proc.stdout).arrayBuffer());expect(await proc.exited).toBe(0);
 const frameBytes=80*45*3,center=(22*80+40)*3;expect(rgb.length).toBe(frameBytes*2);
 expect(rgb[center+2]).toBeGreaterThan(220);expect(rgb[center]).toBeLessThan(30);
 expect(rgb[frameBytes+center]).toBeGreaterThan(220);expect(rgb[frameBytes+center+2]).toBeLessThan(30);
 // A tie stays landscape. The portrait's sides show a dimmed copy of itself, not flat bars.
 const side=frameBytes+(22*80+2)*3;
 expect(rgb[side]).toBeWithin(70,200);expect(rgb[side+2]).toBeLessThan(60);
});

test('mostly portrait photos make an upright vertical film',async()=>{
 const {default:sharp}=await import('sharp'),{renderAlbumFilm,filmCanvas}=await import('../media-container/album-film');
 expect(filmCanvas([{width:3,height:4},{width:4,height:3}])).toEqual({width:1280,height:720});
 expect(filmCanvas([{width:3,height:4},{width:100,height:100},{width:101,height:100}])).toEqual({width:720,height:1280});
 // An upright 300x400 scene: red above, blue below. Store it as a phone would for each EXIF orientation.
 const scene=await sharp({create:{width:300,height:400,channels:3,background:'#0000ff'}})
   .composite([{input:await sharp({create:{width:300,height:200,channels:3,background:'#ff0000'}}).png().toBuffer(),top:0,left:0}]).png().toBuffer();
 const stored={1:scene,3:await sharp(scene).rotate(180).toBuffer(),6:await sharp(scene).rotate(-90).toBuffer(),8:await sharp(scene).rotate(90).toBuffer()};
 const inputs=await Promise.all(([1,3,6,8] as const).map(o=>sharp(stored[o]).withMetadata({orientation:o}).jpeg().toBuffer()));
 inputs.push(await sharp({create:{width:400,height:300,channels:3,background:'#00ff00'}}).jpeg().toBuffer());
 const bytes=await renderAlbumFilm(inputs.map(b=>({size:b.length})),1,async i=>new Response(inputs[i]),{soundtrack:'none',transition:'cut'});
 const probe=Bun.spawn(['ffprobe','-v','error','-select_streams','v:0','-show_entries','stream=width,height','-of','csv=p=0','pipe:0'],{stdin:new Blob([bytes]),stdout:'pipe'});
 expect((await new Response(probe.stdout).text()).trim()).toBe('720,1280');expect(await probe.exited).toBe(0);
 const decode=Bun.spawn(['ffmpeg','-v','error','-i','pipe:0','-vf','fps=1,scale=36:64','-pix_fmt','rgb24','-f','rawvideo','pipe:1'],{stdin:new Blob([bytes]),stdout:'pipe',stderr:'ignore'});
 const rgb=new Uint8Array(await new Response(decode.stdout).arrayBuffer());expect(await decode.exited).toBe(0);
 const frame=36*64*3,at=(n:number,x:number,y:number)=>Array.from(rgb.slice(n*frame+(y*36+x)*3,n*frame+(y*36+x)*3+3));
 expect(rgb.length).toBe(frame*5);
 for(let n=0;n<4;n++){
   const [top,bottom]=[at(n,18,22),at(n,18,42)];
   expect(top[0]).toBeGreaterThan(200);expect(top[2]).toBeLessThan(50);
   expect(bottom[2]).toBeGreaterThan(200);expect(bottom[0]).toBeLessThan(50);
 }
 // The landscape photo fills the width, with its blurred copy above and below.
 expect(at(4,18,32)[1]).toBeGreaterThan(200);expect(at(4,18,3)[1]).toBeWithin(70,200);
});


test('every transition preserves the pace and blends the expected boundary frames',async()=>{
 const {default:sharp}=await import('sharp'),{renderAlbumFilm}=await import('../media-container/album-film');
 const photos=await Promise.all(['red','blue'].map(background=>sharp({create:{width:32,height:18,channels:3,background}}).png().toBuffer()));
 const frames=photos.map(p=>({size:p.length})),read=async(i:number)=>new Response(photos[i]);
 for(const transition of ['dissolve','dip','cut'] as const){
   const bytes=await renderAlbumFilm(frames,1,read,{transition,soundtrack:transition==='cut'?'none':'happy'});
   const probe=Bun.spawn(['ffprobe','-v','error','-show_entries','stream=codec_name,duration,sample_rate','-of','json','pipe:0'],{stdin:new Blob([bytes]),stdout:'pipe'});
   const {streams}=await new Response(probe.stdout).json();expect(await probe.exited).toBe(0);
   expect(streams.map(s=>s.codec_name)).toEqual(transition==='cut'?['h264']:['h264','aac']);
   expect(streams.every(s=>Number(s.duration)===2)).toBe(true);
   if(transition!=='cut')expect(streams[1].sample_rate).toBe('48000');
   const decode=Bun.spawn(['ffmpeg','-v','error','-i','pipe:0','-map','0:v:0','-vf','scale=2:2','-pix_fmt','rgb24','-f','rawvideo','pipe:1'],{stdin:new Blob([bytes]),stdout:'pipe'});
   const pixels=new Uint8Array(await new Response(decode.stdout).arrayBuffer());expect(await decode.exited).toBe(0);
   const sample=(frame:number,channel:number)=>pixels[frame*12+channel];
   expect(pixels.length).toBe(48*12);
   expect(sample(20,0)).toBeGreaterThan(220);expect(sample(28,2)).toBeGreaterThan(220);
   if(transition==='dissolve'){
     expect(sample(24,0)).toBeWithin(95,150);expect(sample(24,2)).toBeWithin(95,150);
     expect(sample(23,0)).toBeGreaterThan(sample(24,0));expect(sample(25,2)).toBeGreaterThan(sample(24,2));
   }else if(transition==='dip'){
     expect(Math.max(sample(24,0),sample(24,2))).toBeLessThan(12);
     expect(sample(23,0)).toBeWithin(45,115);expect(sample(25,2)).toBeWithin(45,115);
   }else{expect(sample(23,0)).toBeGreaterThan(220);expect(sample(24,2)).toBeGreaterThan(220);}
 }
});

test('the default soundtrack carries through the loop and fades out on the last frame',async()=>{
 const {default:sharp}=await import('sharp'),{renderAlbumFilm}=await import('../media-container/album-film');
 const image=await sharp({create:{width:32,height:18,channels:3,background:'green'}}).png().toBuffer();
 const bytes=await renderAlbumFilm(Array.from({length:7},()=>({size:image.length})),3,async()=>new Response(image));
 const decode=Bun.spawn(['ffmpeg','-v','error','-i','pipe:0','-map','0:a:0','-ac','1','-ar','8000','-f','s16le','pipe:1'],{stdin:new Blob([bytes]),stdout:'pipe'});
 const pcm=new Int16Array(await new Response(decode.stdout).arrayBuffer());expect(await decode.exited).toBe(0);
 const rms=(start:number,end:number)=>{const samples=pcm.slice(Math.round(start*8000),Math.round(end*8000));return Math.sqrt(samples.reduce((sum,v)=>sum+v*v,0)/samples.length);};
 expect(pcm.length).toBeWithin(21*8000,21*8000+400);
 for(const time of [0.1,19.48,19.59,19.70,20])expect(rms(time,time+0.1)).toBeGreaterThan(200);
 expect(rms(20.95,21)).toBeLessThan(rms(20,20.2)/5);
},15000);
