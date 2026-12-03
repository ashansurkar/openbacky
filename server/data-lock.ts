import {Database} from 'bun:sqlite';
import {existsSync,lstatSync,readFileSync,writeFileSync,unlinkSync} from 'node:fs';
import {join} from 'node:path';

/** A separate SQLite connection holds an OS-backed exclusive lock for its lifetime.
 * It never locks the application database used by the API and media worker.
 * The kernel releases it after SIGKILL, including across container PID namespaces.
 */
export function acquireDataLock(directory:string,message='Another OpenBacky process owns this data directory.'){
 const path=join(directory,'server-lock.sqlite'),pidPath=join(directory,'server.pid');
 if([path,pidPath].some(file=>existsSync(file)&&lstatSync(file).isSymbolicLink()))throw Error('Data lock files must not be symbolic links.');
 const lock=new Database(path);
 try{
  lock.exec('PRAGMA busy_timeout=0; BEGIN EXCLUSIVE');
  if(existsSync(pidPath)){
   const previous=readFileSync(pidPath,'utf8');let modern=false;
   try{modern=JSON.parse(previous)?.format==='sqlite-lock-v1';}catch{}
   if(!modern)throw Error(message+' Stop all instances and inspect/remove the legacy PID-only server.pid before upgrading; a PID from another container cannot establish ownership.');
  }
  const owner=JSON.stringify({format:'sqlite-lock-v1',pid:process.pid});writeFileSync(pidPath,owner,{mode:0o600});
  let released=false;return()=>{if(released)return;released=true;try{if(existsSync(pidPath)&&readFileSync(pidPath,'utf8')===owner)unlinkSync(pidPath);}finally{lock.close();}};
 }catch(error){lock.close();if((error as {code?:string}).code==='SQLITE_BUSY')throw Error(message);throw error;}
}
