import {test as base,expect,type Page,type Locator} from '@playwright/test';
import {spawn,type ChildProcess} from 'node:child_process';
import {mkdtempSync,rmSync,mkdirSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import sharp from 'sharp';

const evidence='factory/evidence/group-section-selection-1007a/after';
const test=base.extend<{app:string}>({app:async({},use)=>{
 const directory=mkdtempSync(join(tmpdir(),'openbacky-group-selection-'));let child:ChildProcess|undefined;
 try{
  child=spawn('bun',['server/index.ts'],{env:{...process.env,DATA_DIR:directory,HOST:'127.0.0.1',PORT:'0',PUBLIC_ORIGIN:'',SETUP_TOKEN:'group-selection-fixture-long-enough-key'},stdio:['ignore','pipe','pipe']});
  const url=await new Promise<string>((resolve,reject)=>{let logs='';const timer=setTimeout(()=>reject(Error(logs)),10000);child!.stderr!.on('data',d=>logs+=d);child!.stdout!.on('data',d=>{const match=/listening on 127.0.0.1:(\d+)/.exec(String(d));if(match){clearTimeout(timer);resolve('http://127.0.0.1:'+match[1]);}});child!.once('exit',()=>{clearTimeout(timer);reject(Error(logs));});});await use(url);
 }finally{if(child&&child.exitCode===null&&child.signalCode===null)await new Promise<void>(resolve=>{child!.once('exit',resolve);child!.kill('SIGTERM');});rmSync(directory,{recursive:true,force:true});}
}});
test.use({serviceWorkers:'block'});
const stamp=new Date('2026-08-12T12:00:00Z').getTime();
function entries(count=6,kind='image'){return Array.from({length:count},(_,i)=>({id:crypto.randomUUID(),name:'Sample '+(i+1)+(kind==='pdf'?'.pdf':'.png'),kind:'file',mime:kind==='pdf'?'application/pdf':'image/png',preview_kind:kind,size:100,created:stamp-(i<3?0:86400000),modified:stamp,parent:null,connector_id:null,media_width:400,media_height:400}));}
async function setup(page:Page,app:string){await page.request.post(app+'/api/auth/setup',{headers:{'X-Openbacky':'1'},data:{email:'groups@example.test',password:'group-selection-password',setupToken:'group-selection-fixture-long-enough-key'}});return(await(await page.request.get(app+'/api/auth/status')).json()).user;}
async function posters(page:Page){const poster=await sharp({create:{width:80,height:80,channels:3,background:'#759aaa'}}).png().toBuffer();await page.route('**/api/**/thumbnail*',route=>route.fulfill({contentType:'image/png',body:poster}));}
async function mixed(box:Locator,value:boolean){await expect.poll(()=>box.evaluate((node:HTMLInputElement)=>node.indeterminate)).toBe(value);}
async function geometry(page:Page,box:Locator){
 const label=box.locator('..');const bounds=await label.boundingBox();expect(bounds!.width).toBeGreaterThanOrEqual(44-.001);expect(bounds!.height).toBeGreaterThanOrEqual(44-.001);
 const parent=await label.locator('..').boundingBox();expect(parent!.x+parent!.width-(bounds!.x+bounds!.width)).toBeLessThanOrEqual(24);
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
}
async function capture(page:Page,name:string){mkdirSync(evidence,{recursive:true});await page.screenshot({path:join(evidence,name+'.png')});}

test('section selection works in Library Media, Documents, Files list/grid and Recently added',async({page,app})=>{
 await setup(page,app);await posters(page);let requests=0;
 await page.route(/\/api\/(?:entries|library-feed)\?/,route=>{requests++;const url=new URL(route.request().url()),kind=url.searchParams.get('view')==='documents'?'pdf':'image',items=entries(6,kind);if(url.searchParams.get('view')==='files')items.unshift({...items[0],id:crypto.randomUUID(),name:'Folder',kind:'folder',mime:'',preview_kind:''});return route.fulfill({json:{entries:items,nextCursor:'unloaded-page',breadcrumbs:[],limit:100}});});
 for(const width of [390,1280])for(const route of ['/library?mode=media&group=day','/library?mode=documents&group=day','/library?mode=files&layout=list&group=day','/library?mode=files&layout=grid&group=day','/library?sort=uploaded&group=day']){
  await page.setViewportSize({width,height:844});await page.goto(app+route);const boxes=page.locator('.group-selector input');await expect(boxes).toHaveCount(2);const before=requests;
  await geometry(page,boxes.first());await boxes.first().focus();await boxes.first().press('Space');await expect(boxes.first()).toBeChecked();await expect(page.getByRole('region',{name:'Selected file actions'})).toContainText('3 selected');
  const selected=page.locator('.media-card .item-selector[aria-pressed=true],.file-row>.item-selector[aria-pressed=true]');await expect(selected).toHaveCount(3);
  await selected.first().click();await mixed(boxes.first(),true);await expect(boxes.first()).not.toBeChecked();await boxes.first().click();await expect(boxes.first()).toBeChecked();await mixed(boxes.first(),false);
  await boxes.nth(1).click();await expect(page.getByRole('region',{name:'Selected file actions'})).toContainText('6 selected');await boxes.first().click();await expect(boxes.first()).not.toBeChecked();await expect(boxes.nth(1)).toBeChecked();await expect(selected).toHaveCount(3);expect(requests).toBe(before);
  await capture(page,`library-${route.includes('documents')?'documents':route.includes('files')?route.includes('grid')?'grid':'list':route.includes('sort=uploaded')?'recently-added':'media'}-${width}`);
  await page.getByRole('button',{name:'Clear selection',exact:true}).click();await expect(boxes.nth(1)).not.toBeChecked();await expect(page.getByRole('region',{name:'Selected file actions'})).toHaveCount(0);
 }
});

test('Library section selection preserves other groups at the limit and its minus deselects only that section',async({page,app})=>{
 await setup(page,app);await posters(page);await page.route(/\/api\/(?:entries|library-feed)\?/,route=>route.fulfill({json:{entries:entries(105),nextCursor:'unloaded-page',breadcrumbs:[],limit:100}}));await page.goto(app+'/library?group=day');const boxes=page.locator('.group-selector input');await expect(boxes).toHaveCount(2);await boxes.first().click();await boxes.nth(1).click();await expect(page.getByRole('region',{name:'Selected file actions'})).toContainText('100 selected');await expect(boxes.first()).toBeChecked();await mixed(boxes.nth(1),true);await expect(boxes.nth(1)).not.toBeChecked();await expect(page.locator('.toast')).toContainText('Some items in this section are not selected.');await boxes.nth(1).click();await mixed(boxes.nth(1),false);await expect(boxes.nth(1)).not.toBeChecked();await expect(boxes.first()).toBeChecked();await expect(page.locator('.media-card.selected-card')).toHaveCount(3);await expect(page.getByRole('region',{name:'Selected file actions'})).toContainText('3 selected');await expect(page.locator('.toast')).toHaveCount(0);
});

test('Album media section selection filters items by contribution permission and archived state',async({page,app})=>{
 const user=await setup(page,app);await posters(page);const id=crypto.randomUUID();let permission='OWNER',archived=0;const items=entries().map((entry,i)=>({...entry,owner:i%2?user.id:'another-user',album_contributor:i%2?user.id:'another-user'}));
 await page.route('**/api/albums/'+id+'/uploaders',route=>route.fulfill({json:{uploaders:[]}}));
 await page.route(url=>url.pathname==='/api/albums/'+id,route=>route.fulfill({json:{album:{id,title:'Grouped album',owner:'another-user',permission,archived},entries:items,nextCursor:'unloaded-page',contributors:[]}}));
 for(const width of [390,1280]){
  await page.setViewportSize({width,height:844});await page.goto(app+'/albums/'+id+'?group=day');const boxes=page.locator('.group-selector input');await expect(boxes).toHaveCount(2);await geometry(page,boxes.first());await boxes.first().click();await expect(page.getByRole('region',{name:'Selected album item actions'})).toContainText('3 selected');await page.locator('.album-media .selected-card .item-selector').first().click();await mixed(boxes.first(),true);await boxes.first().click();await expect(boxes.first()).toBeChecked();await boxes.nth(1).click();await boxes.first().click();await expect(page.locator('.album-media .selected-card')).toHaveCount(3);await capture(page,'album-'+width);
 }
 permission='CONTRIBUTE';await page.reload();await page.locator('.group-selector input').first().click();await expect(page.getByRole('region',{name:'Selected album item actions'})).toContainText('1 selected');await expect(page.locator('.album-media .selected-card')).toHaveCount(1);
 permission='VIEW';await page.reload();await expect(page.locator('.album-media .media-card')).toHaveCount(6);await expect(page.locator('.group-selector')).toHaveCount(0);
 permission='OWNER';archived=1;await page.reload();await expect(page.locator('.album-media .media-card')).toHaveCount(6);await expect(page.locator('.group-selector')).toHaveCount(0);
});

for(const kind of ['public','guest'])test(kind+' grouped collection selects only loaded downloadable items',async({page,app})=>{
 await posters(page);const id=kind==='public'?'p'.repeat(43):crypto.randomUUID();let allowDownload=true,requests=0;const items=entries().map(entry=>({...entry,type:'file',kind:'image'}));
 await page.route('**/api/'+kind+'/**',route=>{const url=new URL(route.request().url());if(url.pathname.endsWith('/invitation'))return route.fulfill({json:{title:'Guest album',email:'g***@example.test',status:'active',durationHours:24,accessExpires:Date.now()+86400000}});if(url.pathname.includes('thumbnail'))return route.fallback();requests++;return route.fulfill({json:{id,name:'Shared collection',type:'album',permission:'VIEW',allowDownload,expires:Date.now()+86400000,entries:items,nextCursor:'unloaded-page'}});});
 for(const width of [390,1280]){
  await page.setViewportSize({width,height:844});await page.goto(app+(kind==='public'?'/s/':'/guest/')+id);await page.getByRole('button',{name:'View options',exact:true}).click();const panel=page.getByRole('dialog',{name:'View options'});await panel.getByRole('button',{name:'Day',exact:true}).click();await panel.getByRole('button',{name:'Done',exact:true}).click();await expect(page.locator('.view-options-sheet')).toHaveCount(0);const boxes=page.locator('.group-selector input');await expect(boxes).toHaveCount(2);const before=requests;await geometry(page,boxes.first());await boxes.first().click();await expect(page.getByRole('region',{name:'Selected shared item actions'})).toContainText('3 selected');await page.locator('.selected-card .item-selector').first().click();await mixed(boxes.first(),true);await boxes.first().click();await expect(boxes.first()).toBeChecked();await boxes.nth(1).click();await boxes.first().click();await expect(page.locator('.selected-card')).toHaveCount(3);expect(requests).toBe(before);await capture(page,kind+'-'+width);await page.getByRole('button',{name:'Clear selection',exact:true}).click();await expect(boxes.nth(1)).not.toBeChecked();
 }
 allowDownload=false;await page.reload();await expect(page.locator('.media-card')).toHaveCount(6);await expect(page.locator('.group-selector')).toHaveCount(0);
});

test('grouped album lists select actionable albums and archive or restore them',async({page,app})=>{
 const user=await setup(page,app);const items=Array.from({length:3},(_,i)=>({id:crypto.randomUUID(),title:'Album '+i,owner:i===2?'other':user.id,permission:i===2?'VIEW':'OWNER',created:stamp,item_count:0,archived:0}));const calls:string[]=[];
 await page.route('**/api/albums?*',route=>{const archived=new URL(route.request().url()).searchParams.get('archived')==='1';return route.fulfill({json:{albums:items.filter(item=>!!item.archived===archived),nextCursor:null}});});
 await page.route('**/api/albums/*',route=>{const item=items.find(item=>route.request().url().endsWith(item.id))!;calls.push(item.id);item.archived=route.request().postDataJSON().archived?1:0;return route.fulfill({json:{album:item}});});
 await page.setViewportSize({width:390,height:844});await page.goto(app+'/albums');await page.getByRole('button',{name:'View options',exact:true}).click();const panel=page.getByRole('dialog',{name:'View options'});await panel.getByRole('button',{name:'Day',exact:true}).click();await panel.getByRole('button',{name:'Show results',exact:true}).click();await expect(page.locator('.view-options-sheet')).toHaveCount(0);
 const box=page.locator('.group-selector input');await expect(box).toHaveCount(1);await geometry(page,box);await box.click();await expect(page.getByRole('region',{name:'Selected album actions'})).toContainText('2 selected');await expect(page.locator('.selected-album')).toHaveCount(2);await page.getByRole('checkbox',{name:'Select album Album 0',exact:true}).click();await mixed(box,true);await box.click();await capture(page,'album-list-390');await page.getByRole('button',{name:'Archive selected',exact:true}).click();await expect(page.locator('.album-grid article')).toHaveCount(1);expect(calls).toEqual(items.slice(0,2).map(item=>item.id));
 await page.getByRole('button',{name:'View options',exact:true}).click();await panel.getByRole('button',{name:'Archived',exact:true}).click();await panel.getByRole('button',{name:'Show results',exact:true}).click();await expect(page.locator('.view-options-sheet')).toHaveCount(0);await box.click();await page.getByRole('button',{name:'Restore selected',exact:true}).click();await expect(page.locator('.album-grid article')).toHaveCount(0);expect(calls).toHaveLength(4);
});

test('grouped links retain other selections and revoke only selected links after confirmation',async({page,app})=>{
 await setup(page,app);let items=entries().map(item=>({...item,entry_id:item.id,expires:0}));const revoked:string[]=[];
 await page.route('**/api/shares?*',route=>route.fulfill({json:{shares:items,nextCursor:null}}));await page.route('**/api/shares/*',route=>{const id=route.request().url().split('/').pop()!;revoked.push(id);items=items.filter(item=>item.id!==id);return route.fulfill({json:{ok:true}});});
 await page.setViewportSize({width:390,height:844});await page.goto(app+'/shares');await page.getByRole('button',{name:'View options',exact:true}).click();const panel=page.getByRole('dialog',{name:'View options'});await panel.getByRole('button',{name:'Day',exact:true}).click();await panel.getByRole('button',{name:'Show results',exact:true}).click();await expect(page.locator('.view-options-sheet')).toHaveCount(0);await page.getByRole('button',{name:'Select links',exact:true}).click();const boxes=page.locator('.group-selector input');await expect(boxes).toHaveCount(2);await geometry(page,boxes.first());await boxes.first().click();await page.getByRole('checkbox',{name:'Select link Sample 1.png',exact:true}).click();await mixed(boxes.first(),true);await boxes.first().click();await boxes.nth(1).click();await boxes.first().click();await expect(page.getByRole('region',{name:'Selected link actions'})).toContainText('3 selected');await capture(page,'links-390');const expected=items.slice(3).map(item=>item.id);page.once('dialog',dialog=>dialog.accept());await page.getByRole('button',{name:'Revoke selected',exact:true}).click();await expect(page.locator('.share-groups .share-row')).toHaveCount(3);expect(revoked).toEqual(expected);
});

test('Library date-group control responds across its full touch target and keeps native states',async({page,app},info)=>{
 await setup(page,app);await posters(page);
 let requests=0;const items=entries();
 await page.route(/\/api\/(?:entries|library-feed)\?/,route=>{requests++;return route.fulfill({json:{entries:items,nextCursor:'unloaded-page',breadcrumbs:[],limit:100}});});
 const folder=join('factory/evidence/album-mobile-1016a/group-controls',process.env.GROUP_CIRCLE_BEFORE?'before':'after',info.project.name);mkdirSync(folder,{recursive:true});
 for(const width of [390,1280]){
  await page.setViewportSize({width,height:844});await page.goto(app+'/library?mode=media&group=day');
  const box=page.locator('.group-selector input').first(),target=box.locator('..'),selected=page.locator('.media-card.selected-card');
  await expect(box).toBeVisible();const before=requests;
  await target.click({position:{x:40,y:22}});await expect(selected).toHaveCount(3);await expect(box).toBeChecked();
  await page.locator('.selected-card .item-selector').first().click();await mixed(box,true);
  await page.screenshot({path:join(folder,width+'-mixed.png')});
  await target.click({position:{x:4,y:22}});await expect(selected).toHaveCount(3);await expect(box).toBeChecked();await mixed(box,false);
  await box.focus();await box.press('Space');await expect(selected).toHaveCount(0);await expect(box).not.toBeChecked();
  await page.screenshot({path:join(folder,width+'-unchecked.png')});
  expect(requests).toBe(before);
  if(!process.env.GROUP_CIRCLE_BEFORE){
   const face=await target.locator('.group-selector-face').evaluate(node=>{const style=getComputedStyle(node),bounds=node.getBoundingClientRect();return{radius:style.borderRadius,width:bounds.width,height:bounds.height};});
   expect(face).toEqual({radius:'50%',width:22,height:22});
   const thumbnail=await page.locator('.media-card .item-selector .selector-face').first().evaluate(node=>{const style=getComputedStyle(node);return{radius:style.borderRadius,width:parseFloat(style.width),height:parseFloat(style.height)};});
   // Tile circles follow the thumbnail rule: a round 26px mark on a dark disc, inside a 44px target.
   expect(thumbnail.radius).toBe('50%');expect(thumbnail.width).toBe(thumbnail.height);expect(thumbnail.width).toBe(26);
  }
 }
 if(!process.env.GROUP_CIRCLE_BEFORE&&info.project.name==='chromium'){
  await page.emulateMedia({forcedColors:'active'});
  const box=page.locator('.group-selector input').first();await box.focus();
  expect(await box.evaluate(node=>getComputedStyle(node).outlineStyle)).toBe('solid');
  await box.press('Space');await expect(box).toBeChecked();
 }
});
