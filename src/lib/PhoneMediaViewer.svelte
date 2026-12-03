<script lang="ts">
  // A photo that is only on this phone, shown from a 1024px phone preview. No stored-file actions:
  // only Back up and Delete from this phone, which the page runs through PhoneActions (the only-copy
  // warning, then Android's confirmation). Back, Escape and the arrow close it.
  import {onMount} from 'svelte';
  import {ArrowLeft,CloudUpload,Image as ImageIcon,Trash2} from '@lucide/svelte';
  import {focusDialog} from './dialog';
  import {bytes} from './api';
  import {formatCaptureTime} from './media-presentation';
  import {deviceStamp,presenceLabels,type Presence} from './phone-timeline';
  import PresenceMark from './PresenceMark.svelte';
  import type {DeviceMedia,DeviceMediaSelection} from './native-sync-contract';
  import '../viewer.css';
  let {item,presence,loadPreview,onClose,onBackUp,onDelete}:{item:DeviceMedia;presence:Presence;loadPreview:(item:DeviceMediaSelection,size:number)=>Promise<string|null>;onClose:()=>void;onBackUp?:()=>void;onDelete?:()=>void}=$props();
  let source=$state<string|null>(null),failed=$state(false);
  onMount(()=>{let open=true;void loadPreview({id:item.id,revision:item.revision},1024).then(data=>{if(!open)return;source=data;failed=!data;});return()=>{open=false;};});
  let taken=$derived(formatCaptureTime(deviceStamp(item),false,{dateStyle:'medium',timeStyle:'short'}));
</script>

<div class="modal-backdrop viewer-backdrop" role="presentation"><div class="modal media-viewer phone-media-viewer" data-kind="image" role="dialog" aria-modal="true" aria-labelledby="phone-media-title" tabindex="-1" use:focusDialog={onClose} onkeydown={event=>{if(event.key==='Escape'){event.preventDefault();onClose();}}}>
  <div class="viewer-backdrop-layer" aria-hidden="true"></div>
  <header class="viewer-topbar viewer-chrome">
    <button class="viewer-round" aria-label="Close preview" onclick={onClose}><ArrowLeft size={22}/></button>
    <div class="viewer-heading"><h2 id="phone-media-title" class="visually-hidden">{item.name}</h2><p class="viewer-date">{taken}</p><p class="viewer-place">{item.folderPath}</p></div>
  </header>
  <section class="viewer-stage-shell phone-stage" aria-label="Photo preview">
    {#if source}<img src={source} alt={item.name}/>{:else}<span class="phone-placeholder" role="status"><ImageIcon size={40}/>{failed?'This preview could not be loaded.':'Loading preview…'}</span>{/if}
  </section>
  <footer class="phone-facts">
    {#if presence!=='checking'}<PresenceMark {presence}/>{/if}
    <span><strong>{presence==='checking'?'Checking backup…':presenceLabels[presence]}</strong><small>{item.name} · {bytes(item.size)}</small></span>
    {#if onBackUp||onDelete}<span class="phone-viewer-actions">
      {#if onBackUp}<button type="button" class="secondary" onclick={onBackUp}><CloudUpload size={18}/>Back up</button>{/if}
      {#if onDelete}<button type="button" class="secondary danger-text" aria-label="Delete from this phone" onclick={onDelete}><Trash2 size={18}/>Delete</button>{/if}
    </span>{/if}
  </footer>
</div></div>

<style>
  .phone-stage{place-items:center;padding:0 12px;min-height:0}
  .phone-stage img{max-width:100%;max-height:100%;object-fit:contain;border-radius:var(--radius-tile,6px)}
  .phone-placeholder{display:grid;justify-items:center;gap:10px;color:var(--muted);font-size:var(--type-small)}
  .phone-facts{position:relative;grid-row:3;display:flex;align-items:center;gap:12px;margin:10px 12px calc(12px + var(--safe-bottom,0px));padding:12px 14px;border-radius:var(--radius-field,14px);background:var(--surface);box-shadow:0 0 0 1px var(--line);color:var(--ink)}
  .phone-facts{flex-wrap:wrap}
  .phone-facts>span{display:grid;gap:2px;min-width:0}
  .phone-facts>.phone-viewer-actions{display:flex;flex:1 0 100%;gap:8px}
  .phone-viewer-actions button{flex:1;display:inline-flex;align-items:center;justify-content:center;gap:8px;min-height:44px}
  .phone-viewer-actions .danger-text{color:var(--danger)}.phone-facts strong{font-size:var(--type-small);font-weight:650}
  .phone-facts small{overflow:hidden;color:var(--muted);font-size:max(10.5px,.75rem);text-overflow:ellipsis;white-space:nowrap}
</style>
