import {test,expect} from 'bun:test';
import {spawn} from 'node:child_process';
import {mkdtempSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {randomUUID} from 'node:crypto';
import {Database} from 'bun:sqlite';

test('self-hosted adaptive playback defaults to the original without creating a job',async()=>{
  const directory=mkdtempSync(join(tmpdir(),'openbacky-video-flag-'));
  const runtime={...process.env,DATA_DIR:directory,HOST:'127.0.0.1',PORT:'0',SETUP_TOKEN:'video-flag-setup-long-enough-key'};
  delete runtime.OPENBACKY_ADAPTIVE_VIDEO;
  const child=spawn(process.execPath,['server/index.ts'],{env:runtime,stdio:['ignore','pipe','pipe']});
  try{
    const base=await new Promise<string>((resolve,reject)=>{
      let logs='';const timer=setTimeout(()=>reject(Error('Server startup timed out: '+logs)),10000);
      child.stderr.on('data',data=>logs+=data);
      child.stdout.on('data',data=>{logs+=data;const match=/listening on 127\.0\.0\.1:(\d+)/.exec(String(data));if(match){clearTimeout(timer);resolve('http://127.0.0.1:'+match[1]);}});
      child.once('exit',code=>{clearTimeout(timer);reject(Error('Server exited '+code+': '+logs));});
    });
    const setup=await fetch(base+'/api/auth/setup',{method:'POST',headers:{'x-openbacky':'1','content-type':'application/json'},body:JSON.stringify({email:'owner@example.test',password:'owner-password',setupToken:'video-flag-setup-long-enough-key'})});
    expect(setup.status).toBe(200);const cookie=setup.headers.get('set-cookie')!.split(';')[0];
    const bytes=new Uint8Array([0,1,2,3]);
    const uploaded=await fetch(base+'/api/upload?name=off.mp4',{method:'PUT',headers:{cookie,'x-openbacky':'1','x-upload-id':randomUUID(),'content-type':'video/mp4'},body:bytes});
    expect(uploaded.status).toBe(201);const id=(await uploaded.json()).entry.id;
    const playback=await fetch(base+'/api/entries/'+id+'/playback?adaptive=1',{headers:{cookie}});
    expect(playback.status).toBe(200);expect(await playback.json()).toEqual({url:'/api/entries/'+id+'/stream?adaptive=1',type:'original',direct:false,expires:null});
    const shared=await fetch(base+'/api/shares',{method:'POST',headers:{cookie,'x-openbacky':'1','content-type':'application/json'},body:JSON.stringify({entryId:id,hours:1})});
    expect(shared.status).toBe(201);const token=(await shared.json()).path.split('/').at(-1);
    const publicPlay=await fetch(base+'/api/public/'+token+'/playback?adaptive=1');
    expect(publicPlay.status).toBe(200);expect(await publicPlay.json()).toEqual({url:'/api/public/'+token+'/stream?adaptive=1',type:'original',direct:false,expires:null});
    const stream=await fetch(base+'/api/entries/'+id+'/stream',{headers:{cookie,range:'bytes=0-3'}});
    expect(stream.status).toBe(206);expect(new Uint8Array(await stream.arrayBuffer())).toEqual(bytes);
    const db=new Database(join(directory,'openbacky.sqlite'));try{
      expect(db.query('SELECT COUNT(*) AS count FROM video_jobs').get()).toEqual({count:0});
      db.query('INSERT INTO video_jobs(entry_id,version,updated) VALUES(?,?,?)').run(id,randomUUID(),Date.now());
    }finally{db.close();}
    await new Promise(resolve=>setTimeout(resolve,3200));
    const waiting=new Database(join(directory,'openbacky.sqlite'));try{expect(waiting.query('SELECT status,attempts FROM video_jobs WHERE entry_id=?').get(id)).toEqual({status:'pending',attempts:0});}finally{waiting.close();}
  }finally{
    if(child.exitCode===null)await new Promise<void>(resolve=>{child.once('exit',()=>resolve());child.kill('SIGTERM');});
    rmSync(directory,{recursive:true,force:true});
  }
},20000);
