<script lang="ts">
  import {onMount} from 'svelte';
  import {api} from './api';
  import {allowanceLabel} from './hosted-plans';
  import {Plus,Trash2,ToggleRight,SlidersHorizontal,Gift} from '@lucide/svelte';
  import CountRoll from './CountRoll.svelte';
  import './you-sections.css';
  import {focusDialog,trapFocus} from './dialog';
  type ConfigEntry={name:string;kind:'flag'|'variable';value:boolean|string;description:string;updated_at:number};
  let entries:ConfigEntry[]=[],drafts:Record<string,string>={},loading=true,busy='',error='',notice='';
  let kind:'flag'|'variable'='flag',name='',value='',description='',enabled=false,confirmDelete='';
  type GiftAccount={accountId:string;email:string;householdId:string;householdName:string;baseBytes:number;giftBytes:number;limitBytes:number};
  const GB=1024**3;
  let email='',recipient:GiftAccount|null=null,giftGB:number|undefined,giftBusy:''|'lookup'|'save'='',giftError='',giftNotice='';
  $: proposedBytes=recipient&&giftGB!==undefined&&Number.isSafeInteger(giftGB)&&giftGB>=0?recipient.baseBytes+giftGB*GB:null;
  function clearRecipient(){recipient=null;giftGB=undefined;giftError='';giftNotice='';}
  async function lookupGift(event:SubmitEvent){
    event.preventDefault();if(giftBusy)return;
    clearRecipient();giftBusy='lookup';
    try{
      recipient=await api('/admin/storage-gift/lookup','POST',{email:email.trim()}) as GiftAccount;
      giftGB=recipient.giftBytes/GB;
    }catch(e){giftError=(e as Error).message;}finally{giftBusy='';}
  }
  async function saveGift(event:SubmitEvent){
    event.preventDefault();if(!recipient||giftBusy)return;
    giftBusy='save';giftError='';giftNotice='';
    try{
      const {email,accountId,householdId,giftBytes:previousGiftBytes}=recipient;
      recipient=await api('/admin/storage-gift','PUT',{email,accountId,householdId,previousGiftBytes,giftGB}) as GiftAccount;
      giftGB=recipient.giftBytes/GB;
      giftNotice=`Saved. The household now has ${allowanceLabel(recipient.limitBytes)} of managed storage.`;
    }catch(e){giftError=(e as Error).message;}finally{giftBusy='';}
  }
  $: flags=entries.filter(entry=>entry.kind==='flag');
  $: variables=entries.filter(entry=>entry.kind==='variable');
  async function load(){loading=true;error='';try{entries=(await api('/admin/config')).entries;drafts=Object.fromEntries(entries.filter(entry=>entry.kind==='variable').map(entry=>[entry.name,String(entry.value)]));}catch(e){error=(e as Error).message;}finally{loading=false;}}
  onMount(()=>{void load();});
  async function run(key:string,action:()=>Promise<void>){busy=key;error='';notice='';try{await action();}catch(e){error=(e as Error).message;}finally{busy='';}}
  async function create(event:SubmitEvent){event.preventDefault();const key=name.trim().toUpperCase();if(entries.some(entry=>entry.name===key)){error='That name already exists. Edit its current entry instead.';return;}await run(key,async()=>{const result=await api('/admin/config','PUT',{name:key,kind,value:kind==='flag'?enabled:value,description:description.trim()});entries=[...entries,result.entry].sort((a,b)=>a.name.localeCompare(b.name));if(kind==='variable')drafts={...drafts,[key]:value};name='';value='';description='';enabled=false;notice=key+' saved.';});}
  async function toggle(entry:ConfigEntry){await run(entry.name,async()=>{const result=await api('/admin/config','PUT',{name:entry.name,kind:'flag',value:!entry.value,description:entry.description});entries=entries.map(item=>item.name===entry.name?result.entry:item);notice=entry.name+' updated.';});}
  async function save(entry:ConfigEntry){await run(entry.name,async()=>{const result=await api('/admin/config','PUT',{name:entry.name,kind:'variable',value:drafts[entry.name]??'',description:entry.description});entries=entries.map(item=>item.name===entry.name?result.entry:item);notice=entry.name+' saved.';});}
  async function remove(entry:ConfigEntry){await run(entry.name,async()=>{await api('/admin/config','DELETE',{name:entry.name});entries=entries.filter(item=>item.name!==entry.name);confirmDelete='';notice=entry.name+' removed.';});}
</script>

<div class="config-page you-reveal">
  <section class="config-panel" aria-labelledby="gift-title">
    <div class="config-section-heading"><span class="you-icon" aria-hidden="true"><Gift size={20}/></span><div><h2 id="gift-title">Storage gifts</h2><p>Give a household extra managed storage at no charge. The gift carries over when their plan changes.</p></div></div>
    <div class="gift-body">
      <form class="gift-row" onsubmit={lookupGift}>
        <label>Account email<input name="recipientEmail" type="email" required maxlength="254" autocomplete="off" spellcheck="false" autocapitalize="none" bind:value={email} oninput={clearRecipient} disabled={!!giftBusy}/></label>
        <button class="secondary" disabled={!!giftBusy}>{giftBusy==='lookup'?'Looking up…':'Find household'}</button>
      </form>
      {#if recipient}
        <div class="gift-details" role="status"><strong>{recipient.householdName}</strong> · {recipient.email}<p>The household has {allowanceLabel(recipient.limitBytes)} ({allowanceLabel(recipient.baseBytes)} base + {allowanceLabel(recipient.giftBytes)} gifted).</p></div>
        <form onsubmit={saveGift}>
          <div class="gift-row"><label>Total gift (GB)<input name="giftGB" type="number" min="0" step="1" inputmode="numeric" required bind:value={giftGB} oninput={()=>{giftNotice='';giftError='';}} disabled={!!giftBusy} aria-describedby="gift-help"/></label>
            <button class="primary" disabled={!!giftBusy||proposedBytes===recipient.limitBytes}>{giftBusy==='save'?'Saving…':'Save gift'}</button></div>
          <p id="gift-help">Enter 0 to remove the gift.{#if proposedBytes!==null&&proposedBytes!==recipient.limitBytes} The new allowance will be <strong>{allowanceLabel(proposedBytes)}.</strong>{/if}</p>
        </form>
      {/if}
      {#if giftError}<p class="you-error" role="alert">{giftError}</p>{/if}
      {#if giftNotice}<p class="you-note" role="status">{giftNotice}</p>{/if}
    </div>
  </section>
  <div class="config-intro"><p>Manage hosted configuration across all households. Changes here are saved in D1. Existing Worker variables continue to control the app until each setting is connected to this store.</p><p class="config-caution you-note warn">Use this page for non-secret values only. Keep credentials, tokens, and encryption keys in Worker secrets.</p></div>
  {#if error}<div class="error you-error" role="alert">{error}</div>{/if}
  {#if notice}<p class="config-notice you-note" role="status">{notice}</p>{/if}
  {#if loading}<p role="status">Loading configuration…</p>{:else}
    <section class="config-panel" aria-labelledby="flags-title"><div class="config-section-heading"><span class="you-icon" aria-hidden="true"><ToggleRight size={20}/></span><div><h2 id="flags-title">Feature flags</h2><p>Boolean switches for features that are wired to this store.</p></div><span class="you-chip quiet"><CountRoll value={flags.length}/></span></div>
      {#if flags.length}{#each flags as entry (entry.name)}<div class="config-row"><div class="config-row-copy"><strong>{entry.name}</strong>{#if entry.description}<p>{entry.description}</p>{/if}<small>Updated {new Date(entry.updated_at).toLocaleString()}</small></div><div class="config-actions"><label class="flag-switch"><input class="you-switch" type="checkbox" role="switch" checked={entry.value===true} disabled={!!busy} onchange={()=>toggle(entry)}/><span>{entry.value?'On':'Off'}</span></label><button class="config-delete" title={'Remove '+entry.name} aria-label={'Remove '+entry.name} disabled={!!busy} onclick={()=>confirmDelete=entry.name}><Trash2 size={17}/></button></div></div>{/each}{:else}<p class="config-empty">No feature flags yet.</p>{/if}
    </section>
    <section class="config-panel" aria-labelledby="variables-title"><div class="config-section-heading"><span class="you-icon" aria-hidden="true"><SlidersHorizontal size={20}/></span><div><h2 id="variables-title">Config variables</h2><p>Editable non-secret values, ready for a future runtime connection.</p></div><span class="you-chip quiet"><CountRoll value={variables.length}/></span></div>
      {#if variables.length}{#each variables as entry (entry.name)}<div class="config-row variable-row"><div class="config-row-copy"><label for={'config-'+entry.name}>{entry.name}</label>{#if entry.description}<p>{entry.description}</p>{/if}<small>Updated {new Date(entry.updated_at).toLocaleString()}</small></div><div class="variable-edit"><input id={'config-'+entry.name} type="text" maxlength="2048" autocomplete="off" value={drafts[entry.name]??''} oninput={event=>drafts={...drafts,[entry.name]:event.currentTarget.value}} disabled={!!busy}/><button class="secondary small" disabled={!!busy||drafts[entry.name]===entry.value} onclick={()=>save(entry)}>Save</button><button class="config-delete" title={'Remove '+entry.name} aria-label={'Remove '+entry.name} disabled={!!busy} onclick={()=>confirmDelete=entry.name}><Trash2 size={17}/></button></div></div>{/each}{:else}<p class="config-empty">No config variables yet.</p>{/if}
    </section>
    <section class="config-panel config-create" aria-labelledby="create-title"><div class="config-section-heading"><span class="you-icon" aria-hidden="true"><Plus size={20}/></span><div><h2 id="create-title">Add a setting</h2><p>Names use uppercase letters, numbers, and underscores.</p></div></div><form onsubmit={create}><div class="config-fields"><label>Type<select bind:value={kind}><option value="flag">Feature flag</option><option value="variable">Config variable</option></select></label><label>Name<input bind:value={name} required maxlength="64" pattern="[A-Za-z][A-Za-z0-9_]*" placeholder="FEATURE_NAME" autocomplete="off"/></label></div><label>Description <span>(optional)</span><input bind:value={description} maxlength="240" placeholder="What this setting controls" autocomplete="off"/></label>{#if kind==='flag'}<label class="new-flag"><input type="checkbox" bind:checked={enabled}/><span>Enabled</span></label>{:else}<label>Value<input bind:value maxlength="2048" autocomplete="off" placeholder="Enter a non-secret value"/></label>{/if}<button class="primary" disabled={!!busy}><Plus size={17}/>Add setting</button></form></section>
  {/if}
  {#if confirmDelete}<div class="config-confirm" role="dialog" aria-modal="true" aria-labelledby="config-confirm-title" tabindex="-1" onkeydown={event=>{if(event.key==='Escape'&&!busy)confirmDelete='';trapFocus(event);}} use:focusDialog={()=>{if(!busy)confirmDelete='';}}><div><h2 id="config-confirm-title">Remove {confirmDelete}?</h2><p>The saved value will be deleted for the entire hosted app.</p><div><button class="secondary" onclick={()=>confirmDelete=''} disabled={!!busy}>Cancel</button><button class="primary danger" onclick={()=>{const entry=entries.find(item=>item.name===confirmDelete);if(entry)void remove(entry);}} disabled={!!busy}>Remove setting</button></div></div></div>{/if}
</div>

<style>
  .gift-body{display:grid;gap:16px;padding:18px 20px}.gift-row{display:flex;align-items:end;gap:12px;flex-wrap:wrap}.gift-row label{display:grid;gap:6px;font-size:.875rem;font-weight:600;flex:1 1 16rem;max-width:28rem}.gift-row input{width:100%;min-width:0;height:48px;border:1px solid var(--control);border-radius:var(--radius-field);padding:0 14px;background:var(--surface);color:var(--ink);font:inherit}.gift-row button{min-height:44px}.gift-details{border-top:1px solid var(--line);padding-top:14px;overflow-wrap:anywhere}.gift-body p{margin:0}.gift-details p,#gift-help{color:var(--muted);font-size:.875rem;margin-top:5px}
  @media(max-width:680px){.gift-body{padding:16px}.gift-row label{flex-basis:100%;max-width:none}}
  .config-page{max-width:900px;display:grid;gap:16px;padding-bottom:40px}.config-intro{display:grid;gap:10px;color:var(--muted);line-height:1.5}.config-intro p{margin:0}.config-notice{margin:0}
  .config-panel{background:var(--surface);border:1px solid var(--line);border-radius:var(--radius-card);overflow:hidden}
  .config-section-heading{display:flex;align-items:center;gap:14px;padding:18px 20px;border-bottom:1px solid var(--line)}.config-section-heading>div{flex:1;min-width:0}.config-section-heading h2{font-size:1.125rem;font-weight:650;margin:0 0 2px}.config-section-heading p{margin:0;color:var(--muted);font-size:.875rem}
  .config-row{display:flex;justify-content:space-between;align-items:center;gap:20px;padding:14px 20px;border-bottom:1px solid var(--line)}.config-row:last-child{border-bottom:0}.config-row-copy{min-width:0;overflow-wrap:anywhere}.config-row-copy strong,.config-row-copy label{font-size:.9375rem;font-weight:650;letter-spacing:.01em}.config-row-copy p{margin:4px 0;color:var(--muted);font-size:.875rem}.config-row-copy small{display:block;margin-top:4px;color:var(--muted);font-size:.75rem}
  .config-actions,.variable-edit{display:flex;align-items:center;gap:8px}.flag-switch{display:flex;align-items:center;gap:10px;min-height:44px;white-space:nowrap;font-size:.875rem;font-weight:600}
  .config-delete{display:grid;place-items:center;width:44px;min-width:44px;height:44px;border:0;border-radius:50%;background:transparent;color:var(--danger)}.config-delete:hover:not(:disabled){background:var(--coral-wash)}.config-delete:focus-visible{outline:3px solid var(--accent);outline-offset:2px}
  .variable-row{align-items:flex-end}.variable-edit{min-width:260px;flex:1;max-width:480px}.variable-edit input{min-width:0;flex:1}.config-empty{padding:20px;margin:0;color:var(--muted)}
  .config-create form{padding:20px;display:grid;gap:16px}.config-create label{display:grid;gap:7px;font-size:.875rem;font-weight:600}.config-create label span{font-weight:400;color:var(--muted)}.config-fields{display:grid;grid-template-columns:180px 1fr;gap:16px}.config-create input:not([type=checkbox]),.config-create select,.variable-edit input{height:48px;border:1px solid var(--control);border-radius:var(--radius-field);padding:0 14px;font:inherit}.config-create .new-flag{display:flex;align-items:center;gap:12px}.config-create button{justify-self:start}
  .config-confirm{position:fixed;inset:0;z-index:1000;background:var(--overlay);display:grid;place-items:center;padding:20px}.config-confirm>div{width:min(100%,440px);padding:24px;border-radius:var(--radius-dialog);background:var(--surface);box-shadow:0 22px 80px color-mix(in srgb,var(--shade) 25%,transparent)}.config-confirm h2{margin:0 0 8px;font-size:1.375rem;font-weight:650;letter-spacing:-.015em}.config-confirm p{margin:0 0 22px;color:var(--muted)}.config-confirm>div>div{display:flex;justify-content:flex-end;gap:10px}
  @media(max-width:680px){.config-row,.variable-row{align-items:stretch;flex-direction:column}.config-actions{justify-content:space-between}.variable-edit{min-width:0;max-width:none;width:100%}.config-fields{grid-template-columns:1fr}.config-section-heading,.config-row,.config-create form{padding:16px}}
  @media(max-width:720px){.config-confirm{align-items:end;padding:0}.config-confirm>div{width:100%;max-width:none;max-height:calc(100dvh - 12px);overflow:auto;border-radius:var(--radius-sheet) var(--radius-sheet) 0 0;padding:24px 20px max(24px,env(safe-area-inset-bottom))}.config-confirm>div::before{content:'';display:block;width:38px;height:4px;margin:-12px auto 20px;border-radius:var(--radius-pill);background:var(--line)}.config-confirm>div>div button{flex:1}}
</style>
