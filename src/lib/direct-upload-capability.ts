export type DirectUploadState='unknown'|'testing'|'available'|'relay';
export type DirectUploadCapability={state:DirectUploadState;checkedAt?:number;reason?:string};

const memory=new Map<string,DirectUploadCapability>(),testing=new Set<string>(),waiters=new Map<string,Set<()=>void>>();
const key=(connectorId:string)=>`openbacky:direct-upload:${connectorId}`;

function stored(connectorId:string){
 if(!connectorId)return null;
 try{const value=sessionStorage.getItem(key(connectorId));if(!value)return memory.get(connectorId)||null;const parsed=JSON.parse(value);return parsed&&['available','relay'].includes(parsed.state)?parsed as DirectUploadCapability:memory.get(connectorId)||null;}catch{return memory.get(connectorId)||null;}
}
function notify(connectorId:string,value:DirectUploadCapability){
 memory.set(connectorId,value);
 if(value.state==='available'||value.state==='relay')try{sessionStorage.setItem(key(connectorId),JSON.stringify(value));}catch{/* Memory still keeps the batch decision. */}
 if(typeof window!=='undefined')window.dispatchEvent(new CustomEvent('openbacky:direct-upload-capability',{detail:{connectorId,...value}}));
}

export function directUploadCapability(connectorId:string):DirectUploadCapability{
 if(testing.has(connectorId))return{state:'testing'};
 return stored(connectorId)||{state:'unknown'};
}

function settle(connectorId:string){testing.delete(connectorId);const pending=waiters.get(connectorId);waiters.delete(connectorId);pending?.forEach(wake=>wake());}
function probeSettled(connectorId:string,signal?:AbortSignal){
 return new Promise<void>((resolve,reject)=>{
  if(signal?.aborted)return reject(signal.reason);
  const wake=()=>{signal?.removeEventListener('abort',abort);resolve();},abort=()=>{waiters.get(connectorId)?.delete(wake);reject(signal?.reason);};
  if(!waiters.has(connectorId))waiters.set(connectorId,new Set());
  waiters.get(connectorId)!.add(wake);signal?.addEventListener('abort',abort,{once:true});
 });
}

/** Only one upload probes an unknown connector; concurrent uploads wait for its result so a working connector never relays them. */
export async function beginDirectUpload(connectorId:string,signal?:AbortSignal):Promise<'direct'|'probe'|'relay'>{
 if(!connectorId)return'direct';
 for(;;){
  const current=directUploadCapability(connectorId);
  if(current.state==='available')return'direct';
  if(current.state==='relay')return'relay';
  if(current.state!=='testing'){testing.add(connectorId);notify(connectorId,{state:'testing'});return'probe';}
  await probeSettled(connectorId,signal);
 }
}

export function markDirectUploadAvailable(connectorId:string){if(!connectorId)return;notify(connectorId,{state:'available',checkedAt:Date.now()});settle(connectorId);}
export function markDirectUploadUnavailable(connectorId:string,reason='unavailable'){if(!connectorId)return;notify(connectorId,{state:'relay',checkedAt:Date.now(),reason});settle(connectorId);}
/** A cancelled probe proves nothing; hand probing to the next waiting upload. */
export function releaseDirectUploadProbe(connectorId:string){if(!connectorId||!testing.has(connectorId))return;memory.delete(connectorId);settle(connectorId);if(typeof window!=='undefined')window.dispatchEvent(new CustomEvent('openbacky:direct-upload-capability',{detail:{connectorId,state:'unknown'}}));}
export function resetDirectUploadCapability(connectorId:string){memory.delete(connectorId);settle(connectorId);try{sessionStorage.removeItem(key(connectorId));}catch{/* Memory was already cleared. */}if(typeof window!=='undefined')window.dispatchEvent(new CustomEvent('openbacky:direct-upload-capability',{detail:{connectorId,state:'unknown'}}));}
