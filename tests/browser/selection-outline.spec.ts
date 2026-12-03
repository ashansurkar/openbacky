import {test as base,expect,type Locator} from '@playwright/test';
import {spawn,type ChildProcess} from 'node:child_process';
import {mkdtempSync,rmSync,mkdirSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import sharp from 'sharp';

const test=base.extend<{app:string}>({app:async({},use)=>{
 const directory=mkdtempSync(join(tmpdir(),'openbacky-selection-edge-'));let child:ChildProcess|undefined;
 try{
  child=spawn('bun',['server/index.ts'],{env:{...process.env,DATA_DIR:directory,HOST:'127.0.0.1',PORT:'0',PUBLIC_ORIGIN:'',SETUP_TOKEN:'selection-edge-fixture-long-enough-key'},stdio:['ignore','pipe','pipe']});
  const url=await new Promise<string>((resolve,reject)=>{let logs='';const timer=setTimeout(()=>reject(Error(logs)),10000);child!.stderr!.on('data',d=>logs+=d);child!.stdout!.on('data',d=>{const match=/listening on 127.0.0.1:(\d+)/.exec(String(d));if(match){clearTimeout(timer);resolve('http://127.0.0.1:'+match[1]);}});child!.once('exit',()=>{clearTimeout(timer);reject(Error(logs));});});await use(url);
 }finally{if(child&&child.exitCode===null&&child.signalCode===null)await new Promise<void>(resolve=>{child!.once('exit',resolve);child!.kill('SIGTERM');});rmSync(directory,{recursive:true,force:true});}
}});
test.use({serviceWorkers:'block'});
async function edge(target:Locator){return target.evaluate(node=>{const style=getComputedStyle(node,'::after');return{opacity:style.opacity,display:style.display,width:style.borderTopWidth,colour:style.borderTopColor,pointerEvents:style.pointerEvents,duration:style.transitionDuration,transition:style.transitionProperty};});}

test('selection edges fade both ways without layout changes and retain keyboard focus',async({page,app},info)=>{
 await page.request.post(app+'/api/auth/setup',{headers:{'X-Openbacky':'1'},data:{email:'selection@example.test',password:'selection-fixture-password',setupToken:'selection-edge-fixture-long-enough-key'}});
 const items=Array.from({length:4},(_,i)=>({id:crypto.randomUUID(),name:'Archive '+(i+1)+'.png',kind:'file',mime:'image/png',preview_kind:'image',size:100,created:Date.now(),modified:Date.now(),parent:null,connector_id:null,media_width:400,media_height:400}));
 const poster=await sharp({create:{width:80,height:80,channels:3,background:'#759aaa'}}).png().toBuffer();
 await page.route('**/api/**/thumbnail*',route=>route.fulfill({contentType:'image/png',body:poster}));
 await page.route(/\/api\/(?:entries|library-feed)\?/,route=>route.fulfill({json:{entries:new URL(route.request().url()).searchParams.get('view')==='documents'?items.map(item=>({...item,name:item.name.replace('.png','.pdf'),mime:'application/pdf',preview_kind:'pdf'})):items,nextCursor:null,breadcrumbs:[],limit:100}}));
 const evidence='factory/evidence/selection-outline-1019a/after';mkdirSync(evidence,{recursive:true});
 for(const width of [390,1280])for(const mode of ['media','documents','files&layout=list','files&layout=grid']){
  await page.setViewportSize({width,height:844});await page.goto(app+'/library?group=none&mode='+mode);
  const container=page.locator('.file-row,.media-card').first();await expect(container).toBeVisible();
  // Photos draws its selected ring on the tile frame (Phase 3); Files keeps the edge on the row or its icon.
  const grid=await container.evaluate(node=>node.matches('.grid .file-row')),media=await container.evaluate(node=>node.matches('.media-card')),target=grid?container.locator('.file-icon'):media?container.locator('.media-frame'):container,selector=container.locator(media?'.item-selector':'>.item-selector');
  await page.getByRole('button',{name:'Select',exact:true}).click();
  await expect.poll(async()=>(await edge(target)).opacity).toBe('0');const before=await container.boundingBox();
  await selector.focus();await selector.press('Space');await expect(selector).toHaveAttribute('aria-pressed','true');
  await expect.poll(async()=>(await edge(target)).opacity).toBe('1');const selected=await edge(target);
  expect(selected.pointerEvents).toBe('none');if(info.project.name!=='reduced-motion')expect(selected.transition).toBe('opacity');
  if(media){expect(await target.evaluate(node=>getComputedStyle(node,'::after').boxShadow)).toBe('rgb(12, 102, 96) 0px 0px 0px 3px inset');if(info.project.name==='reduced-motion')expect(selected.duration).toBe('0s');else expect(selected.duration).not.toBe('0s');}
  else{expect(selected.width).toBe('2px');expect(selected.colour).toBe('rgb(12, 102, 96)');expect(await target.evaluate(node=>getComputedStyle(node,'::after').boxShadow)).toBe('none');expect(selected.duration).toBe(info.project.name==='reduced-motion'?'0s':'0.16s');}
  const after=await container.boundingBox();expect(after!.width).toBe(before!.width);expect(after!.height).toBe(before!.height);
  await expect(selector).toBeFocused();await expect(selector).toHaveCSS('outline-style','solid');
  await page.screenshot({path:join(evidence,info.project.name+'-'+width+'-'+mode.replaceAll('&','-')+'.png')});
  await selector.press('Space');await expect(selector).toHaveAttribute('aria-pressed','false');await expect.poll(async()=>(await edge(target)).opacity).toBe('0');
  // Reverse during an in-flight fade; the visual state must follow the final choice.
  await selector.evaluate((node:HTMLButtonElement)=>{node.click();node.click();node.click();});await expect.poll(async()=>(await edge(target)).opacity).toBe('1');
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
 }
 // High contrast retains a real edge, and reduced motion stops the fade.
 await page.emulateMedia({forcedColors:'active',reducedMotion:'reduce'});const target=page.locator('.file-icon').first();
 await expect.poll(async()=>(await edge(target)).opacity).toBe('1');expect((await edge(target)).duration).toBe('0s');expect((await edge(target)).width).toBe('2px');
 if(await page.evaluate(()=>CSS.supports('forced-color-adjust','none')))expect(await target.evaluate(node=>getComputedStyle(node,'::after').getPropertyValue('forced-color-adjust'))).toBe('none');
});

test('selected tabs, sort options and destination choices share a visible edge',async({page,app},info)=>{
 await page.request.post(app+'/api/auth/setup',{headers:{'X-Openbacky':'1'},data:{email:'choices@example.test',password:'selection-fixture-password',setupToken:'selection-edge-fixture-long-enough-key'}});
 await page.route(/\/api\/(?:entries|library-feed)\?/,route=>route.fulfill({json:{entries:[],nextCursor:null,breadcrumbs:[],limit:100}}));
 for(const width of [390,1280]){
  // Photos has no tabs; Files views carry the selected-tab edge (Phase 2C).
  await page.setViewportSize({width,height:844});await page.goto(app+'/library?mode=files');
  const tab=page.getByRole('tab',{selected:true});await expect.poll(async()=>(await edge(tab)).opacity).toBe('1');expect((await edge(tab)).width).toBe('1px');expect((await edge(tab)).display).toBe('block');
  await page.getByRole('button',{name:'View options',exact:true}).click();const dialog=page.getByRole('dialog',{name:'View options'}),choices=dialog.locator('.choice-list button');
  const chosen=dialog.locator('.choice-list button.chosen');await expect.poll(async()=>(await edge(chosen)).opacity).toBe('1');
  const alternative=dialog.locator('.choice-list button:not(.chosen)').first();await alternative.click();await expect.poll(async()=>(await edge(dialog.locator('.choice-list button.chosen'))).opacity).toBe('1');
  await dialog.getByRole('button',{name:'Close view options',exact:true}).click();
  if(width<=720){await page.getByRole('button',{name:'Add',exact:true}).click();await page.getByRole('dialog',{name:'Add to Files'}).getByRole('button',{name:/^New folder/}).click();}
  else await page.locator('.library-add').click().then(()=>page.getByRole('button',{name:'New folder',exact:true}).click());
  // The location picker has no chosen row: the open place is the choice, so its rows keep a focus ring only.
  // It opens inside the current location, empty here, so step out to the storage rows.
  await page.getByRole('group',{name:'Destination folder'}).getByRole('button',{name:'Back to all locations',exact:true}).click();
  const destination=page.locator('.location-picker-row').first();await expect(destination).toBeVisible();await destination.focus();await page.keyboard.press('Shift+Tab');await page.keyboard.press('Tab');await expect(destination).toBeFocused();await expect(destination).toHaveCSS('outline-style','solid');
  const evidence='factory/evidence/selection-outline-1019a/after';mkdirSync(evidence,{recursive:true});await page.screenshot({path:join(evidence,info.project.name+'-choices-'+width+'.png')});
 }
});

test('selection action box fits narrow screens and its checkbox clears without leaving selection mode',async({page,app},info)=>{
 await page.request.post(app+'/api/auth/setup',{headers:{'X-Openbacky':'1'},data:{email:'action-box@example.test',password:'selection-fixture-password',setupToken:'selection-edge-fixture-long-enough-key'}});
 const items=Array.from({length:6},(_,i)=>({id:crypto.randomUUID(),name:'Archive '+(i+1)+'.png',kind:'file',mime:'image/png',preview_kind:'image',size:1024,created:Date.now(),modified:Date.now(),parent:null,connector_id:null,media_width:400,media_height:400}));
 const poster=await sharp({create:{width:80,height:80,channels:3,background:'#759aaa'}}).png().toBuffer();
 await page.route('**/api/**/thumbnail*',route=>route.fulfill({contentType:'image/png',body:poster}));
 await page.route(/\/api\/(?:entries|library-feed)\?/,route=>route.fulfill({json:{entries:items,nextCursor:null,breadcrumbs:[],limit:100}}));
 const evidence='factory/evidence/selection-scroll-1020a/after';mkdirSync(evidence,{recursive:true});
 for(const width of [320,390,800,1280]){
  await page.setViewportSize({width,height:844});await page.goto(app+'/library?group=none');await expect(page.locator('.media-card')).toHaveCount(6);
  await page.getByRole('button',{name:'Select',exact:true}).click();await page.getByRole('button',{name:'Select all',exact:true}).click();
  // Photos' selection bar: the count, then six labelled actions in one row that fits without scrolling.
  const bar=page.getByRole('region',{name:'Selected file actions'});
  await expect(bar).toContainText('6 selected');await expect(bar).toContainText('6 KB');
  await expect(bar).toHaveCSS('opacity','1');
  const buttons=bar.locator('.selection-bar-actions>button');await expect(buttons).toHaveCount(6);await expect(buttons).toHaveText(['Share','Album','Move','Download','Trash','More']);
  await expect(bar.getByRole('button',{name:'Move to trash',exact:true})).toHaveCSS('color','rgb(180, 35, 44)');
  for(const button of await buttons.all()){const bounds=await button.boundingBox();expect(bounds!.height).toBeGreaterThanOrEqual(44);expect(bounds!.width).toBeGreaterThanOrEqual(44);}
  const actions=bar.locator('.selection-bar-actions'),positions=await buttons.evaluateAll(nodes=>nodes.map(node=>Math.round(node.getBoundingClientRect().y)));expect(new Set(positions).size).toBe(1);
  expect(await actions.evaluate(node=>node.scrollWidth<=node.clientWidth)).toBe(true);
  const trash=bar.getByRole('button',{name:'Move to trash',exact:true});await trash.focus();await expect(trash).toBeFocused();
  await trash.press('Enter');await expect(page.getByRole('dialog')).toContainText('trash');await page.getByRole('button',{name:'Cancel',exact:true}).click();
  await bar.getByRole('button',{name:'Move',exact:true}).click();await expect(page.getByRole('dialog')).toContainText('Move');await page.getByRole('button',{name:'Cancel',exact:true}).click();await expect(bar).toContainText('6 selected');
  await page.screenshot({path:join(evidence,info.project.name+'-'+width+'.png')});
  await bar.screenshot({path:join(evidence,info.project.name+'-'+width+'-actions.png')});
  await bar.getByRole('button',{name:'Clear selection',exact:true}).click();await expect(bar).toHaveCount(0);await expect(page.getByRole('button',{name:'Select',exact:true})).toBeVisible();await expect(page.locator('.media-card.selected-card')).toHaveCount(0);
  // Phase 10b: deselecting the last photo leaves selection mode too, rather than showing 0 selected.
  await page.getByRole('button',{name:'Select',exact:true}).click();await expect(bar).toContainText('0 selected');const tile=page.locator('.media-card .item-selector').first();await tile.click();await expect(bar).toContainText('1 selected');
  await tile.click();await expect(bar).toHaveCount(0);await expect(page.locator('.library-select')).toHaveAttribute('aria-pressed','false');
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
 }
});

// Phase 9: Files uses the same selection bar, clear of the sidebar, with the bottom bar hidden on phones.
test('Files selection uses the Photos selection bar at every width',async({page,app})=>{
 await page.request.post(app+'/api/auth/setup',{headers:{'X-Openbacky':'1'},data:{email:'files-bar@example.test',password:'selection-fixture-password',setupToken:'selection-edge-fixture-long-enough-key'}});
 const items=Array.from({length:4},(_,i)=>({id:crypto.randomUUID(),name:'Plan '+(i+1)+'.pdf',kind:'file',mime:'application/pdf',preview_kind:'pdf',size:2048,created:Date.now(),modified:Date.now(),parent:null,connector_id:null}));
 await page.route(/\/api\/(?:entries|library-feed)\?/,route=>route.fulfill({json:{entries:items,nextCursor:null,breadcrumbs:[],limit:100}}));
 for(const width of [390,800,1280]){
  await page.setViewportSize({width,height:844});await page.goto(app+'/library?mode=documents&group=none');
  await page.getByRole('button',{name:'Select',exact:true}).click();await page.getByRole('button',{name:'Select all',exact:true}).click();
  const bar=page.getByRole('region',{name:'Selected file actions'});await expect(bar).toContainText('4 selected');
  await expect(bar.locator('.selection-bar-actions>button')).toHaveText(['Share','Album','Move','Download','Trash','More']);
  // Documents only: Album stays disabled, as the old bar hid Add to album.
  await expect(bar.getByRole('button',{name:'Album',exact:true})).toBeDisabled();
  // The bar slides away and fades out, inert, while selecting (opacity 0 still counts as visible to Playwright).
  if(width<=720){const dock=page.locator('.shell-bar-dock');await expect(dock).toHaveAttribute('inert','');await expect(dock).toHaveCSS('opacity','0');}
  else{const box=(await bar.boundingBox())!,side=(await page.locator('aside.sidebar').boundingBox())!;expect(box.x).toBeGreaterThanOrEqual(side.x+side.width);}
  await bar.getByRole('button',{name:'More',exact:true}).click();await expect(page.getByRole('button',{name:'Copy to a folder',exact:true})).toBeVisible();await page.keyboard.press('Escape');
  // Clear leaves selection mode, as in Photos, and the bottom bar returns on phones.
  await bar.getByRole('button',{name:'Clear selection',exact:true}).click();await expect(bar).toHaveCount(0);await expect(page.locator('.library-select')).toHaveAttribute('aria-pressed','false');
  if(width<=720){await expect(page.getByRole('navigation',{name:'Main',exact:true})).toBeVisible();await expect(page.locator('.shell-bar-dock')).not.toHaveAttribute('inert','');await expect(page.locator('.shell-bar-dock')).toHaveCSS('opacity','1');}
  // Deselecting the last file does the same.
  await page.locator('.library-select').click();const first=page.locator('.file-row:not(.folder-row)>.item-selector').first();await first.click();await expect(bar).toContainText('1 selected');
  await first.click();await expect(bar).toHaveCount(0);await expect(page.locator('.library-select')).toHaveAttribute('aria-pressed','false');
 }
});
