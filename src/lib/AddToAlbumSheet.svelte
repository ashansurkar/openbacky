<script lang="ts">
  // Add to an album from Photos (selection bar, long-press sheet or viewer): New
  // album first, named inline, then the albums you can add to, most recently updated
  // first, with search. Tick more than one. Albums hold photos and videos only, so
  // other files are counted as skipped with Share just these offered instead.
  import {tick} from 'svelte';
  import {Plus,Search,Check,ImagePlus,Share2,FolderOpen} from '@lucide/svelte';
  import Sheet from './shell/Sheet.svelte';
  import ShareCheck from './ShareCheck.svelte';
  import WhaleLoader from './WhaleLoader.svelte';
  import {api,allPages,type Entry} from './api';
  import {addButtonLabel,addSummary,addToAlbums,addableAlbums,albumAddPlan,albumSheetTitle,failedItems,skippedNote,type AlbumChoice,type AlbumAddResult} from './album-add';

  let {open=$bindable(false),items,userId,origin=null,onDone=()=>{},onOpenAlbum=()=>{},onShareAlbum=()=>{},onShareJustThese}:{
    open?:boolean;items:Entry[];userId:string;origin?:HTMLElement|null;
    onDone?:(failed:string[])=>void;onOpenAlbum?:(album:AlbumChoice)=>void;onShareAlbum?:(album:AlbumChoice)=>void;onShareJustThese?:()=>void;
  }=$props();

  let albums=$state<AlbumChoice[]>([]),loading=$state(false),loadError=$state(''),query=$state(''),chosen=$state<string[]>([]),creating=$state(false),newTitle=$state(''),busy=$state(false),error=$state(''),results=$state<AlbumAddResult[]|null>(null),created=$state<AlbumChoice|null>(null),nameInput=$state<HTMLInputElement|null>(null),shown=$state<Entry[]>([]),wasOpen=false;
  // The items are kept from when the sheet opened: the page clears its selection after adding.
  const plan=$derived(albumAddPlan(shown));
  const choices=$derived(addableAlbums(albums,userId,query));
  const picked=$derived(albums.filter(album=>chosen.includes(album.id)));
  const ready=$derived(!busy&&plan.media.length>0&&(picked.length>0||(creating&&!!newTitle.trim())));

  $effect(()=>{if(open&&!wasOpen){wasOpen=true;shown=[...items];reset();void load();}else if(!open)wasOpen=false;});
  function reset(){query='';chosen=[];creating=false;newTitle='';error='';results=null;created=null;}
  async function load(){loading=true;loadError='';try{albums=await allPages('/albums','albums');creating=!addableAlbums(albums,userId).length;}catch(reason){loadError=(reason as Error).message;}finally{loading=false;}}
  async function startNew(){creating=true;await tick();nameInput?.focus();}
  function toggle(id:string){chosen=chosen.includes(id)?chosen.filter(value=>value!==id):[...chosen,id];}
  async function submit(event:SubmitEvent){
    event.preventDefault();if(!ready)return;busy=true;error='';
    try{
      let targets=[...picked];
      if(creating&&newTitle.trim()){const made=(await api('/albums','POST',{title:newTitle.trim()})).album as AlbumChoice;created=made;targets=[made,...targets];}
      const done=await addToAlbums(targets,plan.media,(path,entryId)=>api(path,'POST',{entryId}));
      if(!done.some(result=>result.added)){error=addSummary(done);return;}
      results=done;onDone(failedItems(done));
    }catch(reason){error=(reason as Error).message;}
    finally{busy=false;}
  }
  const firstAlbum=$derived(results?.find(result=>result.added)?.album??null);
</script>

<Sheet bind:open title={results?'Added to '+(results.filter(result=>result.added).length===1?firstAlbum?.title:results.filter(result=>result.added).length+' albums'):albumSheetTitle(plan.media.length)} {origin} className="add-to-album-sheet" closeLabel="Close add to album">
  {#if results}
    <div class="album-added">
      <ShareCheck label={addSummary(results)}/>
      <p>Nothing was copied. The photos stay where they are, and each album points at them.</p>
      <div class="album-added-actions">
        {#if firstAlbum}<button type="button" class="secondary" onclick={()=>{open=false;onOpenAlbum(firstAlbum!);}}><FolderOpen size={18}/>Open album</button>{/if}
        {#if created&&results.some(result=>result.album.id===created?.id&&result.added)}<button type="button" class="primary" onclick={()=>{open=false;onShareAlbum(created!);}}><Share2 size={18}/>Share it</button>{/if}
        <button type="button" class="secondary" onclick={()=>open=false}>Done</button>
      </div>
    </div>
  {:else}
    <form class="add-to-album" onsubmit={submit}>
      {#if plan.skipped}<div class="skipped-note" role="note"><p>{skippedNote(plan.skipped)}</p>{#if onShareJustThese}<button type="button" class="secondary small" onclick={()=>{open=false;onShareJustThese?.();}}>Share just these instead</button>{/if}</div>{/if}
      {#if !plan.media.length}<p class="field-help">There are no photos or videos to add.</p>{:else}
      <div class="album-choices" role="group" aria-label="Albums">
        <div class="album-choice new-album" class:on={creating}>
          {#if creating}<label class="new-album-name"><span class="choice-icon" aria-hidden="true"><Plus size={20}/></span><span class="visually-hidden">New album name</span><input bind:this={nameInput} bind:value={newTitle} maxlength="200" placeholder="Name the new album" autocomplete="off" aria-label="New album title"/></label>
          {:else}<button type="button" class="new-album-button" onclick={startNew}><span class="choice-icon" aria-hidden="true"><Plus size={20}/></span><span><strong>New album</strong><small>Name it, then create and add</small></span></button>{/if}
        </div>
        {#if albums.length>6}<label class="album-search"><Search size={18} aria-hidden="true"/><input type="search" bind:value={query} placeholder="Search albums" aria-label="Search albums"/></label>{/if}
        {#if loading}<p role="status" class="field-help">Loading albums…</p>
        {:else if loadError}<div class="error" role="alert">{loadError}<button type="button" onclick={load}>Try again</button></div>
        {:else}{#each choices as album (album.id)}<label class="album-choice" class:on={chosen.includes(album.id)}><input type="checkbox" checked={chosen.includes(album.id)} onchange={()=>toggle(album.id)}/><span class="choice-icon" aria-hidden="true">{#if chosen.includes(album.id)}<Check size={18} strokeWidth={3}/>{:else}<ImagePlus size={18}/>{/if}</span><span><strong>{album.title}</strong><small>{album.item_count??0} item{album.item_count===1?'':'s'}{album.received_share_id?' · Shared with you':''}</small></span></label>{/each}
          {#if !choices.length&&query}<p class="field-help">No albums match “{query}”.</p>{/if}{/if}
      </div>{/if}
      {#if error}<div class="error" role="alert">{error}</div>{/if}
      <p class="field-help">Nothing is copied. Each album points at the photos where they already are.</p>
      <div class="modal-actions"><button type="button" class="secondary" disabled={busy} onclick={()=>open=false}>Cancel</button><button class="primary" disabled={!ready}>{#if busy}<WhaleLoader fullscreen={false} size={18}/>{/if}{addButtonLabel(picked,creating&&!!newTitle.trim())}</button></div>
    </form>
  {/if}
</Sheet>

<style>
  .add-to-album{display:grid;gap:14px}
  .skipped-note{display:grid;gap:8px;padding:12px 14px;border-radius:18px;background:var(--tint)}.skipped-note p{margin:0;font-size:.875rem;line-height:1.5}.skipped-note button{justify-self:start;min-height:44px}
  .album-choices{display:grid;padding:2px 12px;border-radius:20px;background:var(--bg)}
  .album-choice{display:flex;align-items:center;gap:12px;min-height:60px;margin:0;padding:8px 0;cursor:pointer}
  .album-choice+.album-choice,.album-choices>*+.album-choice{border-top:1px solid var(--line)}
  .album-choice input[type=checkbox]{position:absolute;width:1px;height:1px;opacity:0}
  .album-choice strong,.album-choice small{display:block}.album-choice strong{font-weight:600;overflow-wrap:anywhere}.album-choice small{margin-top:2px;color:var(--muted);font-size:.8125rem}
  .choice-icon{display:grid;place-items:center;flex:0 0 40px;width:40px;height:40px;border-radius:14px;background:var(--surface);color:var(--accent);box-shadow:0 0 0 1px var(--line);transition:background-color var(--spring-fade-fast-duration,.15s) var(--spring-fade-fast,ease)}
  .album-choice.on .choice-icon{background:var(--accent);color:var(--on-accent);box-shadow:none}
  .album-choice:has(input:focus-visible){outline:3px solid var(--accent);outline-offset:2px;border-radius:12px}
  .new-album-button{display:flex;align-items:center;justify-content:flex-start;gap:12px;width:100%;min-height:56px;padding:0;color:var(--ink);text-align:left}
  .new-album .choice-icon{background:var(--accent);color:var(--on-accent);box-shadow:none}
  .new-album-name{display:flex;align-items:center;gap:12px;width:100%;margin:0}.new-album-name input{flex:1;min-width:0;min-height:44px}
  .album-search{display:flex;align-items:center;gap:8px;min-height:48px;margin:6px 0;padding:0 12px;border-radius:var(--radius-pill);background:var(--surface);box-shadow:0 0 0 1px var(--line);color:var(--muted)}.album-search input{flex:1;min-width:0;min-height:44px;padding:0;border:0!important;background:transparent!important;box-shadow:none!important;outline:0}
  .album-added{display:grid;gap:12px}.album-added p{margin:0;color:var(--muted);line-height:1.5}
  .album-added-actions{display:flex;flex-wrap:wrap;gap:8px}.album-added-actions button{min-height:48px}
  @media(prefers-reduced-motion:no-preference){.album-choices>*{animation:choice-in var(--spring-space-fast-duration,.35s) var(--spring-space-fast,ease-out) both}.album-choices>:nth-child(2){animation-delay:30ms}.album-choices>:nth-child(n+3){animation-delay:60ms}}
  @keyframes choice-in{from{opacity:0;transform:translateY(8px)}}
</style>
