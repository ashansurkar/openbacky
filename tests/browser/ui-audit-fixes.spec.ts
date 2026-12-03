import {test as base,expect,type Page} from '@playwright/test';
import {spawn} from 'node:child_process';
import {mkdtempSync,rmSync,mkdirSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import sharp from 'sharp';

const test=base.extend<{}, {app:string}>({app:[async({},use)=>{
 const directory=mkdtempSync(join(tmpdir(),'openbacky-ui-fixes-'));
 const child=spawn('bun',['--no-env-file','server/index.ts'],{env:{...process.env,DATA_DIR:directory,HOST:'127.0.0.1',PORT:'0',SETUP_TOKEN:'synthetic-ui-fixture-long-enough-key'},stdio:['ignore','pipe','pipe']});
 try{const url=await new Promise<string>((resolve,reject)=>{const timer=setTimeout(()=>reject(Error('Isolated UI server did not start')),10000);child.stdout!.on('data',data=>{const match=/listening on 127.0.0.1:(\d+)/.exec(String(data));if(match){clearTimeout(timer);resolve('http://127.0.0.1:'+match[1]);}});child.once('error',reject);});await use(url);}finally{if(child.exitCode===null)await new Promise<void>(resolve=>{child.once('exit',()=>resolve());child.kill('SIGTERM');});rmSync(directory,{recursive:true,force:true});}
},{scope:'worker'}]});
test.use({serviceWorkers:'block'});
const id=(n:number)=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const now=Date.now(),user={id:id(1),email:'audit@example.test',displayName:'Alex Example',username:'alex',avatarVersion:0,role:'ADMIN',mustChangePassword:false,onboardingComplete:true};
const entries=Array.from({length:12},(_,i)=>({id:id(i+10),owner:user.id,name:'Holiday '+(i+1)+'.png',parent:null,kind:'file',size:204800,mime:'image/png',preview_kind:'image',created:now-i*86400000,modified:now,connector_id:null,media_width:800,media_height:600}));
const album={id:id(40),owner:user.id,title:'Family holiday memories',created:now,item_count:12,permission:'OWNER',allow_download:true};
async function fixture(page:Page){
 const failures=new Set<string>();let revoked=0;
 const poster=await sharp({create:{width:800,height:600,channels:3,background:'#b5c9ba'}}).png().toBuffer();
 await page.route('**/api/**',route=>{
  const url=new URL(route.request().url()),path=url.pathname.slice(4);
  if(path.includes('thumbnail')||path.endsWith('/preview'))return route.fulfill({contentType:'image/png',body:poster});
  if(failures.has(path))return route.fulfill({status:500,json:{error:'Synthetic load failure'}});
  let json:any={};
  if(path==='/auth/status')json={user,setupRequired:false,authProvider:'native'};
  else if(path==='/connectors')json={connectors:[],nextCursor:null};
  else if(path==='/library-shares'||path==='/folders')json={folders:[],nextCursor:null};
  else if(path==='/entries'||path==='/library-feed')json={entries,nextCursor:null,breadcrumbs:[],limit:100};
  else if(path==='/storage')json={used:2000000,quota:10737418240,maxUpload:2147483648,files:12};
  else if(path==='/batches')json={batches:[]};
  else if(path==='/uploads')json={uploads:[]};
  else if(path==='/notifications')json={notifications:[],unread:0,nextCursor:null};
  else if(path.endsWith('/tags'))json={tags:[],available:[]};
  else if(path==='/search/people')json={members:[]};
  else if(path==='/search')json={results:entries,nextCursor:null};
  else if(path==='/albums')json={albums:[album],nextCursor:null};
  else if(path==='/albums/'+album.id)json={album,entries,contributors:[],nextCursor:null};
  else if(path.endsWith('/uploaders'))json={uploaders:[]};
  else if(path.endsWith('/reactions'))json={reactions:[]};
  else if(path.endsWith('/media'))json={status:'ready',kind:'image',width:800,height:600,mime:'image/png'};
  else if(path==='/connectors/verify')json={verificationToken:'synthetic-only',buckets:[{name:'synthetic-bucket'}],manualAllowed:false,suggestedPrefix:'openbacky/',notice:'Fixture verified.'};
  else if(path==='/users')json={users:[{id:user.id,email:user.email,display_name:user.displayName,role:'ADMIN',files:12,used:2000000,connectorIds:[]}],nextCursor:null};
  else if(path==='/trash')json={entries:route.request().method()==='DELETE'?[]:[{...entries[0],deleted_at:now}],retentionDays:30,nextCursor:null};
  else if(path==='/activity')json={events:[{id:1,action:'PATCH /api/entries/[entry]',target:entries[0].id,target_name:entries[0].name,time:now,outcome:'success',request_id:'synthetic-reference'}],nextCursor:null};
  else if(path==='/device-sessions')json={deviceSessions:revoked?[]:[{id:id(80),label:'Family phone',platform:'android',created:now,lastUsed:now,scopes:[]}]};
  else if(path==='/device-sessions/'+id(80)&&route.request().method()==='DELETE'){revoked++;json={ok:true};}
  else if(path==='/push')json={configured:false,subscriptions:[]};
  return route.fulfill({json});
 });
 return{failures,revoked:()=>revoked};
}
async function filters(page:Page){if(await page.locator('.search-filters').getAttribute('open')===null)await page.locator('.search-filters summary').click();}
async function capture(page:Page,name:string){const path=process.env.UI_FIXES_EVIDENCE;if(path){mkdirSync(path,{recursive:true});await page.screenshot({path:join(path,name+'.png'),animations:'disabled'});}}

test('search preserves filters through reload and back, with mobile results above the fold',async({page,app},info)=>{
 await fixture(page);await page.goto(app+'/search');await expect(page.locator('.search-result')).toHaveCount(12);
 if(info.project.name==='mobile-webkit'){await expect(page.locator('.search-filters')).not.toHaveAttribute('open','');expect((await page.locator('.search-result').first().boundingBox())!.y).toBeLessThan(600);}
 await filters(page);await page.locator('.search-filters').getByRole('button',{name:'Photos',exact:true}).click();await page.getByRole('searchbox',{name:'Names, tags or media format'}).fill('holiday');await page.locator('.search-form .primary').click();await expect(page).toHaveURL(/q=holiday.*type=image/);
 await page.reload();await expect(page.getByRole('searchbox',{name:'Names, tags or media format'})).toHaveValue('holiday');await filters(page);await expect(page.locator('.search-filters').getByRole('button',{name:'Photos',exact:true})).toHaveAttribute('aria-pressed','true');
 // Leave through navigation (sidebar link or bottom bar); the search page has its own Photos filter button.
 await page.getByRole('link',{name:'Photos',exact:true}).or(page.getByRole('navigation',{name:'Main',exact:true}).getByRole('button',{name:'Photos',exact:true})).first().click();await expect(page).toHaveURL(/\/library/);await page.goBack();await expect(page.getByRole('searchbox',{name:'Names, tags or media format'})).toHaveValue('holiday');await filters(page);await expect(page.locator('.search-filters').getByRole('button',{name:'Photos',exact:true})).toHaveAttribute('aria-pressed','true');await page.locator('.search-filters summary').click();await capture(page,'search-'+info.project.name);
});
test('a short query invalidating an in-flight search never leaves loading stuck',async({page,app})=>{
 await fixture(page);await page.goto(app+'/search');await expect(page.locator('.search-result')).toHaveCount(12);await filters(page);
 let release!:()=>void,started=false;const gate=new Promise<void>(resolve=>release=resolve);
 await page.route('**/api/search?*',async route=>{started=true;await gate;await route.fulfill({json:{results:entries,nextCursor:null}});});
 await page.getByRole('searchbox',{name:'Names, tags or media format'}).fill('holiday');await page.locator('.search-form .primary').click();await expect.poll(()=>started).toBe(true);
 await page.getByRole('searchbox',{name:'Names, tags or media format'}).fill('ab');await page.locator('.search-filters').getByRole('button',{name:'Photos',exact:true}).click();release();await expect(page.locator('.search-form .primary')).toBeEnabled();await expect(page.locator('#search-query-error')).toContainText('at least 3 characters');
 await page.getByRole('searchbox',{name:'Names, tags or media format'}).fill('holiday');await page.locator('.search-form .primary').click();await expect(page.locator('.search-result')).toHaveCount(12);await expect(page.locator('.search-form .primary')).toBeEnabled();
});
test('failed sections suppress empty success claims and Household retries in place',async({page,app},info)=>{
 const f=await fixture(page);
 for(const [route,api,claim] of [['/trash','/trash','Nothing in trash'],['/activity','/activity','No activity yet'],['/inbox','/notifications','You’re all caught up.'],['/account','/device-sessions','No Android devices are connected.']]){
  f.failures.add(api);await page.goto(app+route);await expect(page.getByRole('alert')).toContainText('Synthetic load failure');await expect(page.getByText(claim,{exact:true})).toHaveCount(0);if(route==='/inbox')await expect(page.getByText('All caught up',{exact:true})).toHaveCount(0);f.failures.delete(api);
 }
 f.failures.add('/users');await page.goto(app+'/users');await expect(page.getByRole('alert')).toBeVisible();f.failures.delete('/users');await page.getByRole('button',{name:'Try again',exact:true}).click();await expect(page.locator('.member-row')).toHaveCount(1);await expect(page.getByRole('alert')).toHaveCount(0);await capture(page,'household-recovered-'+info.project.name);
});
test('Empty Trash confirmation traps focus, supports Escape and returns focus',async({page,app},info)=>{
 await fixture(page);await page.goto(app+'/trash');const trigger=page.getByRole('button',{name:'Empty Trash',exact:true});await trigger.click();const dialog=page.getByRole('alertdialog',{name:'Delete everything in Trash permanently?'});await expect(dialog).toBeVisible();await expect(dialog.getByRole('button',{name:'Cancel',exact:true})).toBeFocused();await page.keyboard.press('Shift+Tab');await expect(dialog.getByRole('button',{name:'Delete all forever',exact:true})).toBeFocused();await page.keyboard.press('Tab');await expect(dialog.getByRole('button',{name:'Cancel',exact:true})).toBeFocused();await capture(page,'trash-confirm-'+info.project.name);await page.keyboard.press('Escape');await expect(dialog).toHaveCount(0);await expect(trigger).toBeFocused();
});
test('Storage steps announce the new step and the bucket picker has its field name',async({page,app},info)=>{
 await fixture(page);await page.goto(app+'/storage');await page.getByRole('button',{name:'Add Amazon S3 storage',exact:true}).click();const dialog=page.getByRole('dialog',{name:'Amazon S3',exact:true});await expect(dialog.getByRole('button',{name:'Close storage setup',exact:true})).toBeFocused();await dialog.getByLabel('Storage name').fill('Synthetic storage');await dialog.getByLabel('Access Key ID',{exact:true}).fill('synthetic');await dialog.getByLabel('Secret Access Key',{exact:true}).fill('synthetic');await dialog.getByRole('button',{name:'Check credentials',exact:true}).click();await expect(dialog.getByRole('heading',{name:'Amazon S3',exact:true})).toBeFocused();await expect(dialog.getByRole('button',{name:'Existing private bucket',exact:true})).toBeVisible();await expect(dialog.locator('#storage-step-description')).toContainText('Step 2');await page.keyboard.press('Shift+Tab');await expect(dialog.getByRole('button',{name:'Connect storage',exact:true})).toBeFocused();await capture(page,'storage-step2-'+info.project.name);await dialog.getByRole('button',{name:'Back',exact:true}).click();await expect(dialog.getByRole('heading',{name:'Amazon S3',exact:true})).toBeFocused();await expect(dialog.getByLabel('Storage name')).toBeVisible();
});
test('audited touch controls have 44px targets and media defaults avoid sparse daily rows',async({page,app},info)=>{
 await fixture(page);await page.setViewportSize({width:390,height:844});await page.goto(app+'/library');await expect(page.locator('.media-group')).toHaveCount(1);await page.goto(app+'/library?group=day');await expect(page.locator('.media-group')).toHaveCount(12);
 const date=await page.locator('.group-date-jump').first().boundingBox();expect(date!.width).toBeGreaterThanOrEqual(44);expect(date!.height).toBeGreaterThanOrEqual(44);
 await page.goto(app+'/account');for(const name of ['Edit display name','Edit username','Edit profile photo']){const box=await page.getByRole('button',{name,exact:true}).boundingBox();expect(box!.width).toBeGreaterThanOrEqual(44);expect(box!.height).toBeGreaterThanOrEqual(44);}
 await page.goto(app+'/albums/'+album.id);for(const selector of ['.page-back','.media-card .item-selector']){const box=await page.locator(selector).first().boundingBox();expect(box!.width).toBeGreaterThanOrEqual(44);expect(box!.height).toBeGreaterThanOrEqual(44);}await page.getByRole('button',{name:'Select',exact:true}).click();const check=await page.locator('.media-card .item-selector').first().boundingBox();expect(check!.width).toBeGreaterThanOrEqual(44);expect(check!.height).toBeGreaterThanOrEqual(44);await capture(page,'album-selection-'+info.project.name);
});
test('device revoke requires named confirmation and Activity shows the affected item',async({page,app},info)=>{
 const f=await fixture(page);await page.goto(app+'/account');await page.getByRole('button',{name:'Revoke',exact:true}).click();expect(f.revoked()).toBe(0);const dialog=page.getByRole('alertdialog',{name:'Revoke Family phone?',exact:true});await expect(dialog).toContainText('reconnect');await page.keyboard.press('Escape');expect(f.revoked()).toBe(0);await page.getByRole('button',{name:'Revoke',exact:true}).click();await capture(page,'device-confirm-'+info.project.name);await dialog.getByRole('button',{name:'Revoke device',exact:true}).click();await expect.poll(()=>f.revoked()).toBe(1);await expect(page.getByText('No Android devices are connected.',{exact:true})).toBeVisible();
 await page.goto(app+'/activity');await expect(page.locator('.activity-target')).toHaveText('Holiday 1.png');await expect(page.getByText('synthetic-reference',{exact:true})).not.toBeVisible();await page.getByText('Technical reference',{exact:true}).click();await expect(page.getByText('synthetic-reference',{exact:true})).toBeVisible();await capture(page,'activity-'+info.project.name);
});
