<script lang="ts">
 import {resource} from './api';
 export let person:{id?:string;display_name?:string|null;username?:string|null;avatar_version?:number};
 let failed=false;
 $: name=person.display_name||person.username||'Owner';
 $: initials=name.trim().split(/\s+/).slice(0,2).map(part=>part[0]).join('').toUpperCase();
 $: source=person.id&&person.avatar_version?resource('/avatars/'+person.id+'?v='+person.avatar_version,''):'';
 $: if(source)failed=false;
</script>
<span class="owner-avatar" role="img" aria-label={'Shared by '+name} title={'Shared by '+name}>{#if source&&!failed}<img src={source} alt="" onerror={()=>failed=true}/>{:else}{initials}{/if}</span>
<style>
 .owner-avatar{display:inline-grid;place-items:center;flex:none;width:26px;height:26px;overflow:hidden;border:2px solid #fff;border-radius:9px;background:var(--shell);color:#fff;box-shadow:0 1px 5px #0005;font-size:10px;font-weight:650;line-height:1;pointer-events:none}.owner-avatar img{width:100%;height:100%;object-fit:cover}
</style>
