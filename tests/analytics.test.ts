import {describe,test,expect} from 'bun:test';
import {analyticsEnabled,analyticsPage,analyticsProperties,analyticsSdkOptions,filterAnalyticsEvent} from '../src/lib/analytics-policy';
import {backupAnalyticsSummary} from '../src/lib/analytics-backup';
import {EMPTY_COUNTS} from '../src/lib/native-sync-contract';
import {analyticsReminderDue,nextAnalyticsReminder} from '../src/lib/analytics-reminder';

describe('analytics privacy boundary',()=>{
  test('requires a public project token, trusted ingestion region and an explicitly enabled origin',()=>{
    const config={projectToken:'phc_test',apiHost:'https://us.i.posthog.com',origins:['https://app.openbacky.com']};
    expect(analyticsEnabled(config,'https://app.openbacky.com')).toBe(true);
    for(const origin of ['http://localhost:5174','https://staging.openbacky.com','https://app.openbacky.com.attacker.test','https://personal.example'])expect(analyticsEnabled(config,origin)).toBe(false);
    for(const projectToken of ['','phx_personal','secret'])expect(analyticsEnabled({...config,projectToken},config.origins[0])).toBe(false);
    expect(analyticsEnabled({...config,apiHost:'https://collector.attacker.test'},config.origins[0])).toBe(false);
  });
  test('normalizes private resource pages and excludes public links, auth handoffs and unknown routes',()=>{
    expect(analyticsPage('/library/private-folder','app')).toBe('library');
    expect(analyticsPage('/albums/private-album','app')).toBe('albums');
    expect(analyticsPage('/you','app')).toBe('you');
    expect(analyticsPage('/shared','app')).toBe('shared');
    expect(analyticsProperties({page:'you'}).page).toBe('you');
    expect(analyticsProperties({page:'shared'}).page).toBe('shared');
    for(const path of ['/s/secret','/guest/private','/folder-guest/private','/share-import','/auth/callback','/api/private','/private-token'])expect(analyticsPage(path,'app')).toBeNull();
    expect(analyticsPage('/pricing/','marketing')).toBe('pricing');
  });
  test('every marketing page in the sitemap has its own safe pageview and click label',async()=>{
    const xml=await Bun.file(new URL('../marketing-site/sitemap.xml',import.meta.url)).text();
    const paths=Array.from(xml.matchAll(/<loc>https:\/\/openbacky\.com(\/[^<]*)<\/loc>/g),match=>match[1]);
    expect(paths).toContain('/guides/whatsapp-originals/');
    for(const path of paths){
      const label=path.slice(1,-1)||'home';
      const pathname=path==='/'?'/':path.slice(0,-1);
      for(const variant of [path,pathname,path+'index.html'])expect(analyticsPage(variant,'marketing')).toBe(label);
      for(const event of ['$pageview','signup_clicked','android_clicked','self_host_clicked']){
        const clean=filterAnalyticsEvent({event,properties:{surface:'marketing',page:label,$current_url:'https://openbacky.com/?private',$pathname:'/private'}} as any);
        expect(clean?.properties).toMatchObject({page:label,$pathname:pathname,$current_url:'https://openbacky.com'+pathname});
      }
    }
  });
  test('unlisted marketing paths never count as home or reveal arbitrary guide names',()=>{
    for(const path of ['/unknown','/guides/private-name/','/guides/whatsapp-originals/private','/trust/private','/guides/%2Fprivate']){
      expect(analyticsPage(path,'marketing')).toBe('other');
      expect(analyticsProperties({page:path.slice(1)})).toEqual({});
    }
    expect(analyticsProperties({page:'other'})).toEqual({page:'other'});
    expect(analyticsPage('/guides/whatsapp-originals/','app')).toBeNull();
  });
  test('drops unknown events and strips nested data, full URLs, titles, identifiers and person properties',()=>{
    expect(filterAnalyticsEvent({event:'$autocapture',properties:{}} as any)).toBeNull();
    const safe=filterAnalyticsEvent({event:'$pageview',properties:{surface:'app',page:'library',distinct_id:'openbacky:opaque-id',$current_url:'https://app.openbacky.com/library/id?q=private-search#token',$referrer:'https://mail.test/private-message',$initial_current_url:'private-url',$set:{email:'private@email.test'},$set_once:{name:'private-name'},filename:'private.jpg',connector:{secret:'private-key'},$browser:'Chrome'},$set:{email:'private@email.test'}} as any);
    expect(safe?.properties).toEqual({surface:'app',page:'library',distinct_id:'openbacky:opaque-id',$geoip_disable:true,$current_url:'https://app.openbacky.com/library',$pathname:'/library',$host:'app.openbacky.com'});
    expect(JSON.stringify(safe)).not.toMatch(/private|email|Chrome/);
    expect(analyticsProperties({surface:'marketing',page:'home',utm_source:'newsletter',utm_campaign:'https://private.test/token',referrer_host:'mail.test/path',completed:-1,failed:{secret:true}})).toEqual({surface:'marketing',page:'home',utm_source:'newsletter'});
  });
  test('keeps the raw user agent only on cookieless events for PostHog to hash and discard',()=>{
    const agent='Mozilla/5.0 (Macintosh) Chrome/140.0.0.0';
    const counted=filterAnalyticsEvent({event:'$pageview',properties:{surface:'marketing',page:'pricing',distinct_id:'$posthog_cookieless',$cookieless_mode:true,$raw_user_agent:agent+'x'.repeat(2000),$device_id:null,$browser:'Chrome',$screen_width:1280}} as any);
    expect(counted?.properties).toMatchObject({distinct_id:'$posthog_cookieless',$cookieless_mode:true,$host:'openbacky.com',$pathname:'/pricing'});
    expect(counted?.properties.$raw_user_agent).toHaveLength(1000);
    expect(JSON.stringify(counted)).not.toMatch(/\$browser|screen_width|device_id/);
    // An identified event, a forged flag or an exception never gains the user agent.
    for(const properties of [{distinct_id:'opaque-browser',$cookieless_mode:true},{distinct_id:'$posthog_cookieless',$cookieless_mode:'true'},{distinct_id:'opaque-browser'}]){
      const event=filterAnalyticsEvent({event:'$pageview',properties:{surface:'marketing',page:'home',$raw_user_agent:agent,...properties}} as any);
      expect(event?.properties.$raw_user_agent).toBeUndefined();expect(event?.properties.$cookieless_mode).toBeUndefined();
    }
    const exception=filterAnalyticsEvent({event:'$exception',properties:{distinct_id:'$posthog_cookieless',$cookieless_mode:true,$raw_user_agent:agent,$exception_list:[{type:'TypeError',value:'x'}]}} as any);
    expect(exception?.properties.$raw_user_agent).toBeUndefined();
  });
  test('disables automatic capture, replay, remote extensions and geolocation enrichment',()=>{
    expect(analyticsSdkOptions).toMatchObject({autocapture:false,capture_pageview:false,capture_pageleave:false,capture_exceptions:false,capture_performance:false,capture_heatmaps:false,disable_session_recording:true,disable_external_dependency_loading:true,advanced_disable_flags:true,ip:false,respect_dnt:true});
  });
  test('preserves public ingestion credentials and the SDK anonymous billing mode, without accepting unknown envelope data',()=>{
    const event=filterAnalyticsEvent({event:'$pageview',properties:{token:'phc_fixture',distinct_id:'opaque-browser',$process_person_profile:false},debug:{name:'private-name'}} as any);
    expect(event?.properties).toMatchObject({token:'phc_fixture',distinct_id:'opaque-browser',$process_person_profile:false});
    expect(JSON.stringify(event)).not.toContain('private-name');
  });
});

test('native backup summaries exclude historical counts, aggregate active work, and never repeat idle totals',()=>{
  const summary=backupAnalyticsSummary(),counts={...EMPTY_COUNTS,complete:30,failed:4};
  expect(summary(counts)).toBeNull();
  expect(summary({...counts,active:1,complete:31})).toBeNull();
  expect(summary({...counts,queued:1,complete:33,failed:5})).toBeNull();
  expect(summary({...counts,complete:34,failed:5})).toEqual({source:'android',completed:4,failed:1});
  expect(summary({...counts,complete:34,failed:5})).toBeNull();
  expect(summary(EMPTY_COUNTS)).toBeNull();
});

test('analytics reminders wait six calendar months, clamp month ends and never treat malformed dates as due',()=>{
  const last=Date.parse('2026-08-31T12:30:00Z'),next=Date.parse('2027-02-28T12:30:00Z');
  expect(nextAnalyticsReminder(last)).toBe(next);
  expect(analyticsReminderDue(last,next-1)).toBe(false);
  expect(analyticsReminderDue(last,next)).toBe(true);
  expect(analyticsReminderDue(null,last)).toBe(true);
  for(const value of [NaN,Infinity,0,-1])expect(analyticsReminderDue(value,next)).toBe(false);
  expect(nextAnalyticsReminder(Date.parse('2027-08-31T12:30:00Z'))).toBe(Date.parse('2028-02-29T12:30:00Z'));
});

describe('frontend exception privacy',()=>{
  const id='b4b7d698-1c97-42e8-869c-6e06322d9445';
  test('rebuilds exceptions using fixed types, messages and first-party compiled script locations only',()=>{
    const safe=filterAnalyticsEvent({event:'$exception',properties:{surface:'app',page:'library',correlation_id:id,request_id:id,http_status:500,app_release:'a'.repeat(40),$exception_source:'promise',$exception_message:'private-secret',$exception_fingerprint:'private-secret',$exception_steps:[{message:'private-secret'}],$exception_list:[{type:'TypeError',value:'private-filename.jpg',stacktrace:{frames:[{filename:'https://app.openbacky.com/_app/immutable/chunks/Abcd1234.js?token=private-secret#private-secret',function:'privateFunction',lineno:12,colno:34,context_line:'private-secret',vars:{token:'private-secret'}},{filename:'https://app.openbacky.com/library/private-file',lineno:20},{filename:'https://evil.test/_app/immutable/chunks/evil.js',lineno:30}]}}]}} as any);
    expect(safe?.properties.$exception_list).toEqual([{type:'TypeError',value:'Frontend TypeError',mechanism:{handled:false,type:'generic'},stacktrace:{type:'raw',frames:[{filename:'https://app.openbacky.com/_app/immutable/chunks/Abcd1234.js',platform:'web:javascript',lineno:12,colno:34}]}}]);
    expect(safe?.properties).toMatchObject({correlation_id:id,request_id:id,http_status:500,app_release:'a'.repeat(40)});
    expect(JSON.stringify(safe)).not.toMatch(/private|evil|context_line|vars|exception_steps|exception_fingerprint/);
  });
  test('bounds payloads and rejects arbitrary names, request IDs, releases and malformed exception lists',()=>{
    for(const value of [null,{},[],undefined])expect(filterAnalyticsEvent({event:'$exception',properties:{$exception_list:value}} as any)).toBeNull();
    const event=filterAnalyticsEvent({event:'$exception',properties:{$exception_list:Array.from({length:100},()=>({type:'private-secret',value:'x'.repeat(10000),stacktrace:{frames:Array.from({length:100},()=>({filename:'https://app.openbacky.com/_app/immutable/entry/app.Abcd1234.js',lineno:-1,colno:Infinity,function:'private'}))}})),request_id:id+'private',correlation_id:'private',http_status:Infinity,app_release:'private'}} as any);
    expect(event?.properties.$exception_list).toHaveLength(3);
    expect(event?.properties.$exception_list[0].stacktrace.frames).toHaveLength(20);
    expect(JSON.stringify(event)).not.toMatch(/private|Infinity|lineno|colno/);
    expect(event?.properties.request_id).toBeUndefined();expect(event?.properties.correlation_id).toBeUndefined();
    expect(event?.properties.app_release).toBeUndefined();expect(JSON.stringify(event).length).toBeLessThan(10000);
  });
});

test('diagnostic IDs work without secure-context randomUUID and fail without blocking transport',async()=>{
  const {newDiagnosticId,diagnosticId}=await import('../src/lib/diagnostic-id');
  const original=globalThis.crypto;
  try{
    Object.defineProperty(globalThis,'crypto',{value:{getRandomValues:(bytes:Uint8Array)=>original.getRandomValues(bytes)},configurable:true});
    expect(diagnosticId(newDiagnosticId())).toBe(true);
    Object.defineProperty(globalThis,'crypto',{value:{getRandomValues:()=>{throw Error('blocked');}},configurable:true});
    expect(newDiagnosticId()).toBeUndefined();
  }finally{Object.defineProperty(globalThis,'crypto',{value:original,configurable:true});}
});
