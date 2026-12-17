<script lang="ts" generics="T extends {collectionId:string;revision:number;uploadCount:number;closes:number;gallery?:{id:string;allowDownloads:boolean}}">
  import SelectMenu from './SelectMenu.svelte';
  import {api,date} from './api';
  import GuestGalleryOptions from './GuestGalleryOptions.svelte';

  let {path,event,busy=$bindable(false),durations,editing=$bindable(false),onUpdated}:{durations?:{value:string;label:string}[];editing?:boolean;path:string;event:T;busy:boolean;onUpdated:(event:T)=>void|Promise<void>}=$props();
  let draft=$state.raw<T|null>(null),sharedGallery=$state(false),allowDownloads=$state(false),error=$state('');
  let days=$state('keep');
  let visibilityChanged=$derived(!!draft&&(sharedGallery!==!!draft.gallery||sharedGallery&&allowDownloads!==!!draft.gallery?.allowDownloads));
  let changed=$derived(days!=='keep'||visibilityChanged);
  let wider=$derived(sharedGallery&&(!draft?.gallery||allowDownloads&&!draft.gallery.allowDownloads));

  let uploads=$derived(draft?.uploadCount+' '+(draft?.uploadCount===1?'upload':'uploads'));
  let action=$derived(wider&&draft?.uploadCount?(draft.gallery?'Allow downloads':'Share '+uploads):durations?'Save changes':'Save visibility');

  async function edit(){
    busy=true;error='';
    try{
      // Guests may have contributed since the owner opened the panel.
      const latest:T|null=(await api(path)).event;
      if(!latest||latest.collectionId!==event.collectionId||latest.closes<=Date.now())throw Error('This link changed. Reopen its settings.');
      sharedGallery=!!latest.gallery;allowDownloads=!!latest.gallery?.allowDownloads;
      days='keep';draft=latest;editing=true;
    }catch(reason){error=(reason as Error).message;}finally{busy=false;}
  }
  async function save(){
    if(!draft||busy||!changed)return;
    busy=true;error='';
    try{
      const result=await api(path,'POST',{action:'gallery',collectionId:draft.collectionId,revision:draft.revision,previousGalleryId:draft.gallery?.id??null,
        ...(days==='keep'?{}:{previousCloses:draft.closes,closes:Date.now()+Number(days)*86_400_000}),
        sharedGallery,allowDownloads:sharedGallery&&allowDownloads,confirmedCount:draft.uploadCount});
      draft=null;editing=false;
      await onUpdated(result.event);
    }catch(reason){
      if((reason as {status?:number}).status===409){draft=null;editing=false;}
      error=(reason as Error).message;
    }finally{busy=false;}
  }
</script>

<div class="visibility">
  {#if draft}
    <GuestGalleryOptions bind:sharedGallery bind:allowDownloads disabled={busy}/>
    {#if wider&&draft.uploadCount>0}
      <p class="impact" role="status">Anyone with this link will be able to {allowDownloads?'download originals for':'see previews of'} <strong>{uploads}</strong> already added and any future uploads.</p>
      {#if !draft.gallery}<p>Some guests may have expected their uploads to stay private.</p>{/if}
    {:else if !wider&&visibilityChanged}
      <p>{sharedGallery?'Guests will lose access to original downloads.':'Guests will lose access to the gallery.'} They can keep copies they already saved.</p>
    {/if}
    {#if durations}
      <label>Upload deadline
        <SelectMenu label="Keep uploads open for" bind:value={days} options={[{value:'keep',label:'Keep current deadline'},...durations]} disabled={busy}/>
      </label>
      <p>{days==='keep'?'Uploads close '+date(draft.closes)+'.':'The new duration starts when you save.'} The link stays the same.</p>
    {:else}<p>The link and its expiry stay the same.</p>{/if}
    <div class="actions">
      <button type="button" class="secondary" disabled={busy} onclick={()=>{draft=null;editing=false;error='';}}>Cancel</button>
      <button type="button" class="primary" disabled={busy||!changed} onclick={save}>{action}</button>
    </div>
  {:else}
    <p>{event.gallery?'Anyone with this link can see the guest gallery. Original downloads are '+(event.gallery.allowDownloads?'on.':'off.'):'Guests see only their own uploads.'}</p>
    <button type="button" class="secondary" disabled={busy} onclick={edit}>{durations?'Edit link':'Change visibility'}</button>
  {/if}
  {#if error}<p class="error" role="alert">{error}</p>{/if}
</div>

<style>
  .visibility{display:grid;gap:10px;min-width:0}
  .visibility>button{justify-self:start}
  p{margin:0;color:var(--muted);font-size:.875rem;line-height:1.45}
  .impact{color:var(--ink)}
  .actions{display:flex;flex-wrap:wrap;gap:8px}
  .error{color:var(--danger)}
</style>
