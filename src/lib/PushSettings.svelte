<script lang="ts">
 import {onMount} from 'svelte';
 import {api} from './api';
 import {isNativeSyncAvailable,NativeSync,nativeErrorMessage} from './native-sync';
 import {Bell} from '@lucide/svelte';
 import './you-sections.css';
 let supported=false,configured=false,enabled=false,publicKey='',busy=false,error='',denied=false;
 let native=false,checking=true,enrolled=false,nativeAvailable=false,nativeReason='';
 async function nativeState(){
  const [capabilities,status,diagnostics]=await Promise.all([NativeSync.getCapabilities(),NativeSync.getStatus(),NativeSync.exportDiagnostics()]);
  nativeAvailable=capabilities.nativePush.available;nativeReason=capabilities.nativePush.reason||'Native notifications are unavailable.';
  enrolled=status.enrolled&&!status.stopped;enabled=diagnostics.pushRegistered===true;denied=status.permission.notifications==='denied';
 }
 onMount(()=>{
  native=isNativeSyncAvailable();
  if(native){void nativeState().catch(()=>error='Notification status could not be checked.').finally(()=>checking=false);const timer=setInterval(()=>{if(document.visibilityState==='visible'&&!busy)void nativeState().catch(()=>{});},30000);return()=>clearInterval(timer);}
  checking=false;supported='serviceWorker' in navigator&&'PushManager' in window&&'Notification' in window;
  if(supported){denied=Notification.permission==='denied';void api('/push').then(data=>{configured=data.configured;publicKey=data.publicKey;enabled=data.subscriptions.length>0;}).catch(()=>error='Notification status could not be checked.');}
 });
 async function toggle(){
  busy=true;error='';
  try{
   if(native){const result=await(enabled?NativeSync.disableCollaborationPush():NativeSync.enableCollaborationPush());if(!result.ok)throw Error(result.code?nativeErrorMessage(result.code):'Notifications could not be updated.');await nativeState();return;}
   const registration=await navigator.serviceWorker.ready;
   if(enabled){await api('/push','DELETE');await(await registration.pushManager.getSubscription())?.unsubscribe();enabled=false;}
   else{const permission=await Notification.requestPermission();denied=permission==='denied';if(permission!=='granted')return;const key=Uint8Array.from(atob(publicKey.replaceAll('-','+').replaceAll('_','/')),c=>c.charCodeAt(0));let subscription=await registration.pushManager.getSubscription();if(!subscription)subscription=await registration.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:key});await api('/push','POST',{endpoint:subscription.endpoint});enabled=true;}
  }catch(reason){error=(reason as Error).message;}finally{busy=false;}
 }
</script>
<div class="push-settings">
 <div class="you-card-head"><span class="you-icon" aria-hidden="true"><Bell size={20}/></span><div><strong>{native?'Sharing and album alerts on Android':'Sharing and album alerts in this browser'}</strong></div>{#if !checking&&(native?nativeAvailable&&enrolled:supported&&configured)}<span class="you-chip" class:quiet={!enabled} class:warn={denied&&!enabled}>{enabled?'On':denied?'Blocked':'Off'}</span>{/if}</div>
 <p>{checking?'Checking notification status…':native?(!nativeAvailable?nativeReason:!enrolled?'Connect this app to your account in Device backup to enable sharing and album alerts.':denied?'Notifications are blocked. Allow them in Android app settings.':enabled?'Sharing and album alerts are on for this phone.':'Sharing and album alerts are off for this phone.'):!supported?'This browser does not offer push notifications.':!configured?'Browser notifications are not configured for this installation.':denied?'Notifications are blocked in your browser settings.':enabled?'Sharing and album alerts are on in this browser.':'Sharing and album alerts are off in this browser.'}</p>
 {#if native}<p>Backup progress and cleanup reminders are controlled separately.</p>{/if}
 <p>Alerts describe sharing and album activity without exposing names or titles. Open Inbox for details.</p>
 {#if !checking&&(native?nativeAvailable&&enrolled:supported&&configured)}<button class="secondary" disabled={busy||(!enabled&&denied)} onclick={toggle}>{enabled?'Turn off sharing alerts':'Turn on sharing alerts'}</button>{/if}
 {#if error}<p class="error you-error" role="alert">{error}</p>{/if}
</div>
<style>.push-settings{display:grid;gap:8px;justify-items:start;padding:16px;border:1px solid var(--line);border-radius:var(--radius-card);background:var(--surface)}.push-settings>*{max-width:100%}.push-settings .you-card-head{width:100%}.push-settings strong{font-size:1rem;font-weight:650}.push-settings p{font-size:.875rem;color:var(--muted);line-height:1.5;margin:0}.push-settings button{min-height:44px;margin-top:4px}</style>
