import {test as base,expect,type Page} from '@playwright/test';
import {spawn,type ChildProcess} from 'node:child_process';
import {mkdtempSync,rmSync,mkdirSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
const phase=process.env.STORAGE_EVIDENCE_PHASE||'after',evidence='factory/evidence/storage-usage-split-1020a/'+phase;
const test=base.extend<{app:string}>({app:async({},use)=>{
 const directory=mkdtempSync(join(tmpdir(),'openbacky-storage-usage-'));let child:ChildProcess|undefined;
 try{
  child=spawn('bun',['server/index.ts'],{env:{...process.env,DATA_DIR:directory,HOST:'127.0.0.1',PORT:'0',PUBLIC_ORIGIN:'',SETUP_TOKEN:'storage-usage-fixture-long-enough-key'},stdio:['ignore','pipe','pipe']});
  const app=await new Promise<string>((resolve,reject)=>{let logs='';const timer=setTimeout(()=>reject(Error(logs)),10000);child!.stderr!.on('data',d=>logs+=d);child!.stdout!.on('data',d=>{const match=/listening on 127.0.0.1:(\d+)/.exec(String(d));if(match){clearTimeout(timer);resolve('http://127.0.0.1:'+match[1]);}});child!.once('exit',()=>{clearTimeout(timer);reject(Error(logs));});});
  await use(app);
 }finally{if(child&&child.exitCode===null&&child.signalCode===null)await new Promise<void>(resolve=>{child!.once('exit',resolve);child!.kill('SIGTERM');});rmSync(directory,{recursive:true,force:true});}
}});
test.use({serviceWorkers:'block'});
async function fixture(page:Page,{member=false,hosted=true,managed=100*1024**2,connected=2972*1024**2,spaceUsed=connected,connectorUsed=connected+1024**3,householdManagedUsed=managed,legacy=false,locations=true,plan="byo",provider="b2",additionalConnections=[] as {id:string;name:string;provider:string;used:number;spaceUsed:number}[]}={}){
 const connections=locations?[{id:'b2',name:'Family B2',provider,used:connectorUsed,...(legacy?{}:{spaceUsed}),files:9,bucket:'sample-bucket',prefix:'sample/',checked:1}]:[];
 await page.route('**/api/**',route=>{
  const path=new URL(route.request().url()).pathname;let json:any={};
  if(path==='/api/auth/status')json={authProvider:hosted?'magic':'native',setupRequired:false,user:{id:'fixture-owner',email:'fixture@example.test',role:member?'MEMBER':'ADMIN',onboardingComplete:true}};
  else if(path==='/api/storage')json={plan:hosted?plan:undefined,used:managed+connected,quota:10*1024**3,maxUpload:512*1024**2,files:10,...(legacy?{}:{managedUsed:managed,connectedUsed:connected,householdManagedUsed})};
  else if(path==='/api/connectors')json={connectors:[...connections,...additionalConnections],nextCursor:null};
  else if(path==='/api/notifications')json={notifications:[],unread:0};
  else if(path==='/api/uploads')json={uploads:[]};else if(path==='/api/batches')json={batches:[]};
  else if(path==='/api/entries')json={entries:[],breadcrumbs:[],nextCursor:null};
  return route.fulfill({json});
 });
}
for(const member of [false,true])test(`storage usage separates the managed allowance from BYO for ${member?'members':'admins'}`,async({page,app},info)=>{
 await fixture(page,{member});
 for(const width of [1440,390]){
  await page.setViewportSize({width,height:900});await page.goto(app+'/storage');
  const overview=page.locator('.storage-overview');await expect(overview).toBeVisible();
  if(phase==='before'){
   await expect(overview.locator('h2')).toContainText('3 GB');
   await expect(overview.locator('.meter i')).toHaveAttribute('style',/30%/);
  }else{
   await expect(overview.getByRole('heading',{name:'openBacky storage',exact:true})).toBeVisible();
   await expect(overview.locator('.storage-capacity')).toHaveText('100 MB of 10 GB used in this space');
   await expect(overview.locator('.storage-connected-usage')).toContainText('Your storage (BYO)');
   await expect(overview.locator('.storage-connected-usage')).toContainText('2.9 GiB used');
   await expect(overview.locator('.meter')).toHaveAttribute('aria-valuenow','0.9765625');
   await expect(overview).toContainText('9.9 GB available');
   await expect(overview).toContainText('3 GB');
   await expect(page.getByRole('heading',{name:'Storage locations'})).toHaveCount(member?0:1);
  }
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  await page.evaluate(()=>document.fonts.ready);mkdirSync(evidence,{recursive:true});await page.screenshot({path:join(evidence,`${member?'member':'admin'}-${width}-${info.project.name}.png`)});
  // Phones show usage on the Storage page above; the sidebar card stays on wider screens.
  const sidebar=page.locator('.storage-card');
  if(width===390)await expect(sidebar).toHaveCount(0);
  else if(phase==='before')await expect(sidebar).toContainText('3 GB');
  else{await expect(sidebar).toContainText('openBacky storage');await expect(sidebar).toContainText('100 MB');await expect(sidebar).toContainText('2.9 GiB in your storage');}
 }
});
test('received managed files do not inflate personal storage when the household is full',async({page,app})=>{
 await fixture(page,{member:true,managed:0,connected:3*1024**3,householdManagedUsed:10*1024**3});
 await page.goto(app+'/storage');
 const overview=page.locator('.storage-overview');
 await expect(overview.locator('.storage-capacity')).toHaveText('0 B of 10 GB used in this space');
 await expect(overview.getByRole('meter',{name:'openBacky storage used in this space'})).toHaveAttribute('aria-valuenow','0');
 await expect(overview.locator('.storage-connected-usage')).toContainText('3 GiB used');
 await expect(overview.locator('.storage-facts')).toContainText('3 GB');
 await expect(overview.locator('.storage-available')).toHaveText('Your household uses 10 GB of 10 GB · 0 B available');
 await page.screenshot({path:test.info().outputPath('personal-storage.png')});
 if(page.viewportSize()!.width>720){
  await expect(page.locator('.storage-card strong')).toHaveText('0 B');
  await expect(page.locator('.storage-card')).toContainText('3 GiB in your storage');
 }
});
test('storage handles an empty allowance, BYO-only files and an unavailable breakdown',async({page,app})=>{
 test.skip(phase==='before');
 await fixture(page,{managed:0,connected:0,locations:false});await page.goto(app+'/storage');
 await expect(page.locator('.storage-capacity')).toHaveText('0 B of 10 GB used in this space');await expect(page.locator('.storage-connected-usage')).toHaveCount(0);
 await page.unroute('**/api/**');await fixture(page,{managed:0});await page.reload();
 await expect(page.locator('.storage-capacity')).toHaveText('0 B of 10 GB used in this space');await expect(page.locator('.storage-connected-usage')).toContainText('2.9 GiB used');
 // Self-hosted spaces share one allowance too, so what is left is the household's remainder.
 await page.unroute('**/api/**');await fixture(page,{hosted:false,householdManagedUsed:2*1024**3+100*1024**2});await page.reload();
 await expect(page.locator('.storage-overview').getByRole('heading',{name:'Local disk',exact:true})).toBeVisible();
 await expect(page.locator('.storage-capacity')).toHaveText('100 MB of 10 GB used in this space');
 await expect(page.locator('.storage-available')).toHaveText('Your household uses 2.1 GB of 10 GB · 7.9 GB available');
 // Connector management totals include another member's bytes and cannot supply a personal breakdown.
 await page.unroute('**/api/**');await fixture(page,{hosted:false,legacy:true});await page.reload();
 await expect(page.locator('.storage-overview')).toContainText('Separate usage figures are unavailable.');
 await expect(page.locator('.storage-overview .meter,.storage-capacity,.storage-connected-usage')).toHaveCount(0);
 await expect(page.locator('.storage-facts')).toContainText('3 GB');
 if(page.viewportSize()!.width>720)await expect(page.locator('.storage-card')).toContainText('3 GB across all locations');
});

test('a member sees a BYO estimate for their own files on a shared connection',async({page,app})=>{
 await fixture(page,{member:true,connected:1e12,connectorUsed:2e12});
 await page.goto(app+'/storage');
 const estimate=page.getByRole('region',{name:'Estimated BYO storage cost'});
 await expect(estimate).toContainText('files in this space');
 await expect(estimate.locator('dt')).toHaveCount(1);
 await expect(estimate.locator('dt')).toContainText('Family B2');
 await expect(estimate.locator('dt small')).toHaveText('931.3 GiB stored');
 await expect(estimate).not.toContainText(/annual|subscription|monthly total/i);
 await expect(estimate.locator('dd')).toHaveText(['$6.95 / month']);
 await estimate.getByText('How this is estimated').click();
 await expect(estimate.getByText(/Backblaze bills in decimal GB/)).toContainText('$6.95 per 1,000 GB');
 await expect(estimate.getByRole('link',{name:'Backblaze B2 pricing'})).toBeVisible();
 await expect(estimate).toContainText('10 GB free allowance');
 const evidenceDir='factory/evidence/storage-cost-1201a/after';mkdirSync(evidenceDir,{recursive:true});
 await estimate.getByText('How this is estimated').click();
 await estimate.evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}));
 await page.screenshot({animations:'disabled',path:join(evidenceDir,'estimate-'+test.info().project.name+'.png')});
});

test('BYO cost uses the connected file bytes when the household also uses managed storage',async({page,app},info)=>{
 const connected=32_110_000_000;
 await fixture(page,{managed:Math.round(2.2*1024**3),connected,connectorUsed:connected});
 await page.goto(app+'/storage');
 const estimate=page.getByRole('region',{name:'Estimated BYO storage cost'});
 await expect(page.locator('.storage-connected-usage strong')).toHaveText('29.9 GiB');
 await expect(estimate.locator('dt small')).toHaveText('29.9 GiB stored');
 await expect(estimate).not.toContainText(/for billing|managed storage|openBacky storage/i);
 await expect(estimate.locator('dd')).toHaveText('$0.22 / month');
 await page.evaluate(()=>document.fonts.ready);
 await estimate.evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}));
 await estimate.screenshot({animations:'disabled',path:info.outputPath('byo-cost.png')});
 await estimate.getByText('How this is estimated').click();
 await expect(estimate.getByText(/32.11 GB/)).toBeVisible();
 await expect(estimate.getByText(/full 10 GB allowance/)).toContainText('would cost $0.15 for 30 days');
 await page.unroute('**/api/**');
 await fixture(page,{managed:9*1024**3,connected,connectorUsed:connected});
 await page.reload();
 await expect(estimate.locator('dd')).toHaveText('$0.22 / month');
});

test('managed-only spaces see usage without a cost card even on a shared connection',async({page,app},info)=>{
 for(const settings of [{member:true},{member:false},{member:true,hosted:false},{member:true,spaceUsed:-1},{member:true,legacy:true}]){
  await fixture(page,{managed:Math.round(2.2*1024**3),connected:0,connectorUsed:1e12,...settings});
  await page.goto(app+'/storage');
  await expect(page.locator('.storage-overview')).toBeVisible();
  await expect(page.locator('.storage-overview')).not.toContainText(/cost|charges|billing/i);
  if(!settings.legacy)await expect(page.locator('.storage-capacity')).toContainText('2.2 GB');
  await expect(page.getByRole('region',{name:'Estimated BYO storage cost'})).toHaveCount(0);
  if(settings.member && settings.hosted===undefined && !settings.legacy && settings.spaceUsed===undefined){
   await page.screenshot({animations:'disabled',path:info.outputPath('managed-only.png')});
  }
  await page.unroute('**/api/**');
 }
});

test('the B2 estimate stays hidden without a B2 connection or an eligible hosted plan',async({page,app})=>{
 for(const settings of [{locations:false},{hosted:false,provider:'aws'},{hosted:false,provider:'s3'},{provider:'s3'},{plan:'free'},{plan:'plus'},{plan:'family'},{plan:'unknown'}]){
  await fixture(page,settings);
  await page.goto(app+'/storage');
  await expect(page.getByRole('heading',{name:'Storage locations'})).toBeVisible();
  await expect(page.getByRole('region',{name:'Estimated BYO storage cost'})).toHaveCount(0);
  await page.unroute('**/api/**');
 }
});

test('mixed self-hosted connections show a separate estimate for each B2 connection',async({page,app})=>{
 await fixture(page,{hosted:false,connected:6e12,spaceUsed:1e12,connectorUsed:3e12,additionalConnections:[
  {id:'second-b2',provider:'b2',name:'Archive B2',used:3e12,spaceUsed:2e12},
  {id:'unused-b2',provider:'b2',name:'Unused B2',used:1e12,spaceUsed:0},
  {id:'aws',provider:'aws',name:'Amazon bucket',used:3e12,spaceUsed:3e12},
 ]});
 await page.goto(app+'/storage');
 const estimate=page.getByRole('region',{name:'Estimated BYO storage cost'});
 await expect(estimate.locator('dt')).toContainText(['Family B2','Archive B2']);
 await expect(estimate.locator('dd')).toHaveText(['$6.95 / month','$13.90 / month']);
 await expect(estimate).not.toContainText('Amazon bucket');
 await estimate.getByText('How this is estimated').click();
 await expect(estimate.getByText(/full 10 GB allowance/)).toHaveCount(0);
});

test('native BYO shows the provider estimate without subscription pricing or billing links',async({page,app})=>{
 await page.addInitScript(()=>{const w=window as any;w.androidBridge={};w.Capacitor={PluginHeaders:[],nativeCallback:()=>Promise.resolve('fixture'),nativePromise:async()=>({nativeSync:false,enrolled:false})};});
 await fixture(page,{connected:1e12});
 await page.goto(app+'/storage');
 const estimate=page.getByRole('region',{name:'Estimated BYO storage cost'});
 await expect(estimate.locator('dd')).toHaveText(['$6.95 / month']);
 await estimate.getByText('How this is estimated').click();
 await expect(estimate.getByRole('link')).toHaveCount(0);
});
test('an administrator in a member’s space sees that member, not You, beside the shared allowance',async({page,app})=>{
 test.skip(phase==='before');
 await page.setViewportSize({width:1280,height:844});const headers={'X-Openbacky':'1'};
 expect((await page.request.post(app+'/api/auth/setup',{headers,data:{email:'owner@example.test',password:'storage-usage-owner-password',setupToken:'storage-usage-fixture-long-enough-key'}})).ok()).toBe(true);
 expect((await page.request.put(app+'/api/upload?name=owner.txt',{headers:{...headers,'X-Upload-Id':crypto.randomUUID(),'Content-Type':'text/plain'},data:'0123456789'})).ok()).toBe(true);
 expect((await page.request.post(app+'/api/users',{headers,data:{email:'member@example.test',role:'MEMBER'}})).ok()).toBe(true);
 await page.goto(app+'/storage');
 await expect(page.locator('.storage-legend li')).toHaveText(['You10 B','Rest of your household0 B']);
 await page.getByRole('navigation',{name:'Main navigation',exact:true}).getByRole('link',{name:'Household',exact:true}).click();
 await page.locator('.member-row').filter({hasText:'member@example.test'}).getByRole('button',{name:'Open space',exact:true}).click();
 await expect(page.getByText('Administrator access · member@example.test')).toBeVisible();
 await page.locator('.storage-card').click();
 await expect(page.locator('.storage-legend li')).toHaveText(['member@example.test0 B','Rest of the household10 B']);
 await expect(page.locator('.storage-available')).toContainText('Your household uses 10 B of');
});
