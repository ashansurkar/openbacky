<script lang="ts">
 import {onMount} from 'svelte';
 import {X,Save} from '@lucide/svelte';
 import {api,allPages,type Connector} from './api';
 import DestinationTree,{type DestinationFolder} from './DestinationTree.svelte';
 import {rememberRecentDestination} from './upload-preference';
 import {focusDialog,trapFocus} from './dialog';
 function lockBackgroundScroll(_node:HTMLElement){const root=document.documentElement,previous=root.style.overflow;root.style.overflow='hidden';return{destroy(){root.style.overflow=previous;}};}
 export let shareId:string;
 export let items:{id:string;name:string}[];
 export let onClose:()=>void;
 export let onBatch:(batch:any)=>void=()=>{};
 let loading=true,ready=false,busy=false,error='',connectors:Connector[]=[],folders:DestinationFolder[]=[],destination='root:managed',destinationPath='',name=items.length===1?items[0].name:'';
 async function load(){loading=true;error='';try{[connectors,folders]=await Promise.all([allPages('/connectors','connectors'),allPages('/folders?connector=all','folders')]);ready=true;}catch(reason){error=(reason as Error).message;}finally{loading=false;}}
 async function save(){busy=true;error='';try{const folder=folders.find(item=>item.id===destination),location=folder?(folder.connector_id||'managed'):destination.startsWith('root:')?destination.slice(5):null;if(!location)throw Error('Choose a destination.');const result=await api('/batches','POST',{sourceShare:shareId,entryIds:items.map(item=>item.id),parent:folder?.id||null,connectorId:location==='managed'?null:location,...(items.length===1?{name:name.trim()}:{})});rememberRecentDestination(destination);onBatch(result.batch);onClose();}catch(reason){error=(reason as Error).message;}finally{busy=false;}}
 onMount(()=>void load());
</script>
<div class="modal-backdrop" use:lockBackgroundScroll role="presentation"><div class="modal destination-modal" role="dialog" tabindex="-1" aria-modal="true" aria-label="Save copies to Library" use:focusDialog={()=>{if(!busy)onClose();}} onkeydown={event=>{trapFocus(event);if(event.key==='Escape'&&!busy)onClose();}}>
 <div class="modal-title"><h2><Save size={20}/>Save {items.length===1?'a copy':items.length+' copies'} to Library</h2><button class="icon-button" disabled={busy} aria-label="Close save copies" onclick={onClose}><X size={20}/></button></div>
 <p>Independent copies stay in your Library when sharing ends. The originals stay with their owner.</p>
 {#if error}<div class="error" role="alert">{error}{#if !folders.length&&!connectors.length}<button class="secondary" onclick={load}>Try again</button>{/if}</div>{/if}
 <div class="destination-modal-body">{#if items.length===1}<label>File name<input bind:value={name} maxlength="255" disabled={busy}/></label>{/if}{#if loading}<p role="status">Loading your Library folders…</p>{:else}<DestinationTree locations={[{id:'managed',name:'openBacky storage'},...connectors.map(item=>({id:item.id,name:item.name}))]} {folders} bind:value={destination} bind:path={destinationPath}/>{/if}</div>
 <div class="modal-actions"><button class="secondary" disabled={busy} onclick={onClose}>Cancel</button><button class="primary" disabled={!ready||loading||busy||!destination||(items.length===1&&!name.trim())} onclick={save} aria-label={busy?'Saving…':'Save '+(items.length===1?'copy':'copies')} aria-describedby={destinationPath&&!busy?'save-copy-path':undefined}><span class="save-here"><span>{busy?'Saving…':'Save '+(items.length===1?'copy':'copies')}</span>{#if destinationPath&&!busy}<small id="save-copy-path">{destinationPath}</small>{/if}</span></button></div>
</div></div>
<style>.modal-title h2{display:flex;align-items:center;gap:8px;font-size:1.375rem;font-weight:650;letter-spacing:-.02em}.modal-title h2 :global(svg){color:var(--accent)}.destination-modal{border-radius:var(--radius-dialog)}.destination-modal-body>label{display:block;margin-bottom:16px}.save-here{display:grid;justify-items:center;min-width:0;line-height:1.2}.save-here small{max-width:100%;color:inherit;overflow:hidden;font-size:.75rem;font-weight:500;opacity:.88;white-space:nowrap;text-overflow:ellipsis}</style>
