import {test as base,expect,type Page} from '@playwright/test';
import {spawn,type ChildProcess} from 'node:child_process';
import {mkdtempSync,rmSync,mkdirSync,appendFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';

const evidence='factory/evidence/library-storage-memory-1009a/'+(process.env.UI_EVIDENCE_PHASE||'after');
const connector=crypto.randomUUID(),otherConnector=crypto.randomUUID();
const test=base.extend<{app:string}>({app:async({},use)=>{
 const directory=mkdtempSync(join(tmpdir(),'openbacky-library-navigation-'));let child:ChildProcess|undefined;
 try{
  child=spawn('bun',['server/index.ts'],{env:{...process.env,DATA_DIR:directory,HOST:'127.0.0.1',PORT:'0',PUBLIC_ORIGIN:'',SETUP_TOKEN:'library-navigation-fixture'},stdio:['ignore','pipe','pipe']});
  const url=await new Promise<string>((resolve,reject)=>{let logs='';const timer=setTimeout(()=>reject(Error('Fixture server did not start')),10000);child!.stderr!.on('data',d=>logs+=d);child!.stdout!.on('data',d=>{const match=/listening on 127.0.0.1:(\d+)/.exec(String(d));if(match){clearTimeout(timer);resolve('http://127.0.0.1:'+match[1]);}});child!.once('exit',()=>{clearTimeout(timer);reject(Error(logs));});});
  mkdirSync(evidence,{recursive:true});appendFileSync(join(evidence,'fixtures.txt'),`PID ${child.pid}; URL ${url}; DATA_DIR ${directory}\n`);await use(url);
 }finally{if(child&&child.exitCode===null&&child.signalCode===null)await new Promise<void>(resolve=>{child!.once('exit',resolve);child!.kill('SIGTERM');});rmSync(directory,{recursive:true,force:true});}
}});
test.use({serviceWorkers:'block'});
async function setup(page:Page,app:string){
 const response=await page.request.post(app+'/api/auth/setup',{headers:{'X-Openbacky':'1'},data:{email:'navigation@example.test',password:'library-navigation-password',setupToken:'library-navigation-fixture'}});expect(response.ok()).toBe(true);
 const state={available:true,listings:[] as {view:string|null;connector:string|null}[]};
 await page.route('**/api/connectors*',route=>route.fulfill({json:{connectors:[...(state.available?[{id:connector,name:'Photo archive',files:0}]:[]),{id:otherConnector,name:'Other archive',files:0}],nextCursor:null}}));
 await page.route(url=>['/api/entries','/api/library-feed'].includes(url.pathname),route=>{const params=new URL(route.request().url()).searchParams;state.listings.push({view:params.get('view'),connector:params.get('connector')});return route.fulfill({json:{entries:[],breadcrumbs:[],nextCursor:null,limit:100}});});
 return state;
}
// The bar and, since Phase 9, the sidebar both call the Library tab Photos.
async function navigate(page:Page,name:string){const mobile=page.viewportSize()!.width<=720;await page.getByRole('navigation',{name:mobile?'Main':'Main navigation',exact:true}).getByRole(mobile?'button':'link',{name:name==='Library'?'Photos':name,exact:true}).click();}
async function choose(page:Page,name:string){await page.getByRole('button',{name:'Choose storage location'}).click();await page.getByRole('navigation',{name:'Storage locations',exact:true}).getByRole('button',{name,exact:true}).click();await expect(page.locator('.library-update-status')).toHaveText('');}

for(const destination of ['Albums'])test('Library remembers storage after visiting '+destination,async({page,app},info)=>{
 const state=await setup(page,app);
 for(const width of [1280,390]){
  await page.setViewportSize({width,height:844});await page.goto(app+'/library');await expect(page.getByRole('button',{name:'Choose storage location'})).toBeVisible();
  for(const choice of [{name:'Photo archive',id:connector},{name:'Local disk',id:''},{name:'All storage',id:'all'}]){
   await choose(page,choice.name);await navigate(page,destination);await expect(page).toHaveURL(app+'/'+destination.toLowerCase());await navigate(page,'Library');
   await expect(page.getByRole('button',{name:'Choose storage location'})).toBeVisible();
   if(choice.id===connector)await page.screenshot({path:join(evidence,destination.toLowerCase()+'-'+width+'-'+info.project.name+'.png'),animations:'disabled'});
   await expect(page.getByRole('button',{name:'Choose storage location'})).toContainText(choice.name);
   await expect.poll(()=>state.listings.filter(item=>item.view==='media').at(-1)?.connector).toBe(choice.id);
   expect(new URL(page.url()).searchParams.get('storage')).toBe(choice.id==='all'?null:choice.id||'managed');
  }
 }
 // Explicit URLs and browser history remain authoritative.
 await page.goto(app+'/library?storage=managed');await navigate(page,destination);await page.goBack();await expect(page.getByRole('button',{name:'Choose storage location'})).toContainText('Local disk');
 await choose(page,'Photo archive');await page.goBack();await expect(page.getByRole('button',{name:'Choose storage location'})).toContainText('Local disk');await navigate(page,destination);await navigate(page,'Library');await expect(page.getByRole('button',{name:'Choose storage location'})).toContainText('Local disk');
 await page.reload();await expect(page.getByRole('button',{name:'Choose storage location'})).toContainText('Local disk');
});

test('unavailable storage falls back and logout clears the remembered location',async({page,app})=>{
 await page.setViewportSize({width:1280,height:844});
 const state=await setup(page,app);await page.goto(app+'/library?storage='+connector);const picker=page.getByRole('button',{name:'Choose storage location'});await expect(picker).toContainText('Photo archive');
 await navigate(page,'Albums');state.available=false;await navigate(page,'Library');await expect(picker).toContainText('All storage');await expect.poll(()=>state.listings.filter(item=>item.view==='media').at(-1)?.connector).toBe('all');
 // Photos from Albums steps back onto Photos' own entry, so the fallback rewrites that address too.
 await expect.poll(()=>new URL(page.url()).searchParams.get('storage')).toBeNull();
 state.available=true;await navigate(page,'Albums');await navigate(page,'Library');await expect(picker).toContainText('All storage');
 await choose(page,'Photo archive');await page.getByRole('button',{name:'Sign out',exact:true}).click();await expect(page.getByRole('button',{name:'Sign in',exact:true})).toBeVisible();
 await page.getByLabel('Email',{exact:true}).fill('navigation@example.test');await page.getByLabel('Password',{exact:true}).fill('library-navigation-password');await page.getByRole('button',{name:'Sign in',exact:true}).click();await expect(picker).toContainText('All storage');await navigate(page,'Albums');await navigate(page,'Library');await expect(picker).toContainText('All storage');
});

test('switching household spaces resets storage and remembers selection within the new space',async({page,app})=>{
 await page.setViewportSize({width:1280,height:844});
 await setup(page,app);const response=await page.request.post(app+'/api/users',{headers:{'X-Openbacky':'1'},data:{email:'member@example.test',role:'MEMBER'}});expect(response.ok()).toBe(true);
 await page.goto(app+'/library?storage=managed');const picker=page.getByRole('button',{name:'Choose storage location'});await expect(picker).toContainText('Local disk');
 await navigate(page,'Household');await page.locator('.member-row').filter({hasText:'member@example.test'}).getByRole('button',{name:'Open space',exact:true}).click();await expect(picker).toContainText('All storage');await expect(page.getByText('Administrator access · member@example.test')).toBeVisible();
 await choose(page,'Local disk');await navigate(page,'Albums');await navigate(page,'Library');await expect(picker).toContainText('Local disk');
 await page.getByRole('button',{name:'Return to my library',exact:true}).click();await expect(picker).toContainText('All storage');await navigate(page,'Albums');await navigate(page,'Library');await expect(picker).toContainText('All storage');
});

test('received folders do not overwrite the remembered Library storage',async({page,app})=>{
 await setup(page,app);await page.goto(app+'/library?storage='+connector);const picker=page.getByRole('button',{name:'Choose storage location'});await expect(picker).toContainText('Photo archive');
 const share=crypto.randomUUID(),folder=crypto.randomUUID();
 await page.route('**/api/received/'+share+'*',route=>route.fulfill({json:{id:folder,name:'Shared folder',type:'folder',size:0,root:folder,shareId:share,permission:'VIEW',allowDownload:false,expiresAt:null,person:{id:'owner',display_name:'Owner',username:'owner'},breadcrumbs:[{id:folder,name:'Shared folder'}],entries:[],nextCursor:null}}));
 await page.evaluate(path=>{history.pushState(null,'',path);dispatchEvent(new PopStateEvent('popstate'));},'/library/'+folder+'?mode=files&share='+share);
 await expect(page.getByRole('region',{name:'Shared folder contents'})).toBeVisible();await navigate(page,'Library');await expect(picker).toContainText('Photo archive');expect(new URL(page.url()).searchParams.get('share')).toBeNull();
 await expect.poll(()=>new URL(page.url()).searchParams.get('storage')).toBe(connector);
});
