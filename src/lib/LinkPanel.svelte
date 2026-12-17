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
  type ActiveLink={id:string;expires:number;updated:number|null;protected:boolean;allow_download:number|boolean};
  let {noun,title='',disabled=false,active,resolve,update,address=$bindable(''),shownId=$bindable(''),create,notify=()=>{}}:{
    update?:(id:string,settings:{previousUpdated:number|null;allowDownload:boolean;minutes?:number})=>Promise<void>;
    active?:ActiveLink[];resolve?:(id:string)=>Promise<string>;
    noun:string;title?:string;disabled?:boolean;address?:string;shownId?:string;
    create:(options:Options)=>Promise<{id:string;path:string}>;notify?:(message:string)=>void;
  }=$props();
  let minutes=$state('10080'),password=$state(''),allowDownload=$state(true),working=$state(false),copiedFor=$state(''),error=$state(''),sheet=$state(false);
  let composing=$state(false),retry=$state(0),draft=$state.raw<ActiveLink|null>(null);
  const date=new Intl.DateTimeFormat(undefined,{dateStyle:'medium',timeStyle:'short'});
  const lifetime=(link:ActiveLink)=>link.expires?'Expires '+date.format(link.expires):'Until revoked';
  let current=$derived(active?.find(item=>item.id===shownId)??active?.[0]);
  let currentId=$derived(current?.id);
  // Resolve the existing address without rotating it or writing to the clipboard.
  $effect(()=>{
    if(working||!resolve)return;
    if(draft&&draft.id!==currentId){draft=null;minutes='10080';allowDownload=true;error='This link is no longer active.';}
    if(!currentId){shownId='';address='';return;}
    if(shownId===currentId&&address)return;
    let live=true;
    void retry;
    address='';error='';
    const id=currentId;
    resolve(id).then(path=>{if(live){address=location.origin+path;shownId=id;}},reason=>{if(live)error=(reason as Error).message;});
    return()=>{live=false;};
  });
  function edit(item:ActiveLink){error='';draft=item;minutes='keep';allowDownload=!!item.allow_download;}
  async function save(){
    if(working||disabled||!update||!draft||draft.id!==currentId)return;
    working=true;error='';
    try{
      await update(draft.id,{previousUpdated:draft.updated,allowDownload,...(minutes==='keep'?{}:{minutes:Number(minutes)})});
      draft=null;notify('Changes saved. Your link is unchanged.');
    }catch(reason){error=(reason as Error).message;}finally{working=false;}
  }
  function newLink(){draft=null;error='';password='';minutes='10080';allowDownload=true;composing=true;}
  // "Copied" belongs to one address; a replaced or new link starts uncopied.
  let copied=$derived(!!address&&copiedFor===address);
  $effect(()=>{void canOpenShareSheet().then(value=>sheet=value);});

  async function copy(){try{await navigator.clipboard.writeText(address);copiedFor=address;return true;}catch{error='Select and copy the link shown here.';return false;}}
  async function make(){
    if(working||disabled)return;working=true;error='';
    try{
      const result=await create({minutes:Number(minutes),...(password?{password}:{}),allowDownload});
      address=location.origin+result.path;shownId=result.id;password='';composing=false;
      notify(await copy()?'Link created and copied.':'Link created. Copy it below.');
    }catch(reason){error=(reason as Error).message;}finally{working=false;}
  }
  async function send(){error='';const outcome=await sendLink(address,title||undefined);if(outcome==='copied'){copiedFor=address;notify('Link copied. Paste it into your message.');}else if(outcome==='failed')error='Select and copy the link shown here.';}
</script>

<div class="access-panel-body">
  {#if current&&!composing}
    {#if draft&&current.id===draft.id}
      <p>{lifetime(draft)}. The address{draft.protected?' and password stay':' stays'} the same.</p>
      <div class="access-compose">
        <SelectMenu label="Link expires" bind:value={minutes} options={[{value:'keep',label:'Keep current expiry'},...linkDurations]} disabled={working||disabled}/>
        <label class="export-choice"><input type="checkbox" bind:checked={allowDownload} disabled={working||disabled}/> Allow downloads</label>
        <button type="button" class="secondary" disabled={working||disabled} onclick={()=>{draft=null;error='';}}>Cancel</button>
        <button type="button" class="primary" disabled={working||disabled||minutes==='keep'&&allowDownload===!!draft.allow_download} onclick={save}>Save changes</button>
      </div>
    {:else}
      {#if active&&active.length>1}
        <SelectMenu label="Active view links" value={current.id} disabled={working||disabled}
          options={active.map((item,index)=>({value:item.id,label:'Link '+(index+1)+' · '+lifetime(item)}))}
          onChange={id=>{address='';shownId=String(id);}}/>
      {/if}
      <p>{current.protected?'Password protected':'Anyone with the link'} · {current.allow_download?'Downloads allowed':'View only'} · {lifetime(current)}</p>
      {#if !address&&!error}<p role="status">Loading link…</p>{/if}
      {#if !address&&error}<button type="button" class="secondary" onclick={()=>retry++}>Try again</button>{/if}
    {/if}
  {:else}
    {#if current}<p>Existing links will keep working.</p>{/if}
    <p>Anyone with the link can open this {noun}{allowDownload?' and save the originals':''} until it expires. Add a password when it is meant for one person.</p>
    <div class="access-compose">
      <SelectMenu label="Link expires" bind:value={minutes} options={linkDurations}/>
      <label>Password (optional)<input type="password" bind:value={password} maxlength="1024" autocomplete="new-password"/></label>
      <label class="export-choice"><input type="checkbox" bind:checked={allowDownload}/> Allow downloads</label>
      {#if current}<button type="button" class="secondary" disabled={disabled||working} onclick={()=>{composing=false;error='';password='';}}>Cancel</button>{/if}
      <button type="button" class="primary" disabled={disabled||working} onclick={make}><Link2 size={17}/>Create link</button>
    </div>
  {/if}
  {#if error}<p class="error" role="alert">{error}</p>{/if}
  {#if address&&!composing&&(!active||current?.id===shownId)}<div class="new-link">
    <label>Your link<input value={address} readonly onclick={event=>event.currentTarget.select()}/></label>
    <LinkActions {copied} {sheet} disabled={working} onCopy={copy} onSend={send}/>
  </div>{/if}
  {#if current&&!composing&&draft?.id!==current.id}
    <div class="link-actions">
      {#if update}<button type="button" class="secondary" disabled={working||disabled} onclick={()=>current&&edit(current)}>Edit link</button>{/if}
      <button type="button" class="secondary" disabled={working||disabled} onclick={newLink}>Create new link</button>
    </div>
  {/if}
</div>

<style>
  .link-actions{display:flex;flex-wrap:wrap;gap:8px}
  .export-choice{display:flex!important;align-items:center;gap:10px;min-height:44px;margin:0!important;font-size:.875rem}.export-choice input{width:20px;height:20px;min-height:20px;margin:0;accent-color:var(--accent)}
  .new-link{display:grid;gap:10px;padding:14px;border-radius:20px;background:var(--bg)}.new-link label{margin:0}.new-link input{font-family:ui-monospace,SFMono-Regular,Menlo,monospace}
  .error{margin:0;color:var(--danger)}
</style>
