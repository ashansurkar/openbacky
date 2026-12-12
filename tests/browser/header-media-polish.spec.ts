import {test as base,expect} from '@playwright/test';
import {spawn,type ChildProcess} from 'node:child_process';
import {mkdtempSync,rmSync,mkdirSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import sharp from 'sharp';
import {openViewOptions} from './collection-controls';

const evidence='factory/evidence/header-media-polish-1007a';
const test=base.extend<{app:string}>({app:async({},use)=>{
 const directory=mkdtempSync(join(tmpdir(),'openbacky-header-media-'));let child:ChildProcess|undefined;
 try{
  child=spawn('bun',['server/index.ts'],{env:{...process.env,DATA_DIR:directory,HOST:'127.0.0.1',PORT:'0',PUBLIC_ORIGIN:'',SETUP_TOKEN:'header-media-fixture-long-enough-key'},stdio:['ignore','pipe','pipe']});
  const url=await new Promise<string>((resolve,reject)=>{let logs='';const timer=setTimeout(()=>reject(Error(logs)),10000);child!.stderr!.on('data',d=>logs+=d);child!.stdout!.on('data',d=>{const match=/listening on 127.0.0.1:(\d+)/.exec(String(d));if(match){clearTimeout(timer);resolve('http://127.0.0.1:'+match[1]);}});child!.once('exit',()=>{clearTimeout(timer);reject(Error(logs));});});
  await use(url);
 }finally{if(child&&child.exitCode===null&&child.signalCode===null)await new Promise<void>(resolve=>{child!.once('exit',resolve);child!.kill('SIGTERM');});rmSync(directory,{recursive:true,force:true});}
}});
test.use({serviceWorkers:'block'});

test('Library and Album grids and toolbar controls retain approved geometry; archived albums live in View options',async({page,app},testInfo)=>{
 await page.request.post(app+'/api/auth/setup',{headers:{'X-Openbacky':'1'},data:{email:'layout@example.test',password:'layout-fixture-password',setupToken:'header-media-fixture-long-enough-key'}});
 const {album}=await (await page.request.post(app+'/api/albums',{headers:{'X-Openbacky':'1'},data:{title:'Sample album'}})).json();
 const now=Date.now(),entries=Array.from({length:6},(_,i)=>({id:crypto.randomUUID(),name:'Sample '+(i+1)+'.png',kind:'file',size:100,mime:'image/png',preview_kind:'image',created:now,modified:now,parent:null,connector_id:null,media_width:i%2?400:800,media_height:i%2?800:400}));
 const poster=await sharp({create:{width:80,height:80,channels:3,background:'#759aaa'}}).png().toBuffer();
 await page.route(/\/api\/(?:entries|library-feed)\?/,route=>route.fulfill({json:{entries,nextCursor:null,breadcrumbs:[],limit:100}}));
 await page.route('**/api/entries/*/thumbnail*',route=>route.fulfill({contentType:'image/png',body:poster}));
 await page.route('**/api/albums/'+album.id+'?*',route=>route.fulfill({json:{album,entries,contributors:[],nextCursor:null}}));
 await page.route('**/api/albums/'+album.id+'/items/*/thumbnail*',route=>route.fulfill({contentType:'image/png',body:poster}));
 const phase=process.env.UI_EVIDENCE_PHASE||'after';mkdirSync(join(evidence,phase),{recursive:true});
 const metrics=[];
 for(const width of [390,1280]){
  await page.setViewportSize({width,height:844});await page.goto(app+'/library?mode=media');await expect(page.locator('.media-card')).toHaveCount(6);await expect(page.locator('.media-card img.ready').first()).toBeVisible();await expect(page.locator('.transfers-entry .status-line')).toBeVisible();
  const library=await page.locator('.media-grid').evaluate(n=>{const style=getComputedStyle(n),card=n.querySelector('.media-card')!,r=card.getBoundingClientRect(),h=document.querySelector('.media-group-heading')!;return{columns:style.gridTemplateColumns.split(' ').length,gap:style.gap,radius:getComputedStyle(card).borderRadius,width:r.width,height:r.height,font:getComputedStyle(h.querySelector('h2')!).fontSize,dateHeight:h.querySelector('button')!.getBoundingClientRect().height};});
  await page.screenshot({path:join(evidence,phase,`library-${width}.png`)});
  await page.goto(app+'/albums/'+album.id);await expect(page.locator('.album-media .media-card')).toHaveCount(6);await expect(page.locator('.album-media img.ready').first()).toBeVisible();await expect(page.locator('.transfers-entry .status-line')).toBeVisible();
  const albumMetrics=await page.locator('.album-media').evaluate(n=>{const style=getComputedStyle(n),card=n.querySelector('.media-card')!,h=document.querySelector('.album-group-heading')!;return{columns:style.gridTemplateColumns.split(' ').length,gap:style.gap,radius:getComputedStyle(card).borderRadius,font:getComputedStyle(h.querySelector('h2')!).fontSize,dateHeight:h.querySelector('button')!.getBoundingClientRect().height};});
  // Option B: the row's circles share one size; the media type chip and filter chips are not controls here.
  const controls=await page.locator('.album-detail-tools button:not(.album-type-chip,.active-filter)').evaluateAll(nodes=>nodes.map(n=>({height:n.getBoundingClientRect().height,icon:n.querySelector('svg')!.getBoundingClientRect().width})));
  await page.screenshot({path:join(evidence,phase,`album-${width}.png`)});metrics.push({width,library,album:albumMetrics,controls});
 }
 await page.goto(app+'/library?mode=files');await expect(page.getByRole('radio',{name:'List',exact:true})).toHaveCount(0);
 const toolbar=await page.locator('.library-collection-toolbar').evaluate(n=>['.library-select','.controls-trigger'].map(selector=>n.querySelector(selector)!.getBoundingClientRect().height));
 const layout=await openViewOptions(page);await expect(layout.getByRole('radio',{name:'List',exact:true})).toBeVisible();await layout.getByRole('button',{name:'Done',exact:true}).click();await expect(layout).toHaveCount(0);
 await page.goto(app+'/albums');await page.getByRole('button',{name:'View options',exact:true}).click();
 const panel=page.getByRole('dialog',{name:'View options'});await expect(panel).toBeVisible();// View options is a Sheet everywhere (Phase 3); on desktop it settles centred and fully on screen.
 await expect.poll(()=>panel.evaluate(n=>{const r=n.getBoundingClientRect();return Math.round(r.left+r.width/2);})).toBe(640);
 // A sheet shorter than the window has a fractional height; the intersection ratio then rounds just under 1 although it is fully on screen.
 await expect(panel).toBeInViewport({ratio:.999});await page.screenshot({path:join(evidence,phase,'album-filters.png')});
 await testInfo.attach('layout measurements',{body:JSON.stringify({metrics,toolbar},null,2),contentType:'application/json'});
 for(const {width,library,album,controls} of metrics){
  expect(library.columns).toBe(album.columns);expect(library.gap).toBe(album.gap);expect(library.radius).toBe(album.radius);expect(library.width).toBeCloseTo(library.height,0);expect(library.font).toBe(width<=720?'17px':'20px');expect(album.font).toBe(library.font);expect(library.dateHeight).toBe(album.dateHeight);
  for(const control of controls){expect(control.height).toBe(controls[0].height);expect(control.icon).toBeGreaterThanOrEqual(18);expect(control.icon).toBeLessThanOrEqual(22);}
 }
 expect(toolbar[1]).toBe(toolbar[0]);
 await expect(panel.getByRole('button',{name:'Archived',exact:true})).toBeVisible();
 await panel.getByRole('button',{name:'Archived',exact:true}).click();await expect(page.getByRole('heading',{name:'Archived albums',exact:true})).toBeVisible();await expect(page.locator('.album-grid .album-name')).toHaveCount(0);await expect(page.locator('.album-tools .filter-count')).toHaveText('1');
 await panel.getByRole('button',{name:'Clear filters'}).click();await expect(panel.getByRole('button',{name:'Archived',exact:true})).toHaveAttribute('aria-pressed','false');await expect(page.getByRole('heading',{name:'Albums',exact:true})).toBeVisible();await expect(page.locator('.album-grid .album-name')).toHaveText('Sample album');
});

test('selected View options choices share Search mint and teal colors',async({page,app})=>{
 await page.request.post(app+'/api/auth/setup',{headers:{'X-Openbacky':'1'},data:{email:'chips@example.test',password:'chips-fixture-password',setupToken:'header-media-fixture-long-enough-key'}});
 await page.goto(app+'/search');await page.locator('.search-filters>summary').click();await expect(page.locator('.filter-chips button.active').first()).toBeVisible();
 const colors=await page.locator('.filter-chips button.active').first().evaluate(n=>{const s=getComputedStyle(n);return{color:s.color,background:s.backgroundColor};});
 await page.goto(app+'/library');await page.getByRole('button',{name:'View options',exact:true}).click();
 const panel=page.getByRole('dialog',{name:'View options'});await panel.getByRole('button',{name:'Favourites',exact:true}).click();
 for(const selector of ['.group-choices button.chosen','.filter-chip.chosen'])for(const node of await panel.locator(selector).all()){
  await expect(node).toHaveCSS('color',colors.color);await expect(node).toHaveCSS('background-color',colors.background);await expect(node).toHaveCSS('border-top-color',colors.color);await expect(node).toHaveCSS('border-top-width','1px');
 }
});
