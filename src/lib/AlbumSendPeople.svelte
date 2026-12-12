<script lang="ts">
  // The people step of sharing an album from the share flow: who has access now, and adding more, one at a time.
  // Household members are listed with saved contacts; anyone else is found by @username or a complete email.
  // Adding is folded away until asked for, and people who already have access are not listed twice.
  import {onMount} from 'svelte';
  import {UserPlus} from '@lucide/svelte';
  import {api} from './api';
  import RecipientPicker from './RecipientPicker.svelte';
  import SelectMenu from './SelectMenu.svelte';
  import ShareCheck from './ShareCheck.svelte';
  import {recipientCandidates,type RecipientCandidate} from './recipient-picker';
  import {albumPeople,giveAlbumAccess,personUnavailable,roleLabel,type AlbumPerson,type AlbumRole} from './album-send';
  type Member={id:string;display_name:string|null;username:string|null};
  let {albumId,ownerId,outside,access}:{albumId:string;ownerId:string;outside:boolean;access:{grants?:any[];recipients?:any[];members?:Member[]}}=$props();
  let people=$state<AlbumPerson[]>([]),members=$state<Member[]>([]),contacts=$state<RecipientCandidate[]|null>(null);
  let choice=$state(''),chosen=$state<RecipientCandidate|null>(null),role=$state<AlbumRole>('VIEW'),revision=$state(0),busy=$state(false),error=$state(''),added=$state(''),adding=$state(false);
  let saved=$derived(contacts&&[
    ...members.map(member=>({key:'account:'+member.id,id:member.id,kind:'account' as const,hasAccount:true,household:true,display_name:member.display_name,username:member.username})),
    ...contacts.filter(contact=>!members.some(member=>member.id===contact.id)),
  ].filter(person=>person.id!==ownerId&&!people.some(existing=>existing.id===person.id)));
  const roles=[{value:'VIEW',label:'Can view'},{value:'CONTRIBUTE',label:'Can add photos'}];
  function show(next:{grants?:any[];recipients?:any[];members?:Member[]}){people=albumPeople(next);members=next.members||[];}
  async function add(){
    const person=chosen;if(!person||busy)return;busy=true;error='';added='';
    try{
      await giveAlbumAccess(albumId,{id:person.id,household:!!person.household},role);
      added=(person.display_name||person.displayName||(person.username?'@'+person.username:'')||'They')+' can now open the album.';
      // The new person shows in the list above; the picker folds away again.
      choice='';chosen=null;revision++;adding=false;
      show(await api('/albums/'+albumId+'/grants'));
    }catch(reason){error=(reason as Error).message;await api('/albums/'+albumId+'/grants').then(show).catch(()=>{});}finally{busy=false;}
  }
  onMount(()=>{show(access);void api('/recipients?scope=contacts').then(result=>contacts=recipientCandidates(result)).catch(()=>contacts=[]);});
</script>

<section class="album-people" aria-labelledby="album-people-title">
  <h2 id="album-people-title">People with access</h2>
  {#if people.length}<ul class="album-people-list" aria-label="People with access">{#each people as person (person.id)}<li><span>{person.name}</span><small>{roleLabel(person.role,person.expired)}</small></li>{/each}</ul>
  {:else}<p class="field-help">Only you can see this album so far.</p>{/if}
  {#if !adding}<button type="button" class="secondary add-people" onclick={()=>adding=true}><UserPlus size={17} aria-hidden="true"/>Add people</button>
  {:else}
  {#if saved}{#key revision}<RecipientPicker bind:value={choice} savedContacts={saved} compact emptyText="Your contacts already have access. Use @username or email to find someone else." allowGuests={false} manageContacts={false} disabled={busy} unavailable={person=>personUnavailable(person,people,{outside,ownerId})} onSelection={person=>{chosen=person;added='';error='';}}/>{/key}
  {:else}<p role="status">Loading contacts…</p>{/if}
  {/if}
  {#if chosen}<div class="album-people-add"><SelectMenu label="Access" value={role} options={roles} disabled={busy} onChange={value=>role=value as AlbumRole}/><button type="button" class="primary" disabled={busy} onclick={add}><UserPlus size={17} aria-hidden="true"/>{busy?'Adding…':'Add to album'}</button></div>{/if}
  {#if added}<ShareCheck label={added}/>{/if}
  {#if error}<p class="error" role="alert">{error}</p>{/if}
</section>

<style>
  .album-people{display:grid;gap:12px;min-width:0}.album-people h2{font-size:1.0625rem;margin:0}
  .album-people-list{list-style:none;margin:0;padding:4px 0;display:grid;border-top:1px solid var(--line)}
  .album-people-list li{display:flex;justify-content:space-between;align-items:center;gap:12px;min-height:48px;border-bottom:1px solid var(--line);overflow-wrap:anywhere}
  .album-people-list small{color:var(--muted);font-size:.875rem;flex:none}
  .album-people-add{display:flex;flex-wrap:wrap;align-items:end;gap:12px}.album-people-add button,.add-people{min-height:48px;border-radius:var(--radius-pill)}.add-people{justify-self:start}
  .error{color:var(--danger);margin:0}
</style>
