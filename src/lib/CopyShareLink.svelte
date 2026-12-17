<script lang="ts">
  import {onDestroy,tick} from 'svelte';
  import {Check,Copy} from '@lucide/svelte';
  import {api} from './api';
  export let id:string;
  /** Where to ask for the link's address; album links use their album route so administrators can copy too. */
  export let endpoint='';
  export let getAddress:(()=>Promise<string>)|undefined=undefined;
  export let disabled=false;
  export let quiet=false;
  let pending=false,copied=false,manual='',error='',field:HTMLInputElement,alive=true,timer:ReturnType<typeof setTimeout>;
  async function copy(){
    if(pending||disabled)return;
    pending=true;error='';manual='';copied=false;clearTimeout(timer);
    try{
      const address=getAddress?getAddress():api(endpoint||'/shares/'+id+'/address','POST',{}).then(result=>location.origin+result.path);
      // Safari requires the clipboard write to start in the tap handler.
      const clipboard=navigator.clipboard;
      let written=false;
      try{
        if(clipboard?.write&&typeof ClipboardItem!=='undefined'){
          const data=address.then(url=>new Blob([url],{type:'text/plain'}));
          void data.catch(()=>{});
          await clipboard.write([new ClipboardItem({'text/plain':data})]);
        }else await clipboard.writeText(await address);
        written=true;
      }catch{/* Keep the address selectable when clipboard access is unavailable. */}
      const url=await address;
      if(!alive)return;
      if(written){copied=true;timer=setTimeout(()=>copied=false,2500);}
      else{manual=url;await tick();field?.focus();field?.select();}
    }catch(reason){error=(reason as Error).message;}
    finally{pending=false;}
  }
  onDestroy(()=>{alive=false;clearTimeout(timer);});
</script>
<div class="copy-action">
  <button type="button" class="secondary" class:collection-action={quiet} disabled={disabled||pending} onclick={copy}>
    {#if copied}<Check size={16} aria-hidden="true"/>{:else}<Copy size={16} aria-hidden="true"/>{/if}
    <span aria-live="polite">{pending?'Copying…':copied?'Copied':'Copy link'}</span>
  </button>
  {#if manual}<label>Copy this address<input type="url" name="share-address" spellcheck="false" autocomplete="off" bind:this={field} readonly value={manual} onclick={e=>e.currentTarget.select()}/></label>{/if}
  {#if error}<small role="alert">{error}</small>{/if}
</div>
<style>
  .copy-action{display:grid;gap:6px;min-width:0;justify-items:start}.copy-action button{min-height:44px;white-space:nowrap;border-radius:var(--radius-pill)}
  label,small{max-width:16rem;min-width:0;overflow-wrap:anywhere}label{font-size:.8125rem}input{width:100%;min-width:0}small{color:var(--danger)}
</style>
