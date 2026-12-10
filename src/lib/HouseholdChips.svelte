<script lang="ts">
 export let members:{id:string;display_name?:string|null;username?:string|null}[]=[];
 export let selected:string[]=[];
 export let disabled=false;
 export let onChange:(ids:string[])=>void=()=>{};
</script>

<div class="household-chips" role="group" aria-label="Household members">
 {#each members as member (member.id)}
  <button type="button" class:selected={selected.includes(member.id)} aria-pressed={selected.includes(member.id)} disabled={disabled} onclick={()=>onChange(selected.includes(member.id)?selected.filter(id=>id!==member.id):[...selected,member.id])}> <span><strong>{member.display_name||member.username||'Household member'}</strong>{#if member.username}<small>@{member.username}</small>{/if}</span></button>
 {/each}
</div>

<style>
 .household-chips{display:flex;flex-wrap:wrap;gap:8px;margin-top:12px}.household-chips button{min-height:44px;padding:8px 16px;border:1.5px solid var(--control);border-radius:var(--radius-pill);background:var(--surface);color:var(--ink);font-size:.875rem;text-align:left;transition:transform var(--spring-space-fast-duration) var(--spring-space-fast),background-color var(--spring-fade-fast-duration) var(--spring-fade-fast)}.household-chips button:hover:not(:disabled):not(.selected){background:var(--tint)}.household-chips button:active:not(:disabled){transform:scale(.97)}.household-chips button.selected{border-color:var(--accent);background:var(--accent);color:var(--on-accent);font-weight:650}.household-chips button:focus-visible{outline:3px solid var(--accent);outline-offset:2px}.household-chips button:disabled{opacity:.5}
 .household-chips strong,.household-chips small{display:block;overflow-wrap:anywhere}.household-chips strong{font-weight:inherit}.household-chips small{margin-top:1px;font-size:.75rem;color:var(--muted)}.household-chips button.selected small{color:inherit}
 @media(prefers-reduced-motion:reduce){.household-chips button{transition:none}.household-chips button:active:not(:disabled){transform:none}}
</style>
