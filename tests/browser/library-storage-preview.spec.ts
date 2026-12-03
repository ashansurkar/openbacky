import {test as base,expect,type Page} from '@playwright/test';
import {spawn,type ChildProcess} from 'node:child_process';
import {mkdtempSync,rmSync,mkdirSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import sharp from 'sharp';
const phase=process.env.UI_EVIDENCE_PHASE||'after',before=phase==='before',evidence='factory/evidence/library-storage-preview-1008a/'+phase;
const libraryListing=/\/api\/(?:entries|library-feed)\?/;
const test=base.extend<{app:string}>({app:async({},use)=>{
 const directory=mkdtempSync(join(tmpdir(),'openbacky-library-storage-preview-'));let child:ChildProcess|undefined;
 try{
  child=spawn('bun',['server/index.ts'],{env:{...process.env,DATA_DIR:directory,HOST:'127.0.0.1',PORT:'0',PUBLIC_ORIGIN:'',SETUP_TOKEN:'library-preview-fixture-long-enough-key'},stdio:['ignore','pipe','pipe']});
  const url=await new Promise<string>((resolve,reject)=>{let logs='';const timer=setTimeout(()=>reject(Error(logs)),10000);child!.stderr!.on('data',d=>logs+=d);child!.stdout!.on('data',d=>{const match=/listening on 127.0.0.1:(\d+)/.exec(String(d));if(match){clearTimeout(timer);resolve('http://127.0.0.1:'+match[1]);}});child!.once('exit',()=>{clearTimeout(timer);reject(Error(logs));});});
  await use(url);
 }finally{if(child&&child.exitCode===null&&child.signalCode===null)await new Promise<void>(resolve=>{child!.once('exit',resolve);child!.kill('SIGTERM');});rmSync(directory,{recursive:true,force:true});}
}});
test.use({serviceWorkers:'block'});
async function setup(page:Page,app:string){await page.request.post(app+'/api/auth/setup',{headers:{'X-Openbacky':'1'},data:{email:'fixture@example.test',password:'library-preview-password',setupToken:'library-preview-fixture-long-enough-key'}});}
async function screenshot(page:Page,name:string){mkdirSync(evidence,{recursive:true});await page.screenshot({path:join(evidence,name+'.png')});}
async function fixtures(page:Page,includeMediaFeed=false){
 const now=Date.now(),entries=['image','video','pdf'].map((kind,i)=>({id:crypto.randomUUID(),name:['Picture.png','Clip.mp4','Document.pdf'][i],kind:'file',mime:['image/png','video/mp4','application/pdf'][i],preview_kind:kind,size:123,created:now,modified:now,parent:null,connector_id:null,media_width:1200,media_height:800}));
 const thumbnail=await sharp({create:{width:80,height:60,channels:3,background:'#4f92a8'}}).webp().toBuffer(),viewer=await sharp({create:{width:600,height:400,channels:3,background:'#e2bd68'}}).webp().toBuffer();
 await page.route(includeMediaFeed?libraryListing:'**/api/entries?*',route=>route.fulfill({json:{entries,nextCursor:null,breadcrumbs:[],limit:100}}));
 return{entries,thumbnail,viewer};
}

test('individual album action preserves selection and submits only its media',async({page,app},testInfo)=>{
 await setup(page,app);const {entries,thumbnail}=await fixtures(page,true);let added:string[]=[];
 await page.route('**/api/entries/*/thumbnail*',route=>route.fulfill({contentType:'image/webp',body:thumbnail}));
 const user=(await(await page.request.get(app+'/api/auth/status')).json()).user;
 await page.route(/\/api\/albums(?:\/|\?|$)/,route=>route.request().method()==='POST'?(added.push(route.request().postDataJSON().entryId),route.fulfill({json:{ok:true}})):route.fulfill({json:{albums:[{id:'target',owner:user.id,title:'Memories',permission:'OWNER'}],nextCursor:null}}));
 for(const width of [1280,390]){
  await page.setViewportSize({width,height:844});// Media hides card menus while selecting; All files keeps them beside the selection.
  await page.goto(app+'/library?mode=files');await expect(page.getByRole('button',{name:'Actions for '+entries[0].name})).toBeVisible();
  await page.locator('.library-select').click();await page.getByRole('button',{name:'Select '+entries[1].name,exact:true}).click();
  await page.getByRole('button',{name:'Actions for '+entries[0].name}).click();
  const action=page.getByRole('button',{name:'Add to albums',exact:true});await screenshot(page,'album-menu-'+width+'-'+testInfo.project.name);
  if(before){await expect(action).toHaveCount(0);continue;}
  await action.click();const dialog=page.getByRole('dialog',{name:'Add 1 photo to an album'});await expect(dialog).toBeVisible();
  await dialog.getByRole('checkbox',{name:/^Memories/}).check();
  await dialog.getByRole('button',{name:'Add to Memories',exact:true}).click();
  // The sheet confirms in place under a new title (Phase 6).
  const added=page.getByRole('dialog',{name:'Added to Memories'});await added.getByRole('button',{name:'Done',exact:true}).click();await expect(added).toHaveCount(0);await expect(page.getByRole('button',{name:'Deselect '+entries[1].name,exact:true})).toBeVisible();
 }
 if(before)return;expect(added).toEqual([entries[0].id,entries[0].id]);
 await page.goto(app+'/library?mode=files');await page.getByRole('button',{name:'Actions for '+entries[1].name}).click();await expect(page.getByRole('button',{name:'Add to albums',exact:true})).toBeVisible();await page.keyboard.press('Escape');
 await page.getByRole('button',{name:'Actions for '+entries[2].name}).click();await expect(page.getByRole('button',{name:'Add to albums',exact:true})).toHaveCount(0);
});

test('Storage combines usage and connector management and keeps the old URL working',async({page,app},testInfo)=>{
 await setup(page,app);
 for(const width of [1280,390]){
  await page.setViewportSize({width,height:844});await page.goto(app+'/storage');await expect(page.locator('.storage-overview')).toBeVisible();
  await screenshot(page,'storage-'+width+'-'+testInfo.project.name);
  if(before){await expect(page.getByRole('heading',{name:'Storage locations'})).toHaveCount(0);continue;}
  await expect(page.getByRole('heading',{name:'Storage locations'})).toBeVisible();await expect(page.getByRole('heading',{name:'Storage',exact:true})).toBeVisible();
  // Phones reach Storage from You; wider screens from the sidebar.
  if(width===390){await page.getByRole('button',{name:'You',exact:true}).click();await expect(page.locator('.you-row[data-destination=storage]')).toHaveCount(1);}else{const nav=page.getByRole('navigation',{name:'Main navigation'});await expect(nav.getByRole('link',{name:'Storage',exact:true,includeHidden:true})).toHaveCount(1);}
  await page.goto(app+'/connectors');await expect(page).toHaveURL(/\/storage$/);await expect(page.locator('.storage-overview')).toBeVisible();await expect(page.getByRole('heading',{name:'Storage locations'})).toBeVisible();
 }
 if(before)return;
 // Members retain usage access, without connector management being requested.
 await page.route('**/api/auth/status',async route=>{const response=await route.fetch(),data=await response.json();data.user.role='MEMBER';await route.fulfill({json:data});});
 let managementRequests=0;await page.route('**/api/connectors*',route=>{if(new URL(route.request().url()).searchParams.has('manage'))managementRequests++;return route.continue();});
 await page.goto(app+'/storage');await expect(page.locator('.storage-overview')).toBeVisible();await expect(page.getByRole('heading',{name:'Storage locations'})).toHaveCount(0);expect(managementRequests).toBe(0);
});

for(const kind of ['image','video','pdf'])test(kind+' viewer shows its thumbnail before delayed preview and replaces it after decoding',async({page,app},testInfo)=>{
 await setup(page,app);const {entries,thumbnail,viewer}=await fixtures(page),entry=entries.find(item=>item.preview_kind===kind)!;
 let release!:()=>void;const gate=new Promise<void>(resolve=>release=resolve);let requests=0;
 await page.route('**/api/entries/*/thumbnail*',async route=>{if(new URL(route.request().url()).searchParams.get('variant')==='viewer'){requests++;await gate;return route.fulfill({contentType:'image/webp',headers:{'x-preview-layout':'uncropped'},body:viewer});}return route.fulfill({contentType:'image/webp',body:thumbnail});});
 await page.route('**/api/entries/*/playback*',async route=>{await gate;return route.fulfill({json:{url:app+'/fixture.mp4',type:'original',status:'ready'}});});
 await page.route('**/api/entries/*/media',route=>route.fulfill({json:{status:'ready',width:1200,height:800}}));
 await page.setViewportSize({width:390,height:844});await page.goto(app+'/library?mode=files');await expect(page.locator('.file-icon img.ready')).toHaveCount(3);
 await page.getByTitle('Preview '+entry.name,{exact:true}).click();
 const image=page.locator('.media-viewer .viewer-stage-shell img.ready').first();
 if(before){await expect(page.locator('.media-viewer .thumbnail-placeholder,.media-viewer .viewer-video-skeleton')).toBeVisible();await screenshot(page,kind+'-waiting-'+testInfo.project.name);release();return;}
 await expect(image).toBeVisible();await expect.poll(()=>image.evaluate(n=>(n as HTMLImageElement).naturalWidth)).toBe(80);await expect(page.locator('.media-viewer .thumbnail-placeholder,.media-viewer .viewer-video-skeleton')).toHaveCount(0);
 await screenshot(page,kind+'-waiting-'+testInfo.project.name);release();
 await expect.poll(()=>image.evaluate(n=>(n as HTMLImageElement).naturalWidth)).toBe(600);await expect.poll(()=>requests).toBeGreaterThan(0);
 await screenshot(page,kind+'-ready-'+testInfo.project.name);
});

test('revoked viewer access clears a visible thumbnail and prevents reuse',async({page,app})=>{
 test.skip(before,'Only applies to the new visible-thumbnail reuse.');await setup(page,app);const {entries,thumbnail}=await fixtures(page,true);
 await page.route('**/api/entries/*/thumbnail*',route=>new URL(route.request().url()).searchParams.get('variant')==='viewer'?route.fulfill({status:403,json:{error:'Access revoked'}}):route.fulfill({contentType:'image/webp',body:thumbnail}));
 await page.goto(app+'/library');await expect(page.locator('.media-card img.ready')).toHaveCount(2);await page.getByRole('button',{name:'Preview '+entries[0].name,exact:true}).click();
 await expect(page.locator('.media-viewer .image-surface img')).toHaveCount(0);await expect(page.locator('.media-viewer .thumbnail')).toHaveAttribute('title','Preview unavailable');
});


test('switching between loading videos shows the new thumbnail immediately',async({page,app})=>{
 test.skip(before,'Regression for the new video placeholder.');await setup(page,app);const {entries,thumbnail}=await fixtures(page,true);
 const first={...entries[1],name:'First.mp4'},second={...entries[1],id:crypto.randomUUID(),name:'Second.mp4'},other=await sharp({create:{width:100,height:60,channels:3,background:'#e2bd68'}}).webp().toBuffer();
 await page.route(libraryListing,route=>route.fulfill({json:{entries:[first,second],nextCursor:null,breadcrumbs:[],limit:100}}));
 let release!:()=>void;const gate=new Promise<void>(resolve=>release=resolve);
 await page.route('**/api/entries/*/thumbnail*',async route=>{const address=new URL(route.request().url());if(address.searchParams.get('variant')==='viewer')await gate;return route.fulfill({contentType:'image/webp',body:address.pathname.includes(second.id)?other:thumbnail});});
 await page.route('**/api/entries/*/playback*',async route=>{await gate;return route.fulfill({status:503,json:{error:'Fixture playback unavailable'}});});
 await page.goto(app+'/library?sort=name&direction=asc');await expect(page.locator('.media-card img.ready')).toHaveCount(2);await page.getByRole('button',{name:'Preview First.mp4',exact:true}).click();
 const image=page.locator('.opening-video img.ready');await expect.poll(()=>image.evaluate(n=>(n as HTMLImageElement).naturalWidth)).toBe(80);
 await page.keyboard.press('ArrowRight');await expect(page.locator('#media-title')).toHaveText('Second.mp4');await expect.poll(()=>image.evaluate(n=>(n as HTMLImageElement).naturalWidth)).toBe(100);release();
});

test('Add to album can create the album on the spot, including with no albums yet',async({page,app})=>{
 test.skip(before);await setup(page,app);const {entries,thumbnail}=await fixtures(page,true);const created:string[]=[],added:string[]=[];let existing=false;
 await page.route('**/api/entries/*/thumbnail*',route=>route.fulfill({contentType:'image/webp',body:thumbnail}));
 const user=(await(await page.request.get(app+'/api/auth/status')).json()).user;
 await page.route(/\/api\/albums(?:\/|\?|$)/,route=>{const request=route.request();
  if(request.method()==='POST'&&new URL(request.url()).pathname==='/api/albums'){created.push(request.postDataJSON().title);return route.fulfill({status:201,json:{album:{id:'made',owner:user.id,title:request.postDataJSON().title,permission:'OWNER'}}});}
  if(request.method()==='POST'){added.push(new URL(request.url()).pathname+':'+request.postDataJSON().entryId);return route.fulfill({json:{ok:true}});}
  return route.fulfill({json:{albums:existing?[{id:'target',owner:user.id,title:'Memories',permission:'OWNER'}]:[],nextCursor:null}});});
 await page.goto(app+'/library');await page.locator('.library-select').click();
 await page.locator('.library-select-loaded').click();await expect(page.getByRole('region',{name:'Selected file actions'})).toContainText('2 selected');
 // No albums yet: the dialog asks for a title instead of dead-ending.
 await page.getByRole('region',{name:'Selected file actions'}).getByRole('button',{name:'Album',exact:true}).click();
 let dialog=page.getByRole('dialog',{name:'Add 2 photos to an album',exact:true});await expect(dialog).toContainText('Nothing is copied.');
 // The action reads Choose an album until a title is typed, then Create and add.
 await expect(dialog.getByRole('button',{name:'Choose an album',exact:true})).toBeDisabled();
 await dialog.getByLabel('New album title').fill('Lisbon');const submit=dialog.getByRole('button',{name:'Create and add',exact:true});await expect(submit).toBeEnabled();await submit.click();const done=page.getByRole('dialog',{name:'Added to Lisbon'});await expect(done.getByRole('button',{name:'Share it',exact:true})).toBeVisible();await done.getByRole('button',{name:'Done',exact:true}).click();await expect(done).toHaveCount(0);
 expect(created).toEqual(['Lisbon']);expect(added).toEqual(['/api/albums/made/items:'+entries[0].id,'/api/albums/made/items:'+entries[1].id]);
 // With albums: New album… sits in the list beside the existing ones.
 existing=true;created.length=0;added.length=0;
 await page.locator('.library-select-loaded').click();await expect(page.getByRole('region',{name:'Selected file actions'})).toContainText('2 selected');
 await page.getByRole('region',{name:'Selected file actions'}).getByRole('button',{name:'Album',exact:true}).click();dialog=page.getByRole('dialog',{name:'Add 2 photos to an album',exact:true});
 // New album comes first, then the existing albums.
 await expect(dialog.getByRole('checkbox',{name:/^Memories/})).toBeVisible();await dialog.getByRole('button',{name:/^New album/}).click();
 await expect(dialog.getByRole('button',{name:'Choose an album',exact:true})).toBeDisabled();await dialog.getByLabel('New album title').fill('Porto');await dialog.getByRole('button',{name:'Create and add',exact:true}).click();const porto=page.getByRole('dialog',{name:'Added to Porto'});await porto.getByRole('button',{name:'Done',exact:true}).click();await expect(porto).toHaveCount(0);
 expect(created).toEqual(['Porto']);expect(added.length).toBe(2);
});
