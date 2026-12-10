import {test as base,expect,type Page} from '@playwright/test';
import {spawn} from 'node:child_process';
import {mkdtempSync,rmSync,mkdirSync,appendFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import sharp from 'sharp';
import {openViewOptions,setLibraryLayout} from './collection-controls';

const phase=process.env.UI_EVIDENCE_PHASE||'after',before=phase==='before',evidence='factory/evidence/library-segments-1021a/'+phase;
const test=base.extend<{app:string}>({app:async({},use)=>{
 const directory=mkdtempSync(join(tmpdir(),'openbacky-library-segments-'));
 const child=spawn('bun',['--no-env-file','server/index.ts'],{env:{...process.env,DATA_DIR:directory,HOST:'127.0.0.1',PORT:'0',PUBLIC_ORIGIN:'',SETUP_TOKEN:'segments-fixture-long-enough-key'},stdio:['ignore','pipe','pipe']});
 try{const url=await new Promise<string>((resolve,reject)=>{const timer=setTimeout(()=>reject(Error('Isolated Library server did not start')),10000);child.stdout!.on('data',data=>{const match=/listening on 127.0.0.1:(\d+)/.exec(String(data));if(match){clearTimeout(timer);resolve('http://127.0.0.1:'+match[1]);}});child.once('error',reject);});mkdirSync(evidence,{recursive:true});appendFileSync(join(evidence,'fixtures.txt'),`PID ${child.pid}; URL ${url}; DATA_DIR ${directory}\n`);await use(url);}finally{if(child.exitCode===null)await new Promise<void>(resolve=>{child.once('exit',()=>resolve());child.kill('SIGTERM');});rmSync(directory,{recursive:true,force:true});}
}});
test.use({serviceWorkers:'block'});
const stamp=Date.UTC(2026,9,12),folder='00000000-0000-4000-8000-000000000099';
async function fixture(page:Page,app:string){
 const setup=await page.request.post(app+'/api/auth/setup',{headers:{'X-Openbacky':'1'},data:{email:'segments@example.test',password:'segments-fixture-password',setupToken:'segments-fixture-long-enough-key'}});expect(setup.ok()).toBe(true);
 const items=Array.from({length:4},(_,i)=>({id:crypto.randomUUID(),name:i===3?'Archive notes.pdf':'Archive sample '+(i+1)+'.png',kind:'file',mime:i===3?'application/pdf':'image/png',preview_kind:i===3?'pdf':'image',size:204800,created:stamp,modified:stamp,parent:null,connector_id:null,media_width:800,media_height:600}));
 const poster=await sharp({create:{width:800,height:600,channels:3,background:'#b5c9ba'}}).png().toBuffer();
 await page.route('**/api/**/thumbnail*',route=>route.fulfill({contentType:'image/png',body:poster}));
 await page.route(url=>['/api/entries','/api/library-feed'].includes(url.pathname),route=>{const url=new URL(route.request().url()),view=url.searchParams.get('view');return route.fulfill({json:{entries:items.filter(item=>view==='media'?item.preview_kind==='image':view==='documents'?item.preview_kind==='pdf':true),nextCursor:null,breadcrumbs:url.searchParams.get('parent')?[{id:folder,name:'Sample folder'}]:[],limit:100}});});
 return items;
}
async function capture(page:Page,name:string){await page.screenshot({path:join(evidence,name+'.png'),animations:'disabled'});}

test('Files segments stay equal and readable at narrow, intermediate and desktop widths',async({page,app},info)=>{
 await fixture(page,app);const errors:string[]=[];page.on('pageerror',error=>errors.push(error.message));
 for(const width of [320,360,390,768,1024,1280]){
  await page.setViewportSize({width,height:844});await page.goto(app+'/library');await expect(page.locator('.media-card img.ready')).toHaveCount(3);await page.evaluate(()=>document.fonts.ready);
  // Photos has no switch; Files switches between Documents and All files.
  await expect(page.getByRole('tablist')).toHaveCount(0);await page.goto(app+'/library?mode=documents');
  for(const label of ['Documents','All files']){
   const tab=page.getByRole('tab',{name:label,exact:true});await tab.click();await expect(tab).toHaveAttribute('aria-selected','true');await expect(page.locator('.library-update-status')).toHaveText('');
   const metrics=await page.locator('.library-workspace').evaluate(workspace=>{const n=workspace.querySelector('.library-browse-tools')!,header=workspace.querySelector('.app-page-header')!;
    const rect=(node:Element)=>{const r=node.getBoundingClientRect();return{x:r.x,y:r.y,width:r.width,height:r.height,bottom:r.bottom,right:r.right};},track=workspace.querySelector('.library-tabs')!,tabs=Array.from(track.querySelectorAll('button')),selected=track.querySelector('[aria-selected=true]')!,toolbar=n.querySelector('.library-collection-toolbar')!;
    return{inHeader:header.contains(track),header:rect(header),track:rect(track),toolbar:rect(toolbar),tabs:tabs.map(tab=>({rect:rect(tab),label:rect(tab.querySelector('span')!),icon:rect(tab.querySelector('svg')!)})),headerGap:rect(track).y-document.querySelector('.app-page-header')!.getBoundingClientRect().bottom,contentGap:document.querySelector('.library-view-panel')!.getBoundingClientRect().y-n.getBoundingClientRect().bottom,trackColor:getComputedStyle(track).backgroundColor,selectedColor:getComputedStyle(selected).color,selectedFill:getComputedStyle(selected,'::before').backgroundColor,overflow:document.documentElement.scrollWidth-innerWidth};
   });
   appendFileSync(join(evidence,'measurements.jsonl'),JSON.stringify({project:info.project.name,width,label,...metrics})+'\n');
   await capture(page,info.project.name+'-'+width+'-'+label.replace(' ','-'));
   expect(metrics.overflow).toBeLessThanOrEqual(0);
   // From 1024px the views sit beside the page title; below that they keep their own equal-width row.
   expect(metrics.inHeader).toBe(width>=1024);
   for(const tab of metrics.tabs){expect(tab.rect.height).toBeGreaterThanOrEqual(before||metrics.inHeader||width<=720?44:48);expect(tab.label.x+tab.label.width).toBeLessThanOrEqual(tab.rect.right+.1);expect(tab.icon.x+tab.icon.width).toBeLessThanOrEqual(tab.label.x);}
   if(!before){if(metrics.inHeader){expect(metrics.track.y).toBeGreaterThanOrEqual(metrics.header.y);expect(metrics.track.bottom).toBeLessThanOrEqual(metrics.header.bottom);expect(metrics.toolbar.y-metrics.header.bottom).toBeCloseTo(12,0);}else{expect(metrics.tabs).toHaveLength(2);expect(metrics.tabs[0].rect.width).toBeCloseTo(metrics.tabs[1].rect.width,0);if(width<=720)expect(metrics.headerGap).toBeGreaterThanOrEqual(0);else expect(metrics.headerGap).toBeCloseTo(12,0);expect(metrics.toolbar.y-metrics.track.bottom).toBeCloseTo(10,0);}expect(metrics.contentGap).toBeCloseTo(12,0);expect(metrics.trackColor).toBe('rgb(255, 255, 255)');expect(metrics.selectedColor).toBe('rgb(176, 56, 36)');expect(metrics.selectedFill).toBe('rgb(250, 230, 223)');}
  }
 }
 expect(errors).toEqual([]);
});

test('Files retains keyboard tabs, context, selection, filters and independent layouts',async({page,app},info)=>{
 await fixture(page,app);
 for(const width of [320,1280]){
  await page.setViewportSize({width,height:844});await page.goto(app+'/library/'+folder+'?storage=managed&mode=media&sort=name&direction=asc');await expect(page.getByRole('tab',{name:'All files',exact:true})).toHaveAttribute('aria-selected','true');
  // A folder always opens in Files, so the old media mode becomes All files.
  for(const [key,label,mode] of [['ArrowRight','Documents','documents'],['ArrowRight','All files','files'],['ArrowLeft','Documents','documents'],['End','All files','files'],['Home','Documents','documents'],['ArrowLeft','All files','files']]){
   await page.locator('[role=tab][aria-selected=true]').press(key);const tab=page.getByRole('tab',{name:label,exact:true});await expect(tab).toBeFocused();await expect(tab).toHaveAttribute('aria-selected','true');await expect(tab).toHaveCSS('outline-style','solid');expect(new URL(page.url()).searchParams.get('mode')||'media').toBe(mode);expect(new URL(page.url()).searchParams.get('storage')).toBe('managed');expect(new URL(page.url()).pathname).toBe('/library/'+folder);await expect(page.getByRole('navigation',{name:'Folder path'})).toContainText('Sample folder');
  }
  await capture(page,info.project.name+'-'+width+'-keyboard-focus');
  await page.getByRole('button',{name:'Select',exact:true}).click();await page.getByRole('button',{name:'Select all',exact:true}).click();await expect(page.getByRole('button',{name:'Done',exact:true}).first()).toBeVisible();await expect(page.getByRole('region',{name:'Selected file actions'})).toContainText('4 selected');await capture(page,info.project.name+'-'+width+'-selection');await page.locator('.library-select').click();
  await setLibraryLayout(page,'Grid');await expect(page.locator('.file-list')).toHaveClass(/grid/);await page.getByRole('tab',{name:'Documents',exact:true}).click();await setLibraryLayout(page,'List');await expect(page.locator('.file-list')).not.toHaveClass(/grid/);await page.getByRole('tab',{name:'All files',exact:true}).click();await expect(page.locator('.file-list')).toHaveClass(/grid/);
  const panel=await openViewOptions(page);await panel.getByRole('button',{name:'Favourites',exact:true}).click();await panel.getByRole('button',{name:'Done',exact:true}).click();await expect(page.getByRole('button',{name:'Remove favourites filter'})).toBeVisible();await capture(page,info.project.name+'-'+width+'-filtered');await page.reload();await expect(page.getByRole('tab',{name:'All files',exact:true})).toHaveAttribute('aria-selected','true');await expect(page.getByRole('button',{name:'Remove favourites filter'})).toBeVisible();await expect(page.locator('.file-list')).toHaveClass(/grid/);await page.getByRole('button',{name:'Remove favourites filter'}).click();
  const trigger=page.getByRole('button',{name:'View options',exact:true});await trigger.press('Enter');const options=page.getByRole('dialog',{name:'View options',exact:true});await expect(options).toBeVisible();await capture(page,info.project.name+'-'+width+'-view-options');await page.keyboard.press('Escape');await expect(options).toHaveCount(0);await expect(page.getByRole('button',{name:'View options',exact:true})).toBeFocused();
 }
});
