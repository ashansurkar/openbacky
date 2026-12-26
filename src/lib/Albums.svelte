<script lang="ts" module>
  // The listed album a card opened, so the album page can draw its cover at once while
  // the page remounts, letting the card morph into it. The list instance sees the new id
  // before it unmounts, so the handoff is kept until another album or the list is shown.
  let handoff:any=null;
</script>

<script lang="ts">
  import EventManager from "./EventManager.svelte";
  import PullToRefresh from '$lib/PullToRefresh.svelte';
  import {api,allPages,bytes,trashEntry,type Connector,type Entry,type User} from './api';
  import {randomUuid} from './diagnostic-id';
  import {Layers,Plus,Images,Image as ImageIcon,ArrowLeft,Trash2,X,Check,SquareDashed,SquareCheck,Star,Users,Pencil,Archive,ArchiveRestore,ChevronDown,MoreHorizontal,Upload,Copy,Share2,Video,CalendarDays,FileText,Download,ImageUp,ImagePlus} from '@lucide/svelte';
  import AlbumFilmCover from './AlbumFilmCover.svelte';
  import {highlightAddress,watchAlbumCovers,type FilmCover} from './album-film-covers';
  import Thumbnail from './Thumbnail.svelte';
  import CollectionUpload from './CollectionUpload.svelte';
  import {uploadCardToAlbum} from './card/card-upload';
  import DestinationTree,{type DestinationFolder} from './DestinationTree.svelte';
  import {rememberRecentDestination} from './upload-preference';
  import MediaCard from './MediaCard.svelte';
  import BulkActionBar from './BulkActionBar.svelte';
  import GroupSelectionCheckbox from './GroupSelectionCheckbox.svelte';
  import MobileTimeline from './MobileTimeline.svelte';
  import VirtualPhotoGrid from './VirtualPhotoGrid.svelte';
  import {virtualGridThreshold,type GridNavigation} from './photo-grid-layout';
  import {seekMediaDate} from './media-date-navigation';
  import {dragSelection,toggleSectionSelection} from './section-selection';
  import {tileAt} from './drag-select';
  import MediaViewer from './MediaViewer.svelte';
  import CollectionControls from './CollectionControls.svelte';
  import {addCollectionFilters} from './collection-query';
  import type {AlbumUploader} from './album-uploaders';
  import {albumViewChanged,readAlbumViewState,type AlbumViewState} from './album-view-state';
  import {groupEntries,relativeTime,openDatePicker,type DateGroup,type DateGrouping,type MediaSort,type SortDirection} from './media-presentation';
  import BusyRing from './BusyRing.svelte';
  import ContentSkeleton from './ContentSkeleton.svelte';
  import {receivedEntry} from './received';
  import {downloadFiles,remainingItems} from './collection-downloads';
  import ShareDownloadActions from './ShareDownloadActions.svelte';
  import ShareSaveCopy from './ShareSaveCopy.svelte';
  import {onDestroy,onMount,tick} from 'svelte';
  import {sharedTransition} from './animation';
  import {albumCountLine,albumHeroCover,type AlbumHeroCover} from './album-hero';
  import {fileTypeLabel} from './file-type-filter';
  import type {Snippet} from 'svelte';
  import AppDialog from './AppDialog.svelte';
  import Sheet from './shell/Sheet.svelte';
  import ShareSheet from './ShareSheet.svelte';
  import AlbumAddSheet from './AlbumAddSheet.svelte';
  import AddToAlbumSheet from './AddToAlbumSheet.svelte';
  import AlbumLibraryPicker from './AlbumLibraryPicker.svelte';
  import {albumAddPlan} from './album-add';
  import {isNativeSyncAvailable,listenNativeSyncStatus} from './native-sync';
  import {registerBackLayer} from './native-back-navigation';
  import PhoneAlbums from './PhoneAlbums.svelte';

  type Album={received_share_id?:string;received_permission?:string;shared_by?:string;id:string;owner:string;title:string;created:number;updated?:number;archived?:number;item_count?:number;cover_entry_id?:string|null;cover_kind?:'image'|'video'|'pdf'|null;cover_focal_x?:number|null;cover_focal_y?:number|null;cover_focal_manual?:boolean;permission?:'OWNER'|'VIEW'|'CONTRIBUTE'|'MANAGE';allow_download?:boolean;upload_connector_id?:string|null;upload_location_name?:string;upload_parent_id?:string|null;upload_parent_name?:string|null;hidden?:number|boolean};
  type AccessPerson={id:string;display_name:string|null;username:string|null;avatar_version:number;initials?:string;guest?:boolean};
  type AccessSummary={household:AccessPerson[];accounts:AccessPerson[];householdCount?:number;accountCount?:number;emailCount:number;linkCount:number;requestCount?:number};

  export let user:User;
  export let shareId='';
  export let onPhotoSaved:(entry:Entry)=>void=()=>{};
  export let onCardToLibrary:((file:File)=>Promise<string>)|undefined=undefined;
  export let onAlbumUploadFinished:()=>void=()=>{};
  export let onBatch:(batch:any)=>void=()=>{};
  /** Reveal in Files from the viewer: only your own files, whose folder the album listing includes. */
  export let onReveal:((entry:Entry)=>void)|undefined=undefined;
  let savingItems:Entry[]|null=null,downloading=false,shareSelecting=false,timeline:MobileTimeline|undefined;
  function itemPath(id:string,action:string){return shareId?'/received/'+shareId+'/'+action+'?entry='+encodeURIComponent(id):'/albums/'+albumId+'/items/'+id+'/'+action;}
  async function downloadShared(items:Entry[],quality:'fhd'|'original',all=false){if(downloading||!album?.allow_download)return;downloading=true;error='';try{if(all)items=(await remainingItems('/api/received/'+shareId+'?'+albumParams(),entries,nextCursor)).map(receivedEntry);await downloadFiles(items,quality,item=>'/api'+itemPath(item.id,'download'));}catch(reason){error=(reason as Error).message;}finally{downloading=false;}}
  export let hosted=false;
  export let listState:AlbumViewState=readAlbumViewState(new URLSearchParams());
  export let mediaState:AlbumViewState=readAlbumViewState(new URLSearchParams(),true);
  export let onViewChange:()=>void=()=>{};
  export let onCanAdd:(value:boolean)=>void=()=>{};
  /** The library picker is full page, so the shell hides its bottom bar meanwhile. */
  export let onPicking:(value:boolean)=>void=()=>{};
  export let showPageHeading=true;
  /** The page header shows the title, the count line, the people and, as its hero background, the cover. */
  export let onHeading:(heading:{id:string;title:string;cover:AlbumHeroCover|null;film?:FilmCover;detail:string;people:Snippet|null}|null)=>void=()=>{};
  export let onSeries:(()=>void)|undefined=undefined;
  export let albumId:string|null=null;
  export let createRequest=0;
  export let addRequest=0;
  export let openAccessOnLoad=false;
  export let accessWay:'household'|'external'|'link'='household';
  export let onAccessOpened:()=>void=()=>{};
  export let onOpen:(id:string|null)=>void;
  /** Android app: opens a phone album (a phone media folder). */
  export let onPhoneAlbum:((folder:string)=>void)|null=null;
  export let onOpenReceived:(id:string)=>void=()=>{};
  /** The mosaic card morphs into the album page: the cover becomes the header's hero background. */
  function openListedAlbum(item:Album,card?:HTMLElement|null){
    if(item.received_share_id){onOpenReceived(item.received_share_id);return;}
    const cover=card?.querySelector<HTMLElement>('.album-card-cover');handoff=item;
    sharedTransition(async()=>{onOpen(item.id);await tick();},{direction:'forward',from:{'album-cover':cover},to:()=>({'album-cover':document.querySelector('.album-hero-cover')}),root:document.querySelector('.albums-workspace'),spring:'space-slow',timeout:900});
  }
  export let notify:(message:string)=>void;

  let albums:Album[]=[],album:Album|null=null,entries:Entry[]=[],files:Entry[]=[],accessOpened=false,nextCursor:string|null=null,handledCreateRequest=createRequest;
  let selectedAlbums=new Set<string>(),selectingAlbums=false,moreError='';
  let selectedMedia=new Set<string>(),pendingRemoval:Entry[]=[],pendingCopy:Entry|null=null,copyName='',preview:Entry|null=null,loading=true,busy=false,error='',modal:''|'create'|'edit'|'destination'|'save-copy'|'delete'|'remove'='',title='',ratioTimer:ReturnType<typeof setTimeout>|undefined,handledAddRequest=addRequest;
  let eventCollectionOpen=false;
  let shareWay:'household'|'external'|'link'='household',shareOpen=false,addOpen=false,moreOpen=false,picking=false,adding=false,addOrigin:HTMLElement|null=null,shareOrigin:HTMLElement|null=null,moreOrigin:HTMLElement|null=null;
  let connectors:Connector[]=[],destinationFolders:DestinationFolder[]=[],destinationValue='',destinationPath='',destinationLoading=false,destinationReady=false,accessSummary:AccessSummary|null=null,contributors:AccessPerson[]=[],contributorCount=0;
  let uploaders:AlbumUploader[]=[],selectedUploaders:string[]=[],uploadersLoading=false,uploadersError='',albumContext='',uploaderRequest=0,selectingMedia=false,controlsOpen=false,peopleOpen=false,listingError='';
  $: canAdd=!!album&&!album.archived&&(album.permission==='OWNER'||album.permission==='CONTRIBUTE'||album.permission==='MANAGE'||album.owner===user.id);
  $: onCanAdd(canAdd);
  // A card made in an album joins the album when the person can add to it (the same upload target as
  // Add to album: the received share for an album shared with them, otherwise the album). In their own albums it otherwise goes to their Photos; an album shared with them
  // offers cards only when they can add to it. The viewer also requires that the photo may be downloaded.
  async function albumCard(file:File){
    const current=album;
    if(current&&canAdd){
      await uploadCardToAlbum(file,shareId?{albumShareId:shareId}:{albumId:current.id});
      loadedKey='';await loadAlbum(current.id,false);return 'Card added to '+current.title+'.';
    }
    if(onCardToLibrary)return onCardToLibrary(file);
    throw Error('Cards cannot be saved from this album.');
  }
  $: cardHandler=album&&(canAdd||onCardToLibrary)?albumCard:undefined;
  $: onPicking(picking&&!!albumId);
  $: showUploaderIdentity=!album?.hidden&&(!shareId||album?.permission==='CONTRIBUTE'||album?.permission==='MANAGE');
  $: canDelete=album?.permission==='OWNER'||album?.owner===user.id;
  $: canManage=!shareId&&(canDelete||album?.permission==='MANAGE');
  $: canOpenAccess=!shareId&&(canManage||!!album&&!shareId&&user.role==='ADMIN'&&['VIEW','CONTRIBUTE','MANAGE'].includes(album.permission||''));
  $: if(createRequest>handledCreateRequest){handledCreateRequest=createRequest;createDialog();}
  $: if(addRequest>handledAddRequest){handledAddRequest=addRequest;if(album&&canAdd&&!album.archived){error='';addOrigin=null;addOpen=true;}}

  $: {resetAlbumContext(user.id,albumId,shareId);if(albumId||listState||mediaState||selectedUploaders)void (albumId?loadAlbum(albumId,!album):loadAlbums());}
  // After the reset above, which assigns album inside a function: a handed-off card draws the hero in the same update.
  $: onHeading(albumId&&album?.id===albumId?{id:album.id,title:album.title,cover:albumHeroCover(album,id=>itemPath(id,'thumbnail')),film:filmCovers.get(album.id),detail:albumCountLine({count:mediaCount,more:!!nextCursor&&!album.item_count,received:!!shareId,sharedBy:album.shared_by,own:ownAlbum(album),contributors:contributorCount}),people:contributors.length?albumPeople:null}:null);
  // The way (Household or Link) is copied before onAccessOpened resets the page's request.
  $: if(openAccessOnLoad&&!accessOpened&&!loading&&album&&album.id===albumId&&canOpenAccess){accessOpened=true;const way=accessWay;onAccessOpened();openAccess(null,way);}
  let filmCovers=new Map<string,FilmCover>(),watchingCovers='',stopCovers=()=>{};
  function syncCovers(key:string,ids:string[]){
    if(key===watchingCovers)return;
    stopCovers();watchingCovers=key;filmCovers=new Map();
    if(ids.length)stopCovers=watchAlbumCovers(ids,updated=>filmCovers=updated);
  }
  // Your albums and albums shared with you: the server returns a highlight only where you may watch it.
  $: coverIds=(albumId?(album?.id===albumId?[album]:[]):albums)
    .filter(item=>!item.archived&&!item.hidden).map(item=>item.id);
  $: syncCovers(user.id+':'+coverIds.join(','),coverIds);
  onDestroy(()=>stopCovers());
  let loadedKey='',uploadNotice={album:'',text:''};
  onMount(()=>{if(!isNativeSyncAvailable())return;let completed=-1;return listenNativeSyncStatus(status=>{const complete=status.counts.complete;if(completed>=0&&complete>completed&&album&&album.id===albumId){loadedKey='';void loadAlbum(album.id,false);if(!canDelete)onAlbumUploadFinished();}completed=complete;});});
  let listingRequest=0;
  const isMedia=(entry:Entry)=>entry.preview_kind==='image'||entry.preview_kind==='video';
  function listingParams(archived=listState.archived,cursor=''){return addCollectionFilters(new URLSearchParams({sort:listState.sort,direction:listState.direction,...(archived?{archived:'1'}:{}),...(cursor?{cursor}:{})}),{name:listState.name,tag:listState.tag,favourite:listState.favourite,from:listState.from,to:listState.to});}
  function albumParams(cursor=''){return addCollectionFilters(new URLSearchParams({sort:mediaState.sort,direction:mediaState.direction,...(mediaState.fileType==='image'||mediaState.fileType==='video'?{type:mediaState.fileType}:{}),...(cursor?{cursor}:{})}),mediaState,{takenOffsets:true});}
  // Filtering by person dims other people's photos instead of hiding them, so the album keeps its shape.
  $: dimmedUploaders=new Set(selectedUploaders);
  function resetMediaSelection(){selectedMedia=new Set();selectingMedia=false;shareSelecting=false;}
  function resetAlbumContext(account:string,id:string|null,share:string){
    const context=account+':'+(id||'')+':'+share;if(context===albumContext)return;
    albumContext=context;listingRequest++;uploaderRequest++;loadedKey='';album=id&&!share&&handoff?.id===id?handoff:null;if(handoff?.id!==id)handoff=null;entries=[];files=[];albums=[];preview=null;savingItems=null;pendingCopy=null;pendingRemoval=[];nextCursor=null;selectedUploaders=[];uploaders=[];uploadersError='';uploadersLoading=false;controlsOpen=false;peopleOpen=false;resetMediaSelection();accessSummary=null;contributors=[];contributorCount=0;selectedAlbums=new Set();selectingAlbums=false;connectors=[];destinationFolders=[];destinationReady=false;shareOpen=false;addOpen=false;moreOpen=false;picking=false;modal='';accessOpened=false;loading=true;moreError='';listingError='';clearTimeout(ratioTimer);
  }
  function lostAlbumAccess(reason:unknown){return[401,403,404].includes((reason as {status?:number})?.status||0);}
  function clearAlbumAccess(){shareOpen=false;addOpen=false;picking=false;album=null;entries=[];files=[];preview=null;savingItems=null;pendingCopy=null;pendingRemoval=[];modal='';controlsOpen=false;peopleOpen=false;resetMediaSelection();uploaders=[];uploadersError='';uploadersLoading=false;uploaderRequest++;accessSummary=null;contributors=[];contributorCount=0;nextCursor=null;clearTimeout(ratioTimer);}
  async function loadUploaders(id:string,listing=listingRequest){
    if(albumId!==id)return;const request=++uploaderRequest,account=user.id;uploadersLoading=true;uploadersError='';
    try{const result:{uploaders:AlbumUploader[]}=await api(shareId?'/received/'+shareId+'/uploaders':'/albums/'+id+'/uploaders');if(request!==uploaderRequest||listing!==listingRequest||account!==user.id||albumId!==id)return;uploaders=result.uploaders;}
    catch(reason){if(request!==uploaderRequest||listing!==listingRequest||account!==user.id||albumId!==id)return;uploaders=[];uploadersError=(reason as Error).message;if(lostAlbumAccess(reason)){listingRequest++;clearAlbumAccess();loading=false;error=(reason as Error).message;}}
    finally{if(request===uploaderRequest&&listing===listingRequest&&account===user.id)uploadersLoading=false;}
  }
  async function refreshAlbums(){
    loadedKey='';
    if(albumId)await loadAlbum(albumId,false);
    else await loadAlbums();
  }
  async function loadAlbums(archived=listState.archived){const key='list:'+listingParams(archived);if(loadedKey===key)return;const request=++listingRequest;loadedKey=key;selectedAlbums=new Set();loading=true;error='';moreError='';try{const result=await api('/albums?'+listingParams(archived));if(request!==listingRequest)return;albums=result.albums;nextCursor=result.nextCursor;}catch(reason){if(request===listingRequest)error=(reason as Error).message;}finally{if(request===listingRequest)loading=false;}}
  async function loadAlbum(id:string,showSpinner=true){
    const key=user.id+':'+shareId+':'+id+':'+albumParams();if(loadedKey===key)return;const request=++listingRequest,account=user.id;loadedKey=key;selectedAlbums=new Set();resetMediaSelection();nextCursor=null;clearTimeout(ratioTimer);if(showSpinner)loading=true;error='';listingError='';moreError='';void loadUploaders(id,request);
    try{const result=await api((shareId?'/received/'+shareId:'/albums/'+id)+'?'+albumParams());if(request!==listingRequest||account!==user.id||albumId!==id)return;
      if(shareId){if(result.type!=='album'||result.id!==id)throw Object.assign(Error('This shared album is unavailable.'),{status:404});result.album=result.album||{id:result.id,owner:'',title:result.name,permission:result.permission,allow_download:result.allowDownload,created:0,hidden:!!result.hidden};result.entries=result.entries.map(receivedEntry);}
      album=result.album;accessSummary=result.accessSummary||null;contributors=result.contributors||[];contributorCount=result.contributorCount||contributors.length;entries=result.entries.filter(isMedia);files=album?.hidden?result.entries.filter((entry:Entry)=>!isMedia(entry)):[];nextCursor=result.nextCursor;preview=preview?entries.find(entry=>entry.id===preview?.id)||null:null;void refreshRatios(id);
    }catch(reason){if(request===listingRequest&&account===user.id){if(lostAlbumAccess(reason)){listingRequest++;clearAlbumAccess();loading=false;}listingError=(reason as Error).message;error=listingError;}}
    finally{if(request===listingRequest&&account===user.id)loading=false;}
  }
  async function refreshRatios(id:string,attempt=0){clearTimeout(ratioTimer);const request=listingRequest,account=user.id,pending=entries.filter(entry=>!entry.media_width||!entry.media_height);if(!pending.length||attempt>=40||albumId!==id)return;await Promise.all(pending.map(async entry=>{try{const media=await api(itemPath(entry.id,'media'));if(request===listingRequest&&account===user.id&&media.width&&media.height){entry.media_width=media.width;entry.media_height=media.height;}}catch{/* The thumbnail status remains the visible fallback. */}}));if(request!==listingRequest||account!==user.id||albumId!==id)return;entries=[...entries];if(entries.some(entry=>!entry.media_width||!entry.media_height))ratioTimer=setTimeout(()=>void refreshRatios(id,attempt+1),3000);}
  async function loadMore(){if(!nextCursor||busy)return;const request=listingRequest,account=user.id;busy=true;moreError='';try{if(albumId){const result=await api((shareId?'/received/'+shareId:'/albums/'+albumId)+'?'+albumParams(nextCursor));if(request!==listingRequest||account!==user.id)return;if(shareId){album=result.album||{...album!,permission:result.permission,allow_download:result.allowDownload};result.entries=result.entries.map(receivedEntry);}else if(result.album)album=result.album;entries=[...entries,...result.entries.filter(isMedia)];if(album?.hidden)files=[...files,...result.entries.filter((entry:Entry)=>!isMedia(entry))];nextCursor=result.nextCursor;}else{const result=await api('/albums?'+listingParams(listState.archived,nextCursor));if(request!==listingRequest||account!==user.id)return;albums=[...albums,...result.albums];nextCursor=result.nextCursor;}}catch(reason){if(request===listingRequest&&account===user.id){if(albumId&&lostAlbumAccess(reason)){listingRequest++;clearAlbumAccess();error=(reason as Error).message;}else moreError=(reason as Error).message;}}finally{busy=false;}}
  async function changeControls(detail:boolean,kind:'sort'|'group'|'filter'='filter'){if(detail&&kind!=='group')resetMediaSelection();else if(!detail)selectedAlbums=new Set();await tick();onViewChange();}
  function clearMediaFilters(){mediaState.fileType='';mediaState.favourite=false;mediaState.tag='';mediaState.from='';mediaState.to='';mediaState.takenFrom='';mediaState.takenTo='';mediaState.name='';selectedUploaders=[];void changeControls(true);}
  let peopleTrigger:HTMLButtonElement;
  function togglePerson(key:string){selectedUploaders=selectedUploaders.includes(key)?selectedUploaders.filter(value=>value!==key):[...selectedUploaders,key].sort();void changeControls(true);}
  function closePeople(event:KeyboardEvent){if(event.key!=='Escape'||!peopleOpen||event.defaultPrevented||modal||preview||moreOpen||shareOpen||addOpen||controlsOpen||(event.target as HTMLElement)?.closest?.('[role="dialog"],.dropdown-panel'))return;event.preventDefault();event.stopPropagation();peopleOpen=false;peopleTrigger?.focus();}
  function clearUploaderFilter(){selectedUploaders=[];void changeControls(true);}
  function createDialog(){title='';error='';modal='create';}
  let coverEntryId:string|null=null,coverOptions:Entry[]=[],coverCursor:string|null=null,coverLoading=false,coverError='',coverRequest=0;
  async function loadCoverOptions(more=false){
    if(!album||coverLoading)return;const id=album.id,request=++coverRequest,cursor=more?coverCursor:null;coverLoading=true;coverError='';
    try{const result=await api('/albums/'+id+'?sort=uploaded&direction=desc'+(cursor?'&cursor='+encodeURIComponent(cursor):''));if(request!==coverRequest||albumId!==id||modal!=='edit')return;const choices=(result.entries as Entry[]).filter(isMedia);coverOptions=more?[...coverOptions,...choices.filter(item=>!coverOptions.some(existing=>existing.id===item.id))]:choices;coverCursor=result.nextCursor;}
    catch(reason){if(request===coverRequest&&modal==='edit')coverError=(reason as Error).message;}
    finally{if(request===coverRequest)coverLoading=false;}
  }
  function editDialog(){if(!album)return;title=album.title;coverEntryId=album.cover_entry_id||null;coverOptions=[];coverCursor=null;coverRequest++;coverLoading=false;coverError='';error='';modal='edit';void loadCoverOptions();}
  async function destinationDialog(){if(!album)return;addOpen=false;destinationValue=album.upload_parent_id||'root:'+(album.upload_connector_id||'managed');destinationFolders=[];error='';destinationLoading=canDelete;destinationReady=!canDelete;modal='destination';if(!canDelete)return;try{const [locations,folders]=await Promise.all([allPages('/connectors','connectors'),allPages('/folders?connector=all','folders')]);connectors=locations;destinationFolders=folders;destinationReady=true;}catch(reason){error=(reason as Error).message;}finally{destinationLoading=false;}}
  function createdDestinationFolder(folder:DestinationFolder){destinationFolders=[...destinationFolders,folder];}
  async function prepareUpload(){if(!album||!destinationReady)return;if(!canDelete)return;rememberRecentDestination(destinationValue);const current=album.upload_parent_id||'root:'+(album.upload_connector_id||'managed');if(destinationValue===current)return;const folder=destinationFolders.find(item=>item.id===destinationValue),location=folder?(folder.connector_id||'managed'):(destinationValue.startsWith('root:')?destinationValue.slice(5):null);if(!location)throw Error('Choose an upload destination.');const result=await api('/albums/'+album.id,'PATCH',{uploadConnectorId:location==='managed'?null:location,uploadParentId:folder?.id||null});album=result.album;}
  async function create(event:SubmitEvent){event.preventDefault();busy=true;error='';try{const result=await api('/albums','POST',{title});modal='';notify('Album created.');onOpen(result.album.id);}catch(reason){error=(reason as Error).message;}finally{busy=false;}}
  async function saveAlbum(event:SubmitEvent){event.preventDefault();if(!album)return;busy=true;error='';try{const result=await api('/albums/'+album.id,'PATCH',{title,...(coverEntryId!==(album.cover_entry_id||null)?{coverEntryId}:{})});album=result.album;modal='';notify('Album details updated.');}catch(reason){error=(reason as Error).message;}finally{busy=false;}}
  async function keepAsAlbum(){if(!album)return;const id=album.id,account=user.id;busy=true;error='';try{const result=await api('/albums/'+id,'PATCH',{hidden:false});if(account!==user.id||albumId!==id)return;album=result.album;loadedKey='';await loadAlbum(id,false);notify('Kept as an album. It now appears in Albums.');}catch(reason){if(account===user.id&&albumId===id)error=(reason as Error).message;}finally{busy=false;}}
  async function setCover(entry:Entry|null){if(!album)return;busy=true;error='';try{const result=await api('/albums/'+album.id,'PATCH',{coverEntryId:entry?.id||null});album=result.album;notify(entry?'Album cover updated.':'Automatic album cover restored.');}catch(reason){error=(reason as Error).message;}finally{busy=false;}}
  async function setArchived(archived:boolean){if(!album)return;busy=true;error='';try{await api('/albums/'+album.id,'PATCH',{archived});notify(archived?'Album archived.':'Album restored.');listState.archived=archived;await tick();onViewChange();loadedKey='';onOpen(null);}catch(reason){error=(reason as Error).message;}finally{busy=false;}}
  function openAdd(){if(!canAdd)return;addOpen=false;picking=true;}
  /** Adds the picked photos and stays on the album, which reloads to show them. */
  // Photos go in one at a time, so the picker counts them ("Adding 3 of 12…") and stays open until the
  // album has reloaded with them; closing first would land on the old album with nothing moving.
  // A reload that finds access gone clears the album and shows that error alone, not a success beside it.
  let addProgress={done:0,total:0};
  async function addSelected(items:Entry[]){if(!album||!items.length)return;const id=album.id,account=user.id,notificationBatchId=randomUuid(),{media}=albumAddPlan(items);let added=0,message='',finished=false;adding=true;addProgress={done:0,total:media.length};error='';try{for(const entry of media){if(account!==user.id||albumId!==id)return;await api((shareId?'/received/'+shareId:'/albums/'+id)+'/items','POST',{entryId:entry.id,notificationBatchId});added++;addProgress={done:added,total:media.length};}finished=true;}catch(reason){message=(reason as Error).message;}finally{if(account===user.id&&albumId===id){if(added){loadedKey='';await loadAlbum(id,false);}if(finished&&account===user.id&&albumId===id&&album?.id===id){picking=false;notify(added===1?'1 photo added. Nothing was copied.':added+' photos added. Nothing was copied.');}if(message){error=message;notify(message);}}adding=false;}}
  function openAccess(origin:HTMLElement|null=null,way:typeof shareWay='household'){if(!album)return;shareWay=way;shareOrigin=origin;moreOpen=false;shareOpen=true;}
  async function openSaveCopy(entry:Entry){if(!album)return;preview=null;pendingCopy=entry;copyName=entry.name;destinationValue='root:managed';destinationReady=false;destinationLoading=true;destinationFolders=[];modal='save-copy';error='';try{const [locations,folders]=await Promise.all([allPages('/connectors','connectors'),allPages('/folders?connector=all','folders')]);connectors=locations;destinationFolders=folders;destinationReady=true;}catch(reason){error=(reason as Error).message;}finally{destinationLoading=false;}}
  async function saveAlbumCopy(){if(!album||!pendingCopy||!destinationReady||!copyName.trim())return;const folder=destinationFolders.find(item=>item.id===destinationValue),location=folder?(folder.connector_id||'managed'):(destinationValue.startsWith('root:')?destinationValue.slice(5):null);if(!location){error='Choose a destination folder.';return;}busy=true;error='';try{await api('/albums/'+album.id+'/items/'+pendingCopy.id+'/copy','POST',{parent:folder?.id||null,connectorId:location==='managed'?null:location,name:copyName.trim()});rememberRecentDestination(destinationValue);modal='';notify('Copy saved to your Library.');pendingCopy=null;}catch(reason){error=(reason as Error).message;}finally{busy=false;}}

  function contributorName(person:AccessPerson){return person.display_name||person.username||(person.guest?'Guest '+person.initials:'Contributor');}
  function toggleAlbumSelection(entry:Entry){if(!album||busy||!((shareId&&album.allow_download)||canRemove(entry)&&!album.archived))return;if(!shareId)selectingMedia=true;const next=new Set(selectedMedia);if(next.has(entry.id))next.delete(entry.id);else if(!shareId||next.size<100)next.add(entry.id);else notify('You can select up to 100 files. Deselect a file to choose another.');selectedMedia=next;}
  function toggleAlbumGroup(items:Entry[]){const ids=albumGroupIds(items);if(!ids.length||busy)return;if(!shareId)selectingMedia=true;const result=toggleSectionSelection(selectedMedia,ids,shareId?100:undefined);selectedMedia=result.selected;if(result.limited)notify('You can select up to 100 files.');}
  // Drag across tiles to select: from where the drag started to the tile under the finger, in display order.
  let dragAnchor='',dragBase=new Set<string>();
  function albumDragSelect(phase:'start'|'move'|'end',entry:Entry,point:{x:number;y:number}){
    const order=albumGroupIds(groupedEntries.flatMap(group=>group.entries));
    if(phase==='start'){if(busy||!order.includes(entry.id))return;dragAnchor=entry.id;dragBase=new Set(selectedMedia);dragBase.delete(entry.id);if(!shareId)selectingMedia=true;}
    if(!dragAnchor)return;
    if(phase==='end'){dragAnchor='';return;}
    const over=tileAt(point,'.media-card[data-entry-id]')?.dataset.entryId;
    const result=dragSelection(dragBase,order,dragAnchor,over&&order.includes(over)?over:dragAnchor,shareId?100:undefined);
    selectedMedia=result.selected;if(result.limited)notify('You can select up to 100 files. Deselect a file to choose another.');
  }
  function requestRemove(items:Entry[]){pendingRemoval=items;error='';modal='remove';}
  async function removeSelected(){
    if(!album||!pendingRemoval.length||album.archived)return;const id=album.id,account=user.id,share=shareId,removed=new Set<string>();busy=true;error='';
    try{for(const entry of pendingRemoval){if(account!==user.id||albumId!==id)return;if(!canRemove(entry))continue;await api(share?'/received/'+share+'/items/'+entry.id:'/albums/'+id+'/items/'+entry.id,'DELETE');removed.add(entry.id);}
      if(account!==user.id||albumId!==id)return;modal='';notify(share?'Removed your contributions from this album. Files already in your Library stay there.':removed.size===1?'Removed from album. The original file was not deleted.':`${removed.size} items removed from album. Original files were not deleted.`);pendingRemoval=[];
    }catch(reason){if(account===user.id&&albumId===id)error=(reason as Error).message;}
    finally{if(account===user.id&&albumId===id){entries=entries.filter(entry=>!removed.has(entry.id));files=files.filter(entry=>!removed.has(entry.id));selectedMedia=new Set([...selectedMedia].filter(selectedId=>entries.some(entry=>entry.id===selectedId&&(share&&album?.allow_download||canRemove(entry)))));pendingRemoval=pendingRemoval.filter(entry=>!removed.has(entry.id)&&canRemove(entry));if(removed.size&&!share)void loadUploaders(id);}busy=false;}
  }
  async function deleteAlbum(){if(!album)return;busy=true;error='';try{await api('/albums/'+album.id,'DELETE');modal='';notify('Album deleted. Original files were not deleted.');onOpen(null);}catch(reason){error=(reason as Error).message;}finally{busy=false;}}
  async function deleteOwnedPreview(){if(!preview||preview.owner!==user.id||!album)throw Error('This file cannot be deleted from here.');await trashEntry(preview.id);preview=null;loadedKey='';await loadAlbum(album.id);notify('Moved to trash. Share links have been revoked.');}
  function focalChanged(updated:Entry){entries=entries.map(item=>item.id===updated.id?{...item,...updated}:item);preview=entries.find(item=>item.id===updated.id)||preview;if(album?.cover_entry_id===updated.id)album={...album,cover_focal_x:updated.focal_x,cover_focal_y:updated.focal_y,cover_focal_manual:!!updated.focal_manual};albums=albums.map(item=>item.cover_entry_id===updated.id?{...item,cover_focal_x:updated.focal_x,cover_focal_y:updated.focal_y,cover_focal_manual:!!updated.focal_manual}:item);}
  function kind(entry:Entry){return entry.preview_kind==='video'?'Video':entry.preview_kind==='pdf'?'PDF':'Photo';}
  async function adjacentPreview(direction:-1|1){if(!preview)return;const current=preview.id;let available=entries.filter(entry=>entry.preview_kind),index=available.findIndex(entry=>entry.id===current),next=available[index+direction];while(!next&&direction===1&&nextCursor){const cursor=nextCursor;await loadMore();await tick();available=entries.filter(entry=>entry.preview_kind);index=available.findIndex(entry=>entry.id===current);next=available[index+1];if(cursor===nextCursor)break;}if(next&&preview?.id===current)preview=next;}
  function canRemove(entry:Entry){if(shareId)return !!(entry as Entry&{canRemove?:boolean}).canRemove;return canDelete||album?.permission==='MANAGE'||(canAdd&&(entry.album_contributor||entry.owner)===user.id);}
  function albumGroupIds(items:Entry[]){return items.filter(entry=>(shareId&&album?.allow_download)||canRemove(entry)&&!album?.archived).map(entry=>entry.id);}
  function canArchive(item:Album){return !item.received_share_id&&(item.owner===user.id||item.permission==='OWNER'||item.permission==='MANAGE');}
  function albumListIds(items:Album[]){return items.filter(canArchive).map(item=>item.id);}
  function toggleAlbumList(id:string){selectedAlbums=toggleSectionSelection(selectedAlbums,[id]).selected;}
  async function archiveSelectedAlbums(){
    if(busy)return;const items=albums.filter(item=>selectedAlbums.has(item.id)&&canArchive(item)),archived=!listState.archived;if(!items.length)return;
    busy=true;error='';const failed=new Set<string>();let completed=0,firstError='';
    try{
      for(const item of items){try{await api('/albums/'+item.id,'PATCH',{archived});completed++;}catch(reason){failed.add(item.id);firstError||=(reason as Error).message;}}
      loadedKey='';await loadAlbums();selectedAlbums=failed;
      if(completed)notify(`${completed} album${completed===1?'':'s'} ${archived?'archived':'restored'}.${failed.size?' Some albums could not be changed.':''}`);
      if(failed.size)error=firstError;
    }finally{busy=false;}
  }
  $: visibleContributors=contributors.slice(0,3);
  $: eligibleMedia=album&&!album.archived&&user.id?entries.filter(canRemove):[];
  $: effectiveSelection=shareSelecting||selectingMedia||selectedMedia.size>0;
  // Selection mode is a Back layer: Android Back leaves it before leaving the album or the list.
  let releaseSelectionBack:(()=>void)|null=null;
  $: syncSelectionBack(effectiveSelection||selectingAlbums||selectedAlbums.size>0);
  function syncSelectionBack(on:boolean){
    if(on&&!releaseSelectionBack)releaseSelectionBack=registerBackLayer(()=>{if(effectiveSelection)resetMediaSelection();else{selectedAlbums=new Set();selectingAlbums=false;}});
    else if(!on&&releaseSelectionBack){releaseSelectionBack();releaseSelectionBack=null;}
  }
  // The people filter is a Back layer too: Back closes the chips before leaving selection or the album.
  let releasePeopleBack:(()=>void)|null=null;
  $: syncPeopleBack(peopleOpen&&showUploaderIdentity);
  function syncPeopleBack(on:boolean){
    if(on&&!releasePeopleBack)releasePeopleBack=registerBackLayer(()=>{peopleOpen=false;});
    else if(!on&&releasePeopleBack){releasePeopleBack();releasePeopleBack=null;}
  }
  $: multipleUploaders=uploaders.length>1||new Set(entries.flatMap(entry=>entry.uploader?[entry.uploader.key]:[])).size>1;
  $: uploaderFilterLabel=selectedUploaders.length===1?(uploaders.find(item=>item.key===selectedUploaders[0])?.name||'the selected uploader'):selectedUploaders.length+' uploaders';
  $: reconcileMediaSelection(eligibleMedia,entries,album,shareId);
  function reconcileMediaSelection(eligible:Entry[],visible:Entry[],current:Album|null,share:string){const ids=new Set((share&&current?.allow_download?visible:eligible).map(entry=>entry.id)),valid=new Set([...selectedMedia].filter(id=>ids.has(id)));if(valid.size!==selectedMedia.size)selectedMedia=valid;if(!share&&!eligible.length)selectingMedia=false;}
  let albumGrid:GridNavigation<Entry>|undefined;
  const albumStamp=(entry:Entry,sort:MediaSort)=>sort==='created'?(entry.capture_time??entry.created):entry.created;
  $: groupedEntries=groupEntries(entries,mediaState.grouping,mediaState.direction,mediaState.sort);
  let albumScope:'all'|'mine'|'shared'='all';
  const ownAlbum=(item:Album)=>item.permission==='OWNER'||item.owner===user.id;
  $: sharedAlbumCount=albums.filter(item=>!ownAlbum(item)).length;
  $: if(!sharedAlbumCount&&albumScope!=='all')albumScope='all';
  $: scopedAlbums=albumScope==='all'?albums:albums.filter(item=>ownAlbum(item)===(albumScope==='mine'));
  // The default, unfiltered list leads with the three albums touched most recently.
  $: featuredAlbums=albumScope==='all'&&!listState.archived&&listState.grouping==='none'&&!listState.favourite&&!listState.tag&&!listState.from&&!listState.to&&!listState.name&&!selectingAlbums&&!selectedAlbums.size&&albums.length>=6?[...albums].sort((a,b)=>(b.updated||b.created)-(a.updated||a.created)).slice(0,3):[];
  // onPhoneAlbum is only passed on the Android app.
  $: phoneRow=!!onPhoneAlbum&&!shareId&&!listState.archived&&albumScope!=='shared';
  $: groupedAlbums=groupEntries(scopedAlbums.filter(item=>!featuredAlbums.includes(item)),listState.grouping,listState.direction,listState.sort);
  async function jumpToAlbumDate(value:string,signal?:AbortSignal,month=false){if(!value||busy||loading)return false;const request=listingRequest;return seekMediaDate({value,items:()=>entries,cursor:()=>nextCursor,loadMore,sort:mediaState.sort,direction:mediaState.direction,target:'.album-date-groups',scrollTarget:id=>albumGrid?.scrollTarget(id),current:()=>request===listingRequest,signal,month});}
  // AppDialog keeps its content mounted while it closes, so it shows the last dialog, not the fallback.
  let shownModal:''|'create'|'edit'|'destination'|'save-copy'|'delete'|'remove'='';
  $: if(modal)shownModal=modal;
  $: mediaCount=album?.item_count??entries.length+files.length;
  $: viewChanged=albumViewChanged(mediaState);
  $: typeChip=!album?.hidden&&mediaState.fileType?(mediaState.fileType==='image'?'Photos':mediaState.fileType==='video'?'Videos':fileTypeLabel(mediaState.fileType)):'';
  $: canSelectMedia=!!album&&(eligibleMedia.length>0||!!shareId&&!!album.allow_download&&entries.length>0||effectiveSelection);
  $: showMore=!shareId&&(canManage||eligibleMedia.length>0);
  // The album owner's stars show to everyone else in the album, named after the owner.
  $: ownerStarLabel=album&&album.owner!==user.id?'Favourite of '+(album.shared_by||contributors.find(person=>person.id===album?.owner)?.display_name||contributors.find(person=>person.id===album?.owner)?.username||'the album owner'):'';
  $: selectedEntries=entries.filter(entry=>selectedMedia.has(entry.id));
  // Copy or move to another album: your own photos and videos only (adding takes files from your own space);
  // Move also needs leave to take them out of this album, so it is off in archived albums.
  let transferOpen=false,transferOrigin:HTMLElement|null=null;
  $: transferItems=album&&!album.hidden?selectedEntries.filter(entry=>entry.owner===user.id&&(entry.preview_kind==='image'||entry.preview_kind==='video')):[];
  $: transferMovable=album&&!album.archived?transferItems.filter(canRemove).map(entry=>entry.id):[];
  /** Takes moved photos out of this album; they are already in the other one. */
  async function removeMoved(ids:string[]){
    if(!album)return{removed:[],failed:ids.length};const id=album.id,share=shareId,account=user.id,removed=new Set<string>();let failed=0;
    for(const entryId of ids){const entry=entries.find(item=>item.id===entryId);if(!entry||!canRemove(entry)){failed++;continue;}try{await api(share?'/received/'+share+'/items/'+entryId:'/albums/'+id+'/items/'+entryId,'DELETE');removed.add(entryId);}catch{failed++;}}
    if(account===user.id&&albumId===id){entries=entries.filter(entry=>!removed.has(entry.id));files=files.filter(entry=>!removed.has(entry.id));selectedMedia=new Set([...selectedMedia].filter(selectedId=>!removed.has(selectedId)));if(album)album={...album,item_count:Math.max(0,(album.item_count??0)-removed.size)};if(removed.size&&!share)void loadUploaders(id);}
    return{removed:[...removed],failed};
  }
  $: coverChoice=selectedEntries.length===1&&canManage&&!shareId&&!album?.archived?selectedEntries[0]:null;
  $: copyChoice=selectedEntries.length===1&&!shareId&&album?.allow_download&&selectedEntries[0].owner!==user.id?selectedEntries[0]:null;
  // The lead card in Recently updated shows a small mosaic of its newest photos.
  let mosaics=new Map<string,Entry[]>(),mosaicRequested=new Set<string>();
  $: for(const item of featuredAlbums.slice(0,1))void loadMosaic(item);
  async function loadMosaic(item:Album){const key=item.id+':'+(item.updated||item.created);if(mosaicRequested.has(key)||!item.item_count||item.item_count<2)return;mosaicRequested.add(key);try{const result=await api((item.received_share_id?'/received/'+item.received_share_id:'/albums/'+item.id)+'?sort=uploaded&direction=desc&limit=4');const media=(result.entries||[]).filter((entry:Entry)=>entry.preview_kind==='image'||entry.preview_kind==='video').slice(0,3);if(media.length>1)mosaics=new Map(mosaics).set(item.id,media);}catch{/* The single cover stays. */}}
  const cardThumb=(item:Album,entryId:string)=>item.received_share_id?'/received/'+item.received_share_id+'/thumbnail?entry='+encodeURIComponent(entryId):'/albums/'+item.id+'/items/'+entryId+'/thumbnail';
  const people=(count:number)=>count===1?'1 person':count+' people';
  onDestroy(()=>{releaseSelectionBack?.();releasePeopleBack?.();onCanAdd(false);onPicking(false);uploaderRequest++;listingRequest++;clearTimeout(ratioTimer);});
</script>

<PullToRefresh refresh={refreshAlbums} disabled={loading||busy||!!modal||!!preview||!!savingItems||shareOpen||addOpen||moreOpen||picking||controlsOpen||effectiveSelection||selectingAlbums||selectedAlbums.size>0}/>
<svelte:window onkeydown={event=>{closePeople(event);if(event.defaultPrevented)return;if(event.key==='Escape'&&effectiveSelection&&!event.defaultPrevented&&!busy&&!modal&&!preview&&!savingItems&&!moreOpen&&!shareOpen&&!addOpen&&!picking&&!controlsOpen&&!(event.target as HTMLElement)?.closest?.('[role="dialog"],.dropdown-panel')){resetMediaSelection();document.querySelector<HTMLButtonElement>('.album-media-select')?.focus();}}}/>

<!-- The people on the cover: the header renders this beside the title, so the toggle keeps the page's state. -->
{#snippet albumPeople()}{#if album}
  {#snippet stack()}{#each visibleContributors as person (person.id)}<span class="stack-avatar" title={contributorName(person)}><span>{person.initials||contributorName(person).slice(0,2).toUpperCase()}</span>{#if person.avatar_version&&!person.guest}<img src={'/api/avatars/'+person.id+'?v='+person.avatar_version} width="32" height="32" alt="" onerror={event=>(event.currentTarget as HTMLImageElement).remove()}/>{/if}</span>{/each}{#if contributorCount>visibleContributors.length}<span class="stack-avatar more" title={contributorCount-visibleContributors.length+' more'}>+{contributorCount-visibleContributors.length}</span>{/if}{/snippet}
  {#if showUploaderIdentity}<button type="button" class="avatar-toggle" class:expanded={peopleOpen} class:filtered={selectedUploaders.length>0} aria-label="Filter album by person" title={peopleOpen?'Hide people filters':selectedUploaders.length?'Filtered by '+uploaderFilterLabel:'Filter album by person'} aria-expanded={peopleOpen} aria-controls="album-people-filters" bind:this={peopleTrigger} onclick={()=>peopleOpen=!peopleOpen}><span class="avatar-stack" aria-hidden="true">{@render stack()}</span>{#if selectedUploaders.length}<span class="people-filtered-mark" aria-hidden="true"></span>{/if}</button>
  {:else}<div class="avatar-stack" role="img" aria-label={'People who can contribute: '+contributors.map(contributorName).join(', ')}>{@render stack()}</div>{/if}
{/if}{/snippet}

{#if albumId&&picking&&album}
  <AlbumLibraryPicker albumId={album.id} albumTitle={album.title} {shareId} busy={adding} progress={adding?addProgress:null} onAdd={addSelected} onClose={()=>picking=false}/>
{:else if albumId}
  <section class="album-detail" aria-label="Album">
    {#if showPageHeading}<button class="back-link" onclick={()=>onOpen(null)}><ArrowLeft size={18}/>All albums</button>{/if}
    {#if loading&&!album}<ContentSkeleton mode="media" label="Opening album…"/>
    {:else if error&&!album}<div class="error" role="alert">{error}<button onclick={()=>{loadedKey='';void loadAlbum(albumId!)}}>Try again</button></div>
    {:else if album}
      <!-- One row of icons under the cover (option B): Add, Share, Select, View options, the media type chip, then More. -->
      {#if canOpenAccess&&!album.archived&&accessSummary?.requestCount}<button type="button" class="album-access-requests" aria-haspopup="dialog" onclick={event=>openAccess(event.currentTarget,'link')}>{accessSummary.requestCount===1?'1 person is':accessSummary.requestCount+' people are'} asking for access · Review</button>{/if}
      <div class="album-tools album-detail-tools" class:has-more={showMore} role="group" aria-label="Album actions">
        {#if canAdd&&!album.archived}<button type="button" class="album-tool solid album-add-media" aria-label="Add media" title="Add" aria-haspopup="dialog" onclick={event=>{addOrigin=event.currentTarget;addOpen=true;}}><Plus size={22} aria-hidden="true"/><span class="album-tool-label">Add</span></button>{/if}
        {#if canOpenAccess&&!album.archived}<button type="button" class="album-tool album-share-icon" aria-label={album.hidden?'Share collection':'Share album'} title="Share" aria-haspopup="dialog" onclick={event=>openAccess(event.currentTarget)}><Share2 size={19} aria-hidden="true"/><span class="album-tool-label">Share</span></button>{/if}
        {#if canSelectMedia}<button type="button" class="album-tool album-media-select" aria-label={effectiveSelection?'Done':'Select'} title={effectiveSelection?'Done':'Select'} aria-pressed={effectiveSelection} disabled={busy||loading} onclick={()=>{if(effectiveSelection)resetMediaSelection();else if(shareId)shareSelecting=true;else selectingMedia=true;}}>{#if effectiveSelection}<Check size={20} aria-hidden="true"/>{:else}<SquareDashed size={19} aria-hidden="true"/>{/if}<span class="album-tool-label">{effectiveSelection?'Done':'Select'}</span></button>{/if}
        <CollectionControls compact marked={viewChanged} uploadersEnabled={false} tagsPath={shareId?'/received/'+shareId+'/tags':''} bind:sort={mediaState.sort} bind:direction={mediaState.direction} bind:grouping={mediaState.grouping} bind:favourite={mediaState.favourite} bind:tag={mediaState.tag} bind:from={mediaState.from} bind:to={mediaState.to} captureDates bind:takenFrom={mediaState.takenFrom} bind:takenTo={mediaState.takenTo} bind:name={mediaState.name} bind:fileType={mediaState.fileType} fileTypeScope={album.hidden?'all':'media'} bind:open={controlsOpen} context={album.hidden?'media':'album'} albumId={album.id} onChange={kind=>void changeControls(true,kind)} onJumpToDate={origin=>timeline?.openJump(origin)}/>
        {#if typeChip}<button type="button" class="album-type-chip" aria-label={'Remove '+typeChip+' filter'} title={'Show everything'} onclick={()=>{mediaState.fileType='';void changeControls(true);}}><span>{typeChip}</span><X size={14} aria-hidden="true"/></button>{/if}
        {#if showMore}<button type="button" class="album-tool album-more-actions" aria-label="More album actions" title="More" aria-haspopup="dialog" aria-expanded={moreOpen} onclick={event=>{moreOrigin=event.currentTarget;moreOpen=true;}}><MoreHorizontal size={20} aria-hidden="true"/></button>{/if}
      </div>
      <!-- The avatars on the cover reveal who added what, directly under the icon row. -->
      {#if contributors.length&&showUploaderIdentity}<div id="album-people-filters" class="album-people-reveal" hidden={!peopleOpen}>
        <div class="album-people-chips" role="group" aria-label="Uploaded by">
          <button type="button" class="person-chip" class:chosen={!selectedUploaders.length} aria-pressed={!selectedUploaders.length} onclick={clearUploaderFilter}>All photos{#if !selectedUploaders.length}<Check size={14} aria-hidden="true"/>{/if}</button>
          {#each uploaders as person (person.key)}
            <button type="button" class="person-chip" class:chosen={selectedUploaders.includes(person.key)} aria-pressed={selectedUploaders.includes(person.key)} disabled={!selectedUploaders.includes(person.key)&&selectedUploaders.length>=50} onclick={()=>togglePerson(person.key)}>
              <span class="person-initials" aria-hidden="true">{person.initials}{#if person.avatar_version&&person.avatar_id}<img src={'/api/avatars/'+person.avatar_id+'?v='+person.avatar_version} width="24" height="24" alt="" onerror={event=>(event.currentTarget as HTMLImageElement).remove()}/>{/if}</span>
              <span class="person-name" title={person.name}>{person.name}{#if person.username&&uploaders.some(other=>other.key!==person.key&&other.name===person.name)}<small>@{person.username}</small>{/if}</span>{#if selectedUploaders.includes(person.key)}<Check size={14} aria-hidden="true"/>{/if}
            </button>
          {/each}
          {#if uploadersLoading}<span class="people-status" role="status">Loading people…</span>{:else if uploadersError}<span class="people-status" role="status">Uploaders could not be loaded. <button type="button" onclick={()=>void loadUploaders(albumId!)}>Retry uploaders</button></span>{:else if !uploaders.length}<span class="people-status">No uploaders to filter yet.</span>{/if}
        </div>
      </div>{/if}
      {#if selectedUploaders.length}<p class="uploader-dim-status" role="status">Showing photos added by {uploaderFilterLabel}; the rest are dimmed. <button type="button" onclick={clearUploaderFilter}>Show everyone’s</button></p>{/if}
      {#if uploadNotice.text&&uploadNotice.album===album.id}<p class="field-help" role="status">{uploadNotice.text}</p>{/if}
      {#if error}<div class="error" role="alert">{error}{#if listingError}<span> Previous items remain visible.</span><button disabled={busy} onclick={()=>{loadedKey='';void loadAlbum(albumId!,false);}}>Try again</button>{/if}</div>{/if}
      {#if album.archived}<div class="album-archived"><p>This album is archived. Restore it to add or remove media.</p>{#if canManage}<button class="secondary" disabled={busy} onclick={()=>setArchived(false)}><ArchiveRestore size={18}/>Restore album</button>{/if}</div>{/if}
      {#if album.hidden}<div class="hidden-collection"><p><strong>Hidden collection</strong><span>{shareId?'Shared with you privately.':files.length?'Only people you share with can open it. Albums hold photos and videos only, so collections with other files stay hidden.':'Only people you share with can open it. It isn’t listed in Albums.'}</span></p>{#if canDelete&&!shareId&&!files.length&&!album.archived}<button class="secondary" disabled={busy} onclick={keepAsAlbum}><Images size={18}/>Keep as album</button>{/if}</div>{/if}
      {#if files.length}<section class="collection-files" aria-label="Other files"><h2>Files <span>{files.length}</span></h2>
        {#snippet fileRow(file:Entry)}<div class="collection-file"><span class="collection-file-icon"><FileText size={20}/></span><span class="collection-file-name"><strong title={file.name}>{file.name}</strong><small>{bytes(file.size)}</small></span>{#if album?.allow_download}<a class="icon-button" href={'/api'+itemPath(file.id,'download')} aria-label={'Download '+file.name} title="Download"><Download size={18}/></a>{/if}{#if album&&canRemove(file)&&!album.archived}<button class="icon-button" aria-label={(shareId?'Remove my upload ':'Remove from collection ')+file.name} title={shareId?'Remove my upload':'Remove from collection'} disabled={busy} onclick={()=>requestRemove([file])}><X size={18}/></button>{/if}</div>{/snippet}
        {#if files.length>virtualGridThreshold}
          <VirtualPhotoGrid groups={[{key:'all',label:'',stamp:0,entries:files}]} tile={fileRow} gridClass="album-file-row" idPrefix="album-files-"/>
        {:else}{#each files as file (file.id)}{@render fileRow(file)}{/each}{/if}
      </section>{/if}
      {#if shareId&&album.allow_download&&!selectedMedia.size&&entries.length}<div class="shared-album-downloads"><ShareDownloadActions busy={downloading} count={entries.length} fhdCount={nextCursor?1:entries.filter(entry=>entry.preview_kind==='image').length} all onFhd={()=>downloadShared(entries,'fhd',true)} onOriginal={()=>downloadShared(entries,'original',true)}/></div>{/if}
      {#if loading}<ContentSkeleton mode="media" label="Opening album…"/>
      {:else if !entries.length&&!files.length}<div class="album-empty"><span><Images size={40}/></span>{#if mediaState.fileType||mediaState.favourite||mediaState.tag||mediaState.from||mediaState.to||mediaState.takenFrom||mediaState.takenTo||mediaState.name}<h3>No media matches these filters.</h3><p>Adjust or clear the filters to see more items.</p><button class="secondary" onclick={clearMediaFilters}>Clear filters</button>{:else}<h3>{album.archived?'This archived album is empty.':shareId?'This shared album is empty.':'Give this album its first memory.'}</h3><p>{album.archived?'You can browse its photos and videos here once it is restored and media is added.':shareId?'Photos and videos added to this album will appear here.':canAdd?'Pick photos already in your library. Nothing is copied, and originals stay where they are.':'Photos and videos added to this album will appear here.'}</p>{#if canAdd&&!album.archived}<button class="primary" onclick={openAdd}><Plus size={18}/>Add from your library</button>{/if}{/if}</div>
      {:else if entries.length}
        {#if selectedMedia.size}<BulkActionBar compact count={selectedMedia.size} label="Selected album item actions" onClear={()=>{selectedMedia=new Set();if(!shareId)selectingMedia=true;}}>
          {#if shareId&&album.allow_download}<ShareDownloadActions busy={downloading} count={selectedMedia.size} fhdCount={selectedEntries.filter(entry=>entry.preview_kind==='image').length} onFhd={()=>downloadShared(selectedEntries,'fhd')} onOriginal={()=>downloadShared(selectedEntries,'original')}/><button class="bulk-labeled" onclick={()=>savingItems=selectedEntries}><Copy size={16}/>Save copies</button>{/if}
          {#if coverChoice}<button class="bulk-labeled" disabled={busy} onclick={()=>{const entry=coverChoice;resetMediaSelection();void setCover(entry);}}><ImageUp size={16}/><span>Set as cover</span></button>{/if}
          {#if copyChoice}<button class="bulk-labeled" disabled={busy} onclick={()=>{const entry=copyChoice;if(entry)void openSaveCopy(entry);}}><Copy size={16}/><span>Save a copy</span></button>{/if}
          {#if transferItems.length}<button class="bulk-labeled" disabled={busy} aria-haspopup="dialog" onclick={event=>{transferOrigin=event.currentTarget;transferOpen=true;}}><ImagePlus size={16}/><span>{transferMovable.length?'Copy or move':'Copy to album'}</span></button>{/if}
          {#if !album.archived&&selectedEntries.some(canRemove)}<button class="bulk-danger bulk-labeled" disabled={busy} onclick={()=>requestRemove(selectedEntries.filter(canRemove))}><Trash2 size={16}/><span>Remove from album</span></button>{/if}
        </BulkActionBar>{/if}
        {#snippet albumHeading(group:DateGroup<Entry>)}<div class="album-group-heading"><button type="button" class="group-date-jump" aria-label={'Jump to date from '+group.label} title="Jump to date" onclick={openDatePicker}><CalendarDays size={14}/></button><h2>{group.label}</h2><span>{group.entries.length} item{group.entries.length===1?'':'s'}</span><input type="date" aria-label={'Jump from '+group.label+' to date'} onchange={event=>jumpToAlbumDate(event.currentTarget.value)}/><GroupSelectionCheckbox ids={albumGroupIds(group.entries)} selected={selectedMedia} label={group.label} disabled={busy||loading} onToggle={()=>toggleAlbumGroup(group.entries)}/></div>{/snippet}
        {#snippet albumTile(entry:Entry)}<div class="album-tile" class:dimmed={dimmedUploaders.size>0&&!dimmedUploaders.has(entry.uploader?.key||'')}><MediaCard {entry} square ownerFavourite={ownerStarLabel} thumbnailPath={itemPath(entry.id,'thumbnail')} selected={selectedMedia.has(entry.id)} selectable={(!!shareId&&!!album?.allow_download)||!!album&&canRemove(entry)&&!album.archived} selectionMode={effectiveSelection} uploader={showUploaderIdentity?entry.uploader:undefined} favouritePath={itemPath(entry.id,'favourite')} onOpen={item=>preview=item} onSelect={toggleAlbumSelection} onDragSelect={albumDragSelect} onFavourite={value=>{entries=entries.map(item=>item.id===entry.id?{...item,favourite:value}:item);}}/></div>{/snippet}
        <div class="album-date-groups">
          {#if entries.length>virtualGridThreshold}
            <VirtualPhotoGrid bind:this={albumGrid} groups={groupedEntries} heading={albumHeading} tile={albumTile} gridClass="album-media" idPrefix="album-group-" groupGap={22}/>
          {:else}
            {#each groupedEntries as group (group.key)}<section id={'album-group-'+group.key} class="album-date-group">
              {#if group.key!=='all'}{@render albumHeading(group)}{/if}
              <div class="album-media">{#each group.entries as entry (entry.id)}{@render albumTile(entry)}{/each}</div>
            </section>{/each}
          {/if}
        </div>
      {/if}
      <MobileTimeline bind:this={timeline} target=".album-date-groups" direction={mediaState.direction} stampForOffset={albumGrid?y=>{const entry=albumGrid?.entryAt(y);return entry?albumStamp(entry,mediaState.sort):undefined;}:undefined} items={entries.map(entry=>({id:entry.id,stamp:albumStamp(entry,mediaState.sort)}))} context={albumId+':'+listingRequest} hasMore={!!nextCursor} busy={busy||loading} suspended={!!modal||!!preview||moreOpen||shareOpen||addOpen||controlsOpen} chronological={mediaState.sort==='created'||mediaState.sort==='uploaded'} onJump={jumpToAlbumDate}/>
      {#if moreError}<div class="error album-more-error" role="alert">Couldn’t load more items. {moreError}<button disabled={busy} onclick={loadMore}>Retry loading more</button></div>{:else if nextCursor}<div class="album-more"><button class="secondary" disabled={busy} onclick={loadMore}>{busy?'Loading…':'Load more'}</button></div>{/if}
    {/if}
  </section>
{:else}
  {#snippet albumCard(item:Album,feature:''|'lead'|'side')}{@const choosing=(selectingAlbums||selectedAlbums.size>0)&&canArchive(item)}{@const film=choosing?undefined:filmCovers.get(item.id)}{@const mosaic=feature==='lead'?mosaics.get(item.id):undefined}<article class="album-card" data-album-id={item.id} class:selected-album={selectedAlbums.has(item.id)} class:stacked={feature!=='lead'&&!mosaic&&!!item.cover_entry_id&&(item.item_count||0)>1} class:album-feature-lead={feature==='lead'} class:album-feature-side={feature==='side'}>{#if choosing}<label class="album-list-selector"><input type="checkbox" aria-label={'Select album '+item.title} checked={selectedAlbums.has(item.id)} disabled={busy} onchange={()=>toggleAlbumList(item.id)}/></label>{/if}<button class="album-cover album-card-cover" class:mosaic={!!mosaic} aria-label={choosing?(selectedAlbums.has(item.id)?'Deselect album ':'Select album ')+item.title:film?'Play highlight for '+item.title:'Open album '+item.title} onclick={event=>choosing?toggleAlbumList(item.id):film?location.assign(highlightAddress(item.id)):openListedAlbum(item,event.currentTarget.closest('article'))}>{#if mosaic}{#each mosaic as entry (entry.id)}<Thumbnail path={cardThumb(item,entry.id)} kind={entry.preview_kind||'image'} focalX={entry.focal_x} focalY={entry.focal_y}/>{/each}{:else if item.cover_entry_id&&item.cover_kind}<Thumbnail path={cardThumb(item,item.cover_entry_id)} kind={item.cover_kind} focalX={item.cover_focal_x} focalY={item.cover_focal_y} highQuality={!!item.cover_focal_manual&&item.cover_kind==='image'}/>{:else}<span class="album-placeholder"><Images size={36}/></span>{/if}{#if film}{#key film.revision}<AlbumFilmCover {film}/>{/key}{/if}</button><div class="album-card-meta"><button class="album-name" onclick={event=>choosing?toggleAlbumList(item.id):openListedAlbum(item,event.currentTarget.closest('article'))}>{item.title}</button><span>{item.item_count||0} item{item.item_count===1?'':'s'} · {feature?'updated '+relativeTime(item.updated||item.created):item.permission==='OWNER'||item.owner===user.id?'Yours':'Shared'}</span>{#if item.shared_by}<span class="album-shared-by"><Users size={13} aria-hidden="true"/>Shared by {item.shared_by}</span>{/if}</div></article>{/snippet}
  <section class="albums-home" aria-label="Albums">
    <div class="albums-intro">{#if showPageHeading}<h1>{listState.archived?'Archived albums':'Albums'}</h1>{/if}<p><span class="albums-count">{albums.length}{nextCursor?'＋':''} album{albums.length===1?'':'s'}</span> · {listState.archived?'Restore an album to return it to your collection.':'Originals stay where they are.'}</p>{#if !listState.archived&&albums.length}<button class="primary album-create-button" onclick={createDialog}><Plus size={18}/>Create album</button>{/if}</div>
    <!-- The Photos toolbar: chips lead, then Select and View options (round icon buttons on phones). -->
    {#snippet albumChips()}<div class="photos-chips" role="group" aria-label="Show albums">{#if onSeries&&!listState.archived}<button class="secondary collection-action" aria-label="Album series" onclick={onSeries}><Layers size={16} aria-hidden="true"/>Series</button>{/if}<button type="button" class="secondary collection-action library-favourites" aria-pressed={listState.favourite} title="Show favourite albums only" onclick={()=>{listState.favourite=!listState.favourite;void changeControls(false);}}><Star size={16} aria-hidden="true"/>Favourites</button>{#if sharedAlbumCount&&!listState.archived}{#each [['mine','Yours',albums.length-sharedAlbumCount],['shared','Shared',sharedAlbumCount]] as [value,label,count] (value)}<button type="button" class="secondary collection-action album-scope-chip" aria-pressed={albumScope===value} title={albumScope===value?'Show all albums':'Show only '+String(label).toLowerCase()+' albums'} onclick={()=>albumScope=albumScope===value?'all':value as typeof albumScope}>{label}<small>{count}{nextCursor?'+':''}</small></button>{/each}{/if}</div>{/snippet}
    {#snippet albumActions()}<button class="secondary collection-action library-select album-list-select" aria-pressed={selectingAlbums||selectedAlbums.size>0} disabled={loading||busy||!albums.some(canArchive)} onclick={()=>{selectingAlbums=!(selectingAlbums||selectedAlbums.size>0);selectedAlbums=new Set();}}>{#if selectingAlbums||selectedAlbums.size}<SquareCheck size={18} aria-hidden="true"/>Done{:else}<SquareDashed size={18} aria-hidden="true"/>Select albums{/if}</button>{/snippet}
    <div class="album-tools album-list-tools library-collection-toolbar photos-toolbar"><CollectionControls chips={albumChips} actions={albumActions} favouritePill={false} triggerClass="photos-trigger" countLabel={`${albums.length}${nextCursor?'+':''} album${albums.length===1?'':'s'}`} bind:sort={listState.sort} bind:direction={listState.direction} bind:grouping={listState.grouping} bind:favourite={listState.favourite} bind:tag={listState.tag} bind:from={listState.from} bind:to={listState.to} bind:name={listState.name} context="albums" bind:archived={listState.archived} onChange={()=>void changeControls(false)}/></div>
    {#if phoneRow&&onPhoneAlbum}<PhoneAlbums userId={user.id} onOpen={onPhoneAlbum}/>{/if}
    {#if loading}<ContentSkeleton mode="cards" label="Loading albums…"/>
    {:else if error}<div class="error" role="alert">{error}<button onclick={()=>{loadedKey='';void loadAlbums()}}>Try again</button></div>
    {:else if !albums.length}<div class="album-empty"><span>{#if listState.archived}<Archive size={40}/>{:else}<Images size={40}/>{/if}</span><h3>{listState.favourite||listState.tag||listState.from||listState.to||listState.name?'No albums match these filters.':listState.archived?'No archived albums.':'No albums yet.'}</h3><p>{listState.favourite||listState.tag||listState.from||listState.to||listState.name?'Adjust or clear the filters to see more albums.':listState.archived?'Albums you archive will appear here.':'An album is a list that points at photos in your library. Adding never copies, and removing never deletes.'}</p>{#if listState.favourite||listState.tag||listState.from||listState.to||listState.name}<button class="secondary" onclick={()=>{listState.favourite=false;listState.tag='';listState.from='';listState.to='';listState.name='';void changeControls(false);}}>Clear filters</button>{:else if !listState.archived}<button class="primary" onclick={createDialog}><Plus size={18}/>Create album</button>{/if}</div>
    {:else}{#if selectedAlbums.size}<BulkActionBar count={selectedAlbums.size} label="Selected album actions" onClear={()=>selectedAlbums=new Set()}><button class="bulk-labeled" disabled={busy} onclick={archiveSelectedAlbums}>{#if listState.archived}<ArchiveRestore size={16}/><span>Restore selected</span>{:else}<Archive size={16}/><span>Archive selected</span>{/if}</button></BulkActionBar>{/if}{#if featuredAlbums.length}<section class="album-feature" aria-labelledby="album-feature-title"><h2 id="album-feature-title" class="album-section-title">{phoneRow?'Recently updated in openBacky':'Recently updated'}</h2><div class="album-feature-grid">{#each featuredAlbums as item,index (item.id)}{@render albumCard(item,index?'side':'lead')}{/each}</div></section>{/if}<div class="album-groups">{#each groupedAlbums as group (group.key)}<section>{#if group.key==='all'&&featuredAlbums.length}<h2 class="album-section-title">All albums <span>{group.entries.length}{nextCursor?'+':''} more</span></h2>{:else if group.key==='all'&&phoneRow}<h2 class="album-section-title">In openBacky</h2>{/if}{#if group.key!=='all'}<h2 class="album-list-group-heading">{group.label} <span>{group.entries.length} albums</span><GroupSelectionCheckbox ids={albumListIds(group.entries)} selected={selectedAlbums} label={group.label} disabled={busy||loading} onToggle={()=>selectedAlbums=toggleSectionSelection(selectedAlbums,albumListIds(group.entries)).selected}/></h2>{/if}<div class="album-grid">{#each group.entries as item (item.id)}{@render albumCard(item,'')}{/each}</div></section>{/each}</div>{/if}
    {#if moreError}<div class="error album-more-error" role="alert">Couldn’t load more albums. {moreError}<button disabled={busy} onclick={loadMore}>Retry loading more</button></div>{:else if nextCursor}<div class="album-more"><button class="secondary" disabled={busy} onclick={loadMore}>Load more albums</button></div>{/if}
  </section>
{/if}

{#if preview&&album&&!savingItems}{@const viewable=entries.filter(entry=>entry.preview_kind)}<MediaViewer editOwner={preview.owner===user.id?user.id:''} {onPhotoSaved} onCardMade={cardHandler} cardDestination={canAdd?album.title:'Photos'} context={album.title+' · '+(viewable.findIndex(entry=>entry.id===preview?.id)+1)+' of '+(nextCursor?album.item_count??viewable.length+'+':viewable.length)} audienceId={preview.owner===user.id?preview.id:''} onSetCover={canManage&&!album.archived?()=>setCover(preview):undefined} renamePath={preview.owner===user.id?'/entries/'+preview.id:''} onRenamed={(id,name)=>{if(preview?.id===id)preview.name=name;entries=entries.map(item=>item.id===id?{...item,name}:item);}} uploader={showUploaderIdentity&&multipleUploaders?preview.uploader:undefined} allowDownload={!!album.allow_download} onReveal={onReveal&&preview.owner===user.id&&preview.parent!==undefined?()=>{const entry=preview!;preview=null;onReveal?.(entry);}:undefined} onSaveCopy={album.allow_download&&preview.owner!==user.id?()=>shareId?savingItems=[preview!]:void openSaveCopy(preview!):undefined} gallery={entries.filter(entry=>entry.preview_kind)} galleryThumbnailPath={shareId?item=>item.id?itemPath(item.id,'thumbnail'):'':undefined} entry={preview} tagEntryId={shareId?'':preview.id} tagAlbumId={shareId?'':album.id} canTag={canAdd&&!shareId} manageTags={canManage&&!shareId} reactionPath={shareId?'/received/'+shareId+'/reactions?entry='+preview.id:'/albums/'+album.id+'/reactions?entry='+preview.id} favouritePath={itemPath(preview.id,'favourite')} ownerFavourite={ownerStarLabel} canReact={!!shareId||canAdd} onReactionChanged={reactions=>{preview!.reaction_summaries=reactions.map(item=>({reaction:item.reaction,count:item.count}));entries=[...entries];}} basePath={shareId?'/received/'+shareId:'/albums/'+album.id+'/items/'+preview.id} query={shareId?'entry='+preview.id:''} onFocalChanged={preview.owner===user.id?focalChanged:undefined} onPrevious={entries.filter(entry=>entry.preview_kind).findIndex(entry=>entry.id===preview?.id)>0?()=>void adjacentPreview(-1):undefined} onNext={entries.filter(entry=>entry.preview_kind).findIndex(entry=>entry.id===preview?.id)<entries.filter(entry=>entry.preview_kind).length-1||!!nextCursor?()=>adjacentPreview(1):undefined} onClose={()=>preview=null} onDelete={shareId?(canRemove(preview)&&(preview as Entry&{removalKind?:string}).removalKind!=='reference'?async()=>{await api('/received/'+shareId+'/items/'+preview!.id,'DELETE');preview=null;loadedKey='';await loadAlbum(albumId!);}:undefined):preview.owner===user.id?deleteOwnedPreview:undefined}/>{/if}

{#if album}
  <ShareSheet bind:open={shareOpen} target={{kind:'album',id:album.id,name:album.title,hidden:album.hidden,archived:album.archived,canManage,canDelete}} way={shareWay} {hosted} origin={shareOrigin} {notify} onChanged={summary=>{accessSummary=summary;if(album){loadedKey='';void loadAlbum(album.id,false);}}}/>
  {#if transferOpen||transferItems.length}<AddToAlbumSheet bind:open={transferOpen} items={transferItems} userId={user.id} origin={transferOrigin} transfer={{from:{id:album.id,title:album.title},movable:transferMovable,others:selectedEntries.length-transferItems.length,onMoved:removeMoved}} onDone={failed=>{selectedMedia=new Set(failed.filter(id=>entries.some(entry=>entry.id===id)));if(!selectedMedia.size)resetMediaSelection();}} onOpenAlbum={target=>{resetMediaSelection();if(target.received_share_id)onOpenReceived(target.received_share_id);else onOpen(target.id);}}/>{/if}
  {#if canAdd&&!album.archived}<AlbumAddSheet bind:open={addOpen} albumId={album.id} albumTitle={album.title} {shareId} folder={canDelete?[album.upload_location_name||'openBacky storage',album.upload_parent_name].filter(Boolean).join(' / '):'The album owner’s upload folder'} canChange={canDelete} origin={addOrigin} onLibrary={openAdd} onChange={destinationDialog} onQueued={text=>{if(album)uploadNotice={album:album.id,text};}} onComplete={()=>{if(album){loadedKey='';void loadAlbum(album.id,false);if(!canDelete)onAlbumUploadFinished();}}}/>{/if}
  <Sheet bind:open={moreOpen} title={album.title} description={mediaCount+' item'+(mediaCount===1?'':'s')} origin={moreOrigin} className="album-more-sheet" closeLabel="Close album actions">
    <div class="album-more-list">
      {#if eligibleMedia.length||shareId&&album.allow_download&&entries.length}<button type="button" onclick={()=>{moreOpen=false;if(shareId)shareSelecting=true;else selectingMedia=true;}}><SquareDashed size={20}/><span>Select photos</span></button>{/if}
      {#if hosted&&canDelete&&!shareId&&!album.hidden&&!album.archived}<button type="button" onclick={()=>{moreOpen=false;eventCollectionOpen=true;}}><Images size={20}/><span>Event collection <span class="beta-tag">Beta</span></span></button>{/if}
      {#if canManage}<button type="button" onclick={()=>{moreOpen=false;editDialog();}}><Pencil size={20}/><span>Edit album</span></button>
      <button type="button" disabled={busy} onclick={()=>{moreOpen=false;void setArchived(!album?.archived);}}>{#if album.archived}<ArchiveRestore size={20}/><span>Restore album</span>{:else}<Archive size={20}/><span>Archive album</span>{/if}</button>{/if}
      {#if canAdd&&!album.archived&&!shareId&&canDelete}<button type="button" onclick={()=>{moreOpen=false;void destinationDialog();}}><Upload size={20}/><span>Upload folder</span></button>{/if}
      {#if canDelete}<button type="button" class="destructive" onclick={()=>{moreOpen=false;error='';modal='delete';}}><Trash2 size={20}/><span>Delete album</span></button>{/if}
    </div>
  </Sheet>
{/if}

{#if eventCollectionOpen&&album&&canDelete&&hosted}<EventManager albumId={album.id} albumTitle={album.title} onClose={()=>eventCollectionOpen=false}/>{/if}
<AppDialog open={!!modal} labelledBy="album-modal-title" className={'album-modal'+(shownModal==='save-copy'||shownModal==='destination'?' destination-modal':'')} dismissable={!busy} onOpenChange={open=>{if(!open&&!busy)modal='';}}>
  <div class="modal-title"><h2 id="album-modal-title">{shownModal==='create'?'Create album':shownModal==='edit'?'Edit album':shownModal==='destination'?'Album upload folder':shownModal==='save-copy'?'Save to Library':shownModal==='remove'?'Remove from album?':'Delete album?'}</h2><button class="icon-button" disabled={busy} aria-label="Close dialog" onclick={()=>modal=''}><X size={21}/></button></div>
  {#if shownModal==='create'}<form onsubmit={create}><label>Album title<input bind:value={title} maxlength="200" required placeholder="Family holiday"/></label><div class="album-note"><Images size={19}/><span><strong>Nothing is copied</strong>An album is a list that points at photos in your library. Adding never copies, and removing never deletes.</span></div>{#if error}<div class="error" role="alert">{error}</div>{/if}<div class="modal-actions"><button type="button" class="secondary" disabled={busy} onclick={()=>modal=''}>Cancel</button><button class="primary" disabled={busy} aria-busy={busy||undefined}>{#if busy}<BusyRing/>{/if}Create album</button></div></form>
  {:else if shownModal==='edit'}<form onsubmit={saveAlbum}><label>Album title<input bind:value={title} maxlength="200" required/></label>
    <fieldset class="album-cover-picker"><legend>Cover photo</legend><p class="field-help">Choose a photo or video from this album.</p>
      {#if coverOptions.length}<div class="cover-options">{#each coverOptions as entry (entry.id)}<button type="button" class:chosen={coverEntryId===entry.id} aria-pressed={coverEntryId===entry.id} aria-label={'Use '+entry.name+' as cover'} onclick={()=>coverEntryId=entry.id}><Thumbnail path={itemPath(entry.id,'thumbnail')} kind={entry.preview_kind||undefined} focalX={entry.focal_x} focalY={entry.focal_y}/>{#if coverEntryId===entry.id}<span><Check size={16}/></span>{/if}</button>{/each}</div>{/if}
      {#if coverLoading}<p role="status">Loading cover photos…</p>{:else if coverError}<div class="error" role="alert">{coverError}<button type="button" onclick={()=>loadCoverOptions(!!coverOptions.length)}>Try again</button></div>{:else if coverCursor}<button type="button" class="secondary" onclick={()=>loadCoverOptions(true)}>Load more cover photos</button>{:else if !coverOptions.length}<p class="field-help">Add media to this album to choose a cover.</p>{/if}
    </fieldset>{#if error}<div class="error" role="alert">{error}</div>{/if}<div class="modal-actions"><button type="button" class="secondary" disabled={busy} onclick={()=>modal=''}>Cancel</button><button class="primary" disabled={busy}>Save changes</button></div></form>
  {:else if shownModal==='destination'}<div class="destination-modal-body"><p class="field-help">{canDelete?'New uploads to this album, including contributions, are saved in this folder. Existing files stay where they are.':'Uploads use the album owner’s destination.'}</p>{#if destinationLoading}<ContentSkeleton mode="rows" count={3} label="Loading folders…"/>{:else if destinationReady&&canDelete}<DestinationTree bind:value={destinationValue} bind:path={destinationPath} locations={[{id:'managed',name:'openBacky storage'},...connectors.map(connector=>({id:connector.id,name:connector.name}))]} folders={destinationFolders} onCreated={createdDestinationFolder}/><p class="destination-chosen">{destinationPath?'Saving to '+destinationPath:'Choose a storage or folder'}</p>{/if}{#if error}<div class="error" role="alert">{error}</div>{#if !destinationReady}<button class="secondary" onclick={destinationDialog}>Retry loading folders</button>{/if}{/if}<div class="modal-actions"><button class="secondary" disabled={busy} onclick={()=>modal=''}>Cancel</button>{#if destinationReady&&album&&(destinationValue||!canDelete)}<CollectionUpload destination={{albumId:album.id}} label="Upload here" accept="image/*,video/*" beforeUpload={prepareUpload} primary onQueued={text=>{if(album)uploadNotice={album:album.id,text};modal='';}} onComplete={()=>{modal='';if(album){loadedKey='';void loadAlbum(album.id);}}}/>{/if}</div></div>
  {:else if shownModal==='save-copy'}<div class="destination-modal-body"><p class="field-help">Save an independent copy of {pendingCopy?.name} in your Library.</p><label>Copy name<input bind:value={copyName} maxlength="255" required/></label>{#if destinationLoading}<ContentSkeleton mode="rows" count={3} label="Loading folders…"/>{:else if destinationReady}<DestinationTree bind:value={destinationValue} bind:path={destinationPath} locations={[{id:'managed',name:'openBacky storage'},...connectors.map(connector=>({id:connector.id,name:connector.name}))]} folders={destinationFolders} onCreated={createdDestinationFolder}/><p class="destination-chosen">{destinationPath?'Saving to '+destinationPath:'Choose a storage or folder'}</p>{/if}{#if error}<div class="error" role="alert">{error}</div>{#if !destinationReady}<button class="secondary" onclick={()=>pendingCopy&&openSaveCopy(pendingCopy)}>Retry loading folders</button>{/if}{/if}<div class="modal-actions"><button class="secondary" disabled={busy} onclick={()=>modal=''}>Cancel</button><button class="primary" disabled={busy||!destinationReady||!destinationValue||!copyName.trim()} onclick={saveAlbumCopy}>{busy?'Saving…':'Save copy'}</button></div></div>
  {:else if shownModal==='remove'}<p>Remove {#if pendingRemoval.length===1}<strong>{pendingRemoval[0]?.name}</strong>{:else}{pendingRemoval.length} selected items{/if} from <strong>{album?.title}</strong>? {shareId?'Files added from Library stay in your Library. New uploads move to the owner’s Trash.':'Nothing is deleted: the photos stay in the Library.'}</p>{#if error}<div class="error" role="alert">{error}</div>{/if}<div class="modal-actions"><button class="secondary" disabled={busy} onclick={()=>modal=''}>Cancel</button><button class="primary danger" disabled={busy} onclick={removeSelected}>Remove from album</button></div>
  {:else}<p>Delete <strong>{album?.title}</strong>? The album goes, but every photo stays in the Library, where it is now.</p>{#if error}<div class="error" role="alert">{error}</div>{/if}<div class="modal-actions"><button class="secondary" disabled={busy} onclick={()=>modal=''}>Cancel</button><button class="primary danger" disabled={busy} onclick={deleteAlbum}>Delete album</button></div>{/if}
</AppDialog>

{#if savingItems}<ShareSaveCopy {shareId} items={savingItems} onClose={()=>savingItems=null} onBatch={batch=>{selectedMedia=new Set();onBatch(batch);}}/>{/if}
<style>
  .album-access-requests{display:block;margin:0 auto 10px;min-height:40px;padding:8px 16px;border:1px solid var(--accent);border-radius:var(--radius-pill);background:var(--tint);color:var(--ink);font-weight:600;font-size:.875rem}
  /* Albums on the harbour look (plan Phase 6): mosaic cards with the title on the card,
     never on the photo; an album page with its cover, count, people and actions. */
  .albums-home,.album-detail{min-width:0}
  .albums-intro{display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px 12px;margin:0 0 12px}
  .albums-intro h1{flex-basis:100%;margin:0;font-size:1.875rem;font-weight:700}
  .albums-intro p{margin:0;color:var(--muted);font-size:.875rem}.albums-count{font-weight:650;color:var(--ink)}
  /* Wide screens create from the page header; phones get a floating button above the bottom bar. */
  .album-create-button{display:none}
  @media(max-width:720px){.album-create-button{position:fixed;right:16px;bottom:calc(88px + var(--safe-bottom,0px));z-index:30;display:inline-flex;min-height:56px;padding:0 22px;border-radius:var(--radius-pill);box-shadow:0 10px 24px color-mix(in srgb,var(--shell) 30%,transparent);font-size:1rem;white-space:nowrap}.albums-home:has(.bulk-bar,.album-empty) .album-create-button{display:none}}
  /* The album page's icon row is in album-page.css. */
  .albums-home .album-list-tools{margin:0 0 16px}
  .album-list-tools :global(.collection-controls){display:contents}
  .album-scope-chip small{margin-left:2px;color:var(--muted);font-size:.75rem;font-variant-numeric:tabular-nums}
  .album-scope-chip[aria-pressed=true] small{color:inherit}
  .album-section-title{margin:0 0 10px;font-size:1.125rem;font-weight:650}.album-section-title span{margin-left:6px;color:var(--muted);font-size:.875rem;font-weight:500}
  .album-feature{margin-bottom:28px}
  .album-feature-grid{display:grid;grid-template-columns:minmax(0,2fr) minmax(0,1fr);grid-auto-rows:auto;gap:14px}
  .album-feature-grid>:global(.album-feature-lead){grid-row:span 2}
  .album-groups{display:grid;gap:28px}
  .album-list-group-heading{display:flex;align-items:center;gap:10px;margin:0 0 12px;font-size:.9375rem}.album-list-group-heading span{color:var(--muted);font-size:.8125rem;font-weight:500}
  .album-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(200px,1fr));gap:16px}
  .album-card{position:relative;display:flex;flex-direction:column;min-width:0;padding:8px;border-radius:24px;background:var(--surface);box-shadow:0 0 0 1px var(--line)}
  .album-card.selected-album{box-shadow:0 0 0 3px var(--accent)}
  .album-cover{position:relative;display:block;width:100%;aspect-ratio:4/3;min-height:0;padding:0;overflow:hidden;border-radius:18px;background:var(--tint);transition:transform var(--spring-space-fast-duration,.35s) var(--spring-space-fast,ease-out)}
  .album-cover:active{transform:scale(.97)}
  .album-cover :global(.thumbnail){width:100%;height:100%}
  .album-cover.mosaic{display:grid;grid-template-columns:2fr 1fr;grid-template-rows:1fr 1fr;gap:3px;background:var(--surface)}
  .album-cover.mosaic>:global(.thumbnail:first-child){grid-row:span 2}
  .album-feature-lead .album-cover{aspect-ratio:16/11}
  /* /albums returns one cover per album, so only the lead card has a mosaic. A single cover of an
     album with more photos sits on two print edges, so it still reads as a collection. */
  .album-card.stacked{padding-top:18px}
  .album-card.stacked .album-cover{box-shadow:0 -8px 0 -4px color-mix(in srgb,var(--accent) 34%,var(--surface)),0 -16px 0 -8px color-mix(in srgb,var(--accent) 16%,var(--surface))}
  /* The lead card spans two rows beside the side cards; its cover takes the spare height. */
  .album-feature-lead .album-cover{flex:1 0 auto}
  .album-placeholder{display:grid;place-items:center;width:100%;height:100%;color:var(--accent)}
  .album-card-meta{display:grid;gap:2px;padding:10px 6px 4px;min-width:0}
  .album-name{display:block;width:100%;min-height:0;padding:0;color:var(--ink);font-size:1rem;font-weight:650;line-height:1.3;text-align:left;overflow-wrap:anywhere;background:none}
  .album-feature-lead .album-name{font-size:1.25rem}
  /* Touch makes every button 48px tall, which pushed one-line titles 12px down from the cover. The
     title keeps its natural height and reaches 48px through an invisible hit area instead. */
  @media(pointer:coarse){.album-name{position:relative;min-height:0!important}.album-name::after{content:'';position:absolute;inset:-12px 0}}
  .album-card-meta>span{color:var(--muted);font-size:.8125rem}
  .album-shared-by{display:inline-flex;align-items:center;gap:6px;justify-self:start;margin-top:4px;padding:3px 10px;border-radius:var(--radius-pill);background:var(--tint);color:var(--accent);font-size:.75rem;font-weight:600;overflow-wrap:anywhere}
  .album-list-selector{position:absolute;right:14px;top:14px;z-index:2;display:grid;place-items:center;width:44px;height:44px;margin:0;border-radius:50%;background:rgb(255 255 255 / .9)}.album-list-selector input{width:20px;height:20px;min-height:0;margin:0;accent-color:var(--accent)}
  .album-more-error{margin-top:18px}
  .back-link{gap:8px;min-height:40px;margin-bottom:12px;padding:0;color:var(--accent)}
  /* The album page under the cover (option B, 2026-11-27): the icon row, month headings and grid are
     in album-page.css, shared with the public and guest pages. The count line and the people sit on
     the cover (the header's detail and aside), so nothing here draws them. */
  /* The people on the cover: overlapping avatars that toggle the person chips. Filtering shows an
     apricot mark (a fill, never text) on the stack. Colours come from the header (--meta-ink). */
  .avatar-stack{display:flex;align-items:center}.stack-avatar{position:relative;display:grid;place-items:center;flex:0 0 30px;width:30px;height:30px;margin-left:-9px;overflow:hidden;border:2px solid var(--meta-ring,var(--bg));border-radius:50%;background:var(--tint);color:var(--accent);font-size:max(10.5px,.6875rem);font-weight:750}.avatar-stack .stack-avatar:first-child{margin-left:0}.stack-avatar img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover}.stack-avatar.more{background:var(--surface);color:var(--muted)}
  .avatar-toggle{position:relative;display:inline-flex;align-items:center;flex:none;min-width:44px;min-height:44px;padding:0 6px;border-radius:var(--radius-pill);background:transparent;color:var(--meta-ink,var(--ink));touch-action:manipulation}
  .avatar-toggle:hover,.avatar-toggle.expanded{background:color-mix(in srgb,var(--meta-ink,var(--ink)) 16%,transparent)}
  .avatar-toggle.filtered{box-shadow:inset 0 0 0 2px var(--meta-ink,var(--ink))}
  .avatar-toggle:focus-visible{outline:3px solid var(--meta-ink,var(--accent));outline-offset:2px}
  .people-filtered-mark{position:absolute;top:4px;right:2px;width:12px;height:12px;border-radius:50%;background:var(--signal);box-shadow:0 0 0 2px var(--meta-ring,var(--ink))}
  /* The person chips: a row under the icon row while the avatars are open. */
  .album-people-reveal{margin:-6px 0 12px;min-width:0}
  .album-people-reveal[hidden]{display:none}
  .album-people-chips{display:flex;align-items:center;flex-wrap:nowrap;gap:6px;min-width:0;padding:4px 2px;overflow-x:auto;overflow-y:hidden;overscroll-behavior-x:contain;scrollbar-width:thin;scrollbar-color:var(--control) transparent;container-type:inline-size}
  .person-chip{flex:none;min-height:44px;max-width:min(260px,calc(100cqi - 8px));min-width:0;gap:7px;padding:5px 10px 5px 7px;border:1px solid var(--line);border-radius:22px;background:var(--surface);font-size:.875rem;text-align:left;touch-action:manipulation}
  .person-chip:focus-visible{outline-offset:-3px}
  .person-chip:hover{background:var(--surface-raised)}.person-chip.chosen{border-color:var(--accent);background:var(--selection);color:var(--accent)}
  .person-chip :global(svg){flex-shrink:0}.person-name{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;line-height:1.2}.person-name small{display:block;margin:2px 0 0;font-size:.75rem;color:inherit}
  .person-initials{position:relative;display:grid;place-items:center;flex:0 0 24px;width:24px;height:24px;overflow:hidden;border-radius:50%;background:var(--surface-raised);color:var(--ink);font-size:max(10px,.625rem);font-weight:700}
  .person-initials img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover}
  .people-status{flex:none;white-space:nowrap;font-size:.8125rem;color:var(--muted)}.people-status button{min-height:44px;padding:0 4px;color:var(--accent);text-decoration:underline}
  @media(prefers-reduced-motion:no-preference){
    .album-people-reveal:not([hidden]){animation:people-in 240ms cubic-bezier(.16,1,.3,1) both}
  }
  @keyframes people-in{from{opacity:0;transform:translateY(-8px)}}
  @media(forced-colors:active){.avatar-toggle{border:1px solid ButtonText}.person-chip.chosen{border-color:Highlight;color:Highlight}.person-chip{background:Canvas}.people-filtered-mark{background:Highlight}}
  .uploader-dim-status{margin:-6px 0 12px;color:var(--muted);font-size:.875rem}.uploader-dim-status button{min-height:44px;padding:0 6px;color:var(--accent);font-weight:650;text-decoration:underline}
  .album-archived,.hidden-collection{display:flex;align-items:center;justify-content:space-between;gap:12px;margin-bottom:16px;padding:14px 16px;border-radius:20px;background:var(--tint)}
  .album-archived p,.hidden-collection p{margin:0;font-size:.875rem;line-height:1.5}.hidden-collection strong,.hidden-collection span{display:block}.hidden-collection span{color:var(--muted)}
  .album-archived .secondary,.hidden-collection .secondary{flex:none}
  .collection-files{display:grid;margin-bottom:20px;padding:4px 14px;border-radius:20px;background:var(--surface)}
  .collection-files h2{display:flex;align-items:center;gap:8px;margin:10px 0 4px;font-size:.875rem}.collection-files h2 span{color:var(--muted);font-weight:500}
  .collection-files :global(.album-file-row){display:grid;grid-template-columns:minmax(0,1fr);height:max(3.85rem,calc(2.5em + 16px));row-gap:0}
  .collection-file{display:flex;align-items:center;gap:12px;min-height:56px;padding:6px 0;border-top:1px solid var(--line)}
  .collection-file-icon{display:grid;place-items:center;flex:0 0 40px;width:40px;height:40px;border-radius:14px;background:var(--tint);color:var(--accent)}
  .collection-file-name{min-width:0;flex:1}.collection-file-name strong,.collection-file-name small{display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.collection-file-name small{margin-top:3px;color:var(--muted);font-size:.75rem}
  .collection-file .icon-button{display:grid;place-items:center;width:44px;height:44px;min-height:44px;padding:0;color:var(--ink)}
  .shared-album-downloads{margin:12px 0}
  .album-more-list{display:grid;padding:2px 14px;border-radius:20px;background:var(--bg)}
  .album-more-list button{display:flex;align-items:center;justify-content:flex-start;gap:14px;min-height:52px;padding:0;color:var(--ink);font-size:1rem;font-weight:500}
  .album-more-list button+button{border-top:1px solid var(--line)}.album-more-list .destructive{color:var(--danger)}
  /* Dialogs */
  :global(.album-modal label+label){margin-top:16px}
  .album-note{display:flex;gap:12px;margin-top:16px;padding:14px;border-radius:18px;background:var(--tint);color:var(--accent)}.album-note :global(svg){flex:0 0 auto}.album-note strong,.album-note span{display:block}.album-note span{color:var(--ink);font-size:.8125rem;line-height:1.5}.album-note strong{margin-bottom:3px}
  .destination-modal-body{display:grid;gap:12px}.destination-modal-body .field-help{margin:0}
  .destination-chosen{margin:0;color:var(--muted);font-size:.875rem;font-weight:600;overflow-wrap:anywhere}
  .album-cover-picker{min-width:0;margin:18px 0 0;padding:0;border:0}.album-cover-picker legend{margin-bottom:8px;font-size:.875rem;font-weight:650}
  .cover-options{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px;max-height:280px;margin:12px 0;padding:3px;overflow-y:auto}
  .cover-options button{position:relative;aspect-ratio:1;padding:0;overflow:hidden;border-radius:12px;background:var(--tint)}.cover-options button.chosen{box-shadow:0 0 0 3px var(--accent)}
  .cover-options button :global(.thumbnail){width:100%;height:100%}.cover-options button>span{position:absolute;right:6px;top:6px;display:grid;place-items:center;width:24px;height:24px;border-radius:50%;background:var(--accent);color:var(--on-accent)}
  .danger{background:var(--danger)}.danger:hover:not(:disabled){background:var(--danger)}
  @media(max-width:720px){
    .album-grid{grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}.album-card{padding:6px;border-radius:20px}.album-card.stacked{padding-top:16px}.album-cover{border-radius:15px}.album-name{font-size:.9375rem}
    .album-feature-grid{grid-template-columns:repeat(2,minmax(0,1fr))}.album-feature-grid>:global(.album-feature-lead){grid-column:1/-1;grid-row:auto}
    .album-archived,.hidden-collection{align-items:stretch;flex-direction:column}
  }
  @media(prefers-reduced-motion:reduce){.album-cover{transition:none}.album-cover:active{transform:none}}
  @media(forced-colors:active){.album-scope-chip[aria-pressed=true]{border:2px solid Highlight}}
</style>
