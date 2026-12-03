import {test as base,expect,type Page} from '@playwright/test';
import {spawn,type ChildProcess} from 'node:child_process';
import {mkdtempSync,rmSync,mkdirSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
const evidence='factory/evidence/billing-page-1016a';
const test=base.extend<{app:string}>({app:async({},use)=>{
 const dir=mkdtempSync(join(tmpdir(),'openbacky-billing-'));let child:ChildProcess|undefined;
 try{child=spawn('bun',['server/index.ts'],{env:{...process.env,DATA_DIR:dir,HOST:'127.0.0.1',PORT:'0',PUBLIC_ORIGIN:'',SETUP_TOKEN:'billing-fictional-fixture'},stdio:['ignore','pipe','pipe']});
 const app=await new Promise<string>((resolve,reject)=>{let logs='';const timer=setTimeout(()=>reject(Error(logs)),10000);child!.stderr!.on('data',d=>logs+=d);child!.stdout!.on('data',d=>{const m=/listening on 127.0.0.1:(\d+)/.exec(String(d));if(m){clearTimeout(timer);resolve('http://127.0.0.1:'+m[1]);}});child!.once('exit',()=>{clearTimeout(timer);reject(Error(logs));});});await use(app);
 }finally{if(child&&child.exitCode===null&&child.signalCode===null)await new Promise<void>(resolve=>{child!.once('exit',()=>resolve());child!.kill('SIGTERM');});rmSync(dir,{recursive:true,force:true});}
}});
test.use({serviceWorkers:'block'});
async function fixture(page:Page,{member=false,available=true,hosted=true,subscription=false,liveMyStorage=false}={}){
 const chosen:string[]=[];
 // The fixture server is self-hosted; hosted assets do not carry its self-only script CSP.
 if(hosted)await page.route('**/*',async route=>{if(route.request().resourceType()!=='document')return route.fallback();const response=await route.fetch(),headers={...response.headers()};delete headers['content-security-policy'];await route.fulfill({response,headers});});
 await page.route('https://cdn.paddle.com/**',route=>route.fulfill({contentType:'text/javascript',body:`window.Paddle={Environment:{set(){}},Initialize(){},Checkout:{open(data){window.billingOpened=data.transactionId;}}};`}));
 await page.route('**/api/**',async route=>{
  const path=new URL(route.request().url()).pathname;let json:any={};
  if(path==='/api/auth/status')json={authProvider:hosted?'magic':'native',setupRequired:false,user:{id:'fictional-admin',email:'fictional@example.test',displayName:'Fictional user',username:'fictional',role:member?'MEMBER':'ADMIN',onboardingComplete:true}};
  else if(path==='/api/billing')json={plan:subscription?'plus':'free',status:subscription?'active':'free',periodEnd:subscription?Date.now()+86400000:null,canPurchase:!member,canManage:subscription&&!member,available,environment:liveMyStorage?'live':'sandbox',checkoutPlans:liveMyStorage?['byo']:undefined,clientToken:member?null:liveMyStorage?'live_fixture':'test_fixture'};
  else if(path==='/api/billing/checkout'){chosen.push(route.request().postDataJSON().plan);json={transactionId:'txn_'+'a'.repeat(26)};}
  else if(path==='/api/connectors')json={connectors:[]};else if(path==='/api/storage')json={used:0,quota:10*1024**3,maxUpload:512*1024**2,files:0};else if(path==='/api/entries')json={entries:[],breadcrumbs:[],nextCursor:null};else if(path==='/api/uploads')json={uploads:[]};else if(path==='/api/batches')json={batches:[]};else if(path==='/api/notifications')json={notifications:[],unread:0};else if(path==='/api/device-sessions')json={deviceSessions:[],nativePush:{available:false}};
  await route.fulfill({json});
 });return chosen;
}
test('billing has its own route, navigation and trust explanation; all annual purchases open Paddle',async({page,app},info)=>{
 await page.setViewportSize({width:info.project.name==='mobile-webkit'?390:1440,height:1000});
 const chosen=await fixture(page);await page.goto(app+'/billing');await expect(page.getByRole('heading',{name:'Plans & billing',exact:true})).toBeVisible();
 await expect(page.getByRole('heading',{name:'Payments handled by Paddle'})).toBeVisible();await expect(page.getByText('Test checkout is enabled')).toBeVisible();
 await expect(page.locator('.billing .price')).toHaveText(['$0forever','$30/ year','$48/ year','$99/ year']);
 for(const [name,id] of [['My storage','byo'],['Plus','plus'],['Family','family']]){await page.getByRole('button',{name:'Choose '+name,exact:true}).click();await expect.poll(()=>chosen.at(-1)).toBe(id);await expect.poll(()=>page.evaluate(()=>(window as any).billingOpened)).toBe('txn_'+'a'.repeat(26));}
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
 mkdirSync(evidence,{recursive:true});await page.evaluate(()=>scrollTo(0,0));await page.screenshot({path:evidence+'/after-'+info.project.name+'.png'});await page.locator('.billing-support').screenshot({path:evidence+'/after-trust-'+info.project.name+'.png'});
 await page.goto(app+'/account');await expect(page.getByRole('heading',{name:'Profile and sign-in',exact:true})).toBeVisible();await expect(page.locator('.billing')).toHaveCount(0);
 // Phones reach billing from You; wide screens keep it in the sidebar.
 const nav=page.getByRole('button',{name:/^Plans & billing/}).first();if(!await nav.isVisible())await page.getByRole('button',{name:'You',exact:true}).click();await nav.click();await expect(page).toHaveURL(app+'/billing');
});
test('existing subscribers manage billing rather than starting a second subscription',async({page,app})=>{
 await fixture(page,{subscription:true});await page.goto(app+'/billing');await expect(page.locator('.current-plan strong')).toHaveText('Plus');await expect(page.getByRole('button',{name:'Manage subscription',exact:true})).toHaveCount(2);await expect(page.getByRole('button',{name:'Manage subscription & invoices',exact:true})).toBeEnabled();await expect(page.getByRole('button',{name:'Current plan',exact:true})).toBeDisabled();await expect(page.getByRole('button',{name:/Choose /})).toHaveCount(0);
 await expect(page.getByRole('button',{name:'Stop renewal',exact:true})).toBeEnabled();await expect(page.getByRole('button',{name:'Cancel early and request a refund',exact:true})).toBeEnabled();
});
test('members can compare every plan without a purchase control',async({page,app})=>{
 await fixture(page,{member:true});await page.goto(app+'/billing');await expect(page.getByText('Contact your household administrator to change your plan or subscription.',{exact:false})).toBeVisible();await expect(page.locator('.billing .plans article')).toHaveCount(4);await expect(page.getByRole('button',{name:/Choose /})).toHaveCount(0);
});
test('unavailable checkout explains the disabled buttons',async({page,app})=>{
 await fixture(page,{available:false});await page.goto(app+'/billing');await expect(page.getByText('Checkout is temporarily unavailable.',{exact:false})).toBeVisible();for(const name of ['My storage','Plus','Family'])await expect(page.getByRole('button',{name:'Choose '+name,exact:true})).toBeDisabled();
});
test('self-hosted direct billing URLs return to the profile without billing controls',async({page,app})=>{
 await fixture(page,{hosted:false});await page.goto(app+'/billing');await expect(page).toHaveURL(app+'/account');await expect(page.locator('.billing')).toHaveCount(0);await expect(page.getByRole('button',{name:'Plans & billing',exact:true})).toHaveCount(0);
});
test('native apps cannot show billing even through a direct URL',async({page,app})=>{
 await page.addInitScript(()=>{const w=window as any;w.androidBridge={};w.Capacitor={PluginHeaders:[],nativeCallback:()=>Promise.resolve('fictional'),nativePromise:async()=>({nativeSync:false,enrolled:false})};});
 await fixture(page);await page.goto(app+'/billing');await expect(page).toHaveURL(app+'/account');await expect(page.locator('.billing')).toHaveCount(0);await expect(page.getByRole('button',{name:'Plans & billing',exact:true})).toHaveCount(0);
});
test('live My storage checkout offers the configured plan only',async({page,app},info)=>{
  await fixture(page,{liveMyStorage:true});
  await page.goto(app+'/billing');
  await expect(page.getByRole('button',{name:'Choose My storage'})).toBeEnabled();
  const unavailable=page.getByRole('button',{name:'Coming soon'});
  await expect(unavailable).toHaveCount(2);
  for(const button of await unavailable.all())await expect(button).toBeDisabled();
  await expect(page.getByText('Test checkout is enabled')).toHaveCount(0);
  const dir='factory/evidence/paddle-switch-1104a';
  mkdirSync(dir,{recursive:true});
  await page.locator('.billing .plans').screenshot({path:dir+'/live-plans-'+info.project.name+'.png'});
});
