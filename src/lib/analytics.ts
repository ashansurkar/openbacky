declare const __OPENBACKY_RELEASE__:string;
import {errorRequest} from './frontend-errors';
import config from '../../analytics.config.json';
import type {CaptureResult,PostHog} from 'posthog-js/dist/module.no-external';
import {analyticsEnabled,analyticsPage,analyticsProperties,analyticsSdkOptions,filterAnalyticsEvent,type AnalyticsEvent,type AnalyticsSurface} from './analytics-policy';
import {analyticsReminderDue} from './analytics-reminder';

export type AnalyticsChoice='allow'|'decline';
export type AnalyticsConsentState={choice:AnalyticsChoice|null;privacy:boolean};
const choiceKey='openbacky_analytics_v2';
const androidChoiceKey='openbacky_analytics_android_v2',reminderKey='openbacky_analytics_android_review_v2';
const currentChoiceKey=()=>platform==='android'?androidChoiceKey:choiceKey;
const legacyChoiceKey=()=>platform==='android'?'openbacky_analytics_android_v1':'openbacky_analytics_v1';
const referenceKey=()=>currentChoiceKey()+'_deletion_reference';
const referenceKeys=()=>[referenceKey(),legacyChoiceKey()+'_deletion_reference'];
const clearReferences=()=>{for(const key of referenceKeys())try{localStorage.removeItem(key);}catch{/* Storage may be blocked. */}};
const validReference=(value:unknown):value is string=>typeof value==='string'&&/^[a-zA-Z0-9:_-]{1,200}$/.test(value);
let surface:AnalyticsSurface='app',platform:'web'|'android'='web',active=false,sdk:PostHog|undefined,starting:Promise<void>|undefined;
let userId='',identifiedId='',lastPage='',revision=0,userKnown=false;
let declinedForSession=false;
let storedChoiceAtDecline:AnalyticsChoice|null=null;
const changed=new Set<()=>void>();
const notify=()=>changed.forEach(listener=>listener());
function privacySignal(){return navigator.doNotTrack==='1'||(navigator as Navigator&{globalPrivacyControl?:boolean}).globalPrivacyControl===true;}
export function analyticsPrivacySignal(){return typeof navigator!=='undefined'&&privacySignal();}
export function analyticsIsAndroid(){return platform==='android';}
export function analyticsAvailable(){return typeof window!=='undefined'&&analyticsEnabled(config,location.origin)&&analyticsPage(location.pathname,surface)!==null;}
export function analyticsChoice():AnalyticsChoice|null{
  if(typeof window==='undefined')return null;
  if(privacySignal()||declinedForSession)return 'decline';
  return storedAnalyticsChoice();
}
function storedChoiceFor(key:string):AnalyticsChoice|null{
  if(platform!=='android'){
    let cookie='';try{cookie=document.cookie.split('; ').find(value=>value.startsWith(key+'='))?.split('=')[1]||'';}catch{/* Storage can be blocked. */}
    if(cookie==='allow'||cookie==='decline')return cookie;
  }
  try{const stored=localStorage.getItem(key);return stored==='allow'||stored==='decline'?stored:null;}catch{return null;}
}
function persistChoice(key:string,choice:AnalyticsChoice){
  const domain=location.hostname==='openbacky.com'||location.hostname.endsWith('.openbacky.com')?'; Domain=openbacky.com':'';
  if(platform!=='android')try{document.cookie=`${key}=${choice}; Path=/; Max-Age=31536000; SameSite=Lax${location.protocol==='https:'?'; Secure':''}${domain}`;}catch{/* Keep in-memory withdrawal effective if storage fails. */}
  try{localStorage.setItem(key,choice);}catch{/* Storage may be blocked. */}
}
function storedAnalyticsChoice():AnalyticsChoice|null{
  const choice=storedChoiceFor(currentChoiceKey());
  // Old-tab withdrawal revokes the new permission too. Persist that revocation
  // so a later v1-only opt-in cannot authorize the expanded v2 collection.
  if(storedChoiceFor(legacyChoiceKey())==='decline'){
    if(choice==='allow'){persistChoice(currentChoiceKey(),'decline');revision++;declinedForSession=true;}
    return 'decline';
  }
  return choice;
}
export function onAnalyticsChange(listener:()=>void){changed.add(listener);return ()=>{changed.delete(listener);};}
export function analyticsReminderAvailable(){
  if(!analyticsAvailable()||platform!=='android'||privacySignal()||analyticsChoice()==='allow')return false;
  try{const value=localStorage.getItem(reminderKey);return analyticsReminderDue(value===null?null:Number(value));}catch{return false;}
}
export function postponeAnalyticsReminder(){
  try{localStorage.setItem(reminderKey,String(Date.now()));}catch{/* No permission changes if storage is unavailable. */}notify();
}
// Without permission, marketing pages on the web count visits through PostHog's cookieless mode: nothing is stored on
// the device and PostHog derives a daily, one-way visitor hash server-side. The app and Android never do this.
const cookielessSurface=()=>surface==='marketing'&&platform==='web';
export function analyticsCountsAnonymously(){return cookielessSurface()&&analyticsAvailable()&&!privacySignal();}
type CaptureMode='full'|'anonymous'|'off';
function captureMode():CaptureMode{
  if(!active||!analyticsAvailable())return 'off';
  if(analyticsChoice()==='allow')return 'full';
  return cookielessSurface()&&!privacySignal()?'anonymous':'off';
}
function canCapture(){return captureMode()==='full';}
const cookielessSentinel='$posthog_cookieless';
function sendable(event:CaptureResult|null){
  const mode=captureMode();
  if(!event||mode==='off')return null;
  // Anonymous counts never carry a persisted identifier and never include error reports.
  if(mode==='anonymous'&&(event.event==='$exception'||event.properties?.$cookieless_mode!==true||event.properties?.distinct_id!==cookielessSentinel))return null;
  return filterAnalyticsEvent({...event,properties:{...event.properties,surface,platform,page:analyticsPage(location.pathname,surface)}});
}
// Keep PostHog's own consent state in step with the visitor's choice. A visitor who never chose is never written to storage.
function syncSdkConsent(){
  if(!sdk)return;
  if(canCapture()){sdk.opt_in_capturing({captureEventName:false});return;}
  identifiedId='';
  // Rejecting enters cookieless mode and clears the persisted identity; a pending cookieless SDK needs no change.
  if(sdk.config.cookieless_mode==='on_reject'){if(sdk.get_explicit_consent_status()==='granted')sdk.opt_out_capturing();}
  else{sdk.opt_out_capturing();sdk.reset();}
}
function rememberDeletionReference(){
  if(!sdk||!canCapture())return;
  try{const reference=sdk.get_distinct_id();if(validReference(reference))localStorage.setItem(referenceKey(),reference);}catch{/* An account can still be located by its verified sign-in email. */}
}
export function prepareAnalyticsDeletion(){
  let reference=userId?'openbacky:'+userId:'';
  rememberDeletionReference();
  const references:string[]=[];
  for(const key of referenceKeys())try{const saved=localStorage.getItem(key);if(validReference(saved)&&(!saved.startsWith('openbacky:')||saved===reference)&&!references.includes(saved))references.push(saved);}catch{/* Storage may be unavailable. */}
  if(!reference)reference=references[0]||'';
  // Preserve the reference before withdrawal resets the SDK's anonymous ID.
  chooseAnalytics('decline');
  const body='Please delete my openBacky analytics data.'+(reference?'\nAnalytics reference: '+reference:'\nSign-in email (if any): ')+references.filter(value=>value!==reference).map(value=>'\nAdditional analytics reference: '+value).join('')+'\nPlease verify ownership before processing this request.';
  return {reference,href:'mailto:privacy@openbacky.com?subject='+encodeURIComponent('openBacky analytics deletion request')+'&body='+encodeURIComponent(body)};
}
async function start(){
  if(captureMode()==='off'||sdk||(surface==='app'&&!userKnown))return;
  if(starting)return starting;
  const current=revision;
  starting=(async()=>{
    const {default:posthog}=await import('posthog-js/dist/module.no-external');
    const mode=captureMode();
    if(current!==revision||mode==='off')return;
    // An opted-in browser starts exactly as before, so its shared identity cookie is never reset by a cookieless start.
    posthog.init(config.projectToken,{...analyticsSdkOptions,before_send:sendable,api_host:config.apiHost,...(platform==='android'?{persistence:'localStorage',persistence_name:'openbacky_android_analytics',cross_subdomain_cookie:false}:{}),...(mode==='anonymous'?{cookieless_mode:'on_reject',opt_out_capturing_by_default:true}:{})});
    sdk=posthog;
    const persisted=sdk.get_property('$user_id');
    if(surface==='app'&&persisted&&persisted!=='openbacky:'+userId){clearReferences();sdk.reset();}
    syncSdkConsent();
    identify();pageview();
  })().catch(()=>{/* Analytics must never interrupt the product. */}).finally(()=>{starting=undefined;if(current!==revision&&captureMode()!=='off')void start();});
  return starting;
}
function identify(){
  if(!sdk||!canCapture()||userId===identifiedId)return;
  try{if(identifiedId)sdk.reset();identifiedId=userId;if(userId)sdk.identify('openbacky:'+userId);}catch{/* Analytics must not block account changes. */}
}
export function setAnalyticsUser(id:string|null){
  const next=typeof id==='string'&&/^[a-zA-Z0-9_-]{1,128}$/.test(id)?id:'';
  userKnown=true;if(next!==userId){if(userId)clearReferences();revision++;userId=next;notify();}
  identify();void start();
}
function pageview(){
  if(!sdk||captureMode()==='off')return;
  const page=analyticsPage(location.pathname,surface);
  if(!page||page===lastPage)return;
  lastPage=page;
  const properties:Record<string,unknown>={surface,platform,page};
  if(surface==='marketing'){
    try{properties.referrer_host=new URL(document.referrer).hostname;}catch{/* Direct visit. */}
    const query=new URLSearchParams(location.search);
    for(const key of ['utm_source','utm_medium','utm_campaign'])properties[key]=query.get(key);
  }
  sdk.capture('$pageview',analyticsProperties(properties));
  rememberDeletionReference();
  if(surface==='marketing'&&page==='pricing')sdk.capture('pricing_viewed',{surface,platform,page});
}
export function analyticsNavigation(){
  if(!active)return;
  // Never let an authenticated identity escape onto a public or token-bearing route.
  if(analyticsPage(location.pathname,surface)===null){if(identifiedId)sdk?.reset();identifiedId='';lastPage='';return;}
  identify();pageview();
}
export function trackAnalytics(event:AnalyticsEvent,properties:Record<string,unknown>={}){
  if(captureMode()==='off')return;
  const current=revision;
  const capture=()=>{if(current!==revision||captureMode()==='off')return;try{sdk?.capture(event,analyticsProperties({...properties,surface,platform}),surface==='marketing'?{send_instantly:true}:undefined);rememberDeletionReference();}catch{/* Optional telemetry never fails a product action. */}};
  // Navigation CTAs must be captured synchronously before the document unloads.
  if(sdk)capture();else void start().then(capture);
}
export function chooseAnalytics(choice:AnalyticsChoice){
  // A browser override can start after either control was rendered. Never save a blocked opt-in.
  if(choice==='allow'&&privacySignal()){refreshAnalyticsConsent();return;}
  if(choice==='decline')rememberDeletionReference();
  declinedForSession=choice==='decline';
  revision++;
  persistChoice(currentChoiceKey(),choice);
  // An explicit v2 choice includes the older feature-use collection. Bridge
  // its revocation both ways, but never infer v2 permission from an old allow.
  persistChoice(legacyChoiceKey(),choice);
  if(platform==='android')try{localStorage.setItem(reminderKey,String(Date.now()));}catch{/* Storage may be blocked. */}
  storedChoiceAtDecline=choice==='decline'?storedAnalyticsChoice():null;
  // An anonymous count of this page already exists after a decline; only a new opt-in records it again.
  if(choice==='allow'||captureMode()==='off')lastPage='';
  if(choice==='decline'){syncSdkConsent();void start();}
  else if(!privacySignal()){syncSdkConsent();void start().then(()=>{identify();pageview();});}
  notify();
}
let errorsStarted=0,errorsSent=0;
const reported=new WeakSet<object>();
export function frontendErrorScope(){const allowed=!!sdk&&canCapture()&&(surface!=='app'||userKnown),current=revision;return ()=>allowed&&current===revision&&canCapture();}
export function captureFrontendError(error:unknown,source:'window'|'promise'|'svelte'|'api'='svelte'){
  if(!sdk||!canCapture()||(surface==='app'&&!userKnown))return;
  const diagnostic=errorRequest(error);if(diagnostic?.canReport&&!diagnostic.canReport())return;
  const stamp=Date.now();if(stamp-errorsStarted>=60_000){errorsStarted=stamp;errorsSent=0;}
  if(errorsSent>=10)return;
  const object=error!==null&&(typeof error==='object'||typeof error==='function')?error as object:null;
  if(object&&reported.has(object))return;
  if(object)reported.add(object);errorsSent++;
  try{sdk.captureException(error,{surface,platform,page:analyticsPage(location.pathname,surface),$exception_source:source,app_release:typeof __OPENBACKY_RELEASE__==='string'?__OPENBACKY_RELEASE__:undefined,...(diagnostic?{correlation_id:diagnostic.correlationId,request_id:diagnostic.requestId,http_status:diagnostic.status}:{})});}catch{/* Error reporting must never fail the product. */}
}
export function refreshAnalyticsConsent(displayed?:AnalyticsConsentState){
  // Other subdomains update the shared cookie without firing a storage event here.
  // Keep a failed local withdrawal effective until a newer persisted choice is observed.
  if(declinedForSession&&storedChoiceAtDecline==='decline'&&storedAnalyticsChoice()==='allow')declinedForSession=false;
  // A forced decline and a saved decline have different controls. Only a genuine
  // change should notify Privacy settings and invalidate a prepared deletion draft.
  if(displayed&&displayed.privacy===privacySignal()&&displayed.choice===analyticsChoice())return;
  revision++;
  const mode=captureMode();
  syncSdkConsent();
  if(mode==='full')void start().then(()=>{identify();pageview();});
  else{if(mode==='off')lastPage='';void start();}
  notify();
}
export function initAnalytics(nextSurface:AnalyticsSurface,nextPlatform:'web'|'android'='web'){
  surface=nextSurface;platform=nextPlatform;active=true;
  const visible=()=>{if(document.visibilityState==='visible')refreshAnalyticsConsent();};
  const storage=(event:StorageEvent)=>{if(event.key===currentChoiceKey()||event.key===legacyChoiceKey()){declinedForSession=false;refreshAnalyticsConsent();}else if(event.key===reminderKey)notify();};
  const exception=(event:ErrorEvent)=>{if(event.error)captureFrontendError(event.error,'window');};
  const rejection=(event:PromiseRejectionEvent)=>captureFrontendError(event.reason,'promise');
  window.addEventListener('error',exception);window.addEventListener('unhandledrejection',rejection);
  window.addEventListener('storage',storage);document.addEventListener('visibilitychange',visible);
  window.addEventListener('popstate',analyticsNavigation);
  void start();notify();
  return ()=>{active=false;revision++;window.removeEventListener('error',exception);window.removeEventListener('unhandledrejection',rejection);window.removeEventListener('storage',storage);document.removeEventListener('visibilitychange',visible);window.removeEventListener('popstate',analyticsNavigation);};
}
