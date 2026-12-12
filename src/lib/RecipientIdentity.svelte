<script lang="ts">
 import type {RecipientCandidate} from './recipient-picker';
 export let person:RecipientCandidate;
 export let showAccountType=true;
 /** One line: the name and @username, for long pick lists. */
 export let compact=false;
 $: name=person.display_name||person.displayName||person.username||person.email||'openBacky account';
 $: initials=name.split(/\s+/).slice(0,2).map(part=>part[0]).join('').toUpperCase();
</script>
{#if compact}<span class="recipient-identity compact"><span class="recipient-avatar" aria-hidden="true"><span>{initials}</span>{#if person.avatar_path}<img src={person.avatar_path} alt="" width="28" height="28" loading="lazy" onerror={event=>event.currentTarget.remove()}/>{/if}</span><span class="recipient-line"><strong>{name}</strong>{#if person.username&&person.username!==name}{' '}<small>@{person.username}</small>{/if}</span></span>
{:else}<span class="recipient-identity"><span class="recipient-avatar" aria-hidden="true"><span>{initials}</span>{#if person.avatar_path}<img src={person.avatar_path} alt="" width="36" height="36" loading="lazy" onerror={event=>event.currentTarget.remove()}/>{/if}</span><span class="recipient-details"><strong>{name}</strong>{#if person.kind==='account'}{#if person.username||showAccountType}<small>{person.username?'@'+person.username:''}{showAccountType?(person.username?' · openBacky account':'openBacky account'):''}</small>{/if}{#if person.email}<small>{person.email}</small>{/if}{:else}<small>Email guest</small>{/if}</span></span>{/if}
<style>
 .compact .recipient-avatar{width:28px;height:28px;flex-basis:28px;font-size:.7rem}.recipient-line{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.recipient-line strong{font-size:.9375rem;font-weight:600}.recipient-line small{font-size:.8125rem;color:var(--muted)}
 .recipient-identity{display:flex;align-items:center;gap:12px;min-width:0;flex:1}.recipient-avatar{position:relative;display:grid;place-items:center;width:36px;height:36px;flex:0 0 36px;border-radius:50%;background:var(--selection);color:var(--accent);font-size:.8rem;font-weight:600;overflow:hidden}.recipient-avatar img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover}.recipient-details{min-width:0;overflow-wrap:anywhere}.recipient-details strong,.recipient-details small{display:block}.recipient-details strong{font-size:.9375rem;font-weight:600}.recipient-details small{font-size:.8125rem;color:var(--muted);margin-top:2px}
</style>
