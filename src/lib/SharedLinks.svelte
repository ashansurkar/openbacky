<script lang="ts">
  import PullToRefresh from './PullToRefresh.svelte';
  import {onMount,onDestroy,tick} from 'svelte';
  import {Link2,Users,Trash2,LockKeyhole,ChevronRight} from '@lucide/svelte';
  import {api,bytes,type Share,type User} from './api';
  import CollectionControls from './CollectionControls.svelte';
  import ContentSkeleton from './ContentSkeleton.svelte';
  import BulkActionBar from './BulkActionBar.svelte';
  import GroupSelectionCheckbox from './GroupSelectionCheckbox.svelte';
  import SelectMenu from './SelectMenu.svelte';
  import {groupEntries} from './media-presentation';
  import {toggleSectionSelection} from './section-selection';
  import {readSharedLinksViewState,sharedLinksQuery,type SharedLinksViewState} from './shared-links-view-state';

  export let user:User;
  export let state:SharedLinksViewState=readSharedLinksViewState(new URLSearchParams());
  export let onViewChange:()=>void=()=>{};
  export let notify:(message:string)=>void=()=>{};
  export let onBrowse:()=>void=()=>{};
  type RecipientShare={id:string;name:string;type:'file'|'folder'|'album';permission:'VIEW'|'CONTRIBUTE'|'MANAGE';allow_download:number|boolean;expires_at:number|null;person:{display_name:string|null;username:string|null;household?:boolean}};
  let shares:Share[]=[],people:RecipientShare[]=[],selected=new Set<string>();
  let linksCursor:string|null=null,peopleCursor:string|null=null,linksLoading=false,peopleLoading=false,linksLoaded=false,peopleLoaded=false;
  let linksError='',peopleError='',actionError='',linksAction:'refresh'|'more'='refresh',peopleAction:'refresh'|'more'='refresh',busy=false,linksRefreshPending=false,peopleRefreshPending=false;
  let mounted=false,requestedQuery='',linksVersion=0,peopleVersion=0,now=Date.now(),expiryTimer:ReturnType<typeof setTimeout>|undefined;
  $: query=sharedLinksQuery(state,user.role==='ADMIN');
  $: groups=groupEntries(shares,state.grouping,state.direction,state.sort);
  $: filtered=!!(state.name.trim()||state.favourite||state.tag||state.from||state.to);
  $: if(mounted&&query!==requestedQuery){requestedQuery=query;void loadLinks();}
  $: if(mounted)scheduleExpiry(shares,people,now);
  function merge<T extends {id:string}>(old:T[],next:T[]){return [...new Map([...old,...next].map(item=>[item.id,item])).values()];}
  async function changeControls(){await tick();onViewChange();}
  function clearFilters(){state={...state,name:'',favourite:false,tag:'',from:'',to:''};void changeControls();}
  async function refreshShares(){await Promise.all([loadLinks(),loadPeople()]);}
  async function loadLinks(more=false){
    if(busy){linksRefreshPending=true;return;}
    if(more&&(linksLoading||!linksCursor))return;
    const version=more?linksVersion:++linksVersion,scope=query,cursor=more?linksCursor:null;
    linksLoading=true;linksAction=more?'more':'refresh';linksError='';
    if(!more){selected=new Set();linksCursor=null;}
    try{const result=await api(scope+(cursor?'&cursor='+encodeURIComponent(cursor):''));
      if(version!==linksVersion||scope!==query||!mounted)return;
      shares=more?merge(shares,result.shares):result.shares;linksCursor=result.nextCursor;linksLoaded=true;now=Date.now();
    }catch(reason){if(version===linksVersion&&scope===query&&mounted)linksError=(reason as Error).message;}
    finally{if(version===linksVersion&&scope===query&&mounted)linksLoading=false;}
  }
  async function loadPeople(more=false){
    if(busy){peopleRefreshPending=true;return;}
    if(more&&(peopleLoading||!peopleCursor))return;
    const version=more?peopleVersion:++peopleVersion,cursor=more?peopleCursor:null;
    peopleLoading=true;peopleAction=more?'more':'refresh';peopleError='';
    if(!more)peopleCursor=null;
    try{const result=await api('/recipient-shares?direction=sent'+(cursor?'&cursor='+encodeURIComponent(cursor):''));if(version!==peopleVersion||!mounted)return;
      people=more?merge(people,result.shares):result.shares;peopleCursor=result.nextCursor;peopleLoaded=true;now=Date.now();
    }catch(reason){if(version===peopleVersion&&mounted)peopleError=(reason as Error).message;}
    finally{if(version===peopleVersion&&mounted)peopleLoading=false;}
  }
  function timestamp(value:number){return new Date(value).toLocaleString(undefined,{month:'short',day:'numeric',year:'numeric',hour:'numeric',minute:'2-digit',timeZoneName:'short'});}
  function expiry(value:number|null,stamp:number){return !value?'Until revoked':(value<=stamp?'Expired ':'Expires ')+timestamp(value);}
  function scheduleExpiry(links:Share[],grants:RecipientShare[],stamp:number){
    clearTimeout(expiryTimer);const deadlines=[...links.map(link=>link.expires),...grants.map(grant=>grant.expires_at||0)].filter(value=>value>stamp);
    if(deadlines.length)expiryTimer=setTimeout(()=>now=Date.now(),Math.min(2147483647,Math.max(1,Math.min(...deadlines)-stamp)));
  }
  // Links and people are separate lists; one shows at a time.
  let section:'links'|'people'='links';
  function person(share:RecipientShare){const {display_name,username}=share.person;return display_name?display_name+(username?' · @'+username:''):username?'@'+username:'openBacky account';}
  function owner(share:Share){return share.owner===user.id?'you':(share.owner_display_name||share.owner_username||'a household member')+(share.owner_display_name&&share.owner_username?' · @'+share.owner_username:'');}
  function role(permission:string){return permission==='MANAGE'?'Manage':permission==='CONTRIBUTE'?'Contribute':'View';}
  function finishMutation(){
    busy=false;if(!mounted)return;
    if(linksRefreshPending){linksRefreshPending=false;void loadLinks();}
    if(peopleRefreshPending){peopleRefreshPending=false;void loadPeople();}
  }
  async function revokeLinks(items:Share[]){
    if(busy||linksLoading||linksError||!items.length)return;
    const question=items.length===1?`Revoke the link for “${items[0].name}”? Anyone using this link will lose access.`:`Revoke ${items.length} selected links? Anyone using these links will lose access.`;
    if(!confirm(question))return;busy=true;actionError='';const revoked=new Set<string>();let failed=0,firstError='';
    try{for(const item of items){try{await api('/shares/'+item.id,'DELETE');revoked.add(item.id);}catch(reason){failed++;firstError||=(reason as Error).message;}}
      shares=shares.filter(item=>!revoked.has(item.id));selected=new Set([...selected].filter(id=>!revoked.has(id)));
      if(failed)actionError=`${failed} link${failed===1?'':'s'} could not be revoked. ${firstError}`;
      if(revoked.size)notify(`${revoked.size} share link${revoked.size===1?'':'s'} revoked.`);
    }finally{finishMutation();}
  }
  async function revokePerson(share:RecipientShare){
    if(busy||peopleLoading||!confirm(`Revoke ${person(share)}’s access to “${share.name}”? They will lose access through this share.`))return;
    busy=true;actionError='';try{await api('/recipient-shares/'+share.id,'DELETE');people=people.filter(item=>item.id!==share.id);notify('Private access revoked.');}catch(reason){actionError=(reason as Error).message;}finally{finishMutation();}
  }
  async function changePermission(share:RecipientShare,permission:string){
    if(busy||peopleLoading)return;busy=true;actionError='';try{await api('/recipient-shares/'+share.id,'PATCH',{permission});people=people.map(item=>item.id===share.id?{...item,permission:permission as RecipientShare['permission']}:item);notify('Access updated.');}catch(reason){actionError=(reason as Error).message;}finally{finishMutation();}
  }
  onMount(()=>{mounted=true;now=Date.now();void loadPeople();const update=()=>{now=Date.now();};const reconnect=()=>{void loadLinks();void loadPeople();};document.addEventListener('visibilitychange',update);window.addEventListener('online',reconnect);return()=>{document.removeEventListener('visibilitychange',update);window.removeEventListener('online',reconnect);};});
  onDestroy(()=>{mounted=false;linksVersion++;peopleVersion++;clearTimeout(expiryTimer);});
</script>

<svelte:window onkeydown={event=>{if(event.key==='Escape'&&!(event.target as HTMLElement)?.closest?.('[role="dialog"]'))selected=new Set();}}/>
<PullToRefresh refresh={refreshShares} disabled={busy||linksLoading||peopleLoading||selected.size>0}/>
<div class="shared-links-page">
  <div class="album-scope share-sections" role="group" aria-label="Show shares"><button type="button" class:active={section==='links'} aria-pressed={section==='links'} onclick={()=>section='links'}>Links<small>{linksLoaded?shares.length+(linksCursor?'+':''):'—'}</small>{#if linksError}<span class="section-alert" aria-label="could not load">!</span>{/if}</button><button type="button" class:active={section==='people'} aria-pressed={section==='people'} onclick={()=>section='people'}>People<small>{peopleLoaded?people.length+(peopleCursor?'+':''):'—'}</small>{#if peopleError}<span class="section-alert" aria-label="could not load">!</span>{/if}</button></div>
  {#if actionError}<div class="error" role="alert">{actionError}</div>{/if}
  <section class="file-panel public-links" aria-label="Public share links" aria-busy={linksLoading} hidden={section!=='links'}>
    <div class="panel-toolbar"><h2>Shared links <span>{linksLoaded?shares.length+(linksCursor?'+':''):'—'}</span></h2>{#if user.role==='ADMIN'}<label class="share-scope"><input type="checkbox" bind:checked={state.all} onchange={changeControls}/> All household links</label>{/if}</div>
    <div class="share-controls"><CollectionControls bind:sort={state.sort} bind:direction={state.direction} bind:grouping={state.grouping} bind:favourite={state.favourite} bind:tag={state.tag} bind:from={state.from} bind:to={state.to} bind:name={state.name} context="shares" onChange={changeControls}/>{#if shares.length}<label class="select-loaded"><input type="checkbox" aria-label="Select all loaded links" checked={selected.size===shares.length} disabled={busy||linksLoading||!!linksError} onchange={()=>selected=selected.size===shares.length?new Set():new Set(shares.map(share=>share.id))}/> Select loaded links</label>{/if}</div>
    {#if linksError}<div class="share-error error" role="alert"><div><strong>{linksAction==='more'?'Couldn’t load more links.':'Couldn’t load shared links.'}</strong><p>{linksError}</p>{#if shares.length}<small>Showing previously loaded links.</small>{/if}</div><button class="secondary" disabled={linksLoading} onclick={()=>loadLinks(linksAction==='more')}>Try again</button></div>{/if}
    {#if linksLoading&&!shares.length}<ContentSkeleton mode="rows" label="Loading shared links…"/>
    {:else if !linksError&&linksLoaded&&!shares.length}<div class="share-empty"><Link2 size={24}/><div><h3>{filtered?'No links match these filters.':'No shared links yet.'}</h3><p>{filtered?'Adjust or clear the filters to see more links.':'Create a link from a file, folder or album’s sharing controls.'}</p></div>{#if filtered}<button class="secondary" onclick={clearFilters}>Clear filters</button>{:else}<button class="secondary" onclick={onBrowse}>Browse files<ChevronRight size={16}/></button>{/if}</div>{/if}
    {#if shares.length}
      {#if selected.size}<BulkActionBar count={selected.size} label="Selected link actions" clearLabel="Clear" onClear={()=>selected=new Set()}><button class="bulk-danger bulk-labeled" disabled={busy||linksLoading||!!linksError} onclick={()=>revokeLinks(shares.filter(share=>selected.has(share.id)))}><Trash2 size={16}/><span>Revoke selected</span></button></BulkActionBar>{/if}
      <div class="share-groups">{#each groups as group (group.key)}<section class="share-date-group">{#if group.key!=='all'}<h3>{group.label} <span>{group.entries.length} link{group.entries.length===1?'':'s'}</span><GroupSelectionCheckbox ids={group.entries.map(share=>share.id)} selected={selected} label={group.label} disabled={busy||linksLoading||!!linksError} onToggle={()=>selected=toggleSectionSelection(selected,group.entries.map(share=>share.id)).selected}/></h3>{/if}<div class="share-list">{#each group.entries as share (share.id)}<div class="share-row">
        <label class="share-list-selector"><input type="checkbox" aria-label={'Select link '+share.name} checked={selected.has(share.id)} disabled={busy||linksLoading||!!linksError} onchange={()=>selected=toggleSectionSelection(selected,[share.id]).selected}/></label>
        <span class="file-icon blue"><Link2 size={23}/></span><div class="share-info"><strong title={share.name}>{share.name}</strong><small>{share.kind==='album'?'Album':share.kind==='folder'?'Folder':bytes(share.size)} · Created {timestamp(share.created)}</small><small class="restrictions">{share.allow_download===false||share.allow_download===0?'Downloads & copies off':'Downloads & copies allowed'}{#if share.protected}<span><LockKeyhole size={13}/> Password protected</span>{/if}</small>{#if state.all}<small>Shared by {owner(share)}</small>{/if}</div>
        <span class="badge" class:expired={!!share.expires&&share.expires<=now}>{expiry(share.expires,now)}</span><button class="secondary revoke" disabled={busy||linksLoading||!!linksError} onclick={()=>revokeLinks([share])}>Revoke</button>
      </div>{/each}</div></section>{/each}</div>
    {/if}
    {#if linksCursor}<div class="panel-footer"><button class="secondary" disabled={linksLoading||busy} onclick={()=>loadLinks(true)}>{linksLoading&&linksAction==='more'?'Loading more…':'Load more links'}</button></div>{/if}
  </section>
  <section class="file-panel private-shares" aria-label="Shared with people" aria-busy={peopleLoading} hidden={section!=='people'}>
    <div class="panel-toolbar"><h2>Shared with people <span>{peopleLoaded?people.length+(peopleCursor?'+':''):'—'}</span></h2><a class="secondary small" href="/contacts"><Users size={16} aria-hidden="true"/>Contacts</a></div>
    {#if peopleError}<div class="share-error error" role="alert"><div><strong>{peopleAction==='more'?'Couldn’t load more private shares.':'Couldn’t load private shares.'}</strong><p>{peopleError}</p>{#if people.length}<small>Showing previously loaded shares.</small>{/if}</div><button class="secondary" disabled={peopleLoading} onclick={()=>loadPeople(peopleAction==='more')}>Try again</button></div>{/if}
    {#if peopleLoading&&!people.length}<ContentSkeleton mode="rows" label="Loading private shares…"/>
    {:else if !peopleError&&peopleLoaded&&!people.length}<div class="share-empty"><Users size={24}/><div><h3>No private shares yet.</h3><p>Share a file, folder or album with an openBacky account.</p></div></div>{/if}
    <div class="share-list">{#each people as share (share.id)}<div class="share-row"><span class="file-icon blue"><Users size={23}/></span><div class="share-info"><strong title={share.name}>{share.name}</strong><small>With {person(share)}</small><small>{share.type==='album'?'Album':share.type==='folder'?'Folder':'File'} · {role(share.permission)} · {share.allow_download?'Downloads & copies allowed':'Downloads & copies off'}</small></div><span class="badge" class:expired={!!share.expires_at&&share.expires_at<=now}>{expiry(share.expires_at,now)}</span>{#if share.type==='folder'}<div class="permission-control"><SelectMenu compact label={'Access for '+(share.person.username||share.person.display_name||'account')} value={share.permission} disabled={busy||peopleLoading||!!share.expires_at&&share.expires_at<=now} options={[{value:'VIEW',label:'View'},{value:'CONTRIBUTE',label:'Contribute'},...(share.person.household||share.permission==='MANAGE'?[{value:'MANAGE',label:'Manage'}]:[])]} onChange={value=>changePermission(share,String(value))}/></div>{/if}<button class="secondary revoke" disabled={busy||peopleLoading} onclick={()=>revokePerson(share)}>Revoke</button></div>{/each}</div>
    {#if peopleCursor}<div class="panel-footer"><button class="secondary" disabled={peopleLoading||busy} onclick={()=>loadPeople(true)}>{peopleLoading&&peopleAction==='more'?'Loading more…':'Load more private shares'}</button></div>{/if}
  </section>
</div>

<style>
  .shared-links-page{display:grid;gap:16px}.share-sections{justify-self:start}.panel-toolbar h2{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap}.panel-toolbar:not(:has(label,a)){display:none}.panel-toolbar{justify-content:flex-end}.section-alert{display:grid;place-items:center;width:18px;height:18px;border-radius:50%;background:var(--danger);color:#fff;font-size:.75rem;font-weight:700}.file-panel[hidden]{display:none!important}.panel-toolbar{flex-wrap:wrap;gap:10px}.share-controls{display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:16px;padding:16px 23px;border-bottom:1px solid var(--line)}.select-loaded,.share-scope{display:flex;align-items:center;gap:8px;min-height:44px;font-size:.75rem;color:var(--muted)}.select-loaded input,.share-scope input{width:18px;height:18px;min-height:0;margin:0;accent-color:var(--accent)}.share-empty{display:flex;align-items:center;flex-wrap:wrap;gap:14px;padding:22px 23px;color:var(--muted)}.share-empty>div{flex:1;min-width:160px}.share-empty h3{margin:0;color:var(--ink);font-size:.9rem}.share-empty p{margin:6px 0 0;font-size:.78rem;line-height:1.6}.share-empty>button{min-height:44px}.share-error{margin:16px 23px}.share-error strong{display:block}.share-error p{margin:5px 0}.share-error small{display:block}.share-row{gap:12px}.share-info{min-width:160px}.share-info small{line-height:1.6;overflow-wrap:anywhere}.restrictions{display:flex;flex-wrap:wrap;gap:6px 12px}.restrictions span{display:inline-flex;align-items:center;gap:5px}.badge{max-width:235px;white-space:normal;line-height:1.6}.revoke{min-height:44px;padding:10px 14px;flex:none}.share-list-selector{flex:none}.share-list-selector input{width:18px;height:18px;min-height:0}.share-date-group h3{display:flex;align-items:center;margin:0;padding:12px 23px;font-size:.9rem;gap:10px}.share-date-group h3 span{color:var(--muted);font-size:.75rem}.share-scope:focus-within,.select-loaded:focus-within,.share-list-selector:focus-within{outline:2px solid var(--blue);outline-offset:2px;border-radius:4px}
  @media(max-width:720px){.share-controls,.share-empty{padding:14px}.share-error{margin:14px}.share-row{display:grid;grid-template-columns:44px minmax(0,1fr) auto;gap:10px;padding:14px}.share-info{min-width:0;grid-column:2/-1}.public-links .share-info{grid-column:1/-1}.share-list-selector{grid-column:1}.public-links .file-icon{grid-column:2}.share-row .badge{grid-column:1/3;margin-left:0;max-width:none;align-self:center;background:var(--surface-raised);padding:6px 9px}.share-row .revoke{grid-column:3}.permission-control{grid-column:1/-1}.share-date-group h3{padding:10px 14px}.panel-toolbar{padding:17px 14px}.shared-links-page{gap:16px}.share-controls :global(.collection-order){font-size:max(10.5px,.72rem)}}
  /* Your links on the harbour look (Phase 6): pill switch, rounded cards and quiet badges. */
  .share-sections{display:flex;gap:6px}.share-sections button{display:inline-flex;align-items:center;gap:6px;min-height:40px;padding:0 16px;border-radius:var(--radius-pill);background:var(--surface);box-shadow:0 0 0 1px var(--line);color:var(--ink);font-size:.875rem;font-weight:600}
  .share-sections button small{color:var(--muted);font-size:.75rem}.share-sections button.active{background:var(--accent);box-shadow:none;color:var(--on-accent)}.share-sections button.active small{color:var(--shell-muted)}
  .file-panel{border:0;border-radius:28px;background:transparent;box-shadow:none}
  .share-controls{padding:0 0 12px;border-bottom:0}
  .share-list{display:grid;gap:8px;border:0}
  .share-row{border:0;border-radius:24px;background:var(--surface);box-shadow:0 0 0 1px var(--line)}
  .share-row .file-icon{border-radius:16px;background:var(--tint);color:var(--accent)}
  .share-row .badge{border-radius:var(--radius-pill);background:var(--tint);color:var(--ink)}.share-row .badge.expired{background:var(--bg);color:var(--danger)}
  .share-row .revoke{border-radius:var(--radius-pill);min-height:44px}
  .share-date-group h3{padding:6px 2px;border:0;background:transparent}
  .share-empty{border-radius:28px;background:var(--surface)}
</style>
