<script lang="ts">
 import {onMount,tick} from 'svelte';
 import {ArrowLeft,UserPlus,UserMinus} from '@lucide/svelte';
 import {api,type User} from './api';
 import RecipientPicker from './RecipientPicker.svelte';
 import RecipientIdentity from './RecipientIdentity.svelte';
 import {recipientCandidates,type RecipientCandidate} from './recipient-picker';
 export let embedded=false;
 export let onDone:()=>void=()=>{};
 /** The contacts route shows the title in its own arched header. */
 export let heading=true;
 let removedContact:RecipientCandidate|null=null,user:User|null=null,contacts:RecipientCandidate[]=[],selected:RecipientCandidate|null=null;
 let authenticating=true,listLoading=false,loaded=false,busy=false,authError='',listError='',actionError='',message='',revision=0,listVersion=0;
 let picker:RecipientPicker,undoButton:HTMLButtonElement;
 async function load(){const request=++listVersion;listLoading=true;listError='';try{const next=recipientCandidates(await api('/recipients?scope=contacts'));if(request!==listVersion)return;contacts=next;loaded=true;}catch(reason){if(request===listVersion)listError=(reason as Error).message;}finally{if(request===listVersion)listLoading=false;}}
 async function change(person:RecipientCandidate,remove=false){listVersion++;listLoading=false;busy=true;actionError='';message='';try{
 // Accounts and email-only contacts are one list with the same remove and undo.
 if(person.kind==='guest')await api(remove?'/contacts?email='+encodeURIComponent(person.email||''):'/contacts',remove?'DELETE':'POST',remove?{}:{email:person.email});
 else await api(remove?'/contacts/'+person.id:'/contacts',remove?'DELETE':'POST',remove?{}:{recipientId:person.id});contacts=remove?contacts.filter(contact=>contact.id!==person.id):[...contacts.filter(contact=>contact.id!==person.id),person];selected=null;removedContact=remove?person:null;message=remove?'Contact removed. Their existing access is unchanged.':'Contact added.';await load();revision++;}catch(reason){actionError=(reason as Error).message;}finally{busy=false;await tick();if(message){if(remove)undoButton?.focus();else picker?.focusSearch();}}}
 async function start(){authenticating=true;authError='';try{user=(await api('/auth/status')).user;if(user)await load();}catch(reason){authError=(reason as Error).message;}finally{authenticating=false;}}
 onMount(()=>{void start();return()=>{listVersion++;};});
</script>
<div class="contacts-content" class:embedded>
 {#if embedded}<button class="secondary back-to-sharing" type="button" disabled={busy} onclick={onDone}><ArrowLeft size={18} aria-hidden="true"/>Back to sharing</button>{/if}
 {#if heading}<header><svelte:element this={embedded?'h2':'h1'}>Contacts</svelte:element><p>Save people for your next share. Previous recipients appear here automatically.</p></header>{/if}
 {#if authError}<p class="error" role="alert">{authError}</p><button class="secondary" disabled={authenticating||busy} onclick={start}>Try again</button>{/if}
 {#if actionError}<p class="error" role="alert">{actionError}</p>{/if}
 {#if message}<div class="status" role="status">{message}{#if removedContact}<button type="button" class="secondary small" bind:this={undoButton} disabled={busy} onclick={()=>removedContact&&change(removedContact)}>Undo</button>{/if}</div>{/if}
 {#if authenticating}<p role="status">Loading contacts…</p>{:else if !authError&&!user}<p>Sign in to manage your personal contacts.</p><a class="primary button" href="/login">Sign in</a>{:else if user}
 <section class="find-contact" aria-labelledby="find-contact-title"><h2 id="find-contact-title">Add a contact</h2>
 {#key revision}<RecipientPicker savedContacts={loaded?contacts:null} bind:this={picker} manageContacts={false} collapseSelection={false} allowGuests={false} showSaved={false} disabled={busy} unavailable={person=>contacts.some(contact=>contact.id===person.id)?'Already in your contacts':''} onSelection={person=>selected=person}/>{/key}
 <button type="button" class="primary" disabled={busy||!selected} onclick={()=>selected&&change(selected)}><UserPlus size={18} aria-hidden="true"/>{busy?'Saving…':'Add contact'}</button>
 </section>
 <section aria-labelledby="saved-contacts-title" aria-busy={listLoading||busy}><h2 id="saved-contacts-title">Saved contacts {#if loaded}<span>{contacts.length}</span>{/if}</h2><p class="section-help">Only you can see this list. It includes people you invited by email. Removing someone leaves their existing shares intact.</p>
 {#if listError}<div class="list-error" role="alert"><p>Couldn’t load your contacts. {loaded?'Showing the last available list.':'Your saved contacts are unavailable right now.'}</p><button type="button" class="secondary" disabled={listLoading||busy} onclick={load}>Try again</button></div>{/if}
 {#if listLoading&&!loaded}<p role="status">Loading saved contacts…</p>{/if}
 {#if loaded}<ul class="contacts-list">{#each contacts as person (person.id)}<li><RecipientIdentity {person}/><button type="button" class="secondary small" disabled={busy} aria-label={'Remove '+(person.username||person.email)+' from contacts'} onclick={()=>change(person,true)}><UserMinus size={17} aria-hidden="true"/>Remove</button></li>{:else}{#if !listError}<li class="contacts-empty">No contacts yet. Find someone by @username or their complete email address.</li>{/if}{/each}</ul>{/if}
 </section>{/if}
</div>
<style>
 /* Harbour: a rounded Add card, then saved people in one white group with tinted hover rows. */
 .back-to-sharing{justify-self:start;min-height:48px;border-radius:var(--radius-pill)}.list-error{display:grid;gap:10px;margin-top:14px}.list-error p{margin:0;color:var(--danger)}.list-error button{justify-self:start}.contacts-content{display:grid;gap:24px;min-width:0}.contacts-content.embedded{gap:18px}header h1{font-size:1.875rem;font-weight:700;letter-spacing:-.025em;margin:0 0 8px}header h2{font-size:1.375rem;font-weight:650;letter-spacing:-.02em;margin:0 0 6px}header p,.section-help{color:var(--muted);line-height:1.5;margin:0}h2{font-size:1.125rem;margin:0 0 10px;font-weight:650;letter-spacing:-.01em}h2>span{display:inline-grid;place-items:center;min-width:24px;height:24px;margin-left:8px;padding:0 7px;border-radius:var(--radius-pill);background:var(--tint);color:var(--accent);font-size:.8125rem;font-weight:700;vertical-align:2px}.find-contact{display:grid;gap:14px;background:var(--surface);border:1px solid var(--line);border-radius:var(--radius-card);padding:20px}.find-contact>button{justify-self:start;min-height:48px;border-radius:var(--radius-pill)}.contacts-list{list-style:none;margin:14px 0 0;padding:6px;border:1px solid var(--line);border-radius:var(--radius-card);background:var(--surface)}.contacts-list>li{display:flex;align-items:center;gap:14px;min-height:64px;padding:8px 8px 8px 12px;border-radius:18px}.contacts-list>li:hover{background:var(--tint)}.contacts-list>li+li{margin-top:2px}.contacts-list button{min-height:44px;flex:none;border-radius:var(--radius-pill)}.contacts-empty{display:block!important;padding:20px!important;color:var(--muted);text-align:center}.contacts-empty:hover{background:transparent!important}.contacts-empty,.section-help{font-size:.875rem;color:var(--muted)}.error{color:var(--danger)}.status{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;color:var(--ink);background:var(--tint);padding:10px 10px 10px 18px;border-radius:var(--radius-card);font-weight:600}.status button{border-radius:var(--radius-pill)}@media(max-width:480px){.find-contact{padding:18px 16px}.contacts-list>li{gap:10px;flex-wrap:wrap}}
</style>
