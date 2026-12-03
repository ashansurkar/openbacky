/** What the Backup tracking card shows, derived only from confirmed native counts. Queued or active work never counts as done. */
import type {MediaKind,SyncStatus,UploadJobSummary,UploadProgress} from './native-sync-contract';
import {nextSamples,type MatchSample} from './matching-eta';
import {transferPercent} from './transfer-state';

export type StepId='found'|'uploading'|'safe';
export type StepState='done'|'current'|'todo';
export type TrackingMode='setup'|'other-account'|'permission'|'auth'|'paused'|'failed'|'waiting'|'uploading'|'safe'|'idle';
export type TrackingStep={id:StepId;label:string;state:StepState;detail:string};
export type Tracking={mode:TrackingMode;complete:number;total:number;percent:number|null;pending:number;steps:TrackingStep[]};
export type TrackingInput={status:SyncStatus|null;configured:boolean;otherAccount?:boolean;accessMissing?:boolean;waiting?:boolean};

export function pendingJobs(status:SyncStatus|null){
  const counts=status?.counts;
  return counts?counts.queued+counts.active+counts.waiting+counts.blocked+counts.failed:0;
}

/** The current batch: the native batch totals when the app reports them, otherwise confirmed completions plus unfinished jobs. */
export function batchCounts(status:SyncStatus|null):{complete:number;total:number;progress:UploadProgress|null}{
  const progress=status?.uploadProgress&&status.uploadProgress.totalFiles>0?status.uploadProgress:null;
  if(progress)return {complete:Math.max(0,Math.min(progress.totalFiles,progress.counts.complete)),total:progress.totalFiles,progress};
  const pending=pendingJobs(status);
  return pending?{complete:0,total:pending,progress:null}:{complete:0,total:0,progress:null};
}

export function backupTracking({status,configured,otherAccount=false,accessMissing=false,waiting=false}:TrackingInput):Tracking{
  const {complete,total,progress}=batchCounts(status),pending=pendingJobs(status),counts=status?.counts;
  const error=status?.lastErrorCode||'';
  const mode:TrackingMode=
    !configured&&!total&&!pending?'setup':
    otherAccount?'other-account':
    /PERMISSION/.test(error)&&!error.startsWith('PUSH_')||accessMissing&&configured?'permission':
    /AUTH|REVOKED|EXPIRED/.test(error)?'auth':
    status?.settings.paused&&pending?'paused':
    counts?.failed&&!counts.active&&!counts.queued?'failed':
    pending&&!counts?.active&&(waiting||counts?.waiting||counts?.blocked)?'waiting':
    pending?'uploading':
    total&&complete===total?'safe':'idle';
  const safe=mode==='safe';
  const steps:TrackingStep[]=[
    {id:'found',label:'Found on phone',state:total?'done':mode==='idle'||mode==='setup'?'todo':'current',detail:total?`${total.toLocaleString()} new`:''},
    {id:'uploading',label:'Uploading',state:total&&complete>=total?'done':total?'current':'todo',detail:total?`${complete.toLocaleString()} of ${total.toLocaleString()}`:''},
    {id:'safe',label:'Safe in openBacky',state:safe?'done':'todo',detail:safe?'Done':total?`${(total-complete).toLocaleString()} to go`:''},
  ];
  const percent=progress?transferPercent(progress.confirmedBytes,progress.totalBytes,complete===total&&!pending):total?transferPercent(complete,total,safe):null;
  return {mode,complete,total,percent,pending,steps};
}

/** Byte samples for the time-left estimate; a new batch starts over, like a restarted matching check. */
export function uploadSamples(samples:MatchSample[],progress:UploadProgress&{batchId?:string|null}|undefined,previous:{batch:string|null;total:number},at=Date.now()){
  if(!progress||!progress.totalBytes)return {samples:[] as MatchSample[],key:{batch:null,total:0}};
  const batch=progress.batchId??null,key={batch,total:progress.totalBytes};
  return {samples:nextSamples(batch===previous.batch?samples:[],progress.confirmedBytes,progress.totalBytes,batch===previous.batch?previous.total:-1,at),key};
}

export type Arrival={id:string;entryId:string;kind:'image'|'video'|'file';name:string;at:number};
export type ArrivalDay={key:string;label:string;count:number;photos:number;videos:number;last:number};

function dayKey(at:number){const day=new Date(at);return day.getFullYear()+'-'+(day.getMonth()+1)+'-'+day.getDate();}
function startOfDay(at:number){const day=new Date(at);day.setHours(0,0,0,0);return day.getTime();}

/**
 * Completed uploads with a library entry, split into today (newest first) and earlier days.
 * Older Android apps ignore `updatedAfter`, so the day filter runs here too; jobs without a time are left out.
 */
export function arrivalGroups(jobs:UploadJobSummary[],now=Date.now(),days=7):{today:Arrival[];history:ArrivalDay[]}{
  const today=startOfDay(now),from=today-days*86_400_000,yesterday=today-86_400_000;
  const done=jobs.filter(job=>job.state==='COMPLETE'&&job.entryId&&typeof job.updatedAt==='number'&&job.updatedAt>=from&&job.updatedAt<=now+60_000)
    .sort((a,b)=>b.updatedAt!-a.updatedAt!||a.id.localeCompare(b.id));
  const kind=(job:UploadJobSummary)=>job.mime?.startsWith('video/')?'video' as const:job.mime?.startsWith('image/')?'image' as const:'file' as const;
  const arrivals=done.filter(job=>job.updatedAt!>=today).map(job=>({id:job.id,entryId:job.entryId!,kind:kind(job),name:job.name?.trim()||'',at:job.updatedAt!}));
  const history=new Map<string,ArrivalDay>();
  for(const job of done){
    if(job.updatedAt!>=today)continue;
    const key=dayKey(job.updatedAt!);
    const day=history.get(key)??{key,label:job.updatedAt!>=yesterday?'Yesterday':new Date(job.updatedAt!).toLocaleDateString(undefined,{weekday:'long',day:'numeric',month:'short'}),count:0,photos:0,videos:0,last:job.updatedAt!};
    day.count++;if(kind(job)==='image')day.photos++;else if(kind(job)==='video')day.videos++;
    history.set(key,day);
  }
  return {today:arrivals,history:[...history.values()]};
}

export function arrivalSummary(day:Pick<ArrivalDay,'count'|'photos'|'videos'>){
  const other=day.count-day.photos-day.videos;
  if(!other&&!day.videos)return `${day.photos.toLocaleString()} photo${day.photos===1?'':'s'}`;
  if(!other&&!day.photos)return `${day.videos.toLocaleString()} video${day.videos===1?'':'s'}`;
  return `${day.count.toLocaleString()} item${day.count===1?'':'s'}`;
}

/** The noun in "3 of 8 photos", from the media types being backed up. */
export function batchNoun(total:number,kinds:MediaKind[]){
  const one=total===1,images=kinds.includes('image'),videos=kinds.includes('video'),documents=kinds.includes('document');
  if(documents||!images&&!videos)return one?'item':'items';
  if(images&&videos)return one?'photo or video':'photos and videos';
  return images?(one?'photo':'photos'):(one?'video':'videos');
}
