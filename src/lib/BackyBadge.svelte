<script lang="ts">
  let {solid=false,label='No confirmed backup'}:{solid?:boolean;label?:string}=$props();
  const id=$props.id();
</script>
<span class="backy-badge" class:solid role="img" aria-label={label} title={label}>
  {#if solid}<img class="backy-mark" src="/icons/brand/whale-128.png" alt=""/>{:else}<svg width="26" height="26" viewBox="0 0 256 256" aria-hidden="true"><defs><filter id={id} x="-10%" y="-10%" width="120%" height="120%"><feMorphology in="SourceAlpha" operator="dilate" radius="10" result="expanded"/><feComposite in="expanded" in2="SourceAlpha" operator="out" result="outline"/><feFlood flood-color="currentColor"/><feComposite in2="outline" operator="in"/></filter></defs><image href="/icons/brand/whale-256.png" width="256" height="256" filter={'url(#'+id+')'}/></svg>{/if}
</span>
<style>
.backy-badge{display:inline-flex;align-items:center;justify-content:center;width:32px;height:32px;border-radius:50%;background:var(--surface);color:var(--muted);box-shadow:0 1px 6px #0003}.backy-badge.solid{color:var(--accent)}img{width:26px;height:26px;object-fit:contain}
</style>
