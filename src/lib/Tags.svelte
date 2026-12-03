<script lang="ts">
  import {api} from './api';
  import {Tag,X,Pencil,Check} from '@lucide/svelte';
  export let entryId:string;
  export let albumId='';
  export let canEdit=true;
  export let canManage=true;
  let tags:{id:string;name:string}[]=[],name='',editing='',busy=false,error='',loaded='';
  $: key=entryId+':'+albumId;
  $: if(key!==loaded){loaded=key;void load(key);}
  function path(id=''){return '/organization/tags'+(id?'/'+id:'')+'?'+new URLSearchParams({entry:entryId,...(albumId?{album:albumId}:{})});}
  async function load(target:string){tags=[];error='';try{const data=await api(path());if(target===key)tags=data.tags;}catch(reason){if(target===key)error=(reason as Error).message;}}
  async function save(event:SubmitEvent){event.preventDefault();if(busy)return;const target=key;busy=true;error='';try{const data=await api(path(editing),editing?'PATCH':'POST',{name});if(target===key){tags=data.tags;name='';editing='';}}catch(reason){error=(reason as Error).message;}finally{busy=false;}}
  async function remove(id:string){busy=true;error='';const target=key;try{const data=await api(path(id),'DELETE',{});if(target===key)tags=data.tags;}catch(reason){error=(reason as Error).message;}finally{busy=false;}}
</script>
<section class="tags" aria-label={albumId?'Album tags':'Private tags'}>
  <h3><Tag size={16}/>{albumId?'Album tags':'Private tags'}</h3><p>{albumId?'Visible to people with access to this album.':'Only visible in your private library.'}</p>
  <div class="tag-list">{#each tags as tag (tag.id)}<span>{tag.name}{#if canManage}<button class="icon-button" aria-label={'Rename tag '+tag.name} disabled={busy} onclick={()=>{editing=tag.id;name=tag.name;}}><Pencil size={14}/></button>{/if}{#if canEdit}<button class="icon-button" aria-label={'Remove tag '+tag.name+' from file'} disabled={busy} onclick={()=>remove(tag.id)}><X size={14}/></button>{/if}</span>{/each}</div>
  {#if canEdit}<form onsubmit={save}><input aria-label={editing?'New tag name':'Tag name'} bind:value={name} maxlength="40" required placeholder="Add a tag"/><button class="secondary small" disabled={busy||!name.trim()}><Check size={16}/>{editing?'Rename':'Add tag'}</button>{#if editing}<button type="button" class="secondary small" onclick={()=>{editing='';name='';}}>Cancel</button>{/if}</form>{/if}
  {#if error}<p class="error" role="alert">{error}</p>{/if}
</section>
<style>
  .tags{margin:16px 0;padding:16px;border:1px solid var(--line);border-radius:12px;background:var(--surface,var(--surface));color:var(--ink)}.tags h3{display:flex;gap:8px;align-items:center;font-size:.875rem}.tags>p{color:var(--muted);font-size:.75rem;margin:6px 0 12px}.tag-list{display:flex;gap:8px;flex-wrap:wrap}.tag-list>span{display:inline-flex;align-items:center;gap:6px;padding:4px 8px;background:var(--soft);border-radius:8px;font-size:.8rem}.tag-list button{min-width:36px;min-height:36px}.tags form{display:flex;gap:8px;margin-top:12px;flex-wrap:wrap}.tags input{flex:1;min-width:120px}.tags :global(.icon-button){color:var(--ink)}
</style>
