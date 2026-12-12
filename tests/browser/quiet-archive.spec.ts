import {test as base,expect,type Page} from '@playwright/test';
import {spawn,type ChildProcess} from 'node:child_process';
import {mkdtempSync,rmSync,mkdirSync,existsSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import sharp from 'sharp';

const evidence='factory/evidence/quiet-archive-1020a';
const test=base.extend<{app:string}>({app:async({},use)=>{
 const directory=mkdtempSync(join(tmpdir(),'openbacky-quiet-archive-'));let child:ChildProcess|undefined;
 try{
  child=spawn('bun',['--no-env-file','server/index.ts'],{env:{...process.env,DATA_DIR:directory,HOST:'127.0.0.1',PORT:'0',PUBLIC_ORIGIN:'',SETUP_TOKEN:'quiet-archive-fixture-long-enough-key'},stdio:['ignore','pipe','pipe']});
  const url=await new Promise<string>((resolve,reject)=>{let logs='';const timer=setTimeout(()=>reject(Error(logs)),10000);child!.stderr!.on('data',d=>logs+=d);child!.stdout!.on('data',d=>{const match=/listening on 127.0.0.1:(\d+)/.exec(String(d));if(match){clearTimeout(timer);resolve('http://127.0.0.1:'+match[1]);}});child!.once('exit',()=>{clearTimeout(timer);reject(Error(logs));});});await use(url);
 }finally{if(child&&child.exitCode===null&&child.signalCode===null)await new Promise<void>(resolve=>{child!.once('exit',resolve);child!.kill('SIGTERM');});rmSync(directory,{recursive:true,force:true});}
}});
test.use({serviceWorkers:'block'});test.setTimeout(90000);
const widths=[320,390,768,1280];
async function fixture(page:Page,app:string){
 await page.request.post(app+'/api/auth/setup',{headers:{'X-Openbacky':'1'},data:{email:'quiet@example.test',password:'quiet-archive-fixture-password',setupToken:'quiet-archive-fixture-long-enough-key'}});
 const {user}=await(await page.request.get(app+'/api/auth/status')).json();
 const uploaders=[{key:'account:'+user.id,kind:'account',name:'You',initials:'YO',avatar_id:user.id},{key:'account:00000000-0000-4000-8000-000000000099',kind:'account',name:'Alex',initials:'AL',avatar_id:'00000000-0000-4000-8000-000000000099'}];
 const entries=Array.from({length:6},(_,i)=>({id:crypto.randomUUID(),name:'Archive '+(i+1)+'.png',kind:'file',mime:'image/png',preview_kind:'image',size:1024,created:Date.now(),modified:Date.now(),parent:null,connector_id:null,media_width:400,media_height:400,favourite:i%2,uploader:uploaders[i%2]}));
 await page.route('**/api/connectors*',route=>route.fulfill({json:{connectors:[{id:'00000000-0000-4000-8000-000000000088',name:'Family archive',files:12}],nextCursor:null}}));
 const requests:URL[]=[];
 const listing=(url:URL)=>{requests.push(url);const selected=url.searchParams.getAll('uploader');return entries.filter(e=>(!url.searchParams.get('favourite')||!!e.favourite)&&(!url.searchParams.get('filterName')||e.name.includes(url.searchParams.get('filterName')!))&&(!selected.length||selected.includes(e.uploader.key)));};
 await page.route(/\/api\/(?:entries|library-feed)\?/,route=>route.fulfill({json:{entries:listing(new URL(route.request().url())),nextCursor:null,breadcrumbs:[],limit:100}}));
 const poster=await sharp({create:{width:80,height:80,channels:3,background:'#759aaa'}}).png().toBuffer();
 await page.route('**/api/**/thumbnail*',route=>route.fulfill({contentType:'image/png',body:poster}));
 const {album}=await(await page.request.post(app+'/api/albums',{headers:{'X-Openbacky':'1'},data:{title:'Quiet archive'}})).json();
 await page.route('**/api/albums/'+album.id+'?*',route=>route.fulfill({json:{album,entries:listing(new URL(route.request().url())),nextCursor:null,contributors:[],contributorCount:0}}));
 await page.route('**/api/albums/'+album.id+'/uploaders*',route=>route.fulfill({json:{uploaders,nextCursor:null}}));
 return{entries,album,requests};
}
async function noOverflow(page:Page){expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);}
async function openOptions(page:Page){const trigger=page.getByRole('button',{name:'View options',exact:true});await trigger.focus();await trigger.press('Enter');const panel=page.getByRole('dialog',{name:'View options',exact:true});await expect(panel).toBeVisible();await expect(panel.getByRole('button',{name:'Close view options',exact:true})).toBeFocused();return{trigger,panel};}

test('Library View options keeps filtering, contextual selection, focus and horizontal actions usable',async({page,app},info)=>{
 await fixture(page,app);const directory=join(evidence,'production',info.project.name);mkdirSync(directory,{recursive:true});
 for(const width of widths){
  await page.setViewportSize({width,height:844});await page.goto(app+'/library?mode=media&group=none');await expect(page.locator('.media-card')).toHaveCount(6);
  await expect(page.locator('.collection-order')).toHaveCount(0);await expect(page.getByRole('button',{name:'Select loaded files',exact:true})).toHaveCount(0);
  const select=page.getByRole('button',{name:'Select',exact:true}),trigger=page.getByRole('button',{name:'View options',exact:true});
  const controls=await page.locator('.library-collection-toolbar .library-select,.library-collection-toolbar .controls-trigger').evaluateAll(nodes=>nodes.map(n=>{const r=n.getBoundingClientRect(),s=getComputedStyle(n);return{height:r.height,font:s.fontSize,colour:s.color,icon:n.querySelector('svg')!.getBoundingClientRect().width};}));
  expect(controls).toHaveLength(2);expect(controls[0]).toEqual(controls[1]);expect(controls[0].height).toBeGreaterThanOrEqual(44);// Below 1024px Select and View options are icon-only.
  expect(controls[0].font).toBe(width>=1024?'14px':'0px');expect(controls[0].icon).toBe(18);// Phones draw them as neutral ink circles.
  expect(controls[0].colour).toBe(width<=720?'rgb(26, 31, 41)':'rgb(88, 94, 106)');
  const {panel}=await openOptions(page);await expect(panel).toHaveCSS('background-color','rgb(255, 255, 255)');await expect(panel).toHaveCSS('background-image','none');expect(await page.evaluate(()=>document.body.style.overflow)).toBe('hidden');
  const close=panel.getByRole('button',{name:'Close view options',exact:true}),done=panel.getByRole('button',{name:'Done',exact:true});
  await close.focus();await close.press('Shift+Tab');await expect(done).toBeFocused();await done.press('Tab');await expect(close).toBeFocused();
  await panel.getByRole('button',{name:'Favourites',exact:true}).click();await done.click();await expect(panel).toHaveCount(0);await expect(trigger).toBeFocused();await expect(trigger.locator('.filter-count')).toHaveText('1');await expect(page.locator('.media-card')).toHaveCount(3);
  // Photos' Favourites chip shows the filter, so there is no second Favourites pill.
  const favourites=page.locator('.photos-chips').getByRole('button',{name:'Favourites',exact:true});await expect(favourites).toHaveAttribute('aria-pressed','true');await expect(page.getByRole('button',{name:'Remove favourites filter',exact:true})).toHaveCount(0);
  await favourites.click();await expect(page.locator('.media-card')).toHaveCount(6);await expect(trigger.locator('.filter-count')).toHaveCount(0);
  await openOptions(page);await panel.getByRole('searchbox',{name:'Filter by name'}).fill('Archive 1');await expect(page.locator('.media-card')).toHaveCount(1);await panel.getByRole('button',{name:'Favourites',exact:true}).click();await expect(trigger.locator('.filter-count')).toHaveText('2');await panel.getByRole('button',{name:'Clear filters',exact:true}).click();await expect(page.locator('.media-card')).toHaveCount(6);await expect(panel.getByRole('searchbox',{name:'Filter by name'})).toHaveValue('');await expect(done).toBeFocused();await page.keyboard.press('Escape');await expect(panel).toHaveCount(0);
  await select.click();await page.locator('.media-card .item-selector').first().click();const bar=page.getByRole('region',{name:'Selected file actions',exact:true});await expect(bar).toContainText('1 selected');
  await openOptions(page);await page.keyboard.press('Escape');await expect(panel).toHaveCount(0);await expect(bar).toContainText('1 selected');await expect(page.getByRole('button',{name:'Done',exact:true})).toBeVisible();
  const ys=await bar.locator('.selection-bar-actions>button').evaluateAll(nodes=>nodes.map(n=>Math.round(n.getBoundingClientRect().y)));expect(new Set(ys).size).toBe(1);
  const trash=bar.getByRole('button',{name:'Move to trash',exact:true});await trash.focus();await expect.poll(async()=>{const r=await trash.boundingBox(),v=await bar.locator('.selection-bar-actions').boundingBox();return r!.x>=v!.x-1&&r!.x+r!.width<=v!.x+v!.width+1;}).toBe(true);
  await page.screenshot({path:join(directory,'selection-'+width+'.png')});// Closing Photos' selection bar ends selecting.
  await bar.getByRole('button',{name:'Clear selection',exact:true}).click();await expect(bar).toHaveCount(0);await expect(page.getByRole('button',{name:'Select',exact:true})).toBeVisible();
  // Documents lives in Files now; Photos has no switch.
  await page.getByRole('link',{name:'Files',exact:true}).or(page.getByRole('navigation',{name:'Main',exact:true}).getByRole('button',{name:'Files',exact:true})).first().click();await page.getByRole('tab',{name:'Documents',exact:true}).click();await expect(page.getByRole('radio',{name:'Grid',exact:true})).toHaveCount(0);const layout=await openOptions(page);await expect(layout.panel.getByRole('radio',{name:'Grid',exact:true})).toBeVisible();await page.keyboard.press('Escape');
  await noOverflow(page);
 }
});

test('Album uploader choices and active chips live in View options without losing selection on dismissal',async({page,app})=>{
 test.skip(true,'Phase 6: choosing uploaders moved to the album header and dims other people’s photos; album-uploaders.spec covers it.');
 const {album}=await fixture(page,app);
 for(const width of widths){
  await page.setViewportSize({width,height:844});await page.goto(app+'/albums/'+album.id);await expect(page.locator('.album-media .media-card')).toHaveCount(6);await expect(page.locator('.uploader-chip')).toHaveCount(0);
  const {panel,trigger}=await openOptions(page);await panel.getByRole('button',{name:'You',exact:true}).click();await panel.getByRole('checkbox',{name:'Show uploader colours',exact:true}).check();await panel.getByRole('button',{name:'Show results',exact:true}).click();await expect(panel).toHaveCount(0);await expect(trigger.locator('.filter-count')).toHaveText('1');await expect(page.getByRole('button',{name:'Remove uploader filter',exact:true})).toBeVisible();
  await openOptions(page);await expect(panel.getByRole('button',{name:'You',exact:true})).toHaveAttribute('aria-pressed','true');await expect(panel.getByRole('checkbox',{name:'Show uploader colours',exact:true})).toBeChecked();await page.keyboard.press('Escape');await expect(panel).toHaveCount(0);
  await page.getByRole('button',{name:'Remove uploader filter',exact:true}).click();await expect(trigger.locator('.filter-count')).toHaveCount(0);await expect(page.locator('.album-media .media-card')).toHaveCount(6);
  await page.getByRole('button',{name:'Select',exact:true}).click();await page.locator('.album-media .item-selector').first().click();const actions=page.getByRole('region',{name:'Selected album item actions',exact:true});await expect(actions).toContainText('1 selected');await openOptions(page);await page.keyboard.press('Escape');await expect(panel).toHaveCount(0);await expect(actions).toContainText('1 selected');await page.getByRole('button',{name:'Done',exact:true}).click();await noOverflow(page);
 }
});

test('Storage locations keep smooth sage surfaces, selected counts and storage selection behavior',async({page,app})=>{
 await fixture(page,app);await page.addInitScript(()=>{const animate=Element.prototype.animate;Element.prototype.animate=function(this:Element,...args:Parameters<Element['animate']>){if(this.matches('.modal.sheet-portal'))document.documentElement.dataset.lastPanelAnimation='spring';return animate.apply(this,args);};});
 for(const width of widths){
  await page.setViewportSize({width,height:844});await page.goto(app+'/library?mode=media&group=none');await expect(page.locator('.media-card')).toHaveCount(6);const trigger=page.getByRole('button',{name:'Choose storage location',exact:true});await trigger.focus();await trigger.press('Enter');const choices=page.getByRole('navigation',{name:'Storage locations',exact:true});await expect(choices).toBeVisible();
  await page.mouse.move(0,0);const selected=choices.locator('[aria-pressed=true]');await expect(selected).toContainText('files');await expect(selected).toHaveCSS('background-color','rgb(250, 230, 223)');await expect(selected).toHaveCSS('color','rgb(176, 56, 36)');const unselected=choices.locator('[aria-pressed=false]').first();await expect(unselected).toHaveCSS('background-color','rgba(0, 0, 0, 0)');
  const surface=width<=720?page.getByRole('dialog',{name:'Choose storage location',exact:true}):page.locator('.storage-picker .dropdown-panel');await expect(surface).toHaveCSS('background-color','rgb(255, 255, 255)');await expect(surface).toHaveCSS('background-image','none');await expect.poll(()=>surface.evaluate(n=>{const r=n.getBoundingClientRect();return r.left>=0&&r.right<=innerWidth;})).toBe(true);await noOverflow(page);
  if(width<=720)await expect(surface.getByRole('button',{name:'Close storage picker',exact:true})).toHaveCSS('background-color','rgb(250, 230, 223)');
  const label=await unselected.getAttribute('aria-label');await unselected.click();await expect(choices).toHaveCount(0);await expect(trigger).toContainText(label!);await trigger.press('Enter');await expect(choices).toBeVisible();await page.keyboard.press('Escape');await expect(choices).toHaveCount(0);await expect(trigger).toBeFocused();
  // The phone sheet moves with its spring (Phase 8c), not CSS keyframes.
  if(width<=720)await expect(page.locator('html')).toHaveAttribute('data-last-panel-animation','spring');await noOverflow(page);
 }
});

test('Production background is plain harbour bg without a texture, panels stay smooth, and reduced motion and short sheets work',async({page,app},info)=>{
 await fixture(page,app);await page.emulateMedia({reducedMotion:'reduce'});await page.setViewportSize({width:390,height:844});const textureRequests:string[]=[];page.on('request',r=>{if(/paper-detail|\/textures\//.test(new URL(r.url()).pathname))textureRequests.push(r.url());});
 await page.goto(app+'/library?mode=media&group=none');await expect(page.locator('.media-grid .thumbnail img.ready')).toHaveCount(6);await expect(page.locator('.media-grid .thumbnail img').first()).toHaveCSS('opacity','1');await expect(page.locator('#quiet-comparison')).toHaveCount(0);
 expect(existsSync('static/textures/paper-detail.jpg')).toBe(false);for(const node of ['html','body'])await expect(page.locator(node)).toHaveCSS('background-image','none');await expect(page.locator('body')).toHaveCSS('background-color','rgb(246, 244, 241)');
 const directory=join(evidence,'production',info.project.name);mkdirSync(directory,{recursive:true});const screenshot=await page.screenshot({path:join(directory,'background.png'),scale:'css'});const header=await page.locator('.workspace>.app-page-header').boundingBox();const region={left:2,top:Math.ceil(header!.y+header!.height)+4,width:12,height:24};const actual=await sharp(screenshot).extract(region).removeAlpha().raw().toBuffer();
 let flatError=0;for(let i=0;i<actual.length;i++)flatError+=Math.abs(actual[i]-[242,246,245][i%3]);flatError/=actual.length;expect(flatError).toBeLessThan(1);expect(textureRequests).toEqual([]);await info.attach('background pixel comparison',{body:JSON.stringify({flatBackgroundMeanAbsoluteError:flatError}),contentType:'application/json'});
 // Reduced motion allows an immediate change or a short crossfade, never movement (plan, Motion).
 const {panel,trigger}=await openOptions(page);expect(await panel.evaluate(n=>n.getAnimations({subtree:true}).filter(a=>a.playState==='running').some(a=>{const frames=(a.effect as KeyframeEffect).getKeyframes();return ['transform','translate','scale'].some(p=>new Set(frames.map(f=>String((f as any)[p]??''))).size>1);}))).toBe(false);await expect(panel).toHaveCSS('background-image','none');const bounds=await panel.boundingBox();const smooth=await sharp(await page.screenshot({scale:'css'})).extract({left:8,top:Math.ceil(bounds!.y)+60,width:6,height:20}).removeAlpha().raw().toBuffer();expect([...smooth].every((v,i)=>Math.abs(v-[255,255,255][i%3])<=1)).toBe(true);
 const grip=await page.locator('.view-options-sheet .shell-sheet-handle').boundingBox();await page.mouse.move(grip!.x+grip!.width/2,grip!.y+grip!.height/2);await page.mouse.down();await page.mouse.move(grip!.x+grip!.width/2,grip!.y+600,{steps:8});await page.mouse.up();await expect(panel).toHaveCount(0);await expect(trigger).toBeFocused();
 await page.setViewportSize({width:320,height:360});await openOptions(page);const body=panel.locator('.shell-sheet-body');expect(await body.evaluate(n=>n.scrollHeight>n.clientHeight)).toBe(true);const close=panel.getByRole('button',{name:'Close view options',exact:true}),done=panel.getByRole('button',{name:'Done',exact:true});for(const button of [close,done]){const r=await button.boundingBox();expect(r!.y).toBeGreaterThanOrEqual(0);expect(r!.y+r!.height).toBeLessThanOrEqual(361);}await page.keyboard.press('Escape');await expect(panel).toHaveCount(0);await expect.poll(()=>page.evaluate(()=>document.body.style.overflow)).not.toBe('hidden');await noOverflow(page);
});
