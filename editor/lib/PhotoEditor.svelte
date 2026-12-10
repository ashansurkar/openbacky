<script lang="ts">
  // The photo editor fills its container the way the photo viewer does: a top bar, the photo on the
  // app background, and one floating tool panel (under the photo on phones, beside it from 900px).
  // Colours come from the app's theme tokens, with Harbour fallbacks for the standalone page.
  import {onMount,tick} from 'svelte';
  import CropIcon from '@lucide/svelte/icons/crop';
  import Aperture from '@lucide/svelte/icons/aperture';
  import Sliders from '@lucide/svelte/icons/sliders-horizontal';
  import Wand from '@lucide/svelte/icons/wand-sparkles';
  import RotateCw from '@lucide/svelte/icons/rotate-cw';
  import FlipHorizontal from '@lucide/svelte/icons/flip-horizontal-2';
  import FlipVertical from '@lucide/svelte/icons/flip-vertical-2';
  import Undo2 from '@lucide/svelte/icons/undo-2';
  import Redo2 from '@lucide/svelte/icons/redo-2';
  import Columns2 from '@lucide/svelte/icons/columns-2';
  import X from '@lucide/svelte/icons/x';
  import Save from '@lucide/svelte/icons/save';
  import Reset from '@lucide/svelte/icons/rotate-ccw';
  import Download from '@lucide/svelte/icons/download';
  import Check from '@lucide/svelte/icons/check';
  import Shrink from '@lucide/svelte/icons/shrink';
  import Expand from '@lucide/svelte/icons/expand';
  import Move from '@lucide/svelte/icons/move';
  import Maximize from '@lucide/svelte/icons/maximize';
  import ArrowLeft from '@lucide/svelte/icons/arrow-left';
  import ArrowRight from '@lucide/svelte/icons/arrow-right';
  import ArrowUp from '@lucide/svelte/icons/arrow-up';
  import ArrowDown from '@lucide/svelte/icons/arrow-down';
  import Copy from '@lucide/svelte/icons/copy';
  import CopyPlus from '@lucide/svelte/icons/copy-plus';
  import ClipboardPaste from '@lucide/svelte/icons/clipboard-paste';
  import Palette from '@lucide/svelte/icons/palette';
  import Sun from '@lucide/svelte/icons/sun';
  import Droplet from '@lucide/svelte/icons/droplet';
  import Focus from '@lucide/svelte/icons/focus';
  import ZoomIn from '@lucide/svelte/icons/zoom-in';
  import ZoomOut from '@lucide/svelte/icons/zoom-out';
  import {draw,drawRegion,frame,fullCrop,original,flip,rotateRight,type Crop,type PhotoRecipe} from './recipe';
  import {clampZoom,createTapRouter,pinchZoom,wheelPixels,wheelZoom,zoomAt,type Point,type Zoom} from '../../src/lib/photo-zoom';
  import {versioned} from '../../media-container/photo-edit/recipe';
  import {suggestFocalPoint} from '../../media-container/focal-point';
  import {copiedEdits,copyEdits,type CopiedEdits} from './copied-edits';
  import {canStraighten} from '../../media-container/photo-edit/geometry';
  import {relativeAspect,fitAspect,scaleCrop,translate,resizeCorner,type Aspect} from './crop';
  import {looks,selectedLook,controls,autoLight,restoreLevels,hasColor,type Adjustments,type Control,type Look} from '../../media-container/photo-edit/color';
  import CropOverlay from './CropOverlay.svelte';
  import PerspectiveOverlay from './PerspectiveOverlay.svelte';
  import VectorSquare from '@lucide/svelte/icons/vector-square';
  import {defaultQuad,validQuad,type Quad} from '../../media-container/photo-edit/perspective';
  import LookThumbnail from './LookThumbnail.svelte';

  export let image:HTMLImageElement;
  export let filename:string;
  export let library=false;
  export let onDirty:(dirty:boolean)=>void=()=>{};
  export let onClose:(()=>void)|undefined=undefined;
  export let saveLabel='Save edited copy';
  export let onSave:(recipe:PhotoRecipe)=>Promise<string>;
  // Editing in place: the saved recipe the editor reopens with, and a second way to save, as a new copy.
  export let initial:PhotoRecipe|null=null;
  export let onSaveCopy:((recipe:PhotoRecipe)=>Promise<string>)|undefined=undefined;
  // Where the photo's subject is, so ratio frames start on it: the saved focus point (fractions of the
  // upright photo), 'estimate' to work it out from the pixels, or null to centre frames (standalone).
  export let subject:{x:number;y:number}|'estimate'|null=null;
  let recipe=initial?versioned(initial):original(),past:PhotoRecipe[]=[],future:PhotoRecipe[]=[];
  let baseline=JSON.stringify(recipe);
  let canvas:HTMLCanvasElement,picture:HTMLDivElement,cropButton:HTMLButtonElement,applyButton:HTMLButtonElement;
  // The preview is drawn at the screen's own pixel size, so it is as sharp as the original at that size
  // (never larger than the original, and within the 4096px canvas budget). While a slider moves it draws
  // at a lighter size to keep up with the finger, then sharp again on release.
  let shownEdge=0,scale=1,sliding=false,box={width:0,height:0};
  onMount(()=>{
    const measure=()=>{
      const rect=picture?.getBoundingClientRect();scale=window.devicePixelRatio||1;
      if(!rect)return;
      // A zoomed photo keeps its zoom level (photo pixels per screen pixel) when its box changes size, as
      // when a taller panel opens on a phone, with the same spot in the middle.
      const before=box.width;shownEdge=Math.max(rect.width,rect.height);box={width:rect.width,height:rect.height};
      if(zoom.scale>1.001&&before&&rect.width)setZoom({...zoom,scale:zoom.scale*before/rect.width});
    };
    const observer=new ResizeObserver(measure);observer.observe(picture);measure();
    return ()=>{observer.disconnect();taps.cancel();clearTimeout(wheelTimer);clearTimeout(histogramTimer);cancelAnimationFrame(regionFrame);};
  });
  $: sharpEdge=shownEdge?Math.min(4096,Math.ceil(shownEdge*scale)):1024;
  // Tabs: Filters (looks), then Light, Colour and Detail, each with its own sliders.
  type Tool='filters'|'light'|'colour'|'detail';
  type Group=Control['group'];
  const groups=Object.fromEntries((['light','colour','detail'] as const).map(g=>[g,controls.filter(c=>c.group===g)])) as Record<Group,Control[]>;
  const panels={light:'Light',colour:'Colour',detail:'Detail'} as const;
  let tool:Tool='filters',cropping=false,draft=fullCrop(),aspect:Aspect='free',fine=false;
  // Straighten a print: the outline is placed on the unturned photo, then becomes the picture to crop.
  let squaring=false,quad:Quad=defaultQuad();
  let autoFrame:Crop|null=null,clipboard:CopiedEdits|null=null;
  // On phones each tab shows one slider at a time: the control its chip last picked.
  let chosen:Record<Group,Control['key']>={light:'exposure',colour:'warmth',detail:'sharpness'};
  let compare=false,busy=false,notice='',problem='',pending:PhotoRecipe|null=null;
  let framing=original();
  const aspects:{name:string;short?:string;value:Aspect}[]=[
    {name:'Free',value:'free'},{name:'Original',value:'source'},{name:'Square 1:1',short:'1:1',value:1},
    {name:'4:5',value:4/5},{name:'3:2',value:3/2},{name:'4:3',value:4/3},
    {name:'9:16',value:9/16},{name:'16:9',value:16/9}
  ];
  const nudges=[['left',-1,0,ArrowLeft],['right',1,0,ArrowRight],['up',0,-1,ArrowUp],['down',0,1,ArrowDown]] as const;
  const sizes=[['Narrower',-1,0],['Wider',1,0],['Shorter',0,-1],['Taller',0,1]] as const;
  $: frameChanged=framing.turns!==recipe.turns||(framing.angle??0)!==(recipe.angle??0)||
    !!framing.flipX!==!!recipe.flipX||!!framing.flipY!==!!recipe.flipY||aspect!==(recipe.cropAspect??'free')||
    (['x','y','width','height'] as const).some(k=>Math.abs(draft[k]-recipe.crop[k])>1e-12)||
    JSON.stringify(framing.perspective??null)!==JSON.stringify(recipe.perspective??null);
  $: onDirty(unsaved(pending??recipe)||(cropping&&frameChanged));
  // In place, the work is unsaved when it differs from what was last saved; for a copy, when anything changed.
  function unsaved(value:PhotoRecipe){return onSaveCopy?JSON.stringify(versioned(value))!==baseline:changed(value);}
  function changed(value:PhotoRecipe){
    const {x,y,width,height}=value.crop;
    return !!(value.turns||value.angle||value.flipX||value.flipY||x||y||width!==1||height!==1||hasColor(value));
  }
  $: canTilt=canStraighten({width:image.naturalWidth,height:image.naturalHeight});
  $: edited=pending??recipe;
  // Compare shows the original. Zoomed in, it keeps the framing and drops only colour and detail, so the
  // same spot can be compared.
  $: shown=compare?(zoomed?plain(edited):original()):cropping?(squaring?original():{...framing,crop:fullCrop()}):edited;
  $: bounds=frame(image,shown);
  $: output=frame(image,cropping?{...framing,crop:draft}:recipe);
  $: ratio=relativeAspect(aspect,bounds);
  $: look=selectedLook(edited);
  $: options=typeof aspect==='number'&&!aspects.some(o=>o.value===aspect)
    ?[...aspects,{name:ratioName(aspect),value:aspect}]:aspects;
  // The fitted preview is drawn again only when what it shows or its size changes. While the zoomed view is
  // drawn sharp on top it waits, and a gesture that shows it again brings it up to date at the lighter size.
  let painted:{canvas:HTMLCanvasElement;image:HTMLImageElement;edit:PhotoRecipe;edge:number}|null=null;
  $: baseEdge=pending||sliding?Math.min(sharpEdge,1280):sharpEdge;
  $: if(canvas){
    const stale=painted?.canvas!==canvas||painted.image!==image||painted.edit!==shown;
    if(zoomed?(gesturing||!regionShown)&&stale:stale||painted!.edge!==baseEdge)paint(canvas,image,shown,zoomed?Math.min(baseEdge,1280):baseEdge);
  }

  // Zoom. A pinch, double tap, ctrl-scroll or the zoom button scales the fitted preview at once; when the
  // gesture settles, the visible part is drawn sharp at that size (lighter while a slider moves). 100% shows
  // one photo pixel per screen pixel, where Sharpness and Grain show as they will in the saved photo.
  let zoom:Zoom={scale:1,x:0,y:0},detailCanvas:HTMLCanvasElement,gesturing=false,regionShown=false,autoZoomed=false;
  $: zoomed=zoom.scale>1.001;
  $: fitDensity=box.width&&output.width?box.width*scale/output.width:1;
  $: fullSize=Math.max(1,1/fitDensity);
  // Up to twice 100%, and never less than four times the fitted size. Worked out from the current box.
  function limits(){const fit=box.width&&output.width?box.width*scale/output.width:1;return {min:1,max:Math.max(4,2*Math.max(1,1/fit))};}
  $: zoomPercent=Math.round(zoom.scale*fitDensity*100);
  const plain=(edit:PhotoRecipe):PhotoRecipe=>({...edit,look:undefined,sepia:undefined,adjust:undefined,restore:undefined});
  function setZoom(next:Zoom){
    if(zoom.scale<=1.001&&next.scale>1.001)compare=false;
    zoom=clampZoom(next,box,limits());regionShown=false;
  }
  function resetZoom(){zoom={scale:1,x:0,y:0};regionShown=false;autoZoomed=false;gesturing=false;pointers.clear();pan=null;pinch=null;}
  // Centres `at` (fractions of the finished picture) at `target` times the fitted size.
  function zoomOn(at:{x:number;y:number},target:number){
    const s=Math.min(limits().max,Math.max(1,target));
    setZoom({scale:s,x:(.5-at.x)*box.width*s,y:(.5-at.y)*box.height*s});
  }
  // The photo's subject in the finished picture, or its centre without one.
  function subjectInOutput(){
    if(!subject)return {x:.5,y:.5};
    const point=subjectPoint(recipe),c=recipe.crop;
    return {x:Math.min(1,Math.max(0,(point.x-c.x)/c.width)),y:Math.min(1,Math.max(0,(point.y-c.y)/c.height))};
  }
  function toggleFullSize(){autoZoomed=false;if(zoom.scale>1.001)resetZoom();else zoomOn(subjectInOutput(),fullSize);}
  // A new framing (a turn, crop, undo or redo) starts again at fit.
  const framingOf=(r:PhotoRecipe)=>JSON.stringify([r.turns,r.angle??0,!!r.flipX,!!r.flipY,r.crop,r.perspective??null]);
  function refit(before:PhotoRecipe){if(zoom.scale>1.001&&framingOf(before)!==framingOf(recipe))resetZoom();}

  let regionFrame=0;
  $: if(detailCanvas&&zoomed&&!gesturing&&!cropping)queueRegion(edited,compare,zoom,box,scale,!!pending||sliding);
  function queueRegion(..._changes:unknown[]){cancelAnimationFrame(regionFrame);regionFrame=requestAnimationFrame(renderRegion);}
  function renderRegion(){
    regionFrame=0;
    if(!detailCanvas||zoom.scale<=1.001||gesturing||!box.width)return;
    const lite=pending||sliding?.5:1,density=scale*lite,cx=box.width/2,cy=box.height/2;
    try{
      drawRegion(detailCanvas,image,compare?plain(edited):edited,zoom.scale*fitDensity*lite,
        {x:(cx*zoom.scale-cx-zoom.x)*density,y:(cy*zoom.scale-cy-zoom.y)*density,width:box.width*density,height:box.height*density});
      regionShown=true;
    }catch{problem='Could not draw this photo. Try a smaller image.';}
  }

  // Taps toggle the comparison, double taps zoom, two fingers pinch and one finger pans a zoomed photo.
  const pointers=new Map<number,Point>();
  let pan:{from:Point;zoom:Zoom}|null=null,pinch:{zoom:Zoom;mid:Point;distance:number}|null=null,moved=false;
  let wheelTimer:ReturnType<typeof setTimeout>|undefined;
  const taps=createTapRouter(()=>{if(!cropping)compare=!compare;},point=>{
    autoZoomed=false;
    if(zoom.scale>1.001)resetZoom();else setZoom(zoomAt(zoom,Math.min(limits().max,Math.max(2,fullSize)),point));
  });
  function centred(e:{clientX:number;clientY:number}):Point{
    const rect=picture.getBoundingClientRect();
    return {x:e.clientX-rect.left-rect.width/2,y:e.clientY-rect.top-rect.height/2};
  }
  function spread(){
    const [a,b]=[...pointers.values()];
    return {mid:{x:(a.x+b.x)/2,y:(a.y+b.y)/2},distance:Math.hypot(a.x-b.x,a.y-b.y)};
  }
  // Taps arrive as pointer events, and the click that follows each one belongs to it. A click without them
  // (from a screen reader or a script) compares at once.
  let tapClick=0;
  function clickCompare(){
    const fromTap=performance.now()-tapClick<500;tapClick=0;
    if(!fromTap&&!busy&&!cropping)compare=!compare;
  }
  function pointerDown(e:PointerEvent){
    if(busy||cropping||e.button!==0)return;
    (e.currentTarget as Element).setPointerCapture?.(e.pointerId);
    pointers.set(e.pointerId,centred(e));
    if(pointers.size===2){
      taps.cancel();moved=true;gesturing=true;pan=null;if(zoom.scale<=1.001)compare=false;
      const s=spread();pinch={zoom,mid:s.mid,distance:s.distance};
    }
    else if(pointers.size===1){moved=false;pan={from:centred(e),zoom};}
  }
  function pointerMove(e:PointerEvent){
    if(!pointers.has(e.pointerId))return;
    const point=centred(e);pointers.set(e.pointerId,point);
    if(pinch&&pointers.size>=2){const s=spread();autoZoomed=false;regionShown=false;zoom=pinchZoom(pinch.zoom,pinch.mid,pinch.distance,s.mid,s.distance,limits());return;}
    if(!pan)return;
    const dx=point.x-pan.from.x,dy=point.y-pan.from.y;
    if(!moved&&Math.hypot(dx,dy)<8)return;
    if(!moved){moved=true;taps.cancel();}
    if(pan.zoom.scale>1.001){gesturing=true;autoZoomed=false;setZoom({...pan.zoom,x:pan.zoom.x+dx,y:pan.zoom.y+dy});}
  }
  function pointerUp(e:PointerEvent){
    if(e.type==='pointerup')tapClick=performance.now();
    if(!pointers.has(e.pointerId))return;
    const point=centred(e);pointers.delete(e.pointerId);
    if(pinch&&pointers.size<2){
      pinch=null;setZoom(zoom);
      if(pointers.size===1){const [rest]=pointers.values();pan={from:rest,zoom};}
    }
    if(pointers.size)return;
    pan=null;gesturing=false;
    if(!moved&&e.type==='pointerup')taps.tap(point);
  }
  // Ctrl or Cmd with the wheel (and a trackpad pinch) zooms at the pointer; the wheel alone pans when zoomed.
  // Movements are read in pixels whatever unit the browser reports, so every browser zooms at the same pace.
  function wheel(e:WheelEvent){
    if(busy||cropping)return;
    const zooming=e.ctrlKey||e.metaKey;
    if(!zooming&&zoom.scale<=1.001)return;
    e.preventDefault();gesturing=true;autoZoomed=false;
    const dx=wheelPixels(e.deltaX,e.deltaMode,box.width),dy=wheelPixels(e.deltaY,e.deltaMode,box.height);
    if(zooming)setZoom(zoomAt(zoom,Math.min(limits().max,Math.max(1,zoom.scale*wheelZoom(dy))),centred(e)));
    else setZoom({...zoom,x:zoom.x-dx,y:zoom.y-dy});
    clearTimeout(wheelTimer);wheelTimer=setTimeout(()=>gesturing=false,160);
  }
  function ratioName(value:number){
    const inverse=aspects.find(o=>typeof o.value==='number'&&Math.abs(o.value-1/value)<1e-8);
    return inverse?(inverse.short??inverse.name).split(':').reverse().join(':'):value.toFixed(2)+':1';
  }
  // A small outline of each ratio, so the chips read at a glance; Original follows the photo.
  function shape(value:Aspect){
    const r=value==='free'?1:value==='source'?bounds.width/bounds.height:value;
    return `width:${Math.round(Math.min(22,Math.max(9,14*r)))}px;height:${Math.round(Math.min(18,Math.max(9,14/r)))}px`;
  }
  // Sliders fill from their neutral point (the centre, or the start for strength) to the value.
  function fill(value:number,min:number,max:number,origin=min){
    const at=(value-min)/(max-min)*100,zero=(origin-min)/(max-min)*100;
    return `--from:${Math.min(at,zero)}%;--to:${Math.max(at,zero)}%`;
  }
  const signed=(value:number)=>value>0?'+'+value:value<0?'−'+Math.abs(value):'0';
  function paint(target:HTMLCanvasElement,source:HTMLImageElement,edit:PhotoRecipe,edge:number){
    painted={canvas:target,image:source,edit,edge};
    try{draw(target,source,edit,edge);}catch{problem='Could not draw this photo. Try a smaller image.';}
  }
  function commit(next:PhotoRecipe){
    next=versioned(next);
    pending=null;compare=false;notice='';
    if(JSON.stringify(recipe)===JSON.stringify(next))return;
    const before=recipe;past=[...past.slice(-63),recipe];recipe=next;future=[];problem='';refit(before);
  }
  function undo(){
    if(!past.length)return;
    const before=recipe;future=[recipe,...future];recipe=past[past.length-1];past=past.slice(0,-1);pending=null;compare=false;notice='';refit(before);
  }
  function redo(){
    if(!future.length)return;
    const before=recipe;past=[...past,recipe];recipe=future[0];future=future.slice(1);pending=null;compare=false;notice='';refit(before);
  }
  async function openCrop(){
    resetZoom();framing=recipe;draft={...recipe.crop};aspect=recipe.cropAspect??'free';cropping=true;compare=false;notice='';fine=false;autoFrame=null;squaring=false;
    await tick();applyButton?.focus({preventScroll:true});
  }
  async function closeCrop(apply:boolean){
    if(apply&&frameChanged)commit({...framing,crop:draft,cropAspect:aspect});
    cropping=false;sliding=false;await tick();cropButton?.focus({preventScroll:true});
  }
  function startSquaring(){quad=framing.perspective?{...framing.perspective}:defaultQuad();squaring=true;fine=false;}
  function squareUp(next:Quad|undefined){
    // The crop starts again on the new picture, which has a different shape.
    framing={...framing,perspective:next};draft=fullCrop();aspect='free';autoFrame=null;squaring=false;
  }
  function transform(action:'rotate'|'horizontal'|'vertical'){
    const current={...framing,crop:draft,cropAspect:aspect};
    framing=action==='rotate'?rotateRight(current):flip(current,action);
    draft=framing.crop;aspect=framing.cropAspect??'free';
  }
  function preset(value:Aspect){
    if(value===aspect)return;
    const ratio=relativeAspect(value,bounds),untouched=isFull(draft)||!!autoFrame&&same(draft,autoFrame);
    aspect=value;
    // A new frame starts on the subject, unless the person has already placed the frame themselves.
    const point=subject&&ratio&&untouched?subjectPoint():null;
    draft=point?around(point,ratio!):fitAspect(draft,ratio);
    autoFrame=point?draft:null;
  }
  const isFull=(c:Crop)=>c.x<1e-9&&c.y<1e-9&&c.width>1-1e-9&&c.height>1-1e-9;
  const same=(a:Crop,b:Crop)=>(['x','y','width','height'] as const).every(k=>Math.abs(a[k]-b[k])<1e-9);
  function around(point:{x:number;y:number},ratio:number):Crop{
    const height=Math.min(1,1/ratio)*.85,width=height*ratio;
    return translate({x:0,y:0,width,height},point.x-width/2,point.y-height/2);
  }
  // The subject in a framing (the one being cropped unless given), before its crop. A saved point follows
  // quarter turns and flips (flips apply to the upright photo first, as in rendering); a straightened
  // framing is measured from its pixels.
  function subjectPoint(edit:PhotoRecipe=framing){
    if(subject&&subject!=='estimate'&&!edit.angle&&!edit.perspective){
      let {x,y}=subject;
      if(edit.flipX)x=1-x;
      if(edit.flipY)y=1-y;
      for(let turn=0;turn<edit.turns;turn++)[x,y]=[1-y,x];
      return {x,y};
    }
    const sample=document.createElement('canvas');
    draw(sample,image,{...plain(edit),crop:fullCrop()},64);
    const data=sample.getContext('2d')!.getImageData(0,0,sample.width,sample.height).data;
    return suggestFocalPoint(new Uint8Array(data.buffer,data.byteOffset,data.byteLength),sample.width,sample.height,4);
  }
  function setLook(name:Look['name']){
    if(name!==look.name)commit({...recipe,look:{name,amount:name==='Original'?0:100}});
  }
  function live(next:PhotoRecipe,done:boolean){
    compare=false;notice='';
    if(done)commit(next);else pending=next;
  }
  function setAmount(e:Event,done=false){
    live({...recipe,look:{...selectedLook(recipe),amount:(e.currentTarget as HTMLInputElement).valueAsNumber}},done);
  }
  function adjust(key:keyof Adjustments,e:Event,done=false){
    live({...recipe,adjust:{...recipe.adjust,[key]:(e.currentTarget as HTMLInputElement).valueAsNumber}},done);
  }
  // In Detail the zoom follows the chosen control until it is moved by hand: 100% on the subject for
  // Sharpness, Clarity and Grain, where fine detail shows, and the whole photo for Vignette. Leaving Detail
  // returns to fit.
  function detailZoom(key:Control['key']){
    if(tool!=='detail'||!autoZoomed)return;
    if(key==='vignette'){if(zoom.scale>1.001){resetZoom();autoZoomed=true;}}
    else if(zoom.scale<=1.001&&fullSize>1.01)zoomOn(subjectInOutput(),fullSize);
  }
  function choose(group:Group,key:Control['key']){chosen[group]=key;if(group==='detail')detailZoom(key);}
  function selectTool(next:Tool){
    if(next===tool)return;
    const from=tool;tool=next;
    if(next==='detail'&&zoom.scale<=1.001){autoZoomed=true;detailZoom(chosen.detail);}
    else if(from==='detail'&&autoZoomed)resetZoom();
  }
  const uses=(group:Group,edit:PhotoRecipe)=>groups[group].some(c=>edit.adjust?.[c.key])||group==='light'&&!!edit.restore;
  function resetGroup(group:Group){
    const keys=new Set<string>(groups[group].map(c=>c.key));
    commit({...recipe,adjust:Object.fromEntries(Object.entries(recipe.adjust??{}).filter(([key])=>!keys.has(key))),...(group==='light'?{restore:undefined}:{})});
  }
  // The Light tab's histogram: how many pixels sit at each brightness, from a small drawing of the edit.
  // While a slider moves it follows at most every 150ms; it is exact as soon as the slider stops.
  let histogram='',histogramTimer:ReturnType<typeof setTimeout>|undefined;
  $: if(tool==='light'&&!cropping)queueHistogram(edited,!!pending||sliding);else histogram='';
  function queueHistogram(edit:PhotoRecipe,moving:boolean){
    if(!moving){clearTimeout(histogramTimer);histogramTimer=undefined;histogram=histogramPath(edit);return;}
    histogramTimer??=setTimeout(()=>{histogramTimer=undefined;histogram=histogramPath(edited);},150);
  }
  function histogramPath(edit:PhotoRecipe){
    const sample=document.createElement('canvas');
    try{draw(sample,image,edit,160);}catch{return '';}
    const data=sample.getContext('2d')!.getImageData(0,0,sample.width,sample.height).data,bins=new Float64Array(64);
    for(let i=0;i<data.length;i+=4)if(data[i+3])bins[Math.min(63,Math.round(.2126*data[i]+.7152*data[i+1]+.0722*data[i+2])>>2)]+=data[i+3]/255;
    const peak=Math.max(...bins)||1;
    return 'M0 32'+[...bins].map((v,i)=>`L${i} ${(32-v/peak*31).toFixed(2)}L${i+1} ${(32-v/peak*31).toFixed(2)}`).join('')+'L64 32Z';
  }
  // Restore measures the photo without any colour change, so it can be applied, removed and reapplied.
  function levelsFor(edit:PhotoRecipe){
    const sample=document.createElement('canvas');
    draw(sample,image,{...edit,look:undefined,sepia:undefined,adjust:undefined,restore:undefined},192);
    return restoreLevels(sample.getContext('2d')!.getImageData(0,0,sample.width,sample.height).data);
  }
  function restore(){
    if(recipe.restore){commit({...recipe,restore:undefined});return;}
    const levels=levelsFor(recipe);
    if(levels)commit({...recipe,restore:levels});else notice='The colours already look balanced.';
  }
  // Copy keeps the look and light and colour settings; paste measures Restore again for this photo.
  function copy(){
    clipboard=copyEdits(recipe);
    notice=clipboard?'Edits copied. Open another photo to paste them.':'There are no colour edits to copy yet.';
  }
  function paste(){
    const edits=copiedEdits();clipboard=edits;
    if(!edits){notice='Copy edits from another photo first.';return;}
    const levels=edits.restore?levelsFor(recipe):null;
    commit({...recipe,look:edits.look,sepia:undefined,adjust:edits.adjust,restore:levels??undefined});
    notice=edits.restore&&!levels?'Edits pasted. This photo did not need Restore.':'Edits pasted.';
  }
  onMount(()=>{
    clipboard=copiedEdits();
    const refresh=()=>clipboard=copiedEdits();
    addEventListener('storage',refresh);
    return ()=>removeEventListener('storage',refresh);
  });
  function enhance(){
    const sample=document.createElement('canvas');
    draw(sample,image,{...recipe,look:{name:'Original',amount:0},adjust:{}},192);
    const ctx=sample.getContext('2d')!;
    commit({...recipe,adjust:{...recipe.adjust,...autoLight(ctx.getImageData(0,0,sample.width,sample.height).data)}});
  }
  function shortcuts(e:KeyboardEvent){
    if(busy||!cropping||e.defaultPrevented)return;
    if(e.key==='Escape'){e.preventDefault();if(squaring)squaring=false;else void closeCrop(false);}
    if(e.key==='Enter'&&(e.target as HTMLElement)?.closest('[aria-label="Crop canvas"]')){e.preventDefault();void closeCrop(true);}
  }
  async function save(copy=false){
    busy=true;saving=copy?'copy':'save';notice='';problem='';
    try{notice=await (copy&&onSaveCopy?onSaveCopy:onSave)(recipe);if(!copy)baseline=JSON.stringify(versioned(recipe));}
    catch(err){problem=err instanceof Error?err.message:copy||!onSaveCopy?'Could not save your copy. Try again.':'Could not save your edits. Try again.';}
    finally{busy=false;saving='';}
  }
  let saving:''|'save'|'copy'='';
</script>

<svelte:window onkeydown={shortcuts}/>
{#snippet slider(c:Control,chosenOne:boolean)}
  {@const value=edited.adjust?.[c.key]??0}
  <label class="slider" class:chosen={chosenOne}>{c.label}<span class="value" aria-hidden="true">{c.min?signed(value):value}</span>
    <input type="range" min={c.min} max="100" {value} disabled={busy} style={fill(value,c.min,100,0)} onfocus={()=>choose(c.group,c.key)} oninput={(e)=>adjust(c.key,e)} onchange={(e)=>adjust(c.key,e,true)}/>
  </label>
{/snippet}
<div class="layout" class:library class:cropping>
  <header class="topbar">
    {#if onClose}<button class="round" type="button" aria-label="Close editor" title="Close editor" disabled={busy} onclick={onClose}><X size={21}/></button>{/if}
    <div class="photo-heading"><h2>{filename}</h2><small>{output.width} × {output.height} px</small></div>
    {#if onSaveCopy}<button class="round copy" type="button" aria-label="Save as a copy" title="Save as a copy" disabled={busy||cropping||!changed(recipe)} onclick={()=>save(true)}><CopyPlus size={19}/></button>{/if}
    <button class="primary save" type="button" onclick={()=>save()} disabled={busy||cropping||!!onSaveCopy&&!unsaved(recipe)}>{#if library}<Save size={17}/>{:else}<Download size={17}/>{/if}<span>{saving==='save'?(onSaveCopy?'Saving…':'Preparing copy…'):saving==='copy'?'Saving…':saveLabel}</span></button>
  </header>

  <section class="editor-preview" aria-label="Photo preview">
    <div class="stage">
      <div class="picture" class:zoomed bind:this={picture} style={'--ratio:'+bounds.width/bounds.height} role="group" aria-label="Image framing">
        <canvas bind:this={canvas} class="fitted" style={zoomed?`transform:translate(${zoom.x}px,${zoom.y}px) scale(${zoom.scale})`:undefined} aria-label={compare?'Original photo':'Edited photo preview'}></canvas>
        <canvas bind:this={detailCanvas} class="zoomed-view" class:shown={zoomed&&regionShown&&!gesturing} aria-hidden="true"></canvas>
        {#if cropping&&squaring}<PerspectiveOverlay bind:quad image={bounds}/>
        {:else if cropping}<CropOverlay bind:crop={draft} image={bounds} {ratio}/>
        {:else}<button class="photo-compare" class:zoomed type="button" tabindex="-1" aria-label="Toggle photo comparison" disabled={busy}
          onpointerdown={pointerDown} onpointermove={pointerMove} onpointerup={pointerUp} onpointercancel={pointerUp} onwheel={wheel} onclick={clickCompare}></button>{/if}
        {#if compare}<span class="original-tag">Original</span>{/if}
        {#if zoomed&&!cropping}<span class="zoom-tag" aria-hidden="true">{zoomPercent}%</span>{/if}
      </div>
    </div>
    <div class="stage-tools">
      {#if !cropping}
        <div class="cluster"><button type="button" title="Undo" aria-label="Undo" disabled={!past.length||busy} onclick={undo}><Undo2 size={19}/></button><button type="button" title="Redo" aria-label="Redo" disabled={!future.length||busy} onclick={redo}><Redo2 size={19}/></button><span class="cluster-divider" aria-hidden="true"></span><button type="button" title="Copy edits" aria-label="Copy edits" disabled={busy||!hasColor(recipe)} onclick={copy}><Copy size={18}/></button><button type="button" title="Paste edits" aria-label="Paste edits" disabled={busy||!clipboard} onclick={paste}><ClipboardPaste size={18}/></button></div>
        <div class="cluster"><button type="button" title="Compare original" aria-label="Compare original" aria-pressed={compare} disabled={busy} onclick={()=>compare=!compare}><Columns2 size={18}/></button><button type="button" title="Zoom to 100%" aria-label="Zoom to 100%" aria-pressed={zoomed} disabled={busy||!zoomed&&fullSize<=1.01} onclick={toggleFullSize}>{#if zoomed}<ZoomOut size={18}/>{:else}<ZoomIn size={18}/>{/if}</button><button type="button" aria-label="Rotate 90°" title="Rotate 90°" disabled={busy} onclick={()=>commit(rotateRight(recipe))}><RotateCw size={18}/></button></div>
      {/if}
    </div>
    <div class="note" role="status">{notice}</div>{#if problem}<div class="note problem" role="alert">{problem}</div>{/if}
  </section>

  <aside aria-label="Editing controls">
    {#if cropping&&squaring}
      <div class="panel crop-panel">
        <p class="hint">Drag each handle onto a corner of the print or document. It becomes a straight, flat picture.</p>
        {#if !validQuad(quad)}<p class="hint warning" role="status">Make the outline larger to continue.</p>{/if}
      </div>
      <div class="crop-footer">
        <button type="button" class="quiet" onclick={()=>squaring=false}><X size={18}/>Cancel</button>
        {#if framing.perspective}<button type="button" class="quiet" onclick={()=>squareUp(undefined)}>Remove</button>{/if}
        <button type="button" class="primary" disabled={!validQuad(quad)} onclick={()=>squareUp(quad)}><Check size={18}/>Straighten</button>
      </div>
    {:else if cropping}
      <div class="panel crop-panel">
        <p class="hint crop-hint">Drag to move. Pull a corner to resize.</p>
        <fieldset><legend class="sr">Aspect ratio</legend><div class="chips ratios">
          {#each options as option}<button type="button" class="chip" aria-label={option.short?option.name:undefined} aria-pressed={aspect===option.value} onclick={()=>preset(option.value)}><i class="shape" class:free={option.value==='free'} style={shape(option.value)} aria-hidden="true"></i>{option.short??option.name}</button>{/each}
        </div></fieldset>
        <button type="button" class="chip print-chip" aria-pressed={!!framing.perspective} onclick={startSquaring}><VectorSquare size={17}/>{framing.perspective?'Adjust print outline':'Straighten a print'}</button>
        <div class="crop-tools" role="group" aria-label="Orientation and frame size">
          <button type="button" title="Rotate 90°" aria-label="Rotate 90°" onclick={()=>transform('rotate')}><RotateCw size={19} aria-hidden="true"/></button>
          <button type="button" title="Flip horizontally" aria-label="Flip horizontally" onclick={()=>transform('horizontal')}><FlipHorizontal size={19} aria-hidden="true"/></button>
          <button type="button" title="Flip vertically" aria-label="Flip vertically" onclick={()=>transform('vertical')}><FlipVertical size={19} aria-hidden="true"/></button>
          <span class="divider" aria-hidden="true"></span>
          <button type="button" title="Shrink crop" aria-label="Shrink crop" onclick={()=>draft=scaleCrop(draft,.9,bounds)}><Shrink size={18}/></button>
          <button type="button" title="Enlarge crop" aria-label="Enlarge crop" onclick={()=>draft=scaleCrop(draft,1/.9,bounds)}><Expand size={18}/></button>
          <button type="button" title="Fine positioning" aria-label="Fine positioning" aria-expanded={fine} aria-controls="crop-fine" onclick={()=>fine=!fine}><Move size={18}/></button>
          <button type="button" title="Reset to full frame" aria-label="Reset to full frame" onclick={()=>{aspect='free';draft=fullCrop();}}><Maximize size={18}/></button>
        </div>
        {#if fine}<div class="fine" id="crop-fine" role="group" aria-label="Fine positioning">
          {#each nudges as [label,x,y,Icon]}
            <button type="button" aria-label={'Move one pixel '+label} title={'Move one pixel '+label} onclick={()=>draft=translate(draft,x/bounds.width,y/bounds.height)}><Icon size={17}/></button>
          {/each}
          {#if aspect==='free'}{#each sizes as [label,x,y]}
            <button type="button" class="chip" onclick={()=>draft=resizeCorner(draft,'se',{x:x/bounds.width,y:y/bounds.height},null,bounds)}>{label}</button>
          {/each}{/if}
        </div>{/if}
        {#if canTilt}<div class="tilt"><label class="slider">Straighten <span class="value" aria-hidden="true">{framing.angle??0}°</span>
          <input type="range" min="-45" max="45" step="0.1" value={framing.angle??0} style={fill(framing.angle??0,-45,45,0)}
            aria-valuetext={(framing.angle??0)+' degrees'} oninput={(e)=>{sliding=true;framing={...framing,angle:e.currentTarget.valueAsNumber};}} onchange={()=>sliding=false}/>
        </label>
        <button type="button" class="reset" aria-label="Reset angle" title="Reset angle" disabled={!framing.angle} onclick={()=>framing={...framing,angle:0}}><Reset size={16}/></button></div>{/if}
      </div>
      <div class="crop-footer">
        <button type="button" class="quiet" onclick={()=>closeCrop(false)}><X size={18}/>Cancel</button>
        <button type="button" class="primary" bind:this={applyButton} onclick={()=>closeCrop(true)}><Check size={18}/>Apply crop</button>
      </div>
    {:else}
      {#if tool==='filters'}
        <section class="panel" aria-label="Filters">
          <div class="looks">
            {#each looks as name}<button type="button" class="look" aria-pressed={look.name===name} disabled={busy} onclick={()=>setLook(name)}><LookThumbnail {image} {recipe} {name}/><span>{name}</span></button>{/each}
          </div>
          <!-- The strength row keeps its space for Original, so choosing a look never moves the photo. -->
          <div class="strength">
            {#if look.name!=='Original'}<label class="slider">{look.name} strength <span class="value" aria-hidden="true">{look.amount}%</span>
              <input type="range" min="0" max="100" value={look.amount} disabled={busy} style={fill(look.amount,0,100)} oninput={(e)=>setAmount(e)} onchange={(e)=>setAmount(e,true)}/>
            </label>{:else}<p class="hint">Tap a look to try it on your photo.</p>{/if}
          </div>
        </section>
      {:else}
        {@const group=tool}
        <section class="panel adjust" aria-label={panels[group]}>
          <div class="adjust-top">
            {#if group==='light'}
              <button type="button" class="chip auto" aria-label="Auto correction" title="Auto correction" disabled={busy} onclick={enhance}><Wand size={16}/>Auto</button>
              <button type="button" class="chip auto" aria-label="Restore faded colour" title="Restore faded colour and remove a colour cast" aria-pressed={!!recipe.restore} disabled={busy} onclick={restore}><Palette size={16}/>Restore</button>
            {/if}
            {#if groups[group].length>2}
              <div class="chips controls" role="group" aria-label="Choose an adjustment">
                {#each groups[group] as c}{@const value=edited.adjust?.[c.key]??0}
                  <button type="button" class="chip" aria-pressed={chosen[group]===c.key} onclick={()=>choose(group,c.key)}>{c.label}{#if value}<span class="chip-value">{c.min?signed(value):value}</span>{/if}</button>
                {/each}
              </div>
            {/if}
            {#if group==='detail'}<p class="hint detail-hint">{zoomed?'Drag to look around.':fullSize<=1.01?'Shown at full size.':chosen.detail==='vignette'?'Vignette shows on the whole photo.':'Zoom in to judge fine detail.'}</p>{/if}
            <button type="button" class="reset" aria-label={'Reset '+panels[group].toLowerCase()} title={'Reset '+panels[group].toLowerCase()} disabled={busy||!uses(group,recipe)} onclick={()=>resetGroup(group)}><Reset size={17}/></button>
          </div>
          {#if group==='light'&&histogram}<svg class="histogram" viewBox="0 0 64 32" preserveAspectRatio="none" role="img" aria-label="Brightness histogram"><path d={histogram}/></svg>{/if}
          <div class="sliders" class:all={groups[group].length<=2}>
            {#each groups[group] as c}{@render slider(c,chosen[group]===c.key)}{/each}
          </div>
        </section>
      {/if}
      <div class="tabs" role="group" aria-label="Tools">
        <button type="button" bind:this={cropButton} disabled={busy} onclick={openCrop}><CropIcon size={21}/>Crop</button>
        <button type="button" aria-pressed={tool==='filters'} disabled={busy} onclick={()=>selectTool('filters')}><Aperture size={21}/>Filters</button>
        <button type="button" aria-pressed={tool==='light'} disabled={busy} onclick={()=>selectTool('light')}><Sun size={21}/>Light</button>
        <button type="button" aria-pressed={tool==='colour'} disabled={busy} onclick={()=>selectTool('colour')}><Droplet size={21}/>Colour</button>
        <button type="button" aria-pressed={tool==='detail'} disabled={busy} onclick={()=>selectTool('detail')}><Focus size={21}/>Detail</button>
      </div>
    {/if}
  </aside>
</div>

<style>
  /* Theme tokens with Harbour fallbacks; the standalone page loads none of the app's CSS. */
  .layout{--e-bg:var(--bg,#f2f6f5);--e-surface:var(--surface,#fff);--e-ink:var(--ink,#10272a);--e-muted:var(--muted,#4e6366);--e-accent:var(--accent,#0c6660);--e-on-accent:var(--on-accent,#fff);--e-tint:var(--tint,#dbefeb);--e-line:var(--line,#dce5e3);--e-shade:var(--shade,var(--ink,#10272a));--e-hit:var(--hit,44px);--e-wash:color-mix(in srgb,var(--e-ink) 7%,transparent);--e-rail:color-mix(in srgb,var(--e-ink) 16%,transparent);--e-lift:0 10px 28px color-mix(in srgb,var(--e-shade) 16%,transparent),0 0 0 1px var(--e-line);
    position:relative;display:grid;grid-template:auto minmax(0,1fr) auto/minmax(0,1fr);height:100%;min-height:0;background:var(--e-bg);color:var(--e-ink);font-family:var(--font-ui,inherit)}
  section,aside{min-width:0}
  button,input{font:inherit}
  button{display:inline-flex;align-items:center;justify-content:center;gap:6px;min-height:var(--e-hit);margin:0;padding:0 12px;border:1px solid transparent;border-radius:999px;background:none;color:inherit;font-weight:600;cursor:pointer;-webkit-tap-highlight-color:transparent}
  button:disabled{opacity:.42;cursor:default}
  button:focus-visible{outline:3px solid var(--e-accent);outline-offset:2px}
  .sr{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap}

  /* Top bar, as in the viewer: close, the file and its output size, then Save. */
  .topbar{display:flex;align-items:center;gap:10px;padding:calc(12px + var(--safe-top,0px)) max(12px,var(--safe-right,0px)) 8px max(12px,var(--safe-left,0px))}
  .round{flex:none;width:46px;height:46px;min-height:46px;padding:0;border-radius:16px;background:var(--e-surface);box-shadow:0 4px 14px color-mix(in srgb,var(--e-shade) 12%,transparent),0 0 0 1px var(--e-line);color:var(--e-ink)}
  .photo-heading{flex:1;min-width:0;line-height:1.3}
  .photo-heading h2{margin:0;overflow:hidden;color:var(--e-ink);font-size:1rem;font-weight:700;letter-spacing:-.01em;text-overflow:ellipsis;white-space:nowrap}
  .photo-heading small{display:block;color:var(--e-muted);font-size:.8125rem;font-variant-numeric:tabular-nums}
  .save{flex:none;padding:0 18px;background:var(--e-accent);color:var(--e-on-accent);white-space:nowrap}
  .primary{background:var(--e-accent);color:var(--e-on-accent)}

  /* The photo sits on the app background with no frame, like the viewer. */
  .editor-preview{position:relative;display:grid;grid-template:minmax(0,1fr)/minmax(0,1fr);min-height:0}
  .stage{container-type:size;display:grid;place-items:center;min-height:0;padding:6px max(16px,var(--safe-left,0px)) 4px max(16px,var(--safe-right,0px));overflow:hidden}
  .picture{position:relative;width:min(100cqw,calc(100cqh * var(--ratio)));aspect-ratio:var(--ratio)}
  /* With room to spare the photo sits clear above the floating tools, centred in the space left; when it
     needs the full height it reaches under them. --e-bar is the stage height the tools cover. */
  .layout:not(.cropping) .stage{--e-bar:52px;align-items:start}
  .layout:not(.cropping) .picture{margin-top:max(0px,calc((100cqh - var(--e-bar) - min(100cqw / var(--ratio),100cqh)) / 2))}.picture canvas{display:block;width:100%;height:100%}
  .photo-compare{position:absolute;inset:0;width:100%;height:100%;min-height:0;padding:0;border:0;border-radius:0;background:transparent;cursor:pointer;touch-action:none}
  .original-tag,.zoom-tag{position:absolute;top:10px;left:10px;padding:5px 11px;border-radius:999px;background:var(--e-surface);color:var(--e-ink);font-size:.8rem;font-weight:650;pointer-events:none;box-shadow:0 4px 14px color-mix(in srgb,var(--e-shade) 18%,transparent)}
  .zoom-tag{left:auto;right:10px;font-variant-numeric:tabular-nums}
  /* Zoomed: the fitted preview scales at once and the sharp view of the visible part replaces it when drawn. */
  .picture.zoomed{overflow:hidden}
  .picture canvas.fitted{transform-origin:center}.picture.zoomed canvas.fitted{will-change:transform}
  .picture .zoomed-view{position:absolute;inset:0;visibility:hidden}.picture .zoomed-view.shown{visibility:visible}
  .photo-compare.zoomed{cursor:grab}.photo-compare.zoomed:active{cursor:grabbing}
  /* The photo's tools float over its lower edge in slim translucent pills, so the photo keeps that room.
     Only the pills take touches: drags, pinches and taps between them reach the photo. */
  .stage-tools{position:absolute;left:0;right:0;bottom:8px;z-index:2;display:flex;justify-content:space-between;align-items:center;padding:0 max(12px,var(--safe-left,0px)) 0 max(12px,var(--safe-right,0px));pointer-events:none}
  .cluster{display:flex;gap:2px;padding:2px;border-radius:999px;background:color-mix(in srgb,var(--e-surface) 74%,transparent);-webkit-backdrop-filter:blur(14px) saturate(1.4);backdrop-filter:blur(14px) saturate(1.4);box-shadow:0 2px 10px color-mix(in srgb,var(--e-shade) 16%,transparent),0 0 0 1px color-mix(in srgb,var(--e-line) 70%,transparent);pointer-events:auto}
  /* Seven tools: each takes the touch size, narrowing to 40px (never shorter) when a phone is too narrow. */
  .cluster{min-width:0}
  .cluster button{position:relative;flex:0 1 var(--e-hit);width:var(--e-hit);min-width:40px;height:38px;min-height:38px;padding:0;color:var(--e-ink)}
  /* Each slim button keeps a full-height touch area. */
  .cluster button::after{content:'';position:absolute;left:0;right:0;top:50%;height:var(--e-hit);translate:0 -50%}
  .cluster button[aria-pressed=true]{background:var(--e-tint);color:var(--e-accent)}
  .cluster-divider{align-self:center;width:1px;height:22px;margin:0 3px;background:var(--e-line)}
  .note{position:absolute;top:8px;left:50%;z-index:3;max-width:calc(100% - 32px);padding:10px 16px;border-radius:22px;background:var(--e-ink);color:var(--e-bg);font-size:.875rem;font-weight:650;line-height:1.35;text-align:center;translate:-50% 0;pointer-events:none;box-shadow:0 8px 24px color-mix(in srgb,var(--e-shade) 22%,transparent)}
  .note:empty{padding:0;box-shadow:none;background:none}
  .note.problem{top:auto;bottom:calc(var(--e-hit) + 22px);background:var(--danger,#b4232c);color:var(--e-on-accent)}

  /* One floating panel: the tool's controls, then the tool tabs within thumb reach. */
  aside{display:flex;flex-direction:column;width:min(calc(100% - 24px),560px);max-height:min(56dvh,460px);margin:0 auto calc(12px + var(--safe-bottom,0px));border-radius:28px;background:var(--e-surface);box-shadow:var(--e-lift);overflow:hidden}
  .panel{flex:1 1 auto;min-height:0;padding:14px 14px 8px;overflow:auto;overscroll-behavior:contain;animation:panel-in .2s cubic-bezier(.2,.8,.2,1)}
  @keyframes panel-in{from{opacity:0;transform:translateY(6px)}}
  .tabs{display:flex;gap:4px;padding:6px;border-top:1px solid var(--e-line)}
  .tabs button{flex:1;flex-direction:column;gap:3px;min-height:54px;padding:6px 2px;border-radius:22px;color:var(--e-ink);font-size:.75rem;font-weight:650;line-height:1.2}
  .tabs button[aria-pressed=true]{background:var(--e-tint);color:var(--e-accent)}
  @media(hover:hover){.tabs button:hover:enabled:not([aria-pressed=true]),.cluster button:hover:enabled:not([aria-pressed=true]),.round:hover:enabled,.crop-tools button:hover,.fine button:hover,.reset:hover:enabled{background:var(--e-wash)}.chip:hover:enabled:not([aria-pressed=true]){background:color-mix(in srgb,var(--e-ink) 11%,transparent)}.look:hover:enabled:not([aria-pressed=true]) span{color:var(--e-ink)}}

  /* Filters: the photo in each look, with its strength below. */
  .looks{display:flex;gap:8px}
  .look{flex:1 1 0;flex-direction:column;gap:6px;min-width:0;max-width:84px;padding:0;border:0;border-radius:14px;color:var(--e-muted);font-size:.78rem;font-weight:600}
  .look :global(canvas){border-radius:12px;transition:box-shadow .16s ease-out}
  .look[aria-pressed=true] :global(canvas){box-shadow:0 0 0 2px var(--e-surface),0 0 0 4px var(--e-accent)}
  .look[aria-pressed=true] span{color:var(--e-accent);font-weight:700}
  .strength{display:grid;align-items:center;min-height:62px;margin-top:6px}.strength .hint{margin:0;text-align:center}

  /* Chips: aspect ratios and adjustments. Selected chips take the tint and accent. */
  .chips{display:flex;gap:6px;overflow-x:auto;scrollbar-width:none;padding:2px}
  .chips::-webkit-scrollbar{display:none}
  .chip{flex:none;gap:7px;min-height:40px;padding:0 14px;background:var(--e-wash);color:var(--e-ink);font-size:.8125rem;font-weight:650;white-space:nowrap}
  .chip[aria-pressed=true]{border-color:var(--e-accent);background:var(--e-tint);color:var(--e-accent)}
  .chip-value{color:var(--e-accent);font-variant-numeric:tabular-nums}
  .shape{display:inline-block;flex:none;border:1.5px solid currentColor;border-radius:2px;opacity:.85}.shape.free{border-style:dashed}
  fieldset{min-width:0;margin:0;padding:0;border:0}
  .hint{margin:0 0 10px;color:var(--e-muted);font-size:.8125rem;line-height:1.4}

  /* Sliders fill from neutral to the value in the accent, with a raised round thumb. */
  .slider{display:grid;grid-template-columns:minmax(0,1fr) auto;align-items:center;column-gap:8px;color:var(--e-ink);font-size:.875rem;font-weight:650}
  .slider .value{color:var(--e-muted);font-variant-numeric:tabular-nums}
  .slider input{--track:linear-gradient(90deg,var(--e-rail) var(--from,0%),var(--e-accent) var(--from,0%) var(--to,0%),var(--e-rail) var(--to,0%));grid-column:1/-1;width:100%;height:34px;min-height:0;margin:2px 0 0;padding:0;border:0!important;border-radius:999px;background:transparent!important;-webkit-appearance:none;appearance:none;cursor:pointer;touch-action:pan-y;accent-color:var(--e-accent)}
  .slider input:focus{outline:none}.slider input:focus-visible{outline:3px solid var(--e-accent);outline-offset:1px}
  .slider input::-webkit-slider-runnable-track{height:4px;border-radius:4px;background:var(--track)}
  .slider input::-moz-range-track{height:4px;border-radius:4px;background:var(--track)}
  .slider input::-webkit-slider-thumb{width:22px;height:22px;margin-top:-9px;border:2px solid var(--e-accent);border-radius:50%;background:var(--e-surface);box-shadow:0 2px 6px color-mix(in srgb,var(--e-shade) 28%,transparent);-webkit-appearance:none;appearance:none}
  .slider input::-moz-range-thumb{box-sizing:border-box;width:22px;height:22px;border:2px solid var(--e-accent);border-radius:50%;background:var(--e-surface);box-shadow:0 2px 6px color-mix(in srgb,var(--e-shade) 28%,transparent)}
  .slider input:active::-webkit-slider-thumb{transform:scale(1.12)}
  .slider input:disabled{cursor:default;opacity:.5}

  /* Adjust: Auto, one chip per control showing its value, and the chosen control's slider. */
  /* On phones Auto, the chips and Reset scroll as one row. */
  .adjust-top{display:flex;align-items:center;gap:6px;margin:-2px -14px 6px;padding:2px 14px;overflow-x:auto;scrollbar-width:none;overscroll-behavior-x:contain}
  .adjust-top::-webkit-scrollbar{display:none}
  .adjust-top .controls{flex:none;overflow:visible;padding:0}
  .auto{background:var(--e-tint);color:var(--e-accent)}
  .print-chip{justify-self:start}.hint.warning{color:var(--e-ink);font-weight:650}
  /* On phones the print button takes the place of the drag hint, so the photo keeps its room. */
  @media(max-width:899px){.crop-hint{display:none}.print-chip{order:-1}}
  .auto[aria-pressed=true]{border-color:var(--e-accent);background:var(--e-accent);color:var(--e-on-accent)}
  .reset{flex:none;width:var(--e-hit);padding:0;color:var(--e-muted)}
  .sliders .slider{display:none;padding:4px 2px 0}.sliders .slider.chosen,.sliders.all .slider{display:grid}
  .sliders.all{display:grid;gap:10px}
  /* Detail's hint shows beside the sliders from 900px; on phones its chips and the zoom tag say enough. */
  .detail-hint{display:none;flex:1 1 auto;min-width:0;margin:0}
  /* Light: how many pixels sit at each brightness, from black on the left to white on the right. */
  .histogram{display:block;width:100%;height:36px;margin:2px 0 8px;border-bottom:1px solid var(--e-line);fill:color-mix(in srgb,var(--e-ink) 26%,transparent)}

  /* Crop: ratios, orientation and size tools, straightening, then Cancel and Apply. */
  .crop-panel{display:grid;align-content:start;gap:8px}
  .crop-tools,.fine{display:flex;flex-wrap:wrap;align-items:center;gap:2px}
  .crop-tools button,.fine button:not(.chip){width:var(--e-hit);padding:0;color:var(--e-ink)}
  .crop-tools button[aria-expanded=true]{background:var(--e-tint);color:var(--e-accent)}
  .divider{width:1px;height:24px;margin:0 6px;background:var(--e-line)}
  .fine{gap:6px}
  .tilt{display:flex;align-items:flex-end;gap:4px}.tilt .slider{flex:1}
  .crop-footer{display:flex;gap:8px;padding:8px 10px 10px;border-top:1px solid var(--e-line)}
  .crop-footer button{flex:1;min-height:48px}
  .crop-footer .quiet{background:var(--e-wash);color:var(--e-ink)}

  /* Beside the photo from 900px: tabs on top, every adjustment slider shown at once. */
  @media(min-width:900px){
    .layout{grid-template:auto minmax(0,1fr)/minmax(0,1fr) 352px}
    .topbar{grid-column:1/-1;padding-inline:max(20px,var(--safe-left,0px)) max(20px,var(--safe-right,0px))}
    .editor-preview{grid-column:1}
    .stage{padding:8px 32px 4px}.layout:not(.cropping) .stage{--e-bar:58px}
    aside{grid-column:2;grid-row:2;width:auto;max-height:none;margin:0 20px 20px 0;border-radius:var(--radius-card,24px)}
    .tabs{order:-1;border-top:0;border-bottom:1px solid var(--e-line)}
    .panel{padding:18px}
    .looks{flex-wrap:wrap}
    .look{flex:0 0 calc((100% - 16px) / 3);max-width:none}
    .chips.ratios{flex-wrap:wrap;overflow:visible}
    .adjust-top .controls{display:none}
    .adjust-top{margin:0 0 10px;padding:0;overflow:visible}.adjust-top .reset{margin-left:auto}
    .stage-tools{bottom:14px;justify-content:center;gap:12px}
    .crop-panel{gap:12px}
    .crop-tools{display:grid;grid-template-columns:repeat(7,minmax(0,1fr));gap:2px}.crop-tools button{width:auto}.divider{display:none}
    .sliders{display:grid;gap:10px}.sliders .slider{display:grid}
    .histogram{height:52px}
    .detail-hint{display:block}
  }
  @media(max-width:360px){.save{padding:0 14px}.save :global(svg){display:none}.topbar{gap:8px}
    /* Seven tools fit a 320px phone: 40px wide, still full height for touch. */
    .stage-tools{padding-inline:max(6px,var(--safe-left,0px)) max(6px,var(--safe-right,0px))}.cluster button{width:40px}.cluster-divider{margin:0 1px}}
  @media(max-height:560px) and (max-width:899px){aside{max-height:60dvh}.tabs button{min-height:46px;flex-direction:row;gap:6px}}
  @media(prefers-reduced-transparency:reduce){.cluster{background:var(--e-surface);-webkit-backdrop-filter:none;backdrop-filter:none}}
  @media(prefers-reduced-motion:reduce){.panel{animation:none}.look :global(canvas){transition:none}.slider input:active::-webkit-slider-thumb{transform:none}}
  @media(forced-colors:active){
    button{border-color:ButtonText}
    :is(.chip,.tabs button,.cluster button,.look)[aria-pressed=true]{outline:3px solid Highlight;outline-offset:1px}
    .slider input{-webkit-appearance:auto;appearance:auto}
    .note:not(:empty),aside,.cluster,.round{border:1px solid CanvasText}
    .cluster{background:Canvas;-webkit-backdrop-filter:none;backdrop-filter:none}
  }
</style>
