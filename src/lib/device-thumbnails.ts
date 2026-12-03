import type {DeviceMediaSelection,DeviceThumbnailRequest} from './native-sync-contract';

/** A gallery owns its cache: no persistent media or cross-account reuse. */
export function createDeviceThumbnailLoader(fetchThumbnail:(input:DeviceThumbnailRequest)=>Promise<{data:string|null}>) {
  const cache=new Map<string,string>(),pending=new Map<string,Promise<string|null>>();
  const queue:{run:()=>void;cancel:()=>void}[]=[];
  let active=0,chars=0,disposed=false;
  function pump(){while(!disposed&&active<4&&queue.length)queue.shift()!.run();}
  function load(item:DeviceMediaSelection,size:number):Promise<string|null>{
    if(disposed)return Promise.resolve(null);
    size=Math.max(256,Math.min(1024,Math.ceil(size/128)*128));
    const key=JSON.stringify([item.id,item.revision,size]),cached=cache.get(key);
    if(cached){cache.delete(key);cache.set(key,cached);return Promise.resolve(cached);}
    const existing=pending.get(key);if(existing)return existing;
    const result=new Promise<string|null>((resolve)=>{
      queue.push({cancel:()=>resolve(null),run:()=>{
        active++;
        void (async()=>{
          let data:string|null=null;
          try{
            const result=await fetchThumbnail({items:[{id:item.id,revision:item.revision}],size});
            data=result.data?.startsWith('data:image/jpeg;base64,')?result.data:null;
            if(!disposed&&data&&data.length<=8*1024*1024){
              cache.set(key,data);chars+=data.length;
              while(cache.size>64||chars>8*1024*1024){const oldest=cache.keys().next().value!;chars-=cache.get(oldest)!.length;cache.delete(oldest);}
            }
          }catch{}finally{active--;pending.delete(key);resolve(disposed?null:data);pump();}
        })();
      }});
    });
    pending.set(key,result);pump();return result;
  }
  function dispose(){disposed=true;cache.clear();chars=0;pending.clear();for(const job of queue.splice(0))job.cancel();}
  return {load,dispose};
}
