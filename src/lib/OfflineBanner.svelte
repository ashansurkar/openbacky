<script lang="ts">
 // A quiet banner while the signed-in app is offline: what it is showing and when it was saved.
 import {WifiOff} from '@lucide/svelte';
 import {offlineMessage} from './offline';
 export let snapshotAt=0;
</script>
<div class="offline-banner" role="status"><span class="offline-banner-mark"><WifiOff size={18} aria-hidden="true"/></span><p><strong>You’re offline.</strong> {offlineMessage(snapshotAt)}</p></div>
<style>
 .offline-banner{display:flex;align-items:flex-start;gap:12px;max-width:720px;margin:0 0 18px;padding:12px 16px 12px 12px;border-radius:var(--radius-card);background:var(--surface);box-shadow:0 0 0 1px var(--line)}
 .offline-banner-mark{display:grid;place-items:center;flex:none;width:36px;height:36px;border-radius:50%;background:var(--signal);color:var(--on-signal)}
 .offline-banner p{margin:0;padding-top:7px;color:var(--muted);font-size:.875rem;line-height:1.45}.offline-banner strong{color:var(--ink);font-weight:650}
</style>
