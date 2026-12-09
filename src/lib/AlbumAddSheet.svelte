<script lang="ts">
  import {Images,FolderOpen,ChevronRight,Film} from '@lucide/svelte';
  import AlbumVideos from './AlbumVideos.svelte';
  import Sheet from './shell/Sheet.svelte';
  import CollectionUpload from './CollectionUpload.svelte';

  let {open=$bindable(false),albumId,albumTitle,shareId='',folder='',canChange=false,origin=null,onLibrary,onChange,onQueued,onComplete}:{
    open?:boolean;albumId:string;albumTitle:string;shareId?:string;folder?:string;canChange?:boolean;origin?:HTMLElement|null;
    onLibrary:()=>void;onChange:()=>void;onQueued:(text:string)=>void;onComplete:()=>void;
  }=$props();
  let videos=$state(false);
</script>

<Sheet bind:open title={'Add to '+albumTitle} description={canChange?'Choose photos from your library or upload new ones.':'Choose photos from your library or upload to this shared album.'} {origin} className="album-add-sheet" closeLabel="Close add options">
  <div class="album-add-options">
    <button type="button" class="album-add-option lead" onclick={()=>{open=false;onLibrary();}}><span class="option-icon" aria-hidden="true"><Images size={24}/></span><span><strong>From your library</strong><small>Choose existing photos. They stay in your Library.</small></span><ChevronRight size={20} aria-hidden="true"/></button>
    {#if canChange&&!shareId}<button type="button" class="album-add-option" onclick={()=>{open=false;videos=true;}}><span class="option-icon" aria-hidden="true"><Film size={24}/></span><strong>Album videos</strong><ChevronRight size={20} aria-hidden="true"/></button>{/if}
    <div class="album-add-option upload">
      <span class="option-text"><strong>Upload new photos</strong><small>{!canChange?'New uploads go to the folder the album owner chose for this album.':'New uploads are saved in the album’s upload folder and appear in Photos too.'}</small></span>
      {#if !shareId}<div class="upload-folder"><FolderOpen size={18} aria-hidden="true"/><span><small>Saving to</small><strong>{folder||'openBacky storage'}</strong></span>{#if canChange}<button type="button" class="secondary small" onclick={()=>{open=false;onChange();}}>Change</button>{/if}</div>{/if}
      <CollectionUpload offerPersonalCopy={!canChange} destination={shareId?{albumShareId:shareId}:{albumId}} label="Upload new photos" accept="image/*,video/*" primary onQueued={text=>{open=false;onQueued(text);}} onComplete={()=>{open=false;onComplete();}}/>
    </div>
  </div>
</Sheet>
{#if videos&&canChange&&!shareId}{#key albumId}<AlbumVideos {albumId} {albumTitle} onClose={()=>videos=false}/>{/key}{/if}

<style>
  .album-add-options{display:grid;gap:12px}
  .album-add-option{display:flex;align-items:center;gap:14px;width:100%;min-height:72px;padding:14px 16px;border-radius:24px;background:var(--bg);color:var(--ink);text-align:left}
  .album-add-option strong,.album-add-option small{display:block}.album-add-option strong{font-size:1rem;font-weight:650}.album-add-option small{margin-top:3px;color:var(--muted);font-size:.875rem;font-weight:400;line-height:1.4}
  .album-add-option>span:not(.option-icon){flex:1;min-width:0}
  .album-add-option.lead{background:var(--tint)}.album-add-option.lead:hover{box-shadow:0 0 0 1px var(--accent)}
  .option-icon{display:grid;place-items:center;flex:0 0 48px;width:48px;height:48px;border-radius:16px;background:var(--accent);color:var(--on-accent)}
  .album-add-option.upload{display:grid;gap:12px}
  .upload-folder{display:flex;align-items:center;gap:10px;padding:10px 12px;border-radius:16px;background:var(--surface);box-shadow:0 0 0 1px var(--line);color:var(--muted)}
  .upload-folder span{flex:1;min-width:0}.upload-folder strong{color:var(--ink);font-size:.9375rem;overflow-wrap:anywhere}.upload-folder small{margin:0;font-size:.75rem}
  .upload-folder button{min-height:44px}
  .album-add-option :global(.collection-upload),.album-add-option :global(.collection-upload>button){width:100%;min-height:48px}
  @media(prefers-reduced-motion:no-preference){.album-add-options>*{animation:add-in var(--spring-space-fast-duration,.35s) var(--spring-space-fast,ease-out) both}.album-add-options>:nth-child(2){animation-delay:50ms}}
  @keyframes add-in{from{opacity:0;transform:translateY(10px)}}
</style>
