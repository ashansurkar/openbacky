<script lang="ts">
  // The share sheet for a file, a folder or an album: one Sheet, one design.
  import Sheet from './shell/Sheet.svelte';
  import FileAccess from './FileAccess.svelte';
  import FolderAccess from './FolderAccess.svelte';
  import AlbumAccess from './AlbumAccess.svelte';
  import type {AccessSummary} from './access-rows';

  type Way='household'|'external'|'link';
  type Target={kind:'file'|'folder';id:string;name:string}|{kind:'album';id:string;name:string;hidden?:boolean|number;canManage:boolean;canDelete:boolean};
  let {open=$bindable(false),target,way='household',hosted=false,origin=null,notify=()=>{},onClose=()=>{},onChanged=()=>{}}:{
    open?:boolean;target:Target|null;way?:Way;hosted?:boolean;origin?:HTMLElement|null;notify?:(message:string)=>void;onClose?:()=>void;onChanged?:(summary:AccessSummary)=>void;
  }=$props();
  const title=$derived(target?(target.kind==='album'&&target.hidden?'Share collection':'Share “'+target.name+'”'):'Share');
  const description=$derived(target?.kind==='album'&&target.hidden?target.name:'');
</script>

<Sheet bind:open {title} {description} {origin} {onClose} className="share-sheet" closeLabel="Close sharing">
  {#if target}{#key target.kind+':'+target.id}
    {#if target.kind==='album'}<AlbumAccess album={{id:target.id,title:target.name,hidden:target.hidden}} canManage={target.canManage} canDelete={target.canDelete} {hosted} {way} {notify} {onChanged}/>
    {:else if target.kind==='folder'}<FolderAccess folder={{id:target.id,name:target.name}} {notify} {way}/>
    {:else}<FileAccess file={{id:target.id,name:target.name}} {notify} {way}/>{/if}
  {/key}{/if}
  <div class="share-sheet-done"><button type="button" class="primary" onclick={()=>{open=false;onClose();}}>Done</button></div>
</Sheet>

<style>
  :global(.share-sheet .shell-sheet-title){overflow-wrap:anywhere}
  .share-sheet-done{display:flex;justify-content:flex-end;padding:18px 0 6px}
  .share-sheet-done button{min-width:120px;min-height:48px}
</style>
