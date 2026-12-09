<script lang="ts">
 import {onDestroy} from 'svelte';
 import {ShieldCheck,Users,Link2,RefreshCw,Images} from '@lucide/svelte';
 import {api} from './api';
 import {deleteAlbumWording,type AlbumMention} from './delete-wording';
 export let ids:string[]=[];
 export let requestApi:(path:string)=>Promise<any>=api;
 /** Folders among `ids`: their contents may be in albums too, so the wording never claims a complete list. */
 export let folderIds:string[]=[];
 export let ready=false;
 let loading=true,error='',people:{id:string;name:string}[]=[],links=0,inOtherAlbums=false,albums:AlbumMention[]=[],request=0,lastKey='';
 $: key=ids.join(',')+'|'+folderIds.join(',');
 $: albumLines=deleteAlbumWording({albums,inOtherAlbums,folders:folderIds.length>0,count:ids.length});
 $: if(key!==lastKey){lastKey=key;void load();}
 async function load(){
  const version=++request,targets=[...ids],files=targets.filter(id=>!folderIds.includes(id));ready=false;loading=true;error='';people=[];links=0;inOtherAlbums=false;albums=[];
  try{
   const audiences:{people:{id:string;name:string}[];linkIds:string[];inOtherAlbums?:boolean}[]=[];
   // Bound concurrent lookups for large selections.
   for(let start=0;start<targets.length;start+=4){if(version!==request)return;audiences.push(...await Promise.all(targets.slice(start,start+4).map(id=>requestApi('/entries/'+id+'/deletion-impact'))));}
   if(version!==request)return;
   people=[...new Map(audiences.flatMap(item=>item.people).map(person=>[person.id,person])).values()].sort((a,b)=>a.name.localeCompare(b.name));
   links=new Set(audiences.flatMap(item=>item.linkIds)).size;
   inOtherAlbums=audiences.some(item=>item.inOtherAlbums);
   // Names the person's own albums from the owner-only audience. It only adds names: a
   // failed lookup leaves the albums unnamed and never blocks or unblocks deletion.
   if(files.length<=100)for(let start=0;start<files.length;start+=4){if(version!==request)return;const named=await Promise.all(files.slice(start,start+4).map(id=>requestApi('/entries/'+id+'/audience').catch(()=>null)));albums.push(...named.flatMap(item=>item?.albums||[]));}
   if(version!==request)return;albums=[...albums];ready=true;
  }catch(reason){if(version===request)error='Could not check who has access. Retry before deleting.';}finally{if(version===request)loading=false;}
 }
 onDestroy(()=>{request++;});
</script>

<div class="deletion-impact" aria-live="polite" aria-busy={loading}>
 {#if loading}<p class="impact-checking"><Users size={19}/>Checking who has access…</p>
 {:else if error}<div class="impact-error" role="alert"><p>{error}</p><button type="button" class="secondary small" onclick={load}><RefreshCw size={14}/>Retry</button></div>
 {:else if people.length||links||albums.length||inOtherAlbums}
  {#if people.length}<div class="impact-people"><div class="impact-avatars" aria-hidden="true">{#each people.slice(0,4) as person}<span>{person.name.trim().charAt(0).toUpperCase()}</span>{/each}</div><div><strong>{people.slice(0,4).map(person=>person.name).join(', ')}{people.length>4?' and '+(people.length-4)+' more':''}</strong><p>will lose access to {ids.length===1?'this item':'one or more selected items'}.</p></div></div>{#if people.length>4}<details><summary>See everyone affected ({people.length})</summary><ul>{#each people as person}<li>{person.name}</li>{/each}</ul></details>{/if}{/if}
  {#if links}<p class="impact-links"><Link2 size={18}/><span>Anyone using {links===1?'a shared link':links+' shared links'} will also lose access.</span></p>{/if}
  {#each albumLines as line}<p class="impact-links impact-albums"><Images size={18}/><span>{line}</span></p>{/each}
 {:else}<div class="impact-safe"><ShieldCheck size={22}/><div><strong>Safe to remove</strong><p>This {ids.length===1?'item isn’t':'selection isn’t'} shared. No one else will lose access.{#if folderIds.length} Photos inside leave any of your albums they are in.{/if}</p></div></div>{/if}
</div>
<p class="deletion-note">Copies already downloaded or saved by others will remain.</p>

<style>
 .deletion-impact{background:var(--surface-raised,var(--surface));border-radius:16px;padding:18px;margin:22px 0 12px;color:var(--ink,var(--surface));font-size:14px;line-height:1.5}
 .deletion-impact p{margin:0}.impact-albums :global(svg){color:var(--accent)}.impact-people,.impact-safe,.impact-checking,.impact-links{display:flex;align-items:center;gap:12px}.impact-people>div:last-child,.impact-safe>div{min-width:0;overflow-wrap:anywhere}.impact-people strong{font-weight:650}.impact-people p,.impact-safe p{color:var(--muted,var(--muted))}.impact-avatars{display:flex;flex-shrink:0;padding-left:6px}.impact-avatars span{display:grid;place-items:center;width:34px;height:34px;border:3px solid var(--surface-raised,var(--surface));border-radius:50%;margin-left:-6px;background:var(--sky-wash);color:var(--blue);font-size:13px;font-weight:650}.impact-safe>:global(svg){flex-shrink:0;color:var(--blue)}.impact-links :global(svg){flex-shrink:0}.impact-links{margin-top:12px!important}.impact-links:first-child{margin-top:0!important}.impact-error .secondary{margin-top:10px}.deletion-note{font-size:12px;color:var(--muted,var(--muted));line-height:1.5;margin:0 0 18px}details{margin-top:12px}summary{cursor:pointer}ul{margin:8px 0;padding-left:20px;max-height:160px;overflow:auto}
 @media(max-width:480px){.impact-people{align-items:flex-start;flex-direction:column}.deletion-impact{padding:16px}}
</style>
