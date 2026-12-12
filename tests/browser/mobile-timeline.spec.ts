import {test as base,expect,type Page} from '@playwright/test';
import {spawn,type ChildProcess} from 'node:child_process';
import {mkdtempSync,rmSync,mkdirSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import sharp from 'sharp';

const test=base.extend<{app:string}>({app:async({},use)=>{
 const directory=mkdtempSync(join(tmpdir(),'openbacky-timeline-'));let child:ChildProcess|undefined;
 try{
  child=spawn('bun',['server/index.ts'],{env:{...process.env,DATA_DIR:directory,HOST:'127.0.0.1',PORT:'0',PUBLIC_ORIGIN:'',SETUP_TOKEN:'timeline-fixture-long-enough-key'},stdio:['ignore','pipe','pipe']});
  const url=await new Promise<string>((resolve,reject)=>{let logs='';const timer=setTimeout(()=>reject(Error(logs)),10000);child!.stderr!.on('data',data=>logs+=data);child!.stdout!.on('data',data=>{const match=/listening on 127.0.0.1:(\d+)/.exec(String(data));if(match){clearTimeout(timer);resolve('http://127.0.0.1:'+match[1]);}});child!.once('exit',()=>{clearTimeout(timer);reject(Error(logs));});});await use(url);
 }finally{if(child&&child.exitCode===null&&child.signalCode===null)await new Promise<void>(resolve=>{child!.once('exit',resolve);child!.kill('SIGTERM');});rmSync(directory,{recursive:true,force:true});}
}});
test.use({serviceWorkers:'block'});
const albumId='11111111-1111-4111-8111-111111111111';
function items(count:number,year:number){return Array.from({length:count},(_,index)=>({id:crypto.randomUUID(),name:`Sample ${year}-${index}.png`,kind:'file',mime:'image/png',preview_kind:'image',size:100,created:new Date(year,11-Math.floor(index/3),10).getTime(),modified:0,parent:null,connector_id:null,media_width:400,media_height:400}));}
async function fixture(page:Page,app:string,kind:string,options:{short?:boolean;failure?:boolean;delay?:boolean;title?:string;mode?:string;storage?:boolean;mixedDates?:boolean}={}){
 await page.request.post(app+'/api/auth/setup',{headers:{'X-Openbacky':'1'},data:{email:'timeline@example.test',password:'timeline-test-password',setupToken:'timeline-fixture-long-enough-key'}});
 const {user}=await(await page.request.get(app+'/api/auth/status')).json();
 const initial=items(options.short?2:36,2026),older=items(9,2015),state={requests:0,limits:[] as (string|null)[],fail:!!options.failure,delay:!!options.delay,release:()=>{}};
 if(options.mode==='documents')for(const entry of initial){entry.name=entry.name.replace('.png','.pdf');entry.mime='application/pdf';entry.preview_kind='pdf';}
 // Two sets share May 10, but only under their respective date bases.
 const uploadMorning=options.mixedDates?await page.evaluate(()=>new Date(2020,4,10,8).getTime()):0;
 const mixed=options.mixedDates?[...initial,...older].map(entry=>({...entry,capture_time:entry.created})).concat(
  ...['taken','added'].map(basis=>items(9,2020).map((entry,i)=>{
   const target=Date.UTC(2020,4,10,8+i);
   return {...entry,name:basis+'-'+i+'.png',created:basis==='added'?uploadMorning+i*3600000:Date.UTC(2026,7,10,8+i),capture_time:basis==='taken'?target:Date.UTC(2012,2,1,8+i)};
  }))
 ):[];
 function mixedTime(entry:typeof mixed[number],sort:string|null){return sort==='uploaded'?entry.created:entry.capture_time;}
 const storageId='22222222-2222-4222-8222-222222222222';
 if(options.storage)await page.route('**/api/connectors*',route=>route.fulfill({json:{connectors:[{id:storageId,name:'Family photographs and important documents archive',files:36}],nextCursor:null}}));
 const poster=await sharp({create:{width:80,height:80,channels:3,background:'#759aaa'}}).png().toBuffer();
 await page.route('**/api/**/thumbnail*',route=>route.fulfill({contentType:'image/png',body:poster}));
 await page.route('**/api/albums/*/uploaders',route=>route.fulfill({json:{uploaders:[]}}));
 // Photos asks the server which months hold items, so the sheet knows years it has not loaded.
 await page.route('**/api/library-feed/months?*',route=>{
  const sort=new URL(route.request().url()).searchParams.get('sort'),months=new Map<string,number>();
  const stamps=mixed.length?mixed.map(entry=>mixedTime(entry,sort)):[...initial,...older].map(entry=>entry.created);
  for(const stamp of stamps){const date=new Date(stamp),key=date.getFullYear()+'-'+String(date.getMonth()+1).padStart(2,'0');months.set(key,(months.get(key)||0)+1);}
  return route.fulfill({json:{months:[...months].map(([month,count])=>({month,count}))}});
 });
 await page.route(url=>kind==='library'?['/api/library-feed','/api/entries'].includes(url.pathname):url.pathname==='/api/albums/'+albumId,async route=>{
  const more=new URL(route.request().url()).searchParams.has('cursor');
  if(more){state.requests++;state.limits.push(new URL(route.request().url()).searchParams.get('limit'));if(state.delay)await new Promise<void>(resolve=>state.release=resolve);if(state.fail)return route.fulfill({status:503,json:{error:'Timeline fixture unavailable.'}});}
  const sort=new URL(route.request().url()).searchParams.get('sort');
  const sorted=mixed.toSorted((a,b)=>mixedTime(b,sort)-mixedTime(a,sort));
  const batch=mixed.length?(more?sorted.slice(initial.length):sorted.slice(0,initial.length)):more?older:initial;
  const entries=batch.map(entry=>({...entry,owner:user.id}));
  return route.fulfill({json:{entries,nextCursor:more||options.short?null:'older-page',breadcrumbs:[],limit:100,album:{id:albumId,title:options.title||'Years of memories',owner:user.id,permission:'OWNER',item_count:45}}});
 });
 await page.goto(app+(kind==='library'?'/library?mode='+(options.mode||'media')+'&group=month'+(options.storage?'&storage='+storageId:''):'/albums/'+albumId+'?group=month'));
 await expect(page.locator(kind==='library'&&options.mode&&options.mode!=='media'?'.file-row':'.media-card')).toHaveCount(initial.length);
 return{initial,older,state,mixed};
}
// The rail's month bubble opens Jump to a date; the heading calendars are named "Jump to a date from …".
const monthBubble=(page:Page)=>page.getByRole('button',{name:/^Jump to a date, currently /});
// A real touch tap where the browser has touch: iOS WebKit sends no click for the fixed rail, so the bubble opens the sheet on the tap itself.
async function jumpTo(page:Page,date:string){const bubble=monthBubble(page);if(await page.evaluate(()=>matchMedia('(pointer:coarse)').matches))await bubble.tap();else await bubble.click();const sheet=page.getByRole('dialog',{name:'Jump to a date',exact:true});await expect(sheet).toBeVisible();await sheet.getByLabel('Or pick a day').fill(date);await expect(sheet).toHaveCount(0);}
async function beginScrolling(page:Page){await page.evaluate(()=>window.scrollBy(0,32));await expect(page.getByRole('slider',{name:'Fast scroll through loaded items'})).toBeVisible();}

for(const short of [false,true])for(const width of [390,1280])test(`album menu stays above controls with ${short?'short':'scrollable'} content at ${width}px`,async({page,app},info)=>{
 await page.setViewportSize({width,height:844});await fixture(page,app,'album',{short,title:'Wiggles with babies'});
 await expect(page.locator('.mobile-timeline')).toHaveCount(short||width>720?0:1);
 if(!short&&width<=720)await beginScrolling(page);
 await page.getByRole('button',{name:'More album actions',exact:true}).click();
 const panel=page.locator('.album-more-sheet');await expect(panel).toBeVisible();
 await expect(page.getByRole('slider',{name:'Fast scroll through loaded items'})).toBeHidden();
 // The sheet grows in and cascades its actions; hit-test once it rests.
 await panel.evaluate(node=>Promise.all(node.getAnimations({subtree:true}).filter(animation=>animation.effect?.getComputedTiming().endTime!==Infinity).map(animation=>animation.finished.catch(()=>{}))));
 const phase=process.env.ALBUM_MENU_PHASE;
 if(phase){const dir=join('factory/evidence/album-menu-layer-1018a',phase,info.project.name);mkdirSync(dir,{recursive:true});await page.screenshot({path:join(dir,`${short?'short':'scrollable'}-${width}.png`)});}
 const covered=await panel.evaluate(panel=>Array.from(panel.querySelectorAll('button')).flatMap(button=>{
  const b=button.getBoundingClientRect(),hits:string[]=[];
  for(let x=b.left+6;x<b.right-5;x+=8)for(let y=b.top+6;y<b.bottom-5;y+=8){
   const top=document.elementFromPoint(x,y);if(top&&!button.contains(top))hits.push(top.getAttribute('aria-label')||top.textContent?.trim()||top.tagName);
  }
  return hits;
 }));expect(covered).toEqual([]);
 await panel.getByRole('button',{name:'Edit album',exact:true}).click();await expect(page.getByRole('dialog',{name:'Edit album',exact:true})).toBeVisible();
 await page.getByRole('dialog',{name:'Edit album',exact:true}).getByRole('button',{name:'Close dialog',exact:true}).click();await expect(page.getByRole('dialog',{name:'Edit album',exact:true})).toHaveCount(0);
 await page.getByRole('button',{name:'More album actions',exact:true}).click();await expect(panel).toBeVisible();await page.keyboard.press('Escape');await expect(panel).toHaveCount(0);
 await page.getByRole('button',{name:'More album actions',exact:true}).click();await expect(panel).toBeVisible();await page.locator('.shell-sheet-backdrop').click({position:{x:5,y:5}});await expect(panel).toHaveCount(0);
 if(!short&&width<=720)await beginScrolling(page);
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
});

for(const mode of ['media','documents','files'])test('Library '+mode+' controls fit with storage and selection',async({page,app},info)=>{
 await fixture(page,app,'library',{mode,storage:true});
 const directory=join('factory/evidence/album-controls-fit-1017b/library',process.env.LIBRARY_FIT_PHASE||'after',info.project.name);mkdirSync(directory,{recursive:true});
 const problems:string[]=[];
 for(const width of [320,390,600,800,1280]){
  await page.setViewportSize({width,height:844});await page.evaluate(()=>scrollTo(0,0));await page.reload();await expect(page.locator(mode==='media'?'.media-card':'.file-row')).toHaveCount(36);
  for(const selected of [false,true]){
   if(selected){await page.getByRole('button',{name:'Select',exact:true}).click();await page.locator('.group-selector input').first().check();await expect(page.locator('.selection-bar-count')).toContainText('selected');}
   const defects=await page.evaluate(()=>{
    const problems:string[]=[];
    // Photos' chip row scrolls sideways, so only the row itself must fit; its chips may run past the edge.
    const chips=document.querySelector('.photos-toolbar .chip-row');if(chips){const r=chips.getBoundingClientRect();if(r.left<0||r.right>innerWidth)problems.push('chip row outside viewport');}
    for(const selector of ['.app-page-header button','.library-browse-tools button:not(.chip-row *)','.bulk-count>span,.bulk-count strong,.bulk-clear,.bulk-summary,.bulk-actions','.selection-bar-top>*','.selection-bar-actions button']){
     const nodes=Array.from(document.querySelectorAll(selector)).filter(node=>{const b=node.getBoundingClientRect();return b.width&&b.height;});
     const boxes=nodes.map(node=>({node,r:node.getBoundingClientRect()}));
     for(let i=0;i<boxes.length;i++){const {node,r}=boxes[i];if(r.left<0||r.right>innerWidth)problems.push('outside viewport: '+node.textContent);for(let j=i+1;j<boxes.length;j++){const b=boxes[j].r;if(Math.min(r.right,b.right)>Math.max(r.left,b.left)+1&&Math.min(r.bottom,b.bottom)>Math.max(r.top,b.top)+1)problems.push('intersecting: '+node.textContent+' / '+boxes[j].node.textContent);}}
    }
    return problems;
   });
   if(selected){const strip='.selection-bar-actions',actions=page.locator(strip),last=actions.locator('button').last();await last.focus();const reachable=await last.evaluate((button,strip)=>{const b=button.getBoundingClientRect(),bounds=button.closest(strip)!.getBoundingClientRect();return b.left>=bounds.left-1&&b.right<=bounds.right+1;},strip);expect(reachable).toBe(true);}
   await page.screenshot({path:join(directory,mode+'-'+width+(selected?'-select':'')+'.png')});problems.push(...defects.map(issue=>width+' '+selected+': '+issue));
   await page.locator('.library-collection-toolbar').evaluate(node=>scrollTo(0,node.getBoundingClientRect().top+scrollY-24));await page.waitForTimeout(50);
   // The arched header's 30px curved bottom lets content show at its corners, so only its flat part must cover the controls.
   // Its painted arch ignores the pointer, so make it hit-testable while checking what is on top.
   const archProbe=await page.addStyleTag({content:'.shell-header-arch{pointer-events:auto!important}'});
  const covered=await page.locator('.app-page-header').evaluate(header=>{const r=header.getBoundingClientRect();return Array.from(document.querySelectorAll('.library-browse-tools button')).some(node=>{const b=node.getBoundingClientRect(),left=Math.max(r.left,b.left),right=Math.min(r.right,b.right),top=Math.max(r.top,b.top),bottom=Math.min(r.bottom-30,b.bottom);return right>left&&bottom>top&&!header.contains(document.elementFromPoint((left+right)/2,(top+bottom)/2));});});
   await archProbe.evaluate(node=>node.remove());if(covered)problems.push(width+' '+selected+': controls over sticky header');
   await page.screenshot({path:join(directory,mode+'-'+width+(selected?'-select':'')+'-scrolled.png')});
   await page.evaluate(()=>scrollTo(0,0));
  }
  await page.getByRole('button',{name:'Choose storage location'}).click();const choices=page.getByRole('navigation',{name:'Storage locations',exact:true});await expect(choices).toBeVisible();await choices.getByRole('button',{name:'Family photographs and important documents archive',exact:true}).click();await expect(choices).toBeHidden();
 }
 expect(problems).toEqual([]);
});

test('album controls fit and scroll behind the pinned title',async({page,app},info)=>{
 await fixture(page,app,'album',{title:'Wiggles with babies'});
 const directory=join('factory/evidence/album-controls-fit-1017b',process.env.ALBUM_FIT_PHASE||'after',info.project.name);mkdirSync(directory,{recursive:true});
 const problems:string[]=[];
 for(const width of [320,390,720,1280]){
  await page.setViewportSize({width,height:844});await page.evaluate(()=>scrollTo(0,0));
  await page.evaluate(()=>Promise.all(document.getAnimations().filter(a=>a.timeline===document.timeline&&a.effect?.getTiming().iterations!==Infinity).map(a=>a.finished.catch(()=>{}))));await page.reload();await expect(page.locator('.media-card')).toHaveCount(36);
  const title=await page.locator('.app-page-title').boundingBox(),transfers=await page.locator('.transfers-entry-row').boundingBox();expect(title!.x+title!.width).toBeLessThanOrEqual(transfers!.x);
  const controls=page.locator('.album-detail-tools button');
  const boxes=await controls.evaluateAll(nodes=>nodes.map(node=>{const r=node.getBoundingClientRect();return{x:r.x,y:r.y,right:r.right,bottom:r.bottom};}));
  for(let i=0;i<boxes.length;i++){expect(boxes[i].x).toBeGreaterThanOrEqual(0);expect(boxes[i].right).toBeLessThanOrEqual(width);for(let j=i+1;j<boxes.length;j++)expect(boxes[i].right<=boxes[j].x||boxes[j].right<=boxes[i].x||boxes[i].bottom<=boxes[j].y||boxes[j].bottom<=boxes[i].y).toBe(true);}
  await page.screenshot({path:join(directory,`album-${width}-initial.png`)});
  if(width>720)continue;
  await page.locator('.album-detail-tools').evaluate(node=>scrollTo(0,node.getBoundingClientRect().top+scrollY-24));
  await page.waitForTimeout(50);
  const archProbe=await page.addStyleTag({content:'.shell-header-arch{pointer-events:auto!important}'});
  const covered=await page.locator('.app-page-header').evaluate(header=>{
   const r=header.getBoundingClientRect();return Array.from(document.querySelectorAll('.album-detail-tools button,.album-share-icon')).filter(node=>{const b=node.getBoundingClientRect(),left=Math.max(r.left,b.left),right=Math.min(r.right,b.right),top=Math.max(r.top,b.top),bottom=Math.min(r.bottom-30,b.bottom);return right>left&&bottom>top&&!header.contains(document.elementFromPoint((left+right)/2,(top+bottom)/2));}).map(node=>node.getAttribute('aria-label')||node.textContent);
  });
  await archProbe.evaluate(node=>node.remove());await page.screenshot({path:join(directory,`album-${width}-scrolled.png`)});if(covered.length)problems.push(width+': '+covered.join(', '));
 }
 expect(problems).toEqual([]);
});

for(const kind of ['library','album'])test(kind+' timeline fades about 1.6 seconds after scrolling stops and returns on scroll',async({page,app},info)=>{
 await page.setViewportSize({width:390,height:844});await fixture(page,app,kind);await page.clock.install();await beginScrolling(page);
 const navigation=page.getByRole('navigation',{name:'Fast collection navigation'});
 const directory=join('factory/evidence/album-controls-fit-1017b/after',info.project.name);mkdirSync(directory,{recursive:true});
 await page.clock.runFor(1500);await expect(navigation).toBeVisible();await page.screenshot({path:join(directory,kind+'-scrolling.png')});
 await page.evaluate(()=>scrollBy(0,20));await page.clock.runFor(1500);await expect(navigation).toBeVisible();
 await page.clock.runFor(750);await expect(navigation).toBeHidden();await expect(page.locator('.mobile-timeline')).toHaveAttribute('inert','');await page.screenshot({path:join(directory,kind+'-idle.png')});
 await beginScrolling(page);await expect(navigation).not.toHaveAttribute('inert','');
});

test('timeline stays available during a held drag or keyboard focus',async({page,app})=>{
 await page.setViewportSize({width:390,height:844});await fixture(page,app,'album');await page.clock.install();await beginScrolling(page);
 const slider=page.getByRole('slider',{name:'Fast scroll through loaded items'}),rail=page.locator('.mobile-timeline');
 const bounds=await slider.boundingBox();await page.mouse.move(bounds!.x+bounds!.width/2,bounds!.y+20);await page.mouse.down();await page.clock.runFor(2500);await expect(rail).toBeVisible();
 await page.mouse.up();await page.clock.runFor(2250);await expect(rail).toBeHidden();
 await beginScrolling(page);await page.keyboard.press('Tab');await slider.focus();await slider.press('ArrowDown');await page.clock.runFor(2500);await expect(rail).toBeVisible();
 await page.getByRole('button',{name:'All albums',exact:true}).focus();await page.clock.runFor(2250);await expect(rail).toBeHidden();
});

for(const kind of ['library','album'])test(kind+' timeline waits for vertical scrolling and fills the available screen height',async({page,app},info)=>{
 await page.setViewportSize({width:390,height:844});await fixture(page,app,kind);
 const navigation=page.getByRole('navigation',{name:'Fast collection navigation'}),slider=page.getByRole('slider',{name:'Fast scroll through loaded items'});
 const directory=join('factory/evidence/timeline-calendar-1017a/full-height',process.env.TIMELINE_EVIDENCE_PHASE||'after',info.project.name);mkdirSync(directory,{recursive:true});await page.screenshot({path:join(directory,kind+'-initial.png')});
 await expect(navigation).toBeHidden();await expect(page.locator('.group-date-jump').first()).toBeVisible();
 await page.evaluate(()=>window.dispatchEvent(new Event('scroll')));await expect(navigation).toBeHidden();
 await beginScrolling(page);const bounds=await slider.boundingBox(),rail=await navigation.boundingBox();
 // The rail ends above the floating Add button on Photos.
 expect(bounds!.height).toBeGreaterThan(kind==='library'?420:550);expect(rail!.y).toBeGreaterThanOrEqual(80);expect(rail!.y+rail!.height).toBeLessThanOrEqual(kind==='library'?680:748);
 await page.screenshot({path:join(directory,kind+'-revealed.png')});
 await page.evaluate(()=>window.scrollTo(0,0));await expect(navigation).toBeVisible();
 await page.reload();await expect(page.locator('.media-card')).toHaveCount(36);await expect(navigation).toBeHidden();
});

test('a touch swipe reveals the rail without intercepting page scrolling',async({browser,browserName,app})=>{
 test.skip(browserName!=='chromium','Chromium CDP drives native browser touch input.');
 const context=await browser.newContext({viewport:{width:390,height:844},hasTouch:true,serviceWorkers:'block'});
 try{
  const page=await context.newPage();await fixture(page,app,'album');
  await expect(page.getByRole('navigation',{name:'Fast collection navigation'})).toBeHidden();
  const session=await context.newCDPSession(page);
  await session.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:195,y:650,id:1}]});
  for(const y of [610,570,530,490,450])await session.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:195,y,id:1}]});
  await session.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
  await expect.poll(()=>page.evaluate(()=>scrollY)).toBeGreaterThan(50);
  await expect(page.getByRole('slider',{name:'Fast scroll through loaded items'})).toBeVisible();
 }finally{await context.close();}
});

for(const kind of ['library','album'])test(kind+' mobile timeline drags loaded items and jumps across unloaded years',async({page,app},info)=>{
 await page.setViewportSize({width:390,height:844});const {older,state}=await fixture(page,app,kind);
 await beginScrolling(page);
 const navigation=page.getByRole('navigation',{name:'Fast collection navigation'}),slider=page.getByRole('slider',{name:'Fast scroll through loaded items'});
 await expect(navigation).toBeVisible();await expect(slider).toBeVisible();
 if(kind==='album')expect(await page.getByRole('button',{name:'Share album',exact:true}).evaluate(button=>{const bounds=button.getBoundingClientRect();return button.contains(document.elementFromPoint(bounds.x+bounds.width/2,bounds.y+bounds.height/2));})).toBe(true);
 await expect(page.locator('.group-date-jump').first()).toBeHidden();
 // No reserved gutter: the grid keeps the full width and the rail floats over it on a transparent track.
 const grid=(await page.locator(kind==='album'?'.album-date-groups':'#library-view-panel').boundingBox())!,rail=(await navigation.boundingBox())!;
 expect(grid.x+grid.width).toBeGreaterThan(rail.x+rail.width/2);
 expect(await slider.evaluate(node=>getComputedStyle(node).paddingRight+'|'+getComputedStyle(node.closest('.workspace')!.querySelector(':is(.album-date-groups,#library-view-panel)')!).paddingRight)).not.toContain('20px');
 const bounds=await slider.boundingBox();await page.mouse.move(bounds!.x+bounds!.width/2,bounds!.y+20);await page.mouse.down();await page.mouse.move(bounds!.x+bounds!.width/2,bounds!.y+bounds!.height-22,{steps:8});await page.mouse.up();
 await expect.poll(()=>page.evaluate(()=>scrollY)).toBeGreaterThan(300);expect(state.requests).toBe(0);
 const bubble=monthBubble(page);await expect(bubble).toBeVisible();await expect(bubble).toContainText('2026');await expect(bubble).toContainText('Loaded items');await expect(bubble).toHaveAccessibleName(/^Jump to a date, currently [A-Z][a-z]+ 2026$/);
 const directory=join('factory/evidence/timeline-calendar-1017a/after',info.project.name);mkdirSync(directory,{recursive:true});await page.screenshot({path:join(directory,kind+'-drag.png')});
 await jumpTo(page,'2015-06-01');
 await expect(page.locator('.media-card')).toHaveCount(45);expect(state.requests).toBe(1);
 const nearest=page.locator('[data-entry-id="'+older.at(-1)!.id+'"]');await expect(nearest).toBeVisible();
 await expect(page.locator('.timeline-status')).toContainText('Nearest available date');await page.screenshot({path:join(directory,kind+'-date.png')});
 await page.setViewportSize({width:320,height:740});expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
 await page.setViewportSize({width:1280,height:844});await expect(navigation).toBeHidden();await expect(page.locator('.group-date-jump').first()).toBeVisible();await page.screenshot({path:join(directory,kind+'-desktop.png')});
});

test('library Jump to a date offers every year the server reports before older pages load',async({page,app},info)=>{
 await page.setViewportSize({width:390,height:844});const {older,state}=await fixture(page,app,'library');
 const directory=join('factory/evidence/timeline-months-1128a',process.env.TIMELINE_MONTHS_PHASE||'after',info.project.name);mkdirSync(directory,{recursive:true});
 await beginScrolling(page);
 const bubble=monthBubble(page);if(await page.evaluate(()=>matchMedia('(pointer:coarse)').matches))await bubble.tap();else await bubble.click();
 const sheet=page.getByRole('dialog',{name:'Jump to a date',exact:true});await expect(sheet).toBeVisible();
 const years=sheet.getByRole('group',{name:'Year',exact:true});await expect(years.getByRole('button')).toHaveText(['2026','2015']);
 await years.getByRole('button',{name:'2015',exact:true}).click();
 // A complete server calendar disables months outside the current date basis.
 const months=sheet.getByRole('group',{name:'Months in 2015',exact:true});
 await expect(months.getByRole('button',{name:'Dec 2015',exact:true})).toHaveClass(/\bhas\b/);
 await expect(months.getByRole('button',{name:'Jun 2015, nothing here',exact:true})).toBeDisabled();await page.screenshot({path:join(directory,'01-years-from-server.png')});
 await months.getByRole('button',{name:'Dec 2015',exact:true}).click();
 // The jump asks for full pages, so a long way back takes half the round trips.
 await expect(page.locator('.media-card')).toHaveCount(45);expect(state.requests).toBe(1);expect(state.limits).toEqual(['200']);
 await expect(page.locator('[data-entry-id="'+older[0].id+'"]')).toBeInViewport();
 await expect(page.locator('.timeline-status')).toContainText('Showing that month');await page.screenshot({path:join(directory,'02-jumped-to-dec-2015.png')});
});

test('Photos jumps to captures or uploads on the same date when the sort changes',async({page,app},info)=>{
 await page.setViewportSize({width:390,height:844});await page.emulateMedia({reducedMotion:'reduce'});
 const {mixed}=await fixture(page,app,'library',{mixedDates:true});
 const sheet=page.getByRole('dialog',{name:'Jump to a date',exact:true});
 for(const basis of ['taken','added']){
  if(basis==='added')await page.getByRole('button',{name:'Recently added',exact:true}).click();
  await beginScrolling(page);
  const bubble=monthBubble(page);
  if(await page.evaluate(()=>matchMedia('(pointer:coarse)').matches))await bubble.tap();else await bubble.click();
  await expect(sheet).toBeVisible();
  const directory=join('factory/evidence/photos-date-jump-1207a',process.env.PICKER_PHASE||'after',info.project.name);
  mkdirSync(directory,{recursive:true});await page.screenshot({path:join(directory,basis+'-sheet.png')});
  await expect(sheet).toContainText(basis==='taken'?'Jump by date taken.':'Jump by date added to openBacky.');
  await expect(sheet.getByRole('button',{name:'2012',exact:true})).toHaveCount(basis==='taken'?1:0);
  if(basis==='taken'){
   await sheet.getByRole('button',{name:'2020',exact:true}).click();
   await sheet.getByRole('button',{name:'May 2020',exact:true}).click();
  }else await sheet.getByLabel('Or pick a day').fill('2020-05-10');
  const entry=mixed.find(entry=>entry.name===basis+'-8.png')!;
  const tile=page.locator('[data-entry-id="'+entry.id+'"]');
  await expect(tile).toBeInViewport();
  await expect.poll(()=>tile.evaluate(node=>Math.abs(node.getBoundingClientRect().top-parseFloat(getComputedStyle(node).scrollMarginTop)))).toBeLessThan(3);
  await page.screenshot({path:join(directory,basis+'-landing.png')});
 }
});

test('thumbnails a long scroll passes over give way to the tiles in view',async({page,app})=>{
 await page.setViewportSize({width:390,height:844});await fixture(page,app,'library');
 // Count, per entry, the thumbnail fetches the page starts and the ones it cancels.
 await page.addInitScript(()=>{const loads:Record<string,{started:number;cancelled:number}>={},original=window.fetch;Object.assign(window,{thumbnailLoads:loads});window.fetch=(input,init)=>{const id=/\/entries\/([^/]+)\/thumbnail/.exec(String(input instanceof Request?input.url:input))?.[1],signal=init?.signal;if(id&&signal){const load=loads[id]||={started:0,cancelled:0};load.started++;signal.addEventListener('abort',()=>load.cancelled++);}return original(input,init);};});
 const loads=()=>page.evaluate(()=>(window as any).thumbnailLoads as Record<string,{started:number;cancelled:number}>);
 // Hold every thumbnail, so the first screen's loads are still running when the page leaves it.
 const held:import('@playwright/test').Route[]=[],hold=(route:import('@playwright/test').Route)=>{held.push(route);};await page.route('**/api/**/thumbnail*',hold);
 await page.reload();await expect(page.locator('.media-card')).toHaveCount(36);
 const top=await page.locator('[data-entry-id]').evaluateAll(nodes=>nodes.slice(0,6).map(node=>(node as HTMLElement).dataset.entryId!));
 await expect.poll(async()=>{const now=await loads();return top.every(id=>now[id]?.started);}).toBe(true);
 await page.evaluate(()=>scrollTo({top:document.documentElement.scrollHeight,behavior:'instant'}));
 await expect.poll(async()=>{const now=await loads();return top.map(id=>now[id].started-now[id].cancelled);}).toEqual(top.map(()=>0));
 // Back at the top, the first tiles load again.
 await page.unroute('**/api/**/thumbnail*',hold);for(const route of held)await route.fallback().catch(()=>{});
 await page.evaluate(()=>scrollTo({top:0,behavior:'instant'}));
 await expect(page.locator('.media-card').first().locator('img.ready')).toBeVisible();
});

test('mobile date jump reports failures and can retry without clearing selected media',async({page,app})=>{
 await page.setViewportSize({width:390,height:844});const {state}=await fixture(page,app,'library',{failure:true});
 await beginScrolling(page);
 await page.locator('.group-selector input').first().click();await expect(page.locator('.selected-card')).toHaveCount(3);
 await jumpTo(page,'2015-06-01');await expect(page.locator('.timeline-status')).toContainText('Couldn’t reach');await expect(page.locator('.selected-card')).toHaveCount(3);
 state.fail=false;await jumpTo(page,'2015-06-01');await expect(page.locator('.media-card')).toHaveCount(45);await expect(page.locator('.selected-card')).toHaveCount(3);
});

test('stopping a date jump lets the current page finish without moving the viewport',async({page,app})=>{
 await page.setViewportSize({width:390,height:844});const {state}=await fixture(page,app,'album',{delay:true});
 await beginScrolling(page);
 await jumpTo(page,'2015-06-01');await expect(page.getByRole('button',{name:'Stop date jump'})).toBeVisible();await expect.poll(()=>state.requests).toBe(1);
 await page.getByRole('button',{name:'Stop date jump'}).click();const top=await page.evaluate(()=>scrollY);state.release();await expect(page.locator('.media-card')).toHaveCount(45);expect(await page.evaluate(()=>scrollY)).toBe(top);
});

for(const kind of ['library','album'])test(kind+' short collections have no month bubble or scroll rail',async({page,app},info)=>{
 await page.setViewportSize({width:390,height:844});await fixture(page,app,kind,{short:true});
 await expect(page.getByRole('slider')).toHaveCount(0);
 const directory=join('factory/evidence/timeline-calendar-1017a',process.env.TIMELINE_EVIDENCE_PHASE||'after',info.project.name);mkdirSync(directory,{recursive:true});await page.screenshot({path:join(directory,kind+'-short.png')});
 await expect(page.getByRole('navigation',{name:'Fast collection navigation'})).toHaveCount(0);
 await expect(monthBubble(page)).toHaveCount(0);
 await expect(page.locator('.group-date-jump').first()).toBeVisible();
});

test('month bubble follows scrollability after resize and navigation to a short collection',async({page,app})=>{
 await page.setViewportSize({width:390,height:844});await fixture(page,app,'library');
 await beginScrolling(page);
 const navigation=page.getByRole('navigation',{name:'Fast collection navigation'}),slider=page.getByRole('slider',{name:'Fast scroll through loaded items'});
 await expect(slider).toBeVisible();
 await page.setViewportSize({width:390,height:12000});await expect(navigation).toHaveCount(0);await expect(monthBubble(page)).toHaveCount(0);
 await page.setViewportSize({width:390,height:844});await expect(slider).toBeVisible();await expect(monthBubble(page)).toBeVisible();
 await page.goto(app+'/library?mode=media&group=none');await expect(page.locator('.media-card')).toHaveCount(36);await beginScrolling(page);await jumpTo(page,'2026-12-10');await expect(page.locator('.timeline-status')).toContainText('Nearest available date');
 await fixture(page,app,'album',{short:true});await expect(navigation).toHaveCount(0);await expect(monthBubble(page)).toHaveCount(0);
});

test('the month bubble opens Jump to a date on a tap and scrubs on a drag',async({page,app,browserName})=>{
 await page.setViewportSize({width:390,height:844});await fixture(page,app,'album');await beginScrolling(page);
 const rail=page.getByRole('navigation',{name:'Fast collection navigation'}),bubble=monthBubble(page),sheet=page.getByRole('dialog',{name:'Jump to a date',exact:true});
 // It shows with the rail, not only while dragging, and is a 44px target with no separate calendar beside it.
 await expect(bubble).toBeVisible();await expect(bubble).toHaveAttribute('aria-haspopup','dialog');await expect(page.locator('.timeline-date')).toHaveCount(0);
 expect((await bubble.boundingBox())!.height).toBeGreaterThanOrEqual(44);
 const colours=await bubble.locator('.bubble-pill').evaluate(node=>[getComputedStyle(node).backgroundColor,getComputedStyle(node).color]);expect(colours[0]).not.toBe(colours[1]);
 // A drag that starts on the bubble scrubs and does not open the sheet, its mouse click included.
 const box=(await bubble.boundingBox())!,x=box.x+box.width/2,y=box.y+box.height/2,before=await page.evaluate(()=>scrollY);
 await page.mouse.move(x,y);await page.mouse.down();await page.mouse.move(x,y+4);expect(await page.evaluate(()=>scrollY)).toBe(before);
 await page.mouse.move(x,y+160,{steps:8});await page.mouse.up();
 await expect.poll(()=>page.evaluate(()=>scrollY)).toBeGreaterThan(before+100);await page.waitForTimeout(500);await expect(sheet).toHaveCount(0);
 // A tap opens it, and the rail stays up until the sheet closes; then it fades as usual.
 await page.waitForTimeout(900);await beginScrolling(page);
 if(await page.evaluate(()=>matchMedia('(pointer:coarse)').matches))await bubble.tap();else await bubble.click();
 await expect(sheet).toBeVisible();await expect(bubble).toHaveAttribute('aria-expanded','true');
 await page.waitForTimeout(2500);await expect(rail).toBeVisible();
 await page.keyboard.press('Escape');await expect(sheet).toHaveCount(0);await expect(rail).toBeVisible();
 await expect(rail).toBeHidden({timeout:4000});
 // Keyboards reach the same sheet from View options while the rail is hidden.
 await page.getByRole('button',{name:'View options',exact:true}).click();const options=page.getByRole('dialog',{name:'View options'});
 await options.getByRole('button',{name:'Jump to a date',exact:true}).press('Enter');
 await expect(options).toHaveCount(0);await expect(sheet).toBeVisible();
 if(browserName==='chromium')await expect(sheet.getByRole('button',{name:'Close Jump to a date'})).toBeFocused();
});

test('timeline supports keyboard scrolling, hides behind filters, and omits date jumps for name sorting',async({page,app,browserName})=>{
 await page.setViewportSize({width:390,height:844});await fixture(page,app,'library');
 if(browserName==='chromium'){await page.locator('body').press('ArrowDown');await expect(page.getByRole('navigation',{name:'Fast collection navigation'})).toBeVisible();}else await beginScrolling(page);
 const slider=page.getByRole('slider',{name:'Fast scroll through loaded items'});
 expect(await slider.evaluate(node=>({background:getComputedStyle(node).backgroundColor,border:getComputedStyle(node).borderTopWidth}))).toEqual({background:'rgba(0, 0, 0, 0)',border:'0px'});
 await slider.focus();await slider.press('End');await expect.poll(async()=>Number(await slider.inputValue())).toBeGreaterThanOrEqual(999);expect(await page.evaluate(()=>scrollY)).toBeGreaterThan(300);
 await page.getByRole('button',{name:'View options',exact:true}).click();
 await expect(page.getByRole('dialog',{name:'View options'})).toBeVisible();
 await expect(page.getByRole('navigation',{name:'Fast collection navigation'})).toBeHidden();
 await page.goto(app+'/library?mode=media&sort=name&group=none');
 await expect(page.locator('.media-card')).toHaveCount(36);await beginScrolling(page);
 await expect(slider).toBeVisible();await expect(monthBubble(page)).toHaveCount(0);
});

for(const kind of ['library','album'])test(kind+' collection uses compact mobile gutters',async({page,app},info)=>{
 const phase=process.env.GRID_WIDTH_PHASE||'after',directory=join('factory/evidence/mobile-grid-width-1101a',phase,info.project.name);mkdirSync(directory,{recursive:true});
 await fixture(page,app,kind);
 for(const width of [320,390,720,1280]){
  await page.setViewportSize({width,height:844});await page.evaluate(()=>scrollTo(0,0));
  await page.evaluate(()=>Promise.all(document.getAnimations().filter(a=>a.timeline===document.timeline&&a.effect?.getTiming().iterations!==Infinity).map(a=>a.finished.catch(()=>{}))));
  const grid=page.locator(kind==='library'?'.media-grid':'.album-media').first();await expect(grid).toBeVisible();
  if(width<=720)await beginScrolling(page);
  const box=await grid.boundingBox(),slider=page.locator('.timeline-range'),rail=width<=720?await slider.boundingBox():null;
  console.log(JSON.stringify({phase,kind,width,grid:box,rail}));
  await page.screenshot({path:join(directory,kind+'-'+width+'.png')});
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  if(width<=720&&phase!=='before'){
   // The rail floats over the grid with no gutter (phone feedback round 2), so both insets are 4px.
   expect(box!.x).toBe(4);expect(box!.x+box!.width).toBe(width-4);
   expect(rail!.width).toBe(32);expect(rail!.x+rail!.width).toBe(width);
   await slider.focus();const previous=Number(await slider.inputValue());await page.keyboard.press('End');await expect.poll(async()=>Number(await slider.inputValue())).toBeGreaterThan(previous);
  }
 }
});

for(const width of [390,1440])test('album windows file rows and media at '+width+'px',async({page,app})=>{
  await page.setViewportSize({width,height:844});await page.emulateMedia({reducedMotion:'reduce'});
  await fixture(page,app,'album');
  const photos=Array.from({length:600},(_,i)=>({id:'photo-'+i,name:'Photo '+i+'.jpg',kind:'file',mime:'image/jpeg',preview_kind:'image',size:100,created:Date.UTC(2026,11,7,12)-i*86400000}));
  const docs=photos.slice(0,400).map((item,i)=>({...item,id:'doc-'+i,name:'Document '+i+'.pdf',mime:'application/pdf',preview_kind:'pdf'}));
  await page.route(url=>url.pathname==='/api/albums/'+albumId,route=>{
    const more=new URL(route.request().url()).searchParams.has('cursor');
    return route.fulfill({json:{album:{id:albumId,title:'Large collection',permission:'OWNER',hidden:true,allow_download:true,item_count:1000},
      entries:more?photos.slice(500):[...docs,...photos.slice(0,500)],nextCursor:more?null:'more-media'}});
  });
  await page.reload();
  const files=page.getByRole('region',{name:'Other files'}),first=files.getByText('Document 0.pdf',{exact:true});
  await expect(first).toBeAttached();await files.getByRole('heading',{name:'Files 400'}).scrollIntoViewIfNeeded();
  const fileNodes=await files.locator('.collection-file').count();
  await files.evaluate(node=>scrollBy(0,node.getBoundingClientRect().bottom-innerHeight/2));
  await expect(files.getByRole('link',{name:'Download Document 399.pdf'})).toBeInViewport();
  const media=page.locator('.album-date-groups');
  await media.evaluate(node=>scrollBy(0,node.getBoundingClientRect().top-100));
  await expect(media.locator('[data-entry-id="photo-0"]')).toBeInViewport();
  const mounted=await media.locator('.media-card').count();
  if(process.env.ALBUM_WINDOW_EVIDENCE)console.log(JSON.stringify({width,fileTotal:400,fileNodes,mediaTotal:500,mounted}));
  expect(fileNodes).toBeLessThan(65);expect(mounted).toBeLessThan(150);await expect(first).toHaveCount(0);
  await page.evaluate(()=>scrollTo(0,0));
  await expect(media.locator('.media-card')).toHaveCount(0);
  await page.getByRole('button',{name:'View options',exact:true}).click();
  await page.getByRole('dialog',{name:'View options'}).getByRole('button',{name:'Jump to a date',exact:true}).click();
  await page.getByRole('dialog',{name:'Jump to a date'}).getByLabel('Or pick a day').fill('2025-05-20');
  const older=media.locator('[data-entry-id="photo-'+(Date.UTC(2026,11,7)-Date.UTC(2025,4,20))/86400000+'"]');
  await expect(older).toBeInViewport();
  if(width===390)await expect.poll(()=>older.evaluate(node=>
    node.getBoundingClientRect().top-document.querySelector('.app-page-header')!.getBoundingClientRect().bottom
  )).toBeGreaterThanOrEqual(0);
  await expect(page.getByRole('button',{name:'Load more',exact:true})).toHaveCount(0);
  await expect(media.locator('[data-entry-id="photo-0"]')).toHaveCount(0);
});
