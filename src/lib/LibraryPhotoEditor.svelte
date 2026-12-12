<script lang="ts">
  // Edit photo opens over the viewer at full size, on the same background and chrome as the viewer.
  import {onMount,tick} from 'svelte';
  import X from '@lucide/svelte/icons/x';
  import PhotoEditor from '../../editor/lib/PhotoEditor.svelte';
  import {photoType} from '../../editor/lib/photo-header';
  import type {PhotoRecipe} from '../../media-container/photo-edit/recipe';
  import {maxEditorBytes} from '../../media-container/photo-edit/library-copy';
  import {resource,type Entry} from './api';
  import {randomUuid} from './diagnostic-id';
  import {dialogBackLayer} from './dialog';

  export let id:string, filename:string, modified:number, owner:string;
  export let onClose:()=>void, onSaved:(entry:Entry)=>void;
  // Saving in place changes the photo everyone sees; the original file is kept and can be restored.
  export let onEdited:(entry:Entry)=>void=()=>{};
  export let edited=false;
  // A camera RAW is edited from a picture the server makes from it, and saved only as an edited JPEG copy.
  export let raw=false;
  export let subject:{x:number;y:number}|'estimate'='estimate';
  let dialog:HTMLDialogElement,keep:HTMLButtonElement,image:HTMLImageElement|null=null,url='',error='',saving=false,loading=false;
  let initial:PhotoRecipe|null=null;
  let dirty=false,discarding=false;
  const controller=new AbortController(),requestId=randomUuid();
  async function close(){
    if(saving||discarding)return;
    if(dirty){discarding=true;await tick();keep?.focus();return;}
    onClose();
  }
  async function load(){
    if(loading)return;
    loading=true;error='';
    try{
      // The editor always works from the untouched original, reopening any saved edit on top of it.
      if(edited){
        const saved=await fetch(resource('/entries/'+id+'/edit',owner),{cache:'no-store',headers:{'X-Openbacky':'1'},signal:controller.signal});
        const value=await saved.json().catch(()=>null);
        if(!saved.ok)throw Error(value?.error||'Could not open your saved edits.');
        initial=value?.recipe??null;
      }
      const res=raw?await fetch(resource('/entries/'+id+'/edit-source',owner),{cache:'no-store',headers:{'X-Openbacky':'1'},signal:controller.signal}):
        await fetch(resource('/entries/'+id+'/download?original=1',owner),{cache:'no-store',signal:controller.signal});
      if(!res.ok)throw Error(raw?(await res.json().catch(()=>null))?.error||'Could not open this RAW photo.':'Could not open the original photo.');
      if(Number(res.headers.get('content-length'))>maxEditorBytes){await res.body?.cancel();throw Error('Choose a photo up to 256 MB.');}
      const blob=await res.blob();controller.signal.throwIfAborted();
      await photoType(blob);controller.signal.throwIfAborted();
      if(url)URL.revokeObjectURL(url);url=URL.createObjectURL(blob);
      const original=new Image();original.src=url;await original.decode();controller.signal.throwIfAborted();

      image=original;
    }catch(reason){if(!controller.signal.aborted)error=reason instanceof Error?reason.message:'Could not open this photo.';}
    finally{loading=false;}
  }
  async function save(recipe:PhotoRecipe){
    saving=true;
    try{
      const res=await fetch(resource('/entries/'+id+'/edit',owner),{method:'PUT',headers:{'Content-Type':'application/json','X-Openbacky':'1'},body:JSON.stringify({requestId:randomUuid(),modified,recipe}),signal:controller.signal});
      const data=await res.json().catch(()=>null);
      if(!res.ok||!data?.entry?.id)throw Error(data?.error||'Could not save your edits. Try again.');
      dirty=false;onEdited(data.entry);return 'Saved.';
    }finally{saving=false;}
  }
  async function saveCopy(recipe:PhotoRecipe){
    saving=true;
    try{
      const res=await fetch(resource('/entries/'+id+'/edited-copy',owner),{method:'POST',headers:{'Content-Type':'application/json','X-Openbacky':'1'},body:JSON.stringify({requestId,modified,recipe}),signal:controller.signal});
      const data=await res.json().catch(()=>null);
      if(!res.ok||!data?.entry?.id)throw Error(data?.error||'Could not save the edited copy. Try again.');
      onSaved(data.entry);return 'Saved a copy to Library.';
    }finally{saving=false;}
  }
  onMount(()=>{
    dialog.showModal();const back=dialogBackLayer(()=>void close());back.update(true);void load();
    return ()=>{controller.abort();back.destroy();if(url)URL.revokeObjectURL(url);dialog.close();};
  });
</script>

<dialog bind:this={dialog} class="photo-editor" aria-labelledby="photo-editor-title" oncancel={(e)=>{e.preventDefault();if(discarding)discarding=false;else void close();}}>
  <h2 id="photo-editor-title" class="sr">Edit photo</h2>
  <div class="editor-body" inert={discarding}>
    {#if image&&raw}<PhotoEditor {image} {filename} {subject} saveLabel="Save copy" onSave={saveCopy} onDirty={(value)=>dirty=value} onClose={()=>void close()} library/>
    {:else if image}<PhotoEditor {image} {filename} {initial} subject={edited?'estimate':subject} saveLabel="Save" onSave={save} onSaveCopy={saveCopy} onDirty={(value)=>dirty=value} onClose={()=>void close()} library/>
    {:else}
      <header class="opening-bar"><button class="round" type="button" aria-label="Close editor" title="Close editor" onclick={()=>void close()}><X size={21}/></button></header>
      <div class="opening">
        {#if error}<p role="alert">{error}</p><button class="secondary" type="button" onclick={load}>Retry</button>
        {:else}<span class="spinner" aria-hidden="true"></span><p role="status">{raw?'Preparing the RAW photo…':'Opening photo…'}</p>{/if}
      </div>
    {/if}
  </div>
  {#if discarding}
    <div class="scrim">
      <div class="discard" role="alertdialog" aria-modal="true" aria-labelledby="discard-title" aria-describedby="discard-detail">
        <h3 id="discard-title">Discard your edits?</h3>
        <p id="discard-detail">{edited?'The photo keeps its last saved edits.':'Your photo stays as it is.'}</p>
        <div class="discard-actions"><button class="secondary" type="button" bind:this={keep} onclick={()=>discarding=false}>Keep editing</button><button class="primary danger" type="button" onclick={onClose}>Discard</button></div>
      </div>
    </div>
  {/if}
</dialog>
<style>
  dialog{position:fixed;inset:0;width:100%;max-width:none;height:100dvh;max-height:none;margin:0;padding:0;border:0;border-radius:0;background:var(--bg);color:var(--ink);overflow:hidden;overscroll-behavior:contain}
  dialog::backdrop{background:var(--bg)}
  .editor-body{height:100%}
  .sr{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap}
  .opening-bar{padding:calc(12px + var(--safe-top,0px)) max(12px,var(--safe-right,0px)) 8px max(12px,var(--safe-left,0px))}
  .round{display:grid;place-items:center;width:46px;height:46px;min-height:46px;padding:0;border-radius:16px;background:var(--surface);box-shadow:0 4px 14px color-mix(in srgb,var(--shade) 12%,transparent),0 0 0 1px var(--line);color:var(--ink)}
  .opening{display:grid;justify-items:center;align-content:center;gap:14px;height:calc(100% - 140px);padding:0 24px;text-align:center}
  .opening p{max-width:32ch;margin:0;color:var(--muted)}.opening [role=alert]{color:var(--danger)}
  .spinner{width:28px;height:28px;border:3px solid color-mix(in srgb,var(--accent) 22%,transparent);border-top-color:var(--accent);border-radius:50%;animation:spin .9s linear infinite}
  @keyframes spin{to{transform:rotate(1turn)}}
  .scrim{position:fixed;inset:0;z-index:10;display:grid;place-items:center;padding:16px;background:var(--overlay)}
  .discard{width:min(100%,360px);padding:22px;border-radius:var(--radius-dialog,28px);background:var(--surface);box-shadow:0 20px 70px color-mix(in srgb,var(--shade) 22%,transparent);animation:rise .2s cubic-bezier(.2,.8,.2,1)}
  .discard h3{margin:0;color:var(--ink);font-size:1.125rem;letter-spacing:-.01em}
  .discard p{margin:6px 0 18px;color:var(--muted);font-size:.9375rem}
  .discard-actions{display:flex;gap:10px}.discard-actions button{flex:1}
  @keyframes rise{from{opacity:0;transform:translateY(8px) scale(.98)}}
  @media(prefers-reduced-motion:reduce){.spinner{animation:none;border-right-color:var(--accent)}.discard{animation:none}}
</style>
