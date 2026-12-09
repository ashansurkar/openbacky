import { test } from 'bun:test';
import assert from 'node:assert/strict';
import { Database } from 'bun:sqlite';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import {albumFilmFile} from '../server/album-film-file';
import { backup, restore } from '../server/recovery.ts';
import { createHash, randomBytes } from 'node:crypto';
import { createVault } from '../server/credential-vault.ts';
import { createStorage } from '../server/storage.ts';

function fixture(run){
  const root=mkdtempSync(join(tmpdir(),'openbacky-integrity-')),source=join(root,'source');mkdirSync(source);mkdirSync(join(source,'blobs'));
  const db=new Database(join(source,'openbacky.sqlite'));
  db.exec("CREATE TABLE entries(id TEXT PRIMARY KEY,kind TEXT,size INTEGER); INSERT INTO entries VALUES('original','file',5); PRAGMA user_version=1;");db.close();
  writeFileSync(join(source,'blobs','original'),'hello');
  try{run({root,source,snapshot:join(root,'snapshot'),target:join(root,'restored')});}finally{rmSync(root,{recursive:true,force:true});}
}
test('published album video bytes survive recovery and abandoned renders stay out of backups',()=>fixture(({source,snapshot,target})=>{
  const db=new Database(join(source,'openbacky.sqlite'));
  const published=crypto.randomUUID(),old=crypto.randomUUID(),chapter=crypto.randomUUID();
  db.exec("CREATE TABLE album_films(asset TEXT,lease TEXT,owner TEXT DEFAULT 'owner',id TEXT DEFAULT 'film');CREATE TABLE album_film_assets(id TEXT,size INTEGER,owner TEXT DEFAULT 'owner')");
  db.exec("CREATE TABLE album_film_parts(film_id TEXT,asset TEXT)");db.query("INSERT INTO album_film_parts VALUES('film',?)").run(chapter);
  db.query('INSERT INTO album_films(asset,lease) VALUES(?,NULL)').run(published);
  db.query('INSERT INTO album_film_assets(id,size) VALUES(?,5),(?,5),(?,5)').run(published,old,chapter);db.close();
  mkdirSync(join(source,'album-films'));writeFileSync(join(source,'album-films',published),'video');writeFileSync(join(source,'album-films',old),'stale');
  writeFileSync(join(source,'album-films',chapter),'part2');
  backup(source,snapshot);restore(snapshot,target);
  assert.equal(readFileSync(join(target,'album-films',chapter),'utf8'),'part2');
  assert.equal(readFileSync(join(target,'album-films',published),'utf8'),'video');assert.equal(existsSync(join(target,'album-films',old)),false);
  rmSync(join(source,'album-films',published));assert.throws(()=>backup(source,snapshot+'-missing'),/missing a published album video/);
}));
test('restore and the cache path guard reject malformed orphan, lease and published identifiers',()=>fixture(({source,snapshot,target})=>{
  const db=new Database(join(source,'openbacky.sqlite'));
  db.exec("CREATE TABLE album_films(asset TEXT,lease TEXT,owner TEXT DEFAULT 'owner',id TEXT DEFAULT 'film');CREATE TABLE album_film_assets(id TEXT,size INTEGER,owner TEXT DEFAULT 'owner')");db.close();
  backup(source,snapshot);
  const file=join(snapshot,'openbacky.sqlite'),manifestFile=join(snapshot,'manifest.json'),manifest=JSON.parse(readFileSync(manifestFile,'utf8'));
  for(const insert of ["INSERT INTO album_film_assets(id,size) VALUES('invalid-id',5)","INSERT INTO album_films(asset,lease) VALUES(NULL,'invalid-id')","INSERT INTO album_films(asset,lease) VALUES('invalid-id',NULL)"]){
    const catalog=new Database(file);catalog.exec('DELETE FROM album_films;DELETE FROM album_film_assets;'+insert);catalog.close();
    manifest.files['openbacky.sqlite']=createHash('sha256').update(readFileSync(file)).digest('hex');writeFileSync(manifestFile,JSON.stringify(manifest));
    assert.throws(()=>restore(snapshot,target),/Invalid album video asset identifier/);
    assert.equal(existsSync(target),false);
  }
  for(const invalid of ['invalid-id',crypto.randomUUID()+'\n',null])assert.throws(()=>albumFilmFile(source,invalid),/Invalid album video asset identifier/);
}));
test('backup rejects missing originals and releases the source lock',()=>fixture(({source,snapshot})=>{
  rmSync(join(source,'blobs','original'));
  assert.throws(()=>backup(source,snapshot),/missing a local original/);
  assert.equal(existsSync(snapshot),false);assert.equal(existsSync(join(source,'server.pid')),false);
}));
test('restore rejects changed bytes without publishing a partial destination',()=>fixture(({source,snapshot,target})=>{
  backup(source,snapshot);writeFileSync(join(snapshot,'blobs','original'),'other');
  assert.throws(()=>restore(snapshot,target),/integrity/);
  assert.equal(existsSync(target),false);assert.equal(existsSync(target+'.restoring'),false);
}));
test('restore rejects a missing original even if it was omitted from the manifest',()=>fixture(({source,snapshot,target})=>{
  backup(source,snapshot);const file=join(snapshot,'manifest.json'),manifest=JSON.parse(readFileSync(file,'utf8'));
  delete manifest.files['blobs/original'];writeFileSync(file,JSON.stringify(manifest));
  assert.throws(()=>restore(snapshot,target),/missing a local original/);assert.equal(existsSync(target),false);
}));
test('restore refuses to overwrite an existing destination',()=>fixture(({source,snapshot,target})=>{
  backup(source,snapshot);mkdirSync(target);writeFileSync(join(target,'keep'),'untouched');
  assert.throws(()=>restore(snapshot,target),/new, empty/);assert.equal(readFileSync(join(target,'keep'),'utf8'),'untouched');
}));

function partialUpload(source){
  mkdirSync(join(source,'uploads'));writeFileSync(join(source,'uploads','partial'),'firstsecond');
  const db=new Database(join(source,'openbacky.sqlite'));
  db.exec(`CREATE TABLE upload_sessions(id TEXT PRIMARY KEY,connector_id TEXT,status TEXT,expires INTEGER,offset INTEGER);
    CREATE TABLE upload_parts(session_id TEXT,offset INTEGER,size INTEGER,digest TEXT);
    INSERT INTO upload_sessions VALUES('partial',NULL,'pending',9999999999999,11);`);
  for(const [offset,value] of [[0,'first'],[5,'second']] as const)db.prepare('INSERT INTO upload_parts VALUES(?,?,?,?)').run('partial',offset,value.length,createHash('sha256').update(value).digest('hex'));
  db.close();
}
test('backup and restore preserve verified unfinished parts and reject same-size corruption',()=>fixture(({source,snapshot,target})=>{
  partialUpload(source);backup(source,snapshot);restore(snapshot,target);
  assert.equal(readFileSync(join(target,'uploads','partial'),'utf8'),'firstsecond');
  writeFileSync(join(source,'uploads','partial'),'WRONGsecond');
  assert.throws(()=>backup(source,snapshot+'-corrupt'),/corrupted committed upload parts/);
  assert.equal(existsSync(snapshot+'-corrupt'),false);
}));
test('restore checks part digests even when the manifest matches corrupted bytes',()=>fixture(({source,snapshot,target})=>{
  partialUpload(source);backup(source,snapshot);
  const bad=Buffer.from('firstBROKEN');writeFileSync(join(snapshot,'uploads','partial'),bad);
  const manifestPath=join(snapshot,'manifest.json'),manifest=JSON.parse(readFileSync(manifestPath,'utf8'));
  manifest.files['uploads/partial']=createHash('sha256').update(bad).digest('hex');writeFileSync(manifestPath,JSON.stringify(manifest));
  assert.throws(()=>restore(snapshot,target),/corrupted committed upload parts/);
  assert.equal(existsSync(target),false);assert.equal(existsSync(target+'.restoring'),false);
}));
test('backup rejects gaps in persisted part records',()=>fixture(({source,snapshot})=>{
  partialUpload(source);const db=new Database(join(source,'openbacky.sqlite'));db.exec('DELETE FROM upload_parts WHERE offset=0');db.close();
  assert.throws(()=>backup(source,snapshot),/inconsistent committed upload parts/);
}));
test('backup rejects broken database references',()=>fixture(({source,snapshot})=>{
  const db=new Database(join(source,'openbacky.sqlite'));db.exec("PRAGMA foreign_keys=OFF; CREATE TABLE child(parent TEXT REFERENCES entries(id)); INSERT INTO child VALUES('missing');");db.close();
  assert.throws(()=>backup(source,snapshot),/broken references/);
}));
test('backup verifies connector credentials before declaring a recovery point usable',()=>fixture(({source,snapshot})=>{
  const vault=createVault(source,false),db=new Database(join(source,'openbacky.sqlite'));
  db.exec('CREATE TABLE connectors(id TEXT PRIMARY KEY,owner TEXT,credentials TEXT)');
  db.prepare('INSERT INTO connectors VALUES(?,?,?)').run('connector','owner',vault.seal({key:'test-only'},'different-context'));db.close();
  assert.throws(()=>backup(source,snapshot),/cannot be decrypted/);
  assert.equal(existsSync(snapshot),false);assert.equal(existsSync(join(source,'server.pid')),false);
}));

function savedAddresses(source){
  const db=new Database(join(source,'openbacky.sqlite')),vault=createVault(source,false);
  db.exec(`CREATE TABLE connectors(id TEXT PRIMARY KEY,owner TEXT,credentials TEXT);
    CREATE TABLE share_addresses(share_id TEXT PRIMARY KEY,cipher TEXT NOT NULL);
    PRAGMA user_version=43;`);
  db.prepare('INSERT INTO share_addresses VALUES(?,?)').run('first',vault.seal('fixture-address','share-address:first'));
  return {db,vault};
}
test('connector-free restore rejects the wrong key and restores a copyable address with the matching key',()=>fixture(({source,snapshot,target})=>{
  savedAddresses(source).db.close();backup(source,snapshot);
  const attempt=Bun.spawnSync([process.execPath,'server/recovery.ts','restore',snapshot,target],{
    env:{...process.env,CONNECTOR_ENCRYPTION_KEY:randomBytes(32).toString('hex')},stdout:'pipe',stderr:'pipe'
  });
  assert.equal(attempt.exitCode,1);assert.match(attempt.stderr.toString(),/cannot be decrypted/);
  assert.equal(existsSync(target),false);assert.equal(existsSync(target+'.restoring'),false);
  restore(snapshot,target);
  const db=new Database(join(target,'openbacky.sqlite'));
  try{
    const storage=createStorage(db,target);
    try{const row=db.query('SELECT cipher FROM share_addresses WHERE share_id=?').get('first');assert.equal(storage.shareVault.open(row.cipher,'first'),'fixture-address');}
    finally{void storage.close();}
  }finally{db.close();}
}));
test('startup and backup authenticate every saved address with its share ID',()=>fixture(({source,snapshot})=>{
  const {db,vault}=savedAddresses(source);
  try{
    db.prepare('INSERT INTO share_addresses VALUES(?,?)').run('second',vault.seal('fixture-address','share-address:first'));
    assert.throws(()=>createStorage(db,source),/cannot be decrypted/);
  }finally{db.close();}
  assert.throws(()=>backup(source,snapshot),/cannot be decrypted/);
  assert.equal(existsSync(snapshot),false);assert.equal(existsSync(join(source,'server.pid')),false);
}));

test('backup and restore preserve private avatar bytes while excluding derived previews',()=>fixture(({source,snapshot,target})=>{
  mkdirSync(join(source,'avatars'));writeFileSync(join(source,'avatars','owner'),'private-avatar');
  mkdirSync(join(source,'thumbnails'));writeFileSync(join(source,'thumbnails','derived.webp'),'disposable');
  const manifest=backup(source,snapshot);
  assert.ok(manifest.files['avatars/owner']);assert.equal(manifest.files['thumbnails/derived.webp'],undefined);
  restore(snapshot,target);assert.equal(readFileSync(join(target,'avatars','owner'),'utf8'),'private-avatar');
}));
