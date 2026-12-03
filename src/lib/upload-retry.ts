export const uploadRetryDelays=[500,1000,2000];

type RetryOptions={signal?:AbortSignal;delays?:number[];sleep?:(ms:number,signal?:AbortSignal)=>Promise<void>;onRetry?:(detail:{attempt:number;delayMs:number;status?:number})=>void};

function aborted(error:unknown,signal?:AbortSignal){return signal?.aborted||(error instanceof DOMException&&error.name==='AbortError');}
function wait(ms:number,signal?:AbortSignal){return new Promise<void>((resolve,reject)=>{const timer=setTimeout(done,ms);function done(){signal?.removeEventListener('abort',stop);resolve();}function stop(){clearTimeout(timer);signal?.removeEventListener('abort',stop);reject(new DOMException('Upload cancelled.','AbortError'));}if(signal?.aborted)stop();else signal?.addEventListener('abort',stop,{once:true});});}
export function retryableUploadStatus(status:number){return status===502||status===503||status===504;}

export async function fetchUploadChunk(request:()=>Promise<Response>,options:RetryOptions={}){
  const delays=options.delays||uploadRetryDelays,sleep=options.sleep||wait;
  for(let attempt=1;;attempt++){
    try{
      const response=await request();
      if(!retryableUploadStatus(response.status)||attempt>delays.length)return response;
      const delayMs=delays[attempt-1];options.onRetry?.({attempt,delayMs,status:response.status});await sleep(delayMs,options.signal);
    }catch(error){
      if(aborted(error,options.signal)||!(error instanceof TypeError)||attempt>delays.length)throw error;
      const delayMs=delays[attempt-1];options.onRetry?.({attempt,delayMs});await sleep(delayMs,options.signal);
    }
  }
}
