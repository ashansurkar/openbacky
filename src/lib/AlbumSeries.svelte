<script lang="ts">
  import {onMount,onDestroy} from 'svelte';
  import {ChevronRight,Copy,Images,Layers,Lock,MoreHorizontal,Plus,Share2,Users,X} from '@lucide/svelte';
  import {api} from './api';
  import AppDialog from './AppDialog.svelte';
  import AccessRoleSelect from './AccessRoleSelect.svelte';
  import ContentSkeleton from './ContentSkeleton.svelte';
  import RecipientPicker from './RecipientPicker.svelte';
  import type {RecipientCandidate} from './recipient-picker';
  import Thumbnail from './Thumbnail.svelte';
  import {canOpenShareSheet,sendLink} from './send-link';
  import PullToRefresh from './PullToRefresh.svelte';

  type Role='OWNER'|'CONTRIBUTE'|'VIEW';
  type Series={id:string;title:string;role:Role;album_count:number;member_count:number};
  type Person={id:string;display_name:string|null;username:string|null;role:Role;allow_download:number};
  type Outing={id:string;title:string;mine:number;archived:number;share_id:string|null;cover_id:string|null;item_count:number;outing_date:string};
  type Panel='create'|'add'|'share'|'invite'|'edit'|'remove'|'settings'|'delete'|'detach'|'date'|'leave';
  export let id:string;
  export let userId:string;
  export let onAlbum:(id:string,share:string|null)=>void;
  export let onSeries:(id:string)=>void;
  export let notify:(message:string)=>void;
  const root='/album-series',roles={OWNER:'Owner',CONTRIBUTE:'Contribute',VIEW:'View'};
  const action={create:'Create series',add:'Add album',share:'Share series',invite:'Invite person',edit:'Edit access',remove:'Remove person',settings:'Series settings',date:'Edit outing',delete:'Delete series',detach:'Remove album',leave:'Leave series'};
  const dateFormat=new Intl.DateTimeFormat(undefined,{day:'numeric',month:'short',year:'numeric',timeZone:'UTC'});
  const today=()=>{const now=new Date();return new Date(now.getTime()-now.getTimezoneOffset()*60000).toISOString().slice(0,10);};
  const name=(person:Person)=>person.display_name||(person.username?'@'+person.username:'openBacky member');
  const count=(n:number,word:string)=>n+' '+(n===1?word:word==='person'?'people':word+'s');
  const thumb=(a:Outing)=>a.share_id?'/received/'+a.share_id+'/thumbnail?entry='+a.cover_id:'/albums/'+a.id+'/items/'+a.cover_id+'/thumbnail';
  let list:Series[]=[],series:Series|null=null,albums:Outing[]=[],people:Person[]=[];
  let panel:Panel='create',open=false,loading=true,busy=false,error='',warning='',disposed=false,request=0;
  let title='',date='',existing=false,choice='',options:{id:string;title:string}[]=[],fetching=false;
  let role='VIEW',allowDownload=false,candidate:RecipientCandidate|null=null,member:Person|null=null,outing:Outing|null=null;
  let sendable=false,manual=false,copied=false;
  $: path=id==='all'?root:root+'/'+id;
  $: link=typeof location!=='undefined'?location.origin+'/albums/series/'+id:'';
  $: owner=series?.role==='OWNER';
  $: canAdd=owner||series?.role==='CONTRIBUTE';
  async function load(){
    const version=++request;error='';
    try{
      const result=await api(path);
      if(disposed||version!==request)return;
      if(id==='all')list=result.series;
      else{series=result.series;albums=result.albums;people=result.people;}
    }catch(reason){
      if(!disposed&&version===request){series=null;albums=[];people=[];list=[];open=false;error=(reason as Error).message;}
    }finally{if(version===request)loading=false;}
  }
  onMount(()=>{void load();void canOpenShareSheet().then(value=>sendable=value);});
  onDestroy(()=>{disposed=true;request++;});
  function show(next:Panel){
    panel=next;open=true;warning='';manual=false;copied=false;
    if(next==='create'||next==='settings')title=next==='create'?'':series?.title||'';
    if(next==='invite'){candidate=null;role='VIEW';allowDownload=false;}
    if(next==='add'){existing=false;choice='';title='';date=today();options=[];}
  }
  async function chooseExisting(){
    existing=true;fetching=true;warning='';
    try{options=(await api(path+'/albums')).albums;}
    catch(reason){warning=(reason as Error).message;}
    finally{fetching=false;}
  }
  async function save(event:SubmitEvent){
    event.preventDefault();if(busy)return;
    busy=true;warning='';
    try{
      if(panel==='create'){
        const result=await api(root,'POST',{title});
        if(!disposed)onSeries(result.id);return;
      }
      if(panel==='add'){
        const result=await api(path+'/albums','POST',existing?{albumId:choice,date}:{title,date});
        if(disposed)return;
        if(!existing){onAlbum(result.id,null);return;}
        notify('Album added to '+series?.title+'.');
      }else if(panel==='date'&&outing){
        await api(path+'/albums/'+outing.id,'PATCH',{date});
      }else if(panel==='detach'&&outing){
        await api(path+'/albums/'+outing.id,'DELETE',{});notify('Album removed from the series.');
      }else if(panel==='settings'){
        await api(path,'PATCH',{title});
      }else if(panel==='leave'||panel==='delete'){
        await api(panel==='delete'?path:path+'/members/'+userId,'DELETE',{});
        if(!disposed)onSeries('all');return;
      }else if(panel==='invite'&&candidate){
        await api(path+'/members','POST',{userId:candidate.id,role,allowDownload});notify('Access granted. Send the series link to open it.');
      }else if(panel==='edit'&&member){
        await api(path+'/members/'+member.id,'PATCH',{role,allowDownload});
      }else if(panel==='remove'&&member){
        await api(path+'/members/'+member.id,'DELETE',{});
      }else return;
      if(disposed)return;
      if(['invite','edit','remove'].includes(panel))show('share');else open=false;
      await load();
    }catch(reason){warning=(reason as Error).message;}
    finally{busy=false;}
  }
  async function copy(){
    try{await navigator.clipboard.writeText(link);copied=true;}
    catch{manual=true;}
  }
  async function send(){
    const outcome=await sendLink(link,series?.title);
    if(outcome==='failed')manual=true;
    if(outcome==='copied')copied=true;
  }
</script>

<PullToRefresh refresh={load} disabled={loading||busy||open}/>
<section class="series-page" aria-label="Album series">
  {#if loading}<ContentSkeleton mode="cards" label="Loading series…"/>
  {:else if error}<div class="error" role="alert">{error}<button class="secondary" onclick={load}>Try again</button></div>
  {:else if id==='all'}
    {#if list.length}
      <div class="series-bar"><p>{list.length} series</p><button class="primary" onclick={()=>show('create')}><Plus aria-hidden="true" size={18}/>Create series</button></div>
      <div class="series-list">
        {#each list as item (item.id)}
          <button class="series-row" onclick={()=>onSeries(item.id)}><Layers aria-hidden="true" size={24}/><span><strong>{item.title}</strong><small>{count(item.album_count,'album')} · {count(item.member_count,'person')} · {roles[item.role]}</small></span><ChevronRight aria-hidden="true" size={20}/></button>
        {/each}
      </div>
    {:else}
      <div class="series-empty"><Layers aria-hidden="true" size={38}/><h2>One group, many outings</h2><p>Keep each outing in its own album. Invite people once and share one link for the whole series.</p><button class="primary" onclick={()=>show('create')}><Plus aria-hidden="true" size={18}/>Create series</button></div>
    {/if}
  {:else if series}
    <div class="series-bar">
      <div class="series-title"><h2>{series.title}</h2><p>{count(series.album_count,'album')} · {count(series.member_count,'person')} · {roles[series.role]}</p></div>
      <div class="tools">
        {#if canAdd}<button class="primary" onclick={()=>show('add')}><Plus aria-hidden="true" size={18}/>Add album</button>{/if}
        <button class="secondary" aria-label="Share series" onclick={()=>show('share')}><Share2 aria-hidden="true" size={18}/>Share</button>
        <button class="secondary icon-button" aria-label={owner?'Series settings':'Leave series'} onclick={()=>show(owner?'settings':'leave')}><MoreHorizontal aria-hidden="true" size={20}/></button>
      </div>
    </div>
    {#if albums.length}
      <div class="outings">
        {#each albums as item (item.id)}
          <article>
            <button class="outing" aria-label={'Open album '+item.title} onclick={()=>onAlbum(item.id,item.share_id)}>
              <span class="cover">{#if item.cover_id}<Thumbnail path={thumb(item)} variant="album"/>{:else}<Images aria-hidden="true" size={34}/>{/if}</span>
              <strong>{item.title}</strong>
              <small><time datetime={item.outing_date}>{dateFormat.format(new Date(item.outing_date))}</time> · {count(item.item_count,'item')}{item.archived?' · Archived':''}</small>
            </button>
            {#if owner||item.mine}<button class="icon-button detach" title="Edit outing" aria-label={'Edit outing '+item.title} onclick={()=>{outing=item;date=item.outing_date;show('date');}}><MoreHorizontal aria-hidden="true" size={18}/></button>{/if}
          </article>
        {/each}
      </div>
    {:else}
      <div class="series-empty"><Images aria-hidden="true" size={38}/><h3>No albums yet</h3><p>{canAdd?'Add an existing album or start one for your first outing.':'Albums will appear here when someone adds one.'}</p></div>
    {/if}
  {/if}
</section>

<AppDialog bind:open labelledBy="series-dialog-title" dismissable={!busy} className="series-dialog">
  <div class="modal-title"><h2 id="series-dialog-title">{action[panel]}</h2><button class="icon-button" aria-label="Close dialog" disabled={busy} onclick={()=>open=false}><X aria-hidden="true" size={20}/></button></div>
  {#if panel==='share'}
    <div class="series-fields">
      <p><Lock aria-hidden="true" size={15}/> Only invited accounts can open this link. Sharing an individual album gives access to that album alone.</p>
      <div class="tools">
        <button class="secondary" onclick={copy}><Copy aria-hidden="true" size={17}/>Copy series link</button>
        {#if sendable}<button class="secondary" onclick={send}><Share2 aria-hidden="true" size={17}/>Send link</button>{/if}
      </div>
      {#if copied}<p role="status">Series link copied.</p>{/if}
      {#if manual}<label>Select and copy this link<input name="series-link" type="url" readonly value={link} onfocus={event=>event.currentTarget.select()}/></label>{/if}
      {#if owner}<button class="primary" disabled={busy} onclick={()=>show('invite')}><Users aria-hidden="true" size={18}/>Invite person</button>{/if}
      {#each people as person (person.id)}
        <div class="member"><span><strong>{name(person)}{person.id===userId?' (you)':''}</strong><small>{roles[person.role]}{person.allow_download?' · Downloads allowed':''}</small></span>
          {#if owner&&person.role!=='OWNER'}<button class="secondary" disabled={busy} aria-label={'Edit access for '+name(person)} onclick={()=>{member=person;role=person.role;allowDownload=!!person.allow_download;show('edit');}}>Edit</button>{/if}
        </div>
      {/each}
    </div>
  {:else}
    <form class="series-fields" onsubmit={save}>
      {#if panel==='create'||panel==='settings'}
        <label>Series name<input name="series-title" autocomplete="off" required maxlength="200" placeholder="Summer with friends" bind:value={title}/></label>
        {#if panel==='create'}<p>Start privately. Invite people when you’re ready.</p>
        {:else}<button type="button" class="secondary danger" disabled={busy} onclick={()=>show('delete')}>Delete series</button>{/if}
      {:else if panel==='add'}
        <div class="tools"><button type="button" class="secondary" aria-pressed={!existing} onclick={()=>{existing=false;warning='';}}>New album</button><button type="button" class="secondary" aria-pressed={existing} onclick={chooseExisting}>Existing album</button></div>
        {#if existing}
          {#if fetching}<p role="status">Loading albums…</p>
          {:else if options.length}<label>Choose an album<select name="album" bind:value={choice} required><option value="">Select one of your albums</option>{#each options as option (option.id)}<option value={option.id}>{option.title}</option>{/each}</select></label>
          {:else}<p>No available albums. Choose an active album you own that isn’t already in a series.</p>{/if}
        {:else}<label>Album title<input name="outing-title" autocomplete="off" required maxlength="200" bind:value={title} placeholder="Beach walk"/></label>{/if}
        <label>Outing date<input name="outing-date" type="date" required bind:value={date}/></label>
        <p>Everyone in <b>{series?.title}</b> and anyone invited later can see this album. Contributors can add photos using your storage. The series owner can allow downloads and copies. You keep ownership and separate shares.</p>
        {#if people.length>1}<p>People in this series include {people.filter(p=>p.id!==userId).map(p=>name(p)+(p.allow_download?' (downloads allowed)':'')).join(', ')}.</p>{/if}
      {:else if panel==='invite'||panel==='edit'}
        {#if panel==='invite'}<RecipientPicker allowGuests={false} disabled={busy} unavailable={p=>people.some(m=>m.id===p.id)?'Already in this series.':''} onSelection={p=>candidate=p}/>
        {:else if member}<strong>{name(member)}</strong>{/if}
        <AccessRoleSelect label="Series access" value={role} disabled={busy} onChange={value=>role=value}/>
        <p>{role==='CONTRIBUTE'?'Can view all outings, add photos, and create or add albums they own.':'Can view all current and future albums.'}</p>
        <label class="download"><input name="downloads" type="checkbox" bind:checked={allowDownload}/>Allow downloads and copies</label>
        {#if panel==='edit'}<button type="button" class="secondary danger" disabled={busy} onclick={()=>show('remove')}>Remove from series</button>{/if}
      {:else if panel==='date'}
        <strong>{outing?.title}</strong>
        <label>Outing date<input name="outing-date" type="date" required bind:value={date}/></label>
        <button type="button" class="secondary danger" disabled={busy} onclick={()=>show('detach')}>Remove from series</button>
      {:else if panel==='detach'}
        <p>Remove <strong>{outing?.title}</strong> from this series? The album, photos and separate shares stay intact. Access through the series ends.</p>
      {:else if panel==='delete'}
        <p>Delete <strong>{series?.title}</strong>? The series link and inherited access will stop working. Everyone keeps their own albums and separate shares.</p>
      {:else if panel==='remove'||panel==='leave'}
        <p>{panel==='leave'?'You will lose':(member?name(member):'This person')+' will lose'} access through this series. Albums added by {panel==='leave'?'you':'them'} will leave the series. All albums and separate shares stay intact.</p>
      {/if}
      {#if warning}<div class="error" role="alert">{warning}</div>{/if}
      <div class="modal-actions">
        <button type="button" class="secondary" disabled={busy} onclick={()=>{if(['invite','edit','remove'].includes(panel))show('share');else open=false;}}>Cancel</button>
        <button class="primary" disabled={busy||(panel==='invite'&&!candidate)||(panel==='add'&&existing&&(!choice||fetching))}>{busy?'Saving…':panel==='settings'||panel==='edit'||panel==='date'?'Save changes':panel==='add'&&!existing?'Create album':action[panel]}</button>
      </div>
    </form>
  {/if}
</AppDialog>

<style>
  .series-page{padding:8px 0 100px}
  .series-bar,.tools,.series-row,.member{display:flex;align-items:center;gap:12px}
  .series-bar,.member{justify-content:space-between}
  .series-bar,.tools{flex-wrap:wrap}
  .series-bar{margin-bottom:22px}
  .series-title{min-width:0}
  .series-page h2,.series-page h3,.series-page p,.series-fields p{margin:0;overflow-wrap:anywhere}
  .series-page p,.series-fields p,small{color:var(--muted);line-height:1.5}
  .series-page h2+p{margin-top:5px}
  .series-list{display:grid;gap:2px;background:var(--line);border-radius:16px;overflow:hidden}
  .series-row,.outing{width:100%;color:var(--ink);background:var(--surface);text-align:left;padding:16px;border:0}
  .series-row{border-radius:0;justify-content:flex-start;gap:16px}
  .series-row:focus-visible{outline-offset:-4px}
  .series-row span,.member span{flex:1;min-width:0;overflow-wrap:anywhere}
  .series-row strong,.outing strong{font-size:1.0625rem;font-weight:650;line-height:1.3}
  .series-row small,.member small,.outing small{display:block;font-size:.9375rem;font-weight:450;margin-top:3px}
  .series-empty{display:grid;justify-items:center;text-align:center;gap:14px;margin:clamp(52px,12vh,130px) auto 0;max-width:36ch}
  .series-empty :global(svg),.series-row :global(svg){color:var(--accent)}
  .series-empty .primary :global(svg){color:inherit}
  .outings{display:grid;gap:22px 16px;grid-template-columns:repeat(auto-fill,minmax(220px,1fr))}
  article{position:relative;min-width:0}
  .outing{display:block;height:100%;border-radius:16px;padding:6px 6px 14px}
  .cover{display:grid;place-items:center;position:relative;aspect-ratio:4/3;overflow:hidden;background:var(--bg);border-radius:12px;color:var(--accent)}
  .outing strong,.outing small{display:block;white-space:normal;overflow-wrap:anywhere;padding:0 7px}
  .outing strong{margin-top:10px}
  .detach{border-radius:50%;position:absolute;top:9px;right:9px;background:var(--surface);color:var(--ink)}
  .series-fields{display:grid;gap:16px;min-width:0;grid-template-columns:minmax(0,1fr);overflow-wrap:anywhere}
  .series-fields label:not(.download){display:grid;gap:7px;min-width:0}
  .series-fields input:not([type=checkbox]),.series-fields select{width:100%;min-width:0;max-width:100%;box-sizing:border-box;min-height:46px}
  .series-fields .download{display:flex;align-items:center;gap:10px;min-height:44px}
  .series-fields .danger{color:var(--danger)}
  .tools{gap:8px}
  .tools [aria-pressed=true]{background:var(--tint);color:var(--accent);border-color:var(--accent)}
  @media(hover:hover){.series-row:hover,.outing:hover{background:var(--tint)}}
  @media(max-width:560px){.outings{grid-template-columns:repeat(2,minmax(0,1fr));gap:16px 10px}.series-bar .tools{gap:6px}.series-bar .tools button{padding-inline:12px}.outing strong{font-size:1rem}.outing small{font-size:.875rem}}
</style>
