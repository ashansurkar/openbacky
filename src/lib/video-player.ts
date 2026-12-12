export function qualityPlaylistURL(url:string,qualities:number[],quality:number|null){
  if(quality===null)return url;
  const index=qualities.indexOf(quality);
  if(index<0)return url;
  const playlist=new URL(url,'http://localhost');
  playlist.searchParams.set('asset',`v${index}.m3u8`);
  return playlist.pathname+playlist.search;
}

export type PlayerPreferences={volume:number;muted:boolean;quality:string};
const preferenceKey='openbacky.video-player';
// Stored values are untrusted; anything unexpected falls back to the default.
export function parsePlayerPreferences(raw:string|null):PlayerPreferences{
  let value:Record<string,unknown>={};
  try{const parsed=JSON.parse(raw||'{}');if(parsed&&typeof parsed==='object')value=parsed;}catch{/* Use defaults. */}
  return{
    volume:typeof value.volume==='number'&&value.volume>=0&&value.volume<=1?value.volume:1,
    muted:value.muted===true,
    quality:typeof value.quality==='string'&&/^(auto|original|\d{3,4})$/.test(value.quality)?value.quality:'auto',
  };
}
export function loadPlayerPreferences(){try{return parsePlayerPreferences(localStorage.getItem(preferenceKey));}catch{return parsePlayerPreferences(null);}}
export function savePlayerPreferences(value:PlayerPreferences){try{localStorage.setItem(preferenceKey,JSON.stringify(value));}catch{/* Private windows keep the choice for this player only. */}}
export function tapZone(x:number,width:number):'back'|'center'|'forward'{return x<width/3?'back':x>width*2/3?'forward':'center';}

/** How long the controls stay after the last interaction while a video plays. */
export const controlsHideDelay=3000;
/** How long a phone video's check or stream may hang before a stored video plays its openBacky copy instead. */
export const phoneVideoWait=10000;
type HideTimers={set:(run:()=>void,ms:number)=>unknown;clear:(handle:unknown)=>void};
/**
 * The controls' auto-hide: any interaction shows them and restarts the timer; when it runs out
 * they hide only if `canHide()` still agrees (playing, nothing hovered, focused or open).
 */
export function createControlsTimer(canHide:()=>boolean,onChange:(visible:boolean)=>void,{delay=controlsHideDelay,timers}:{delay?:number;timers?:HideTimers}={}){
  const clock:HideTimers=timers??{set:(run,ms)=>setTimeout(run,ms),clear:handle=>clearTimeout(handle as ReturnType<typeof setTimeout>)};
  let visible=true,handle:unknown;
  const set=(next:boolean)=>{if(next!==visible){visible=next;onChange(next);}};
  const stop=()=>{if(handle!==undefined)clock.clear(handle);handle=undefined;};
  /** Restarts the countdown without changing what is shown. */
  const schedule=()=>{stop();if(!canHide())return;handle=clock.set(()=>{handle=undefined;if(canHide())set(false);},delay);};
  return{
    get visible(){return visible;},
    schedule,
    reveal(){set(true);schedule();},
    hide(){stop();set(false);},
    stop,
  };
}

/**
 * How far above the viewer's bottom edge the glass bar must sit to clear the action bar: from
 * the bar's top edge (border box, so the safe-area padding counts) to the viewer's bottom.
 * A hidden bar (fullscreen, display none) leaves no space.
 */
export function bottomSpace(viewer:{bottom:number},bar:{top:number;height:number}|null){
  if(!bar||bar.height<=0)return 0;
  return Math.max(0,Math.ceil(viewer.bottom-bar.top));
}

/**
 * Keeps `--viewer-bottom-space` on `viewer` in step with its `.viewer-bottom` action bar. Android
 * gives the navigation bar inset back after fullscreen as padding only, which a content-box
 * ResizeObserver never reports, so this watches the border box and re-measures on fullscreen
 * changes (twice, after the system bars settle), rotation, resize and visual-viewport resize.
 */
export function trackBottomSpace(viewer:HTMLElement){
  let frame=0,late:ReturnType<typeof setTimeout>|undefined;
  const measure=()=>{
    const bar=viewer.querySelector<HTMLElement>('.viewer-bottom');
    viewer.style.setProperty('--viewer-bottom-space',bottomSpace(viewer.getBoundingClientRect(),bar?bar.getBoundingClientRect():null)+'px');
  };
  const soon=()=>{cancelAnimationFrame(frame);frame=requestAnimationFrame(measure);clearTimeout(late);late=setTimeout(measure,350);};
  const observer=new ResizeObserver(measure);
  const bar=viewer.querySelector<HTMLElement>('.viewer-bottom');
  if(bar)observer.observe(bar,{box:'border-box'});observer.observe(viewer,{box:'border-box'});
  const orientation=typeof screen!=='undefined'?screen.orientation:undefined;
  addEventListener('resize',soon);document.addEventListener('fullscreenchange',soon);orientation?.addEventListener?.('change',soon);visualViewport?.addEventListener('resize',soon);
  measure();
  return()=>{observer.disconnect();cancelAnimationFrame(frame);clearTimeout(late);removeEventListener('resize',soon);document.removeEventListener('fullscreenchange',soon);orientation?.removeEventListener?.('change',soon);visualViewport?.removeEventListener('resize',soon);};
}
