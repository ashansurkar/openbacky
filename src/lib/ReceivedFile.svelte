<script lang="ts">
 import {File,Download,Save,Eye} from '@lucide/svelte';
 import {bytes} from './api';
 import {receivedEntry,sharePerson,shareRole,shareExpiry,type ReceivedDetail} from './received';
 import MediaViewer from './MediaViewer.svelte';
 import ShareSaveCopy from './ShareSaveCopy.svelte';
 export let detail:ReceivedDetail;
 export let onClose:()=>void;
 export let onBatch:(batch:any)=>void;
 let saving=false,preview=!!detail.kind;
</script>
<section class="shared-file-summary" aria-label="Shared file"><span class="shared-file-icon" aria-hidden="true"><File size={34}/></span><h2>{detail.name}</h2><p>{bytes(detail.size)} · {shareRole(detail.permission)} · {shareExpiry(detail.expiresAt)}</p>{#if detail.person}<p class="shared-file-from">Shared by {sharePerson(detail.person)}</p>{/if}<div>{#if detail.kind}<button class="secondary" onclick={()=>preview=true}><Eye size={17}/>Preview</button>{/if}{#if detail.allowDownload}<a class="button secondary" href={'/api/received/'+detail.shareId+'/download?entry='+detail.id}><Download size={17}/>Download</a><button class="primary" onclick={()=>saving=true}><Save size={17}/>Save to Library</button>{:else if !detail.kind}<p>The owner has disabled downloads. This file type has no preview.</p>{/if}</div></section>
{#if preview&&!saving}<MediaViewer entry={receivedEntry(detail)} basePath={'/received/'+detail.shareId} query={'entry='+detail.id} allowDownload={detail.allowDownload} favouritePath={detail.kind==='image'||detail.kind==='video'?'/received/'+detail.shareId+'/favourite?entry='+detail.id:''} onSaveCopy={detail.allowDownload?()=>saving=true:undefined} {onClose}/>{/if}
{#if saving}<ShareSaveCopy shareId={detail.shareId} items={[detail]} onClose={()=>saving=false} {onBatch}/>{/if}
<style>.shared-file-summary{display:grid;justify-items:start;gap:4px;max-width:640px;padding:24px;border-radius:28px;background:var(--surface);box-shadow:0 0 0 1px var(--line)}.shared-file-icon{display:grid;place-items:center;width:64px;height:64px;border-radius:20px;background:var(--tint);color:var(--accent)}.shared-file-summary h2{margin:12px 0 0;font-size:var(--type-heading);overflow-wrap:anywhere}.shared-file-summary p{margin:0;color:var(--muted)}.shared-file-summary>div{display:flex;align-items:center;flex-wrap:wrap;gap:10px;margin-top:16px}.shared-file-summary>div :is(button,a){min-height:48px;border-radius:var(--radius-pill)}</style>
