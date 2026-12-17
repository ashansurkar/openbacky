<script lang="ts">
  // "Anyone can add photos": the album's guest upload link, the same one Event collection uses. A new link starts private. An extension keeps the current audience.
  import {onMount} from 'svelte';
  import {ImagePlus,X} from '@lucide/svelte';
  import {api,date} from './api';
  import GuestGallerySettings from './GuestGallerySettings.svelte';
  import GuestGalleryOptions from './GuestGalleryOptions.svelte';
  import SelectMenu from './SelectMenu.svelte';
  import LinkActions from './LinkActions.svelte';
  import {eventLink} from './event-links';
  import {canOpenShareSheet,sendLink} from './send-link';
  let {album,hosted,onChanged=async()=>{},notify=()=>{}}:{hosted:boolean;album:{id:string;title:string};onChanged?:()=>Promise<void>|void;notify?:(message:string)=>void}=$props();
  type Event={title:string;closes:number;count:number;collectionId:string;revision:number;uploadCount:number;gallery?:{id:string;allowDownloads:boolean};origin?:string|null;collectKey:string};
  let replacing=$state(false),editing=$state(false);
  let sharedGallery=$state(false),allowDownloads=$state(false);
  let event=$state<Event|null>(null),loaded=$state(false),busy=$state(false),error=$state(''),days=$state('30'),copiedFor=$state(''),sheet=$state(false),now=$state(Date.now());
  let open=$derived(!!event&&event.closes>now),address=$derived(event&&open?eventLink(event.origin||location.origin,album.id,'collect',event.collectKey):'');
  const durations=[{value:'1',label:'1 day'},{value:'7',label:'7 days'},{value:'30',label:'30 days'}];
  const base=()=>'/albums/'+album.id+'/event';
  async function load(){error='';try{event=(await api(base())).event;now=Date.now();loaded=true;}catch(reason){error=(reason as Error).message;}}
  async function run(work:()=>Promise<void>){if(busy)return;busy=true;error='';try{await work();await onChanged();}catch(reason){error=(reason as Error).message;}finally{busy=false;}}
  function resetDraft(){replacing=false;editing=false;days='30';sharedGallery=false;allowDownloads=false;}
  const start=()=>run(async()=>{
    const title=(event?.title||album.title).slice(0,160);
    const operation=replacing?{action:'replace',collectionId:event?.collectionId}:{action:'setup',createOnly:true};
    event=(await api(base(),'POST',{title,...operation,sharedGallery,allowDownloads:sharedGallery&&allowDownloads,closes:Date.now()+Number(days)*86_400_000})).event;
    now=Date.now();resetDraft();notify('Add-photos link ready.');
    try{await navigator.clipboard.writeText(address);copiedFor=address;}catch{}
  });
  const stop=()=>run(async()=>{
    event=(await api(base(),'POST',{action:'close',collectionId:event?.collectionId})).event;
    now=Date.now();resetDraft();copiedFor='';notify('Uploads closed. The link no longer accepts photos.');
  });
  async function copy(){error='';try{await navigator.clipboard.writeText(address);copiedFor=address;}catch{error='Select and copy the link shown here.';}}
  async function send(){error='';const outcome=await sendLink(address,'Add your photos to '+album.title);if(outcome==='copied')copiedFor=address;else if(outcome==='failed')error='Select and copy the link shown here.';}
  $effect(()=>{
    if(!event||event.closes<=now)return;
    const timer=setTimeout(()=>{now=Date.now();if(event&&event.closes<=now)resetDraft();},Math.min(2_147_483_647,Math.max(0,event.closes-Date.now())));
    return()=>clearTimeout(timer);
  });
  onMount(()=>{void canOpenShareSheet().then(value=>sheet=value);void load();});
</script>

<div class="access-panel-body">
  <p>Guests can add photos and videos without an account. Uploads use your storage.</p>
  {#if !loaded}
    {#if error}<button type="button" class="secondary" onclick={load}>Try again</button>{:else}<p role="status">Loading…</p>{/if}
  {:else if open&&event&&!replacing}
    <div class="new-link">
      <label>Add-photos link<input value={address} readonly onclick={item=>item.currentTarget.select()}/></label>
      <LinkActions copied={copiedFor===address} {sheet} disabled={busy} onCopy={copy} onSend={send}/>
    </div>
    {#if !editing}<p class="field-help">Uploads close {date(event.closes)}. {event.count} {event.count===1?'item':'items'} in the album so far.</p>{/if}
    <GuestGallerySettings path={base()} {event} {durations} bind:busy bind:editing onUpdated={async latest=>{
      event=latest;now=Date.now();notify('Changes saved. Your link is unchanged.');await onChanged();
    }}/>
    {#if !editing}
      <div class="link-actions">
        <button type="button" class="secondary" disabled={busy} onclick={()=>{resetDraft();replacing=true;error='';}}>Create new link</button>
        <button type="button" class="secondary" disabled={busy} onclick={stop}><X size={16}/>Close uploads</button>
      </div>
    {/if}
  {:else}
    {#if replacing}<p role="status">Replacing this link stops current uploads and disables the old address. Photos already saved stay in your album. The new link starts with an empty guest gallery.</p>{/if}
    <GuestGalleryOptions bind:sharedGallery bind:allowDownloads disabled={busy}/>
    <div class="access-compose">
      <label>Keep uploads open for<SelectMenu label="Keep uploads open for" bind:value={days} options={durations} disabled={busy}/></label>
      {#if replacing}<button type="button" class="secondary" disabled={busy} onclick={()=>{resetDraft();error='';}}>Cancel</button>{/if}
      <button type="button" class="primary" disabled={busy} onclick={start}><ImagePlus size={17}/>{replacing?'Replace link':'Create add-photos link'}</button>
    </div>
  {/if}
  {#if error}<p class="error" role="alert">{error}</p>{/if}
  {#if hosted}<p class="field-help">For a QR sign or a delivery link, use Event collection in the album’s menu.</p>{/if}
</div>

<style>
  .new-link{display:grid;gap:10px;padding:14px;border-radius:20px;background:var(--bg)}.new-link label{margin:0}.new-link input{font-family:ui-monospace,SFMono-Regular,Menlo,monospace}
  .link-actions{display:flex;flex-wrap:wrap;gap:8px}
  .field-help{margin:0;font-size:.8125rem;color:var(--muted)}
  .error{margin:0;color:var(--danger)}
</style>
