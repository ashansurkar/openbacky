<script lang="ts">
  // Copy and Send for a ready link. With the phone's share sheet, Send is the labelled action and Copy is an icon;
  // without it, Copy is the only action and keeps its label. Either way "copied" is said once.
  import type {Snippet} from 'svelte';
  import {Check,Copy,Send} from '@lucide/svelte';
  import ShareCheck from './ShareCheck.svelte';
  let {copied,sheet,disabled=false,onCopy,onSend,more}:{copied:boolean;sheet:boolean;disabled?:boolean;onCopy:()=>void;onSend:()=>void;more?:Snippet}=$props();
</script>

{#if copied&&sheet}<ShareCheck label="Link copied"/>{/if}
<div class="link-actions">
  {#if sheet}<button type="button" class="secondary icon-only" {disabled} aria-label={copied?'Copied':'Copy link'} title={copied?'Copied':'Copy link'} onclick={onCopy}>{#if copied}<Check size={18} aria-hidden="true"/>{:else}<Copy size={18} aria-hidden="true"/>{/if}</button><button type="button" class="primary" {disabled} onclick={onSend}><Send size={16} aria-hidden="true"/>Send link</button>
  {:else}<button type="button" class="secondary" {disabled} onclick={onCopy}>{#if copied}<Check size={16} aria-hidden="true"/>Copied{:else}<Copy size={16} aria-hidden="true"/>Copy link{/if}</button>{/if}
  {#if more}{@render more()}{/if}
</div>

<style>
  .link-actions{display:flex;flex-wrap:wrap;align-items:center;gap:8px}
  .icon-only{display:inline-grid;place-items:center;width:48px;min-width:48px;padding:0;border-radius:50%}
</style>
