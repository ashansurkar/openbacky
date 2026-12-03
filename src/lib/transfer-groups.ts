import {EMPTY_COUNTS,type UploadJobSummary,type SyncCounts,type PickedUploadDestination,type UploadBatchProgress,type UploadProgress} from './native-sync-contract';
import {transferPercent} from './transfer-state';

export type TransferGroup={key:string;source:string;destination:PickedUploadDestination|null;picked:boolean;counts:SyncCounts;size:number;offset:number;pending:number;percent:number|null;progress:UploadProgress};
export function transferGroups(jobs:UploadJobSummary[],batch?:UploadBatchProgress){
  if(batch)return batch.groups.map(item=>{
    const picked=item.source==='picked',target=item.destination;
    return {key:JSON.stringify([picked,item.sourceFolder?.id??null,target?.connectorId??null,target?.parentId??null,target?.albumId??null,target?.albumShareId??null,!!target]),
      source:item.sourceFolder?.name||(picked?'Selected phone files':'Phone photos'),destination:target,picked,counts:item.counts,
      size:item.totalBytes,offset:item.confirmedBytes,pending:item.totalFiles-item.counts.complete,
      percent:transferPercent(item.confirmedBytes,item.totalBytes,item.totalFiles>0&&item.counts.complete===item.totalFiles),progress:item};
  });
  const groups=new Map<string,TransferGroup>();
  const unique=new Map<string,UploadJobSummary>();
  for(const job of jobs)if(unique.get(job.id)?.state!=='COMPLETE')unique.set(job.id,job);
  for(const job of unique.values()){
    if(job.state==='CANCELLED')continue;
    const picked=job.source==='picked',target=job.destination??null;
    const key=JSON.stringify([picked,job.sourceFolder?.id??null,target?.connectorId??null,target?.parentId??null,target?.albumId??null,target?.albumShareId??null,!!target]);
    let group=groups.get(key);
    if(!group){group={key,source:job.sourceFolder?.name||(picked?'Selected phone files':'Phone photos'),destination:target,picked,counts:{...EMPTY_COUNTS},size:0,offset:0,pending:0,percent:null,progress:{counts:{...EMPTY_COUNTS},totalFiles:0,confirmedBytes:0,totalBytes:0}};groups.set(key,group);}
    group.size+=job.size;group.offset+=job.state==='COMPLETE'?job.size:Math.max(0,Math.min(job.size,job.confirmedOffset));
    if(job.state==='COMPLETE'){group.counts.complete++;continue;}
    group.pending++;
    if(['CREATING_SESSION','UPLOADING_PARTS','COMPLETING'].includes(job.state))group.counts.active++;
    else if(job.state==='WAITING_CONSTRAINTS'){group.counts.waiting++;group.counts.queued++;}
    else if(['BLOCKED_PERMISSION','BLOCKED_AUTH','NEEDS_DESTINATION'].includes(job.state))group.counts.blocked++;
    else if(['FAILED_RETRYABLE','FAILED_PERMANENT'].includes(job.state))group.counts.failed++;
    else group.counts.queued++;
  }
  for(const group of groups.values()){
    group.percent=transferPercent(group.offset,group.size,group.pending===0&&group.counts.complete>0);
    group.progress={counts:group.counts,totalFiles:group.pending+group.counts.complete,confirmedBytes:group.offset,totalBytes:group.size};
  }
  return [...groups.values()];
}
