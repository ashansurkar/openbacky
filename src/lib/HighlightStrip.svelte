<script lang="ts">
  // Photos page highlights: one 9:16 tile per album highlight under a heading that matches the date
  // groups, so it reads as part of the library rather than a separate card. Each tile opens that
  // album's photo story; See all plays every highlight in turn.
  import {onMount} from 'svelte';
  import {api} from './api';
  import Thumbnail from './Thumbnail.svelte';
  type Cover={id:string;kind:'image'|'video'|'pdf';focalX:number|null;focalY:number|null};
  // sharedBy marks an album someone shared with you; shareId is set when that is an account share.
  type Film={id:string;albumId:string;title:string;albumTitle:string;automatic:boolean;photoCount:number;revision:number;cover:Cover|null;sharedBy?:string;shareId?:string};
  let films=$state<Film[]>([]),more=$state(false);
  onMount(()=>{
    let alive=true;
    api('/highlights').then(page=>{
      if(!alive)return;
      // Your highlights lead, then highlights shared with you.
      films=[...page.videos].sort((a:Film,b:Film)=>Number(!!a.sharedBy)-Number(!!b.sharedBy));more=!!page.next;
    }).catch(()=>{});
    return()=>{alive=false;};
  });
  const label=(film:Film)=>'Play highlight for '+film.albumTitle+(film.sharedBy?', shared by '+film.sharedBy:'');
  const coverPath=(film:Film,cover:Cover)=>film.shareId?'/received/'+film.shareId+'/thumbnail?entry='+encodeURIComponent(cover.id):'/albums/'+film.albumId+'/items/'+cover.id+'/thumbnail';
</script>

{#if films.length}
<section class="highlight-strip" aria-labelledby="highlight-strip-title">
  <div class="media-group-heading"><h2 id="highlight-strip-title">Highlights</h2><span>{films.length}{more?'+':''} album{films.length===1&&!more?'':'s'}</span><a class="see-all" href="/highlights">See all</a></div>
  <ul>
    {#each films as film (film.id)}
      <li><a class="tile" href={'/highlights?album='+encodeURIComponent(film.albumId)} aria-label={label(film)}>
        {#if film.cover}<Thumbnail path={coverPath(film,film.cover)} kind={film.cover.kind} focalX={film.cover.focalX} focalY={film.cover.focalY}/>{/if}
        <span class="caption" aria-hidden="true"><strong>{film.albumTitle}</strong><small>{film.sharedBy?'Shared by '+film.sharedBy:film.photoCount+(film.photoCount===1?' photo':' photos')}</small></span>
      </a></li>
    {/each}
  </ul>
</section>
{/if}

<style>
  .highlight-strip{margin:0 0 18px}
  .see-all{margin-left:auto;display:inline-flex;align-items:center;min-height:var(--hit,44px);padding:0 2px;color:var(--accent);font-size:.8125rem;font-weight:600;text-decoration:none}
  .see-all:hover{text-decoration:underline;text-underline-offset:3px}
  ul{display:flex;gap:8px;margin:0;padding:2px 0 4px;list-style:none;overflow-x:auto;overscroll-behavior-x:contain;scroll-snap-type:x proximity;scrollbar-width:none}
  ul::-webkit-scrollbar{display:none}
  @media(pointer:fine){ul{scrollbar-width:thin;scrollbar-color:var(--line) transparent}ul::-webkit-scrollbar{display:block;height:6px}ul::-webkit-scrollbar-thumb{background:var(--line);border-radius:3px}}
  li{flex:none;scroll-snap-align:start}
  .tile{position:relative;display:block;width:clamp(104px,28vw,148px);aspect-ratio:9/16;overflow:hidden;border-radius:calc(var(--radius-tile,6px) + 4px);background:var(--surface-raised);color:#fff;text-decoration:none;isolation:isolate}
  .tile :global(.thumbnail){position:absolute;inset:0;width:100%;height:100%;border-radius:0}
  .tile :global(.thumbnail img){width:100%;height:100%;object-fit:cover}
  /* The caption's backing is a share of the theme shade, solid enough for white text over a white photo. */
  .tile::after{content:'';position:absolute;inset:38% 0 0;z-index:1;pointer-events:none;background:linear-gradient(transparent,color-mix(in srgb,var(--shade) 58%,transparent) 55%,color-mix(in srgb,var(--shade) 82%,transparent))}
  .caption{position:absolute;left:8px;right:8px;bottom:8px;z-index:2;display:grid;gap:1px;line-height:1.2}
  strong{display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;line-clamp:2;overflow:hidden;overflow-wrap:anywhere;font-size:.8125rem;font-weight:700;letter-spacing:-.01em}
  small{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:.6875rem;font-weight:500;opacity:.9}
  .tile:focus-visible{outline:3px solid var(--accent);outline-offset:2px}
  @media(hover:hover){.tile:hover{outline:2px solid color-mix(in srgb,var(--accent) 60%,transparent);outline-offset:2px}.tile:hover :global(img){filter:brightness(1.06)}}
</style>
