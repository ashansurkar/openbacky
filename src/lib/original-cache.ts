import {automaticOriginalLimit,privateOriginalPath} from './viewer-original';

// The compound index lets eviction count bytes without reading the image blobs.
const budget=64*1024*1024;
type Saved={account:string;url:string;tag:string;used:number;size:number;mime:string};
type Payload={account:string;url:string;tag:string;data:ArrayBuffer};
let database:Promise<IDBDatabase>|undefined;
function openDatabase(){
  if(!database)database=new Promise<IDBDatabase>((resolve,reject)=>{
    const request=indexedDB.open('openbacky-photo-originals',1);
    request.onupgradeneeded=()=>{
      const photos=request.result.createObjectStore('photos',{keyPath:['account','url']});
      photos.createIndex('recent',['account','used','url','size']);
      request.result.createObjectStore('bodies',{keyPath:['account','url']});
    };
    request.onsuccess=()=>{
      const db=request.result;db.onversionchange=()=>{db.close();database=undefined;};resolve(db);
    };
    request.onerror=()=>reject(request.error);
    request.onblocked=()=>reject(new Error('Original cache is busy.'));
  }).catch(error=>{database=undefined;throw error;});
  return database;
}
function accountRange(account:string){return IDBKeyRange.bound([account],[account,[]]);}
async function change(work:(photos:IDBObjectStore,bodies:IDBObjectStore)=>void,signal?:AbortSignal){
  try{
    const db=await openDatabase();if(signal?.aborted)return;
    await new Promise<void>((resolve,reject)=>{
      const tx=db.transaction(['photos','bodies'],'readwrite');
      tx.oncomplete=()=>resolve();tx.onabort=tx.onerror=()=>reject(tx.error);
      work(tx.objectStore('photos'),tx.objectStore('bodies'));
    });
  }catch{/* Storage is optional in private browsing and under quota pressure. */}
}
export function clearOriginalCache(account?:string){
  return change((photos,bodies)=>{for(const store of [photos,bodies]){if(account)store.delete(accountRange(account));else store.clear();}});
}
async function read<T>(store:'photos'|'bodies',account:string,url:string):Promise<T|undefined>{
  try{
    const db=await openDatabase();
    return await new Promise((resolve,reject)=>{
      const request=db.transaction(store).objectStore(store).get([account,url]);
      request.onsuccess=()=>resolve(request.result);request.onerror=()=>reject(request.error);
    });
  }catch{return undefined;}
}
function forget(record:Saved){
  return change((store,bodies)=>{
    const key=[record.account,record.url],get=store.get(key);
    get.onsuccess=()=>{if(get.result?.tag===record.tag){store.delete(key);bodies.delete(key);}};
  });
}
function save(record:Saved,data:ArrayBuffer,signal:AbortSignal){
  if(data.byteLength>budget)return;
  return change((store,bodies)=>{
    store.put(record);bodies.put({account:record.account,url:record.url,tag:record.tag,data});
    const cursor=store.index('recent').openKeyCursor(accountRange(record.account),'prev');
    let total=0,count=0;
    cursor.onsuccess=()=>{
      const row=cursor.result;if(!row)return;
      const size=Number((row.key as IDBValidKey[])[3]);
      total+=size;count++;
      if(total>budget||count>128){store.delete(row.primaryKey);bodies.delete(row.primaryKey);}
      row.continue();
    };
  },signal);
}
function authorizedTag(response:Response){
  const tag=response.headers.get('etag');
  return response.headers.get('x-original-cache')==='private'&&tag&&/^"original-[a-f0-9]{64}"$/.test(tag)?tag:null;
}
export type ViewerPhoto={bytes:Blob;fromPhone?:boolean;decoded?:()=>void};
export function privatePhotoAddress(address:string){
  const url=new URL(address,location.origin);
  return url.origin===location.origin&&privateOriginalPath(url)?url:undefined;
}
export async function retainedOriginal(url:URL,account:string,signal:AbortSignal):Promise<ViewerPhoto|undefined>{
  const record=await read<Saved>('photos',account,url.href);signal.throwIfAborted();
  if(!record)return;
  const head=await fetch(url,{method:'HEAD',cache:'no-store',signal,headers:{'X-Openbacky-Viewer':'photo','If-None-Match':record.tag}});
  signal.throwIfAborted();
  if(head.status===304&&authorizedTag(head)===record.tag){
    const body=await read<Payload>('bodies',account,url.href);signal.throwIfAborted();
    if(body?.tag!==record.tag||!(body.data instanceof ArrayBuffer)||body.data.byteLength!==record.size){await forget(record);return;}
    void change(store=>{
      const get=store.get([account,url.href]);
      get.onsuccess=()=>{if(get.result?.tag===record.tag)store.put({...get.result,used:Date.now()});};
    },signal);
    return {bytes:new Blob([body.data],{type:record.mime})};
  }
  if(head.status===405||head.status===501){await forget(record);return;}
  if(head.ok||[304,401,403,404,410].includes(head.status))await forget(record);
  if(!head.ok&&head.status!==304)throw Error('The original is unavailable or download access changed.');
}
export async function fetchViewerOriginal(address:string,account:string,signal:AbortSignal,expectedSize:number,automatic:boolean):Promise<ViewerPhoto>{
  const url=privatePhotoAddress(address);
  const response=await fetch(address,{cache:'no-store',signal,headers:url?{'X-Openbacky-Viewer':'photo'}:undefined});
  if(response.status!==200)throw Error('The original could not be loaded.');
  const length=response.headers.get('content-length'),encoding=response.headers.get('content-encoding');
  const encoded=!!encoding&&encoding.toLowerCase()!=='identity';
  if(automatic&&(encoded||!(Number(length)>0&&Number(length)<=automaticOriginalLimit))){
    void response.body?.cancel().catch(()=>{});throw Error('Choose Original to load this file.');
  }
  const tag=authorizedTag(response),mime=response.headers.get('content-type')||'';
  const size=length!==null&&!encoded?Number(length):expectedSize;
  const retain=url&&account&&tag&&size>0&&size<=budget;
  const data=retain?await response.arrayBuffer():undefined;
  const bytes=data?new Blob([data],{type:mime}):await response.blob();signal.throwIfAborted();
  if(!bytes.size||(!encoded&&length!==null&&Number(length)!==bytes.size))
    throw Error('The original download was incomplete.');
  return {bytes,decoded:url&&tag&&data&&(length!==null||bytes.size===expectedSize)?()=>{void save({account,url:url.href,tag,used:Date.now(),size:bytes.size,mime},data,signal);}:undefined};
}
