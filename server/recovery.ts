import {albumFilmFile} from './album-film-file';
import {acquireDataLock} from './data-lock';
import { Database } from 'bun:sqlite';
import { existsSync,mkdirSync,readFileSync,writeFileSync,readdirSync,statSync,lstatSync,copyFileSync,rmSync,renameSync,openSync,readSync,closeSync,unlinkSync } from 'node:fs';
import { resolve,join,dirname } from 'node:path';
import { createHash } from 'node:crypto';
import { validateStoredVault } from './credential-vault.ts';
import { SCHEMA_VERSION } from './core.ts';
const checksum=path=>{const hash=createHash('sha256'),buffer=Buffer.alloc(1024*1024),fd=openSync(path,'r');try{let count;while((count=readSync(fd,buffer,0,buffer.length,null))>0)hash.update(buffer.subarray(0,count));return hash.digest('hex');}finally{closeSync(fd);}};

function files(directory,prefix=''){const result=[];for(const name of readdirSync(join(directory,prefix))){const relative=join(prefix,name),path=join(directory,relative);if(lstatSync(path).isSymbolicLink())throw Error('Symbolic links are not supported in recovery data.');if(statSync(path).isDirectory())result.push(...files(directory,relative));else result.push(relative);}return result;}
function copy(source,destination,relative){mkdirSync(dirname(join(destination,relative)),{recursive:true,mode:0o700});copyFileSync(join(source,relative),join(destination,relative));}
function filmAssets(db){
  const chapters=db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='album_film_parts'").get();
  return db.prepare('SELECT asset FROM album_films WHERE asset IS NOT NULL'+(chapters?' UNION SELECT asset FROM album_film_parts':''));
}
function validateLocalData(db,directory){
  const tables=new Set(db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map(row=>row.name));
  if(!tables.has('entries'))throw Error('Backup is missing the entries schema.');
  const remote=db.prepare('PRAGMA table_info(entries)').all().some(column=>column.name==='connector_id');
  const path=(folder,id)=>{if(typeof id!=='string'||!id||/[\/\\]/.test(id)||['.','..'].includes(id))throw Error('Invalid local object identifier in backup.');return join(directory,folder,id);};
  for(const entry of db.prepare(`SELECT id,size FROM entries WHERE kind='file'${remote?' AND connector_id IS NULL':''}`).iterate()){
    const file=path('blobs',entry.id);
    if(!existsSync(file)||!lstatSync(file).isFile()||statSync(file).size!==entry.size)throw Error('Backup is missing a local original or its size does not match the database.');
  }
  if(tables.has('album_films')){
    const dir=join(directory,'album-films');
    // Orphans and active leases may survive a backup without corresponding bytes.
    // Their IDs are later consumed by background maintenance.
    for(const {id} of db.prepare('SELECT id FROM album_film_assets UNION ALL SELECT lease FROM album_films WHERE lease IS NOT NULL').iterate())albumFilmFile(dir,id);
    const size=db.prepare('SELECT size FROM album_film_assets WHERE id=?');
    for(const film of filmAssets(db).iterate()){
      const file=albumFilmFile(dir,film.asset);
      if(!existsSync(file)||!lstatSync(file).isFile()||statSync(file).size!==size.get(film.asset)?.size)throw Error('Backup is missing a published album video.');
    }
    const wrongOwner=db.prepare('SELECT 1 FROM album_films f LEFT JOIN album_film_assets s ON s.id=f.asset WHERE f.asset IS NOT NULL AND s.owner IS NOT f.owner LIMIT 1').get();
    const wrongChapter=tables.has('album_film_parts')&&db.prepare('SELECT 1 FROM album_film_parts p JOIN album_films f ON f.id=p.film_id LEFT JOIN album_film_assets s ON s.id=p.asset WHERE s.owner IS NOT f.owner LIMIT 1').get();
    if(wrongOwner||wrongChapter)throw Error('Backup has inconsistent album video ownership.');
  }
  if(tables.has('upload_sessions'))for(const upload of db.prepare("SELECT id,offset FROM upload_sessions WHERE connector_id IS NULL AND status!='complete' AND expires>? AND offset>0").iterate(Date.now())){
    const part=path('uploads',upload.id),final=path('blobs',upload.id),file=existsSync(part)?part:final;
    if(!existsSync(file)||!lstatSync(file).isFile()||statSync(file).size<upload.offset)throw Error('Backup is missing committed upload parts.');
    const fd=openSync(file,'r'),buffer=Buffer.alloc(1024*1024);let offset=0;
    try{for(const part of db.prepare('SELECT offset,size,digest FROM upload_parts WHERE session_id=? ORDER BY offset').iterate(upload.id)){
      if(part.offset!==offset||!Number.isSafeInteger(part.size)||part.size<=0||offset+part.size>upload.offset)throw Error('Backup has inconsistent committed upload parts.');
      const hash=createHash('sha256');let remaining=part.size;
      while(remaining){const count=readSync(fd,buffer,0,Math.min(buffer.length,remaining),offset);if(!count)throw Error('Backup is missing committed upload parts.');hash.update(buffer.subarray(0,count));offset+=count;remaining-=count;}
      if(hash.digest('hex')!==part.digest)throw Error('Backup has corrupted committed upload parts.');
    }if(offset!==upload.offset)throw Error('Backup is missing committed upload parts.');}finally{closeSync(fd);}
  }
}
function validateDatabase(db,directory){
  if(db.prepare('PRAGMA quick_check').get().quick_check!=='ok')throw Error('Database integrity check failed.');
  if(db.prepare('PRAGMA foreign_key_check').all().length)throw Error('Database contains broken references.');
  if(db.prepare('PRAGMA user_version').get().user_version>SCHEMA_VERSION)throw Error('Backup requires a newer application version.');
  validateLocalData(db,directory);
  validateStoredVault(db,directory);
}
export function backup(source,destination){source=resolve(source);destination=resolve(destination);if(destination.startsWith(source+'/')||existsSync(destination))throw Error('Choose a new backup directory outside the data directory.');const release=acquireDataLock(source,'Stop OpenBacky before backup or restore.');
  try{mkdirSync(destination,{recursive:true,mode:0o700});
    const db=new Database(join(source,'openbacky.sqlite'),{readonly:true});
    try{validateDatabase(db,source);
      if(db.prepare("SELECT 1 FROM sqlite_master WHERE name='album_films' AND type='table'").get()){
        for(const {asset} of filmAssets(db).iterate())copy(source,destination,join('album-films',asset));
      }
      const escaped=join(destination,'openbacky.sqlite').replaceAll("'","''");db.exec(`VACUUM INTO '${escaped}'`);}finally{db.close();}
    for(const relative of files(source))if(relative==='connector-key'||relative.startsWith('blobs/')||relative.startsWith('edits/')||relative.startsWith('uploads/')||relative.startsWith('avatars/'))copy(source,destination,relative);
    const manifest={version:1,created:new Date().toISOString(),externalKey:!!process.env.CONNECTOR_ENCRYPTION_KEY,files:Object.fromEntries(files(destination).map(path=>[path,checksum(join(destination,path))]))};
    writeFileSync(join(destination,'manifest.json'),JSON.stringify(manifest,null,2),{mode:0o600});return manifest;
  }catch(e){rmSync(destination,{recursive:true,force:true});throw e;}finally{release();}
}
export function restore(source,destination){source=resolve(source);destination=resolve(destination);if(existsSync(destination))throw Error('Restore requires a new, empty destination path.');
  const manifest=JSON.parse(readFileSync(join(source,'manifest.json'),'utf8'));if(manifest.version!==1||!manifest.files?.['openbacky.sqlite'])throw Error('Unsupported backup format.');files(source);
  for(const [relative,expected] of Object.entries(manifest.files)){if(relative.startsWith('/')||relative.split('/').includes('..')||lstatSync(join(source,relative)).isSymbolicLink()||checksum(join(source,relative))!==expected)throw Error('Backup integrity check failed.');}
  if(manifest.externalKey&&!process.env.CONNECTOR_ENCRYPTION_KEY)throw Error('Restore CONNECTOR_ENCRYPTION_KEY from your secret manager first.');
  const temporary=destination+'.restoring';if(existsSync(temporary))throw Error('A prior restoration directory exists. Inspect it first.');mkdirSync(temporary,{recursive:true,mode:0o700});
  try{for(const relative of Object.keys(manifest.files))copy(source,temporary,relative);const db=new Database(join(temporary,'openbacky.sqlite'));try{validateDatabase(db,temporary);}finally{db.close();}renameSync(temporary,destination);}catch(e){rmSync(temporary,{recursive:true,force:true});throw e;}
}
if(import.meta.main){const [action,source,destination]=process.argv.slice(2);try{if(!source||!destination||!['backup','restore'].includes(action))throw Error('Usage: bun server/recovery.ts backup|restore SOURCE NEW_DESTINATION');if(action==='backup')backup(source,destination);else restore(source,destination);console.log(action+' completed: '+resolve(destination));}catch(e){console.error(e.message);process.exitCode=1;}}
