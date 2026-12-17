<script lang="ts">
  import PullToRefresh from './PullToRefresh.svelte';
  import {onMount,onDestroy,tick} from 'svelte';
  import {Link2,Users,Trash2,LockKeyhole,ChevronRight,SquareCheck,Clock3,Folder,Images,FileText} from '@lucide/svelte';
  import {api,bytes,type Share,type User} from './api';
  import {eventLink} from './event-links';
  import ShareFiles from './ShareFiles.svelte';
  import CopyShareLink from './CopyShareLink.svelte';
  import CollectionControls from './CollectionControls.svelte';
  import ContentSkeleton from './ContentSkeleton.svelte';
  import BulkActionBar from './BulkActionBar.svelte';
  import GroupSelectionCheckbox from './GroupSelectionCheckbox.svelte';
  import SelectMenu from './SelectMenu.svelte';
  import {toggleSectionSelection} from './section-selection';
  import {groupLinks,linkDate,readSharedLinksViewState,sharedLinksQuery,type SharedLinksViewState} from './shared-links-view-state';

  export let user:User;
  export let state:SharedLinksViewState=readSharedLinksViewState(new URLSearchParams());
  export let onViewChange:()=>void=()=>{};
  export let notify:(message:string)=>void=()=>{};
  export let onBrowse:()=>void=()=>{};
  type RecipientShare={id:string;name:string;type:'file'|'folder'|'album';permission:'VIEW'|'CONTRIBUTE'|'MANAGE';allow_download:number|boolean;expires_at:number|null;person:{display_name:string|null;username:string|null;household?:boolean}};
  type ListedShare=Share&{shared_gallery?:number;collection_id?:string;link_type?:'share'|'guest-upload'};
  let shares:ListedShare[]=[],people:RecipientShare[]=[],selected=new Set<string>();
  let linksCursor:string|null=null,peopleCursor:string|null=null,linksLoading=false,peopleLoading=false,linksLoaded=false,peopleLoaded=false;
  let linksError='',peopleError='',actionError='',linksAction:'refresh'|'more'='refresh',peopleAction:'refresh'|'more'='refresh',busy=false,linksRefreshPending=false,peopleRefreshPending=false;
  let mounted=false,requestedQuery='',linksVersion=0,peopleVersion=0,now=Date.now(),expiryTimer:ReturnType<typeof setTimeout>|undefined;
  $: query=sharedLinksQuery(state,user.role==='ADMIN');
  $: groups=groupLinks(shares,state);
  $: filtered=!!(state.name.trim()||state.favourite||state.tag||state.from||state.to);
  $: if(mounted&&query!==requestedQuery){requestedQuery=query;void loadLinks();}
  $: if(mounted)scheduleExpiry(shares,people,now);
  function merge<T extends {id:string}>(old:T[],next:T[]){return [...new Map([...old,...next].map(item=>[item.id,item])).values()];}
  async function changeControls(){await tick();onViewChange();}
  function clearFilters(){state={...state,name:'',favourite:false,tag:'',from:'',to:''};void changeControls();}
  async function refreshShares(){await Promise.all([loadLinks(),loadPeople(),loadOverview()]);}
  async function loadLinks(more=false){
    if(busy){linksRefreshPending=true;return;}
    if(more&&(linksLoading||!linksCursor))return;
    const version=more?linksVersion:++linksVersion,scope=query,cursor=more?linksCursor:null;
    linksLoading=true;linksAction=more?'more':'refresh';linksError='';
    if(!more){selected=new Set();linksCursor=null;}
    try{const result=await api(scope+(cursor?'&cursor='+encodeURIComponent(cursor):''));
      if(version!==linksVersion||scope!==query||!mounted)return;
      shares=more?merge(shares,result.shares):result.shares;linksCursor=result.nextCursor;linksLoaded=true;now=Date.now();
      if(!shares.length)stopSelecting();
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
  function scheduleExpiry(links:ListedShare[],grants:RecipientShare[],stamp:number){
    clearTimeout(expiryTimer);const deadlines=[...links.map(link=>link.expires),...grants.map(grant=>grant.expires_at||0)].filter(value=>value>stamp);
    if(deadlines.length)expiryTimer=setTimeout(updateClock,Math.min(2147483647,Math.max(1,Math.min(...deadlines)-stamp)));
  }
  function updateClock(){
    now=Date.now();
    const expired=new Set(shares.filter(link=>link.link_type==='guest-upload'&&link.expires<=now).map(link=>link.id));
    if(expired.size){
      shares=shares.filter(link=>!expired.has(link.id));
      selected=new Set([...selected].filter(id=>!expired.has(id)));
      if(!shares.length){stopSelecting();if(linksCursor)void loadLinks(true);}
    }
  }
  async function guestAddress(album:string,collectionId?:string){
    const {event}=await api('/albums/'+album+'/event');
    if(!event?.collectKey||event.closes<=Date.now())throw Error('This upload link is closed.');
    if(collectionId&&event.collectionId!==collectionId)throw Error('This upload link was replaced. Refresh the list.');
    return eventLink(event.origin||location.origin,album,'collect',event.collectKey);
  }
  // Links and people are separate lists; one shows at a time.
  let section:'links'|'people'|'everything'='links',selecting=false;
  // Everything you share, every way (household, people, email guests, links, album links, add-photos and photographer links).
  type OverviewItem={type:'album'|'folder'|'file';id:string;name:string;hidden:boolean;parent:string|null;household:number;accounts:number;guests:number;links:number;albumLink:boolean;requests:number;addPhotosUntil:number|null;photographers:number};
  let overview:OverviewItem[]=[],overviewLoaded=false,overviewError='';
  async function loadOverview(){try{overview=(await api('/sharing/overview')).items;overviewError='';}catch(reason){overviewError=(reason as Error).message;}finally{overviewLoaded=true;}}
  const plural=(count:number,one:string,many=one+'s')=>count+' '+(count===1?one:many);
  function ways(item:OverviewItem){return [
    item.household?plural(item.household,'household member'):'',item.accounts?plural(item.accounts,'account'):'',item.guests?plural(item.guests,'email guest'):'',
    item.links?plural(item.links,'link'):'',item.albumLink?(item.hidden?'Collection link':'Album link'):'',
    item.addPhotosUntil?'Add-photos link until '+new Date(item.addPhotosUntil).toLocaleDateString(undefined,{day:'numeric',month:'short'}):'',item.photographers?plural(item.photographers,'photographer link'):''].filter(Boolean);}
  const overviewPath=(item:OverviewItem)=>item.type==='album'?'/albums/'+item.id:item.type==='folder'?'/library/'+item.id+'?mode=files':item.parent?'/library/'+item.parent+'?mode=files':'/library?mode=files';
  let selectButton:HTMLButtonElement;
  const createdDate=new Intl.DateTimeFormat(undefined,{month:'short',day:'numeric',year:'numeric'});
  function stopSelecting(){selecting=false;selected=new Set();}
  function selectionKey(event:KeyboardEvent){
    if(section==='links'&&selecting&&event.key==='Escape'&&!(event.target as Element)?.closest?.('[role="dialog"]')){
      stopSelecting();selectButton?.focus();
    }
  }
  function person(share:RecipientShare){const {display_name,username}=share.person;return display_name?display_name+(username?' · @'+username:''):username?'@'+username:'openBacky account';}
  function owner(share:Share){return share.owner===user.id?'you':(share.owner_display_name||share.owner_username||'a household member')+(share.owner_display_name&&share.owner_username?' · @'+share.owner_username:'');}
  function role(permission:string){return permission==='MANAGE'?'Manage':permission==='CONTRIBUTE'?'Contribute':'View';}
  function finishMutation(){
    busy=false;if(!mounted)return;
    if(linksRefreshPending){linksRefreshPending=false;void loadLinks();}
    if(peopleRefreshPending){peopleRefreshPending=false;void loadPeople();}
  }
  async function revokeLinks(items:ListedShare[]){
    if(busy||linksLoading||linksError||!items.length)return;
    const question=items.length===1&&items[0].link_type==='guest-upload'?`Close uploads for “${items[0].name}”? Guests will lose access to this link.`:items.length===1?`Revoke the link for “${items[0].name}”? Anyone using this link will lose access.`:`Revoke ${items.length} selected links? Anyone using these links will lose access.`;
    if(!confirm(question))return;busy=true;actionError='';const revoked=new Set<string>();let failed=0,firstError='';
    try{for(const item of items){try{
        if(item.link_type==='guest-upload')await api('/albums/'+item.album_id+'/event','POST',{action:'close',collectionId:item.collection_id});
        else await api('/shares/'+item.id,'DELETE');
        revoked.add(item.id);
      }catch(reason){failed++;firstError||=(reason as Error).message;}}
      shares=shares.filter(item=>!revoked.has(item.id));selected=new Set([...selected].filter(id=>!revoked.has(id)));if(!shares.length)stopSelecting();
      if(failed)actionError=`${failed} link${failed===1?'':'s'} could not be revoked. ${firstError}`;
      if(items.some(item=>item.link_type==='guest-upload'&&revoked.has(item.id)))void loadOverview();
      if(items.length===1&&items[0].link_type==='guest-upload'&&revoked.size)notify('Uploads closed.');
      else if(revoked.size)notify(`${revoked.size} share link${revoked.size===1?'':'s'} revoked.`);
    }finally{finishMutation();}
  }
  async function revokePerson(share:RecipientShare){
    if(busy||peopleLoading||!confirm(`Revoke ${person(share)}’s access to “${share.name}”? They will lose access through this share.`))return;
    busy=true;actionError='';try{await api('/recipient-shares/'+share.id,'DELETE');people=people.filter(item=>item.id!==share.id);notify('Private access revoked.');}catch(reason){actionError=(reason as Error).message;}finally{finishMutation();}
  }
  async function changePermission(share:RecipientShare,permission:string){
    if(busy||peopleLoading)return;busy=true;actionError='';try{await api('/recipient-shares/'+share.id,'PATCH',{permission});people=people.map(item=>item.id===share.id?{...item,permission:permission as RecipientShare['permission']}:item);notify('Access updated.');}catch(reason){actionError=(reason as Error).message;}finally{finishMutation();}
  }
  onMount(()=>{mounted=true;now=Date.now();void loadPeople();void loadOverview();const update=()=>{if(!document.hidden)updateClock();};const reconnect=()=>{void loadLinks();void loadPeople();};document.addEventListener('visibilitychange',update);window.addEventListener('online',reconnect);return()=>{document.removeEventListener('visibilitychange',update);window.removeEventListener('online',reconnect);};});
  onDestroy(()=>{mounted=false;linksVersion++;peopleVersion++;clearTimeout(expiryTimer);});
</script>

{#snippet selectionToggle()}
  <button class="select-mode" type="button" aria-label={selecting?'Done selecting links':'Select links'} bind:this={selectButton} disabled={busy||(!selecting&&(linksLoading||!!linksError))} onclick={()=>{if(selecting)stopSelecting();else selecting=true;}}>
    <SquareCheck size={16} aria-hidden="true"/>{selecting?'Done':'Select'}
  </button>
{/snippet}

<svelte:window onkeydown={selectionKey}/>
<PullToRefresh refresh={refreshShares} disabled={busy||linksLoading||peopleLoading||selecting}/>
<div class="shared-links-page">
  <div class="collection-header" class:member={user.role!=='ADMIN'}>
    <div class="share-sections" role="group" aria-label="Show shares">
      <button type="button" aria-pressed={section==='links'} onclick={()=>section='links'}>
        Links <small>{linksLoaded?shares.length+(linksCursor?'+':''):'—'}</small>
        {#if linksError}<span class="section-alert" aria-label="could not load">!</span>{/if}
      </button>
      <button type="button" aria-pressed={section==='everything'} onclick={()=>{section='everything';stopSelecting();}}>
        Albums &amp; folders <small>{overviewLoaded?overview.length:'—'}</small>
        {#if overviewError}<span class="section-alert" aria-label="could not load">!</span>{:else if overview.some(item=>item.requests)}<span class="section-alert requests" aria-label="access requests waiting">{overview.reduce((total,item)=>total+item.requests,0)}</span>{/if}
      </button>
      <button type="button" aria-pressed={section==='people'} onclick={()=>{section='people';stopSelecting();}}>
        People <small>{peopleLoaded?people.length+(peopleCursor?'+':''):'—'}</small>
        {#if peopleError}<span class="section-alert" aria-label="could not load">!</span>{/if}
      </button>
    </div>
    {#if section==='links'}
      <CollectionControls bind:sort={state.sort} bind:direction={state.direction} bind:grouping={state.grouping} bind:favourite={state.favourite} bind:tag={state.tag} bind:from={state.from} bind:to={state.to} bind:name={state.name} context="shares" actions={user.role!=='ADMIN'&&shares.length?selectionToggle:undefined} onChange={changeControls}/>
    {:else}<a class="contacts" href="/contacts"><Users size={16} aria-hidden="true"/>Contacts</a>{/if}
  </div>
  {#if actionError}<div class="error share-error" role="alert">{actionError}</div>{/if}
  <section class="public-links" aria-label="Public share links" aria-busy={linksLoading} hidden={section!=='links'}>
    <h2 class="visually-hidden">Shared links <span>{linksLoaded?shares.length+(linksCursor?'+':''):'—'}</span></h2>
    {#if user.role==='ADMIN'||(selecting&&shares.length)}
      <div class="share-tools">
        {#if selecting&&shares.length}
          <label><input type="checkbox" aria-label="Select all loaded links" checked={selected.size===shares.length} indeterminate={selected.size>0&&selected.size<shares.length} disabled={busy||linksLoading||!!linksError} onchange={()=>selected=selected.size===shares.length?new Set():new Set(shares.map(share=>share.id))}/>Select loaded links</label>
        {:else if user.role==='ADMIN'}
          <label><input type="checkbox" bind:checked={state.all} onchange={changeControls}/>All household links</label>
        {/if}
        {#if user.role==='ADMIN'&&shares.length}
          {@render selectionToggle()}
        {/if}
      </div>
    {/if}
    {#if linksError}<div class="share-error error" role="alert"><div><strong>{linksAction==='more'?'Couldn’t load more links.':'Couldn’t load shared links.'}</strong><p>{linksError}</p>{#if shares.length}<small>Showing previously loaded links.</small>{/if}</div><button class="secondary" disabled={linksLoading} onclick={()=>loadLinks(linksAction==='more')}>Try again</button></div>{/if}
    {#if linksLoading&&!shares.length}<ContentSkeleton mode="rows" label="Loading shared links…"/>
    {:else if !linksError&&linksLoaded&&!shares.length}<div class="share-empty"><Link2 size={24} aria-hidden="true"/><div><h3>{filtered?'No links match these filters.':'No shared links yet.'}</h3><p>{filtered?'Adjust or clear the filters to see more links.':'Create a link from a file, folder or album’s sharing controls.'}</p></div>{#if filtered}<button class="secondary" onclick={clearFilters}>Clear filters</button>{:else}<button class="secondary" onclick={onBrowse}>Browse files<ChevronRight size={16} aria-hidden="true"/></button>{/if}</div>{/if}
    {#if shares.length}
      {#if selected.size}<BulkActionBar count={selected.size} label="Selected link actions" clearLabel="Clear" onClear={()=>selected=new Set()}><button class="bulk-danger bulk-labeled" disabled={busy||linksLoading||!!linksError} onclick={()=>revokeLinks(shares.filter(share=>selected.has(share.id)))}><Trash2 size={16} aria-hidden="true"/><span>Revoke selected</span></button></BulkActionBar>{/if}
      <div class="share-groups">
        {#each groups as group (group.key)}
          <section class="share-date-group">
            {#if group.key!=='all'}
              <h3>{group.label} <span>{group.entries.length} link{group.entries.length===1?'':'s'}</span>
                {#if selecting}<GroupSelectionCheckbox ids={group.entries.map(share=>share.id)} selected={selected} label={group.label} disabled={busy||linksLoading||!!linksError} onToggle={()=>selected=toggleSectionSelection(selected,group.entries.map(share=>share.id)).selected}/>{/if}
              </h3>
            {/if}
            {#each group.entries as share (share.id)}
              {@const expired=!!share.expires&&share.expires<=now}
              {@const stamp=linkDate(share,state.sort)}
              {@const upload=share.link_type==='guest-upload'}
              {@const KindIcon=share.kind==='album'?Images:share.kind==='folder'?Folder:FileText}
              <div class="share-row" class:selecting class:chosen={selected.has(share.id)}>
                {#if selecting}
                  <label class="share-list-selector"><input type="checkbox" aria-label={'Select link '+share.name} checked={selected.has(share.id)} disabled={busy||linksLoading||!!linksError} onchange={()=>selected=toggleSectionSelection(selected,[share.id]).selected}/></label>
                {/if}
                <div class="item-details">
                  <strong class="item-name" class:expired>{share.name}</strong>
                  <div class="metadata"><span><KindIcon size={15} aria-hidden="true"/>{share.kind==='album'?'Album':share.kind==='folder'?'Folder':bytes(share.size)}</span>
                    <span>{#if stamp!==null}{state.sort==='updated'&&share.updated!=null?'Updated':'Created'} <time datetime={new Date(stamp).toISOString()} title={timestamp(stamp)}>{createdDate.format(stamp)}</time>{:else}Creation date unavailable{/if}</span>
                  </div>
                  {#if share.owner===user.id}<ShareFiles {share} albumPreview={upload}/>{/if}
                  <div class="restrictions"><span>{upload?'Guest upload link':share.allow_download===false||share.allow_download===0?'Downloads & copies off':'Downloads & copies allowed'}</span>{#if share.protected}<span><LockKeyhole size={13} aria-hidden="true"/>Password protected</span>{/if}{#if upload}<span>{share.shared_gallery?'Shared gallery · Original downloads '+(share.allow_download?'on':'off'):'Private uploads'}</span>{/if}{#if state.all}<span>Shared by {owner(share)}</span>{/if}</div>
                </div>
                <div class="management">
                  <span class="badge" class:expired><Clock3 size={14} aria-hidden="true"/>{expiry(share.expires,now)}</span>
                  <div class="link-actions">
                    {#if share.owner===user.id&&!expired}<CopyShareLink quiet id={share.id} getAddress={upload?()=>guestAddress(share.album_id!,share.collection_id):undefined} disabled={busy||linksLoading||!!linksError}/>{/if}
                    <button type="button" class="revoke" disabled={busy||linksLoading||!!linksError} onclick={()=>revokeLinks([share])}>{upload?'Close uploads':'Revoke'}</button>
                  </div>
                </div>
              </div>
            {/each}
          </section>
        {/each}
      </div>
    {/if}
    {#if linksCursor}<div class="panel-footer"><button class="secondary" disabled={linksLoading||busy} onclick={()=>loadLinks(true)}>{linksLoading&&linksAction==='more'?'Loading more…':'Load more links'}</button></div>{/if}
  </section>
  <section class="shared-everything" aria-label="Albums and folders you share" aria-busy={!overviewLoaded} hidden={section!=='everything'}>
    <h2 class="visually-hidden">Albums and folders you share</h2>
    {#if overviewError}<div class="share-error error" role="alert"><div><strong>Couldn’t load what you share.</strong><p>{overviewError}</p></div><button class="secondary" onclick={loadOverview}>Try again</button></div>{/if}
    {#if !overviewLoaded}<ContentSkeleton mode="rows" label="Loading what you share…"/>
    {:else if !overviewError&&!overview.length}<div class="share-empty"><Users size={24} aria-hidden="true"/><div><h3>Nothing shared yet.</h3><p>Share an album, folder or file and it appears here with every way it is shared.</p></div></div>{/if}
    {#each overview as item (item.type+':'+item.id)}
      <a class="overview-row" href={overviewPath(item)} data-sveltekit-reload>
        <span class="overview-icon" aria-hidden="true">{#if item.type==='album'}<Images size={20}/>{:else if item.type==='folder'}<Folder size={20}/>{:else}<FileText size={20}/>{/if}</span>
        <span class="item-details">
          <strong class="item-name">{item.name}</strong>
          <span class="restrictions">{#each ways(item) as way}<span>{way}</span>{/each}</span>
          {#if item.requests}<span class="overview-requests">{item.requests===1?'1 person is':item.requests+' people are'} asking for access</span>{/if}
        </span>
        <ChevronRight size={18} aria-hidden="true"/>
      </a>
    {/each}
  </section>
  <section class="private-shares" aria-label="Shared with people" aria-busy={peopleLoading} hidden={section!=='people'}>
    <h2 class="visually-hidden">Shared with people <span>{peopleLoaded?people.length+(peopleCursor?'+':''):'—'}</span></h2>
    {#if peopleError}<div class="share-error error" role="alert"><div><strong>{peopleAction==='more'?'Couldn’t load more private shares.':'Couldn’t load private shares.'}</strong><p>{peopleError}</p>{#if people.length}<small>Showing previously loaded shares.</small>{/if}</div><button class="secondary" disabled={peopleLoading} onclick={()=>loadPeople(peopleAction==='more')}>Try again</button></div>{/if}
    {#if peopleLoading&&!people.length}<ContentSkeleton mode="rows" label="Loading private shares…"/>
    {:else if !peopleError&&peopleLoaded&&!people.length}<div class="share-empty"><Users size={24} aria-hidden="true"/><div><h3>No private shares yet.</h3><p>Share a file, folder or album with an openBacky account.</p></div></div>{/if}
    {#each people as share (share.id)}
      <div class="share-row">
        <div class="item-details">
          <strong class="item-name">{share.name}</strong>
          <span class="recipient"><Users size={16} aria-hidden="true"/> With {person(share)}</span>
          <div class="restrictions"><span>{share.type==='album'?'Album':share.type==='folder'?'Folder':'File'} · {role(share.permission)}</span><span>{share.allow_download?'Downloads & copies allowed':'Downloads & copies off'}</span></div>
        </div>
        <div class="management">
          <span class="badge" class:expired={!!share.expires_at&&share.expires_at<=now}><Clock3 size={14} aria-hidden="true"/>{expiry(share.expires_at,now)}</span>
          <div class="link-actions">
            {#if share.type==='folder'}<SelectMenu compact label={'Access for '+(share.person.username||share.person.display_name||'account')} value={share.permission} disabled={busy||peopleLoading||!!share.expires_at&&share.expires_at<=now} options={[{value:'VIEW',label:'View'},{value:'CONTRIBUTE',label:'Contribute'},...(share.person.household||share.permission==='MANAGE'?[{value:'MANAGE',label:'Manage'}]:[])]} onChange={value=>changePermission(share,String(value))}/>{/if}
            <button type="button" class="revoke" disabled={busy||peopleLoading} onclick={()=>revokePerson(share)}>Revoke</button>
          </div>
        </div>
      </div>
    {/each}
    {#if peopleCursor}<div class="panel-footer"><button class="secondary" disabled={peopleLoading||busy} onclick={()=>loadPeople(true)}>{peopleLoading&&peopleAction==='more'?'Loading more…':'Load more private shares'}</button></div>{/if}
  </section>
</div>

<style>
  .overview-row{display:flex;align-items:center;gap:12px;padding:14px 16px;border-top:1px solid var(--line);color:inherit;text-decoration:none;min-height:64px}.overview-row:first-of-type{border-top:0}.overview-row:hover{background:var(--bg)}.overview-row .item-details{flex:1;min-width:0}.overview-icon{display:grid;place-items:center;width:40px;height:40px;flex:none;border-radius:12px;background:var(--tint);color:var(--accent)}
  .overview-requests{display:inline-block;margin-top:4px;padding:2px 10px;border-radius:var(--radius-pill);background:var(--tint);color:var(--ink);font-size:.8125rem;font-weight:650}
  .section-alert.requests{background:var(--accent);color:var(--on-accent)}
  .shared-links-page{--inset:clamp(14px,2.4vw,28px);container-type:inline-size;min-width:0;background:var(--surface);border:1px solid var(--line);border-radius:var(--radius-card)}
  .shared-links-page [hidden]{display:none}
  .collection-header{display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px 20px;padding:8px var(--inset) 0;border-bottom:1px solid var(--line)}
  .collection-header :global(.collection-controls){max-width:100%;padding-bottom:8px}
  .share-sections{display:flex;align-self:stretch;gap:18px}
  .share-sections button{position:relative;gap:6px;min-height:48px;padding:0 2px 5px;color:var(--muted);font-weight:600}
  .share-sections button[aria-pressed=true]{color:var(--accent)}
  .share-sections button[aria-pressed=true]::after{content:'';position:absolute;inset:auto 0 -1px;height:3px;border-radius:3px;background:currentColor}
  .share-sections small{min-width:1.4em;padding:2px 5px;border-radius:var(--radius-pill);background:var(--surface-raised);font-size:.75rem;line-height:1.25;font-variant-numeric:tabular-nums}
  .share-sections button[aria-pressed=true] small{background:var(--tint)}
  .section-alert{display:grid;place-items:center;width:18px;height:18px;border-radius:50%;background:var(--danger);color:var(--surface)}
  .contacts,.select-mode,.revoke{display:inline-flex;align-items:center;justify-content:center;gap:6px;min-width:44px;min-height:44px;padding:6px 8px;border-radius:var(--radius-tile);color:var(--accent);font-size:.8125rem;font-weight:600;text-decoration:none}
  .contacts{margin-bottom:8px}.select-mode{margin-inline-start:auto}.revoke{color:var(--muted)}.revoke:hover:not(:disabled){color:var(--danger);text-decoration:underline}
  .select-mode:hover:not(:disabled),.contacts:hover,.share-sections button:hover{color:var(--ink)}
  .share-tools{display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:0 12px;padding:2px var(--inset);background:var(--canvas);border-bottom:1px solid var(--line)}
  .share-tools label{display:inline-flex;align-items:center;gap:8px;min-height:44px;margin:0;color:var(--muted);font-size:.8125rem;cursor:pointer}
  .share-tools input,.share-list-selector input{width:18px;height:18px;min-height:0;margin:0;accent-color:var(--accent)}
  .share-row{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,auto);align-items:start;gap:12px 20px;padding:20px var(--inset);border:0}
  .share-row+.share-row,.share-date-group+.share-date-group{border-top:1px solid var(--line)}
  .share-row.selecting{grid-template-columns:44px minmax(0,1fr) minmax(0,auto);column-gap:8px}
  .share-row.chosen{background:var(--tint)}
  .share-list-selector{align-self:start;display:grid;place-items:center;width:44px;height:44px;margin:-9px 0 0;cursor:pointer}
  .item-details,.management{display:grid;align-content:start;justify-items:start;min-width:0;gap:8px}
  .item-name{font-size:1.0625rem;font-weight:650;line-height:1.3;color:var(--ink);overflow-wrap:anywhere}
  .metadata,.restrictions{display:flex;align-items:center;flex-wrap:wrap;gap:4px 12px;font-size:.8125rem;color:var(--muted);line-height:1.45}
  .metadata span,.restrictions span,.recipient{display:inline-flex;align-items:center;flex-wrap:wrap;gap:4px;overflow-wrap:anywhere;min-width:0}
  .metadata span+span,.restrictions span+span{border-inline-start:1px solid var(--line);padding-inline-start:12px}
  .recipient{gap:6px;font-size:.875rem;color:var(--ink)}
  .management{justify-items:end;gap:10px}.management .badge{display:inline-flex;align-items:baseline;gap:6px;padding:0;margin:0;max-width:100%;white-space:normal;text-align:end;font-size:.8125rem;line-height:1.5;background:transparent!important;color:var(--muted)!important}
  .badge :global(svg){align-self:center;flex:none}.item-name.expired,.management .expired{color:var(--danger)!important}
  .link-actions{display:flex;align-items:start;justify-content:end;flex-wrap:wrap;gap:4px 8px;max-width:100%}
  .share-groups{display:block}.share-date-group:not(:first-child){padding:0}
  .share-date-group h3{display:flex;align-items:center;gap:10px;margin:0;padding:10px var(--inset) 0;color:var(--ink);font-size:.875rem}
  .share-date-group h3 span{color:var(--muted);font-size:.75rem;font-weight:500}
  .share-empty{display:flex;align-items:center;flex-wrap:wrap;gap:12px 16px;padding:28px var(--inset);color:var(--accent)}
  .share-empty>div{flex:1;min-width:min(170px,100%)}.share-empty h3{margin:0;font-size:1rem;color:var(--ink)}
  .share-empty p{margin:4px 0 0;color:var(--muted);font-size:.875rem;line-height:1.5}
  .share-error{margin:16px var(--inset)}.share-error p{margin:4px 0}
  .panel-footer{padding:12px var(--inset)}.public-links :global(.bulk-bar){margin:8px var(--inset)}
  @container(max-width:650px){
    .share-row,.share-row.selecting{grid-template-columns:minmax(0,1fr);gap:12px;padding-block:16px}
    .share-row.selecting{grid-template-columns:32px minmax(0,1fr)}.selecting .share-list-selector{width:44px;justify-self:center}
    .selecting .management{grid-column:2}
    .management{display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:4px 14px}
    .management .badge{text-align:start}.link-actions{justify-content:start}.item-details{gap:6px}
  }
  @container(max-width:480px){
    .management{display:grid;justify-items:start;justify-content:start;gap:4px}
    .collection-header.member :global(.controls-label){display:none}
  }
  @container(max-width:380px){
    .collection-header{gap:4px 8px}.share-sections{gap:12px}.collection-header :global(.controls-trigger){padding-inline:10px}
  }
</style>
