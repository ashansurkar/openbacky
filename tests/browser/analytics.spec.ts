import {test as base,expect,type Page} from '@playwright/test';
import {spawn,type ChildProcess} from 'node:child_process';
import {gunzipSync} from 'node:zlib';
import {mkdirSync} from 'node:fs';

type Event={event:string;properties:Record<string,any>;[key:string]:any};
const test=base.extend<{analytics:{url:string;events:Event[];requests:string[]}}>({
  analytics:async({context},use)=>{
    const child:ChildProcess=spawn('bun',['--no-env-file','tests/fixtures/analytics-preview.ts'],{stdio:['ignore','pipe','pipe']});
    let logs='';child.stderr!.on('data',chunk=>logs+=chunk);
    const url=await new Promise<string>((resolve,reject)=>{const timer=setTimeout(()=>reject(Error(logs||'Fixture start timed out')),15000);child.stdout!.on('data',chunk=>{const match=/Analytics fixture: (http:\/\/[^\s]+)/.exec(String(chunk));if(match){clearTimeout(timer);resolve(match[1]);}});child.once('exit',code=>{clearTimeout(timer);reject(Error(`Fixture exited ${code}: ${logs}`));});});
    await context.addInitScript(()=>{Object.defineProperty(navigator,'webdriver',{get:()=>false});Object.defineProperty(navigator,'userAgentData',{get:()=>undefined});});
    const events:Event[]=[],requests:string[]=[];
    await context.route(/^https:\/\/(?:us|eu)(?:-assets)?\.i\.posthog\.com\//,async route=>{
      const request=route.request();requests.push(request.url());
      const body=request.postDataBuffer();
      if(body?.length){
        let text=body.toString();
        if(body[0]===31&&body[1]===139)text=gunzipSync(body).toString();
        else if(text.startsWith('data=')){const params=new URLSearchParams(text);text=Buffer.from(params.get('data')||'','base64').toString();}
        try{const decoded=JSON.parse(text);events.push(...(Array.isArray(decoded)?decoded:decoded.batch||[decoded]));}catch{throw Error('Could not decode synthetic PostHog payload: '+request.url());}
      }
      await route.fulfill({status:200,contentType:'application/json',body:'{"status":1}'});
    });
    await context.route(/^https:\/\/(?:(?:app|staging)\.)?openbacky\.com\//,async route=>{
      const remote=new URL(route.request().url()),isApp=remote.hostname==='app.openbacky.com';
      const path=isApp&&remote.searchParams.has('real-app-fixture')?'/real-app-fixture':isApp&&!remote.pathname.match(/^\/(?:app-entry\.js|analytics\.css|settings\.css|_app\/|fonts\/|icons\/|textures\/|api\/)/)?'/app-fixture':remote.pathname;
      const response=await context.request.fetch(new URL(path,url).href,{method:route.request().method(),data:route.request().postDataBuffer()||undefined});
      await route.fulfill({response});
    });
    try{await use({url,events,requests});}finally{child.kill('SIGTERM');}
  }
});
// The home page's choice bar waits until the hero has scrolled away (marketing-site/main.js).
// Marketing pages show a slim bar; Details reveals the status, Privacy details and deletion.
const marketingDetails=(page:Page)=>page.getByRole('button',{name:'Analytics details',exact:true}).click();
const pastHero=(page:Page)=>page.evaluate(()=>{const reel=document.querySelector('.reel');scrollTo(0,reel?reel.getBoundingClientRect().top+scrollY+10:0);});
// PostHog intentionally filters headless browser user agents as bots.
test.use({userAgent:'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36'});
// Marketing pages count visits without permission through PostHog's cookieless mode; everything else needs an opt-in.
const anonymous=(events:Event[])=>events.filter(e=>e.properties.$cookieless_mode===true);
const identified=(events:Event[])=>events.filter(e=>e.properties.$cookieless_mode!==true);
const cookielessKeys=['$cookieless_mode','$current_url','$geoip_disable','$host','$is_identified','$lib','$lib_version','$pathname','$process_person_profile','$raw_user_agent','distinct_id','page','platform','surface','token'];
// Proof that no consent is needed: PostHog stores nothing in cookies, local storage or session storage.
async function posthogStorage(page:Page){
  const cookies=(await page.context().cookies()).map(cookie=>cookie.name);
  const stored=await page.evaluate(()=>[...Object.keys(localStorage),...Object.keys(sessionStorage)]);
  return [...cookies,...stored].filter(name=>/ph_|posthog/i.test(name));
}
const tabRevisit=(page:Page)=>page.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')));

test('marketing waits for consent, shares the choice and identity with the app, and redacts outgoing payloads',async({page,context,analytics})=>{
  await page.goto('https://openbacky.com/?utm_source=newsletter&utm_campaign=autumn&q=private-search#private-token');await pastHero(page);
  await expect(page.getByRole('heading',{name:'Help improve openBacky?'})).toBeVisible();
  await expect.poll(()=>anonymous(analytics.events).filter(e=>e.event==='$pageview').length).toBe(1);
  const counted=anonymous(analytics.events).find(e=>e.event==='$pageview')!;
  expect(counted.properties).toMatchObject({distinct_id:'$posthog_cookieless',$cookieless_mode:true,$host:'openbacky.com',page:'home',utm_source:'newsletter',utm_campaign:'autumn',$process_person_profile:false});
  expect(Object.keys(counted.properties).sort()).toEqual([...cookielessKeys,'utm_campaign','utm_source'].sort());
  expect(identified(analytics.events)).toEqual([]);
  expect(await posthogStorage(page)).toEqual([]);
  await page.getByRole('button',{name:'Allow analytics',exact:true}).click();
  await expect.poll(()=>identified(analytics.events).filter(e=>e.event==='$pageview').length).toBe(1);
  const initial=identified(analytics.events).find(e=>e.event==='$pageview')!;
  expect(initial.properties.$raw_user_agent).toBeUndefined();
  expect(initial.properties).toMatchObject({surface:'marketing',page:'home',utm_source:'newsletter',utm_campaign:'autumn',$current_url:'https://openbacky.com/'});
  expect(initial.properties.$process_person_profile).toBe(false);
  await page.locator('a[href="https://app.openbacky.com"]').first().click();
  await expect(page.getByRole('heading',{name:'App analytics fixture'})).toBeVisible();
  await expect(page.getByRole('heading',{name:'Help improve openBacky?'})).toBeHidden();
  await expect.poll(()=>identified(analytics.events).filter(e=>e.event==='$pageview').length).toBe(2);
  const appVisit=identified(analytics.events).filter(e=>e.event==='$pageview')[1];
  expect(appVisit.properties.distinct_id).toBe(initial.properties.distinct_id);
  await page.getByRole('button',{name:'Sign in',exact:true}).click();
  await expect.poll(()=>analytics.events.some(e=>e.event==='signed_in')).toBe(true);
  await page.getByRole('button',{name:'Create album',exact:true}).click();
  await page.getByRole('button',{name:'Fail connection',exact:true}).click();
  await page.getByRole('button',{name:'Open album',exact:true}).click();
  await page.getByRole('button',{name:'Finish backup',exact:true}).click();
  await expect.poll(()=>analytics.events.some(e=>e.event==='upload_batch_completed')).toBe(true);
  expect(analytics.events.find(e=>e.event==='album_created')?.properties.distinct_id).toBe('openbacky:opaque-user-one');
  expect(analytics.events.find(e=>e.event==='album_created')?.properties.$process_person_profile).toBe(true);
  expect(identified(analytics.events).some(e=>e.event==='signup_clicked')).toBe(true);
  expect(anonymous(analytics.events).every(e=>e.properties.surface==='marketing'&&e.properties.distinct_id==='$posthog_cookieless')).toBe(true);
  expect(analytics.events.some(e=>e.event==='storage_connected')).toBe(false);
  expect(JSON.stringify(analytics.events)).not.toMatch(/private-|private\.|email\.test|secretAccessKey|filename|\$set/);
  expect(identified(analytics.events).filter(e=>e.event==='$pageview').at(-1)?.properties.$current_url).toBe('https://app.openbacky.com/albums');
  expect(analytics.requests.every(url=>['/e/','/i/v0/e/'].includes(new URL(url).pathname))).toBe(true);
  await page.getByRole('button',{name:'Sign out',exact:true}).click();
  await page.getByRole('button',{name:'Create album',exact:true}).click();
  await expect.poll(()=>analytics.events.filter(e=>e.event==='album_created').length).toBe(2);
  expect(analytics.events.filter(e=>e.event==='album_created')[1].properties.distinct_id).not.toBe('openbacky:opaque-user-one');
  await page.getByRole('button',{name:'Analytics choices',exact:true}).click();
  await page.getByRole('button',{name:'Decline analytics',exact:true}).click();
  const count=identified(analytics.events).length;
  await page.getByRole('button',{name:'Finish backup',exact:true}).click();
  await page.goto('https://openbacky.com/pricing/');
  await expect(page.getByRole('button',{name:'Analytics choices',exact:true})).toBeVisible();
  await page.getByRole('button',{name:'Analytics choices',exact:true}).click();await marketingDetails(page);
  await expect(page.getByText('Analytics are off on this browser. Visits are still counted anonymously, without cookies.')).toBeVisible();
  // A declined browser returns to anonymous counts: the pricing visit arrives without its earlier identity.
  await tabRevisit(page);
  await expect.poll(()=>anonymous(analytics.events).filter(e=>e.event==='$pageview'&&e.properties.page==='pricing').length).toBe(1);
  expect(identified(analytics.events).length).toBe(count);
  expect(JSON.stringify(anonymous(analytics.events))).not.toContain(initial.properties.distinct_id);
  expect((await context.cookies()).find(cookie=>cookie.name==='openbacky_analytics_v2')).toMatchObject({value:'decline',domain:'.openbacky.com'});
});

test('declining persists, keyboard controls work, and desktop/mobile controls stay within the viewport',async({page,analytics},testInfo)=>{
  const evidence='factory/evidence/posthog-analytics-1028a';mkdirSync(evidence,{recursive:true});
  await page.route('https://openbacky.com/analytics.js',route=>route.fulfill({contentType:'application/javascript',body:''}));
  await page.goto('https://openbacky.com/');
  await page.screenshot({path:`${evidence}/before-marketing-${testInfo.project.name}.png`});
  await page.unroute('https://openbacky.com/analytics.js');await page.reload();await pastHero(page);
  await expect(page.getByRole('heading',{name:'Help improve openBacky?'})).toBeVisible();
  await page.screenshot({path:`${evidence}/after-marketing-${testInfo.project.name}.png`});
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  await tabRevisit(page);expect(await posthogStorage(page)).toEqual([]);
  await page.getByRole('button',{name:'Decline analytics',exact:true}).click();
  expect(await posthogStorage(page)).toEqual([]);
  await page.reload();await pastHero(page);
  await expect(page.getByRole('heading',{name:'Help improve openBacky?'})).toBeHidden();
  const opener=page.getByRole('button',{name:'Analytics choices',exact:true});await opener.focus();await opener.press('Enter');
  await expect(page.getByRole('button',{name:'Decline analytics',exact:true})).toBeFocused();
  await page.keyboard.press('Escape');await expect(opener).toBeFocused();
  await tabRevisit(page);
  await expect.poll(()=>anonymous(analytics.events).filter(e=>e.event==='$pageview').length).toBeGreaterThanOrEqual(1);
  expect(identified(analytics.events)).toEqual([]);
  expect(await posthogStorage(page)).toEqual([]);
});

test('Do Not Track and Global Privacy Control keep marketing pages from counting visits',async({page,analytics})=>{
  await page.addInitScript(()=>{Object.defineProperty(navigator,'globalPrivacyControl',{value:true});Object.defineProperty(navigator,'doNotTrack',{value:'1'});});
  await page.goto('https://openbacky.com/pricing/');
  await page.getByRole('button',{name:'Analytics choices',exact:true}).click();await marketingDetails(page);
  await expect(page.getByText('Your browser’s privacy preference keeps analytics off.')).toBeVisible();
  await expect(page.getByText('this website only counts visits anonymously',{exact:false})).toBeHidden();
  await tabRevisit(page);await page.waitForTimeout(3500);
  await page.goto('https://openbacky.com/');await pastHero(page);
  await page.locator('a[href="https://app.openbacky.com"]').first().click();
  await expect(page.getByRole('heading',{name:'App analytics fixture'})).toBeVisible();
  expect(analytics.requests).toEqual([]);
});

test('an app opt-in keeps its identity on marketing pages instead of starting cookieless',async({page,analytics})=>{
  await page.goto('https://app.openbacky.com/library');
  await page.getByRole('button',{name:'Allow analytics',exact:true}).click();
  await expect.poll(()=>analytics.events.some(e=>e.event==='$pageview'&&e.properties.surface==='app')).toBe(true);
  const id=analytics.events.find(e=>e.event==='$pageview'&&e.properties.surface==='app')!.properties.distinct_id;
  await page.goto('https://openbacky.com/pricing/');await tabRevisit(page);
  await expect.poll(()=>analytics.events.some(e=>e.event==='$pageview'&&e.properties.surface==='marketing')).toBe(true);
  const visit=analytics.events.find(e=>e.event==='$pageview'&&e.properties.surface==='marketing')!;
  expect(visit.properties.distinct_id).toBe(id);
  expect(visit.properties.$cookieless_mode).toBeUndefined();
  expect(anonymous(analytics.events)).toEqual([]);
});

test('Do Not Track and Global Privacy Control override an existing opt-in',async({page,context,analytics})=>{
  await context.addCookies([{name:'openbacky_analytics_v2',value:'allow',domain:'.openbacky.com',path:'/',secure:true}]);
  await page.addInitScript(()=>{Object.defineProperty(navigator,'globalPrivacyControl',{value:true});Object.defineProperty(navigator,'doNotTrack',{value:'1'});});
  await page.goto('https://app.openbacky.com/library');
  await page.getByRole('button',{name:'Analytics choices',exact:true}).click();
  await expect(page.getByRole('button',{name:'Allow analytics',exact:true})).toBeDisabled();
  await Promise.all([page.waitForResponse(response=>response.url().endsWith('/api/albums')),page.getByRole('button',{name:'Create album',exact:true}).click()]);
  expect(analytics.requests).toEqual([]);
});

test('self-hosted, staging and public-token routes never initialize analytics',async({page,analytics})=>{
  for(const url of [analytics.url,'https://staging.openbacky.com/','https://app.openbacky.com/s/private-token','https://app.openbacky.com/guest/private-id']){
    await page.goto(url);await expect(page.locator('h1')).toBeVisible();
    await expect(page.getByRole('button',{name:'Analytics choices',exact:true})).toBeHidden();
  }
  expect(analytics.requests).toEqual([]);
});

test('Android uses a separate default-off Privacy switch and a six-month reminder without a floating banner',async({page,context,analytics},testInfo)=>{
  await context.addCookies([{name:'openbacky_analytics_v2',value:'allow',domain:'.openbacky.com',path:'/',secure:true}]);
  await page.clock.setFixedTime(new Date('2026-10-28T12:00:00Z'));
  await page.goto('https://app.openbacky.com/account?android-fixture');
  const toggle=page.getByRole('switch',{name:'Share usage analytics'}),reminder=page.getByRole('complementary',{name:'Optional usage analytics'});
  await expect(toggle).not.toBeChecked();await expect(reminder).toBeVisible();
  await expect(page.getByRole('button',{name:'Analytics choices',exact:true})).toHaveCount(0);
  expect(analytics.requests).toEqual([]);
  const evidence='factory/evidence/posthog-analytics-1028a';mkdirSync(evidence,{recursive:true});
  await page.screenshot({path:`${evidence}/android-privacy-off-${testInfo.project.name}.png`});
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  await page.getByRole('button',{name:'Not now',exact:true}).click();await expect(reminder).toBeHidden();
  await page.reload();await expect(toggle).not.toBeChecked();await expect(reminder).toBeHidden();
  await page.clock.setFixedTime(new Date('2027-04-28T11:59:59Z'));await page.reload();await expect(reminder).toBeHidden();
  await page.clock.setFixedTime(new Date('2027-04-28T12:00:00Z'));await page.reload();await expect(reminder).toBeVisible();
  expect(analytics.requests).toEqual([]);
  await page.getByRole('link',{name:'Review privacy',exact:true}).click();
  await expect(page.getByRole('region',{name:'Privacy',exact:true})).toBeFocused();
  await toggle.check();await expect(reminder).toBeHidden();
  await expect.poll(()=>analytics.events.some(e=>e.event==='$pageview'&&e.properties.platform==='android')).toBe(true);
  await page.screenshot({path:`${evidence}/android-privacy-on-${testInfo.project.name}.png`});
  await page.reload();await expect(toggle).toBeChecked();await expect(reminder).toBeHidden();
  await expect.poll(()=>analytics.events.filter(e=>e.event==='$pageview').length).toBe(2);
  await toggle.uncheck();await expect(page.getByRole('status')).toContainText('Usage analytics are off');
  const count=analytics.requests.length;await page.getByRole('button',{name:'Finish backup',exact:true}).click();
  await page.reload();await expect(toggle).not.toBeChecked();await expect(reminder).toBeHidden();
  expect(analytics.requests.length).toBe(count);
  // Native withdrawal never overwrites the independent website choice.
  expect((await context.cookies()).find(cookie=>cookie.name==='openbacky_analytics_v2')?.value).toBe('allow');
});

test('Android Privacy respects privacy signals without reminders',async({page,analytics})=>{
  await page.addInitScript(()=>{localStorage.setItem('openbacky_analytics_android_v2','allow');Object.defineProperty(navigator,'globalPrivacyControl',{value:true});});
  await page.goto('https://app.openbacky.com/account?android-fixture');
  await expect(page.getByRole('switch',{name:'Share usage analytics'})).toBeDisabled();
  await expect(page.getByRole('switch',{name:'Share usage analytics'})).not.toBeChecked();
  await expect(page.getByRole('complementary',{name:'Optional usage analytics'})).toBeHidden();
  expect(analytics.requests).toEqual([]);
});

test('Android fails closed when consent storage is blocked',async({page,analytics})=>{
  await page.addInitScript(()=>{Object.defineProperty(Storage.prototype,'getItem',{value:()=>{throw Error('Storage blocked');}});Object.defineProperty(Storage.prototype,'setItem',{value:()=>{throw Error('Storage blocked');}});});
  await page.goto('https://app.openbacky.com/account?android-fixture');
  const toggle=page.getByRole('switch',{name:'Share usage analytics'});
  await expect(toggle).not.toBeChecked();await expect(page.getByRole('complementary',{name:'Optional usage analytics'})).toBeHidden();
  await toggle.click();await expect(toggle).not.toBeChecked();
  expect(analytics.requests).toEqual([]);
});

test('You contains the Android Privacy control in the built app',async({page,analytics},testInfo)=>{
  await page.addInitScript(()=>{
    const w=window as any;w.androidBridge={};
    const promise=(name:string)=>({name,rtype:'promise'});
    w.Capacitor={PluginHeaders:[{name:'App',methods:[promise('getLaunchUrl'),{name:'addListener',rtype:'callback'},promise('removeListener')]},{name:'SystemBars',methods:[promise('setStyle')]}],nativeCallback:()=>Promise.resolve('fixture-listener'),nativePromise:async()=>({})};
  });
  const user={id:'analytics-fixture',email:'fixture@example.test',displayName:'Alex',username:'alex',avatarVersion:0,role:'ADMIN',mustChangePassword:false,onboardingComplete:true};
  await page.route('**/api/**',route=>{
    const path=new URL(route.request().url()).pathname;
    const responses:Record<string,unknown>={'/api/auth/status':{authProvider:'magic',setupRequired:false,user},'/api/connectors':{connectors:[]},'/api/entries':{entries:[],breadcrumbs:[],nextCursor:null,limit:100},'/api/storage':{used:0,quota:10737418240},'/api/batches':{batches:[]},'/api/uploads':{uploads:[]},'/api/notifications':{notifications:[],unread:0},'/api/auth/passkeys':{enabled:false,passkeys:[]},'/api/device-sessions':{deviceSessions:[]}};
    return route.fulfill({json:responses[path]||{}});
  });
  await page.goto('https://app.openbacky.com/account?real-app-fixture');
  await expect(page.getByRole('region',{name:'Your profile'})).toBeVisible();
  await expect(page.getByRole('switch',{name:'Share usage analytics'})).not.toBeChecked();
  await expect(page.getByRole('complementary',{name:'Optional usage analytics'})).toBeVisible();
  await expect(page.getByRole('button',{name:'Analytics choices',exact:true})).toHaveCount(0);
  const evidence='factory/evidence/posthog-analytics-1028a';mkdirSync(evidence,{recursive:true});
  await page.screenshot({path:`${evidence}/android-you-${testInfo.project.name}.png`});
  await page.getByRole('link',{name:'Review privacy',exact:true}).click();
  await expect(page.getByRole('region',{name:'Privacy',exact:true})).toBeFocused();
  expect((await page.getByRole('heading',{name:'Privacy',exact:true}).boundingBox())!.y).toBeGreaterThanOrEqual(64);
  await page.screenshot({path:`${evidence}/android-you-privacy-${testInfo.project.name}.png`});
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  expect(analytics.requests).toEqual([]);
});

test('anonymous deletion drafts preserve the captured reference after withdrawal and reload without sending requests',async({page,analytics},testInfo)=>{
  await page.goto('https://openbacky.com/');await pastHero(page);
  await page.getByRole('button',{name:'Allow analytics',exact:true}).click();
  await expect.poll(()=>identified(analytics.events).some(e=>e.event==='$pageview')).toBe(true);
  const reference=identified(analytics.events).find(e=>e.event==='$pageview')!.properties.distinct_id;
  await page.getByRole('button',{name:'Analytics choices',exact:true}).click();
  await page.getByRole('button',{name:'Decline analytics',exact:true}).click();
  await page.reload();await pastHero(page);await page.getByRole('button',{name:'Analytics choices',exact:true}).click();await marketingDetails(page);
  const count=identified(analytics.events).length;
  await page.getByText('Delete previous analytics',{exact:true}).click();
  await page.getByRole('button',{name:'Prepare deletion request',exact:true}).click();
  const href=await page.getByRole('link',{name:'Open deletion request email',exact:true}).getAttribute('href');
  expect(href).toMatch(/^mailto:privacy@openbacky\.com\?/);
  expect(new URLSearchParams(href!.split('?')[1]).get('body')).toContain('Analytics reference: '+reference);
  await expect(page.getByText('Nothing has been sent or deleted. Review and send the email draft.')).toBeVisible();
  await tabRevisit(page);await page.waitForTimeout(3500);
  expect(identified(analytics.events).length).toBe(count);
  expect(JSON.stringify(anonymous(analytics.events))).not.toContain(reference);
  expect(JSON.stringify(analytics.events)).not.toContain('deletion_reference');
  await page.screenshot({path:`factory/evidence/posthog-analytics-1028a/deletion-marketing-${testInfo.project.name}.png`});
});

test('Android analytics-only deletion turns collection off and never reveals the previous account after logout',async({page,analytics},testInfo)=>{
  await page.goto('https://app.openbacky.com/account?android-fixture');
  await page.getByRole('switch',{name:'Share usage analytics'}).check();
  await page.getByRole('button',{name:'Sign in',exact:true}).click();
  await expect.poll(()=>analytics.events.some(e=>e.event==='signed_in')).toBe(true);
  const count=analytics.requests.length;
  await page.getByText('Delete previous analytics',{exact:true}).click();
  await page.getByRole('button',{name:'Prepare deletion request',exact:true}).click();
  await expect(page.getByRole('switch',{name:'Share usage analytics'})).not.toBeChecked();
  const href=await page.getByRole('link',{name:'Open deletion request email',exact:true}).getAttribute('href');
  expect(new URLSearchParams(href!.split('?')[1]).get('body')).toContain('Analytics reference: openbacky:opaque-user-one');
  await page.getByRole('button',{name:'Finish backup',exact:true}).click();
  expect(analytics.requests.length).toBe(count);
  await page.screenshot({path:`factory/evidence/posthog-analytics-1028a/deletion-android-${testInfo.project.name}.png`});
  await Promise.all([page.waitForResponse(response=>response.url().endsWith('/api/auth/logout')),page.getByRole('button',{name:'Sign out',exact:true}).click()]);
  await expect.poll(()=>page.evaluate(()=>localStorage.getItem('openbacky_analytics_android_v2_deletion_reference'))).toBeNull();
  await page.reload();await page.getByText('Delete previous analytics',{exact:true}).click();
  await page.getByRole('button',{name:'Prepare deletion request',exact:true}).click();
  const signedOut=await page.getByRole('link',{name:'Open deletion request email',exact:true}).getAttribute('href');
  expect(decodeURIComponent(signedOut!)).not.toContain('opaque-user-one');
  expect(analytics.requests.length).toBe(count);
});

for(const initiallyAllowed of [false,true])test(`a fresh opt-in on another subdomain replaces a declined tab session ${initiallyAllowed?'with':'without'} a loaded SDK`,async({page,context,analytics})=>{
  await page.goto('https://app.openbacky.com/library');
  if(initiallyAllowed){await page.getByRole('button',{name:'Allow analytics',exact:true}).click();await expect.poll(()=>analytics.events.some(e=>e.properties.surface==='app')).toBe(true);await page.getByRole('button',{name:'Analytics choices',exact:true}).click();}
  await page.getByRole('button',{name:'Decline analytics',exact:true}).click();
  if(!initiallyAllowed)expect(analytics.requests).toEqual([]);
  const visits=analytics.events.filter(e=>e.event==='$pageview'&&e.properties.surface==='app').length;
  const marketing=await context.newPage();
  await marketing.goto('https://openbacky.com/');await pastHero(marketing);
  await marketing.getByRole('button',{name:'Analytics choices',exact:true}).click();
  await marketing.getByRole('button',{name:'Allow analytics',exact:true}).click();
  await expect.poll(()=>identified(analytics.events).some(e=>e.event==='$pageview'&&e.properties.surface==='marketing')).toBe(true);
  await page.bringToFront();await page.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')));
  await expect.poll(()=>analytics.events.filter(e=>e.event==='$pageview'&&e.properties.surface==='app').length).toBe(visits+1);
  await page.getByRole('button',{name:'Analytics choices',exact:true}).click();
  await expect(page.getByText('Analytics are allowed on this browser.')).toBeVisible();
  await marketing.close();
});

test('restored storage cannot revive an old Android opt-in after a failed withdrawal',async({page,analytics})=>{
  await page.addInitScript(()=>{
    localStorage.setItem('openbacky_analytics_android_v2','allow');
    const get=Storage.prototype.getItem,set=Storage.prototype.setItem;
    Object.defineProperty(Storage.prototype,'getItem',{value:function(key:string){if((window as any).analyticsStorageBlocked)throw Error('Storage temporarily unavailable');return get.call(this,key);}});
    Object.defineProperty(Storage.prototype,'setItem',{value:function(key:string,value:string){if((window as any).analyticsStorageBlocked)throw Error('Storage temporarily unavailable');return set.call(this,key,value);}});
  });
  await page.goto('https://app.openbacky.com/account?android-fixture');
  const toggle=page.getByRole('switch',{name:'Share usage analytics'});
  await expect.poll(()=>analytics.events.some(e=>e.event==='$pageview')).toBe(true);
  await expect(toggle).toBeChecked();
  await page.evaluate(()=>(window as any).analyticsStorageBlocked=true);
  await toggle.uncheck();await expect(toggle).not.toBeChecked();
  await page.evaluate(()=>{(window as any).analyticsStorageBlocked=false;document.dispatchEvent(new Event('visibilitychange'));});
  await expect(toggle).not.toBeChecked();
  await expect(page.getByRole('status')).toContainText('Usage analytics are off');
});

test('frontend errors require fresh consent and send only safe stack locations and request correlation',async({page,context,analytics})=>{
  // A legacy analytics opt-in did not cover error reports.
  await context.addCookies([{name:'openbacky_analytics_v1',value:'allow',domain:'.openbacky.com',path:'/',secure:true}]);
  await page.goto('https://app.openbacky.com/library/private-folder?q=private-query');
  await expect(page.getByRole('button',{name:'Allow analytics',exact:true})).toBeVisible();
  await page.getByRole('button',{name:'Crash frontend',exact:true}).click();
  expect(analytics.requests).toEqual([]);
  await page.getByRole('button',{name:'Allow analytics',exact:true}).click();
  await expect.poll(()=>analytics.events.some(event=>event.event==='$pageview')).toBe(true);
  const exceptions=()=>analytics.events.filter(event=>event.event==='$exception');
  await page.getByRole('button',{name:'Crash frontend',exact:true}).click();
  await expect.poll(()=>exceptions().length).toBe(1);
  expect(exceptions()[0].properties.$exception_list[0]).toMatchObject({type:'TypeError',value:'Frontend TypeError',stacktrace:{frames:[{filename:'https://app.openbacky.com/_app/immutable/chunks/Abcd1234.js',lineno:12,colno:34}]}});
  await page.getByRole('button',{name:'Reject promise',exact:true}).click();
  await expect.poll(()=>exceptions().length).toBe(2);
  await page.getByRole('button',{name:'Report render error',exact:true}).click();
  await expect.poll(()=>exceptions().length).toBe(3); // Same Error instance is deduplicated.
  await page.getByRole('button',{name:'Log console error',exact:true}).click();
  const outgoing=page.waitForRequest(request=>new URL(request.url()).pathname==='/api/fixture-error');
  await page.getByRole('button',{name:'Fail server request',exact:true}).click();
  const request=await outgoing,correlationId=request.headers()['x-correlation-id'];
  expect(correlationId).toMatch(/^[0-9a-f-]{36}$/);
  await expect.poll(()=>exceptions().length).toBe(4);
  expect(exceptions()[3].properties).toMatchObject({correlation_id:correlationId,request_id:'b4b7d698-1c97-42e8-869c-6e06322d9445',http_status:500});
  expect(JSON.stringify(exceptions())).not.toMatch(/private|token=|context_line|vars|exception_steps|privateFunction/);
  expect(exceptions().every(event=>event.properties.page==='library')).toBe(true);
  expect(analytics.requests.every(url=>['/e/','/i/v0/e/'].includes(new URL(url).pathname))).toBe(true);
  await page.getByRole('button',{name:'Analytics choices',exact:true}).click();
  await page.getByRole('button',{name:'Decline analytics',exact:true}).click();
  const count=analytics.requests.length;
  await page.getByRole('button',{name:'Crash frontend',exact:true}).click();
  await page.getByRole('button',{name:'Reject promise',exact:true}).click();
  await Promise.all([page.waitForResponse(response=>response.url().endsWith('/api/fixture-error')),page.getByRole('button',{name:'Fail server request',exact:true}).click()]);
  expect(analytics.requests.length).toBe(count);
});

test('error reports stay off on excluded routes, after privacy signals, and without Android opt-in',async({page,context,analytics})=>{
  await context.addCookies([{name:'openbacky_analytics_v2',value:'allow',domain:'.openbacky.com',path:'/',secure:true}]);
  await page.goto('https://app.openbacky.com/account?android-fixture');
  await page.getByRole('button',{name:'Crash frontend',exact:true}).click();
  expect(analytics.requests).toEqual([]);
  await page.getByRole('switch',{name:'Share usage analytics'}).check();
  await expect.poll(()=>analytics.events.some(event=>event.event==='$pageview')).toBe(true);
  await page.getByRole('button',{name:'Reject promise',exact:true}).click();
  await expect.poll(()=>analytics.events.filter(event=>event.event==='$exception').length).toBe(1);
  const count=analytics.requests.length;
  await page.evaluate(()=>history.pushState(null,'','/s/private-token'));
  await page.getByRole('button',{name:'Crash frontend',exact:true}).click();
  await page.getByRole('button',{name:'Report render error',exact:true}).click();
  expect(analytics.requests.length).toBe(count);
  await page.evaluate(()=>{history.pushState(null,'','/library');Object.defineProperty(navigator,'globalPrivacyControl',{value:true,configurable:true});});
  await page.getByRole('button',{name:'Reject promise',exact:true}).click();
  expect(analytics.requests.length).toBe(count);
});

test('a repeated frontend crash is bounded to ten reports per minute',async({page,analytics})=>{
  await page.goto('https://app.openbacky.com/library');
  await page.getByRole('button',{name:'Allow analytics',exact:true}).click();
  await expect.poll(()=>analytics.events.some(event=>event.event==='$pageview')).toBe(true);
  for(let index=0;index<15;index++)await page.getByRole('button',{name:'Report render error',exact:true}).click();
  await page.getByRole('button',{name:'Finish backup',exact:true}).click();
  await expect.poll(()=>analytics.events.some(event=>event.event==='upload_batch_completed')).toBe(true);
  expect(analytics.events.filter(event=>event.event==='$exception')).toHaveLength(10);
});

test('legacy deletion references remain usable and withdrawal revokes old tab permission',async({page,context,analytics})=>{
  await context.addCookies([{name:'openbacky_analytics_v1',value:'allow',domain:'.openbacky.com',path:'/',secure:true}]);
  await page.addInitScript(()=>localStorage.setItem('openbacky_analytics_v1_deletion_reference','legacy-anonymous-reference'));
  await page.goto('https://app.openbacky.com/library');
  expect(analytics.requests).toEqual([]);
  const privacy=page.getByRole('region',{name:'Privacy',exact:true});
  await privacy.getByText('Delete previous analytics',{exact:true}).click();
  await privacy.getByRole('button',{name:'Prepare deletion request',exact:true}).click();
  const href=await privacy.getByRole('link',{name:'Open deletion request email',exact:true}).getAttribute('href');
  expect(new URLSearchParams(href!.split('?')[1]).get('body')).toContain('Analytics reference: legacy-anonymous-reference');
  expect((await context.cookies()).find(cookie=>cookie.name==='openbacky_analytics_v1')?.value).toBe('decline');
  expect(await page.evaluate(()=>localStorage.getItem('openbacky_analytics_v1'))).toBe('decline');
  expect(analytics.requests).toEqual([]);
});

test('API transport still works when secure-context UUID support and diagnostic randomness are unavailable',async({page,analytics})=>{
  await page.addInitScript(()=>{Object.defineProperty(crypto,'randomUUID',{value:undefined,configurable:true});Object.defineProperty(crypto,'getRandomValues',{value:()=>{throw Error('Synthetic blocked randomness');},configurable:true});});
  await page.goto(new URL('/app-fixture',analytics.url).href);
  await Promise.all([page.waitForResponse(response=>response.url().endsWith('/api/albums')&&response.ok()),page.getByRole('button',{name:'Create album',exact:true}).click()]);
  expect(analytics.requests).toEqual([]);
});

for(const platform of ['web','android'])test(`legacy ${platform} withdrawal revokes v2 and legacy opt-in cannot revive error collection`,async({page,analytics})=>{
  await page.goto('https://app.openbacky.com/account'+(platform==='android'?'?android-fixture':''));
  if(platform==='android')await page.getByRole('switch',{name:'Share usage analytics'}).check();
  else await page.getByRole('button',{name:'Allow analytics',exact:true}).click();
  await expect.poll(()=>analytics.events.some(event=>event.event==='$pageview')).toBe(true);
  const count=analytics.requests.length;
  await page.evaluate(platform=>{
    const key=platform==='android'?'openbacky_analytics_android_v1':'openbacky_analytics_v1';
    if(platform==='web')document.cookie=key+'=decline; Path=/; Domain=openbacky.com; Secure; SameSite=Lax';
    localStorage.setItem(key,'decline');window.dispatchEvent(new StorageEvent('storage',{key,newValue:'decline'}));
  },platform);
  await page.getByRole('button',{name:'Report render error',exact:true}).click();
  expect(analytics.requests.length).toBe(count);
  await page.evaluate(platform=>{
    const key=platform==='android'?'openbacky_analytics_android_v1':'openbacky_analytics_v1';
    if(platform==='web')document.cookie=key+'=allow; Path=/; Domain=openbacky.com; Secure; SameSite=Lax';
    localStorage.setItem(key,'allow');window.dispatchEvent(new StorageEvent('storage',{key,newValue:'allow'}));
  },platform);
  await page.getByRole('button',{name:'Report render error',exact:true}).click();
  expect(analytics.requests.length).toBe(count);
});

for(const change of ['account','consent'])test(`delayed API errors never cross a ${change} boundary`,async({page,analytics})=>{
  await page.goto('https://app.openbacky.com/library');
  if(change==='account'){
    await page.getByRole('button',{name:'Allow analytics',exact:true}).click();
    await expect.poll(()=>analytics.events.some(event=>event.event==='$pageview')).toBe(true);
    await page.getByRole('button',{name:'Sign in',exact:true}).click();
    await expect.poll(()=>analytics.events.some(event=>event.event==='signed_in')).toBe(true);
  }
  let release:()=>void=()=>{},started=false;
  await page.route('https://app.openbacky.com/api/fixture-error',async route=>{
    started=true;await new Promise<void>(resolve=>release=resolve);
    await route.fulfill({status:500,contentType:'application/json',headers:{'X-Request-ID':'b4b7d698-1c97-42e8-869c-6e06322d9445'},body:'{"error":"private-server-error"}'});
  });
  await page.getByRole('button',{name:'Fail server request',exact:true}).click();
  await expect.poll(()=>started).toBe(true);
  if(change==='account')await page.getByRole('button',{name:'Switch account',exact:true}).click();
  else await page.getByRole('button',{name:'Allow analytics',exact:true}).click();
  await expect.poll(()=>analytics.events.some(event=>change==='account'?event.properties.distinct_id==='openbacky:opaque-user-two':event.event==='$pageview')).toBe(true);
  const response=page.waitForResponse(response=>response.url().endsWith('/api/fixture-error'));
  release();await response;await expect(page.getByRole('button',{name:'Fail server request',exact:true})).toHaveAttribute('data-complete','true');
  await page.getByRole('button',{name:'Report render error',exact:true}).click();
  await expect.poll(()=>analytics.events.filter(event=>event.event==='$exception').length).toBe(1);
  expect(analytics.events.find(event=>event.event==='$exception')?.properties.request_id).toBeUndefined();
  expect(analytics.events.some(event=>event.event==='$exception'&&event.properties.$exception_source==='api')).toBe(false);
});

test('legacy identified references from another account are excluded before the SDK starts',async({page,analytics})=>{
  await page.addInitScript(()=>localStorage.setItem('openbacky_analytics_v1_deletion_reference','openbacky:previous-private-user'));
  await page.goto('https://app.openbacky.com/library');
  await Promise.all([page.waitForResponse(response=>response.url().endsWith('/api/auth/login')),page.getByRole('button',{name:'Sign in',exact:true}).click()]);
  const privacy=page.getByRole('region',{name:'Privacy',exact:true});
  await privacy.getByText('Delete previous analytics',{exact:true}).click();
  await privacy.getByRole('button',{name:'Prepare deletion request',exact:true}).click();
  const href=await privacy.getByRole('link',{name:'Open deletion request email',exact:true}).getAttribute('href');
  expect(decodeURIComponent(href!)).toContain('openbacky:opaque-user-one');
  expect(decodeURIComponent(href!)).not.toContain('previous-private-user');
  expect(analytics.requests).toEqual([]);
});
