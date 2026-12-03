<script lang="ts">
 import {WifiOff} from '@lucide/svelte';
 import {latestSnapshot,clearSnapshots} from './offline';
 import {bytes,date} from './api';
 import {relativeTime} from './media-presentation';
 export let onReconnect:()=>Promise<void>;
 let snapshot=latestSnapshot(),busy=false,error='';
 async function reconnect(){busy=true;error='';try{await onReconnect();}catch{error='The server is still unavailable. Try again when connected.';}finally{busy=false;}}
</script>
<main class="offline-snapshot"><span class="offline-mark"><img class="backy-mark" src="/icons/brand/whale-64.png" alt="" width="64" height="64"/><WifiOff size={18} aria-hidden="true"/></span><h1>You’re offline</h1>{#if snapshot}<p>Previously viewed metadata, saved {date(snapshot.saved)}. This is a dated snapshot; current access and file state will be checked when you reconnect.</p><p>File contents are not saved here. Changes cannot be made offline.</p><ul>{#each snapshot.entries as entry}<li><strong>{entry.name}</strong><span>{entry.kind==='folder'?'Folder':bytes(entry.size)} · Uploaded at {relativeTime(entry.created)}</span></li>{/each}</ul><button class="secondary" onclick={()=>{clearSnapshots();snapshot=null;}}>Clear saved metadata</button>{:else}<p>Reconnect to sign in and open your library.</p>{/if}<button class="primary" disabled={busy} onclick={reconnect}>Try reconnecting</button>{#if error}<p role="alert">{error}</p>{/if}</main>
<style>
 /* Harbour offline page: Backy in a white well with a small offline mark, then a dated list in one card. */
 .offline-snapshot{display:grid;justify-items:start;gap:4px;max-width:720px;margin:0 auto;min-height:100dvh;align-content:center;padding:calc(24px + var(--safe-top,0px)) 24px calc(24px + var(--safe-bottom,0px))}
 .offline-mark{position:relative;display:grid;place-items:center;width:84px;height:84px;border-radius:28px;background:var(--surface);box-shadow:0 0 0 1px var(--line)}.offline-mark img{width:56px;height:56px}.offline-mark :global(svg){position:absolute;right:-6px;bottom:-6px;box-sizing:content-box;padding:6px;border-radius:50%;background:var(--signal);color:var(--on-signal);box-shadow:0 0 0 3px var(--bg)}
 .offline-snapshot h1{margin:20px 0 4px;font-size:1.875rem;font-weight:700;letter-spacing:-.025em}
 .offline-snapshot p{line-height:1.6;margin:6px 0;color:var(--muted)}
 .offline-snapshot ul{width:100%;padding:6px;list-style:none;margin:16px 0;border:1px solid var(--line);border-radius:var(--radius-card);background:var(--surface)}
 .offline-snapshot li{display:flex;gap:16px;justify-content:space-between;padding:12px;border-radius:16px}.offline-snapshot li+li{border-top:1px solid var(--line);border-radius:0}
 .offline-snapshot strong{overflow-wrap:anywhere;font-weight:600}.offline-snapshot span{flex-shrink:0;color:var(--muted)}
 .offline-snapshot button{margin-top:10px;border-radius:var(--radius-pill)}
</style>
