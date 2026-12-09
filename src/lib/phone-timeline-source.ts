import {writable} from 'svelte/store';
import {NativeSync,isNativeSyncAvailable,listenNativeSyncStatus} from './native-sync';
import {entryReceipt,ownsDevice} from './device-library';
import {deviceStamp,checkReceipts,type ReceiptVerdict} from './phone-timeline';
import {localDateBounds} from './collection-query';
import type {DeviceMedia,DeviceMediaQuery,DeviceMediaPage,NativeSyncPlugin,SyncStatus} from './native-sync-contract';

/** `access`: photo access is off, so Photos offers to ask for it. `off`: today's server-only Photos. */
/** `deviceTrash`: this phone can move items to its trash (Android 11+), so phone deletes are offered. */
export type PhoneTimelineState={status:'off'|'starting'|'access'|'ready'|'unavailable';limited:boolean;contentPaging:boolean;deviceTrash:boolean;deviceVideoPlayback:boolean;items:DeviceMedia[];nextCursor:string|null;oldest:number;receipts:ReadonlyMap<string,ReceiptVerdict>;loading:boolean};
const idle:PhoneTimelineState={status:'off',limited:false,contentPaging:false,deviceTrash:false,deviceVideoPlayback:false,items:[],nextCursor:null,oldest:Infinity,receipts:new Map(),loading:false};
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
  let state=idle,key='',userId='',generation=0,work=new AbortController(),busy:Promise<void>|null=null;
  let device:Pick<DeviceMediaPage,'deviceSessionId'|'origin'|'limitedAccess'|'snapshot'>|undefined;
  let pageQuery:DeviceMediaQuery={},requestedFrom='',requestedTo='';
  const oldestOnPage=(items:DeviceMedia[])=>items.reduce((oldest,item)=>Math.min(oldest,state.contentPaging?deviceStamp(item):item.addedAt),Infinity);
  const checking=new Set<string>();
  function set(next:Partial<PhoneTimelineState>){state={...state,...next};store.set(state);}
  function stop(status:'off'|'unavailable'='off'){generation++;unwatch();unwatch=()=>{};work.abort();work=new AbortController();device=undefined;busy=null;checking.clear();set({...idle,status});}
  const readPage=(cursor?:string)=>native.listDeviceMedia({...pageQuery,limit:pageSize,cacheAccountId:userId,...(cursor?{cursor}:{})});
  const sameDevice=(page:DeviceMediaPage)=>!!device&&page.deviceSessionId===device.deviceSessionId&&page.origin===device.origin;
  function absorb(page:DeviceMediaPage,more:boolean){
    const changed=!more&&device&&(!page.snapshot||page.snapshot!==device.snapshot||page.limitedAccess!==device.limitedAccess);
    let items=page.items;
    if(more){const seen=new Set(state.items.map(item=>item.id));items=[...state.items,...page.items.filter(item=>!seen.has(item.id))];}
    if(changed){work.abort();work=new AbortController();checking.clear();}
    device={origin:page.origin,deviceSessionId:page.deviceSessionId,limitedAccess:page.limitedAccess,snapshot:page.snapshot};
    set({items,nextCursor:page.nextCursor,oldest:oldestOnPage(items),limited:state.limited||page.limitedAccess,receipts:changed?new Map():state.receipts});
  }
  async function start(token:number,from:string,to:string){
    try{
      const capabilities=await native.getCapabilities();if(token!==generation)return;
      if(!capabilities.deviceLibrary){set({status:'off'});return;}
      const bounds=localDateBounds(from,to);
      pageQuery=capabilities.deviceContentDates?{sort:'content',...(bounds.from!==undefined?{takenFromMs:bounds.from}:{}),...(bounds.until!==undefined?{takenUntilMs:bounds.until}:{})}:{};
      set({contentPaging:!!capabilities.deviceContentDates,deviceTrash:!!capabilities.deviceTrash,deviceVideoPlayback:!!capabilities.deviceVideoPlayback});
      const status=await native.getStatus();if(token!==generation)return;
      if(!status.enrolled){set({status:'off'});return;}
      const permission=await native.getPermissionState();if(token!==generation)return;
      if(permission.images==='none'&&permission.videos==='none'){set({status:'access'});return;}
      const page=await readPage();if(token!==generation)return;
      // Another account's receipts never mark this account's photos.
      if(!await owns(page,work.signal)||token!==generation){if(token===generation)set({status:'off'});return;}
      set({status:'ready',limited:permission.limitedAccess||page.limitedAccess});absorb(page,false);
      if(capabilities.backgroundMatching&&status.deviceSessionId)await match(token,status);
    }catch{if(token===generation&&state.status!=='ready')stop('unavailable');}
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
    while(token===generation&&busy)await busy;
    if(token!==generation)return;
    busy=(async()=>{
      try{
        const ids=state.items.map(item=>item.id),latest=new Map<string,DeviceMedia>();
        for(let offset=0;offset<ids.length;offset+=pageSize){
          const page=await native.listDeviceMedia({ids:ids.slice(offset,offset+pageSize),limit:pageSize,cacheAccountId:userId});if(token!==generation)return;
          if(!sameDevice(page)||page.limitedAccess!==device?.limitedAccess){stop('unavailable');return;}
          for(const item of page.items)latest.set(item.id,item);
        }
        // An item the phone no longer returns was trashed or deleted: it leaves the timeline.
        const items=state.items.flatMap(item=>{
          const updated=latest.get(item.id);
          return updated&&deviceStamp(updated)>=(pageQuery.takenFromMs??-Infinity)&&deviceStamp(updated)<(pageQuery.takenUntilMs??Infinity)?[updated]:[];
        });
        set({items,oldest:oldestOnPage(items)});
      }catch{/* The earlier verdicts stay. */}
    })().finally(()=>{if(token===generation)busy=null;});
    await busy;
  }
  // Android can expire or evict a traversal while Photos is open. Replay the loaded
  // prefix plus one page using fresh cursors; an offset from the old catalog could
  // skip new items or keep items the phone no longer lets this account see.
  async function recoverPage(token:number){
    const loadedPages=Math.ceil(state.items.length/pageSize);
    const first=await readPage();if(token!==generation)return;
    if(!sameDevice(first)||!await owns(first,work.signal))throw Error('Phone listing ownership changed.');
    if(token!==generation)return;
    let page=first;
    const fresh=new Map(first.items.map(item=>[item.id,item]));
    const visited=new Set<string>();
    for(let i=0;i<loadedPages&&page.nextCursor;i++){
      const cursor=page.nextCursor;visited.add(cursor);
      page=await readPage(cursor);if(token!==generation)return;
      if(!sameDevice(page)||page.limitedAccess!==first.limitedAccess||page.snapshot!==first.snapshot||
        (page.nextCursor&&visited.has(page.nextCursor)))throw Error('Phone listing changed during recovery.');
      for(const item of page.items)fresh.set(item.id,item);
    }
    absorb({...page,items:[...fresh.values()]},false);
  }
  /** Starts for a signed-in account and listing; an empty key turns the merged timeline off. */
  function activate(nextKey:string,account:string,from='',to=''){
    if(nextKey===key&&from===requestedFrom&&to===requestedTo)return;requestedFrom=from;requestedTo=to;key=nextKey;stop();userId=account;
    if(!nextKey||!available())return;
    const token=generation;set({status:'starting'});busy=start(token,from,to).finally(()=>{if(token===generation)busy=null;});
  }
  return {
    subscribe:store.subscribe,
    activate,
    /** Reads phone pages until they reach `bound` (in timeline order), a few pages per step. */
    async extend(bound:number,pages=pagesPerStep){
      const token=generation;
      while(token===generation&&busy)await busy;
      if(token!==generation||state.status!=='ready'||!state.nextCursor||state.oldest<bound)return;
      set({loading:true});
      busy=(async()=>{
        try{for(let read=0;read<pages&&state.nextCursor&&state.oldest>=bound;read++){
          const cursor=state.nextCursor,page=await readPage(cursor);if(token!==generation)return;
          if(!sameDevice(page)||page.limitedAccess!==device?.limitedAccess||page.snapshot!==device?.snapshot||page.nextCursor===cursor)throw Error('Phone listing changed.');
          absorb(page,true);
        }}catch{
          if(token!==generation)return;
          try{await recoverPage(token);}catch{if(token===generation)stop('unavailable');}
        }
      })().finally(()=>{if(token===generation){busy=null;set({loading:false});}});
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
      const signal=work.signal,fresh=targets.filter(target=>!checking.has(target.id));if(!fresh.length)return;
      for(const target of fresh)checking.add(target.id);
      const verdicts=await checkReceipts(fresh,head,signal);if(signal.aborted)return;
      for(const target of fresh)checking.delete(target.id);
      set({receipts:new Map([...state.receipts,...verdicts])});
    },
    async requestAccess(settings=false){
      const result=settings?await native.openMediaAccessSettings():await native.requestMediaAccess({images:true,videos:true});
      const restart=key,from=requestedFrom,to=requestedTo;key='';activate(restart,userId,from,to);return result;
    },
    stop(){key='';stop();},
  };
}
export type PhoneTimeline=ReturnType<typeof createPhoneTimeline>;
