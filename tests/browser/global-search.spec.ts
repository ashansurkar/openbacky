import {test as base,expect,type Page} from '@playwright/test';
import {spawn} from 'node:child_process';
import {mkdtempSync,rmSync,mkdirSync,appendFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';

const phase=process.env.SEARCH_EVIDENCE_PHASE||'after',evidence='factory/evidence/global-search-1024a/'+phase;
const test=base.extend<{app:string}>({app:async({},use)=>{
 const directory=mkdtempSync(join(tmpdir(),'openbacky-global-search-'));
 const child=spawn('bun',['server/index.ts'],{env:{...process.env,DATA_DIR:directory,HOST:'127.0.0.1',PORT:'0',PUBLIC_ORIGIN:'',SETUP_TOKEN:'search-fixture-long-enough-key'},stdio:['ignore','pipe','pipe']});
 try{
  const url=await new Promise<string>((resolve,reject)=>{let logs='';const timer=setTimeout(()=>reject(Error('Fixture failed: '+logs)),15000);child.stderr!.on('data',data=>logs+=data);child.stdout!.on('data',data=>{const match=/listening on 127.0.0.1:(\d+)/.exec(String(data));if(match){clearTimeout(timer);resolve('http://127.0.0.1:'+match[1]);}});child.once('error',error=>{clearTimeout(timer);reject(error);});child.once('exit',()=>{clearTimeout(timer);reject(Error(logs));});});
  mkdirSync(evidence,{recursive:true});appendFileSync(join(evidence,'fixtures.txt'),`PID ${child.pid}; URL ${url}; DATA_DIR ${directory}\n`);await use(url);
 }finally{if(child.exitCode===null&&child.signalCode===null)await new Promise<void>(resolve=>{child.once('exit',()=>resolve());child.kill('SIGTERM');});rmSync(directory,{recursive:true,force:true});}
}});
test.use({serviceWorkers:'block'});
async function setup(page:Page,app:string){
 const response=await page.request.post(app+'/api/auth/setup',{headers:{'X-Openbacky':'1'},data:{email:'search@example.test',password:'global-search-password',setupToken:'search-fixture-long-enough-key'}});expect(response.ok()).toBe(true);
 const result=await page.request.post(app+'/api/albums',{headers:{'X-Openbacky':'1'},data:{title:'Family holiday'}});expect(result.ok()).toBe(true);return(await result.json()).album;
}
// Phones open search from the bottom bar's round button; wider screens from the header.
const searchButton=(page:Page)=>page.viewportSize()!.width<=720?page.getByRole('button',{name:'Search',exact:true}):page.getByRole('button',{name:'Search your archive',exact:true});
async function searchField(page:Page){
 await searchButton(page).click();
 return page.getByRole('dialog',{name:'Search your archive',exact:true}).getByRole('searchbox',{name:'Names, tags or media format',exact:true});
}
test('Desktop Library header keeps views and Add together while the filter bar holds storage',async({page,app},info)=>{
 test.setTimeout(90_000);await setup(page,app);
 const location=crypto.randomUUID(),directory='factory/evidence/core-pages-ui-1114a/library-header';mkdirSync(directory,{recursive:true});
 await page.route('**/api/connectors*',route=>route.fulfill({json:{connectors:[{id:location,name:'Family photographs and important documents archive',files:0}],nextCursor:null}}));
 for(const width of [1280,1440,1024,1023,900,721,1920]){
  await page.setViewportSize({width,height:900});
  for(const storage of ['all',location]){
   await page.goto(app+'/library?mode=files'+(storage==='all'?'':'&storage='+location));await expect(page.getByRole('button',{name:'Choose storage location'})).toBeVisible();await page.evaluate(()=>document.fonts.ready);
   const metrics=await page.locator('.workspace').evaluate(workspace=>{
    const rect=(selector:string)=>{const r=workspace.querySelector<HTMLElement>(selector)!.getBoundingClientRect();return{x:r.x,y:r.y,width:r.width,height:r.height,right:r.right,bottom:r.bottom};};
    const label=workspace.querySelector<HTMLElement>('.storage-toggle span')!,header=workspace.querySelector('.app-page-header')!;
    return{title:rect('.app-page-title'),tabs:rect('.library-tabs'),tabsInHeader:!!header.querySelector('.library-tabs'),storageInBar:!!workspace.querySelector('.library-collection-toolbar .storage-toggle'),storage:rect('.storage-toggle'),select:rect('.library-select'),add:rect('.library-add'),header:rect('.app-page-header'),labelFits:label.scrollWidth<=label.clientWidth,overflow:document.documentElement.scrollWidth>innerWidth};
   });
   if([1280,721].includes(width))await page.screenshot({path:join(directory,`library-${width}-${storage==='all'?'all':'long'}-${info.project.name}.png`),animations:'disabled'});
   const middle=(box:{y:number;height:number})=>box.y+box.height/2;
   expect(metrics.overflow).toBe(false);expect(metrics.storageInBar).toBe(true);expect(metrics.tabsInHeader).toBe(width>=1024);
   // Add stays on the title row; storage shares the filter bar with Select.
   expect(Math.abs(middle(metrics.title)-middle(metrics.add))).toBeLessThanOrEqual(1);expect(Math.abs(middle(metrics.storage)-middle(metrics.select))).toBeLessThanOrEqual(2);expect(metrics.storage.y).toBeGreaterThan(metrics.header.bottom);
   if(width>=1024){expect(Math.abs(middle(metrics.title)-middle(metrics.tabs))).toBeLessThanOrEqual(1);expect(metrics.tabs.x).toBeGreaterThanOrEqual(metrics.title.right+8);expect(metrics.tabs.right+8).toBeLessThanOrEqual(metrics.add.x);}
   else{expect(metrics.tabs.y).toBeGreaterThanOrEqual(metrics.header.bottom);expect(metrics.tabs.bottom).toBeLessThanOrEqual(metrics.storage.y);}
   if(storage==='all')expect(metrics.labelFits).toBe(true);
   for(const control of [metrics.storage,metrics.add,metrics.select]){expect(control.x).toBeGreaterThanOrEqual(metrics.header.x);expect(control.right).toBeLessThanOrEqual(metrics.header.right+1);expect(control.height).toBeGreaterThanOrEqual(44);}
  }
 }
 // The reflowed controls retain their actions and keyboard dismissal.
 await page.getByRole('button',{name:'Choose storage location'}).click();await page.getByRole('navigation',{name:'Storage locations',exact:true}).getByRole('button',{name:'All storage',exact:true}).click();await expect(page.locator('.storage-toggle')).toContainText('All storage');
 await page.getByRole('button',{name:'Choose storage location'}).click();await page.getByRole('navigation',{name:'Storage locations',exact:true}).getByRole('button',{name:'Local disk',exact:true}).click();
 await page.locator('.library-add').click().then(()=>page.getByRole('button',{name:'New folder',exact:true}).click());await expect(page.getByRole('dialog',{name:'New folder',exact:true})).toBeVisible();await page.keyboard.press('Escape');await expect(page.getByRole('dialog')).toHaveCount(0);
 await page.locator('.library-add').click().then(()=>page.getByLabel('Add to Library').getByRole('button',{name:'Upload files',exact:true}).click());await expect(page.getByRole('dialog',{name:'Add to Files',exact:true})).toBeVisible();await page.keyboard.press('Escape');await expect(page.getByRole('dialog')).toHaveCount(0);
});
test('Library and Album header layouts',async({page,app},info)=>{
 const album=await setup(page,app);
 for(const width of [1280,390,320]){
  await page.setViewportSize({width,height:844});
  for(const [name,path] of [['library','/library'],['albums','/albums'],['album','/albums/'+album.id]]){
   await page.goto(app+path);await expect(page.locator('.app-page-header h1')).toBeVisible();await expect(page.locator('.content-skeleton')).toHaveCount(0);await page.evaluate(()=>document.fonts.ready);
   expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
   await page.screenshot({path:join(evidence,`${name}-${width}-${info.project.name}.png`),animations:'disabled'});
   if(phase!=='before')await expect(searchButton(page)).toBeVisible();
   if(phase!=='before'&&width<=720){await searchField(page);await expect(page.getByRole('searchbox',{name:'Names, tags or media format',exact:true})).toBeFocused();expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);await page.screenshot({path:join(evidence,`${name}-expanded-${width}-${info.project.name}.png`),animations:'disabled'});}
  }
 }
 if(phase!=='before'&&info.project.name==='chromium'){
  await page.setViewportSize({width:1280,height:844});await page.emulateMedia({forcedColors:'active'});await page.goto(app+'/library');await searchField(page);await expect(page.getByRole('dialog',{name:'Search your archive',exact:true})).toBeVisible();await page.screenshot({path:join(evidence,'library-forced-colors-1280.png'),animations:'disabled'});
 }
});
test('Header search opens global results and preserves history',async({page,app})=>{
 test.skip(phase==='before');const album=await setup(page,app);
 const queries:URL[]=[];await page.route(url=>url.pathname==='/api/search',route=>{queries.push(new URL(route.request().url()));return route.continue();});
 // A previous search filter must not silently narrow a fresh header search.
 for(const destination of ['library','albums','album']){
  await page.goto(app+'/search?q=other&type=video&favourite=1');await expect(page.locator('.search-library')).toBeVisible();
  const navigation=page.getByRole('navigation',{name:page.viewportSize()!.width<=720?'Main':'Main navigation',exact:true});
  await navigation.getByRole(page.viewportSize()!.width<=720?'button':'link',{name:destination==='library'?'Files':'Albums',exact:true}).click();
  if(destination==='library')await page.getByRole('tab',{name:'Documents',exact:true}).click();
  if(destination==='album')await page.getByRole('button',{name:'Open album Family holiday',exact:true}).click();
  await expect(page).toHaveURL(destination==='library'?/\/library/:destination==='album'?new RegExp('/albums/'+album.id):/\/albums$/);
  const previous=page.url(),field=await searchField(page);await field.fill('Family');await field.press('Enter');
  await expect(page).toHaveURL(previous);await expect(page.getByRole('dialog',{name:'Search your archive',exact:true})).toBeVisible();
  const query=queries.at(-1)!;expect(query.searchParams.get('q')).toBe('Family');expect(query.searchParams.get('type')).toBe('all');expect(query.searchParams.get('album')).toBe(destination==='album'?album.id:null);for(const key of ['favourite','tag','contributor','parent','connector'])expect(query.searchParams.has(key)).toBe(false);
  await page.goBack();await expect(page.getByRole('dialog',{name:'Search your archive',exact:true})).toHaveCount(0);await expect(page).toHaveURL(previous);await expect(page.locator('.app-page-header h1')).toBeVisible();
 }
});
test('Compact search supports cancellation and validates short queries',async({page,app})=>{
 test.skip(phase==='before');await setup(page,app);await page.setViewportSize({width:390,height:844});await page.goto(app+'/library');
 let field=await searchField(page);await field.fill('Family');await field.press('Escape');await expect(field).toBeHidden();await expect(searchButton(page)).toBeFocused();
 field=await searchField(page);await expect(field).toHaveValue('');await field.fill('ab');await field.press('Enter');await expect(page).toHaveURL(app+'/library');
 await field.fill('   ');await field.press('Enter');await expect(page).toHaveURL(app+'/library');await expect(field).toBeFocused();await field.fill('Family');await field.press('Enter');await expect(page).toHaveURL(app+'/library');await expect(page.getByRole('dialog',{name:'Search your archive',exact:true})).toBeVisible();
});

const fixesEvidence='factory/evidence/global-search-1024a/ux-fixes';
async function documents(page:Page,app:string){
 const items=[];
 for(const [name,mime] of [['Family report.txt','text/plain'],['Family letter.docx','application/vnd.openxmlformats-officedocument.wordprocessingml.document'],['Family budget.xlsx','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'],['Family slides.pptx','application/vnd.openxmlformats-officedocument.presentationml.presentation'],['Family guide.pdf','application/pdf'],['Family archive.zip','application/zip']]){
  const response=await page.request.put(app+'/api/upload?name='+encodeURIComponent(name),{headers:{'X-Openbacky':'1','X-Upload-Id':crypto.randomUUID(),'Content-Type':mime},data:'Synthetic document fixture: '+name});expect(response.ok()).toBe(true);items.push((await response.json()).entry);
 }
 return items;
}
async function filters(page:Page){const details=page.locator('.search-filters');if(!await details.evaluate(element=>(element as HTMLDetailsElement).open))await details.locator('summary').click();return details;}
async function captureFix(page:Page,name:string,project:string){mkdirSync(fixesEvidence,{recursive:true});await page.evaluate(()=>document.fonts.ready);await page.evaluate(()=>window.scrollTo(0,0));expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);await page.screenshot({path:join(fixesEvidence,project+'-'+name+'.png'),animations:'disabled'});}

test('Document search completes finding and downloading with destination focus and visible filters',async({page,app},info)=>{
 await setup(page,app);const items=await documents(page,app);
 // The header dialog keeps its state in memory; the Search page still owns URL state and destination focus.
 await page.goto(app+'/library');await page.goto(app+'/search?q=Family');await expect(page.locator('.search-result')).toHaveCount(7);
 const panel=await filters(page);await panel.getByRole('button',{name:'Documents',exact:true}).click();await expect(page).toHaveURL(/type=documents/);await expect(page.locator('.search-result')).toHaveCount(5);
 for(const item of items.slice(0,5))await expect(page.locator('.results')).toContainText(item.name);await expect(page.locator('.results')).not.toContainText('Family archive.zip');
 await panel.locator('summary').click();await expect(page.getByRole('group',{name:'Applied search filters'})).toContainText('Documents');await captureFix(page,'documents-applied',info.project.name);
 const result=page.locator('.results').getByRole('button',{name:/^Family report\.txt/});await result.click();await expect(page.getByRole('heading',{name:'Family report.txt',exact:true})).toBeFocused();
 const downloadReady=page.waitForEvent('download');await page.getByRole('link',{name:'Download file',exact:true}).click();const download=await downloadReady;expect(download.suggestedFilename()).toBe('Family report.txt');await download.delete();
 await expect(page).toHaveURL(/search\?q=Family&type=documents/);await captureFix(page,'file-actions',info.project.name);await page.getByRole('button',{name:'Close file details'}).click();await expect(result).toBeFocused();
 await page.getByRole('button',{name:'Remove Documents filter',exact:true}).click();await expect(page.locator('.search-result')).toHaveCount(7);await expect(panel.locator('summary')).toBeFocused();
});

test('Search query errors stay on the field and request failures retain retry',async({page,app},info)=>{
 await setup(page,app);await documents(page,app);await page.goto(app+'/search?q=Family&type=documents');await expect(page.locator('.search-result')).toHaveCount(5);
 const query=page.getByRole('searchbox',{name:'Names, tags or media format'}),submit=page.locator('.search-form').getByRole('button',{name:'Search',exact:true});
 await query.fill('ab');await submit.click();await expect(query).toBeFocused();await expect(query).toHaveAttribute('aria-invalid','true');await expect(query).toHaveAttribute('aria-describedby','search-query-error');await expect(page.locator('#search-query-error')).toContainText('at least 3 characters');await expect(page.getByRole('button',{name:'Try again'})).toHaveCount(0);await expect(page.locator('.results-status')).not.toContainText('could not finish');await captureFix(page,'query-validation',info.project.name);
 await page.getByRole('button',{name:'Remove Documents filter',exact:true}).click();await expect(query).toBeFocused();const panel=await filters(page);await panel.getByRole('button',{name:'Documents',exact:true}).click();await expect(query).toBeFocused();await panel.locator('summary').click();
 let unavailable=true;await page.route(url=>url.pathname==='/api/search',route=>unavailable?route.fulfill({status:503,json:{error:'Search is temporarily unavailable.'}}):route.continue());
 await query.fill('Family');await submit.click();await expect(page.getByRole('button',{name:'Try again'})).toBeVisible();await expect(query).toHaveAttribute('aria-invalid','false');await expect(page.getByRole('group',{name:'Applied search filters'})).toContainText('Documents');
 unavailable=false;await page.getByRole('button',{name:'Try again'}).click();await expect(page.locator('.search-result')).toHaveCount(5);await expect(query).toHaveValue('Family');
});

test('Applied filters disclose effective predicates and can be removed while collapsed',async({page,app},info)=>{
 await setup(page,app);await documents(page,app);await page.goto(app+'/search?q=Family');await expect(page.locator('.search-result')).toHaveCount(7);
 const panel=await filters(page);await panel.getByRole('button',{name:'A date',exact:true}).click();await expect(page.getByRole('group',{name:'Applied search filters'})).toHaveCount(0);await expect(panel.locator('summary')).not.toContainText('active');
 await panel.locator('input[type=date]').fill('2026-10-01');await expect(page.getByRole('button',{name:/^Remove Date:.* filter$/})).toBeVisible();await panel.getByRole('button',{name:'Documents',exact:true}).click();await panel.locator('summary').click();await expect(panel.locator('summary')).toContainText('2 active');await captureFix(page,'collapsed-predicates',info.project.name);if(info.project.name==='chromium')for(const width of [900,320]){await page.setViewportSize({width,height:844});await captureFix(page,'collapsed-predicates-'+width,info.project.name);}
 await page.getByRole('button',{name:/^Remove Date:.* filter$/}).click();await expect(page.locator('.search-result')).toHaveCount(5);await expect(panel.locator('summary')).toContainText('1 active');
 await page.getByRole('button',{name:'Clear filters',exact:true}).click();await expect(page.getByRole('group',{name:'Applied search filters'})).toHaveCount(0);await expect(panel.locator('summary')).toBeFocused();await expect(page.locator('.search-result')).toHaveCount(7);
});

test('Shared file actions respect result download permission and retain an album route',async({page,app})=>{
 const album=await setup(page,app),items=await documents(page,app);let allow=false;
 await page.route(url=>url.pathname==='/api/search',route=>route.fulfill({json:{results:[{...items[0],album_id:album.id,can_download:allow,preview_kind:null}],nextCursor:null}}));
 await page.route('**/api/organization/tags*',route=>route.fulfill({json:{tags:[]}}));
 await page.goto(app+'/search?q=Family');await page.locator('.search-result').click();await expect(page.getByRole('link',{name:'Download file'})).toHaveCount(0);await expect(page.getByText('Downloads are disabled for this album.')).toBeVisible();await page.getByRole('button',{name:'Open album',exact:true}).click();await expect(page).toHaveURL(app+'/albums/'+album.id);
 allow=true;await page.goto(app+'/search?q=Family');await page.locator('.search-result').click();await expect(page.getByRole('link',{name:'Download file'})).toHaveAttribute('href','/api/albums/'+album.id+'/items/'+items[0].id+'/download');
});

test('mobile storage name uses the available Library filter bar width',async({page,app},info)=>{
 await setup(page,app);
 const location=crypto.randomUUID(),name='Family archive on Synology',directory='factory/evidence/phone-task-list-1103a/storage-'+(process.env.STORAGE_EVIDENCE_PHASE||'after');mkdirSync(directory,{recursive:true});
 await page.route('**/api/connectors*',route=>route.fulfill({json:{connectors:[{id:location,name,files:0}],nextCursor:null}}));
 for(const width of [320,390,600]){
  await page.setViewportSize({width,height:844});await page.goto(app+'/library?storage='+location);
  const trigger=page.getByRole('button',{name:'Choose storage location',exact:true});
  await expect(trigger).toContainText(name);await page.evaluate(()=>document.fonts.ready);
  const geometry=await page.locator('.workspace').evaluate(workspace=>{
   const title=workspace.querySelector('.app-page-title')!.getBoundingClientRect(),picker=workspace.querySelector('.library-collection-toolbar .storage-toggle')!.getBoundingClientRect(),label=workspace.querySelector<HTMLElement>('.storage-toggle span')!;
   return {title:title.toJSON(),picker:picker.toJSON(),labelWidth:label.clientWidth,labelNaturalWidth:label.scrollWidth,overflow:document.documentElement.scrollWidth>innerWidth};
  });
  await page.screenshot({path:join(directory,info.project.name+'-'+width+'.png'),animations:'disabled'});
  expect(geometry.overflow).toBe(false);
  // The storage chip sits in the filter bar below the header and keeps a full touch target.
  // Compact phone density (2026-11-29): a 36px chip whose touch area still spans at least 44px.
  expect(geometry.picker.y).toBeGreaterThan(geometry.title.bottom);expect(geometry.picker.height).toBeGreaterThanOrEqual(36);expect(await page.locator('.library-collection-toolbar .storage-toggle').evaluate((node=>{const r=node.getBoundingClientRect(),x=r.x+r.width/2,y=r.y+r.height/2,owns=(dy:number)=>{const t=document.elementFromPoint(x,y+dy);return !!t&&(t===node||node.contains(t));};return owns(-21.5)&&owns(21.5);}))).toBe(true);expect(geometry.picker.right).toBeLessThanOrEqual(width);
  appendFileSync(join(directory,'geometry-'+info.project.name+'.jsonl'),JSON.stringify({width,...geometry})+'\n');
  expect(geometry.labelWidth).toBeGreaterThanOrEqual(Math.min(geometry.labelNaturalWidth,geometry.picker.width-76));
  await trigger.click();const sheet=page.getByRole('dialog',{name:'Choose storage location',exact:true});await expect(sheet.getByRole('button',{name,exact:true})).toBeVisible();
  await sheet.getByRole('button',{name:'All storage',exact:true}).click();await expect(trigger).toContainText('All storage');
 }
});


test('Escape closes a search media preview before dismissing search',async({page,app})=>{
 await setup(page,app);
 const id=crypto.randomUUID(),name='Escape regression.png';
 await page.route(url=>url.pathname==='/api/search',route=>route.fulfill({json:{results:[{id,name,kind:'file',mime:'image/png',size:68,preview_kind:'image',created:Date.now(),modified:Date.now(),can_download:true}],nextCursor:null}}));
 await page.goto(app+'/library');const query=await searchField(page);await query.fill('Escape');await query.press('Enter');
 const result=page.getByRole('dialog',{name:'Search your archive',exact:true}).getByRole('button',{name:/^Escape regression\.png/});
 await result.click();await expect(page.locator('.media-viewer')).toBeVisible();
 await page.keyboard.press('Escape');await expect(page.locator('.media-viewer')).toHaveCount(0);
 await expect(page.getByRole('dialog',{name:'Search your archive',exact:true})).toBeVisible();await expect(query).toHaveValue('Escape');await expect(result).toBeVisible();
 await page.keyboard.press('Escape');await expect(page.getByRole('dialog',{name:'Search your archive',exact:true})).toHaveCount(0);
 await expect(searchButton(page)).toBeFocused();
});
