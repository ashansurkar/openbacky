import {expect,test} from 'bun:test';
import {checkReceipts,entryCandidates,isPhoneSlot,mergeTimeline,timelineStamp,phonePresence,phoneScope,readPhoneShow,receiptTargets,showSlots,timelineHorizon,type TimelineSlot} from '../src/lib/phone-timeline';
import type {DeviceMedia,DeviceMediaBackup,SyncStatus} from '../src/lib/native-sync-contract';
import {MISSING_MAX_AGE} from '../src/lib/device-library';

const day=86400000,now=Date.now();
const done=(entryId:string):DeviceMediaBackup=>({jobId:'job-'+entryId,state:'COMPLETE',entryId,destination:null});
const phone=(id:string,stamp:number,extra:Partial<DeviceMedia>={}):DeviceMedia=>({id,revision:id+'-1',name:id+'.jpg',kind:'image',size:100,addedAt:stamp,takenAt:stamp,modifiedAt:stamp,folderId:'camera',folderPath:'DCIM/Camera',backups:[],...extra});
const server=(id:string,stamp:number,extra:Partial<TimelineSlot>={}):TimelineSlot=>({id,parent:null,name:id+'.jpg',kind:'file',size:100,mime:'image/jpeg',created:stamp,capture_time:stamp,modified:stamp,connector_id:null,preview_kind:'image',...extra});
const fresh=(state:'backed-up'|'not-backed-up',entryId:string|null=null)=>({state,entryId,checkedAt:now-1000});
const merge=(entries:TimelineSlot[],device:DeviceMedia[],options:Partial<Parameters<typeof mergeTimeline>[2]>={})=>mergeTimeline(entries,device,{receipts:new Map(),horizon:-Infinity,phoneTiles:true,limited:false,...options});

test('merge by date and show a photo on both sides once, as the server entry',()=>{
  const slots=merge([server('s3',now-1*day),server('s1',now-3*day)],[phone('p4',now,{cachedStatus:fresh('not-backed-up')}),phone('p3',now-1*day,{backups:[done('s3')]}),phone('p2',now-2*day,{cachedStatus:fresh('not-backed-up')})]);
  expect(slots.map(slot=>[slot.id,slot.presence])).toEqual([['phone:p4','phone'],['s3','both'],['phone:p2','phone'],['s1','cloud']]);
  expect(slots.filter(isPhoneSlot).map(slot=>slot.phone?.id)).toEqual(['p4','p2']);
  // A content match counts like a receipt; a different size never merges.
  expect(merge([server('s1',now)],[phone('p1',now,{cachedStatus:fresh('backed-up','s1')})]).map(slot=>slot.id)).toEqual(['s1']);
  expect(merge([server('s1',now,{size:5})],[phone('p1',now,{backups:[done('s1')]})]).map(slot=>slot.id)).toEqual(['s1','phone:p1']);
});

test('presence is backup truth, not whether the copy is in the loaded window',()=>{
  const receipt=phone('p',now,{backups:[done('kept-out')]});
  expect(phonePresence(receipt,new Map())).toBe('checking');
  expect(phonePresence(receipt,new Map([['kept-out','present']]))).toBe('both');
  expect(phonePresence(receipt,new Map([['kept-out','missing']]))).toBe('phone');
  expect(phonePresence(receipt,new Map([['kept-out','unknown']]))).toBe('checking');
  expect(phonePresence(phone('p',now,{backups:[done('x')],cachedStatus:fresh('backed-up','x')}),new Map())).toBe('both');
  expect(phonePresence(phone('p',now,{backups:[done('x')],cachedStatus:fresh('backed-up','x')}),new Map([['x','missing']]))).toBe('phone');
  // No receipt and no native verdict is no check at all: no mark, and no "not backed up".
  expect(phonePresence(phone('p',now),new Map())).toBe('checking');
  expect(phonePresence(phone('p',now,{cachedStatus:fresh('not-backed-up')}),new Map())).toBe('phone');
  expect(phonePresence(phone('p',now,{cachedStatus:{state:'not-backed-up',entryId:null,checkedAt:now-MISSING_MAX_AGE-1000}}),new Map())).toBe('checking');
  expect(phonePresence(phone('p',now,{backups:[done('a'),done('b')]}),new Map([['a','missing'],['b','missing']]))).toBe('phone');
  expect(phonePresence(phone('p',now,{backups:[done('a'),done('b')]}),new Map([['a','missing']]))).toBe('checking');
  expect(phonePresence(phone('p',now,{backups:[{jobId:'j',state:'UPLOADING_PARTS',entryId:null,destination:null}]}),new Map())).toBe('checking');
  expect(entryCandidates(phone('p',now,{backups:[done('a'),done('a')],cachedStatus:fresh('backed-up','b')}))).toEqual(['a','b']);
});

test('limited access leaves openBacky-only tiles unmarked',()=>{
  expect(merge([server('s1',now)],[],{limited:true})[0].presence).toBe('checking');
});

test('render only down to the horizon both sources have covered',()=>{
  expect(timelineHorizon({more:true,oldest:10},{more:true,oldestAdded:20})).toBe(20);
  expect(timelineHorizon({more:false,oldest:10},{more:true,oldestAdded:20})).toBe(20);
  expect(timelineHorizon({more:true,oldest:10},{more:false,oldestAdded:20})).toBe(10);
  expect(timelineHorizon({more:false,oldest:10},{more:false,oldestAdded:20})).toBe(-Infinity);
  const slots=merge([server('s2',now-2*day),server('s5',now-5*day)],[phone('p1',now-day),phone('p4',now-4*day)],{horizon:now-3*day});
  expect(slots.map(slot=>slot.id)).toEqual(['phone:p1','s2']);
});

test('pending uploads, scope and kind keep phone tiles out where they do not belong',()=>{
  const uploading=phone('p',now,{backups:[{jobId:'job-1',state:'UPLOADING_PARTS',entryId:null,destination:null}]});
  expect(merge([server('job-1',now,{pendingUpload:true})],[uploading],{pendingJobs:new Set(['job-1'])}).map(slot=>slot.id)).toEqual(['job-1']);
  expect(merge([server('s1',now)],[phone('p',now+1)],{phoneTiles:false}).map(slot=>slot.id)).toEqual(['s1']);
  expect(merge([],[phone('p',now),phone('v',now,{kind:'video'})],{kind:'video'}).map(slot=>slot.id)).toEqual(['phone:v']);
  const base={available:true,photosFeed:true,sort:'created' as const,direction:'desc' as const,location:'root',favourite:false,tag:'',name:'',from:'',to:'',fileType:'' as const};
  expect(phoneScope(base)).toEqual({marks:true,phoneTiles:true,kind:''});
  expect(phoneScope({...base,fileType:'video'})).toEqual({marks:true,phoneTiles:true,kind:'video'});
  for(const narrowed of [{favourite:true},{tag:'t'},{name:'beach'},{from:'2026-01-01'},{location:'connector'},{fileType:'pdf' as const}])expect(phoneScope({...base,...narrowed})).toEqual({marks:true,phoneTiles:false,kind:narrowed.fileType==='pdf'?'':''});
  for(const off of [{sort:'uploaded' as const},{direction:'asc' as const},{available:false},{photosFeed:false}])expect(phoneScope({...base,...off}).marks).toBe(false);
});

test('Show filters by presence and reads only known values',()=>{
  const slots=[{presence:'phone'},{presence:'both'},{presence:'cloud'},{presence:'checking'}] as TimelineSlot[];
  expect(showSlots(slots,'all')).toHaveLength(4);
  expect(showSlots(slots,'not-backed-up').map(slot=>slot.presence)).toEqual(['phone']);
  expect(showSlots(slots,'on-phone').map(slot=>slot.presence)).toEqual(['phone','both']);
  expect(showSlots(slots,'cloud-only').map(slot=>slot.presence)).toEqual(['cloud']);
  expect(readPhoneShow('on-phone')).toBe('on-phone');
  expect(readPhoneShow('everything')).toBe('all');expect(readPhoneShow(null)).toBe('all');
});

test('confirm only unmatched copies inside the window, four at a time',async()=>{
  const device=[phone('a',now,{backups:[done('in-feed')]}),phone('b',now,{backups:[done('kept-out')]}),phone('c',now-9*day,{backups:[done('later')]}),phone('d',now,{backups:[done('checked')]})];
  expect(receiptTargets(device,new Set(['in-feed']),new Map([['checked','present']]),now-day)).toEqual([{id:'kept-out',size:100}]);
  let active=0,peak=0;
  const answers:Record<string,{status:number;size:string|null}>={ok:{status:200,size:'100'},small:{status:200,size:'5'},gone:{status:404,size:null},forbidden:{status:403,size:null},down:{status:503,size:null}};
  const verdicts=await checkReceipts([...Object.keys(answers),'throws','x','y'].map(id=>({id,size:100})),async id=>{active++;peak=Math.max(peak,active);await new Promise(done=>setTimeout(done,5));active--;if(!answers[id])throw new Error('offline');return answers[id];});
  expect(Object.fromEntries(verdicts)).toEqual({ok:'present',small:'unknown',gone:'missing',forbidden:'missing',down:'unknown',throws:'unknown',x:'unknown',y:'unknown'});
  expect(peak).toBe(4);
});

test('without phone tiles nothing is dropped, and items the phone has not reached carry no mark yet',()=>{
  const slots=merge([server('s1',now),server('s9',now-9*day)],[phone('p',now-5*day)],{horizon:now-3*day,covered:now-3*day,phoneTiles:false});
  expect(slots.map(slot=>[slot.id,slot.presence])).toEqual([['s1','cloud'],['s9','checking']]);
});

test('phone photos sort in the server wall-clock convention; videos keep their instant',()=>{
  const at=Date.UTC(2026,5,1,12),offset=new Date(at).getTimezoneOffset()*60000;
  expect(timelineStamp({takenAt:at,addedAt:at,kind:'image'})).toBe(at-offset);
  expect(timelineStamp({takenAt:at,addedAt:at,kind:'video'})).toBe(at);
});

import {createPhoneTimeline} from '../src/lib/phone-timeline-source';
import {get} from 'svelte/store';
function fakePhone(count:number,options:{permission?:'none'|'full';owned?:boolean;enrolled?:boolean;matching?:boolean}={}){
  const items=Array.from({length:count},(_,i)=>phone('m'+i,now-i*day));
  const calls:{cursor:string|null|undefined;ids?:string[]}[]=[],matches:string[]=[],listeners:((status:SyncStatus)=>void)[]=[];
  const native={
    getCapabilities:async()=>({deviceLibrary:true,backgroundMatching:!!options.matching}) as any,getStatus:async()=>({enrolled:options.enrolled??true,deviceSessionId:'s',matching:{state:'complete',accountId:'u',deviceSessionId:'s',completedAt:1}}) as any,
    checkDeviceBackups:async(input:{deviceSessionId:string})=>{matches.push(input.deviceSessionId);return {status:'accepted',accepted:1} as any;},
    getPermissionState:async()=>({images:options.permission??'full',videos:options.permission??'full',notifications:'granted',limitedAccess:false}) as any,
    listDeviceMedia:async(query:any)=>{calls.push({cursor:query.cursor,ids:query.ids});if(query.ids)return{items:items.filter(item=>query.ids.includes(item.id)),total:count,nextCursor:null,limitedAccess:false,deviceSessionId:'s',origin:'o'};const offset=Number(query.cursor)||0,page=items.slice(offset,offset+query.limit);return{items:page,total:count,nextCursor:offset+query.limit<count?String(offset+query.limit):null,limitedAccess:false,deviceSessionId:'s',origin:'o'};},
    requestMediaAccess:async()=>({}) as any,openMediaAccessSettings:async()=>({}) as any,
  };
  const emit=(matching:Partial<NonNullable<SyncStatus['matching']>>)=>{for(const listener of listeners)listener({matching:{state:'complete',accountId:'u',deviceSessionId:'s',completedAt:1,...matching}} as SyncStatus);};
  const watch=(listener:(status:SyncStatus)=>void)=>{listeners.push(listener);return()=>{listeners.splice(listeners.indexOf(listener),1);};};
  return {items,calls,matches,listeners,emit,timeline:createPhoneTimeline({native,available:()=>true,owns:async()=>options.owned??true,head:async(id)=>({status:id==='gone'?404:200,size:'100'}),watch})};
}
const settle=()=>new Promise(done=>setTimeout(done,10));

test('the phone source pages newest first, up to a bound, a few pages per step, and restarts per listing',async()=>{
  const {timeline,calls}=fakePhone(1000);
  timeline.activate('u:1','u');await settle();
  expect(get(timeline).status).toBe('ready');expect(get(timeline).items).toHaveLength(100);
  await timeline.extend(now-150*day);
  expect(get(timeline).items).toHaveLength(200);expect(get(timeline).oldestAdded).toBeLessThan(now-150*day);
  await timeline.extend(-Infinity);
  expect(get(timeline).items).toHaveLength(500);expect(calls).toHaveLength(5);
  timeline.activate('u:1','u');expect(get(timeline).items).toHaveLength(500);
  timeline.activate('u:2','u');await settle();expect(get(timeline).items).toHaveLength(100);
  timeline.activate('','u');expect(get(timeline).status).toBe('off');
});

test('the phone source stays off for another account, an unenrolled phone, and asks when access is off',async()=>{
  for(const options of [{owned:false},{enrolled:false}]){const {timeline}=fakePhone(5,options);timeline.activate('k','u');await settle();expect(get(timeline).status).toBe('off');expect(get(timeline).items).toHaveLength(0);}
  const {timeline}=fakePhone(5,{permission:'none'});timeline.activate('k','u');await settle();expect(get(timeline).status).toBe('access');
});

test('receipt checks after a restart are dropped',async()=>{
  const {timeline}=fakePhone(3);timeline.activate('a','u');await settle();
  await timeline.confirm([{id:'kept',size:100},{id:'gone',size:100}]);
  expect(Object.fromEntries(get(timeline).receipts)).toEqual({kept:'present',gone:'missing'});
  const pending=timeline.confirm([{id:'late',size:100}]);timeline.activate('b','u');await pending;await settle();
  expect(get(timeline).receipts.size).toBe(0);
});

test('the phone runs its own account match once per account and device, then the loaded pages are read again once',async()=>{
  const {timeline,calls,matches,listeners,emit,items}=fakePhone(150,{matching:true});
  timeline.activate('u:1','u');await settle();
  expect(matches).toEqual(['s']);expect(listeners).toHaveLength(1);
  // An older completion, another account or device, and a running match change nothing.
  emit({completedAt:1});emit({accountId:'other',completedAt:5});emit({deviceSessionId:'x',completedAt:5});emit({state:'running',completedAt:5});await settle();
  expect(calls.filter(call=>call.ids)).toHaveLength(0);
  items[0].cachedStatus=fresh('not-backed-up');
  emit({completedAt:Date.now()});await settle();
  expect(calls.filter(call=>call.ids).map(call=>call.ids!.length)).toEqual([100]);
  expect(get(timeline).items[0].cachedStatus?.state).toBe('not-backed-up');
  expect(listeners).toHaveLength(0);
  emit({completedAt:Date.now()+1});await settle();expect(calls.filter(call=>call.ids)).toHaveLength(1);
  // A refresh restarts the listing without asking the phone to match again.
  timeline.activate('u:2','u');await settle();expect(matches).toEqual(['s']);
  timeline.activate('v:1','v');await settle();expect(matches).toEqual(['s','s']);
});

test('without background matching the phone is never asked to match',async()=>{
  const {timeline,matches,listeners}=fakePhone(3);timeline.activate('u:1','u');await settle();
  expect(matches).toHaveLength(0);expect(listeners).toHaveLength(0);
});
