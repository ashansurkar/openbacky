<script lang="ts">
  // "People with access": one album link for a group chat. It opens the album for everyone already shared
  // with, at their own level, and lets others ask. Approving gives access through the sheet's own household
  // or account sharing first; the request is then marked approved (server/album-links.ts checks).
  import {onMount} from 'svelte';
  import {Check,Link2,MoreHorizontal,RefreshCw,UserPlus,X} from '@lucide/svelte';
  import {api} from './api';
  import AccessRoleSelect from './AccessRoleSelect.svelte';
  import LinkActions from './LinkActions.svelte';
  import {canOpenShareSheet,sendLink} from './send-link';
  import {giveAlbumAccess} from './album-send';
  type Request={id:string;created:number;household:boolean;person:{id:string;display_name:string|null;username:string|null}};
  let {album,noun,onChanged=async()=>{},notify=()=>{}}:{album:{id:string;title:string};noun:string;onChanged?:()=>Promise<void>|void;notify?:(message:string)=>void}=$props();
  let link=$state<{path:string;preview:boolean;requests:boolean;updated:number}|null>(null),requests=$state<Request[]>([]),loaded=$state(false),busy=$state(false),error=$state('');
  let preview=$state(false),allowRequests=$state(true),roles=$state<Record<string,string>>({}),copiedFor=$state(''),sheet=$state(false),moreOpen=$state(false);
  let replacing=$state(false);
  let changed=$derived(!!link&&(preview!==link.preview||allowRequests!==link.requests));
  function reset(){preview=link?.preview??false;allowRequests=link?.requests??true;replacing=false;moreOpen=false;}
  let address=$derived(link?location.origin+link.path:'');
  const base=()=>'/albums/'+album.id+'/member-link';
  const personName=(request:Request)=>request.person.display_name||request.person.username||'An openBacky account';

  async function load(){error='';try{const value=await api(base());link=value.link;requests=value.requests;reset();loaded=true;}catch(reason){error=(reason as Error).message;}}
  async function run(work:()=>Promise<void>){if(busy)return;busy=true;error='';try{await work();}catch(reason){error=(reason as Error).message;}finally{busy=false;}}
  const create=()=>run(async()=>{link=(await api(base(),'PUT',{createOnly:true,preview,requests:allowRequests})).link;notify('Album link created.');try{await navigator.clipboard.writeText(location.origin+link!.path);copiedFor=address;}catch{}});
  const save=()=>run(async()=>{
    link=(await api(base(),'PUT',{preview,requests:allowRequests,previousUpdated:link?.updated})).link;
    reset();notify('Changes saved. Your link is unchanged.');
  });
  const replace=()=>run(async()=>{link=(await api(base(),'PUT',{replace:true,previousUpdated:link?.updated})).link;reset();copiedFor='';notify('Album link replaced. The previous address no longer works.');});
  const turnOff=()=>run(async()=>{link=(await api(base(),'DELETE')).link;reset();copiedFor='';notify('Album link turned off.');});
  async function copy(){error='';try{await navigator.clipboard.writeText(address);copiedFor=address;}catch{error='Select and copy the link shown here.';}}
  async function send(){error='';const outcome=await sendLink(address,album.title);if(outcome==='copied')copiedFor=address;else if(outcome==='failed')error='Select and copy the link shown here.';}
  // Give access the way the sheet does (household grant, or an account share outside the household), then answer.
  const approve=(request:Request)=>run(async()=>{
    await giveAlbumAccess(album.id,{id:request.person.id,household:request.household},roles[request.id]||'VIEW');
    await api('/albums/'+album.id+'/access-requests/'+request.id,'POST',{status:'approved'});
    requests=requests.filter(item=>item.id!==request.id);notify(personName(request)+' can now open the '+noun+'.');await onChanged();
  });
  const decline=(request:Request)=>run(async()=>{await api('/albums/'+album.id+'/access-requests/'+request.id,'POST',{status:'declined'});requests=requests.filter(item=>item.id!==request.id);await onChanged();});
  onMount(()=>{void canOpenShareSheet().then(value=>sheet=value);void load();});
</script>

<div class="access-panel-body album-link-panel">
  {#if requests.length}<section class="access-requests" aria-label="Access requests">
    <h3>Asking for access</h3>
    {#each requests as request (request.id)}<div class="access-request">
      <span class="who"><strong>{personName(request)}</strong>{#if request.person.username}<small>@{request.person.username} · {request.household?'Household':'openBacky account'}</small>{/if}</span>
      <AccessRoleSelect label={'Access for '+personName(request)} value={roles[request.id]||'VIEW'} onChange={value=>roles={...roles,[request.id]:value}}/>
      <div class="request-actions"><button type="button" class="primary" disabled={busy} onclick={()=>approve(request)}><Check size={16}/>Approve</button><button type="button" class="secondary" disabled={busy} aria-label={'Decline '+personName(request)} onclick={()=>decline(request)}><X size={16}/>Decline</button></div>
    </div>{/each}
  </section>{/if}
  {#if !loaded&&error}<button type="button" class="secondary" onclick={load}>Try again</button>
  {:else if !loaded}<p role="status">Loading the {noun} link…</p>
  {:else if !link}
    <label class="export-choice"><input type="checkbox" bind:checked={preview}/> Show name and cover in chat</label>
    <label class="export-choice"><input type="checkbox" bind:checked={allowRequests}/> Let people ask for access</label>
    <button type="button" class="primary" disabled={busy} onclick={create}><Link2 size={17}/>Create {noun} link</button>
  {:else if replacing}
    <p role="status">The old link will stop working. People keep their access and pending requests stay in place.</p>
    <div class="link-actions">
      <button type="button" class="secondary" disabled={busy} onclick={reset}>Cancel</button>
      <button type="button" class="primary" disabled={busy} onclick={replace}><RefreshCw size={16}/>Replace link</button>
    </div>
  {:else}
    <div class="new-link">
      <label>Your {noun} link<input value={address} readonly onclick={event=>event.currentTarget.select()}/></label>
      <LinkActions copied={copiedFor===address} {sheet} disabled={busy} onCopy={copy} onSend={send}>{#snippet more()}<button type="button" class="secondary icon-only" aria-label="More link options" title="More link options" aria-expanded={moreOpen} aria-controls="album-link-more" onclick={()=>moreOpen=!moreOpen}><MoreHorizontal size={18} aria-hidden="true"/></button>{/snippet}</LinkActions>
      {#if moreOpen}<div class="link-actions" id="album-link-more"><button type="button" class="secondary" disabled={busy} onclick={turnOff}><X size={16}/>Turn off link</button></div>{/if}
    </div>
    <label class="export-choice"><input type="checkbox" bind:checked={preview} disabled={busy}/> Show name and cover in chat</label>
    <p class="field-help">{preview?'Anyone who sees the message, or a forwarded copy, sees the name and cover photo, not the photos inside.':'Chat previews say only “An openBacky album”.'}</p>
    <label class="export-choice"><input type="checkbox" bind:checked={allowRequests} disabled={busy}/> Let people ask for access</label>
    {#if changed}
      <div class="link-actions">
        <button type="button" class="secondary" disabled={busy} onclick={reset}>Cancel</button>
        <button type="button" class="primary" disabled={busy} onclick={save}>Save changes</button>
      </div>
    {:else}
      <button type="button" class="secondary" disabled={busy} onclick={()=>replacing=true}>Create new link</button>
    {/if}
  {/if}
  {#if error}<p class="error" role="alert">{error}</p>{/if}
  <p class="field-help"><UserPlus size={14} aria-hidden="true"/> To let someone in straight away, add them in Household or People.</p>
</div>

<style>
  .export-choice{display:flex!important;align-items:center;gap:10px;min-height:44px;margin:0!important;font-size:.875rem}.export-choice input{width:20px;height:20px;min-height:20px;margin:0;accent-color:var(--accent)}
  .new-link{display:grid;gap:10px;padding:14px;border-radius:20px;background:var(--bg)}.new-link label{margin:0}.new-link input{font-family:ui-monospace,SFMono-Regular,Menlo,monospace}
  .link-actions,.request-actions{display:flex;flex-wrap:wrap;gap:8px}
  .access-requests{display:grid;gap:10px;padding:14px;border-radius:20px;border:1px solid var(--line)}.access-requests h3{margin:0;font-size:.9375rem}
  .access-request{display:grid;gap:8px;padding-top:10px;border-top:1px solid var(--line)}.access-request:first-of-type{border-top:0;padding-top:0}
  .who{display:grid;gap:2px;overflow-wrap:anywhere}.who small{color:var(--muted)}
  .field-help{margin:0;font-size:.8125rem;color:var(--muted);display:flex;gap:6px;align-items:flex-start}
  .error{margin:0;color:var(--danger)}
</style>
