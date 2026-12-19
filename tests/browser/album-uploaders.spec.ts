import {test as base,expect,type Page} from '@playwright/test';
import {spawn} from 'node:child_process';
import {mkdtempSync,rmSync,mkdirSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
import sharp from 'sharp';
import {showAlbumMedia} from './collection-controls';

const test=base.extend<{app:{url:string}}>({app:async({},use,info)=>{
  const directory=mkdtempSync(join(tmpdir(),'openbacky-uploaders-browser-'));
  const child=spawn(process.env.BUN_BINARY||'bun',['server/index.ts'],{env:{...process.env,DATA_DIR:directory,HOST:'127.0.0.1',PORT:'0',PUBLIC_ORIGIN:'',SETUP_TOKEN:'browser-setup-long-enough-key'},stdio:['ignore','pipe','pipe']});
  try{
    const url=await new Promise<string>((resolve,reject)=>{
      let logs='';const timer=setTimeout(()=>reject(Error('Fixture server did not start: '+logs)),15000);
      child.stderr!.on('data',data=>logs+=data);
      child.stdout!.on('data',data=>{const match=/listening on 127.0.0.1:(\d+)/.exec(String(data));if(match){clearTimeout(timer);resolve('http://127.0.0.1:'+match[1]);}});
      child.once('error',error=>{clearTimeout(timer);reject(error);});child.once('exit',()=>{clearTimeout(timer);reject(Error(logs));});
    });
    if(/avatar group opens inline|people chips recover/.test(info.title)){const evidence=join('factory/evidence/album-inline-people-1028a',process.env.ALBUM_PEOPLE_BEFORE?'before':'after',info.project.name);mkdirSync(evidence,{recursive:true});writeFileSync(join(evidence,'fixture-'+info.line+'.json'),JSON.stringify({url,DATA_DIR:directory},null,2));}
    await use({url});
  }finally{if(child.exitCode===null&&child.signalCode===null)await new Promise<void>(resolve=>{child.once('exit',()=>resolve());child.kill('SIGTERM');});rmSync(directory,{recursive:true,force:true});}
}});
test.use({serviceWorkers:'block'});

async function albumFixture(page:Page,url:string,options:{permission?:string;archived?:boolean;facetFailure?:boolean;people?:boolean}={}){
  await page.goto(url);await page.getByLabel('Setup key').fill('browser-setup-long-enough-key');await page.getByLabel('Email',{exact:true}).fill('browser@example.test');await page.getByLabel('Password',{exact:true}).fill('browser-test-password');await page.getByRole('button',{name:'Create your space'}).click();
  await expect(page.locator('.library-page-header')).toBeVisible();
  const result=await page.request.post(url+'/api/albums',{headers:{'X-Openbacky':'1'},data:{title:'Uploader test album'}}),{album}=await result.json();
  const otherId=randomUUID(),keys=['account:'+album.owner,'account:'+otherId,'guest','unknown'];
  const uploaders=[{key:keys[0],kind:'account',name:'You',username:null,initials:'YO',avatar_version:0},{key:keys[1],kind:'account',name:'Another Uploader',username:'another',initials:'AU',avatar_version:0},{key:'guest',kind:'guest',name:'Guest uploader',username:null,initials:'G',avatar_version:0},{key:'unknown',kind:'unknown',name:'Unknown uploader',username:null,initials:'?',avatar_version:0}];
  const contributors=options.people?Array.from({length:7},(_,index)=>({id:index===0?album.owner:index===1?otherId:randomUUID(),display_name:index===0?'You':index===1?'Another Uploader':'Member '+index,username:null,initials:index===0?'YO':index===1?'AU':'M'+index,avatar_version:0})):[{id:album.owner,display_name:'You',username:null,initials:'YO',avatar_version:0}];
  const entries=uploaders.map((uploader,index)=>({id:randomUUID(),owner:album.owner,album_contributor:index===0?album.owner:otherId,name:['your-photo.png','another-photo.png','guest-photo.png','legacy-photo.png'][index],kind:'file',mime:'image/png',size:100,created:Date.now()-index,modified:Date.now(),parent:null,connector_id:null,preview_kind:'image',media_width:640,media_height:480,favourite:false,uploader}));
  const queries:URL[]=[],state={facetFailure:!!options.facetFailure,listFailure:false,nextPage:true,permission:options.permission||'OWNER',archived:!!options.archived,hidden:false,removed:new Set<string>(),facets:uploaders};
  await page.route('**/api/albums/'+album.id+'/uploaders',route=>state.facetFailure?route.fulfill({status:503,json:{error:'Uploader list temporarily unavailable.'}}):route.fulfill({json:{uploaders:state.hidden?[]:state.facets}}));
  await page.route('**/api/albums/'+album.id+'?*',route=>{
    const query=new URL(route.request().url());queries.push(query);if(state.listFailure)return route.fulfill({status:503,json:{error:'Album temporarily unavailable.'}});
    const selected=query.searchParams.getAll('uploader'),type=query.searchParams.get('type'),filtered=entries.filter(entry=>!state.removed.has(entry.id)&&(!selected.length||selected.includes(entry.uploader.key))&&(!type||entry.preview_kind===type)&&(!query.searchParams.get('filterName')||entry.name.includes(query.searchParams.get('filterName')!)));
    const more=query.searchParams.has('cursor'),paged=selected.length||type||query.searchParams.get('filterName')||!state.nextPage?filtered:more?filtered.slice(2):filtered.slice(0,2);
    return route.fulfill({json:{album:{...album,owner:state.permission==='OWNER'?album.owner:otherId,permission:state.permission,archived:Number(state.archived),hidden:Number(state.hidden),allow_download:true},entries:state.hidden?paged.map(({uploader,...entry})=>entry):paged,nextCursor:!selected.length&&!type&&!query.searchParams.get('filterName')&&state.nextPage&&!more?'page-two':null,contributors:contributors.slice(0,6),contributorCount:contributors.length}});
  });
  const image=await sharp({create:{width:240,height:240,channels:3,background:'#b8c3bd'}}).png().toBuffer();
  await page.route('**/api/albums/'+album.id+'/items/*/thumbnail*',route=>route.fulfill({contentType:'image/png',body:image}));
  await page.route('**/api/albums/'+album.id+'/items/*/media*',route=>route.fulfill({json:{kind:'image',status:'ready',width:640,height:480}}));
  await page.route('**/api/albums/'+album.id+'/items/**',route=>{if(route.request().method()==='DELETE'){state.removed.add(new URL(route.request().url()).pathname.split('/').at(-1)!);return route.fulfill({json:{ok:true}});}return route.fallback();});
  await page.goto(url+'/albums/'+album.id);await expect(page.locator('.album-media .media-card')).toHaveCount(2);
  return{album,entries,uploaders,queries,state};
}

async function noGrouping(page:Page){
  await page.getByRole('button',{name:'View options',exact:true}).click();const panel=page.getByRole('dialog',{name:'View options'});
  await panel.getByRole('group',{name:'Group by',exact:true}).getByRole('button',{name:'None',exact:true}).click();await panel.getByRole('button',{name:'Show results',exact:true}).click();
  await expect(panel).toHaveCount(0);await expect(page.locator('.album-group-heading')).toHaveCount(0);
}

test.describe('Compact mobile Album controls',()=>{
 test.use({hasTouch:true});
 test('secondary surfaces stay compact while their full touch areas work',async({page,app},info)=>{
  const {uploaders}=await albumFixture(page,app.url);const longName='Another Uploader With A Long Family Name';uploaders[1].name=longName;const phase=process.env.ALBUM_COMPACT_PHASE||'after';
  const directory=join('factory/evidence/compact-album-controls-1019a',phase,info.project.name);mkdirSync(directory,{recursive:true});
  const measurements=[];
  for(const width of [320,390,600,720,1280]){
   await page.setViewportSize({width,height:844});await page.reload();await expect(page.locator('.album-media .media-card')).toHaveCount(2);await page.evaluate(()=>scrollTo(0,0));
   const tools=page.locator('.album-detail-tools');await expect(tools).toBeVisible();
   const metrics=await tools.evaluate(root=>Array.from(root.querySelectorAll<HTMLElement>('button')).map(node=>{
    const r=node.getBoundingClientRect(),before=getComputedStyle(node,'::before');
    return {label:node.getAttribute('aria-label')||node.textContent?.trim(),width:r.width,height:r.height,background:getComputedStyle(node).backgroundColor,border:getComputedStyle(node).borderTopWidth,faceHeight:before.content==='none'?r.height:r.height-parseFloat(before.top)-parseFloat(before.bottom)};
   }));measurements.push({width,toolbarHeight:await tools.evaluate(node=>node.getBoundingClientRect().height),buttons:metrics});
   await page.screenshot({path:join(directory,`album-${width}.png`)});
   if(phase==='before')continue;
   // Option B (2026-11-27): one row of circles in touch boxes of at least 44px (48px on touch), chips
   // aside; compact phone density (2026-11-29) paints a 40px face inside them.
   if(width<=720)for(const button of metrics)if(!/^Remove /.test(button.label||'')){expect(button.height).toBeGreaterThanOrEqual(44);expect(Math.abs(button.width-button.height)).toBeLessThan(1);expect(Math.round(button.faceHeight)).toBe(40);expect(button.border).toBe('0px');}
   if(width<=720){await expect(tools.locator('.uploader-chip')).toHaveCount(0);await expect(page.getByRole('button',{name:'More album actions',exact:true})).toBeVisible();}
   expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
   const overlap=await tools.locator('button').evaluateAll(nodes=>nodes.some((node,i)=>{const a=node.getBoundingClientRect();return nodes.slice(i+1).some(other=>{const b=other.getBoundingClientRect();return Math.min(a.right,b.right)>Math.max(a.left,b.left)+1&&Math.min(a.bottom,b.bottom)>Math.max(a.top,b.top)+1;});}));expect(overlap).toBe(false);
   await showAlbumMedia(page,'Photos');await expect(tools.locator('.view-dot')).toHaveCount(1);await tools.getByRole('button',{name:'Remove Photos filter',exact:true}).click();await expect(tools.locator('.album-type-chip')).toHaveCount(0);await expect(tools.locator('.view-dot')).toHaveCount(0);
   await tools.getByRole('button',{name:'Select',exact:true}).click({position:{x:24,y:2}});await expect(tools.getByRole('button',{name:'Done',exact:true})).toHaveAttribute('aria-pressed','true');await tools.getByRole('button',{name:'Done',exact:true}).click();
   await tools.getByRole('button',{name:'View options',exact:true}).click({position:{x:24,y:2}});const panel=page.getByRole('dialog',{name:'View options'});await expect(panel).toBeVisible();await panel.getByRole('button',{name:'Show results',exact:true}).click();await expect(panel).toHaveCount(0);
   // People filter from the hero chips (Phase 6); a long name still fits without sideways scrolling.
   await page.getByRole('button',{name:'Filter album by person',exact:true}).click();await page.getByRole('group',{name:'Uploaded by'}).getByRole('button',{name:longName}).click();
   await expect(page.getByRole('status').filter({hasText:'the rest are dimmed'})).toContainText(longName);expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);await page.getByRole('button',{name:'Show everyone’s',exact:true}).click();await page.getByRole('button',{name:'Filter album by person',exact:true}).click();
  }
  if(phase!=='before'&&info.project.name==='chromium'){await page.setViewportSize({width:320,height:844});await page.emulateMedia({forcedColors:'active'});await expect(page.locator('.avatar-toggle')).toHaveCSS('border-top-style','solid');await expect(page.locator('.avatar-toggle')).toHaveCSS('border-top-width','1px');await page.emulateMedia({forcedColors:'none'});}
  writeFileSync(join(directory,'measurements.json'),JSON.stringify(measurements,null,2));
 });
});

test('Album thumbnails identify uploaders without filtering on desktop and mobile',async({page,app},info)=>{
  const {entries,queries,state}=await albumFixture(page,app.url);await noGrouping(page);
  entries[1].uploader.name='Another Uploader With A Very Long Name';entries[1].preview_kind='video';
  Object.assign(entries[1],{reaction_summaries:[{reaction:'❤️',count:2}]});await page.reload();await noGrouping(page);
  const before=!!process.env.ALBUM_UPLOADER_HINT_BEFORE,evidence=join('factory/evidence/album-uploader-hints-1012a',info.project.name);mkdirSync(evidence,{recursive:true});
  await expect(page.locator('.uploader-badge')).toHaveCount(before?0:2);
  if(!before){await expect(page.locator('.uploader-badge').first()).toHaveText('You');await expect(page.locator('.uploader-badge').nth(1)).toHaveAttribute('title','Uploaded by Another Uploader With A Very Long Name (@another)');await expect(page.getByRole('button',{name:'Preview another-photo.png',exact:true})).toHaveAccessibleDescription('Uploaded by Another Uploader With A Very Long Name (@another). Video');}
  for(const [name,width] of [['desktop',1280],['mobile',320]] as const){
    await page.setViewportSize({width,height:844});await page.mouse.move(0,0);
    expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
    // Thumbnail rule: the uploader and its reactions share the bottom-left row, clear of the video length.
    if(!before){
      // Resizing animates the album grid. Compare the rectangles from the same frame.
      const {card,badge,reaction,kind}=await page.locator('.album-media .media-card').nth(1).evaluate(tile=>{
        const rect=(selector:string)=>tile.querySelector(selector)!.getBoundingClientRect().toJSON();
        return {card:tile.getBoundingClientRect().toJSON(),badge:rect('.uploader-badge'),reaction:rect('.card-reactions'),kind:rect('.media-kind')};
      });
      expect(badge.left).toBeGreaterThanOrEqual(card.left);
      expect(badge.right).toBeLessThanOrEqual(card.right);
      expect(badge.right).toBeLessThanOrEqual(reaction.left);
      expect(Math.abs(reaction.y+reaction.height/2-badge.y-badge.height/2)).toBeLessThan(1);
      expect(reaction.right).toBeLessThanOrEqual(kind.left);
    }
    await page.screenshot({path:join(evidence,(before?'before':'after')+'-'+name+'.png')});
  }
  if(before)return;
  expect(queries.every(query=>!query.searchParams.has('uploader'))).toBe(true);
  await page.getByRole('button',{name:'Load more',exact:true}).click();await expect(page.locator('.uploader-badge')).toHaveCount(4);await expect(page.locator('.uploader-badge').nth(2)).toHaveText('Guest uploader');await expect(page.locator('.uploader-badge').nth(3)).toHaveText('Unknown uploader');
  await page.getByRole('button',{name:'Select',exact:true}).click();await expect(page.locator('.uploader-badge')).toHaveCount(0);await page.getByRole('button',{name:'Done',exact:true}).click();await expect(page.locator('.uploader-badge')).toHaveCount(4);
  state.facets=[entries[0].uploader];state.nextPage=false;entries.splice(1);await page.reload();await expect(page.locator('.uploader-badge')).toHaveCount(1);
  state.hidden=true;await page.reload();await expect(page.locator('.uploader-badge')).toHaveCount(0);
});

test('baseline captures the missing explicit desktop Album selection entry point',async({page,app},info)=>{
  test.skip(!process.env.ALBUM_UPLOADER_BEFORE,'Before-only evidence against the baseline build.');
  await albumFixture(page,app.url);await noGrouping(page);await page.mouse.move(0,0);
  await expect(page.getByRole('button',{name:'Select',exact:true})).toHaveCount(0);
  const evidence=join('factory/evidence/album-uploaders-1012a',info.project.name);mkdirSync(evidence,{recursive:true});
  await page.screenshot({path:join(evidence,'before-desktop.png')});await page.setViewportSize({width:390,height:844});await page.screenshot({path:join(evidence,'before-mobile.png')});
});

test('Album desktop selection has an explicit entry point and survives zero selected and pagination',async({page,app},info)=>{
  test.skip(!!process.env.ALBUM_UPLOADER_BEFORE,'After-only behaviour.');
  await albumFixture(page,app.url);await noGrouping(page);
  await page.getByRole('button',{name:'Select',exact:true}).click();
  await expect(page.locator('.album-media .media-card.selection-mode')).toHaveCount(2);
  await page.getByRole('button',{name:'Select your-photo.png',exact:true}).first().click();
  const second=page.getByRole('button',{name:'Select another-photo.png',exact:true}).first();await second.focus();await page.keyboard.press('Space');
  await expect(page.getByRole('region',{name:'Selected album item actions'})).toContainText('2 selected');await expect(page.locator('.media-viewer')).toHaveCount(0);
  await page.getByRole('button',{name:'Load more',exact:true}).click();await expect(page.locator('.album-media .media-card')).toHaveCount(4);await expect(page.getByRole('region',{name:'Selected album item actions'})).toContainText('2 selected');
  await page.getByRole('button',{name:'Clear selection',exact:true}).click();await expect(page.getByRole('region',{name:'Selected album item actions'})).toHaveCount(0);await expect(page.locator('.album-media .media-card.selection-mode')).toHaveCount(4);
  await page.getByRole('button',{name:'Select legacy-photo.png',exact:true}).first().click();await page.getByRole('button',{name:'Done',exact:true}).click();await expect(page.locator('.album-media .media-card.selection-mode')).toHaveCount(0);
  await page.getByRole('button',{name:'Select',exact:true}).click();await page.keyboard.press('Escape');await expect(page.locator('.album-media .media-card.selection-mode')).toHaveCount(0);
  const evidence=join('factory/evidence/album-uploaders-1012a',info.project.name);mkdirSync(evidence,{recursive:true});await page.screenshot({path:join(evidence,'after-desktop.png')});
});

test('Album uploader choices cover all pages and dim everyone else while preserving other filters',async({page,app})=>{
  test.skip(!!process.env.ALBUM_UPLOADER_BEFORE,'After-only behaviour.');
  const {queries}=await albumFixture(page,app.url);
  await page.getByRole('button',{name:'Filter album by person',exact:true}).click();const people=page.getByRole('group',{name:'Uploaded by'});
  await expect(people.getByRole('button',{name:/Unknown uploader/})).toBeVisible();await people.getByRole('button',{name:/You/}).click();await people.getByRole('button',{name:/Unknown uploader/}).click();
  // Several people OR together; their photos stay bright and the rest dim, with no uploader query.
  await expect(page.locator('.album-tile:not(.dimmed)')).not.toHaveCount(0);expect(queries.at(-1)?.searchParams.getAll('uploader')).toEqual([]);
  await page.getByRole('button',{name:'View options',exact:true}).click();const panel=page.getByRole('dialog',{name:'View options'});
  await panel.getByRole('searchbox',{name:'Filter by name'}).fill('legacy');await expect.poll(()=>queries.at(-1)?.searchParams.get('filterName')).toBe('legacy');await panel.getByRole('button',{name:'Show results',exact:true}).click();await expect(panel).toHaveCount(0);
  await expect(page.locator('.album-media .media-card')).toHaveCount(1);
  await page.getByRole('button',{name:'Show everyone’s',exact:true}).click();await expect(page.locator('.album-tile.dimmed')).toHaveCount(0);expect(queries.at(-1)?.searchParams.get('filterName')).toBe('legacy');
  await page.getByRole('button',{name:'Preview legacy-photo.png',exact:true}).click();await expect(page.locator('.gallery-metadata')).toContainText('Uploaded by');await expect(page.locator('.gallery-metadata')).toContainText('Unknown uploader');
});

test('filtering an album by person dims other people\'s photos instead of hiding them',async({page,app},info)=>{
  test.skip(!!process.env.ALBUM_UPLOADER_BEFORE,'After-only behaviour.');
  const {queries}=await albumFixture(page,app.url);await expect(page.locator('.album-tile.dimmed')).toHaveCount(0);const before=queries.length;
  await page.getByRole('button',{name:'Filter album by person',exact:true}).click();await page.locator('.person-chip').filter({hasText:'Another Uploader'}).click();
  await expect(page.locator('.album-media .media-card')).toHaveCount(2);await expect(page.locator('.album-tile.dimmed')).toHaveCount(1);await expect(page.getByRole('status').filter({hasText:'the rest are dimmed'})).toBeVisible();
  // Dimming is client-side: no uploader filter goes to the server and the album keeps its shape.
  expect(queries.slice(before).some(query=>query.searchParams.has('uploader'))).toBe(false);
  await page.getByRole('button',{name:'Show everyone’s',exact:true}).click();await expect(page.locator('.album-tile.dimmed')).toHaveCount(0);
  await page.setViewportSize({width:320,height:844});expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  const evidence=join('factory/evidence/album-uploaders-1012a',info.project.name);mkdirSync(evidence,{recursive:true});await page.screenshot({path:join(evidence,'after-mobile-dimming.png')});
});
test('Album uploader facet failure supports retry and does not hide the gallery',async({page,app})=>{
  test.skip(!!process.env.ALBUM_UPLOADER_BEFORE,'After-only behaviour.');
  const {state}=await albumFixture(page,app.url,{facetFailure:true});await page.getByRole('button',{name:'Filter album by person',exact:true}).click();const people=page.getByRole('group',{name:'Uploaded by'});
  await expect(people).toContainText('could not be loaded');await expect(page.locator('.album-media .media-card')).toHaveCount(2);state.facetFailure=false;await people.getByRole('button',{name:'Retry uploaders',exact:true}).click();await expect(people.getByRole('button',{name:/You/})).toBeVisible();
});
test('Album transient listing failures retain thumbnails for retry',async({page,app})=>{
  test.skip(!!process.env.ALBUM_UPLOADER_BEFORE,'After-only behaviour.');
  const {state,queries}=await albumFixture(page,app.url);state.listFailure=true;
  await showAlbumMedia(page,'Photos',false);
  await expect(page.getByRole('alert')).toContainText('Album temporarily unavailable.');await expect(page.locator('.album-media .media-card')).toHaveCount(2);
  state.listFailure=false;await page.getByRole('button',{name:'Try again',exact:true}).click();await expect(page.getByRole('alert')).toHaveCount(0);expect(queries.at(-1)?.searchParams.get('type')).toBe('image');expect(queries.at(-1)?.searchParams.getAll('uploader')).toHaveLength(0);
});
test('Album selection does not broaden VIEW or archived removal permissions',async({page,app})=>{
  test.skip(!!process.env.ALBUM_UPLOADER_BEFORE,'After-only behaviour.');
  const {state}=await albumFixture(page,app.url,{permission:'VIEW'});
  await expect(page.getByRole('button',{name:'Select',exact:true})).toHaveCount(0);await expect(page.locator('.album-media .item-selector')).toHaveCount(0);
  state.permission='OWNER';state.archived=true;await page.reload();await expect(page.getByRole('button',{name:'Select',exact:true})).toHaveCount(0);await expect(page.locator('.album-media .item-selector')).toHaveCount(0);
});

test('Album contributor removal follows added-by permission, not original uploader',async({page,app})=>{
  test.skip(!!process.env.ALBUM_UPLOADER_BEFORE,'After-only behaviour.');
  const {entries,uploaders}=await albumFixture(page,app.url,{permission:'CONTRIBUTE'});entries[0].uploader=uploaders[1];entries[1].uploader=uploaders[0];await page.reload();await noGrouping(page);
  await page.getByRole('button',{name:'Select',exact:true}).click();await expect(page.locator('.album-media .item-selector')).toHaveCount(1);
  await page.getByRole('button',{name:'Select your-photo.png',exact:true}).first().click();await page.getByRole('button',{name:'Remove from album',exact:true}).click();
  const dialog=page.getByRole('dialog',{name:'Remove from album?'});await expect(dialog).toContainText('the photos stay in the Library.');await dialog.getByRole('button',{name:/^Remove/}).click();
  await expect(page.locator('.album-media .media-card')).toHaveCount(1);expect(entries[0].uploader.key).toBe(uploaders[1].key);
});

test('Album media type filter composes with person dimming without fetching every page',async({page,app})=>{
  test.skip(!!process.env.ALBUM_UPLOADER_BEFORE,'After-only behaviour.');
  const {entries,queries}=await albumFixture(page,app.url);entries[1].preview_kind='video';entries[1].mime='video/mp4';entries[1].name='another-video.mp4';await page.reload();
  await page.getByRole('button',{name:'Filter album by person',exact:true}).click();await page.locator('.person-chip').filter({hasText:'You'}).click();
  await showAlbumMedia(page,'Videos');await expect(page.locator('.album-media .media-card')).toHaveCount(1);await expect(page.getByRole('button',{name:'Preview another-video.mp4',exact:true})).toBeVisible();
  expect(queries.at(-1)?.searchParams.get('type')).toBe('video');expect(queries.at(-1)?.searchParams.getAll('uploader')).toHaveLength(0);expect(queries.some(query=>query.searchParams.has('cursor'))).toBe(false);
});
test('Album media-type empty results explain the filter and offer clearing',async({page,app})=>{
  test.skip(!!process.env.ALBUM_UPLOADER_BEFORE,'After-only behaviour.');
  await albumFixture(page,app.url);await showAlbumMedia(page,'Videos');
  await expect(page.getByRole('heading',{name:'No media matches these filters.'})).toBeVisible();await expect(page.getByRole('button',{name:'Add from your library',exact:true})).toHaveCount(0);await page.getByRole('button',{name:'Clear filters',exact:true}).click();await expect(page.locator('.album-media .media-card')).toHaveCount(2);
});

test('Album non-JSON authorization failures clear gallery and uploader metadata',async({page,app})=>{
  test.skip(!!process.env.ALBUM_UPLOADER_BEFORE,'After-only behaviour.');
  const {album}=await albumFixture(page,app.url);
  await page.getByRole('button',{name:'Preview your-photo.png',exact:true}).click();await expect(page.locator('.gallery-metadata')).toContainText('Uploaded by');await page.keyboard.press('Escape');await expect(page.locator('.media-viewer')).toHaveCount(0);
  await page.route('**/api/albums/'+album.id+'?*',route=>route.fulfill({status:403,contentType:'text/plain',body:'Forbidden'}));await page.route('**/api/albums/'+album.id+'/uploaders',route=>route.fulfill({status:403,contentType:'text/plain',body:'Forbidden'}));
  await showAlbumMedia(page,'Photos',false);await expect(page.locator('.album-media .media-card')).toHaveCount(0);await expect(page.getByRole('button',{name:/^Uploaded by/})).toHaveCount(0);await expect(page.locator('.gallery-metadata')).toHaveCount(0);await expect(page.getByRole('alert')).toContainText('Request failed.');
});

test('Received Album removal retains selection of remaining download-only items',async({page,app})=>{
  test.skip(!!process.env.ALBUM_UPLOADER_BEFORE,'After-only behaviour.');
  const {album,entries}=await albumFixture(page,app.url),share=randomUUID(),removed=new Set<string>();
  const detail=()=>({id:album.id,shareId:share,root:album.id,name:album.title,type:'album',size:200,permission:'CONTRIBUTE',allowDownload:true,expiresAt:null,person:{id:randomUUID(),display_name:'External owner',username:null},breadcrumbs:[],nextCursor:null,entries:entries.slice(0,2).filter(entry=>!removed.has(entry.id)).map(entry=>({id:entry.id,name:entry.name,type:'file',kind:'image',size:entry.size,created:entry.created,media_width:640,media_height:480,canRemove:entry.id===entries[0].id}))});
  await page.route('**/api/received/'+share+'/uploaders',route=>route.fulfill({json:{uploaders:[]}}));
  await page.route('**/api/received/'+share,route=>route.fulfill({json:detail()}));await page.route('**/api/received/'+share+'?*',route=>route.fulfill({json:detail()}));
  const image=await sharp({create:{width:240,height:240,channels:3,background:'#b8c3bd'}}).png().toBuffer();await page.route('**/api/received/'+share+'/thumbnail?*',route=>route.fulfill({contentType:'image/png',body:image}));await page.route('**/api/received/'+share+'/items/*',route=>{removed.add(new URL(route.request().url()).pathname.split('/').at(-1)!);return route.fulfill({json:{ok:true}});});
  await page.goto(app.url+'/received/'+share);await expect(page.locator('.album-media .media-card')).toHaveCount(2);await expect(page.getByRole('button',{name:/^Uploaded by/})).toHaveCount(0);await expect(page.locator('.uploader-strip')).toHaveCount(0);
  await page.getByRole('button',{name:'Select',exact:true}).click();await page.getByRole('button',{name:'Select your-photo.png',exact:true}).click();await page.getByRole('button',{name:'Select another-photo.png',exact:true}).click();await page.getByRole('button',{name:'Remove from album',exact:true}).click();await page.getByRole('dialog',{name:'Remove from album?'}).getByRole('button',{name:'Remove from album',exact:true}).click();
  await expect(page.locator('.album-media .media-card')).toHaveCount(1);await expect(page.getByRole('region',{name:'Selected album item actions'})).toContainText('1 selected');await expect(page.getByRole('button',{name:'Deselect another-photo.png',exact:true})).toBeVisible();await expect(page.getByRole('button',{name:'Remove from album',exact:true})).toHaveCount(0);
});

test('hidden collections keep identity private until promotion refreshes Album attribution',async({page,app})=>{
  test.skip(!!process.env.ALBUM_UPLOADER_BEFORE,'After-only behaviour.');
  const {state,album}=await albumFixture(page,app.url);state.hidden=true;await page.reload();await expect(page.locator('.album-media .media-card')).toHaveCount(2);await expect(page.getByRole('button',{name:/^Uploaded by/})).toHaveCount(0);await expect(page.locator('.uploader-strip')).toHaveCount(0);
  await page.getByRole('button',{name:'Preview your-photo.png',exact:true}).click();await expect(page.locator('.gallery-metadata')).not.toContainText('Uploaded by');
  await page.keyboard.press('Escape');await expect(page.locator('.media-viewer')).toHaveCount(0);await page.route('**/api/albums/'+album.id,route=>{if(route.request().method()==='PATCH'){state.hidden=false;return route.fulfill({json:{album:{...album,hidden:0,permission:'OWNER',allow_download:true}}});}return route.fallback();});
  await page.getByRole('button',{name:'Keep as album',exact:true}).click();await page.getByRole('button',{name:'Filter album by person',exact:true}).click();await expect(page.getByRole('group',{name:'Uploaded by'}).getByRole('button',{name:/You/})).toBeVisible();await page.getByRole('button',{name:'Preview your-photo.png',exact:true}).click();await expect(page.locator('.gallery-metadata')).toContainText('Uploaded by');
});

test('Album selection stays compact and keeps media controls distinct at narrow widths',async({page,app},info)=>{
  await albumFixture(page,app.url);
  await page.getByRole('button',{name:'Load more',exact:true}).click();
  await page.getByRole('button',{name:'Select',exact:true}).click();
  for(const card of await page.locator('.media-preview').all())await card.click();
  const bar=page.getByRole('region',{name:'Selected album item actions'});
  await expect(bar).toContainText('4 selected');
  const before=!!process.env.ALBUM_MOBILE_BEFORE,evidence=join('factory/evidence/album-mobile-1016a',before?'before':'after',info.project.name);
  mkdirSync(evidence,{recursive:true});
  for(const width of [320,390,768,1280]){
    await page.setViewportSize({width,height:844});
    await page.evaluate(()=>scrollTo(0,0));
    await page.screenshot({path:join(evidence,width+'.png')});
    const bounds=await bar.boundingBox();
    if(!before){
      expect(bounds!.height).toBeLessThanOrEqual(144);const actionRows=await bar.locator('.bulk-actions>button').evaluateAll(nodes=>nodes.map(node=>Math.round(node.getBoundingClientRect().top)));expect(new Set(actionRows).size).toBe(1);
      const count=await bar.locator('.bulk-count').boundingBox(),clear=await bar.getByRole('button',{name:'Clear selection'}).boundingBox();
      expect(count!.x+count!.width).toBeLessThanOrEqual(clear!.x);
      expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
      await expect(page.locator('.album-media .favourite-button')).toHaveCount(0);
      const title=await page.locator('.app-page-header .shell-header-detail').boundingBox(),menu=await page.getByRole('button',{name:'More album actions'}).boundingBox();
      // The count is on the cover and More in the icon row under it, so the two never overlap.
      expect(title!.x+title!.width<=menu!.x||title!.y+title!.height<=menu!.y).toBe(true);
    }
  }
  if(!before){
    await page.getByRole('button',{name:'Remove from album',exact:true}).click();
    await expect(page.getByRole('dialog',{name:'Remove from album?'})).toBeVisible();
    await page.getByRole('button',{name:'Cancel',exact:true}).click();
    await expect(bar).toContainText('4 selected');
    await page.getByRole('button',{name:'Done',exact:true}).click();
    await expect(bar).toHaveCount(0);
    await expect(page.locator('.album-media .favourite-button')).toHaveCount(4);
  }
});

test('Album hearts scale within circular faces and selected frames follow the card edge',async({page,app},info)=>{
  await albumFixture(page,app.url);
  const before=!!process.env.ALBUM_THUMBNAIL_BEFORE,evidence=join('factory/evidence/album-mobile-1016a/thumbnail-controls',before?'before':'after',info.project.name);
  mkdirSync(evidence,{recursive:true});
  const first=page.locator('.album-media .media-card').first();
  for(const width of [320,390,1280]){
    await page.setViewportSize({width,height:844});await page.evaluate(()=>scrollTo(0,0));
    // Thumbnail rule: the star toggle appears on hover (desktop) and leaves the tile on touch.
    const heart=first.locator('.favourite-button'),fine=await page.evaluate(()=>matchMedia('(hover:hover) and (pointer:fine)').matches);
    if(fine){await first.hover();await expect(heart).toBeVisible();}else await expect(heart).toBeHidden();
    // The tile springs back from its selected scale after Done, so measure once it settles.
    if(fine)await expect.poll(()=>first.locator('.media-frame').evaluate(node=>getComputedStyle(node).transform)).toMatch(/^(none|matrix\(1, 0, 0, 1, 0, 0\))$/);
    const geometry=fine?await heart.evaluate(button=>{const target=button.getBoundingClientRect(),style=getComputedStyle(button);return{width:target.width,height:target.height,radius:style.borderRadius};}):null;
    await page.screenshot({path:join(evidence,width+'-browsing.png')});
    if(!before&&geometry){expect(geometry.width).toBe(30);expect(geometry.height).toBe(30);expect(geometry.radius).toBe('50%');}
    await page.getByRole('button',{name:'Select',exact:true}).click();await first.locator('.item-selector').click();
    // Selected tiles shrink inside a teal ring drawn by the frame.
    const frame=await first.locator('.media-frame').evaluate(node=>{const style=getComputedStyle(node,'::after');return{opacity:style.opacity,shadow:style.boxShadow,transform:getComputedStyle(node).transform};});
    await page.evaluate(()=>scrollTo(0,0));await page.screenshot({path:join(evidence,width+'-selected.png')});
    if(!before){expect(frame.shadow).toContain('inset');await expect.poll(()=>first.locator('.media-frame').evaluate(node=>getComputedStyle(node,'::after').opacity)).toBe('1');}
    await page.getByRole('button',{name:'Done',exact:true}).click();
  }
  if(!before){
    await page.route('**/favourite',route=>route.fulfill({json:{favourite:route.request().method()==='PUT'}}));
    if(await page.evaluate(()=>matchMedia('(hover:hover) and (pointer:fine)').matches))await first.hover();else return;
    await first.getByRole('button',{name:'Add to favourites',exact:true}).click();
    await expect(first.getByRole('button',{name:'Remove from favourites',exact:true})).toHaveAttribute('aria-pressed','true');
    await first.getByRole('button',{name:'Remove from favourites',exact:true}).click();
    await expect(first.getByRole('button',{name:'Add to favourites',exact:true})).toHaveAttribute('aria-pressed','false');
  }
});

test('Album avatar group opens inline into uploader chips',async({page,app},info)=>{
 const {uploaders,queries}=await albumFixture(page,app.url,{people:true});
 uploaders[1].name='Another Uploader With A Very Long Family Name';await page.reload();
 const before=!!process.env.ALBUM_PEOPLE_BEFORE,directory=join('factory/evidence/album-inline-people-1028a',before?'before':'after',info.project.name);mkdirSync(directory,{recursive:true});
 for(const width of [320,390,1280]){
  await page.setViewportSize({width,height:844});await page.evaluate(()=>scrollTo(0,0));
  // The header settles into the new width (finite, time-based animations) before anything is measured.
  await page.evaluate(()=>Promise.all(document.getAnimations().filter(a=>a.timeline===document.timeline&&a.effect?.getTiming().iterations!==Infinity).map(a=>a.finished.catch(()=>{}))));
  if(!before)await page.locator('.album-people-reveal').evaluate(node=>Promise.all(node.getAnimations({subtree:true}).map(animation=>animation.finished.catch(()=>{}))));
  await page.screenshot({path:join(directory,width+'-collapsed.png')});
  if(before)continue;
  const trigger=page.getByRole('button',{name:'Filter album by person',exact:true}),panel=page.getByRole('group',{name:'Uploaded by',exact:true});
  // Opening the people chips keeps the icon row in place; Select marks where the tools sit.
  const header=page.locator('.album-detail-tools'),tools=page.locator('.album-media-select'),collapsed=await header.boundingBox(),toolsBefore=await tools.boundingBox(),triggerBefore=await trigger.boundingBox();
  await trigger.focus();await page.keyboard.press('Enter');await expect(trigger).toHaveAttribute('aria-expanded','true');
  await expect(panel.getByRole('button',{name:uploaders[1].name,exact:true})).toBeVisible();
  await expect(panel.getByRole('button',{name:'Guest uploader',exact:true})).toBeVisible();
  for(const chip of await panel.getByRole('button').all()){const box=await chip.boundingBox();expect(box!.height).toBeGreaterThanOrEqual(44);}
  await expect(trigger).toHaveCSS('outline-style','solid');
  await page.locator('.album-people-reveal').evaluate(node=>Promise.all(node.getAnimations({subtree:true}).map(animation=>animation.finished.catch(()=>{}))));
  const expanded=await header.boundingBox(),toolsAfter=await tools.boundingBox(),triggerAfter=await trigger.boundingBox(),panelBox=await panel.boundingBox();
  expect(Math.abs(expanded!.height-collapsed!.height)).toBeLessThan(1);expect(Math.abs(toolsAfter!.y-toolsBefore!.y)).toBeLessThan(1);
  // The avatars stay on the cover and the chips open in a row directly under the icon row (option B).
  expect(Math.abs(triggerAfter!.x-triggerBefore!.x)).toBeLessThan(1);
  expect(panelBox!.y).toBeGreaterThanOrEqual(expanded!.y+expanded!.height-1);
  const chipCentres=await panel.getByRole('button').evaluateAll(nodes=>nodes.map(node=>{const box=node.getBoundingClientRect();return Math.round(box.y+box.height/2);}));expect(new Set(chipCentres).size).toBe(1);
  const scroll=await panel.evaluate(node=>({width:node.clientWidth,scroll:node.scrollWidth}));if(width<=390)expect(scroll.scroll).toBeGreaterThan(scroll.width);
  // The chips open under the icon row (option B), so Tab reaches them after the row's last control, in visual order.
  if(info.project.name!=='mobile-webkit'){await header.locator('button:visible').last().focus();await page.keyboard.press('Tab');await expect(panel.getByRole('button',{name:'All photos',exact:true})).toBeFocused();}else await panel.getByRole('button',{name:'All photos',exact:true}).focus();
  await panel.evaluate(node=>node.scrollLeft=0);
  await page.screenshot({path:join(directory,width+'-expanded.png')});
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  await panel.getByRole('button',{name:uploaders[1].name,exact:true}).click();
  await expect(panel.getByRole('button',{name:uploaders[1].name,exact:true})).toHaveAttribute('aria-pressed','true');
  // Chosen people stay bright and the rest dim on the client (Phase 6); no uploader query reaches the server.
  await expect(page.locator('.album-media .media-card')).toHaveCount(2);await expect(page.locator('.album-tile.dimmed')).toHaveCount(1);expect(queries.at(-1)?.searchParams.getAll('uploader')).toEqual([]);
  await panel.getByRole('button',{name:'You',exact:true}).click();await expect(page.locator('.album-tile.dimmed')).toHaveCount(0);
  await panel.getByRole('button',{name:uploaders[1].name,exact:true}).click();
  await expect(panel.getByRole('button',{name:uploaders[1].name,exact:true})).toHaveAttribute('aria-pressed','false');await expect(page.locator('.album-tile.dimmed')).toHaveCount(1);
  await panel.getByRole('button',{name:'You',exact:true}).focus();await page.keyboard.press('Escape');
  await expect(trigger).toHaveAttribute('aria-expanded','false');await expect(trigger).toBeFocused();await expect(panel).toHaveCount(0);
  await expect(page.getByRole('status').filter({hasText:'the rest are dimmed'})).toBeVisible();
  await trigger.click();await panel.getByRole('button',{name:'All photos',exact:true}).click();await expect(panel.getByRole('button',{name:'All photos',exact:true})).toHaveAttribute('aria-pressed','true');
  await expect(page.locator('.album-tile.dimmed')).toHaveCount(0);await trigger.click();await expect(panel).toHaveCount(0);
 }
 if(!before){
  const trigger=page.getByRole('button',{name:'Filter album by person',exact:true});
  await trigger.evaluate(button=>{button.click();button.click();button.click();});await expect(trigger).toHaveAttribute('aria-expanded','true');
  await trigger.click();await expect(trigger).toHaveAttribute('aria-expanded','false');
  await page.emulateMedia({reducedMotion:'reduce'});await page.getByRole('button',{name:'Filter album by person',exact:true}).click();
  await expect(page.locator('.album-people-reveal')).toHaveCSS('animation-name','none');
  await page.getByRole('group',{name:'Uploaded by',exact:true}).getByRole('button',{name:'Guest uploader',exact:true}).click();await expect(page.locator('.album-tile.dimmed')).toHaveCount(2);expect(queries.at(-1)?.searchParams.getAll('uploader')).toEqual([]);
 }
});

test('Album people chips recover from uploader loading errors and stay private in hidden collections',async({page,app})=>{
 test.skip(!!process.env.ALBUM_PEOPLE_BEFORE,'After-only behaviour.');
 const {state}=await albumFixture(page,app.url,{people:true,facetFailure:true});
 const trigger=page.getByRole('button',{name:'Filter album by person',exact:true});await trigger.click();
 const panel=page.getByRole('group',{name:'Uploaded by',exact:true});await expect(panel).toContainText('could not be loaded');
 state.facetFailure=false;await panel.getByRole('button',{name:'Retry uploaders',exact:true}).click();await expect(panel.getByRole('button',{name:'You',exact:true})).toBeVisible();
 state.hidden=true;await page.reload();await expect(trigger).toHaveCount(0);await expect(panel).toHaveCount(0);
 state.hidden=false;state.facets=[];await page.reload();await trigger.click();await expect(panel).toContainText('No uploaders to filter yet.');
});
