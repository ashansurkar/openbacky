<script module lang="ts">
  export type DestinationLocation={id:string;name:string};
  export type DestinationFolder={id:string;parent:string|null;name:string;connector_id:string|null};
</script>

<script lang="ts">
  // The location picker (docs/UI_UPGRADE_PLAN.md, "Library model"; the user chose drill-down
  // with a search row, 2026-11-27). Browse one level at a time like Files: the place you
  // are in is the value, so hosts show it on their primary button. Search finds a folder
  // by name across storages and offers to create it here; "+ New" creates inside the open
  // place. The host decides what is offered: its locations and folders already follow
  // its permission rules, and creating is offered only when it passes `onCreated`.
  import {onMount,tick} from 'svelte';
  import {ArrowLeft,ChevronRight,Clock,Folder,HardDrive,Pin,Plus,Search,X} from '@lucide/svelte';
  import {api} from './api';
  import {crumbDirection,listPinnedFolders} from './folder-preferences';
  import {loadRecentDestinations} from './upload-preference';
  import {childrenOf,countLabel,createRequest,createSuggestion,createTarget,crumbsFor,parentPlace,pathLabel,pickerIndex,pinnedChoices,recentChoices,resolvePlace,searchFolders} from './location-picker';

  let {value=$bindable(''),locations=[],folders=[],onCreated,scrollable=true,emptyMessage='No folders yet. Files moved here will stay at the top level.',pinned,recent,title='Destination folder',path=$bindable('')}:{
    /** `root:<location id>`, a folder ID, or '' while no place is open. Unknown values are kept until the folders arrive. */
    value?:string;locations?:DestinationLocation[];folders?:DestinationFolder[];
    /** Offer "+ New" and the search row's Create; called with each folder made here. */
    onCreated?:(folder:DestinationFolder)=>void;
    scrollable?:boolean;
    /** Shown inside a place that has no folders. */
    emptyMessage?:string;
    /** Pinned folders, when the host already has them; otherwise the picker asks the server. */
    pinned?:{id:string}[];
    /** Recent places, newest first; otherwise those remembered on this device. */
    recent?:string[];
    /** The picker's accessible name. */
    title?:string;
    /** The open place's path ("openBacky storage / Holiday"), for the host's button. */
    path?:string;
  }=$props();

  const uid=Math.random().toString(36).slice(2,8);
  let created=$state<DestinationFolder[]>([]),fetchedPinned=$state<{id:string}[]>([]),stored=$state<string[]>([]);
  let place=$state(''),query=$state(''),creating=$state(false),newName=$state(''),createError=$state(''),busy=$state(false),announcement=$state('');
  let heading=$state<HTMLElement|null>(null),list=$state<HTMLElement|null>(null),nameInput=$state<HTMLInputElement|null>(null),newButton=$state<HTMLButtonElement|null>(null);
  // The last value the picker wrote; any other value comes from the host and moves the picker there.
  let written:string|null=null;

  const index=$derived(pickerIndex(locations,created.length?[...folders,...created.filter(folder=>!folders.some(item=>item.id===folder.id))]:folders));
  const crumbs=$derived(crumbsFor(index,place));
  const current=$derived(crumbs.at(-1));
  const children=$derived(place?childrenOf(index,place):[]);
  const results=$derived(searchFolders(index,query));
  const canCreate=$derived(!!onCreated);
  const offer=$derived(canCreate&&query.trim()?createSuggestion(index,place,query):null);
  const target=$derived(canCreate&&place?createTarget(index,place):null);
  const pinnedRows=$derived(pinnedChoices(index,pinned??fetchedPinned));
  const recentRows=$derived(recentChoices(index,recent??stored));
  const searching=$derived(!!query.trim());

  $effect.pre(()=>{
    const next=value,known=resolvePlace(index,next);
    if(next===written)return;
    // Unknown values ('uploads', or a folder that has not loaded) open the starting view without changing the value.
    place=known;
  });
  $effect.pre(()=>{path=pathLabel(index,place);});

  let previous:string[]=[],direction=$state<'forward'|'back'|'sideways'|'none'>('none');
  const crumbKey=$derived(crumbs.map(crumb=>crumb.value).join('/'));
  $effect.pre(()=>{const next=crumbs.map(crumb=>crumb.value);direction=previous.length||next.length?crumbDirection(previous,next):'none';previous=next;});

  onMount(()=>{
    if(!recent)stored=loadRecentDestinations();
    if(!pinned)listPinnedFolders().then(list=>{fetchedPinned=list;}).catch(()=>{/* Pinned is a shortcut; browsing still works. */});
  });

  const countOf=(key:string)=>countLabel((index.children.get(key)||[]).length);
  const highlight=(name:string)=>{const at=name.toLocaleLowerCase().indexOf(query.trim().toLocaleLowerCase());return at<0||!query.trim()?[name,'','']:[name.slice(0,at),name.slice(at,at+query.trim().length),name.slice(at+query.trim().length)];};

  /** Opens a place and makes it the value. `from` is the place to focus after going back. */
  async function go(next:string,from=''){
    place=next;written=next;value=next;creating=false;createError='';query='';
    announcement=next?'In '+pathLabel(index,next)+'. '+countLabel(childrenOf(index,next).length)+'.':'Choose a storage or folder.';
    await tick();
    const row=from?list?.querySelector<HTMLElement>(`[data-place="${CSS.escape(from)}"]`):null;
    (row||(next?heading:list?.querySelector<HTMLElement>('button'))||null)?.focus({preventScroll:false});
  }
  const back=()=>go(parentPlace(index,place),place);

  async function startCreate(){creating=true;newName='';createError='';await tick();nameInput?.focus();}
  async function cancelCreate(){creating=false;newName='';createError='';await tick();newButton?.focus();}
  async function create(name:string,where:string){
    name=name.trim();
    if(!name||!where||!onCreated||busy)return;
    busy=true;createError='';
    try{
      const result=await api('/folders','POST',createRequest(where,name));
      const folder=result.entry as DestinationFolder;
      created=[...created.filter(item=>item.id!==folder.id),folder];
      onCreated(folder);
      await go(folder.id);
      announcement='Created '+folder.name+'. '+announcement;
    }catch(reason){createError=(reason as Error).message;}
    finally{busy=false;}
  }

  function searchKeys(event:KeyboardEvent){
    if(event.key==='Escape'&&query){event.preventDefault();event.stopPropagation();query='';}
    else if(event.key==='Enter'){
      // Never submit the host's form from here.
      event.preventDefault();
      if(results.length)void go(results[0].place);else if(offer)void create(offer.name,offer.place);
    }
  }
  function nameKeys(event:KeyboardEvent){
    if(event.key==='Enter'){event.preventDefault();void create(newName,place);}
    else if(event.key==='Escape'){event.preventDefault();event.stopPropagation();void cancelCreate();}
  }
  // Escape while browsing goes up a level, like Back; at the starting view it closes the host as usual.
  function browseKeys(event:KeyboardEvent){
    if(event.key!=='Escape'||!place||searching||creating||(event.target as HTMLElement).closest('input'))return;
    event.preventDefault();event.stopPropagation();void back();
  }
</script>

{#snippet row(key:string,label:string,detail:string,kind:'storage'|'folder'|'pinned'|'recent',parts:string[]=[])}
  <button type="button" class="location-picker-row" data-place={key} aria-label={label} aria-describedby={uid+'-'+kind+'-'+key} onclick={()=>go(key)}>
    <span class="location-picker-icon" aria-hidden="true">{#if kind==='storage'}<HardDrive size={18}/>{:else if kind==='pinned'}<Pin size={17}/>{:else if kind==='recent'}<Clock size={17}/>{:else}<Folder size={18}/>{/if}</span>
    <span class="location-picker-text"><strong>{#if parts.length}{parts[0]}<mark>{parts[1]}</mark>{parts[2]}{:else}{label}{/if}</strong><small id={uid+'-'+kind+'-'+key}>{detail}</small></span>
    <ChevronRight size={18} class="location-picker-chevron" aria-hidden="true"/>
  </button>
{/snippet}

<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
<div class="destination-tree location-picker" class:unbounded={!scrollable} role="group" aria-label={title} onkeydown={browseKeys}>
  <div class="location-picker-search">
    <Search size={18} aria-hidden="true"/>
    <input type="search" bind:value={query} placeholder={canCreate?'Find or create a folder':'Find a folder'} aria-label={canCreate?'Find or create a folder':'Find a folder'} autocomplete="off" enterkeyhint="go" onkeydown={searchKeys}/>
    {#if query}<button type="button" class="location-picker-clear" aria-label="Clear search" onclick={()=>query=''}><X size={16}/></button>{/if}
  </div>

  {#if place&&current&&!searching}
    <div class="location-picker-header">
      <button type="button" class="location-picker-back" aria-label={crumbs.length>1?'Back to '+crumbs.at(-2)!.name:'Back to all locations'} onclick={back}><ArrowLeft size={18}/></button>
      <nav class="location-picker-crumbs" aria-label="Location path">
        {#key crumbKey}
          <div class="location-picker-trail" data-direction={direction}>
            <span class="location-picker-parents"><button type="button" onclick={()=>go('',crumbs[0].value)}>All</button>{#each crumbs.slice(0,-1) as crumb,at (crumb.value)}<span class="location-picker-sep" aria-hidden="true">›</span><button type="button" onclick={()=>go(crumb.value,crumbs[at+1].value)}>{crumb.name}</button>{/each}</span>
            <strong class="location-picker-here" tabindex="-1" aria-current="location" bind:this={heading}>{current.name}</strong>
          </div>
        {/key}
      </nav>
      {#if target}<button type="button" class="location-picker-new" aria-label={'New folder in '+current.name} disabled={busy} bind:this={newButton} onclick={startCreate}><Plus size={16}/>New</button>{/if}
    </div>
  {/if}

  <div class="location-picker-list" bind:this={list}>
    {#if searching}
      {#each results as result (result.place)}
        {@const parts=highlight(result.folder.name)}
        {@render row(result.place,result.folder.name,result.path,'folder',parts)}
      {:else}
        <p class="location-picker-empty">No folder called “{query.trim()}”.</p>
      {/each}
      {#if offer}
        <button type="button" class="location-picker-row location-picker-create" disabled={busy} onclick={()=>create(offer.name,offer.place)}>
          <span class="location-picker-icon" aria-hidden="true"><Plus size={18}/></span>
          <span class="location-picker-text"><strong>{busy?'Creating…':`Create “${offer.name}”`}</strong><small>in {offer.path}</small></span>
        </button>
      {/if}
    {:else if !place}
      {#if pinnedRows.length}
        <section class="location-picker-group" aria-labelledby={uid+'-pinned'}>
          <h3 class="location-picker-section" id={uid+'-pinned'}>Pinned</h3>
          {#each pinnedRows as folder (folder.id)}{@render row(folder.id,folder.name,pathLabel(index,folder.parent||'root:'+(folder.connector_id||'managed')),'pinned')}{/each}
        </section>
      {/if}
      {#if recentRows.length}
        <section class="location-picker-group" aria-labelledby={uid+'-recent'}>
          <h3 class="location-picker-section" id={uid+'-recent'}>Recent</h3>
          {#each recentRows as key (key)}{@const crumbsHere=crumbsFor(index,key)}{@render row(key,crumbsHere.at(-1)!.name,crumbsHere.length>1?crumbsHere.slice(0,-1).map(crumb=>crumb.name).join(' / '):'Top level','recent')}{/each}
        </section>
      {/if}
      <section class="location-picker-group" aria-labelledby={uid+'-storage'}>
        <h3 class="location-picker-section" id={uid+'-storage'}>Storage</h3>
        {#each locations as location (location.id)}{@render row('root:'+location.id,location.name,countOf('root:'+location.id),'storage')}{/each}
      </section>
    {:else}
      {#if creating}
        <div class="location-picker-new-row">
          <input bind:this={nameInput} bind:value={newName} maxlength="240" placeholder={'New folder in '+(current?.name||'')} aria-label={'New folder in '+(current?.name||'')} disabled={busy} autocomplete="off" enterkeyhint="done" onkeydown={nameKeys}/>
          <button type="button" class="primary" disabled={busy||!newName.trim()} onclick={()=>create(newName,place)}>{busy?'Creating…':'Create'}</button>
          <button type="button" class="location-picker-cancel" aria-label="Cancel new folder" disabled={busy} onclick={cancelCreate}><X size={18}/></button>
        </div>
      {/if}
      {#each children as folder (folder.id)}{@render row(folder.id,folder.name,countOf(folder.id),'folder')}
      {:else}{#if !creating}<p class="location-picker-empty">{emptyMessage}</p>{/if}{/each}
    {/if}
    {#if createError}<p class="error location-picker-error" role="alert">{createError}</p>{/if}
  </div>
  <p class="location-picker-live" aria-live="polite">{announcement}</p>
</div>

<style>
  .location-picker{display:flex;flex-direction:column;gap:6px;min-height:0;margin-top:8px;max-height:min(56dvh,460px)}
  .location-picker.unbounded{max-height:none}
  .location-picker-search{display:flex;align-items:center;gap:8px;flex:none;min-height:48px;padding:0 6px 0 16px;border:1.5px solid var(--line);border-radius:var(--radius-pill,999px);background:var(--surface);color:var(--muted)}
  .location-picker-search:focus-within{border-color:var(--accent)}
  .location-picker-search input{flex:1;min-width:0;min-height:44px;margin:0;padding:0;border:0!important;border-radius:0;background:transparent!important;box-shadow:none!important;outline:none;color:var(--ink);font:inherit;font-size:max(16px,1rem)}
  .location-picker-search input::-webkit-search-cancel-button{display:none}
  .location-picker-clear{display:grid;place-items:center;width:44px;height:44px;padding:0;border-radius:50%;color:var(--muted)}
  .location-picker-header{display:flex;align-items:center;gap:10px;flex:none;padding:6px 0 10px;border-bottom:1px solid var(--line)}
  .location-picker-back{display:grid;place-items:center;flex:none;width:44px;height:44px;padding:0;border-radius:50%;box-shadow:0 0 0 1px var(--line);color:var(--ink)}
  .location-picker-crumbs{flex:1;min-width:0}
  .location-picker-trail{display:flex;flex-direction:column;min-width:0}
  /* The padding gives each crumb a 44px tap area without making the header taller. */
  .location-picker-parents{margin:-10px 0;padding:10px 0;overflow:hidden;color:var(--muted);font-size:.8125rem;white-space:nowrap;text-overflow:ellipsis}
  .location-picker-sep{margin:0 5px}
  .location-picker-parents button{position:relative;min-height:24px;padding:0;color:var(--muted);font-size:inherit;font-weight:550;text-decoration:underline;text-underline-offset:2px;border-radius:4px}
  .location-picker-parents button::after{content:'';position:absolute;inset:-10px -3px}
  .location-picker-parents button:hover{color:var(--ink)}
  .location-picker-here{overflow:hidden;color:var(--ink);font-size:1.0625rem;font-weight:700;white-space:nowrap;text-overflow:ellipsis;outline-offset:2px;border-radius:4px}
  .location-picker-new{display:inline-flex;align-items:center;gap:6px;flex:none;min-height:44px;padding:0 14px;border-radius:var(--radius-pill,999px);background:var(--surface);box-shadow:0 0 0 1px var(--line);color:var(--accent);font-weight:650}
  .location-picker-list{display:grid;align-content:start;gap:2px;min-height:0;overflow:auto;overscroll-behavior:contain}
  .location-picker.unbounded .location-picker-list{overflow:visible}
  .location-picker-group{display:grid;gap:2px}
  .location-picker-section{margin:12px 4px 4px!important;color:var(--muted);font-size:.75rem!important;font-weight:700;letter-spacing:.04em;text-transform:uppercase}
  .location-picker-group:first-child .location-picker-section{margin-top:4px!important}
  .location-picker-row{display:flex;align-items:center;gap:12px;width:100%;min-height:56px;padding:6px 10px;border-radius:14px;color:var(--ink);text-align:left}
  .location-picker-row:hover,.location-picker-row:focus-visible{background:var(--bg)}
  .location-picker-icon{display:grid;place-items:center;flex:none;width:36px;height:36px;border-radius:11px;background:var(--tint);color:var(--accent)}
  .location-picker-text{display:grid;flex:1;min-width:0}
  .location-picker-text strong,.location-picker-text small{overflow:hidden;white-space:nowrap;text-overflow:ellipsis}
  .location-picker-text strong{font-size:.9375rem;font-weight:620}
  .location-picker-text small{color:var(--muted);font-size:.8125rem}
  .location-picker-text mark{border-radius:3px;background:var(--gold-wash,#ffe2c2);color:inherit}
  .location-picker-row :global(.location-picker-chevron){flex:none;color:var(--muted)}
  .location-picker-create .location-picker-icon{background:var(--gold-wash,#ffe2c2);color:var(--ink)}
  .location-picker-new-row{display:flex;align-items:center;gap:8px;margin:4px 0;padding:6px;border-radius:14px;background:var(--bg)}
  .location-picker-new-row input{flex:1;min-width:0;min-height:44px;margin:0}
  .location-picker-new-row .primary{flex:none;min-height:44px;padding:0 16px}
  .location-picker-cancel{display:grid;place-items:center;flex:none;width:44px;height:44px;padding:0;border-radius:50%;color:var(--muted)}
  .location-picker-empty{margin:0!important;padding:14px 8px;color:var(--muted);font-size:.875rem!important;line-height:1.45}
  .location-picker-error{margin:8px 0 0!important}
  .location-picker-live{position:absolute;width:1px;height:1px;margin:-1px;padding:0;overflow:hidden;clip-path:inset(50%);white-space:nowrap}
  @media(prefers-reduced-motion:no-preference){
    .location-picker-trail[data-direction=forward]{animation:picker-forward var(--spring-space-fast-duration,.35s) var(--spring-space-fast,ease-out) both}
    .location-picker-trail[data-direction=back]{animation:picker-back var(--spring-space-fast-duration,.35s) var(--spring-space-fast,ease-out) both}
    .location-picker-trail[data-direction=sideways]{animation:picker-fade var(--spring-fade-duration,.25s) var(--spring-fade,ease) both}
  }
  @keyframes picker-forward{from{opacity:0;transform:translateX(18px)}}
  @keyframes picker-back{from{opacity:0;transform:translateX(-18px)}}
  @keyframes picker-fade{from{opacity:0}}
</style>
