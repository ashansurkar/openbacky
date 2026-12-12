<script lang="ts">
  import PullToRefresh from '$lib/PullToRefresh.svelte';
 import PushSettings from './PushSettings.svelte';
 import ContentSkeleton from './ContentSkeleton.svelte';
 import {onMount} from 'svelte';
 import {api} from './api';
 import {inboxDay,inboxRelative,inboxExact,inboxClock} from './inbox-time';
 import {Bell,Check,CheckCheck,RefreshCw,Images,Heart,UserRound,ShieldAlert,ChevronRight,ChevronDown,Settings} from '@lucide/svelte';
 import './you-sections.css';
 export let onOpen:(path:string)=>void;
 export let onSummary:(text:string)=>void=()=>{};
 $: onSummary(error?'Activity unavailable':!hasLoaded?'Checking activity…':unread?unread+' unread':'All caught up');
 export let onUnread:(count:number)=>void;
 type Item={id:number;revision:number;kind:string;message:string;title:string;path:string|null;created:number;read:boolean};
 let items:Item[]=[],nextCursor:string|null=null,unread=0,hasLoaded=false,loading=false,error='',onlyUnread=false,now=Date.now(),alive=true;
 $: visible=items.filter(item=>!onlyUnread||!item.read).sort((a,b)=>b.created-a.created||b.id-a.id);
 $: visibleUnread=visible.filter(item=>!item.read);
 $: days=visible.reduce((list:{label:string;items:Item[]}[],item)=>{const label=inboxDay(item.created,now);if(list.at(-1)?.label===label)list.at(-1)!.items.push(item);else list.push({label,items:[item]});return list;},[]);
 async function load(more=false,quiet=false){
  if(loading)return;loading=true;if(!quiet)error='';
  try{
   let cursor=more?nextCursor:null,loaded:Item[]=[],data:any;
   const target=more?30:Math.max(30,items.length);
   do{const params=new URLSearchParams({limit:String(Math.min(100,target-loaded.length))});if(cursor)params.set('cursor',cursor);
    data=await api('/notifications?'+params);loaded.push(...data.notifications);cursor=data.nextCursor;
   }while(!more&&cursor&&loaded.length<target);
   if(!alive)return;
   items=[...new Map((more?[...items,...loaded]:loaded).map(item=>[item.id,item])).values()];nextCursor=cursor;unread=data.unread;hasLoaded=true;error='';onUnread(unread);
  }catch(reason){if(alive&&!quiet)error=(reason as Error).message;}finally{if(alive)loading=false;}
 }
 async function mark(item?:Item){
  if(loading)return false;const selected=item?[item]:visibleUnread;if(!selected.length)return true;loading=true;error='';let matched=true;
  try{
   for(let start=0;start<selected.length;start+=40){
    const chunk=selected.slice(start,start+40);
    const path=item?'/notifications/'+item.id+'/read?revision='+item.revision:'/notifications/read?items='+encodeURIComponent(chunk.map(row=>row.id+':'+row.revision).join(','));
    const data=await api(path,'POST',{});if(!alive)return false;
    const read=new Set<number>(data.readIds);items=items.map(row=>read.has(row.id)?{...row,read:true}:row);
    unread=data.unread;onUnread(unread);if(item&&!read.has(item.id)&&!item.read)matched=false;
   }
   return matched;
  }catch(reason){if(alive)error=(reason as Error).message;return false;}finally{if(alive)loading=false;}
 }
 async function open(item:Item){if(!item.path||loading)return;if(item.read||await mark(item))onOpen(item.path);else if(!error){await load();error='New activity arrived in this update. Review it before opening.';}}
 onMount(()=>{
  void load();const timer=setInterval(()=>{now=Date.now();if(document.visibilityState==='visible')void load(false,true);},30000);
  const resume=()=>{if(document.visibilityState==='visible')void load(false,true);};
  document.addEventListener('visibilitychange',resume);
  return()=>{alive=false;clearInterval(timer);document.removeEventListener('visibilitychange',resume);};
 });
</script>
<PullToRefresh refresh={()=>load()} disabled={loading}/>
<section class="file-panel inbox you-reveal" aria-label="Inbox activity" aria-busy={loading}>
 <div class="inbox-toolbar">
  <div class="inbox-summary"><Bell size={19}/><span>{error?'Activity unavailable':!hasLoaded?'Checking activity…':unread?unread+' unread':'All caught up'}</span></div>
  <div class="inbox-filters" role="group" aria-label="Filter activity">
   <button class:chosen={!onlyUnread} aria-pressed={!onlyUnread} onclick={()=>onlyUnread=false}>All activity</button>
   <button class:chosen={onlyUnread} aria-pressed={onlyUnread} onclick={()=>onlyUnread=true}>Unread</button>
  </div>
  <button class="secondary refresh" aria-label="Refresh Inbox" title="Refresh Inbox" disabled={loading} onclick={()=>load()}><RefreshCw size={17}/></button>
  {#if visibleUnread.length}<button class="secondary mark-visible" disabled={loading} onclick={()=>mark()}><CheckCheck size={16}/>Mark visible as read</button>{/if}
 </div>
 {#if error}<p class="error you-error" role="alert">{error}</p>{/if}
 <div role="status" class="visually-hidden">{unread} unread notifications</div>
 {#if loading&&!items.length}<ContentSkeleton mode="rows" label="Loading notifications…"/>
 {:else if !visible.length&&!error&&hasLoaded}<div class="empty you-empty"><span class="you-backy" aria-hidden="true"><img class="backy-mark" src="/icons/brand/whale-128.png" alt="" width="48" height="48"/></span><h3>{onlyUnread?'No unread activity here.':'You’re all caught up.'}</h3><p>{onlyUnread&&nextCursor?'Load older activity to check for more unread updates.':'Sharing and album updates will appear here.'}</p></div>{/if}
 {#each days as day (day.label)}<h2 class="day-heading">{day.label}</h2><div class="inbox-day you-list">{#each day.items as item (item.id)}
  <article class:unread={!item.read}>
   <span class="event-icon you-icon" aria-hidden="true">{#if item.kind==='contribution'}<Images size={20}/>{:else if item.kind==='reaction'}<Heart size={20}/>{:else if item.kind==='access-removed'}<ShieldAlert size={20}/>{:else if item.kind==='private-share'||item.kind==='album-access'||item.kind==='album-shared'||item.kind==='share-access'||item.kind==='access-request'}<UserRound size={20}/>{:else}<Bell size={20}/>{/if}</span>
   {#if item.path}<button class="row-content you-press" disabled={loading} aria-label={item.message+' — '+item.title+'. Open content'} onclick={()=>open(item)}><strong>{item.message}</strong><span class="target">{item.title}</span><span class="row-time"><time datetime={new Date(item.created).toISOString()} title={inboxExact(item.created)}>{inboxClock(item.created)}</time><span>{inboxRelative(item.created,now)}</span></span></button>
   {:else}<div class="row-content unavailable"><strong>{item.message}</strong><span class="target">{item.title}</span><span class="row-time"><time datetime={new Date(item.created).toISOString()} title={inboxExact(item.created)}>{inboxClock(item.created)}</time><span>{inboxRelative(item.created,now)}</span></span></div>{/if}
   <div class="row-actions">{#if !item.read}<span class="unread-dot" role="img" aria-label="Unread"></span><button class="mark-read" aria-label={'Mark read: '+item.message+' — '+item.title} title="Mark read" disabled={loading} onclick={()=>mark(item)}><Check size={18}/></button>{:else if item.path}<ChevronRight size={18} aria-hidden="true"/>{/if}</div>
  </article>
 {/each}</div>{/each}
 {#if nextCursor}<div class="panel-footer"><button class="secondary" disabled={loading} onclick={()=>load(true)}>Load older activity</button></div>{/if}
 <details class="inbox-settings"><summary><Settings size={18} aria-hidden="true"/><span>Notification settings and history</span><ChevronDown class="inbox-settings-chevron" size={18} aria-hidden="true"/></summary><PushSettings/><p class="field-help">Activity is kept for 90 days, up to 500 updates. Shared content opens only while you have access.</p></details>
</section>
<style>
  /* Filters and refresh share the first row; Mark visible as read follows them and wraps to its own
     row when the width or text size leaves no room. Each day is a grouped card; the unread count lives in the page header. */
  .inbox{max-width:820px;border:0!important;border-radius:0!important;background:transparent!important}
  .inbox-toolbar{display:flex;flex-wrap:wrap;align-items:center;gap:8px 6px;margin-bottom:12px}
  .inbox .inbox-summary{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)}
  .inbox-toolbar>button{min-height:44px}.refresh{min-width:44px;margin-left:auto;padding:0!important}
  .inbox-filters{display:flex;flex:none;gap:2px;padding:4px;border-radius:var(--radius-pill);background:var(--surface);box-shadow:inset 0 0 0 1px var(--line)}.inbox-filters button{min-height:40px;padding:8px 16px;border:0;border-radius:var(--radius-pill);background:transparent;color:var(--muted);font-weight:600;white-space:nowrap;transition:background-color var(--spring-fade-fast-duration) var(--spring-fade-fast)}.inbox-filters button.chosen{background:var(--tint);color:var(--accent)}.inbox-filters button:focus-visible{outline:3px solid var(--accent);outline-offset:2px}
  .day-heading{margin:14px 0 8px 4px;font-size:1rem;font-weight:650;color:var(--ink)}
  .inbox article{display:flex;align-items:center;gap:12px;padding:4px 4px 4px 10px;border-radius:18px}.inbox article.unread{background:color-mix(in srgb,var(--tint) 45%,transparent)}
  .row-content{flex:1;min-width:0;display:flex;align-items:flex-start;flex-direction:column;gap:2px;padding:8px;margin:0;border:0;background:transparent;color:var(--ink);text-align:left;border-radius:14px;min-height:44px}.row-content strong{font-size:.9375rem;font-weight:550;line-height:1.4;overflow-wrap:anywhere}.unread .row-content strong{font-weight:700}.target{font-size:.875rem;color:var(--muted);overflow-wrap:anywhere;line-height:1.4}.row-time{display:flex;gap:10px;color:var(--muted);font-size:.75rem;line-height:1.5}.row-content:focus-visible,.mark-read:focus-visible{outline:3px solid var(--accent);outline-offset:2px}.unavailable{cursor:default}
  .row-actions{display:flex;align-items:center;gap:4px;min-width:44px;justify-content:flex-end;color:var(--muted)}.unread-dot{width:8px;height:8px;border-radius:50%;background:var(--accent);flex-shrink:0}.mark-read{display:grid;place-items:center;width:44px;height:44px;padding:0;border:0;border-radius:50%;background:transparent;color:var(--accent)}.mark-read:hover:not(:disabled){background:var(--tint)}
  .inbox .error{margin:12px 0}.inbox .empty{min-height:0}
  .inbox-settings{margin-top:16px;padding:0 4px}.inbox-settings summary{display:flex;align-items:center;gap:10px;min-height:44px;list-style:none;cursor:pointer;font-size:.9375rem;font-weight:600;color:var(--ink)}.inbox-settings summary::-webkit-details-marker{display:none}.inbox-settings summary>:global(svg){color:var(--muted)}.inbox-settings summary>:global(.inbox-settings-chevron){margin-left:auto;transition:transform var(--spring-fade-fast-duration) var(--spring-fade-fast)}.inbox-settings[open] summary>:global(.inbox-settings-chevron){transform:rotate(180deg)}.inbox-settings summary:focus-visible{outline:3px solid var(--accent);outline-offset:2px;border-radius:12px}.inbox-settings .field-help{font-size:.8125rem;line-height:1.6;padding:12px 0 16px;color:var(--muted)}
  @media(max-width:600px){.inbox-toolbar>button{font-size:.8125rem;padding:8px 12px}.inbox-filters button{padding:8px 12px}.inbox article{gap:8px;padding-left:6px}.row-content strong{font-size:.9rem}}
  @media(prefers-reduced-motion:reduce){.inbox-filters button,.inbox-settings summary>:global(.inbox-settings-chevron){transition:none}}
</style>
