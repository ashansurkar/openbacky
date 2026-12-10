// Saves a finished card into an album through the same upload sessions as Add to album: a fresh
// session, parts checked by SHA-256 (direct to storage where the album's location allows it), then the
// idempotent completion. A card is one small generated file, so there is nothing to resume.
import {resource} from '../api';
import {randomUuid} from '../diagnostic-id';
import {sha256Hex} from '../sha256';
import {uploadPart,type UploadSession} from '../direct-upload';
import {fetchUploadChunk} from '../upload-retry';
import {finishUpload} from '../upload-finish';

export async function uploadCardToAlbum(file:File,destination:{albumId:string}|{albumShareId:string}){
  const controller=new AbortController();
  const request=async(path:string,method='GET',body?:BodyInit,headers:Record<string,string>={})=>{
    const send=()=>fetch(resource(path),{method,headers:{'X-Openbacky':'1',...headers},body,signal:controller.signal});
    const response=method==='PATCH'?await fetchUploadChunk(send,{signal:controller.signal}):await send();
    const data=await response.json().catch(()=>({}));
    if(!response.ok)throw Error(data.error||'Could not save the card.');
    return data;
  };
  let session:UploadSession=await request('/uploads','POST',JSON.stringify({...destination,notificationBatchId:randomUuid(),id:randomUuid(),name:file.name,size:file.size,mime:file.type}),{'Content-Type':'application/json'});
  while(session.offset<file.size){
    const chunk=file.slice(session.offset,session.offset+session.partSize);
    session=await uploadPart(session,'/uploads',chunk,await sha256Hex(chunk),request,controller.signal,()=>{});
  }
  return finishUpload('/uploads',session.id,{signal:controller.signal});
}
