<script lang="ts">
 import AlbumPersonalCopyOption from './AlbumPersonalCopyOption.svelte';
 import {onDestroy,onMount} from 'svelte';
 import {api,resource,bytes} from './api';
 import {sha256Hex} from './sha256';
 import {randomUuid} from './diagnostic-id';
 import {activeUploadIds,finishReceivedUploads,finishUpload,type PendingUpload} from './upload-finish';
 import {Upload,X} from '@lucide/svelte';
 import {collectionUploads,recordFinishedUploads,updateCollectionTransfer} from './upload-activity.svelte';
 import {fetchUploadChunk} from './upload-retry';
 import {uploadPart} from './direct-upload';
 import {mediaTrace} from './media-trace';
 import {nativeAlbumUploadCapabilities,nativeCaughtMessage,NativeSync,pickedUploadMessage} from './native-sync';
 export let destination:{albumId?:string;albumShareId?:string;folderShareId?:string;parent?:string};
 export let onComplete:()=>void;
 export let onQueued:((message:string)=>void)|undefined=undefined;
 export let label='Upload to collection';
 export let accept:string|undefined=undefined;
 export let apiBase='/uploads';
 export let beforeUpload:(()=>Promise<void>)|undefined=undefined;
 export let primary=false;
 export let offerPersonalCopy=false;
 let alsoSaveToMyStorage=false,nativePersonalCopy=false;
 $: saveCopy=offerPersonalCopy&&alsoSaveToMyStorage;
 $: useNative=nativeAlbum&&(!saveCopy||nativePersonalCopy);
 let input:HTMLInputElement,busy=false,error='',progress='',controller:AbortController|null=null;
 let currentTransfer='',batchIds:string[]=[],activeSession='',nativeAlbum=false;
 const albumTarget=()=>apiBase==='/uploads'&&!destination.folderShareId&&!destination.parent&&!!destination.albumId!==!!destination.albumShareId;
 async function pickNative(){busy=true;error='';progress='';
  try{await beforeUpload?.();const result=await NativeSync.pickUploads({destination:{connectorId:null,parentId:null,...(destination.albumShareId?{albumShareId:destination.albumShareId}:{albumId:destination.albumId})},...(saveCopy?{alsoSaveToMyStorage:true}:{}),mimeTypes:['image/*','video/*'],picker:'photos'});
   if(result.code==='DEVICE_AUTH_REQUIRED'){nativeAlbum=false;input.click();return;}
   const message=pickedUploadMessage(result);if(result.accepted&&onQueued)onQueued(message);else progress=message;
  }catch(reason){error=nativeCaughtMessage(reason,'Those files could not be queued.');}finally{busy=false;}
 }
 const sameDestination=(item:PendingUpload)=>(destination.albumShareId?item.albumShareId===destination.albumShareId:!item.albumShareId&&(item.albumId||undefined)===destination.albumId)&&(item.folderShareId||undefined)===destination.folderShareId&&(!destination.parent||item.parent===destination.parent);
 const sha=sha256Hex;
 async function upload(event:Event){await start([...(event.currentTarget as HTMLInputElement).files||[]]);}
 /** Uploads files dropped on the page through the same path as the button. False while another batch is running. */
 export function uploadFiles(files:File[]){if(busy||!files.length)return false;void start(files);return true;}
 async function start(files:File[]){if(!files.length||busy)return;busy=true;collectionUploads.count++;error='';const personalCopy=saveCopy,notificationBatchId=randomUuid();const uploadController=new AbortController();controller=uploadController;batchIds=files.map(()=>randomUuid());currentTransfer=batchIds[0]||'';collectionUploads.items=[...collectionUploads.items,...files.map((file,index)=>({id:batchIds[index],name:file.name,mime:file.type,progress:0,status:'queued' as const,message:'Queued for collection upload',cancel:()=>uploadController.abort()}))];
  try{await beforeUpload?.();for(const [index,file] of files.entries()){
    currentTransfer=batchIds[index];if(uploadController.signal.aborted)throw Error('Upload paused.');updateCollectionTransfer(currentTransfer,{status:'uploading',message:'Preparing…'});
    const sessions=(await api(apiBase)).uploads,existing=sessions.find((item:any)=>item.canResume!==false&&item.name===file.name&&item.size===file.size&&sameDestination(item));
    if(existing&&!!existing.alsoSaveToMyStorage!==personalCopy)throw Error('This unfinished upload has “Also save to my storage” '+(existing.alsoSaveToMyStorage?'on':'off')+'. Match that setting to resume.');
    let session=existing?await api(apiBase+'/'+existing.id):await api(apiBase,'POST',{...destination,...(personalCopy?{alsoSaveToMyStorage:true}:{}),notificationBatchId,id:randomUuid(),name:file.name,size:file.size,mime:file.type});
    if(personalCopy&&!session.alsoSaveToMyStorage){if(!existing)await api(apiBase+'/'+session.id,'DELETE');throw Error('Update the openBacky server to save a personal copy.');}
    activeUploadIds.delete(activeSession);activeSession=session.id;activeUploadIds.add(activeSession);mediaTrace(session.id,'upload_started',{bytes:file.size,kind:file.type.startsWith('video/')?'video':file.type.startsWith('image/')?'image':'other'});
    updateCollectionTransfer(currentTransfer,{progress:file.size?Math.floor(session.offset/file.size*100):0});
    const resumeStarted=performance.now();for(const part of session.parts||[])if(await sha(file.slice(part.offset,part.offset+part.size))!==part.digest)throw Error('This is a different file. Reselect the original file to resume.');mediaTrace(session.id,'upload_resume_verified',{hashMs:Math.round(performance.now()-resumeStarted)});
    const request=async(path:string,method='GET',body?:BodyInit,headers:Record<string,string>={})=>{const started=performance.now(),send=()=>fetch(resource(path),{method,headers:{'X-Openbacky':'1','X-Openbacky-Trace':session.id,...headers},body,signal:uploadController.signal}),response=method==='PATCH'?await fetchUploadChunk(send,{signal:uploadController.signal,onRetry:({attempt,delayMs,status})=>mediaTrace(session.id,'upload_retry_scheduled',{attempt,delayMs,status:status||0})}):await send(),data=await response.json();mediaTrace(session.id,method==='PATCH'?'chunk_stored':'upload_control',{requestMs:Math.round(performance.now()-started),status:response.status,...(method==='PATCH'?{offset:Number(data.offset||0)}:{})});if(!response.ok)throw Error(data.error||'Upload failed.');return data;};
    while(session.offset<file.size){if(uploadController.signal.aborted)throw Error('Upload paused. Reselect the original file here to resume.');progress=file.name+' · preparing secure upload';const chunk=file.slice(session.offset,session.offset+session.partSize),hashStarted=performance.now(),checksum=await sha(chunk);mediaTrace(session.id,'chunk_hashed',{hashMs:Math.round(performance.now()-hashStarted),bytes:chunk.size});session=await uploadPart(session,apiBase,chunk,checksum,request,uploadController.signal,(event,detail)=>{mediaTrace(session.id,event,detail);if(event==='direct_upload_started')progress=file.name+' · uploading directly to storage';if(event==='direct_upload_bypassed'||event==='direct_upload_fallback'||event==='relay_upload_started')progress=file.name+' · uploading through openBacky';});updateCollectionTransfer(currentTransfer,{progress:file.size?Math.floor(session.offset/file.size*100):0,message:bytes(session.offset)+' of '+bytes(file.size)});}
    if(uploadController.signal.aborted)throw Error('Upload paused. Reselect the original file here to resume.');progress=file.name+' · saving to cloud storage';updateCollectionTransfer(currentTransfer,{message:'Saving…'});const completeStarted=performance.now();await finishUpload(apiBase,session.id,{signal:uploadController.signal});mediaTrace(session.id,'upload_committed',{requestMs:Math.round(performance.now()-completeStarted)});progress=file.name+' uploaded.';updateCollectionTransfer(currentTransfer,{status:'done',progress:100,message:personalCopy?'Album upload complete · personal copy queued':'Uploaded',cancel:undefined});
   }onComplete();
   }catch(reason){if(activeSession)mediaTrace(activeSession,uploadController.signal.aborted?'upload_paused':'upload_failed');error=controller?.signal.aborted?'Upload paused. Reselect the original file here to resume.':(reason as Error).message+' Reselect the original file to retry.';if(currentTransfer)updateCollectionTransfer(currentTransfer,{status:uploadController.signal.aborted?'cancelled':'error',message:error,cancel:undefined});collectionUploads.items=collectionUploads.items.map(t=>batchIds.includes(t.id)&&t.status==='queued'?{...t,status:'cancelled',message:'Reselect this file in the collection to upload.',cancel:undefined}:t);
 }finally{busy=false;collectionUploads.count--;if(input)input.value='';controller=null;activeUploadIds.delete(activeSession);activeSession='';}
 }
 onMount(()=>{if(albumTarget())void nativeAlbumUploadCapabilities().then(capabilities=>{nativeAlbum=!!capabilities;nativePersonalCopy=!!capabilities?.albumPersonalCopy;});void finishReceivedUploads(apiBase,sameDestination).then(done=>{if(!done.length)return;recordFinishedUploads(done);progress=done.length===1?done[0].name+' finished saving.':done.length+' unfinished uploads finished saving.';onComplete();}).catch(()=>{});});
 onDestroy(()=>{controller?.abort();activeUploadIds.delete(activeSession);});
</script>
<div class="collection-upload">{#if offerPersonalCopy}<AlbumPersonalCopyOption bind:checked={alsoSaveToMyStorage} disabled={busy}/>{/if}<input class="hidden-input" type="file" multiple {accept} bind:this={input} onchange={upload}/><button class:primary class:secondary={!primary} disabled={busy} onclick={()=>useNative?void pickNative():input.click()}><Upload size={17}/>{busy?'Uploading…':label}</button>{#if busy&&!useNative}<button class="secondary small" onclick={()=>controller?.abort()}><X size={16}/>Pause</button>{/if}{#if progress}<p role="status">{progress}</p>{/if}{#if error}<p class="error" role="alert">{error}</p>{/if}</div>
<style>.collection-upload{display:flex;align-items:center;flex-wrap:wrap;gap:8px}.collection-upload>p{flex-basis:100%;font-size:.8rem;overflow-wrap:anywhere}.collection-upload .hidden-input{display:none}</style>
