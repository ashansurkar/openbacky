/** Cancel read-only preflight waits even when a native bridge promise cannot be aborted. */
export function backupCheckOperation<T>(work:()=>Promise<T>,signal:AbortSignal,label:string,timeoutMs=120_000):Promise<T>{
  return new Promise((resolve,reject)=>{
    let settled=false;
    const finish=(error:unknown,value?:T)=>{if(settled)return;settled=true;clearTimeout(timer);signal.removeEventListener('abort',abort);error?reject(error):resolve(value as T);};
    const abort=()=>finish(new Error('Backup check cancelled.'));
    const timer=setTimeout(()=>finish(new Error(`${label} took too long. Check your connection and try again.`)),timeoutMs);
    signal.addEventListener('abort',abort,{once:true});
    if(signal.aborted){abort();return;}
    Promise.resolve().then(()=>{if(!settled)return work();}).then(value=>finish(null,value),error=>finish(error));
  });
}
