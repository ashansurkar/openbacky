import type {SyncStatus,UploadJobSummary,NativeDownload} from './native-sync-contract';
export type WhaleState='transferring'|'up-to-date'|'waiting'|'attention'|'idle';
export type BrowserTransfer={id:string;name:string;mime?:string;progress:number;status:'queued'|'uploading'|'done'|'error'|'cancelled';message:string;previewUrl?:string;canOverwrite?:boolean;cancel?:()=>void};
export const pendingJobStates=['DISCOVERED','QUEUED','WAITING_CONSTRAINTS','BLOCKED_PERMISSION','BLOCKED_AUTH','NEEDS_DESTINATION','CREATING_SESSION','UPLOADING_PARTS','COMPLETING','FAILED_RETRYABLE','FAILED_PERMANENT'] as const;
export function transferPercent(confirmed:number,total:number,complete=false){return complete?100:total>0?Math.min(99,Math.max(0,Math.floor(confirmed/total*100))):null;}
export function whaleStatus(uploads:BrowserTransfer[],sync:SyncStatus|null,downloads:NativeDownload[],online=true,loadError=false):{state:WhaleState;label:string}{
  const counts=sync?.counts;
  if(loadError||uploads.some(t=>t.status==='error')||downloads.some(t=>t.state==='failed')||(sync?.enrolled&&(!!counts?.blocked||!!counts?.failed||sync.stopped)))return {state:'attention',label:'Transfers need attention'};
  if((online&&uploads.some(t=>t.status==='uploading'))||downloads.some(t=>t.state==='running')||(sync?.enrolled&&!sync.settings.paused&&!sync.stopped&&!!counts?.active))return {state:'transferring',label:'Transferring files'};
  if(uploads.some(t=>t.status==='queued'||t.status==='uploading')||downloads.some(t=>t.state==='queued'||t.state==='waiting')||(sync?.enrolled&&(!!counts?.queued||!!counts?.waiting||!!counts?.active)))return {state:'waiting',label:online?'Transfers waiting':'Transfers waiting for connection'};
  // A browser has no device backup inventory; never claim the whole phone is backed up.
  if(sync?.enrolled&&sync.settings.enabled&&!sync.settings.paused&&!sync.stopped&&sync.lastRunAt)return {state:'up-to-date',label:'Backup is up to date'};
  if(uploads.some(t=>t.status==='done')||downloads.some(t=>t.state==='complete')||!!counts?.complete)return {state:'up-to-date',label:'Transfers complete'};
  return {state:'idle',label:'No active transfers'};
}
export function nativeJobLabel(job:UploadJobSummary,paused=false){
  if(job.errorCode)return 'Needs attention';
  switch(job.state){
    case 'COMPLETING':return 'Saving…';
    case 'UPLOADING_PARTS':return paused?'Pausing…':`${transferPercent(job.confirmedOffset,job.size)??0}% uploaded`;
    case 'CREATING_SESSION':return paused?'Paused':'Preparing…';
    case 'WAITING_CONSTRAINTS':return paused?'Paused':'Waiting for device conditions';
    case 'FAILED_RETRYABLE':return 'Waiting to retry';
    case 'FAILED_PERMANENT':return 'Could not upload';
    case 'BLOCKED_AUTH':return 'Reconnect this device';
    case 'BLOCKED_PERMISSION':return 'Photo access required';
    case 'NEEDS_DESTINATION':return 'Choose a backup folder';
    default:return paused?'Paused':'Queued';
  }
}
export type StatusLineTone='idle'|'active'|'waiting'|'attention';
/** The header's upload status line. It speaks only while something is moving or needs attention. */
export function statusLine(uploads:BrowserTransfer[],sync:SyncStatus|null,downloads:NativeDownload[],online=true,loadError=false):{tone:StatusLineTone;text:string;label:string;progress:number|null}{
  const whale=whaleStatus(uploads,sync,downloads,online,loadError),counts=sync?.enrolled?sync.counts:null;
  if(whale.state==='attention'){
    const failed=uploads.filter(t=>t.status==='error').length+downloads.filter(t=>t.state==='failed').length+(counts?counts.failed+counts.blocked:0);
    return {tone:'attention',text:failed?`${failed} failed`:'Needs attention',label:whale.label,progress:null};
  }
  if(whale.state==='transferring'||whale.state==='waiting'){
    const batch=uploads.filter(t=>t.status!=='cancelled'),progress=sync?.enrolled?sync.uploadProgress:undefined;
    const waiting=whale.state==='waiting';
    if(batch.some(t=>t.status==='uploading'||t.status==='queued')){
      const done=batch.filter(t=>t.status==='done').length,moving=batch.filter(t=>t.status==='uploading').reduce((sum,t)=>sum+Math.min(99,t.progress)/100,0);
      return {tone:waiting?'waiting':'active',text:waiting&&!online?'Waiting for connection':`Uploading ${Math.min(done+1,batch.length)} of ${batch.length}`,label:whale.label,progress:(done+moving)/batch.length};
    }
    if(progress&&progress.totalFiles>0){
      const done=Math.min(progress.counts.complete,progress.totalFiles);
      return {tone:waiting?'waiting':'active',text:waiting?(sync?.settings.paused?'Backup paused':'Backup waiting'):`Backing up ${Math.min(done+1,progress.totalFiles)} of ${progress.totalFiles}`,label:whale.label,progress:progress.totalBytes>0?Math.min(1,progress.confirmedBytes/progress.totalBytes):done/progress.totalFiles};
    }
    const files=downloads.filter(t=>t.state!=='complete'&&t.state!=='failed').length;
    if(files&&!counts?.active&&!counts?.queued&&!counts?.waiting)return {tone:waiting?'waiting':'active',text:waiting?'Download waiting':`Downloading ${files}`,label:whale.label,progress:null};
    const pending=counts?counts.queued+counts.active+counts.waiting:0;
    return {tone:waiting?'waiting':'active',text:waiting?(sync?.settings.paused?'Backup paused':online?`${pending||''} waiting`.trim():'Waiting for connection'):`Backing up ${pending}`,label:whale.label,progress:null};
  }
  // Finished transfers need no words: the header returns to its Transfers icon and the label keeps the outcome.
  return {tone:'idle',text:'Transfers',label:whale.label,progress:null};
}
