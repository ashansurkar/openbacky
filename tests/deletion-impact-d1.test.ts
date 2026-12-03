import {test,expect} from 'bun:test';
import {spawnSync} from 'node:child_process';

// The SQLite mock does not enforce D1's five-term compound SELECT limit.
test('deletion impact executes in D1 and preserves private album warnings',()=>{
 const result=spawnSync(process.execPath,['tests/helpers/deletion-impact-d1.mjs'],{encoding:'utf8',timeout:30000});
 expect(result.error).toBeUndefined();
 expect(result.stderr+result.stdout).toContain('D1 deletion-impact regression passed');
 expect(result.status).toBe(0);
},35000);
