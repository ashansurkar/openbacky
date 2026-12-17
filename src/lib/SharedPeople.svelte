<script lang="ts">
  // The share sheet's first section: everyone with access, by any route (household,
  // account, email guest, link, or a shared folder above), each with role, expiry
  // and a separate downloads switch. Rows come from access-rows.ts; the sheet that
  // owns them makes the API calls, so every permission gate stays where it was.
  import {tick,type Snippet} from 'svelte';
  import './you-sections.css';
  import {ChevronDown,Mail,Copy,RefreshCw,Link2,FolderOpen} from '@lucide/svelte';
  import RecipientIdentity from './RecipientIdentity.svelte';
  import CopyShareLink from './CopyShareLink.svelte';
  import SelectMenu from './SelectMenu.svelte';
  import {roleLabel,rowSummary,type AccessRow,type Role,type RowAction} from './access-rows';

  let {rows=[],busy=false,empty='Only you can see this so far.',listNotice,onRole=async()=>{},onHours=async()=>{},onDownloads=async()=>{},onAction=async()=>{},onRevoke=async()=>{}}:{
    rows?:AccessRow[];busy?:boolean;empty?:string;listNotice?:Snippet;
    onRole?:(row:AccessRow,role:Role)=>Promise<void>;onHours?:(row:AccessRow,hours:string)=>Promise<void>;onDownloads?:(row:AccessRow,on:boolean)=>Promise<void>;
    onAction?:(row:AccessRow,action:RowAction)=>Promise<void>;onRevoke?:(row:AccessRow)=>Promise<void>;
  }=$props();
  let editing=$state(''),confirming=$state(''),root=$state<HTMLElement|null>(null),keepButton=$state<HTMLButtonElement|null>(null),revokeButton=$state<HTMLButtonElement|null>(null);
  const editable=(row:AccessRow)=>row.roles.length>0||row.hours!==null||row.downloadsEditable||row.actions.length>0||!!row.revoke;
  const actionLabel:Record<RowAction,string>={copy:'Copy invitation',resend:'Send invitation',renew:'Renew invitation',replace:'Replace and copy'};
  async function confirmRevoke(row:AccessRow){confirming=row.key;await tick();keepButton?.focus();}
  async function keep(){confirming='';await tick();revokeButton?.focus();}
  async function revoke(row:AccessRow){await onRevoke(row);await tick();if(!rows.some(item=>item.key===row.key)){editing='';confirming='';(root?.querySelector<HTMLButtonElement>('.edit-access')??root)?.focus();}}
</script>

<section class="shared-people" aria-label="People with access" tabindex="-1" bind:this={root}>
  <h4>People with access{#if !listNotice}{' '}<span>{rows.length}</span>{/if}</h4>
  {#if listNotice}{@render listNotice()}{:else if !rows.length}<p class="no-access">{empty}</p>{/if}
  <ul>{#each rows as row (row.key)}<li class="shared-person" class:expanded={editing===row.key} data-kind={row.kind}>
    <div class="person-heading">
      {#if row.kind==='link'}<span class="row-icon" aria-hidden="true"><Link2 size={18}/></span><span class="row-name"><strong>{row.name}</strong><small>{row.detail}</small></span>
      {:else if row.kind==='inherited'}<span class="row-icon" aria-hidden="true"><FolderOpen size={18}/></span><span class="row-name"><strong>{row.name}</strong><small>{row.detail}</small></span>
      {:else}<RecipientIdentity person={row.person} showAccountType={false}/>{/if}
      {#if row.copyLink}<CopyShareLink id={row.source.id} endpoint={row.copyEndpoint||''} disabled={busy}/>{/if}
      {#if editable(row)}<button type="button" class="edit-access" disabled={busy} aria-label={'Edit access for '+(row.person.username||row.person.email||row.name)} aria-expanded={editing===row.key} aria-controls={'access-'+row.key} onclick={()=>{editing=editing===row.key?'':row.key;confirming='';}}>{row.role?roleLabel(row.role):'Edit'}<ChevronDown size={16} aria-hidden="true"/></button>{/if}
    </div>
    <p class="access-summary">{rowSummary(row)+(row.kind==='household'?' · Household':'')}</p>
    {#if row.note}<p class="access-note">{row.note}</p>{/if}
    {#if editing===row.key}<div id={'access-'+row.key} class="access-editor" role="group" aria-label={'Access settings for '+row.name}>
      {#if row.roles.length}<div class="editor-field"><span>Access</span><SelectMenu label={'Access for '+(row.person.username||row.person.email||row.name)} value={row.role||'VIEW'} disabled={busy} options={row.roles.map(role=>({value:role,label:roleLabel(role)}))} onChange={value=>onRole(row,String(value) as Role)}/></div>{/if}
      {#if row.hours!==null}<div class="editor-field"><span>Duration</span><SelectMenu label={'Duration for '+(row.person.username||row.person.email||row.name)} value={row.hours} disabled={busy} options={row.durations} onChange={value=>onHours(row,String(value))}/></div>{/if}
      {#if row.downloadsEditable}<label class="download-switch"><input type="checkbox" checked={row.downloads} disabled={busy} onchange={event=>onDownloads(row,event.currentTarget.checked)}/><span class="you-switch-track" aria-hidden="true"></span>{row.downloadsLabel}</label>{/if}
      {#if row.actions.length}<div class="invitation-actions">{#each row.actions as action (action)}<button type="button" class="secondary" disabled={busy} aria-label={action==='replace'?'Replace and copy this link':undefined} onclick={()=>onAction(row,action)}>{#if action==='copy'||action==='replace'}<Copy size={16} aria-hidden="true"/>{:else if action==='resend'}<Mail size={16} aria-hidden="true"/>{:else}<RefreshCw size={16} aria-hidden="true"/>{/if}{actionLabel[action]}</button>{/each}</div>{/if}
      {#if row.revoke}{#if confirming===row.key}<div class="revoke-confirmation"><p>{row.kind==='link'?'Revoke this link? Its address stops working.':`Revoke access for ${row.name}? They will no longer be able to open this.`}</p><div><button type="button" class="secondary" disabled={busy} bind:this={keepButton} onclick={keep}>Keep access</button><button type="button" class="primary danger" disabled={busy} onclick={()=>revoke(row)}>{row.revoke}</button></div></div>{:else}<button type="button" class="secondary danger revoke-access" disabled={busy} bind:this={revokeButton} onclick={()=>confirmRevoke(row)}>{row.kind==='link'?row.revoke+' link':'Revoke access'}</button>{/if}{/if}
    </div>{/if}
  </li>{/each}</ul>
</section>

<style>
  .shared-people{min-width:0}
  h4{margin:0 0 6px;font-size:1rem;font-weight:650}h4 span{margin-left:6px;color:var(--muted);font-size:.875rem;font-weight:600}
  ul{display:grid;margin:0;padding:2px 14px;list-style:none;border-radius:20px;background:var(--bg)}
  .shared-person{min-width:0;padding:12px 0}.shared-person+.shared-person{border-top:1px solid var(--line)}
  .person-heading{display:flex;align-items:center;gap:12px;min-width:0}
  .row-icon{display:grid;place-items:center;flex:0 0 36px;width:36px;height:36px;border-radius:50%;background:var(--tint);color:var(--accent)}
  .row-name{min-width:0;flex:1;overflow-wrap:anywhere}.row-name strong,.row-name small{display:block}.row-name strong{font-size:.9375rem;font-weight:600}.row-name small{margin-top:2px;color:var(--muted);font-size:.8125rem}
  .edit-access{display:inline-flex;align-items:center;gap:4px;flex:none;min-height:44px;padding:0 12px;border-radius:var(--radius-pill);background:var(--tint);color:var(--accent);font-size:.875rem;font-weight:650}
  .edit-access :global(svg){transition:transform var(--spring-space-fast-duration,.35s) var(--spring-space-fast,ease-out)}
  .expanded .edit-access :global(svg){transform:rotate(180deg)}
  .access-summary,.access-note,.no-access{margin:6px 0 0 48px;color:var(--muted);font-size:.8125rem;line-height:1.45;overflow-wrap:anywhere}
  .no-access{margin:0;padding:14px 0}
  .access-editor{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px;margin:12px 0 2px;padding:14px;border-radius:16px;background:var(--surface);box-shadow:0 0 0 1px var(--line)}
  .editor-field{display:grid;gap:6px;min-width:0;font-size:.8125rem;font-weight:600;color:var(--muted)}
  .download-switch{display:flex;align-items:center;gap:12px;grid-column:1/-1;min-height:44px;margin:0;font-size:.9375rem;cursor:pointer}
  .download-switch input{position:absolute;width:1px;height:1px;opacity:0}
  .invitation-actions,.revoke-confirmation{grid-column:1/-1}.invitation-actions,.revoke-confirmation>div{display:flex;flex-wrap:wrap;gap:8px}
  .invitation-actions button,.revoke-confirmation button,.revoke-access{min-height:44px;white-space:normal}
  .revoke-access{grid-column:1/-1;justify-self:start}.revoke-confirmation p{margin:0 0 10px;font-size:.9375rem;overflow-wrap:anywhere}
  @media(max-width:480px){.access-editor{grid-template-columns:minmax(0,1fr)}.access-summary,.access-note{margin-left:0}}
  @media(prefers-reduced-motion:reduce){.edit-access :global(svg){transition:none}}
</style>
