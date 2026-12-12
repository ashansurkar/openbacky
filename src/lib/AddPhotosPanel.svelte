<script lang="ts">
  // "Anyone can add photos": the album's guest upload link, the same one Event collection uses (hosted
  // only). Guests upload without an account, see only what they added, and stop when uploads close.
  import {onMount} from 'svelte';
  import {ImagePlus,X} from '@lucide/svelte';
  import {api,date} from './api';
  import SelectMenu from './SelectMenu.svelte';
  import LinkActions from './LinkActions.svelte';
  import {eventLink} from './event-links';
  import {canOpenShareSheet,sendLink} from './send-link';
  let {album,onChanged=async()=>{},notify=()=>{}}:{album:{id:string;title:string};onChanged?:()=>Promise<void>|void;notify?:(message:string)=>void}=$props();
  type Event={title:string;closes:number;count:number;collectKey:string};
  let event=$state<Event|null>(null),loaded=$state(false),busy=$state(false),error=$state(''),days=$state('30'),copiedFor=$state(''),sheet=$state(false),now=$state(Date.now());
  let open=$derived(!!event&&event.closes>now),address=$derived(event&&open?eventLink(location.origin,album.id,'collect',event.collectKey):'');
  const durations=[{value:'1',label:'1 day'},{value:'7',label:'7 days'},{value:'30',label:'30 days'}];
  const base=()=>'/albums/'+album.id+'/event';
  async function load(){try{event=(await api(base())).event;now=Date.now();}catch(reason){error=(reason as Error).message;}finally{loaded=true;}}
  async function run(work:()=>Promise<void>){if(busy)return;busy=true;error='';try{await work();await onChanged();}catch(reason){error=(reason as Error).message;}finally{busy=false;}}
  // Keep an existing event's name (a wedding, say); a new link is named after the album.
  const start=()=>run(async()=>{const title=(event?.title||album.title).slice(0,160);event=(await api(base(),'POST',{action:'setup',title,closes:Date.now()+Number(days)*86_400_000})).event;now=Date.now();notify('Add-photos link ready.');try{await navigator.clipboard.writeText(address);copiedFor=address;}catch{}});
  const stop=()=>run(async()=>{event=(await api(base(),'POST',{action:'close'})).event;now=Date.now();copiedFor='';notify('Uploads closed. The link no longer accepts photos.');});
  async function copy(){error='';try{await navigator.clipboard.writeText(address);copiedFor=address;}catch{error='Select and copy the link shown here.';}}
  async function send(){error='';const outcome=await sendLink(address,'Add your photos to '+album.title);if(outcome==='copied')copiedFor=address;else if(outcome==='failed')error='Select and copy the link shown here.';}
  onMount(()=>{void canOpenShareSheet().then(value=>sheet=value);void load();});
</script>

<div class="access-panel-body">
  <p>Anyone with this link can add photos and videos without an account. They see only what they added, and uploads use your storage.</p>
  {#if !loaded}<p role="status">Loading…</p>
  {:else if open&&event}
    <div class="new-link">
      <label>Add-photos link<input value={address} readonly onclick={item=>item.currentTarget.select()}/></label>
      <LinkActions copied={copiedFor===address} {sheet} disabled={busy} onCopy={copy} onSend={send}/>
    </div>
    <p class="field-help">Uploads close {date(event.closes)}. {event.count} {event.count===1?'item':'items'} in the album so far.</p>
    <div class="access-compose"><SelectMenu label="Keep uploads open for" bind:value={days} options={durations}/><button type="button" class="secondary" disabled={busy} onclick={start}>Extend</button></div>
    <div class="link-actions"><button type="button" class="secondary" disabled={busy} onclick={stop}><X size={16}/>Close uploads</button></div>
  {:else}
    <div class="access-compose"><SelectMenu label="Keep uploads open for" bind:value={days} options={durations}/><button type="button" class="primary" disabled={busy} onclick={start}><ImagePlus size={17}/>Create add-photos link</button></div>
  {/if}
  {#if error}<p class="error" role="alert">{error}</p>{/if}
  <p class="field-help">For a QR sign or a delivery link, use Event collection in the album’s menu.</p>
</div>

<style>
  .new-link{display:grid;gap:10px;padding:14px;border-radius:20px;background:var(--bg)}.new-link label{margin:0}.new-link input{font-family:ui-monospace,SFMono-Regular,Menlo,monospace}
  .link-actions{display:flex;flex-wrap:wrap;gap:8px}
  .field-help{margin:0;font-size:.8125rem;color:var(--muted)}
  .error{margin:0;color:var(--danger)}
</style>
