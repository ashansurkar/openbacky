<script lang="ts">
  import {onMount} from 'svelte';
  import {ServerChoice,serverChoiceStatus,serverLabel} from './server-choice';
  import type {ServerChoiceStatus} from './native-sync-contract';
  export let disabled=false;
  let status:ServerChoiceStatus|null=null;
  onMount(()=>{let active=true;void serverChoiceStatus().then(value=>{if(active)status=value;});return()=>{active=false;};});
</script>
{#if status}
  <p class="auth-help server-choice">
    {#if status.custom}<span>Server: <span class="server-name">{serverLabel(status.origin)}</span></span>{/if}
    <button type="button" class="server-link" {disabled} onclick={()=>void ServerChoice.open().catch(()=>{})}>{status.custom?'Change server':'Use your own server'}</button>
  </p>
{/if}
<style>
  .server-choice{display:flex;flex-direction:column;align-items:center}
  .server-name{overflow-wrap:anywhere;color:var(--ink)}
  .server-link{min-height:44px;padding:0 4px;border:0;background:none;color:var(--accent);font:inherit;font-weight:600;cursor:pointer}
  .server-link:disabled{opacity:.6;cursor:default}
</style>
