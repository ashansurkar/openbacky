import type {SyncCounts} from './native-sync-contract';

/** Baseline existing history and emit one aggregate when observed native work settles. */
export function backupAnalyticsSummary(){
  let previous:SyncCounts|null=null,completed=0,failed=0;
  return (counts:SyncCounts)=>{
    if(previous){completed+=Math.max(0,counts.complete-previous.complete);failed+=Math.max(0,counts.failed-previous.failed);}
    previous={...counts};
    if(counts.queued||counts.active||counts.waiting)return null;
    if(!completed&&!failed)return null;
    const result={source:'android',completed,failed};completed=0;failed=0;return result;
  };
}
