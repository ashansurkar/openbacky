<script lang="ts">
 import {onMount} from 'svelte';
 import {version} from '$app/environment';
 import {Download} from '@lucide/svelte';
 import {openDialogs} from './open-dialogs';
 export let unsaved=false;
 export let showInstall=false;
 // Deploys apply without asking. Navigations skip the worker, so a launch after a deploy already
 // runs the new code and its waiting worker can take over with no reload. A page older than the
 // deploy reloads only once the app has been away for AWAY, so a file picker, share sheet or a
 // quick switch to copy a code never loses what someone was doing. Unsaved work (uploads running
 // or awaiting Retry) holds both; an open dialog or being offline, which would only bring back
 // the same old shell, holds the reload.
 const AWAY=10*60_000;
 let registration:ServiceWorkerRegistration|undefined,installPrompt:any=null,installHelp=false,error='',disposed=false;
 let current:ServiceWorker|null=null,stale=false,hiddenAt=0,timer:ReturnType<typeof setTimeout>|undefined;
 // Ask a worker which build it holds. No answer means no decision either way.
 const built=(worker:ServiceWorker)=>new Promise<string|null>(resolve=>{const channel=new MessageChannel(),done=(answer:string|null)=>{clearTimeout(wait);channel.port1.close();resolve(answer);},wait=setTimeout(()=>done(null),10000);channel.port1.onmessage=event=>done(String(event.data));worker.postMessage({type:'VERSION'},[channel.port2]);});
 // Only the newest worker decides, so a worker from this build taking over makes the page current again.
 async function found(worker:ServiceWorker){const answer=await built(worker);if(disposed||answer===null||(registration?.waiting||navigator.serviceWorker.controller)!==worker)return;stale=answer!==version;current=!stale&&worker===registration?.waiting?worker:null;settle();}
 function settle(){
   if(unsaved)return;
   if(current){current.postMessage({type:'ACTIVATE_UPDATE'});current=null;}
   if(stale&&navigator.onLine&&hiddenAt&&Date.now()-hiddenAt>=AWAY&&!openDialogs(true))location.reload();
 }
 $: if(!unsaved)settle();
 onMount(()=>{
   if(!('serviceWorker' in navigator))return;
   const install=(event:Event)=>{event.preventDefault();installPrompt=event;};
   const watch=(worker:ServiceWorker)=>worker.addEventListener('statechange',()=>{if(!disposed&&worker.state==='installed'&&navigator.serviceWorker.controller)void found(worker);});
   const update=()=>{if(registration?.installing)watch(registration.installing);};
   // Another tab can swap in a newer worker; if this page is now behind it, it reloads later.
   const changed=()=>{const worker=navigator.serviceWorker.controller;if(worker)void found(worker);};
   // Android pauses timers in the background, so coming back after AWAY counts too. Otherwise a
   // long absence is a good time to look for a deploy this long-lived page has not seen.
   const visibility=()=>{clearTimeout(timer);if(document.hidden){hiddenAt=Date.now();timer=setTimeout(settle,AWAY+1000);return;}const away=!!hiddenAt&&Date.now()-hiddenAt>=AWAY;settle();hiddenAt=0;if(away&&!stale)registration?.update().catch(()=>{});};
   navigator.serviceWorker.ready.then(value=>{if(disposed)return;registration=value;value.addEventListener('updatefound',update);if(value.installing)watch(value.installing);if(value.waiting)void found(value.waiting);}).catch(()=>{});
   window.addEventListener('beforeinstallprompt',install);navigator.serviceWorker.addEventListener('controllerchange',changed);document.addEventListener('visibilitychange',visibility);window.addEventListener('online',settle);
   return()=>{disposed=true;clearTimeout(timer);window.removeEventListener('beforeinstallprompt',install);navigator.serviceWorker.removeEventListener('controllerchange',changed);document.removeEventListener('visibilitychange',visibility);window.removeEventListener('online',settle);registration?.removeEventListener('updatefound',update);};
 });
 async function install(){error='';if(!installPrompt){installHelp=!installHelp;return;}try{await installPrompt.prompt();await installPrompt.userChoice;installPrompt=null;}catch{error='Use your browser menu to install openBacky.';}}
</script>
{#if showInstall||installHelp||error}<div class="pwa-status">
 {#if showInstall}<div class="pwa-row"><span class="pwa-well"><Download size={20}/></span><span class="pwa-text"><strong>Install openBacky</strong><small>Open it from your home screen like any other app.</small></span><button class="secondary small" onclick={install}><Download size={16}/>{installPrompt?'Install openBacky':'Install on this device'}</button></div>{/if}
 {#if installHelp}<p>Use your browser’s Install app or Add to Home Screen command. On iPhone or iPad, open the Share menu in Safari and choose Add to Home Screen.</p>{/if}
 {#if error}<p role="alert">{error}</p>{/if}
</div>{/if}
<style>
 /* Quiet harbour rows: an icon well, a line of text and one pill action. */
 .pwa-status{display:grid;gap:10px;max-width:720px;margin:0 0 18px}
 .pwa-row{display:flex;align-items:center;gap:14px;flex-wrap:wrap;padding:12px 12px 12px 14px;border:1px solid var(--line);border-radius:var(--radius-card);background:var(--surface)}
 .pwa-well{display:grid;place-items:center;flex:none;width:40px;height:40px;border-radius:var(--radius-well);background:var(--tint);color:var(--accent)}
 .pwa-text{display:grid;gap:2px;flex:1;min-width:180px}.pwa-text strong{font-size:.9375rem;font-weight:600}.pwa-text small{color:var(--muted);font-size:.8125rem;line-height:1.35}
 .pwa-row button{min-height:44px;border-radius:var(--radius-pill)}
 .pwa-status p{max-width:600px;margin:0;padding:0 6px;color:var(--muted);line-height:1.6;font-size:.875rem}
</style>
