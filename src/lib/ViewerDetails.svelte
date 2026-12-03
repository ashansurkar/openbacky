<script lang="ts">
  import {HardDrive,Users,Image as ImageIcon,Crop,Tag,Upload,Info,Pencil,RefreshCw,Link2,Images,ChevronDown} from '@lucide/svelte';
  import {bytes,resource,type Entry} from './api';
  import {cappedList,relativeTime} from './media-presentation';
  import MediaMetadata from './MediaMetadata.svelte';
  import Tags from './Tags.svelte';
  type Access={route:string;source:{id:string;name:string}|null;permission:string|null;expiresAt:number|null;allowDownload:boolean};
  type Audience={albums:{id:string;title:string}[];inOtherAlbums:boolean;people:{id:string;name:string;username:string|null;access:Access[]}[];guests:{email:string;access:Access[]}[];links:({id:string}&Access)[]};
  export let entry:Partial<Omit<Entry,'preview_kind'|'kind'>>&{name:string;size:number;preview_kind?:string|null;kind?:string|null};
  export let kind:string|null|undefined;
  export let media:any=null;
  export let heading='';
  export let open=false;
  export let spaceId='';
  /** Owner-only audience lookup; empty skips it and the section stays hidden. */
  export let audienceId='';
  export let onRename:(()=>void)|undefined=undefined;
  export let onShare:(()=>void)|undefined=undefined;
  export let allowDownload=true;
  export let showingOriginal=false;
  export let showingPhoneOriginal=false;
  export let phoneOnly=false;
  export let originalLoading=false;
  /** The original's decoded size once it is on screen, such as "4000 × 3000". */
  export let originalPixels='';
  export let onToggleOriginal:(()=>void)|undefined=undefined;
  export let onAdjust:(()=>void)|undefined=undefined;
  export let onRevert:(()=>void)|undefined=undefined;
  export let reverting=false;
  export let focalError='';
  export let tagEntryId='';
  export let tagAlbumId='';
  export let canTag=true;
  export let manageTags=true;
  export let canRetryPreview=false;
  export let retrying=false;
  export let onRetry:(()=>void)|undefined=undefined;
  export let errors:string[]=[];

  let audience:Audience|null=null,audienceState:''|'loading'|'ready'|'hidden'='',audienceKey='',audienceRequest=0;
  $: if(open&&audienceId&&audienceId!==audienceKey)void loadAudience(audienceId);
  $: if(!audienceId&&audienceKey){audienceKey='';audience=null;audienceState='';}
  async function loadAudience(id:string){
    audienceKey=id;audience=null;audienceState='loading';const request=++audienceRequest;
    try{
      const response=await fetch(resource('/entries/'+encodeURIComponent(id)+'/audience',spaceId),{cache:'no-store'});
      if(request!==audienceRequest)return;
      // Only the owner may see this; anything else simply leaves the section out.
      if(!response.ok){audienceState='hidden';return;}
      audience=await response.json();if(request===audienceRequest)audienceState='ready';
    }catch{if(request===audienceRequest)audienceState='hidden';}
  }
  const permissions:Record<string,string>={VIEW:'Can view',CONTRIBUTE:'Can add',MANAGE:'Can manage'};
  function via(access:Access){
    const name=access.source?.name;
    if(access.route==='direct')return'Shared directly';
    if(access.route==='folder')return'Through the folder '+(name||'above it');
    if(access.route==='collection'||access.route==='collection-member')return'Through a shared selection';
    return'Through the album '+(name||'');
  }
  const expiry=(at:number|null)=>at?' · until '+new Date(at).toLocaleDateString(undefined,{day:'numeric',month:'short',year:'numeric'}):'';
  $: people=audience?.people||[];
  $: guests=audience?.guests||[];
  $: links=audience?.links||[];
  $: albums=audience?.albums||[];
  // The In albums list shows four and an "and N more" toggle that reveals the rest. The toggle
  // stays in place (Show fewer), so keyboard focus never falls to the page.
  let albumsExpanded=false;
  $: audienceKey,albumsExpanded=false;
  $: albumList=cappedList(albums,4,albumsExpanded);
  $: hiddenAlbums=cappedList(albums,4).more;
  $: shared=people.length+guests.length+links.length;
  $: summary=!audience?'':shared?[people.length?people.length+(people.length===1?' person':' people'):'',guests.length?guests.length+(guests.length===1?' guest':' guests'):'',links.length?links.length+(links.length===1?' link':' links'):''].filter(Boolean).join(', ')+' besides you.':albums.length||audience.inOtherAlbums?'Only you. It’s in albums no one else can see.':'Only you. It’s in no shared album or link.';
  $: width=media?.width||entry.media_width;
  $: height=media?.height||entry.media_height;
  $: duration=media?.durationMs||entry.duration_ms;
  $: type=(entry.mime||media?.mime||'').split('/')[1]?.split(/[;+]/)[0]?.toUpperCase()||(kind||'File').toUpperCase();
  $: savedIn=typeof media?.libraryPath==='string'?media.libraryPath.split(' / ').slice(0,-1).map((part:string,index:number)=>index===0&&part==='OpenBacky'?'openBacky storage':part).join(' / '):'';
  $: uploaded=entry.created||media?.created||0;
  const clock=(ms:number)=>{const seconds=Math.round(ms/1000);return Math.floor(seconds/60)+':'+String(seconds%60).padStart(2,'0');};
</script>

<div class="viewer-details">
  <div class="details-heading">
    <h3 id="details-title" tabindex="-1" data-sheet-focus>{heading}</h3>
    <p class="details-name"><span>{entry.name}</span>{#if onRename}<button class="details-rename" aria-label="Rename file" onclick={onRename}><Pencil size={15}/></button>{/if}</p>
  </div>
  <p class="details-facts" aria-label="File facts"><span aria-label="Size">{bytes(entry.size||0)}</span>{#if width&&height}<span aria-label="Dimensions">{width} × {height}</span>{#if kind==='image'}<span>{(width*height/1000000).toFixed(1)} MP</span>{/if}{/if}{#if duration}<span aria-label="Length">{clock(duration)}</span>{/if}<span>{type}</span></p>
  {#each errors.filter(Boolean) as message}<p class="error" role="alert">{message}</p>{/each}

  {#if savedIn}<div class="details-row"><span class="details-icon"><HardDrive size={18}/></span><div><b>Saved in</b><small>{savedIn}</small></div></div>{/if}

  {#if audienceId&&audienceState!=='hidden'}<section class="details-row details-audience" aria-label="Who can see it" aria-busy={audienceState==='loading'}><span class="details-icon"><Users size={18}/></span><div>
    <b>Who can see it</b>
    {#if audienceState==='loading'||!audience}<small>Checking who can see it…</small>{:else}
      <small>{summary}</small>
      {#if people.length||guests.length}<ul class="audience-list">
        {#each people as person (person.id)}<li><strong>{person.name}</strong>{#each person.access as access}<small>{via(access)} · {permissions[access.permission||'']||'Can view'}{expiry(access.expiresAt)}</small>{/each}</li>{/each}
        {#each guests as guest (guest.email)}<li><strong>{guest.email}</strong>{#each guest.access as access}<small>Guest · {via(access)}{expiry(access.expiresAt)}</small>{/each}</li>{/each}
      </ul>{/if}
      {#if links.length}<p class="audience-links"><Link2 size={15}/>{links.length===1?'Anyone with a link':'Anyone with one of '+links.length+' links'}: {[...new Set(links.map(via))].join('; ').toLowerCase()}.</p>{/if}
      {#if albums.length||audience.inOtherAlbums}<div class="audience-albums" role="group" aria-label="In albums"><b><Images size={15}/>In albums</b>{#if albums.length}<p>{#each albumList.shown as album (album.id)}<span>{album.title}</span>{/each}{#if hiddenAlbums}<button type="button" class="audience-albums-more" aria-expanded={albumsExpanded} onclick={()=>albumsExpanded=!albumsExpanded}>{albumsExpanded?'Show fewer':`and ${hiddenAlbums} more`}</button>{/if}</p>{/if}{#if audience.inOtherAlbums}<small>Also in an album someone else owns.</small>{/if}</div>{/if}
    {/if}
  </div>{#if onShare}<button class="details-action" onclick={onShare}>Share</button>{/if}</section>{/if}

  {#if kind==='image'&&(allowDownload||phoneOnly)}<div class="details-row"><span class="details-icon"><ImageIcon size={18}/></span><div><b>{showingOriginal?'Showing the original':'Showing a preview'}</b><small>{showingPhoneOriginal?'Loaded at '+originalPixels+' from this phone.':phoneOnly?'Device preview':showingOriginal?(originalPixels?'Loaded at '+originalPixels+', the full file as it was uploaded.':'The full file as it was uploaded.'):'The original is kept in full and loads on request.'}</small></div>{#if onToggleOriginal}<button class="details-action" data-quality-toggle aria-busy={originalLoading} disabled={originalLoading} onclick={onToggleOriginal}>{showingOriginal?'Preview':'Original'}</button>{/if}</div>{/if}

  {#if onAdjust}<div class="details-row viewer-thumbnail-actions" role="group" aria-label="Thumbnail settings"><span class="details-icon"><Crop size={18}/></span><div><b>Thumbnail</b><small>{entry.focal_manual?'Custom framing. Revert returns to automatic framing.':'Choose which part of the photo appears in grids.'}</small>{#if focalError}<p class="error" role="alert">{focalError}</p>{/if}</div><span class="details-actions"><button class="details-action" onclick={onAdjust}>Custom thumbnail</button>{#if entry.focal_manual&&onRevert}<button class="details-action" disabled={reverting} onclick={onRevert}>{reverting?'Reverting…':'Revert thumbnail'}</button>{/if}</span></div>{/if}

  {#if tagEntryId}<div class="details-row viewer-tags"><span class="details-icon"><Tag size={18}/></span><div><Tags entryId={tagEntryId} albumId={tagAlbumId} canEdit={canTag} canManage={manageTags}/></div></div>{/if}

  {#if !phoneOnly}<div class="details-row gallery-metadata"><span class="details-icon"><Upload size={18}/></span><div><b>Uploaded</b><small class="uploaded">{uploaded?new Date(uploaded).toLocaleString(undefined,{dateStyle:'long',timeStyle:'short'})+' · '+relativeTime(uploaded):'Upload time unavailable'}</small>{#if entry.uploader}<small class="uploader">Uploaded by {entry.uploader.name}{#if entry.uploader.username} @{entry.uploader.username}{/if}</small>{/if}</div></div>{/if}

  <details class="details-row details-technical"><summary><span class="details-icon"><Info size={18}/></span><span><b>Technical details</b><small>Type, dimensions, codec and preview status</small></span><ChevronDown size={18}/></summary>
    <MediaMetadata {entry} {media}/>
    {#if canRetryPreview&&onRetry}<button class="details-action" disabled={retrying} onclick={onRetry}><RefreshCw size={15}/>{retrying?'Queuing…':'Retry preview'}</button>{/if}
  </details>
  <!-- V2 adds the album item discussion panel here (docs/V2_PLAN.md, Phase 2). -->
</div>
