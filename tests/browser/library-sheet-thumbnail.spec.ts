import {test as base,expect,type Page} from '@playwright/test';
import {openTileActions} from './tile-actions';
import {spawn,type ChildProcess} from 'node:child_process';
import {mkdtempSync,rmSync,mkdirSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import sharp from 'sharp';

const evidence='factory/evidence/library-sheet-thumb-1109a/'+(process.env.SHEET_BEFORE?'before':'after');
const test=base.extend<{app:string}>({app:async({},use)=>{
 const directory=mkdtempSync(join(tmpdir(),'openbacky-sheet-thumbnail-'));let child:ChildProcess|undefined;
 try{
  child=spawn('bun',['server/index.ts'],{env:{...process.env,DATA_DIR:directory,HOST:'127.0.0.1',PORT:'0',PUBLIC_ORIGIN:'',SETUP_TOKEN:'group-selection-fixture-long-enough-key'},stdio:['ignore','pipe','pipe']});
  const url=await new Promise<string>((resolve,reject)=>{let logs='';const timer=setTimeout(()=>reject(Error(logs)),10000);child!.stderr!.on('data',d=>logs+=d);child!.stdout!.on('data',d=>{const match=/listening on 127.0.0.1:(\d+)/.exec(String(d));if(match){clearTimeout(timer);resolve('http://127.0.0.1:'+match[1]);}});child!.once('exit',()=>{clearTimeout(timer);reject(Error(logs));});});await use(url);
 }finally{if(child&&child.exitCode===null&&child.signalCode===null)await new Promise<void>(resolve=>{child!.once('exit',resolve);child!.kill('SIGTERM');});rmSync(directory,{recursive:true,force:true});}
}});
test.use({serviceWorkers:'block'});
const stamp=new Date('2026-08-12T12:00:00Z').getTime();
function entries(count=6,kind='image'){return Array.from({length:count},(_,i)=>({id:crypto.randomUUID(),name:'Sample '+(i+1)+(kind==='pdf'?'.pdf':'.png'),kind:'file',mime:kind==='pdf'?'application/pdf':'image/png',preview_kind:kind,size:100,created:stamp-(i<3?0:86400000),modified:stamp,parent:null,connector_id:null,media_width:400,media_height:400}));}
async function setup(page:Page,app:string){await page.request.post(app+'/api/auth/setup',{headers:{'X-Openbacky':'1'},data:{email:'groups@example.test',password:'group-selection-password',setupToken:'group-selection-fixture-long-enough-key'}});return(await(await page.request.get(app+'/api/auth/status')).json()).user;}
async function capture(page:Page,name:string){mkdirSync(evidence,{recursive:true});await page.screenshot({path:join(evidence,name+'.png')});}

test('Library action sheet identifies media using only the existing library thumbnail',async({page,app},info)=>{
 await setup(page,app);await page.emulateMedia({reducedMotion:'reduce'});
 const items=entries(3);items[0].name='Holiday-with-the-family-and-a-very-long-filename-that-needs-to-wrap.png';items[1].preview_kind='video';items[1].mime='video/mp4';items[1].name='Holiday video.mp4';
 const requests:string[]=[];
 const poster=await sharp({create:{width:120,height:80,channels:3,background:'#116a63'}}).png().toBuffer();
 await page.route('**/api/**/thumbnail*',route=>{requests.push(route.request().url());return route.fulfill({contentType:'image/png',body:poster});});
 await page.route(url=>['/api/entries','/api/library-feed'].includes(url.pathname),route=>route.fulfill({json:{entries:items,nextCursor:null,breadcrumbs:[],limit:100}}));
 for(const width of [320,390,1280])for(const mode of ['media','files']){
  await page.setViewportSize({width,height:844});await page.goto(app+'/library?mode='+mode);await expect(page.locator('main img.ready').first()).toBeVisible();
  for(const item of items.slice(0,2)){
   if(mode==='media'){
    // Photos: the tile's sheet shows the library thumbnail beside the name at every width.
    const sheet=await openTileActions(page,item.name),heading=sheet.getByRole('heading',{name:item.name});await expect(heading).toBeVisible();
    await expect(sheet.locator('.tile-sheet-preview img.ready')).toBeVisible();const image=await sheet.locator('.tile-sheet-preview').boundingBox(),title=await heading.boundingBox();expect(image!.width).toBe(60);expect(image!.x+image!.width).toBeLessThan(title!.x);expect(title!.x+title!.width).toBeLessThanOrEqual(width);
    await capture(page,info.project.name+'-'+width+'-'+mode+'-'+item.preview_kind);
    await sheet.getByRole('button',{name:'Close photo actions',exact:true}).click();await expect(sheet).toHaveCount(0);await expect(page.getByRole('button',{name:'More actions for '+item.name,exact:true})).toBeFocused();
    continue;
   }
   const trigger=page.getByRole('button',{name:'Actions for '+item.name,exact:true});await trigger.click();
   if(width<=720){
    const sheet=page.locator('.item-action-sheet'),header=sheet.locator('.action-sheet-header');await expect(sheet).toBeVisible();await expect(header.getByRole('heading')).toHaveText(item.name);
    if(!process.env.SHEET_BEFORE){
     await expect(header.locator('img.ready')).toBeVisible();const image=await header.locator('.action-sheet-thumbnail').boundingBox(),title=await header.getByRole('heading').boundingBox();expect(image!.width).toBe(48);expect(image!.x+image!.width).toBeLessThan(title!.x);expect(title!.x+title!.width).toBeLessThanOrEqual(width);
    }
    await capture(page,info.project.name+'-'+width+'-'+mode+'-'+item.preview_kind);
    await page.getByRole('button',{name:'Close file actions',exact:true}).click();await expect(sheet).toHaveCount(0);await expect(trigger).toBeFocused();
   }else{await expect(page.locator('.dropdown-panel')).toBeVisible();await expect(page.locator('.action-sheet-thumbnail')).toHaveCount(0);await page.keyboard.press('Escape');}
  }
 }
 expect(requests.length).toBeGreaterThan(0);expect(requests.every(url=>new URL(url).searchParams.get('variant')==='library')).toBe(true);
});
