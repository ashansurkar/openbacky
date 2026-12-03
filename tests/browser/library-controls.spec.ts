import {test as base,expect,request as apiRequest,type Page} from '@playwright/test';
import {openTileActions} from './tile-actions';
import {spawn,type ChildProcess} from 'node:child_process';
import {mkdtempSync,rmSync,mkdirSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import sharp from 'sharp';

const evidence='factory/evidence/library-controls-1007b/' + (process.env.UI_EVIDENCE_PHASE||'after') + '';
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
async function capture(page:Page,name:string){mkdirSync(evidence,{recursive:true});await page.screenshot({path:join(evidence,name+'.png')});}

test('media grids keep a hairline gap between thumbnails with uploader labels inside cards',async({page,app},info)=>{
 await page.emulateMedia({reducedMotion:'reduce'});await setup(page,app);await posters(page);const items=entries(8);
 Object.assign(items[0],{reaction_summaries:[{reaction:'❤️',count:2}]});Object.assign(items[1],{preview_kind:'video',mime:'video/mp4'});
 await page.route(url=>['/api/entries','/api/library-feed'].includes(url.pathname),route=>route.fulfill({json:{entries:items,nextCursor:null,breadcrumbs:[],limit:100}}));
 const {album}=await(await page.request.post(app+'/api/albums',{headers:{'X-Openbacky':'1'},data:{title:'Continuous gallery sample'}})).json();
 await page.route('**/api/albums/'+album.id+'?*',route=>route.fulfill({json:{album,entries:items.map(item=>({...item,uploader:{name:'Uploader with a long display name',username:'sample'}})),contributors:[],nextCursor:null}}));
 const directory=join('factory/evidence/reaction-scale-1026c',process.env.GALLERY_GAP_PHASE||'after');mkdirSync(directory,{recursive:true});
 for(const width of [320,390,1280])for(const [surface,path] of [['library','/library'],['album','/albums/'+album.id]]){
  await page.setViewportSize({width,height:1000});await page.goto(app+path);await page.mouse.move(0,0);const grid=page.locator(surface==='library'?'.media-grid':'.album-media');await expect(grid.locator('.media-card')).toHaveCount(8);await expect(grid.locator('img.ready').first()).toBeVisible();await page.screenshot({path:join(directory,'gallery-'+surface+'-'+info.project.name+'-'+width+'.png')});
  const geometry=await grid.evaluate(node=>{const style=getComputedStyle(node),cards=Array.from(node.querySelectorAll('.media-card')),first=cards[0].getBoundingClientRect(),second=cards[1].getBoundingClientRect(),next=cards.find(card=>card.getBoundingClientRect().top>first.top+1)!.getBoundingClientRect();return{rowGap:style.rowGap,columnGap:style.columnGap,horizontal:second.left-first.right,vertical:next.top-first.bottom,radius:getComputedStyle(cards[0]).borderRadius};});
  expect(geometry.rowGap).toBe('3px');expect(geometry.columnGap).toBe('3px');expect(Math.abs(geometry.horizontal-3)).toBeLessThan(1);expect(Math.abs(geometry.vertical-3)).toBeLessThan(1);expect(geometry.radius).toBe('0px');expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  if(surface==='album')for(const card of await grid.locator('.media-card').all()){const overflow=await card.evaluate(node=>{const card=node.getBoundingClientRect(),label=node.querySelector('.uploader-badge')!.getBoundingClientRect();return label.left<card.left-1||label.right>card.right+1||label.top<card.top-1||label.bottom>card.bottom+1;});expect(overflow).toBe(false);}
  const card=grid.locator('.media-card').first();await page.getByRole('button',{name:'Select',exact:true}).click();await card.locator('.item-selector').click();await expect(card.locator('.item-selector')).toHaveAttribute('aria-pressed','true');await page.getByRole('button',{name:'Done',exact:true}).first().click();await page.mouse.move(0,0);
  // Photos tiles have no menu at rest (Phase 3); the keyboard More control opens the same actions.
  if(surface==='library'){const sheet=await openTileActions(page,items[0].name,card);await expect(sheet.getByRole('button',{name:'Rename',exact:true})).toBeVisible();await page.keyboard.press('Escape');await expect(sheet).toHaveCount(0);}
 }
});

test('media card reactions sit bottom left beside who added them and yield to selection',async({page,app},info)=>{
 await page.emulateMedia({reducedMotion:'reduce'});await setup(page,app);await posters(page);
 const items=entries(3);Object.assign(items[0],{reaction_summaries:[{reaction:'❤️',count:12},{reaction:'😂',count:3}]});
 await page.route(url=>['/api/entries','/api/library-feed'].includes(url.pathname),route=>route.fulfill({json:{entries:items,nextCursor:null,breadcrumbs:[],limit:100}}));
 const {album}=await(await page.request.post(app+'/api/albums',{headers:{'X-Openbacky':'1'},data:{title:'Reaction position sample'}})).json();
 await page.route('**/api/albums/'+album.id+'?*',route=>route.fulfill({json:{album,entries:items.map(item=>({...item,uploader:{name:'Sample uploader',username:'sample'}})),contributors:[],nextCursor:null}}));
 const directory=join('factory/evidence/reaction-scale-1026c',process.env.REACTION_LAYOUT_PHASE||'after');mkdirSync(directory,{recursive:true});
 for(const width of [320,390,1280])for(const [surface,path] of [['library','/library'],['album','/albums/'+album.id]]){
  await page.setViewportSize({width,height:844});await page.goto(app+path);await page.mouse.move(0,0);const card=page.locator('.media-card').first(),reaction=card.locator('.card-reactions');await expect(card.locator('img.ready')).toBeVisible();await expect(reaction).toHaveAccessibleName('15 reactions');
  await page.screenshot({path:join(directory,'reactions-'+surface+'-'+info.project.name+'-'+width+'.png')});
  // Thumbnail rule: bottom left holds who it belongs to, then reactions; nothing leaves the tile.
  const box=(await card.boundingBox())!,badge=(await reaction.boundingBox())!;expect(Math.abs(box.y+box.height-6-(badge.y+badge.height))).toBeLessThan(1.5);expect(badge.x).toBeGreaterThanOrEqual(box.x+5);expect(badge.x+badge.width).toBeLessThanOrEqual(box.x+box.width);
  if(surface==='album'){const who=(await card.locator('.uploader-badge').boundingBox())!;expect(who.x+who.width).toBeLessThanOrEqual(badge.x+1);}
  await page.getByRole('button',{name:'Select',exact:true}).click();await expect(reaction).toBeHidden();await card.locator('.item-selector').click();await expect(card.locator('.item-selector')).toHaveAttribute('aria-pressed','true');await expect(reaction).toBeHidden();
  if(surface==='library')await page.getByRole('button',{name:'Clear selection',exact:true}).click();else await page.getByRole('button',{name:'Done',exact:true}).first().click();
  await page.mouse.move(0,0);await expect(reaction).toBeVisible();
 }
});

test('the favourite star is a mark on phones and a hover or keyboard toggle on desktop',async({page,app},info)=>{
 await page.emulateMedia({reducedMotion:'reduce'});await setup(page,app);await posters(page);
 const items=entries(3),directory=join('factory/evidence/heart-placement-1021a',process.env.HEART_BEFORE?'before':'after');mkdirSync(directory,{recursive:true});
 Object.assign(items[1],{favourite:true});
 await page.route(url=>['/api/entries','/api/library-feed'].includes(url.pathname),route=>route.fulfill({json:{entries:items,nextCursor:null,breadcrumbs:[],limit:100}}));
 let favourite=false;
 await page.route('**/api/entries/*/favourite',route=>{favourite=!favourite;return route.fulfill({json:{favourite}});});
 for(const width of [320,390,430,1280]){
  await page.setViewportSize({width,height:844});await page.goto(app+'/library');
  const card=page.locator('.media-card').first(),starred=page.locator('.media-card').nth(1),heart=card.locator('.favourite-button');await expect(card.locator('img.ready')).toBeVisible();
  // The star mark is a fact: only on favourites, top right, on a dark disc with an outline.
  await expect(starred.locator('.tile-star')).toBeVisible();await expect(card.locator('.tile-star')).toHaveCount(0);
  const mark=(await starred.locator('.tile-star').boundingBox())!,tile=(await starred.boundingBox())!;expect(Math.abs(tile.x+tile.width-6-(mark.x+mark.width))).toBeLessThan(1.5);expect(Math.abs(mark.y-tile.y-6)).toBeLessThan(1.5);
  await page.screenshot({path:join(directory,info.project.name+'-library-'+width+'.png')});
  if(await page.evaluate(()=>matchMedia('(hover:hover) and (pointer:fine)').matches)){
   await card.hover();await expect(heart).toHaveCSS('opacity','1');await heart.click();await expect(heart).toHaveAttribute('aria-pressed','true');await heart.click();await expect(heart).toHaveAttribute('aria-pressed','false');await expect(page.locator('.media-viewer')).toHaveCount(0);
  }else await expect(heart).toBeHidden();
 }
});

test('System status discards an unfinished recipient contribution for the owner',async({page,app},info)=>{
 await setup(page,app);const headers={'X-Openbacky':'1'};
 const created=await page.request.post(app+'/api/users',{headers,data:{email:'contributor@example.test'}});expect(created.status()).toBe(201);const person=await created.json();
 const contributor=await apiRequest.newContext({baseURL:app,extraHTTPHeaders:headers});
 try{
  expect((await contributor.post('/api/auth/login',{data:{email:'contributor@example.test',password:person.temporaryPassword}})).status()).toBe(200);
  expect((await contributor.post('/api/auth/password',{data:{currentPassword:person.temporaryPassword,newPassword:'contributor-test-password'}})).status()).toBe(200);
  const {album}=await(await page.request.post(app+'/api/albums',{headers,data:{title:'Discard test album'}})).json();
  const share=await page.request.post(app+'/api/recipient-shares',{headers,data:{albumId:album.id,recipientId:person.id,permission:'CONTRIBUTE'}});expect(share.status()).toBe(201);
  const id=crypto.randomUUID();expect((await contributor.post('/api/uploads',{data:{id,albumShareId:(await share.json()).id,name:'unfinished-contribution.mp4',mime:'video/mp4',size:100}})).status()).toBe(201);
  await page.goto(app+'/operations');await expect(page.getByText('1 unfinished upload.',{exact:false})).toBeVisible();await page.getByText('Review unfinished uploads',{exact:true}).click();
  const response=page.waitForResponse(response=>response.url().endsWith('/api/uploads/'+id)&&response.request().method()==='DELETE');await page.getByRole('button',{name:'Discard upload',exact:true}).click();expect((await response).status()).toBe(200);
  await expect(page.getByRole('button',{name:'Discard upload',exact:true})).toHaveCount(0);await page.reload();await expect(page.locator('.space-banner')).toHaveCount(0);
  const directory='factory/evidence/upload-discard-video-1013a/after';mkdirSync(directory,{recursive:true});await page.screenshot({path:join(directory,info.project.name+'-discard.png')});
 }finally{await contributor.dispose();}
});

test('video cards show the play badge without hover on desktop and mobile',async({page,app},info)=>{
 await setup(page,app);await posters(page);
 const items=entries(3);Object.assign(items[2],{reaction_summaries:[{reaction:'❤️',count:2}]});for(const item of items.slice(1)){item.preview_kind='video';item.mime='video/mp4';item.name=item.name.replace('.png','.mp4');}
 await page.route(url=>['/api/entries','/api/library-feed'].includes(url.pathname),route=>route.fulfill({json:{entries:items,nextCursor:null,breadcrumbs:[],limit:100}}));
 for(const width of [1280,390]){
  await page.setViewportSize({width,height:844});await page.goto(app+'/library');await page.mouse.move(0,0);
  await expect(page.locator('.media-card img.ready')).toHaveCount(3);const badges=page.locator('.media-kind');await expect(badges).toHaveCount(2);
  const phase=process.env.VIDEO_BADGE_BEFORE?'before':'after',directory=join('factory/evidence/upload-discard-video-1013a',phase);mkdirSync(directory,{recursive:true});
  await page.screenshot({path:join(directory,info.project.name+'-'+width+'.png')});
  if(!process.env.VIDEO_BADGE_BEFORE){for(const badge of await badges.all())await expect(badge).toHaveCSS('opacity','1');const reaction=await page.locator('.card-reactions').boundingBox(),badge=await badges.nth(1).boundingBox();expect(reaction!.x+reaction!.width).toBeLessThanOrEqual(badge!.x);}
 }
});

test('date jump uses the Jump to a date sheet and compact controls preserve selection and menus',async({page,app},testInfo)=>{
 await setup(page,app);await posters(page);
 const items=entries(18);items.forEach((item,i)=>item.created=stamp-Math.floor(i/3)*86400000);
 await page.route(url=>['/api/entries','/api/library-feed'].includes(url.pathname),route=>route.fulfill({json:{entries:items,nextCursor:null,breadcrumbs:[],limit:100}}));
 for(const width of [390,1280]){
  await page.setViewportSize({width,height:844});await page.mouse.move(width-1,0);await page.goto(app+'/library?group=day');await expect(page.locator('.media-card')).toHaveCount(18);await expect(page.locator('.media-card img.ready').first()).toBeVisible();
  const heading=page.locator('.media-group-heading').first(),trigger=heading.locator('.group-date-jump');
  await expect(heading.locator('input[type=date]')).toHaveCount(0);
  await trigger.click();const sheet=page.getByRole('dialog',{name:'Jump to a date',exact:true});await expect(sheet).toBeVisible();
  await sheet.getByLabel('Or pick a day').fill('2026-08-07');await expect(sheet).toHaveCount(0);
  const last=page.locator('.media-group').last();await expect.poll(()=>page.evaluate(()=>scrollY)).toBeGreaterThan(50);await expect.poll(async()=>(await last.boundingBox())!.y).toBeLessThan(844);
  await page.getByRole('button',{name:'Select',exact:true}).click();const box=page.locator('.group-selector input').first();await box.click();await expect(box).toBeChecked();
  const outline=await box.locator('..').evaluate(n=>({width:n.getBoundingClientRect().width,outline:getComputedStyle(n).outlineStyle}));
  await capture(page,testInfo.project.name+'-'+width);
  expect(outline.outline).toBe('none');expect(outline.width).toBeGreaterThanOrEqual(44);
  await box.press('Space');await expect(box).not.toBeChecked();await page.keyboard.press('Tab');await box.focus();await expect(box).toBeFocused();await expect(box.locator('..').locator('.group-selector-face')).toHaveCSS('outline-style','solid');await expect(box.locator('..').locator('.group-selector-face')).toHaveCSS('outline-offset','3px');await box.press('Space');await expect(box).toBeChecked();
  // Opening Jump to a date while selecting keeps the selection.
  await trigger.scrollIntoViewIfNeeded();await page.waitForTimeout(100);await expect(page.locator('.mobile-timeline.in-view')).toHaveCount(0);
  await trigger.click();await expect(sheet).toBeVisible();await page.keyboard.press('Escape');await expect(sheet).toHaveCount(0);await expect(box).toBeChecked();
  await page.getByRole('button',{name:'Clear selection',exact:true}).click();
  await openTileActions(page,items[0].name);await expect(page.getByRole('button',{name:'Rename',exact:true})).toBeVisible();await page.keyboard.press('Escape');
 }
});

test('View options closes under its button, on its own copy above the dialog layer',async({page,app})=>{
 await page.setViewportSize({width:390,height:844});await setup(page,app);
 await page.request.put(app+'/api/upload?name=notes.txt',{headers:{'X-Openbacky':'1','X-Upload-Id':crypto.randomUUID(),'Content-Type':'text/plain'},data:'notes'});
 await page.goto(app+'/library?mode=documents');const trigger=page.getByRole('button',{name:'View options',exact:true}).first();await trigger.click();
 const sheet=page.getByRole('dialog',{name:'View options'});await expect(sheet).toBeVisible();
 // The Layout choice is a radio group with equal halves.
 const layout=sheet.getByRole('radiogroup',{name:'Layout'}),list=layout.getByRole('radio',{name:'List',exact:true}),grid=layout.getByRole('radio',{name:'Grid',exact:true});
 const [a,b]=[(await list.boundingBox())!,(await grid.boundingBox())!];expect(Math.abs(a.width-b.width)).toBeLessThan(1);expect(a.x+a.width).toBeLessThanOrEqual(b.x+1);expect(a.height).toBeGreaterThanOrEqual(44);
 await grid.focus();await page.keyboard.press('ArrowLeft');await expect(list).toHaveAttribute('aria-checked','true');await expect(list).toBeFocused();
 await page.waitForTimeout(800);
 await sheet.getByRole('button',{name:'Close view options'}).click();
 const box=(await trigger.boundingBox())!;
 // Mid-close an inert copy of the button sits over it, above the shrinking sheet; it goes when the sheet does.
 await expect.poll(()=>page.evaluate(({x,y})=>{const top=document.elementFromPoint(x,y);return !!top?.closest('[data-sheet-origin-ghost]');},{x:box.x+box.width/2,y:box.y+box.height/2}),{timeout:400,intervals:[16]}).toBe(true);
 await expect(sheet).toHaveCount(0);await expect(page.locator('[data-sheet-origin-ghost]')).toHaveCount(0);
});
