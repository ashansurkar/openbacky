<script lang="ts">
  import {onMount} from 'svelte';
  import {resource,type Entry} from './api';
  export let entry:Entry;
  export let spaceId='';
  export let onClose:()=>void;
  export let onSaved:(entry:Entry)=>void;
  let source='',loading=true,error='',saving=false,frame:HTMLDivElement,image:HTMLImageElement;
  let x=entry.focal_x??.5,y=entry.focal_y??.5;
  let drag:{id:number;x:number;y:number;focusX:number;focusY:number}|null=null;
  const clamp=(value:number)=>Math.max(0,Math.min(1,value));
  onMount(()=>{let disposed=false;const controller=new AbortController();(async()=>{try{
    const response=await fetch(resource('/entries/'+entry.id+'/thumbnail?variant=viewer',spaceId),{cache:'no-store',signal:controller.signal});
    if(!response.ok||response.headers.get('x-preview-fallback'))throw Error('The full photo preview is still preparing. Try again shortly.');
    const blob=await response.blob();if(disposed)return;source=URL.createObjectURL(blob);
  }catch(reason){if(!disposed)error=(reason as Error).message;}finally{if(!disposed)loading=false;}})();return()=>{disposed=true;controller.abort();if(source)URL.revokeObjectURL(source);};});
  function overflow(){const width=image?.naturalWidth||entry.media_width||1,height=image?.naturalHeight||entry.media_height||1,scale=Math.max(frame.clientWidth/width,frame.clientHeight/height);return{x:Math.max(0,width*scale-frame.clientWidth),y:Math.max(0,height*scale-frame.clientHeight)};}
  function pointerDown(event:PointerEvent){if(event.button!==0||!source)return;drag={id:event.pointerId,x:event.clientX,y:event.clientY,focusX:x,focusY:y};frame.setPointerCapture(event.pointerId);}
  function pointerMove(event:PointerEvent){if(!drag||drag.id!==event.pointerId)return;const bounds=overflow();x=bounds.x?clamp(drag.focusX-(event.clientX-drag.x)/bounds.x):.5;y=bounds.y?clamp(drag.focusY-(event.clientY-drag.y)/bounds.y):.5;}
  function pointerUp(event:PointerEvent){if(drag?.id===event.pointerId)drag=null;}
  function keydown(event:KeyboardEvent){const step=event.shiftKey?.05:.015;if(event.key==='ArrowLeft')x=clamp(x-step);else if(event.key==='ArrowRight')x=clamp(x+step);else if(event.key==='ArrowUp')y=clamp(y-step);else if(event.key==='ArrowDown')y=clamp(y+step);else return;event.preventDefault();}
  async function submit(method:'PUT'|'DELETE'){if(saving)return;saving=true;error='';try{
    const response=await fetch(resource('/entries/'+entry.id+'/focal-point',spaceId),{method,headers:{'X-Openbacky':'1',...(method==='PUT'?{'Content-Type':'application/json'}:{})},body:method==='PUT'?JSON.stringify({x,y}):undefined});
    const result=await response.json();if(!response.ok)throw Error(result.error||'The thumbnail could not be saved.');onSaved(result.entry);onClose();
  }catch(reason){error=(reason as Error).message;}finally{saving=false;}}
</script>

<section class="focus-editor" aria-label="Adjust thumbnail">
  <header><div><h2>Adjust thumbnail</h2><p>Drag the photo to choose what stays visible in the grid.</p></div><button class="focus-close" onclick={onClose} aria-label="Close thumbnail editor">✕</button></header>
  {#if loading}<p class="focus-status" role="status">Loading photo preview…</p>{:else if source}
    <div class="focus-layout">
      <div class="focus-main"><div class="focus-frame" bind:this={frame} role="button" aria-label="Drag photo to adjust its thumbnail; use arrow keys for fine adjustments" tabindex="0" onpointerdown={pointerDown} onpointermove={pointerMove} onpointerup={pointerUp} onpointercancel={pointerUp} onkeydown={keydown}><img bind:this={image} src={source} alt={entry.name} draggable="false" style:object-position={`${x*100}% ${y*100}%`}/><span class="focus-crosshair" aria-hidden="true"></span></div><span>Grid preview</span></div>
      <div class="focus-square"><div><img src={source} alt="" draggable="false" style:object-position={`${x*100}% ${y*100}%`}/></div><span>Square preview</span></div>
    </div>
    <p class="focus-hint">Drag in the large preview. Use arrow keys for precise movement.</p>
  {/if}
  {#if error}<p class="focus-error" role="alert">{error}</p>{/if}
  <footer><button class="focus-reset" disabled={saving||loading} onclick={()=>submit('DELETE')}>Use automatic focus</button><div><button class="focus-cancel" onclick={onClose}>Cancel</button><button class="focus-save" disabled={saving||!source} onclick={()=>submit('PUT')}>{saving?'Saving…':'Save thumbnail'}</button></div></footer>
</section>
<style>
  /* Harbour theme: the editor covers the viewer on the light background with pill buttons. */
  .focus-editor{position:absolute;inset:0;z-index:30;display:flex;flex-direction:column;gap:20px;overflow:auto;padding:calc(18px + var(--safe-top,0px)) max(18px,calc((100vw - 900px)/2)) calc(18px + var(--safe-bottom,0px));background:var(--bg);color:var(--ink)}
  header,footer,footer>div{display:flex;align-items:center;justify-content:space-between;gap:14px}header h2{font-size:1.3rem;font-weight:700}header p,.focus-hint,.focus-main>span,.focus-square>span{color:var(--muted);font-size:.84rem}header p{margin-top:4px}
  .focus-close{display:grid;place-items:center;width:46px;height:46px;flex:none;border-radius:16px;background:var(--surface);box-shadow:0 0 0 1px var(--line);color:var(--ink)}
  .focus-layout{display:grid;grid-template-columns:minmax(0,1fr) minmax(160px,210px);align-items:end;gap:20px;margin:auto 0}.focus-main,.focus-square{display:grid;gap:10px}
  .focus-frame{position:relative;width:100%;aspect-ratio:8/5;max-height:55dvh;overflow:hidden;border-radius:var(--radius-card,24px);background:var(--surface);box-shadow:0 0 0 1px var(--line);cursor:grab;touch-action:none;outline-offset:4px}.focus-frame:active{cursor:grabbing}.focus-frame:focus-visible{outline:3px solid var(--accent)}
  .focus-frame img,.focus-square img{display:block;width:100%;height:100%;object-fit:cover;user-select:none;-webkit-user-drag:none}
  .focus-crosshair{position:absolute;left:50%;top:50%;width:22px;height:22px;border:2px solid var(--signal);border-radius:50%;transform:translate(-50%,-50%);pointer-events:none;box-shadow:0 0 0 1.5px var(--on-signal)}
  .focus-square>div{aspect-ratio:1;overflow:hidden;border-radius:var(--radius-tile,6px);box-shadow:0 0 0 1px var(--line)}
  .focus-hint{margin:0}.focus-error{padding:10px 12px;border-radius:14px;background:var(--coral-wash);color:var(--ink)}.focus-status{margin:auto;text-align:center;color:var(--muted)}
  footer{margin-top:auto;flex-wrap:wrap}footer>div{margin-left:auto}footer button{min-height:46px;padding:11px 18px;border-radius:999px;color:var(--ink);font-weight:650}
  .focus-reset,.focus-cancel{background:var(--surface);box-shadow:0 0 0 1px var(--line)}.focus-save{background:var(--accent);color:var(--on-accent)}footer button:disabled{opacity:.5}
  @media(max-width:680px){.focus-editor{gap:15px}.focus-layout{grid-template-columns:minmax(0,1fr) 92px;gap:12px}.focus-frame{aspect-ratio:4/3;max-height:50dvh}.focus-main>span,.focus-square>span{font-size:.75rem}footer{gap:10px}footer>div{width:100%}footer>div button{flex:1}.focus-reset{width:100%}}
</style>
