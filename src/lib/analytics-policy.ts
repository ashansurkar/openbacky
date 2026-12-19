import {diagnosticId} from './diagnostic-id';
import {safeExceptionList} from './frontend-errors';
import type {CaptureResult,PostHogConfig} from 'posthog-js/dist/module.no-external';

export type AnalyticsSurface='app'|'marketing';
export type AnalyticsConfig={projectToken:string;apiHost:string;origins:string[]};
export type AnalyticsEvent='$pageview'|'signup_clicked'|'pricing_viewed'|'android_clicked'|'self_host_clicked'|'signed_in'|'signup_completed'|'onboarding_completed'|'storage_connected'|'album_created'|'share_created'|'upload_batch_completed';
const events=new Set<string>(['$pageview','signup_clicked','pricing_viewed','android_clicked','self_host_clicked','signed_in','signup_completed','onboarding_completed','storage_connected','album_created','share_created','upload_batch_completed','$identify']);
const appPages=new Set(['login','signup','library','albums','shared','you','received','recent','shares','storage','connectors','users','account','billing','trash','activity','operations','config','device-backup','device-cleanup','search']);
// Only fixed, public labels can become PostHog paths. Keep in sync with the sitemap.
const marketingPages=new Set([
  'pricing','privacy','terms','refunds','docs','trust','guides','other',
  'guides/group-photos','guides/whatsapp-originals','guides/free-up-android-space','guides/self-hosted-photo-storage'
]);

export function analyticsEnabled(config:AnalyticsConfig,origin:string){
  return /^phc_[a-zA-Z0-9_-]+$/.test(config.projectToken)&&['https://us.i.posthog.com','https://eu.i.posthog.com'].includes(config.apiHost)&&config.origins.includes(origin);
}
export function analyticsPage(path:string,surface:AnalyticsSurface){
  if(surface==='marketing'){
    if(path==='/'||path==='/index.html')return 'home';
    const page=path.slice(1).replace(/\/(?:index\.html)?$/,'');
    return marketingPages.has(page)?page:'other';
  }
  const part=path.split('/')[1]||'';
  if(['s','guest','folder-guest','share-import','auth','api'].includes(part))return null;
  return appPages.has(part)?part==='connectors'?'storage':part:part===''?'library':null;
}
export function analyticsProperties(properties:Record<string,unknown>){
  const safe:Record<string,unknown>={};
  if(properties.surface==='app'||properties.surface==='marketing')safe.surface=properties.surface;
  if(typeof properties.page==='string'&&['home',...appPages,...marketingPages].includes(properties.page))safe.page=properties.page;
  if(properties.platform==='web'||properties.platform==='android')safe.platform=properties.platform;
  if(properties.source==='browser'||properties.source==='android')safe.source=properties.source;
  for(const key of ['completed','failed','retried'])if(Number.isSafeInteger(properties[key])&&Number(properties[key])>=0)safe[key]=Math.min(Number(properties[key]),1_000_000);
  if(typeof properties.referrer_host==='string'&&/^[a-z0-9.-]{1,253}$/i.test(properties.referrer_host))safe.referrer_host=properties.referrer_host;
  // Campaign labels are optional, short labels. Never copy arbitrary query strings.
  for(const key of ['utm_source','utm_medium','utm_campaign'])if(typeof properties[key]==='string'&&/^[a-z0-9][a-z0-9 _-]{0,63}$/i.test(properties[key]))safe[key]=properties[key];
  return safe;
}
export function filterAnalyticsEvent(event:CaptureResult|null):CaptureResult|null{
  if(!event||(!events.has(event.event)&&event.event!=='$exception'))return null;
  const original=event.properties||{},properties:Record<string,unknown>={...analyticsProperties(original),$geoip_disable:true};
  // Keep only SDK identity/session bookkeeping, never URLs, titles, DOM text or person data.
  for(const key of ['token','distinct_id','$device_id','$user_id','$anon_distinct_id','$session_id','$window_id','$lib','$lib_version','$is_identified','$process_person_profile'])if(typeof original[key]==='string'||typeof original[key]==='boolean')properties[key]=original[key];
  // PostHog hashes a cookieless visit from the network address, host and raw user agent, then discards the address
  // and user agent. Only cookieless events carry the user agent, and never an exception.
  if(event.event!=='$exception'&&original.$cookieless_mode===true&&original.distinct_id==='$posthog_cookieless'&&typeof original.$raw_user_agent==='string'){
    properties.$cookieless_mode=true;properties.$raw_user_agent=original.$raw_user_agent.slice(0,1000);
  }
  if(event.event==='$exception'){
    const list=safeExceptionList(original.$exception_list);if(!list)return null;
    properties.$exception_list=list;
    properties.$exception_level='error';
    if(typeof original.app_release==='string'&&/^[0-9a-f]{40}$/.test(original.app_release))properties.app_release=original.app_release;
    for(const item of list)item.mechanism.handled=original.$exception_source==='api';
    if(diagnosticId(original.correlation_id))properties.correlation_id=original.correlation_id;
    if(diagnosticId(original.request_id))properties.request_id=original.request_id;
    if(Number.isInteger(original.http_status)&&original.http_status>=400&&original.http_status<=599)properties.http_status=original.http_status;
    if(typeof original.$lib_version==='string'&&/^[0-9.]+$/.test(original.$lib_version))properties.$lib_version=original.$lib_version;
    if(typeof original.$exception_source==='string'&&['window','promise','svelte','api'].includes(original.$exception_source))properties.$exception_source=original.$exception_source;
  }
  if(properties.surface&&properties.page){
    properties.$current_url=`https://${properties.surface==='app'?'app.openbacky.com':'openbacky.com'}/${properties.page==='home'?'':properties.page}`;
    properties.$pathname=properties.page==='home'?'/':'/'+properties.page;
    properties.$host=properties.surface==='app'?'app.openbacky.com':'openbacky.com';
  }
  if(properties.referrer_host){properties.$referrer='https://'+properties.referrer_host;properties.$referring_domain=properties.referrer_host;}
  return {event:event.event,uuid:event.uuid,timestamp:event.timestamp,properties};
}
export const analyticsSdkOptions:Partial<PostHogConfig>={
  autocapture:false,capture_pageview:false,capture_pageleave:false,capture_dead_clicks:false,
  capture_heatmaps:false,capture_performance:false,capture_exceptions:false,rageclick:false,
  disable_session_recording:true,disable_surveys:true,disable_external_dependency_loading:true,
  advanced_disable_flags:true,advanced_disable_feature_flags:true,
  person_profiles:'identified_only',persistence:'localStorage+cookie',cross_subdomain_cookie:true,
  secure_cookie:true,respect_dnt:true,ip:false,save_referrer:false,store_google:false,
  api_transport:'fetch',
  before_send:filterAnalyticsEvent
};
