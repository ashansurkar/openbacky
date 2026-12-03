<script lang="ts">
  export let percent:number|null=null;
  export let label='Upload progress';
</script>
<progress class="shared-transfer-progress" max="100" value={percent??undefined} aria-valuenow={percent??undefined} aria-label={label}></progress>
<style>
.shared-transfer-progress{display:block;width:100%;height:5px;border:0;border-radius:8px;overflow:hidden;background:var(--surface-sunken);accent-color:var(--accent)}.shared-transfer-progress::-webkit-progress-bar{background:var(--surface-sunken);border-radius:8px}.shared-transfer-progress::-webkit-progress-value{background:var(--accent);border-radius:8px}.shared-transfer-progress::-moz-progress-bar{background:var(--accent);border-radius:8px}
</style>
