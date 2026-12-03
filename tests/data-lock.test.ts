import {test,expect} from 'bun:test';
import {mkdtempSync,rmSync,writeFileSync,existsSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {acquireDataLock} from '../server/data-lock';

test('data lock excludes another API or backup and releases on graceful close',()=>{
 const directory=mkdtempSync(join(tmpdir(),'openbacky-lock-'));let release:(()=>void)|undefined;
 try{release=acquireDataLock(directory);expect(()=>acquireDataLock(directory)).toThrow();release();release=acquireDataLock(directory);release();expect(existsSync(join(directory,'server.pid'))).toBe(false);}finally{release?.();rmSync(directory,{recursive:true,force:true});}
});

test('kernel releases the data lock after SIGKILL without trusting a reused PID',async()=>{
 const directory=mkdtempSync(join(tmpdir(),'openbacky-killed-lock-')),module=join(import.meta.dir,'../server/data-lock.ts');let child:ReturnType<typeof Bun.spawn>|undefined;
 try{
  child=Bun.spawn([process.execPath,'-e',`import {acquireDataLock} from ${JSON.stringify(module)};acquireDataLock(${JSON.stringify(directory)});console.log('locked');setInterval(()=>{},1000);`],{stdout:'pipe',stderr:'pipe'});
  const reader=child.stdout.getReader();expect(new TextDecoder().decode((await reader.read()).value)).toContain('locked');reader.releaseLock();
  expect(()=>acquireDataLock(directory)).toThrow();child.kill('SIGKILL');await child.exited;
  // A Docker restart may reuse the PID. The OS lock, rather than this metadata,
  // establishes ownership and permits the new process to recover.
  writeFileSync(join(directory,'server.pid'),JSON.stringify({format:'sqlite-lock-v1',pid:process.pid}));
  acquireDataLock(directory)();
 }finally{if(child&&child.exitCode===null){child.kill('SIGKILL');await child.exited;}rmSync(directory,{recursive:true,force:true});}
});

test('an old PID-only instance remains protected during upgrade',()=>{
 const directory=mkdtempSync(join(tmpdir(),'openbacky-legacy-lock-'));
 try{for(const pid of [process.pid,999999999]){writeFileSync(join(directory,'server.pid'),String(pid));expect(()=>acquireDataLock(directory)).toThrow(/legacy PID/);}}finally{rmSync(directory,{recursive:true,force:true});}
});
