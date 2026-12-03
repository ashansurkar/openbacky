<script lang="ts">
 import {Users,LockKeyhole} from '@lucide/svelte';
 import {sharePerson,shareRole,shareExpiry,type ReceivedDetail} from './received';
 // Also used for a folder shared with you inside Files, where the expiry may be unknown.
 export let detail:Pick<ReceivedDetail,'type'|'person'|'permission'|'allowDownload'>&{expiresAt?:number|null};
</script>
<div class="shared-context" role="note" aria-label="Shared access">
 <Users size={18}/><div><strong>Shared by {sharePerson(detail.person)}</strong>{#if detail.person.username&&detail.person.display_name}<span>@{detail.person.username}</span>{/if}<span>{shareRole(detail.permission)}</span>{#if detail.expiresAt!==undefined}<span>{shareExpiry(detail.expiresAt)}</span>{/if}{#if !detail.allowDownload}<span class="restricted"><LockKeyhole size={13}/>Downloads and copies disabled</span>{/if}<small>{detail.type==='album'?'Originals stay in their current storage.':'Originals stay in the owner’s storage.'}</small></div>
</div>
<style>
 .shared-context{display:flex;align-items:flex-start;gap:10px;margin:8px 0 20px;padding:12px 0;border-bottom:1px solid var(--line);color:var(--muted);font-size:.78rem}.shared-context>:global(svg){flex-shrink:0;margin-top:2px}.shared-context>div{display:flex;align-items:center;flex-wrap:wrap;gap:6px 14px;min-width:0}.shared-context strong{color:var(--ink);overflow-wrap:anywhere}.shared-context small{flex-basis:100%;font-size:.75rem}.restricted{display:inline-flex;align-items:center;gap:5px}
</style>
