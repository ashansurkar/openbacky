<script lang="ts">
  // Compatibility entry point for MediaViewer's lazy import and fallback contract.
  import CustomVideoPlayer from './CustomVideoPlayer.svelte';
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
  export let original=false;
  export let onOriginalChange:((original:boolean)=>void)|undefined=undefined;
  export let originalSize=0;
  export let onSettingsChange:(open:boolean)=>void=()=>{};
  export let phoneFallback=false;
  let player:CustomVideoPlayer;
  export function currentTime(){return player?.currentTime()||0;}
  export function wantsPlayback(){return player?.wantsPlayback()??false;}
  export function pausePlayback(){player?.pausePlayback();}
  export function resumePlayback(){player?.resumePlayback();}
  export function closeQuality(){return player?.closeQuality()||false;}
  export function revealControls(){player?.revealControls();}
</script>

<CustomVideoPlayer bind:this={player} {source} {playbackType} {qualities} {title} {onError} {resumeAt} {resumePlaying} {posterPath} {spaceId} {aspect} {presentation} {slideshowControls} {onEnded} {fullscreenTarget} {controlsPinned} {onControlsVisibleChange} {original} {onOriginalChange} {originalSize} {onSettingsChange} {phoneFallback}/>
