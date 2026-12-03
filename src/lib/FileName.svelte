<script lang="ts">
  export let name:string;
  $: dot=name.lastIndexOf('.');
  $: extension=dot>0&&dot<name.length-1&&name.length-dot<=13?name.slice(dot):'';
  $: stem=extension?name.slice(0,dot):name;
</script>

<span class="file-name-text" aria-hidden="true"><span class="file-stem">{stem}</span>{#if extension}<span class="file-extension">{extension}</span>{/if}</span><span class="visually-hidden">{name}</span>
