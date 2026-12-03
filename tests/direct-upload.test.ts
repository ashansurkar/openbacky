import {afterEach,describe,expect,test} from 'bun:test';
import {uploadPart} from '../src/lib/direct-upload';

describe('direct multipart uploads',()=>{
 const original=globalThis.fetch;
 afterEach(()=>{globalThis.fetch=original;});
 test('uploads the payload to the signed destination before confirming the durable part',async()=>{
  const calls:any[]=[],body=new Blob(['hello']);
  globalThis.fetch=(async(input:any,init:any)=>{calls.push(['storage',String(input),init.method,await new Response(init.body).text()]);return new Response(null,{status:200,headers:{etag:'part'}});}) as any;
  const request=async(path:string,method?:string,value?:BodyInit)=>{calls.push(['control',path,method,value?JSON.parse(String(value)):null]);if(path.endsWith('/parts'))return{url:'https://storage.test/signed',partNumber:1};return{id:'upload',offset:5,partSize:8,transport:'direct'};};
  const result=await uploadPart({id:'upload',offset:0,partSize:8,transport:'direct'},'/uploads',body,'a'.repeat(64),request,new AbortController().signal,()=>{});
  expect(result.offset).toBe(5);expect(calls.map(call=>call.slice(0,3))).toEqual([['control','/uploads/upload/parts','POST'],['storage','https://storage.test/signed','PUT'],['control','/uploads/upload/parts/1','POST']]);
 });
 test('falls back once to the relay when direct storage is unavailable',async()=>{
  const paths:string[]=[],events:string[]=[];globalThis.fetch=(async()=>new Response(null,{status:403})) as any;
  const request=async(path:string)=>{paths.push(path);return path.endsWith('/parts')?{url:'https://storage.test/signed',partNumber:1}:{id:'upload',offset:5,partSize:8,transport:'direct'};};
  const result=await uploadPart({id:'upload',offset:0,partSize:8,transport:'direct'},'/uploads',new Blob(['hello']),'a'.repeat(64),request,new AbortController().signal,event=>events.push(event));
  expect(paths).toEqual(['/uploads/upload/parts','/uploads/upload']);expect(result.transport).toBe('relay');expect(events).toContain('direct_upload_fallback');
 });
 test('probes an unknown connector once, then bypasses direct storage for the session',async()=>{
  const paths:string[]=[],headers:Record<string,string>[]=[],events:string[]=[],connectorId='11111111-1111-4111-8111-111111111111';let storageCalls=0;
  globalThis.fetch=(async()=>{storageCalls++;throw new TypeError('Failed to fetch');}) as any;
  const request=async(path:string,_method?:string,_value?:BodyInit,nextHeaders:Record<string,string>={})=>{paths.push(path);headers.push(nextHeaders);return path.endsWith('/parts')?{url:'https://storage.test/signed',partNumber:1}:{id:'upload',offset:5,partSize:8,transport:'direct',connectorId};};
  const first=await uploadPart({id:'one',offset:0,partSize:8,transport:'direct',connectorId},'/uploads',new Blob(['hello']),'a'.repeat(64),request,new AbortController().signal,event=>events.push(event));
  const second=await uploadPart({id:'two',offset:0,partSize:8,transport:'direct',connectorId},'/uploads',new Blob(['hello']),'a'.repeat(64),request,new AbortController().signal,event=>events.push(event));
  expect(storageCalls).toBe(1);expect(paths).toEqual(['/uploads/one/parts','/uploads/one','/uploads/two']);expect(first.transport).toBe('relay');expect(second.transport).toBe('relay');expect(headers[1]['X-Openbacky-Direct-Failure']).toBe('network_or_cors');expect(headers[2]['X-Openbacky-Upload-Transport']).toBe('relay-capability');expect(events).toContain('direct_upload_bypassed');
 });
 const concurrent=(connectorId:string,respond:()=>Promise<Response>)=>{
  const paths:string[]=[];let release=()=>{};const gate=new Promise<void>(resolve=>{release=resolve;});
  globalThis.fetch=(async(_input:any,init:any)=>{await gate;if(init.signal?.aborted)throw init.signal.reason;return respond();}) as any;
  const request=async(path:string)=>{paths.push(path);return path.endsWith('/parts')?{url:'https://storage.test/signed',partNumber:1}:{id:'upload',offset:5,partSize:8,transport:'direct',connectorId};};
  const start=(id:string,signal=new AbortController().signal)=>uploadPart({id,offset:0,partSize:8,transport:'direct',connectorId},'/uploads',new Blob(['hello']),'a'.repeat(64),request,signal,()=>{});
  return{paths,release,start};
 };
 test('concurrent uploads wait for the probe and go direct when it succeeds',async()=>{
  const {paths,release,start}=concurrent('22222222-2222-4222-8222-222222222222',async()=>new Response(null,{status:200,headers:{etag:'part'}}));
  const first=start('one'),second=start('two');await Bun.sleep(5);
  expect(paths).toEqual(['/uploads/one/parts']);release();await Promise.all([first,second]);
  expect(paths).toEqual(['/uploads/one/parts','/uploads/one/parts/1','/uploads/two/parts','/uploads/two/parts/1']);
 });
  test('a cancelled probe hands probing to the waiting upload',async()=>{
  const {paths,release,start}=concurrent('33333333-3333-4333-8333-333333333333',async()=>new Response(null,{status:200,headers:{etag:'part'}}));
  const cancel=new AbortController(),first=start('one',cancel.signal),second=start('two');await Bun.sleep(5);
  cancel.abort();release();await expect(first).rejects.toBeDefined();await second;
  expect(paths).toEqual(['/uploads/one/parts','/uploads/two/parts','/uploads/two/parts/1']);
  });
  test('a failed control request does not disable direct storage for the next file',async()=>{
   const connectorId='44444444-4444-4444-8444-444444444444',paths:string[]=[],events:string[]=[];let signs=0,storageCalls=0;
   globalThis.fetch=(async()=>{storageCalls++;return new Response(null,{status:200});}) as any;
   const request=async(path:string)=>{paths.push(path);if(path.endsWith('/parts')){if(!signs++)throw new TypeError('Temporary signing request network error');return{url:'https://storage.test/signed',partNumber:1};}return{id:'upload',offset:5,partSize:8,transport:'direct',connectorId};};
   await uploadPart({id:'one',offset:0,partSize:8,transport:'direct',connectorId},'/uploads',new Blob(['hello']),'a'.repeat(64),request,new AbortController().signal,(event,detail)=>{if(event==='direct_upload_fallback')events.push(String(detail.category));});
   await uploadPart({id:'two',offset:0,partSize:8,transport:'direct',connectorId},'/uploads',new Blob(['hello']),'a'.repeat(64),request,new AbortController().signal,()=>{});
   expect(paths).toEqual(['/uploads/one/parts','/uploads/one','/uploads/two/parts','/uploads/two/parts/1']);expect(storageCalls).toBe(1);expect(events).toEqual(['control_or_provider']);
  });
  test('confirmation failure preserves proven storage capability and records separate phase timings',async()=>{
   const connectorId='55555555-5555-4555-8555-555555555555',paths:string[]=[],events:{event:string;detail:any}[]=[];let confirms=0;
   globalThis.fetch=(async()=>new Response(null,{status:200})) as any;
   const request=async(path:string)=>{paths.push(path);if(path.endsWith('/parts'))return{url:'https://storage.test/signed',partNumber:1};if(path.endsWith('/parts/1')&&!confirms++)throw Error('Provider confirmation unavailable');return{id:'upload',offset:5,partSize:8,transport:'direct',connectorId};};
   for(const id of ['one','two'])await uploadPart({id,offset:0,partSize:8,transport:'direct',connectorId},'/uploads',new Blob(['hello']),'a'.repeat(64),request,new AbortController().signal,(event,detail)=>events.push({event,detail}));
   expect(paths).toContain('/uploads/two/parts');expect(events.filter(x=>x.event==='direct_part_signed')).toHaveLength(2);expect(events.find(x=>x.event==='direct_part_confirmed')?.detail.requestMs).toBeGreaterThanOrEqual(0);
   expect(events.find(x=>x.event==='direct_upload_fallback')?.detail.category).toBe('control_or_provider');
  });
});
