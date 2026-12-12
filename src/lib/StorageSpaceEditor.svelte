<script lang="ts">
  // Admin → Storage: change a household's managed space inline, from an account card or the
  // extra-space list. Opening it looks the household up fresh (the report resolves only the largest
  // households). The plan sets the base; this edits the extra space on top, in whole GB. Saving
  // asks for confirmation, and a reduction needs a reason, which is kept with the change.
  import {onMount} from 'svelte';
  import {Minus,Plus} from '@lucide/svelte';
  import {api,bytes} from './api';
  import {allowanceLabel} from './hosted-plans';
  import {relativeDay} from './admin-storage-view';
  import AppDialog from './AppDialog.svelte';
  import type {SpaceAccount} from './admin-config';
  let {email,name,onSaved,onClose}:{email:string;name:string;onSaved:(account:SpaceAccount)=>void;onClose:()=>void}=$props();

  const GB=1024**3;
  let account=$state<SpaceAccount|null>(null),loading=$state(true),error=$state(''),extraGB=$state<number|null>(null);
  let confirming=$state(false),reason=$state(''),saving=$state(false),saveError=$state(''),input=$state<HTMLInputElement>();
  const valid=$derived(typeof extraGB==='number'&&Number.isSafeInteger(extraGB)&&extraGB>=0);
  const nextGift=$derived(valid?extraGB!*GB:null);
  const changed=$derived(!!account&&nextGift!==null&&nextGift!==account.giftBytes);
  const reducing=$derived(!!account&&nextGift!==null&&nextGift<account.giftBytes);
  const nextTotal=$derived(account&&nextGift!==null?account.baseBytes+nextGift:null);
  const delta=$derived(account&&nextGift!==null?Math.abs(nextGift-account.giftBytes):0);
  // The server keeps the real floor (files, pending uploads and copies); this catches the obvious case.
  const belowUse=$derived(!!account&&nextTotal!==null&&account.usedBytes!==undefined&&nextTotal<account.usedBytes);

  async function load(){
    loading=true;error='';
    try{account=await api('/admin/storage-gift/lookup','POST',{email}) as SpaceAccount;extraGB=Math.round(account.giftBytes/GB);return true;}
    catch(e){error=(e as Error).message;return false;}
    finally{loading=false;}
  }
  onMount(()=>{void load().then(()=>input?.focus());});
  const step=(by:number)=>{extraGB=Math.max(0,(valid?extraGB!:Math.round((account?.giftBytes??0)/GB))+by);};
  function review(event:SubmitEvent){event.preventDefault();if(!changed||belowUse)return;reason='';saveError='';confirming=true;}
  async function save(){
    if(!account||!changed||saving||reducing&&!reason.trim())return;
    saving=true;saveError='';
    try{
      const saved=await api('/admin/storage-gift','PUT',{email:account.email,accountId:account.accountId,householdId:account.householdId,previousGiftBytes:account.giftBytes,giftGB:extraGB,...(reason.trim()?{note:reason.trim()}:{})}) as SpaceAccount;
      confirming=false;onSaved(saved);
    }catch(e){
      const failure=e as Error&{status?:number};
      // Someone else changed it, or the account moved: show the current values and say why.
      // If the fresh lookup fails too (say the account was disabled), drop the stale values and show why.
      if(failure.status===409){const message=failure.message;confirming=false;if(await load())error=message;else account=null;}
      else saveError=failure.message;
    }finally{saving=false;}
  }
</script>

<div class="space-editor" role="group" aria-label={'Change space for '+name}>
  {#if loading&&!account}<p class="space-status" role="status">Loading space…</p>
  {:else if !account}
    <p class="you-error" role="alert">{error||'This account’s space couldn’t load.'}</p>
    <div class="space-actions"><button type="button" class="secondary" onclick={onClose}>Close</button><button type="button" class="primary" onclick={load}>Try again</button></div>
  {:else}
    <p class="space-now"><strong>{allowanceLabel(account.limitBytes)}</strong>{' '}<span>{allowanceLabel(account.baseBytes)} plan + {allowanceLabel(account.giftBytes)} extra{account.usedBytes!==undefined?' · '+bytes(account.usedBytes)+' used':''}</span></p>
    <p class="space-scope">Applies to everyone in {account.householdName}.</p>
    {#if error}<p class="you-error" role="alert">{error}</p>{/if}
    <form onsubmit={review}>
      <label class="space-field"><span>Extra space</span>
        <span class="stepper">
          <button type="button" class="step" aria-label="1 GB less" disabled={!valid||extraGB===0} onclick={()=>step(-1)}><Minus size={18} aria-hidden="true"/></button>
          <input bind:this={input} type="number" min="0" step="1" inputmode="numeric" required bind:value={extraGB} oninput={()=>error=''} aria-describedby="space-next"/>
          <span class="unit" aria-hidden="true">GB</span>
          <button type="button" class="step" aria-label="1 GB more" onclick={()=>step(1)}><Plus size={18} aria-hidden="true"/></button>
        </span>
      </label>
      <p id="space-next" class="space-next" class:warn={belowUse} aria-live="polite">
        {#if !valid}Enter a whole number of GB, 0 or more.
        {:else if belowUse}That is less than the {bytes(account.usedBytes!)} this household uses.
        {:else if changed}New total {allowanceLabel(nextTotal!)} ({reducing?'−':'+'}{allowanceLabel(delta)})
        {:else}No change yet.{/if}
      </p>
      {#if account.lastChange}{@const last=account.lastChange}<p class="space-last">Last changed {relativeDay(last.changed)}: extra space {allowanceLabel(last.previousBytes)} → {allowanceLabel(last.bytes)}{#if last.note}. Reason: {last.note}{/if}</p>{/if}
      <div class="space-actions"><button type="button" class="secondary" onclick={onClose}>Cancel</button><button class="primary" disabled={!changed||belowUse||loading}>Review change</button></div>
    </form>
  {/if}
</div>

{#if account&&confirming&&nextTotal!==null}
  <AppDialog open role="alertdialog" labelledBy="space-confirm-title" className="space-confirm" dismissable={!saving} onOpenChange={open=>{if(!open&&!saving)confirming=false;}} onCloseAutoFocus={event=>{event.preventDefault();input?.focus();}}>
    <h2 id="space-confirm-title">{reducing?'Reduce '+account.householdName+' by '+allowanceLabel(delta)+'?':'Give '+account.householdName+' '+allowanceLabel(delta)+' more?'}</h2>
    <p>Managed space goes from <strong>{allowanceLabel(account.limitBytes)}</strong> to <strong>{allowanceLabel(nextTotal)}</strong> for everyone in the household.</p>
    {#if reducing}
      <label class="space-reason"><span>Reason</span><textarea bind:value={reason} maxlength="500" rows="3" required placeholder="Why this household gets less space" aria-describedby="space-reason-help"></textarea></label>
      <p id="space-reason-help" class="space-help">Required. It is kept with the change and shown next time.</p>
    {/if}
    {#if saveError}<p class="error" role="alert">{saveError}</p>{/if}
    <div class="modal-actions"><button class="secondary" disabled={saving} onclick={()=>confirming=false}>Cancel</button>
      <button class="primary" class:danger={reducing} disabled={saving||reducing&&!reason.trim()} onclick={save}>{saving?'Saving…':reducing?'Reduce space':'Add space'}</button></div>
  </AppDialog>
{/if}

<style>
  .space-editor{display:grid;gap:10px;margin-top:10px;padding:14px 16px;border-radius:var(--radius-field);background:var(--tint)}
  .space-editor p{margin:0}
  .space-status,.space-scope,.space-last,.space-next,.space-help{color:var(--muted);font-size:var(--type-small);line-height:1.45}
  .space-now{color:var(--muted);font-size:var(--type-small);font-variant-numeric:tabular-nums}.space-now strong{color:var(--ink);font-size:1.125rem;font-weight:700}
  .space-last{overflow-wrap:anywhere}
  .space-next{font-variant-numeric:tabular-nums}.space-next.warn{color:var(--danger);font-weight:600}
  form{display:grid;gap:8px}
  .space-field{display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px 16px;margin:0;font-weight:600;color:var(--ink)}
  .stepper{display:inline-flex;align-items:center;gap:4px;padding:2px;border-radius:var(--radius-pill);background:var(--surface);box-shadow:0 0 0 1px var(--line)}
  .stepper:focus-within{box-shadow:0 0 0 2px var(--accent)}
  .step{display:grid;place-items:center;width:44px;min-width:44px;height:44px;min-height:44px;padding:0;border:0;border-radius:50%;background:transparent;color:var(--ink)}
  .step:hover:not(:disabled){background:var(--surface-raised)}.step:disabled{opacity:.4}
  .stepper input{width:4.5ch;min-width:0;min-height:44px;height:44px;margin:0;padding:0;border:0!important;background:transparent!important;box-shadow:none!important;outline:0;color:var(--ink);font:inherit;font-weight:700;font-variant-numeric:tabular-nums;text-align:right;-moz-appearance:textfield;appearance:textfield}
  .stepper input::-webkit-inner-spin-button,.stepper input::-webkit-outer-spin-button{margin:0;-webkit-appearance:none}
  .unit{padding-right:4px;color:var(--muted);font-weight:600}
  .space-actions{display:flex;justify-content:flex-end;flex-wrap:wrap;gap:8px}.space-actions button{min-height:44px}
  .space-reason{display:grid;gap:6px;margin:4px 0 0;font-weight:600}
  .space-reason textarea{width:100%;min-height:88px;padding:10px 12px;border:1px solid var(--control);border-radius:var(--radius-field);background:var(--surface);color:var(--ink);font:inherit;resize:vertical}
  .space-help{margin:4px 0 0}
  @media(max-width:520px){.space-editor{padding:12px}.space-actions button{flex:1}}
</style>
