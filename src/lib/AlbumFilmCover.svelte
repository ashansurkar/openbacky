<script lang="ts">
  // An album's highlight on its cover. On a card it is a play badge over the album's own cover. In the
  // album header (hero) the highlight's first photos crossfade, each slowly zooming toward its focal
  // point; reduced motion keeps the first photo still. Nothing plays until it is in view.
  import {onMount} from 'svelte';
  import {Play} from '@lucide/svelte';
  import {resource} from './api';
  import {loadStory,storyPhoto,type FilmCover,type Story} from './album-film-covers';
  let {film,hero=false,badge=true}:{film:FilmCover;hero?:boolean;badge?:boolean}=$props();
  let frame:HTMLElement,story=$state<Story|null>(null),at=$state(0),visible=$state(false),motion=$state(true);
  const shown=$derived(story?story.photos.slice(0,8):[]);
  onMount(()=>{
    if(!hero)return;
    const preference=matchMedia('(prefers-reduced-motion: reduce)'),change=()=>motion=!preference.matches;change();preference.addEventListener('change',change);
    let inView=false;
    const visibility=()=>visible=inView&&!document.hidden;
    const observer=new IntersectionObserver(([entry])=>{inView=entry.isIntersecting;visibility();});observer.observe(frame);
    document.addEventListener('visibilitychange',visibility);
    loadStory(film.albumId).then(next=>story=next).catch(()=>{});
    const timer=setInterval(()=>{if(visible&&motion&&shown.length>1)at=(at+1)%shown.length;},4000);
    return()=>{observer.disconnect();preference.removeEventListener('change',change);document.removeEventListener('visibilitychange',visibility);clearInterval(timer);};
  });
</script>
<span class="film-cover" class:hero bind:this={frame} aria-hidden="true">
  {#if hero&&story}
    {#each shown as photo,i (photo.id)}
      {#if Math.abs(i-at)<=1||i===0&&at===shown.length-1}
        <img class:current={i===at} class:zoom={motion&&visible&&i===at} src={resource(storyPhoto(story,photo,'viewer'),'')} alt="" draggable="false"
          style:object-position={Math.round((photo.focalX??.5)*100)+'% '+Math.round((photo.focalY??.4)*100)+'%'}
          style:transform-origin={Math.round((photo.focalX??.5)*100)+'% '+Math.round((photo.focalY??.4)*100)+'%'}/>
      {/if}
    {/each}
  {/if}
  {#if badge}<span class="play"><Play size={18} fill="currentColor"/></span>{/if}
</span>
<style>
  .film-cover,.film-cover img{position:absolute;inset:0;width:100%;height:100%;pointer-events:none}
  .film-cover img{object-fit:cover;opacity:0;transition:opacity .8s ease-out}.film-cover img.current{opacity:1}
  .film-cover img.zoom{animation:cover-zoom 4.6s linear forwards}
  @keyframes cover-zoom{from{transform:scale(1)}to{transform:scale(1.06)}}
  .play{position:absolute;right:10px;bottom:10px;display:grid;place-items:center;width:32px;height:32px;border-radius:50%;background:#172525cc;color:white}.hero .play{inset:50% auto auto 50%;transform:translate(-50%,-50%);width:42px;height:42px}
  @media(prefers-reduced-motion:reduce){.film-cover img{transition:none}}
</style>
