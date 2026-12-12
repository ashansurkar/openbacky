import {test as base,expect,type Page} from '@playwright/test';
import {spawn,type ChildProcess} from 'node:child_process';
import {mkdtempSync,rmSync,mkdirSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import sharp from 'sharp';
import {setLibraryLayout} from './collection-controls';
import {openTileActions} from './tile-actions';

const evidence='factory/evidence/approved-ui-1015a/' + (process.env.UI_EVIDENCE_PHASE||'after');
const test=base.extend<{app:string}>({app:async({},use)=>{
 const directory=mkdtempSync(join(tmpdir(),'openbacky-approved-ui-'));let child:ChildProcess|undefined;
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
async function capture(page:Page,name:string){const status=page.locator('.transfers-entry .status-line');if(await status.count())await expect(status).toBeVisible();mkdirSync(evidence,{recursive:true});await page.screenshot({path:join(evidence,name+'.png')});}

test('approved Library and Albums layouts retain controls and mobile geometry',async({page,app},info)=>{
 const user=await setup(page,app);await posters(page);const items=entries(6).map(e=>({...e,owner:user.id})),id=crypto.randomUUID();
 let album={id,owner:user.id,title:'Summer memories',created:stamp,permission:'OWNER',allow_download:true,item_count:6,cover_entry_id:items[0].id,cover_kind:'image'};
 await page.route(/\/api\/(entries|library-feed)\?/,route=>route.fulfill({json:{entries:new URL(route.request().url()).searchParams.get('view')==='documents'?items.map(item=>({...item,mime:'application/pdf',preview_kind:'pdf',name:item.name.replace('.png','.pdf')})):items,nextCursor:null,breadcrumbs:[],limit:100}}));
 await page.route('**/api/albums?*',route=>route.fulfill({json:{albums:[album,{...album,id:crypto.randomUUID(),title:'Weekend away'}],nextCursor:null}}));
 await page.route('**/api/albums/'+id+'/uploaders',route=>route.fulfill({json:{uploaders:[]}}));
 const patches:any[]=[];
 await page.route(url=>url.pathname==='/api/albums/'+id,route=>{if(route.request().method()==='PATCH'){const data=route.request().postDataJSON();patches.push(data);album={...album,title:data.title,cover_entry_id:data.coverEntryId??album.cover_entry_id};return route.fulfill({json:{album}});}return route.fulfill({json:{album,entries:items,nextCursor:null,contributors:[]}});});
 const before=process.env.UI_EVIDENCE_PHASE==='before';
 for(const width of [320,390,1280]){
  await page.setViewportSize({width,height:844});
  for(const mode of ['media','documents','files']){
   await page.goto(app+'/library?mode='+mode+'&group=month');await expect(page.getByRole('button',{name:'View options',exact:true})).toBeVisible();
   await expect(page.locator(mode==='media'?'.media-card':'.file-row')).toHaveCount(6);
   await capture(page,info.project.name+'-'+width+'-library-'+mode);
   if(!before){
    await page.getByRole('button',{name:'Select',exact:true}).click();const group=page.locator('.group-selector input').first();await group.check();await expect(page.getByRole('region',{name:'Selected file actions'})).toContainText('6 selected');
    const selectors=page.locator('.media-card .item-selector,.file-row>.item-selector');await selectors.first().click();await expect(page.getByRole('region',{name:'Selected file actions'})).toContainText('5 selected');expect(await group.evaluate((n:HTMLInputElement)=>n.indeterminate)).toBe(true);
    await page.getByRole('button',{name:'Done',exact:true}).click();await expect(page.getByRole('region',{name:'Selected file actions'})).toHaveCount(0);
    // Photos tiles have no "…" at rest (Phase 3); their keyboard More control opens the same actions as a sheet.
    if(mode==='media'){const sheet=await openTileActions(page,items[0].name);await expect(sheet.getByRole('button',{name:'Rename',exact:true})).toBeVisible();await page.keyboard.press('Escape');await expect(sheet).toHaveCount(0);}
    else{const menu=page.locator('.row-menu .icon-button').first();await menu.click();await expect(page.getByRole('button',{name:'Rename',exact:true})).toBeVisible();await page.keyboard.press('Escape');}
    if(mode!=='media'){await setLibraryLayout(page,'Grid');await expect(page.locator('.file-list')).toHaveClass(/grid/);await setLibraryLayout(page,'List');await expect(page.locator('.file-list')).not.toHaveClass(/grid/);}
   }

   if(!before){await expect(page.locator('body')).toHaveCSS('background-color','rgb(246, 244, 241)');expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);if(mode==='media'&&width===390){const boxes=await page.locator('.media-card').evaluateAll(nodes=>nodes.slice(0,2).map(n=>{const r=n.getBoundingClientRect();return{x:r.x,y:r.y,w:r.width,h:r.height};}));expect(new Set(boxes.map(b=>b.y)).size).toBe(1);expect(Math.abs(boxes[0].w-boxes[0].h)).toBeLessThan(1);}}
  }
  await page.goto(app+'/albums');await expect(page.locator('.album-grid article')).toHaveCount(2);await capture(page,info.project.name+'-'+width+'-albums');
  if(!before&&width===390){const covers=await page.locator('.album-cover').evaluateAll(nodes=>nodes.map(n=>{const r=n.getBoundingClientRect();return{y:r.y,w:r.width,h:r.height};}));expect(covers[0].y).toBe(covers[1].y);expect(covers[0].w/covers[0].h).toBeCloseTo(4/3,1);}
  await page.goto(app+'/albums/'+id+'?group=month');await expect(page.locator('.album-media .media-card')).toHaveCount(6);await capture(page,info.project.name+'-'+width+'-album');
  if(!before){await expect(page.locator('.album-hero-cover')).toBeVisible();await page.getByRole('button',{name:'Select',exact:true}).click();await page.locator('.group-selector input').first().click();await expect(page.getByRole('region',{name:'Selected album item actions'})).toContainText('6 selected');await capture(page,info.project.name+'-'+width+'-album-selection');await page.getByRole('button',{name:'Done',exact:true}).click();}
 }
 if(!before){await page.getByRole('button',{name:'More album actions'}).click();await page.getByRole('button',{name:'Edit album',exact:true}).click();const dialog=page.getByRole('dialog',{name:'Edit album'});await dialog.getByLabel('Album title').fill('Coastal memories');await dialog.getByRole('button',{name:'Use '+items[1].name+' as cover'}).click();await capture(page,info.project.name+'-edit-album');await dialog.getByRole('button',{name:'Save changes',exact:true}).click();await expect(dialog).toHaveCount(0);expect(patches.at(-1)).toEqual({title:'Coastal memories',coverEntryId:items[1].id});await expect(page.getByRole('heading',{name:'Coastal memories',level:1})).toBeVisible();}
});

test('Edit album pages cover choices independently of gallery filters and cancellation saves nothing',async({page,app})=>{
 const user=await setup(page,app);await posters(page);const items=entries(3),id=crypto.randomUUID(),album={id,owner:user.id,title:'Cover choices',permission:'OWNER',allow_download:true,created:stamp,cover_entry_id:items[0].id,cover_kind:'image'};
 const patches:any[]=[],coverQueries:URL[]=[];let failChoices=true;
 await page.route('**/api/albums/'+id+'/uploaders',route=>route.fulfill({json:{uploaders:[]}}));
 await page.route(url=>url.pathname==='/api/albums/'+id,route=>{
  if(route.request().method()==='PATCH'){const body=route.request().postDataJSON();patches.push(body);Object.assign(album,{title:body.title});return route.fulfill({json:{album}});}
  const url=new URL(route.request().url());if(url.searchParams.has('favourite'))return route.fulfill({json:{album,entries:[items[0]],nextCursor:null,contributors:[]}});
  coverQueries.push(url);if(failChoices)return route.fulfill({status:503,json:{error:'Cover photos unavailable'}});
  return route.fulfill({json:{album,entries:url.searchParams.has('cursor')?[items[2]]:items.slice(0,2),nextCursor:url.searchParams.has('cursor')?null:'cover-next',contributors:[]}});
 });
 await page.goto(app+'/albums/'+id+'?favourite=1');await page.getByRole('button',{name:'More album actions'}).click();await page.getByRole('button',{name:'Edit album',exact:true}).click();const dialog=page.getByRole('dialog',{name:'Edit album'});
 await expect(dialog.getByRole('alert')).toContainText('Cover photos unavailable');failChoices=false;await dialog.getByRole('button',{name:'Try again',exact:true}).click();await dialog.getByRole('button',{name:'Load more cover photos'}).click();await dialog.getByRole('button',{name:'Use '+items[2].name+' as cover'}).click();await dialog.getByRole('button',{name:'Cancel',exact:true}).click();expect(patches).toEqual([]);expect(coverQueries.at(-1)!.searchParams.get('cursor')).toBe('cover-next');expect(coverQueries.every(url=>!url.searchParams.has('favourite'))).toBe(true);
 await page.getByRole('button',{name:'More album actions'}).click();await page.getByRole('button',{name:'Edit album',exact:true}).click();await expect(dialog.getByRole('button',{name:'Use '+items[0].name+' as cover'})).toHaveAttribute('aria-pressed','true');await dialog.getByLabel('Album title').fill('Renamed album');await dialog.getByRole('button',{name:'Save changes'}).click();await expect(dialog).toHaveCount(0);expect(patches).toEqual([{title:'Renamed album'}]);
});


test('album actions stay above contributor avatars',async({page,app},info)=>{
 const user=await setup(page,app),id=crypto.randomUUID();
 const album={id,owner:user.id,title:'Shared memories',created:stamp,permission:'OWNER',allow_download:true,item_count:0};
 const contributors=Array.from({length:5},(_,i)=>({id:'person-'+i,display_name:'Member '+i,initials:'M'+i,avatar_version:0}));
 await page.route('**/api/albums?*',route=>route.fulfill({json:{albums:[album],nextCursor:null}}));
 await page.route('**/api/albums/'+id+'/uploaders',route=>route.fulfill({json:{uploaders:[]}}));
 await page.route(url=>url.pathname==='/api/albums/'+id,route=>route.fulfill({json:{album,entries:[],contributors,contributorCount:5,nextCursor:null}}));
 for(const width of [390,1280]){
  await page.setViewportSize({width,height:844});await page.goto(app+'/albums/'+id);
  await expect(page.locator('.stack-avatar')).toHaveCount(4);
  await page.getByRole('button',{name:'More album actions'}).click();
  // More opens the album actions sheet (Phase 6), which must sit above the avatars.
  const panel=page.getByRole('dialog',{name:'Shared memories'});await expect(panel).toBeVisible();
  const overlap=await page.locator('.avatar-stack').evaluate(node=>{
   const a=node.getBoundingClientRect(),menu=document.querySelector('.album-more-sheet')!,b=menu.getBoundingClientRect();
   const x=(Math.max(a.left,b.left)+Math.min(a.right,b.right))/2,y=(Math.max(a.top,b.top)+Math.min(a.bottom,b.bottom))/2;
   return{intersects:Math.max(a.left,b.left)<Math.min(a.right,b.right)&&Math.max(a.top,b.top)<Math.min(a.bottom,b.bottom),menuOnTop:menu.contains(document.elementFromPoint(x,y))};
  });
  mkdirSync('factory/evidence/album-menu-layer-1017a',{recursive:true});
  await page.screenshot({path:'factory/evidence/album-menu-layer-1017a/'+(process.env.UI_EVIDENCE_PHASE||'after')+'-'+info.project.name+'-'+width+'.png'});
  // The taller cover usually keeps the menu clear of the avatars; when they do meet, the menu wins.
  if(overlap.intersects)expect(overlap.menuOnTop).toBe(true);
  await panel.getByRole('button',{name:'Edit album',exact:true}).click();await expect(page.getByRole('dialog',{name:'Edit album'})).toBeVisible();
  await page.keyboard.press('Escape');await expect(page.getByRole('dialog',{name:'Edit album'})).toHaveCount(0);
 }
});
