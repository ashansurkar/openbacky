<script lang="ts">
  import {onMount} from 'svelte';
  import {Fingerprint} from '@lucide/svelte';
  import {isAppLockAvailable,NativeAppLock} from './native-app-lock';
  import type {NativeAppLockStatus} from './native-sync-contract';
  import './you-sections.css';

  const supported=isAppLockAvailable();
  let status:NativeAppLockStatus|null=null,busy=false,error='',message='';
  async function load(){busy=true;error='';try{status=await NativeAppLock.getStatus();}catch{error='App lock could not be checked. Try again.';}finally{busy=false;}}
  async function toggle(){if(!status||busy)return;busy=true;error='';message='';try{status=await NativeAppLock.setEnabled({enabled:!status.enabled});message=status.enabled?'Biometric unlock is on. openBacky will lock when you leave the app.':'Biometric unlock is off.';}catch{error='Unlock was not completed. Your app lock setting has not changed. Try again, or use your device screen lock.';}finally{busy=false;}}
  onMount(()=>{if(supported)void load();});
</script>

{#if supported}
  <section class="app-lock-settings you-reveal" aria-label="App lock">
    <div class="you-card-head"><span class="you-icon" aria-hidden="true"><Fingerprint size={20}/></span><div><h2>App lock</h2></div>{#if status}<span class="you-chip" class:quiet={!status.enabled}>{status.enabled?'On':'Off'}</span>{/if}</div>
    <p>Use fingerprint or face unlock when reopening openBacky. Your device PIN, pattern or password can also unlock it.</p>
    <p>Background backups continue while locked. Screenshots are allowed after unlocking. App previews and screenshots are hidden while locked.</p>
    {#if status}
      {#if status.enabled||status.available}<button class={status.enabled?'secondary':'primary'} disabled={busy} onclick={toggle}>{busy?'Confirm on your phone…':status.enabled?'Turn off biometric unlock':'Enable biometric unlock'}</button>
      {:else}<p class="you-note warn">Set up fingerprint or face unlock in Android settings to enable app lock.</p><button class="secondary" disabled={busy} onclick={load}>{busy?'Checking app lock…':'Check app lock again'}</button>{/if}
      {#if !message}<p class="you-help">{status.enabled?'Biometric unlock is on for this phone and server.':'Biometric unlock is off.'}</p>{/if}
    {:else if busy}<p role="status">Checking app lock…</p>
    {:else}<button class="secondary" onclick={load}>Check app lock again</button>{/if}
    {#if message}<p class="you-note" role="status">{message}</p>{/if}
    {#if error}<p class="error you-error" role="alert">{error}</p>{/if}
  </section>
{/if}

<style>
  .app-lock-settings{display:grid;gap:12px;justify-items:start;min-width:0}.app-lock-settings>*{max-width:100%}.app-lock-settings .you-card-head{width:100%}.app-lock-settings h2{margin:0;font-size:1.125rem;font-weight:650}.app-lock-settings p{margin:0}.app-lock-settings button{min-height:48px}
</style>
