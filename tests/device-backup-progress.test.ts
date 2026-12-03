import {test,expect} from 'bun:test';
import {arrivalGroups,arrivalSummary,backupTracking,batchNoun,uploadSamples} from '../src/lib/device-backup-progress';
import {remainingMs} from '../src/lib/matching-eta';
import {DEFAULT_SYNC_SETTINGS,EMPTY_COUNTS,type SyncCounts,type SyncStatus,type UploadJobSummary} from '../src/lib/native-sync-contract';

function status(counts:Partial<SyncCounts>,extra:Partial<SyncStatus>={},batch?:{complete:number;total:number;bytes?:[number,number]}):SyncStatus{
  const all={...EMPTY_COUNTS,...counts};
  return {enrolled:true,origin:'https://example.test',deviceSessionId:'device',settings:{...DEFAULT_SYNC_SETTINGS,enabled:true,destination:{connectorId:null,parentId:null}},
    permission:{images:'full',videos:'full',notifications:'granted',limitedAccess:false},counts:all,lastRunAt:1,lastErrorCode:null,stopped:false,
    uploadProgress:batch?{batchId:'b1',groups:[],counts:{...all,complete:batch.complete},totalFiles:batch.total,confirmedBytes:batch.bytes?.[0]??0,totalBytes:batch.bytes?.[1]??0}:undefined,...extra} as SyncStatus;
}
const states=(value:ReturnType<typeof backupTracking>)=>value.steps.map(step=>step.state);

test('steps fill in order from confirmed counts only',()=>{
  // Three confirmed, two uploading, three queued: uploading jobs are not counted as done.
  const uploading=backupTracking({status:status({active:2,queued:3},{},{complete:3,total:8,bytes:[30,100]}),configured:true});
  expect(uploading.mode).toBe('uploading');
  expect([uploading.complete,uploading.total]).toEqual([3,8]);
  expect(states(uploading)).toEqual(['done','current','todo']);
  expect(uploading.steps[2].detail).toBe('5 to go');
  expect(uploading.percent).toBe(30);
  // Every file confirmed but a job still finishing: not Safe yet, and progress stays below 100.
  const finishing=backupTracking({status:status({active:1},{},{complete:8,total:8,bytes:[100,100]}),configured:true});
  expect(finishing.mode).toBe('uploading');expect(finishing.steps[2].state).toBe('todo');
  const safe=backupTracking({status:status({},{},{complete:8,total:8,bytes:[100,100]}),configured:true});
  expect(safe.mode).toBe('safe');expect(states(safe)).toEqual(['done','done','done']);expect(safe.percent).toBe(100);
});

test('older apps without batch totals never claim completed work',()=>{
  const value=backupTracking({status:status({queued:4,active:1,complete:240}),configured:true});
  expect([value.complete,value.total]).toEqual([0,5]);
  expect(value.percent).toBe(0);
  expect(backupTracking({status:status({complete:240}),configured:true}).mode).toBe('idle');
});

test('blocking states win over upload progress',()=>{
  const busy={active:1,queued:2};
  expect(backupTracking({status:status(busy),configured:true,otherAccount:true}).mode).toBe('other-account');
  expect(backupTracking({status:status(busy,{lastErrorCode:'SYNC_BLOCKED_PERMISSION'}),configured:true}).mode).toBe('permission');
  expect(backupTracking({status:status({}),configured:true,accessMissing:true}).mode).toBe('permission');
  expect(backupTracking({status:status(busy,{lastErrorCode:'DEVICE_AUTH_REVOKED'}),configured:true}).mode).toBe('auth');
  expect(backupTracking({status:status(busy,{settings:{...DEFAULT_SYNC_SETTINGS,paused:true}}),configured:true}).mode).toBe('paused');
  expect(backupTracking({status:status({failed:2}),configured:true}).mode).toBe('failed');
  expect(backupTracking({status:status({queued:2}),configured:true,waiting:true}).mode).toBe('waiting');
  expect(backupTracking({status:status({waiting:2}),configured:true}).mode).toBe('waiting');
  expect(backupTracking({status:status({}),configured:false}).mode).toBe('setup');
  // One-time uploads still show progress before automatic backup is set up.
  expect(backupTracking({status:status({active:1}),configured:false}).mode).toBe('uploading');
});

test('time left uses confirmed bytes and starts over for a new batch',()=>{
  const progress=(batchId:string,confirmed:number)=>({batchId,groups:[],counts:EMPTY_COUNTS,totalFiles:8,confirmedBytes:confirmed,totalBytes:1000});
  let state=uploadSamples([],progress('a',100),{batch:null,total:0},0);
  state=uploadSamples(state.samples,progress('a',200),state.key,10_000);
  expect(Math.round(remainingMs(state.samples,1000)!/1000)).toBe(80);
  state=uploadSamples(state.samples,progress('b',10),state.key,11_000);
  expect(state.samples).toEqual([{at:11_000,checked:10}]);
  expect(remainingMs(state.samples,1000)).toBeNull();
  expect(uploadSamples(state.samples,undefined,state.key).samples).toEqual([]);
});

test('arrivals group completed uploads with a library entry by day',()=>{
  const now=new Date(2026,10,27,15).getTime(),hour=3_600_000;
  const job=(id:string,at:number|undefined,mime='image/jpeg',extra:Partial<UploadJobSummary>={}):UploadJobSummary=>({id,state:'COMPLETE',mediaKey:id,mime,size:1,confirmedOffset:1,attempts:1,nextAttemptAt:null,errorCode:null,destination:null,entryId:'e-'+id,updatedAt:at,name:id,...extra});
  const {today,history}=arrivalGroups([
    job('a',now-hour),job('b',now-2*hour,'video/mp4'),job('c',now-30*hour),job('d',now-31*hour,'video/mp4'),
    job('missing-entry',now-hour,'image/jpeg',{entryId:null}),job('no-time',undefined),job('queued',now,'image/jpeg',{state:'QUEUED'}),
    job('old',now-30*86_400_000),job('three-days',new Date(2026,10,24,9).getTime()),
  ],now);
  expect(today.map(item=>[item.id,item.kind])).toEqual([['a','image'],['b','video']]);
  expect(history.map(day=>[day.label==='Yesterday'?'Yesterday':'other',day.count])).toEqual([['Yesterday',2],['other',1]]);
  expect(arrivalSummary(history[0])).toBe('2 items');
  expect(arrivalSummary({count:3,photos:3,videos:0})).toBe('3 photos');
  expect(arrivalSummary({count:1,photos:0,videos:1})).toBe('1 video');
});

test('headline noun follows the backed-up media types',()=>{
  expect(batchNoun(8,['image'])).toBe('photos');
  expect(batchNoun(1,['image','video'])).toBe('photo or video');
  expect(batchNoun(2,['video'])).toBe('videos');
  expect(batchNoun(2,['image','document'])).toBe('items');
});

test('a push permission error is not a backup permission problem',()=>{
  expect(backupTracking({status:status({active:1},{lastErrorCode:'PUSH_PERMISSION_DENIED'}),configured:true}).mode).toBe('uploading');
});
