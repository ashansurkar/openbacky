import { test as base, expect } from '@playwright/test';
import {chooseSort} from './collection-controls';
import { spawn, execFileSync, type ChildProcess } from 'node:child_process';
import { mkdtempSync, rmSync,readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';


// Every test owns its API, database and browser context. No existing app is reused.
const test = base.extend<{ app: { url: string; restart: () => Promise<void>; failPreview: (id: string) => Promise<void> } }>({
  app: async ({}, use) => {
    const directory = mkdtempSync(join(tmpdir(), 'openbacky-browser-'));
    let child: ChildProcess, url = '', port = '0';
    const start = async () => {
      child = spawn(process.env.BUN_BINARY || 'bun', ['server/index.ts'], {
        env: { ...process.env, DATA_DIR: directory, HOST: '127.0.0.1', PORT: port, PUBLIC_ORIGIN: '', SETUP_TOKEN: 'browser-setup-long-enough-key' },
        stdio: ['ignore', 'pipe', 'pipe'],
      });
      await new Promise<void>((resolve, reject) => {
        let logs = '';
        const timer = setTimeout(() => reject(Error('Preview did not start: ' + logs)), 10_000);
        child.stderr!.on('data', data => { logs += data; });
        child.stdout!.on('data', data => {
          const match = /listening on 127.0.0.1:(\d+)/.exec(String(data));
          if (match) { port = match[1]; url = 'http://127.0.0.1:' + port; clearTimeout(timer); resolve(); }
        });
        child.once('error', error => { clearTimeout(timer); reject(error); });
        child.once('exit', () => { clearTimeout(timer); reject(Error(logs)); });
      });
    };
    const stop = async () => {
      if (!child || child.exitCode !== null || child.signalCode !== null) return;
      await new Promise<void>(resolve => { child.once('exit', () => resolve()); child.kill('SIGTERM'); });
    };
    try { await start(); await use({ url, restart: async () => { await stop(); await start(); }, failPreview: async id => {
      await stop();
      execFileSync(process.env.BUN_BINARY || 'bun', ['-e', "import {Database} from 'bun:sqlite'; const db=new Database(process.argv[1]); db.prepare(\"UPDATE media_jobs SET status='failed',attempts=3,error='Preview could not be generated.' WHERE entry_id=?\").run(process.argv[2]); db.close();", join(directory, 'openbacky.sqlite'), id]);
      await start();
    } }); }
    finally { await stop(); rmSync(directory, { recursive: true, force: true }); }
  },
});

test.use({serviceWorkers:'block'});


const now=Date.now();
const link=(id='link-a',name='Family photos')=>({id,entry_id:'entry-a',owner:'owner-a',kind:'file',name,size:1024,created:now,expires:now+3600000,protected:true,allow_download:0});
const recipient=(id='private-a')=>({id,name:'Family album',type:'album',permission:'CONTRIBUTE',allow_download:1,expires_at:now+3600000,person:{username:'alex',display_name:'Alex'}});
async function mock(page,shares=[link()],sent=[],role='ADMIN'){
 await page.route('**/api/**',async route=>{
  const u=new URL(route.request().url()),path=u.pathname;
  let json:any={};
  if(path==='/api/auth/status')json={authProvider:'magic',setupRequired:false,user:{id:'owner-a',email:'owner@example.test',displayName:'Owner',username:'owner',avatarVersion:0,role,onboardingComplete:true}};
  else if(path==='/api/connectors')json={connectors:[],nextCursor:null};
  else if(path==='/api/storage')json={used:1024,quota:100000,maxUpload:10000,files:1};
  else if(path==='/api/entries')json={entries:[],breadcrumbs:[],nextCursor:null,limit:100};
  else if(path==='/api/shares')json={shares,nextCursor:null};
  else if(path==='/api/sharing/overview')json={items:[]};
  else if(/^\/api\/shares\/[^/]+\/files$/.test(path))json={files:[],total:0,nextCursor:null};
  else if(path==='/api/recipient-shares')json={shares:sent,nextCursor:null};
  else if(path==='/api/batches')json={batches:[]};
  else if(path==='/api/uploads')json={uploads:[]};
  else if(path==='/api/notifications')json={notifications:[],unread:0};
  else if(path==='/api/organization/tags')json={tags:[]};
  else if(path==='/api/library-shares')json={folders:[],nextCursor:null};
  await route.fulfill({json});
 });
}

const links=(page)=>page.getByRole('region',{name:'Public share links',exact:true});
const people=(page)=>page.getByRole('region',{name:'Shared with people',exact:true});
// Links and People are separate sections; switch to the one a step is about.
async function show(page:any,name:'Links'|'People'){const tab=page.getByRole('group',{name:'Show shares',exact:true}).getByRole('button',{name:new RegExp('^'+name)});if(await tab.getAttribute('aria-pressed')!=='true')await tab.click();}
async function capture(page,name,project){if(process.env.CAPTURE_SHARED_LINKS_EVIDENCE)await page.screenshot({path:'factory/evidence/shared-links-fixes-1009a/after/'+name+'-'+project+'.png'});}

test('file sheet retries the failed refresh or next page with its original cursor',async({page,app})=>{
 await mock(page);
 const file=(id:number,name:string)=>({id:String(id),name,size:1,mime:'text/plain'});
 const pages:(string|null)[]=[];
 let firstRefresh=true,firstMore=true;
 await page.route('**/api/shares/link-a/files?*',async route=>{
   const params=new URL(route.request().url()).searchParams,cursor=params.get('cursor');
   if(params.get('limit')==='4')return route.fulfill({json:{files:[1,2,3,4].map(id=>file(id,'Old '+id)),total:5,nextCursor:'preview-end'}});
   pages.push(cursor);
   if(!cursor&&firstRefresh){firstRefresh=false;return route.fulfill({status:503,json:{error:'Temporary refresh failure'}});}
   if(cursor==='sheet-end'&&firstMore){firstMore=false;return route.fulfill({status:503,json:{error:'Temporary next-page failure'}});}
   if(!cursor)return route.fulfill({json:{files:Array.from({length:60},(_,i)=>file(i+1,'Current '+(i+1))),total:61,nextCursor:'sheet-end'}});
   return route.fulfill({json:{files:[file(61,'Last file')],nextCursor:null}});
 });
 await page.goto(app.url+'/shares');
 const strip=page.getByRole('button',{name:'View files in Family photos'});
 await expect(strip).toContainText('+1 more');await strip.click();
 const sheet=page.getByRole('dialog',{name:'Family photos'});
 await expect(sheet.getByRole('alert')).toHaveText('Temporary refresh failure');
 await sheet.getByRole('button',{name:'Try again'}).click();
 await expect.poll(()=>pages.length).toBe(2);expect(pages).toEqual([null,null]);
 await expect(sheet.getByText('61 shared files')).toBeVisible();await expect(sheet.getByText('Old 1',{exact:true})).toHaveCount(0);
 await sheet.getByRole('button',{name:'Load more files'}).click();
 await expect(sheet.getByRole('alert')).toHaveText('Temporary next-page failure');
 await sheet.getByRole('button',{name:'Try again'}).click();
 await expect(sheet.getByRole('listitem')).toHaveCount(61);await expect(sheet.getByText('Last file')).toBeVisible();
 expect(pages).toEqual([null,null,'sheet-end','sheet-end']);
});

test('ungrouped links support item and loaded selection and compact mobile layout',async({page,app},info)=>{
 await mock(page,[link(),link('link-b','Other photos')]);await page.goto(app.url+'/shares');
 await expect(links(page).getByRole('checkbox',{name:/^Select link /})).toHaveCount(0);
 await capture(page,'default',info.project.name);
 await page.getByRole('button',{name:'Select links',exact:true}).click();
 await show(page,'Links');await expect(links(page).getByRole('checkbox',{name:'Select link Family photos',exact:true})).toBeVisible();await show(page,'Links');await expect(links(page).getByRole('checkbox',{name:'Select link Other photos',exact:true})).toBeVisible();
 await show(page,'Links');const first=await links(page).locator('.share-row').first().boundingBox();expect(first!.y).toBeLessThan(450);
 await show(page,'Links');const revoke=await links(page).getByRole('button',{name:'Revoke',exact:true}).first().boundingBox();expect(revoke!.height).toBeGreaterThanOrEqual(44);
 expect(await page.evaluate(()=>document.body.scrollWidth<=innerWidth)).toBe(true);
 await show(page,'Links');await links(page).getByRole('checkbox',{name:'Select link Family photos',exact:true}).check();await expect(page.getByRole('button',{name:'Revoke selected',exact:true})).toBeVisible();
 await expect(links(page).getByRole('checkbox',{name:'Select all loaded links',exact:true})).toHaveJSProperty('indeterminate',true);
 await show(page,'Links');await links(page).getByRole('checkbox',{name:'Select all loaded links',exact:true}).check();await expect(page.getByText('2 selected', {exact:true})).toBeVisible();await capture(page,'selected',info.project.name);
 await page.getByRole('button',{name:'Clear selection',exact:true}).click();await show(page,'Links');await expect(links(page).getByRole('checkbox',{name:'Select link Family photos',exact:true})).not.toBeChecked();
 await page.keyboard.press('Escape');
 await expect(page.getByRole('button',{name:'Select links',exact:true})).toBeFocused();
 await expect(links(page).getByRole('checkbox',{name:/^Select link /})).toHaveCount(0);
});
test('members can enter and leave selection from the toolbar across screen sizes',async({page,app},info)=>{
 await page.addInitScript(()=>localStorage.setItem('openbacky.theme','ink'));
 await mock(page,[{...link(),expires:0}],[],'MEMBER');await page.goto(app.url+'/shares');
 await expect(page.getByRole('checkbox',{name:'All household links'})).toHaveCount(0);
 const select=page.getByRole('button',{name:'Select links',exact:true});
 for(const width of [320,768,1100]){
   await page.setViewportSize({width,height:800});
   await expect(select).toBeVisible();await expect(page.getByRole('button',{name:'View options',exact:true})).toBeVisible();
   await select.click();await expect(links(page).getByRole('checkbox',{name:'Select all loaded links'})).toBeVisible();
   await links(page).getByRole('checkbox',{name:'Select link Family photos'}).check();
   expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
   await page.getByRole('button',{name:'Done selecting links',exact:true}).click();
   await expect(page.getByRole('region',{name:'Selected link actions'})).toHaveCount(0);
 }
 await expect(page.locator('html')).toHaveAttribute('data-theme','ink');await capture(page,'member-ink',info.project.name);
});
test('individual public and private revocations require confirmation and lock while pending',async({page,app})=>{
 await mock(page,[link()],[recipient()]);let deleted:string[]=[],release:any;let gate=new Promise<void>(r=>release=r);
 await page.route('**/api/shares/link-a',async route=>{deleted.push('link');await gate;await route.fulfill({json:{ok:true}});});
 await page.route('**/api/recipient-shares/private-a',async route=>{deleted.push('private');await route.fulfill({json:{ok:true}});});
 await page.goto(app.url+'/shares');
 page.once('dialog',d=>d.dismiss());await show(page,'Links');await links(page).getByRole('button',{name:'Revoke',exact:true}).click();expect(deleted).toEqual([]);
 page.once('dialog',d=>{expect(d.message()).toContain('Family photos');return d.accept();});await show(page,'Links');await links(page).getByRole('button',{name:'Revoke',exact:true}).click();await expect.poll(()=>deleted).toEqual(['link']);await show(page,'Links');await expect(links(page).getByRole('button',{name:'Revoke',exact:true})).toBeDisabled();release();await show(page,'Links');await expect(links(page).locator('.share-row')).toHaveCount(0);
 page.once('dialog',d=>d.dismiss());await show(page,'People');await people(page).getByRole('button',{name:'Revoke',exact:true}).click();expect(deleted).toEqual(['link']);
 page.once('dialog',d=>{expect(d.message()).toContain('Alex');return d.accept();});await show(page,'People');await people(page).getByRole('button',{name:'Revoke',exact:true}).click();await show(page,'People');await expect(people(page).locator('.share-row')).toHaveCount(0);expect(deleted).toEqual(['link','private']);
});
test('bulk revoke keeps failed links selected and preserves pagination',async({page,app})=>{
 await mock(page);await page.route('**/api/shares?*',route=>route.fulfill({json:{shares:[link(),link('link-b','Other photos')],nextCursor:'page-2'}}));
 await page.route('**/api/shares/link-a',route=>route.fulfill({json:{ok:true}}));await page.route('**/api/shares/link-b',route=>route.fulfill({status:503,json:{error:'Synthetic revoke failure'}}));await page.goto(app.url+'/shares');await page.getByRole('button',{name:'Select links',exact:true}).click();await links(page).getByRole('checkbox',{name:'Select all loaded links'}).check();
 page.once('dialog',d=>d.accept());await page.getByRole('button',{name:'Revoke selected',exact:true}).click();await show(page,'Links');await expect(links(page).locator('.share-row')).toHaveCount(1);await show(page,'Links');await expect(links(page).getByRole('checkbox',{name:'Select link Other photos'})).toBeChecked();await expect(page.getByRole('alert')).toContainText('Synthetic revoke failure');await expect(page.getByRole('button',{name:'Load more links',exact:true})).toBeEnabled();
});
test('both lists paginate independently with in-flight locking and deduplication',async({page,app})=>{
 await mock(page);let calls=0,release:any;const gate=new Promise<void>(r=>release=r);let errors:string[]=[];page.on('pageerror',e=>errors.push(e.message));
 await page.route('**/api/shares?*',async route=>{const cursor=new URL(route.request().url()).searchParams.get('cursor');if(cursor){calls++;await gate;}await route.fulfill({json:{shares:cursor?[link(),link('link-b','Second page')]:[link()],nextCursor:cursor?null:'page-2'}});});
 await page.route('**/api/recipient-shares?*',route=>{const cursor=new URL(route.request().url()).searchParams.get('cursor');return route.fulfill({json:{shares:[recipient(cursor?'private-b':'private-a')],nextCursor:cursor?null:'people-2'}});});
 await page.goto(app.url+'/shares');const more=page.getByRole('button',{name:'Load more links',exact:true});await more.click();await show(page,'Links');await expect(links(page).locator('.panel-footer button')).toBeDisabled();await expect.poll(()=>calls).toBe(1);release();await show(page,'Links');await expect(links(page).locator('.share-row')).toHaveCount(2);expect(errors).toEqual([]);
 await show(page,'People');await page.getByRole('button',{name:'Load more private shares',exact:true}).click();await show(page,'People');await expect(people(page).locator('.share-row')).toHaveCount(2);
});
test('late pagination response cannot contaminate new filters or replace their cursor',async({page,app})=>{
 await mock(page);let release:any,started=false,finished=false;const gate=new Promise<void>(r=>release=r);
 await page.route('**/api/shares?*',async route=>{const u=new URL(route.request().url());if(u.searchParams.get('cursor')==='old-page'){started=true;await gate;await route.fulfill({json:{shares:[link('old','Excluded old item')],nextCursor:'old-next'}});finished=true;return;}await route.fulfill({json:{shares:[link()],nextCursor:u.searchParams.has('filterName')?'new-page':'old-page'}});});
 await page.goto(app.url+'/shares');await page.getByRole('button',{name:'Load more links',exact:true}).click();await expect.poll(()=>started).toBe(true);await page.getByRole('button',{name:'View options'}).click();await page.getByRole('searchbox',{name:'Filter by name'}).fill('Family');await page.getByRole('button',{name:'Show results'}).click();await expect(page).toHaveURL(/filterName=Family/);await show(page,'Links');await expect(links(page)).toHaveAttribute('aria-busy','false');release();await expect.poll(()=>finished).toBe(true);await show(page,'Links');await expect(links(page).locator('.share-row')).toHaveCount(1);await show(page,'Links');await expect(links(page)).not.toContainText('Excluded old item');
 let next='';await page.route('**/api/shares?*',route=>{next=new URL(route.request().url()).searchParams.get('cursor')||'';return route.fulfill({json:{shares:[],nextCursor:null}});});await page.getByRole('button',{name:'Load more links',exact:true}).click();await expect.poll(()=>next).toBe('new-page');
});
test('fetch failures are independent, show no false emptiness and retain cursors for retry',async({page,app})=>{
 await mock(page,[],[recipient()]);let fail=true,moreFail=true;
 await page.route('**/api/shares?*',route=>{const cursor=new URL(route.request().url()).searchParams.has('cursor');if(fail||cursor&&moreFail)return route.fulfill({status:503,json:{error:'Synthetic link-list failure'}});return route.fulfill({json:{shares:[link(cursor?'link-b':'link-a')],nextCursor:cursor?null:'page-2'}});});
 await page.goto(app.url+'/shares');await show(page,'Links');await expect(links(page).getByRole('alert')).toContainText('Couldn’t load shared links.');await show(page,'Links');await expect(links(page).getByRole('heading',{name:'No shared links yet.'})).toHaveCount(0);await show(page,'People');await expect(people(page).locator('.share-row')).toHaveCount(1);fail=false;await show(page,'Links');await links(page).getByRole('button',{name:'Try again'}).click();await show(page,'Links');await expect(links(page).locator('.share-row')).toHaveCount(1);
 await page.getByRole('button',{name:'Load more links',exact:true}).click();await show(page,'Links');await expect(links(page).getByRole('alert')).toContainText('Couldn’t load more links.');moreFail=false;await show(page,'Links');await links(page).getByRole('button',{name:'Try again'}).click();await show(page,'Links');await expect(links(page).locator('.share-row')).toHaveCount(2);
});
test('a private-list failure leaves public links usable and avoids false private emptiness',async({page,app})=>{
 await mock(page);await page.route('**/api/recipient-shares?*',route=>route.fulfill({status:503,json:{error:'Synthetic private failure'}}));await page.goto(app.url+'/shares');await show(page,'Links');await expect(links(page).locator('.share-row')).toHaveCount(1);await show(page,'People');await expect(people(page).getByRole('alert')).toContainText('Couldn’t load private shares.');await expect(page.getByRole('heading',{name:'No private shares yet.'})).toHaveCount(0);
});
test('expiry and restrictions show precise truthful access and update at the deadline',async({page,app},info)=>{
 await page.clock.install({time:now});await mock(page,[{...link(),expires:now+60000,owner:'other',owner_display_name:'Household member',owner_username:'member.one'}],[{...recipient(),expires_at:now+60000}, {...recipient('expired'),expires_at:now-1000,allow_download:0,person:{username:'alex.two',display_name:'Alex'}}]);await page.goto(app.url+'/shares?all=1');
 await show(page,'Links');await expect(links(page)).toContainText('Password protected');await show(page,'Links');await expect(links(page)).toContainText('Downloads & copies off');await show(page,'Links');await expect(links(page)).toContainText('Household member · @member.one');
 await show(page,'People');await expect(people(page)).toContainText('Contribute');await show(page,'People');await expect(people(page)).toContainText('@alex.two');await show(page,'People');await expect(people(page).locator('.share-row').last().locator('.badge')).toContainText('Expired');await show(page,'Links');await expect(links(page).locator('.badge')).toHaveText(/Expires.*\d+:\d+/);
 await page.clock.fastForward(60001);await show(page,'Links');await expect(links(page).locator('.badge')).toContainText('Expired');await show(page,'People');await expect(people(page).locator('.share-row').first().locator('.badge')).toContainText('Expired');await capture(page,'access',info.project.name);
});
test('album link rows show previews, updated dates and distinct expired titles',async({page,app},info)=>{
 const guest={...link('guest-upload:album-a','Family picnic'),kind:'album',album_id:'album-a',link_type:'guest-upload',protected:false,created:now-30*86400000,updated:now};
 const expired={...link('past','Summer weekend'),kind:'album',album_id:'album-b',protected:false,created:now-7*86400000,expires:now-3600000};
 await page.emulateMedia({colorScheme:info.project.name==='chromium'?'dark':'light'});
 await mock(page,[guest,expired]);
 const files=Array.from({length:6},(_,i)=>({id:String(i),name:'Picture '+i+'.png',size:1024,mime:'image/png'}));
 await page.route('**/api/shares/*/files?*',route=>route.fulfill({json:{files,total:files.length,nextCursor:null}}));
 await page.route('**/api/albums/*/items/*/thumbnail*',route=>route.fulfill({contentType:'image/png',body:readFileSync('static/icon-192.png')}));
 const listing=page.waitForRequest(r=>new URL(r.url()).pathname==='/api/shares');
 await page.goto(app.url+'/shares');
 const rows=links(page).locator('.share-row'),active=rows.filter({hasText:guest.name}),old=rows.filter({hasText:expired.name});
 await expect(old.getByText('+2 more')).toBeVisible();
 if(process.env.SHARED_UPLOAD_LINK_EVIDENCE)await links(page).screenshot({path:join(process.env.SHARED_UPLOAD_LINK_EVIDENCE,'dates-'+info.project.name+'.png'),animations:'disabled'});
 expect(new URL((await listing).url()).searchParams.get('sort')).toBe('updated');
 await expect(active.getByText('+2 more')).toBeVisible();
 await expect(active.locator('.sample')).toHaveCount(4);
 await expect(active.locator('time')).toHaveAttribute('datetime',new Date(now).toISOString());
 await expect(active.locator('.metadata')).toContainText('Updated');
 const color=row=>row.locator('.item-name').evaluate(el=>getComputedStyle(el).color);
 expect(await color(old)).not.toBe(await color(active));
 await expect(old.getByText(/Expired/)).toBeVisible();
 await active.getByRole('button',{name:'View files in Family picnic'}).click();
 await expect(page.getByText('Picture 5.png')).toBeVisible();
});

test('an expiring guest upload link preserves loaded pages and unrelated selections',async({page,app})=>{
 await page.clock.install({time:now});
 const guest={...link('guest-upload:fixture','Camera album'),kind:'album',link_type:'guest-upload',expires:now+60000};
 await mock(page);
 await page.route('**/api/shares?*',route=>{
   const more=new URL(route.request().url()).searchParams.has('cursor');
   return route.fulfill({json:{shares:more?[link('later','Second page')]:[guest],nextCursor:more?null:'page-two'}});
 });
 await page.goto(app.url+'/shares');await page.getByRole('button',{name:'Load more links'}).click();
 await page.getByRole('button',{name:'Select links',exact:true}).click();
 const keep=links(page).getByRole('checkbox',{name:'Select link Second page'});
 await keep.check();await page.clock.fastForward(60001);
 await expect(links(page).getByText('Camera album')).toHaveCount(0);
 await expect(keep).toBeChecked();
});
test('share filters sorting grouping and household scope survive reload and browser history',async({page,app})=>{
 // The sort and grouping summary lives in the View options header.
 const summary=async(text:string)=>{await page.getByRole('button',{name:'View options',exact:true}).click();const panel=page.getByRole('dialog',{name:'View options'});await expect(panel.getByText(text,{exact:true})).toBeVisible();await panel.getByRole('button',{name:'Close view options'}).click();await expect(panel).toHaveCount(0);};
 await mock(page);await page.goto(app.url+'/shares');await summary('Last updated, newest first');await page.getByRole('button',{name:'View options'}).click();await page.getByRole('button',{name:'Month',exact:true}).click();await chooseSort(page.getByRole('dialog',{name:'View options'}),'Date created','Oldest first');await page.getByRole('searchbox',{name:'Filter by name'}).fill('Family');await page.getByRole('button',{name:'Show results'}).click();await show(page,'Links');await links(page).getByRole('checkbox',{name:'All household links'}).check();await expect(page).toHaveURL(/all=1/);const saved=page.url();await expect(page.getByRole('button',{name:'Remove name filter'})).toBeVisible();await summary('Date created, oldest first · By month');await page.reload();await expect(page).toHaveURL(saved);await expect(page.getByRole('button',{name:'Remove name filter'})).toBeVisible();await show(page,'Links');await expect(links(page).getByRole('checkbox',{name:'All household links'})).toBeChecked();
 await page.goto(app.url+'/shares?sort=name&direction=asc');await summary('Name, A–Z');await page.goBack();await expect(page.getByRole('button',{name:'Remove name filter'})).toBeVisible();
});
test('real API private shares beyond the first hundred remain reachable',async({page,app})=>{
 const headers={'X-Openbacky':'1'};expect((await page.request.post(app.url+'/api/auth/setup',{headers,data:{email:'audit-owner@example.test',password:'synthetic-audit-password',setupToken:'browser-setup-long-enough-key'}})).ok()).toBe(true);
 const person=await(await page.request.post(app.url+'/api/users',{headers,data:{email:'audit-recipient@example.test',username:'audit.recipient',displayName:'Audit recipient'}})).json();
 for(let i=0;i<101;i++){const collection=await(await page.request.post(app.url+'/api/albums',{headers,data:{title:'Synthetic audit album '+i}})).json();expect((await page.request.post(app.url+'/api/recipient-shares',{headers,data:{albumId:collection.album.id,recipientId:person.id,permission:'VIEW',hours:0}})).ok()).toBe(true);}
 await page.goto(app.url+'/shares');await show(page,'People');await expect(people(page).locator('.share-row')).toHaveCount(100);await show(page,'People');await expect(people(page).getByRole('heading',{name:'Shared with people 100+'})).toBeVisible();await show(page,'People');await page.getByRole('button',{name:'Load more private shares',exact:true}).click();await show(page,'People');await expect(people(page).locator('.share-row')).toHaveCount(101);await expect(page.getByRole('button',{name:'Load more private shares',exact:true})).toHaveCount(0);
});

test('narrow mobile rows keep long names restrictions and actions within the viewport',async({page,app},info)=>{
 await page.setViewportSize({width:320,height:740});await mock(page,[{...link('long','UnbrokenFileName'.repeat(12)),owner:'other',owner_display_name:'HouseholdMember'.repeat(8),owner_username:'other.member'}],[{...recipient(),person:{display_name:'UnbrokenDisplayName'.repeat(8),username:'long.account'}}]);await page.goto(app.url+'/shares?all=1&group=month');await show(page,'Links');await expect(links(page).locator('.share-row')).toHaveCount(1);await show(page,'People');await expect(people(page).locator('.share-row')).toHaveCount(1);await show(page,'Links');await page.getByRole('button',{name:'Select links',exact:true}).click();await links(page).getByRole('checkbox',{name:/Select link UnbrokenFileName/}).check();expect(await page.evaluate(()=>document.body.scrollWidth<=innerWidth)).toBe(true);
 for(const section of ['Links','People'] as const){await show(page,section);for(const row of await page.locator('.share-row:visible').all()){expect(await row.evaluate(n=>n.scrollWidth<=n.clientWidth)).toBe(true);const action=await row.getByRole('button',{name:'Revoke',exact:true}).boundingBox();expect(action!.width).toBeGreaterThanOrEqual(44);expect(action!.height).toBeGreaterThanOrEqual(44);}}
 await show(page,'Links');await links(page).scrollIntoViewIfNeeded();await capture(page,'narrow-mobile',info.project.name);
});


test('filter refresh waits for revocation and reads the completed mutation',async({page,app})=>{
 await mock(page);let release:any,started=false,deleted=false,filteredReads=0;const gate=new Promise<void>(r=>release=r);
 await page.route('**/api/shares/link-a',async route=>{started=true;await gate;deleted=true;await route.fulfill({json:{ok:true}});});
 await page.route('**/api/shares?*',route=>{if(new URL(route.request().url()).searchParams.has('filterName'))filteredReads++;return route.fulfill({json:{shares:deleted?[]:[link()],nextCursor:null}});});
 await page.goto(app.url+'/shares');page.once('dialog',d=>d.accept());await show(page,'Links');await links(page).getByRole('button',{name:'Revoke',exact:true}).click();await expect.poll(()=>started).toBe(true);
 await page.getByRole('button',{name:'View options'}).click();await page.getByRole('searchbox',{name:'Filter by name'}).fill('Family');await page.getByRole('button',{name:'Show results'}).click();await expect(page).toHaveURL(/filterName=Family/);expect(filteredReads).toBe(0);
 release();await expect.poll(()=>filteredReads).toBe(1);await show(page,'Links');await expect(links(page)).toHaveAttribute('aria-busy','false');await show(page,'Links');await expect(links(page).locator('.share-row')).toHaveCount(0);
});
for(const mutation of ['revoke','permission'])test(`reconnect refresh waits for private ${mutation} completion`,async({page,app})=>{
 const grant={...recipient(),type:'folder',permission:'VIEW'};await mock(page,[],[grant]);let release:any,started=false,completed=false,reads=0;const gate=new Promise<void>(r=>release=r);
 await page.route('**/api/recipient-shares/private-a',async route=>{started=true;await gate;completed=true;await route.fulfill({json:{ok:true}});});
 await page.route('**/api/recipient-shares?*',route=>{reads++;return route.fulfill({json:{shares:completed?(mutation==='revoke'?[]:[{...grant,permission:'CONTRIBUTE'}]):[grant],nextCursor:null}});});
 await page.goto(app.url+'/shares');await show(page,'People');await expect(people(page).locator('.share-row')).toHaveCount(1);
 if(mutation==='revoke'){page.once('dialog',d=>d.accept());await show(page,'People');await people(page).getByRole('button',{name:'Revoke',exact:true}).click();}
 else{await show(page,'People');await people(page).getByLabel('Access for alex',{exact:true}).click();await page.getByRole('option',{name:'Contribute',exact:true}).click();}
 await expect.poll(()=>started).toBe(true);await page.evaluate(()=>window.dispatchEvent(new Event('online')));expect(reads).toBe(1);
 release();await expect.poll(()=>reads).toBe(2);await show(page,'People');await expect(people(page)).toHaveAttribute('aria-busy','false');await show(page,'People');await expect(people(page).locator('.share-row')).toHaveCount(mutation==='revoke'?0:1);if(mutation==='permission')await expect(people(page)).toContainText('Contribute');
});
