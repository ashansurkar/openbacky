<script lang="ts">
  import {onMount} from 'svelte';
  import {ArrowDown,ArrowUp,Download,Film,Play,Plus,RefreshCw,Star,Trash2,X} from '@lucide/svelte';
  import Sheet from './shell/Sheet.svelte';
  import {api,resource} from './api';
  import {randomUuid} from './diagnostic-id';
  import {highlightAddress} from './album-film-covers';

  let {albumId,albumTitle,onClose}:{albumId:string;albumTitle:string;onClose:()=>void}=$props();
  type Photo={id:string;name:string;favourite:boolean;excluded:boolean};
  type Starred={id:string;name:string;excluded:boolean};
  type AlbumFilm={id:string;title:string;automatic:boolean;status:string;photoCount:number;chapters:number;members?:boolean};
  let open=$state(true),films=$state<AlbumFilm[]>([]),photos=$state<Photo[]>([]),starred=$state<Starred[]>([]),starredMore=$state(false),more=$state(false),loaded=$state(false);
  let creating=$state(false),title=$state(''),selection=$state('favourites'),seconds=$state(2),picked=$state<string[]>([]);
  let soundtrack=$state('happy'),transition=$state('dissolve');
  let chapter=$state(0);
  let busy=$state(false),error=$state(''),playing=$state(''),removing=$state(''),nonce=randomUuid(),alive=true,reading=false;
  const path=$derived('/albums/'+albumId+'/videos');
  $effect(()=>{if(!open)onClose();});
  async function refresh(append=false,statusOnly=false){
    if(reading)return;reading=true;
    try{
      const offset=append?photos.length:0,data=await api(path+(statusOnly?'?status=1':'?offset='+offset));
      if(!alive)return;
      films=data.films;
      if(!statusOnly&&(append||!loaded||!creating)){photos=append?[...photos,...data.photos]:data.photos;more=data.more;}
      if(!statusOnly&&!append&&data.starred){starred=data.starred;starredMore=!!data.starredMore;}
      if(!films.some(f=>f.id===playing&&f.status==='ready'))playing='';
      loaded=true;
    }catch(e){if(alive)error=e instanceof Error?e.message:'Could not load videos.';}finally{reading=false;}
  }
  onMount(()=>{
    void refresh();
    const visible=()=>{if(document.visibilityState==='visible'&&!busy&&!creating)void refresh();};
    document.addEventListener('visibilitychange',visible);
    const timer=setInterval(()=>{
      if(document.visibilityState==='visible'&&!busy&&!creating&&(!loaded||films.some(f=>f.status==='pending')))void refresh(false,loaded);
    },5000);
    return()=>{alive=false;clearInterval(timer);document.removeEventListener('visibilitychange',visible);};
  });
  function start(){creating=true;error='';title=(albumTitle+' highlights').slice(0,100);picked=[];seconds=2;soundtrack='happy';transition='dissolve';selection=films.some(f=>f.automatic&&f.status!=='empty')||photos.some(p=>p.favourite)?'favourites':'all';nonce=randomUuid();}
  function playVideo(node:HTMLVideoElement){void node.play().catch(()=>{});}
  function togglePlayer(id:string){chapter=0;playing=playing===id?'':id;}
  function toggle(id:string){picked=picked.includes(id)?picked.filter(p=>p!==id):[...picked,id];}
  function move(i:number,step:number){const list=[...picked];[list[i],list[i+step]]=[list[i+step],list[i]];picked=list;}
  async function save(){
    if(busy)return;busy=true;error='';
    try{await api(path,'POST',{requestId:nonce,title,seconds,soundtrack,transition,selection:selection==='selected'?picked:selection});creating=false;await refresh();}
    catch(e){error=e instanceof Error?e.message:'Could not create video.';}finally{busy=false;}
  }
  // The owner shares the automatic highlight with the album's members, or keeps it to themselves.
  async function share(id:string,toggle:HTMLInputElement){
    const shared=toggle.checked;busy=true;error='';
    try{await api(path+'/'+id+'/members','POST',{shared});films=films.map(f=>f.id===id?{...f,members:shared}:f);}
    // The switch shows what the server keeps: an unsaved change springs back.
    catch(e){toggle.checked=!shared;error=e instanceof Error?e.message:'Could not change who can watch.';await refresh(false,true);}finally{busy=false;}
  }
  // Leaving a starred photo out of the highlight keeps everyone's stars as they are.
  async function leaveOut(id:string,photo:Starred){
    busy=true;error='';
    try{await api(path+'/'+id+'/photos/'+photo.id,'POST',{excluded:!photo.excluded});starred=starred.map(p=>p.id===photo.id?{...p,excluded:!p.excluded}:p);await refresh(false,true);}
    catch(e){error=e instanceof Error?e.message:'Could not change this highlight.';}finally{busy=false;}
  }
  async function change(id:string,remove:boolean){busy=true;error='';try{await api(path+'/'+id+(remove?'':'/retry'),remove?'DELETE':'POST');removing='';await refresh();}catch(e){error=e instanceof Error?e.message:'Could not update video.';}finally{busy=false;}}
</script>

<Sheet bind:open title="Album videos" description={albumTitle} closeLabel="Close album videos">
  <div class="films">
    {#if error}<p role="alert">{error}</p>{/if}
    {#if !loaded}<p role="status">Loading videos…</p>
    {:else if creating}
      <form onsubmit={(e)=>{e.preventDefault();void save();}}>
        <label>Title<input bind:value={title} required maxlength="100"/></label>
        <label>Photos<select bind:value={selection}><option value="favourites">Album favourites</option><option value="all">Whole album</option><option value="selected">Choose photos</option></select></label>
        {#if selection==='selected'}
          <fieldset><legend>Choose up to 15 photos</legend>
            <div class="choices">{#each photos as p (p.id)}<label><input type="checkbox" checked={picked.includes(p.id)} disabled={!picked.includes(p.id)&&picked.length>=15} onchange={()=>toggle(p.id)}/>{p.name}</label>{/each}</div>
            {#if more}<button type="button" class="secondary" onclick={()=>refresh(true)}>Load more</button>{/if}
          </fieldset>
          {#if picked.length>1}<ol>{#each picked as id,i (id)}<li><span>{photos.find(p=>p.id===id)?.name}</span><button type="button" title="Move earlier" aria-label={'Move '+(photos.find(p=>p.id===id)?.name)+' earlier'} disabled={i===0} onclick={()=>move(i,-1)}><ArrowUp size={16}/></button><button type="button" title="Move later" aria-label={'Move '+(photos.find(p=>p.id===id)?.name)+' later'} disabled={i===picked.length-1} onclick={()=>move(i,1)}><ArrowDown size={16}/></button></li>{/each}</ol>{/if}
        {:else}<small>{selection==='favourites'?'Everyone’s starred photos, in album order.':'Up to 15 photos, in album order.'}</small>{/if}
        <label>Pace<select bind:value={seconds}><option value={1}>1 second per photo</option><option value={2}>2 seconds per photo</option><option value={3}>3 seconds per photo</option></select></label>
        <div class="style-controls">
          <label>Transition<select bind:value={transition}><option value="dissolve">Soft dissolve</option><option value="dip">Fade through black</option><option value="cut">Straight cut</option></select></label>
          <label>Music<select bind:value={soundtrack}><option value="happy">Happy Loop</option><option value="none">None</option></select></label>
        </div>
        <div class="actions"><button type="button" class="secondary" disabled={busy} onclick={()=>creating=false}>Cancel</button><button class="primary" disabled={busy||!title.trim()||(selection==='selected'&&!picked.length)}><Film size={17}/>Create video</button></div>
      </form>
    {:else}
      {#if !films.some(f=>f.automatic&&f.status!=='empty')}<p class="empty"><Star size={20}/>Star a photo in this album to start its shared favourites highlight.</p>{/if}
      {#each films.filter(f=>f.status!=='empty') as f (f.id)}
        <div class="film">
          <div class="row"><div><strong>{f.automatic?'Favourites highlight':f.title}</strong><small>{f.automatic?'Photo story · made from everyone’s favourites':'Your video'}{f.status==='ready'?' · '+f.photoCount+(f.photoCount===1?' photo':' photos'):''}</small></div>
          <div class="actions">
          {#if f.automatic}{#if f.status==='ready'}<a class="play-story" href={highlightAddress(albumId)} title="Play highlight" aria-label="Play favourites highlight"><Play size={18}/></a>{/if}
          {:else if f.status==='ready'}<button title={playing===f.id?'Close player':'Play'} aria-label={(playing===f.id?'Close player for ':'Play ')+f.title} onclick={()=>togglePlayer(f.id)}>{#if playing===f.id}<X size={18}/>{:else}<Play size={18}/>{/if}</button><a aria-label={'Download '+f.title} title={f.chapters>1?'Download current chapter':'Download MP4'} download={f.title+'.mp4'} href={resource(path+'/'+f.id+'/play?download=1&part='+(playing===f.id?chapter:0))}><Download size={18}/></a>
          {:else if f.status==='failed'||f.status==='evicted'}<button disabled={busy} title={f.status==='evicted'?'Make again':'Retry'} aria-label={(f.status==='evicted'?'Make again ':'Retry ')+f.title} onclick={()=>change(f.id,false)}><RefreshCw size={18}/></button>{/if}
          {#if !f.automatic}<button title="Delete video" aria-label={'Delete '+f.title} onclick={()=>removing=f.id}><Trash2 size={17}/></button>{/if}</div></div>
          {#if f.status==='pending'}<small role="status">{f.automatic?'Updating highlight…':'Preparing video…'}</small>{:else if f.status==='failed'}<small>Couldn’t create this video. Check the source photos and try again.</small>{:else if f.status==='evicted'}<small>Removed to make room for newer videos. Make it again to watch it.</small>{/if}
          {#if f.automatic}
            <label class="switch"><input type="checkbox" role="switch" checked={f.members!==false} disabled={busy} onchange={event=>share(f.id,event.currentTarget)}/><span><strong>Share with album members</strong><small>People this album is shared with can play it.</small></span></label>
            {#if starred.length}
              <details class="highlight-photos"><summary>Photos in this highlight</summary>
                <ul>{#each starred as p (p.id)}<li class:left-out={p.excluded}><span>{p.name}{#if p.excluded}<small>Left out</small>{/if}</span><button type="button" class="secondary" disabled={busy} aria-label={(p.excluded?'Put back ':'Leave out ')+p.name} onclick={()=>leaveOut(f.id,p)}>{p.excluded?'Put back':'Leave out'}</button></li>{/each}</ul>
                {#if starredMore}<small>Showing the first {starred.length} starred photos.</small>{/if}
              </details>
            {/if}
          {/if}
          {#if removing===f.id}<div class="actions"><span>Delete this video?</span><button disabled={busy} onclick={()=>removing=''}>Keep</button><button disabled={busy} onclick={()=>change(f.id,true)}>Delete</button></div>{/if}
          {#if playing===f.id}
            {#if f.chapters>1}<label>Chapter <select bind:value={chapter}>{#each Array(f.chapters) as _,i}<option value={i}>{i+1} of {f.chapters}</option>{/each}</select></label>{/if}
            {#key chapter}
            <!-- svelte-ignore a11y_media_has_caption (Album videos contain photos and optional instrumental music.) -->
            <video use:playVideo controls playsinline src={resource(path+'/'+f.id+'/play?part='+chapter)} onended={()=>{if(chapter+1<f.chapters)chapter++;}} aria-label={f.title}></video>{/key}{/if}
        </div>
      {/each}
      <button class="primary" disabled={!photos.length} onclick={start}><Plus size={17}/>Create video</button>
    {/if}
  </div>
</Sheet>
<style>
  .films,form,fieldset{display:grid;gap:14px}.film{padding-block:10px;border-bottom:1px solid var(--line)}.row,.actions,li,.empty{display:flex;align-items:center;gap:8px}.row,li{justify-content:space-between;flex-wrap:wrap}.row>div:first-child{min-width:0;flex:1}.row strong,li span{overflow-wrap:anywhere}.row small{display:block}.films small{color:var(--muted)}.actions{flex-wrap:wrap}.actions :is(button,a),li button{min-height:44px;min-width:44px;display:inline-flex;align-items:center;justify-content:center}.actions a{color:var(--accent)}.actions a.play-story{min-height:44px;min-width:44px;display:inline-flex;align-items:center;justify-content:center}form>label,.style-controls label{display:grid;gap:5px}.style-controls{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(9.5rem,100%),1fr));gap:12px}form label:has(>select){position:relative}form label:has(>select)::after{content:'';pointer-events:none;position:absolute;inset-inline-end:15px;bottom:19px;width:7px;height:7px;border:solid var(--muted);border-width:0 1.5px 1.5px 0;transform:rotate(45deg)}
  form select{appearance:none;-webkit-appearance:none;min-width:0;width:100%;min-height:44px;padding:9px 32px 9px 12px;border:1px solid var(--line);border-radius:10px;background:var(--surface-raised);color:var(--ink);font:inherit}fieldset{border:1px solid var(--line);border-radius:12px}.choices{max-height:180px;overflow:auto}.choices label{display:flex;align-items:center;gap:8px;min-height:42px}.choices input{width:auto}.film video{width:100%;max-height:48vh;margin-top:8px;background:black}.films p{margin:0}li span{flex:1}ol{margin:0;padding-left:12px}.switch{display:flex;align-items:flex-start;gap:10px;margin-top:10px;min-height:44px}.switch input{width:auto;margin-top:3px;accent-color:var(--accent)}.switch span{display:grid;gap:2px}.highlight-photos{margin-top:8px}.highlight-photos summary{min-height:44px;display:flex;align-items:center;cursor:pointer;color:var(--accent);font-weight:600}.highlight-photos ul{list-style:none;margin:0;padding:0;display:grid}.highlight-photos li{min-height:44px;border-top:1px solid var(--line)}.highlight-photos li span{display:grid;min-width:0}.highlight-photos .left-out span{color:var(--muted)}.films :global(svg){flex:none}
</style>
