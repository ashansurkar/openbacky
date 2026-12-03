import {expect,test} from 'bun:test';
import {transferGroups} from '../src/lib/transfer-groups';
import type {UploadJobSummary} from '../src/lib/native-sync-contract';
const job=(id:string,state:UploadJobSummary['state'],patch:Partial<UploadJobSummary>={}):UploadJobSummary=>({id,state,source:'picked',sourceFolder:{id:'holiday',name:'Pictures/Holidays'},mediaKey:'picked:'+id,mime:'image/jpeg',size:100,confirmedOffset:0,attempts:0,nextAttemptAt:null,errorCode:null,destination:{connectorId:null,parentId:'trips'},entryId:null,...patch});
test('route totals include waiting and confirmed completion without mixing connector, source or destination',()=>{
 const groups=transferGroups([job('queued','QUEUED'),job('waiting','WAITING_CONSTRAINTS'),job('active','UPLOADING_PARTS',{confirmedOffset:25}),job('saved','COMPLETE'),job('other-source','COMPLETE',{sourceFolder:{id:'camera',name:'DCIM/Camera'}}),job('other-drive','COMPLETE',{destination:{connectorId:'drive',parentId:'trips'}}),job('other-folder','COMPLETE',{destination:{connectorId:null,parentId:'other'}}),job('automatic','COMPLETE',{source:'media'}),job('cancelled','CANCELLED')]);
 expect(groups).toHaveLength(5);expect(groups[0].counts).toEqual({queued:2,active:1,complete:1,waiting:1,failed:0,blocked:0});expect(groups[0]).toMatchObject({source:'Pictures/Holidays',pending:3,size:400,offset:125,percent:31});
});
test('confirmed completion wins over a stale pending read and contributes its full size to progress bytes',()=>{
 const [group]=transferGroups([job('one','COMPLETE'),job('one','UPLOADING_PARTS',{confirmedOffset:100})]);
 expect(group.counts.complete).toBe(1);expect(group.pending).toBe(0);expect(group.percent).toBe(100);expect(group.offset).toBe(100);
});
test('legacy summaries use neutral labels and album identities stay separate',()=>{
 const groups=transferGroups([job('one','QUEUED',{sourceFolder:null,destination:null}),job('two','QUEUED',{sourceFolder:null,destination:{connectorId:null,parentId:null,albumId:'album-one'}}),job('three','QUEUED',{sourceFolder:null,destination:{connectorId:null,parentId:null,albumId:'album-two'}}),job('four','FAILED_PERMANENT',{sourceFolder:null,destination:null})]);
 expect(groups).toHaveLength(3);expect(groups[0].source).toBe('Selected phone files');expect(groups[0].counts.failed).toBe(1);
});

test('persisted batch totals exclude old history and survive the next file starting at zero',()=>{
 const counts={queued:1,active:1,complete:1,waiting:0,blocked:0,failed:0};
 const totals={counts,totalFiles:3,confirmedBytes:100,totalBytes:300};
 const batch={...totals,batchId:'batch',groups:[{...totals,source:'picked' as const,sourceFolder:{id:'holiday',name:'Pictures/Holidays'},destination:{connectorId:null,parentId:'trips'}}]};
 const [first]=transferGroups([job('historic','COMPLETE',{size:99999})],batch);
 expect(first.percent).toBe(33);expect(first.size).toBe(300);expect(first.counts.complete).toBe(1);
 const [reopened]=transferGroups([],JSON.parse(JSON.stringify(batch)));
 expect(reopened).toEqual(first);
 const next={...totals,counts:{...counts,queued:0,complete:2},confirmedBytes:200};
 expect(transferGroups([job('current','UPLOADING_PARTS')],{...batch,...next,groups:[{...batch.groups[0],...next}]})[0].percent).toBe(66);
});
