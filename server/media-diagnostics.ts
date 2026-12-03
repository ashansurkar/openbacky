import {mediaDiagnostic,type MediaDiagnostic} from '../src/lib/media-diagnostic-contract';
const budgets=new Map<string,{started:number;count:number}>();
export async function mediaDiagnosticInput(request:Request):Promise<Record<string,unknown>>{
  const fail=(status:number)=>Object.assign(Error('Invalid media diagnostics.'),{status});
  if(Number(request.headers.get('content-length'))>4096)throw fail(413);
  const reader=request.body?.getReader();if(!reader)throw fail(400);
  const chunks:Uint8Array[]=[];let size=0;
  try{for(;;){const {value,done}=await reader.read();if(done)break;size+=value.byteLength;if(size>4096){await reader.cancel().catch(()=>{});throw fail(413);}chunks.push(value);}}
  finally{reader.releaseLock();}
  const bytes=new Uint8Array(size);let offset=0;for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.byteLength;}
  try{const value=JSON.parse(new TextDecoder().decode(bytes));if(!value||typeof value!=='object'||Array.isArray(value))throw fail(400);return value;}
  catch{throw fail(400);}
}
export function mediaDiagnosticBatch(input:unknown):MediaDiagnostic[]{
  const fail=(status:number)=>Object.assign(Error('Invalid media diagnostics.'),{status});
  if(new TextEncoder().encode(JSON.stringify(input)||'').length>4096)throw fail(413);
  const events=(input as {events?:unknown})?.events;
  if(!Array.isArray(events)||!events.length||events.length>10)throw fail(400);
  return events.map(value=>{const event=mediaDiagnostic(value);if(!event)throw fail(400);return event;});
}
// Best-effort per-process budget; no diagnostics request adds a database write.
export function allowMediaDiagnostics(actorId:string){
  const stamp=Date.now();
  for(const [id,value] of budgets)if(stamp-value.started>=60_000)budgets.delete(id);
  let budget=budgets.get(actorId);
  if(!budget){if(budgets.size>=1024)return false;budget={started:stamp,count:0};budgets.set(actorId,budget);}
  return ++budget.count<=12;
}
