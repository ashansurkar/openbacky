<script lang="ts">
  // Add on Photos: one sheet with where the photos will be saved, a Change control and
  // Choose photos (docs/UI_UPGRADE_PLAN.md, "Library model"). Photos shows every photo
  // across folders, so the sheet says so, and warns when the folder is kept out of Photos.
  // Files reuses it for Add in a folder: its own title, button and note, a New folder
  // action, and no Change inside a folder shared with you.
  import {FolderOpen,ImagePlus,TriangleAlert,ChevronDown,Upload,FolderPlus} from '@lucide/svelte';
  import Sheet from './shell/Sheet.svelte';
  import DestinationTree,{type DestinationFolder,type DestinationLocation} from './DestinationTree.svelte';
  import ContentSkeleton from './ContentSkeleton.svelte';
  import {rememberRecentDestination,uploadsDestination} from './upload-preference';

  let {open=$bindable(false),value=$bindable(''),origin=null,path,keptOut=false,locations,folders,foldersReady=false,loadError='',unavailable='',onRetry,onCreated,onChoose,
    title='Add photos',closeLabel='Close add photos',chooseLabel='Choose photos',files=false,note='Photos appear in Photos wherever they’re saved.',
    keptOutNote='This folder is kept out of Photos. What you add here will be in Files, not in Photos.',changeable=true,onNewFolder,newFolderDetail='',newFolderDisabled=false}:{
    open?:boolean;value?:string;origin?:HTMLElement|null;path:string;keptOut?:boolean;locations:DestinationLocation[];folders:DestinationFolder[];foldersReady?:boolean;loadError?:string;
    /** Why uploading is not possible right now, if it is not. */
    unavailable?:string;onRetry:()=>void;onCreated?:(folder:DestinationFolder)=>void;onChoose:()=>void;
    title?:string;closeLabel?:string;chooseLabel?:string;
    /** Files wording and icon instead of Photos'. */
    files?:boolean;note?:string;keptOutNote?:string;changeable?:boolean;
    /** Create a folder where the files would be saved. */
    onNewFolder?:()=>void;newFolderDetail?:string;newFolderDisabled?:boolean;
  }=$props();
  let changing=$state(false);
  $effect(()=>{if(!open)changing=false;});
</script>

<Sheet bind:open {title} {origin} className={"photos-add-sheet"+(files?" files-add-sheet":"")} {closeLabel}>
  <div class="photos-add" id="shell-add-sheet">
    <div class="saving-to">
      <span class="saving-icon" aria-hidden="true"><FolderOpen size={22}/></span>
      <span class="saving-text"><small>Saving to</small><strong>{path||'Choose a storage or folder'}</strong>{#if value===uploadsDestination}<small class="saving-note">Created the first time you add photos.</small>{/if}</span>
      {#if changeable}<button type="button" class="saving-change" aria-expanded={changing} aria-controls="photos-add-destinations" onclick={()=>changing=!changing}>Change<ChevronDown size={16} aria-hidden="true"/></button>{/if}
    </div>
    {#if changing}<div class="photos-add-tree" id="photos-add-destinations">
      {#if foldersReady}<DestinationTree bind:value {locations} {folders} {onCreated}/>
      {:else if loadError}<div class="error" role="alert">{loadError}</div><button type="button" class="secondary" onclick={onRetry}>Retry loading folders</button>
      {:else}<ContentSkeleton mode="rows" count={3} label="Loading folders…"/>{/if}
    </div>{/if}
    {#if note}<p class="photos-add-note">{note}</p>{/if}
    {#if keptOut}<p class="photos-add-warning" role="status"><TriangleAlert size={18} aria-hidden="true"/><span>{keptOutNote}</span></p>{/if}
    <button type="button" class="primary wide photos-add-choose" disabled={!!unavailable||!value} onclick={()=>{rememberRecentDestination(value);onChoose();}}>{#if files}<Upload size={20}/>{:else}<ImagePlus size={20}/>{/if}{chooseLabel}</button>
    {#if onNewFolder}<button type="button" class="secondary wide photos-add-folder" disabled={newFolderDisabled} onclick={onNewFolder}><FolderPlus size={20}/><span>New folder{#if newFolderDetail}<small>{newFolderDetail}</small>{/if}</span></button>{/if}
    {#if unavailable}<p class="photos-add-note">{unavailable}</p>{/if}
  </div>
</Sheet>

<style>
  .photos-add{display:grid;gap:14px}
  .saving-to{display:flex;align-items:center;gap:12px;padding:12px 12px 12px 14px;border-radius:20px;background:var(--bg)}
  .saving-icon{display:grid;place-items:center;flex:none;width:44px;height:44px;border-radius:14px;background:var(--tint);color:var(--accent)}
  .saving-text{display:grid;gap:2px;flex:1;min-width:0}
  .saving-text small{color:var(--muted);font-size:.8125rem;font-weight:600}
  .saving-text strong{overflow-wrap:anywhere;font-size:1rem;font-weight:650}
  .saving-text .saving-note{font-weight:500}
  .saving-change{flex:none;min-height:44px;padding:0 12px 0 14px;border-radius:var(--radius-pill);background:var(--surface);box-shadow:0 0 0 1px var(--line);color:var(--accent);font-weight:650}
  .saving-change[aria-expanded=true] :global(svg){transform:rotate(180deg)}
  .photos-add-tree :global(.location-picker){margin-top:0;max-height:min(50dvh,420px)}
  .photos-add-note{margin:0;color:var(--muted);font-size:.9375rem;line-height:1.5}
  .photos-add-warning{display:flex;align-items:flex-start;gap:10px;margin:0;padding:12px 14px;border-radius:16px;background:var(--gold-wash);color:var(--ink);font-size:.9375rem;line-height:1.45}
  .photos-add-warning :global(svg){flex:none;margin-top:1px;color:var(--gold)}
  .photos-add-choose{min-height:52px;font-size:1rem}
  .photos-add-folder{justify-content:center;min-height:52px;font-size:1rem}
  .photos-add-folder span{display:grid;text-align:left}
  .photos-add-folder small{color:var(--muted);font-size:.8125rem;font-weight:500}
  @media(prefers-reduced-motion:no-preference){.saving-change :global(svg){transition:transform var(--spring-space-fast-duration,.35s) var(--spring-space-fast,ease-out)}}
</style>
