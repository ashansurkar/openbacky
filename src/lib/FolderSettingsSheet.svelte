<script lang="ts">
  // The folder settings sheet, opened from the folder header and from a folder tile's long
  // press or More actions (docs/UI_UPGRADE_PLAN.md, "Files, pinned folders and keep out of
  // Photos"). Pin, Keep out of Photos and Share folder lead; Rename, Move, Copy, People,
  // Details and Delete follow. Each action is offered only when its callback is given, so
  // the page gates them exactly as before. Keep out of Photos is the owner's alone.
  import {tick} from 'svelte';
  import './you-sections.css';
  import {Pin,PinOff,Share2,ImageOff,Pencil,FolderInput,Copy,Info,Trash2,UsersRound,LockKeyhole} from '@lucide/svelte';
  import Sheet from './shell/Sheet.svelte';
  import FolderPeople from './FolderPeople.svelte';
  import {keepOutCopy,keepOutGate,readKeepOut,writeKeepOut,type FolderSubject,type KeepOutState} from './folder-preferences';

  type Action=(()=>void)|undefined;
  let {open=$bindable(false),folder,origin=null,userId,spaceId='',description='',pinned=false,onPin,onShare,onRename,onMove,onCopy,onDetails,onRemove,removeLabel='Delete',peopleShareId='',onKeepOut=()=>{},onError=()=>{}}:{
    open?:boolean;folder:FolderSubject|null;origin?:HTMLElement|null;userId:string;spaceId?:string;description?:string;
    /** Pin or unpin; omitted where pins do not apply (an administrator's view of another space). */
    pinned?:boolean;onPin?:(on:boolean)=>Promise<void>;
    onShare?:Action;onRename?:Action;onMove?:Action;onCopy?:Action;onDetails?:Action;onRemove?:Action;removeLabel?:string;
    /** A folder you manage through a share: People manages who else can open it. */
    peopleShareId?:string;
    onKeepOut?:(id:string,state:KeepOutState)=>void;onError?:(message:string)=>void;
  }=$props();

  let keepOut=$state<KeepOutState|null>(null),loadError=$state(''),saving=$state(false),pinBusy=$state(false),shownId='',request=0;
  let gate=$derived(folder?keepOutGate({folder,userId,spaceId,state:keepOut}):null);
  $effect(()=>{
    if(!open||!folder||folder.id===shownId)return;
    shownId=folder.id;keepOut=null;loadError='';
    const current=++request,id=folder.id;
    // Only the owner may read it; anyone else would get a 404, so nobody else asks.
    if(keepOutGate({folder,userId,spaceId}).reason||!keepOutGate({folder,userId,spaceId}).visible)return;
    readKeepOut(id).then(value=>{if(current===request)keepOut=value;}).catch(error=>{if(current===request)loadError=(error as Error).message;});
  });
  $effect(()=>{if(!open)shownId='';});

  async function run(action:Action){if(!action)return;open=false;await tick();action();}
  async function toggleKeepOut(){
    if(!folder||!gate?.enabled||saving)return;
    const id=folder.id,next=!keepOut?.keepOutOfPhotos;saving=true;loadError='';
    try{keepOut=await writeKeepOut(id,next);onKeepOut(id,keepOut);}
    catch(error){onError((error as Error).message);}
    finally{saving=false;}
  }
  async function togglePin(){
    if(!onPin||pinBusy)return;pinBusy=true;
    try{await onPin(!pinned);}finally{pinBusy=false;}
  }
</script>

<Sheet bind:open title={folder?.name||'Folder'} {description} {origin} className="folder-settings-sheet" closeLabel="Close folder settings">
  {#if folder}
    {#if onPin||onShare}<div class="folder-sheet-quick">
      {#if onPin}<button type="button" class="folder-sheet-pin" class:chosen={pinned} aria-pressed={pinned} disabled={pinBusy} onclick={togglePin}>{#if pinned}<PinOff size={22}/><span>Unpin</span>{:else}<Pin size={22}/><span>Pin</span>{/if}</button>{/if}
      {#if onShare}<button type="button" onclick={()=>run(onShare)}><Share2 size={22}/><span>Share folder</span></button>{/if}
    </div>{/if}
    {#if gate?.visible}
      <div class="keep-out" class:locked={!gate.enabled&&!!gate.reason}>
        <button type="button" role="switch" class="keep-out-switch" aria-checked={gate.checked} aria-describedby="keep-out-help" disabled={!gate.enabled||saving} onclick={toggleKeepOut}>
          <span class="keep-out-icon" aria-hidden="true"><ImageOff size={20}/></span>
          <span class="keep-out-label">{keepOutCopy.title}</span>
          <span class="you-switch-track keep-out-track" aria-hidden="true"></span>
        </button>
        <div id="keep-out-help" class="keep-out-help">
          <p>{keepOutCopy.description}</p>
          <p>{keepOutCopy.unaffected}</p>
          {#if gate.reason}<p class="keep-out-reason"><LockKeyhole size={14} aria-hidden="true"/>{gate.reason}</p>{/if}
          {#if loadError}<p class="keep-out-reason" role="alert">{loadError}</p>{/if}
        </div>
      </div>
    {/if}
    {#if onRename||onMove||onCopy||onDetails||onRemove}<div class="folder-sheet-list">
      {#if onRename}<button type="button" onclick={()=>run(onRename)}><Pencil size={20}/><span>Rename</span></button>{/if}
      {#if onMove}<button type="button" onclick={()=>run(onMove)}><FolderInput size={20}/><span>Move to folder</span></button>{/if}
      {#if onCopy}<button type="button" onclick={()=>run(onCopy)}><Copy size={20}/><span>Copy to folder</span></button>{/if}
      {#if onDetails}<button type="button" onclick={()=>run(onDetails)}><Info size={20}/><span>Details</span></button>{/if}
      {#if onRemove}<button type="button" class="destructive" onclick={()=>run(onRemove)}><Trash2 size={20}/><span>{removeLabel}</span></button>{/if}
    </div>{/if}
    {#if peopleShareId}<div class="folder-sheet-people"><span class="folder-sheet-people-title"><UsersRound size={20} aria-hidden="true"/>People</span><FolderPeople shareId={peopleShareId}/></div>{/if}
  {/if}
</Sheet>

<style>
  :global(.folder-settings-sheet .shell-sheet-title){overflow-wrap:anywhere;font-size:1.125rem}
  .folder-sheet-quick{display:grid;grid-template-columns:repeat(auto-fit,minmax(0,1fr));gap:8px;margin:4px 0 12px}
  .folder-sheet-quick button{display:flex;flex-direction:column;align-items:center;gap:6px;min-height:72px;padding:12px 4px;border-radius:20px;background:var(--tint);color:var(--accent);font-size:.875rem;font-weight:650}
  .folder-sheet-pin.chosen{background:var(--accent);color:var(--on-accent)}
  .keep-out{margin:0 0 12px;padding:4px 14px 12px;border-radius:20px;background:var(--bg)}
  .keep-out-switch{display:flex;align-items:center;gap:14px;width:100%;min-height:56px;padding:0;color:var(--ink);font-size:1rem;font-weight:600;text-align:left}
  .keep-out-switch:disabled{opacity:1;cursor:default}
  .keep-out-icon{display:grid;place-items:center;flex:none;width:36px;height:36px;border-radius:12px;background:var(--surface);color:var(--accent)}
  .keep-out-label{flex:1;min-width:0}
  .keep-out.locked .keep-out-track{opacity:.55}
  .keep-out-switch:focus-visible{outline:3px solid var(--accent);outline-offset:3px;border-radius:12px}
  .keep-out-help{display:grid;gap:6px;padding-left:50px}
  .keep-out-help p{margin:0;color:var(--muted);font-size:.875rem;line-height:1.45}
  .keep-out-reason{display:flex;align-items:flex-start;gap:6px;color:var(--ink)!important;font-weight:550}
  .keep-out-reason :global(svg){flex:none;margin-top:3px}
  .folder-sheet-list{display:grid;padding:2px 14px;border-radius:20px;background:var(--bg)}
  .folder-sheet-list>button{display:flex;align-items:center;justify-content:flex-start;gap:14px;min-height:52px;padding:0;color:var(--ink);font-size:1rem;font-weight:500;text-align:left}
  .folder-sheet-list>button+button{border-top:1px solid var(--line)}
  .folder-sheet-list .destructive{color:var(--danger)}
  .folder-sheet-people{display:grid;gap:8px;margin-top:12px;padding:12px 14px;border-radius:20px;background:var(--bg)}
  .folder-sheet-people-title{display:flex;align-items:center;gap:14px;font-weight:600}
  @media(prefers-reduced-motion:no-preference){
    .folder-sheet-quick button,.keep-out,.folder-sheet-list{animation:folder-sheet-in var(--spring-space-fast-duration,.35s) var(--spring-space-fast,ease-out) both}
    .keep-out{animation-delay:30ms}.folder-sheet-list{animation-delay:60ms}
  }
  @keyframes folder-sheet-in{from{opacity:0;transform:translateY(8px)}}
</style>
