<script module lang="ts">
  import type {DeviceMedia as CachedMedia,LocalMediaFolder as CachedFolder} from './native-sync-contract';
  /** Albums remounts this row on every visit; keep the last read for this account and phone in memory only. */
  let rowCache:{key:string;albums:CachedFolder[];covers:Map<string,CachedMedia>}|null=null;
</script>
<script lang="ts">
  // Albums home on the Android app: the phone's own albums (its media folders) in one row, each
  // with how much of it is backed up. A card opens the phone album page; backing up happens there.
  import {onDestroy,onMount} from 'svelte';
  import {Check,Images} from '@lucide/svelte';
  import DeviceMediaThumbnail from './DeviceMediaThumbnail.svelte';
  import {createDeviceThumbnailLoader} from './device-thumbnails';
  import {NativeSync,isNativeSyncAvailable,listenNativeSyncStatus} from './native-sync';
  import {backupMatchFresh,findPhoneAlbumCovers,orderPhoneAlbums,phoneAlbumFolders,phoneAlbumState,phoneAlbumSummary,staleCovers} from './phone-albums';
  import type {DeviceMedia,LocalMediaFolder,SyncStatus} from './native-sync-contract';
  export let userId:string;
  export let onOpen:(folder:string)=>void;
  const native=isNativeSyncAvailable();
  const thumbnails=createDeviceThumbnailLoader(input=>NativeSync.deviceThumbnail(input));
  let supported=false,loading=true,noAccess=false,error='',albums:LocalMediaFolder[]=[],covers=new Map<string,DeviceMedia>();
  let matchAccount=false,matchFresh=false,session:string|null=null,completedAt=0,loadRequest=0,countRequest=0,disposed=false,stop=()=>{};
  const work=new AbortController();
  // Only this account's own match counts files backed up anywhere in it; another account's says nothing here.
  const countsQuery=()=>matchAccount&&session?{deviceSessionId:session,matchAccountId:userId}:undefined;
  // Only the latest load writes the row, and a failed read is an error, never an empty phone.
  async function load(){
    const token=++loadRequest,current=()=>!disposed&&token===loadRequest;
    loading=true;error='';
    try{
      const status=await NativeSync.getStatus();if(!current())return;
      session=status.deviceSessionId;matchFresh=backupMatchFresh(status,userId);
      noAccess=status.permission.images==='none'&&status.permission.videos==='none';
      if(noAccess){albums=[];return;}
      // Show the last read at once; then refresh counts and read covers only for new or changed albums.
      const key=userId+'\n'+(session||''),cached=rowCache?.key===key?rowCache:null;
      if(cached&&!albums.length){albums=cached.albums;covers=cached.covers;loading=false;}
      const result=await NativeSync.listMediaFolders(countsQuery());if(!current())return;
      const folders=phoneAlbumFolders(result.folders),previous=cached?.covers??new Map<string,DeviceMedia>();
      const stale=staleCovers(folders,cached?.albums??[],previous);
      const found=stale.length?await findPhoneAlbumCovers(query=>NativeSync.listDeviceMedia(query),stale,{signal:work.signal}).catch(()=>new Map<string,DeviceMedia>()):new Map<string,DeviceMedia>();
      if(!current())return;
      const next=new Map([...previous].filter(([id])=>folders.some(folder=>folder.id===id)&&!stale.includes(id)));
      for(const [id,item] of found)next.set(id,item);
      covers=next;albums=orderPhoneAlbums(folders,covers);rowCache={key,albums,covers};
    }catch{if(current())error='Phone albums could not be read.';}
    finally{if(current())loading=false;}
  }
  /** A finished account match for this phone refreshes the backed-up counts in place. */
  async function receive(status:SyncStatus){
    const scan=status.matching;
    if(!matchAccount||!scan||scan.state!=='complete'||scan.deviceSessionId!==session||scan.accountId&&scan.accountId!==userId)return;
    if((scan.completedAt??0)<=completedAt)return;
    completedAt=scan.completedAt??Date.now();
    // A failed refresh keeps the counts already shown.
    const token=++countRequest,result=await NativeSync.listMediaFolders(countsQuery()).catch(()=>null);
    if(disposed||token!==countRequest||!result||loading)return;
    albums=orderPhoneAlbums(phoneAlbumFolders(result.folders),covers);
    if(rowCache?.key===userId+'\n'+(session||''))rowCache={...rowCache,albums};
  }
  async function allow(){
    try{await NativeSync.requestMediaAccess({images:true,videos:true});}catch{}
    await load();
  }
  onMount(()=>{
    if(!native)return;
    void (async()=>{
      const capabilities=await NativeSync.getCapabilities().catch(()=>null);
      supported=!!capabilities?.deviceLibrary;if(!supported||disposed)return;
      matchAccount=capabilities?.backgroundMatching===true&&!!userId;
      await load();
      if(disposed||!matchAccount||!session)return;
      stop=listenNativeSyncStatus(status=>void receive(status));
      // About a second when cached; it keeps going in the background if the person leaves. A match
      // already running or just finished is reused instead of started again.
      if(!matchFresh)await NativeSync.checkDeviceBackups({deviceSessionId:session}).catch(()=>{});
    })();
  });
  onDestroy(()=>{disposed=true;loadRequest++;countRequest++;work.abort();stop();thumbnails.dispose();});
</script>

{#if native&&supported}
  <section class="phone-albums" aria-labelledby="phone-albums-title">
    <h2 id="phone-albums-title" class="phone-albums-title">On this phone{#if albums.length}<span>{albums.length} {albums.length===1?'album':'albums'}</span>{/if}</h2>
    {#if loading&&!albums.length}
      <div class="phone-album-row" aria-busy="true" aria-label="Loading phone albums">{#each [0,1,2] as index (index)}<span class="phone-album-card placeholder"><span class="phone-album-cover"></span><span class="placeholder-line"></span></span>{/each}</div>
    {:else if noAccess}
      <p class="phone-albums-note">Allow photo and video access to see your phone’s albums here. <button type="button" class="text-button" onclick={allow}>Allow access</button></p>
    {:else if error}
      <p class="phone-albums-note" role="alert">{error} <button type="button" class="text-button" onclick={load}>Try again</button></p>
    {:else if !albums.length}
      <p class="phone-albums-note">No photos or videos on this phone yet.</p>
    {:else}
      <ul class="phone-album-row" aria-label="Phone albums">{#each albums as album (album.id)}{@const summary=phoneAlbumSummary(phoneAlbumState(album))}{@const cover=covers.get(album.id)}
        <li><button type="button" class="phone-album-card" aria-label={`Open phone album ${album.name}, ${summary.items}${summary.status?', '+summary.status:''}`} onclick={()=>onOpen(album.id)}>
          <span class="phone-album-cover">{#if cover}{#key cover.id+cover.revision}<DeviceMediaThumbnail item={cover} loadThumbnail={thumbnails.load}/>{/key}{:else}<span class="phone-album-empty"><Images size={28}/></span>{/if}</span>
          <span class="phone-album-name" title={album.path}>{album.name}</span>
          <span class="phone-album-meta">{summary.items}{#if summary.status}<span class:complete={summary.complete}>{#if summary.complete}<Check size={13} aria-hidden="true"/>{/if}{summary.status}</span>{/if}</span>
        </button></li>
      {/each}</ul>
    {/if}
  </section>
{/if}

<style>
  .phone-albums{margin:0 0 28px;min-width:0}
  .phone-albums-title{display:flex;align-items:baseline;gap:8px;margin:0 0 10px;font-size:1.125rem;font-weight:650}
  .phone-albums-title span{color:var(--muted);font-size:.875rem;font-weight:500;font-variant-numeric:tabular-nums}
  .phone-albums-note{margin:0;color:var(--muted);font-size:.9375rem;line-height:1.5}
  .phone-album-row{display:grid;grid-auto-flow:column;grid-auto-columns:minmax(148px,168px);gap:12px;margin:0 -16px;padding:2px 16px 10px;list-style:none;overflow-x:auto;overscroll-behavior-x:contain;scroll-snap-type:x proximity;scroll-padding-inline:16px;scrollbar-width:thin}
  .phone-album-row li{min-width:0;scroll-snap-align:start}
  .phone-album-card{display:grid;grid-template-columns:minmax(0,1fr);place-content:start stretch;justify-items:stretch;gap:4px;width:100%;height:100%;min-width:0;padding:6px 6px 10px;border-radius:20px;background:var(--surface);box-shadow:0 0 0 1px var(--line);color:var(--ink);text-align:left;white-space:normal}
  .phone-album-card:focus-visible{outline:2px solid var(--accent);outline-offset:3px}
  .phone-album-cover{position:relative;display:block;aspect-ratio:1;overflow:hidden;border-radius:15px;background:var(--tint);transition:transform var(--spring-space-fast-duration,.35s) var(--spring-space-fast,ease-out)}
  .phone-album-card:active .phone-album-cover{transform:scale(.97)}
  .phone-album-empty{display:grid;place-items:center;width:100%;height:100%;color:var(--accent)}
  .phone-album-name{padding:6px 4px 0;font-size:.9375rem;font-weight:650;line-height:1.3;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
  .phone-album-meta{display:grid;gap:1px;padding:0 4px;color:var(--muted);font-size:.8125rem;line-height:1.4;font-variant-numeric:tabular-nums}
  .phone-album-meta span{display:flex;align-items:center;gap:3px}.phone-album-meta .complete{color:var(--accent);font-weight:600}
  .placeholder{pointer-events:none}.placeholder .phone-album-cover{background:var(--line)}
  .placeholder-line{display:block;height:12px;width:70%;margin:8px 4px 0;border-radius:6px;background:var(--line)}
  @media(min-width:721px){.phone-album-row{margin:0;padding-inline:0 2px;scroll-padding-inline:0;grid-auto-columns:minmax(168px,188px)}}
  @media(prefers-reduced-motion:reduce){.phone-album-cover{transition:none}.phone-album-card:active .phone-album-cover{transform:none}}
  @media(forced-colors:active){.phone-album-card{border:1px solid CanvasText}}
</style>
