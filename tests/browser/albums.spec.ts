import { test as base, expect } from '@playwright/test';
import {chooseSort,openFilter} from './collection-controls';
import { spawn, type ChildProcess } from 'node:child_process';
import { mkdtempSync, rmSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp from 'sharp';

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

test('Album tiles show the owner’s stars beside your own, named after the owner',async({page,app})=>{
 await setup(page,app);
 await page.route('**/api/albums/'+id+'?*',route=>route.fulfill({json:{album:{...album,permission:'VIEW'},entries:[{...photo('theirs','theirs.jpg'),owner_favourite:true},{...photo('both','both.jpg'),favourite:true,owner_favourite:true},photo('plain','plain.jpg')],contributors:[{id:'fixture-owner',display_name:'Sam Rivers',username:'sam',avatar_version:0}],nextCursor:null}}));
 await page.goto(app.url+'/albums/'+id);
 const card=(name:string)=>page.locator('.media-card').filter({has:page.getByRole('button',{name:new RegExp('^Preview '+name.replace('.','\\.'))})});
 await expect(card('theirs.jpg').locator('.tile-star.owner-star')).toBeVisible();await expect(card('theirs.jpg').locator('[hidden]')).toHaveText(/Favourite of Sam Rivers/);
 await expect(card('both.jpg').locator('.tile-star:not(.owner-star)')).toBeVisible();await expect(card('both.jpg').locator('.owner-star')).toHaveCount(0);
 await expect(card('plain.jpg').locator('.tile-star')).toHaveCount(0);
 // The viewer shows the owner's star too, outlined, and named for screen readers.
 await page.getByRole('button',{name:/^Preview theirs\.jpg/}).click();let star=page.locator('.media-viewer .viewer-favourite');
 await expect(star).toHaveClass(/owner-starred/);await page.waitForTimeout(800);await page.screenshot({path:test.info().outputPath('viewer-owner-star.png')});await expect(star).toHaveAttribute('aria-label','Add to favourites. Favourite of Sam Rivers');await expect(star).toHaveAttribute('aria-pressed','false');
 await page.keyboard.press('ArrowRight');await expect(star).toHaveClass(/chosen/);await expect(star).not.toHaveClass(/owner-starred/);
 await page.keyboard.press('ArrowRight');await expect(star).not.toHaveClass(/owner-starred|chosen/);await page.keyboard.press('Escape');
 await page.setViewportSize({width:390,height:844});await page.screenshot({path:test.info().outputPath('owner-star-tiles.png')});
});

test('Album View options filters by date taken in local days and keeps it on reload',async({page,app})=>{
 await setup(page,app);const requests:URLSearchParams[]=[];
 await page.route('**/api/albums/'+id+'?*',route=>{requests.push(new URL(route.request().url()).searchParams);return route.fulfill({json:{album,entries:[photo('photo')],contributors:[],nextCursor:null}});});
 await page.goto(app.url+'/albums/'+id);await page.getByRole('button',{name:'View options',exact:true}).click();let panel=page.getByRole('dialog',{name:'View options'});
 await expect(panel.locator('summary',{hasText:'Date taken'})).toContainText('Any time');await expect(panel.locator('summary',{hasText:'Date added'})).toBeVisible();
 await openFilter(panel,'Date taken');const taken=panel.getByRole('group',{name:'Date taken'});await taken.getByLabel('From').fill('2024-06-01');await taken.getByLabel('To').fill('2024-06-30');
 await panel.getByRole('button',{name:'Show results'}).click();await expect(page).toHaveURL(/takenFrom=2024-06-01/);await expect(page).toHaveURL(/takenTo=2024-06-30/);
 const sent=requests.at(-1)!;expect(sent.get('takenFrom')).toBe('2024-06-01');expect(sent.get('takenTo')).toBe('2024-06-30');expect(sent.has('takenFromOffset')).toBe(true);expect(sent.has('takenUntilOffset')).toBe(true);
 // Date added keeps its existing bounds, and the album request stays outside the Photos view.
 expect(sent.has('fromOffset')).toBe(false);expect(sent.has('view')).toBe(false);
 await page.reload();await page.getByRole('button',{name:'View options',exact:true}).click();panel=page.getByRole('dialog',{name:'View options'});await expect(panel.locator('summary',{hasText:'Date taken'}).locator('.row-value')).not.toHaveText('Any time');
 await panel.getByRole('button',{name:'Clear filters'}).click();await panel.getByRole('button',{name:'Show results'}).click();await expect(page).not.toHaveURL(/takenFrom/);expect(requests.at(-1)!.has('takenFrom')).toBe(false);
});

test('Reveal in Files opens your own album photo in its folder, and Back returns to the album',async({page,app})=>{
 await setup(page,app);const headers={'X-Openbacky':'1'};
 const folder=(await(await page.request.post(app.url+'/api/folders',{headers,data:{name:'Summer trip'}})).json()).entry;
 for(const name of ['another.png','beach.png']){const uploaded=await page.request.put(app.url+'/api/upload?name='+name+'&parent='+folder.id,{headers:{...headers,'X-Upload-Id':crypto.randomUUID(),'Content-Type':'image/png'},data:await sharp({create:{width:400,height:300,channels:3,background:'#62a8e8'}}).png().toBuffer()});expect(uploaded.status()).toBe(201);if(name==='beach.png'){const made=(await(await page.request.post(app.url+'/api/albums',{headers,data:{title:'Reveal album'}})).json()).album;expect((await page.request.post(app.url+'/api/albums/'+made.id+'/items',{headers,data:{entryId:(await uploaded.json()).entry.id}})).status()).toBe(201);await page.goto(app.url+'/albums/'+made.id);}}
 const albumUrl=page.url();await page.getByRole('button',{name:'Preview beach.png',exact:true}).click();const viewer=page.locator('.media-viewer');await viewer.getByRole('button',{name:'More actions'}).click();
 await viewer.getByRole('button',{name:'Reveal in Files'}).click();await expect(page).toHaveURL(new RegExp('/library/'+folder.id));await expect(page.locator('.media-viewer')).toHaveCount(0);
 const row=page.locator('.file-row',{hasText:'beach.png'});await expect(row).toHaveClass(/revealed/);await expect(row).toBeInViewport();await expect(row.locator('.file-name')).toBeFocused();await expect(page.locator('.file-row',{hasText:'another.png'})).not.toHaveClass(/revealed/);
 await expect(page.getByRole('status').filter({hasText:'Showing beach.png in its folder.'})).toBeVisible();
 await page.goBack();await expect(page).toHaveURL(albumUrl);await expect(page.getByRole('button',{name:'Preview beach.png',exact:true})).toBeVisible();
});

test('Reveal in Files is offered only for your own album photos',async({page,app})=>{
 await setup(page,app);await detail(page,album,[photo('theirs','theirs.jpg')]);
 await page.goto(app.url+'/albums/'+id);await page.getByRole('button',{name:'Preview theirs.jpg',exact:true}).click();const viewer=page.locator('.media-viewer');await viewer.getByRole('button',{name:'More actions'}).click();
 await expect(viewer.getByRole('button',{name:'Details'})).toBeVisible();await expect(viewer.getByRole('button',{name:'Reveal in Files'})).toHaveCount(0);
});

test('Album selection copies photos to another album, or moves them out of this one',async({page,app})=>{
 await setup(page,app);const headers={'X-Openbacky':'1'},api=async(path:string,data?:unknown)=>{const response=data===undefined?await page.request.get(app.url+'/api'+path,{headers}):await page.request.post(app.url+'/api'+path,{headers,data});expect(response.ok()).toBe(true);return response.json();};
 const png=await sharp({create:{width:400,height:300,channels:3,background:'#62a8e8'}}).png().toBuffer(),ids:string[]=[];
 for(const name of ['a-beach.png','b-dunes.png','c-pier.png']){const uploaded=await page.request.put(app.url+'/api/upload?name='+name,{headers:{...headers,'X-Upload-Id':crypto.randomUUID(),'Content-Type':'image/png'},data:png});expect(uploaded.status()).toBe(201);ids.push((await uploaded.json()).entry.id);}
 const summer=(await api('/albums',{title:'Summer'})).album.id,winter=(await api('/albums',{title:'Winter'})).album.id;
 for(const entryId of ids)await api('/albums/'+summer+'/items',{entryId});
 const inAlbum=async(album:string)=>(await api('/albums/'+album+'?sort=name&direction=asc')).entries.map((entry:any)=>entry.name);
 await page.goto(app.url+'/albums/'+summer);const bar=page.getByRole('region',{name:'Selected album item actions'});
 await page.getByRole('button',{name:'Select',exact:true}).click();for(const name of ['a-beach.png','b-dunes.png'])await page.getByRole('button',{name:'Select '+name,exact:true}).click();await expect(bar).toContainText('2 selected');
 await bar.getByRole('button',{name:'Copy or move'}).click();let sheet=page.getByRole('dialog',{name:'Copy 2 photos to an album',exact:true});
 await expect(sheet.getByRole('radio',{name:'Copy to album'})).toBeChecked();await expect(sheet).toContainText('They stay in Summer too.');
 await expect(sheet.locator('.album-choice',{hasText:'Summer'})).toHaveCount(0);await sheet.locator('.album-choice',{hasText:'Winter'}).click();await sheet.getByRole('button',{name:'Copy to Winter'}).click();
 let done=page.getByRole('dialog',{name:'Copied to Winter',exact:true});await expect(done).toContainText('Copied 2 photos to Winter.');await expect(done).toContainText('No files were duplicated.');
 expect(await inAlbum(winter)).toEqual(['a-beach.png','b-dunes.png']);expect(await inAlbum(summer)).toEqual(['a-beach.png','b-dunes.png','c-pier.png']);
 await done.getByRole('button',{name:'Done',exact:true}).click();await expect(bar).toHaveCount(0);
 await page.getByRole('button',{name:'Select',exact:true}).click();await page.getByRole('button',{name:'Select c-pier.png',exact:true}).click();
 await bar.getByRole('button',{name:'Copy or move'}).click();await page.getByRole('dialog',{name:'Copy 1 photo to an album',exact:true}).getByRole('radio',{name:'Move to album'}).click();
 sheet=page.getByRole('dialog',{name:'Move 1 photo to an album',exact:true});await expect(sheet).toContainText('They leave Summer once they are in the other album.');await expect(sheet.getByRole('radio',{name:/Winter/})).toBeVisible();
 await sheet.locator('.album-choice',{hasText:'Winter'}).click();await sheet.getByRole('button',{name:'Move to Winter'}).click();
 done=page.getByRole('dialog',{name:'Moved to Winter',exact:true});await expect(done).toContainText('Moved 1 photo to Winter.');
 expect(await inAlbum(winter)).toEqual(['a-beach.png','b-dunes.png','c-pier.png']);expect(await inAlbum(summer)).toEqual(['a-beach.png','b-dunes.png']);
 await done.getByRole('button',{name:'Done',exact:true}).click();await expect(page.getByRole('button',{name:'Preview c-pier.png',exact:true})).toHaveCount(0);await expect(page.getByRole('button',{name:'Preview a-beach.png',exact:true})).toBeVisible();
 // Neither copy nor move touches the files themselves.
 expect((await api('/entries?view=media')).entries.map((entry:any)=>entry.id).sort()).toEqual([...ids].sort());
});

test('Copy or move is not offered for other people’s album photos',async({page,app})=>{
 await setup(page,app);await detail(page,{...album,owner:'browser-owner'},[photo('theirs','theirs.jpg')]);
 await page.goto(app.url+'/albums/'+id);await page.getByRole('button',{name:'Select',exact:true}).click();await page.getByRole('button',{name:'Select theirs.jpg',exact:true}).click();
 const bar=page.getByRole('region',{name:'Selected album item actions'});await expect(bar).toContainText('1 selected');await expect(bar.getByRole('button',{name:/Copy or move|Copy to album/})).toHaveCount(0);await expect(bar.getByRole('button',{name:'Remove from album'})).toBeVisible();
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

test('Albums Library picker counts photos as they go in and stays open until the album reloads',async({page,app})=>{
 await setup(page,app);await detail(page);let posts=0;
 await page.route('**/api/albums/'+id+'/candidates?*',route=>route.fulfill({json:{entries:[photo('c1'),photo('c2'),photo('c3')],nextCursor:null}}));
 await page.route('**/api/albums/'+id+'/items',async route=>{posts++;await new Promise(resolve=>setTimeout(resolve,600));return route.fulfill({json:{ok:true}});});
 await page.goto(app.url+'/albums/'+id);await page.getByRole('button',{name:'Add media',exact:true}).click();await page.getByRole('button',{name:/From your library/}).click();const dialog=page.getByRole('region',{name:/^Add photos to /});
 for(const name of ['c1.jpg','c2.jpg','c3.jpg'])await dialog.getByRole('button',{name,exact:true}).click();
 await dialog.getByRole('button',{name:'Add 3 to Summer memories'}).click();
 const adding=dialog.locator('.album-picker-bar button.primary');
 await expect(adding).toHaveAttribute('aria-busy','true',{timeout:300});await expect(adding).toHaveText(/Adding [12] of 3…/);
 await expect(adding.locator('.busy-ring')).toBeVisible();expect(await adding.evaluate(button=>getComputedStyle(button,'::before').backgroundColor)).not.toBe('rgba(0, 0, 0, 0)');
 await page.screenshot({path:'factory/evidence/busy-feedback-1223a/after/album-picker-adding.png'});
 await expect(adding).toHaveText('Adding 3 of 3…');
 await expect(dialog).toHaveCount(0);await expect(page.getByText('3 photos added. Nothing was copied.')).toBeVisible();expect(posts).toBe(3);
});
test('with reduced motion the Add media sheet fades away whole, never an empty panel over the picker',async({page,app})=>{
 await page.emulateMedia({reducedMotion:'reduce'});await setup(page,app);await detail(page);
 await page.route('**/api/albums/'+id+'/candidates?*',route=>route.fulfill({json:{entries:[photo('c1')],nextCursor:null}}));
 await page.goto(app.url+'/albums/'+id);await page.getByRole('button',{name:'Add media',exact:true}).click();
 await expect.poll(()=>page.locator('.shell-sheet.album-add-sheet').evaluate(node=>getComputedStyle(node).opacity)).toBe('1');
 // Every frame until the sheet is gone: its panel must not stay opaque once its contents have faded.
 const frames=page.evaluate(()=>new Promise<number[][]>(resolve=>{const seen:number[][]=[],start=performance.now();const step=()=>{const sheet=document.querySelector('.shell-sheet.album-add-sheet');if(!sheet||performance.now()-start>2000){resolve(seen);return;}seen.push([+getComputedStyle(sheet).opacity,+getComputedStyle(sheet.querySelector('.shell-sheet-content')!).opacity,performance.now()-start]);requestAnimationFrame(step);};requestAnimationFrame(step);}));
 await page.getByRole('button',{name:/From your library/}).click();
 const seen=await frames;expect(seen.filter(([sheet,content])=>sheet>.9&&content<.5)).toEqual([]);
 await expect(page.locator('.shell-sheet.album-add-sheet')).toHaveCount(0,{timeout:900});await expect(page.getByRole('region',{name:/^Add photos to /})).toBeVisible();
});

test('adding photos to an album you just lost shows the access error, not a success',async({page,app})=>{
 await setup(page,app);await detail(page);let lost=false;
 await page.route('**/api/albums/'+id+'/candidates?*',route=>route.fulfill({json:{entries:[photo('c1')],nextCursor:null}}));
 await page.route('**/api/albums/'+id+'/items',route=>{lost=true;return route.fulfill({json:{ok:true}});});
 await page.route('**/api/albums/'+id+'?*',route=>lost?route.fulfill({status:404,json:{error:'Album not found.'}}):route.fallback());
 await page.goto(app.url+'/albums/'+id);await page.getByRole('button',{name:'Add media',exact:true}).click();await page.getByRole('button',{name:/From your library/}).click();const dialog=page.getByRole('region',{name:/^Add photos to /});
 await dialog.getByRole('button',{name:'c1.jpg',exact:true}).click();await dialog.getByRole('button',{name:'Add 1 to Summer memories'}).click();
 await expect(page.getByText('Album not found.').first()).toBeVisible();await expect(dialog).toHaveCount(0);
 await expect(page.getByText('1 photo added. Nothing was copied.')).toHaveCount(0);
});

test('Album series keeps outings together and standalone albums usable',async({page,app})=>{
  await setup(page,app);
  const created=await page.request.post(app.url+'/api/albums',{headers:{'X-Openbacky':'1'},data:{title:'Beach walk'}});
  expect(created.ok()).toBe(true);
  await page.goto(app.url+'/albums');
  await expect(page.getByRole('button',{name:'Open album Beach walk'})).toBeVisible();
  const captureSeries=async(name:string)=>{
    await page.evaluate(()=>document.fonts.ready.then(()=>{}));
    await page.screenshot({path:'factory/evidence/album-series-1226a/'+name+'-'+(page.viewportSize()!.width<600?'mobile':'desktop')+'.png',animations:'disabled'});
  };
  await captureSeries('after');
  page.setDefaultTimeout(6000);
  const button=(name:string)=>page.getByRole('button',{name,exact:true});
  const dialog=page.getByRole('dialog');
  const submit=()=>dialog.locator('form .modal-actions button.primary').click();
  const headers={'X-Openbacky':'1'};
  const email='friend@example.test',password='Friend-at-the-beach-123';
  const friend=await page.request.post(app.url+'/api/users',{headers,data:{email,role:'MEMBER'}});
  const other=await page.context().browser()!.newContext({serviceWorkers:'block'});
  try{
    const signIn=await other.request.post(app.url+'/api/auth/login',{headers,data:{email,password:(await friend.json()).temporaryPassword}});
    expect(signIn.ok()).toBeTruthy();
    const changed=await other.request.post(app.url+'/api/auth/password',{headers,data:{currentPassword:(await friend.json()).temporaryPassword,newPassword:password}});
    expect(changed.ok()).toBeTruthy();
    await other.clearCookies();
    await button('Album series').click();
    await button('Create series').click();
    await dialog.getByLabel('Series name').fill('Summer with friends');
    await submit();
    await expect(page.getByRole('heading',{name:'Summer with friends'})).toBeVisible();
    const address=page.url();
    expect(address).toMatch(/\/albums\/series\/[a-f0-9-]{36}$/);
    await button('Add album').click();
    await button('Existing album').click();
    await dialog.getByLabel('Choose an album').selectOption({label:'Beach walk'});
    await dialog.getByLabel('Outing date').fill('2026-12-27');
    await submit();
    await expect(button('Open album Beach walk')).toBeVisible();
    await button('Share series').click();
    await page.evaluate(()=>Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async(value:string)=>{(window as any).copiedSeries=value;}}}));
    await button('Copy series link').click();
    await expect(dialog.getByRole('status')).toContainText('Series link copied.');
    expect(await page.evaluate(()=>(window as any).copiedSeries)).toBe(address);
    await button('Invite person').click();
    await dialog.getByLabel('Find a person').fill(email);
    await dialog.getByRole('radio').first().click();
    await expect(button('Change person')).toBeVisible();
    await button('Series access').click();
    await page.getByRole('option',{name:'Contribute'}).click();
    await submit();
    await expect(dialog.getByRole('button',{name:/Edit access for/})).toBeVisible();
    await button('Close dialog').click();
    const second=await other.newPage();second.setDefaultTimeout(6000);
    await second.goto(address);
    await second.getByLabel('Email',{exact:true}).fill(email);
    await second.getByLabel('Password',{exact:true}).fill(password);
    await second.getByRole('button',{name:'Sign in',exact:true}).click();
    await expect(second.getByRole('heading',{name:'Summer with friends'})).toBeVisible();
    await second.getByRole('button',{name:'Add album'}).click();
    await second.getByLabel('Album title').fill('Harbour picnic');
    await second.getByLabel('Outing date').fill('2026-12-26');
    await second.getByRole('button',{name:'Create album',exact:true}).click();
    await expect(second.getByRole('button',{name:'Share album',exact:true})).toBeVisible();
    const upload=async(client,albumId:string,colour:string)=>{
      const png=await sharp({create:{width:400,height:300,channels:3,background:colour}}).png().toBuffer();
      const file=await client.request.put(app.url+'/api/upload?name=outing.png',{headers:{...headers,'X-Upload-Id':crypto.randomUUID(),'Content-Type':'image/png'},data:png});
      expect(file.status()).toBe(201);
      const added=await client.request.post(app.url+'/api/albums/'+albumId+'/items',{headers,data:{entryId:(await file.json()).entry.id}});
      expect(added.ok()).toBeTruthy();
    };
    await upload(second,new URL(second.url()).pathname.split('/').at(-1)!,'#4e94ac');
    await upload(page,(await created.json()).album.id,'#ebad73');
    await second.getByRole('button',{name:'Back to series'}).click();
    await expect(second.getByRole('button',{name:'Open album Beach walk'})).toBeVisible();
    await page.reload();
    await expect(page.locator('.outings article strong')).toHaveText(['Harbour picnic','Beach walk']);
    expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBeTruthy();
    await expect(page.locator('.outings article img')).toHaveCount(2,{timeout:10000});
    await captureSeries('outings');
    await button('Open album Harbour picnic').click();
    await expect(button('Add media')).toBeVisible();
    await button('Back to series').click();
    await button('Edit outing Harbour picnic').click();
    await button('Remove from series').click();
    await submit();
    await expect(button('Open album Harbour picnic')).toHaveCount(0);
    await button('Open album Beach walk').click();
    await button('Share album').click();
    await expect(dialog.getByText('Household',{exact:true}).first()).toBeVisible();
    await expect(dialog.getByText('Via album series',{exact:true})).toBeVisible();
    // The very same address reflects the current role on every visit.
    await second.reload();
    await expect(second.getByRole('button',{name:'Open album Harbour picnic'})).toHaveCount(0);
    await expect(second.getByRole('button',{name:'Add album'})).toBeVisible();
    await second.getByRole('button',{name:'Leave series'}).click();
    await second.getByRole('dialog').getByRole('button',{name:'Leave series',exact:true}).click();
    await expect(second).toHaveURL(app.url+'/albums/series');
    await second.goto(address);
    await expect(second.getByText(/This series is unavailable/)).toBeVisible();
    await expect(second.getByRole('button',{name:'Open album Beach walk'})).toHaveCount(0);
    await second.goto(app.url+'/albums');
    await expect(second.getByRole('button',{name:'Open album Harbour picnic'})).toBeVisible();
  }finally{await other.close();}
});
