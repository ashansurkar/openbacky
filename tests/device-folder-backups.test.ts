import {afterEach,expect,test} from 'bun:test';
import {checkDeviceFolderBackups,folderCheckStats,nativeMissingFiles,type FolderCheckStage} from '../src/lib/device-folder-backups';
import type {DeviceMedia,DeviceMediaPage,DeviceMediaQuery} from '../src/lib/native-sync-contract';
const originalFetch=globalThis.fetch,originalLocation=globalThis.location;
afterEach(()=>{globalThis.fetch=originalFetch;Object.defineProperty(globalThis,'location',{value:originalLocation,configurable:true});});
const destination={connectorId:null,parentId:'nested-waitomo'};
const item:DeviceMedia={id:'external:1',revision:'current',name:'waitomo.jpg',kind:'image',size:12,addedAt:1,modifiedAt:1,folderId:'Waitomo',folderPath:'MySdCard/waitomo',backups:[]};
const page=(items:DeviceMedia[],nextCursor:string|null=null):DeviceMediaPage=>({items,total:items.length,nextCursor,deviceSessionId:'phone',origin:'https://example.test',limitedAccess:false});
function setup(){
  Object.defineProperty(globalThis,'location',{value:new URL('https://example.test'),configurable:true});
  globalThis.fetch=(async(path,options)=>{
    expect(new Headers(options?.headers).has('X-Openbacky-Space')).toBe(false);
    if(String(path)==='/api/device-sessions')return Response.json({deviceSessions:[{id:'phone'}]});
    if(options?.method==='HEAD')return new Response(null,{headers:{'Content-Length':'12'}});
    if(String(path).includes('/fingerprint'))return Response.json({algorithm:'sha256-8m-v1',chunkSize:8*1024*1024,size:12,digests:['a'.repeat(64)]});
    return Response.json({entries:[{id:'old-copy',name:'renamed.jpg',size:12,created:1,parent:destination.parentId,connector_id:null}],nextCursor:null});
  }) as typeof fetch;
}
const receipt={jobId:'receipt',state:'COMPLETE' as const,entryId:'old-copy',destination};
test('folder matching reuses current receipts in another destination, not just exact destination counts',async()=>{
  setup();const bridge={listDeviceMedia:async()=>page([{...item,backups:[receipt]}]),verifyDeviceCopy:async()=>{throw new Error('Already confirmed');}};
  const checked=await checkDeviceFolderBackups(bridge,'phone',new AbortController().signal,'Waitomo',{connectorId:null,parentId:'backup-root'});
  expect(checked[0].verifiedBackup?.destination).toEqual(destination);
});
test('recovers a renamed historical copy, rereads its current revision and verifies remote availability',async()=>{
  setup();let recovered=false;const queries:DeviceMediaQuery[]=[];
  const bridge={listDeviceMedia:async(query:DeviceMediaQuery)=>{queries.push(query);return page([{...item,backups:recovered?[receipt]:[]}]);},verifyDeviceCopy:async(input:any)=>{
    expect(input.destination).toEqual(destination);expect(input.digests).toEqual(['a'.repeat(64)]);recovered=true;return {verified:true};
  }};
  const checked=await checkDeviceFolderBackups(bridge,'phone',new AbortController().signal,'Waitomo');
  expect(checked[0].verifiedBackup?.entryId).toBe('old-copy');expect(queries.at(-1)?.ids).toEqual([item.id]);
});
test('same-size files whose bytes differ remain eligible for upload',async()=>{
  setup();const checked=await checkDeviceFolderBackups({listDeviceMedia:async()=>page([item]),verifyDeviceCopy:async()=>({verified:false})},'phone',new AbortController().signal);
  expect(checked[0].backupState).toBe('not-backed-up');expect(checked[0].verifiedBackup).toBeNull();
});
test('missing remote entries are not counted and offline status stays unknown',async()=>{
  setup();const base=globalThis.fetch;
  for(const status of [404,503]){
    globalThis.fetch=(async(path,options)=>options?.method==='HEAD'?new Response(null,{status}):String(path).includes('/entries?')?Response.json({entries:[],nextCursor:null}):base(path,options)) as typeof fetch;
    const checked=await checkDeviceFolderBackups({listDeviceMedia:async()=>page([{...item,backups:[receipt]}]),verifyDeviceCopy:async()=>({verified:false})},'phone',new AbortController().signal);
    expect(checked[0].backupState).toBe(status===404?'not-backed-up':'unknown');expect(checked[0].verifiedBackup).toBeNull();
  }
});
test('checks all pages and rejects a repeated cursor or a changed session',async()=>{
  setup();let calls=0;
  const bridge={listDeviceMedia:async()=>{calls++;return page([{...item,id:'external:'+calls,backups:[receipt]}],calls===1?'next':null);},verifyDeviceCopy:async()=>({verified:false})};
  expect(await checkDeviceFolderBackups(bridge,'phone',new AbortController().signal)).toHaveLength(2);
  bridge.listDeviceMedia=async()=>({...page([],'loop')});
  await expect(checkDeviceFolderBackups(bridge,'phone',new AbortController().signal)).rejects.toThrow('finish checking');
  bridge.listDeviceMedia=async()=>({...page([]),deviceSessionId:'other'});
  await expect(checkDeviceFolderBackups(bridge,'phone',new AbortController().signal)).rejects.toThrow('connection changed');
});
test('another browser account, edits during recovery, and aborted checks fail closed',async()=>{
  setup();const signal=new AbortController();
  const bridge={listDeviceMedia:async(query:DeviceMediaQuery)=>page([{...item,revision:query.ids?'edited':'current'}]),verifyDeviceCopy:async()=>({verified:true})};
  await expect(checkDeviceFolderBackups(bridge,'phone',signal.signal)).rejects.toThrow('file changed');
  signal.abort();await expect(checkDeviceFolderBackups(bridge,'phone',signal.signal)).rejects.toThrow('cancelled');
  globalThis.fetch=(async()=>Response.json({deviceSessions:[{id:'another-account-phone'}]})) as typeof fetch;
  await expect(checkDeviceFolderBackups(bridge,'phone',new AbortController().signal)).rejects.toThrow('connection changed');
});

test('offset pages with a changed media snapshot cannot silently omit files',async()=>{
  setup();let calls=0;
  const bridge={listDeviceMedia:async()=>({...page([],++calls===1?'next':null),snapshot:String(calls)}),verifyDeviceCopy:async()=>({verified:false})};
  await expect(checkDeviceFolderBackups(bridge,'phone',new AbortController().signal)).rejects.toThrow('folder changed');
});

test('reports the failing fingerprint stage without passing file or account data to diagnostics',async()=>{
  setup();const base=globalThis.fetch;
  globalThis.fetch=(async(path,options)=>String(path).endsWith('/fingerprint')?new Response(null,{status:503}):base(path,options)) as typeof fetch;
  const bridge={listDeviceMedia:async()=>page([item]),verifyDeviceCopy:async()=>({verified:false})};
  const stages:FolderCheckStage[]=[];
  await expect(checkDeviceFolderBackups(bridge,'phone',new AbortController().signal,undefined,null,undefined,stage=>stages.push(stage))).rejects.toThrow('Could not check the saved file fingerprint');
  expect(stages).toEqual(['device-catalog','account-ownership','catalog-pagination','verify-receipts','find-saved-copies','read-fingerprint']);
});

test('maps native comparison errors to fixed codes and discards unrecognized details',async()=>{
  for(const [failure,expected] of [
    [new Error('Device file is no longer accessible.'),'compare-device-file-unreadable'],
    [{message:'Device file changed during comparison.'},'compare-device-file-changed'],
    [new Error('Invalid copy checksums.'),'compare-device-file-checksums'],
    [new Error('Device connection changed during verification.'),'compare-device-file-connection'],
    [{code:'DESTINATION_UNAVAILABLE',message:'Private data'},'compare-device-file-destination'],
    [new Error('Could not read content://private/path'),'compare-device-file'],
  ] as const){
    setup();const stages:FolderCheckStage[]=[];
    const bridge={listDeviceMedia:async()=>page([item]),verifyDeviceCopy:async()=>{throw failure;}};
    await expect(checkDeviceFolderBackups(bridge,'phone',new AbortController().signal,undefined,null,undefined,stage=>stages.push(stage))).rejects.toBe(failure);
    expect(stages.at(-1)).toBe(expected);
  }
});

test('photo-only checks ignore an unselected video with unavailable backup',async()=>{
  setup();const base=globalThis.fetch;
  globalThis.fetch=(async(path,options)=>String(path).includes('video-copy')?new Response(null,{status:503}):base(path,options)) as typeof fetch;
  const photo={...item,backups:[receipt]};
  const video={...item,id:'video',kind:'video' as const,backups:[{...receipt,entryId:'video-copy'}]};
  const bridge={listDeviceMedia:async()=>page([photo,video]),verifyDeviceCopy:async()=>{throw new Error('Unexpected recovery');}};
  const checked=await checkDeviceFolderBackups(bridge,'phone',new AbortController().signal,'Waitomo',null,['image']);
  expect(checked).toHaveLength(1);expect(checked[0].verifiedBackup?.entryId).toBe('old-copy');
});

test('incremental checks deliver the first verified batch before checking later receipts',async()=>{
  setup();const base=globalThis.fetch;let heads=0;const delivered:number[]=[];
  globalThis.fetch=(async(path,options)=>{if(options?.method==='HEAD')heads++;return base(path,options);}) as typeof fetch;
  const items=Array.from({length:201},(_,i)=>({...item,id:`external:${i}`,backups:[{...receipt,entryId:`entry-${i}`}]}));
  const bridge={listDeviceMedia:async()=>page(items),verifyDeviceCopy:async()=>({verified:false})};
  const checked=await checkDeviceFolderBackups(bridge,'phone',new AbortController().signal,undefined,null,undefined,undefined,async batch=>{
    delivered.push(batch.length);expect(heads).toBe(delivered.reduce((a,b)=>a+b,0));
  });
  expect(delivered).toEqual([100,100,1]);expect(checked).toHaveLength(201);
});

test('cancel releases a stalled native catalog and late completion never queues files',async()=>{
  setup();const controller=new AbortController();let resolve!:(value:DeviceMediaPage)=>void,queued=0;
  const pending=new Promise<DeviceMediaPage>(done=>{resolve=done;});
  const result=checkDeviceFolderBackups({listDeviceMedia:()=>pending,verifyDeviceCopy:async()=>({verified:false})},'phone',controller.signal,undefined,null,undefined,undefined,async()=>{queued++;});
  controller.abort();await expect(result).rejects.toThrow('cancelled');resolve(page([item]));await Promise.resolve();expect(queued).toBe(0);
});
test('progress reports catalog totals and completed batches',async()=>{
  setup();const progress:any[]=[];
  await checkDeviceFolderBackups({listDeviceMedia:async()=>page([{...item,backups:[receipt]}]),verifyDeviceCopy:async()=>({verified:false})},'phone',new AbortController().signal,undefined,null,undefined,undefined,async()=>{},value=>progress.push(value));
  expect(progress.some(value=>value.scanned===1&&value.total===1)).toBe(true);expect(progress.at(-1).checked).toBe(1);
});

const noLibrarySearch=()=>{
  setup();const base=globalThis.fetch;const paths:string[]=[];
  globalThis.fetch=(async(path,options)=>{paths.push(String(path));return base(path,options);}) as typeof fetch;
  return paths;
};
const nativeVerdict=(checkedAt:number)=>({...item,cachedStatus:{state:'not-backed-up' as const,entryId:null,checkedAt}});
test('a fresh native not-backed-up verdict queues without searching the library',async()=>{
  const paths=noLibrarySearch();const queries:DeviceMediaQuery[]=[];let compared=0,queued=0;
  const bridge={listDeviceMedia:async(query:DeviceMediaQuery)=>{queries.push(query);return page([nativeVerdict(Date.now()-1000)]);},verifyDeviceCopy:async()=>{compared++;return {verified:true};}};
  const checked=await checkDeviceFolderBackups(bridge,'phone',new AbortController().signal,undefined,null,undefined,undefined,async batch=>{queued+=batch.length;},undefined,'account');
  expect(queries[0].cacheAccountId).toBe('account');
  expect(checked[0].backupState).toBe('not-backed-up');expect(queued).toBe(1);
  expect(compared).toBe(0);expect(paths.filter(path=>path.startsWith('/api/entries'))).toEqual([]);
});
test('a stale native verdict is searched again',async()=>{
  const paths=noLibrarySearch();
  const bridge={listDeviceMedia:async()=>page([nativeVerdict(Date.now()-7*86_400_000-1)]),verifyDeviceCopy:async()=>({verified:false})};
  await checkDeviceFolderBackups(bridge,'phone',new AbortController().signal,undefined,null,undefined,undefined,undefined,undefined,'account');
  expect(paths.some(path=>path.startsWith('/api/entries?'))).toBe(true);
});
test('native verdicts are ignored unless the caller names the account',async()=>{
  const paths=noLibrarySearch();const queries:DeviceMediaQuery[]=[];
  const bridge={listDeviceMedia:async(query:DeviceMediaQuery)=>{queries.push(query);return page([nativeVerdict(Date.now())]);},verifyDeviceCopy:async()=>({verified:false})};
  await checkDeviceFolderBackups(bridge,'phone',new AbortController().signal);
  expect('cacheAccountId' in queries[0]).toBe(false);expect(paths.some(path=>path.startsWith('/api/entries?'))).toBe(true);
});
test('a native verdict never overrides a file that is still uploading',async()=>{
  noLibrarySearch();const uploading={jobId:'job',state:'RUNNING' as const,entryId:null,destination};
  const bridge={listDeviceMedia:async()=>page([{...nativeVerdict(Date.now()),backups:[uploading]}]),verifyDeviceCopy:async()=>({verified:false})};
  const checked=await checkDeviceFolderBackups(bridge,'phone',new AbortController().signal,undefined,null,undefined,undefined,undefined,undefined,'account');
  expect(checked[0].backupState).toBe('uploading');
});

const backedUpVerdict=(checkedAt:number,entryId='old-copy')=>({...item,backups:[receipt],cachedStatus:{state:'backed-up' as const,entryId,checkedAt}});
const headCounter=()=>{setup();const base=globalThis.fetch;const heads={count:0};globalThis.fetch=(async(path,options)=>{if(options?.method==='HEAD')heads.count++;return base(path,options);}) as typeof fetch;return heads;};
test('a fresh native backed-up verdict skips the per-file receipt request',async()=>{
  const heads=headCounter();const progress:any[]=[];
  const bridge={listDeviceMedia:async()=>page([backedUpVerdict(Date.now())]),verifyDeviceCopy:async()=>({verified:false})};
  const checked=await checkDeviceFolderBackups(bridge,'phone',new AbortController().signal,undefined,null,undefined,undefined,async()=>{},value=>progress.push(value),'account');
  expect(heads.count).toBe(0);expect(checked[0].backupState).toBe('backed-up');expect(checked[0].verifiedBackup?.entryId).toBe('old-copy');expect(progress.at(-1).checked).toBe(1);
});
test('a stale, mismatched or unnamed native verdict still verifies the receipt',async()=>{
  for(const [verdict,account] of [[backedUpVerdict(Date.now()-86_400_001),'account'],[backedUpVerdict(Date.now(),'other-entry'),'account'],[backedUpVerdict(Date.now()),undefined]] as const){
    const heads=headCounter();
    const bridge={listDeviceMedia:async()=>page([verdict]),verifyDeviceCopy:async()=>({verified:false})};
    const checked=await checkDeviceFolderBackups(bridge,'phone',new AbortController().signal,undefined,null,undefined,undefined,undefined,undefined,account);
    expect(heads.count).toBe(1);expect(checked[0].backupState).toBe('backed-up');
  }
});
test('verified and unverified files in one batch keep their catalog order',async()=>{
  const heads=headCounter();const second={...item,id:'external:2',backups:[{...receipt,entryId:'old-copy'}]};
  const bridge={listDeviceMedia:async()=>page([backedUpVerdict(Date.now()),second]),verifyDeviceCopy:async()=>({verified:false})};
  const checked=await checkDeviceFolderBackups(bridge,'phone',new AbortController().signal,undefined,null,undefined,undefined,async()=>{},undefined,'account');
  expect(checked.map(entry=>entry.id)).toEqual([item.id,'external:2']);expect(heads.count).toBe(1);
});

test('diagnostic stats record which path each file took without any file details',async()=>{
  headCounter();
  const bridge={listDeviceMedia:async()=>page([backedUpVerdict(Date.now()),{...nativeVerdict(Date.now()),id:'external:2'}]),verifyDeviceCopy:async()=>({verified:false})};
  await checkDeviceFolderBackups(bridge,'phone',new AbortController().signal,undefined,null,undefined,undefined,async()=>{},undefined,'account');
  const stats=folderCheckStats()!;
  expect(stats).toMatchObject({native:true,files:2,batches:1,nativeBackedUp:1,nativeMissing:1,receiptProbes:1,searched:0});
  expect(JSON.stringify(stats)).not.toMatch(/external|waitomo|entry/i);
});
test('streams only fresh native missing verdicts for never-queued files while the scan runs',async()=>{
  setup();const now=Date.now(),queries:DeviceMediaQuery[]=[];
  const missing=(id:string,extra:Partial<DeviceMedia>={})=>({...item,id,cachedStatus:{state:'not-backed-up' as const,checkedAt:now},...extra});
  const items=[missing('a'),missing('b',{backups:[receipt]}),missing('c',{cachedStatus:{state:'not-backed-up',checkedAt:now-7*86_400_000-1}}),{...item,id:'d'},missing('e',{kind:'video'}),missing('f')];
  const bridge={listDeviceMedia:async(query:DeviceMediaQuery)=>{queries.push(query);return page(items);},verifyDeviceCopy:async()=>({verified:false})};
  const found=await nativeMissingFiles(bridge,'phone',new AbortController().signal,'Waitomo',['image'],'account',new Set(['f']));
  expect(found.map(file=>file.id)).toEqual(['a']);expect(queries[0].cacheAccountId).toBe('account');
  const other={...bridge,listDeviceMedia:async()=>({...page(items),deviceSessionId:'other'})};
  await expect(nativeMissingFiles(other,'phone',new AbortController().signal,'Waitomo',['image'],'account',new Set())).rejects.toThrow('connection changed');
});
