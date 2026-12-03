import {mkdirSync,readdirSync,rmSync,existsSync,statSync,readFileSync,renameSync,createReadStream,createWriteStream} from 'node:fs';
import {join} from 'node:path';
import {pipeline} from 'node:stream/promises';
import {Transform} from 'node:stream';
import {encodeVideo,VIDEO_LIMIT} from '../media-container/video';
import {videoAsset,videoType,playlist,playbackURL} from '../media-container/video-contract';
export function createVideo(db:any,data:string,storage:any){
  const enabled=process.env.OPENBACKY_ADAPTIVE_VIDEO==='1';
  const root=join(data,'video-previews'),workRoot=join(data,'video-work');mkdirSync(root,{recursive:true,mode:0o700});mkdirSync(workRoot,{recursive:true,mode:0o700});
  for(const name of readdirSync(workRoot))rmSync(join(workRoot,name),{recursive:true,force:true});
  const controller=new AbortController();let running:Promise<void>|null=null,closing=false;
  db.prepare("UPDATE video_jobs SET status=CASE WHEN attempts>=3 THEN 'failed' ELSE 'pending' END WHERE status='processing'").run();
  const budget=Number(process.env.VIDEO_CACHE_BYTES||2*1024**3);
  if(!Number.isSafeInteger(budget)||budget<=0)throw Error('VIDEO_CACHE_BYTES must be positive.');
  function collect(){
    for(const id of readdirSync(root)){
      const job=db.prepare('SELECT version FROM video_jobs WHERE entry_id=?').get(id);
      if(!job){rmSync(join(root,id),{recursive:true,force:true});continue;}
      for(const version of readdirSync(join(root,id)))if(version!==job.version)rmSync(join(root,id,version),{recursive:true,force:true});
    }
    const jobs=db.prepare("SELECT * FROM video_jobs WHERE status='ready' ORDER BY updated DESC").all();let total=0;
    for(const job of jobs){total+=JSON.parse(job.manifest).files.reduce((sum:any,file:any)=>sum+file.size,0);if(total<=budget)continue;rmSync(join(root,job.entry_id),{recursive:true,force:true});db.prepare("UPDATE video_jobs SET status='evicted',manifest=NULL WHERE entry_id=?").run(job.entry_id);}
  }
  async function pump(){
    if(!enabled||running||closing)return;
    running=(async()=>{
      collect();
      const entry=db.prepare("SELECT e.*,v.version,v.attempts FROM video_jobs v JOIN entries e ON e.id=v.entry_id JOIN users u ON u.id=e.owner WHERE v.status='pending' AND v.attempts<3 AND v.next_attempt<=? AND e.deleted_at IS NULL AND u.disabled=0 ORDER BY v.updated LIMIT 1").get(Date.now());if(!entry)return;
      db.prepare("UPDATE video_jobs SET status='processing',attempts=attempts+1,updated=? WHERE entry_id=?").run(Date.now(),entry.id);
      const work=join(workRoot,entry.id);mkdirSync(work,{recursive:true,mode:0o700});
      try{
        if(entry.size>VIDEO_LIMIT)throw Error('Video exceeds the 2 GiB preparation limit.');
        const sourceStarted=Date.now();
        let source=join(data,'blobs',entry.id);
        if(entry.connector_id){source=join(work,'source');const remote=await storage.get(entry);let size=0;await pipeline(remote.Body,new Transform({transform(chunk,encoding,done){size+=chunk.length;done(size>VIDEO_LIMIT?Error('Source too large'):null,chunk);}}),createWriteStream(source,{mode:0o600}),{signal:controller.signal});}
        const sourceReadMs=Date.now()-sourceStarted;
        const output=join(work,'hls');mkdirSync(output);const manifest=await encodeVideo(source,output,controller.signal);
        manifest.timings={renditions:manifest.timings?.renditions||[],sourceReadMs};
        if(!db.prepare('SELECT 1 FROM entries WHERE id=? AND deleted_at IS NULL').get(entry.id))throw Error('File unavailable.');
        const target=join(root,entry.id);mkdirSync(target,{recursive:true,mode:0o700});rmSync(join(target,entry.version),{recursive:true,force:true});renameSync(output,join(target,entry.version));
        db.prepare("UPDATE video_jobs SET status='ready',manifest=?,error=NULL,updated=? WHERE entry_id=? AND version=?").run(JSON.stringify(manifest),Date.now(),entry.id,entry.version);collect();
      }catch{db.prepare('UPDATE video_jobs SET status=?,error=?,next_attempt=?,updated=? WHERE entry_id=?').run(entry.attempts>=2?'failed':'pending','Playback preparation failed. The original remains available.',Date.now()+30000*(entry.attempts+1),Date.now(),entry.id);}
      finally{rmSync(work,{recursive:true,force:true});}
    })().finally(()=>{running=null;});
  }
  const timer=setInterval(()=>void pump(),3000);timer.unref();
  return{
    enabled,
    playback(entry:any,url:URL){
      db.prepare("INSERT OR IGNORE INTO video_jobs(entry_id,version,updated) VALUES(?,?,?)").run(entry.id,crypto.randomUUID(),Date.now());void pump();
      const job=db.prepare('SELECT * FROM video_jobs WHERE entry_id=?').get(entry.id);
      if(job.status==='evicted'){db.prepare("UPDATE video_jobs SET status='pending',attempts=0,version=?,next_attempt=0 WHERE entry_id=?").run(crypto.randomUUID(),entry.id);return{status:'pending'};}
      if(job.status==='ready')db.prepare('UPDATE video_jobs SET updated=? WHERE entry_id=?').run(Date.now(),entry.id);
      if(job.status==='ready'&&!existsSync(join(root,entry.id,job.version,'master.m3u8'))){db.prepare("UPDATE video_jobs SET status='pending',attempts=0,version=?,manifest=NULL WHERE entry_id=?").run(crypto.randomUUID(),entry.id);return{status:'pending'};}
      return job.status==='ready'?{status:'ready',type:'hls',url:playbackURL(url.href,job.version),qualities:JSON.parse(job.manifest).qualities,direct:false,expires:null}:{status:job.status};
    },
    serve(req:any,res:any,entry:any,url:URL){
      const version=url.searchParams.get('video'),asset=url.searchParams.get('asset')||'';
      const job=db.prepare("SELECT * FROM video_jobs WHERE entry_id=? AND version=? AND status='ready'").get(entry.id,version);
      if(!job||!videoAsset(asset)||!JSON.parse(job.manifest).files.some((file:any)=>file.name===asset))throw Object.assign(Error('Playback segment is unavailable.'),{status:404});
      const file=join(root,entry.id,job.version,asset);if(!existsSync(file))throw Object.assign(Error('Playback segment is unavailable.'),{status:404});
      const body=asset.endsWith('.m3u8')?playlist(readFileSync(file,'utf8'),url.href,version!):null;
      res.writeHead(200,{'Content-Type':videoType(asset),'Cache-Control':'private, no-store','Content-Length':body?Buffer.byteLength(body):statSync(file).size,'X-Content-Type-Options':'nosniff'});
      if(req.method==='HEAD')return res.end();if(body)return res.end(body);
      const stream=createReadStream(file);stream.on('error',()=>res.destroy());res.on('close',()=>stream.destroy());return stream.pipe(res);
    },
    async close(){closing=true;clearInterval(timer);controller.abort();await running;}
  };
}
