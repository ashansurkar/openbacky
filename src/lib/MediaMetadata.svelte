<script lang="ts">
  import {bytes,resource,type Entry} from './api';
  import {onDestroy} from 'svelte';
  import {formatCaptureTime,relativeTime} from './media-presentation';
  import {RefreshCw} from '@lucide/svelte';
  export let entry:Partial<Omit<Entry,'preview_kind'|'kind'>>&{name:string;size:number;preview_kind?:string|null;kind?:string|null};
  export let media:any=null;
  export let path='';
  export let gallery=false;
  let fetched:any=null,controller:AbortController|undefined,retrying=false,retryError='',retryMessage='';
  $: if(path){void load(path);}
  async function load(target:string){controller?.abort();const request=new AbortController();controller=request;fetched=null;try{const response=await fetch(resource(target),{signal:request.signal});if(response.ok){const value=await response.json();if(!request.signal.aborted)fetched=value;}}catch{/* Available row metadata remains visible. */}}
  onDestroy(()=>controller?.abort());
  $: details=media||fetched;
  const full=(value:number)=>new Date(value).toLocaleString(undefined,{dateStyle:'long',timeStyle:'short'});
  $: uploaded=entry.created||details?.created||0;
  $: created=details?.captureTime||entry.capture_time||0;
  $: width=details?.width||entry.media_width;
  $: height=details?.height||entry.media_height;
  $: duration=details?.durationMs||entry.duration_ms;
  $: mime=entry.mime||details?.mime||details?.kind||entry.preview_kind||entry.kind||'File';
  $: previewLabel=details?.status==='ready'?'Ready':details?.status==='thumbnail_ready'?'Thumbnail ready; full preview unavailable':details?.status==='processing'?'Processing':details?.status==='pending'?'Waiting to process':details?.status==='failed'||details?.status==='unsupported'?'Unavailable':details?.status?'Unavailable':'';
  async function retryPreview(){if(retrying||!path)return;retrying=true;retryError='';retryMessage='';try{const response=await fetch(resource(path.replace(/\/media$/,'/retry-preview')),{method:'POST',headers:{'X-Openbacky':'1'}});const result=await response.json();if(!response.ok)throw Error(result.error||'The preview could not be queued.');retryMessage='Preview queued.';await load(path);}catch(error){retryError=(error as Error).message;}finally{retrying=false;}}
</script>
{#if gallery}
<div class="gallery-metadata">
  <p class="format">{mime}</p>
  <p class="specifications"><span aria-label="Size">{bytes(entry.size||0)}</span>{#if width&&height}<span aria-label="Dimensions">{width} × {height}</span><span>{(width*height/1000000).toFixed(1)} MP</span>{/if}</p>
  {#if details?.codec||entry.codec}<p><span>Codec</span> {details?.codec||entry.codec}{#if duration}{' · '}{Math.round(duration/1000)} seconds{/if}</p>{/if}
  <p class="uploaded"><span>Uploaded at</span> {uploaded?full(uploaded):'Unavailable'}</p>
  {#if entry.uploader}<p class="uploader"><span>Uploaded by</span> {entry.uploader.name}{#if entry.uploader.username}<small> @{entry.uploader.username}</small>{/if}</p>{/if}
  {#if details?.libraryPath}<p class="library-path"><span>Path</span> {details.libraryPath}</p>{/if}
</div>
{:else}
<dl class="media-metadata">
  <div><dt>File name</dt><dd>{entry.name}</dd></div>
  <div><dt>Type</dt><dd>{mime}</dd></div>
  <div><dt>Size</dt><dd>{bytes(entry.size||0)}</dd></div>
  <div><dt>Uploaded at</dt><dd>{uploaded?full(uploaded):'Unavailable'}{#if uploaded}<small>{relativeTime(uploaded)}</small>{/if}</dd></div>
  {#if entry.uploader}<div><dt>Uploaded by</dt><dd>{entry.uploader.name}{#if entry.uploader.username}<small>@{entry.uploader.username}</small>{/if}</dd></div>{/if}
  {#if entry.modified||details?.modified}<div><dt>Modified</dt><dd>{full(entry.modified||details.modified)}</dd></div>{/if}
  {#if created}<div><dt>Created</dt><dd>{formatCaptureTime(created,mime==='image'||mime.startsWith('image/'),{dateStyle:'long',timeStyle:'short'})}</dd></div>{/if}
  {#if width&&height}<div><dt>Dimensions</dt><dd>{width} × {height}</dd></div>{/if}
  {#if duration}<div><dt>Duration</dt><dd>{Math.round(duration/1000)} seconds</dd></div>{/if}
  {#if details?.libraryPath}<div><dt>Path</dt><dd>{details.libraryPath}</dd></div>{/if}
  {#if details?.codec||entry.codec}<div><dt>Codec</dt><dd>{details?.codec||entry.codec}</dd></div>{/if}
  {#if details?.container||entry.container}<div><dt>Container</dt><dd>{details?.container||entry.container}</dd></div>{/if}
  {#if details?.orientation||entry.orientation}<div><dt>Orientation</dt><dd>{details?.orientation||entry.orientation}</dd></div>{/if}
  {#if previewLabel}<div class="preview-state"><dt>Preview</dt><dd>{previewLabel}{#if details?.error}<small>{details.error}</small>{/if}{#if details?.canRetryPreview&&path}<button type="button" class="secondary small" disabled={retrying} onclick={retryPreview}><RefreshCw size={14}/>{retrying?'Queuing…':'Retry preview'}</button>{/if}{#if retryError}<small class="preview-error" role="alert">{retryError}</small>{/if}{#if retryMessage}<small class="preview-success" role="status">{retryMessage}</small>{/if}</dd></div>{/if}
</dl>
{/if}
<style>
.gallery-metadata{color:var(--muted);font-size:.9rem;line-height:1.7}.gallery-metadata p{margin:4px 0}.gallery-metadata .format{color:var(--ink);font-weight:650;font-size:1rem;margin:18px 0 6px}.specifications{display:flex;flex-wrap:wrap;gap:0}.specifications span+span{border-left:1px solid var(--surface);margin-left:10px;padding-left:10px}.gallery-metadata .uploaded{margin-top:20px;font-size:.78rem}.gallery-metadata .library-path{margin-top:14px;color:var(--ink);overflow-wrap:anywhere}.gallery-metadata .library-path span{display:block;color:var(--muted);font-size:max(10.5px,.72rem)}

  .media-metadata{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,300px),1fr));gap:0;margin:0}.media-metadata>div{display:grid;grid-template-columns:minmax(90px,.7fr) minmax(0,1.3fr);gap:14px;padding:13px 0;border-bottom:1px solid var(--line)}.media-metadata>div:nth-last-child(-n+2){border-bottom-color:transparent}.media-metadata dt{color:var(--muted);font-size:.75rem}.media-metadata dd{margin:0;color:var(--ink);font-size:.8rem;font-weight:650;overflow-wrap:anywhere}.media-metadata small{display:block;margin-top:4px;color:var(--muted);font-weight:500}.preview-state button{display:flex;align-items:center;gap:6px;margin-top:9px}.media-metadata .preview-error{color:var(--danger)}.media-metadata .preview-success{color:var(--ink)}@media(max-width:700px){.media-metadata{grid-template-columns:1fr}.media-metadata>div:nth-last-child(2){border-bottom-color:var(--line)}}
</style>
