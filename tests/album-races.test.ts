import { test } from 'bun:test';
import assert from 'node:assert/strict';
import { Database } from 'bun:sqlite';
import { createAlbums } from '../server/albums.ts';

// Exercise the real handler while a request body is pending. The owner can revoke
// permissions or the session during this await, before any mutation is committed.
async function fixture(run){
  const db=new Database(':memory:');
  db.exec(`PRAGMA foreign_keys=ON;
    CREATE TABLE users(id TEXT PRIMARY KEY,role TEXT,disabled INTEGER,must_change_password INTEGER);
    INSERT INTO users VALUES('owner','ADMIN',0,0),('member','MEMBER',0,0),('recipient','MEMBER',0,0);
    CREATE TABLE albums(id TEXT PRIMARY KEY,owner TEXT,title TEXT,description TEXT,created INTEGER);
    INSERT INTO albums VALUES('album','owner','Memories','',1);
    CREATE TABLE album_grants(album_id TEXT,user_id TEXT,permission TEXT,allow_download INTEGER NOT NULL DEFAULT 1,PRIMARY KEY(album_id,user_id));
    INSERT INTO album_grants(album_id,user_id,permission) VALUES('album','member','MANAGE');
    CREATE TABLE entries(id TEXT PRIMARY KEY,owner TEXT,kind TEXT,connector_id TEXT,deleted_at INTEGER);
    INSERT INTO entries VALUES('file','member','file',NULL,NULL);
    CREATE TABLE connectors(id TEXT PRIMARY KEY);
    CREATE TABLE connector_access(user_id TEXT,connector_id TEXT);
    CREATE TABLE album_items(album_id TEXT,entry_id TEXT,contributor TEXT,created INTEGER,PRIMARY KEY(album_id,entry_id));
    CREATE TABLE shares(id TEXT PRIMARY KEY,album_id TEXT,owner TEXT);
    INSERT INTO shares VALUES('old-link','album','member');
    CREATE TABLE share_sessions(token TEXT,share_id TEXT REFERENCES shares(id) ON DELETE CASCADE);
    INSERT INTO share_sessions VALUES('old-cookie','old-link');`);
  const actor=db.prepare("SELECT * FROM users WHERE id='member'").get();
  let bodyHook=()=>{},sealHook=()=>{},validSession=true,actingId='member';
  const albumLinks=()=>({
    db:{get:async(sql,args)=>db.prepare(sql).get(...args),run:async(sql,args)=>db.prepare(sql).run(...args)},
    random:()=>crypto.randomUUID(),digest:()=>crypto.randomUUID(),now:Date.now,
    vault:{seal:async()=>{sealHook();return 'sealed';},open:async()=>''}
  });
  const albums=createAlbums(db,{albumLinks,body:async req=>{bodyHook();return req.input;},session:()=>validSession?db.prepare("SELECT * FROM users WHERE id=?").get(actingId):null,json:(_res,status,value)=>({status,value})});
  const call=(action,input,method='POST')=>albums.handle({method,input},{},new URL('http://localhost/api/albums'),actor,action?[null,'album',action]:null);
  try{await run({db,call,hook:fn=>bodyHook=fn,onSeal:fn=>sealHook=fn,logout:()=>validSession=false,albums,actor,asOwner:()=>{actingId='owner';Object.assign(actor,db.prepare("SELECT * FROM users WHERE id='owner'").get());}});}finally{db.close();}
}

test('an in-flight contribution cannot commit after grant revocation',()=>fixture(async({db,call,hook})=>{
  hook(()=>db.exec("DELETE FROM album_grants WHERE user_id='member'"));
  await assert.rejects(call('items',{entryId:'file'}),{status:403});
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM album_items').get().n,0);
}));
test('an in-flight grant edit cannot commit after manager downgrade',()=>fixture(async({db,call,hook})=>{
  hook(()=>db.exec("UPDATE album_grants SET permission='VIEW' WHERE user_id='member'"));
  await assert.rejects(call('grants',{userId:'recipient',permission:'MANAGE'},'PUT'),{status:403});
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM album_grants WHERE user_id='recipient'").get().n,0);
}));
test('album creation and contribution recheck logout, disable and password reset',async()=>{
  for(const kind of ['logout','disable','reset'])for(const action of [null,'items'])await fixture(async({db,call,hook,logout})=>{
    hook(()=>{if(kind==='logout')logout();else db.exec(`UPDATE users SET ${kind==='disable'?'disabled':'must_change_password'}=1 WHERE id='member'`);});
    await assert.rejects(call(action,action?{entryId:'file'}:{title:'Should not exist'}),{status:kind==='logout'?401:403});
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM albums').get().n,1);
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM album_items').get().n,0);
  });
});
test('album deletion during a pending body fails without inserting content',()=>fixture(async({db,call,hook})=>{
  hook(()=>db.exec("DELETE FROM albums WHERE id='album'"));
  await assert.rejects(call('items',{entryId:'file'}),{status:404});
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM album_items').get().n,0);
}));
test('downgrading a manager removes issued links and their password sessions permanently',()=>fixture(async({db,call,asOwner})=>{
  asOwner();assert.equal((await call('grants',{userId:'member',permission:'VIEW'},'PUT')).status,200);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM shares').get().n,0);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM share_sessions').get().n,0);
  db.exec("UPDATE album_grants SET permission='MANAGE' WHERE user_id='member'");
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM shares').get().n,0);
}));

test('administrator link creation rechecks album access and account role after its body',async()=>{
 for(const change of ['revoke','demote','disable'])await fixture(async({db,call,hook,actor})=>{
  db.exec("UPDATE users SET role='ADMIN' WHERE id='member';UPDATE album_grants SET permission='VIEW' WHERE user_id='member'");actor.role='ADMIN';
  hook(()=>db.exec(change==='revoke'?"DELETE FROM album_grants WHERE user_id='member'":change==='demote'?"UPDATE users SET role='MEMBER' WHERE id='member'":"UPDATE users SET disabled=1 WHERE id='member'"));
  await assert.rejects(call('links',{minutes:30}),{status:403});assert.equal(db.prepare('SELECT COUNT(*) n FROM shares').get().n,1);
 });
});

test('administrator link rotation rechecks access and session after its body',async()=>{
 for(const change of ['revoke','demote','logout'])await fixture(async({db,albums,actor,hook,logout})=>{
  db.exec("ALTER TABLE shares ADD COLUMN token_hash TEXT;ALTER TABLE shares ADD COLUMN expires INTEGER;ALTER TABLE shares ADD COLUMN access_kind TEXT;UPDATE users SET role='ADMIN' WHERE id='member';UPDATE album_grants SET permission='VIEW' WHERE user_id='member';INSERT INTO shares(id,album_id,owner,token_hash,expires,access_kind) VALUES('quick','album','owner','unchanged',9999999999999,'quick')");actor.role='ADMIN';
  hook(()=>{if(change==='logout')logout();else db.exec(change==='revoke'?"DELETE FROM album_grants WHERE user_id='member'":"UPDATE users SET role='MEMBER' WHERE id='member'");});
  await assert.rejects(albums.handle({method:'POST',input:{}},{},new URL('http://localhost/api/albums/album/links/quick/copy'),actor,[null,'album','links','quick','copy']),{status:change==='logout'?401:403});
  assert.equal(db.prepare("SELECT token_hash FROM shares WHERE id='quick'").get().token_hash==='unchanged',true);
 });
});

for(const step of ['body','seal'])test('member-link writes recheck authority after '+step,async()=>{
  for(const change of ['logout','revoke','demote','disable'])for(const operation of ['create','edit','replace']){
    if(operation==='edit'&&step==='seal')continue;
    await fixture(async({db,call,hook,onSeal,actor,logout})=>{
      db.exec(`UPDATE users SET role='ADMIN' WHERE id='member';
        UPDATE album_grants SET permission='VIEW' WHERE user_id='member';
        CREATE TABLE album_member_links(album_id TEXT PRIMARY KEY,token_hash TEXT,cipher TEXT,preview INTEGER,requests INTEGER,created INTEGER,updated INTEGER);`);
      actor.role='ADMIN';
      if(operation!=='create')db.exec("INSERT INTO album_member_links VALUES('album','before','original',0,1,1,1)");
      const snapshot=()=>db.query('SELECT preview,requests,updated,cipher FROM album_member_links').all(),before=snapshot();
      (step==='body'?hook:onSeal)(()=>{
        if(change==='logout')logout();
        else db.exec(change==='revoke'?"DELETE FROM album_grants WHERE user_id='member'":change==='demote'?"UPDATE users SET role='MEMBER' WHERE id='member'":"UPDATE users SET disabled=1 WHERE id='member'");
      });
      const input=operation==='replace'?{replace:true}:{preview:true,createOnly:operation==='create'};
      await assert.rejects(call('member-link',input,'PUT'),{status:change==='logout'?401:403});
      assert.deepEqual(snapshot(),before);
    });
  }
});
