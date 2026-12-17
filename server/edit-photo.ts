import {guestObjectMarker,matchesGuestMarker} from './guest-object';
import {createReadStream} from 'node:fs';
import {mkdir,mkdtemp,rename,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {addAbortSignal,Readable} from 'node:stream';
import {maxEditorBytes,savePhotoCopy,supportsPhotoEdit} from '../media-container/photo-edit/library-copy';
import {changesGeometry,editFileName,editFilePattern,isOriginal,parseInPlace,storedRecipe} from '../media-container/photo-edit/in-place';
import {boundedSource} from '../media-container/processor';
import {isRawEntry} from '../media-container/media-types';

const missingOriginal=()=>Object.assign(Error('File bytes are unavailable.'),{status:404});

function editorObjectMarker(entry,storage){
  if(!entry.connector_id||entry.object_key===storage.objectKey(entry.connector_id,entry.id))return null;
  const leaf=entry.object_key?.split('/').at(-1);
  if(entry.uploader_kind==='guest'&&leaf&&entry.object_key===storage.objectKey(entry.connector_id,leaf)){
    const marker=guestObjectMarker(entry.id,entry.object_key);
    if(marker)return marker;
  }
  throw missingOriginal();
}

export async function verifyEditorOriginal(entry,storage){
  const marker=editorObjectMarker(entry,storage);
  if(!marker)return;
  const object=await storage.multipart(entry.connector_id,'head',entry.object_key,entry.version_id);
  if(!matchesGuestMarker(object,marker)||object.ContentLength!==entry.size)throw missingOriginal();
}

export async function readConnectorPhoto(storage,entry,destination:string,signal=AbortSignal.timeout(60000)){
  const marker=entry.uploader_kind==='guest'?editorObjectMarker(entry,storage):null;
  const remote=await storage.get(entry,undefined,signal);
  if(marker&&!matchesGuestMarker(remote,marker)){remote.Body.destroy();throw missingOriginal();}
  const body=Readable.toWeb(addAbortSignal(signal,remote.Body)) as ReadableStream;
  const bytes=await boundedSource(new Response(body),destination,entry.size);
  if(bytes!==entry.size)throw Object.assign(Error('The original changed. Reopen the photo.'),{status:409});
}

let rendering=false;
// Renders the original with a recipe into a private temporary directory, or with no recipe prepares the picture
// the editor works on for a camera RAW. One runs at a time; `signal` stops it early when nobody is waiting.
async function renderOriginal(entry,recipe,storage,blobs,signal?:AbortSignal){
  if(rendering)throw Object.assign(Error('Another photo is processing. Try again shortly.'),{status:429});
  rendering=true;
  const directory=await mkdtemp(join(tmpdir(),'openbacky-photo-'));
  try{
    let input=join(blobs,entry.id);
    if(entry.connector_id){
      input=join(directory,'source');
      await readConnectorPhoto(storage,entry,input);
    }else if(Bun.file(input).size!==entry.size)throw Object.assign(Error('Original photo unavailable.'),{status:404});
    const output=join(directory,'copy'),raw=isRawEntry(entry);
    const child=Bun.spawn([process.execPath,fileURLToPath(new URL('./edit-photo-worker.ts',import.meta.url)),input,output,recipe?raw?'raw':'photo':'raw-source'],{
      stdin:new Blob([JSON.stringify(recipe)]),stdout:'ignore',stderr:'ignore',env:{PATH:process.env.PATH,LANG:'C'}
    });
    // Decoding a camera RAW can take as long as the edit itself.
    const timer=setTimeout(()=>child.kill('SIGKILL'),raw?180000:90000),stop=()=>child.kill('SIGKILL');
    signal?.addEventListener('abort',stop,{once:true});
    try{if(await child.exited!==0)return {directory,status:422};}finally{clearTimeout(timer);signal?.removeEventListener('abort',stop);}
    const file=Bun.file(output),png=new Uint8Array(await file.slice(0,1).arrayBuffer())[0]===137;
    return {directory,output,size:file.size,mime:png?'image/png':'image/jpeg',status:200};
  }catch(error){await rm(directory,{recursive:true,force:true});throw error;}
  finally{rendering=false;}
}

// A camera RAW opened in the editor: the picture it edits (see rawEditSource), streamed and then removed.
// A saved copy is rendered from the same picture.
export async function sendRawSource(res,entry,storage,blobs){
  if(entry.kind!=='file'||!isRawEntry(entry))throw Object.assign(Error('Only camera RAW photos are prepared for editing.'),{status:415});
  if(entry.size<=0||entry.size>maxEditorBytes)throw Object.assign(Error('Choose a photo up to 256 MB.'),{status:413});
  // Closing the editor before the picture is ready stops the decode and frees the one-at-a-time slot.
  const left=new AbortController(),leave=()=>left.abort();res.once('close',leave);
  let result;
  try{result=await renderOriginal(entry,null,storage,blobs,left.signal);}finally{res.off('close',leave);}
  const cleanup=()=>void rm(result.directory,{recursive:true,force:true});
  if(left.signal.aborted||res.destroyed){cleanup();return;}
  if(result.status!==200){cleanup();throw Object.assign(Error('Could not open this RAW photo.'),{status:422});}
  res.writeHead(200,{'Content-Type':'image/jpeg','Content-Length':result.size,'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'});
  const stream=createReadStream(result.output!);
  stream.on('error',()=>res.destroy());res.on('close',()=>{stream.destroy();cleanup();});stream.pipe(res);
}

export async function saveLibraryPhoto({req,entry,data,uploads,storage,blobs,check}){
  let directory='';
  const handle=(id,method,action='',bytes?,headers={})=>{
    const part=Object.assign(Readable.from(bytes?[bytes]:[]),{method,headers:{...req.headers,...headers}});
    return uploads.handle(part,id,entry.owner,action,entry.owner);
  };
  try{return await savePhotoCopy(entry,data,{
    check,find:async id=>{const session=uploads.lookup(id);return session?.owner===entry.owner?session:null;},
    begin:value=>uploads.create(entry.owner,entry.owner,value),
    part:(id,offset,bytes,checksum)=>handle(id,'PATCH','',bytes,{'upload-offset':offset,'upload-checksum':checksum,'content-length':bytes.length}),
    complete:id=>handle(id,'POST','/complete'),
    discard:id=>handle(id,'DELETE'),
    render:async recipe=>{
      const result=await renderOriginal(entry,recipe,storage,blobs);directory=result.directory;
      if(result.status!==200)return new Response(null,{status:result.status});
      return new Response(Bun.file(result.output!),{headers:{'Content-Type':result.mime!,'Content-Length':String(result.size)}});
    }
  });}finally{if(directory)await rm(directory,{recursive:true,force:true});}
}

// Edit in place (self-hosted). The rendition lives at <edits>/<entry id>/<file>, beside nothing the
// orphan sweeps of blobs/ or the evictable thumbnail cache touch. The row is updated only if the photo
// and its current edit are unchanged since the render began; the previous rendition is removed after.
export function editPath(edits:string,key:string|null|undefined){
  if(!key)return null;
  const [id,name,extra]=key.split('/');
  return extra===undefined&&/^[a-f0-9-]{36}$/.test(id)&&editFilePattern.test(name||'')?join(edits,id,name):null;
}
export async function saveInPlace({entry,data,storage,blobs,edits,db,check,quota,refresh}){
  const input=parseInPlace(data);
  if(entry.kind!=='file'||!supportsPhotoEdit(entry.mime))throw Object.assign(Error('Choose a JPEG or PNG photo.'),{status:415});
  if(entry.modified!==input.modified)throw Object.assign(Error('The original changed. Reopen it to edit the latest version.'),{status:409});
  if(entry.size<=0||entry.size>maxEditorBytes)throw Object.assign(Error('Choose a photo up to 256 MB.'),{status:413});
  if(isOriginal(input.recipe))return revertInPlace({entry,edits,db,refresh});
  const text=JSON.stringify(input.recipe);
  if(entry.edit_key&&entry.edit_recipe===text&&editPath(edits,entry.edit_key))return entry;
  const result=await renderOriginal(entry,input.recipe,storage,blobs);
  try{
    if(result.status!==200)throw Object.assign(Error('Could not edit this image.'),{status:422});
    await check();
    quota(result.size-(Number(entry.edit_size)||0));
    const name=editFileName(result.mime!),key=entry.id+'/'+name,target=join(edits,entry.id,name);
    await mkdir(join(edits,entry.id),{recursive:true,mode:0o700});
    await rename(result.output!,target);
    const focal=changesGeometry(input.recipe)!==changesGeometry(storedRecipe(entry.edit_recipe))||changesGeometry(input.recipe);
    const updated=db.prepare(`UPDATE entries SET edit_recipe=?,edit_key=?,edit_size=?,edit_mime=?,edited=?${focal?',focal_manual=0':''} WHERE id=? AND modified=? AND size=? AND edit_key IS ? AND deleted_at IS NULL`)
      .run(text,key,result.size,result.mime,Date.now(),entry.id,entry.modified,entry.size,entry.edit_key??null);
    if(!updated.changes){await rm(target,{force:true});throw Object.assign(Error('The photo changed while saving. Reopen it and try again.'),{status:409});}
    const previous=editPath(edits,entry.edit_key);if(previous)await rm(previous,{force:true});
    refresh(entry.id);
    return db.prepare('SELECT * FROM entries WHERE id=?').get(entry.id);
  }finally{await rm(result.directory,{recursive:true,force:true});}
}
// An edited version can always be rebuilt from the original and its recipe (after restoring a
// backup made before edits/ was included, or a lost file). Returns the updated row, or null.
export async function rebuildEdit({entry,storage,blobs,edits,db,refresh}){
  const recipe=storedRecipe(entry.edit_recipe);
  if(!recipe||entry.kind!=='file')return null;
  const result=await renderOriginal(entry,recipe,storage,blobs);
  try{
    if(result.status!==200)return null;
    const name=editFileName(result.mime!),key=entry.id+'/'+name,target=join(edits,entry.id,name);
    await mkdir(join(edits,entry.id),{recursive:true,mode:0o700});await rename(result.output!,target);
    const updated=db.prepare('UPDATE entries SET edit_key=?,edit_size=?,edit_mime=? WHERE id=? AND edit_key IS ? AND edit_recipe IS ? AND deleted_at IS NULL').run(key,result.size,result.mime,entry.id,entry.edit_key??null,entry.edit_recipe);
    if(!updated.changes){await rm(target,{force:true});return null;}
    refresh(entry.id);
    return db.prepare('SELECT * FROM entries WHERE id=?').get(entry.id);
  }finally{await rm(result.directory,{recursive:true,force:true});}
}
export async function revertInPlace({entry,edits,db,refresh}){
  if(!entry.edit_key&&!entry.edit_recipe)return entry;
  const focal=changesGeometry(storedRecipe(entry.edit_recipe));
  db.prepare(`UPDATE entries SET edit_recipe=NULL,edit_key=NULL,edit_size=NULL,edit_mime=NULL,edited=NULL${focal?',focal_manual=0':''} WHERE id=?`).run(entry.id);
  const previous=editPath(edits,entry.edit_key);if(previous)await rm(previous,{force:true});
  refresh(entry.id);
  return db.prepare('SELECT * FROM entries WHERE id=?').get(entry.id);
}
