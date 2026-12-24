<script lang="ts">
  import { Cloud, HardDrive, Plus, ArrowUpRight, ArrowLeft, Check, ShieldCheck, KeyRound, X, RefreshCw, FolderOpen, Unplug, ChevronRight } from '@lucide/svelte';
  import {tick} from 'svelte';
  import BusyRing from './BusyRing.svelte';
  import { api, bytes, date, type Connector } from './api';
  import {connectorProviders as providers,connectorProviderName} from './connector-providers';
  import SelectMenu from './SelectMenu.svelte';
  import CountRoll from './CountRoll.svelte';
  import './you-sections.css';
  import {focusDialog} from './dialog';
  import {directUploadCapability,markDirectUploadAvailable,markDirectUploadUnavailable,resetDirectUploadCapability} from './direct-upload-capability';
  export let connections:Connector[]=[];
  export let hosted=false;
  export let onRefresh:()=>Promise<void>;
  export let onBrowse:(id:string)=>void;
  let provider:'b2'|'aws'|'s3'|null=null, step=1, busy=false, error='', notice='', name='', accessKeyId='', secretAccessKey='', region='us-east-1', endpoint='', bucket='', prefix='openbacky/';
  let verificationToken='', buckets:{name:string;region?:string|null}[]=[], manualAllowed=false, manual=false, updated:Connector|null=null;
  let stepHeading:HTMLHeadingElement;
  async function focusStep(){await tick();stepHeading?.focus();}
  let actionBusy='', status='', disconnect:Connector|null=null, capabilityRevision=0;
  const unavailable=(id:typeof providers[number]['id'])=>hosted&&id!=='b2';
  $: providerName=provider?connectorProviderName(provider):'';
  function open(value:typeof provider,existing:Connector|null=null){provider=value;updated=existing;step=1;busy=false;error='';notice='';name=existing?.name||'';accessKeyId='';secretAccessKey='';region=existing?.region||'us-east-1';endpoint=existing?.endpoint||'';bucket=existing?.bucket||'';prefix=existing?.prefix||'openbacky/';verificationToken='';buckets=[];manual=false;}
  function close(){if(busy)return;provider=null;secretAccessKey='';accessKeyId='';verificationToken='';}
  async function verify(event:SubmitEvent){event.preventDefault();busy=true;error='';try{
    const result=await api('/connectors/verify','POST',{provider,accessKeyId,secretAccessKey,region,endpoint});
    verificationToken=result.verificationToken;buckets=result.buckets;manualAllowed=result.manualAllowed;manual=!buckets.length;notice=result.notice;
    if(!updated){prefix=result.suggestedPrefix;bucket=buckets[0]?.name||'';}
    secretAccessKey='';accessKeyId='';step=2;await focusStep();
  }catch(e){error=(e as Error).message;}finally{busy=false;}}
  function directState(id:string){capabilityRevision;return directUploadCapability(id);}
  async function testDirectUpload(connectorId:string){if(!hosted)return true;resetDirectUploadCapability(connectorId);capabilityRevision++;let test:{testToken:string;url:string}|null=null;try{
    const pending=await api('/connectors/'+connectorId+'/direct-upload-test','POST') as {testToken:string;url:string};test=pending;const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),15_000);let response:Response;
    try{response=await fetch(pending.url,{method:'PUT',headers:{'Content-Type':'application/octet-stream'},body:new Blob([new Uint8Array([0])],{type:'application/octet-stream'}),signal:controller.signal});}finally{clearTimeout(timer);}
    if(!response.ok)throw Error(`Storage returned HTTP ${response.status}.`);await api('/connectors/'+connectorId+'/direct-upload-test/confirm','POST',{testToken:pending.testToken});markDirectUploadAvailable(connectorId);capabilityRevision++;return true;
  }catch(reason){if(test?.testToken)try{await api('/connectors/'+connectorId+'/direct-upload-test/cleanup','POST',{testToken:test.testToken});}catch{/* Best-effort removal; the next check also removes the marker. */}const category=reason instanceof TypeError||(reason instanceof DOMException&&reason.name==='AbortError')?'network_or_cors':reason instanceof Error&&/^Storage returned HTTP /.test(reason.message)?'storage_http':'control_or_provider';markDirectUploadUnavailable(connectorId,category);capabilityRevision++;return false;}}
  async function save(event:SubmitEvent){event.preventDefault();busy=true;error='';try{
    const result=await api(updated?'/connectors/'+updated.id+'/credentials':'/connectors','POST',{verificationToken,name,bucket,prefix}),direct=await testDirectUpload(result.id);
    provider=null;verificationToken='';status=direct?(updated?'Credentials updated. Browser direct upload is ready.':'Storage added. Browser direct upload is ready.'):(updated?'Credentials updated. Direct browser upload is unavailable, so openBacky will use its compatible relay.':'Storage added. Direct browser upload is unavailable, so openBacky will use its compatible relay.');await onRefresh();
  }catch(e){error=(e as Error).message;}finally{busy=false;}}
  async function check(connection:Connector){actionBusy=connection.id;status='';try{await api('/connectors/'+connection.id+'/check','POST');const direct=await testDirectUpload(connection.id);status=direct?connection.name+' passed storage access and browser direct-upload checks.':connection.name+' passed storage access. Direct browser upload is unavailable, so openBacky will use its compatible relay.';}catch(e){status=(e as Error).message;}finally{await onRefresh();actionBusy='';}}
  async function cleanup(){actionBusy='cleanup';status='';try{const result=await api('/connectors/cleanup','POST');status=result.connectors.some((c:Connector)=>c.pending)?'Some cleanup is still pending. Check the affected storage location’s credentials and permissions.':'Pending file cleanup completed.';}catch(e){status=(e as Error).message;}finally{await onRefresh();actionBusy='';}}
  async function remove(){if(!disconnect)return;actionBusy=disconnect.id;try{await api('/connectors/'+disconnect.id,'DELETE');status='Storage disconnected. No existing bucket contents were changed.';disconnect=null;await onRefresh();}catch(e){status=(e as Error).message;disconnect=null;}finally{actionBusy='';}}
  function keyboard(event:KeyboardEvent){if(event.key==='Escape'){close();if(!actionBusy)disconnect=null;}if(event.key!=='Tab')return;const nodes=Array.from((event.currentTarget as HTMLElement).querySelectorAll<HTMLElement>('button:not(:disabled),input:not(:disabled),a[href]'));const first=nodes[0],last=nodes.at(-1);if(!nodes.includes(document.activeElement as HTMLElement)){event.preventDefault();(event.shiftKey?last:first)?.focus();return;}if(event.shiftKey&&document.activeElement===first){event.preventDefault();last?.focus();}else if(!event.shiftKey&&document.activeElement===last){event.preventDefault();first?.focus();}}
</script>

<div class="connectors you-reveal">
  {#if status}<div class="connector-notice you-note" role="status"><ShieldCheck size={18}/><p>{status}</p><button class="icon-button" aria-label="Dismiss" onclick={()=>status=''}><X size={16}/></button></div>{/if}
  <section class="connected-panel">
    <div class="connector-section-title"><h2>Storage locations</h2><span class="you-chip quiet"><CountRoll value={connections.length+1}/> location{connections.length?'s':''}</span></div>
    <div class="connected-row"><span class="provider-mark local"><HardDrive size={23}/></span><div class="connected-info"><h3>{hosted?'openBacky storage':'Local disk'} <span class="connection-tag">Default</span></h3><p>{hosted?'Managed storage included with your account.':'Stored on your server. Ready from day one.'}</p></div><button class="secondary small" onclick={()=>onBrowse('')}><FolderOpen size={15}/>Open files</button></div>
    {#each connections as connection}
      <article class="connected-item"><div class="connected-row"><span class={'provider-mark '+(providers.find(p=>p.id===connection.provider)?.class||'generic')}>{connection.provider==='b2'?'B2':'S3'}</span><div class="connected-info"><h3>{connection.name}<span class:attention={!!connection.last_error} class:relay={hosted&&!connection.last_error&&directState(connection.id).state==='relay'} class="connection-tag">{connection.last_error?'Needs attention':hosted&&directState(connection.id).state==='available'?'Direct uploads':hosted&&directState(connection.id).state==='relay'?'Compatible relay':hosted&&directState(connection.id).state==='testing'?'Checking upload path':'Connected'}</span></h3><p>{connection.bucket} · {bytes(connection.used,'iec')} · {connection.files} file{connection.files===1?'':'s'}</p></div><button class="secondary small" onclick={()=>onBrowse(connection.id)}><FolderOpen size={15}/>Open files</button></div>
      {#if connection.last_error}<p class="connection-error">{connection.last_error}</p>{/if}
      {#if hosted&&!connection.last_error&&['available','relay'].includes(directState(connection.id).state)}
        <div class:ready={directState(connection.id).state==='available'} class="direct-guide">
          <div class="direct-guide-heading"><strong>{directState(connection.id).state==='available'?'Direct upload is ready':'Why set up direct upload?'}</strong><span>{directState(connection.id).state==='available'?'Recommended':'Optional'}</span></div>
          <div class="direct-route" aria-label={directState(connection.id).state==='available'?'Files upload from your browser directly to storage':'Files currently pass through openBacky before reaching storage'}>
            <span>Your browser</span><i aria-hidden="true">→</i>{#if directState(connection.id).state==='relay'}<span class="relay-node">openBacky</span><i aria-hidden="true">→</i>{/if}<span>{connection.provider==='b2'?'B2':'Storage'}</span>
          </div>
          {#if directState(connection.id).state==='available'}
            <p>File data goes straight to your storage. openBacky only authorises and confirms each upload.</p>
          {:else}
            <p>Uploads still work through the compatible relay. Direct upload keeps file data out of openBacky and leaves more capacity for everyone.</p>
            <div class="direct-guide-actions">{#if connection.provider==='b2'}<a href="https://www.backblaze.com/docs/cloud-storage-cross-origin-resource-sharing-rules" target="_blank" rel="noreferrer">Set up B2 CORS<ArrowUpRight size={14}/></a>{/if}<span>Allow S3 <strong>PUT</strong> from this site, then test again.</span></div>
          {/if}
        </div>
      {/if}
      {#if connection.pending}<p class="connection-error">{connection.pending} object{connection.pending===1?'':'s'} awaiting removal from the provider. <button onclick={cleanup} disabled={!!actionBusy}>Retry cleanup</button></p>{/if}
      <div class="connection-detail"><span title={connection.prefix}>{connection.prefix}</span><small>Last checked {date(connection.checked)}</small></div>
      <div class="connection-actions"><button onclick={()=>check(connection)} disabled={!!actionBusy} aria-busy={actionBusy===connection.id||undefined}>{#if actionBusy===connection.id}<BusyRing/>{:else}<RefreshCw size={15}/>{/if}Test connection</button><button onclick={()=>open(connection.provider,connection)} disabled={!!actionBusy}><KeyRound size={15}/>Update credentials</button><button class="you-danger-action" onclick={()=>disconnect=connection} disabled={!!actionBusy}><Unplug size={15}/>Disconnect</button></div></article>
    {/each}
  </section>
  <div class="connector-section-title add-title"><div><h2>Add storage</h2><p>Bring your own storage. Keep one familiar workspace.</p></div></div>
  <div class="provider-grid">{#each providers as item}<article class:unavailable={unavailable(item.id)} class="provider-card"><span class={'provider-mark '+item.class} aria-hidden="true">{item.mark}</span><h3>{item.name}{#if unavailable(item.id)}<span class="coming-soon">Coming soon</span>{/if}</h3><p>{item.copy}</p><button class="secondary" disabled={unavailable(item.id)} aria-label={unavailable(item.id)?`${item.name} is coming soon`:`Add ${item.name} storage`} onclick={()=>open(item.id)}><Plus size={16}/>{unavailable(item.id)?'Coming soon':'Add storage'}{#if !unavailable(item.id)}<ArrowUpRight size={16}/>{/if}</button></article>{/each}</div>
  <div class="connector-footnote"><ShieldCheck size={19}/><p>Credentials are encrypted on your server. Each storage location uses its own folder prefix. Files already in the bucket stay untouched.</p></div>
</div>

{#if provider}
  <div class="modal-backdrop" role="presentation"><div class="modal connector-modal" role="dialog" aria-modal="true" aria-labelledby="connector-title" tabindex="-1" onkeydown={keyboard} use:focusDialog={close}>
    <div class="modal-title"><div><p class="eyebrow">{updated?'UPDATE STORAGE':'ADD STORAGE'}</p><h2 id="connector-title" bind:this={stepHeading} tabindex="-1" aria-describedby="storage-step-description">{providerName}</h2><span id="storage-step-description" class="visually-hidden">Step {step} of 2: {step===1?'Credentials':updated?'Verify access':'Choose a bucket'}</span></div><button class="icon-button" aria-label="Close storage setup" disabled={busy} onclick={close}><X size={20}/></button></div>
    <div class="connection-steps"><span class:current={step===1}><b>1</b>Credentials</span><ChevronRight size={15}/><span class:current={step===2}><b>2</b>{updated?'Verify access':'Choose a bucket'}</span></div>
    {#if step===1}<form onsubmit={verify} class="connector-form">
      {#if !updated}<label>Storage name<input bind:value={name} required maxlength={80} placeholder={provider==='b2'?'My Backblaze storage':provider==='aws'?'My S3 storage':'My cloud storage'}/></label>{/if}
      <div class="credential-help"><KeyRound size={18}/><p>{provider==='b2'?'Use an application key restricted to the bucket you want to connect. Account-wide and master keys are not accepted.':'Use a dedicated, restricted access key with read, write, list, and delete access to your chosen folder prefix.'}</p></div>
      <label>{provider==='b2'?'Key ID':'Access Key ID'}<input bind:value={accessKeyId} required autocomplete="off" spellcheck="false" maxlength={1024}/></label>
      <label>{provider==='b2'?'Application Key':'Secret Access Key'}<input type="password" bind:value={secretAccessKey} required autocomplete="off" maxlength={1024}/></label>
      {#if provider!=='b2'}<label>Region<input bind:value={region} required readonly={!!updated} placeholder="us-east-1" spellcheck="false"/></label>{/if}
      {#if provider==='s3'}<label>Endpoint URL<input type="url" bind:value={endpoint} required readonly={!!updated} placeholder="https://s3.example.com" spellcheck="false"/></label>{/if}
      <p class="field-help">This checks your credentials and available buckets. Nothing is saved until the next step succeeds.</p>
      {#if error}<div class="error" role="alert">{error}</div>{/if}
      <div class="modal-actions"><button type="button" class="secondary" disabled={busy} onclick={close}>Cancel</button><button class="primary" disabled={busy} aria-busy={busy||undefined}>{#if busy}<BusyRing/>{/if}Check credentials<ChevronRight size={16}/></button></div>
    </form>{:else}<form onsubmit={save} class="connector-form">
      <div class="credential-help"><ShieldCheck size={19}/><p>{notice}</p></div>
      {#if updated}<label>Existing private bucket<input value={updated.bucket} readonly/></label><p class="field-help">This replaces only the credentials. Your files and folder prefix stay in place.</p>
      {:else}
        {#if buckets.length&&!manual}<label>Existing private bucket<SelectMenu label="Existing private bucket" bind:value={bucket} options={buckets.map(item=>({value:item.name,label:item.name+(item.region?' · '+item.region:'')}))}/></label>{:else}<label>Existing private bucket name<input bind:value={bucket} required placeholder="my-private-bucket" spellcheck="false"/></label>{/if}
        {#if manualAllowed&&buckets.length}<button type="button" class="text-link" onclick={()=>{manual=!manual;bucket=manual?'':buckets[0]?.name||'';}}>{manual?'Choose from discovered buckets':'Enter a bucket name instead'}</button>{/if}
        <label>Folder prefix<input bind:value={prefix} required maxlength={400} placeholder="openbacky/" spellcheck="false"/></label><p class="field-help">openBacky adds a unique subfolder here. Existing objects are not imported or changed. Use a prefix your key is allowed to access, in a private bucket. Public bucket access bypasses share-link controls.</p>
      {/if}
      <div class="probe-note"><p>Connecting writes, reads, and deletes a tiny test file in this prefix to verify access. A connection is saved only after all checks pass.</p></div>
      {#if error}<div class="error" role="alert">{error}</div>{/if}
      <div class="modal-actions"><button type="button" class="secondary" disabled={busy} onclick={()=>{step=1;error='';verificationToken='';void focusStep();}}><ArrowLeft size={16}/>Back</button><button class="primary" disabled={busy} aria-busy={busy||undefined}>{#if busy}<BusyRing/>{:else}<Check size={17}/>{/if}{updated?'Verify & update':'Connect storage'}</button></div>
    </form>{/if}
  </div></div>
{/if}
{#if disconnect}<div class="modal-backdrop" role="presentation"><div class="modal" role="dialog" aria-modal="true" aria-labelledby="disconnect-title" tabindex="-1" onkeydown={keyboard} use:focusDialog={()=>{if(!actionBusy)disconnect=null;}}><div class="modal-title"><h2 id="disconnect-title">Disconnect {disconnect.name}?</h2></div><p>{disconnect.entries||disconnect.pending?'This connection still has files, folders, or pending cleanup. Remove them from openBacky before disconnecting. Download any files you want to keep first.':'This removes the saved credentials. The bucket and its existing contents stay in place.'}</p><div class="modal-actions"><button class="secondary" disabled={!!actionBusy} onclick={()=>disconnect=null}>Cancel</button><button class="primary danger" disabled={!!actionBusy||!!disconnect.entries||!!disconnect.pending} onclick={remove}>Disconnect</button></div></div></div>{/if}

<style>
  .connectors{display:grid;gap:0;min-width:0}
  .connected-panel{border:1px solid var(--line);border-radius:var(--radius-card);overflow:hidden}
  .connector-section-title{display:flex;justify-content:space-between;align-items:center;gap:15px;padding:20px 20px 12px}.connector-section-title h2{margin:0;font-size:1.125rem;font-weight:650;letter-spacing:-.01em}
  .connected-row{display:flex;align-items:center;gap:14px;padding:14px 20px}.connected-item{border-top:1px solid var(--line)}.connected-panel>.connected-row{border-top:1px solid var(--line)}
  .provider-mark{width:44px;height:44px;display:grid;place-items:center;flex-shrink:0;border-radius:var(--radius-well);background:var(--tint);color:var(--accent);font-size:.9375rem;font-weight:750;letter-spacing:-.02em}.generic{color:var(--muted);background:var(--bg)}
  .connected-info{flex:1;min-width:0}.connected-info h3{font-size:1rem;font-weight:600;margin:0;display:flex;gap:8px;align-items:center;flex-wrap:wrap;overflow-wrap:anywhere}.connected-info p{margin:3px 0 0;font-size:.8125rem;color:var(--muted);overflow-wrap:anywhere}
  .connection-tag{display:inline-flex;align-items:center;min-height:22px;padding:1px 9px;border-radius:var(--radius-pill);background:var(--tint);color:var(--accent);font-size:max(10.5px,.6875rem);font-weight:650;white-space:nowrap}.connection-tag.attention{color:var(--gold);background:var(--gold-wash)}.connection-tag.relay{color:var(--gold);background:var(--gold-wash)}
  .direct-guide{margin:0 20px 14px 78px;padding:14px 16px;border-radius:var(--radius-field);background:var(--gold-wash)}.direct-guide.ready{background:var(--tint)}.direct-guide-heading{display:flex;align-items:center;justify-content:space-between;gap:12px}.direct-guide-heading strong{font-size:.875rem}.direct-guide-heading span{font-size:max(10.5px,.6875rem);font-weight:650;text-transform:uppercase;letter-spacing:.05em;color:var(--ink)}.direct-guide.ready .direct-guide-heading span{color:var(--accent)}.direct-route{display:flex;align-items:center;flex-wrap:wrap;gap:6px;margin:10px 0}.direct-route span{padding:4px 10px;border-radius:var(--radius-pill);background:var(--surface);font-size:.75rem;font-weight:600;color:var(--ink)}.direct-route .relay-node{box-shadow:inset 0 0 0 1.5px var(--gold)}.direct-route i{font-style:normal;color:var(--muted)}.direct-guide p{margin:0;font-size:.8125rem;line-height:1.5;color:var(--ink)}.direct-guide-actions{display:flex;align-items:center;gap:12px;margin-top:8px;flex-wrap:wrap}.direct-guide-actions a{display:inline-flex;align-items:center;gap:4px;min-height:44px;font-size:.8125rem;font-weight:650;color:var(--accent)}.direct-guide-actions span{font-size:.75rem;color:var(--muted)}.direct-guide-actions span strong{font-size:inherit}
  .connection-detail{padding:0 20px 10px 78px;display:flex;gap:20px;justify-content:space-between;color:var(--muted);font-size:.8125rem}.connection-detail>span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:65%}.connection-detail small{font-size:.8125rem;white-space:nowrap}
  .connection-actions{padding:4px 12px 10px 66px;display:flex;flex-wrap:wrap;gap:4px;background:transparent!important}.connection-actions button{min-height:44px;padding:8px 12px;border-radius:var(--radius-pill);color:var(--accent);font-weight:600;font-size:.875rem}.connection-actions button:hover:not(:disabled){background:var(--tint)}.connection-actions button.you-danger-action{margin-left:auto}.connection-actions button.you-danger-action:hover:not(:disabled){background:var(--coral-wash)}
  .connection-error{margin:0 20px 12px 78px;padding:10px 14px;border-radius:var(--radius-field);background:var(--gold-wash);font-size:.8125rem;color:var(--gold)}.connection-error button{min-height:44px;font-size:.8125rem;font-weight:650;text-decoration:underline;color:var(--ink)}
  .add-title{padding:32px 4px 12px}.add-title p{margin:4px 0 0;font-size:.9375rem;color:var(--muted)}
  .provider-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px}.provider-card{display:grid;grid-template-columns:44px minmax(0,1fr);gap:4px 14px;align-content:start;padding:18px;border:1px solid var(--line);border-radius:var(--radius-card)}.provider-card .provider-mark{grid-row:1/3}.provider-card.unavailable .provider-mark{color:var(--muted);background:var(--bg);box-shadow:inset 0 0 0 1px var(--line)}.provider-card h3{font-size:1rem;font-weight:650;margin:0;display:flex;align-items:center;gap:8px;flex-wrap:wrap;min-height:22px}.coming-soon{font-size:max(10.5px,.6875rem);font-weight:650;color:var(--muted);background:var(--bg);border-radius:var(--radius-pill);padding:2px 9px}.provider-card p{grid-column:2;font-size:.875rem;line-height:1.5;margin:0;color:var(--muted)}.provider-card button{grid-column:1/-1;margin-top:12px;width:100%}.provider-card button :global(svg:last-child){margin-left:auto}
  .connector-footnote{display:flex;gap:12px;align-items:flex-start;padding:20px 4px;color:var(--muted)}.connector-footnote :global(svg){flex:none;color:var(--accent)}.connector-footnote p{margin:0;font-size:.8125rem;color:var(--muted);line-height:1.6;max-width:620px}
  .connector-notice{margin-bottom:16px;align-items:center}.connector-notice p{margin:0;flex:1;font-size:.875rem}.connector-notice .icon-button{width:44px;height:44px;min-height:44px;flex:none;border-radius:50%}
  .connector-modal{max-width:490px;border-radius:var(--radius-dialog)}.connector-modal .eyebrow{margin:0 0 6px;font-size:max(10.5px,.6875rem);font-weight:650;letter-spacing:.06em;color:var(--accent)}
  .connection-steps{display:flex;gap:10px;align-items:center;margin-bottom:22px;color:var(--muted);font-size:.8125rem}.connection-steps>span{display:flex;align-items:center;gap:8px}.connection-steps b{width:24px;height:24px;display:grid;place-items:center;border-radius:50%;box-shadow:inset 0 0 0 1.5px var(--control);font-size:.75rem}.connection-steps .current{color:var(--ink);font-weight:650}.current b{background:var(--accent);box-shadow:none;color:var(--on-accent)}
  .connector-form{display:flex;flex-direction:column;gap:16px}.connector-form>label{display:grid;gap:7px;font-weight:600;font-size:.875rem}.connector-form input{border-radius:var(--radius-field)}.connector-form .modal-actions{margin-top:4px}.credential-help{display:flex;align-items:flex-start;gap:10px;border-radius:var(--radius-field);padding:12px 14px;color:var(--accent)}.credential-help p,.probe-note p{margin:0;font-size:.8125rem;color:var(--ink);line-height:1.55}.connector-form .field-help{margin:-8px 0 0;font-size:.8125rem;color:var(--muted)}.probe-note{border-left:3px solid var(--signal);padding:0 0 0 12px}.text-link{justify-content:flex-start;min-height:44px;font-size:.875rem;font-weight:600;color:var(--accent);padding:0}.connector-form .error{margin:0}.connector-form input:read-only{background:var(--bg);color:var(--muted)}
  @media(max-width:1000px){.provider-grid{grid-template-columns:1fr}.provider-card{grid-template-columns:44px minmax(0,1fr) auto;align-items:center}.provider-card button{grid-column:3;grid-row:1/3;margin:0;width:auto;min-width:140px}}
  @media(max-width:720px){.connector-section-title{padding:18px 16px 10px}.connected-row{padding:12px 16px;flex-wrap:wrap}.connected-info{flex-basis:calc(100% - 58px)}.connected-row>.secondary{margin-left:58px}.direct-guide,.connection-error{margin:0 16px 12px}.connection-detail{display:block;padding:0 16px 8px}.connection-detail>span{display:block;max-width:100%;margin-bottom:4px}.connection-actions{padding:0 8px 8px}.provider-card{grid-template-columns:44px minmax(0,1fr)}.provider-card button{grid-column:1/-1;grid-row:auto;width:100%;margin-top:12px}.add-title{padding:28px 4px 12px}}
</style>
