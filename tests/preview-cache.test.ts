import {afterEach,beforeEach,describe,expect,test} from 'bun:test';
import {clearPreviewCache,previewResponse,setPreviewAccount} from '../src/lib/preview-cache';
import {flushMediaDiagnostics} from '../src/lib/media-trace';

const address='https://preview.example.test/api/entries/11111111-1111-4111-8111-111111111111/thumbnail?variant=viewer';
const headers={'content-type':'image/webp',etag:'"v1"','x-preview-cache':'private'};
const original={fetch:globalThis.fetch,caches:globalThis.caches,location:globalThis.location};
let records:Map<string,Response>,calls:string[],writes:number,scans:number,status:number,fallback:boolean,release:()=>void;
let writeGate:Promise<void>|undefined,trimGate:Promise<void>|undefined;
const cache={
  async match(key:string|Request){return records.get(typeof key==='string'?key:key.url)?.clone();},
  async put(key:string|Request,response:Response){writes++;await writeGate;records.set(String(key),response.clone());},
  async keys(){scans++;await trimGate;return [...records.keys()].map(key=>new Request(key));},
  async delete(key:string|Request){return records.delete(typeof key==='string'?key:key.url);}
};
beforeEach(()=>{
  records=new Map();calls=[];writes=0;scans=0;status=200;fallback=false;writeGate=undefined;trimGate=undefined;release=()=>{};
  Object.defineProperty(globalThis,'location',{value:{origin:'https://preview.example.test'},configurable:true});
  Object.defineProperty(globalThis,'caches',{value:{open:async()=>cache,keys:async()=>['openbacky-previews-v1-fixture'],delete:async()=>{records.clear();return true;}},configurable:true});
  globalThis.fetch=(async(_address:unknown,options?:RequestInit)=>{calls.push(options?.method||'GET');const unchanged=status===200&&!fallback&&options?.method!=='HEAD'&&new Headers(options?.headers).get('if-none-match')===headers.etag;return new Response(options?.method==='HEAD'||unchanged?null:new Uint8Array([1,2,3]),{status:unchanged?304:status,headers:{...headers,...(fallback?{'x-preview-fallback':'1'}:{})}});}) as typeof fetch;
  setPreviewAccount('fixture');
});
afterEach(async()=>{
  release();await clearPreviewCache();globalThis.fetch=original.fetch;
  Object.defineProperty(globalThis,'caches',{value:original.caches,configurable:true});
  Object.defineProperty(globalThis,'location',{value:original.location,configurable:true});
});

describe('private preview display critical path',()=>{
  test('miss remains durable before returning, without awaiting a full-cache trim',async()=>{
    writeGate=new Promise<void>(resolve=>release=resolve);
    let returned=false;const result=previewResponse(address).then(response=>{returned=true;return response;});
    await Bun.sleep(10);expect(returned).toBe(false);expect(writes).toBe(1);
    release();trimGate=new Promise<void>(resolve=>release=resolve);
    const response=await Promise.race([result,Bun.sleep(100).then(()=>null)]);
    expect(response?.status).toBe(200);expect(records.size).toBe(1);
    expect(await response?.arrayBuffer()).toEqual(new Uint8Array([1,2,3]).buffer);
  });

  test('hits always revalidate and do not scan the cache or rewrite fresh recency',async()=>{
    await previewResponse(address);const before={writes,scans};
    for(let i=0;i<3;i++)expect((await previewResponse(address)).status).toBe(200);
    await Bun.sleep(10);
    expect(calls).toEqual(['GET','GET','GET','GET']);
    expect(writes).toBe(before.writes);expect(scans).toBe(before.scans);
  });

  test('cold previews fetch once and conditional cache hits require current access',async()=>{
    await previewResponse(address);expect(calls).toEqual(['GET']);
    let validator:string|null=null;const send=globalThis.fetch;
    globalThis.fetch=(async(url,options)=>{validator=new Headers(options?.headers).get('if-none-match');return send(url,options);}) as typeof fetch;
    const response=await previewResponse(address);expect(validator).toBe(headers.etag);expect(response.status).toBe(200);expect(await response.arrayBuffer()).toEqual(new Uint8Array([1,2,3]).buffer);expect(calls).toEqual(['GET','GET']);
  });
  test('a changed validator replaces bytes with one authorized GET',async()=>{
    await previewResponse(address);globalThis.fetch=(async(_url,options)=>{calls.push(options?.method||'GET');return new Response(new Uint8Array([9]),{headers:{...headers,etag:'"v2"'}});}) as typeof fetch;
    expect(await(await previewResponse(address)).arrayBuffer()).toEqual(new Uint8Array([9]).buffer);expect(records.get(address)?.headers.get('etag')).toBe('"v2"');expect(calls).toEqual(['GET','GET']);
  });
  test('304 metadata replaces focal headers and an invalid 304 cannot expose cached bytes',async()=>{
    await previewResponse(address);
    globalThis.fetch=(async()=>new Response(null,{status:304,headers:{...headers,'x-preview-layout':'uncropped','x-preview-focal':'.3,.4'}})) as typeof fetch;
    const focused=await previewResponse(address);expect(focused.headers.get('x-preview-focal')).toBe('.3,.4');
    let count=0;globalThis.fetch=(async()=>{count++;return count===1?new Response(null,{status:304,headers:{...headers,etag:'"wrong"'}}):new Response('denied',{status:403});}) as typeof fetch;
    expect((await previewResponse(address)).status).toBe(403);expect(count).toBe(2);expect(records.has(address)).toBe(false);
  });
  test('a late conditional 304 cannot return old-account pixels',async()=>{
    await previewResponse(address);const send=globalThis.fetch,gate=new Promise<void>(resolve=>release=resolve);let started=false;
    globalThis.fetch=(async(url,options)=>{started=true;await gate;return send(url,options);}) as typeof fetch;
    const pending=previewResponse(address).then(()=>'',error=>error.name);while(!started)await Bun.sleep(1);
    setPreviewAccount('other');release();expect(await pending).toBe('AbortError');
  });
  test('revoked access cannot return already cached bytes',async()=>{
    await previewResponse(address);status=403;
    expect((await previewResponse(address)).status).toBe(403);
    expect(calls).toEqual(['GET','GET']);
  });

  test('placeholder upgrades reuse a prefetched derivative after exactly one fresh HEAD',async()=>{
    await previewResponse(address);expect(await(await previewResponse(address,undefined,true)).arrayBuffer()).toEqual(new Uint8Array([1,2,3]).buffer);
    expect(calls).toEqual(['GET','HEAD']);
  });

  test('upgrade polling checks temporary fallbacks without fetching their body or touching cache',async()=>{
    fallback=true;expect((await previewResponse(address,undefined,true)).headers.get('x-preview-fallback')).toBe('1');
    expect(calls).toEqual(['HEAD']);expect(writes).toBe(0);
    await previewResponse(address);expect(calls).toEqual(['HEAD','GET']);expect(writes).toBe(0);
  });

  test('noncacheable token previews retain HEAD then GET when checking an upgrade',async()=>{
    await previewResponse('https://preview.example.test/api/public/token/thumbnail',undefined,true);expect(calls).toEqual(['HEAD','GET']);expect(writes).toBe(0);
    calls=[];status=202;expect((await previewResponse('https://preview.example.test/api/public/token/thumbnail',undefined,true)).status).toBe(202);expect(calls).toEqual(['HEAD']);
  });

  test('account changes during persistence reject the old response and remove old bytes',async()=>{
    writeGate=new Promise<void>(resolve=>release=resolve);
    const pending=previewResponse(address).then(()=>'',error=>error.name);
    await Bun.sleep(10);setPreviewAccount('other');release();
    expect(await pending).toBe('AbortError');await clearPreviewCache();expect(records.size).toBe(0);
  });
  for(const phase of ['HEAD','GET','write'])test('late '+phase+' diagnostics never cross an account change',async()=>{
    const originalWindow=Object.getOwnPropertyDescriptor(globalThis,'window'),send=globalThis.fetch;Object.defineProperty(globalThis,'window',{value:{},configurable:true});
    const gate=new Promise<void>(resolve=>release=resolve),diagnostics:any[]=[];let started=false;
    if(phase==='write')writeGate=gate;
    globalThis.fetch=(async(url,options)=>{if(String(url)==='/api/diagnostics/media'){diagnostics.push(options?.body);return new Response(null,{status:202});}if(options?.method===phase||phase==='GET'&&!options?.method){started=true;await gate;}return send(url,options);}) as typeof fetch;
    try{
      const pending=previewResponse(address,undefined,phase==='HEAD').then(()=>'',error=>error.name);while(phase==='write'?!writes:!started)await Bun.sleep(1);
      setPreviewAccount('other');await Bun.sleep(1100);release();expect(await pending).toBe('AbortError');await flushMediaDiagnostics();expect(diagnostics).toHaveLength(0);
    }finally{release();if(originalWindow)Object.defineProperty(globalThis,'window',originalWindow);else delete (globalThis as any).window;}
  });

  test('aborted display does not return bytes after a pending durable write',async()=>{
    writeGate=new Promise<void>(resolve=>release=resolve);const controller=new AbortController();
    const pending=previewResponse(address,controller.signal).then(()=>'',error=>error.name);
    await Bun.sleep(10);controller.abort();release();expect(await pending).toBe('AbortError');
  });

  test('deferred trim still enforces the cache budget',async()=>{
    records.set(address+'old',new Response(new Uint8Array([0]),{headers:{'content-length':String(64*1024*1024),'x-cache-used':'0'}}));
    await previewResponse(address);
    await Bun.sleep(350);expect(scans).toBe(1);expect(records.size).toBe(1);expect(records.has(address+'old')).toBe(false);
  });
});

describe('shared preview revalidation',()=>{
  for(const route of ['public/'+ 'a'.repeat(43),'guest/11111111-1111-4111-8111-111111111111/items/22222222-2222-4222-8222-222222222222','folder-guest/11111111-1111-4111-8111-111111111111/items/22222222-2222-4222-8222-222222222222']){
    test(route.split('/')[0]+' reuses only after current authorization and never persists bearer URLs',async()=>{
      setPreviewAccount('');const path='https://preview.example.test/api/'+route+'/thumbnail?variant=viewer';
      await previewResponse(path);await previewResponse(path);expect(calls).toEqual(['GET','GET']);expect(writes).toBe(0);expect(records.size).toBe(0);
      status=403;expect((await previewResponse(path)).status).toBe(403);
      status=200;await previewResponse(path);expect(writes).toBe(0);
      await clearPreviewCache();await previewResponse(path);expect(calls.length).toBe(5);
    });
  }
  test('recipient previews are account scoped and never reuse on denial',async()=>{
    const path='https://preview.example.test/api/received/11111111-1111-4111-8111-111111111111/thumbnail?entry=22222222-2222-4222-8222-222222222222&variant=viewer';
    await previewResponse(path);await previewResponse(path);expect(writes).toBe(1);status=404;expect((await previewResponse(path)).status).toBe(404);expect(records.size).toBe(0);
  });
});
