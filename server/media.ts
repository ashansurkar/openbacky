import { existsSync, mkdirSync, readdirSync, rmSync, renameSync, statSync, createWriteStream, chmodSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';
import { pipeline } from 'node:stream/promises';
import { Transform } from 'node:stream';
import {createHash} from 'node:crypto';
import {posterErrorMessage} from '../media-container/poster.ts';
import {PHOTO_VIEWER,LEGACY_VIEWER,viewerRecipe} from '../media-container/preview-contract.ts';
import {VIDEO_TYPES,isRawMime,resolveMediaMime,mimeEssence,mimeForName} from '../media-container/media-types.ts';
import {editPath} from './edit-photo';
const imageExtension=new RegExp('\\.('+['jpe?g','jpe','jfif','mpo','insp','png','webp','avif','heic','heif','hif','gif','tiff?'].join('|')+')$','i'),videoExtension=new RegExp('\\.('+Object.keys(VIDEO_TYPES).join('|')+')$','i');
const previewHashes=new Map<string,{stamp:string;etag:string}>();
export function previewEtag(file:string){
  const stat=statSync(file),stamp=stat.size+':'+stat.mtimeMs+':'+stat.ctimeMs;
  if(previewHashes.get(file)?.stamp===stamp)return previewHashes.get(file)!.etag;
  const etag='"'+createHash('sha256').update(readFileSync(file)).digest('hex')+'"';
  if(previewHashes.size>2048)previewHashes.clear();
  previewHashes.set(file,{stamp,etag});return etag;
}

export function mediaKind(entry){
  if(entry.kind!=='file')return null;
  const type=mimeEssence(resolveMediaMime(entry.name,entry.mime));
  if(/^image\/(jpeg|png|webp|avif|heic|heif|gif|tiff)$/.test(type)||isRawMime(type)||imageExtension.test(entry.name))return 'image';
  if(/^video\/(mp4|webm|quicktime|x-matroska|x-msvideo|mpeg|ogg|3gpp|x-flv|x-ms-wmv|x-m4v|mp2t)$/.test(type)||videoExtension.test(entry.name))return 'video';
  if(type==='application/pdf'||/\.pdf$/i.test(entry.name))return 'pdf';
  return null;
}
export function videoMime(entry){
  if(mediaKind(entry)!=='video')return null;
  const mime=resolveMediaMime(entry.name,entry.mime);
  if(/^video\/(mp4|webm|quicktime|x-matroska|x-msvideo|mpeg|ogg|3gpp|x-flv|x-ms-wmv|x-m4v|mp2t)$/.test(mimeEssence(mime)))return mime;
  return mimeForName(entry.name)||undefined;
}
export function createMedia(db,dataDirectory,storage){
  const cache=join(dataDirectory,'thumbnails'),temporary=join(dataDirectory,'preview-work'),edits=join(dataDirectory,'edits');
  mkdirSync(cache,{recursive:true,mode:0o700});mkdirSync(temporary,{recursive:true,mode:0o700});
  const maxBytes=Number(process.env.MAX_PREVIEW_BYTES||512*1024*1024),cacheBytes=Number(process.env.THUMBNAIL_CACHE_BYTES||512*1024*1024);
  const tracing=process.env.OPENBACKY_TRACE_MEDIA==='1';
  const trace=(entry,stage,started,detail={})=>{if(tracing)console.info(JSON.stringify({event:'media_trace',traceId:entry.id,stage,durationMs:Date.now()-started,...detail}));};
  if(![maxBytes,cacheBytes].every(value=>Number.isSafeInteger(value)&&value>0))throw new Error('Preview/cache limits must be positive safe integers.');
  for(const item of readdirSync(temporary))rmSync(join(temporary,item),{recursive:true,force:true});
  for(const item of readdirSync(cache))if(!db.prepare('SELECT id FROM entries WHERE id=?').get(item))rmSync(join(cache,item),{recursive:true,force:true});
  // Edited versions no row points at (a crash between saving and tidying up, or a deleted photo).
  mkdirSync(edits,{recursive:true,mode:0o700});
  for(const id of readdirSync(edits)){
    const key=db.prepare('SELECT edit_key FROM entries WHERE id=?').get(id)?.edit_key;
    const directory=join(edits,id);
    if(!key||!key.startsWith(id+'/')){rmSync(directory,{recursive:true,force:true});continue;}
    for(const name of readdirSync(directory))if(id+'/'+name!==key)rmSync(join(directory,name),{force:true});
  }
  db.prepare("UPDATE media_jobs SET status='failed',error='Preview processing was interrupted too many times.' WHERE status='pending' AND attempts>=3").run();
  for(const job of db.prepare("SELECT entry_id,attempts FROM media_jobs WHERE status='processing'").all()){const hasThumbnail=existsSync(join(cache,job.entry_id,'library-420.webp'));db.prepare('UPDATE media_jobs SET status=?,error=? WHERE entry_id=?').run(job.attempts>=3?(hasThumbnail?'thumbnail_ready':'failed'):(hasThumbnail?'thumbnail_ready':'pending'),job.attempts>=3?'Preview processing was interrupted too many times.':null,job.entry_id);}
  let closing=false,working=false,currentChild=null,currentId=null,currentStage=null,run=Promise.resolve();
  // Photos whose source changed (an edit saved or reverted) while a preview of them was being made.
  const stale=new Set();
  function refresh(id){
    if(currentId===id){stale.add(id);stopChild();return;}
    rmSync(join(cache,id),{recursive:true,force:true});
    const entry=db.prepare('SELECT * FROM entries WHERE id=? AND deleted_at IS NULL').get(id);
    if(entry)enqueue(entry,true);
  }
  function stopChild(){if(currentChild){try{process.kill(-currentChild.pid,'SIGKILL');}catch{currentChild.kill('SIGKILL');}}}
  function enqueue(entry,force=false){
    if(!mediaKind(entry))return;
    if(force)db.prepare('DELETE FROM media_jobs WHERE entry_id=?').run(entry.id);
    db.prepare("INSERT OR IGNORE INTO media_jobs(entry_id,status) VALUES(?,'pending')").run(entry.id);
    if(!working)setImmediate(()=>void pump());
  }
  for(const entry of db.prepare("SELECT * FROM entries WHERE kind='file' AND deleted_at IS NULL").iterate())if(mediaKind(entry))db.prepare("INSERT OR IGNORE INTO media_jobs(entry_id,status) VALUES(?,'pending')").run(entry.id);
  function evict(){
    const records=[];let total=0;
    for(const id of readdirSync(cache)){
      const path=join(cache,id);let size=0;
      for(const name of ['320.webp','420.webp','768.webp','library-420.webp','album-1024.webp','viewer-2048.webp',PHOTO_VIEWER.filename])if(existsSync(join(path,name)))size+=statSync(join(path,name)).size;
      total+=size;records.push({id,path,size,accessed:db.prepare('SELECT accessed FROM media_jobs WHERE entry_id=?').get(id)?.accessed||0});
    }
    for(const item of records.sort((a,b)=>a.accessed-b.accessed)){if(total<=cacheBytes)break;rmSync(item.path,{recursive:true,force:true});db.prepare("UPDATE media_jobs SET status='evicted' WHERE entry_id=?").run(item.id);total-=item.size;}
  }
  async function render(entry,stage){
    const renderStarted=Date.now(),work=join(temporary,entry.id);mkdirSync(work,{recursive:true,mode:0o700});trace(entry,`${stage}_started`,renderStarted,{queueWaitMs:Math.max(0,renderStarted-entry.created),kind:mediaKind(entry)});
    try {
      // An edited photo's previews come from its edited version, which is always on this server.
      const edited=editPath(edits,entry.edit_key);
      if((edited?Number(entry.edit_size):entry.size)>maxBytes)throw new Error('This file exceeds the preview processing limit. Download or play the original instead.');
      let source=edited||join(dataDirectory,'blobs',entry.id);
      if(!edited&&entry.connector_id){
        const sourceStarted=Date.now();source=join(work,'source');const result=await storage.get(entry);let size=0;
        await pipeline(result.Body,new Transform({transform(chunk,encoding,done){size+=chunk.length;done(size>maxBytes?new Error('Preview input is too large.'):null,chunk);}}),createWriteStream(source,{mode:0o600}),{signal:AbortSignal.timeout(60000)});
        trace(entry,'preview_source_downloaded',sourceStarted,{bytes:size});
      }
      await new Promise((resolve,reject)=>{
        const child=spawn(process.execPath,[fileURLToPath(new URL('./media-worker.ts',import.meta.url)),source,isRawMime(resolveMediaMime(entry.name,entry.mime))?'raw':mediaKind(entry),work,stage],{detached:true,stdio:['ignore','ignore','pipe']});currentChild=child;
        let detail='';child.stderr.on('data',data=>{if(detail.length<200)detail+=data.toString();});
        const timer=setTimeout(stopChild,90000);
        child.once('error',()=>{clearTimeout(timer);currentChild=null;reject(new Error('Preview worker could not start.'));});
        child.once('exit',code=>{clearTimeout(timer);currentChild=null;code===0?resolve():reject(new Error(detail.includes('not installed')?'Required media decoder is not installed.':['raster-missing','raster-capacity','raster-invalid','decoder-capability'].map(posterErrorMessage).find(message=>message&&detail===message)||'Preview could not be generated. The file may be unsupported or damaged.'));});
      });
      if(!db.prepare('SELECT id FROM entries WHERE id=?').get(entry.id))return;
      const final=join(cache,entry.id);mkdirSync(final,{recursive:true,mode:0o700});
      const details=JSON.parse(readFileSync(join(work,'metadata.json'),'utf8'));
      // The edited version carries no camera metadata: an edited photo keeps its original date and orientation.
      db.prepare('UPDATE entries SET capture_time=CASE WHEN edit_key IS NULL THEN ? ELSE capture_time END,media_width=?,media_height=?,duration_ms=?,orientation=CASE WHEN edit_key IS NULL THEN ? ELSE orientation END,codec=?,container=? WHERE id=?').run(details.captureTime,details.width,details.height,details.durationMs,details.orientation,details.codec,details.container,entry.id);
      if(stage==='library'){
        renameSync(join(work,'library-420.webp'),join(final,'library-420.webp'));chmodSync(join(final,'library-420.webp'),0o600);
        db.prepare('UPDATE entries SET focal_auto_x=?,focal_auto_y=?,focal_x=CASE WHEN focal_manual=0 THEN ? ELSE focal_x END,focal_y=CASE WHEN focal_manual=0 THEN ? ELSE focal_y END,thumbnail_uncropped=1 WHERE id=?').run(details.focalX??null,details.focalY??null,details.focalX??null,details.focalY??null,entry.id);
        const ready=mediaKind(entry)==='image'&&details.width>0&&details.width<=420&&details.height>0&&details.height<=315;
        db.prepare('UPDATE media_jobs SET status=?,attempts=0,error=NULL,accessed=? WHERE entry_id=?').run(ready?'ready':'thumbnail_ready',Date.now(),entry.id);
        trace(entry,'thumbnail_ready',renderStarted,{totalSinceCommitMs:Date.now()-entry.created});if(ready){evict();trace(entry,'preview_ready',renderStarted,{totalSinceCommitMs:Date.now()-entry.created});}
      }else{
        const filename=viewerRecipe(mediaKind(entry)==='image').filename,viewer=join(work,filename);if(existsSync(viewer)){renameSync(viewer,join(final,filename));chmodSync(join(final,filename),0o600);if(filename===PHOTO_VIEWER.filename)rmSync(join(final,LEGACY_VIEWER.filename),{force:true});}else if(mediaKind(entry)!=='image'||!details.width||!details.height||details.width>420||details.height>315)throw new Error('Viewer preview was not generated.');
        db.prepare("UPDATE media_jobs SET status='ready',attempts=0,error=NULL,accessed=? WHERE entry_id=?").run(Date.now(),entry.id);evict();trace(entry,'preview_ready',renderStarted,{totalSinceCommitMs:Date.now()-entry.created});
      }
    }finally{rmSync(work,{recursive:true,force:true});}
  }
  function pump(){
    if(working||closing)return run;working=true;
    run=(async()=>{try{
      while(!closing){
        const entry=db.prepare("SELECT e.*,m.status AS job_status,m.attempts FROM media_jobs m JOIN entries e ON e.id=m.entry_id WHERE m.status IN ('pending','thumbnail_ready') AND m.attempts<3 AND m.next_attempt<=? AND e.deleted_at IS NULL ORDER BY CASE WHEN m.status='pending' THEN 0 ELSE 1 END,e.created LIMIT 1").get(Date.now());
        if(!entry)break;currentId=entry.id;currentStage=entry.job_status==='thumbnail_ready'?'viewer':'library';
        db.prepare("UPDATE media_jobs SET status='processing',error=NULL,attempts=attempts+1 WHERE entry_id=?").run(entry.id);
        try{await render(entry,currentStage);}catch(err){
          const partial=currentStage==='viewer';
          if(closing)db.prepare('UPDATE media_jobs SET status=? WHERE entry_id=?').run(partial?'thumbnail_ready':'pending',entry.id);
          else db.prepare('UPDATE media_jobs SET status=?,error=?,next_attempt=? WHERE entry_id=?').run(partial?'thumbnail_ready':entry.attempts>=2?'failed':'pending',err.message,Date.now()+30000*(entry.attempts+1),entry.id);
        }finally{currentId=null;currentStage=null;if(stale.delete(entry.id))refresh(entry.id);}
      }
    }finally{working=false;}})();return run;
  }
  const timer=setInterval(()=>void pump(),3000);timer.unref();setImmediate(()=>void pump());
  return {
    enqueue,
    retry(entry){
      if(!mediaKind(entry))throw Object.assign(Error('This file type has no preview.'),{status:415});
      const job=db.prepare('SELECT status FROM media_jobs WHERE entry_id=?').get(entry.id);
      if(currentId===entry.id||job?.status==='pending'||job?.status==='processing')throw Object.assign(Error('This preview is already queued or processing.'),{status:409});
      enqueue(entry,true);
    },
    info(entry){const job=db.prepare('SELECT status,error FROM media_jobs WHERE entry_id=?').get(entry.id);return {created:entry.created,modified:entry.modified,mime:entry.mime,kind:mediaKind(entry),status:job?.status||null,error:job?.error||null,canRetryPreview:job?.status==='failed'||(job?.status==='thumbnail_ready'&&!!job.error),captureTime:entry.capture_time,width:entry.media_width,height:entry.media_height,durationMs:entry.duration_ms,orientation:entry.orientation,codec:entry.codec,container:entry.container};},
    thumbnail(entry,variant){
      if(!['library','album','square','viewer','legacy-320','legacy-420','legacy-768'].includes(variant))throw Object.assign(new Error('Choose a Library, Album or viewer preview.'),{status:400});
      if(!mediaKind(entry))throw Object.assign(new Error('This file type has no preview.'),{status:415});
      const directory=join(cache,entry.id),legacySmall=existsSync(join(directory,'420.webp'))?join(directory,'420.webp'):join(directory,'320.webp'),small=existsSync(join(directory,'library-420.webp'))?join(directory,'library-420.webp'):legacySmall,reuseViewer=variant==='viewer'&&mediaKind(entry)==='image'&&entry.media_width>0&&entry.media_width<=420&&entry.media_height>0&&entry.media_height<=315,target=variant==='viewer'&&!reuseViewer?join(directory,viewerRecipe(mediaKind(entry)==='image').filename):variant==='legacy-768'?join(directory,'768.webp'):small,oldViewer=join(directory,LEGACY_VIEWER.filename),file=existsSync(target)?target:variant==='viewer'&&mediaKind(entry)==='image'&&existsSync(oldViewer)?oldViewer:variant==='viewer'&&existsSync(join(directory,'album-1024.webp'))?join(directory,'album-1024.webp'):small;
      if(variant==='viewer'&&!reuseViewer&&mediaKind(entry)==='image'&&!existsSync(target)&&existsSync(file)){
        const refreshed=db.prepare("UPDATE media_jobs SET status='thumbnail_ready',attempts=0,error=NULL,next_attempt=0 WHERE entry_id=? AND status='ready'").run(entry.id);if(refreshed.changes&&!working)setImmediate(()=>void pump());
      }
      if(existsSync(file)){const state=db.prepare('SELECT attempts,error FROM media_jobs WHERE entry_id=?').get(entry.id);db.prepare('UPDATE media_jobs SET accessed=? WHERE entry_id=?').run(Date.now(),entry.id);return {file,fallback:file!==target,fallbackFailed:variant==='viewer'&&!!state?.error&&state.attempts>=3};}
      const job=db.prepare('SELECT * FROM media_jobs WHERE entry_id=?').get(entry.id);
      if(!job||job.status==='evicted'||job.status==='ready')enqueue(entry,true);
      return {status:job?.status==='failed'?'failed':'pending',error:job?.error};
    },
    refresh(entry){refresh(entry.id);},
    remove(id){if(currentId===id)stopChild();rmSync(join(cache,id),{recursive:true,force:true});rmSync(join(edits,id),{recursive:true,force:true});},
    async close(){closing=true;clearInterval(timer);stopChild();await run;}
  };
}
