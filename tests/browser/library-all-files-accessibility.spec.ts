import {test as base,expect,type Page} from '@playwright/test';
import {spawn} from 'node:child_process';
import {mkdtempSync,rmSync,mkdirSync,appendFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';

const evidence='factory/evidence/library-all-files-audit-1030a/fixes';
const test=base.extend<{app:string}>({app:async({},use)=>{
 const data=mkdtempSync(join(tmpdir(),'openbacky-files-accessibility-'));
 const child=spawn('bun',['--no-env-file','server/index.ts'],{env:{...process.env,DATA_DIR:data,HOST:'127.0.0.1',PORT:'0',PUBLIC_ORIGIN:'',SETUP_TOKEN:'files-a11y-fixture-long-enough-key'},stdio:['ignore','pipe','pipe']});
 try{const app=await new Promise<string>((resolve,reject)=>{const timer=setTimeout(()=>reject(Error('Isolated fixture did not start')),10000);child.stdout!.on('data',d=>{const m=/listening on 127.0.0.1:(\d+)/.exec(String(d));if(m){clearTimeout(timer);resolve('http://127.0.0.1:'+m[1]);}});child.once('exit',()=>reject(Error('Fixture exited')));});mkdirSync(evidence,{recursive:true});appendFileSync(join(evidence,'fixtures.txt'),`PID ${child.pid}; URL ${app}; DATA_DIR ${data}\n`);await use(app);
 }finally{if(child.exitCode===null)await new Promise<void>(r=>{child.once('exit',()=>r());child.kill('SIGTERM');});rmSync(data,{recursive:true,force:true});}
}});
test.use({serviceWorkers:'block'});
const stamp=Date.UTC(2026,9,20);
function items(count=4){return Array.from({length:count},(_,i)=>({id:crypto.randomUUID(),kind:'file',name:i===0?'Holiday plans and household archive notes for the entire family.txt':'Archive document '+i+'.txt',mime:'text/plain',size:1258291,created:stamp-i*1000,modified:stamp,parent:null,connector_id:null}));}
async function setup(page:Page,app:string){expect((await page.request.post(app+'/api/auth/setup',{headers:{'X-Openbacky':'1'},data:{email:'files@example.test',password:'synthetic-files-password',setupToken:'files-a11y-fixture-long-enough-key'}})).ok()).toBe(true);}
async function capture(page:Page,name:string){await page.screenshot({path:join(evidence,name+'.png'),animations:'disabled'});}

test('All files keeps visible focus, readable names, metadata relationships and full targets',async({page,app},info)=>{
 await setup(page,app);const entries=items();
 await page.route(url=>['/api/entries','/api/library-feed'].includes(url.pathname),r=>r.fulfill({json:{entries,nextCursor:null,breadcrumbs:[],limit:100}}));
 for(const width of [320,390,768,1280])for(const layout of ['grid','list']){
  await page.setViewportSize({width,height:844});await page.goto(app+'/library?mode=files&group=none&layout='+layout);
  const list=page.getByRole('list',{name:'Files and folders'});await expect(list.getByRole('listitem')).toHaveCount(4);const first=list.getByRole('listitem',{name:entries[0].name,exact:true});
  await expect(first).toContainText('File size:');if(layout==='list'&&width>720)await expect(first).toContainText('Last modified:');
  await expect(first.getByRole('button',{name:'Actions for '+entries[0].name})).toBeVisible();
  const selector=first.locator('.item-selector');await page.keyboard.press('Tab');await selector.focus();await expect(selector).toBeFocused();await expect(selector).toHaveCSS('opacity','1');await expect(selector).toHaveCSS('outline-style','solid');
  // 44px targets, 48px on touch for the row's "…" (DESIGN.md, confirmed by the user 2026-11-27).
  const touch=await page.evaluate(()=>matchMedia('(pointer:coarse)').matches);
  for(const control of [selector,first.locator('.row-menu button')]){const box=(await control.boundingBox())!;expect(box.width).toBeGreaterThanOrEqual(44);expect(box.height).toBeGreaterThanOrEqual(44);}
  if(touch){const box=(await first.locator('.row-menu button').boundingBox())!;expect(box.width).toBeGreaterThanOrEqual(48);expect(box.height).toBeGreaterThanOrEqual(48);}
  const face=await selector.evaluate(n=>({boundary:getComputedStyle(n,'::before').backgroundColor,inside:getComputedStyle(n,'::after').backgroundColor}));expect(face.boundary).toBe('rgb(116, 135, 138)');expect(face.inside).toBe('rgb(255, 255, 255)');
  // 1rem names: 15px under the compact phone root (2026-11-29), 16px wider.
  expect(await first.locator('.file-name strong').evaluate(n=>parseFloat(getComputedStyle(n).fontSize))).toBeGreaterThanOrEqual(15);
  await selector.press('Space');await expect(selector).toHaveAttribute('aria-pressed','true');await page.locator('.library-select').click();
  await first.locator('.row-menu button').click();await expect(page.getByRole('button',{name:'Rename',exact:true})).toBeVisible();await page.keyboard.press('Escape');await expect(page.locator('.item-action-sheet,.dropdown-panel')).toHaveCount(0);
  await page.evaluate(()=>scrollTo(0,0));await capture(page,`${info.project.name}-${width}-${layout}`);expect(await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth)).toBeLessThanOrEqual(0);
  // Relative font preferences must enlarge the actual file information too.
  await page.addStyleTag({content:'html{font-size:200%!important}'});
  expect(await first.locator('.file-name strong').evaluate(n=>parseFloat(getComputedStyle(n).fontSize))).toBeGreaterThanOrEqual(32);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth)).toBeLessThanOrEqual(0);
  if(width<=390){const nav=await page.locator('.shell-bar').evaluate(n=>({width:n.clientWidth,scroll:n.scrollWidth}));expect(nav.scroll).toBeLessThanOrEqual(nav.width);}
  if(width===320)await capture(page,`${info.project.name}-${width}-${layout}-text200`);
 }
});

test('Offscreen rendering preserves access, selection, menus and loading more files',async({page,app},info)=>{
 await setup(page,app);const entries=items(120),extra=items(2);let more=false;
 await page.route(url=>['/api/entries','/api/library-feed'].includes(url.pathname),r=>{const cursor=new URL(r.request().url()).searchParams.get('cursor');if(cursor)more=true;return r.fulfill({json:{entries:cursor?extra:entries,nextCursor:cursor?null:'next-fixture-page',breadcrumbs:[],limit:120}});});
 for(const layout of ['grid','list']){
  await page.goto(app+'/library?mode=files&group=none&layout='+layout);await expect(page.locator('.file-row')).toHaveCount(120);
  const last=page.getByRole('listitem',{name:entries.at(-1)!.name,exact:true});await last.locator('.item-selector').focus();await expect(last.locator('.item-selector')).toBeFocused();await expect(last.locator('.item-selector')).toHaveCSS('opacity','1');await last.locator('.item-selector').press('Space');
  await expect(page.getByRole('region',{name:'Selected file actions'})).toContainText('1 selected');await page.locator('.library-select').click();
  await last.locator('.row-menu button').click();await page.getByRole('button',{name:'Rename',exact:true}).click();await expect(page.getByRole('dialog').last()).toContainText('Rename');await page.getByRole('button',{name:'Close dialog',exact:true}).click();
  await page.getByRole('button',{name:'Load more',exact:true}).click();await expect(page.locator('.file-row')).toHaveCount(122);expect(more).toBe(true);await expect(page.getByRole('listitem',{name:extra[1].name,exact:true})).toHaveCount(2);
  await page.getByRole('button',{name:'Select',exact:true}).click();await page.getByRole('button',{name:'Select all',exact:true}).click();await expect(page.getByRole('region',{name:'Selected file actions'})).toContainText('100 selected');await expect(page.getByRole('alert')).toContainText('100');
  await page.keyboard.press('Escape');await expect(page.locator('.library-select')).toHaveText('Select');await capture(page,`${info.project.name}-${layout}-loaded-pages`);
 }
});

test('All files preserves name space, extensions and resting video cues across the tablet boundary',async({page,app},info)=>{
 await setup(page,app);const entries=items(5);
 entries[0].name='Holiday plans 2026.pdf';entries[1].name='A very long filename that still needs its final extension to remain visible.pdf';entries[2].name='.env';entries[3].name='Family holiday video.mp4';Object.assign(entries[3],{preview_kind:'video',mime:'video/mp4'});entries[4].name='report.unusually_long_extension_for_layout_testing';
 await page.route(url=>['/api/entries','/api/library-feed'].includes(url.pathname),r=>r.fulfill({json:{entries,nextCursor:null,breadcrumbs:[],limit:100}}));
 for(const width of [320,390,721,768,820,900,1024,1280])for(const layout of ['list','grid']){
  await page.setViewportSize({width,height:844});await page.goto(app+'/library?mode=files&group=none&layout='+layout);await page.mouse.move(0,0);
  const first=page.getByRole('listitem',{name:entries[0].name,exact:true}),long=page.getByRole('listitem',{name:entries[1].name,exact:true});await expect(first).toBeVisible();
  const dimensions=await first.evaluate(n=>{const row=n.getBoundingClientRect(),name=n.querySelector('.file-name-text')!.getBoundingClientRect(),stem=n.querySelector('.file-stem')!;return{rowHeight:row.height,nameWidth:name.width,stemClipped:stem.scrollHeight>stem.clientHeight+1};});
  expect(dimensions.nameWidth).toBeGreaterThanOrEqual(64);expect(dimensions.rowHeight).toBeLessThan(layout==='list'?190:550);expect(dimensions.stemClipped).toBe(false);
  await expect(first.locator('.file-extension')).toBeVisible();await expect(first.locator('.file-extension')).toHaveText('.pdf');await expect(long.locator('.file-extension')).toBeVisible();await expect(long.locator('.file-extension')).toHaveText('.pdf');
  await expect(page.getByRole('listitem',{name:'.env',exact:true}).locator('.file-stem')).toHaveText('.env');
  if(layout==='grid')await expect(page.locator('.file-kind')).toHaveCSS('opacity','1');
  expect(await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth)).toBeLessThanOrEqual(0);
  if(width===768||width===320)await capture(page,`${info.project.name}-visual-fix-${width}-${layout}`);
  if(width===320||width===768){
   await page.addStyleTag({content:'html{font-size:200%!important}'});
   const enlarged=await first.evaluate(n=>{const text=n.querySelector('.file-stem')!,range=document.createRange();range.setStart(text.firstChild!,0);range.setEnd(text.firstChild!,7);const name=n.querySelector('.file-name-text')!.getBoundingClientRect();return{wordFragments:range.getClientRects().length,nameWidth:name.width,rowHeight:n.getBoundingClientRect().height,columns:getComputedStyle(n.closest('.file-list')!).gridTemplateColumns.split(' ').length};});
   expect(enlarged.wordFragments).toBe(1);expect(enlarged.nameWidth).toBeGreaterThanOrEqual(120);if(layout==='grid'&&width===320)expect(enlarged.columns).toBe(1);
   await expect(first.locator('.file-extension')).toBeVisible();expect(await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth)).toBeLessThanOrEqual(0);
   if(width===320)await capture(page,`${info.project.name}-visual-fix-text200-${layout}`);
  }
 }
});

test('All files timeline accepts touch scrolling, dragging and cancellation',async({browser,browserName,app})=>{
 test.skip(browserName!=='chromium','Chromium CDP supplies synthesized browser touch input.');
 const context=await browser.newContext({viewport:{width:390,height:844},hasTouch:true,isMobile:true,serviceWorkers:'block'});
 try{
  const page=await context.newPage();await setup(page,app);const entries=items(120);
  await page.route(url=>['/api/entries','/api/library-feed'].includes(url.pathname),r=>r.fulfill({json:{entries,nextCursor:null,breadcrumbs:[],limit:100}}));
  await page.goto(app+'/library?mode=files&layout=list&group=none');await expect(page.locator('.file-row')).toHaveCount(120);
  const cdp=await context.newCDPSession(page),rail=page.getByRole('navigation',{name:'Fast collection navigation'});
  await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:180,y:650,id:1}]});
  for(const y of [610,570,530,490,450])await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:180,y,id:1}]});
  await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
  await expect.poll(()=>page.evaluate(()=>scrollY)).toBeGreaterThan(50);await expect(rail).toBeVisible();
  const slider=page.getByRole('slider',{name:'Fast scroll through loaded items'}),box=(await slider.boundingBox())!,initial=await page.evaluate(()=>scrollY),x=box.x+box.width/2;
  await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x,y:box.y+30,id:2}]});
  for(const fraction of [.2,.4,.6,.8])await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x,y:box.y+box.height*fraction,id:2}]});
  await cdp.send('Input.dispatchTouchEvent',{type:'touchCancel',touchPoints:[]});
  await expect.poll(()=>page.evaluate(()=>scrollY)).toBeGreaterThan(initial+300);
  await expect(rail).toBeHidden({timeout:5000});
 }finally{await context.close();}
});
