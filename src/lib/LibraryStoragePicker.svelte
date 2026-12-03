<script lang="ts">
  import {Check,ChevronDown,HardDrive} from '@lucide/svelte';

  import Dropdown from './Dropdown.svelte';

  export let open=false;
  export let connections:{id:string;name:string;files?:number}[]=[];
  export let selected='root';
  export let managedName='Local disk';
  export let managedFiles=0;
  export let totalFiles=0;
  export let onSelect:(id:string)=>void=()=>{};
  $: choices=[{id:'root',name:'All storage',files:totalFiles},{id:'',name:managedName,files:managedFiles},...connections.map(item=>({id:item.id,name:item.name,files:item.files}))];
  $: label=choices.find(item=>item.id===(selected==='all'?'root':selected))?.name||'Storage';
  function choose(id:string){open=false;onSelect(id);}
</script>

<div class="storage-picker">
  <Dropdown bind:open align="start" fill mobileSheet fitViewport label="Choose storage location" sheetTitle="Storage locations" closeLabel="Close storage picker" onClose={()=>open=false}>
    <svelte:fragment slot="trigger"><button class="storage-toggle" type="button" aria-label="Choose storage location" aria-expanded={open} title={label} onclick={()=>open=!open}><HardDrive size={17} aria-hidden="true"/><span>{label}</span><ChevronDown size={15} aria-hidden="true"/></button></svelte:fragment>
    <nav class="storage-choices" aria-label="Storage locations">{#each choices as choice (choice.id)}<button class="storage-choice" type="button" aria-label={choice.name} aria-pressed={choice.id===(selected==='all'?'root':selected)} onclick={()=>choose(choice.id)}><HardDrive size={19}/><span><strong>{choice.name}</strong><small>{choice.files===undefined?'Shared folders':choice.files+' file'+(choice.files===1?'':'s')}</small></span>{#if choice.id===(selected==='all'?'root':selected)}<Check size={18}/>{/if}</button>{/each}</nav>
  </Dropdown>
</div>

<style>
  /* The storage chip: a pill on Photos and Files that opens the same storage choices. */
  .storage-picker{min-width:0;max-width:100%}
  .storage-toggle{min-width:0;display:flex;align-items:center;gap:6px;min-height:44px;max-width:min(240px,100%);padding:9px 12px;border:1px solid var(--line);border-radius:var(--radius-pill,999px);background:var(--surface);color:var(--ink);font-size:.8rem;font-weight:600;transition:background-color var(--spring-fade-fast-duration,.15s) var(--spring-fade-fast,ease),border-color var(--spring-fade-fast-duration,.15s) var(--spring-fade-fast,ease)}
  .storage-toggle:hover{background:var(--tint);border-color:var(--tint)}
  .storage-toggle[aria-expanded="true"]{background:var(--tint);border-color:var(--accent);color:var(--accent)}
  .storage-toggle span{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.storage-toggle :global(svg){flex:none;color:var(--accent)}
  .storage-toggle:focus-visible,.storage-choice:focus-visible{outline:2px solid var(--accent);outline-offset:2px}
  .storage-choices{display:grid;width:min(300px,calc(100vw - 48px));gap:4px}.storage-choice{gap:12px!important;min-height:60px!important;padding:10px!important;white-space:normal;border-radius:var(--radius-menu,16px)!important}.storage-choice>span{flex:1;min-width:0;text-align:left}.storage-choice strong{display:block;font-size:.875rem;font-weight:650;overflow-wrap:anywhere}.storage-choice small{display:block;margin-top:4px;color:var(--muted);font-size:.75rem;font-weight:400}.storage-choice[aria-pressed="true"]{background:var(--tint)!important;color:var(--accent)!important}.storage-choice :global(svg){flex:none}.storage-choice:hover{background:var(--tint)!important}
  @media(max-width:720px){.storage-picker{flex:0 1 auto;min-width:0}.storage-choices{width:100%}}
</style>
