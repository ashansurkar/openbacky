<script lang="ts">
  import {onDestroy} from 'svelte';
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
  type Job={file:File;revision:number;audience:string|null;id:string;status:'Waiting'|'Uploading'|'Saved'|'Retry';message:string};
  let jobs:Job[]=[],running=false,picker:HTMLInputElement;
  function update(job:Job,status:Job['status'],message=''){job.status=status;job.message=message;jobs=[...jobs];}
  async function send(job:Job){
    const file=job.file,signal=controller.signal;
    const pending=await api(base);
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
      const reserve=():Promise<UploadSession>=>api(base,'POST',{id:job.id,name:file.name,size:file.size,mime:file.type,collectionId,revision:job.revision,galleryId:job.audience});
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
  function select(){const files=Array.from(picker.files||[]);picker.value='';jobs=[...jobs,...files.map(file=>({file,revision,audience:galleryId,id:randomUuid(),status:'Waiting' as const,message:''}))];void drain();}
  onDestroy(()=>controller.abort());
</script>
<input class="picker" type="file" multiple accept="image/*,video/*" aria-label="Choose event photos and videos" bind:this={picker} onchange={select}/>
<button class="primary" onclick={()=>picker.click()}>Add photos and videos</button>
{#if jobs.length}<p role="status">{jobs.filter(j=>j.status==='Saved').length} of {jobs.length} saved</p>
<ul>{#each jobs as job (job)}<li><span>{job.file.name}</span><small>{job.status}{job.message?' · '+job.message:''}</small>{#if job.status==='Retry'}<button class="secondary" onclick={()=>{job.revision=revision;job.audience=galleryId;update(job,'Waiting');void drain();}}>Retry {job.file.name}</button>{/if}</li>{/each}</ul>{/if}
<style>.picker{display:none}ul{padding:0;list-style:none}li{display:grid;gap:.3rem;padding:.65rem 0;border-bottom:1px solid var(--line,#aaa);overflow-wrap:anywhere}small{color:var(--muted,inherit)}</style>
