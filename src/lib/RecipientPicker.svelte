<script lang="ts">
 import {onMount,onDestroy,tick} from 'svelte';
 import {api} from './api';
 import AppDialog from './AppDialog.svelte';
 import RecipientIdentity from './RecipientIdentity.svelte';
 import {recipientCandidates,isCompleteEmail,type RecipientCandidate} from './recipient-picker';
 export let value='';
 export let disabled=false;
 export let allowGuests=true;
 export let showSaved=true;
 export let collapseSelection=true;
 export let manageContacts=true;
 export let savedContacts:RecipientCandidate[]|null=null;
 export let unavailable:(person:RecipientCandidate)=>string=()=>'';
 /** One-line rows and no help paragraph, for screens where the list must stay short. */
 export let compact=false;
 /** What an empty saved list says, when the caller has already left some contacts out. */
 export let emptyText='No saved contacts yet. Search for someone to get started.';
 export let onSelection:(person:RecipientCandidate|null)=>void=()=>{};
 let query='',contacts:RecipientCandidate[]=[],results:RecipientCandidate[]=[],loading=true,searching=false,error='',guestSupported=false,version=0,disposed=false,timer:ReturnType<typeof setTimeout>|undefined;
 let selectedPerson:RecipientCandidate|null=null,searchInput:HTMLInputElement,changeButton:HTMLButtonElement,pickerRoot:HTMLDivElement,focusRequested=false,manageOpen=false,manager:any=null,managerError='',returnFocus:HTMLAnchorElement;
 $: if(!value)selectedPerson=null;
 export function focusSearch(){focusRequested=true;if(!loading){searchInput?.focus();focusRequested=false;}}
 const name='recipient-'+Math.random().toString(36).slice(2);
 $: if(savedContacts){contacts=savedContacts;loading=false;if(!query.trim())results=showSaved?contacts:[];}
 $: visible=results.filter(person=>allowGuests||person.kind==='account');
 async function choose(person:RecipientCandidate){value=person.key;selectedPerson=person;onSelection(person);await tick();if(collapseSelection){changeButton?.focus();pickerRoot.scrollIntoView({block:'start'});}}
 async function changePerson(){value='';selectedPerson=null;onSelection(null);await tick();searchInput?.focus();}
 async function manage(event:MouseEvent){if(event.ctrlKey||event.metaKey||event.shiftKey||event.altKey)return;event.preventDefault();returnFocus=event.currentTarget as HTMLAnchorElement;manageOpen=true;managerError='';try{manager=(await import('./ContactsManager.svelte')).default;}catch{managerError='Couldn’t open contacts. Close this panel and try again.';}}
 async function closeManager(){manageOpen=false;await load(true);returnFocus?.focus();}
 async function load(preserve=false){const request=++version;loading=true;error='';try{const result=await api('/recipients?scope=contacts');if(disposed||request!==version)return;contacts=recipientCandidates(result);guestSupported=!!result.guestSupported;if(!preserve)results=showSaved?contacts:[];else if(!query.trim())results=showSaved?contacts:[];}catch(reason){if(!disposed&&request===version)error=(reason as Error).message;}finally{if(!disposed&&request===version){loading=false;if(focusRequested)focusSearch();}}}
 function changed(){clearTimeout(timer);const request=++version,text=query.trim().toLowerCase();value='';selectedPerson=null;onSelection(null);error='';searching=false;
  const needle=text.replace(/^@/,'');results=text?contacts.filter(person=>[person.display_name,person.username,person.email].some(part=>part?.toLowerCase().includes(needle))):showSaved?contacts:[];
  if((text.startsWith('@')&&text.length>1)||isCompleteEmail(text)){searching=true;results=[];timer=setTimeout(()=>void search(text,request),250);}
 }
 async function search(text:string,request:number){try{const result=await api('/recipients?q='+encodeURIComponent(text));if(disposed||version!==request)return;guestSupported=!!result.guestSupported;results=recipientCandidates(result);if(allowGuests&&guestSupported&&isCompleteEmail(text)&&!results.some(person=>person.kind==='account'||person.email?.toLowerCase()===text))results=[...recipientCandidates({guestSupported:true,guests:[{email:text}]}),...results];}catch(reason){if(!disposed&&version===request){results=[];error=(reason as Error).message;}}finally{if(!disposed&&version===request)searching=false;}}
 onMount(()=>{if(!savedContacts)void load();});onDestroy(()=>{disposed=true;version++;clearTimeout(timer);});
</script>
<div class="recipient-picker" bind:this={pickerRoot}>
 {#if collapseSelection&&selectedPerson}<div class="chosen-recipient"><span class="chosen-label">Selected person</span><RecipientIdentity person={selectedPerson}/><button type="button" class="secondary small" bind:this={changeButton} disabled={disabled} onclick={changePerson}>Change person</button></div>{:else}
 <label>Find a person<input type="search" bind:this={searchInput} bind:value={query} oninput={changed} disabled={disabled||loading} maxlength="254" name="external-recipient" autocomplete="off" spellcheck={false} placeholder={compact?'Name, @username or email':'Name, @username or person@example.com…'} aria-describedby={compact?undefined:name+'-help'}/></label>
 {#if !compact}<p id={name+'-help'} class="picker-help">Search contacts by name or email. Use @username or a complete email to find someone new.</p>{/if}
 {/if}
 {#if manageContacts||(!selectedPerson&&(showSaved||query.trim()))}<div class="picker-heading">{#if !selectedPerson&&(showSaved||query.trim())}<strong>{query.trim()?'Search results':'Your contacts'}</strong>{/if}{#if manageContacts}<a href="/contacts" onclick={manage}>Manage contacts</a>{/if}</div>{/if}
 {#if loading||searching}<p role="status">{loading?'Loading contacts…':'Searching…'}</p>{/if}
 {#if error}<p class="error" role="alert">{error}</p><button type="button" class="secondary small" disabled={disabled} onclick={()=>query.trim()?changed():void load()}>Try again</button>{/if}
 {#if !selectedPerson||!collapseSelection}
 {#if visible.length}<p class="visually-hidden" role="status">{visible.length} matching {visible.length===1?'person':'people'}</p><fieldset class="recipient-options" class:compact disabled={disabled||searching}><legend class="visually-hidden">Recipient</legend>{#each visible as person (person.key)}{@const reason=unavailable(person)}<label class:selected={value===person.key}><input type="radio" {name} value={person.key} checked={value===person.key} disabled={!!reason} onchange={()=>choose(person)}/><RecipientIdentity {person} {compact}/>{#if reason}<small class="unavailable">{reason}</small>{/if}</label>{/each}</fieldset>
 {:else if !loading&&!searching&&!error&&(showSaved||query.trim())}<p class="picker-empty" role="status">{!query.trim()?emptyText:isCompleteEmail(query.trim())?'No openBacky account found for this email. Check the address or ask for their @username.':query.trim().startsWith('@')?'No usernames match. Try more characters or their complete email address.':'No saved contacts match. Use @username or a complete email to find someone new.'}</p>{/if}
 {/if}
</div>
<AppDialog className="contacts-dialog" open={manageOpen} label="Manage contacts" onOpenChange={open=>{if(!open)void closeManager();}} onCloseAutoFocus={event=>{event.preventDefault();returnFocus?.focus();}}>
 {#if manager}<svelte:component this={manager} embedded onDone={()=>void closeManager()}/>{:else}<p role={managerError?'alert':'status'}>{managerError||'Opening contacts…'}</p><button type="button" class="secondary" onclick={()=>void closeManager()}>Back to sharing</button>{/if}
</AppDialog>
<style>
 :global(.modal.contacts-dialog){position:fixed;z-index:calc(var(--layer-dialog) + 2);top:50%;left:50%;right:auto;bottom:auto;translate:-50% -50%;width:min(760px,calc(100vw - 40px));max-width:760px;max-height:calc(100dvh - 40px);overflow:auto}.chosen-recipient{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:8px 12px;align-items:center}.chosen-label{grid-column:1/-1;color:var(--muted);font-size:.8125rem}.chosen-recipient :global(.recipient-identity){min-width:0}.chosen-recipient button{min-height:44px}.recipient-picker{display:grid;gap:10px;min-width:0}.recipient-picker>label{display:grid;gap:8px;margin:0}.picker-help,.picker-empty{font-size:.875rem;color:var(--muted);margin:0;line-height:1.5}.picker-heading{display:flex;align-items:center;justify-content:space-between;gap:12px;margin-top:6px;font-size:.9375rem;flex-wrap:wrap}.picker-heading a{color:var(--accent);text-decoration:underline;text-underline-offset:3px;min-height:44px;display:inline-flex;align-items:center}.recipient-options{border:0;padding:0;margin:0;display:grid;grid-auto-rows:max-content;max-height:300px;overflow:auto;overscroll-behavior:contain}.recipient-options>label{display:grid;grid-template-columns:20px minmax(0,1fr);align-items:center;gap:8px 12px;padding:12px 8px;margin:0;min-height:60px;border-bottom:1px solid var(--line);cursor:pointer}.recipient-options>label:hover,.recipient-options>label.selected{background:var(--selection)}.recipient-options.compact>label{min-height:48px;padding:6px 8px}input[type=radio]{width:20px;height:20px;min-height:20px;flex:0 0 20px;margin:0;padding:0;accent-color:var(--accent)}.unavailable{color:var(--muted);font-size:.8125rem;grid-column:2;margin:0}.error{color:var(--danger)}.visually-hidden{position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0}
 @media(max-width:720px){:global(.modal.contacts-dialog){top:auto;left:0;right:0;bottom:0;translate:none;width:100%;max-width:none;max-height:calc(100dvh - var(--safe-top,0px));padding-bottom:max(24px,var(--safe-bottom,0px))}}
 @media(max-width:480px){.chosen-recipient{grid-template-columns:minmax(0,1fr)}.chosen-recipient button{justify-self:start}}
</style>
