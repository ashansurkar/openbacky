<script lang="ts">
  import {onMount,tick} from 'svelte';
  import {scale} from 'svelte/transition';
  import {backOut} from 'svelte/easing';
  import {Play,Pause,RotateCcw,RotateCw,Volume1,Volume2,VolumeX,Maximize,Minimize,Check,LoaderCircle} from '@lucide/svelte';
  import type HLS from 'hls.js';
  import {qualityPlaylistURL,loadPlayerPreferences,savePlayerPreferences,tapZone,createControlsTimer,phoneVideoWait} from './video-player';
  import {prefersReducedMotion} from './animation';
  import {viewerSheet} from './viewer-sheet';
  import {bytes} from './api';
  import Thumbnail from './Thumbnail.svelte';

  export let source:string;
  export let playbackType:string;
  export let qualities:number[];
  export let title:string;
  export let onError:()=>void;
  export let resumeAt=0;
  export let resumePlaying=false;
  export let posterPath='';
  export let spaceId='';
  export let aspect=16/9;
  export let presentation=false;
  export let slideshowControls:boolean|undefined=undefined;
  export let onEnded:()=>void=()=>{};
  export let fullscreenTarget:HTMLElement|undefined=undefined;
  export let controlsPinned=false;
  export let onControlsVisibleChange:(visible:boolean)=>void=()=>{};
  /** Whether the viewer is playing the file as uploaded; the Playback sheet offers it when `onOriginalChange` is set. */
  export let original=false;
  export let onOriginalChange:((original:boolean)=>void)|undefined=undefined;
  export let originalSize=0;
  /** Told when the Playback sheet opens or closes, so the viewer can make the rest inert. */
  export let onSettingsChange:(open:boolean)=>void=()=>{};
  /** A phone stream with an openBacky copy behind it hands over (onError) when it hangs or has no picture. */
  export let phoneFallback=false;

  type NativeVideo=HTMLVideoElement&{webkitEnterFullscreen?:()=>void;webkitExitFullscreen?:()=>void;webkitDisplayingFullscreen?:boolean};
  type Feedback={key:number;side:'back'|'center'|'forward';icon:'play'|'pause'|'back'|'forward'|'volume'|'muted';text:string};
  const preferences=loadPlayerPreferences(),sheetId=Math.random().toString(36).slice(2,8);
  let media:NativeVideo,shell:HTMLElement,controls:HTMLDivElement,qualityButton:HTMLButtonElement,hls:HLS|undefined;
  let localControls=true,controlsHovered=false,progressFrame:number|undefined;
  let nativeHLS=false,preferredQuality=preferences.quality,qualityOpen=false,loadedKey='',generation=0,disposed=false;
  let posterUrl='',posterAspect=0,started=false,paused=true,buffering=false,ended=false,failed=false;
  let time=0,duration=0,volume=1,muted=false,fullscreen=false,fullscreenAvailable=false,notice='';
  let restoreAt=resumeAt,restorePlaying=resumePlaying,playIntended=resumePlaying,readyPending=false,presentationWasActive=false;
  let buffered:{start:number;end:number}[]=[],volumeBeforeMute=1;
  let bufferingShown=false,bufferTimer:ReturnType<typeof setTimeout>|undefined,phoneTimer:ReturnType<typeof setTimeout>|undefined;
  let scrubbing=false,scrubTime=0,scrubSeekAt=0,hoverAt:number|null=null;
  let feedback:Feedback|null=null,feedbackKey=0,feedbackTimer:ReturnType<typeof setTimeout>|undefined;
  let skipTotal=0,skipSide='',skipAt=0,skipTapAt=0,sessionClaimed=false,orientationLocked=false;
  $: displayAspect=posterAspect>0?posterAspect:aspect>0?aspect:16/9;
  $: availableQualities=[...new Set(qualities.filter(value=>Number.isSafeInteger(value)&&value>0))];
  // A remembered rendition applies only where the playback API advertises it.
  $: qualityChoice=original?'original':preferredQuality!=='auto'&&preferredQuality!=='original'&&availableQualities.includes(Number(preferredQuality))?preferredQuality:'auto';
  $: nextSource=playbackType==='hls'?qualityPlaylistURL(source,qualities,/^\d+$/.test(qualityChoice)?Number(qualityChoice):null):source;
  // Auto, each advertised rendition, then the file as uploaded.
  $: qualityOptions=[{value:'auto',label:'Auto',note:'Best for your connection'},...(playbackType==='hls'?[...availableQualities].sort((a,b)=>b-a).map(value=>({value:String(value),label:value+'p',note:value>=1080?'Full HD':value>=720?'Saves data':'Saves the most data'})):[]),...(onOriginalChange&&(playbackType==='hls'||original)?[{value:'original',label:'Original file',note:(originalSize?bytes(originalSize)+' · ':'')+'plays the file as uploaded'}]:[])];
  $: qualityLabel=qualityChoice==='auto'?'Auto':qualityChoice==='original'?'Original':qualityChoice+'p';
  $: if(media&&nextSource&&loadedKey!==playbackType+'|'+nextSource)void loadSource(nextSource,playbackType);
  $: if(resumeAt>0)restoreAt=resumeAt;
  $: if(media&&presentation!==presentationWasActive){presentationWasActive=presentation;if(presentation)resumePlayback();}
  $: shownTime=scrubbing?scrubTime:time;
  $: progress=duration>0?Math.min(100,Math.max(0,shownTime/duration*100)):0;
  $: bubble=!duration?null:scrubbing?{at:progress/100,time:scrubTime}:hoverAt!==null?{at:hoverAt,time:hoverAt*duration}:null;
  $: if(paused||qualityOpen||controlsPinned)revealControls();else scheduleHide();
  // A slideshow has one idle timer across all slides, including newly mounted videos.
  $: controlsVisible=slideshowControls===undefined?localControls:slideshowControls||qualityOpen||scrubbing||!!notice||(paused&&started&&!ended);
  $: onControlsVisibleChange(controlsVisible);
  $: onSettingsChange(qualityOpen);
  $: trackProgress(paused,buffering,controlsVisible);
  $: showBuffering(buffering&&!scrubbing);

  export function currentTime(){return media?.currentTime||restoreAt||0;}
  export function wantsPlayback(){return playIntended||!!media&&!media.paused&&!media.ended;}
  export function pausePlayback(){playIntended=false;restorePlaying=false;media?.pause();}
  export function resumePlayback(){
    if(!media||disposed)return;
    playIntended=true;
    if(readyPending){restorePlaying=true;buffering=true;if(!media.currentSrc&&!media.getAttribute('src'))return;}
    notice='';void media.play().catch(reason=>{if(!disposed&&!media.error&&reason?.name!=='AbortError'){playIntended=false;notice='Press play to start the video.';}});
  }
  // The button is inert under the open sheet, so focus returns once the update lands.
  export function closeQuality(){if(!qualityOpen)return false;qualityOpen=false;void tick().then(()=>qualityButton?.focus());return true;}
  // While playing, the glass bar and the viewer's bars fade 3 seconds after the last interaction.
  // They stay while paused, hovered, scrubbing, focused by keyboard, or while Playback is open.
  const autoHide=createControlsTimer(()=>slideshowControls===undefined&&!paused&&!qualityOpen&&!controlsPinned&&!controlsHovered&&!scrubbing&&!disposed&&!shell?.querySelector(':focus-visible'),visible=>localControls=visible);
  export function revealControls(){autoHide.reveal();}
  function scheduleHide(){autoHide.schedule();}
  function formatTime(value:number){if(!Number.isFinite(value)||value<0)return '0:00';const seconds=Math.floor(value),hours=Math.floor(seconds/3600),minutes=Math.floor(seconds/60)%60;return (hours?hours+':'+String(minutes).padStart(2,'0'):String(minutes))+':'+String(seconds%60).padStart(2,'0');}
  function fail(){if(disposed||failed)return;failed=true;buffering=false;clearTimeout(phoneTimer);onError();}
  // A phone stream raises no error when it never answers, stalls, or carries no picture. With an openBacky copy
  // to play instead, treat each as a failure rather than waiting forever. 'playing' clears the wait.
  function watchPhone(){
    clearTimeout(phoneTimer);
    if(playbackType!=='device'||!phoneFallback||failed||disposed)return;
    const request=generation;
    phoneTimer=setTimeout(()=>{if(request===generation&&!failed&&!disposed&&(media.readyState<1||(playIntended||!media.paused)&&media.readyState<3))fail();},phoneVideoWait);
  }
  function phonePicture(){if(playbackType==='device'&&phoneFallback&&media.readyState>=2&&!media.videoWidth)fail();}
  // Brief stalls and ordinary seeks stay quiet; only a real wait shows the indicator.
  function showBuffering(active:boolean){
    clearTimeout(bufferTimer);
    if(!active){bufferingShown=false;return;}
    if(!bufferingShown)bufferTimer=setTimeout(()=>{if(!disposed)bufferingShown=true;},400);
  }
  function flash(icon:Feedback['icon'],text='',side:Feedback['side']='center'){
    clearTimeout(feedbackTimer);feedback={key:++feedbackKey,side,icon,text};
    feedbackTimer=setTimeout(()=>{feedback=null;},700);
  }
  function pop(node:Element){return prefersReducedMotion()?{duration:0}:scale(node,{duration:200,start:.6,opacity:0,easing:backOut});}
  function burst(_node:Element){return{duration:prefersReducedMotion()?0:240,css:(t:number)=>`opacity:${t};transform:scale(${1+(1-t)*.4})`};}
  async function loadSource(url:string,type:string){
    const request=++generation;
    if(loadedKey){restoreAt=media.currentTime||restoreAt;restorePlaying=!media.paused||restorePlaying;}
    else restorePlaying=presentation||restorePlaying;
    loadedKey=type+'|'+url;readyPending=true;failed=false;buffered=[];duration=0;buffering=false;
    hls?.destroy();hls=undefined;media.pause();media.removeAttribute('src');media.load();
    clearTimeout(phoneTimer);
    if(type!=='hls'||nativeHLS){media.src=url;media.load();watchPhone();return;}
    try{
      // Keep private playback entirely local; no CDN player or HLS loader.
      const {default:Hls}=await import('hls.js');
      if(disposed||request!==generation)return;
      if(!Hls.isSupported()){fail();return;}
      const engine=new Hls({maxBufferLength:20,maxMaxBufferLength:40,backBufferLength:10,capLevelToPlayerSize:true});hls=engine;
      let recovered=false;
      engine.on(Hls.Events.ERROR,(_event,data)=>{if(request!==generation||!data.fatal)return;if(data.type===Hls.ErrorTypes.MEDIA_ERROR&&!recovered){recovered=true;engine.recoverMediaError();}else fail();});
      engine.loadSource(url);engine.attachMedia(media);
    }catch{if(request===generation)fail();}
  }
  function ready(){
    duration=Number.isFinite(media.duration)?media.duration:0;
    if(!posterPath&&media.videoWidth&&media.videoHeight)posterAspect=media.videoWidth/media.videoHeight;
    if(!readyPending||media.readyState<1)return;
    if(restoreAt>0&&duration>0){media.currentTime=Math.min(restoreAt,Math.max(0,duration-.05));restoreAt=0;}
    if(media.readyState<3&&!restorePlaying)return;
    readyPending=false;if(restorePlaying){restorePlaying=false;if(!document.hidden)resumePlayback();else playIntended=false;}
  }
  function updateTime(){time=media.currentTime||0;}
  function stopProgress(){if(progressFrame!==undefined)cancelAnimationFrame(progressFrame);progressFrame=undefined;}
  function trackProgress(isPaused:boolean,isBuffering:boolean,visible:boolean){
    stopProgress();
    if(disposed||!media||isPaused||isBuffering||!visible||document.hidden)return;
    // Read the media clock rather than predicting it, so stalls and rate changes cannot drift.
    const frame=()=>{progressFrame=undefined;if(disposed||media.paused||media.ended||media.seeking||document.hidden)return;updateTime();progressFrame=requestAnimationFrame(frame);};
    progressFrame=requestAnimationFrame(frame);
  }
  function updateBuffer(){
    if(!duration)return;const ranges=[];
    for(let index=0;index<media.buffered.length;index++)ranges.push({start:Math.max(0,media.buffered.start(index)/duration*100),end:Math.min(100,media.buffered.end(index)/duration*100)});
    buffered=ranges;
  }
  function togglePlayback(){if(media.paused||media.ended)resumePlayback();else pausePlayback();}
  // The centre cue already marks the first play and a replay; later toggles get a brief bezel.
  function toggleWithFeedback(){const resume=media.paused||media.ended;if(started&&!ended)flash(resume?'play':'pause');togglePlayback();}
  function seek(value:number){if(!duration||!Number.isFinite(value))return;media.currentTime=Math.max(0,Math.min(duration,value));time=media.currentTime;}
  function skip(delta:number){
    if(!duration)return;
    const side=delta<0?'back':'forward',now=performance.now();
    skipTotal=side===skipSide&&now-skipAt<700?skipTotal+delta:delta;skipSide=side;skipAt=now;
    seek((media.currentTime||0)+delta);flash(side,(delta<0?'−':'+')+Math.abs(skipTotal)+'s',side);
  }
  // Dragging previews the position and seeks at a bounded rate; release commits the exact time.
  function scrubStart(event:PointerEvent){if(!duration||event.button>0)return;scrubbing=true;scrubTime=time;scrubSeekAt=0;revealControls();}
  function scrubInput(value:number){
    if(!scrubbing){seek(value);return;}
    scrubTime=Math.max(0,Math.min(duration,value));
    const now=performance.now();if(now-scrubSeekAt>=150){scrubSeekAt=now;media.currentTime=scrubTime;}
  }
  function scrubEnd(){if(!scrubbing)return;scrubbing=false;seek(scrubTime);scheduleHide();}
  function hover(event:PointerEvent){
    if(event.pointerType!=='mouse'||!duration)return;
    const box=(event.currentTarget as HTMLElement).getBoundingClientRect();
    hoverAt=Math.max(0,Math.min(1,(event.clientX-box.left-7)/Math.max(1,box.width-14)));
  }
  function toggleMute(){if(media.muted||media.volume===0){media.muted=false;if(media.volume===0)media.volume=volumeBeforeMute||1;}else{volumeBeforeMute=media.volume;media.muted=true;}updateVolume();}
  function changeVolume(value:number){media.volume=Math.max(0,Math.min(1,value));media.muted=value<=0;updateVolume();}
  function updateVolume(){volume=media.volume;muted=media.muted;savePlayerPreferences({volume,muted,quality:preferredQuality});}
  function volumeFeedback(){const silent=muted||volume===0;flash(silent?'muted':'volume',silent?'Muted':Math.round(volume*100)+'%');}
  function chooseQuality(value:string){
    if(value==='original'?!onOriginalChange:value!=='auto'&&!availableQualities.includes(Number(value)))return;
    preferredQuality=value;savePlayerPreferences({volume,muted,quality:value});closeQuality();
    if((value==='original')!==original)onOriginalChange?.(value==='original');
  }
  function qualityKeys(event:KeyboardEvent){
    if(event.key==='Escape'){event.preventDefault();event.stopPropagation();closeQuality();return;}
    if(!['ArrowDown','ArrowUp','Home','End'].includes(event.key))return;
    event.preventDefault();event.stopPropagation();
    const buttons=Array.from((event.currentTarget as HTMLElement).closest('[aria-label="Playback quality"]')!.querySelectorAll<HTMLButtonElement>('button')),index=buttons.indexOf(document.activeElement as HTMLButtonElement);
    buttons[event.key==='Home'?0:event.key==='End'?buttons.length-1:(index+(event.key==='ArrowDown'?1:-1)+buttons.length)%buttons.length]?.focus();
  }
  function rangeKeys(event:KeyboardEvent){if(['ArrowLeft','ArrowRight','ArrowUp','ArrowDown','Home','End','PageUp','PageDown',' '].includes(event.key))event.stopPropagation();}
  // The seek slider steps like the player shortcuts, so focus position never changes the jump size.
  function seekKeys(event:KeyboardEvent){
    const steps:Record<string,number>={ArrowLeft:-5,ArrowDown:-5,ArrowRight:5,ArrowUp:5,PageDown:-10,PageUp:10};
    if(event.key in steps){event.preventDefault();event.stopPropagation();revealControls();skip(steps[event.key]);}else rangeKeys(event);
  }
  function keydown(event:KeyboardEvent){
    if(event.key==='Tab'&&!event.shiftKey&&(event.target===shell||!controlsVisible)){event.preventDefault();event.stopPropagation();revealControls();void tick().then(()=>requestAnimationFrame(()=>{if(!disposed)controls.querySelector<HTMLElement>('input:not(:disabled),button:not(:disabled)')?.focus();}));return;}
    revealControls();
    if(event.key==='Escape'&&qualityOpen){event.preventDefault();event.stopPropagation();closeQuality();return;}
    if(event.key==='Escape'&&fullscreen&&!fullscreenTarget){event.preventDefault();event.stopPropagation();void toggleFullscreen();return;}
    if(event.altKey||event.ctrlKey||event.metaKey||(event.target as Element).closest('input,select,textarea,[contenteditable=true]'))return;
    if((event.target as Element).closest('button')&&[' ','Enter'].includes(event.key))return;
    let handled=true;
    switch(event.key.toLowerCase()){
      case ' ':case 'k':if(slideshowControls!==undefined&&event.key===' ')return;toggleWithFeedback();break;
      case 'm':toggleMute();volumeFeedback();break;
      case 'f':void toggleFullscreen();break;
      case 'arrowleft':skip(-5);break;
      case 'arrowright':skip(5);break;
      case 'j':skip(-10);break;
      case 'l':skip(10);break;
      case 'arrowup':changeVolume(volume+.05);volumeFeedback();break;
      case 'arrowdown':changeVolume(volume-.05);volumeFeedback();break;
      case 'home':seek(0);break;
      case 'end':seek(duration);break;
      default:handled=false;
    }
    if(handled){event.preventDefault();event.stopPropagation();}
  }
  async function toggleFullscreen(){
    notice='';
    try{
      const target=fullscreenTarget||shell;
      if(document.fullscreenElement===target)await document.exitFullscreen();
      else if(media.webkitDisplayingFullscreen)media.webkitExitFullscreen?.();
      else if(document.fullscreenEnabled&&target.requestFullscreen){
        try{await target.requestFullscreen();}catch(reason){if(!media.webkitEnterFullscreen)throw reason;media.webkitEnterFullscreen();}
      }else media.webkitEnterFullscreen?.();
    }catch{notice='Fullscreen is unavailable. You can keep watching here.';}
  }
  // A landscape video turns the phone's fullscreen sideways; slideshows keep the viewer's orientation.
  function orient(active:boolean){
    const orientation=screen.orientation as ScreenOrientation&{lock?:(value:string)=>Promise<void>}|undefined;
    try{
      if(active&&!presentation&&displayAspect>1&&!orientationLocked){orientationLocked=true;void orientation?.lock?.('landscape').catch(()=>{orientationLocked=false;});}
      else if(!active&&orientationLocked){orientationLocked=false;orientation?.unlock?.();}
    }catch{orientationLocked=false;}
  }
  // Lock-screen, notification and headset controls. Claimed only once this video plays.
  const sessionActions:[MediaSessionAction,MediaSessionActionHandler][]=[
    ['play',()=>resumePlayback()],['pause',()=>pausePlayback()],
    ['seekbackward',details=>skip(-(details.seekOffset||10))],['seekforward',details=>skip(details.seekOffset||10)],
    ['seekto',details=>{if(details.seekTime!==undefined&&details.seekTime!==null)seek(details.seekTime);}],
  ];
  function claimSession(){
    if(!('mediaSession' in navigator))return;
    if(!sessionClaimed){
      sessionClaimed=true;
      for(const [action,handler] of sessionActions)try{navigator.mediaSession.setActionHandler(action,handler);}catch{/* Unsupported action. */}
    }
    try{navigator.mediaSession.metadata=new MediaMetadata({title,artist:'openBacky',artwork:posterUrl?[{src:posterUrl}]:[]});}catch{/* Metadata is optional. */}
    sessionPosition();
  }
  function sessionPosition(){
    if(!sessionClaimed)return;
    try{
      navigator.mediaSession.playbackState=media.paused?'paused':'playing';
      if(duration>0)navigator.mediaSession.setPositionState({duration,position:Math.min(duration,Math.max(0,media.currentTime||0)),playbackRate:media.playbackRate||1});
    }catch{/* Position is optional. */}
  }
  function releaseSession(){
    if(!sessionClaimed)return;sessionClaimed=false;
    for(const [action] of sessionActions)try{navigator.mediaSession.setActionHandler(action,null);}catch{/* Unsupported action. */}
    try{navigator.mediaSession.metadata=null;navigator.mediaSession.playbackState='none';}catch{/* Nothing to clear. */}
  }
  function connect(node:NativeVideo){
    nativeHLS=!!node.canPlayType('application/vnd.apple.mpegurl');
    node.volume=preferences.volume;node.muted=preferences.muted;volume=node.volume;muted=node.muted;
    const begin=()=>{fullscreen=true;revealControls();},end=()=>{fullscreen=false;revealControls();};
    let down:{x:number;y:number}|undefined,lastTap:{time:number;x:number;y:number;undo?:()=>void}|undefined;
    const pointerDown=(event:PointerEvent)=>{if(event.isPrimary&&event.button===0)down={x:event.clientX,y:event.clientY};};
    const pointerUp=(event:PointerEvent)=>{
      const origin=down;down=undefined;if(!origin||Math.hypot(event.clientX-origin.x,event.clientY-origin.y)>=10)return;
      // In a slideshow the viewer handles a single tap or click to reveal both bars.
      if(event.pointerType!=='touch'){if(slideshowControls===undefined){toggleWithFeedback();revealControls();}return;}
      const box=node.getBoundingClientRect(),zone=tapZone(event.clientX-box.left,box.width),now=performance.now();
      // A second tap on an outer third skips, and takes back what the first tap did.
      if(lastTap&&zone!=='center'&&duration&&now-lastTap.time<320&&Math.hypot(event.clientX-lastTap.x,event.clientY-lastTap.y)<48){
        lastTap.undo?.();lastTap={time:now,x:event.clientX,y:event.clientY};skipTapAt=now;skip(zone==='back'?-10:10);return;
      }
      // A second tap in the centre takes back the first one too; the dblclick then toggles fullscreen.
      if(lastTap&&zone==='center'&&now-lastTap.time<320&&Math.hypot(event.clientX-lastTap.x,event.clientY-lastTap.y)<48){lastTap.undo?.();lastTap=undefined;return;}
      if(slideshowControls!==undefined){lastTap={time:now,x:event.clientX,y:event.clientY};return;}
      // A tap plays or pauses, as a click does, and brings the controls back (user decision 2026-11-27).
      const resume=media.paused||media.ended;
      toggleWithFeedback();revealControls();
      lastTap={time:now,x:event.clientX,y:event.clientY,undo:resume?pausePlayback:resumePlayback};
    };
    // A double tap in the centre (or a double click) toggles fullscreen; the dblclick after an outer-third skip does not.
    const cancel=()=>down=undefined,doubleClick=()=>{if(performance.now()-skipTapAt>600)void toggleFullscreen();};
    node.addEventListener('pointerdown',pointerDown);node.addEventListener('pointerup',pointerUp);node.addEventListener('pointercancel',cancel);node.addEventListener('dblclick',doubleClick);
    node.addEventListener('webkitbeginfullscreen',begin);node.addEventListener('webkitendfullscreen',end);
    return{destroy(){disposed=true;stopProgress();autoHide.stop();clearTimeout(bufferTimer);clearTimeout(phoneTimer);clearTimeout(feedbackTimer);releaseSession();orient(false);generation++;hls?.destroy();node.pause();node.removeAttribute('src');node.load();node.removeEventListener('webkitbeginfullscreen',begin);node.removeEventListener('webkitendfullscreen',end);node.removeEventListener('pointerdown',pointerDown);node.removeEventListener('pointerup',pointerUp);node.removeEventListener('pointercancel',cancel);node.removeEventListener('dblclick',doubleClick);}};
  }
  onMount(()=>{
    fullscreenAvailable=!!document.fullscreenEnabled||!!media?.webkitEnterFullscreen;
    const changed=()=>{const wasFullscreen=fullscreen;fullscreen=document.fullscreenElement===(fullscreenTarget||shell);orient(fullscreen);revealControls();if(wasFullscreen&&!fullscreen)shell?.focus({preventScroll:true});};
    const visibility=()=>{updateTime();trackProgress(paused,buffering,controlsVisible);};
    changed();document.addEventListener('fullscreenchange',changed);document.addEventListener('visibilitychange',visibility);
    return()=>{
      // A slideshow can remove the player while its Playback sheet still makes the viewer inert.
      if(qualityOpen)onSettingsChange(false);
      stopProgress();autoHide.stop();document.removeEventListener('fullscreenchange',changed);document.removeEventListener('visibilitychange',visibility);
    };
  });
</script>

<svelte:window onpointerup={scrubEnd} onpointercancel={scrubEnd}/>
<!-- Focusable player region provides scoped media shortcuts without capturing gallery keys elsewhere. -->
<!-- svelte-ignore a11y_no_noninteractive_tabindex a11y_no_noninteractive_element_interactions -->
<section bind:this={shell} inert={qualityOpen} class="custom-video" class:is-fullscreen={fullscreen} class:controls-hidden={!controlsVisible} style={`--video-aspect:${displayAspect}`} aria-label={'Video player: '+title} aria-keyshortcuts="Space K M F ArrowLeft ArrowRight J L" tabindex="0" onkeydown={keydown} onpointermove={event=>{if(event.pointerType==='mouse')revealControls();}} onfocusin={revealControls} onfocusout={scheduleHide}>
  <div class="video-picture">
    <!-- svelte-ignore a11y_media_has_caption -->
    <video bind:this={media} use:connect class:poster-visible={!started&&!!posterPath} poster={posterUrl||undefined} aria-label={title} playsinline preload="metadata" disablepictureinpicture disableremoteplayback
      onloadedmetadata={ready} onloadeddata={phonePicture} oncanplay={()=>{buffering=false;ready();}} ondurationchange={()=>{duration=Number.isFinite(media.duration)?media.duration:0;sessionPosition();}}
      ontimeupdate={updateTime} onprogress={updateBuffer} onvolumechange={updateVolume}
      onplay={()=>{playIntended=true;paused=false;ended=false;notice='';watchPhone();}} onplaying={()=>{started=true;paused=false;buffering=false;clearTimeout(phoneTimer);claimSession();}} onpause={()=>{if(!readyPending&&!media.error&&!failed)playIntended=false;paused=true;updateTime();sessionPosition();}}
      onwaiting={()=>{buffering=!media.paused;if(!media.paused)watchPhone();}} onseeking={()=>buffering=started&&!media.paused} onseeked={()=>{buffering=false;sessionPosition();}}
      onended={()=>{playIntended=false;paused=true;ended=true;buffering=false;sessionPosition();onEnded();}} onerror={()=>{if(media.error?.code!==1)fail();}}></video>
    {#if !started&&posterPath}<div class="video-poster" aria-hidden="true"><Thumbnail path={posterPath} {spaceId} variant="viewer" kind="video" onVisible={(url,width,height,uncropped)=>{posterUrl=url;if(uncropped&&width>0&&height>0)posterAspect=width/height;}}/></div>{/if}
    {#if paused&&(!started||ended)&&!bufferingShown&&!failed}<div class="video-cue" aria-hidden="true"><span in:pop out:burst>{#if ended}<RotateCcw size={30}/>{:else}<Play size={30} fill="currentColor"/>{/if}</span></div>{/if}
    {#if feedback}{#key feedback.key}<div class={'video-feedback '+feedback.side} aria-hidden="true"><span>
      {#if feedback.icon==='play'}<Play size={26} fill="currentColor"/>{:else if feedback.icon==='pause'}<Pause size={26} fill="currentColor"/>{:else if feedback.icon==='back'}<RotateCcw size={24}/>{:else if feedback.icon==='forward'}<RotateCw size={24}/>{:else if feedback.icon==='muted'}<VolumeX size={24}/>{:else}<Volume2 size={24}/>{/if}
      {#if feedback.text}<b>{feedback.text}</b>{/if}</span></div>{/key}{/if}
    {#if bufferingShown}<div class="video-buffering" role="status"><LoaderCircle size={30}/><span class="visually-hidden">Buffering…</span></div>{/if}
  </div>
  <!-- A floating dark glass bar over the bottom of the picture: white controls that read over any frame. -->
  <div bind:this={controls} class="video-controls" inert={!controlsVisible} role="group" aria-label="Video controls" onpointerenter={event=>{if(event.pointerType==='mouse'){controlsHovered=true;revealControls();}}} onpointerleave={()=>{controlsHovered=false;scheduleHide();}}>
    <div class="video-seek-row">
      <span class="video-time current" aria-hidden="true">{formatTime(shownTime)}</span>
      <div class="video-timeline" class:scrubbing>
        <div class="timeline-track" aria-hidden="true">{#each buffered as range}<span class="timeline-buffer" style={`left:${range.start}%;width:${range.end-range.start}%`}></span>{/each}<span class="timeline-played" style={`transform:scaleX(${progress/100})`}></span></div>
        <div class="timeline-rail" aria-hidden="true" style={`transform:translateX(${progress}%)`}><span class="timeline-thumb"></span></div>
        {#if bubble}<span class="timeline-bubble" aria-hidden="true" style={`left:calc(10px + (100% - 20px)*${bubble.at})`}>{formatTime(bubble.time)}</span>{/if}
        <input class="seek" type="range" aria-label="Seek video" aria-valuetext={formatTime(shownTime)+' of '+formatTime(duration)} min="0" max={duration||1} step="any" value={shownTime} disabled={!duration} oninput={event=>scrubInput(Number(event.currentTarget.value))} onchange={scrubEnd} onpointerdown={scrubStart} onpointermove={hover} onpointerleave={()=>{hoverAt=null;}} onkeydown={seekKeys}/>
      </div>
      <span class="video-time total" aria-hidden="true">{formatTime(duration)}</span>
    </div>
    <div class="video-buttons">
      <!-- No 10-second buttons: double tap on the outer thirds, J and L, and the seek slider's keys skip instead. -->
      <div class="video-transport">
        <button class="video-play" aria-label={ended?'Replay video':paused?'Play video':'Pause video'} title={paused?'Play (K)':'Pause (K)'} onclick={togglePlayback}>{#key ended?'replay':paused?'play':'pause'}<span class="icon-swap" in:pop>{#if ended}<RotateCcw size={22}/>{:else if paused}<Play size={22} fill="currentColor"/>{:else}<Pause size={22} fill="currentColor"/>{/if}</span>{/key}</button>
      </div>
      <div class="video-options">
        <div class="video-volume"><button aria-label={muted||volume===0?'Unmute':'Mute'} aria-pressed={muted||volume===0} title="Mute (M)" onclick={toggleMute}>{#if muted||volume===0}<VolumeX size={21}/>{:else if volume<.5}<Volume1 size={21}/>{:else}<Volume2 size={21}/>{/if}</button><input type="range" aria-label="Volume" aria-valuetext={Math.round((muted?0:volume)*100)+'%'} min="0" max="1" step="0.05" value={muted?0:volume} style={`--fill:${(muted?0:volume)*100}%`} oninput={event=>changeVolume(Number(event.currentTarget.value))} onkeydown={rangeKeys}/></div>
        <button bind:this={qualityButton} class="quality-trigger" aria-label={'Playback settings: '+qualityLabel} aria-haspopup="dialog" aria-expanded={qualityOpen} aria-controls={'playback-sheet-'+sheetId} title="Playback settings" onclick={()=>qualityOpen=!qualityOpen}><span>{qualityLabel}</span></button>
        <button class="video-fullscreen" aria-label={fullscreen?'Exit fullscreen':'Enter fullscreen'} title="Fullscreen (F)" disabled={!fullscreenAvailable} onclick={()=>void toggleFullscreen()}>{#if fullscreen}<Minimize size={21}/>{:else}<Maximize size={21}/>{/if}</button>
      </div>
    </div>
    {#if notice}<p class="video-notice" role="status">{notice}</p>{/if}
  </div>
</section>
<!-- Outside the player region: its container query would otherwise become the sheet's containing block. -->
<div class="viewer-sheet-scrim" class:open={qualityOpen} aria-hidden="true" onclick={()=>closeQuality()}></div>
<div id={'playback-sheet-'+sheetId} class="viewer-sheet playback-sheet" use:viewerSheet={{open:qualityOpen,onClose:()=>{qualityOpen=false;}}} role="dialog" aria-modal="true" aria-labelledby={'playback-title-'+sheetId}>
  <div class="viewer-sheet-panel" tabindex="-1">
    <div class="viewer-sheet-head" data-sheet-handle><div class="viewer-sheet-grip"><i></i></div><h3 id={'playback-title-'+sheetId} tabindex="-1" data-sheet-focus>Playback</h3><p>Remembered on this device.</p></div>
    <div class="playback-settings" role="group" aria-label="Playback settings">
      {#if qualityOptions.length>1}<div class="quality-list" role="group" aria-label="Playback quality">{#each qualityOptions as option (option.value)}<button aria-pressed={qualityChoice===option.value} onkeydown={qualityKeys} onclick={()=>chooseQuality(option.value)}><span>{option.label}</span><small>{option.note}</small>{#if qualityChoice===option.value}<Check size={18}/>{/if}</button>{/each}</div>
      {:else}<p class="quality-single">{playbackType==='device'?'Playing the original on this phone.':'This video plays as uploaded.'}</p>{/if}
      <label class="settings-volume">{#if muted||volume===0}<VolumeX size={20}/>{:else}<Volume2 size={20}/>{/if}<span class="visually-hidden">Volume</span><input type="range" aria-label="Volume" aria-valuetext={Math.round((muted?0:volume)*100)+'%'} min="0" max="1" step="0.05" value={muted?0:volume} style={`--fill:${(muted?0:volume)*100}%`} oninput={event=>changeVolume(Number(event.currentTarget.value))} onkeydown={rangeKeys}/></label>
    </div>
  </div>
</div>

<style>
  .custom-video{--player-glass:rgb(14 32 34/.74);--glass:rgb(8 20 22/.74);--glass-line:rgb(255 255 255/.14);--glass-hover:rgb(255 255 255/.14);container-type:inline-size;position:relative;display:block;width:100%;height:100%;min-height:0;margin:auto;color:#fff;font-family:var(--font-ui);isolation:isolate}
  .custom-video:focus-visible{outline:3px solid var(--focus-dark,var(--accent));outline-offset:-3px}
  .video-picture{position:absolute;inset:0;overflow:hidden}
  video{display:block;width:100%;height:100%;object-fit:contain;touch-action:manipulation}.poster-visible{opacity:0}
  .video-poster{position:absolute;inset:0;display:grid;place-items:center;pointer-events:none}.video-poster :global(.thumbnail.large){width:100%;height:100%;min-height:0;max-height:none;background:transparent}.video-poster :global(img){object-fit:contain}
  .video-cue,.video-feedback,.video-buffering{position:absolute;inset:0;display:grid;place-items:center;pointer-events:none}
  .video-cue>span,.video-feedback>span{color:#fff}.video-buffering{color:#fff}
  .video-cue>span{display:grid;place-items:center;width:74px;height:74px;padding-left:4px;border-radius:50%;background:var(--player-glass);-webkit-backdrop-filter:blur(8px);backdrop-filter:blur(8px)}
  .video-feedback.back{right:auto;width:33.4%}.video-feedback.forward{left:auto;width:33.4%}
  .video-feedback>span{position:relative;display:flex;align-items:center;gap:8px;min-height:52px;padding:0 16px;border-radius:26px;background:var(--player-glass);-webkit-backdrop-filter:blur(14px);backdrop-filter:blur(14px);font-size:1rem;font-variant-numeric:tabular-nums;white-space:nowrap}.video-feedback b{font-weight:600}
  /* Keep full-size hit targets above and below the narrow strip of contrast. */
  .video-controls{--target:44px;position:absolute;left:50%;bottom:var(--viewer-bottom-space,0px);z-index:2;display:flex;align-items:center;width:min(100% - 16px,760px);color:#fff;translate:-50% 0}
  .video-controls::before{content:'';position:absolute;inset:0;margin:auto 0;height:36px;border-radius:18px;z-index:-1;background:var(--glass);box-shadow:inset 0 0 0 1px var(--glass-line);pointer-events:none}
  .controls-hidden .video-controls{opacity:0;pointer-events:none}.controls-hidden{cursor:none}
  .video-timeline{position:relative;height:var(--target);display:flex;align-items:center}
  .timeline-track{position:absolute;left:0;right:0;height:3px;border-radius:4px;background:rgb(255 255 255/.24);overflow:hidden}.timeline-buffer,.timeline-played{position:absolute;top:0;bottom:0;border-radius:4px}.timeline-buffer{background:rgb(255 255 255/.42)}.timeline-played{left:0;width:100%;background:#fff;transform-origin:left;will-change:transform}
  /* The apricot handle keeps a dark on-signal edge so it reads on white footage too. */
  .timeline-rail{position:absolute;left:9px;right:9px;height:0;pointer-events:none;will-change:transform}.timeline-thumb{position:absolute;left:-7px;top:-7px;box-sizing:border-box;width:14px;height:14px;border:2px solid var(--on-signal);border-radius:50%;background:var(--signal);box-shadow:0 1px 6px rgb(0 0 0/.35)}
  .video-timeline:hover .timeline-thumb{transform:scale(1.1)}.scrubbing .timeline-thumb{transform:scale(1.3)}
  .timeline-bubble{position:absolute;bottom:calc(100% + 6px);z-index:2;padding:4px 9px;border-radius:10px;background:var(--ink);color:var(--surface);font-size:.8125rem;font-weight:650;font-variant-numeric:tabular-nums;white-space:nowrap;transform:translateX(-50%);pointer-events:none}
  input[type=range]{appearance:none;-webkit-appearance:none;display:block;min-width:0;min-height:0;margin:0;padding:0;cursor:pointer;accent-color:var(--accent);border:0!important;border-radius:4px;background:transparent!important;height:28px;touch-action:pan-y}
  input.seek{position:relative;height:var(--target);width:100%;z-index:1}input.seek::-webkit-slider-runnable-track{height:5px;background:transparent}input.seek::-moz-range-track{height:5px;background:transparent}input.seek::-webkit-slider-thumb{appearance:none;-webkit-appearance:none;width:20px;height:20px;border:0;border-radius:50%;background:transparent;margin-top:-7px}input.seek::-moz-range-thumb{width:20px;height:20px;border:0;border-radius:50%;background:transparent}
  .video-seek-row{container:seek / inline-size;order:1;flex:1;display:flex;align-items:center;gap:6px;min-width:0}.video-seek-row .video-timeline{flex:1;min-width:0}
  .video-time{flex:none;min-width:2.6em;color:#fff;font-size:.78rem;font-weight:650;font-variant-numeric:tabular-nums;text-shadow:0 1px 2px rgb(0 0 0/.4)}.video-time.total{text-align:right;color:rgb(255 255 255/.78)}
  .video-buttons{display:contents}.video-transport,.video-options{display:flex;align-items:center}.video-options{order:2}
  .video-buttons button{position:relative;display:grid;place-items:center;flex:none;width:var(--target);height:var(--target);min-height:var(--target);padding:0;border:0;border-radius:50%;background:transparent;color:#fff;cursor:pointer}
  .video-buttons button:hover:not(:disabled)::before{content:'';position:absolute;inset:calc((var(--target) - 32px)/2);border-radius:16px;background:var(--glass-hover)}
  .video-buttons button:disabled{opacity:.4;cursor:default}.video-buttons button:focus-visible,.video-controls input:focus-visible{outline:3px solid #fff;outline-offset:-4px}
  .icon-swap{display:grid;place-items:center}
  .video-volume{display:flex;gap:2px;align-items:center}.video-volume input{width:72px}.video-volume input::-webkit-slider-runnable-track{background:linear-gradient(90deg,#fff var(--fill,100%),rgb(255 255 255/.28) var(--fill,100%))!important}.video-volume input::-webkit-slider-thumb{border-color:transparent!important;background:#fff!important}.video-volume input::-moz-range-track{background:rgb(255 255 255/.28)!important}.video-volume input::-moz-range-progress{background:#fff!important}.video-volume input::-moz-range-thumb{border-color:transparent!important;background:#fff!important}
  .video-volume input::-webkit-slider-runnable-track,.settings-volume input::-webkit-slider-runnable-track{height:6px;border-radius:6px;background:linear-gradient(90deg,var(--accent) var(--fill,100%),var(--line) var(--fill,100%))}.video-volume input::-webkit-slider-thumb,.settings-volume input::-webkit-slider-thumb{appearance:none;-webkit-appearance:none;width:16px;height:16px;border:2px solid var(--surface);border-radius:50%;background:var(--accent);margin-top:-5px}.video-volume input::-moz-range-track,.settings-volume input::-moz-range-track{height:6px;border-radius:6px;background:var(--line)}.video-volume input::-moz-range-progress,.settings-volume input::-moz-range-progress{height:6px;border-radius:6px;background:var(--accent)}.video-volume input::-moz-range-thumb,.settings-volume input::-moz-range-thumb{width:14px;height:14px;border:2px solid var(--surface);border-radius:50%;background:var(--accent)}
  .video-buttons .quality-trigger{width:auto;min-width:var(--target);padding:0 4px;font-size:.8125rem;font-weight:700}
  .video-notice{position:absolute;bottom:100%;left:50%;translate:-50% 0;width:max-content;max-width:100%;padding:6px 12px;margin:0;background:var(--glass);border-radius:12px;color:#fff;font-size:.8125rem;line-height:1.4}
  /* The Playback sheet: quality and volume, remembered on this device. */
  .playback-settings{display:grid;gap:6px}.quality-list{display:grid;gap:6px}
  .quality-list button{display:flex;align-items:center;gap:12px;width:100%;min-height:54px;padding:0 16px;border-radius:18px;background:var(--bg);color:var(--ink);font-size:1rem;font-weight:600;text-align:left}
  .quality-list button small{margin-left:auto;color:var(--muted);font-size:.8125rem;font-weight:500}.quality-list button[aria-pressed=true]{background:var(--tint);color:var(--accent);font-weight:700}.quality-list button[aria-pressed=true] small{color:var(--accent)}
  .quality-list button:focus-visible{outline:3px solid var(--accent);outline-offset:2px}.quality-single{margin:0 0 6px;color:var(--muted)}
  .settings-volume{display:flex;align-items:center;gap:14px;margin:10px 2px 4px;color:var(--ink)}.settings-volume input{flex:1;width:100%;height:44px}
  .custom-video:fullscreen,.custom-video.is-fullscreen{background:#000}.custom-video.is-fullscreen .video-controls{bottom:max(4px,var(--safe-bottom,0px))}
  @container(min-width:600px){.video-controls{gap:6px}.video-seek-row{gap:10px}}
  @container(max-width:599px){.video-volume>input{display:none}.video-cue>span{width:66px;height:66px}}
  /* On narrow screens reserve room for seeking. The slider still announces both times. */
  @container seek (max-width:9em){.video-time.total{display:none}}
  @container seek (max-width:6.5em){.video-time.current{display:none}}
  @media(pointer:coarse){.video-controls{--target:48px}}

  @media(prefers-reduced-motion:no-preference){
    .video-controls{transition:opacity var(--spring-fade-duration,250ms) var(--spring-fade,ease-out)}
    .video-buttons button{transition:background var(--spring-fade-fast-duration,150ms) var(--spring-fade-fast,ease-out),transform var(--spring-space-fast-duration,350ms) var(--spring-space-fast,ease-out)}.video-buttons button:active:not(:disabled){transform:scale(.92)}
    .timeline-thumb{transition:transform var(--spring-space-fast-duration,350ms) var(--spring-space-fast,ease-out)}
    .timeline-bubble{animation:bubble-in var(--spring-fade-fast-duration,150ms) var(--spring-fade-fast,ease-out)}
    .video-feedback>span{animation:feedback-pop 700ms var(--spring-fade,ease-out) both}
    .video-feedback.back>span::before,.video-feedback.forward>span::before{content:'';position:absolute;inset:0;z-index:-1;border-radius:inherit;background:rgb(255 255 255/.3);animation:feedback-ripple 600ms var(--spring-fade,ease-out) both}
    .video-buffering :global(svg){animation:buffer-turn 1s linear infinite}
    @keyframes buffer-turn{to{transform:rotate(360deg)}}
    @keyframes bubble-in{from{opacity:0;transform:translate(-50%,4px)}}
    @keyframes feedback-pop{0%{opacity:0;transform:scale(.8)}18%{opacity:1;transform:scale(1.04)}30%,70%{opacity:1;transform:scale(1)}100%{opacity:0;transform:scale(1)}}
    @keyframes feedback-ripple{from{opacity:.9;transform:scale(1)}to{opacity:0;transform:scale(2.6)}}
  }
  @media(forced-colors:active){.timeline-track{background:CanvasText}.timeline-played,.timeline-thumb{background:Highlight}.video-buttons button{border:1px solid ButtonText}.video-buttons .video-play{color:ButtonText}.video-controls,.video-cue>span,.video-feedback>span,.timeline-bubble{border:1px solid CanvasText;background:Canvas;color:CanvasText}.video-poster{forced-color-adjust:none}}
</style>
