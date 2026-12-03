import {afterEach,beforeEach,expect,test} from 'bun:test';
import {flushMediaDiagnostics,mediaTrace,mediaTraceId,setMediaDiagnosticsAccount} from '../src/lib/media-trace';
const id='11111111-1111-4111-8111-111111111111',other='22222222-2222-4222-8222-222222222222';
const originalFetch=globalThis.fetch,originalWindow=Object.getOwnPropertyDescriptor(globalThis,'window');
let bodies:any[]=[];
beforeEach(()=>{Object.defineProperty(globalThis,'window',{value:{},configurable:true});bodies=[];globalThis.fetch=(async(_url,init)=>{bodies.push(JSON.parse(String(init?.body)));return new Response(null,{status:202});}) as typeof fetch;setMediaDiagnosticsAccount('account');});
afterEach(()=>{setMediaDiagnosticsAccount('');globalThis.fetch=originalFetch;if(originalWindow)Object.defineProperty(globalThis,'window',originalWindow);else delete (globalThis as any).window;});
test('upload phases aggregate into a bounded privacy-safe summary without opting into console tracing',async()=>{
  mediaTrace(id,'upload_started',{bytes:100,kind:'video'});
  mediaTrace(id,'chunk_hashed',{hashMs:4,bytes:100});mediaTrace(id,'direct_part_signed',{requestMs:7});mediaTrace(id,'direct_chunk_sent',{requestMs:9});mediaTrace(id,'direct_part_confirmed',{requestMs:8});mediaTrace(id,'upload_resume_verified',{hashMs:2});mediaTrace(id,'upload_committed',{requestMs:3});
  await flushMediaDiagnostics();
  expect(bodies).toHaveLength(1);expect(bodies[0].events).toHaveLength(1);expect(bodies[0].events[0]).toMatchObject({stage:'upload_summary',traceId:id,bytes:100,kind:'video',chunkCount:1,retryCount:0,hashTotalMs:4,signTotalMs:7,directTotalMs:9,confirmTotalMs:8,resumeHashMs:2,commitMs:3,outcome:'completed'});
});
test('slow previews and failures exclude raw error text, URLs, filenames and spoofed event fields',async()=>{
  mediaTrace(id,'thumbnail_response',{requestMs:1200,status:200,reason:'private.jpg https://secret.test/?token=secret',filename:'private.jpg'});
  mediaTrace(other,'direct_upload_fallback',{category:'control_or_provider',reason:'Bearer secret'});
  await flushMediaDiagnostics();const text=JSON.stringify(bodies);expect(text).not.toContain('private.jpg');expect(text).not.toContain('secret');expect(text).not.toContain('Bearer');expect(bodies[0].events).toHaveLength(2);
});
test('fast previews are not forwarded and logout drops queued diagnostics',async()=>{
  mediaTrace(id,'thumbnail_response',{requestMs:10,status:200});await flushMediaDiagnostics();expect(bodies).toHaveLength(0);
  mediaTrace(id,'thumbnail_failed');setMediaDiagnosticsAccount('');await flushMediaDiagnostics();expect(bodies).toHaveLength(0);
});
test('account changes abort in-flight sends and summaries never cross accounts',async()=>{
  let signal:AbortSignal|undefined;globalThis.fetch=((_url,init)=>{signal=init?.signal as AbortSignal;return new Promise((_resolve,reject)=>signal!.addEventListener('abort',()=>reject(Error('aborted')),{once:true}));}) as typeof fetch;
  mediaTrace(id,'thumbnail_failed');const sending=flushMediaDiagnostics();expect(signal?.aborted).toBe(false);setMediaDiagnosticsAccount('another');expect(signal?.aborted).toBe(true);await sending;
});
test('client queue and sends stay bounded and fit the server payload limit',async()=>{
  for(let n=0;n<100;n++)mediaTrace(id,'thumbnail_response',{requestMs:1200,status:200});
  for(let n=0;n<12;n++)await flushMediaDiagnostics();expect(bodies.flatMap(x=>x.events)).toHaveLength(20);for(const body of bodies)expect(JSON.stringify(body).length).toBeLessThanOrEqual(4096);
});
test('album diagnostic IDs refer to the item rather than its album',()=>{
  expect(mediaTraceId(`/api/albums/${id}/items/${other}/thumbnail`)).toBe(other);expect(mediaTraceId(`/api/entries/${id}/thumbnail`)).toBe(id);expect(mediaTraceId('/api/ready')).toBe('');
});
