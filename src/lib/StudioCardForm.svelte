<script lang="ts">
  import {tick} from 'svelte';
  import {Plus,X} from '@lucide/svelte';
  import {randomUuid} from './diagnostic-id';
  import type {CardLinkDraft} from './studio-card';

  let {busy,onCreate}:{busy:boolean;onCreate:(cards:CardLinkDraft[])=>Promise<void>}=$props();
  const newCard=()=>({requestId:randomUuid(),label:''});
  const newPhotographer=()=>({id:randomUuid(),name:'',cards:[newCard()]});
  let people=$state([newPhotographer()]),error=$state(''),notice=$state(''),conflict=$state(false);
  const count=$derived(people.reduce((total,person)=>total+person.cards.length,0));

  async function focus(id:string){await tick();document.getElementById(id)?.focus();}
  function addPhotographer(){
    const person=newPhotographer();people.push(person);void focus(person.id);
  }
  function addCard(index:number){
    const card=newCard();people[index].cards.push(card);void focus(card.requestId);
  }
  function removePhotographer(index:number){
    people.splice(index,1);void focus(people[Math.min(index,people.length-1)].id);
  }
  function removeCard(person:number,index:number){
    const cards=people[person].cards;cards.splice(index,1);
    void focus(cards[Math.min(index,cards.length-1)].requestId);
  }
  async function submit(event:SubmitEvent){
    event.preventDefault();if(busy)return;
    error='';notice='';conflict=false;
    const drafts=people.flatMap(person=>person.cards.map(card=>({...card,photographer:person.name.trim(),label:card.label.trim()})));
    try{
      await onCreate(drafts);
      people=[newPhotographer()];
      notice=drafts.length===1?'Private card link created.':`${drafts.length} private card links created.`;
    }catch(reason){
      const status=(reason as {status?:number}).status;
      conflict=status===409;
      error=status===413?'This group is too large. Create fewer links at once.':(reason as Error).message;
    }
  }
</script>

<form onsubmit={submit} aria-label="Create photographer handoffs">
  {#each people as person,i (person.id)}
    <fieldset disabled={busy} aria-label={'Photographer '+(i+1)}>
      <div class="field">
        <label for={person.id}>Photographer</label>
        <div class="input-row">
          <input id={person.id} name="photographer" autocomplete="off" required maxlength="100" pattern={'.*\\S.*'} bind:value={person.name}/>
          {#if people.length>1}<button class="icon-button remove" type="button" aria-label={'Remove photographer '+(person.name||i+1)} onclick={()=>removePhotographer(i)}><X size={17} aria-hidden="true"/></button>{/if}
        </div>
      </div>
      {#each person.cards as card,j (card.requestId)}
        <div class="field">
          <label for={card.requestId}>Card label</label>
          <div class="input-row">
            <input id={card.requestId} name="cardLabel" autocomplete="off" required maxlength="100" placeholder="Camera A · Card 1" pattern={'.*\\S.*'} bind:value={card.label}/>
            {#if person.cards.length>1}<button class="icon-button remove" type="button" aria-label={'Remove card '+(card.label||j+1)} onclick={()=>removeCard(i,j)}><X size={17} aria-hidden="true"/></button>{/if}
          </div>
        </div>
      {/each}
      <button type="button" class="add-card" onclick={()=>addCard(i)}><Plus size={16} aria-hidden="true"/>Add another card</button>
    </fieldset>
  {/each}
  <div class="actions">
    <button type="button" class="secondary" disabled={busy} onclick={addPhotographer}><Plus size={16} aria-hidden="true"/>Add photographer</button>
    <button type="submit" class="primary" disabled={busy}>{count===1?'Create private card link':`Create ${count} private links`}</button>
  </div>
  {#if error}<p class="error" role="alert">{error}</p>{/if}
  {#if conflict}<button type="button" class="secondary" onclick={()=>{people=[newPhotographer()];conflict=false;error='';void focus(people[0].id);}}>Clear draft and start again</button>{/if}
  {#if notice}<p role="status">{notice}</p>{/if}
</form>

<style>
  form,fieldset,.field{display:grid;gap:.65rem;min-width:0}
  fieldset{margin:0;padding:0;border:0}
  fieldset+fieldset{border-top:1px solid var(--line);padding-top:.9rem}
  .field{gap:.3rem}
  .input-row,.actions,.add-card{display:flex;align-items:center;gap:.4rem}
  .input-row input{min-width:0;width:100%}
  .remove{flex:none}
  .add-card{justify-self:start;min-height:2.75rem;color:var(--accent);font-weight:600}
  .actions{gap:.65rem;flex-wrap:wrap}
  .actions button{display:inline-flex;align-items:center;gap:.35rem}
  p{margin:0}
</style>
