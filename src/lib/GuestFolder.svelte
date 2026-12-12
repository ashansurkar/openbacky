<script lang="ts">
  // An email guest's folder (/folder-guest/<invite>): the email code first, then the folder as the app
  // draws it, with subfolders to open. View guests browse (and download where allowed); contributors
  // also add files and remove only what they added. Every gate is the API's.
  import {onMount,tick} from 'svelte';
  import {KeyRound,Mail,Plus,ShieldCheck} from '@lucide/svelte';
  import AppDialog from './AppDialog.svelte';
  import {api,date,type Entry} from './api';
  import CollectionUpload from './CollectionUpload.svelte';
  import ContentSkeleton from './ContentSkeleton.svelte';
  import MediaViewer from './MediaViewer.svelte';
  import PublicPage from './PublicPage.svelte';
  import SharedCollection,{type SharedItem} from './SharedCollection.svelte';
  import {downloadFiles,remainingItems} from './collection-downloads';
  import {albumCountLine} from './album-hero';
  let {inviteId}:{inviteId:string}=$props();
  let base=$derived('/api/folder-guest/'+inviteId);
  let data=$state<any>(null),invitation=$state<any>(null),error=$state(''),busy=$state(true),sending=$state(false),downloading=$state(false),code=$state(''),codeSent=$state(false),entry=$state(''),trail=$state<{id:string;name:string}[]>([]),preview=$state<any>(null),confirmRemove=$state<SharedItem[]>([]),ordered=$state<(Entry&SharedItem)[]>([]),uploader=$state<HTMLElement|null>(null);
  let items=$derived((data?.entries||[]) as SharedItem[]);
  let contribute=$derived(data?.permission==='CONTRIBUTE');
  let parent=$derived(trail.at(-1));
  let title=$derived(data?.name||(invitation&&!busy?invitation.title:busy?'Shared with you':'Invitation unavailable'));
  let detail=$derived(data?albumCountLine({count:items.length,more:!!data.nextCursor})+(contribute?' · You can add':'')+' · Until '+date(data.expires):invitation&&!busy?(invitation.permission==='CONTRIBUTE'?'Contribute':'View')+' access · Email-verified invitation':'');
  let position=$derived(preview?ordered.findIndex(item=>item.id===preview.id):-1);

  async function load(id='',more=false){busy=true;error='';try{const response=await fetch(base+'?'+new URLSearchParams({entry:id,...(more&&data?.nextCursor?{cursor:data.nextCursor}:{})})),value=await response.json();if(!response.ok)throw Error(value.error);data=more?{...value,entries:[...data.entries,...value.entries]}:value;entry=id;}catch(reason){error=(reason as Error).message;}finally{busy=false;}}
  async function completeCollection(){if(busy||!data?.nextCursor)return;const previous=data;busy=true;try{const all=await remainingItems(base+'?entry='+encodeURIComponent(entry),data.entries,data.nextCursor);if(data===previous)data={...data,entries:all,nextCursor:null};}catch(reason){error=(reason as Error).message;}finally{busy=false;}}
  async function download(list:SharedItem[]|null,quality:'fhd'|'original'){if(downloading||!data?.allowDownload)return;downloading=true;error='';try{const files=list||await remainingItems(base+'?entry='+encodeURIComponent(entry),data.entries,data.nextCursor);await downloadFiles(files,quality,item=>base+'/items/'+item.id+'/download');}catch(reason){error=(reason as Error).message;}finally{downloading=false;}}
  async function requestCode(){sending=true;error='';try{const response=await fetch(base+'/code',{method:'POST',headers:{'X-Openbacky':'1','Content-Type':'application/json'},body:'{}'}),value=await response.json();if(!response.ok)throw Error(value.error);codeSent=true;}catch(reason){error=(reason as Error).message;}finally{sending=false;}}
  async function verify(event:SubmitEvent){event.preventDefault();sending=true;error='';try{const response=await fetch('/api/folder-guest/verify',{method:'POST',headers:{'X-Openbacky':'1','Content-Type':'application/json'},body:JSON.stringify({inviteId,code})}),value=await response.json();if(!response.ok)throw Error(value.error);await load();}catch(reason){error=(reason as Error).message;}finally{sending=false;}}
  function open(item:SharedItem){if(item.type==='folder'){trail=[...trail,{id:data.id,name:data.name}];void load(item.id);}else if(item.kind==='image'||item.kind==='video')preview=item;else if(data.allowDownload)location.assign(base+'/items/'+item.id+'/download');else error='Downloads are disabled for this file.';}
  function up(){const previous=trail.at(-1);if(!previous||busy)return;trail=trail.slice(0,-1);void load(trail.length?previous.id:'');}
  // The page asks first in an AppDialog; the viewer asks in its own Delete confirmation and needs the error back.
  async function remove(list:SharedItem[],confirmed=false){sending=true;error='';try{for(const item of list)await api('/folder-guest/'+inviteId+'/items/'+item.id,'DELETE');await load(entry);}catch(reason){error=(reason as Error).message;if(confirmed)throw reason;}finally{sending=false;}}
  async function adjacentPreview(direction:-1|1){const current=preview?.id;let index=ordered.findIndex(item=>item.id===current),next=ordered[index+direction];while(!next&&direction===1&&data?.nextCursor){const cursor=data.nextCursor;await load(entry,true);await tick();index=ordered.findIndex(item=>item.id===current);next=ordered[index+1];if(cursor===data?.nextCursor)break;}if(next&&preview?.id===current)preview=next;}
  // A shared file (rather than a folder) is listed as its one item.
  let single=$derived(invitation?.kind==='file'||data?.type==='file');
  onMount(async()=>{try{const response=await fetch(base+'/invitation'),value=await response.json();if(!response.ok)throw Error(value.error);invitation=value;await load();}catch(reason){error=(reason as Error).message;busy=false;}});
</script>

<PublicPage {title} {detail} back={parent?{label:'Back to '+parent.name,onBack:up}:null} invitation={!!data}>
  {#if data}
    {#snippet add()}<button type="button" class="album-tool solid guest-add" aria-label="Add files" title="Add" onclick={()=>uploader?.querySelector<HTMLInputElement>('input[type=file]')?.click()}><Plus size={22} aria-hidden="true"/><span class="album-tool-label">Add</span></button>{/snippet}
    {#if error}<div class="error" role="alert">{error}</div>{/if}
    <SharedCollection {items} thumbnail={item=>'/folder-guest/'+inviteId+'/items/'+item.id+'/thumbnail'} allowDownload={!!data.allowDownload} more={!!data.nextCursor} {busy} {downloading} suspended={!!preview} context={entry} label={single?'Shared file actions':'Shared folder actions'} empty="This folder is empty." onOpen={open} onLoadMore={()=>load(entry,true)} onComplete={completeCollection} onDownload={download} onRemove={contribute?list=>confirmRemove=list:undefined} add={contribute?add:undefined} bind:ordered/>
    {#if contribute}<div class="guest-upload" bind:this={uploader}><CollectionUpload destination={{parent:data.id}} apiBase={'/folder-guest/'+inviteId+'/uploads'} label="Add files" onComplete={()=>void load(entry)}/><p>Uploads use the folder owner’s storage allowance. You can remove files added through this invitation.</p></div>{/if}
    <p class="public-trust"><ShieldCheck size={16} aria-hidden="true"/>{single?'This invitation only opens this file.':'This invitation only opens this folder and its current contents.'}</p>
  {:else if invitation&&!busy}<section class="public-state">
    <span class="public-state-icon"><Mail size={26} aria-hidden="true"/></span>
    <p>{invitation.status==='expired'?'This access period has ended.':'A one-time code will be sent to '+invitation.email}</p>
    {#if invitation.status==='expired'}<p>Ask the folder owner to renew this invitation.</p>
    {:else if codeSent}<form onsubmit={verify}><label>Six-digit code<input bind:value={code} inputmode="numeric" autocomplete="one-time-code" minlength="6" maxlength="6" pattern="[0-9]{6}" required/></label><button class="primary" disabled={sending||code.length!==6}><KeyRound size={17} aria-hidden="true"/>Open folder</button></form>
    {:else}<button class="primary guest-code-request" disabled={sending} onclick={requestCode}><Mail size={17} aria-hidden="true"/>Email me a code</button>{/if}
    {#if error}<div class="error" role="alert">{error}</div>{/if}
    <p class="public-trust"><ShieldCheck size={16} aria-hidden="true"/>Each verification code expires in 10 minutes and works once.</p>
  </section>
  {:else if busy}<ContentSkeleton mode="rows" label="Opening your invitation…"/>
  {:else}<section class="public-state"><span class="public-state-icon"><Mail size={26} aria-hidden="true"/></span><p class="public-state-lead">The owner revoked this invitation or it is no longer available.</p>{#if error}<div class="error" role="alert">{error}</div>{/if}</section>{/if}
</PublicPage>

{#if confirmRemove.length}<AppDialog open role="alertdialog" label={confirmRemove.length===1?'Remove this upload?':'Remove these uploads?'} className="guest-remove-dialog" dismissable={!sending} onOpenChange={open=>{if(!open&&!sending)confirmRemove=[];}}><div class="modal-title"><h2>{confirmRemove.length===1?'Remove this upload?':`Remove ${confirmRemove.length} uploads?`}</h2></div><p>{confirmRemove.length===1?'It will move':'They will move'} to the folder owner’s trash.</p><div class="modal-actions"><button type="button" class="secondary" disabled={sending} onclick={()=>confirmRemove=[]}>Cancel</button><button type="button" class="primary danger" disabled={sending} onclick={async()=>{await remove(confirmRemove);confirmRemove=[];}}>{sending?'Removing…':'Remove'}</button></div></AppDialog>{/if}
{#if preview}<MediaViewer entry={preview} basePath={'/folder-guest/'+inviteId+'/items/'+preview.id} allowDownload={!!data?.allowDownload} onPrevious={position>0?()=>void adjacentPreview(-1):undefined} onNext={position>=0&&(position<ordered.length-1||!!data?.nextCursor)?()=>adjacentPreview(1):undefined} onClose={()=>preview=null} onDelete={preview.canRemove?async()=>{await remove([preview],true);preview=null;}:undefined}/>{/if}

<style>
  .guest-upload{margin:-4px 0 16px}
  .guest-upload :global(.collection-upload>button:first-of-type){display:none}
  .guest-upload :global(.collection-upload:not(:has(button+button,p))){display:none}
  .guest-upload>p{margin:6px 0 0;color:var(--muted);font-size:.8125rem;line-height:1.5}
  .guest-code-request{justify-self:start}
</style>
