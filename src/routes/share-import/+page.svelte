<script lang="ts">
  import {onMount} from 'svelte';
  import {App} from '@capacitor/app';
  import {Folder,Images,Upload,Check,Copy,Link2,Send,Plus,X} from '@lucide/svelte';
  import '$lib/animation/tokens.css';
  import '$lib/animation/animation.css';
  import '../../app.css';
  import '../../daylight.css';
  import AlbumPersonalCopyOption from '$lib/AlbumPersonalCopyOption.svelte';
  import AlbumSendPeople from '$lib/AlbumSendPeople.svelte';
  import DestinationTree,{type DestinationFolder,type DestinationLocation} from '$lib/DestinationTree.svelte';
  import {api,allPages,type User} from '$lib/api';
  import HarbourHeader from '$lib/HarbourHeader.svelte';
  import {SharedImport,sharedImportAvailable,importAlbums,importDestination,type ImportAlbum} from '$lib/shared-import';
  import {NativeSync,pickedUploadMessage} from '$lib/native-sync';
  import {rememberRecentDestination,setRecentScope} from '$lib/upload-preference';
  import {canOpenShareSheet,sendLink} from '$lib/send-link';
  import {SEND_LINK_ALLOWS_DOWNLOAD,SEND_LINK_MINUTES,linkSettled,previewReady,rememberImportMode,rememberedImportMode,sendLinkTitle,type ImportMode,type LinkProgress} from '$lib/send-as-link';
  import {ALBUM_SEND_PREVIEW,arrivedSince} from '$lib/album-send';
  import type {SharedImportPending,PickUploadsResult,PickedUploadDestination} from '$lib/native-sync-contract';
  let loading=true,busy=false,error='',accountError='',user:User|null=null,pending:SharedImportPending|null=null,result:PickUploadsResult|null=null;
  let mode:ImportMode=rememberedImportMode(),folder='root:managed',folderPath='',album='',search='';
  // Send as link: the collection, its link and upload progress after the files are queued.
  type Sending=LinkProgress&{albumId:string;url:string;title:string;preview:boolean;opened:boolean;copied:boolean};
  let sending:Sending|null=null,shareSheet=false,watching=true,watchTimer:ReturnType<typeof setTimeout>|undefined;
  // Album: after the files are queued, an album you can share gets People with access and its album link.
  type AlbumSend=LinkProgress&{albumId:string;title:string;ownerId:string;before:number;access:any;outside:boolean;ready:boolean;showPreview:boolean;savedPreview:boolean|null;url:string;opened:boolean;copied:boolean};
  let albumSend:AlbumSend|null=null,newAlbumTitle='';
  // The link's address is shown only when copying or sending fails, so it can be selected by hand.
  let showAddress=false;
  // Naming a new album is the next step, so its field takes focus as soon as it appears.
  const focusField=(node:HTMLInputElement)=>{node.focus();};
  // With the preview on, Send waits until the chat can show a photo: at once for an album with a cover.
  $: albumCanSend=!!albumSend&&(!albumSend.showPreview||albumSend.ready);
  let alsoSaveToMyStorage=false,personalCopyAvailable=false;
  $: if(mode!=='album'||!chosenAlbum?.shared)alsoSaveToMyStorage=false;
  let locations:DestinationLocation[]=[],folders:DestinationFolder[]=[],albums:ImportAlbum[]=[];
  $: newAlbum=mode==='album'&&album==='new';
  $: destination=mode==='link'||newAlbum?null:importDestination(mode,mode==='folder'?folder:album,locations,folders,albums);
  $: ready=mode==='link'||!!destination||(newAlbum&&!!newAlbumTitle.trim());
  $: setRecentScope(user?.id||'');
  $: filteredAlbums=albums.filter(item=>item.title.toLocaleLowerCase().includes(search.toLocaleLowerCase()));
  $: chosenAlbum=albums.find(item=>item.value===album);
  $: selectedLabel=mode==='album'?(newAlbum?newAlbumTitle.trim()||'Name the new album':chosenAlbum?.title||'Choose an album'):folderPath||'Choose a folder';
  async function validateAccount(){
    const auth=await api('/auth/status');user=auth.user;
    if(!user)throw Error('Sign in to choose where to upload. Your shared files have not been uploaded.');
    if(!pending?.deviceSessionId||pending.origin!==location.origin)throw Error('Connect this device to your account, then return to this import.');
    const sessions=await api('/device-sessions');
    if(!sessions.deviceSessions.some((session:{id:string})=>session.id===pending!.deviceSessionId))throw Error('This phone is connected to a different account. Reconnect it before uploading.');
  }
  async function load(){loading=true;error='';accountError='';
    try{
      if(!sharedImportAvailable())throw Error('Start by sharing photos or videos to openBacky from another Android app.');
      pending=(await SharedImport.getPending()).pending;
      personalCopyAvailable=await NativeSync.getCapabilities().then(c=>c.albumPersonalCopy===true).catch(()=>false);
      if(!pending)return;
      try{await validateAccount();}catch(reason){accountError=(reason as Error).message;return;}
      const [data,availableAlbums,shares]=await Promise.all([api('/device-sync/destinations'),allPages('/albums','albums'),allPages('/recipient-shares?direction=received','shares')]);
      locations=data.destinations.filter((item:{writable:boolean})=>item.writable).map((item:{id:string;name:string;kind:string;connectorId:string|null})=>({id:item.kind==='managed'?'managed':item.connectorId||item.id,name:item.name}));
      const rows=[...data.folders];let cursor=data.nextCursor;
      while(cursor){const next=await api('/device-sync/destinations?cursor='+encodeURIComponent(cursor));rows.push(...next.folders);cursor=next.nextCursor;}
      folders=rows.map(item=>({id:item.id,name:item.name,parent:item.parentId,connector_id:item.connectorId}));
      albums=importAlbums(availableAlbums,shares,user!.id);
    }catch(reason){error=(reason as Error).message;}finally{loading=false;}
  }
  async function upload(){if(!pending||busy||error||accountError)return;if(mode==='link')return sendAsLink();if(!destination&&!newAlbum)return;busy=true;error='';let created='';
    try{
      await validateAccount();
      let target:PickedUploadDestination=destination!,title=chosenAlbum?.title||'',ownerId=chosenAlbum?.owner||'';
      if(newAlbum){title=newAlbumTitle.trim();if(!title)throw Error('Name the new album.');created=(await api('/albums','POST',{title,entryIds:[]})).album.id;target={connectorId:null,parentId:null,albumId:created};ownerId=user!.id;}
      const albumId=mode==='album'?target.albumId||'':'',before=albumId&&!created?await albumSize(albumId):0;
      const queued=await SharedImport.upload({batchId:pending.batchId,deviceSessionId:pending.deviceSessionId!,destination:target,...(mode==='album'&&chosenAlbum?.shared&&alsoSaveToMyStorage?{alsoSaveToMyStorage:true}:{})});rememberImportMode(mode);if(mode==='folder')rememberRecentDestination(folder);
      pending=null;
      if(!queued.accepted){if(created)await api('/albums/'+created,'DELETE').catch(()=>{});result=queued;return;}
      // Owners, managers and administrators with access can share the album; contributors just see the upload.
      const access=albumId?await api('/albums/'+albumId+'/grants').catch(()=>null):null;
      if(!access){result=queued;return;}
      albumSend={albumId,title,ownerId,before,access,outside:!!access.canManageExternal,expected:queued.accepted,arrived:0,coverReady:false,firstArrivedAt:null,ready:false,showPreview:ALBUM_SEND_PREVIEW,savedPreview:null,url:'',opened:false,copied:false};
      void watchAlbum();
      // An album link that already exists keeps its address; say so when this would turn its preview on.
      if(albumSend.outside)void api('/albums/'+albumId+'/member-link').then(value=>{if(albumSend?.albumId===albumId)albumSend={...albumSend,savedPreview:value.link?!!value.link.preview:null};}).catch(()=>{});
    }catch(reason){error=(reason as Error).message;if(created&&pending)await api('/albums/'+created,'DELETE').catch(()=>{});}finally{busy=false;}
  }
  const albumSize=(albumId:string)=>api('/albums/'+albumId).then(value=>Number(value.album.item_count)||0).catch(()=>0);
  // The album's cover already exists for most albums, so its chat preview is ready at once; a new album waits
  // for its first photo, as Send link does.
  async function watchAlbum(){
    if(!albumSend||!watching)return;
    try{
      const current=(await api('/albums/'+albumSend.albumId)).album,counted=Number(current.item_count)||0;
      let coverReady=albumSend.coverReady;
      if(!coverReady&&current.cover_entry_id){const preview=await fetch('/api/entries/'+current.cover_entry_id+'/thumbnail?variant=library');coverReady=preview.status===200;await preview.body?.cancel();}
      if(albumSend){const arrived=arrivedSince(albumSend.before,counted,albumSend.expected),progress={...albumSend,arrived,firstArrivedAt:arrived>0?albumSend.firstArrivedAt??Date.now():null,coverReady};albumSend={...progress,ready:coverReady||previewReady(progress)};}
    }catch{/* keep the last progress and look again */}
    if(albumSend&&!(albumSend.arrived>=albumSend.expected&&albumSend.ready)&&watching)watchTimer=setTimeout(watchAlbum,2000);
  }
  // The album link is made (or its existing address reused) only when it is sent or copied, with the preview choice.
  async function albumLink(){const current=albumSend!,link=(await api('/albums/'+current.albumId+'/member-link','PUT',{preview:current.showPreview})).link,url=location.origin+link.path;albumSend={...albumSend!,url};return url;}
  async function sendAlbumLink(){if(!albumSend||busy||!albumCanSend)return;busy=true;error='';
    try{const url=await albumLink(),outcome=await sendLink(url,albumSend.title);
      if(outcome==='sent')albumSend={...albumSend!,opened:true};else if(outcome==='copied')albumSend={...albumSend!,copied:true};else if(outcome==='failed'){showAddress=true;error='Select and copy the link shown here, then paste it into your message.';}
    }catch(reason){error=(reason as Error).message;}finally{busy=false;}
  }
  async function copyAlbumLink(){if(!albumSend||busy)return;busy=true;error='';
    try{const url=await albumLink();try{await navigator.clipboard.writeText(url);albumSend={...albumSend!,copied:true};}catch{showAddress=true;error='Select and copy the link shown here.';}}
    catch(reason){error=(reason as Error).message;}finally{busy=false;}
  }
  // A new hidden collection with a quick link receives the uploads, and the link can be sent at once. Each file
  // becomes visible to the link only when its upload completes; the shared page refreshes while files arrive.
  async function sendAsLink(){if(!pending||busy)return;busy=true;error='';let albumId='';
    try{
      await validateAccount();
      const title=sendLinkTitle(user!);
      albumId=(await api('/albums','POST',{title,hidden:true,entryIds:[]})).album.id;
      const link=await api('/albums/'+albumId+'/links','POST',{minutes:SEND_LINK_MINUTES,allowDownload:SEND_LINK_ALLOWS_DOWNLOAD});
      const queued=await SharedImport.upload({batchId:pending.batchId,deviceSessionId:pending.deviceSessionId!,destination:{connectorId:null,parentId:null,albumId}});
      pending=null;rememberImportMode('link');
      if(!queued.accepted){result=queued;await api('/albums/'+albumId,'DELETE').catch(()=>{});return;}
      sending={albumId,url:location.origin+link.path,title,expected:queued.accepted,arrived:0,coverReady:false,firstArrivedAt:null,preview:false,opened:false,copied:false};
      void watch();
    }catch(reason){error=(reason as Error).message;if(albumId&&pending)await api('/albums/'+albumId,'DELETE').catch(()=>{});}finally{busy=false;}
  }
  async function watch(){
    if(!sending||!watching)return;
    try{
      const current=(await api('/albums/'+sending.albumId)).album,arrived=Number(current.item_count)||0;
      const firstArrivedAt=arrived>0?sending.firstArrivedAt??Date.now():null;
      let coverReady=sending.coverReady;
      if(!coverReady&&arrived>0&&current.cover_entry_id){const preview=await fetch('/api/entries/'+current.cover_entry_id+'/thumbnail?variant=library');coverReady=preview.status===200;await preview.body?.cancel();}
      const progress={...sending,arrived,firstArrivedAt,coverReady};sending={...progress,preview:previewReady(progress)};
    }catch{/* keep the last progress and look again */}
    if(sending&&!linkSettled(sending)&&watching)watchTimer=setTimeout(watch,2000);
  }
  async function copySendingLink(){if(!sending)return;error='';try{await navigator.clipboard.writeText(sending.url);sending={...sending,copied:true};}catch{showAddress=true;error='Select and copy the link shown here.';}}
  // A chat app builds its preview once, when the message is sent, so Send waits for the first photo's preview.
  async function openShareSheet(){if(!sending?.preview)return;error='';const outcome=await sendLink(sending.url,sending.title);
    if(outcome==='sent')sending={...sending,opened:true};else if(outcome==='copied')sending={...sending,copied:true};else if(outcome==='failed'){showAddress=true;error='Select and copy the link shown here, then paste it into your message.';}}
  async function cancel(){if(busy)return;busy=true;error='';try{if(pending)await SharedImport.cancel({batchId:pending.batchId});location.assign('/');}catch(reason){error=(reason as Error).message;busy=false;}}
  onMount(()=>{
    void load();void canOpenShareSheet().then(value=>shareSheet=value);let disposed=false,listener:{remove:()=>Promise<void>}|undefined;
    void App.addListener('backButton',()=>{if(!busy)void cancel();}).then(handle=>{if(disposed)void handle.remove();else listener=handle;}).catch(()=>{});
    return ()=>{disposed=true;watching=false;clearTimeout(watchTimer);void listener?.remove();};
  });
</script>

<svelte:head><title>Save shared files · openBacky</title></svelte:head>
<main class="share-import">
  <HarbourHeader titleId="import-title" title={sending?'Your link is ready':albumSend?'Share the album':result?(result.accepted?'Ready for upload':'No files queued'):pending?`${mode==='link'?'Send':'Save'} ${pending.count} shared ${pending.count===1?'file':'files'}`:'Save shared files'} subtitle={albumSend?albumSend.title:sending||result?'Originals stay on your phone.':mode==='link'?'Originals stay on your phone.':'Choose a folder or album. Originals stay on your phone.'} compact>{#snippet leading()}<a class="brand" href="/" aria-label="openBacky home"><img src="/icon-512.png" width="28" height="28" alt=""/>openBacky</a>{/snippet}{#snippet trailing()}{#if !sending&&!albumSend&&!result}<button type="button" aria-label="Cancel" title="Cancel" disabled={busy} onclick={cancel}><X size={22} aria-hidden="true"/></button>{/if}{/snippet}</HarbourHeader>
  <section class="import-panel" aria-labelledby="import-title" aria-busy={loading||busy}>
    {#if sending}
      <div class="link-progress" role="status"><p>{sending.arrived>=sending.expected?`All ${sending.expected} ${sending.expected===1?'file has':'files have'} arrived.`:`Uploading ${sending.arrived} of ${sending.expected}.`}</p><progress max={sending.expected} value={sending.arrived} aria-label="Files uploaded"></progress></div>
      <p class="field-help">Anyone with the link can view and save these for 30 days.</p>
      {#if showAddress}<label class="link-address">Link<input value={sending.url} readonly onclick={event=>event.currentTarget.select()}/></label>{/if}
      {#if error}<p class="error" role="alert">{error}</p>{/if}
      <div class="import-links"><a href="/">Back to Library</a><a href="/activity">View Transfers</a></div>
      <span class="visually-hidden" role="status">{sending.copied?'Link copied':''}</span>
      <div class="import-actions sticky">
        {#if shareSheet}<button type="button" class="secondary icon-only" aria-label={sending.copied?'Copied':'Copy link'} title={sending.copied?'Copied':'Copy link'} onclick={copySendingLink}>{#if sending.copied}<Check size={20} aria-hidden="true"/>{:else}<Copy size={20} aria-hidden="true"/>{/if}</button>
          <button type="button" class="primary" disabled={!sending.preview} onclick={openShareSheet}><Send size={17} aria-hidden="true"/>{!sending.preview?'Preparing preview…':sending.opened?'Send again':'Send link'}</button>
        {:else}<button type="button" class="primary" onclick={copySendingLink}>{#if sending.copied}<Check size={17} aria-hidden="true"/>Copied{:else}<Copy size={17} aria-hidden="true"/>Copy link{/if}</button>{/if}
      </div>
    {:else if albumSend}
      <div class="link-progress" role="status"><p>{albumSend.arrived>=albumSend.expected?`All ${albumSend.expected} ${albumSend.expected===1?'file has':'files have'} arrived.`:`Uploading ${albumSend.arrived} of ${albumSend.expected}.`}</p><progress max={albumSend.expected} value={albumSend.arrived} aria-label="Files uploaded"></progress></div>
      {#key albumSend.albumId}<AlbumSendPeople albumId={albumSend.albumId} ownerId={albumSend.ownerId} outside={albumSend.outside} access={albumSend.access}/>{/key}
      {#if albumSend.outside}
        <section class="album-link" aria-labelledby="album-link-title">
          <h2 id="album-link-title">Album link</h2>
          <p class="field-help">Opens the album for people with access.</p>
          <label class="preview-choice"><input type="checkbox" bind:checked={albumSend.showPreview} disabled={busy}/><span>Show name and cover in chat</span></label>
          {#if albumSend.showPreview&&albumSend.savedPreview===false}<p class="field-help">Also shows them where this link was shared before.</p>{/if}
          {#if showAddress&&albumSend.url}<label class="link-address">Link<input value={albumSend.url} readonly onclick={event=>event.currentTarget.select()}/></label>{/if}
          {#if error}<p class="error" role="alert">{error}</p>{/if}
        </section>
      {:else}<p class="field-help">Only the owner can send the album link.</p>{/if}
      <div class="import-links"><a href={'/albums/'+albumSend.albumId}>Open album</a><a href="/activity">View Transfers</a></div>
      {#if albumSend.outside}<span class="visually-hidden" role="status">{albumSend.copied?'Link copied':''}</span><div class="import-actions sticky">
        {#if shareSheet}<button type="button" class="secondary icon-only" disabled={busy} aria-label={albumSend.copied?'Copied':'Copy link'} title={albumSend.copied?'Copied':'Copy link'} onclick={copyAlbumLink}>{#if albumSend.copied}<Check size={20} aria-hidden="true"/>{:else}<Copy size={20} aria-hidden="true"/>{/if}</button>
          <button type="button" class="primary" disabled={busy||!albumCanSend} onclick={sendAlbumLink}><Send size={17} aria-hidden="true"/>{!albumCanSend?'Preparing preview…':albumSend.opened?'Send again':'Send link'}</button>
        {:else}<button type="button" class="primary" disabled={busy} onclick={copyAlbumLink}>{#if albumSend.copied}<Check size={17} aria-hidden="true"/>Copied{:else}<Copy size={17} aria-hidden="true"/>Copy link{/if}</button>{/if}
      </div>{/if}
    {:else if result}
      <span class="import-done"><Check size={28} aria-hidden="true"/></span>
      <p role="status">{pickedUploadMessage(result)||'No files were queued. Share the files again to retry.'}</p>
      <div class="import-actions"><a class="secondary button" href="/">Back to Library</a><a class="primary button" href="/activity">View Transfers</a></div>
    {:else}
      {#if loading}<p role="status">Loading destinations…</p>{/if}
      {#if error}<p class="error" role="alert">{error}</p><button type="button" class="secondary" disabled={busy||loading} onclick={load}>Try again</button>{/if}
      {#if accountError}<p class="error" role="alert">{accountError}</p><a class="secondary button" href={user?'/device-backup':'/login'}>{user?'Connect this device':'Sign in'}</a><button type="button" class="secondary" onclick={load}>Check again</button>{/if}
      {#if !loading&&!error&&!accountError&&pending}
        <p class="import-account">Signed in as {user?.email}</p>
        <fieldset class="destination-kind"><legend>Send or save</legend><div class="kind-switch">
          <label class:chosen={mode==='link'}><input type="radio" name="destination-kind" value="link" bind:group={mode} disabled={busy}/><Link2 size={19} aria-hidden="true"/>Send link</label>
          <label class:chosen={mode==='folder'}><input type="radio" name="destination-kind" value="folder" bind:group={mode} disabled={busy}/><Folder size={19} aria-hidden="true"/>Folder</label>
          <label class:chosen={mode==='album'}><input type="radio" name="destination-kind" value="album" bind:group={mode} disabled={busy}/><Images size={19} aria-hidden="true"/>Album</label>
        </div></fieldset>
        <fieldset class="destination-content" disabled={busy}>
          <legend class="visually-hidden">{mode==='link'?'Send as a link':mode==='folder'?'Destination folder':'Destination album'}</legend>
          {#if mode==='link'}
            <div class="link-explainer"><p>Uploads the originals and gives you one link. Anyone with it can view and save them for 30 days.</p></div>
          {:else if mode==='folder'}
            <DestinationTree bind:value={folder} bind:path={folderPath} {locations} {folders} onCreated={created=>folders=[...folders.filter(item=>item.id!==created.id),created]} emptyMessage="No folders yet. Upload here or create a folder."/>
          {:else}
            <label class="album-search">Find an album<input type="search" name="album-search" autocomplete="off" bind:value={search} placeholder="Search albums…"/></label>
            <div class="album-options">
              <div class="new-album" class:chosen={newAlbum}><label><input type="radio" name="import-album" value="new" bind:group={album}/><span class="new-album-icon" aria-hidden="true"><Plus size={18}/></span><strong>New album</strong></label>{#if newAlbum}<input class="new-album-name" use:focusField aria-label="Album name" name="new-album-title" autocomplete="off" maxlength="200" bind:value={newAlbumTitle} placeholder="Album name"/>{/if}</div>
              {#each filteredAlbums as item (item.value)}<label class:chosen={album===item.value}><input type="radio" name="import-album" value={item.value} bind:group={album}/><span><strong>{item.title}</strong><small>{item.shared?'Shared · you can add files':'Your album'}</small></span></label>{:else}<p>{albums.length?'No albums match your search.':'No albums available for uploading. Choose a folder instead.'}</p>{/each}
            </div>
          {/if}
        </fieldset>
        {#if mode!=='link'&&!newAlbum}<p class="destination-summary">{mode==='album'?'Album':'Folder'}: <strong>{selectedLabel}</strong></p>{/if}
        {#if mode==='album'&&chosenAlbum?.shared}<p class="field-help">Files will be added to the shared album using its owner’s storage destination.</p>{#if personalCopyAvailable}<AlbumPersonalCopyOption bind:checked={alsoSaveToMyStorage} disabled={busy}/>{/if}{/if}
      {:else if !loading&&!error&&!accountError&&!pending}<p>There are no shared files waiting. Share photos or videos to openBacky to start.</p>{/if}
      <div class="import-actions sticky"><button type="button" class="primary" disabled={loading||busy||!pending||!ready||!!error||!!accountError} onclick={upload}>{#if mode==='link'}<Link2 size={17} aria-hidden="true"/>{:else}<Upload size={17} aria-hidden="true"/>{/if}{busy?'Preparing files…':mode==='link'?'Upload and get link':'Upload'}</button></div>
      {#if busy}<p role="status">Preparing your files for background upload…</p>{/if}
    {/if}
  </section>
</main>

<style>
  /* Harbour: the arched header names the batch; one rounded card holds the choice and the actions. */
  :global(html),:global(body){background:var(--bg)!important}
  .share-import{--harbour-gutter:20px;max-width:720px;margin:0 auto;padding:0 20px max(32px,env(safe-area-inset-bottom));display:grid;gap:20px;min-height:100dvh;align-content:start}.share-import :global(.brand){display:inline-flex;align-items:center;gap:8px;font-size:1rem}.share-import :global(.brand img){box-sizing:content-box;padding:3px;border-radius:10px;background:var(--surface)}
  .import-panel{position:relative;padding:22px;background:var(--surface);border:1px solid var(--line);border-radius:var(--radius-card);display:grid;gap:16px;min-width:0;box-shadow:0 8px 24px color-mix(in srgb,var(--shade) 6%,transparent)}.import-panel p{margin:0}
  .import-done{display:grid;place-items:center;width:56px;height:56px;border-radius:var(--radius-well);background:var(--accent);color:var(--on-accent)}
  .import-account,.field-help{font-size:.875rem;color:var(--muted)}
  .destination-kind{border:0;padding:0;margin:0;min-width:0}.destination-kind legend{font-weight:650;margin-bottom:10px;padding:0}.kind-switch{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:4px;padding:4px;border-radius:var(--radius-pill);background:var(--tint)}.destination-kind label{position:relative;display:flex;align-items:center;justify-content:center;gap:10px;min-height:44px;padding:8px 16px;border-radius:var(--radius-pill);color:var(--muted);font-weight:600;cursor:pointer}.destination-kind label.chosen{background:var(--surface);color:var(--accent);box-shadow:0 1px 3px color-mix(in srgb,var(--shade) 12%,transparent)}.destination-kind input{position:absolute;inset:0;width:100%;height:100%;min-height:0;margin:0;opacity:0;cursor:pointer}.destination-kind label:has(input:focus-visible){outline:3px solid var(--accent);outline-offset:1px}
  input[type=radio]{width:20px;min-height:20px;height:20px;accent-color:var(--accent);flex:none;margin:0}
  .destination-content{border:0;padding:0;margin:0;min-width:0}.album-search{display:grid;gap:8px}.album-options{display:grid;gap:2px;max-height:340px;overflow:auto;overscroll-behavior:contain;margin-top:14px;padding:4px;border:1px solid var(--line);border-radius:20px}.album-options>label{display:flex;gap:12px;align-items:center;padding:10px 12px;min-height:60px;border-radius:16px;cursor:pointer}.album-options>label:hover{background:var(--bg)}.album-options>label.chosen{background:var(--tint)}.album-options span{min-width:0;overflow-wrap:anywhere}.album-options strong,.album-options small{display:block}.album-options small{color:var(--muted);margin-top:3px}.album-options>p{padding:12px}
  .destination-summary{overflow-wrap:anywhere;color:var(--ink);padding:12px 16px;border-radius:16px;background:var(--bg)}
  .import-actions{display:flex;justify-content:space-between;gap:12px}.import-actions>:is(button,a){min-height:48px;white-space:normal;border-radius:var(--radius-pill)}.import-actions>.primary{flex:1;max-width:240px;justify-content:center}
  .error{color:var(--danger)}
  .link-explainer{display:grid;gap:8px;padding:14px 16px;border-radius:16px;background:var(--bg)}.link-explainer p{overflow-wrap:anywhere}
  .link-progress{display:grid;gap:10px}.link-progress progress{width:100%;height:8px;accent-color:var(--accent)}
  .link-address{display:grid;gap:8px;font-weight:600}.link-address input{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-weight:400;min-width:0}
  .import-links{display:flex;flex-wrap:wrap;gap:8px 20px;font-size:.9375rem}
  .new-album{border-radius:16px}.new-album.chosen{background:var(--tint)}.new-album>label{display:flex;gap:12px;align-items:center;padding:10px 12px;min-height:56px;cursor:pointer}.new-album-name{display:block;width:calc(100% - 24px);margin:0 12px 12px}
  /* The main action stays on screen however long the page is; it settles at the card's foot. */
  .import-actions.sticky{position:sticky;bottom:0;z-index:2;margin:0 -22px -22px;padding:12px 22px max(12px,env(safe-area-inset-bottom));background:var(--surface);border-top:1px solid var(--line);border-radius:0 0 var(--radius-card) var(--radius-card)}.import-actions.sticky>.primary{flex:1;max-width:none}
  .icon-only{flex:none;display:inline-grid;place-items:center;width:48px;min-width:48px;padding:0;border-radius:50%!important}
  .new-album-icon{display:grid;place-items:center;width:32px;height:32px;flex:none;border-radius:50%;background:var(--tint);color:var(--accent)}
  .album-link{display:grid;gap:12px;padding-top:16px;border-top:1px solid var(--line);min-width:0}.album-link h2{font-size:1.0625rem;margin:0}
  .preview-choice{display:flex;align-items:center;gap:12px;min-height:44px;font-weight:600;cursor:pointer}.preview-choice input{width:20px;height:20px;min-height:20px;margin:0;flex:none;accent-color:var(--accent)}
  @media(max-width:480px){.share-import{--harbour-gutter:16px;padding-left:16px;padding-right:16px}.import-panel{padding:18px 16px}.import-actions.sticky{margin:0 -16px -18px;padding:12px 16px max(12px,env(safe-area-inset-bottom))}.destination-kind label{flex-direction:column;gap:2px;padding:6px 4px;font-size:.875rem;text-align:center}}
</style>
