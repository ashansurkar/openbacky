import {afterEach,describe,expect,test} from 'bun:test';
import {verifyDeviceMedia,sameRevision,unconfirmedCount,findDeviceCopies,recoverDeviceBackups,copyDigests,DEVICE_COMPARE_CHUNK} from '../src/lib/device-library';
import type {DeviceMedia} from '../src/lib/native-sync-contract';
const originalFetch=globalThis.fetch;
afterEach(()=>{globalThis.fetch=originalFetch;});
const item:DeviceMedia={id:'external:1',revision:'v1',name:'photo.jpg',kind:'image',size:12,addedAt:1,modifiedAt:1,folderId:'Camera',folderPath:'Camera',backups:[{jobId:'job1',state:'COMPLETE',entryId:'entry1',destination:{connectorId:null,parentId:null}}]};
describe('Device library confirmation',()=>{
  test('confirms completed revision only after owned remote availability and size checks',async()=>{
    const calls:string[]=[];globalThis.fetch=(async(path,options)=>{calls.push(String(path));expect(options?.method).toBe('HEAD');return new Response(null,{headers:{'Content-Length':'12'}});}) as typeof fetch;
    const result=await verifyDeviceMedia([item],true);expect(result[0].backupState).toBe('backed-up');expect(result[0].verifiedBackup?.entryId).toBe('entry1');expect(unconfirmedCount(result)).toBe(0);expect(calls).toEqual(['/api/entries/entry1/download']);
  });
  test('account mismatch never requests or confirms another account backup',async()=>{
    globalThis.fetch=(async()=>{throw new Error('must not be called');}) as typeof fetch;
    const result=await verifyDeviceMedia([item],false);expect(result[0].backupState).toBe('unknown');expect(result[0].verifiedBackup).toBeNull();expect(unconfirmedCount(result)).toBe(1);
  });
  test('missing, wrong-sized and offline remote copies cannot authorize cleanup',async()=>{
    for(const response of [new Response(null,{status:404}),new Response(null,{headers:{'Content-Length':'13'}}),new Response(null,{status:503})]){
      globalThis.fetch=(async()=>response) as typeof fetch;expect((await verifyDeviceMedia([item],true))[0].verifiedBackup).toBeNull();
    }
    globalThis.fetch=(async()=>{throw new Error('offline');}) as typeof fetch;expect((await verifyDeviceMedia([item],true))[0].backupState).toBe('unknown');
  });
  test('pending or failed uploads never display a solid backup badge',async()=>{
    globalThis.fetch=(async()=>{throw new Error('must not be called');}) as typeof fetch;
    for(const state of ['QUEUED','COMPLETING','FAILED_RETRYABLE','FAILED_PERMANENT'] as const){const result=await verifyDeviceMedia([{...item,backups:[{...item.backups[0],state}]}],true);expect(result[0].verifiedBackup).toBeNull();expect(result[0].backupState).not.toBe('backed-up');}
  });
  test('a second accessible confirmed backup can be reused after the first disappears',async()=>{
    globalThis.fetch=(async path=>new Response(null,{status:String(path).includes('entry1')?404:200,headers:{'Content-Length':'12'}})) as typeof fetch;
    const result=await verifyDeviceMedia([{...item,backups:[...item.backups,{...item.backups[0],entryId:'entry2'}]}],true);expect(result[0].verifiedBackup?.entryId).toBe('entry2');
  });
  test('same name and byte size cannot substitute for an unchanged revision',()=>{
    expect(sameRevision(item,{...item,revision:'edited'})).toBe(false);expect(sameRevision(item,{...item,id:'another-file'})).toBe(false);
  });
});
describe('Existing copy verification',()=>{
  test('finds UUID-named automatic backups after local upload history is lost',async()=>{
    globalThis.fetch=(async(path,options)=>{
      expect(new Headers(options?.headers).has('X-Openbacky-Space')).toBe(false);
      const url=new URL(String(path),'https://example.test');
      return Response.json({entries:url.searchParams.get('q')?[]:[{id:'old-backup',name:'e2785ef2-6990-4118-a847-8a9160d10af8.jpg',size:item.size,created:1}],nextCursor:null});
    }) as typeof fetch;
    expect((await findDeviceCopies(item)).map(copy=>copy.id)).toEqual(['old-backup']);
  });
  test('searches own library across storage and ranks metadata without confirming it',async()=>{
    const paths:string[]=[];
    globalThis.fetch=(async(path,options)=>{paths.push(String(path));expect(new Headers(options?.headers).has('X-Openbacky-Space')).toBe(false);return Response.json({entries:paths.length===1?[
      {id:'later',name:item.name,size:12,created:9999},
      {id:'wrong-size',name:item.name,size:13,created:1},
      {id:'wrong-name',name:'different.jpg',size:12,created:1}
    ]:[{id:'same-date',name:item.name,size:12,created:1}],nextCursor:paths.length===1?'page-2':null});}) as typeof fetch;
    const copies=await findDeviceCopies(item);expect(copies.map(copy=>copy.id)).toEqual(['same-date','later','wrong-name']);expect(copies[0].dateMatch).toBe(true);
    expect(new URL(paths[0],'https://example.test').searchParams.has('q')).toBe(false);expect(paths[0]).toContain('connector=all');expect(paths[1]).toContain('cursor=page-2');
    expect(item.backups).toHaveLength(1);
  });
  test('recovers renamed copies only after byte comparison and scans the catalog once per batch',async()=>{
    let listings=0;const verified:string[]=[];
    globalThis.fetch=(async(path)=>{
      if(String(path).endsWith('/fingerprint'))return new Response(null,{status:404});
      if(String(path).includes('/download'))return new Response('x'.repeat(12));
      listings++;return Response.json({entries:[{id:'candidate',name:'uuid.jpg',size:12,created:1}],nextCursor:null});
    }) as typeof fetch;
    const recovered=await recoverDeviceBackups([item,{...item,id:'different-content'}],async(local,remote,digests)=>{
      verified.push(local.id);expect(remote.id).toBe('candidate');expect(digests).toEqual([new Bun.CryptoHasher('sha256').update('x'.repeat(12)).digest('hex')]);
      return local.id===item.id;
    });
    expect([...recovered]).toEqual([item.id]);expect(verified).toEqual([item.id,'different-content']);expect(listings).toBe(1);
  });
  test('failed or incomplete recovery cannot silently proceed to another upload',async()=>{
    let compares=0;
    globalThis.fetch=(async()=>Response.json({entries:[],nextCursor:'repeated'})) as typeof fetch;
    await expect(recoverDeviceBackups([item],async()=>{compares++;return true;})).rejects.toThrow('Could not finish');
    globalThis.fetch=(async()=>new Response(null,{status:503})) as typeof fetch;
    await expect(recoverDeviceBackups([item],async()=>{compares++;return true;})).rejects.toThrow();
    expect(compares).toBe(0);
  });
  test('large libraries are searched past 200 pages before deciding to upload',async()=>{
    let pages=0;
    globalThis.fetch=(async()=>Response.json({entries:++pages===201?[{id:'old-backup',name:'uuid.jpg',size:12,created:1}]:[],nextCursor:pages<201?String(pages):null})) as typeof fetch;
    expect((await findDeviceCopies(item)).map(copy=>copy.id)).toEqual(['old-backup']);expect(pages).toBe(201);
  });
  test('streams ranges and checksums every byte including the final partial chunk',async()=>{
    const bytes=new Uint8Array(DEVICE_COMPARE_CHUNK+17).fill(42),ranges:string[]=[],progress:number[]=[];
    globalThis.fetch=(async(_path,options)=>{const range=new Headers(options?.headers).get('Range')!;ranges.push(range);const [,start,end]=/bytes=(\d+)-(\d+)/.exec(range)!;return new Response(bytes.slice(Number(start),Number(end)+1),{status:206,headers:{'Content-Range':`bytes ${start}-${end}/${bytes.length}`}});}) as typeof fetch;
    const digests=await copyDigests({id:'entry',size:bytes.length},value=>progress.push(value));
    expect(ranges).toEqual([`bytes=0-${DEVICE_COMPARE_CHUNK-1}`,`bytes=${DEVICE_COMPARE_CHUNK}-${bytes.length-1}`]);expect(progress).toEqual([DEVICE_COMPARE_CHUNK,bytes.length]);
    for(let i=0;i<digests.length;i++)expect(digests[i]).toBe(new Bun.CryptoHasher('sha256').update(bytes.slice(i*DEVICE_COMPARE_CHUNK,(i+1)*DEVICE_COMPARE_CHUNK)).digest('hex'));
  });
  test('rejects oversized, truncated and incorrect range responses',async()=>{
    for(const response of [new Response('too long'),new Response(''),new Response('x',{status:206,headers:{'Content-Range':'bytes 0-0/2'}})]){
      globalThis.fetch=(async()=>response) as typeof fetch;await expect(copyDigests({id:'entry',size:1})).rejects.toThrow();
    }
    globalThis.fetch=(async()=>new Response('x')) as typeof fetch;await expect(copyDigests({id:'entry',size:DEVICE_COMPARE_CHUNK+1})).rejects.toThrow();
    await expect(copyDigests({id:'entry',size:0})).rejects.toThrow();
  });
});

test('pending local cards never imply a verified backup before account and remote checks',async()=>{
  const {pendingDeviceMedia}=await import('../src/lib/device-library');
  const pending=pendingDeviceMedia([item,{...item,id:'new',backups:[]}]);
  expect(pending.map(item=>item.backupState)).toEqual(['checking','not-backed-up']);
  expect(pending.every(item=>item.verifiedBackup===null)).toBe(true);expect(unconfirmedCount(pending)).toBe(2);
});


test('saved server fingerprints avoid cloud downloads and invalid responses never fall back silently',async()=>{
  const {deviceCopyDigests}=await import('../src/lib/device-library');const paths:string[]=[];
  const fingerprint={algorithm:'sha256-8m-v1',chunkSize:DEVICE_COMPARE_CHUNK,size:12,digests:['a'.repeat(64)]};
  globalThis.fetch=(async path=>{paths.push(String(path));return Response.json(fingerprint);}) as typeof fetch;
  expect(await deviceCopyDigests({id:'saved',size:12})).toEqual(fingerprint.digests);expect(paths).toEqual(['/api/entries/saved/fingerprint']);
  for(const value of [{...fingerprint,algorithm:'unknown'},{...fingerprint,size:13},{...fingerprint,digests:['forged']}]){
    globalThis.fetch=(async()=>Response.json(value)) as typeof fetch;await expect(deviceCopyDigests({id:'saved',size:12})).rejects.toThrow('unavailable or changed');
  }
  globalThis.fetch=(async()=>new Response(null,{status:503})) as typeof fetch;await expect(deviceCopyDigests({id:'saved',size:12})).rejects.toThrow('Could not check');
});

test('a cached badge renders immediately but never supplies cleanup confirmation',async()=>{
  const {pendingDeviceMedia}=await import('../src/lib/device-library');
  const cached={...item,cachedStatus:{state:'backed-up' as const,entryId:'entry1',checkedAt:Date.now()}};
  const displayed=pendingDeviceMedia([cached])[0];
  expect(displayed.backupState).toBe('backed-up');expect(displayed.verifiedBackup).toBeNull();expect(unconfirmedCount([displayed])).toBe(1);
  expect(pendingDeviceMedia([{...cached,cachedStatus:{...cached.cachedStatus,checkedAt:Date.now()-86_400_001}}])[0].backupState).toBe('checking');
});

test('a native miss stays trusted for a week while a native match expires daily',async()=>{
  const {pendingDeviceMedia,nativeMissing}=await import('../src/lib/device-library');
  const missing=(age:number)=>({...item,backups:[],cachedStatus:{state:'not-backed-up' as const,entryId:null,checkedAt:Date.now()-age}});
  expect(nativeMissing(missing(6*86_400_000))).toBe(true);expect(pendingDeviceMedia([missing(6*86_400_000)])[0].backupState).toBe('not-backed-up');
  expect(nativeMissing(missing(7*86_400_000+1))).toBe(false);
  expect(nativeMissing({...missing(0),cachedStatus:{state:'backed-up',entryId:'entry1',checkedAt:Date.now()}})).toBe(false);
});

test('one slow availability check does not hold back other completed cards',async()=>{
  let release!:()=>void;const waiting=new Promise<void>(resolve=>release=resolve),updates:string[]=[];
  globalThis.fetch=(async path=>{if(String(path).includes('entry1'))await waiting;return new Response(null,{headers:{'Content-Length':'12'}});}) as typeof fetch;
  const other={...item,id:'other',backups:[{...item.backups[0],entryId:'fast'}]};
  const done=verifyDeviceMedia([item,other],true,undefined,batch=>updates.push(...batch.map(item=>item.id)));
  try{await new Promise(resolve=>setTimeout(resolve,10));expect(updates).toEqual(['other']);}finally{release();await done;}
});

test('backup folder descendants match before the rest of the library is even listed',async()=>{
  const requested:string[]=[],matched:string[]=[];
  globalThis.fetch=(async(path)=>{
    const url=new URL(String(path),'https://example.test');requested.push(url.pathname+url.search);
    if(url.pathname.endsWith('/fingerprint'))return new Response(null,{status:404});
    if(url.pathname.endsWith('/download'))return new Response('x'.repeat(12));
    if(url.searchParams.get('parent')==='phone')return Response.json({entries:[{id:'camera',kind:'folder',size:0}],nextCursor:null});
    if(url.searchParams.get('parent')==='camera')return Response.json({entries:[{id:'preferred',name:'uuid.jpg',size:12,parent:'camera',connector_id:null}],nextCursor:null});
    expect(matched).toEqual([item.id]);return Response.json({entries:[],nextCursor:null});
  }) as typeof fetch;
  await recoverDeviceBackups([item,{...item,id:'unmatched',size:13}],async(local)=>local.id===item.id,undefined,undefined,
    {preferredDestination:{connectorId:null,parentId:'phone'},onRecovered:async(local)=>{matched.push(local.id);}});
  expect(matched).toEqual([item.id]);expect(requested[0]).toContain('parent=phone');expect(requested.at(-1)).toContain('connector=all');
});

test('a chosen upload folder is searched alone and a removed one never falls back to the library',async()=>{
  const requested:string[]=[];
  globalThis.fetch=(async(path)=>{
    const url=new URL(String(path),'https://example.test');requested.push(url.pathname+url.search);
    if(url.searchParams.get('parent')==='removed')return Response.json({error:'Not found'},{status:404});
    if(url.searchParams.get('parent')==='chosen')return Response.json({entries:[{id:'album',kind:'folder',size:0}],nextCursor:null});
    if(url.searchParams.get('parent')==='album')return Response.json({entries:[{id:'other-size',name:'a.jpg',size:99,parent:'album',connector_id:null}],nextCursor:null});
    return Response.json({entries:[{id:'elsewhere',name:'a.jpg',size:12,parent:null,connector_id:null}],nextCursor:null});
  }) as typeof fetch;
  let compares=0;
  expect([...await recoverDeviceBackups([item],async()=>{compares++;return true;},undefined,undefined,{preferredDestination:{connectorId:null,parentId:'chosen'},preferredOnly:true})]).toEqual([]);
  expect(compares).toBe(0);expect(requested.map(path=>new URL(path,'https://example.test').searchParams.get('parent'))).toEqual(['chosen','album']);
  await expect(recoverDeviceBackups([item],async()=>true,undefined,undefined,{preferredDestination:{connectorId:null,parentId:'removed'},preferredOnly:true})).rejects.toThrow();
  expect(requested.some(path=>path.includes('connector=all'))).toBe(false);
});


test('connector-root priority stops after a match and a removed folder falls back safely',async()=>{
  for(const destination of [{connectorId:'backup-storage',parentId:null},{connectorId:null,parentId:'removed'}]){
    const calls:string[]=[];
    globalThis.fetch=(async path=>{
      const url=new URL(String(path),'https://example.test');calls.push(url.pathname+url.search);
      if(url.pathname.endsWith('/fingerprint'))return new Response(null,{status:404});
      if(url.pathname.endsWith('/download'))return new Response('x'.repeat(12));
      if(url.searchParams.get('parent')==='removed')return Response.json({error:'Not found'},{status:404});
      return Response.json({entries:[{id:'match',name:'uuid.jpg',size:12,created:1,parent:null,connector_id:'backup-storage'}],nextCursor:null});
    }) as typeof fetch;
    expect([...await recoverDeviceBackups([item],async()=>true,undefined,undefined,{preferredDestination:destination})]).toEqual([item.id]);
    if(destination.parentId)expect(calls[1]).toContain('connector=all');
    else{expect(calls[0]).toContain('connector=backup-storage');expect(calls.some(path=>path.includes('connector=all'))).toBe(false);}
  }
});

test('a transient network lookup failure retries fingerprint reads without downloading originals',async()=>{
  const {deviceCopyDigests}=await import('../src/lib/device-library');let calls=0;
  globalThis.fetch=(async path=>{expect(String(path)).toEndWith('/fingerprint');if(++calls<3)throw new TypeError('Failed to fetch');return Response.json({algorithm:'sha256-8m-v1',chunkSize:DEVICE_COMPARE_CHUNK,size:12,digests:['a'.repeat(64)]});}) as typeof fetch;
  expect(await deviceCopyDigests({id:'saved',size:12})).toEqual(['a'.repeat(64)]);expect(calls).toBe(3);
});
test('availability checks retry transient transport failures and still require a valid remote size',async()=>{
  let calls=0;globalThis.fetch=(async()=>{if(++calls===1)throw new TypeError('Failed to fetch');return new Response(null,{headers:{'Content-Length':'12'}});}) as typeof fetch;
  expect((await verifyDeviceMedia([item],true))[0].verifiedBackup?.entryId).toBe('entry1');expect(calls).toBe(2);
});
test('persistent transport failures are bounded and never confirm a backup',async()=>{
  let calls=0;globalThis.fetch=(async()=>{calls++;throw new TypeError('Failed to fetch');}) as typeof fetch;
  const [result]=await verifyDeviceMedia([item],true);expect(result.backupState).toBe('unknown');expect(result.verifiedBackup).toBeNull();expect(calls).toBe(3);
});
test('cancelling a pending network retry stops before another request',async()=>{
  const {deviceCopyDigests}=await import('../src/lib/device-library');const controller=new AbortController();let calls=0;
  globalThis.fetch=(async()=>{calls++;setTimeout(()=>controller.abort(),10);throw new TypeError('Failed to fetch');}) as typeof fetch;
  await expect(deviceCopyDigests({id:'saved',size:12},undefined,controller.signal)).rejects.toMatchObject({name:'AbortError'});expect(calls).toBe(1);
});
test('HTTP access denials and write requests are never retried',async()=>{
  const {deviceCopyDigests,ownApi}=await import('../src/lib/device-library');let calls=0;
  globalThis.fetch=(async()=>{calls++;return new Response(null,{status:403});}) as typeof fetch;
  await expect(deviceCopyDigests({id:'saved',size:12})).rejects.toThrow('Could not check');expect(calls).toBe(1);
  calls=0;globalThis.fetch=(async()=>{calls++;throw new TypeError('Failed to fetch');}) as typeof fetch;
  await expect(ownApi('/synthetic-write','POST',{})).rejects.toThrow('Failed to fetch');expect(calls).toBe(1);
});

test('receipt verification shares one live check for repeated saved-copy receipts',async()=>{
  const previous=globalThis.fetch;let calls=0;
  globalThis.fetch=(async()=>{calls++;return new Response(null,{headers:{'Content-Length':'12'}});}) as typeof fetch;
  try{
    const {verifyDeviceMedia}=await import('../src/lib/device-library');
    const media={id:'one',revision:'r',name:'test.jpg',kind:'image' as const,size:12,addedAt:1,modifiedAt:1,folderId:'test',folderPath:'test',backups:[{jobId:'receipt',state:'COMPLETE' as const,entryId:'copy',destination:{connectorId:null,parentId:null}}]};
    const result=await verifyDeviceMedia([media,{...media,id:'two'}],true);
    expect(calls).toBe(1);expect(result.every(item=>item.backupState==='backed-up')).toBe(true);
  }finally{globalThis.fetch=previous;}
});
