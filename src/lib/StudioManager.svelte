<script lang="ts">
  import {onMount} from 'svelte';
  import {api,resource} from './api';
  import {checkSavedCopy,folderFiles,type StudioCard,type Inventory} from './studio-card';
  export let albumId:string;
  const base='/albums/'+albumId+'/studio';
  let cards:StudioCard[]=[],selected:Inventory|null=null,photographer='',label='',busy=false,error='',notice='',issues:{path:string;reason:string;id:string}[]=[];
  let picker:HTMLInputElement,fullZip=false;
  async function refresh(){cards=(await api(base)).cards;if(selected)selected=await api(base+'/'+selected.card.id);}
  async function run(work:()=>Promise<void>){busy=true;error='';notice='';issues=[];try{await work();}catch(e){error=(e as Error).message;}finally{busy=false;}}
  onMount(()=>{
    void run(refresh);
    const channel=new MessageChannel();
    channel.port1.onmessage=e=>{fullZip=e.data===true;};
    const probe=()=>navigator.serviceWorker?.controller?.postMessage({type:'STUDIO_ZIP_SUPPORTED'},[channel.port2]);
    probe();
    return ()=>{channel.port1.close();channel.port2.close();};
  });
  function create(){return run(async()=>{cards=(await api(base,'POST',{photographer,label})).cards;photographer='';label='';notice='Private card link created.';});}
  async function select(card:StudioCard){await run(async()=>{selected=await api(base+'/'+card.id);});}
  async function verify(input:HTMLInputElement){
    const local=folderFiles(input.files||[]);input.value='';const current=selected;if(!current)return;
    await run(async()=>{const result=await checkSavedCopy(current.files,local,p=>notice='Checking '+p);
      const ids=new Map(current.files.map(f=>[f.path,f.id]));
      issues=result.issues.map(issue=>({...issue,id:ids.get(issue.path)!}));
      if(!result.proof){notice='Copy needs attention. '+issues.length+' files need another look.';return;}
      await api(base+'/'+current.card.id+'/verify','POST',{proof:result.proof});await refresh();notice='Studio copy verified.';
    });
  }
  let confirming='';
  const crewLink=(card:StudioCard)=>location.origin+'/?studio='+card.id+'#'+card.key;
</script>
<section class="studio"><h3>Photographer handoffs <span class="beta-tag">Beta</span></h3>
<p>Give each photographer a private seven-day link for one camera card. Originals stay outside the guest album.</p>
<form onsubmit={e=>{e.preventDefault();void create();}}>
  <label>Photographer<input name="photographer" autocomplete="off" required maxlength="100" bind:value={photographer}/></label>
  <label>Card label<input name="cardLabel" autocomplete="off" required maxlength="100" placeholder="Camera A · Card 1" bind:value={label}/></label>
  <button class="secondary" disabled={busy}>Create private card link</button>
</form>
{#if cards.length}<button class="secondary" disabled={busy} onclick={()=>run(refresh)}>Refresh handoffs</button>{/if}
{#each cards as card (card.id)}<div class="card">
  <strong>{card.photographer} · {card.label}</strong>
  <span>{card.verified?'Studio copy verified':card.total?card.received+' of '+card.total+' files received':'Waiting for camera card'}</span>
  <div class="buttons"><button class="secondary" disabled={busy} onclick={()=>select(card)}>Review card</button>
  {#if card.key}<a href={crewLink(card)} target="_blank" rel="noreferrer">Photographer link</a>
    <button class="secondary" disabled={busy} onclick={()=>run(async()=>{await navigator.clipboard.writeText(crewLink(card));notice='Private photographer link copied.';})}>Copy link</button>
    <button class="secondary" disabled={busy} onclick={()=>{confirming=card.id;}}>Revoke link</button>
    {#if confirming===card.id}<p>End this photographer’s access to the card and receipt?</p><button class="secondary" disabled={busy} onclick={()=>{confirming='';}}>Keep link</button><button class="secondary" disabled={busy} onclick={()=>run(async()=>{await api(base+'/'+card.id+'/revoke','POST',{});confirming='';await refresh();})}>Confirm revocation</button>{/if}
  {:else}<span>{card.revoked?'Link revoked':'Link expired'}</span>{/if}</div>
  {#if selected?.card.id===card.id}
    {#if selected.files.length}
      <details><summary>Source inventory ({selected.files.length})</summary><ul>{#each selected.files as f}<li>{f.path} · {f.removed?'Removed from studio storage':f.received?'Received':'Awaiting upload'}</li>{/each}</ul></details>
      {#if selected.card.received===selected.files.length}
        <p>Download and extract the archive to the studio drive. Choose the extracted folder to check every file against the camera card.</p>
        <div class="buttons">{#if selected.files.length<=16||fullZip}<a href={resource(base+'/'+card.id+'/archive')} download>Download card ZIP</a>{:else}{#each Array(Math.ceil(selected.files.length/16)) as _,i}<a href={resource(base+'/'+card.id+'/archive?part='+i)} download>{selected.files.length>16?'Download part '+(i+1):'Download card ZIP'}</a>{/each}{/if}
        <button class="primary" disabled={busy} onclick={()=>picker.click()}>Verify saved folder</button></div>
        <input class="picker" type="file" webkitdirectory multiple bind:this={picker} aria-label="Choose saved studio folder" onchange={e=>void verify(e.currentTarget)}/>
      {/if}
    {:else}<p>The inventory will appear when the photographer chooses a card.</p>{/if}
  {/if}
</div>{/each}
{#if notice}<p role="status">{notice}</p>{/if}{#if issues.length&&selected}<p>Save each replacement to the path shown, then verify the folder again.</p><ul aria-label="Files to check">{#each issues as issue}<li><span>{issue.reason} · {issue.path}</span> <a href={resource(base+'/'+selected.card.id+'/files/'+issue.id)} download>Download replacement</a></li>{/each}</ul>{/if}
{#if error}<p class="error" role="alert">{error}</p>{/if}
</section>
<style>.studio,.studio form,.card{display:grid;gap:.65rem}.studio{border-top:1px solid var(--line);padding-top:1rem}.studio :is(h3,p){margin:0}.studio label{display:grid;gap:.3rem}.studio input{min-width:0;width:100%}.studio button{justify-self:start}.card{padding-block:.8rem;border-top:1px solid var(--line);overflow-wrap:anywhere}.buttons{display:flex;gap:.65rem;align-items:center;flex-wrap:wrap}.picker{display:none}ul{max-height:14rem;overflow:auto;padding-inline-start:1.3rem}li{margin:.3rem 0;content-visibility:auto}</style>
