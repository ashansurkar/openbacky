<script lang="ts">
  // An email guest's album (/guest/<invite>): the email code first, then the album as the app draws
  // it. View guests browse (and download where allowed); contributors also add, and remove only what
  // they added. Every gate is the API's; this page only hides what the invitation does not allow.
  import {onMount,tick} from 'svelte';
  import {KeyRound,Mail,Plus,ShieldCheck} from '@lucide/svelte';
  import AppDialog from './AppDialog.svelte';
  import {api,date,type Entry} from './api';
  import MediaViewer from './MediaViewer.svelte';
  import ContentSkeleton from './ContentSkeleton.svelte';
  import CollectionUpload from './CollectionUpload.svelte';
  import PublicPage from './PublicPage.svelte';
  import SharedCollection,{type SharedItem} from './SharedCollection.svelte';
  import {downloadFiles,remainingItems} from './collection-downloads';
  import {albumCountLine,albumHeroCover} from './album-hero';
  let {inviteId}:{inviteId:string}=$props();
  let base=$derived('/api/guest/'+inviteId);
  let data=$state<any>(null),invitation=$state<any>(null),error=$state(''),busy=$state(true),downloading=$state(false),sending=$state(false),preview=$state<any>(null),code=$state(''),codeSent=$state(false),confirmRemove=$state<SharedItem[]>([]),ordered=$state<(Entry&SharedItem)[]>([]),uploader=$state<HTMLElement|null>(null);
  const codePattern='[0-9]{6}',codeCells=Array(6);
  let items=$derived((data?.entries||[]) as SharedItem[]);
  let contribute=$derived(data?.permission==='CONTRIBUTE');
  let cover=$derived(data?albumHeroCover(data,id=>'/guest/'+inviteId+'/items/'+id+'/thumbnail'):null);
  let title=$derived(data?.name||(invitation&&!busy?invitation.title:busy?'Shared with you':'Invitation unavailable'));
  let detail=$derived(data?albumCountLine({count:items.length,more:!!data.nextCursor})+(contribute?' · You can add':'')+' · Until '+date(data.expires):invitation&&!busy?(invitation.permission==='CONTRIBUTE'?'Contribute':'View')+' access · Email-verified invitation':'');
  let position=$derived(preview?ordered.findIndex(item=>item.id===preview.id):-1);

  async function load(more=false){busy=true;error='';try{const response=await fetch(base+(more&&data?.nextCursor?'?cursor='+encodeURIComponent(data.nextCursor):'')),value=await response.json();if(!response.ok)return false;data=more?{...value,entries:[...data.entries,...value.entries]}:value;return true;}catch(reason){error=(reason as Error).message;return false;}finally{busy=false;}}
  async function completeCollection(){if(busy||!data?.nextCursor)return;const previous=data;busy=true;try{const all=await remainingItems(base,data.entries,data.nextCursor);if(data===previous)data={...data,entries:all,nextCursor:null};}catch(reason){error=(reason as Error).message;}finally{busy=false;}}
  async function download(list:SharedItem[]|null,quality:'fhd'|'original'){if(downloading||!data?.allowDownload)return;downloading=true;error='';try{const files=list||await remainingItems(base,data.entries,data.nextCursor);await downloadFiles(files,quality,item=>base+'/items/'+item.id+'/download');}catch(reason){error=(reason as Error).message;}finally{downloading=false;}}
  async function requestCode(){sending=true;error='';try{const response=await fetch(base+'/code',{method:'POST',headers:{'X-Openbacky':'1','Content-Type':'application/json'},body:'{}'}),value=await response.json();if(!response.ok)throw Error(value.error);codeSent=true;}catch(reason){error=(reason as Error).message;}finally{sending=false;}}
  function updateCode(event:Event){code=(event.currentTarget as HTMLInputElement).value.replace(/\D/g,'').slice(0,6);}
  async function verifyCode(event:SubmitEvent){event.preventDefault();sending=true;error='';try{const response=await fetch('/api/guest/verify',{method:'POST',headers:{'X-Openbacky':'1','Content-Type':'application/json'},body:JSON.stringify({inviteId,code})}),value=await response.json();if(!response.ok)throw Error(value.error);code='';await load();}catch(reason){error=(reason as Error).message;}finally{sending=false;}}
  // The page asks first in an AppDialog; the viewer asks in its own Delete confirmation and needs the error back.
  async function removeContributions(list:SharedItem[],confirmed=false){sending=true;error='';try{for(const item of list)await api('/guest/'+inviteId+'/items/'+item.id,'DELETE');await load();}catch(reason){error=(reason as Error).message;if(confirmed)throw reason;}finally{sending=false;}}
  async function adjacentPreview(direction:-1|1){const current=preview?.id;let index=ordered.findIndex(item=>item.id===current),next=ordered[index+direction];while(!next&&direction===1&&data?.nextCursor){const cursor=data.nextCursor;await load(true);await tick();index=ordered.findIndex(item=>item.id===current);next=ordered[index+1];if(cursor===data?.nextCursor)break;}if(next&&preview?.id===current)preview=next;}
  onMount(async()=>{try{const info=await fetch(base+'/invitation'),value=await info.json();if(!info.ok)throw Error(value.error);invitation=value;const token=/^#invite=([A-Za-z0-9_-]{43})$/.exec(location.hash)?.[1];if(token){history.replaceState(null,'',location.pathname);const response=await fetch('/api/guest/verify',{method:'POST',headers:{'X-Openbacky':'1','Content-Type':'application/json'},body:JSON.stringify({inviteId,token})});if(!response.ok)throw Error((await response.json()).error);}await load();}catch(reason){error=(reason as Error).message;busy=false;}});
</script>

<PublicPage {title} {detail} {cover} invitation={!!data}>
  {#if data}
    {#snippet add()}<button type="button" class="album-tool solid guest-add" aria-label="Add photos or videos" title="Add" onclick={()=>uploader?.querySelector<HTMLInputElement>('input[type=file]')?.click()}><Plus size={22} aria-hidden="true"/><span class="album-tool-label">Add</span></button>{/snippet}
    {#if error}<div class="error" role="alert">{error}</div>{/if}
    <SharedCollection {items} thumbnail={item=>'/guest/'+inviteId+'/items/'+item.id+'/thumbnail'} allowDownload={!!data.allowDownload} more={!!data.nextCursor} {busy} {downloading} suspended={!!preview} context={inviteId} label="Shared album actions" empty="This album has no available items yet." onOpen={item=>preview=item} onLoadMore={()=>load(true)} onComplete={completeCollection} onDownload={download} onRemove={contribute?list=>confirmRemove=list:undefined} add={contribute?add:undefined} bind:ordered/>
    {#if contribute}<div class="guest-upload" bind:this={uploader}><CollectionUpload destination={{}} apiBase={'/guest/'+inviteId+'/uploads'} label="Add photos or videos" accept="image/*,video/*" onComplete={()=>void load()}/><p>Uploads use the album owner’s storage allowance. You can remove files added through this invitation.</p></div>{/if}
    <p class="public-trust"><ShieldCheck size={16} aria-hidden="true"/>This invitation only opens this album. It does not create an account or expose the household library.</p>
  {:else if invitation&&!busy}<section class="public-state">
    <span class="public-state-icon"><Mail size={26} aria-hidden="true"/></span>
    <p>{invitation.status==='expired'?'This access period has ended.':'A one-time code will be sent to '+invitation.email}</p>
    {#if invitation.status==='expired'}<p>Ask the album owner to renew this invitation.</p>
    {:else if codeSent}<form class="guest-code" onsubmit={verifyCode}><label class="code-label">Six-digit code<span class="otp"><input value={code} oninput={updateCode} inputmode="numeric" autocomplete="one-time-code" minlength="6" maxlength="6" pattern={codePattern} aria-label="Six-digit code" required/>{#each codeCells as _,index}<span class:filled={!!code[index]} class:active={code.length===index}>{code[index]||''}</span>{/each}</span></label><button class="primary" disabled={sending||code.length!==6}><KeyRound size={17} aria-hidden="true"/>{sending?'Checking…':'Open album'}</button><button type="button" class="secondary" disabled={sending} onclick={requestCode}>Send another code</button></form>
    {:else}<button class="primary guest-code-request" disabled={sending} onclick={requestCode}><Mail size={17} aria-hidden="true"/>{sending?'Sending…':'Email me a code'}</button>{/if}
    {#if error}<div class="error" role="alert">{error}</div>{/if}
    <p class="public-trust"><ShieldCheck size={16} aria-hidden="true"/>The invitation page remains available until its owner revokes it. Each email code expires in 10 minutes and works once.</p>
  </section>
  {:else if busy}<ContentSkeleton mode="media" label="Opening your invitation…"/>
  {:else}<section class="public-state"><span class="public-state-icon"><Mail size={26} aria-hidden="true"/></span><p class="public-state-lead">The owner revoked this invitation or it is no longer available.</p>{#if error}<div class="error" role="alert">{error}</div>{/if}</section>{/if}
</PublicPage>

{#if confirmRemove.length}<AppDialog open role="alertdialog" label={confirmRemove.length===1?'Remove this contribution?':'Remove these contributions?'} className="guest-remove-dialog" dismissable={!sending} onOpenChange={open=>{if(!open&&!sending)confirmRemove=[];}}><div class="modal-title"><h2>{confirmRemove.length===1?'Remove this contribution?':`Remove ${confirmRemove.length} contributions?`}</h2></div><p>{confirmRemove.length===1?'The file will move':'The files will move'} to the album owner’s trash.</p><div class="modal-actions"><button type="button" class="secondary" disabled={sending} onclick={()=>confirmRemove=[]}>Cancel</button><button type="button" class="primary danger" disabled={sending} onclick={async()=>{await removeContributions(confirmRemove);confirmRemove=[];}}>{sending?'Removing…':'Remove'}</button></div></AppDialog>{/if}
{#if preview&&preview.kind}<MediaViewer entry={preview} basePath={'/guest/'+inviteId+'/items/'+preview.id} allowDownload={!!data?.allowDownload} onPrevious={position>0?()=>void adjacentPreview(-1):undefined} onNext={position>=0&&(position<ordered.length-1||!!data?.nextCursor)?()=>adjacentPreview(1):undefined} onClose={()=>preview=null} onDelete={preview.canRemove?async()=>{await removeContributions([preview],true);preview=null;}:undefined}/>{/if}

<style>
  /* The uploader runs from the Add circle; its own row shows only progress, Pause and errors. */
  .guest-upload{margin:-4px 0 16px}
  .guest-upload :global(.collection-upload>button:first-of-type){display:none}
  .guest-upload :global(.collection-upload:not(:has(button+button,p))){display:none}
  .guest-upload>p{margin:6px 0 0;color:var(--muted);font-size:.8125rem;line-height:1.5}
  .guest-code{display:grid;grid-template-columns:minmax(0,1fr) auto;align-items:end;gap:10px}
  .code-label{display:grid;gap:8px}
  .otp{position:relative;display:grid;grid-template-columns:repeat(6,minmax(34px,52px));gap:8px}
  .otp input{position:absolute;z-index:1;inset:0;width:100%;height:100%;padding:0;border:0;opacity:0;cursor:text}
  .otp>span{display:grid;place-items:center;aspect-ratio:1;border:1px solid var(--line);border-radius:var(--radius-field);background:var(--surface);font-size:1.35rem;font-weight:700;transition:border-color var(--spring-fade-fast-duration) linear,box-shadow var(--spring-fade-fast-duration) linear}
  .otp>span.filled{border-color:var(--muted)}
  .otp:focus-within>span.active{border-color:var(--accent);box-shadow:0 0 0 3px color-mix(in srgb,var(--accent) 22%,transparent)}
  .guest-code .secondary{grid-column:1/-1;justify-self:start}
  .guest-code-request{justify-self:start}
  @media(max-width:600px){.guest-code{grid-template-columns:1fr}.guest-code .secondary{grid-column:auto}.otp{grid-template-columns:repeat(6,minmax(0,1fr));gap:6px}}
  @media(prefers-reduced-motion:reduce){.otp>span{transition:none}}
</style>
