<script lang="ts">
  export let sharedGallery=false,allowDownloads=false,disabled=false;
</script>

<fieldset {disabled}>
  <legend>What can guests see?</legend>
  <label>
    <input type="radio" name="guest-visibility" bind:group={sharedGallery} value={false}/>
    <span><strong>Collect privately</strong><small>Guests see only their own uploads.</small></span>
  </label>
  <label>
    <input type="radio" name="guest-visibility" bind:group={sharedGallery} value={true}/>
    <span><strong>Shared gallery</strong><small>Anyone with this link can see previews of photos and videos added through it.</small></span>
  </label>
  {#if sharedGallery}
    <label class="downloads"><input type="checkbox" name="guest-downloads" bind:checked={allowDownloads}/>Allow original downloads</label>
  {/if}
</fieldset>

<style>
  fieldset{display:grid;gap:4px;min-width:0;margin:0;padding:0;border:0}
  legend{padding:0;font-weight:650;margin-bottom:4px}
  label{display:flex;align-items:center;gap:12px;min-height:48px;margin:0;padding:6px 0;cursor:pointer}
  input[type="radio"]{flex:none;width:20px;height:20px;min-height:20px;accent-color:var(--accent);margin:0}
  span{display:grid;gap:2px}
  small{color:var(--muted);font-size:.8125rem;line-height:1.4}
  .downloads{padding-left:32px}
</style>
