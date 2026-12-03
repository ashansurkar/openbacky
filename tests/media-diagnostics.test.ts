import {afterAll,beforeAll,expect,test} from 'bun:test';
import {spawn,type ChildProcessWithoutNullStreams} from 'node:child_process';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {Database} from 'bun:sqlite';
import {allowMediaDiagnostics,mediaDiagnosticBatch,mediaDiagnosticInput} from '../server/media-diagnostics';
const diagnostic={traceId:'11111111-1111-4111-8111-111111111111',stage:'upload_summary',elapsedMs:1234,bytes:10,outcome:'completed'};
test('diagnostic schema strips private and spoofed log fields and rejects unsafe values',()=>{
  expect(mediaDiagnosticBatch({events:[{...diagnostic,event:'spoof',requestId:'spoof',cookie:'secret',url:'https://secret.test',name:'private.jpg'}]})).toEqual([diagnostic]);
  for(const events of [[],Array(11).fill(diagnostic),[{...diagnostic,elapsedMs:-1}],[{...diagnostic,bytes:Infinity}],[{...diagnostic,stage:'raw arbitrary log'}],[{...diagnostic,kind:'private-filename'}],[{...diagnostic,traceId:'bad'}]])expect(()=>mediaDiagnosticBatch({events})).toThrow();
  expect(()=>mediaDiagnosticBatch({events:[diagnostic],ignored:'x'.repeat(4096)})).toThrow('Invalid media diagnostics.');
});
test('diagnostic budgets are per actor and bounded',()=>{const actor=crypto.randomUUID();for(let n=0;n<12;n++)expect(allowMediaDiagnostics(actor)).toBe(true);expect(allowMediaDiagnostics(actor)).toBe(false);expect(allowMediaDiagnostics(crypto.randomUUID())).toBe(true);});
test('diagnostic reader bounds actual streamed bytes even without a reliable content length',async()=>{
  let cancelled=false;const body=new ReadableStream<Uint8Array>({start(controller){controller.enqueue(new TextEncoder().encode(' '.repeat(4097)));},cancel(){cancelled=true;}});
  await expect(mediaDiagnosticInput(new Request('https://example.test/api/diagnostics/media',{method:'POST',headers:{'content-length':'1'},body}))).rejects.toMatchObject({status:413});expect(cancelled).toBe(true);
  await expect(mediaDiagnosticInput(new Request('https://example.test/api/diagnostics/media',{method:'POST',body:JSON.stringify({events:[diagnostic]})}))).resolves.toEqual({events:[diagnostic]});
});
const directory=mkdtempSync(join(tmpdir(),'openbacky-diagnostics-'));let child:ChildProcessWithoutNullStreams,base='',cookie='',owner='',logs='';
beforeAll(async()=>{
  child=spawn(process.execPath,['server/index.ts'],{env:{...process.env,PORT:'0',HOST:'127.0.0.1',DATA_DIR:directory,SETUP_TOKEN:'diagnostic-test-setup-long-enough-key'},stdio:'pipe'});
  await new Promise<void>((resolve,reject)=>{const timeout=setTimeout(()=>reject(Error('Fixture startup timed out')),10000);child.stderr.on('data',()=>{});child.stdout.on('data',data=>{logs+=String(data);const match=/listening on 127.0.0.1:(\d+)/.exec(String(data));if(match){base='http://127.0.0.1:'+match[1];clearTimeout(timeout);resolve();}});child.once('exit',()=>{clearTimeout(timeout);reject(Error('Fixture exited'));});});
  const response=await fetch(base+'/api/auth/setup',{method:'POST',headers:{'X-Openbacky':'1','Content-Type':'application/json'},body:JSON.stringify({email:'diagnostic@example.test',password:'long-test-password',setupToken:'diagnostic-test-setup-long-enough-key'})});expect(response.status).toBe(200);cookie=response.headers.get('set-cookie')!.split(';')[0];owner=(await response.json()).user.id;
});
afterAll(async()=>{if(child&&child.exitCode===null)await new Promise<void>(resolve=>{child.once('exit',()=>resolve());child.kill();});rmSync(directory,{recursive:true,force:true});});
const send=(body:unknown={events:[diagnostic]},headers:Record<string,string>={},auth=true)=>fetch(base+'/api/diagnostics/media',{method:'POST',headers:{'X-Openbacky':'1','Content-Type':'application/json',...(auth?{Cookie:cookie}:{}),...headers},body:JSON.stringify(body)});
test('self-hosted diagnostics require a current browser session and same-origin mutation verification',async()=>{
  expect((await send(undefined,{},false)).status).toBe(401);expect((await send(undefined,{'X-Openbacky':''})).status).toBe(403);expect((await send(undefined,{Origin:'https://evil.example'})).status).toBe(403);
  expect((await send({events:[diagnostic]})).status).toBe(202);expect((await send({events:[]})).status).toBe(400);expect((await send({events:[diagnostic],padding:'x'.repeat(4096)})).status).toBe(413);
  expect((await fetch(base+'/api/diagnostics/media',{method:'POST',headers:{'X-Openbacky':'1',Cookie:cookie},body:' '.repeat(4096)+JSON.stringify({events:[diagnostic]})})).status).toBe(413);
  const db=new Database(join(directory,'openbacky.sqlite'));try{db.query('UPDATE users SET disabled=1 WHERE id=?').run(owner);expect((await send()).status).toBe(401);}finally{db.query('UPDATE users SET disabled=0 WHERE id=?').run(owner);db.close();}
});
test('self-hosted diagnostic logging sanitizes inputs and rate-limits valid batches',async()=>{
  expect((await send({events:[{...diagnostic,name:'never-log-this.jpg',cookie:'never-log-secret'}]})).status).toBe(202);
  for(let n=0;n<10;n++)expect((await send()).status).toBe(202);expect((await send()).status).toBe(429);
  await Bun.sleep(20);expect(logs).toContain('client_media_diagnostic');expect(logs).not.toContain('never-log');
});
