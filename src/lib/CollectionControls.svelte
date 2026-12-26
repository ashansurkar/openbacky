<script lang="ts">
  import {onDestroy,onMount,tick,type Snippet} from 'svelte';
  import {SlidersHorizontal,X,Star,Archive,Tag,CalendarDays,Search,RotateCcw,Check,Users,FileType,Smartphone,ChevronDown} from '@lucide/svelte';
  import {api} from './api';
  import {uploaderColour,type AlbumUploader} from './album-uploaders';
  import Sheet from './shell/Sheet.svelte';
  import SegmentedControl from './SegmentedControl.svelte';
  import {isDateSort,type DateGrouping,type MediaSort,type SortDirection} from './media-presentation';
  import {fileTypeGroups,fileTypeLabel,readFileType,type FileTypeFilter,type FileTypeScope} from './file-type-filter';
  import {phoneShowChoices,phoneShows,type PhoneShow} from './phone-timeline';
  import './you-sections.css';

  export let sort:MediaSort='uploaded';
  export let direction:SortDirection='desc';
  export let grouping:DateGrouping='day';
  export let favourite=false;
  export let archived=false;
  export let tag='';
  export let from='';
  export let to='';
  export let captureDates=false,takenFrom='',takenTo='';
  export let name='';
  export let fileType:FileTypeFilter='';
  export let fileTypeScope:FileTypeScope|''='';
  /** Photos on the Android app: show items by where they live (this phone, openBacky or both). */
  export let showPhone=false;
  export let phoneShow:PhoneShow='all';
  /** A Show change filters what is loaded; it needs no new listing. */
  export let onPhoneShow:()=>void=()=>onChange('filter');
  /** Whether photos only on this phone (not backed up) join Photos; a choice saved on this device, not a filter. */
  export let phoneOnly=true;
  export let onPhoneOnly:(shown:boolean)=>void=()=>{};
  export let context:'media'|'files'|'albums'|'album'|'shares'='media';
  export let albumId='';
  export let doneLabel='Show results';
  export let showLayout=false;
  export let layoutControl:Snippet|undefined=undefined;
  /** Public and guest pages filter nothing beyond the media type, so they leave out the Filter section. */
  export let filters=true;
  export let tagsEnabled=true;
  export let tagsPath='';
  export let uploaders:AlbumUploader[]=[];
  export let uploadersEnabled=true;
  export let selectedUploaders:string[]=[];
  export let uploadersLoading=false;
  export let uploadersError='';
  export let showUploaderColours=false;
  export let onRetryUploaders:()=>void=()=>{};
  export let onUploaderColours:(value:boolean)=>void=()=>{};
  export let open=false;
  /** An album page's icon row: the trigger is an icon (labelled on wide screens) whose dot marks a changed view, and the page shows the media type chip itself. */
  export let compact=false;
  export let marked=false;
  /** Photos: the page's chips lead one row and the applied filters follow them; `actions` sit between that row and the trigger. */
  export let chips:Snippet|undefined=undefined;
  export let actions:Snippet|undefined=undefined;
  /** False where the page's own Favourites chip already shows that filter. */
  export let favouritePill=true;
  /** Leads the sheet's summary; Photos passes its item count, which phones leave out of the toolbar. */
  export let countLabel='';
  /** Extra trigger classes. Its closing copy (sheet-origin) leaves the page's ancestors, so its ::before needs its own class. */
  export let triggerClass='';
  export let onChange:(kind:'sort'|'group'|'filter')=>void=()=>{};
  /** Opens the scroll rail's Jump to a date; the way there for keyboards while the rail is hidden. */
  export let onJumpToDate:((origin:HTMLElement|null)=>void)|null=null;

  let tags:{id:string;name:string}[]=[],tagError='',nameTimer:ReturnType<typeof setTimeout>|undefined,focusUploaders=false,uploaderHeading:HTMLHeadingElement|undefined,tagRequest=0,trigger:HTMLButtonElement|null=null;
  $: filterCount=Number(favourite)+Number(context==='albums'&&archived)+Number(tagsEnabled&&!!tag)+Number(!!from||!!to)+Number(captureDates&&!!(takenFrom||takenTo))+Number(!!name.trim())+Number(!!fileTypeScope&&!!fileType)+Number(context==='album'&&selectedUploaders.length>0)+Number(showPhone&&phoneShow!=='all');
  $: pillCount=filterCount-Number(favourite&&!favouritePill);
  $: uploaderLabel=selectedUploaders.length===1?(uploaders.find(item=>item.key===selectedUploaders[0])?.name||'1 uploader'):selectedUploaders.length+' uploaders';
  $: mixedUploaders=!uploadersError&&uploaders.length>1;
  $: dateSort=isDateSort(sort);
  // An album of photos and videos chooses what to show; a hidden collection keeps the full file type list.
  $: showChoice=context==='album'&&fileTypeScope==='media';
  $: shown=fileTypeGroups.find(group=>group.options.some(([value])=>value===fileType))?.id;
  $: typeGroups=fileTypeGroups.filter(group=>fileTypeScope==='all'||group.scope===fileTypeScope||group.options.some(([value])=>value===fileType));
  // Sorting is two small choices: what to sort by, then which way. Only date sorts can be grouped.
  $: sortFields=(context==='shares'?[['updated','Last updated'],['created','Date created'],['name','Name']]:context==='albums'?[['uploaded','Date created'],['name','Name']]:[['created',context==='files'||fileTypeScope==='documents'?'File date':'Date taken'],['uploaded','Date added'],['name','Name'],['type','Type'],['size','Size']]) as [MediaSort,string][];
  // Albums store one creation time, so their content-date sort is the same field as Date created.
  $: shownField=context==='albums'&&sort==='created'?'uploaded':sort;
  $: fieldLabel=sortFields.find(([value])=>value===shownField)?.[1]||sortFields[0][1];
  $: orderOptions=(sort==='name'||sort==='type'?[['asc','A–Z'],['desc','Z–A']]:sort==='size'?[['desc','Largest first'],['asc','Smallest first']]:[['desc','Newest first'],['asc','Oldest first']]).map(([value,label])=>({value:value as SortDirection,label}));
  $: orderLabel=orderOptions.find(option=>option.value===direction)?.label||orderOptions[0].label;
  $: sortSummary=fieldLabel+', '+(/^[A-Z][a-z]/.test(orderLabel)?orderLabel.toLowerCase():orderLabel);
  $: groupSummary=dateSort&&grouping!=='none'?'By '+grouping:'';
  const groupOptions:[DateGrouping,string][]=[['none','None'],['day','Day'],['week','Week'],['month','Month'],['year','Year']];
  $: addedLabel=context==='shares'&&sort==='updated'?'Last updated':context==='shares'||context==='albums'?'Date created':'Date added';
  $: tagValue=tag?tags.find(item=>item.id===tag)?.name||'Tagged':tagError?'Unavailable':'All';
  async function loadTags(){const request=++tagRequest,id=albumId;try{const result=await api(tagsPath||'/organization/tags'+(id?'?album='+encodeURIComponent(id):''));if(request!==tagRequest||id!==albumId)return;tags=result.tags;tagError='';}catch{if(request===tagRequest&&id===albumId){tags=[];tagError='Tags could not be loaded.';}}}
  function show(uploader=false){focusUploaders=uploader;open=true;if(tagsEnabled)void loadTags();if(uploader)setTimeout(focusUploaderSection,80);}
  function focusUploaderSection(){if(!open||!focusUploaders)return;uploaderHeading?.focus({preventScroll:true});uploaderHeading?.scrollIntoView({block:'start'});}
  /** A name still being typed applies when the sheet closes, however it closes. */
  function flushName(){if(nameTimer){clearTimeout(nameTimer);nameTimer=undefined;onChange('filter');}}
  function close(){flushName();open=false;}
  async function jumpToDate(){close();await tick();onJumpToDate?.(trigger);}
  function changeSort(value:string){const [field,order]=value.split(':');sort=field as MediaSort;direction=order as SortDirection;if(!isDateSort(sort))grouping='none';onChange('sort');}
  /** A new field starts in its natural order (newest, A–Z, largest); moving between the two dates keeps the order. */
  function chooseField(field:MediaSort){if(field===shownField)return;changeSort(field+':'+(isDateSort(field)&&dateSort?direction:field==='name'||field==='type'?'asc':'desc'));}
  /** Choosing the order already in place changes nothing, so it neither refetches nor clears a selection. */
  function chooseOrder(value:SortDirection){if(value!==direction)changeSort(sort+':'+value);}
  function rangeText(start:string,end:string){return start&&end?start+' – '+end:start?'from '+start:'until '+end;}
  function rangeValue(start:string,end:string){if(!start&&!end)return'Any time';const text=rangeText(start,end);return text[0].toUpperCase()+text.slice(1);}
  function changeName(value:string){name=value;clearTimeout(nameTimer);nameTimer=setTimeout(()=>{nameTimer=undefined;onChange('filter');},250);}
  function reset(event:MouseEvent){clearTimeout(nameTimer);nameTimer=undefined;favourite=false;archived=false;tag='';from='';to='';takenFrom='';takenTo='';name='';fileType='';selectedUploaders=[];phoneShow='all';onChange('filter');(event.currentTarget as HTMLElement).parentElement?.querySelector<HTMLElement>('.done-button')?.focus({preventScroll:true});}
  function clearFilter(field:'name'|'favourite'|'archived'|'tag'|'date'|'taken'|'uploader'|'fileType'|'phone'){if(field==='phone'){phoneShow='all';onPhoneShow();return;}else if(field==='name'){clearTimeout(nameTimer);nameTimer=undefined;name='';}else if(field==='favourite')favourite=false;else if(field==='archived')archived=false;else if(field==='tag')tag='';else if(field==='uploader')selectedUploaders=[];else if(field==='fileType')fileType='';else if(field==='taken'){takenFrom='';takenTo='';}else{from='';to='';}onChange('filter');}
  function toggleUploader(key:string){selectedUploaders=selectedUploaders.includes(key)?selectedUploaders.filter(value=>value!==key):[...selectedUploaders,key].sort();onChange('filter');}
  function pickerName(item:AlbumUploader){return item.kind==='guest'?'Guests':item.name;}
  function duplicateName(item:AlbumUploader){return item.kind==='account'&&!!item.username&&uploaders.some(other=>other.key!==item.key&&other.name===item.name);}
  onMount(()=>{if(tag&&tagsEnabled)void loadTags();});
  onDestroy(()=>{tagRequest++;clearTimeout(nameTimer);});
</script>

<div class="collection-controls">
  {#if chips}<div class="chip-row">{@render chips()}{#if pillCount}<div class="applied-filters" role="group" aria-label="Active filters">{@render applied()}</div>{/if}</div>{/if}
  {@render actions?.()}
  <button bind:this={trigger} class={'controls-trigger collection-action '+triggerClass} class:compact class:filtered={filterCount>0} type="button" aria-label="View options" title={compact?(marked?'View options (changed)':'View options'):'Sort, group and filter'} aria-haspopup="dialog" aria-expanded={open} onclick={()=>show()}>
    <SlidersHorizontal size={18} aria-hidden="true"/><span class="controls-label">View options</span>{#if compact}{#if marked}<span class="view-dot" aria-hidden="true"></span>{/if}{:else if filterCount}<span class="filter-count" aria-label={filterCount+' active filters'}>{filterCount}</span>{/if}
  </button>
  {#if !chips&&pillCount}<div class="active-filters" aria-label="Active filters">{@render applied()}</div>{/if}
</div>

{#snippet applied()}
    {#if showPhone&&phoneShow!=='all'}<button class="active-filter" aria-label={'Remove '+phoneShows.find(([value])=>value===phoneShow)?.[1]+' filter'} onclick={()=>clearFilter('phone')}><Smartphone size={14} aria-hidden="true"/><span>{phoneShows.find(([value])=>value===phoneShow)?.[1]}</span><X size={14} aria-hidden="true"/></button>{/if}
    {#if name.trim()}<button class="active-filter" aria-label="Remove name filter" title={name} onclick={()=>clearFilter('name')}><span>Name: {name}</span><X size={14}/></button>{/if}
    {#if favourite&&favouritePill}<button class="active-filter" aria-label="Remove favourites filter" onclick={()=>clearFilter('favourite')}><Star size={14}/><span>Favourites</span><X size={14}/></button>{/if}
    {#if context==='albums'&&archived}<button class="active-filter" aria-label="Remove archived filter" onclick={()=>clearFilter('archived')}><Archive size={14}/><span>Archived</span><X size={14}/></button>{/if}
    {#if tagsEnabled&&tag}<button class="active-filter" aria-label="Remove tag filter" onclick={()=>clearFilter('tag')}><Tag size={14}/><span>{tags.find(item=>item.id===tag)?.name||'Tagged'}</span><X size={14}/></button>{/if}
    {#if captureDates&&(takenFrom||takenTo)}<button class="active-filter" aria-label="Remove date taken filter" onclick={()=>clearFilter('taken')}><CalendarDays size={14}/><span>Taken {rangeText(takenFrom,takenTo)}</span><X size={14}/></button>{/if}
    {#if from||to}<button class="active-filter" aria-label={captureDates?'Remove date added filter':'Remove date filter'} onclick={()=>clearFilter('date')}><CalendarDays size={14}/><span>{captureDates?'Added ':''}{rangeText(from,to)}</span><X size={14}/></button>{/if}
    {#if fileTypeScope&&fileType&&!(compact&&showChoice)}<button class="active-filter" aria-label="Remove file type filter" onclick={()=>clearFilter('fileType')}><FileType size={14} aria-hidden="true"/><span>{fileTypeLabel(fileType)}</span><X size={14} aria-hidden="true"/></button>{/if}
    {#if context==='album'&&selectedUploaders.length}<button class="active-filter" aria-label="Remove uploader filter" onclick={()=>clearFilter('uploader')}><Users size={14}/><span>Uploaded by: {uploaderLabel}</span><X size={14}/></button>{/if}
{/snippet}

<Sheet bind:open title="View options" description={[countLabel,sortSummary,groupSummary].filter(Boolean).join(' · ')} origin={trigger} className="view-options-sheet" closeLabel="Close view options" onClose={flushName}>
  <div class="controls-body">
        {#if showChoice}<section class="control-section"><h3 id="show-choice-title">Show</h3><div class="group-choices show-choices" role="group" aria-labelledby="show-choice-title">{#each [['','All'],['photos','Photos'],['videos','Videos']] as [value,label] (value)}{@const chosen=(shown||'')===value}<button type="button" class:chosen aria-pressed={chosen} onclick={()=>{fileType=value==='photos'?'image':value==='videos'?'video':'';onChange('filter');}}>{label}</button>{/each}</div></section>{/if}
        {#if showPhone}<section class="control-section"><h3 id="phone-show-title">Show</h3><div class="group-choices" role="group" aria-labelledby="phone-show-title">{#each phoneShowChoices(phoneOnly) as [value,label] (value)}<button type="button" class:chosen={phoneShow===value} aria-pressed={phoneShow===value} onclick={()=>{phoneShow=value;onPhoneShow();}}>{label}</button>{/each}</div><label class="you-switch-row phone-only"><span><strong>Include photos only on this phone</strong><small>These are not backed up yet.</small></span><input class="you-switch" type="checkbox" role="switch" checked={phoneOnly} onchange={event=>onPhoneOnly(event.currentTarget.checked)}/></label><p class="section-hint">{phoneOnly?'Photos on this phone appear with your openBacky photos when sorted by date taken, newest first.':'Photos that are not backed up stay in your phone’s gallery.'}</p></section>{/if}
        {#if showLayout}<section class="control-section"><h3>Layout</h3>{@render layoutControl?.()}</section>{/if}
        {#if context==='album'&&uploadersEnabled}<section class="control-section uploader-section" aria-labelledby="uploader-section-title">
          <h3 id="uploader-section-title" tabindex="-1" bind:this={uploaderHeading}>Uploaded by</h3>
          <div class="uploader-choices" role="group" aria-label="Uploader filter">
            <button type="button" class:chosen={!selectedUploaders.length} aria-pressed={!selectedUploaders.length} onclick={()=>clearFilter('uploader')}><span class="uploader-name">All uploaders</span>{#if !selectedUploaders.length}<Check size={17}/>{/if}</button>
            {#if !uploadersError}{#each uploaders as item (item.key)}<button type="button" class:chosen={selectedUploaders.includes(item.key)} aria-pressed={selectedUploaders.includes(item.key)} disabled={!selectedUploaders.includes(item.key)&&selectedUploaders.length>=50} onclick={()=>toggleUploader(item.key)}>
              <span class="uploader-avatar" aria-hidden="true"><span>{item.initials}</span>{#if item.avatar_id&&item.avatar_version}<img src={'/api/avatars/'+encodeURIComponent(item.avatar_id)+'?v='+item.avatar_version} alt="" onerror={event=>event.currentTarget.remove()}/>{/if}</span>
              <span class="uploader-name">{pickerName(item)}{#if duplicateName(item)}<small>@{item.username}</small>{/if}</span>
              {#if showUploaderColours&&mixedUploaders}<span class="uploader-dot" style:background={uploaderColour(item.key)} aria-hidden="true"></span>{/if}
              {#if selectedUploaders.includes(item.key)}<Check size={17}/>{/if}
            </button>{/each}{/if}
          </div>
          {#if uploadersLoading}<p class="section-hint" role="status">Loading uploaders...</p>{:else if uploadersError}<p class="section-hint" role="status">Uploaders could not be loaded. <button class="uploader-retry" type="button" onclick={onRetryUploaders}>Retry uploaders</button></p>{:else if !uploaders.length}<p class="section-hint">No uploaders to filter yet.</p>{/if}
          {#if selectedUploaders.length}<button class="uploader-clear" type="button" onclick={()=>clearFilter('uploader')}><X size={14}/>Clear uploader filter</button>{/if}
          <label class="uploader-colours"><input type="checkbox" checked={showUploaderColours} onchange={event=>{showUploaderColours=event.currentTarget.checked;onUploaderColours(showUploaderColours);}}/>Show uploader colours</label>
          <p class="section-hint">Names identify uploaders. Optional colour cues appear only in albums with multiple uploaders.</p>
        </section>{/if}
        <section class="control-section sort-section">
          <div class="section-head"><h3 id="sort-field-title">Sort by</h3>{#if onJumpToDate&&dateSort}<button type="button" class="jump-to-date" aria-haspopup="dialog" onclick={jumpToDate}><CalendarDays size={16} aria-hidden="true"/>Jump to a date</button>{/if}</div>
          <div class="group-choices sort-fields" role="group" aria-labelledby="sort-field-title">{#each sortFields as [value,label] (value)}<button type="button" class:chosen={shownField===value} aria-pressed={shownField===value} onclick={()=>chooseField(value)}>{label}</button>{/each}</div>
          <SegmentedControl label="Sort order" options={orderOptions} value={direction} onChange={chooseOrder}/>
          {#if dateSort}<div class="group-row"><h4 id="group-by-title">Group by</h4><div class="group-choices" role="group" aria-labelledby="group-by-title">{#each groupOptions as [value,label] (value)}<button type="button" class:chosen={grouping===value} aria-pressed={grouping===value} onclick={()=>{grouping=value;onChange('group');}}>{label}</button>{/each}</div></div>{/if}
        </section>
        {#if filters}<section class="control-section"><h3>Filter</h3><label class="name-field"><Search size={16} aria-hidden="true"/><input type="search" aria-label="Filter by name" placeholder="Name contains…" maxlength="200" value={name} oninput={event=>changeName(event.currentTarget.value)}/></label>
          <div class="filter-rows">
            <div class="filter-row quick-filters"><button type="button" class="filter-chip" class:chosen={favourite} aria-pressed={favourite} onclick={()=>{favourite=!favourite;onChange('filter');}}><Star size={15} fill={favourite?'currentColor':'none'} aria-hidden="true"/>Favourites</button>{#if context==='albums'}<button type="button" class="filter-chip" class:chosen={archived} aria-pressed={archived} onclick={()=>{archived=!archived;onChange('filter');}}><Archive size={15} aria-hidden="true"/>Archived</button>{/if}</div>
            {#if fileTypeScope&&!showChoice}<label class="filter-row">
              <span class="row-label"><FileType size={18} aria-hidden="true"/>File types</span>
              <select name="fileType" class:set={!!fileType} value={fileType} onchange={event=>{fileType=readFileType(event.currentTarget.value);onChange('filter');}}>
                <option value="">All</option>
                {#each typeGroups as group (group.id)}<optgroup label={group.label}>{#each group.options as [value,label] (value)}<option {value}>{label}</option>{/each}</optgroup>{/each}
              </select>
            </label>{/if}
            {#if tagsEnabled}<details class="filter-row"><summary><span class="row-label"><Tag size={18} aria-hidden="true"/>Tags</span><span class="row-value" class:set={!!tag}>{tagValue}</span><ChevronDown class="row-chevron" size={18} aria-hidden="true"/></summary>
              <div class="row-body tag-choices" role="group" aria-label="Tags"><button type="button" class="filter-chip" class:chosen={!tag} aria-pressed={!tag} onclick={()=>{tag='';onChange('filter');}}>All tags</button>{#each tags as item (item.id)}<button type="button" class="filter-chip" class:chosen={tag===item.id} aria-pressed={tag===item.id} onclick={()=>{tag=tag===item.id?'':item.id;onChange('filter');}}>{item.name}</button>{/each}</div>
            </details>{#if tagError}<p class="section-hint row-error" role="status">{tagError}</p>{/if}{/if}
            {#if captureDates}<details class="filter-row"><summary><span class="row-label"><CalendarDays size={18} aria-hidden="true"/>Date taken</span><span class="row-value" class:set={!!(takenFrom||takenTo)}>{rangeValue(takenFrom,takenTo)}</span><ChevronDown class="row-chevron" size={18} aria-hidden="true"/></summary>
              <fieldset class="row-body date-fields" aria-label="Date taken"><label>From<input name="takenFrom" type="date" value={takenFrom} max={takenTo||undefined} onchange={event=>{takenFrom=event.currentTarget.value;onChange('filter');}}/></label><label>To<input name="takenTo" type="date" value={takenTo} min={takenFrom||undefined} onchange={event=>{takenTo=event.currentTarget.value;onChange('filter');}}/></label></fieldset>
            </details>{/if}
            <details class="filter-row"><summary><span class="row-label"><CalendarDays size={18} aria-hidden="true"/>{addedLabel}</span><span class="row-value" class:set={!!(from||to)}>{rangeValue(from,to)}</span><ChevronDown class="row-chevron" size={18} aria-hidden="true"/></summary>
              <fieldset class="row-body date-fields" aria-label={addedLabel}><label>From<input name="from" type="date" value={from} max={to||undefined} onchange={event=>{from=event.currentTarget.value;onChange('filter');}}/></label><label>To<input name="to" type="date" value={to} min={from||undefined} onchange={event=>{to=event.currentTarget.value;onChange('filter');}}/></label></fieldset>
            </details>
          </div>
        </section>{/if}
      </div>
  <footer class="controls-footer"><button type="button" class="clear-button" disabled={!filterCount} onclick={reset}><RotateCcw size={15}/>Clear filters</button><button type="button" class="primary done-button" onclick={close}>{doneLabel}</button></footer>
</Sheet>

<style>
  .collection-controls{display:flex;align-items:center;flex-wrap:wrap;gap:8px;min-width:0}
  .filter-count{display:grid;place-items:center;min-width:19px;height:19px;padding:0 4px;border-radius:50%;background:var(--selection);color:var(--accent);font-size:12px;font-weight:600}
  .active-filters{display:flex;flex-basis:100%;flex-wrap:wrap;gap:8px;min-width:0}
  .chip-row{display:flex;flex-wrap:wrap;align-items:center;gap:8px;min-width:0}
  .applied-filters{display:flex;flex-wrap:inherit;gap:8px;min-width:0}
  .active-filter{display:inline-flex;align-items:center;gap:6px;max-width:100%;min-height:44px;padding:6px 10px;border:1px solid var(--line);border-radius:20px;background:var(--selection);color:var(--accent);font-size:13px}
  .active-filter span{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.active-filter :global(svg){flex:none}
  .controls-body{padding:0}
  /* The album icon row: a 44px circle on phones (its face inside the 48px touch box), labelled beside the icon on wide screens. The dot is an apricot mark with an ink ring, never text. */
  .controls-trigger.compact{position:relative;isolation:isolate;display:inline-grid;place-items:center;width:var(--hit);height:var(--hit);min-height:var(--hit);padding:0;border:0;border-radius:50%;background:transparent;box-shadow:none;color:var(--ink)}
  .controls-trigger.compact::before{content:'';position:absolute;inset:0;z-index:-1;border-radius:50%;background:var(--surface);box-shadow:0 0 0 1px var(--line)}
  .controls-trigger.compact>:global(svg){color:inherit}
  .controls-trigger.compact .controls-label{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap}
  .view-dot{position:absolute;top:7px;right:7px;width:10px;height:10px;border-radius:50%;background:var(--signal);box-shadow:0 0 0 2px var(--shade)}
  .controls-trigger.compact[aria-expanded=true]::before{background:var(--selection)}
  @media(pointer:coarse){.controls-trigger.compact::before{inset:2px}.view-dot{top:9px;right:9px}}
  /* Compact phones paint the album row's --icon-btn circle inside the --hit box. */
  @media(max-width:720px){.controls-trigger.compact::before{inset:calc((var(--hit) - var(--icon-btn)) / 2)}}
  @media(width > 720px){.controls-trigger.compact{display:inline-flex;gap:8px;width:auto;padding:0 16px 0 14px;border-radius:var(--radius-pill);font-size:.875rem;font-weight:650}.controls-trigger.compact::before{border-radius:var(--radius-pill)}.controls-trigger.compact .controls-label{position:static;width:auto;height:auto;clip-path:none}.view-dot{top:6px;right:auto;left:28px}}
  @media(forced-colors:active){.controls-trigger.compact::before{border:1px solid ButtonText}.view-dot{background:Highlight;box-shadow:none}}
  .control-section{padding:20px 0;border-bottom:1px solid var(--line)}.control-section:last-child{border:0}.control-section h3{margin:0 0 14px;font-size:16px;font-weight:600}
  .section-head{display:flex;align-items:center;justify-content:space-between;gap:12px;margin-bottom:14px}.section-head h3{margin:0}
  .jump-to-date{display:inline-flex;align-items:center;gap:6px;min-height:44px;margin-right:-8px;padding:0 8px;border:0;border-radius:var(--radius-pill);background:transparent;color:var(--accent);font-size:var(--type-small);font-weight:600;white-space:nowrap}
  .jump-to-date:hover{background:var(--surface-raised)}
  .sort-fields{margin-bottom:12px}
  .group-row{margin-top:18px}.group-row h4{margin:0 0 10px;color:var(--muted);font-size:var(--type-small);font-weight:600}
  .group-choices,.tag-choices{display:flex;flex-wrap:wrap;gap:8px}
  .phone-only{margin-top:8px;padding-inline:0}
  .group-choices button,.filter-chip{display:inline-flex;align-items:center;gap:6px;min-height:44px;padding:8px 12px;border:1px solid var(--line);border-radius:24px;background:transparent;color:var(--muted);font-size:var(--type-small);font-weight:500}
  .group-choices button:hover,.filter-chip:hover,.uploader-choices button:hover{background:var(--surface-raised)}
  .group-choices button.chosen,.filter-chip.chosen,.uploader-choices button.chosen{border-color:var(--accent);background:var(--selection);color:var(--accent)}
  .section-hint{margin:0 0 12px;color:var(--muted);font-size:13px;line-height:1.5}
  .name-field{display:flex;align-items:center;gap:8px;min-height:46px;margin-bottom:4px;padding:0 12px;border:1px solid var(--control);border-radius:8px;color:var(--muted)}
  .name-field input{flex:1;min-width:0;min-height:44px;padding:0;border:0!important;background:transparent!important;box-shadow:none!important;font-size:14px}
  /* Less-used filters are one line each: a name, the current value, and the control behind it. */
  .filter-row{display:block;min-width:0}.filter-row~.filter-row{border-top:1px solid var(--line)}.row-error{margin:-6px 0 10px}
  div.filter-row,label.filter-row,.filter-row>summary{display:flex;align-items:center;flex-wrap:wrap;gap:4px 12px;min-height:52px;padding:4px 0}
  .filter-row>summary{flex-wrap:nowrap;cursor:pointer;list-style:none;border-radius:8px}.filter-row>summary::-webkit-details-marker{display:none}
  .row-label{display:inline-flex;align-items:center;gap:10px;color:var(--ink);font-size:.9375rem;font-weight:550;white-space:nowrap}.row-label :global(svg){flex:none;color:var(--muted)}
  .row-value{flex:1;min-width:0;overflow:hidden;color:var(--muted);text-align:right;text-overflow:ellipsis;white-space:nowrap;font-size:var(--type-small)}
  .row-value.set,.filter-row select.set{color:var(--accent);font-weight:600}
  .filter-row :global(.row-chevron){flex:none;color:var(--muted)}.filter-row[open] :global(.row-chevron){transform:rotate(180deg)}
  /* Favourites and Archived are self-describing toggles, so they lead the rows without a label. */
  div.quick-filters{gap:8px;padding:6px 0 10px}
  /* The type menu reads like the other rows' values: quiet until hovered, accent once a type is chosen. */
  .filter-row select{flex:0 1 auto;width:auto;min-width:0;max-width:62%;min-height:48px;height:48px;margin:0 -4px 0 auto;padding:0 4px 0 10px;border-color:transparent!important;background-color:transparent!important;color:var(--muted)!important;text-align:right;text-align-last:right;font-size:var(--type-small)}
  .filter-row select:hover{background-color:var(--surface-raised)!important}.filter-row select.set{color:var(--accent)!important}
  .row-body{padding:2px 0 16px}
  fieldset{border:0;padding:0;margin:0;min-width:0}
  .date-fields{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px}.date-fields label{display:grid;gap:6px;color:var(--muted);font-size:13px}.date-fields input{width:100%;min-width:0;min-height:44px;padding:8px;font-size:14px}
  .uploader-choices{display:grid;gap:8px}.uploader-choices button{display:flex;align-items:center;gap:10px;width:100%;min-height:44px;padding:8px 10px;border:1px solid var(--line);border-radius:10px;background:transparent;color:var(--ink);text-align:left;font-size:var(--type-small)}
  .uploader-choices button :global(svg){flex:none}.uploader-avatar{position:relative;display:grid;place-items:center;flex:0 0 30px;height:30px;overflow:hidden;border-radius:50%;background:var(--surface-raised);color:var(--muted);font-size:12px;font-weight:600}.uploader-avatar img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover}
  .uploader-name{flex:1;min-width:0;overflow-wrap:anywhere}.uploader-name small{display:block;margin-top:2px;color:var(--muted);font-size:12px}.uploader-dot{flex:none;width:7px;height:7px;border-radius:50%}
  .uploader-clear,.uploader-retry{display:inline-flex;align-items:center;gap:6px;min-height:44px;padding:6px 0;color:var(--accent);font-size:var(--type-small)}.uploader-retry{text-decoration:underline}
  .uploader-colours{display:flex;align-items:center;gap:10px;min-height:44px;margin:12px 0;color:var(--ink);font-size:var(--type-small)}.uploader-colours input{margin:0}.uploader-section h3:focus{outline:0}
  .controls-footer{position:sticky;bottom:calc(-20px - var(--safe-bottom));z-index:1;display:flex;align-items:center;justify-content:space-between;gap:12px;margin:0 -20px calc(-20px - var(--safe-bottom));padding:14px 20px calc(14px + var(--safe-bottom));border-top:1px solid var(--line);background:var(--surface)}
  .clear-button{display:inline-flex;align-items:center;gap:8px;min-height:44px;color:var(--accent);font-size:var(--type-small)}.clear-button:disabled{opacity:.45}.done-button{font-size:var(--type-small)}
  .active-filter:focus-visible,:global(.view-options-sheet) :is(button,input,select,summary):focus-visible{outline:2px solid var(--accent);outline-offset:2px}
  @media(prefers-reduced-motion:no-preference){.filter-row :global(.row-chevron){transition:transform var(--motion-fast,.14s) ease}}
  @media(prefers-reduced-motion:reduce){.control-section,.filter-count{transition:none;animation:none}}
</style>
