import {expect,test} from 'bun:test';
import {backUpPhoneItems,confirmPhoneCopies,deleteEverywhere,deleteHeading,onlyCopyWarning,planPhoneActions,serverIds,slotKind,trashPhoneItems,type PhoneTrashResult} from '../src/lib/phone-actions';
import {mergeTimeline,type TimelineSlot} from '../src/lib/phone-timeline';
import type {DeviceMedia,DeviceMediaBackup,DeviceMediaPage} from '../src/lib/native-sync-contract';
import type {VerifiedDeviceMedia} from '../src/lib/device-library';

const day=86400000,now=Date.now();
const done=(entryId:string):DeviceMediaBackup=>({jobId:'job-'+entryId,state:'COMPLETE',entryId,destination:null});
const phone=(id:string,stamp=now,extra:Partial<DeviceMedia>={}):DeviceMedia=>({id,revision:id+'-1',name:id+'.jpg',kind:'image',size:100,addedAt:stamp,takenAt:stamp,modifiedAt:stamp,folderId:'camera',folderPath:'DCIM/Camera',backups:[],...extra});
const server=(id:string,stamp=now,extra:Partial<TimelineSlot>={}):TimelineSlot=>({id,parent:null,name:id+'.jpg',kind:'file',size:100,mime:'image/jpeg',created:stamp,capture_time:stamp,modified:stamp,connector_id:null,preview_kind:'image',...extra});
const missing={state:'not-backed-up' as const,entryId:null,checkedAt:now-1000};
const page=(items:DeviceMedia[]):DeviceMediaPage=>({items,total:items.length,nextCursor:null,limitedAccess:false,deviceSessionId:'session',origin:'https://example.test'});

// Five tiles as the mockup: two phone only, two on both (one in the feed, one only by receipt), one in openBacky only.
function mixed(){
  const receipts=new Map([['s-receipt','present' as const]]);
  return mergeTimeline([server('s-both',now-1*day),server('s-cloud',now-3*day)],
    [phone('p-only',now,{cachedStatus:missing}),phone('p-unchecked',now-2*day),phone('p-both',now-1*day,{backups:[done('s-both')]}),phone('p-receipt',now-4*day,{backups:[done('s-receipt')]})],
    {receipts,horizon:-Infinity,phoneTiles:true,limited:false});
}

test('a both tile keeps its phone item without becoming a phone tile, and a receipt tile knows its copy',()=>{
  const slots=mixed(),byId=new Map(slots.map(slot=>[slot.id,slot]));
  expect(byId.get('s-both')).toMatchObject({presence:'both',phoneCopy:{id:'p-both'}});
  expect(byId.get('s-both')!.phone).toBeUndefined();
  expect(byId.get('phone:p-receipt')).toMatchObject({presence:'both',copyId:'s-receipt'});
  expect(slots.map(slotKind)).toEqual(['phone','both','checking','cloud','both']);
});

test('the planner offers only what fits the selection, with counts',()=>{
  const plan=planPhoneActions(mixed(),{deviceTrash:true});
  expect(plan.counts).toEqual({selected:5,phone:1,checking:1,both:2,cloud:1});
  expect(plan.summary).toBe('2 phone only · 2 on both · 1 only in openBacky');
  expect(plan.backUp.map(item=>item.id)).toEqual(['p-only','p-unchecked']);
  expect(plan.freeUp.map(item=>item.id)).toEqual(['p-both','p-receipt']);
  expect(plan.share).toEqual({ids:['s-both','s-cloud'],left:3});
  expect(plan.delete.map(choice=>[choice.choice,choice.phone.length,choice.openBacky,choice.unbacked])).toEqual([
    ['phone',4,[],2],['openbacky',0,['s-both','s-cloud','s-receipt'],0],['everywhere',4,['s-both','s-cloud','s-receipt'],2]]);
  // Checking tiles are never safe to free up.
  expect(planPhoneActions(mixed().filter(slot=>slotKind(slot)==='checking'),{deviceTrash:true}).freeUp).toEqual([]);
});

test('without device trash the phone choices disappear, with a reason',()=>{
  const plan=planPhoneActions(mixed(),{deviceTrash:false});
  expect(plan.delete.map(choice=>choice.choice)).toEqual(['openbacky']);
  expect(plan.freeUp).toEqual([]);
  expect(plan.notes[0]).toContain('Android 11');
  expect(plan.backUp).toHaveLength(2);
});

test('cloud-only and both-only selections',()=>{
  const slots=mixed();
  expect(planPhoneActions(slots.filter(slot=>slot.id==='s-cloud'),{deviceTrash:true}).delete.map(choice=>choice.choice)).toEqual(['openbacky']);
  const both=slots.filter(slot=>slotKind(slot)==='both');
  expect(planPhoneActions(both,{deviceTrash:true}).delete.map(choice=>choice.choice)).toEqual(['phone','openbacky','everywhere']);
  expect(deleteHeading(both)).toMatchObject({title:'Delete 2 photos?',where:'Both are on this phone and in openBacky.'});
  expect(deleteHeading(slots).where).toBe('2 only on this phone, 2 on both, 1 only in openBacky.');
  expect(onlyCopyWarning([phone('a'),phone('b')],0)).toBe('2 aren’t backed up. Deleting them from this phone removes the only copy (recoverable from the phone\'s trash for about 30 days).');
  expect(onlyCopyWarning([phone('a')],1)).toContain('isn’t confirmed in openBacky');
});

test('server calls never see phone tile ids',()=>{
  expect(serverIds(new Set(['s1','phone:p1','s2','phone:p2']))).toEqual(['s1','s2']);
  expect(serverIds([])).toEqual([]);
});

test('Free up verifies at the moment of action: unconfirmed and changed items stay on the phone',async()=>{
  const items=[phone('ok',now,{backups:[done('e1')]}),phone('gone',now,{backups:[done('e2')]}),phone('edited',now,{backups:[done('e3')]})];
  const calls:string[]=[];
  const result=await confirmPhoneCopies([...items,items[0]],{
    list:async query=>{calls.push('list:'+query.ids!.join(','));return page([items[0],items[1],{...items[2],revision:'edited-2'}]);},
    owns:async()=>true,
    verify:async(current,owned)=>{expect(owned).toBe(true);return current.map(item=>({...item,backupState:item.id==='ok'?'backed-up':'not-backed-up',verifiedBackup:item.id==='ok'?item.backups[0]:null}) as VerifiedDeviceMedia);},
  });
  expect(calls).toEqual(['list:ok,gone,edited']);
  expect(result.confirmed.map(item=>item.id)).toEqual(['ok']);
  expect(result.unconfirmed.map(item=>item.id)).toEqual(['gone']);
  expect(result.changed.map(item=>item.id)).toEqual(['edited']);
  // Another account's device confirms nothing.
  const foreign=await confirmPhoneCopies(items,{list:async()=>page(items),owns:async()=>false,verify:async(current,owned)=>current.map(item=>({...item,backupState:'unknown',verifiedBackup:owned?item.backups[0]:null}) as VerifiedDeviceMedia)});
  expect(foreign.confirmed).toEqual([]);
});

test('the phone trash counts only what the phone no longer lists; cancel and errors trash nothing',async()=>{
  const items=[phone('a'),phone('b')];
  const ok=await trashPhoneItems(items,{trash:async()=>({status:'accepted',accepted:2}),list:async()=>page([])});
  expect(ok.trashed.map(item=>item.id)).toEqual(['a','b']);
  const cancelled=await trashPhoneItems(items,{trash:async()=>({status:'ignored',accepted:0}),list:async()=>{throw new Error('not called');}});
  expect(cancelled).toMatchObject({cancelled:true,trashed:[]});
  const busy=await trashPhoneItems(items,{trash:async()=>{throw new Error('Finish the current trash confirmation first.');},list:async()=>page(items)});
  expect(busy).toMatchObject({error:'Finish the current trash confirmation first.',trashed:[]});
  const unsure=await trashPhoneItems(items,{trash:async()=>({status:'accepted',accepted:2}),list:async()=>{throw new Error('offline');}});
  expect(unsure).toMatchObject({unsure:true,trashed:[]});
  const partly=await trashPhoneItems(items,{trash:async()=>({status:'accepted',accepted:2}),list:async()=>page([items[1]])});
  expect(partly.trashed.map(item=>item.id)).toEqual(['a']);expect(partly.kept.map(item=>item.id)).toEqual(['b']);
});

test('Delete everywhere runs the phone step first and deletes nothing in openBacky when it does not finish',async()=>{
  const both=phone('p-both'),only=phone('p-only');
  const targets=[{id:'s-both',phoneId:'p-both'},{id:'s-cloud'}];
  for(const outcome of [{cancelled:true},{error:'SYNC_STOPPED'},{unsure:true}] as Partial<PhoneTrashResult>[]){
    const order:string[]=[];
    const result=await deleteEverywhere([both,only],targets,{
      trashPhone:async items=>{order.push('phone:'+items.length);return {trashed:[],kept:items,cancelled:false,error:'',unsure:false,...outcome};},
      trashOpenBacky:async ids=>{order.push('openbacky:'+ids.join(','));return {done:ids,failed:[]};},
    });
    expect(order).toEqual(['phone:2']);
    expect(result.openBacky).toBeNull();
    expect(result.skipped).toEqual(['s-both','s-cloud']);
  }
  const order:string[]=[];
  const result=await deleteEverywhere([both,only],[...targets,{id:'s-kept',phoneId:'p-kept'}],{
    trashPhone:async items=>{order.push('phone');return {trashed:items,kept:[],cancelled:false,error:'',unsure:false};},
    trashOpenBacky:async ids=>{order.push('openbacky:'+ids.join(','));return {done:ids,failed:[]};},
  });
  // Only copies whose phone item was trashed (or which had none here) go to openBacky Trash.
  expect(order).toEqual(['phone','openbacky:s-both,s-cloud']);
  expect(result.skipped).toEqual(['s-kept']);
});

test('Back up re-uploads a photo whose receipt points at a copy in openBacky Trash',async()=>{
  const item=phone('p',now,{backups:[done('trashed-entry')]});
  const uploads:unknown[]=[];
  const result=await backUpPhoneItems([item],{destination:{connectorId:null,parentId:'auto'},preserveFolders:true,createAlbums:false,deviceSessionId:'session'},{
    list:async()=>page([item]),owns:async()=>true,
    // The receipt's HEAD answered 404: verifyDeviceMedia calls it not backed up.
    verify:async current=>current.map(value=>({...value,backupState:'not-backed-up',verifiedBackup:null}) as VerifiedDeviceMedia),
    copies:async()=>false,pages:async function*(){yield [];},
    upload:async input=>{uploads.push(input);return {jobs:[{id:'job-new',state:'QUEUED'}],skipped:0};},
  });
  expect(result.queued).toBe(1);
  expect(uploads).toEqual([{items:[{id:'p',revision:'p-1'}],destination:{connectorId:null,parentId:'auto'},preserveFolders:true,createAlbums:false,deviceSessionId:'session'}]);
  // A changed device connection queues nothing.
  await expect(backUpPhoneItems([item],{destination:{connectorId:null,parentId:null},preserveFolders:true,createAlbums:false,deviceSessionId:'other'},{list:async()=>page([item]),owns:async()=>true,verify:async()=>[],copies:async()=>false,upload:async()=>{throw new Error('not called');}})).rejects.toThrow('connection changed');
});
