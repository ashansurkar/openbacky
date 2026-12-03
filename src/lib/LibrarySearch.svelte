<script lang="ts">
  import PullToRefresh from './PullToRefresh.svelte';
  import {onMount,onDestroy,tick} from 'svelte';
  import {readSearchViewState,recentSearches,rememberSearch,clearRecentSearches,searchLabel,type SearchViewState} from './search-view-state';
  import {api,allPages,bytes,trashEntry,resource} from './api';
  import {Search,Images,File,Star,Image as ImageIcon,Video,FileText,Tag,Users,CalendarDays,RotateCcw,Download,X,History,SlidersHorizontal} from '@lucide/svelte';
  import MediaViewer from './MediaViewer.svelte';
  import ContentSkeleton from './ContentSkeleton.svelte';
  import Tags from './Tags.svelte';
  import {relativeTime} from './media-presentation';

  export let state:SearchViewState=readSearchViewState(new URLSearchParams());
  export let onViewChange:(state:SearchViewState)=>void=()=>{};
  export let onAlbum:(id:string)=>void;

  let {q,type,favourite,from,to,day,dateMode,album,tag,contributor}=state;
  let lastState=state,mounted=false,filtersOpen=false;
  let queryError='',queryInput:HTMLInputElement,detailsHeading:HTMLHeadingElement,filterSummary:HTMLElement,resultTrigger:HTMLButtonElement|null=null;
  $: if(state!==lastState){lastState=state;({q,type,favourite,from,to,day,dateMode,album,tag,contributor}=state);if(mounted)void load();}
  function saveState(){state={q,type,favourite,from,to,day,dateMode,album,tag,contributor};lastState=state;onViewChange(state);}
  let scope='',recent:SearchViewState[]=[],resultsVersion=0,results:any[]=[],albums:any[]=[],tags:any[]=[],members:any[]=[],nextCursor:string|null=null,error='',loading=false,preview:any=null,details:any=null,requestId=0;

  function dateFilters(){
    if(dateMode==='day'&&day)return{from:day,to:day};
    if(dateMode==='range')return{...(from?{from}:{}),...(to?{to}:{})};
    return{};
  }

  async function load(more=false){
    const request=++requestId,query=q.trim();saveState();queryError='';
    if(query&&query.length<3){loading=false;results=[];details=null;nextCursor=null;error='';queryError='Enter at least 3 characters, or clear the search text to use filters.';await tick();queryInput?.focus();return;}
    loading=true;error='';if(!more){results=[];details=null;}
    try{
      const params=new URLSearchParams({q:query,type,...(favourite?{favourite:'1'}:{}),...dateFilters(),...(album?{album}:{}),...(tag?{tag}:{}),...(contributor?{contributor}:{}),...(more&&nextCursor?{cursor:nextCursor}:{})});
      const data=await api('/search?'+params);
      if(request===requestId){results=more?[...results,...data.results]:data.results;nextCursor=data.nextCursor;if(!more){resultsVersion++;rememberSearch(scope,state);recent=recentSearches(scope);}}
    }catch(reason){if(request===requestId)error=(reason as Error).message;}finally{if(request===requestId)loading=false;}
  }

  async function chooseAlbum(next:string){
    album=next;tag='';
    try{tags=(await api('/organization/tags'+(album?'?album='+album:''))).tags;}catch{tags=[];}
    void load();
  }

  function chooseDate(next:SearchViewState['dateMode']){
    dateMode=next;
    if(next!=='day')day='';
    if(next!=='range'){from='';to='';}
    void load();
  }

  async function reset(){
    type='all';favourite=false;from='';to='';day='';dateMode='any';album='';tag='';contributor='';
    try{tags=(await api('/organization/tags')).tags;}catch{tags=[];}
    void load();await tick();if(!queryError)filterSummary?.focus();
  }

  onDestroy(()=>{mounted=false;requestId++;});
  onMount(()=>{
    mounted=true;filtersOpen=false;void load();
    void allPages('/albums','albums').then(data=>albums=data.filter(item=>!item.received_share_id)).catch(()=>{});
    void api('/organization/tags'+(album?'?album='+album:'')).then(data=>tags=data.tags).catch(()=>{});
    void api('/search/people').then(data=>members=data.members).catch(()=>{});
    // Recent searches are kept per account, so they wait for the signed-in user.
    void api('/auth/status').then(data=>{scope=data.user?.id||'';recent=recentSearches(scope);}).catch(()=>{});
  });

  async function open(item:any,trigger:HTMLButtonElement){resultTrigger=trigger;if(item.kind==='album')onAlbum(item.id);else if(item.preview_kind)preview=item;else{details=item;await tick();detailsHeading?.focus();}}
  // Deleting from the viewer rebuilds the results ({#key resultsVersion}), which removes the result that opened it.
  // Focus moves to the result now in its place (or the last one), then to the search field when none remain.
  async function deletePreview(){const list=resultTrigger?.closest('.results')?.parentElement,before=list?Array.from(list.querySelectorAll<HTMLElement>('.search-result')):[],index=resultTrigger?before.indexOf(resultTrigger):-1;await trashEntry(preview.id);preview=null;await load();await tick();const after=list?.isConnected?Array.from(list.querySelectorAll<HTMLElement>('.search-result')):[];(after[Math.min(Math.max(index,0),after.length-1)]||queryInput)?.focus();}
  async function closeDetails(){details=null;await tick();if(resultTrigger?.isConnected)resultTrigger.focus();}
  function fileFormat(item:any){const extension=/\.([a-z0-9]{1,12})$/i.exec(item.name)?.[1].toUpperCase();return extension?extension+' file':'File';}
  function canDownload(item:any){return item.can_download===true||(!item.album_id&&item.can_download===undefined);}
  function dateLabel(value:string){return new Intl.DateTimeFormat(undefined,{year:'numeric',month:'short',day:'numeric'}).format(new Date(value+'T12:00:00'));}
  async function removeFilter(key:string){
    if(key==='album'){void chooseAlbum('');}else{if(key==='type')type='all';if(key==='favourite')favourite=false;if(key==='tag')tag='';if(key==='contributor')contributor='';if(key==='date'){dateMode='any';day='';from='';to='';}void load();}
    await tick();if(!queryError)filterSummary?.focus();
  }
  async function clearText(){q='';queryError='';await tick();queryInput?.focus();}
  /** Runs a recent or suggested search, keeping the album's tags in step. */
  function useSearch(next:SearchViewState){
    const albumChanged=next.album!==album;({q,type,favourite,from,to,day,dateMode,album,tag,contributor}=next);
    if(albumChanged)void api('/organization/tags'+(album?'?album='+album:'')).then(data=>tags=data.tags).catch(()=>tags=[]);
    void load();
  }
  function forgetRecent(){clearRecentSearches(scope);recent=[];}
  function endpoint(item:any){return item.album_id?'/albums/'+item.album_id+'/items/'+item.id:'/entries/'+item.id;}
  $: appliedFilters=[
    ...(type!=='all'?[{key:'type',label:type==='documents'?'Documents':type==='pdf'?'PDFs':type==='image'?'Photos':'Videos'}]:[]),
    ...(favourite?[{key:'favourite',label:'Favourites'}]:[]),
    ...(album?[{key:'album',label:'Album: '+(albums.find(item=>item.id===album)?.title||'Selected album')}]:[]),
    ...(tag?[{key:'tag',label:'Tag: '+(tags.find(item=>item.id===tag)?.name||'Selected tag')}]:[]),
    ...(contributor?[{key:'contributor',label:'Person: '+(members.find(item=>item.id===contributor)?.display_name||members.find(item=>item.id===contributor)?.username||'Selected person')}]:[]),
    ...(dateMode==='day'&&day?[{key:'date',label:'Date: '+dateLabel(day)}]:dateMode==='range'&&(from||to)&&(!from||!to||from<=to)?[{key:'date',label:from&&to?dateLabel(from)+' – '+dateLabel(to):from?'From: '+dateLabel(from):'Through: '+dateLabel(to)}]:[])
  ];
  $: hasFilters=appliedFilters.length>0;
  $: resultGroups=[
    {key:'albums',label:'Albums',items:results.filter(item=>item.kind==='album')},
    {key:'media',label:'Photos and videos',items:results.filter(item=>item.kind!=='album'&&(item.preview_kind==='image'||item.preview_kind==='video'))},
    {key:'files',label:'Files',items:results.filter(item=>item.kind!=='album'&&item.preview_kind!=='image'&&item.preview_kind!=='video')},
  ].filter(group=>group.items.length);
</script>

<PullToRefresh refresh={()=>load()} disabled={loading||!!preview||!!details||filtersOpen||q!==state.q}/>
<section class="search-library" aria-label="Search library">
  <form class="search-form" role="search" onsubmit={event=>{event.preventDefault();void load();}}>
    <label class="search-query"><Search size={20}/><span class="visually-hidden">Names, tags or media format</span><input bind:this={queryInput} type="search" name="q" autocomplete="off" aria-label="Names, tags or media format" aria-invalid={!!queryError} aria-describedby={queryError?'search-query-error':undefined} oninput={()=>queryError=''} bind:value={q} placeholder="Search names, tags, and albums" maxlength="100"/>{#if q}<button type="button" class="search-clear" aria-label="Clear search text" onclick={clearText}><X size={18} aria-hidden="true"/></button>{/if}</label>
    <button class="primary" aria-busy={loading}><Search size={18}/>{loading?'Searching…':'Search'}</button>
  </form>
  {#if queryError}<p id="search-query-error" class="query-error" role="status">{queryError}</p>{/if}

  {#if !q.trim()&&!hasFilters&&!queryError}<div class="search-start">
    {#if recent.length}<section class="search-shortcuts" aria-labelledby="recent-searches-heading"><div class="shortcut-heading"><h2 id="recent-searches-heading">Recent</h2><button type="button" class="text-action" onclick={forgetRecent}>Clear</button></div><div class="shortcut-chips">{#each recent as item (searchLabel(item))}<button type="button" aria-label={'Search again: '+searchLabel(item)} onclick={()=>useSearch(item)}><History size={15} aria-hidden="true"/><span>{searchLabel(item)}</span></button>{/each}</div></section>{/if}
    <section class="search-shortcuts" aria-labelledby="suggested-searches-heading"><div class="shortcut-heading"><h2 id="suggested-searches-heading">Try a filter</h2></div><div class="shortcut-chips">
      <button type="button" aria-label="Search photos" onclick={()=>useSearch({...state,type:'image'})}><ImageIcon size={15} aria-hidden="true"/>Photos</button>
      <button type="button" aria-label="Search videos" onclick={()=>useSearch({...state,type:'video'})}><Video size={15} aria-hidden="true"/>Videos</button>
      <button type="button" aria-label="Search documents" onclick={()=>useSearch({...state,type:'documents'})}><FileText size={15} aria-hidden="true"/>Documents</button>
      <button type="button" aria-label="Search favourites" onclick={()=>useSearch({...state,favourite:true})}><Star size={15} aria-hidden="true"/>Favourites</button>
      {#each albums.slice(0,3) as item (item.id)}<button type="button" aria-label={'Search the album '+item.title} onclick={()=>useSearch({...state,album:item.id})}><Images size={15} aria-hidden="true"/><span>{item.title}</span></button>{/each}
    </div></section>
  </div>{/if}

  <details class="search-filters" bind:open={filtersOpen}><summary bind:this={filterSummary}><span><SlidersHorizontal size={16} aria-hidden="true"/>Filters{hasFilters?' · '+appliedFilters.length+' active':''}</span><span>{filtersOpen?'Hide':'Show'}</span></summary><div class="filter-groups" aria-label="Search filters">
    <section class="filter-group" aria-labelledby="media-filters-heading">
      <h2 id="media-filters-heading"><Images size={16}/>Media</h2>
      <div class="filter-chips">
        <button type="button" class:active={type==='all'} aria-pressed={type==='all'} onclick={()=>{type='all';void load();}}>All</button>
        <button type="button" class:active={type==='image'} aria-pressed={type==='image'} onclick={()=>{type='image';void load();}}><ImageIcon size={15}/>Photos</button>
        <button type="button" class:active={type==='video'} aria-pressed={type==='video'} onclick={()=>{type='video';void load();}}><Video size={15}/>Videos</button>
        <button type="button" class:active={type==='documents'} aria-pressed={type==='documents'} onclick={()=>{type='documents';void load();}}><FileText size={15}/>Documents</button>
      </div>
    </section>

    <section class="filter-group" aria-labelledby="status-filters-heading">
      <h2 id="status-filters-heading"><Star size={16}/>Status</h2>
      <div class="filter-chips"><button type="button" class:active={favourite} aria-pressed={favourite} onclick={()=>{favourite=!favourite;void load();}}><Star size={15} fill={favourite?'currentColor':'none'}/>Favourites</button></div>
    </section>

    <section class="filter-group" aria-labelledby="tag-filters-heading">
      <h2 id="tag-filters-heading"><Tag size={16}/>Tags</h2>
      <div class="filter-chips">
        <button type="button" class:active={!tag} aria-pressed={!tag} onclick={()=>{tag='';void load();}}>All tags</button>
        {#each tags as item (item.id)}<button type="button" class:active={tag===item.id} aria-pressed={tag===item.id} onclick={()=>{tag=tag===item.id?'':item.id;void load();}}>{item.name}</button>{/each}
        {#if !tags.length}<span class="filter-empty">No tags available in this scope.</span>{/if}
      </div>
    </section>

    <section class="filter-group" aria-labelledby="album-filters-heading">
      <h2 id="album-filters-heading"><Images size={16}/>Albums</h2>
      <div class="filter-chips">
        <button type="button" class:active={!album} aria-pressed={!album} onclick={()=>chooseAlbum('')}>All accessible albums</button>
        {#each albums as item (item.id)}<button type="button" class:active={album===item.id} aria-pressed={album===item.id} onclick={()=>chooseAlbum(album===item.id?'':item.id)}>{item.title}</button>{/each}
        {#if !albums.length}<span class="filter-empty">No accessible albums yet.</span>{/if}
      </div>
    </section>

    <section class="filter-group" aria-labelledby="people-filters-heading">
      <h2 id="people-filters-heading"><Users size={16}/>People</h2>
      <div class="filter-chips">
        <button type="button" class:active={!contributor} aria-pressed={!contributor} onclick={()=>{contributor='';void load();}}>Anyone</button>
        {#each members as member (member.id)}<button type="button" class:active={contributor===member.id} aria-pressed={contributor===member.id} onclick={()=>{contributor=contributor===member.id?'':member.id;void load();}}>{member.display_name||member.username}</button>{/each}
        {#if !members.length}<span class="filter-empty">Contributors appear after someone adds to an album.</span>{/if}
      </div>
    </section>

    <section class="filter-group date-filter-group" aria-labelledby="date-filters-heading">
      <h2 id="date-filters-heading"><CalendarDays size={16}/>Date</h2>
      <div class="filter-chips">
        <button type="button" class:active={dateMode==='any'} aria-pressed={dateMode==='any'} onclick={()=>chooseDate('any')}>Any date</button>
        <button type="button" class:active={dateMode==='day'} aria-pressed={dateMode==='day'} onclick={()=>chooseDate('day')}>A date</button>
        <button type="button" class:active={dateMode==='range'} aria-pressed={dateMode==='range'} onclick={()=>chooseDate('range')}>Date range</button>
      </div>
      {#if dateMode==='day'}<label class="date-input">Date<input type="date" bind:value={day} onchange={()=>void load()}/></label>{:else if dateMode==='range'}<div class="date-range"><label>From<input type="date" bind:value={from} onchange={()=>void load()}/></label><label>Through<input type="date" bind:value={to} onchange={()=>void load()}/></label></div>{/if}
    </section>
  </div>

  </details>
  {#if hasFilters}<div class="applied-filters" role="group" aria-label="Applied search filters">{#each appliedFilters as filter (filter.key)}<button type="button" class="applied-filter" aria-label={'Remove '+filter.label+' filter'} onclick={()=>removeFilter(filter.key)}><span>{filter.label}</span><X size={15} aria-hidden="true"/></button>{/each}<button type="button" class="reset-filters" onclick={reset}><RotateCcw size={15} aria-hidden="true"/>Clear filters</button></div>{/if}
  <p class="results-status" role="status" aria-live="polite">{queryError?'Update your search text to see results.':loading?'Searching your accessible library…':error?'Search could not finish.':results.length+' result'+(results.length===1?'':'s')+(nextCursor?' loaded · more available':'')}</p>
  {#if error}<p class="error" role="alert">{error}<button class="secondary" disabled={loading} onclick={async()=>{await load();if(mounted)queryInput?.focus();}}>Try again</button></p>{/if}
  {#if !loading&&!error&&!queryError&&!results.length}<div class="empty"><span class="empty-well"><Search size={26} aria-hidden="true"/></span><h2>No results found</h2><p>Try another search or adjust your filters.</p></div>{/if}
  {#if details}<section class="file-details" aria-labelledby="search-file-title"><div class="file-details-heading"><div><h2 id="search-file-title" bind:this={detailsHeading} tabindex="-1">{details.name}</h2><p>{bytes(details.size)} · {fileFormat(details)}</p></div><button class="secondary" onclick={closeDetails}>Close file details</button></div><div class="file-details-actions">{#if canDownload(details)}<a class="button primary" href={resource(endpoint(details)+'/download')} data-sveltekit-reload><Download size={18} aria-hidden="true"/>Download file</a>{/if}{#if details.album_id}<button class="secondary" onclick={()=>onAlbum(details.album_id)}><Images size={18} aria-hidden="true"/>Open album</button>{/if}</div>{#if details.album_id&&!canDownload(details)}<p>Downloads are disabled for this album.</p>{/if}<Tags entryId={details.id} albumId={details.album_id||''} canEdit={!details.album_id} canManage={!details.album_id}/></section>{/if}
  {#if loading&&!results.length}<ContentSkeleton mode="rows" label="Searching your library…"/>{:else}{#key resultsVersion}<div class="results">{#each resultGroups as group (group.key)}<section class="result-group" class:media-results={group.key==='media'} aria-labelledby={'search-group-'+group.key}><h2 id={'search-group-'+group.key}>{group.label}<span>{group.items.length}</span></h2><div class="result-items">{#each group.items as item (item.id)}<button class="search-result" onclick={event=>void open(item,event.currentTarget)}><i class="result-thumb" aria-hidden="true">{#if item.kind==='album'}<Images size={20}/>{:else if item.preview_kind==='video'}<Video size={20}/>{:else if item.preview_kind==='image'}<ImageIcon size={20}/>{:else}<File size={20}/>{/if}{#if item.kind!=='album'&&(item.preview_kind==='image'||item.preview_kind==='video')}<img src={resource(endpoint(item)+'/thumbnail')} alt="" loading="lazy" onerror={event=>(event.currentTarget as HTMLImageElement).remove()}/>{/if}</i><span><strong>{item.name}</strong><small>{item.kind==='album'?'Album':bytes(item.size)+(item.album_id?' · Shared album':'')+(item.created?' · Uploaded at '+relativeTime(item.created):'')}</small></span></button>{/each}</div></section>{/each}</div>{/key}{/if}
  {#if nextCursor}<button class="secondary search-more" disabled={loading} onclick={()=>load(true)}>Load more results</button>{/if}

</section>

{#if preview}<MediaViewer renamePath={!preview.album_id?'/entries/'+preview.id:''} onRenamed={(id,name)=>{if(preview?.id===id)preview.name=name;void load();}} entry={preview} allowDownload={canDownload(preview)} basePath={endpoint(preview)} tagEntryId={preview.id} tagAlbumId={preview.album_id||''} canTag={!preview.album_id} manageTags={!preview.album_id} onClose={()=>preview=null} onDelete={!preview.album_id?deletePreview:undefined}/>{/if}

<style>
  /* Harbour search: a pill field, shortcuts while it is empty, then results grouped by kind. */
  .search-library{display:grid;grid-template-columns:minmax(0,1fr);gap:18px}
  .search-form{display:flex;gap:10px;align-items:center}
  .search-query{display:flex;align-items:center;gap:10px;min-width:0;flex:1;margin:0;padding:0 6px 0 18px;border:1px solid var(--line);border-radius:var(--radius-pill);background:var(--surface);color:var(--muted)}
  .search-query:focus-within{border-color:var(--accent);box-shadow:0 0 0 3px color-mix(in srgb,var(--accent) 18%,transparent)}
  .search-query input{width:100%;min-width:0;min-height:52px;padding:0;border:0!important;background:transparent!important;box-shadow:none!important;outline:none;font-size:max(16px,1rem)}
  .search-query input::-webkit-search-cancel-button{display:none}
  .search-clear{display:grid;place-items:center;flex:none;width:44px;height:44px;min-height:44px;padding:0;border:0;border-radius:50%;background:transparent;color:var(--muted)}
  .search-clear:hover{background:var(--tint);color:var(--ink)}.search-clear:focus-visible{outline:3px solid var(--accent);outline-offset:-2px}
  .search-form .primary{min-height:52px;flex:0 0 auto;border-radius:var(--radius-pill);padding-inline:22px}
  .query-error{margin:0;color:var(--danger);font-size:.9375rem}
  .search-start{display:grid;grid-template-columns:minmax(0,1fr);gap:18px}
  .shortcut-heading{display:flex;align-items:center;justify-content:space-between;gap:12px;margin-bottom:10px}
  .search-shortcuts h2{margin:0;font-size:1.125rem;font-weight:650;letter-spacing:-.01em}
  .text-action{min-height:44px;padding:0 6px;border:0;background:transparent;color:var(--accent);font-weight:600}
  .shortcut-chips{display:flex;flex-wrap:wrap;gap:8px}
  .shortcut-chips button{display:inline-flex;align-items:center;gap:8px;max-width:100%;min-height:44px;padding:8px 16px;border:1px solid var(--line);border-radius:var(--radius-pill);background:var(--surface);color:var(--ink);font-size:.875rem;font-weight:600;text-align:left}
  .shortcut-chips button :global(svg){flex:none;color:var(--accent)}.shortcut-chips span{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
  .shortcut-chips button:hover{background:var(--tint);border-color:var(--tint)}
  .search-filters{border:0;border-radius:0;background:transparent}
  .search-filters summary{display:flex;align-items:center;justify-content:space-between;min-height:48px;padding:10px 18px;border:1px solid var(--line);border-radius:var(--radius-pill);background:var(--surface);cursor:pointer;font-size:.9375rem;font-weight:650;list-style:none}
  .search-filters summary::-webkit-details-marker{display:none}.search-filters summary>span:first-child{display:inline-flex;align-items:center;gap:8px}.search-filters summary>span:last-child{color:var(--accent);font-size:.875rem}
  .search-filters[open] summary{margin-bottom:12px}.search-filters summary:focus-visible{outline:3px solid var(--accent);outline-offset:2px}
  .filter-groups{display:grid;gap:0;border:1px solid var(--line);border-radius:var(--radius-card);background:var(--surface);overflow:hidden}
  .filter-group{display:grid;grid-template-columns:132px minmax(0,1fr);gap:14px;padding:16px 18px;border-top:1px solid var(--line)}.filter-group:first-child{border-top:0}
  .filter-group h2{display:flex;align-items:center;gap:7px;margin:8px 0 0;font-size:.8125rem;font-weight:650;color:var(--muted)}
  .filter-chips{display:flex;flex-wrap:wrap;gap:8px}
  .filter-chips button,.reset-filters{display:inline-flex;align-items:center;justify-content:center;gap:6px;min-height:36px;padding:7px 13px;border:1px solid var(--line);border-radius:var(--radius-pill);background:var(--surface);color:var(--muted);font-size:.8125rem;font-weight:600}
  .filter-chips button:hover,.filter-chips button:focus-visible{color:var(--ink);border-color:var(--control)}
  .filter-chips button.active{border-color:var(--tint);background:var(--tint);color:var(--accent)}
  .filter-empty{align-self:center;color:var(--muted);font-size:.8125rem}
  .date-filter-group{align-items:start}.date-input,.date-range{grid-column:2;display:flex;gap:10px;align-items:end}.date-input,.date-range label{min-width:145px;margin:0;color:var(--muted);font-size:.75rem}.date-input input,.date-range input{width:100%;min-height:40px;margin-top:6px;padding:7px 12px;border-radius:var(--radius-field)}
  .reset-filters{justify-self:start;color:var(--ink)}
  .applied-filters{display:flex;flex-wrap:wrap;align-items:center;gap:8px}
  .applied-filter{display:inline-flex;align-items:center;gap:8px;max-width:100%;min-height:44px;padding:8px 14px;border:0;border-radius:var(--radius-pill);background:var(--tint);color:var(--accent);font-size:.875rem;font-weight:600;text-align:left}
  .applied-filter span{min-width:0;overflow-wrap:anywhere}.applied-filter :global(svg){flex:none}.applied-filter:hover{background:color-mix(in srgb,var(--tint) 70%,var(--accent))}
  .results-status{margin:0;color:var(--muted);font-size:.8125rem;line-height:1.55}
  .empty{display:grid;justify-items:center;gap:6px;padding:28px 16px;text-align:center}.empty h2{margin:6px 0 0;font-size:1.125rem;font-weight:650}.empty p{margin:0;color:var(--muted)}
  .empty-well{display:grid;place-items:center;width:64px;height:64px;border-radius:22px;background:var(--tint);color:var(--accent)}
  .file-details{display:grid;gap:16px;padding:18px;border:1px solid var(--line);border-radius:var(--radius-card);background:var(--surface)}
  .file-details-heading{display:flex;align-items:start;justify-content:space-between;gap:16px}.file-details-heading>div{min-width:0}.file-details-heading h2{margin:0;font-size:1.375rem;font-weight:650;overflow-wrap:anywhere}.file-details p{margin:0;color:var(--muted);overflow-wrap:anywhere}.file-details-actions{display:flex;flex-wrap:wrap;gap:10px}
  .results{display:grid;gap:22px}
  /* Groups arrive with a short fade and lift; reduced motion keeps only the fade. */
  .result-group{animation:result-arrive var(--spring-space-duration) var(--spring-space) both}
  .result-group:nth-child(2){animation-delay:40ms}.result-group:nth-child(3){animation-delay:80ms}
  @keyframes result-arrive{from{opacity:0;transform:translateY(8px)}to{opacity:1;transform:none}}
  .result-group h2{display:flex;align-items:center;gap:8px;margin:0 0 10px;font-size:1.125rem;font-weight:650;letter-spacing:-.01em}
  .result-group h2 span{display:inline-grid;place-items:center;min-width:24px;height:24px;padding:0 7px;border-radius:var(--radius-pill);background:var(--tint);color:var(--accent);font-size:.75rem;font-weight:700}
  .result-items{display:grid;padding:6px;border:1px solid var(--line);border-radius:var(--radius-card);background:var(--surface)}
  .search-result{display:flex;align-items:center;justify-content:flex-start;gap:14px;min-height:64px;padding:8px 10px;border:0;border-radius:18px;background:transparent;color:var(--ink);text-align:left}
  .search-result:hover{background:var(--tint)}.search-result:focus-visible{outline:3px solid var(--accent);outline-offset:-3px}
  .search-result span{min-width:0}.search-result strong{display:block;overflow-wrap:anywhere;font-weight:600}.search-result small{display:block;margin-top:3px;color:var(--muted)}
  .result-thumb{position:relative;flex:0 0 48px;width:48px;height:48px;display:grid;place-items:center;border-radius:var(--radius-well);background:var(--tint);color:var(--accent);overflow:hidden}.result-thumb img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover}
  /* Photos and videos read as tiles, like Photos. */
  .media-results .result-items{grid-template-columns:repeat(auto-fill,minmax(132px,1fr));gap:10px;padding:0;border:0;background:transparent}
  .media-results .search-result{position:relative;display:grid;grid-template-columns:minmax(0,1fr);justify-content:stretch;align-content:start;gap:6px;min-height:0;padding:0;border-radius:var(--radius-tile)}
  .media-results .search-result:hover{background:transparent}.media-results .search-result:hover .result-thumb{opacity:.88}
  .media-results .result-thumb{width:100%;height:auto;aspect-ratio:1;flex:none;border-radius:var(--radius-tile)}
  .media-results .search-result strong{overflow:hidden;font-size:.8125rem;text-overflow:ellipsis;white-space:nowrap}.media-results .search-result small{display:none}
  .search-more{justify-self:center;border-radius:var(--radius-pill)}
  @media(max-width:720px){.search-start{gap:12px}.shortcut-heading{margin-bottom:6px}.shortcut-chips{flex-wrap:nowrap;margin:0 -16px;padding:0 16px 2px;overflow-x:auto;scrollbar-width:none;overscroll-behavior-x:contain}.shortcut-chips::-webkit-scrollbar{display:none}.shortcut-chips button{flex:none}.search-library{gap:16px}.search-form{align-items:stretch;flex-direction:column}.search-form .primary{width:100%}.filter-group{grid-template-columns:1fr;gap:10px;padding:15px}.filter-group h2{margin:0}.filter-chips button,.reset-filters{min-height:44px}.filter-empty{white-space:normal}.date-input,.date-range{grid-column:auto}.date-range{display:grid;grid-template-columns:repeat(2,minmax(0,1fr))}.date-range label{min-width:0}.file-details-heading{flex-direction:column}.media-results .result-items{grid-template-columns:repeat(3,minmax(0,1fr));gap:3px}.media-results .search-result strong{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap}}
  @media(pointer:coarse){.applied-filter,.applied-filters .reset-filters{min-height:48px}}
  @media(prefers-reduced-motion:reduce){.result-group{animation-name:result-fade;animation-duration:var(--spring-fade-fast-duration);animation-delay:0ms}@keyframes result-fade{from{opacity:0}to{opacity:1}}}
</style>
