<script lang="ts">
  import {onDestroy} from 'svelte';
  import {ImagePlus,Trash2,X} from '@lucide/svelte';
  import AppDialog from './AppDialog.svelte';
  import {api,hasAvatar,type User} from './api';
  import WhaleLoader from './WhaleLoader.svelte';

  export let user:User;
  export let onChanged:(user:User)=>void;
  export let onClose:()=>void;

  const cropSize=240,outputSize=512;
  let fileInput:HTMLInputElement,source:HTMLImageElement|null=null,objectUrl:string|null=null;
  let zoom=1,offsetX=0,offsetY=0,busy=false,error='',generation=0;
  let drag:{id:number;x:number;y:number;offsetX:number;offsetY:number}|null=null;
  $: scale=source?Math.max(cropSize/source.naturalWidth,cropSize/source.naturalHeight)*zoom:1;
  $: imageWidth=source?source.naturalWidth*scale:0;
  $: imageHeight=source?source.naturalHeight*scale:0;

  onDestroy(()=>{generation++;if(objectUrl)URL.revokeObjectURL(objectUrl);});
  function clampPosition(x:number,y:number){if(!source)return;const width=source.naturalWidth*Math.max(cropSize/source.naturalWidth,cropSize/source.naturalHeight)*zoom,height=source.naturalHeight*Math.max(cropSize/source.naturalWidth,cropSize/source.naturalHeight)*zoom;offsetX=Math.max((cropSize-width)/2,Math.min((width-cropSize)/2,x));offsetY=Math.max((cropSize-height)/2,Math.min((height-cropSize)/2,y));}
  async function chooseFile(event:Event){const input=event.currentTarget as HTMLInputElement,file=input.files?.[0];input.value='';if(!file)return;error='';const token=++generation;if(objectUrl)URL.revokeObjectURL(objectUrl);objectUrl=URL.createObjectURL(file);source=null;const next=new Image();next.src=objectUrl;try{await next.decode();if(token!==generation)return;source=next;zoom=1;offsetX=0;offsetY=0;}catch{if(token===generation)error='This photo could not be opened. Choose another image.';}}
  function startDrag(event:PointerEvent){if(!source||busy||event.pointerType==='mouse'&&event.button!==0)return;drag={id:event.pointerId,x:event.clientX,y:event.clientY,offsetX,offsetY};event.currentTarget instanceof HTMLElement&&event.currentTarget.setPointerCapture(event.pointerId);}
  function moveDrag(event:PointerEvent){if(!drag||drag.id!==event.pointerId)return;clampPosition(drag.offsetX+event.clientX-drag.x,drag.offsetY+event.clientY-drag.y);}
  function stopDrag(event:PointerEvent){if(drag?.id===event.pointerId)drag=null;}
  function moveWithKeys(event:KeyboardEvent){if(!source||busy)return;const steps:Record<string,[number,number]>={ArrowLeft:[-8,0],ArrowRight:[8,0],ArrowUp:[0,-8],ArrowDown:[0,8]};const step=steps[event.key];if(!step)return;event.preventDefault();clampPosition(offsetX+step[0],offsetY+step[1]);}
  function changeZoom(event:Event){zoom=Number((event.currentTarget as HTMLInputElement).value);clampPosition(offsetX,offsetY);}
  function hideBrokenAvatar(event:Event){(event.currentTarget as HTMLImageElement).style.display='none';}
  async function save(){if(!source||busy)return;busy=true;error='';try{const canvas=document.createElement('canvas');canvas.width=canvas.height=outputSize;const context=canvas.getContext('2d');if(!context)throw new Error('Photo editing is unavailable on this device.');context.fillStyle=getComputedStyle(document.documentElement).getPropertyValue('--surface-sunken').trim();context.fillRect(0,0,outputSize,outputSize);const factor=outputSize/cropSize;context.drawImage(source,((cropSize-imageWidth)/2+offsetX)*factor,((cropSize-imageHeight)/2+offsetY)*factor,imageWidth*factor,imageHeight*factor);const blob=await new Promise<Blob>((resolve,reject)=>canvas.toBlob(value=>value?resolve(value):reject(new Error('Could not prepare this photo.')),'image/jpeg',.88));const response=await fetch('/api/profile/avatar',{method:'PUT',headers:{'X-Openbacky':'1','Content-Type':'image/jpeg'},body:blob}),result=await response.json();if(!response.ok)throw new Error(result.error||'Avatar upload failed.');onChanged(result.user);onClose();}catch(reason){error=(reason as Error).message;}finally{busy=false;}}
  async function remove(){if(busy)return;busy=true;error='';try{const result=await api('/profile/avatar','DELETE');onChanged(result.user);onClose();}catch(reason){error=(reason as Error).message;}finally{busy=false;}}
</script>

<AppDialog open label="Edit profile photo" className="avatar-editor" dismissable={!busy} onOpenChange={open=>{if(!open&&!busy)onClose();}}>
  <div class="editor-heading"><div><h2>Profile photo</h2><p>Choose a photo, then position it inside the circle.</p></div><button type="button" class="icon-button" aria-label="Close photo editor" disabled={busy} onclick={onClose}><X size={20}/></button></div>
  <div class="crop-stage"><button type="button" class="crop-viewport" disabled={!source||busy} aria-label="Drag photo to position it. Use arrow keys for fine adjustment." onpointerdown={startDrag} onpointermove={moveDrag} onpointerup={stopDrag} onpointercancel={stopDrag} onkeydown={moveWithKeys}>
    {#if source}<img src={objectUrl||''} alt="" draggable="false" style:width={imageWidth+'px'} style:height={imageHeight+'px'} style:left={'calc(50% + '+offsetX+'px)'} style:top={'calc(50% + '+offsetY+'px)'}/>
    {:else}<span class="current-photo">{(user.displayName||user.email).slice(0,1).toUpperCase()}{#if hasAvatar(user)}<img src={'/api/avatars/'+user.id+'?v='+user.avatarVersion} alt="" onerror={hideBrokenAvatar}/>{/if}</span>{/if}
  </button></div>
  {#if source}<label class="zoom-control">Zoom<input type="range" min="1" max="3" step="0.01" value={zoom} oninput={changeZoom} aria-label="Photo zoom"/></label><p class="crop-help">Drag the photo to adjust its position.</p>{:else}<p class="crop-help">Your current photo stays in place until you save a new one.</p>{/if}
  <input bind:this={fileInput} type="file" accept="image/*" hidden onchange={chooseFile}/>
  <div class="photo-options"><button type="button" class="secondary" disabled={busy} onclick={()=>fileInput?.click()}><ImagePlus size={17}/>Choose photo</button>{#if hasAvatar(user)}<button type="button" class="remove-photo" disabled={busy} onclick={remove}><Trash2 size={16}/>Remove photo</button>{/if}</div>
  {#if error}<p class="editor-error" role="alert">{error}</p>{/if}
  <div class="editor-footer"><button type="button" class="secondary" disabled={busy} onclick={onClose}>Cancel</button><button type="button" class="primary" disabled={!source||busy} onclick={save}>{#if busy}<WhaleLoader fullscreen={false} size={17}/>{/if}Save photo</button></div>
</AppDialog>

<style>
  :global(.modal.avatar-editor){position:fixed;z-index:var(--layer-dialog);top:50%;left:50%;width:min(440px,calc(100vw - 32px));max-height:calc(100dvh - 40px);overflow-y:auto;translate:-50% -50%;border-radius:var(--radius-dialog)}
  .editor-heading{display:flex;align-items:flex-start;justify-content:space-between;gap:12px}.editor-heading h2{margin:0;font-size:1.375rem;font-weight:650;letter-spacing:-.015em}.editor-heading p{margin:6px 0 0;color:var(--muted);font-size:.875rem;line-height:1.45}.editor-heading .icon-button{display:grid;place-items:center;width:44px;height:44px;min-height:44px;padding:0;flex:0 0 auto;border-radius:50%;background:var(--tint);color:var(--accent)}
  .crop-stage{display:grid;place-items:center;margin:22px 0 12px}.crop-viewport{position:relative;display:block;width:240px;height:240px;min-height:240px;padding:0;overflow:hidden;border:0;border-radius:50%;background:var(--tint);box-shadow:0 0 0 4px var(--surface),0 0 0 6px var(--line);touch-action:none;cursor:grab}.crop-viewport:focus-visible{outline:3px solid var(--accent);outline-offset:8px}.crop-viewport:active{cursor:grabbing}.crop-viewport:disabled{opacity:1;cursor:default}.crop-viewport>img{position:absolute;max-width:none;object-fit:fill;transform:translate(-50%,-50%);pointer-events:none;user-select:none}.current-photo{display:grid;place-items:center;width:100%;height:100%;font-size:4rem;color:var(--accent);font-weight:650}.current-photo img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover}
  .zoom-control{display:flex;align-items:center;gap:14px;min-height:44px;font-size:.875rem;font-weight:600}.zoom-control input{flex:1;min-height:0;margin:0;padding:0;border:0;accent-color:var(--accent)}.crop-help{margin:8px 0 0;text-align:center;color:var(--muted);font-size:.8125rem}
  .photo-options{display:flex;align-items:center;gap:10px;margin-top:22px;flex-wrap:wrap}.remove-photo{min-height:44px;padding:8px 14px;border-radius:var(--radius-pill);color:var(--danger);font-size:.875rem;font-weight:600}.remove-photo:hover:not(:disabled){background:var(--coral-wash)}.editor-error{margin:12px 0 0;padding:12px 14px;border-radius:var(--radius-field);background:var(--coral-wash);color:var(--danger);font-size:.875rem}.editor-footer{display:flex;justify-content:flex-end;gap:10px;margin-top:22px;padding-top:18px;border-top:1px solid var(--line)}
  @media(max-width:720px){:global(.modal.avatar-editor){top:auto;right:0;bottom:0;left:0;width:auto;translate:none;border-radius:var(--radius-sheet) var(--radius-sheet) 0 0}.editor-footer button{flex:1}.crop-stage{margin:14px 0 10px}}
</style>
