<script lang="ts">
  import {CreditCard} from '@lucide/svelte';
  import {api} from './api';
  import {focusDialog,trapFocus} from './dialog';
  import {liveCheckoutSetting,liveScopeSetting,type PaymentsStatus} from './admin-config';

  // The Worker enforces the same order: a test household first, everyone only while live checkout is on,
  // and live checkout off before the household changes or goes.
  let {payments,onChanged,descriptions={}}:{payments:PaymentsStatus;onChanged:()=>Promise<void>;descriptions?:Record<string,string>}=$props();
  let email=$state(''),busy=$state(''),error=$state(''),notice=$state(''),confirm=$state<''|'on'|'all'>('');
  const household=$derived(payments.household);
  const householdLabel=$derived(household.kind==='household'?household.name??'A household that no longer exists':household.kind==='all'?'Everyone':'Not chosen yet');
  const mode=$derived.by(()=>{
    if(payments.environment==='live')return {tone:'live',label:'Live Paddle',text:'This Worker runs live Paddle for every household, so the rollout below doesn’t apply.'};
    if(payments.environment!=='sandbox')return {tone:'quiet',label:'Not set up',text:'Paddle isn’t configured on this Worker.'};
    if(payments.checkout.everyone==='live')return {tone:'live',label:'Live for everyone',text:'Every new household pays for real.'};
    if(payments.checkout.testHousehold==='live')return {tone:'live',label:'Live for the test household',text:`Only ${householdLabel} pays for real. Other new households use sandbox.`};
    return {tone:'sandbox',label:'Sandbox',text:'New households use test payments.'};
  });
  const canTurnOn=$derived(payments.rolloutAvailable&&payments.liveReady&&household.kind==='household'&&household.name!==null);

  async function change(key:string,action:()=>Promise<void>,done:string){
    busy=key;error='';notice='';
    try{await action();}catch(e){error=(e as Error).message;busy='';confirm='';return;}
    // The change is saved; a failed refresh must not read as a failed change.
    try{await onChanged();notice=done;}catch{notice=done+' The panel couldn’t refresh, so reload the page to see the current state.';}
    finally{busy='';confirm='';}
  }
  // A description saved earlier is kept; a fresh setting gets a plain one.
  const put=(name:string,kind:'flag'|'variable',value:boolean|string,fallback:string)=>api('/admin/config','PUT',{name,kind,value,description:name in descriptions?descriptions[name]:fallback});
  async function chooseHousehold(event:SubmitEvent){
    event.preventDefault();if(busy)return;
    await change('household',async()=>{
      const found=await api('/admin/storage-gift/lookup','POST',{email:email.trim()}) as {householdId:string;householdName:string};
      await put(liveScopeSetting,'variable',found.householdId,'Household that tries live checkout first');
      email='';
    },'Test household saved.');
  }
  const turnOn=()=>change('live',()=>put(liveCheckoutSetting,'flag',true,'Live Paddle checkout for new households'),'Live checkout is on for the test household.');
  const turnOff=()=>change('live',()=>put(liveCheckoutSetting,'flag',false,'Live Paddle checkout for new households'),'Live checkout is off. New households use sandbox.');
  const openToEveryone=()=>change('all',()=>put(liveScopeSetting,'variable','all','Household that tries live checkout first'),'Live checkout is open to every new household.');
</script>

<section class="config-panel payments" aria-labelledby="payments-title">
  <div class="config-section-heading"><span class="you-icon" aria-hidden="true"><CreditCard size={20}/></span>
    <div><h2 id="payments-title">Payments</h2><p>{mode.text}</p></div><span class="mode {mode.tone}">{mode.label}</span></div>
  {#if payments.environment==='sandbox'}
    <ol class="steps">
      <li><span class="num" class:done={payments.liveReady}>1</span><div class="step-body"><div class="step-row"><div><strong>Live Paddle setup</strong>
        <small>{payments.liveReady?'Live keys, client token and annual prices are set in the Worker.':'Set the live Paddle keys, client token and annual prices in the Worker.'}</small></div>
        <span class="you-chip" class:warn={!payments.liveReady}>{payments.liveReady?'Ready':'Missing'}</span></div></div></li>
      <li><span class="num" class:done={household.kind!=='none'}>2</span><div class="step-body"><strong>Test household</strong><small>Live checkout starts with this household only.</small>
        <p class="chosen">{householdLabel}{#if household.kind==='household'&&household.email}{' · '+household.email}{/if}</p>
        {#if payments.liveCheckout}<small>Turn live checkout off to change it.</small>
        {:else}
          <form class="choose" onsubmit={chooseHousehold}>
            <label>Account email in the household<input type="email" required maxlength="254" autocomplete="off" spellcheck="false" autocapitalize="none" bind:value={email} disabled={!!busy}/></label>
            <button class="secondary" disabled={!!busy}>{busy==='household'?'Choosing…':'Choose'}</button>
          </form>
        {/if}</div></li>
      <li><span class="num" class:done={payments.liveCheckout}>3</span><div class="step-body"><div class="step-row"><div><strong>Live checkout</strong>
        <small>{payments.liveCheckout?'On. Saved subscriptions keep their provider.':canTurnOn?'Off. New households use sandbox.':'Needs live Paddle setup and a test household.'}</small></div>
        {#if payments.liveCheckout}<button class="secondary" disabled={!!busy} onclick={turnOff}>{busy==='live'?'Turning off…':'Turn off'}</button>
        {:else}<button class="secondary warn" disabled={!!busy||!canTurnOn} onclick={()=>confirm='on'}>Turn on live checkout</button>{/if}</div></div></li>
      <li><span class="num" class:done={household.kind==='all'}>4</span><div class="step-body"><div class="step-row"><div><strong>Open to everyone</strong>
        <small>{household.kind==='all'?'Every new household gets live checkout. To go back to one household, turn live checkout off, then choose it.':'Every new household gets live checkout. Needs live checkout on first.'}</small></div>
        {#if household.kind!=='all'}<button class="secondary warn" disabled={!!busy||!payments.liveCheckout||household.kind!=='household'} onclick={()=>confirm='all'}>Open to everyone</button>{/if}</div></div></li>
    </ol>
  {/if}
  {#if payments.environment!=='sandbox'&&payments.liveCheckout}
    <div class="leftover"><p>Live checkout was left on from a sandbox rollout. Turn it off so it can’t come back on if this Worker returns to sandbox.</p>
      <button class="secondary" disabled={!!busy} onclick={turnOff}>{busy==='live'?'Turning off…':'Turn off'}</button></div>
  {/if}
  {#if error}<p class="you-error message" role="alert">{error}</p>{/if}
  {#if notice}<p class="you-note message" role="status">{notice}</p>{/if}
</section>

{#if confirm}
  <div class="payments-confirm" role="dialog" aria-modal="true" aria-labelledby="payments-confirm-title" tabindex="-1"
    onkeydown={event=>{if(event.key==='Escape'&&!busy)confirm='';trapFocus(event);}} use:focusDialog={()=>{if(!busy)confirm='';}}>
    <div>
      {#if confirm==='on'}
        <h2 id="payments-confirm-title">Turn on live checkout?</h2>
        <p>{householdLabel}’s next checkout will use real payments.</p>
        <ul><li>Other new households stay on sandbox.</li><li>Existing subscriptions are not affected.</li></ul>
      {:else}
        <h2 id="payments-confirm-title">Open live checkout to everyone?</h2>
        <p>Every new household will pay for real from now on.</p>
        <ul><li>Check the live prices and the live webhook first.</li><li>To go back to one household, turn live checkout off, then choose it.</li></ul>
      {/if}
      <div class="actions"><button class="secondary" disabled={!!busy} onclick={()=>confirm=''}>Cancel</button>
        <button class="primary" disabled={!!busy} onclick={confirm==='on'?turnOn:openToEveryone}>{busy?'Saving…':confirm==='on'?'Turn on':'Open to everyone'}</button></div>
    </div>
  </div>
{/if}

<style>
  .config-panel{background:var(--surface);border:1px solid var(--line);border-radius:var(--radius-card);overflow:hidden}
  .config-section-heading{display:flex;align-items:center;gap:14px;padding:18px 20px;border-bottom:1px solid var(--line)}
  .config-section-heading>div{flex:1;min-width:0}.config-section-heading h2{margin:0 0 2px;font-size:1.125rem;font-weight:650}.config-section-heading p{margin:0;color:var(--muted);font-size:var(--type-small)}
  .mode{flex:none;padding:3px 10px;border-radius:var(--radius-pill);font-size:.8125rem;font-weight:650;white-space:nowrap}
  .mode.sandbox{background:var(--tint);color:var(--accent)}.mode.live{background:var(--gold-wash);color:var(--gold)}.mode.quiet{background:var(--bg);color:var(--muted)}
  .steps{margin:0;padding:4px 20px;list-style:none}
  .steps li{display:flex;align-items:flex-start;gap:12px;padding:14px 0;border-top:1px solid var(--line)}.steps li:first-child{border-top:0}
  .num{display:grid;place-items:center;flex:none;width:26px;height:26px;border-radius:50%;background:var(--bg);color:var(--muted);font-size:.8125rem;font-weight:700;box-shadow:inset 0 0 0 1px var(--line)}
  .num.done{background:var(--accent);color:var(--on-accent);box-shadow:none}
  .step-body{flex:1;min-width:0}.step-body strong{display:block;font-weight:600}
  .step-body small{display:block;margin-top:1px;color:var(--muted);font-size:var(--type-small);line-height:1.45}
  .step-row{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px 12px}.step-row>div{min-width:0;flex:1 1 14rem}
  .chosen{margin:8px 0 0;padding:8px 12px;border-radius:12px;background:var(--bg);color:var(--ink);font-size:var(--type-small);font-weight:600;overflow-wrap:anywhere}
  .choose{display:flex;flex-wrap:wrap;align-items:end;gap:8px;margin-top:10px}
  .choose label{display:grid;flex:1 1 16rem;gap:6px;font-size:var(--type-small);font-weight:600}
  .choose input{width:100%;height:46px;margin:0;padding:0 14px;border:1px solid var(--control);border-radius:var(--radius-field);background:var(--surface);color:var(--ink);font:inherit}
  .warn{color:var(--gold)}
  .message{margin:0 20px 16px}
  .leftover{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:10px 16px;padding:14px 20px}.leftover p{flex:1 1 18rem;margin:0;color:var(--muted);font-size:var(--type-small)}
  .payments-confirm{position:fixed;inset:0;z-index:1000;display:grid;place-items:center;padding:20px;background:var(--overlay)}
  .payments-confirm>div{width:min(100%,440px);padding:24px;border-radius:var(--radius-dialog);background:var(--surface);box-shadow:0 20px 70px rgba(34,49,49,.12)}
  .payments-confirm h2{margin:0 0 8px;font-size:1.375rem;font-weight:650;letter-spacing:-.015em}
  .payments-confirm p,.payments-confirm ul{margin:0 0 12px;color:var(--muted)}.payments-confirm ul{padding-left:1.2em}
  .actions{display:flex;justify-content:flex-end;gap:10px;margin-top:18px}
  @media(max-width:680px){.config-section-heading,.steps{padding-left:16px;padding-right:16px}.message{margin:0 16px 14px}}
  @media(max-width:720px){.payments-confirm{align-items:end;padding:0}.payments-confirm>div{width:100%;max-width:none;border-radius:var(--radius-sheet) var(--radius-sheet) 0 0;padding:24px 20px max(24px,env(safe-area-inset-bottom))}.actions button{flex:1}}
</style>
