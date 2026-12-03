import {test as base,expect} from '@playwright/test';
import {spawn,type ChildProcess} from 'node:child_process';
import {mkdtempSync,rmSync,mkdirSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';

const evidence='factory/evidence/consistent-headers-1008a/after';
const test=base.extend<{app:string}>({app:async({},use)=>{
 const directory=mkdtempSync(join(tmpdir(),'openbacky-header-media-'));let child:ChildProcess|undefined;
 try{
  child=spawn('bun',['server/index.ts'],{env:{...process.env,DATA_DIR:directory,HOST:'127.0.0.1',PORT:'0',PUBLIC_ORIGIN:'',SETUP_TOKEN:'header-media-fixture-long-enough-key'},stdio:['ignore','pipe','pipe']});
  const url=await new Promise<string>((resolve,reject)=>{let logs='';const timer=setTimeout(()=>reject(Error(logs)),10000);child!.stderr!.on('data',d=>logs+=d);child!.stdout!.on('data',d=>{const match=/listening on 127.0.0.1:(\d+)/.exec(String(d));if(match){clearTimeout(timer);resolve('http://127.0.0.1:'+match[1]);}});child!.once('exit',()=>{clearTimeout(timer);reject(Error(logs));});});
  await use(url);
 }finally{if(child&&child.exitCode===null&&child.signalCode===null)await new Promise<void>(resolve=>{child!.once('exit',resolve);child!.kill('SIGTERM');});rmSync(directory,{recursive:true,force:true});}
}});
test.use({serviceWorkers:'block'});

async function prepare(page:import('@playwright/test').Page,app:string){
 await page.request.post(app+'/api/auth/setup',{headers:{'X-Openbacky':'1'},data:{email:'headers@example.test',password:'headers-fixture-password',setupToken:'header-media-fixture-long-enough-key'}});
 const {album}=await(await page.request.post(app+'/api/albums',{headers:{'X-Openbacky':'1'},data:{title:'Family memories'}})).json();
 const entries=Array.from({length:90},(_,i)=>({id:crypto.randomUUID(),name:'Sample '+(i+1)+'.png',kind:'file',size:100,mime:'image/png',preview_kind:'image',created:Date.now(),modified:Date.now(),parent:null,connector_id:null,media_width:400,media_height:400}));
 await page.route(/\/api\/(entries|library-feed)\?/,route=>route.fulfill({json:{entries,nextCursor:null,breadcrumbs:[],limit:100}}));
 await page.route('**/api/albums/'+album.id+'?*',route=>route.fulfill({json:{album,entries,contributors:[],nextCursor:null}}));
 return album;
}
test('page titles share typography and remain visible while the page scrolls',async({page,app})=>{
 const album=await prepare(page,app);let family='';
 await page.route('**/api/auth/status',async route=>{const response=await route.fetch(),body=await response.json();body.user.isSuperadmin=true;await route.fulfill({response,json:body});});
 for(const width of [390,1280]){
  await page.setViewportSize({width,height:844});
  for(const route of ['library','albums','albums/'+album.id,'recent','search','shares','received','inbox','storage','connectors','users','account','trash','activity','operations','device-backup','config']){
   await page.goto(app+'/'+route);const header=page.locator('.app-page-header'),heading=header.locator('h1');await expect(heading).toBeVisible();
   if(route.startsWith('albums/'))await expect(heading).toHaveText('Family memories');
   await expect(page.locator('.workspace h1')).toHaveCount(1);// Phones show 30px titles; a long one shrinks to 22px before wrapping (Phase 2).
   if(width<=720){const size=await heading.evaluate(n=>parseFloat(getComputedStyle(n).fontSize));expect(size).toBeGreaterThanOrEqual(19);expect(size).toBeLessThanOrEqual(26);}else await expect(heading).toHaveCSS('font-size','28px');await expect(heading).toHaveCSS('font-weight',width<=720?'700':'600');const leading=await heading.evaluate(n=>parseFloat(getComputedStyle(n).lineHeight)/parseFloat(getComputedStyle(n).fontSize));expect(leading).toBeGreaterThanOrEqual(1.099);expect(leading).toBeLessThanOrEqual(1.3);
   // "Profile and sign-in" may wrap on a phone, but never at the hyphen inside "sign-in".
   if(route==='account'){const word=heading.locator('.shell-title-word');await expect(word).toHaveText('sign-in');expect(await word.evaluate(n=>n.getClientRects().length)).toBe(1);await expect(heading).toHaveText('Profile and sign-in');}
   const current=await heading.evaluate(n=>getComputedStyle(n).fontFamily);family ||=current;expect(current).toBe(family);
   expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
   if(['library','albums/'+album.id,'account'].includes(route)){
    await page.evaluate(()=>window.scrollTo(0,600));await expect.poll(()=>header.evaluate(n=>Math.round(n.getBoundingClientRect().top))).toBe(0);
    expect(await page.evaluate(()=>scrollY)).toBeGreaterThan(0);
    // An album's title lives on its cover; the sticky header keeps the way back to Albums.
    await expect(route.startsWith('albums/')?header.getByRole('button',{name:'All albums',exact:true}):heading).toBeInViewport();
    await page.locator('.transfers-entry').click();const transfers=page.getByRole('dialog',{name:'Transfers'});await expect(transfers).toBeVisible();await transfers.getByRole('button',{name:'Close transfers'}).click();
   }
  }
 }
});
test('album header tracks edits and long titles; page controls clear the pinned header',async({page,app})=>{
 const album=await prepare(page,app);const longTitle='Family memories across the years — holidays, celebrations and everyday adventures';
 await page.route('**/api/albums/'+album.id,route=>{Object.assign(album,route.request().postDataJSON());return route.fulfill({json:{album}});});
 for(const width of [390,1280]){
  await page.setViewportSize({width,height:844});await page.goto(app+'/albums/'+album.id);await expect(page.locator('.app-page-header h1')).toHaveText(album.title);
  await page.getByRole('button',{name:'More album actions',exact:true}).click();await page.getByRole('button',{name:'Edit album',exact:true}).click();
  const dialog=page.getByRole('dialog',{name:'Edit album'});await dialog.getByLabel('Album title').fill(longTitle);await dialog.getByRole('button',{name:'Save changes'}).click();await expect(page.locator('.app-page-header h1')).toHaveText(longTitle);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  await page.evaluate(()=>window.scrollTo(0,600));await expect.poll(()=>page.locator('.app-page-header').evaluate(n=>Math.round(n.getBoundingClientRect().top))).toBe(0);
  const header=await page.locator('.app-page-header').boundingBox(),title=await page.locator('.app-page-header h1').boundingBox();expect(title!.y+title!.height).toBeLessThanOrEqual(header!.y+header!.height);
  mkdirSync(evidence,{recursive:true});await page.screenshot({path:join(evidence,'long-album-title-'+width+'.png')});
  await page.getByRole('button',{name:'All albums',exact:true}).click();await expect(page.locator('.app-page-header h1')).toHaveText('Albums');
  await page.goto(app+'/library');await page.getByRole('button',{name:'View options',exact:true}).click();const filter=page.getByRole('dialog',{name:'View options'});await expect(filter).toBeVisible();await filter.getByRole('button',{name:'Done',exact:true}).click();
  await page.locator('.group-selector input').first().check();await page.evaluate(()=>window.scrollTo(0,600));const bar=page.getByRole('region',{name:'Selected file actions'});// Phones compare with the condensed arch; the header's empty area passes taps through.
  await expect.poll(async()=>{const h=await page.locator(width<=720?'.shell-header-arch':'.app-page-header').boundingBox(),b=await bar.boundingBox();return b!.y-(h!.y+h!.height);}).toBeGreaterThanOrEqual(0);
  await page.getByRole('button',{name:'Clear selection',exact:true}).click();
  await page.evaluate(()=>document.documentElement.style.setProperty('--safe-area-inset-top','24px'));await page.evaluate(()=>window.scrollTo(0,600));await expect.poll(()=>page.locator('.app-page-header').evaluate(n=>Math.round(n.getBoundingClientRect().top))).toBe(width<=720?0:24);
  // The arched header paints under the status bar on phones and keeps its title below it.
  if(width<=720)expect(await page.locator('.app-page-header h1').evaluate(n=>n.getBoundingClientRect().top)).toBeGreaterThanOrEqual(24);await page.evaluate(()=>document.documentElement.style.removeProperty('--safe-area-inset-top'));
 }
});
// The album hero: the cover is the arched header's background, adding exactly the old cover card's room.
const heroExtent=(width:number)=>width<=720?150:24+Math.min(260,Math.max(150,width*.3));
async function coverAlbum(page:import('@playwright/test').Page,app:string){
 const album=await prepare(page,app);
 // The fixture's entries exist only in routed listings, so their thumbnails are routed too.
 await page.route(/\/api\/(entries|albums\/[^/]+\/items)\/[^/]+\/thumbnail/,route=>route.fulfill({contentType:'image/png',body:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=','base64')}));
 await page.route('**/api/albums/'+album.id,route=>{const body=route.request().postDataJSON()||{};if('coverEntryId' in body)Object.assign(album,{cover_entry_id:body.coverEntryId,cover_kind:body.coverEntryId?'image':null});if(body.title)album.title=body.title;return route.fulfill({json:{album}});});
 return album;
}
test('an album cover fills the arched header, keeps the page height and condenses away',async({page,app})=>{
 const album=await coverAlbum(page,app);
 for(const width of [390,1280]){
  await page.setViewportSize({width,height:844});
  // No cover: the plain header at its normal height, with no empty hero box.
  Object.assign(album,{cover_entry_id:null,cover_kind:null});await page.goto(app+'/albums/'+album.id);
  const header=page.locator('.app-page-header');await expect(header.locator('h1')).toHaveText('Family memories');
  await expect(header).not.toHaveClass(/has-backdrop/);await expect(page.locator('.album-hero-cover')).toHaveCount(0);
  // The plain header carries the count and people in a row under the title (option B); over a cover they
  // move onto the cover, so that row is left out of the parity.
  await expect(header.locator('.shell-header-detail')).toBeVisible();
  const metaRow=await header.locator('.shell-header-meta').evaluate(node=>{const style=getComputedStyle(node),parent=getComputedStyle(node.parentElement!);return node.getBoundingClientRect().height+parseFloat(style.marginTop)+(parseFloat(parent.rowGap)||0);});
  const plain=(await header.boundingBox())!.height-metaRow;
  // Set as cover updates the hero at once.
  await page.getByRole('button',{name:'Select',exact:true}).click();await page.getByRole('button',{name:/^Select Sample 1\.png/}).first().click();
  await page.getByRole('button',{name:'Set as cover',exact:true}).click();
  await expect(header).toHaveClass(/has-backdrop/);const hero=header.locator('.album-hero-cover');await expect(hero).toHaveAttribute('data-entry',album.cover_entry_id!);
  await expect(page.locator('.album-detail .album-hero-cover')).toHaveCount(0);
  // Over a cover the title and count line sit on the cover (option B), so the header keeps only its top row
  // and its own padding, then adds exactly the old cover card's room. That is 4px under the plain header plus
  // the card on phones and 16px over it on desktop (listed for the user to confirm).
  const bottomPadding=18;
  await expect.poll(()=>header.evaluate((node,extent)=>{const box=node.getBoundingClientRect(),row=Math.max(...[...node.querySelectorAll('.shell-header-lead,.shell-header-account,.archive-search-trigger')].map(item=>item.getBoundingClientRect().bottom));return Math.abs(box.bottom-row-extent);},bottomPadding+heroExtent(width))).toBeLessThan(2);
  expect(Math.abs((await header.boundingBox())!.height-plain-heroExtent(width))).toBeLessThan(20);
  // Decorative image, unchanged heading structure, white title on its scrim at the cover's bottom-left,
  // above the curve; back and the header icons stay in the top row.
  await expect(hero.locator('img')).toHaveAttribute('alt','');await expect(page.locator('.workspace h1')).toHaveCount(1);
  await expect(header.locator('h1')).toHaveCSS('color','rgb(255, 255, 255)');await expect(header.locator('.shell-title-scrim')).toBeVisible();
  const box=(await header.boundingBox())!,title=(await header.locator('h1').boundingBox())!,backBox=(await header.getByRole('button',{name:'All albums',exact:true}).boundingBox())!;
  expect(title.y).toBeGreaterThan(backBox.y+backBox.height);expect(title.y+title.height).toBeLessThanOrEqual(box.y+box.height-(width<=720?34:44)+1);
  expect(title.x).toBeLessThan(width/4);await expect(header.locator('.shell-header-compact')).toHaveAttribute('aria-hidden','true');
  // The back button's focus ring is white with a dark ring inside, so it shows over any photo.
  const back=header.getByRole('button',{name:'All albums',exact:true});await back.focus();await page.keyboard.press('Tab');await page.keyboard.press('Shift+Tab');await expect(back).toBeFocused();
  expect(await back.evaluate(n=>({outline:getComputedStyle(n).outlineColor,shadow:getComputedStyle(n).boxShadow}))).toEqual({outline:'rgb(255, 255, 255)',shadow:expect.stringContaining('0px 0px 0px 2px')});
  // Scrolling fades the cover and settles the title in the condensed header.
  await page.evaluate(()=>window.scrollTo(0,600));
  await expect.poll(()=>page.locator('.shell-header-backdrop').evaluate(n=>Number(getComputedStyle(n).opacity))).toBeLessThan(.05);
  await expect.poll(()=>page.locator('.shell-header-arch').evaluate(n=>Math.round(n.getBoundingClientRect().bottom))).toBeLessThan(plain+8);
  // The title moves onto its compact copy in the top row; the copy is what shows.
  await expect.poll(()=>header.locator('.shell-header-compact').evaluate(n=>Number(getComputedStyle(n).opacity))).toBeGreaterThan(.95);
  await expect.poll(()=>header.locator('.shell-header-title').evaluate(n=>Number(getComputedStyle(n).opacity))).toBeLessThan(.05);
  await expect(header.locator('.shell-header-compact')).toBeInViewport();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
 }
});
test('a long album title wraps to two lines over the cover instead of truncating to its first word',async({page,app})=>{
 const album=await coverAlbum(page,app);Object.assign(album,{cover_entry_id:crypto.randomUUID(),cover_kind:'image',title:'Sunday at the beach with grandma and all the cousins'});
 await page.setViewportSize({width:390,height:844});await page.goto(app+'/albums/'+album.id);
 const h1=page.locator('.app-page-header h1');await expect(h1).toHaveText(album.title);
 expect(await h1.evaluate(n=>({size:getComputedStyle(n).fontSize,lines:Math.round(n.getBoundingClientRect().height/parseFloat(getComputedStyle(n).lineHeight))}))).toEqual({size:'26px',lines:2});
});
// User decision 2026-11-27 ("A3"): condensing eases the arch's elliptical curve into a flat bar with
// rounded bottom corners, at today's condensed height, on every page with the arched header.
test('the condensed header flattens its curve into rounded corners, centring its rows without growing',async({page,app})=>{
 const album=await coverAlbum(page,app);Object.assign(album,{cover_entry_id:crypto.randomUUID(),cover_kind:'image'});
 await page.setViewportSize({width:390,height:844});
 const clip=()=>page.locator('.shell-header-arch').evaluate(n=>getComputedStyle(n).clipPath);
 for(const route of ['/library','/library?mode=files','/you','/albums/'+album.id]){
  await page.goto(app+route);await page.locator('.shell-header h1').waitFor();
  await page.evaluate(()=>{document.querySelector<HTMLElement>('.workspace')!.style.minHeight='3000px';window.scrollTo(0,0);});
  await expect.poll(clip).toContain('50%');
  await page.evaluate(()=>window.scrollTo(0,600));
  // Flat with 24px (--radius-card) corners, ending at the condensed height other components read.
  await expect.poll(clip).not.toContain('50%');expect(await clip()).toContain('24px');
  const condensedHeight=await page.locator('.workspace').evaluate(n=>parseFloat(getComputedStyle(n).getPropertyValue('--shell-condensed-height')));
  await expect.poll(()=>page.locator('.shell-header-arch').evaluate(n=>Math.round(n.getBoundingClientRect().bottom))).toBe(Math.round(condensedHeight));
  // The icons sit with even room above and below in the flat bar.
  const gaps=await page.locator('.shell-header-account').evaluate((n,bottom)=>{const r=n.getBoundingClientRect();return{above:r.top,below:bottom-r.bottom};},condensedHeight);
  expect(Math.abs(gaps.above-gaps.below)).toBeLessThanOrEqual(2);
 }
 // Reduced motion: the curve stays whole until the header has condensed, then snaps flat.
 await page.emulateMedia({reducedMotion:'reduce'});await page.goto(app+'/library');await page.locator('.shell-header h1').waitFor();
 await page.evaluate(()=>{document.querySelector<HTMLElement>('.workspace')!.style.minHeight='3000px';window.scrollTo(0,48);});
 await expect.poll(clip).toContain('50%');
 await page.evaluate(()=>window.scrollTo(0,200));await expect.poll(clip).not.toContain('50%');
});
test('reduced motion snaps the album hero to its condensed header',async({page,app})=>{
 const album=await coverAlbum(page,app);Object.assign(album,{cover_entry_id:crypto.randomUUID(),cover_kind:'image'});
 await page.emulateMedia({reducedMotion:'reduce'});await page.setViewportSize({width:390,height:844});await page.goto(app+'/albums/'+album.id);
 await expect(page.locator('.app-page-header')).toHaveClass(/has-backdrop/);
 await page.evaluate(()=>window.scrollTo(0,48));
 await expect.poll(()=>page.locator('.shell-header-backdrop').evaluate(n=>Number(getComputedStyle(n).opacity))).toBe(1);
 await page.evaluate(()=>window.scrollTo(0,200));
 await expect.poll(()=>page.locator('.shell-header-backdrop').evaluate(n=>Number(getComputedStyle(n).opacity))).toBe(0);
});
test('the album card morphs into the hero and back',async({page,app})=>{
 const album=await coverAlbum(page,app);Object.assign(album,{cover_entry_id:crypto.randomUUID(),cover_kind:'image',item_count:3});
 await page.route('**/api/albums?*',route=>route.fulfill({json:{albums:[album],nextCursor:null}}));
 await page.setViewportSize({width:390,height:844});await page.goto(app+'/albums');
 // Records which elements carry the shared name once each transition's update has run.
 await page.evaluate(()=>{const start=document.startViewTransition?.bind(document);if(!start)return;(window as any).named=[];document.startViewTransition=((arg:any)=>{const transition=start(arg);transition.updateCallbackDone.then(()=>(window as any).named.push([...document.querySelectorAll<HTMLElement>('*')].filter(n=>n.style.getPropertyValue('view-transition-name')==='ob-album-cover').map(n=>n.className)));return transition;}) as any;});
 const native=await page.evaluate(()=>!!(window as any).named);
 await page.getByRole('button',{name:'Open album Family memories',exact:true}).first().click();
 await expect(page.locator('.app-page-header .album-hero-cover')).toBeVisible();
 if(native)await expect.poll(()=>page.evaluate(()=>(window as any).named.at(-1)?.join(' '))).toContain('album-hero-cover');
 await page.getByRole('button',{name:'All albums',exact:true}).click();await expect(page.locator('.app-page-header h1')).toHaveText('Albums');
 if(native)await expect.poll(()=>page.evaluate(()=>(window as any).named.at(-1)?.join(' '))).toContain('album-card-cover');
 await expect(page.locator('.album-hero-cover')).toHaveCount(0);
});
