<script lang="ts">
  // Pinned folders at the top of All files: personal, most recently pinned first. A folder
  // that was just pinned springs into its place (transform and opacity only; reduced motion
  // shows it at once). Each card opens its folder; its More control opens folder settings.
  import {Folder,Pin,MoreHorizontal} from '@lucide/svelte';
  import OwnerAvatar from './OwnerAvatar.svelte';
  import {sharePerson} from './received';
  import type {PinnedFolder} from './folder-preferences';

  let {folders,fresh='',storageName=()=>'',onOpen,onMore}:{
    folders:PinnedFolder[];
    /** The folder pinned a moment ago, which springs in. */
    fresh?:string;
    /** A storage tag for each card, or '' when only one storage is shown. */
    storageName?:(folder:PinnedFolder)=>string;
    onOpen:(folder:PinnedFolder,card:HTMLElement)=>void;onMore:(folder:PinnedFolder,origin:HTMLElement)=>void;
  }=$props();
</script>

{#if folders.length}
  <section class="pinned-folders" aria-labelledby="pinned-folders-title">
    <h2 id="pinned-folders-title"><Pin size={16} aria-hidden="true"/>Pinned</h2>
    <ul class="pinned-row">
      {#each folders as folder (folder.id)}
        {@const storage=storageName(folder)}
        <li class="pinned-card" class:fresh={folder.id===fresh} data-folder-id={folder.id}>
          <button type="button" class="pinned-open" aria-label={'Open '+folder.name} onclick={event=>onOpen(folder,event.currentTarget)}>
            <span class="pinned-icon" aria-hidden="true"><Folder size={21}/>{#if folder.shared}<span class="pinned-owner"><OwnerAvatar person={folder.owner}/></span>{/if}</span>
            <strong>{folder.name}</strong>
            <small>{#if folder.shared}Shared by {sharePerson(folder.owner)}{:else}Pinned folder{/if}{#if storage}<span class="storage-tag">{storage}</span>{/if}</small>
          </button>
          <button type="button" class="pinned-more icon-button" aria-label={'Folder settings for '+folder.name} onclick={event=>onMore(folder,event.currentTarget)}><MoreHorizontal size={18}/></button>
        </li>
      {/each}
    </ul>
  </section>
{/if}

<style>
  .pinned-folders{margin:0 0 18px}
  .pinned-folders h2{display:flex;align-items:center;gap:8px;margin:0 0 10px;color:var(--muted);font-size:.9375rem;font-weight:650}
  .pinned-row{display:grid;grid-auto-flow:column;grid-auto-columns:minmax(220px,78%);gap:10px;margin:0;padding:2px 2px 6px;list-style:none;overflow-x:auto;overscroll-behavior-x:contain;scroll-snap-type:x proximity;scrollbar-width:none}
  .pinned-row::-webkit-scrollbar{display:none}
  .pinned-card{position:relative;min-width:0;scroll-snap-align:start}
  .pinned-open{display:grid;grid-template-columns:44px minmax(0,1fr);grid-template-rows:auto auto;column-gap:12px;row-gap:2px;align-items:center;width:100%;min-height:76px;padding:12px 44px 12px 12px;border-radius:24px;background:var(--surface);box-shadow:0 0 0 1px var(--line);color:var(--ink);text-align:left}
  .pinned-open:focus-visible{outline:3px solid var(--accent);outline-offset:2px}
  .pinned-icon{grid-row:1/3;position:relative;display:grid;place-items:center;width:44px;height:40px;border-radius:14px 18px 14px 14px;background:var(--tint);color:var(--accent)}
  .pinned-owner{position:absolute;right:-8px;bottom:-6px;display:flex}
  .pinned-owner :global(.owner-avatar){width:22px;height:22px;border-radius:8px;box-shadow:0 0 0 2px var(--surface)}
  .pinned-open strong{display:block;max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:.9375rem;font-weight:650}
  .pinned-open small{display:flex;flex-wrap:wrap;align-items:center;gap:4px 8px;color:var(--muted);font-size:.8125rem}
  .pinned-more{position:absolute;top:50%;right:4px;margin-top:-20px;width:40px;height:40px;min-height:40px;padding:0;border-radius:50%;color:var(--muted)}
  .storage-tag{display:inline-flex;padding:1px 8px;border-radius:var(--radius-pill);background:var(--tint);color:var(--accent);font-size:.75rem;font-weight:650}
  @media(min-width:721px){.pinned-row{grid-auto-flow:row;grid-template-columns:repeat(auto-fill,minmax(240px,1fr));overflow:visible}}
  @media(prefers-reduced-motion:no-preference){
    .pinned-card.fresh{animation:pinned-spring var(--spring-reward-duration,.6s) var(--spring-reward,ease-out) both}
    .pinned-open:active{transform:scale(.98)}
    .pinned-open{transition:transform var(--spring-space-fast-duration,.35s) var(--spring-space-fast,ease-out)}
  }
  @keyframes pinned-spring{from{opacity:0;transform:translateY(-14px) scale(.86)}}
</style>
