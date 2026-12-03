<script lang="ts">
  // Arrived today and the days before it, from completed uploads that have a library entry.
  import {CircleCheck} from '@lucide/svelte';
  import {ElementSpring,prefersReducedMotion} from '$lib/animation';
  import Thumbnail from './Thumbnail.svelte';
  import {arrivalSummary,type Arrival,type ArrivalDay} from './device-backup-progress';
  let {today,history,loaded=true}:{today:Arrival[];history:ArrivalDay[];loaded?:boolean}=$props();
  const shown=12;
  let seen:Set<string>|null=null;

  // Only thumbnails that arrive while the page is open slide in; the first load never parades.
  function arrive(node:HTMLElement,id:string){
    if(seen&&!seen.has(id)&&!prefersReducedMotion()){const spring=new ElementSpring(node,{x:-20,opacity:0,scale:.92},'space');void spring.to({x:0,opacity:1,scale:1});}
  }
  $effect(()=>{const ids=today.map(item=>item.id);if(loaded)queueMicrotask(()=>{seen=new Set(ids);});});
</script>

<section class="backup-arrivals" aria-labelledby="arrived-today-title">
  <h2 id="arrived-today-title" class="arrivals-label">Arrived today{#if today.length}<span>{today.length.toLocaleString()}</span>{/if}</h2>
  {#if today.length}
    <ul class="arrivals-strip" aria-label="Photos and videos that arrived today">
      {#each today.slice(0,shown) as item (item.id)}<li use:arrive={item.id}><Thumbnail path={'/entries/'+item.entryId+'/thumbnail'} kind={item.kind==='file'?'image':item.kind} variant="square"/>{#if item.name}<span class="sr-only">{item.name}</span>{/if}</li>{/each}
    </ul>
    {#if today.length>shown}<p class="arrivals-more">And {(today.length-shown).toLocaleString()} more today</p>{/if}
  {:else}<p class="arrivals-empty">{loaded?'Nothing yet today. New backups appear here as they arrive.':'Checking today’s backups…'}</p>{/if}
  {#if history.length}
    <ul class="arrivals-history" aria-label="Recent backups">
      {#each history as day (day.key)}<li><span class="history-icon"><CircleCheck size={20} aria-hidden="true"/></span><span><strong>{day.label}</strong><small>{arrivalSummary(day)} backed up</small></span></li>{/each}
    </ul>
  {/if}
</section>

<style>
  .backup-arrivals{display:grid;gap:10px;min-width:0}
  .arrivals-label{display:flex;align-items:center;gap:8px;margin:6px 4px 0;font-size:.9375rem;font-weight:650;color:var(--muted)}
  .arrivals-label span{min-width:22px;padding:1px 8px;border-radius:var(--radius-pill);background:var(--tint);color:var(--accent);font-size:.75rem;text-align:center}
  .arrivals-strip{display:grid;grid-template-columns:repeat(auto-fill,minmax(64px,1fr));gap:4px;margin:0;padding:0;list-style:none}
  .arrivals-strip li{position:relative;aspect-ratio:1;overflow:hidden;border-radius:var(--radius-tile);background:var(--surface-sunken)}
  .arrivals-strip li :global(.thumbnail),.arrivals-strip li :global(img){width:100%;height:100%;object-fit:cover}
  .arrivals-empty,.arrivals-more{margin:0 4px;color:var(--muted);font-size:.875rem;line-height:1.5}
  .arrivals-history{margin:4px 0 0;padding:4px 16px;list-style:none;border-radius:var(--radius-card);background:var(--surface);box-shadow:0 0 0 1px var(--line)}
  .arrivals-history li{display:flex;align-items:center;gap:12px;min-height:58px}
  .arrivals-history li+li{border-top:1px solid var(--line)}
  .arrivals-history li>span:last-child{display:grid;gap:2px;min-width:0}
  .arrivals-history strong{font-size:.9375rem;font-weight:600}.arrivals-history small{color:var(--muted);font-size:.8125rem}
  .history-icon{display:grid;place-items:center;flex:none;color:var(--accent)}
  .sr-only{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap}
  @media(min-width:720px){.arrivals-strip{grid-template-columns:repeat(auto-fill,minmax(88px,1fr))}}
</style>
