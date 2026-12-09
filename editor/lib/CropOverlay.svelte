<script lang="ts">
  import {translate,resizeCorner,type Corner,type Point,type Size} from './crop';
  import type {Crop} from './recipe';
  export let crop:Crop, image:Size, ratio:number|null;
  let surface:HTMLDivElement, moving=false;
  const corners:{key:Corner;label:string}[]=[{key:'nw',label:'top left'},{key:'ne',label:'top right'},{key:'sw',label:'bottom left'},{key:'se',label:'bottom right'}];
  type Drag={id:number;start:Point;initial:Crop;corner:Corner|null};
  let drag:Drag|null=null;

  function point(e:PointerEvent):Point{
    const b=surface.getBoundingClientRect();
    return {x:(e.clientX-b.left)/b.width,y:(e.clientY-b.top)/b.height};
  }
  function start(e:PointerEvent){
    if(!e.isPrimary||e.button!==0||drag)return;
    const target=e.target as HTMLElement,p=point(e);
    const corner=target.closest<HTMLElement>('[data-corner]')?.dataset.corner as Corner|undefined;
    const hitFrame=target.closest('[data-frame]');
    const previous=crop;
    if(!corner&&!hitFrame)crop=translate(crop,p.x-crop.x-crop.width/2,p.y-crop.y-crop.height/2);
    drag={id:e.pointerId,start:p,initial:crop,corner:corner??null};
    restore=previous;
    surface.setPointerCapture(e.pointerId); moving=true;
  }
  let restore:Crop;
  function move(e:PointerEvent){
    if(drag?.id!==e.pointerId)return;
    const p=point(e),dx=p.x-drag.start.x,dy=p.y-drag.start.y;
    crop=drag.corner?resizeCorner(drag.initial,drag.corner,{x:dx,y:dy},ratio,image):translate(drag.initial,dx,dy);
  }
  function end(e:PointerEvent,cancelled=false){
    if(drag?.id!==e.pointerId)return;
    if(cancelled)crop=restore;else move(e);
    drag=null;moving=false;
    if(surface.hasPointerCapture(e.pointerId))surface.releasePointerCapture(e.pointerId);
  }
  function key(e:KeyboardEvent,corner?:Corner){
    if(!['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(e.key))return;
    e.preventDefault();
    const step=e.shiftKey?10:1;
    const x=(Number(e.key==='ArrowRight')-Number(e.key==='ArrowLeft'))*step/image.width;
    const y=(Number(e.key==='ArrowDown')-Number(e.key==='ArrowUp'))*step/image.height;
    crop=corner?resizeCorner(crop,corner,{x,y},ratio,image):translate(crop,x,y);
  }
</script>
<div class="surface" class:moving bind:this={surface} role="group" aria-label="Crop canvas"
  onpointerdown={start} onpointermove={move} onpointerup={(e)=>end(e)} onpointercancel={(e)=>end(e,true)} onlostpointercapture={(e)=>end(e,true)}>
  <div class="bounds" style:left={crop.x*100+'%'} style:top={crop.y*100+'%'} style:width={crop.width*100+'%'} style:height={crop.height*100+'%'}>
    <button class="frame" data-frame aria-label="Move crop frame" aria-describedby="crop-keys" onkeydown={(e)=>key(e)}>
      <span class="grid"></span>
    </button>
    {#each corners as corner}
      <button class={'corner '+corner.key} data-corner={corner.key} aria-label={'Resize '+corner.label+' corner'} aria-describedby="crop-keys" onkeydown={(e)=>key(e,corner.key)}></button>
    {/each}
  </div>
  <span class="sr" id="crop-keys">Use the arrow keys to move. Hold Shift for ten pixels.</span>
</div>
<style>
  .surface{position:absolute;inset:0;overflow:hidden;touch-action:none;user-select:none;-webkit-user-select:none;cursor:crosshair}
  .bounds{position:absolute;box-shadow:0 0 0 200vmax rgb(6 12 16 / .62);pointer-events:none}
  button{appearance:none;padding:0;margin:0;min-height:0;background:none;border:0;border-radius:0;pointer-events:auto;touch-action:none}
  .frame{position:absolute;inset:0;width:100%;height:100%;border:1.5px solid rgb(255 255 255 / .92);box-shadow:0 0 0 1px rgb(6 12 16 / .25),inset 0 0 0 1px rgb(6 12 16 / .18);cursor:grab}
  .moving .frame{cursor:grabbing}.frame:focus-visible,.corner:focus-visible{outline:3px solid var(--signal,#ffb164);outline-offset:-4px}
  /* Thirds stay faint until the frame moves, then strengthen to help line things up. */
  .grid,.grid:before{position:absolute;pointer-events:none;inset:0 33.333%;border-inline:1px solid rgb(255 255 255 / .38);transition:border-color .16s ease-out}
  .grid:before{content:'';inset:33.333% -100%;border-inline:0;border-block:1px solid rgb(255 255 255 / .38)}
  .moving .grid,.moving .grid:before{border-color:rgb(255 255 255 / .8)}
  .corner{position:absolute;width:36px;height:36px;max-width:40%;max-height:40%}
  .corner:after{content:'';position:absolute;width:18px;height:18px;border:solid #fff;filter:drop-shadow(0 0 1.5px rgb(6 12 16 / .55))}
  .nw,.nw:after{top:0;left:0}.se,.se:after{bottom:0;right:0}.ne,.ne:after{top:0;right:0}.sw,.sw:after{bottom:0;left:0}
  .nw,.se{cursor:nwse-resize}.ne,.sw{cursor:nesw-resize}
  .nw:after{border-width:4px 0 0 4px;border-top-left-radius:3px}.ne:after{border-width:4px 4px 0 0;border-top-right-radius:3px}.sw:after{border-width:0 0 4px 4px;border-bottom-left-radius:3px}.se:after{border-width:0 4px 4px 0;border-bottom-right-radius:3px}
  .sr{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)}
  @media(prefers-reduced-motion:reduce){.grid,.grid:before{transition:none}}
  @media(forced-colors:active){.frame{border-color:Highlight}.corner:after{border-color:Highlight}}
</style>
