<script lang="ts">
  // Download from a shared album, folder or invitation: Preview (photos at up to 2048px) or Original,
  // as a choice list in the app's sheet. The page offers it only where the link allows downloads.
  import {Download,Files,Image as ImageIcon} from '@lucide/svelte';
  import Sheet from './shell/Sheet.svelte';
  let {open=$bindable(false),origin=null,count,photos,more=false,busy=false,onPreview,onOriginal}:{
    open?:boolean;origin?:HTMLElement|null;
    /** Files and photos in what is being downloaded; `more` when later pages are still unloaded. */
    count:number;photos:number;more?:boolean;busy?:boolean;onPreview:()=>void;onOriginal:()=>void;
  }=$props();
  const plural=(value:number,word:string)=>`${value}${more?'＋':''} ${word}${value===1&&!more?'':'s'}`;
  function choose(action:()=>void){open=false;action();}
</script>

<Sheet bind:open title="Download" description={plural(count,'item')} {origin} className="share-download-sheet" closeLabel="Close download options">
  <div class="download-choices" role="group" aria-label="Download quality">
    <button type="button" disabled={busy||(!photos&&!more)} onclick={()=>choose(onPreview)}><span class="download-icon"><ImageIcon size={20} aria-hidden="true"/></span><span><strong>Preview</strong><small>{photos||more?plural(photos,'photo')+' at up to 2048px. Videos and files stay as originals only.':'There are no photos to download as previews.'}</small></span><Download size={18} aria-hidden="true"/></button>
    <button type="button" disabled={busy||!count} onclick={()=>choose(onOriginal)}><span class="download-icon"><Files size={20} aria-hidden="true"/></span><span><strong>Original</strong><small>Every file exactly as it was shared.</small></span><Download size={18} aria-hidden="true"/></button>
  </div>
  <p class="download-note">Your browser starts one download per file and may ask to allow several.</p>
</Sheet>

<style>
  .download-choices{display:grid;gap:8px;padding:4px 0 0}
  .download-choices button{display:flex;align-items:center;gap:14px;width:100%;min-height:64px;padding:10px 14px;border:1px solid var(--line);border-radius:22px;background:transparent;color:var(--ink);text-align:left}
  .download-choices button:hover:not(:disabled){border-color:var(--accent);background:var(--selection)}
  .download-choices button:disabled{opacity:.5;cursor:not-allowed}
  .download-choices button:focus-visible{outline:2px solid var(--accent);outline-offset:2px}
  .download-choices button>span:nth-child(2){display:grid;gap:3px;flex:1;min-width:0}
  .download-choices strong{font-size:1rem;font-weight:650}.download-choices small{color:var(--muted);font-size:.8125rem;line-height:1.4}
  .download-choices button>:global(svg:last-child){flex:none;color:var(--accent)}
  .download-icon{display:grid;place-items:center;flex:none;width:40px;height:40px;border-radius:var(--radius-well);background:var(--tint);color:var(--accent)}
  .download-note{margin:14px 2px 4px;color:var(--muted);font-size:.8125rem;line-height:1.5}
</style>
