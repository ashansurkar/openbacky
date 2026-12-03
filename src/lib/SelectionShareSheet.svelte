<script lang="ts">
  // Sharing a selection (plan "Sharing model"): New shared album, Add to an album,
  // Share just these (a hidden collection) and Send a link, in that order. A mixed
  // selection can't make an album, so Share just these leads. One file never gets
  // here: it keeps today's file sharing. Files stay where they are.
  import {Images,ImagePlus,EyeOff,Link2} from '@lucide/svelte';
  import Sheet from './shell/Sheet.svelte';
  import WhaleLoader from './WhaleLoader.svelte';
  import {api,type Entry} from './api';
  import {selectionShare,shareTitle,type ShareOptionId} from './selection-share';

  let {open=$bindable(false),items,canAlbum=true,origin=null,onCreated,onAddToAlbum,onDone=()=>{}}:{
    open?:boolean;items:Entry[];canAlbum?:boolean;origin?:HTMLElement|null;
    onCreated:(albumId:string,way:'household'|'link')=>void;onAddToAlbum:()=>void;onDone?:()=>void;
  }=$props();

  const share=$derived(selectionShare(items,{canAlbum}));
  const options=$derived(share.kind==='sheet'?share.options:[]);
  const media=$derived(share.kind==='sheet'&&share.other===0);
  let choice=$state<ShareOptionId>('new-album'),title=$state(''),busy=$state(false),error=$state(''),shownFor='';
  $effect(()=>{if(open){const key=items.map(item=>item.id).join(',');if(key!==shownFor){shownFor=key;choice=share.kind==='sheet'?share.lead:'just-these';title=shareTitle(items.length,media);error='';}}else shownFor='';});
  const copy:Record<ShareOptionId,{label:string;detail:string;icon:typeof Images}>={
    'new-album':{label:'New shared album',detail:'Make an album of these and choose who can see it. You can add more later.',icon:Images},
    'add-album':{label:'Add to an album',detail:'Put them in albums that are already shared.',icon:ImagePlus},
    'just-these':{label:'Share just these',detail:'A private collection of exactly these files. It isn’t listed in Albums, and any file type works.',icon:EyeOff},
    'link':{label:'Send a link',detail:'Anyone with the link can open these until it expires.',icon:Link2},
  };
  const action=$derived(choice==='new-album'?'Create and share':choice==='add-album'?'Choose albums':choice==='link'?'Create link':'Continue');
  async function submit(event:SubmitEvent){
    event.preventDefault();if(busy)return;
    if(choice==='add-album'){open=false;onAddToAlbum();return;}
    if(!title.trim())return;busy=true;error='';
    try{
      const hidden=choice!=='new-album',result=await api('/albums','POST',{title:title.trim(),hidden,entryIds:items.map(item=>item.id)});
      open=false;onDone();onCreated(result.album.id,choice==='link'?'link':'household');
    }catch(reason){error=(reason as Error).message;}
    finally{busy=false;}
  }
</script>

<Sheet bind:open title={'Share '+items.length+(media?(items.length===1?' photo':' photos'):(items.length===1?' file':' files'))} description="Files stay where they are. Nothing is moved or copied." {origin} className="selection-share-sheet" closeLabel="Close sharing">
  <form class="selection-share" onsubmit={submit}>
    <div class="share-options" role="radiogroup" aria-label="How to share">
      {#each options as option (option.id)}{@const text=copy[option.id]}<label class="share-option" class:on={choice===option.id} class:unavailable={!option.available}>
        <input type="radio" name="selection-share" value={option.id} bind:group={choice} disabled={!option.available}/>
        <span class="share-option-icon" aria-hidden="true"><text.icon size={22}/></span>
        <span><strong>{text.label}</strong><small>{option.available?text.detail:option.reason+' Deselect other files to use this.'}</small></span>
      </label>{/each}
    </div>
    {#if choice!=='add-album'}<label>{choice==='new-album'?'Album name':'Collection name'}<input bind:value={title} required maxlength={200}/></label>{/if}
    {#if error}<div class="error" role="alert">{error}</div>{/if}
    <div class="modal-actions"><button type="button" class="secondary" disabled={busy} onclick={()=>open=false}>Cancel</button><button class="primary" disabled={busy||(choice!=='add-album'&&!title.trim())}>{#if busy}<WhaleLoader fullscreen={false} size={18}/>{/if}{action}</button></div>
  </form>
</Sheet>

<style>
  .selection-share{display:grid;gap:14px}
  .share-options{display:grid;gap:8px}
  .share-option{position:relative;display:flex;align-items:center;gap:14px;min-height:72px;margin:0;padding:12px 14px;border-radius:22px;background:var(--bg);cursor:pointer;transition:background-color var(--spring-fade-fast-duration,.15s) var(--spring-fade-fast,ease)}
  .share-option input{position:absolute;width:1px;height:1px;opacity:0}
  .share-option.on{background:var(--tint);box-shadow:0 0 0 2px var(--accent)}
  .share-option:has(input:focus-visible){outline:3px solid var(--accent);outline-offset:2px}
  .share-option.unavailable{cursor:default;opacity:.6}
  .share-option strong,.share-option small{display:block}.share-option strong{font-size:1rem;font-weight:650}.share-option small{margin-top:3px;color:var(--muted);font-size:.8125rem;line-height:1.4}
  .share-option-icon{display:grid;place-items:center;flex:0 0 44px;width:44px;height:44px;border-radius:15px;background:var(--surface);color:var(--accent)}
  .share-option.on .share-option-icon{background:var(--accent);color:var(--on-accent)}
  /* Options arrive in a short cascade; a tap is accepted straight away. */
  @media(prefers-reduced-motion:no-preference){
    .share-option{animation:share-option-in var(--spring-space-fast-duration,.35s) var(--spring-space-fast,ease-out) both}
    .share-option:nth-child(2){animation-delay:35ms}.share-option:nth-child(3){animation-delay:70ms}.share-option:nth-child(4){animation-delay:105ms}
  }
  @keyframes share-option-in{from{opacity:0;transform:translateY(12px)}}
</style>
