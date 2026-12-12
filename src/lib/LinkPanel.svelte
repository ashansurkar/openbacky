<script lang="ts">
  // "Anyone with the link" for albums, folders and files, with one rule set (server/link-rules.ts): a
  // duration or until revoked, an optional password, downloads on unless turned off. The wrapper supplies
  // the create call; the new link is copied at once and can be sent to WhatsApp or any app.
  import {Link2} from '@lucide/svelte';
  import SelectMenu from './SelectMenu.svelte';
  import LinkActions from './LinkActions.svelte';
  import {linkDurations} from './access-rows';
  import {canOpenShareSheet,sendLink} from './send-link';
  type Options={minutes:number;password?:string;allowDownload:boolean};
  let {noun,title='',disabled=false,address=$bindable(''),shownId=$bindable(''),create,notify=()=>{}}:{
    noun:string;title?:string;disabled?:boolean;address?:string;shownId?:string;
    create:(options:Options)=>Promise<{id:string;path:string}>;notify?:(message:string)=>void;
  }=$props();
  let minutes=$state('10080'),password=$state(''),allowDownload=$state(true),working=$state(false),copiedFor=$state(''),error=$state(''),sheet=$state(false);
  // "Copied" belongs to one address; a replaced or new link starts uncopied.
  let copied=$derived(!!address&&copiedFor===address);
  $effect(()=>{void canOpenShareSheet().then(value=>sheet=value);});

  async function copy(){try{await navigator.clipboard.writeText(address);copiedFor=address;return true;}catch{error='Select and copy the link shown here.';return false;}}
  async function make(){
    if(working||disabled)return;working=true;error='';
    try{
      const result=await create({minutes:Number(minutes),...(password?{password}:{}),allowDownload});
      address=location.origin+result.path;shownId=result.id;password='';
      notify(await copy()?'Link created and copied.':'Link created. Copy it below.');
    }catch(reason){error=(reason as Error).message;}finally{working=false;}
  }
  async function send(){error='';const outcome=await sendLink(address,title||undefined);if(outcome==='copied'){copiedFor=address;notify('Link copied. Paste it into your message.');}else if(outcome==='failed')error='Select and copy the link shown here.';}
</script>

<div class="access-panel-body">
  <p>Anyone with the link can open this {noun}{allowDownload?' and save the originals':''} until it expires. Add a password when it is meant for one person.</p>
  <div class="access-compose">
    <SelectMenu label="Link expires" bind:value={minutes} options={linkDurations}/>
    <label>Password (optional)<input type="password" bind:value={password} maxlength="1024" autocomplete="new-password"/></label>
    <label class="export-choice"><input type="checkbox" bind:checked={allowDownload}/> Allow downloads</label>
    <button type="button" class="primary" disabled={disabled||working} onclick={make}><Link2 size={17}/>Create link</button>
  </div>
  {#if error}<p class="error" role="alert">{error}</p>{/if}
  {#if address}<div class="new-link">
    <label>Your link<input value={address} readonly onclick={event=>event.currentTarget.select()}/></label>
    <LinkActions {copied} {sheet} disabled={working} onCopy={copy} onSend={send}/>
  </div>{/if}
</div>

<style>
  .export-choice{display:flex!important;align-items:center;gap:10px;min-height:44px;margin:0!important;font-size:.875rem}.export-choice input{width:20px;height:20px;min-height:20px;margin:0;accent-color:var(--accent)}
  .new-link{display:grid;gap:10px;padding:14px;border-radius:20px;background:var(--bg)}.new-link label{margin:0}.new-link input{font-family:ui-monospace,SFMono-Regular,Menlo,monospace}
  .error{margin:0;color:var(--danger)}
</style>
