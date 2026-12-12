<script lang="ts">
  // One phone album (a phone media folder): back it up whole, keep it in Auto Backup, and see
  // which of its photos and videos are backed up. The grid is the same device library the
  // Backup tab uses, held to this folder.
  import DeviceBackupSettings from './DeviceBackupSettings.svelte';
  import DeviceLibrary from './DeviceLibrary.svelte';
  import {isNativeSyncAvailable} from './native-sync';
  export let folder:string;
  export let userId:string;
  export let userName='';
  export let managedName='openBacky storage';
  const native=isNativeSyncAvailable();
  let albumMissing=false;
</script>

<div class="phone-album-page">
  {#if native}
    {#key folder}
      <DeviceBackupSettings showPageHeading={false} section="album" albumFolder={folder} {managedName} {userId} {userName} bind:albumMissing/>
      <!-- An album the phone no longer lists has nothing to browse; the card above says why. -->
      {#if !albumMissing}<DeviceLibrary {userId} {userName} {folder}/>{/if}
    {/key}
  {:else}
    <div class="phone-album-web"><h2>Open this in the Android app</h2><p>Phone albums are the photo folders on your phone. Open openBacky on your phone to see and back them up.</p></div>
  {/if}
</div>

<style>
  .phone-album-page{display:grid;gap:8px;min-width:0}
  .phone-album-page>:global(.device-backup){padding-bottom:8px}
  .phone-album-web{padding:24px;border-radius:var(--radius-card);background:var(--surface);box-shadow:0 0 0 1px var(--line)}
  .phone-album-web h2{margin:0 0 6px;font-size:1.125rem}.phone-album-web p{margin:0;color:var(--muted)}
</style>
