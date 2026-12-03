<script lang="ts">
  import PullToRefresh from './PullToRefresh.svelte';
 import {onMount,onDestroy} from 'svelte';
 import {Folder,Images,File,FileText,ChevronRight,Users,LockKeyhole} from '@lucide/svelte';
 import {api,bytes} from './api';
 import {sharePerson,shareRole,shareExpiry,type ReceivedShare} from './received';
 import Thumbnail from './Thumbnail.svelte';
 import ContentSkeleton from './ContentSkeleton.svelte';
 export let onOpen:(id:string)=>void;
 let shares:ReceivedShare[]=[],cursor:string|null=null,loading=true,error='',failedMore=false,request=0;
 async function load(more=false){const current=++request;loading=true;error='';failedMore=more;try{const value=await api('/recipient-shares?direction=received'+(more&&cursor?'&cursor='+encodeURIComponent(cursor):''));if(current!==request)return;shares=more?[...new Map([...shares,...value.shares].map(share=>[share.id,share])).values()]:value.shares;cursor=value.nextCursor;}catch(reason){if(current===request)error=(reason as Error).message;}finally{if(current===request)loading=false;}}
 onMount(()=>void load());onDestroy(()=>request++);
 let kind:'all'|ReceivedShare['type']='all';
 const kinds:['all'|ReceivedShare['type'],string][]=[['all','All'],['album','Albums'],['folder','Folders'],['file','Files']];
 $: counts={all:shares.length,album:0,folder:0,file:0,...Object.fromEntries(kinds.slice(1).map(([value])=>[value,shares.filter(share=>share.type===value).length]))} as Record<string,number>;
 $: if(kind!=='all'&&!counts[kind])kind='all';
 $: shown=kind==='all'?shares:shares.filter(share=>share.type===kind);
 // From others is grouped by who shared, in the order their newest share arrived.
 $: senders=[...shown.reduce((groups,share)=>{const key=share.person.username||share.person.display_name||'member',group=groups.get(key)||{key,name:sharePerson(share.person),username:share.person.username,shares:[] as ReceivedShare[]};group.shares.push(share);return groups.set(key,group);},new Map<string,{key:string;name:string;username:string|null;shares:ReceivedShare[]}>()).values()];
</script>
<PullToRefresh refresh={()=>load()} disabled={loading}/>
<section class="received-hub" aria-label="Items shared with you" aria-busy={loading}>
 {#if error}<div class="error" role="alert">{error}<button class="secondary" disabled={loading} onclick={()=>load(failedMore)}>Try again</button></div>{/if}
 {#if loading&&!shares.length}<ContentSkeleton mode="rows" label="Loading shared items…"/>
 {:else if !shares.length&&!error}<div class="empty"><div class="empty-icon"><Users size={34}/></div><h2>Nothing shared with you yet.</h2><p>Files, folders and albums shared with your account appear here.</p></div>
 {:else if shares.length}{#if kinds.slice(1).filter(([value])=>counts[value]).length>1}<div class="album-scope received-kinds" role="group" aria-label="Show shared items">{#each kinds.filter(([value])=>counts[value]) as [value,label] (value)}<button type="button" class:active={kind===value} aria-pressed={kind===value} onclick={()=>kind=value}>{label}<small>{counts[value]}{cursor?'+':''}</small></button>{/each}</div>{/if}
  <div class="received-groups">{#each senders as group (group.key)}<section class="received-group" aria-label={'From '+group.name}>
   <h3 class="received-from"><span class="sender-avatar" aria-hidden="true">{group.name.replace(/^@/,'').slice(0,1).toUpperCase()}</span>From {group.name}{#if group.username&&group.name!=='@'+group.username}<small>@{group.username}</small>{/if}</h3>
   <div class="received-list">{#each group.shares as share (share.id)}
    <button class="received-row" class:album={share.type==='album'} onclick={()=>onOpen(share.id)} aria-label={'Open '+share.name}>
     <span class="received-icon" class:folder={share.type==='folder'}>{#if share.type==='album'}<Images size={26}/>{:else if share.type==='folder'}<Folder size={26}/>{:else if ['image','video','pdf'].includes(share.kind||'')}<Thumbnail path={'/received/'+share.id+'/thumbnail'} kind={share.kind as 'image'|'video'|'pdf'}/>{:else if /\.pdf$/i.test(share.name)}<FileText size={25}/>{:else}<File size={25}/>{/if}</span>
     <span class="received-copy"><strong>{share.name}</strong><span class="sender">Shared by {sharePerson(share.person)}{#if share.person.username&&share.person.display_name}<span>@{share.person.username}</span>{/if}</span><span class="received-meta"><span>{share.type==='album'?'Album':share.type==='folder'?'Folder':bytes(share.size)}</span><span class="received-role">{shareRole(share.permission)}</span><span class="received-expiry">{shareExpiry(share.expires_at)}</span>{#if !share.allow_download}<span class="restriction"><LockKeyhole size={12}/>No downloads</span>{/if}</span></span>
     <ChevronRight size={19}/>
    </button>
   {/each}</div>
  </section>{/each}</div>{/if}
 {#if cursor}<div class="received-more"><button class="secondary" disabled={loading} onclick={()=>load(true)}>{loading?'Loading more…':'Load more shares'}</button></div>{/if}
</section>
<style>
 .received-hub{max-width:960px}.received-kinds{display:flex;flex-wrap:wrap;gap:6px;margin:0 0 16px}
 .received-kinds button{display:inline-flex;align-items:center;gap:6px;min-height:40px;padding:0 14px;border-radius:var(--radius-pill);background:var(--surface);box-shadow:0 0 0 1px var(--line);color:var(--ink);font-size:.875rem;font-weight:600}
 .received-kinds button small{color:var(--muted);font-size:.75rem}.received-kinds button.active{background:var(--accent);box-shadow:none;color:var(--on-accent)}.received-kinds button.active small{color:var(--shell-muted)}
 .received-groups{display:grid;gap:22px}
 .received-from{display:flex;align-items:center;gap:10px;margin:0 0 10px;font-size:1rem;font-weight:650}.received-from small{color:var(--muted);font-size:.8125rem;font-weight:500}
 .sender-avatar{display:grid;place-items:center;width:32px;height:32px;border-radius:50%;background:var(--tint);color:var(--accent);font-size:.8125rem;font-weight:700}
 .received-list{display:grid;gap:8px}
 .received-row{display:flex;align-items:center;gap:14px;width:100%;min-height:76px;padding:12px 14px;border-radius:24px;background:var(--surface);box-shadow:0 0 0 1px var(--line);color:var(--ink);text-align:left;transition:transform var(--spring-space-fast-duration,.35s) var(--spring-space-fast,ease-out)}
 .received-row:hover{box-shadow:0 0 0 1px var(--accent)}.received-row:active{transform:scale(.985)}.received-row:focus-visible{outline:3px solid var(--accent);outline-offset:2px}
 .received-icon{display:grid;place-items:center;flex:0 0 52px;width:52px;height:52px;border-radius:16px;overflow:hidden;background:var(--tint);color:var(--accent)}
 .received-icon :global(.thumbnail){width:100%;height:100%}
 .received-copy{display:grid;gap:4px;flex:1;min-width:0}.received-copy>strong{font-size:1rem;font-weight:650;overflow-wrap:anywhere}
 .sender,.received-meta{font-size:.8125rem;color:var(--muted)}.sender>span{margin-left:8px}
 .received-meta{display:flex;align-items:center;flex-wrap:wrap;gap:4px 12px}
 .received-role{padding:1px 10px;border-radius:var(--radius-pill);background:var(--tint);color:var(--accent);font-weight:650}
 .restriction{display:inline-flex;align-items:center;gap:4px}
 .received-row>:global(svg){flex-shrink:0;color:var(--muted)}
 .received-more{display:flex;justify-content:center;padding-top:20px}.received-hub>.error{margin-bottom:16px}
 .empty{display:grid;justify-items:center;padding:56px 24px;border-radius:28px;background:var(--surface);text-align:center}.empty-icon{display:grid;place-items:center;width:80px;height:80px;border-radius:24px;background:var(--tint);color:var(--accent)}.empty h2{margin:16px 0 6px;font-size:1.125rem}.empty p{margin:0;color:var(--muted)}
 @media(max-width:600px){.received-row{gap:12px;padding:10px 12px}.received-icon{flex-basis:46px;width:46px;height:46px}}
 @media(prefers-reduced-motion:reduce){.received-row{transition:none}.received-row:active{transform:none}}
</style>
