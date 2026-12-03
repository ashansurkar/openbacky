<script lang="ts">
  // Move to folder and Copy to folder, from a Photos selection, a tile's sheet, a file or a
  // folder (docs/UI_UPGRADE_PLAN.md, "Files, pinned folders and keep out of Photos"). The
  // location picker lists pinned folders first; the button names where things go. Moving
  // says plainly that nothing is copied; copying keeps today's wording.
  import {onMount} from 'svelte';
  import {FolderInput,Copy} from '@lucide/svelte';
  import Sheet from './shell/Sheet.svelte';
  import DestinationTree,{type DestinationFolder,type DestinationLocation} from './DestinationTree.svelte';
  import ContentSkeleton from './ContentSkeleton.svelte';
  import {rememberRecentDestination} from './upload-preference';
  import type {PinnedFolder} from './folder-preferences';

  let {open=$bindable(false),value=$bindable(''),kind,subject,help='',origin=null,pinned,locations,folders,ready=true,busy=false,error='',onCreated,onSubmit,onClose=()=>{}}:{
    open?:boolean;value?:string;kind:'move'|'copy';
    /** What is being moved: “Beach.jpg” or “12 selected files”. */
    subject:string;help?:string;origin?:HTMLElement|null;
    /** Pinned folders the move may use; the picker shows only those in `folders`. */
    pinned:PinnedFolder[];locations:DestinationLocation[];folders:DestinationFolder[];ready?:boolean;busy?:boolean;error?:string;
    onCreated?:(folder:DestinationFolder)=>void;onSubmit:()=>void;onClose?:()=>void;
  }=$props();
  let path=$state('');
  // Open at Pinned, Recent and Storage so pinned folders come first; moving where things already are does nothing.
  onMount(()=>{value='';});
</script>

<Sheet bind:open title={kind==='move'?'Move to folder':'Copy to folder'} {origin} className="move-sheet" closeLabel={kind==='move'?'Close move to folder':'Close copy to folder'} {onClose}>
  <form class="move-sheet-body destination-modal-body" onsubmit={event=>{event.preventDefault();if(!busy&&value){rememberRecentDestination(value);onSubmit();}}}>
    <p class="move-subject">{#if kind==='move'}<FolderInput size={18} aria-hidden="true"/>Move {subject} to:{:else}<Copy size={18} aria-hidden="true"/>Copy {subject} to:{/if}</p>
    {#if kind==='move'}<p class="move-note" role="note"><strong>Moved, not copied.</strong> They leave where they are now; nothing is duplicated.</p>{/if}
    {#if ready}<DestinationTree bind:value bind:path {locations} {folders} {pinned} {onCreated}/>{:else}<ContentSkeleton mode="rows" count={3} label="Loading folders…"/>{/if}
    {#if help}<p class="field-help">{help}</p>{/if}
    {#if error}<div class="error" role="alert">{error}</div>{/if}
    <div class="modal-actions move-actions"><button type="button" class="secondary" disabled={busy} onclick={()=>{open=false;onClose();}}>Cancel</button><button class="primary move-here" disabled={busy||!value||!ready} aria-label={busy?'Working…':kind==='move'?'Move here':'Copy here'} aria-describedby={path&&!busy?'move-here-path':undefined}><span>{busy?'Working…':kind==='move'?'Move here':'Copy here'}</span>{#if path&&!busy}<small id="move-here-path">{path}</small>{/if}</button></div>
  </form>
</Sheet>

<style>
  .move-sheet-body{display:grid;gap:12px}
  .move-subject{display:flex;align-items:center;gap:8px;margin:0;font-weight:600;overflow-wrap:anywhere}
  .move-subject :global(svg){flex:none;color:var(--accent)}
  .move-note{margin:0;padding:12px 14px;border-radius:16px;background:var(--tint);color:var(--ink);font-size:.9375rem;line-height:1.45}
  .move-here{display:grid;justify-items:center;min-width:0;max-width:100%;line-height:1.2}
  .move-here small{max-width:100%;color:inherit;overflow:hidden;font-size:.75rem;font-weight:500;opacity:.88;white-space:nowrap;text-overflow:ellipsis}
  .move-actions{position:sticky;bottom:0;padding-top:8px;background:var(--surface)}
</style>
