<script lang="ts">
  import {onMount} from 'svelte';
  import {Image,Video} from '@lucide/svelte';
  import type {DeviceMedia,DeviceMediaSelection} from './native-sync-contract';
  import {selectionOf} from './device-library';
  export let item:DeviceMedia;
  export let loadThumbnail:(item:DeviceMediaSelection,size:number)=>Promise<string|null>;
  let root:HTMLSpanElement,data:string|null=null,size=512;
  onMount(()=>{let disposed=false,started=false;const observer=new IntersectionObserver(entries=>{
    const entry=entries.find(entry=>entry.isIntersecting);
    if(started||!entry)return;started=true;observer.disconnect();
    size=Math.max(256,Math.min(1024,Math.ceil(entry.boundingClientRect.width*Math.min(devicePixelRatio||1,3)/128)*128));
    void loadThumbnail(selectionOf(item),size).then(result=>{if(!disposed)data=result;});
  },{rootMargin:'100px'});observer.observe(root);return()=>{disposed=true;observer.disconnect();};});
</script>
<span bind:this={root} class="device-thumbnail">{#if data}<img src={data} alt="" width={size} height={size} decoding="async"/>{:else if item.kind==='video'}<Video size={28}/>{:else}<Image size={28}/>{/if}</span>
<style>
.device-thumbnail{display:flex;align-items:center;justify-content:center;width:100%;height:100%;background:var(--surface-raised);color:var(--muted)}img{width:100%;height:100%;object-fit:cover}
</style>
