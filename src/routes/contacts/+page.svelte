<script lang="ts">
 import {ArrowLeft} from '@lucide/svelte';
 import '$lib/animation/tokens.css';
 import '$lib/animation/animation.css';
 import '../../app.css';
 import '../../daylight.css';
 import ContactsManager from '$lib/ContactsManager.svelte';
 import HarbourHeader from '$lib/HarbourHeader.svelte';
</script>
<svelte:head><title>Contacts · openBacky</title></svelte:head>
<a class="skip-link" href="#contacts-main">Skip to contacts</a>
<main id="contacts-main" class="contacts-page">
 <HarbourHeader title="Contacts" subtitle="Save people for your next share. Previous recipients appear here automatically.">{#snippet leading()}<a class="back-link" href="/shared?show=links"><ArrowLeft size={18} aria-hidden="true"/>Back to Sharing</a>{/snippet}</HarbourHeader>
 <ContactsManager heading={false}/>
</main>
<style>
 :global(html),:global(body){background:var(--bg)!important}
 .contacts-page{--harbour-gutter:24px;max-width:820px;margin:0 auto;padding:0 24px max(40px,env(safe-area-inset-bottom));display:grid;gap:24px;min-height:100dvh;align-content:start}.skip-link{position:absolute;left:16px;top:12px;transform:translateY(-200%);padding:12px;background:var(--surface);z-index:10}.skip-link:focus{transform:none}@media(max-width:480px){.contacts-page{--harbour-gutter:16px;padding-left:16px;padding-right:16px;gap:22px}}
</style>
