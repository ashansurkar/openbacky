import {expect,test} from 'bun:test';
import {backupCheckOperation} from '../src/lib/backup-check-operation';
test('stalled preflight fails with the current step and ignores late completion',async()=>{
 await expect(backupCheckOperation(()=>new Promise(()=>{}),new AbortController().signal,'Reading phone files',10)).rejects.toThrow('Reading phone files took too long');
});
test('already cancelled checks never invoke native work',async()=>{
 const controller=new AbortController();controller.abort();let calls=0;
 await expect(backupCheckOperation(async()=>{calls++;},controller.signal,'Reading')).rejects.toThrow('cancelled');expect(calls).toBe(0);
});
