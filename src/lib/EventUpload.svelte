<script lang="ts">
  import {onDestroy,tick} from 'svelte';
  import {guestDisplayName,guestNameLimit} from './guest-name';
  import {api,resource,bytes} from './api';
  import {randomUuid} from './diagnostic-id';
  import {uploadPart,type UploadSession} from './direct-upload';
  import {sha256Hex} from './sha256';
  import {fetchUploadChunk} from './upload-retry';
  import {finishUpload} from './upload-finish';
  export let base:string;
  export let collectionId:string,revision:number;
  export let galleryId:string|null=null;
  export let onSaved:()=>void=()=>{};
  const controller=new AbortController();
  // The public collection ID changes on replacement. Never cache the link secret.
  const nameKey='openbacky:guest-name:'+collectionId;
  function recalledName(){
    try{
      const value=localStorage.getItem(nameKey);
      return value===null?null:guestDisplayName(value)??'';
    }catch{return null;}
  }
  let savedName=recalledName(),draft=savedName??'',editing=savedName===null,dirty=false,nameError='';
  let field:HTMLInputElement,change:HTMLButtonElement;
  function validateName(value:string){
    dirty=true;
    try{guestDisplayName(value);nameError='';}
    catch(error){nameError=(error as Error).message;}
  }
  function remember(){
    try{savedName=guestDisplayName(draft)??'';}
    catch(error){nameError=(error as Error).message;field.focus();return false;}
    try{localStorage.setItem(nameKey,savedName);}catch{/* Uploads work even with storage blocked. */}
    editing=false;dirty=false;
    return true;
  }
  async function editName(){
    draft=savedName??'';nameError='';editing=true;
    await tick();field.focus();
  }
  async function saveName(){
    if(remember()){await tick();change.focus();}
  }
  type Job={file:File;guestName:string|null;revision:number;audience:string|null;id:string;status:'Waiting'|'Uploading'|'Saved'|'Retry';message:string};
  let jobs:Job[]=[],running=false,picker:HTMLInputElement;
  function update(job:Job,status:Job['status'],message=''){job.status=status;job.message=message;jobs=[...jobs];}
  async function send(job:Job){
    const file=job.file,signal=controller.signal;
    // A new selection can resume only a transfer with the same saved attribution.
    // Explicit retries keep the name captured when this job was first selected.
    const pending=await api(base,'POST',{action:'resume',guestName:job.guestName});
    if(pending.collectionId!==collectionId)throw Error('This link was replaced. Reopen the current link before uploading.');
    if(job.revision!==revision||job.audience!==galleryId||(pending.galleryId??null)!==job.audience)throw Error('Visibility changed. Check who can see your uploads before retrying.');
    const candidates:UploadSession[]=pending.uploads;
    let session:UploadSession|undefined;
    for(const candidate of candidates.filter(u=>u.name===file.name&&u.size===file.size).sort((a,b)=>Number(b.id===job.id)-Number(a.id===job.id))){
      if(!candidate.offset&&candidate.id!==job.id)continue;
      let current:UploadSession;
      try{current=await api(base+'/'+candidate.id);}catch(e){if((e as {status?:number}).status===404)continue;throw e;}
      let verified=0;
      for(const part of current.parts||[]){
        if(part.offset!==verified||await sha256Hex(file.slice(part.offset,part.offset+part.size))!==part.digest)break;
        verified+=part.size;
      }
      if(verified===current.offset){session=current;job.id=current.id;break;}
      if(candidate.id===job.id)job.id=randomUuid();
    }
    if(!session){
      const reserve=():Promise<UploadSession>=>api(base,'POST',{id:job.id,name:file.name,size:file.size,mime:file.type,guestName:job.guestName,collectionId,revision:job.revision,galleryId:job.audience});
      try{session=await reserve();}catch(e){
        if((e as {status?:number}).status!==410)throw e;
        job.id=randomUuid();session=await reserve();
      }
    }
    if(session.status==='complete')return;
    const request=async(path:string,method='GET',body?:BodyInit,headers:Record<string,string>={})=>{
      const fetchPart=()=>fetch(resource(path),{method,body,headers:{'X-Openbacky':'1',...headers},signal});
      const res=method==='PATCH'?await fetchUploadChunk(fetchPart,{signal}):await fetchPart(),data=await res.json();
      if(!res.ok)throw Error(data.error||'Upload interrupted.');return data;
    };
    let active:UploadSession=session;
    while(active.offset<file.size){const chunk=file.slice(active.offset,active.offset+active.partSize);
      update(job,'Uploading',bytes(active.offset)+' of '+bytes(file.size));
      active=await uploadPart(active,base,chunk,await sha256Hex(chunk),request,signal,()=>{});
    }
    await finishUpload(base,job.id,{signal});
  }
  async function drain(){if(running)return;running=true;
    try{for(let job=jobs.find(j=>j.status==='Waiting');job&&!controller.signal.aborted;job=jobs.find(j=>j.status==='Waiting')){
      update(job,'Uploading');try{await send(job);update(job,'Saved');}catch(e){update(job,'Retry',(e as Error).message);}
    }}finally{running=false;if(!controller.signal.aborted&&jobs.some(j=>j.status==='Saved'))onSaved();}
  }
  function select(){
    const files=Array.from(picker.files||[]);picker.value='';
    if(!files.length||editing&&!remember())return;
    const guestName=savedName||null;
    jobs=[...jobs,...files.map(file=>({file,guestName,revision,audience:galleryId,id:randomUuid(),status:'Waiting' as const,message:''}))];
    void drain();
  }
  onDestroy(()=>controller.abort());
</script>
<svelte:window onstorage={event=>{
  if(!dirty&&(event.key===nameKey||event.key===null)){
    savedName=recalledName();draft=savedName??'';editing=savedName===null;
  }
}}/>
<div class="guest-name">
  {#if editing}
    <label for="guest-name">Your name <span>(optional)</span></label>
    <form class="name-row" method="post" onsubmit={event=>{event.preventDefault();void saveName();}}>
      <input id="guest-name" name="guestName" type="text" autocomplete="name" autocapitalize="words" dir="auto"
        maxlength={guestNameLimit} bind:this={field} bind:value={draft} aria-invalid={!!nameError}
        aria-describedby={nameError?'guest-name-error':'guest-name-note'} oninput={event=>validateName(event.currentTarget.value)}/>
      {#if savedName!==null}<button class="secondary" type="submit">Save</button>{/if}
    </form>
    <small id="guest-name-note">Only the album owner sees your name. We’ll remember it in this browser for this link.</small>
    {#if nameError}<small id="guest-name-error" class="error" role="alert">{nameError}</small>{/if}
  {:else}
    <div class="name-row">
      <span>{#if savedName}Uploading as <strong><bdi>{savedName}</bdi></strong>{:else}Uploading without a name{/if}</span>
      <button class="change" bind:this={change} onclick={editName}>{savedName?'Change name':'Add name'}</button>
    </div>
  {/if}
</div>
<input class="picker" type="file" multiple accept="image/*,video/*" aria-label="Choose event photos and videos" bind:this={picker} onchange={select}/>
<button class="primary" onclick={()=>nameError?field.focus():picker.click()}>Add photos and videos</button>
{#if jobs.length}<p role="status">{jobs.filter(j=>j.status==='Saved').length} of {jobs.length} saved</p>
<ul>{#each jobs as job (job)}<li><span>{job.file.name}</span><small>{job.status}{job.message?' · '+job.message:''}</small>{#if job.status==='Retry'}<button class="secondary" onclick={()=>{job.revision=revision;job.audience=galleryId;update(job,'Waiting');void drain();}}>Retry {job.file.name}</button>{/if}</li>{/each}</ul>{/if}
<style>
  .guest-name{display:grid;gap:.375rem;margin:1.25rem 0;max-width:26rem}
  label{font-size:.9375rem;font-weight:650}label span{color:var(--muted);font-weight:400}
  .name-row{display:flex;min-width:0;gap:.75rem;align-items:center;justify-content:space-between}
  .name-row input{min-width:0;flex:1;width:100%;min-height:44px;font-size:1rem;padding:.625rem .75rem}
  .name-row span{min-width:0;overflow-wrap:anywhere}
  .change{flex:none;padding:.5rem 0;min-height:44px;background:none;border:0;color:var(--accent);font:inherit;font-weight:650;cursor:pointer}
  .change:hover{text-decoration:underline}
  .guest-name small{line-height:1.4;text-wrap:pretty}.guest-name .error{color:var(--danger)}
  .picker{display:none}ul{padding:0;list-style:none}li{display:grid;gap:.3rem;padding:.65rem 0;border-bottom:1px solid var(--line,#aaa);overflow-wrap:anywhere}small{color:var(--muted,inherit)}</style>
