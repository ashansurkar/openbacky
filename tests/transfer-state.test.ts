import {expect,test} from 'bun:test';
import {readFileSync} from 'node:fs';
import {DEFAULT_SYNC_SETTINGS,EMPTY_COUNTS,type SyncStatus,type NativeDownload} from '../src/lib/native-sync-contract';
import {whaleStatus,statusLine,transferPercent,type BrowserTransfer} from '../src/lib/transfer-state';
const sync:SyncStatus={enrolled:true,origin:null,deviceSessionId:'fixture',settings:{...DEFAULT_SYNC_SETTINGS,enabled:true},permission:{images:'full',videos:'full',notifications:'granted',limitedAccess:false},counts:{...EMPTY_COUNTS},lastRunAt:1,lastErrorCode:null,stopped:false};
const upload:BrowserTransfer={id:'upload',name:'photo.jpg',progress:26,status:'uploading',message:'Uploading'};
const download:NativeDownload={id:'42',name:'photo.jpg',state:'running',received:26,total:100,createdAt:1};
test('confirmed bytes never display complete before commit, including zero-byte work',()=>{
 expect(transferPercent(26,100)).toBe(26);expect(transferPercent(100,100)).toBe(99);expect(transferPercent(100,100,true)).toBe(100);expect(transferPercent(0,0)).toBeNull();expect(transferPercent(-1,100)).toBe(0);expect(transferPercent(10,-1)).toBeNull();
});
test('native uploads and downloads remain visible independently of the route',()=>{
 expect(whaleStatus([], {...sync,counts:{...EMPTY_COUNTS,active:1}},[]).state).toBe('transferring');expect(whaleStatus([],sync,[download]).state).toBe('transferring');expect(whaleStatus([upload],null,[]).state).toBe('transferring');
});
test('attention takes precedence and failures to read status never look up to date',()=>{
 expect(whaleStatus([upload],sync,[{...download,state:'failed'}]).state).toBe('attention');expect(whaleStatus([],sync,[],true,true).state).toBe('attention');expect(whaleStatus([], {...sync,counts:{...EMPTY_COUNTS,blocked:1}},[]).state).toBe('attention');
});
test('paused or offline work waits, while another running transfer still moves',()=>{
 const paused={...sync,settings:{...sync.settings,paused:true},counts:{...EMPTY_COUNTS,queued:2,active:1}};
 expect(whaleStatus([],paused,[]).state).toBe('waiting');expect(whaleStatus([],paused,[download]).state).toBe('transferring');expect(whaleStatus([upload],null,[],false).state).toBe('waiting');expect(whaleStatus([],sync,[{...download,state:'waiting'}]).state).toBe('waiting');
});
test('an empty browser is neutral; up to date requires an observed backup or completion',()=>{
 expect(whaleStatus([],null,[]).state).toBe('idle');expect(whaleStatus([],sync,[]).state).toBe('up-to-date');expect(whaleStatus([], {...sync,lastRunAt:null},[]).state).toBe('idle');expect(whaleStatus([{...upload,status:'done'}],null,[]).label).toBe('Transfers complete');
});
test('download contract carries safe summaries without source URLs or paths',()=>{
 const fixture=JSON.parse(readFileSync(new URL('./fixtures/android-native/plugin-responses.json',import.meta.url),'utf8'));
 expect(fixture.androidCapabilities.downloadTracking).toBe(true);expect(fixture.status.backupCounts.complete).toBe(3);
 for(const t of fixture.downloads.downloads){const typed:NativeDownload=t;expect(Object.keys(typed).sort()).toEqual(['createdAt','id','name','received','state','total']);expect(typed.total).toBeGreaterThan(0);}
});
test('the header status line counts uploads and goes quiet once transfers finish',()=>{
 const batch:BrowserTransfer[]=[{...upload,id:'a',status:'done',progress:100},{...upload,id:'b',status:'done',progress:100},{...upload,id:'c',progress:50},...Array.from({length:9},(_,i)=>({...upload,id:'q'+i,status:'queued' as const,progress:0}))];
 const uploading=statusLine(batch,null,[]);expect(uploading.text).toBe('Uploading 3 of 12');expect(uploading.tone).toBe('active');expect(uploading.progress).toBeCloseTo(2.5/12);
 const failed=statusLine([{...upload,status:'error'},{...upload,id:'x',status:'error'}],null,[]);expect(failed.text).toBe('2 failed');expect(failed.tone).toBe('attention');
 expect(statusLine([],{...sync,counts:{...EMPTY_COUNTS,blocked:1}},[]).text).toBe('1 failed');
 expect(statusLine([],null,[],true,true).text).toBe('Needs attention');
 // Finished transfers need no words; the label keeps the outcome for the accessible name.
 expect(statusLine([{...upload,status:'done',progress:100}],null,[])).toEqual({tone:'idle',text:'Transfers',label:'Transfers complete',progress:null});
 expect(statusLine([],sync,[])).toEqual({tone:'idle',text:'Transfers',label:'Backup is up to date',progress:null});
 // An idle browser has no backup inventory, so it must not read as safe.
 const idle=statusLine([],null,[]);expect(idle.tone).toBe('idle');expect(idle.text).not.toContain('safe');
 expect(statusLine([],{...sync,lastRunAt:null},[]).tone).toBe('idle');
 expect(statusLine([upload],null,[],false).text).toBe('Waiting for connection');
 const backup=statusLine([],{...sync,counts:{...EMPTY_COUNTS,active:1},uploadProgress:{batchId:'b',groups:[],totalFiles:8,confirmedBytes:300,totalBytes:1000,counts:{...EMPTY_COUNTS,complete:2,active:1,queued:5}}},[]);
 expect(backup.text).toBe('Backing up 3 of 8');expect(backup.progress).toBeCloseTo(.3);
 expect(statusLine([],{...sync,settings:{...sync.settings,paused:true},counts:{...EMPTY_COUNTS,queued:2}},[]).text).toBe('Backup paused');
});
