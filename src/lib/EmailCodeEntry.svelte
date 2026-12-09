<script lang="ts">
  import {onMount} from 'svelte';
  import {ArrowUpRight} from '@lucide/svelte';
  import WhaleLoader from './WhaleLoader.svelte';
  export let email:string;
  export let busy=false;
  export let error='';
  export let resendAt=0;
  export let onVerify:(code:string)=>Promise<void>;
  export let onResend:()=>Promise<void>;
  export let onEmail:()=>void;
  let code='',clock=Date.now(),input:HTMLInputElement,selectionStart=0,selectionEnd=0;
  const cells=Array.from({length:6});
  $: seconds=Math.max(0,Math.ceil((resendAt-clock)/1000));
  // Once a new code may be requested (60s), offer the usual fixes and another way in.
  $: waiting=resendAt>0&&seconds===0;
  $: if(error&&input)input.focus();
  function syncSelection(){selectionStart=input.selectionStart??0;selectionEnd=input.selectionEnd??selectionStart;}
  function updateCode(event:Event){
    const field=event.currentTarget as HTMLInputElement,value=field.value;
    const caret=value.slice(0,field.selectionStart??value.length).replace(/\D/g,'').length;
    code=value.replace(/\D/g,'').slice(0,6);field.value=code;
    field.setSelectionRange(Math.min(caret,code.length),Math.min(caret,code.length));syncSelection();
  }
  function selectCell(event:MouseEvent){
    if(busy)return;
    if(event.detail!==1||input.selectionStart!==input.selectionEnd){syncSelection();return;}
    const bounds=input.getBoundingClientRect(),index=Math.min(code.length,Math.max(0,Math.min(5,Math.floor((event.clientX-bounds.left)/bounds.width*6))));
    input.setSelectionRange(index,Math.min(index+1,code.length));syncSelection();
  }
  onMount(()=>{input.focus();const timer=setInterval(()=>clock=Date.now(),1000);return()=>clearInterval(timer);});
  async function submit(event:SubmitEvent){event.preventDefault();if(!busy&&/^\d{6}$/.test(code))await onVerify(code);}
</script>

<!-- Every valid address gets an email (a code, or what to do next), so this is true without revealing whether an account exists. -->
<p class="code-destination" role="status">We sent a message to <strong translate="no">{email}</strong>. It has your code, or tells you what to do next.</p>
<form onsubmit={submit} aria-busy={busy}>
  <label><span id="email-code-label">Email code</span><span class="code-control" class:invalid={!!error} class:busy>
    <input bind:this={input} name="code" aria-labelledby="email-code-label" type="text" inputmode="numeric" autocomplete="one-time-code" autocapitalize="none" spellcheck={false} maxlength="12" pattern={'[0-9]{6}'} required value={code} oninput={updateCode} onclick={selectCell} onselect={syncSelection} onkeyup={syncSelection} readonly={busy} aria-invalid={!!error} aria-describedby={error?'email-code-error email-code-help':'email-code-help'}/>
    <span class="code-cells" aria-hidden="true">{#each cells as _,index}<span class="code-cell" class:filled={!!code[index]} class:active={index===Math.min(selectionStart,5)} class:selected={selectionEnd>selectionStart&&index>=selectionStart&&index<selectionEnd}>{code[index]||''}</span>{/each}</span>
  </span></label>
  <p id="email-code-help" class="field-help">Paste the code from your email. Keep this screen open. The code expires in 10 minutes.</p>
  {#if error}<div id="email-code-error" class="error" role="alert">{error}</div>{/if}
  <button class="primary wide" disabled={busy}>{#if busy}<WhaleLoader fullscreen={false} size={20}/>{/if}{busy?'Verifying…':'Continue'}<ArrowUpRight size={18} aria-hidden="true"/></button>
</form>
{#if waiting}<p class="code-nudge" role="note"><strong>Nothing yet?</strong> Check spam and promotions, and that the address is right.</p>{/if}
<button class="secondary wide" disabled={busy||seconds>0} onclick={()=>void onResend()}>{seconds>0?`Send a new code in ${seconds}s`:'Send a new code'}</button>
{#if waiting}<slot name="alternative"/>{/if}
<button class="secondary wide" disabled={busy} onclick={onEmail}>Use another email</button>

<style>
  .code-destination{overflow-wrap:anywhere;line-height:1.5;margin:10px 0 20px;color:var(--muted)}.code-destination strong{color:var(--ink);font-weight:600}.field-help{margin-bottom:20px}
  .code-nudge{margin:16px 0 0;padding:12px 14px;border-radius:var(--radius-well);background:var(--tint);color:var(--ink);line-height:1.45}
  .code-control{position:relative;display:block;direction:ltr;isolation:isolate}
  .code-control input{position:absolute;inset:0;z-index:1;width:100%;height:100%;margin:0;padding:0;opacity:0;cursor:text;font-size:1.5rem}
  .code-cells{display:grid;grid-template-columns:repeat(6,minmax(0,1fr));gap:8px;pointer-events:none}
  /* Six harbour fields: white and rounded, the active one ringed in teal. */
  .code-cell{display:grid;place-items:center;height:60px;min-width:0;border:1px solid var(--control);border-radius:var(--radius-field);background:var(--surface);color:var(--ink);font-size:1.75rem;font-weight:650;font-variant-numeric:tabular-nums;line-height:1;transition:border-color var(--spring-fade-fast-duration) var(--spring-fade-fast),background-color var(--spring-fade-fast-duration) var(--spring-fade-fast)}
  .code-cell.filled{border-color:var(--muted);background:var(--tint)}
  .code-control:focus-within .code-cell.active{border-color:var(--accent);background:var(--surface);box-shadow:0 0 0 3px color-mix(in srgb,var(--accent) 24%,transparent);outline:2px solid transparent}
  .code-control:focus-within .code-cell.selected{background:var(--tint);color:var(--accent)}
  .code-control.invalid .code-cell{border-color:var(--danger);background:var(--coral-wash)}
  .code-control.busy input{cursor:wait}.code-control.busy .code-cell{opacity:.6}
  @media(max-width:360px){.code-cells{gap:6px}.code-cell{height:52px}}
  @media(prefers-reduced-motion:reduce){.code-cell{transition:none}}
  @media(forced-colors:active){.code-cell{border-color:ButtonText}.code-control:focus-within .code-cell.active{border-color:Highlight;outline-color:Highlight}.code-control:focus-within .code-cell.selected{background:Highlight;color:HighlightText}.code-control.invalid .code-cell{border-style:dashed}}
</style>
