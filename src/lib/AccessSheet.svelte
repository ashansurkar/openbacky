<script lang="ts">
  // One share-sheet design for albums, files and folders (plan "Sharing model"): the
  // list of everyone with access first, then Household, People and Link to add
  // more. Several ways can be active at once; the list shows them all. Each wrapper
  // (AlbumAccess, FileAccess, FolderAccess) supplies rows, the add panels and the calls.
  import type {Snippet} from 'svelte';
  import SharedPeople from './SharedPeople.svelte';
  import SharingTabs from './SharingTabs.svelte';
  import type {AccessRow,Role,RowAction} from './access-rows';

  type Way='household'|'external'|'link';
  let {rows,busy=false,error='',way=$bindable('household'),intro='Choose who can see it. You can use more than one way.',empty,listNotice,onWay=()=>{},onRole,onHours,onDownloads,onAction,onRevoke,household,email,link,guide}:{
    rows:AccessRow[];busy?:boolean;error?:string;way?:Way;intro?:string;empty?:string;listNotice?:Snippet;onWay?:(way:Way)=>void;
    onRole?:(row:AccessRow,role:Role)=>Promise<void>;onHours?:(row:AccessRow,hours:string)=>Promise<void>;onDownloads?:(row:AccessRow,on:boolean)=>Promise<void>;
    onAction?:(row:AccessRow,action:RowAction)=>Promise<void>;onRevoke?:(row:AccessRow)=>Promise<void>;
    household:Snippet;email:Snippet;link:Snippet;guide?:Snippet;
  }=$props();
</script>

<div class="access-sheet">
  {#if intro}<p class="access-intro">{intro}</p>{/if}
  <SharedPeople {rows} {busy} {empty} {listNotice} {onRole} {onHours} {onDownloads} {onAction} {onRevoke}/>
  <section class="access-add" aria-label="Add people">
    <h4>Add more</h4>
    <SharingTabs value={way} disabled={busy} onChange={next=>{way=next;onWay(next);}}>
      {#if way==='household'}{@render household()}{:else if way==='external'}{@render email()}{:else}{@render link()}{/if}
    </SharingTabs>
  </section>
  {#if error}<div class="error" role="alert">{error}</div>{/if}
  {#if guide&&way!=='link'}{@render guide()}{/if}
</div>

<style>
  .access-sheet{display:grid;gap:18px;min-width:0}
  .access-intro{margin:0;color:var(--muted);font-size:.9375rem;line-height:1.5}
  .access-add{display:grid;gap:10px;min-width:0}
  .access-add h4{margin:0;font-size:1rem;font-weight:650}
  .access-sheet :global(.access-panel-body){display:grid;gap:12px;min-width:0}
  .access-sheet :global(.access-panel-body>p){margin:0;color:var(--muted);font-size:.875rem;line-height:1.5}
  .access-sheet :global(.access-compose){display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));align-items:end;gap:10px;padding:14px;border-radius:20px;background:var(--bg)}
  .access-sheet :global(.access-compose>.primary){grid-column:1/-1;justify-self:start;min-height:48px}
  .access-sheet :global(.access-compose label){margin:0}
  .access-sheet :global(.role-guide){padding:12px 14px;border-radius:16px;background:var(--tint);color:var(--ink);font-size:.8125rem;line-height:1.5}
  .access-sheet :global(.role-guide strong){display:block;margin-bottom:2px}
  /* Options arrive in a short cascade; nothing waits for it before accepting a tap. */
  @media(prefers-reduced-motion:no-preference){
    .access-sheet>*{animation:access-in var(--spring-space-fast-duration,.35s) var(--spring-space-fast,ease-out) both}
    .access-sheet>:nth-child(2){animation-delay:40ms}.access-sheet>:nth-child(3){animation-delay:80ms}.access-sheet>:nth-child(n+4){animation-delay:120ms}
  }
  @keyframes access-in{from{opacity:0;transform:translateY(10px)}}
</style>
