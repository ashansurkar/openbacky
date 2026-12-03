<script lang="ts">
  let {checked=$bindable(false),disabled=false}:{checked?:boolean;disabled?:boolean}=$props();
  const hintId=$props.id();
</script>

<label class="personal-copy">
  <input type="checkbox" name="alsoSaveToMyStorage" bind:checked {disabled} aria-label="Also save to my storage" aria-describedby={hintId}/>
  <span>Also save to my storage<small id={hintId}>The copy in your Library uses your openBacky storage allowance.</small></span>
</label>

<style>
  .personal-copy{display:flex;align-items:center;gap:12px;min-height:48px;cursor:pointer;color:var(--ink);font-weight:600}
  input[type=checkbox]{flex:none;width:22px;height:22px;min-height:0;margin:0;accent-color:var(--accent)}
  small{display:block;margin-top:2px;color:var(--muted);font-size:.875rem;font-weight:400;line-height:1.4}
</style>
