<script lang="ts">
 import {tick} from 'svelte';
 import {Search,X} from '@lucide/svelte';
 export let onSearch:(query:string)=>void;
 let expanded=false,query='',error='',input:HTMLInputElement,trigger:HTMLButtonElement;
 async function toggle(){expanded=!expanded;query='';error='';await tick();if(expanded)input.focus();else trigger.focus();}
 function cancel(event:KeyboardEvent){if(event.key==='Escape'&&expanded){event.preventDefault();void toggle();}}
 function submit(event:SubmitEvent){event.preventDefault();const value=query.trim();if(value.length<3){error='Enter at least 3 characters to search.';input.focus();return;}onSearch(value);}
</script>

<button bind:this={trigger} type="button" class="icon-button global-search-toggle" aria-label={expanded?'Close global search':'Open global search'} title={expanded?'Close global search':'Search library and albums'} aria-expanded={expanded} aria-controls="global-header-search" onclick={toggle}>{#if expanded}<X size={20} aria-hidden="true"/>{:else}<Search size={20} aria-hidden="true"/>{/if}</button>
<form id="global-header-search" class="global-search-form" class:expanded role="search" aria-label="Global search" onsubmit={submit} novalidate>
 <div class="global-search-field"><input bind:this={input} type="search" name="q" aria-label="Search library and albums" aria-invalid={!!error} aria-describedby={error?'global-search-error':undefined} bind:value={query} oninput={()=>error=''} onkeydown={cancel} placeholder="Search library and albums…" autocomplete="off" minlength="3" maxlength="100" enterkeyhint="search" required/><button type="submit" onkeydown={cancel} class="icon-button" aria-label="Submit global search" title="Search"><Search size={19} aria-hidden="true"/></button></div>
 {#if error}<p id="global-search-error" role="status">{error}</p>{/if}
</form>

<style>
 .global-search-toggle{display:none;flex:none}
 .global-search-form{flex:0 1 300px;min-width:180px;margin-left:auto}
 .global-search-field{display:flex;align-items:center;min-width:0;border:1px solid var(--line);border-radius:var(--radius-pill);background:var(--surface)}
 .global-search-field:focus-within{border-color:var(--accent);box-shadow:0 0 0 3px color-mix(in srgb,var(--accent) 18%,transparent)}
 .global-search-field input{min-width:0;width:100%;min-height:46px;margin:0;padding:10px 12px 10px 18px;border:0!important;background:transparent!important;box-shadow:none!important;color:var(--ink);font:inherit}
 .global-search-field input:focus-visible{outline:0}
 .global-search-field input::placeholder{color:var(--muted);opacity:1}
 .global-search-field .icon-button{flex:none;min-width:44px;min-height:46px;padding:10px;color:var(--accent)}
 .global-search-form p{margin:8px 0 0;color:var(--danger);font-size:.875rem}
 @media(max-width:1200px){.global-search-toggle{display:inline-flex;margin-left:auto;min-width:48px;min-height:48px}.global-search-form{display:none;order:10;flex-basis:100%;min-width:0;margin:0}.global-search-form.expanded{display:block}}
 @media(pointer:coarse){.global-search-field input,.global-search-field .icon-button{min-height:48px;min-width:48px}}
 @media(forced-colors:active){.global-search-field{border-color:ButtonText}.global-search-field:focus-within{outline-color:Highlight}}
</style>
