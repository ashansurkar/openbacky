import {test,expect} from 'bun:test';
import {spawn} from 'node:child_process';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {Database} from 'bun:sqlite';

test('self-hosted password replacement catches asynchronous session failures and preserves the process',async()=>{
  const directory=mkdtempSync(join(tmpdir(),'openbacky-auth-http-'));
  const child=spawn(process.execPath,['server/index.ts'],{env:{...process.env,PORT:'0',HOST:'127.0.0.1',DATA_DIR:directory,SETUP_TOKEN:'synthetic-auth-setup-long-enough-key',PUBLIC_ORIGIN:''},stdio:['ignore','pipe','pipe']});
  let db:Database|undefined;
  try{
    const base=await new Promise<string>((resolve,reject)=>{
      const timer=setTimeout(()=>reject(Error('Authentication fixture startup timed out.')),10000);
      child.stdout.on('data',value=>{const match=/listening on 127.0.0.1:(\d+)/.exec(String(value));if(match){clearTimeout(timer);resolve('http://127.0.0.1:'+match[1]);}});
      child.once('exit',()=>{clearTimeout(timer);reject(Error('Authentication fixture exited before startup.'));});
    });
    const request=(path:string,body:any,cookie='')=>fetch(base+'/api'+path,{method:'POST',headers:{'X-Openbacky':'1','Content-Type':'application/json',Cookie:cookie},body:JSON.stringify(body),signal:AbortSignal.timeout(5000)});
    const setup=await request('/auth/setup',{email:'owner@example.test',password:'old-password-123',setupToken:'synthetic-auth-setup-long-enough-key'});expect(setup.status).toBe(200);
    const cookie=setup.headers.get('set-cookie')!.split(';')[0];
    db=new Database(join(directory,'openbacky.sqlite'));
    db.exec('PRAGMA busy_timeout=5000'); // This fixture writes alongside the running API.
    db.exec("CREATE TRIGGER reject_test_session BEFORE INSERT ON sessions BEGIN SELECT RAISE(ABORT,'synthetic session insert failure'); END;");
    const failed=await request('/auth/password',{currentPassword:'old-password-123',newPassword:'new-password-123'},cookie);
    expect(failed.status).toBe(500);expect(failed.headers.get('set-cookie')).toBeNull();expect(child.exitCode).toBeNull();
    db.exec('DROP TRIGGER reject_test_session');
    const oldStatus=await fetch(base+'/api/auth/status',{headers:{Cookie:cookie}});expect((await oldStatus.json() as any).user).toBeNull();
    const login=await request('/auth/login',{email:'owner@example.test',password:'new-password-123'});expect(login.status).toBe(200);
    const fresh=login.headers.get('set-cookie')!.split(';')[0];
    const logout=await request('/auth/logout',{},fresh);expect(logout.status).toBe(200);
    expect((await(await fetch(base+'/api/auth/status',{headers:{Cookie:fresh}})).json() as any).user).toBeNull();
    expect(db.query('SELECT COUNT(*) n FROM sessions').get()).toEqual({n:0});
    expect(JSON.stringify(await login.json())).not.toMatch(/password|token|hash/);
  }finally{
    db?.close();if(child.exitCode===null)await new Promise<void>(resolve=>{child.once('exit',()=>resolve());child.kill('SIGTERM');});
    rmSync(directory,{recursive:true,force:true});
  }
},20000);
