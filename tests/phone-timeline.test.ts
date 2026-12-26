import {expect,test} from 'bun:test';
import {checkReceipts,entryCandidates,isPhoneSlot,mergeTimeline,timelineStamp,phoneOnlyShown,phonePresence,phoneScope,phoneShowChoices,readPhoneShow,receiptTargets,setPhoneOnlyShown,showSlots,timelineHorizon,type TimelineSlot} from '../src/lib/phone-timeline';
import type {DeviceMedia,DeviceMediaBackup,DeviceMediaQuery,SyncStatus} from '../src/lib/native-sync-contract';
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
  expect(timelineHorizon({more:true,oldest:10},{more:true,oldest:20})).toBe(20);
  expect(timelineHorizon({more:false,oldest:10},{more:true,oldest:20})).toBe(20);
  expect(timelineHorizon({more:true,oldest:10},{more:false,oldest:20})).toBe(10);
  expect(timelineHorizon({more:false,oldest:10},{more:false,oldest:20})).toBe(-Infinity);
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

test('hiding photos that are not backed up keeps backed-up marks, drops phone-only choices and persists on this device',()=>{
  const base={available:true,photosFeed:true,sort:'created' as const,direction:'desc' as const,location:'root',favourite:false,tag:'',name:'',from:'',to:'',fileType:'' as const};
  expect(phoneScope({...base,phoneOnly:false})).toEqual({marks:true,phoneTiles:false,kind:''});
  expect(phoneScope({...base,phoneOnly:true})).toEqual({marks:true,phoneTiles:true,kind:''});
  expect(phoneShowChoices(false).map(([key])=>key)).toEqual(['all','cloud-only']);
  expect(phoneShowChoices(true).map(([key])=>key)).toEqual(['all','not-backed-up','on-phone','cloud-only']);
  for(const value of ['not-backed-up','on-phone'])expect(readPhoneShow(value,false)).toBe('all');
  expect(readPhoneShow('cloud-only',false)).toBe('cloud-only');
  const values=new Map<string,string>(),storage={getItem:(key:string)=>values.get(key)??null,setItem:(key:string,value:string)=>void values.set(key,value),removeItem:(key:string)=>void values.delete(key)};
  expect(phoneOnlyShown(storage)).toBe(true);
  setPhoneOnlyShown(false,storage);expect(phoneOnlyShown(storage)).toBe(false);expect([...values.values()]).toEqual(['hidden']);
  setPhoneOnlyShown(true,storage);expect(phoneOnlyShown(storage)).toBe(true);expect(values.size).toBe(0);
  const broken={getItem:()=>{throw Error('denied');},setItem:()=>{throw Error('denied');},removeItem:()=>{throw Error('denied');}};
  expect(phoneOnlyShown(broken)).toBe(true);expect(()=>setPhoneOnlyShown(false,broken)).not.toThrow();expect(phoneOnlyShown(null)).toBe(true);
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
function fakePhone(count:number,options:{permission?:'none'|'full';owned?:boolean;enrolled?:boolean;matching?:boolean;content?:boolean}={}){
  const items=Array.from({length:count},(_,i)=>phone('m'+i,now-i*day));
  const calls:DeviceMediaQuery[]=[],matches:string[]=[],listeners:((status:SyncStatus)=>void)[]=[];
  let snapshot=0;
  const native={
    getCapabilities:async()=>({deviceLibrary:true,deviceContentDates:!!options.content,backgroundMatching:!!options.matching}) as any,getStatus:async()=>({enrolled:options.enrolled??true,deviceSessionId:'s',matching:{state:'complete',accountId:'u',deviceSessionId:'s',completedAt:1}}) as any,
    checkDeviceBackups:async(input:{deviceSessionId:string})=>{matches.push(input.deviceSessionId);return {status:'accepted',accepted:1} as any;},
    getPermissionState:async()=>({images:options.permission??'full',videos:options.permission??'full',notifications:'granted',limitedAccess:false}) as any,
    listDeviceMedia:async(query:DeviceMediaQuery)=>{
      calls.push(query);
      const base={total:items.length,limitedAccess:false,deviceSessionId:'s',origin:'o'};
      if(query.ids)return {...base,items:items.filter(item=>query.ids!.includes(item.id)),nextCursor:null};
      if(!query.cursor)snapshot++;
      const [token,offset]=query.cursor?query.cursor.split(':').map(Number):[snapshot,0];
      if(token!==snapshot)throw Error('This device page expired. Refresh before continuing.');
      const end=offset+(query.limit??100);
      return {...base,items:items.slice(offset,end),nextCursor:end<items.length?snapshot+':'+end:null};
    },
    requestMediaAccess:async()=>({}) as any,openMediaAccessSettings:async()=>({}) as any,
  };
  const emit=(matching:Partial<NonNullable<SyncStatus['matching']>>)=>{for(const listener of listeners)listener({matching:{state:'complete',accountId:'u',deviceSessionId:'s',completedAt:1,...matching}} as SyncStatus);};
  const watch=(listener:(status:SyncStatus)=>void)=>{listeners.push(listener);return()=>{listeners.splice(listeners.indexOf(listener),1);};};
  return {items,calls,matches,listeners,emit,expire:()=>{snapshot++;},native,timeline:createPhoneTimeline({native,available:()=>true,owns:async()=>options.owned??true,head:async(id)=>({status:id==='gone'?404:200,size:'100'}),watch})};
}
const settle=()=>new Promise(done=>setTimeout(done,10));

test('the phone source pages newest first, up to a bound, a few pages per step, and restarts per listing',async()=>{
  const {timeline,calls}=fakePhone(1000);
  timeline.activate('u:1','u');await settle();
  expect(get(timeline).status).toBe('ready');expect(get(timeline).items).toHaveLength(100);
  await timeline.extend(now-150*day);
  expect(get(timeline).items).toHaveLength(200);expect(get(timeline).oldest).toBeLessThan(now-150*day);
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

test('an expired phone page resumes past the loaded window using the current catalog and original filters',async()=>{
  const {timeline,items,calls,expire}=fakePhone(650,{content:true});
  timeline.activate('u:1','u','2020-02-01','2030-04-30');await settle();
  await timeline.extend(-Infinity,2);
  expect(get(timeline).items).toHaveLength(300);
  items.splice(10,1);items.unshift(phone('new',now+day));
  expire();await timeline.extend(-Infinity,1);
  expect(get(timeline).items.map(item=>item.id)).toEqual(items.slice(0,400).map(item=>item.id));
  expect(calls.every(call=>call.sort==='content'&&call.cacheAccountId==='u'&&call.takenFromMs===calls[0].takenFromMs&&call.takenUntilMs===calls[0].takenUntilMs)).toBe(true);
  await timeline.extend(-Infinity,3);
  expect(get(timeline).items.map(item=>item.id)).toEqual(items.map(item=>item.id));
});

test('an expired listing that no longer belongs to the account clears phone items and releases paging',async()=>{
  const options={owned:true}, {timeline,expire,calls}=fakePhone(300,options);
  timeline.activate('u:1','u');await settle();
  options.owned=false;expire();await timeline.extend(-Infinity);
  expect(get(timeline).status).toBe('unavailable');expect(get(timeline).items).toEqual([]);
  const attempts=calls.length;await timeline.extend(-Infinity);expect(calls).toHaveLength(attempts);
});

test('a limited-access catalog change refreshes previously loaded items even when Android accepts the cursor',async()=>{
  const {timeline,native,items}=fakePhone(320,{content:true});
  let snapshot='original';
  native.listDeviceMedia=async query=>{
    const offset=Number(query.cursor??0),end=offset+(query.limit??100);
    return {items:items.slice(offset,end),total:items.length,nextCursor:end<items.length?String(end):null,
      snapshot,limitedAccess:true,deviceSessionId:'s',origin:'o'};
  };
  timeline.activate('u:1','u');await settle();
  await timeline.confirm([{id:'receipt',size:100}]);
  expect(get(timeline).receipts.size).toBe(1);
  items.splice(10,1);snapshot='selection-changed';
  await timeline.extend(-Infinity,1);
  expect(get(timeline).items.map(item=>item.id)).toEqual(items.slice(0,200).map(item=>item.id));
  expect(get(timeline).nextCursor).toBe('200');expect(get(timeline).receipts.size).toBe(0);
});

test('a recovery for an old listing cannot publish phone items after navigation',async()=>{
  const {timeline,expire,native}=fakePhone(300);
  timeline.activate('u:1','u');await settle();
  const read=native.listDeviceMedia,firstPage=Promise.withResolvers<void>(),resume=Promise.withResolvers<void>();
  native.listDeviceMedia=async query=>{if(!query.cursor){firstPage.resolve();await resume.promise;}return read(query);};
  expire();const pending=timeline.extend(-Infinity);
  await firstPage.promise;timeline.activate('','');resume.resolve();await pending;
  expect(get(timeline).status).toBe('off');expect(get(timeline).items).toEqual([]);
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
