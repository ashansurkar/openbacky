import {describe,expect,test} from 'bun:test';
import {activeUploadIds,finishReceivedUploads,finishUpload,fullyReceived} from '../src/lib/upload-finish';

const json=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status});
const upload=(id:string,patch:Record<string,unknown>={})=>({id,name:id+'.mp4',size:30,offset:30,albumShareId:'share-1',...patch});
function server(uploads:unknown[],completes:Record<string,number[]>={}){
  const calls:string[]=[];
  const fetcher=(async(url:string,init?:RequestInit)=>{calls.push((init?.method||'GET')+' '+url);if(!init?.method)return json({uploads});const id=url.split('/').at(-2)!,status=completes[id]?.shift()??200;return status===200?json({entry:{id}}):json({error:'Busy'},status);}) as typeof fetch;
  return {calls,fetcher};
}

describe('finishing fully received uploads',()=>{
  test('completion remains a JSON object when the hosted transport exposes an empty body stream',async()=>{
    const fetcher=(async(url:string,init?:RequestInit)=>{
      const sent=new Request('https://example.test'+url,init);
      const received=new Request(sent.url,{method:sent.method,headers:sent.headers,body:new Uint8Array(await sent.arrayBuffer())});
      const options=await received.json();expect(options).toEqual({});
      expect(received.headers.get('content-type')).toBe('application/json');
      return json({entry:{id:'disposable'}});
    }) as typeof fetch;
    expect(await finishUpload('/uploads','disposable',{fetcher})).toEqual({entry:{id:'disposable'}});
  });
  test('completes only collection sessions with every byte stored',async()=>{
    const {calls,fetcher}=server([upload('done'),upload('partial',{offset:10}),upload('empty',{size:0,offset:0}),upload('library',{albumShareId:null})]);
    const done=await finishReceivedUploads('/uploads',undefined,{fetcher,sleep:async()=>{}});
    expect(done.map(item=>item.id)).toEqual(['done']);
    expect(calls).toEqual(['GET /api/uploads','POST /api/uploads/done/complete']);
  });
  test('skips sessions this tab is still sending and honors the destination filter',async()=>{
    const {calls,fetcher}=server([upload('mine'),upload('other',{albumShareId:'share-2'}),upload('match')]);
    activeUploadIds.add('mine');
    try{const done=await finishReceivedUploads('/uploads',item=>item.albumShareId==='share-1',{fetcher,sleep:async()=>{}});expect(done.map(item=>item.id)).toEqual(['match']);}
    finally{activeUploadIds.delete('mine');}
    expect(calls).toEqual(['GET /api/uploads','POST /api/uploads/match/complete']);
  });
  test('retries a busy or failed finish and stops on access errors',async()=>{
    const delays:number[]=[];
    const busy=server([],{a:[409,503,200]});
    expect(await finishUpload('/uploads','a',{fetcher:busy.fetcher,delays:[5,10],sleep:async ms=>{delays.push(ms);}})).toEqual({entry:{id:'a'}});
    expect(delays).toEqual([5,10]);
    const denied=server([],{b:[403]});
    await expect(finishUpload('/uploads','b',{fetcher:denied.fetcher,sleep:async()=>{}})).rejects.toMatchObject({status:403});
    expect(denied.calls).toHaveLength(1);
  });
  test('a revoked or failed session stays pending instead of failing the page',async()=>{
    const {fetcher}=server([upload('gone')],{gone:[403]});
    expect(await finishReceivedUploads('/uploads',undefined,{fetcher,sleep:async()=>{}})).toEqual([]);
    expect(fullyReceived(upload('x',{size:30,offset:29}))).toBe(false);
  });
  test('cancellation stops completion before sending and prevents retry after an aborted request',async()=>{
    const aborted=new AbortController();aborted.abort();let calls=0;
    await expect(finishUpload('/uploads','a',{signal:aborted.signal,fetcher:(async()=>{calls++;return json({});}) as typeof fetch})).rejects.toBeDefined();expect(calls).toBe(0);
    const controller=new AbortController();await expect(finishUpload('/uploads','b',{signal:controller.signal,fetcher:(async(_url,init)=>{calls++;expect(init?.signal).toBe(controller.signal);controller.abort();throw controller.signal.reason;}) as typeof fetch,sleep:async()=>{}})).rejects.toBeDefined();expect(calls).toBe(1);
  });
});
