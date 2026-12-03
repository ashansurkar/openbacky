<script lang="ts">
 import SelectMenu from './SelectMenu.svelte';
 export let value:string='VIEW';
 export let label='Access';
 export let compact=false;
 export let disabled=false;
 export let allowManage=false;
 export let onChange:(value:string)=>void=()=>{};
 const options=[{value:'VIEW',label:'View'},{value:'CONTRIBUTE',label:'Contribute'}];
 $: choices=allowManage?[...options,{value:'MANAGE',label:'Manage'}]:options;
</script>
<SelectMenu {label} {value} {compact} {disabled} options={choices} onChange={next=>onChange(String(next))}/>
