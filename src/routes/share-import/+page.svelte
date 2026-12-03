<script lang="ts">
  import {onMount} from 'svelte';
  import {App} from '@capacitor/app';
  import {ArrowLeft,Folder,Images,Upload,Check} from '@lucide/svelte';
  import '$lib/animation/tokens.css';
  import '$lib/animation/animation.css';
  import '../../app.css';
  import '../../daylight.css';
  import AlbumPersonalCopyOption from '$lib/AlbumPersonalCopyOption.svelte';
  import DestinationTree,{type DestinationFolder,type DestinationLocation} from '$lib/DestinationTree.svelte';
  import {api,allPages,type User} from '$lib/api';
  import HarbourHeader from '$lib/HarbourHeader.svelte';
  import {SharedImport,sharedImportAvailable,importAlbums,importDestination,type ImportAlbum} from '$lib/shared-import';
  import {NativeSync,pickedUploadMessage} from '$lib/native-sync';
  import {rememberRecentDestination,setRecentScope} from '$lib/upload-preference';
  import type {SharedImportPending,PickUploadsResult} from '$lib/native-sync-contract';
  let loading=true,busy=false,error='',accountError='',user:User|null=null,pending:SharedImportPending|null=null,result:PickUploadsResult|null=null;
  let mode:'folder'|'album'='folder',folder='root:managed',folderPath='',album='',search='';
  let alsoSaveToMyStorage=false,personalCopyAvailable=false;
  $: if(mode==='folder'||!chosenAlbum?.shared)alsoSaveToMyStorage=false;
  let locations:DestinationLocation[]=[],folders:DestinationFolder[]=[],albums:ImportAlbum[]=[];
  $: destination=importDestination(mode,mode==='folder'?folder:album,locations,folders,albums);
  $: setRecentScope(user?.id||'');
  $: filteredAlbums=albums.filter(item=>item.title.toLocaleLowerCase().includes(search.toLocaleLowerCase()));
  $: chosenAlbum=albums.find(item=>item.value===album);
  $: selectedLabel=mode==='album'?chosenAlbum?.title||'Choose an album':folderPath||'Choose a folder';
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
  async function upload(){if(!pending||!destination||busy||error||accountError)return;busy=true;error='';
    try{
      await validateAccount();
      result=await SharedImport.upload({batchId:pending.batchId,deviceSessionId:pending.deviceSessionId!,destination,...(mode==='album'&&chosenAlbum?.shared&&alsoSaveToMyStorage?{alsoSaveToMyStorage:true}:{})});if(mode==='folder')rememberRecentDestination(folder);
      pending=null;
    }catch(reason){error=(reason as Error).message;}finally{busy=false;}
  }
  async function cancel(){if(busy)return;busy=true;error='';try{if(pending)await SharedImport.cancel({batchId:pending.batchId});location.assign('/');}catch(reason){error=(reason as Error).message;busy=false;}}
  onMount(()=>{
    void load();let disposed=false,listener:{remove:()=>Promise<void>}|undefined;
    void App.addListener('backButton',()=>{if(!busy)void cancel();}).then(handle=>{if(disposed)void handle.remove();else listener=handle;}).catch(()=>{});
    return ()=>{disposed=true;void listener?.remove();};
  });
</script>

<svelte:head><title>Save shared files · openBacky</title></svelte:head>
<main class="share-import">
  <HarbourHeader titleId="import-title" title={result?(result.accepted?'Ready for upload':'No files queued'):pending?`Save ${pending.count} shared ${pending.count===1?'file':'files'}`:'Save shared files'} subtitle={result?'Originals stay on your phone.':'Choose a folder or album. Originals stay on your phone.'}>{#snippet leading()}<a class="brand" href="/" aria-label="openBacky home"><img src="/icon-512.png" width="28" height="28" alt=""/>openBacky</a>{/snippet}</HarbourHeader>
  <section class="import-panel" aria-labelledby="import-title" aria-busy={loading||busy}>
    {#if result}
      <span class="import-done"><Check size={28} aria-hidden="true"/></span>
      <p role="status">{pickedUploadMessage(result)||'No files were queued. Share the files again to retry.'}</p>
      <div class="import-actions"><a class="secondary button" href="/">Back to Library</a><a class="primary button" href="/activity">View Transfers</a></div>
    {:else}
      {#if loading}<p role="status">Loading destinations…</p>{/if}
      {#if error}<p class="error" role="alert">{error}</p><button type="button" class="secondary" disabled={busy||loading} onclick={load}>Try again</button>{/if}
      {#if accountError}<p class="error" role="alert">{accountError}</p><a class="secondary button" href={user?'/device-backup':'/login'}>{user?'Connect this device':'Sign in'}</a><button type="button" class="secondary" onclick={load}>Check again</button>{/if}
      {#if !loading&&!error&&!accountError&&pending}
        <p class="import-account">Signed in as {user?.email}</p>
        <fieldset class="destination-kind"><legend>Save to</legend><div class="kind-switch">
          <label class:chosen={mode==='folder'}><input type="radio" name="destination-kind" value="folder" bind:group={mode} disabled={busy}/><Folder size={19} aria-hidden="true"/>Folder</label>
          <label class:chosen={mode==='album'}><input type="radio" name="destination-kind" value="album" bind:group={mode} disabled={busy}/><Images size={19} aria-hidden="true"/>Album</label>
        </div></fieldset>
        <fieldset class="destination-content" disabled={busy}>
          <legend class="visually-hidden">{mode==='folder'?'Destination folder':'Destination album'}</legend>
          {#if mode==='folder'}
            <DestinationTree bind:value={folder} bind:path={folderPath} {locations} {folders} onCreated={created=>folders=[...folders.filter(item=>item.id!==created.id),created]} emptyMessage="No folders yet. Upload here or create a folder."/>
          {:else}
            <label class="album-search">Find an album<input type="search" name="album-search" autocomplete="off" bind:value={search} placeholder="Search albums…"/></label>
            <div class="album-options">
              {#each filteredAlbums as item (item.value)}<label class:chosen={album===item.value}><input type="radio" name="import-album" value={item.value} bind:group={album}/><span><strong>{item.title}</strong><small>{item.shared?'Shared · you can add files':'Your album'}</small></span></label>{:else}<p>{albums.length?'No albums match your search.':'No albums available for uploading. Choose a folder instead.'}</p>{/each}
            </div>
          {/if}
        </fieldset>
        <p class="destination-summary">{mode==='album'?'Album':'Folder'}: <strong>{selectedLabel}</strong></p>
        {#if mode==='album'&&chosenAlbum?.shared}<p class="field-help">Files will be added to the shared album using its owner’s storage destination.</p>{#if personalCopyAvailable}<AlbumPersonalCopyOption bind:checked={alsoSaveToMyStorage} disabled={busy}/>{/if}{/if}
      {:else if !loading&&!error&&!accountError&&!pending}<p>There are no shared files waiting. Share photos or videos to openBacky to start.</p>{/if}
      <div class="import-actions"><button type="button" class="secondary" disabled={busy} onclick={cancel}><ArrowLeft size={17} aria-hidden="true"/>Cancel</button><button type="button" class="primary" disabled={loading||busy||!pending||!destination||!!error||!!accountError} onclick={upload}><Upload size={17} aria-hidden="true"/>{busy?'Preparing files…':'Upload'}</button></div>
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
  .destination-kind{border:0;padding:0;margin:0;min-width:0}.destination-kind legend{font-weight:650;margin-bottom:10px;padding:0}.kind-switch{display:grid;grid-template-columns:1fr 1fr;gap:4px;padding:4px;border-radius:var(--radius-pill);background:var(--tint)}.destination-kind label{position:relative;display:flex;align-items:center;justify-content:center;gap:10px;min-height:44px;padding:8px 16px;border-radius:var(--radius-pill);color:var(--muted);font-weight:600;cursor:pointer}.destination-kind label.chosen{background:var(--surface);color:var(--accent);box-shadow:0 1px 3px color-mix(in srgb,var(--shade) 12%,transparent)}.destination-kind input{position:absolute;inset:0;width:100%;height:100%;min-height:0;margin:0;opacity:0;cursor:pointer}.destination-kind label:has(input:focus-visible){outline:3px solid var(--accent);outline-offset:1px}
  input[type=radio]{width:20px;min-height:20px;height:20px;accent-color:var(--accent);flex:none;margin:0}
  .destination-content{border:0;padding:0;margin:0;min-width:0}.album-search{display:grid;gap:8px}.album-options{display:grid;gap:2px;max-height:340px;overflow:auto;overscroll-behavior:contain;margin-top:14px;padding:4px;border:1px solid var(--line);border-radius:20px}.album-options>label{display:flex;gap:12px;align-items:center;padding:10px 12px;min-height:60px;border-radius:16px;cursor:pointer}.album-options>label:hover{background:var(--bg)}.album-options>label.chosen{background:var(--tint)}.album-options span{min-width:0;overflow-wrap:anywhere}.album-options strong,.album-options small{display:block}.album-options small{color:var(--muted);margin-top:3px}.album-options>p{padding:12px}
  .destination-summary{overflow-wrap:anywhere;color:var(--ink);padding:12px 16px;border-radius:16px;background:var(--bg)}
  .import-actions{display:flex;justify-content:space-between;gap:12px}.import-actions>:is(button,a){min-height:48px;white-space:normal;border-radius:var(--radius-pill)}.import-actions>.primary{flex:1;max-width:240px;justify-content:center}
  .error{color:var(--danger)}
  @media(max-width:480px){.share-import{--harbour-gutter:16px;padding-left:16px;padding-right:16px}.import-panel{padding:18px 16px}}
</style>
