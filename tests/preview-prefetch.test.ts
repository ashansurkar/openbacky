import {afterEach,beforeEach,describe,expect,test} from 'bun:test';
import {clearPreviewCache,setPreviewAccount} from '../src/lib/preview-cache';
import {schedulePreviewPrefetch} from '../src/lib/preview-prefetch';

const original={fetch:globalThis.fetch,caches:globalThis.caches,location:globalThis.location,window:globalThis.window};
let idle:(()=>void)|undefined,calls:{url:string;method:string;signal:AbortSignal|undefined}[],release:()=>void;
beforeEach(()=>{
  calls=[];release=()=>{};idle=undefined;
  Object.defineProperty(globalThis,'location',{value:{origin:'https://preview.example.test',search:''},configurable:true});
  Object.defineProperty(globalThis,'window',{value:{requestIdleCallback:(callback:()=>void)=>{idle=callback;return 1;},cancelIdleCallback:()=>{idle=undefined;}},configurable:true});
  Object.defineProperty(globalThis,'caches',{value:{open:async()=>({match:async()=>undefined,put:async()=>{},keys:async()=>[],delete:async()=>false}),keys:async()=>[],delete:async()=>true},configurable:true});
  globalThis.fetch=(async(url:unknown,options?:RequestInit)=>{calls.push({url:String(url),method:options?.method||'GET',signal:options?.signal||undefined});return new Response(options?.method==='HEAD'?null:new Uint8Array([1]),{headers:{'content-type':'image/webp','x-preview-cache':'private',etag:'"fixture"'}});}) as typeof fetch;
  setPreviewAccount('fixture');
});
afterEach(async()=>{
  release();await clearPreviewCache();globalThis.fetch=original.fetch;
  for(const key of ['caches','location','window'] as const)Object.defineProperty(globalThis,key,{value:original[key],configurable:true});
});

describe('bounded authenticated image prefetch',()=>{
  test('waits for idle and fetches only one viewer preview with normal endpoint authorization',async()=>{
    schedulePreviewPrefetch('/albums/album/items/image/thumbnail','household');expect(calls).toHaveLength(0);
    idle?.();await Bun.sleep(10);
    expect(calls.map(item=>item.method)).toEqual(['GET']);
    for(const item of calls){const url=new URL(item.url);expect(url.pathname).toBe('/api/albums/album/items/image/thumbnail');expect(url.searchParams.get('variant')).toBe('viewer');expect(url.searchParams.get('space')).toBe('household');}
  });

  test('navigation cancellation removes scheduled work',async()=>{
    const cancel=schedulePreviewPrefetch('/entries/image/thumbnail');cancel();idle?.();await Bun.sleep(10);expect(calls).toHaveLength(0);
  });

  test('account generation changes cancel scheduled work',async()=>{
    schedulePreviewPrefetch('/entries/image/thumbnail');setPreviewAccount('other');idle?.();await Bun.sleep(10);expect(calls).toHaveLength(0);
  });

  for(const action of ['navigate','account'])test(action+' aborts a prefetch already in progress',async()=>{
    let requestSignal:AbortSignal|undefined;
    globalThis.fetch=(async(_url:unknown,options?:RequestInit)=>{requestSignal=options?.signal||undefined;return await new Promise<Response>(resolve=>release=()=>resolve(new Response(null,{status:403})));}) as typeof fetch;
    const cancel=schedulePreviewPrefetch('/entries/image/thumbnail');idle?.();while(!requestSignal)await Bun.sleep(1);expect(requestSignal.aborted).toBe(false);
    if(action==='navigate')cancel();else setPreviewAccount('other');expect(requestSignal?.aborted).toBe(true);release();await Bun.sleep(10);
  });

  test('never speculates on guests, public tokens, downloads, videos, or unknown query credentials',()=>{
    for(const path of ['/public/private-token/thumbnail','/guest/private-token/items/image/thumbnail','/folder-guest/private-token/items/image/thumbnail','/received/share/thumbnail?entry=image','/entries/image/download','/entries/video/playback','/entries/image/thumbnail?token=private-token'])schedulePreviewPrefetch(path);
    expect(idle).toBeUndefined();expect(calls).toHaveLength(0);
    setPreviewAccount('');schedulePreviewPrefetch('/entries/image/thumbnail');expect(idle).toBeUndefined();
  });

  test('authorization denial is not followed by GET or retry',async()=>{
    globalThis.fetch=(async(url:unknown,options?:RequestInit)=>{calls.push({url:String(url),method:options?.method||'GET',signal:options?.signal||undefined});return new Response(null,{status:403});}) as typeof fetch;
    schedulePreviewPrefetch('/entries/image/thumbnail');idle?.();await Bun.sleep(10);expect(calls.map(item=>item.method)).toEqual(['GET']);
  });
});
