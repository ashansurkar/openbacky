import {writable} from 'svelte/store';
import {NativeSync,isNativeSyncAvailable,listenNativeSyncStatus} from './native-sync';
import {entryReceipt,ownsDevice} from './device-library';
import {checkReceipts,type ReceiptVerdict} from './phone-timeline';
import type {DeviceMedia,DeviceMediaPage,NativeSyncPlugin,SyncStatus} from './native-sync-contract';

/** `access`: photo access is off, so Photos offers to ask for it. `off`: today's server-only Photos. */
/** `deviceTrash`: this phone can move items to its trash (Android 11+), so phone deletes are offered. */
export type PhoneTimelineState={status:'off'|'starting'|'access'|'ready';limited:boolean;deviceTrash:boolean;deviceVideoPlayback:boolean;items:DeviceMedia[];more:boolean;oldestAdded:number;receipts:ReadonlyMap<string,ReceiptVerdict>;loading:boolean};
const idle:PhoneTimelineState={status:'off',limited:false,deviceTrash:false,deviceVideoPlayback:false,items:[],more:false,oldestAdded:Infinity,receipts:new Map(),loading:false};
const pageSize=100,pagesPerStep=3;

type Native=Pick<NativeSyncPlugin,'getCapabilities'|'getStatus'|'getPermissionState'|'listDeviceMedia'|'requestMediaAccess'|'openMediaAccessSettings'|'checkDeviceBackups'>;
/**
 * Read-only: lists phone media and checks receipts; never enrols, uploads, writes the status cache
 * or deletes (the actions live in phone-actions.ts and the page; `refresh` only re-reads). It may ask the phone to run its own account match (`checkDeviceBackups`, as Backup
 * does on load): background work that compares only files whose size already exists in the account
 * and keeps its verdicts in the phone's local cache. That is asked once per account and device for
 * this page, and when the match completes the loaded pages are read once more so the verdicts show.
 */
export function createPhoneTimeline(deps:{native?:Native;available?:()=>boolean;owns?:(page:DeviceMediaPage,signal:AbortSignal)=>Promise<boolean>;head?:typeof entryReceipt;watch?:(onStatus:(status:SyncStatus)=>void)=>()=>void}={}){
  const native=deps.native??NativeSync,available=deps.available??isNativeSyncAvailable,owns=deps.owns??ownsDevice,head=deps.head??entryReceipt,watch=deps.watch??listenNativeSyncStatus;
  const matchRequested=new Set<string>();let unwatch=()=>{};
  const store=writable<PhoneTimelineState>(idle);
  let state=idle,key='',userId='',cursor:string|null=null,generation=0,work=new AbortController(),busy:Promise<void>|null=null;
  const checking=new Set<string>();
  function set(next:Partial<PhoneTimelineState>){state={...state,...next};store.set(state);}
  function stop(){generation++;unwatch();unwatch=()=>{};work.abort();work=new AbortController();cursor=null;busy=null;checking.clear();state=idle;store.set(state);}
  function absorb(page:DeviceMediaPage,more:boolean){
    const seen=new Set(state.items.map(item=>item.id)),items=more?[...state.items,...page.items.filter(item=>!seen.has(item.id))]:page.items;
    cursor=page.nextCursor;
    set({items,more:!!cursor,oldestAdded:items.reduce((oldest,item)=>Math.min(oldest,item.addedAt),Infinity),limited:state.limited||page.limitedAccess});
  }
  async function start(token:number){
    try{
      const capabilities=await native.getCapabilities();if(token!==generation)return;
      if(!capabilities.deviceLibrary){set({status:'off'});return;}
      set({deviceTrash:!!capabilities.deviceTrash,deviceVideoPlayback:!!capabilities.deviceVideoPlayback});
      const status=await native.getStatus();if(token!==generation)return;
      if(!status.enrolled){set({status:'off'});return;}
      const permission=await native.getPermissionState();if(token!==generation)return;
      if(permission.images==='none'&&permission.videos==='none'){set({status:'access'});return;}
      const page=await native.listDeviceMedia({limit:pageSize,cacheAccountId:userId});if(token!==generation)return;
      // Another account's receipts never mark this account's photos.
      if(!await owns(page,work.signal).catch(()=>false)||token!==generation){if(token===generation)set({status:'off'});return;}
      set({status:'ready',limited:permission.limitedAccess||page.limitedAccess});absorb(page,false);
      if(capabilities.backgroundMatching&&status.deviceSessionId)await match(token,status);
    }catch{if(token===generation&&state.status!=='ready')set({status:'off'});}
  }
  /** One native match per account and device for this page; one re-read when it completes. */
  async function match(token:number,status:SyncStatus){
    const session=status.deviceSessionId!,scope=userId+'@'+session,before=status.matching?.completedAt??0;
    let waiting=['queued','running'].includes(status.matching?.state||'');
    if(!matchRequested.has(scope)){matchRequested.add(scope);try{await native.checkDeviceBackups({deviceSessionId:session});waiting=true;}catch{/* Receipts and HEAD checks still apply. */}}
    if(!waiting||token!==generation)return;
    let done=false;
    unwatch=watch(next=>{
      const current=next.matching;if(done||token!==generation||!current||current.deviceSessionId!==session)return;
      if(['unavailable','unsupported'].includes(current.state)){done=true;unwatch();return;}
      if(current.state!=='complete'||current.accountId!==userId||(current.completedAt??0)<=before)return;
      done=true;unwatch();void reread(token);
    });
  }
  async function reread(token:number){
    while(busy)await busy;
    if(token!==generation)return;
    busy=(async()=>{
      try{
        const ids=state.items.map(item=>item.id),latest=new Map<string,DeviceMedia>();
        for(let offset=0;offset<ids.length;offset+=pageSize){
          const page=await native.listDeviceMedia({ids:ids.slice(offset,offset+pageSize),limit:pageSize,cacheAccountId:userId});if(token!==generation)return;
          for(const item of page.items)latest.set(item.id,item);
        }
        // An item the phone no longer returns was trashed or deleted: it leaves the timeline.
        const items=state.items.filter(item=>latest.has(item.id)).map(item=>latest.get(item.id)!);
        set({items,oldestAdded:items.reduce((oldest,item)=>Math.min(oldest,item.addedAt),Infinity)});
      }catch{/* The earlier verdicts stay. */}
      finally{if(token===generation)busy=null;}
    })();
    await busy;
  }
  /** Starts for a signed-in account and listing; an empty key turns the merged timeline off. */
  function activate(nextKey:string,account:string){
    if(nextKey===key)return;key=nextKey;stop();userId=account;
    if(!nextKey||!available())return;
    const token=generation;set({status:'starting'});busy=start(token).finally(()=>{if(token===generation)busy=null;});
  }
  return {
    subscribe:store.subscribe,
    activate,
    /** Reads phone pages until they reach `bound` (newest added first), a few pages per step. */
    async extend(bound:number,pages=pagesPerStep){
      while(busy)await busy;
      if(state.status!=='ready'||!cursor||state.oldestAdded<bound)return;
      const token=generation;set({loading:true});
      busy=(async()=>{
        try{for(let read=0;read<pages&&cursor&&state.oldestAdded>=bound;read++){
          const page=await native.listDeviceMedia({limit:pageSize,cursor,cacheAccountId:userId});if(token!==generation)return;absorb(page,true);
        }}catch{/* The loaded part stays; Load more tries again. */}
        finally{if(token===generation){busy=null;set({loading:false});}}
      })();
      await busy;
    },
    /** After an action: forget the verdicts for `forget` (deleted or re-uploaded copies, so they are
     *  checked again) and read the loaded phone pages once more, so the marks move. */
    async refresh(forget:Iterable<string>=[]){
      if(state.status!=='ready')return;
      const gone=new Set(forget);
      if(gone.size)set({receipts:new Map([...state.receipts].filter(([id])=>!gone.has(id)))});
      await reread(generation);
    },
    async confirm(targets:{id:string;size:number}[]){
      const token=generation,fresh=targets.filter(target=>!checking.has(target.id));if(!fresh.length)return;
      for(const target of fresh)checking.add(target.id);
      const verdicts=await checkReceipts(fresh,head,work.signal);if(token!==generation)return;
      for(const target of fresh)checking.delete(target.id);
      set({receipts:new Map([...state.receipts,...verdicts])});
    },
    async requestAccess(settings=false){
      const result=settings?await native.openMediaAccessSettings():await native.requestMediaAccess({images:true,videos:true});
      const restart=key;key='';activate(restart,userId);return result;
    },
    stop(){key='';stop();},
  };
}
export type PhoneTimeline=ReturnType<typeof createPhoneTimeline>;
