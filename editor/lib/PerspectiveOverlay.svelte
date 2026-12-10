<script lang="ts">
  // Straighten a print: four handles the person drags onto the corners of a photographed print. The
  // outline is in fractions of the upright photo. A move that would fold the outline is not taken.
  import {validQuad,type Point,type Quad} from '../../media-container/photo-edit/perspective';
  import type {Size} from './crop';
  export let quad:Quad, image:Size;
  let surface:HTMLDivElement,drag:{id:number;corner:keyof Quad}|null=null,active:keyof Quad|null=null;
  const corners:{key:keyof Quad;label:string}[]=[{key:'tl',label:'top left'},{key:'tr',label:'top right'},{key:'br',label:'bottom right'},{key:'bl',label:'bottom left'}];
  const clamp=(v:number)=>Math.max(0,Math.min(1,v));
  // Folding the outline is refused; a small outline is allowed while dragging and checked on Apply.
  function folds(next:Quad){
    const p=corners.map(c=>next[c.key]);
    return !p.every((_,i)=>{const [o,a,b]=[p[i],p[(i+1)%4],p[(i+2)%4]];return (a[0]-o[0])*(b[1]-o[1])-(a[1]-o[1])*(b[0]-o[0])>1e-6;});
  }
  function place(corner:keyof Quad,point:Point){
    const next={...quad,[corner]:[clamp(point[0]),clamp(point[1])] as Point};
    if(!folds(next))quad=next;
  }
  function at(e:PointerEvent):Point{const b=surface.getBoundingClientRect();return [(e.clientX-b.left)/b.width,(e.clientY-b.top)/b.height];}
  function start(e:PointerEvent){
    if(!e.isPrimary||e.button!==0||drag)return;
    let corner=(e.target as HTMLElement).closest<HTMLElement>('[data-corner]')?.dataset.corner as keyof Quad|undefined;
    // A press away from the handles picks up the nearest corner, which is easier on a small screen.
    if(!corner){const p=at(e),b=surface.getBoundingClientRect();corner=corners.map(c=>c.key).sort((x,y)=>Math.hypot((quad[x][0]-p[0])*b.width,(quad[x][1]-p[1])*b.height)-Math.hypot((quad[y][0]-p[0])*b.width,(quad[y][1]-p[1])*b.height))[0];}
    drag={id:e.pointerId,corner};active=corner;surface.setPointerCapture(e.pointerId);place(corner,at(e));e.preventDefault();
  }
  function move(e:PointerEvent){if(drag?.id===e.pointerId)place(drag.corner,at(e));}
  function end(e:PointerEvent){if(drag?.id!==e.pointerId)return;drag=null;active=null;if(surface.hasPointerCapture(e.pointerId))surface.releasePointerCapture(e.pointerId);}
  function key(e:KeyboardEvent,corner:keyof Quad){
    if(!['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(e.key))return;
    e.preventDefault();const step=e.shiftKey?10:1;
    place(corner,[quad[corner][0]+(Number(e.key==='ArrowRight')-Number(e.key==='ArrowLeft'))*step/image.width,quad[corner][1]+(Number(e.key==='ArrowDown')-Number(e.key==='ArrowUp'))*step/image.height]);
  }
  $: points=corners.map(c=>`${quad[c.key][0]*100},${quad[c.key][1]*100}`).join(' ');
  $: usable=validQuad(quad);
</script>
<div class="surface" class:dragging={!!drag} bind:this={surface} role="group" aria-label="Print outline"
  onpointerdown={start} onpointermove={move} onpointerup={end} onpointercancel={end} onlostpointercapture={end}>
  <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
    <defs><mask id="print-outline"><rect width="100" height="100" fill="#fff"/><polygon {points} fill="#000"/></mask></defs>
    <rect width="100" height="100" fill="rgb(6 12 16 / .55)" mask="url(#print-outline)"/>
    <polygon {points} class:warning={!usable} vector-effect="non-scaling-stroke"/>
  </svg>
  {#each corners as corner (corner.key)}
    <button type="button" class="handle" class:active={active===corner.key} data-corner={corner.key} style:left={quad[corner.key][0]*100+'%'} style:top={quad[corner.key][1]*100+'%'}
      aria-label={'Move the '+corner.label+' corner'} aria-describedby="print-keys" onkeydown={(e)=>key(e,corner.key)}></button>
  {/each}
  <span class="sr" id="print-keys">Place each handle on a corner of the print. Arrow keys move a handle one pixel; hold Shift for ten.</span>
</div>
<style>
  .surface{position:absolute;inset:0;touch-action:none;user-select:none;-webkit-user-select:none;cursor:crosshair}
  svg{position:absolute;inset:0;width:100%;height:100%;overflow:visible;pointer-events:none}
  polygon{fill:none;stroke:#fff;stroke-width:2;filter:drop-shadow(0 0 1.5px rgb(6 12 16 / .6))}
  polygon.warning{stroke:var(--signal,#ffb164);stroke-dasharray:6 4}
  .handle{position:absolute;width:44px;height:44px;min-height:0;margin:-22px 0 0 -22px;padding:0;border:0;border-radius:50%;background:none;cursor:grab;touch-action:none}
  .handle:after{content:'';position:absolute;inset:13px;border:3px solid #fff;border-radius:50%;background:rgb(6 12 16 / .35);box-shadow:0 0 0 1px rgb(6 12 16 / .45);transition:transform .12s ease-out}
  .handle.active:after,.handle:focus-visible:after{transform:scale(1.3);background:rgb(255 255 255 / .3)}
  .handle:focus-visible{outline:3px solid var(--signal,#ffb164);outline-offset:-6px}
  .dragging,.dragging .handle{cursor:grabbing}
  .sr{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)}
  @media(prefers-reduced-motion:reduce){.handle:after{transition:none}}
  @media(forced-colors:active){polygon{stroke:Highlight}.handle:after{border-color:Highlight}}
</style>
