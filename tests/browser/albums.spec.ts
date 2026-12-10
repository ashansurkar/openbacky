import { test as base, expect } from '@playwright/test';
import {chooseSort} from './collection-controls';
import { spawn, type ChildProcess } from 'node:child_process';
import { mkdtempSync, rmSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// Every test owns its API, database and browser context. No existing app is reused.
const test = base.extend<{ app: { url: string } }>({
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
    try { await start(); await use({ url }); }
    finally { await stop(); rmSync(directory, { recursive: true, force: true }); }
  },
});

test.use({serviceWorkers:'block'});

async function setup(page, app) {
  await page.route('**/api/albums/*/uploaders',route=>route.fulfill({json:{uploaders:[]}}));
  await page.goto(app.url);
  await expect(page.locator('img.brand-whale')).toBeVisible();
  expect(await page.locator('img.brand-whale').evaluate(image => (image as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
  await expect(page.locator('link[rel="apple-touch-icon"]')).toHaveAttribute('href', /\/icons\/web\/apple-touch-icon\.png\?v=ink$/);
  await page.getByLabel('Setup key').fill('browser-setup-long-enough-key');
  await page.getByLabel('Email', { exact: true }).fill('browser@example.com');
  await page.getByLabel('Password', { exact: true }).fill('browser-test-password');
  await page.getByRole('button', { name: 'Create your space' }).click();
  await expect(page.locator('.library-page-header').getByRole('heading', { name: 'Photos', exact: true })).toBeVisible();
}


const id='11111111-1111-4111-8111-111111111111',secondId='22222222-2222-4222-8222-222222222222';
const album={id,owner:'fixture-owner',title:'Summer memories',created:Date.now(),permission:'OWNER',allow_download:true};
const photo=(id:string,name=id+'.jpg')=>({id,owner:'fixture-owner',name,size:100,kind:'file',mime:'image/jpeg',preview_kind:'image',created:Date.now(),media_width:40,media_height:30});
async function capture(page,name){await expect(page.locator('.view-options-sheet')).toHaveCount(0);await page.screenshot({path:'factory/evidence/albums-audit-1009a/after/'+name+'.png'});}
async function list(page,items=[album,{...album,id:secondId,title:'Winter memories'}]){await page.route('**/api/albums?*',route=>route.fulfill({json:{albums:items,nextCursor:null}}));}
async function detail(page,value=album,items=[photo('photo')]){await page.route('**/api/albums/'+id+'?*',route=>route.fulfill({json:{album:value,entries:items,contributors:[],nextCursor:null}}));}

test('Albums selection starts without grouping and cover controls have accessible names',async({page,app})=>{
 await setup(page,app);await list(page);await page.goto(app.url+'/albums');await expect(page.getByRole('button',{name:'Open album Summer memories'})).toBeVisible();
 await page.getByRole('button',{name:'Select albums',exact:true}).click();await page.getByRole('checkbox',{name:'Select album Summer memories'}).check();await expect(page.getByRole('region',{name:'Selected album actions'})).toContainText('1 selected');await expect(page.getByRole('button',{name:'Select album Winter memories',exact:true})).toBeVisible();
 await capture(page,'01-default-selection-desktop');await page.setViewportSize({width:390,height:844});await capture(page,'02-default-selection-mobile');
 await page.getByRole('button',{name:'Done',exact:true}).click();await expect(page.getByRole('region',{name:'Selected album actions'})).toHaveCount(0);await expect(page.getByRole('checkbox',{name:'Select album Summer memories'})).toHaveCount(0);
});

test('Albums keeps loaded cards and cursor when pagination fails',async({page,app})=>{
 await setup(page,app);let fail=true,requests:string[]=[];
 await page.route('**/api/albums?*',route=>{const url=new URL(route.request().url());requests.push(url.search);return url.searchParams.has('cursor')?(fail?route.fulfill({status:503,json:{error:'Temporary outage'}}):route.fulfill({json:{albums:[{...album,id:secondId,title:'Winter memories'}],nextCursor:null}})):route.fulfill({json:{albums:[album],nextCursor:'page-two'}});});
 await page.goto(app.url+'/albums');await page.getByRole('button',{name:'Load more albums'}).click();await expect(page.getByRole('alert')).toContainText('Temporary outage');await expect(page.getByRole('button',{name:'Open album Summer memories'})).toBeVisible();await capture(page,'03-pagination-error');
 fail=false;await page.getByRole('button',{name:'Retry loading more'}).click();await expect(page.locator('.album-grid article')).toHaveCount(2);expect(requests.at(-1)).toContain('cursor=page-two');await expect(page.getByRole('alert')).toHaveCount(0);
});

test('Archived and viewer Albums expose only usable actions on mobile and desktop',async({page,app})=>{
 await setup(page,app);let archived=true;await list(page);
 await page.route('**/api/albums/'+id+'?*',route=>route.fulfill({json:{album:{...album,archived:archived?1:0},entries:[],contributors:[],nextCursor:null}}));
 await page.route('**/api/albums/'+id,route=>{archived=route.request().postDataJSON().archived;return route.fulfill({json:{album:{...album,archived:0}}});});
 await page.goto(app.url+'/albums/'+id);await expect(page.getByText('This album is archived. Restore it to add or remove media.')).toBeVisible();await expect(page.getByRole('button',{name:'Add from your library'})).toHaveCount(0);await page.setViewportSize({width:390,height:844});await expect(page.getByRole('button',{name:'Add media',exact:true})).toHaveCount(0);await capture(page,'04-archived-mobile');
 await page.getByRole('button',{name:'Restore album',exact:true}).click();await expect(page).toHaveURL(/\/albums$/);await page.getByRole('button',{name:'Open album Summer memories'}).click();await expect(page.getByRole('button',{name:'Add media',exact:true})).toBeVisible();
 await detail(page,{...album,owner:'another-person',permission:'VIEW'},[]);await page.reload();await expect(page.getByRole('button',{name:'More album actions'})).toHaveCount(0);await expect(page.getByRole('button',{name:'Add media',exact:true})).toHaveCount(0);await page.setViewportSize({width:1280,height:800});await expect(page.getByRole('button',{name:'More album actions'})).toHaveCount(0);
});

test('Albums Library picker searches through the API and retries errors without showing false emptiness',async({page,app})=>{
 await setup(page,app);await detail(page);let queries:string[]=[],fail=false;
 await page.route('**/api/albums/'+id+'/candidates?*',route=>{const url=new URL(route.request().url()),query=url.searchParams.get('filterName')||'';queries.push(query);return fail?route.fulfill({status:503,json:{error:'Search unavailable'}}):route.fulfill({json:{entries:query==='holiday'?[photo('match','holiday-beach.jpg')]:query?[ ]:[photo('candidate')],nextCursor:query?null:'candidate-page-two'}});});
 await page.goto(app.url+'/albums/'+id);await page.getByRole('button',{name:'Add media',exact:true}).click();await page.getByRole('button',{name:/From your library/}).click();const dialog=page.getByRole('region',{name:/^Add photos to /});await expect(dialog.getByRole('button',{name:/candidate.jpg/})).toBeVisible();
 await dialog.getByRole('searchbox',{name:'Search available media'}).fill('holiday');await expect(dialog.getByRole('button',{name:/holiday-beach.jpg/})).toBeVisible();expect(queries.at(-1)).toBe('holiday');await expect(dialog.getByRole('button',{name:'Load more photos'})).toHaveCount(0);await capture(page,'05-search-api-desktop');await page.setViewportSize({width:390,height:844});await capture(page,'06-search-api-mobile');
 fail=true;await dialog.getByRole('searchbox',{name:'Search available media'}).fill('missing');await expect(dialog.getByRole('alert')).toContainText('Search unavailable');await expect(dialog.getByText('No photos match. Try another search or chip.')).toHaveCount(0);fail=false;await dialog.getByRole('button',{name:'Try again'}).click();await expect(dialog.getByText('No photos match. Try another search or chip.')).toBeVisible();await expect(dialog.getByRole('alert')).toHaveCount(0);
});

test('Albums Library picker ignores a stale search response',async({page,app})=>{
 await setup(page,app);await detail(page);let release:()=>void=()=>{},slowStarted:()=>void=()=>{};const started=new Promise<void>(resolve=>slowStarted=resolve),pending=new Promise<void>(resolve=>release=resolve);
 await page.route('**/api/albums/'+id+'/candidates?*',async route=>{const query=new URL(route.request().url()).searchParams.get('filterName');if(query==='old'){slowStarted();await pending;}return route.fulfill({json:{entries:[photo(query||'initial')],nextCursor:null}});});
 await page.goto(app.url+'/albums/'+id);await page.getByRole('button',{name:'Add media',exact:true}).click();await page.getByRole('button',{name:/From your library/}).click();const dialog=page.getByRole('region',{name:/^Add photos to /}),input=dialog.getByRole('searchbox',{name:'Search available media'});await input.fill('old');await started;await input.fill('new');await expect(dialog.getByRole('button',{name:/new.jpg/})).toBeVisible();const oldResponse=page.waitForResponse(response=>response.url().includes('filterName=old'));release();await oldResponse;await expect(dialog.getByRole('button',{name:/old.jpg/})).toHaveCount(0);await expect(dialog.getByRole('button',{name:/new.jpg/})).toBeVisible();
});

test('Albums preserves list and detail controls on Back, reload and history navigation',async({page,app})=>{
 await setup(page,app);
 await page.route('**/api/albums?*',route=>route.fulfill({json:{albums:new URL(route.request().url()).searchParams.has('filterName')?[album]:[album,{...album,id:secondId,title:'Winter memories'}],nextCursor:null}}));await detail(page);
 await page.goto(app.url+'/albums');await page.getByRole('button',{name:'View options',exact:true}).click();let panel=page.getByRole('dialog',{name:'View options'});await chooseSort(panel,'Name','A–Z');await panel.getByRole('searchbox',{name:'Filter by name'}).fill('Summer');await panel.getByRole('button',{name:'Show results'}).click();await expect(page).toHaveURL(/filterName=Summer/);await expect(page.locator('.album-grid article')).toHaveCount(1);const saved=page.url();
 await page.getByRole('button',{name:'Open album Summer memories'}).click();await expect(page).toHaveURL(/list.filterName=Summer/);await page.getByRole('button',{name:'View options',exact:true}).click();panel=page.getByRole('dialog',{name:'View options'});await panel.getByRole('button',{name:'Month',exact:true}).click();await panel.getByRole('button',{name:'Favourites',exact:true}).click();await panel.getByRole('button',{name:'Show results'}).click();await expect(page).toHaveURL(/favourite=1/);await page.reload();await page.getByRole('button',{name:'View options'}).click();panel=page.getByRole('dialog',{name:'View options'});await expect(panel.getByRole('button',{name:'Month',exact:true})).toHaveAttribute('aria-pressed','true');await expect(panel.getByRole('button',{name:'Favourites',exact:true})).toHaveAttribute('aria-pressed','true');await panel.getByRole('button',{name:'Show results'}).click();
 await page.getByRole('button',{name:'All albums',exact:true}).click();await expect(page).toHaveURL(saved);await expect(page.locator('.album-grid article')).toHaveCount(1);await page.reload();await expect(page).toHaveURL(saved);await expect(page.locator('.album-grid article')).toHaveCount(1);await page.goBack();await expect(page).toHaveURL(/\/albums\/.*favourite=1/);await page.getByRole('button',{name:'All albums',exact:true}).click();await expect(page).toHaveURL(saved);await capture(page,'07-return-preserves-filter');
});

test('album card titles use natural height and metadata follows from the start',async({page,app},info)=>{
 const evidence='factory/evidence/album-natural-titles-1109a';mkdirSync(evidence,{recursive:true});
 await setup(page,app);await list(page,Array.from({length:8},(_,i)=>({...album,id:i?crypto.randomUUID():id,title:i%2?'Family holidays and favourite moments from our travels together around the world':'Summer',item_count:i+1,permission:i%2?'VIEW':'OWNER',shared_by:i%2?'Alex with a long display name':undefined})));await page.goto(app.url+'/albums');await expect(page.locator('.albums-home article')).toHaveCount(8);
 for(const width of [320,390,768,1280]){
  await page.setViewportSize({width,height:844});expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  const sizes=await page.locator('.album-grid article').evaluateAll(nodes=>nodes.map(node=>{
   const title=node.querySelector<HTMLElement>('.album-name')!,t=title.getBoundingClientRect(),m=node.querySelector('.album-card-meta>span:not(.album-shared-by)')!.getBoundingClientRect(),c=node.querySelector('.album-cover')!.getBoundingClientRect(),badge=node.querySelector('.album-shared-by')?.getBoundingClientRect();
   return{text:title.textContent,height:t.height,lineHeight:parseFloat(getComputedStyle(title).lineHeight),titleGap:t.top-c.bottom,metaGap:m.top-t.bottom,left:t.left-m.left,clipped:title.scrollHeight>title.clientHeight,badgeGap:badge?badge.top-m.bottom:null,badgeLeft:badge?badge.left-m.left:null};
  }));
  // Phase 6 cards inset the text from the cover (10px under it, 2px between lines, the sharer 6px lower);
  // the title, count and sharer share one left edge.
  for(const size of sizes){expect(Math.abs(size.left)).toBeLessThan(1);expect(size.titleGap).toBeCloseTo(10,0);expect(size.metaGap).toBeCloseTo(2,0);expect(size.clipped).toBe(false);if(size.badgeGap!==null){expect(size.badgeGap).toBeCloseTo(6,0);expect(Math.abs(size.badgeLeft!)).toBeLessThan(1);}}
  // The three most recent albums lead the page, so find a short and a long title among the rest.
  const short=sizes.find(size=>size.text==='Summer')!,long=sizes.find(size=>size.text!=='Summer')!;
  expect(short.height).toBeCloseTo(short.lineHeight,0);expect(long.height).toBeGreaterThan(short.height);if(width<720)expect(long.height).toBeGreaterThan(long.lineHeight*2);
  await page.screenshot({path:evidence+'/after-'+width+'-'+info.project.name+'.png'});
 }
});
