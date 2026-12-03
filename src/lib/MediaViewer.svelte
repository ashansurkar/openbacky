<script lang="ts">
  import { onMount,onDestroy,tick } from 'svelte';
  import {registerBackLayer} from './native-back-navigation';
  import {requestSystemBars,type SystemBarsRequest} from './system-bars';
  let disposed=false;
  import { Download,Save,ChevronLeft,ChevronRight,ArrowLeft,Info,Trash2,Play,Pause,Square,X,Ellipsis,Pencil,Share2,Star,ImagePlus,FolderInput,Copy,Check,Image as ImageIcon,Crop,Images,Tag,Smartphone } from '@lucide/svelte';
  import { resource,bytes,api } from './api';
  import {showOriginalToggle} from './viewer-original';
  import { focusDialog } from './dialog';
  import AppDialog from './AppDialog.svelte';
  import DeleteImpact from './DeleteImpact.svelte';
  import Reactions from './Reactions.svelte';
  import Thumbnail from './Thumbnail.svelte';
  import ThumbnailFocusEditor from './ThumbnailFocusEditor.svelte';
  import ViewerDetails from './ViewerDetails.svelte';
  import type {Entry} from './api';
  import type VidstackVideo from './VidstackVideo.svelte';
  import {formatCaptureTime,relativeTime} from './media-presentation';
  import {schedulePreviewPrefetch} from './preview-prefetch';
  import {ElementSpring,VelocityTracker,nearestDetent,presence,present,prefersReducedMotion} from './animation';
  import {viewerTile,openFromTile,closeToTile,slideOut} from './viewer-motion';
  import {clampZoom,createTapRouter,pinchZoom,toggleZoomAt,type Point,type Zoom} from './photo-zoom';
  import {viewerSheet,trapWithin} from './viewer-sheet';
  import {createViewerPreviewSession} from './viewer-preview-session';
  import {loadPlayerPreferences,trackBottomSpace} from './video-player';
  import {desktopQuery} from './shell-layout';
  // The motion tokens and presence rules; the app shell may load them too, and Vite keeps one copy.
  import './animation/tokens.css';
  import './animation/animation.css';
  import '../viewer.css';
  const viewerSession=createViewerPreviewSession();
  type GalleryEntry={id?:string;name:string;size:number;mime?:string|null;created?:number;modified?:number;capture_time?:number|null;preview_kind?:string|null;kind?:string|null;media_width?:number|null;media_height?:number|null;focal_x?:number|null;focal_y?:number|null;focal_manual?:number|boolean;thumbnail_uncropped?:number|boolean;duration_ms?:number|null;orientation?:number|null;codec?:string|null;container?:string|null};
  export let entry:GalleryEntry&{favourite?:boolean|number};
  export let basePath:string;
  export let spaceId='';
  export let query='';
  export let reactionPath='';
  export let favouritePath='';
  export let uploader:Entry['uploader']=undefined;
  /** Where the item lives, such as "Sunday at Gran’s · 4 of 28"; the owner's folder path is used when empty. */
  export let context='';
  /** The entry whose audience (Who can see it) is shown; defaults to this entry in the owner's own library. */
  export let audienceId:string|undefined=undefined;
  let uploaderAvatarFailed=false,lastUploaderAvatar='';
  $: uploaderAvatar=uploader?.avatar_id&&uploader.avatar_version?resource('/avatars/'+encodeURIComponent(uploader.avatar_id)+'?v='+uploader.avatar_version,''):'';
  $: if(uploaderAvatar!==lastUploaderAvatar){lastUploaderAvatar=uploaderAvatar;uploaderAvatarFailed=false;}
  export let canReact=false;
  export let onReactionChanged:(reactions:{reaction:string;count:number;mine:number}[])=>void=()=>{};
  export let tagEntryId='';
  export let tagAlbumId='';
  export let canTag=true;
  export let manageTags=true;
  export let allowDownload=true;
  export let onSaveCopy:(()=>void)|undefined=undefined;
  // Actions a context supports; each stays hidden when its handler is missing.
  export let onShare:(()=>void)|undefined=undefined;
  export let onAddToAlbum:(()=>void)|undefined=undefined;
  export let onMove:(()=>void)|undefined=undefined;
  export let onCopy:(()=>void)|undefined=undefined;
  export let onSetCover:(()=>void|Promise<void>)|undefined=undefined;
  export let gallery:GalleryEntry[]=[];
  export let galleryThumbnailPath:((item:GalleryEntry)=>string)|undefined=undefined;
  let prefetchReady=false,cancelPrefetch=()=>{};
  function adjacentPreviewPath(items:GalleryEntry[],current:GalleryEntry,path:typeof galleryThumbnailPath,albumId:string){
    const index=current.id?items.findIndex(item=>item.id===current.id):-1,next=index>=0?items[index+1]:undefined;
    return next?.id&&(next.preview_kind||next.kind)==='image'?(path?.(next)||'/albums/'+albumId+'/items/'+next.id+'/thumbnail'):'';
  }
  $: prefetchPath=adjacentPreviewPath(gallery,entry,galleryThumbnailPath,tagAlbumId);
  function updatePrefetch(ready:boolean,path:string,space:string){cancelPrefetch();cancelPrefetch=ready&&path?schedulePreviewPrefetch(path,space):()=>{};}
  $: updatePrefetch(prefetchReady,prefetchPath,spaceId);
  function previewSettled(status:'ready'|'failed',path:string){if(!disposed&&path===endpoint('/thumbnail')&&status==='ready')prefetchReady=true;}
  // Sheets: Details and More. One at a time; the rest of the viewer is inert while one is open.
  let sheet:''|'details'|'more'='',playbackOpen=false,downloadsOpen=false,videoControlsVisible=true,moveChoice=false;
  function openSheet(name:'details'|'more'){const show=()=>{closeDownloads();video?.closeQuality();immersive=false;moveChoice=false;sheet=sheet===name?'':name;};if(kind==='video')void openActionDialog(show);else show();}
  function closeSheet(){sheet='';}
  // Desktops (1024px and up) show Details as a side panel: the photo resizes beside it and the
  // rest of the viewer stays usable, so arrows, F, I and Delete work while it is open.
  let sidePanel=false;
  $: sideDetails=sidePanel&&sheet==='details';
  function viewerActivity(event:PointerEvent){if(event.pointerType==='mouse'&&kind==='video')video?.revealControls();}
  async function openActionDialog(action:()=>void){if(document.fullscreenElement===viewerNode){try{await document.exitFullscreen();}catch{error='Exit fullscreen to open this dialog.';return;}}action();}
  function fromSheet(action:()=>void){sheet='';void openActionDialog(action);}
  let previewSize:number|null=null,previewSizeLoading=false,previewSizeRequest=0,previewSizeTimer:ReturnType<typeof setTimeout>|undefined;
  function closeDownloads(){downloadsOpen=false;previewSizeRequest++;clearTimeout(previewSizeTimer);previewSizeLoading=false;}
  async function loadPreviewSize(target:GalleryEntry,request:number,attempt=0){
    let retry=false;
    try{
      const response=await fetch(resource(endpoint('/download')+(query?'&':'?')+'quality=preview',spaceId),{method:'HEAD',cache:'no-store'}),length=response.headers.get('Content-Length');
      if(disposed||!downloadsOpen||entry!==target||request!==previewSizeRequest)return;
      if(response.ok&&length!==null&&Number.isSafeInteger(Number(length))&&Number(length)>=0){previewSize=Number(length);previewSizeLoading=false;return;}
      retry=([202,409].includes(response.status)&&attempt<60)||((response.ok&&length===null||[400,408,425,429,500,502,503,504].includes(response.status))&&attempt<3);
    }catch{retry=attempt<3;}
    if(disposed||!downloadsOpen||entry!==target||request!==previewSizeRequest)return;
    if(retry)previewSizeTimer=setTimeout(()=>void loadPreviewSize(target,request,attempt+1),3000);
    else previewSizeLoading=false;
  }
  function toggleDownloads(){
    if(downloadsOpen){closeDownloads();return;}
    sheet='';immersive=false;downloadsOpen=true;if(kind!=='image')return;
    const request=++previewSizeRequest;
    previewSize=null;previewSizeLoading=true;void loadPreviewSize(entry,request);
  }
  export let onPrevious:(()=>void)|undefined=undefined;
  export let onNext:(()=>void|Promise<void>)|undefined=undefined;
  export let onSlideshowPrevious:(()=>void)|null|undefined=undefined;
  export let onSlideshowNext:(()=>void|Promise<void>)|null|undefined=undefined;
  let presenting=false,presentationPaused=false,presentationTimer:ReturnType<typeof setTimeout>|undefined,previewReadyStatus:''|'ready'|'failed'='',viewerNode:HTMLElement;
  $: nextSlide=onSlideshowNext===undefined?onNext:onSlideshowNext||undefined;
  $: previousSlide=onSlideshowPrevious===undefined?onPrevious:onSlideshowPrevious||undefined;
  function slideshowNext(){return nextSlide;}
  function slideshowPrevious(){return previousSlide;}
  async function advancePresentation(manual=false){if(!presenting||presentationPaused&&!manual||!slideshowNext())return;const previous=entry;try{await slideshowNext()?.();await tick();}catch{/* Keep the current slide when the next page cannot be loaded. */}if(presenting&&entry===previous)presentationPaused=true;}
  function schedulePresentation(){clearTimeout(presentationTimer);if(!presenting||presentationPaused)return;if(kind==='video'||!previewReadyStatus)return;if(slideshowNext())presentationTimer=setTimeout(()=>void advancePresentation(),previewReadyStatus==='failed'?4000:8000);else presentationPaused=true;}
  function thumbnailSettled(status:'ready'|'failed',path:string){if(path!==endpoint('/thumbnail')||previewReadyStatus)return;releaseOpening?.();releaseOpening=undefined;previewReadyStatus=status;schedulePresentation();}
  async function startPresentation(){presenting=true;sheet='';immersive=false;presentationPaused=false;adjusting=false;closeDownloads();resetZoom();schedulePresentation();video?.resumePlayback();void nativeVideo?.play().catch(()=>{});try{await viewerNode.requestFullscreen?.();}catch{/* The full-window viewer still works when browser fullscreen is unavailable. */}}
  function stopPresentation(){presenting=false;presentationPaused=false;clearTimeout(presentationTimer);video?.pausePlayback();nativeVideo?.pause();if(document.fullscreenElement===viewerNode)void document.exitFullscreen().catch(()=>{});}
  function togglePresentationPause(){presentationPaused=!presentationPaused;if(presentationPaused){clearTimeout(presentationTimer);video?.pausePlayback();nativeVideo?.pause();}else{schedulePresentation();video?.resumePlayback();void nativeVideo?.play().catch(()=>{});}}
  function presentationEnded(){if(!presenting||presentationPaused)return;if(slideshowNext())void advancePresentation();else{presentationPaused=true;video?.pausePlayback();nativeVideo?.pause();}}
  function endpoint(action:string){return basePath+action+(query?'?'+query:'');}
  export let onClose:()=>void;
  export let renamePath='';
  export let onRenamed:(id:string,name:string)=>void=()=>{};
  let renameOpen=false,renameBusy=false,renameError='',draftName='';
  function openRename(){draftName=entry.name;renameError='';renameOpen=true;}
  async function saveName(event:SubmitEvent){
    event.preventDefault();
    const id=entry.id,name=draftName.trim();
    if(renameBusy||!id||!renamePath||!name)return;
    renameBusy=true;renameError='';
    try{
      const response=await api(renamePath,'PATCH',{name});
      const savedName=response.entry?.name??name;
      if(entry.id===id)entry.name=savedName;
      onRenamed(id,savedName);renameOpen=false;
    }catch(reason){renameError=(reason as Error).message;}finally{renameBusy=false;}
  }
  export let onDelete:(()=>void|Promise<void>)|undefined=undefined;
  /** The Android app's Photos, for a photo also on this phone: Free up for this one (verified again first). */
  export let onRemoveFromPhone:(()=>void)|undefined=undefined;
  export let onFocalChanged:((entry:Entry)=>void)|undefined=undefined;
  let adjusting=false,resettingFocal=false,focalError='';
  async function resetFocal(){if(!entry.id||resettingFocal)return;resettingFocal=true;focalError='';try{const response=await fetch(resource('/entries/'+entry.id+'/focal-point',spaceId),{method:'DELETE',headers:{'X-Openbacky':'1'}}),result=await response.json();if(!response.ok)throw Error(result.error||'The thumbnail could not be restored.');onFocalChanged?.(result.entry);}catch(reason){focalError=(reason as Error).message;}finally{resettingFocal=false;}}
  let confirmDelete=false,deleting=false,deleteError='',deleteImpactReady=false;
  $: ownerDeletion=basePath.startsWith('/entries/')||basePath.startsWith('/albums/');
  async function confirmTrash(){if(!onDelete||deleting||(ownerDeletion&&!deleteImpactReady))return;deleting=true;deleteError='';try{await onDelete();confirmDelete=false;}catch(reason){deleteError=(reason as Error).message;}finally{deleting=false;}}
  // Favourite: the star turns apricot, a short note confirms it, and the reward spring plays.
  let favourite=!!entry.favourite,favouriteBusy=false,favouriteEntry=entry,starNode:HTMLElement,sparkNode:HTMLElement,note='',noteNode:HTMLElement,noteTimer:ReturnType<typeof setTimeout>|undefined;
  $: if(entry!==favouriteEntry){favouriteEntry=entry;favourite=!!entry.favourite;}
  function showNote(message:string){note=message;clearTimeout(noteTimer);if(noteNode)void present(noteNode,true);noteTimer=setTimeout(()=>{if(noteNode)void present(noteNode,false);},1800);}
  function reward(){
    if(!starNode)return;
    const star=new ElementSpring(starNode,{scale:1},'reward');star.jump({scale:.55});void star.to({scale:1}).then(settled=>{if(settled)star.clear();});
    if(sparkNode&&!prefersReducedMotion()){const spark=new ElementSpring(sparkNode,{scale:.4,opacity:1},'fade');void spark.to({scale:1.6,opacity:0}).then(()=>spark.clear());}
  }
  async function toggleFavourite(){
    if(favouriteBusy||!favouritePath)return;const target=entry;favouriteBusy=true;
    try{const result=await api(favouritePath,favourite?'DELETE':'PUT',{});if(target!==entry)return;favourite=!!result.favourite;entry.favourite=favourite;showNote(favourite?'Added to favourites':'Removed from favourites');if(favourite){reward();}}
    catch(reason){if(target===entry)showNote((reason as Error).message);}
    finally{favouriteBusy=false;}
  }
  let nativePlaying=false;
  let playbackType='original',playbackStatus='',qualities:number[]=[];
  let source='',error='',loading=true,video:VidstackVideo|undefined,nativeVideo:HTMLVideoElement|undefined,VideoComponent:typeof VidstackVideo|undefined,resumeAt=0,revision=0,retrying=false,retryError='',playbackFailed=false,playerLoadFailed=false,nativeSource='',nativeFailed=false,canRetryPreview=false,mediaDetails:any=null,mediaTimer:ReturnType<typeof setTimeout>,playbackTimer:ReturnType<typeof setTimeout>;
  let originalUrl='',originalLoading=false,originalError='',originalPixels='',originalController:AbortController|undefined;
  // Tapping the photo hides every control and shows it on black; another tap brings them back.
  let immersive=false,gestureMoved=false;
  $: chromeHidden=kind==='video'?!videoControlsVisible&&!sheet&&!downloadsOpen&&!confirmDelete:immersive;
  // Android bar icons follow the surface: dark icons over the light viewer, light ones on black.
  let systemBars:SystemBarsRequest|undefined;
  $: systemBars?.set(chromeHidden||presenting||kind==='video'?'dark':'light');
  let scale=1,translateX=0,translateY=0,startX=0,startY=0,startTranslateX=0,startTranslateY=0,dragging=false,pinching=false,pinchDistance=0,lastEntry=entry;
  // Pinch and pan follow the fingers 1:1 with no easing; the spring plays only on release.
  let pinchStart:Zoom={scale:1,x:0,y:0},pinchMid:Point={x:0,y:0};
  // A single tap waits only a short window for a second one; a double tap zooms.
  const taps=createTapRouter(()=>{if(!presenting){immersive=!immersive;closeDownloads();}},point=>toggleZoom(point));
  const pointers=new Map<number,{x:number;y:number}>();
  // Open and close grow from, and return to, the grid tile; drags follow the finger before they commit.
  let viewerPhase:'opening'|'open'='opening',opener:Element|null=null,openedEntry=entry,releaseOpening:(()=>void)|undefined;
  let dismissing=false,gestureAxis:''|'x'|'down'|'other'='',arrival=0,atTop=true;
  let stageShell:HTMLElement,liftNode:HTMLElement,slideNode:HTMLElement|undefined,backdropNode:HTMLElement,topbarNode:HTMLElement;
  let lift:ElementSpring|undefined,slide:ElementSpring|undefined,backdrop:ElementSpring|undefined,slideFor:HTMLElement|undefined;
  const tracker=new VelocityTracker();
  function slideSpring(){if(!slideNode)return undefined;if(slideFor!==slideNode){slideFor=slideNode;slide=new ElementSpring(slideNode,{x:0,y:0,scale:1,opacity:1},'space');}return slide;}
  function settleSlide(values:Record<string,number>,velocity:Record<string,number>={}){const spring=slideSpring();if(!spring)return;void spring.to(values,{velocity}).then(settled=>{if(settled&&!spring.value.x&&!spring.value.y&&spring.value.scale===1&&spring.value.opacity===1)spring.clear();});}
  function surface(){return viewerNode?.querySelector<HTMLElement>('.image-surface,.video-stage')||null;}
  function requestClose(){
    if(renameOpen){if(!renameBusy)renameOpen=false;return;}
    if(kind==='image'&&!presenting&&scale===1&&document.fullscreenElement!==viewerNode)closeToTile(surface(),viewerTile(entry===openedEntry?opener:null,entry.name,viewerNode),backdrop?.value.opacity??1);
    onClose();
  }
  function go(direction:-1|1,velocity=0){const navigate=direction>0?onNext:onPrevious;if(!navigate)return;if(kind==='image'&&scale===1)slideOut(surface(),direction,velocity);slideSpring()?.jump({x:0,y:0,scale:1,opacity:0});arrival=direction;navigate();}
  async function arrive(){
    const direction=arrival;arrival=0;dismissing=false;
    await tick();
    const spring=slideSpring();if(!spring)return;
    if(!direction){spring.jump({x:0,y:0,scale:1,opacity:1});spring.clear();return;}
    // The next item arrives from the side it was swiped in from; the outgoing copy carries the old one away.
    spring.jump({x:direction*Math.min(innerWidth*.3,240),y:0,scale:1,opacity:0});settleSlide({x:0,opacity:1});
  }
  function surfaceBox(){return viewerNode?.querySelector('.image-surface')?.getBoundingClientRect();}
  /** A viewport point relative to the picture's centre. */
  function fromCentre(x:number,y:number):Point{const box=surfaceBox();return box?{x:x-box.left-box.width/2,y:y-box.top-box.height/2}:{x:0,y:0};}
  function applyZoom(zoom:Zoom){scale=zoom.scale;translateX=zoom.x;translateY=zoom.y;}
  // Back inside the limits; with the gesture over, the picture's transition makes this the release spring.
  function settlePan(){const box=surfaceBox();if(!box)return;applyZoom(clampZoom({scale,x:translateX,y:translateY},box));}
  $: kind=entry.preview_kind||entry.kind;
  $: isImage=kind==='image'||mediaDetails?.kind==='image'||!!entry.mime?.startsWith('image/');
  $: headingCapture=mediaDetails?.captureTime||entry.capture_time||0;
  $: headingDate=headingCapture?formatCaptureTime(headingCapture,isImage,{weekday:'long',day:'numeric',month:'long',year:'numeric',hour:'numeric',minute:'2-digit'}):new Date(entry.created||Date.now()).toLocaleString(undefined,{weekday:'long',day:'numeric',month:'long',year:'numeric',hour:'numeric',minute:'2-digit'});
  function shortDate(value:number,image:boolean){const options:Intl.DateTimeFormatOptions={weekday:'short',day:'numeric',month:'short',hour:'numeric',minute:'2-digit'};if(new Date(value).getFullYear()!==new Date().getFullYear())options.year='numeric';return formatCaptureTime(value,image,options);}
  $: topDate=shortDate(headingCapture||entry.created||Date.now(),isImage&&!!headingCapture);
  $: folderPlace=typeof mediaDetails?.libraryPath==='string'?mediaDetails.libraryPath.split(' / ').slice(0,-1).map((part:string,index:number)=>index===0&&part==='OpenBacky'?'openBacky storage':part):[];
  $: place=context||(folderPlace.length?[folderPlace[0],...folderPlace.slice(1).slice(-1)].join(' · '):kind==='pdf'?'First page preview':entry.name);
  $: audienceEntry=audienceId!==undefined?audienceId:basePath.startsWith('/entries/')&&entry.id?entry.id:'';
  $: imageAspect=Number(entry.media_width||mediaDetails?.width)>0&&Number(entry.media_height||mediaDetails?.height)>0?Number(entry.media_width||mediaDetails.width)/Number(entry.media_height||mediaDetails.height):0;
  $: videoAspect=Number(mediaDetails?.width||entry.media_width)>0&&Number(mediaDetails?.height||entry.media_height)>0?Number(mediaDetails?.width||entry.media_width)/Number(mediaDetails?.height||entry.media_height):16/9;
  $: addedBy=uploader?relativeTime((entry as {added_at?:number}).added_at||entry.created||0):'';
  async function playback(resume=false,quiet=false){
    const target=entry;clearTimeout(playbackTimer);
    if(!quiet){loading=true;error='';playbackFailed=false;nativeFailed=false;nativeSource='';resumeAt=resume?video?.currentTime()||0:0;source='';}
    try{
      const response=await fetch(resource(endpoint('/playback')+(originalChosen?'':(query?'&':'?')+'adaptive=1'),spaceId),{cache:'no-store'}),data=await response.json();
      if(disposed||target!==entry)return;
      if(!response.ok)throw new Error(data.error);
      if(typeof data.url!=='string'||!data.url)throw new Error('Video playback is unavailable. Try again.');
      const nextType=data.type||'original';
      if(!quiet||data.url!==source||nextType!==playbackType){if(quiet)resumeAt=video?.currentTime()||0;source=data.url;playbackType=nextType;if(quiet&&nextType==='hls'&&!playerLoadFailed&&(!nativeSource||nativeFailed)){error='';playbackFailed=false;nativeFailed=false;nativeSource='';}}
      playbackStatus=data.status||'';
      qualities=playbackType==='hls'&&Array.isArray(data.qualities)?data.qualities.filter((value:unknown)=>Number.isSafeInteger(value)&&Number(value)>0):[];
      if(playbackStatus==='pending'||playbackStatus==='processing')playbackTimer=setTimeout(()=>void playback(false,true),5000);
    }catch(e){if(!disposed&&target===entry){if(!quiet)error=(e as Error).message;else playbackTimer=setTimeout(()=>void playback(false,true),5000);}}
    finally{if(!quiet&&!disposed&&target===entry)loading=false;}
  }
  // The Playback sheet's Original plays the file as uploaded through the same player.
  let originalChosen=loadPlayerPreferences().quality==='original';
  function chooseOriginal(original:boolean){if(original===originalChosen)return;originalChosen=original;void playback(true);}
  async function originalPlayback(){
    const target=entry,controller=new AbortController(),timer=setTimeout(()=>controller.abort(),10000);
    try{
      const response=await fetch(resource(endpoint('/playback'),spaceId),{cache:'no-store',signal:controller.signal}),data=await response.json();
      if(disposed||target!==entry)return;
      if(!response.ok||typeof data.url!=='string'||!data.url)throw new Error(data.error||'Original video is unavailable.');
      nativeSource=data.url;
    }catch{if(!disposed&&target===entry){nativeFailed=true;error='Video playback is unavailable. Download the original to open it in another player.';}}
    finally{clearTimeout(timer);}
  }
  function playbackError(){if(playbackFailed)return;playbackFailed=true;void originalPlayback();}
  async function loadPlayer(){
    let timer:ReturnType<typeof setTimeout>|undefined;
    try{
      const component=await Promise.race([import('./VidstackVideo.svelte'),new Promise<never>((_,reject)=>{timer=setTimeout(()=>reject(Error('Player load timed out.')),8000);})]);
      if(!disposed){VideoComponent=component.default;playerLoadFailed=false;}
    }
    catch{if(!disposed){playerLoadFailed=true;void originalPlayback();}}
    finally{clearTimeout(timer);}
  }
  async function retryPreview(){if(retrying)return;retrying=true;retryError='';try{const response=await fetch(resource(basePath+'/retry-preview',spaceId),{method:'POST',headers:{'X-Openbacky':'1'}});if(!response.ok){const result=await response.json();throw Error(result.error||'The preview could not be queued.');}viewerSession.forget(resource(endpoint('/thumbnail'),spaceId));revision++;void loadMediaInfo();}catch(e){retryError=(e as Error).message;}finally{retrying=false;}}
  async function loadMediaInfo(){clearTimeout(mediaTimer);const target=entry;try{const response=await fetch(resource(endpoint('/media'),spaceId));if(!response.ok)return;const data=await response.json();if(disposed||target!==entry)return;mediaDetails=data;canRetryPreview=data.canRetryPreview===true;if(['pending','processing','thumbnail_ready'].includes(data.status)&&!canRetryPreview)mediaTimer=setTimeout(loadMediaInfo,5000);}catch{/* Preview controls remain hidden when status cannot be read. */}}
  async function showOriginal(){if(originalLoading||originalUrl||kind!=='image'||!allowDownload)return;originalLoading=true;originalError='';const controller=new AbortController();originalController=controller;try{const response=await fetch(resource(endpoint('/download'),spaceId),{cache:'no-store',signal:controller.signal});if(!response.ok)throw Error('The original could not be loaded.');const blob=await response.blob();if(controller.signal.aborted)return;originalUrl=URL.createObjectURL(blob.slice(0,blob.size,entry.mime||mediaDetails?.mime||blob.type));resetZoom();}catch(reason){if(!controller.signal.aborted)originalError=(reason as Error).message;}finally{if(originalController===controller)originalLoading=false;}}
  function originalFailed(){originalLoading=false;if(originalUrl)URL.revokeObjectURL(originalUrl);originalUrl='';originalPixels='';originalError='This browser cannot display the original, or access changed. You can try downloading it instead.';}
  function usePreview(){clearOriginal();previewReadyStatus='';resetZoom();}
  function toggleOriginal(){if(originalUrl)usePreview();else void showOriginal();}
  // The top bar's quick Original toggle, beside Details; More and Details keep their own.
  $: originalToggle=!!originalUrl||showOriginalToggle({kind:kind||'',allowDownload,mime:entry.mime||mediaDetails?.mime,width:entry.media_width||mediaDetails?.width,height:entry.media_height||mediaDetails?.height});
  function clearOriginal(){originalController?.abort();originalController=undefined;if(originalUrl)URL.revokeObjectURL(originalUrl);originalUrl='';originalPixels='';originalLoading=false;originalError='';}
  function resetZoom(){scale=1;translateX=0;translateY=0;dragging=false;pinching=false;pointers.clear();}
  function toggleZoom(point:Point){if(kind!=='image')return;const box=surfaceBox();if(!box)return;const next=toggleZoomAt({scale,x:translateX,y:translateY},point,box);if(next.scale===1)resetZoom();else applyZoom(next);}
  function wheel(event:WheelEvent){if(kind!=='image'||(!event.ctrlKey&&!event.metaKey))return;event.preventDefault();scale=Math.min(4,Math.max(1,scale-event.deltaY*.003));if(scale===1){translateX=0;translateY=0;}}
  function distance(){const [a,b]=[...pointers.values()];return a&&b?Math.hypot(a.x-b.x,a.y-b.y):0;}
  function midpoint(){const [a,b]=[...pointers.values()];return a&&b?fromCentre((a.x+b.x)/2,(a.y+b.y)/2):{x:0,y:0};}
  /** Starts a one-finger pan from wherever the picture is now, such as when one finger of a pinch lifts. */
  function startPan(x:number,y:number){startX=x;startY=y;startTranslateX=translateX;startTranslateY=translateY;dragging=true;}
  // One router for taps, double taps, pinch, pan, swipes and the drag that scrubs the close.
  function pointerDown(event:PointerEvent){if(kind!=='image'||event.button!==0||(event.target as Element).closest('button,a'))return;if(!pointers.size)gestureMoved=false;pointers.set(event.pointerId,{x:event.clientX,y:event.clientY});(event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);if(pointers.size===2){gestureMoved=true;taps.cancel();pinching=true;dragging=false;pinchDistance=distance();pinchStart={scale,x:translateX,y:translateY};pinchMid=midpoint();return;}startPan(event.clientX,event.clientY);gestureAxis='';tracker.reset();tracker.add(event.timeStamp,event.clientX,event.clientY);}
  function pointerMove(event:PointerEvent){
    if(!pointers.has(event.pointerId))return;
    if(Math.hypot(event.clientX-startX,event.clientY-startY)>=12){gestureMoved=true;taps.cancel();}
    pointers.set(event.pointerId,{x:event.clientX,y:event.clientY});
    if(pinching&&pointers.size>=2){applyZoom(pinchZoom(pinchStart,pinchMid,pinchDistance,midpoint(),distance()));return;}
    if(dragging&&scale===1&&!presenting&&viewerPhase==='open'){
      const dx=event.clientX-startX,dy=event.clientY-startY;tracker.add(event.timeStamp,event.clientX,event.clientY);
      if(!gestureAxis&&Math.hypot(dx,dy)>=12)gestureAxis=Math.abs(dx)>Math.abs(dy)*1.25?'x':dy>0&&dy>Math.abs(dx)*1.25&&atTop?'down':'other';
      if(gestureAxis==='x')slideSpring()?.jump({x:(dx<0?onNext:onPrevious)?dx:dx*.3});
      else if(gestureAxis==='down'){const pulled=Math.max(0,dy),progress=Math.min(1,pulled/(innerHeight*.5));dismissing=pulled>0;slideSpring()?.jump({y:pulled,scale:1-progress*.3});backdrop?.jump({opacity:1-progress*.85});}
      return;
    }
    if(!dragging||scale===1)return;
    translateX=startTranslateX+(event.clientX-startX);translateY=startTranslateY+(event.clientY-startY);
  }
  function pointerUp(event:PointerEvent){
    if(!pointers.has(event.pointerId))return;
    const dx=event.clientX-startX,dy=event.clientY-startY,wasPinching=pinching;tracker.add(event.timeStamp,event.clientX,event.clientY);
    const speed=tracker.velocity();pointers.delete(event.pointerId);if(pointers.size<2)pinching=false;dragging=false;
    const axis=gestureAxis;gestureAxis='';
    // One finger of a pinch lifts: the other keeps panning from here, still without easing.
    const remaining=[...pointers.values()][0];
    if(wasPinching&&remaining&&event.type!=='pointercancel'){startPan(remaining.x,remaining.y);return;}
    settlePan();
    if(event.type==='pointercancel'){taps.cancel();gestureMoved=true;settleSlide({x:0,y:0,scale:1});void backdrop?.to({opacity:1});dismissing=false;return;}
    if(wasPinching||pointers.size){settleSlide({x:0,y:0,scale:1});return;}
    if(axis==='down'){
      // Release velocity decides: a flick closes from wherever the finger let go.
      if(nearestDetent([0,innerHeight],Math.max(0,dy),speed.y)>0)requestClose();
      else{settleSlide({y:0,scale:1},{y:speed.y});void backdrop?.to({opacity:1});dismissing=false;}
      return;
    }
    if(axis==='x'){
      const direction=dx<0?1:-1,navigate=direction>0?onNext:onPrevious,flick=Math.abs(speed.x)>500&&Math.sign(speed.x)===Math.sign(dx);
      if(!presenting&&navigate&&(Math.abs(dx)>Math.min(innerWidth*.25,160)||flick)){go(direction,speed.x);return;}
      if(presenting&&(Math.abs(dx)>60||flick)){settleSlide({x:0});if(dx<0)void advancePresentation(true);else slideshowPrevious()?.();return;}
      settleSlide({x:0},{x:speed.x});return;
    }
    if(!presenting&&scale===1&&dy<-64&&Math.abs(dy)>Math.abs(dx)*1.25){openSheet('details');return;}
    // Taps from touch, pen and mouse all go through one router, so a double tap (or double
    // click) zooms exactly once; Android also sends dblclick after a double tap, which is ignored.
    if(!gestureMoved&&Math.abs(dx)<12&&Math.abs(dy)<12)taps.tap(fromCentre(event.clientX,event.clientY));
  }
  function videoSwipe(node:HTMLElement){
    let start:{id:number;x:number;y:number}|null=null;
    const down=(event:PointerEvent)=>{if(kind!=='video'||!event.isPrimary||event.button!==0||event.composedPath().some(target=>target instanceof Element&&!!target.closest('button,a,input,select,[role="slider"],.video-controls,.viewer-sheet')))return;start={id:event.pointerId,x:event.clientX,y:event.clientY};};
    const up=(event:PointerEvent)=>{if(!start||event.pointerId!==start.id)return;const dx=event.clientX-start.x,dy=event.clientY-start.y;start=null;if(Math.abs(dx)<60||Math.abs(dx)<=Math.abs(dy)*1.25)return;const navigate=presenting?dx<0?slideshowNext():slideshowPrevious():dx<0?onNext:onPrevious;if(!navigate)return;event.preventDefault();event.stopPropagation();viewerNode.focus({preventScroll:true});arrival=dx<0?1:-1;if(presenting&&dx<0)void advancePresentation(true);else navigate();};
    const cancel=()=>start=null;
    node.addEventListener('pointerdown',down,true);window.addEventListener('pointerup',up,true);window.addEventListener('pointercancel',cancel,true);
    return{destroy(){node.removeEventListener('pointerdown',down,true);window.removeEventListener('pointerup',up,true);window.removeEventListener('pointercancel',cancel,true);}};
  }
  // The photo lifts as Details rises, and fills the screen on black.
  let detailsLift=0;
  function stageTarget(){
    if(!stageShell||!topbarNode)return{x:0,y:0,scale:1};
    const shell=stageShell.getBoundingClientRect(),centre=shell.top+shell.height/2;
    if(detailsLift>0){
      const top=topbarNode.getBoundingClientRect().bottom,room=Math.max(96,innerHeight*.42-top-8),fit=Math.min(1,room/Math.max(1,shell.height));
      return{x:0,y:(top+room/2-centre)*detailsLift,scale:1-(1-fit)*detailsLift};
    }
    const picture=viewerNode?.querySelector<HTMLElement>('.image-surface');
    if(immersive&&kind==='image'&&scale===1&&picture?.offsetWidth&&picture.offsetHeight){
      const fill=Math.min(innerWidth/picture.offsetWidth,innerHeight/picture.offsetHeight);
      return{x:0,y:innerHeight/2-centre,scale:Math.max(1,fill)};
    }
    return{x:0,y:0,scale:1};
  }
  function placeStage(animate=true){
    if(!liftNode)return;
    lift??=new ElementSpring(liftNode,{x:0,y:0,scale:1},'space');
    const target=stageTarget(),spring=lift;
    if(!animate){spring.jump(target);return;}
    void spring.to(target).then(settled=>{if(settled&&!target.y&&target.scale===1)spring.clear();});
  }
  function onLift(progress:number,animate:boolean){detailsLift=sidePanel?0:progress;placeStage(animate);}
  // The side panel takes room from the stage at once; the photo then springs from its old box
  // into the new one with a transform (FLIP), never by animating its size.
  let sideShown=false;
  $: if(liftNode&&sideDetails!==sideShown){sideShown=sideDetails;void flipStage(surface()?.getBoundingClientRect());}
  async function flipStage(before:DOMRect|undefined){
    await tick();
    const after=surface()?.getBoundingClientRect();
    if(!liftNode||!before?.width||!after?.width||prefersReducedMotion())return;
    lift??=new ElementSpring(liftNode,{x:0,y:0,scale:1},'space');
    const spring=lift;
    spring.jump({x:before.left+before.width/2-(after.left+after.width/2),y:before.top+before.height/2-(after.top+after.height/2),scale:before.width/after.width});
    void spring.to({x:0,y:0,scale:1}).then(settled=>{if(settled)spring.clear();});
  }
  $: if(liftNode)placeStage(immersive||!immersive);
  function focusIn(event:FocusEvent){if(kind==='video')video?.revealControls();if(immersive&&(event.target as Element)?.closest?.('.viewer-chrome'))immersive=false;}
  function keydown(event:KeyboardEvent){
    if(event.key==='Tab'){const openSheet=sideDetails?null:viewerNode.querySelector<HTMLElement>('.viewer-sheet[data-open]');trapWithin(event,openSheet||viewerNode);if(immersive&&!event.defaultPrevented)immersive=false;return;}
    if(event.key==='Escape'){event.stopPropagation();if(adjusting){adjusting=false;event.preventDefault();}else if(presenting){stopPresentation();event.preventDefault();}else if(video?.closeQuality()){event.preventDefault();}else if(downloadsOpen){closeDownloads();event.preventDefault();}else if(sheet){sheet='';event.preventDefault();}else if(document.fullscreenElement===viewerNode){event.preventDefault();void document.exitFullscreen().catch(()=>{});}else requestClose();}
    else if(adjusting||(sheet&&!sideDetails))return;
    else if((event.target as HTMLElement).closest('input,textarea,select,[contenteditable=true]'))return;
    else if(event.ctrlKey||event.metaKey||event.altKey)return;
    else if(!presenting&&event.key.toLowerCase()==='f'&&favouritePath&&!favouriteBusy){event.preventDefault();void toggleFavourite();}
    else if(!presenting&&event.key.toLowerCase()==='i'){event.preventDefault();openSheet('details');}
    // The Mac delete key sends Backspace. Either only asks; nothing moves to Trash without the confirmation.
    else if(!presenting&&(event.key==='Delete'||event.key==='Backspace')&&onDelete&&!confirmDelete){event.preventDefault();void openActionDialog(()=>confirmDelete=true);}
    else if(kind==='image'&&!presenting&&event.key===' '&&event.target===viewerNode){event.preventDefault();immersive=!immersive;}
    else if(presenting&&event.key===' '){event.preventDefault();togglePresentationPause();}
    else if(event.key==='ArrowLeft'&&(presenting?slideshowPrevious():onPrevious)){event.preventDefault();if(presenting)slideshowPrevious()?.();else go(-1);}
    else if(event.key==='ArrowRight'&&(presenting?slideshowNext():onNext)){event.preventDefault();if(presenting)void advancePresentation(true);else go(1);}
    else if((event.key==='+'||event.key==='=')&&kind==='image'){event.preventDefault();scale=Math.min(4,scale+.5);}
    else if(event.key==='-'&&kind==='image'){event.preventDefault();scale=Math.max(1,scale-.5);settlePan();}
  }
  $: if(entry!==lastEntry){lastEntry=entry;void arrive();taps.cancel();moveChoice=false;videoControlsVisible=true;cancelPrefetch();prefetchReady=false;adjusting=false;focalError='';clearTimeout(playbackTimer);closeDownloads();confirmDelete=false;deleteError='';previewSize=null;qualities=[];nativeSource='';nativeFailed=false;nativePlaying=false;clearOriginal();previewReadyStatus='';resetZoom();revision++;mediaDetails=null;canRetryPreview=false;void loadMediaInfo();if(kind==='video'){void loadPlayer();void playback();}schedulePresentation();}
  // Escape can arrive before focus has moved into the viewer; overlays that were already open must not take it.
  const overlays='[role=dialog],[role=alertdialog],.dropdown-panel';let olderOverlays=new Set<Element>();
  function earlyEscape(event:KeyboardEvent){const target=event.target as Element|null;if(event.key!=='Escape'||!viewerNode||!target||viewerNode.contains(target))return;const host=target.closest?.(overlays);if(host&&!olderOverlays.has(host))return;event.stopImmediatePropagation();keydown(event);event.preventDefault();}
  onMount(()=>{
    olderOverlays=new Set(document.querySelectorAll(overlays));olderOverlays.delete(viewerNode);
    const desktop=matchMedia(desktopQuery),syncSide=()=>sidePanel=desktop.matches;syncSide();desktop.addEventListener('change',syncSide);
    const removePreviewBack=registerBackLayer(()=>presenting?stopPresentation():requestClose());
    systemBars=requestSystemBars(chromeHidden||presenting||kind==='video'?'dark':'light');
    if(noteNode)presence(noteNode,'toast');
    opener=document.activeElement;
    backdrop=new ElementSpring(backdropNode,{opacity:0},'fade');void backdrop.to({opacity:1});
    const tile=viewerTile(opener,entry.name,viewerNode),first=surface();
    if(first&&kind==='image'&&imageAspect)releaseOpening=openFromTile(first,tile)||undefined;
    // Without a tile to grow from, the picture fades in.
    if(!releaseOpening&&slideNode){const spring=slideSpring();spring?.jump({opacity:0});void spring?.to({opacity:1},{spring:'fade'}).then(settled=>{if(settled)spring.clear();});}
    requestAnimationFrame(()=>{if(viewerPhase==='opening')viewerPhase='open';});
    const previous=document.body.style.overflow;document.body.style.overflow='hidden';
    const resize=()=>placeStage(false);addEventListener('resize',resize);
    // The video's glass bar floats just above the action bar, which overlays the picture.
    const stopBottomSpace=trackBottomSpace(viewerNode);
    void loadMediaInfo();if(kind==='video'){void loadPlayer();void playback();}else loading=false;
    return()=>{stopBottomSpace();desktop.removeEventListener('change',syncSide);disposed=true;removePreviewBack();systemBars?.release();systemBars=undefined;removeEventListener('resize',resize);clearTimeout(mediaTimer);clearTimeout(playbackTimer);document.body.style.overflow=previous;};
  });
  onDestroy(()=>{disposed=true;releaseOpening?.();taps.cancel();clearTimeout(noteTimer);viewerSession.clear();cancelPrefetch();clearTimeout(presentationTimer);closeDownloads();clearOriginal();if(document.fullscreenElement===viewerNode)void document.exitFullscreen().catch(()=>{});});
  $: actionLabel=kind==='video'?'Video actions':kind==='image'?'Photo actions':'File actions';
  $: canSlideshow=kind==='image'||kind==='video';
  $: canRename=!!renamePath&&(kind==='image'||kind==='video');
  $: canAdjust=kind==='image'&&!!onFocalChanged&&!!entry.id;
</script>
<svelte:window onkeydowncapture={earlyEscape} onpointerdown={event=>{const target=event.target as Element;if(downloadsOpen&&!target.closest('.download-control,.more-sheet'))closeDownloads();}}/>
<div class="modal-backdrop viewer-backdrop" role="presentation"><div bind:this={viewerNode} class="modal media-viewer" class:phase-opening={viewerPhase==='opening'} class:dismissing class:immersive={chromeHidden} class:presenting class:sheet-open={!!sheet&&!sideDetails} class:details-open={sheet==='details'} class:side-panel={sidePanel} class:details-side={sideDetails} data-chrome={chromeHidden?'hidden':'shown'} data-kind={kind} role="dialog" aria-modal="true" aria-labelledby="media-title" tabindex="-1" use:focusDialog onkeydown={keydown} onpointermove={viewerActivity} onfocusin={focusIn}>
  <div class="viewer-backdrop-layer" bind:this={backdropNode} aria-hidden="true"></div>
  <div class="viewer-black" aria-hidden="true"></div>
  <header class="viewer-topbar viewer-chrome" bind:this={topbarNode} inert={(!!sheet&&!sideDetails)||playbackOpen}>
    <button class="viewer-round" aria-label="Close preview" onclick={requestClose}><ArrowLeft size={22}/></button>
    <div class="viewer-heading"><h2 id="media-title" class="visually-hidden">{entry.name}</h2><p class="viewer-date">{topDate}</p><p class="viewer-place">{place}</p></div>
    {#if originalToggle}<button class="viewer-original" aria-pressed={!!originalUrl} aria-busy={originalLoading||undefined} aria-disabled={originalLoading||undefined} title={originalUrl?'Back to the preview':'Show the original'} onclick={toggleOriginal}>{#if originalLoading}<span class="original-ring" aria-hidden="true"></span>{:else if originalUrl}<Check class="original-check" size={16} aria-hidden="true"/>{:else}<ImageIcon size={16} aria-hidden="true"/>{/if}<span>Original</span></button>{/if}
    <button class="viewer-round" aria-label="Show file information" title="Details (I)" aria-keyshortcuts="I" aria-expanded={sheet==='details'} aria-controls="viewer-details-sheet" onclick={()=>openSheet('details')}><Info size={22}/></button>
  </header>
  <section class="viewer-stage-shell" bind:this={stageShell} class:video-viewer={kind==='video'} aria-label="Media preview" inert={!!sheet&&!sideDetails} use:videoSwipe>
    <div class="stage-lift" bind:this={liftNode}>
      {#if kind==='video'}
        {#if loading||(source&&!VideoComponent&&!playerLoadFailed)||((playerLoadFailed||playbackFailed)&&!nativeSource&&!nativeFailed)}{#key revision}<div class="video-stage opening-video" style={`aspect-ratio:${videoAspect}`} aria-label="Opening video…"><Thumbnail path={endpoint('/thumbnail')} {spaceId} variant="viewer" kind="video"/></div>{/key}{/if}
        {#if playbackStatus==='failed'}<p class="viewer-status" role="status">Adaptive playback could not be prepared. Playing the original.</p>{/if}
        {#if source&&!playbackFailed&&!playerLoadFailed&&!nativeSource&&VideoComponent}<div class="video-stage" bind:this={slideNode}>{#key entry.id||entry.name}<VideoComponent bind:this={video} {source} {playbackType} {qualities} title={entry.name} {resumeAt} {spaceId} aspect={videoAspect} posterPath={endpoint('/thumbnail')} presentation={presenting&&!presentationPaused} onEnded={presentationEnded} onError={playbackError} fullscreenTarget={viewerNode} controlsPinned={!!sheet||downloadsOpen||confirmDelete} onControlsVisibleChange={visible=>videoControlsVisible=visible} onSettingsChange={open=>playbackOpen=open} original={originalChosen} onOriginalChange={chooseOriginal} originalSize={entry.size}/>{/key}</div>{/if}
        {#if nativeSource&&!nativeFailed}<div class="video-stage native-video"><!-- svelte-ignore a11y_media_has_caption --><video bind:this={nativeVideo} src={nativeSource} controls playsinline preload="metadata" aria-label={entry.name} onloadedmetadata={()=>{if(presenting&&!presentationPaused)void nativeVideo?.play().catch(()=>{});}} onplaying={()=>nativePlaying=true} onended={()=>{nativePlaying=false;presentationEnded();}} onerror={()=>{nativeFailed=true;error='This phone cannot play the original video. Download it to open in another player.';}}></video>{#if !nativePlaying}<div class="native-poster"><Thumbnail path={endpoint('/thumbnail')} {spaceId} variant="viewer" kind="video"/></div><button class="native-poster-play" aria-label="Play video" onclick={()=>void nativeVideo?.play().catch(()=>{})}><Play size={24} fill="currentColor"/></button>{/if}</div>{/if}
        {#if nativeFailed}<Thumbnail path={endpoint('/thumbnail')} {spaceId} variant="viewer" kind="video"/>{/if}
        {#if error}<div class="error viewer-status" role="alert">{error}<button onclick={()=>{if(playerLoadFailed)void loadPlayer();void playback(true);}}>Refresh playback</button></div>{/if}
      {:else}<div class="media-stage" role="group" aria-label={kind==='image'?(originalUrl?'Original photo':'Photo preview'):'Media preview'} class:zoomed={scale>1} class:dragging class:pinching class:at-top={atTop} onwheel={wheel} onpointerdown={pointerDown} onpointermove={pointerMove} onpointerup={pointerUp} onpointercancel={pointerUp} style={`--viewer-scale:${scale};--viewer-x:${translateX}px;--viewer-y:${translateY}px;--viewer-aspect:${imageAspect||1}`}><div class="stage-slide" bind:this={slideNode}><div class="image-surface" class:sized={!!imageAspect}>{#if originalUrl}<span class="original-image thumbnail large"><img src={originalUrl} alt={entry.name} draggable="false" onload={event=>{const image=event.currentTarget as HTMLImageElement;originalPixels=image.naturalWidth+' × '+image.naturalHeight;originalLoading=false;thumbnailSettled('ready',endpoint('/thumbnail'));}} onerror={originalFailed}/></span>{:else}{#key revision}<Thumbnail path={endpoint('/thumbnail')} {spaceId} variant="viewer" kind={kind||'image'} {viewerSession} onSettled={thumbnailSettled} onPreviewSettled={previewSettled}/>{/key}{/if}</div></div></div>{/if}
    </div>
    {#if kind!=='video'||sidePanel}{#if onPrevious}<button class="viewer-nav previous viewer-chrome" aria-label="Previous item" title="Previous (←)" aria-keyshortcuts="ArrowLeft" onclick={(event)=>{event.stopPropagation();go(-1);}}><ChevronLeft size={22}/></button>{/if}{#if onNext}<button class="viewer-nav next viewer-chrome" aria-label="Next item" title="Next (→)" aria-keyshortcuts="ArrowRight" onclick={(event)=>{event.stopPropagation();go(1);}}><ChevronRight size={22}/></button>{/if}{/if}
    {#if kind==='pdf'&&allowDownload}<a class="button viewer-download viewer-chrome" href={resource(endpoint('/download'),spaceId)} data-sveltekit-reload><span>Original</span><Download size={17}/></a>{/if}
    {#if presenting}<div class="presentation-controls" role="group" aria-label="Slideshow controls"><p>Mirror this screen from your device controls</p><div><button aria-label="Previous slide" disabled={!previousSlide} onclick={()=>slideshowPrevious()?.()}><ChevronLeft size={22}/></button><button aria-label={presentationPaused?'Resume slideshow':'Pause slideshow'} onclick={togglePresentationPause}>{#if presentationPaused}<Play size={22}/>{:else}<Pause size={22}/>{/if}</button><button aria-label="Next slide" disabled={!nextSlide} onclick={()=>void advancePresentation(true)}><ChevronRight size={22}/></button><button aria-label="Stop slideshow" onclick={stopPresentation}><Square size={20}/></button></div></div>{/if}
  </section>
  <div class="viewer-bottom viewer-chrome" inert={(!!sheet&&!sideDetails)||playbackOpen}>
    {#if originalError}<p class="viewer-status error" role="alert">{originalError}</p>{/if}
    {#if uploader||reactionPath}<div class="viewer-social">
      {#if uploader}<div class="viewer-uploader"><span class="uploader-avatar" aria-hidden="true">{#if uploaderAvatar&&!uploaderAvatarFailed}<img src={uploaderAvatar} alt="" width="30" height="30" onerror={()=>uploaderAvatarFailed=true}/>{:else}{uploader.initials||'?'}{/if}</span><span class="uploader-name">Added by <strong>{uploader.name}</strong>{#if uploader.username}<span class="visually-hidden">{' (@'+uploader.username+')'}</span>{/if}<small>{addedBy}</small></span></div>{/if}
      {#if reactionPath}<Reactions path={reactionPath} {canReact} onChanged={onReactionChanged}/>{/if}
    </div>{/if}
    <p class="viewer-note" bind:this={noteNode} role="status"><Star size={16} fill="currentColor"/>{note}</p>
    <div class="viewer-actions" role="group" aria-label={actionLabel}>
      {#if onShare}<button aria-label="Share" onclick={()=>void openActionDialog(onShare!)}><Share2 size={21}/><span>Share</span></button>{/if}
      {#if favouritePath}<button class="viewer-favourite" class:chosen={favourite} aria-label={favourite?'Remove from favourites':'Add to favourites'} title="Favourite (F)" aria-keyshortcuts="F" aria-pressed={favourite} disabled={favouriteBusy} onclick={toggleFavourite}><span class="star" bind:this={starNode}><Star size={21} fill={favourite?'currentColor':'none'}/><i bind:this={sparkNode} aria-hidden="true"></i></span><span>Favourite</span></button>{/if}
      {#if onAddToAlbum}<button aria-label="Add to album" onclick={()=>void openActionDialog(onAddToAlbum!)}><ImagePlus size={21}/><span>Album</span></button>{/if}
      {#if allowDownload}<div class="download-control"><button aria-label="Download options" aria-expanded={downloadsOpen} onclick={toggleDownloads}><Download size={21}/><span>Download</span></button>{#if downloadsOpen}<div class="download-options" role="group" aria-label="Download quality">{#if kind==='image'}<a href={resource(endpoint('/download')+(query?'&':'?')+'quality=preview',spaceId)} download aria-label="Preview" onclick={closeDownloads}>Preview<small>{#if previewSizeLoading}<span class="preview-size-loader" role="status" aria-label="Loading preview size"><i></i><i></i><i></i></span>{:else}{previewSize!==null?bytes(previewSize):'Size unavailable'}{/if}</small></a>{/if}<a href={resource(endpoint('/download'),spaceId)} data-sveltekit-reload aria-label="Original" onclick={closeDownloads}>Original<small>{bytes(entry.size)}</small></a></div>{/if}</div>{/if}
      {#if onDelete}<button class="danger-action" aria-label={'Move '+entry.name+' to Trash'} title="Move to Trash (Delete)" aria-keyshortcuts="Delete" aria-expanded={confirmDelete} onclick={()=>void openActionDialog(()=>confirmDelete=!confirmDelete)}><Trash2 size={21}/><span>Trash</span></button>{/if}
      <button aria-label="More actions" aria-expanded={sheet==='more'} aria-controls="viewer-more-sheet" onclick={()=>openSheet('more')}><Ellipsis size={21}/><span>More</span></button>
    </div>
  </div>
  <div class="viewer-sheet-scrim" class:open={!!sheet&&!sideDetails} aria-hidden="true" onclick={closeSheet}></div>
  <div id="viewer-details-sheet" class="viewer-sheet details-sheet" use:viewerSheet={{open:sheet==='details',tall:!sidePanel,onClose:closeSheet,onLift}} role={sidePanel?'complementary':'dialog'} aria-modal={sidePanel?undefined:'true'} aria-labelledby="details-title">
    <div class="viewer-sheet-panel" tabindex="-1">
      <div class="viewer-sheet-grip" data-sheet-handle><i></i><button class="viewer-sheet-close" aria-label="Close details" title="Close details (Esc)" onclick={closeSheet}><X size={20}/></button></div>
      <div class="viewer-sheet-body">
        <ViewerDetails {entry} {kind} media={mediaDetails} heading={headingDate} open={sheet==='details'} {spaceId} audienceId={audienceEntry} onRename={canRename?()=>fromSheet(openRename):undefined} onShare={onShare?()=>fromSheet(onShare!):undefined} {allowDownload} showingOriginal={!!originalUrl} {originalLoading} {originalPixels} onToggleOriginal={toggleOriginal} onAdjust={canAdjust?()=>adjusting=true:undefined} onRevert={canAdjust?resetFocal:undefined} reverting={resettingFocal} {focalError} {tagEntryId} {tagAlbumId} {canTag} {manageTags} canRetryPreview={canRetryPreview&&!basePath.startsWith('/public/')} {retrying} onRetry={retryPreview} errors={[retryError,originalError]}/>
      </div>
    </div>
  </div>
  <div id="viewer-more-sheet" class="viewer-sheet more-sheet" use:viewerSheet={{open:sheet==='more',onClose:closeSheet}} role="dialog" aria-modal="true" aria-labelledby="viewer-more-title">
    <div class="viewer-sheet-panel" tabindex="-1">
      <div class="viewer-sheet-head" data-sheet-handle><div class="viewer-sheet-grip"><i></i></div><h3 id="viewer-more-title" tabindex="-1" data-sheet-focus>More</h3><p>{entry.name}</p></div>
      <div class="more-grid" role="group" aria-label="More actions for this item">
        {#if canSlideshow}<button aria-label="Start slideshow" onclick={()=>fromSheet(()=>void startPresentation())}><Play size={22}/><span>Slideshow</span></button>{/if}
        {#if canRename}<button aria-label="Rename file" onclick={()=>fromSheet(openRename)}><Pencil size={22}/><span>Rename</span></button>{/if}
        {#if onMove||onCopy}<button aria-expanded={onMove&&onCopy?moveChoice:undefined} onclick={()=>{if(onMove&&onCopy)moveChoice=!moveChoice;else fromSheet((onMove||onCopy)!);}}><FolderInput size={22}/><span>{onMove&&onCopy?'Move or copy':onMove?'Move':'Copy'}</span></button>{/if}
        {#if kind==='image'&&allowDownload}<button disabled={originalLoading} onclick={()=>{sheet='';toggleOriginal();}}><ImageIcon size={22}/><span>{originalUrl?'Show preview':'Show original'}</span></button>{/if}
        {#if allowDownload}<button onclick={()=>{sheet='';toggleDownloads();}}><Download size={22}/><span>Download options</span></button>{/if}
        {#if canAdjust}<button onclick={()=>{sheet='';adjusting=true;}}><Crop size={22}/><span>Thumbnail</span></button>{/if}
        {#if onSetCover&&kind==='image'}<button onclick={()=>{sheet='';void onSetCover?.();}}><Images size={22}/><span>Album cover</span></button>{/if}
        {#if tagEntryId}<button onclick={()=>{sheet='details';requestAnimationFrame(()=>viewerNode.querySelector('.details-sheet .tags input,.details-sheet .tags')?.scrollIntoView({block:'center'}));}}><Tag size={22}/><span>Tags</span></button>{/if}
        <button onclick={()=>sheet='details'}><Info size={22}/><span>Details</span></button>
        {#if onSaveCopy}<button aria-label="Save to Library" onclick={()=>fromSheet(onSaveCopy!)}><Save size={22}/><span>Save to Library</span></button>{/if}
        {#if onRemoveFromPhone}<button onclick={()=>fromSheet(onRemoveFromPhone!)}><Smartphone size={22}/><span>Remove from this phone</span></button>{/if}
      </div>
      {#if moveChoice&&onMove&&onCopy}<div class="more-choice" role="group" aria-label="Move or copy"><button class="secondary" onclick={()=>fromSheet(onMove!)}><FolderInput size={18}/>Move to a folder</button><button class="secondary" onclick={()=>fromSheet(onCopy!)}><Copy size={18}/>Copy to a folder</button></div>{/if}
    </div>
  </div>
  {#if adjusting&&entry.id}<ThumbnailFocusEditor entry={entry as Entry} {spaceId} onClose={()=>adjusting=false} onSaved={updated=>onFocalChanged?.(updated)}/>{/if}
</div></div>

{#if confirmDelete&&onDelete}<AppDialog bind:open={confirmDelete} label="Confirm deletion" className="delete-modal" dismissable={!deleting}>
 <div class="delete-emblem" aria-hidden="true"><Trash2 size={25}/></div>
 <div class="modal-title"><h2>Move to trash?</h2><button type="button" class="icon-button" disabled={deleting} aria-label="Close deletion dialog" onclick={()=>confirmDelete=false}><X size={21}/></button></div>
 <p><strong class="filename">{entry.name}</strong> will move to Trash. Shared access stops immediately.</p>
 {#if ownerDeletion&&entry.id}<DeleteImpact ids={[entry.id]} bind:ready={deleteImpactReady}/>{:else}<div class="deletion-impact"><p>The owner and anyone this file is shared with will lose access to it. The owner can restore it from Trash.</p></div>{/if}
 {#if deleteError}<p class="error" role="alert">{deleteError}</p>{/if}
 <div class="modal-actions"><button type="button" class="secondary" disabled={deleting} onclick={()=>confirmDelete=false}>Cancel</button><button type="button" class="primary danger" disabled={deleting||(ownerDeletion&&!deleteImpactReady)} onclick={confirmTrash}>{deleting?'Moving…':'Move to trash'}</button></div>
</AppDialog>{/if}

{#if renameOpen}<AppDialog bind:open={renameOpen} className="rename-modal" label="Rename file" dismissable={!renameBusy}>
  <h2>Rename file</h2>
  <form onsubmit={saveName}>
    <label>Name<input bind:value={draftName} required maxlength={240} disabled={renameBusy}/></label>
    {#if renameError}<p class="error" role="alert">{renameError}</p>{/if}
    <div class="modal-actions"><button type="button" class="secondary" disabled={renameBusy} onclick={()=>renameOpen=false}>Cancel</button><button class="primary" disabled={renameBusy||!draftName.trim()||draftName.trim()===entry.name}>{renameBusy?'Saving…':'Rename'}</button></div>
  </form>
</AppDialog>{/if}
