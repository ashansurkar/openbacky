import { test as base, expect, type Page } from '@playwright/test';
import {chooseMoveOrCopy,openTileActions} from './tile-actions';
import { spawn, execFileSync, type ChildProcess } from 'node:child_process';
import { mkdtempSync, rmSync,readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import sharp from 'sharp';
import {openViewOptions,setLibraryLayout,expectLibrarySort,showAlbumMedia,chooseSort,expectSort,groupBy,openFilter} from './collection-controls';

// Every test owns its API, database and browser context. No existing app is reused.
const test = base.extend<{ app: { url: string; restart: () => Promise<void>; failPreview: (id: string) => Promise<void> } }>({
  app: async ({}, use) => {
    const directory = mkdtempSync(join(tmpdir(), 'openbacky-browser-'));
    let child: ChildProcess, url = '', port = '0';
    const start = async () => {
      child = spawn(process.env.BUN_BINARY || 'bun', ['server/index.ts'], {
        env: { ...process.env, DATA_DIR: directory, HOST: '127.0.0.1', PORT: port, PUBLIC_ORIGIN: '', SETUP_TOKEN: 'browser-setup-long-enough-key' },
        stdio: ['ignore', 'pipe', 'pipe'],
      });
      await new Promise<void>((resolve, reject) => {
        let logs = '';
        const timer = setTimeout(() => reject(Error('Preview did not start: ' + logs)), 10_000);
        child.stderr!.on('data', data => { logs += data; });
        child.stdout!.on('data', data => {
          const match = /listening on 127.0.0.1:(\d+)/.exec(String(data));
          if (match) { port = match[1]; url = 'http://127.0.0.1:' + port; clearTimeout(timer); resolve(); }
        });
        child.once('error', error => { clearTimeout(timer); reject(error); });
        child.once('exit', () => { clearTimeout(timer); reject(Error(logs)); });
      });
    };
    const stop = async () => {
      if (!child || child.exitCode !== null || child.signalCode !== null) return;
      await new Promise<void>(resolve => { child.once('exit', () => resolve()); child.kill('SIGTERM'); });
    };
    try { await start(); await use({ url, restart: async () => { await stop(); await start(); }, failPreview: async id => {
      await stop();
      execFileSync(process.env.BUN_BINARY || 'bun', ['-e', "import {Database} from 'bun:sqlite'; const db=new Database(process.argv[1]); db.prepare(\"UPDATE media_jobs SET status='failed',attempts=3,error='Preview could not be generated.' WHERE entry_id=?\").run(process.argv[2]); db.close();", join(directory, 'openbacky.sqlite'), id]);
      await start();
    } }); }
    finally { await stop(); rmSync(directory, { recursive: true, force: true }); }
  },
});

test.use({serviceWorkers:'block'});

test('superadmin sees other people’s album uploads within each account’s storage',async({page,app},info)=>{
  await page.route('**/api/auth/status',route=>route.fulfill({json:{authProvider:'magic',user:{id:'admin',email:'admin@example.test',role:'ADMIN',onboardingComplete:true,isSuperadmin:true}}}));
  await page.route('**/api/admin/config',route=>route.fulfill({json:{entries:[]}}));
  const summary={users:1,managedOnly:0,ownOnly:0,both:1,none:0,managedBytes:4096,ownBytes:2048,files:5,albumContributionBytes:3072};
  await page.route('**/api/admin/storage',route=>route.fulfill({json:{summary,users:[{id:'example',email:'alex@example.test',displayName:'Alex',...summary}]}}));
  await page.goto(app.url+'/config');await page.getByRole('button',{name:'Storage',exact:true}).click();
  const account=page.getByRole('list',{name:'Storage by account'}).getByRole('listitem').filter({hasText:'Alex'});
  await expect(account).toContainText('4 KB openBacky · 2 KB BYO, including 3 KB uploaded to albums by others');
  await expect(account).toContainText('alex@example.test');
  await expect(page.getByText('6 KB stored in 5 files',{exact:true})).toBeVisible();
  await expect(page.getByText('Includes 3 KB uploaded to albums by other people.')).toBeVisible();
  await expect(page.getByText('Connector breakdown unavailable.')).toBeVisible();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBe(true);
  // A phone keeps the account's name on one readable line instead of a column a few letters wide.
  const name=account.getByText('Alex',{exact:true});
  expect((await name.boundingBox())!.width).toBeGreaterThan(30);
  if(info.project.name.includes('mobile'))await account.scrollIntoViewIfNeeded();
  await page.screenshot({animations:'disabled',path:'factory/evidence/album-storage-copy-1202a/after/storage-'+info.project.name+'.png'});
});

test('admin analytics shows change, the funnel and database signups, and keeps only the latest range',async({page,app},info)=>{
  const period=(scale:number)=>({sites:[{host:'openbacky.com',visitors:412*scale,pageviews:1083*scale},{host:'app.openbacky.com',visitors:96*scale,pageviews:1540*scale}],clicks:48*scale,signups:9*scale,activated:5*scale,retained:18*scale,eligible:31*scale,failed:14*scale,affected:3,retried:22*scale,
    pricing:120*scale,android:31*scale,selfHost:18*scale,storageConnected:3*scale,albums:12*scale,shares:7*scale,onboarded:8*scale,active:27*scale,errors:6*scale,errorAccounts:2});
  const report=(days:7|28)=>{const f=days/7;return {connected:true,days,generated:Date.now(),current:period(f),previous:{...period(f),sites:[{host:'openbacky.com',visitors:355*f,pageviews:902*f},{host:'app.openbacky.com',visitors:88*f,pageviews:1302*f}],failed:31*f,signups:7*f,activated:4*f,retried:null},
    sources:[{name:'google.com',current:410*f,previous:301*f},{name:'play.google.com',current:96*f,previous:0},{name:'producthunt.com',current:0,previous:120*f}],
    database:{current:{signups:11*f,activated:7*f,members:2},previous:{signups:8*f,activated:5*f,members:1},weeks:[3,5,4,6,2,7,5,8,6,7,7,9]}};};
  const requested:string[]=[];let slowSeven=false,failTwentyEight=false;
  await page.route('**/api/auth/status',route=>route.fulfill({json:{authProvider:'magic',user:{id:'admin',email:'admin@example.test',role:'ADMIN',onboardingComplete:true,isSuperadmin:true}}}));
  await page.route('**/api/admin/config',route=>route.fulfill({json:{entries:[]}}));
  await page.route(url=>url.pathname==='/api/admin/analytics',async route=>{
    const days=new URL(route.request().url()).searchParams.get('days')==='28'?28:7;requested.push(String(days));
    if(days===7&&slowSeven)await new Promise(resolve=>setTimeout(resolve,800));
    if(days===28&&failTwentyEight){failTwentyEight=false;return route.fulfill({status:500,json:{error:'Sample failure.'}});}
    await route.fulfill({json:report(days)});
  });
  await page.goto(app.url+'/config');await page.getByRole('button',{name:'Analytics',exact:true}).click();
  const funnel=page.getByRole('region',{name:'From visit to first backup'});
  await expect(funnel).toContainText('Website visitors');await expect(funnel).toContainText('412');
  // Anonymous clicks and opted-in signups are different groups, so no conversion is shown between them.
  await expect(funnel.getByRole('listitem').filter({has:page.getByText('Signups',{exact:true})})).not.toContainText('of the previous step');
  // Small counts change by an amount, larger ones by a percentage, and fewer failures read as good.
  await expect(funnel.getByRole('listitem').filter({has:page.getByText('Signups',{exact:true})})).toContainText('+2');
  await expect(funnel.getByRole('listitem').filter({hasText:'Website visitors'})).toContainText('+16%');
  await expect(funnel.getByRole('listitem').filter({hasText:'Clicked through to the app'})).toContainText('12%of the previous step');
  const reliability=page.getByRole('region',{name:'Backup reliability'});
  await expect(reliability.getByRole('listitem').filter({hasText:'Files that failed'}).locator('.delta')).toHaveClass(/good/);
  await expect(reliability.getByRole('listitem').filter({hasText:'Files that failed'})).toContainText('−55%');
  const database=page.getByRole('region',{name:'Signups from the database'});
  await expect(database).toContainText('New households');await expect(database).toContainText('+3');
  // First backups for the newest households can still arrive, so that change takes no good/bad tone.
  await expect(database.getByRole('listitem').filter({hasText:'First backup within 7 days'}).locator('.delta')).toHaveClass(/flat/);
  await expect(database.getByRole('list',{name:'New households per week, oldest first'}).getByRole('listitem')).toHaveCount(12);
  const sources=page.getByRole('table',{name:'Traffic sources'});
  await expect(sources.getByRole('row').filter({hasText:'play.google.com'})).toContainText('New');
  await expect(sources.getByRole('row').filter({hasText:'producthunt.com'})).toContainText('120');
  await expect(page.getByRole('region',{name:'Sites'})).toContainText('Pricing views · Android clicks · self-host clicks');
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  await page.screenshot({animations:'disabled',fullPage:true,path:info.outputPath('analytics.png')});
  // A failed switch keeps the range the numbers on screen belong to.
  failTwentyEight=true;await page.getByRole('button',{name:'28 days',exact:true}).click();
  await expect(page.getByRole('alert').filter({hasText:'Sample failure.'})).toBeVisible();
  await expect(page.getByText('Last 7 days vs the 7 days before')).toBeVisible();
  await expect(page.getByRole('button',{name:'7 days',exact:true})).toHaveAttribute('aria-pressed','true');
  // The period can't change while a report is loading, so only one report is ever in flight.
  slowSeven=true;await page.getByRole('button',{name:'Refresh',exact:true}).click();
  await expect(page.getByRole('button',{name:'28 days',exact:true})).toBeDisabled();
  await expect(page.getByRole('button',{name:'28 days',exact:true})).toBeEnabled();
  await page.getByRole('button',{name:'28 days',exact:true}).click();
  await expect(page.getByText('Last 28 days vs the 28 days before')).toBeVisible();
  await expect(funnel).toContainText('1,648');await expect(page.getByRole('button',{name:'28 days',exact:true})).toHaveAttribute('aria-pressed','true');
  expect(requested).toEqual(['7','28','7','28']);
});
test('admin storage shows plans, household limits, Trash, a CSV export and the daily growth trend',async({page,app},info)=>{
  const GB=1024**3,DAY=86_400_000,start=Date.UTC(2026,10,1);
  let trend=Array.from({length:20},(_,i)=>({day:new Date(start+i*DAY).toISOString().slice(0,10),managedBytes:Math.round((10+i/2)*GB),ownBytes:5*GB,files:100+i,users:3}));
  const users=[
    {id:'mira',email:'mira@example.test',displayName:'=Mira',disabled:false,managedBytes:12*GB,ownBytes:0,albumContributionBytes:0,files:40,managedFiles:40,ownFiles:0,trashBytes:2*GB,lastUpload:Date.now()-3*DAY,household:{plan:'free',managedBytes:12*GB,limitBytes:10*GB,recovering:false}},
    {id:'sam',email:'sam@example.test',displayName:'Sam',disabled:false,managedBytes:9.5*GB,ownBytes:5*GB,albumContributionBytes:0,files:60,managedFiles:30,ownFiles:30,trashBytes:0,lastUpload:Date.now(),household:{plan:'plus',managedBytes:95*GB,limitBytes:100*GB,recovering:false}},
    {id:'old',email:'old@example.test',displayName:null,disabled:true,managedBytes:0,ownBytes:0,albumContributionBytes:0,files:0,managedFiles:0,ownFiles:0,trashBytes:0,lastUpload:null,household:{plan:'byo',managedBytes:0,limitBytes:10*GB,recovering:true}},
  ];
  const summary={users:3,managedOnly:1,ownOnly:0,both:1,none:1,managedBytes:21.5*GB,ownBytes:5*GB,albumContributionBytes:0,files:100,disabled:1,trashBytes:2*GB,media:{photoBytes:20*GB,videoBytes:5*GB,otherBytes:1.5*GB}};
  await page.route('**/api/auth/status',route=>route.fulfill({json:{authProvider:'magic',user:{id:'admin',email:'admin@example.test',role:'ADMIN',onboardingComplete:true,isSuperadmin:true}}}));
  await page.route('**/api/admin/config',route=>route.fulfill({json:{entries:[]}}));
  await page.route('**/api/admin/storage',route=>route.fulfill({json:{summary,users,byoByProvider:[],trend,generated:Date.now(),
    households:{resolved:3,total:3,plans:[{plan:'byo',households:1},{plan:'free',households:1},{plan:'plus',households:1}],nearLimit:2,recovering:1}}}));
  await page.goto(app.url+'/config');await page.getByRole('button',{name:'Storage',exact:true}).click();
  const locations=page.getByLabel('Storage by location',{exact:true});
  await expect(locations).toContainText('My storage 1 · Free 1 · Plus 1');
  await expect(locations).toContainText('2 households at 90% of the managed limit or more · 1 household in storage recovery');
  await expect(locations).toContainText('In Trash2 GB');
  await expect(page.getByText('By type: photos 20 GB · videos 5 GB · other files 1.5 GB')).toBeVisible();
  const accounts=page.getByRole('list',{name:'Storage by account'}).getByRole('listitem');
  const row=(text:string)=>accounts.filter({hasText:text});
  await expect(accounts.first()).toContainText('Sam');
  await expect(row('=Mira')).toContainText('Household 12 GB of 10 GB managed · over limit');
  await expect(row('=Mira')).toContainText('2 GB in Trash');await expect(row('=Mira')).toContainText('Last upload 3 days ago');
  await expect(row('Sam')).toContainText('Plus');await expect(row('Sam')).toContainText('Household 95 GB of 100 GB managed');
  await expect(row('old@example.test')).toContainText('Disabled');await expect(row('old@example.test')).toContainText('in recovery');
  await page.getByRole('button',{name:'Disabled 1',exact:true}).click();await expect(accounts).toHaveCount(1);
  await page.getByRole('button',{name:'All 3',exact:true}).click();
  const [download]=await Promise.all([page.waitForEvent('download'),page.getByRole('button',{name:'Export CSV'}).click()]);
  expect(download.suggestedFilename()).toMatch(/^openbacky-storage-\d{4}-\d{2}-\d{2}\.csv$/);
  const csv=readFileSync(await download.path(),'utf8').split('\r\n');
  expect(csv[0]).toBe(['Name','Email','Disabled','Total bytes','openBacky bytes','BYO bytes','Album uploads by others bytes','Files','Trash bytes','Last upload (UTC)','Plan','Household managed bytes','Household limit bytes'].map(cell=>'"'+cell+'"').join(','));
  expect(csv[2].startsWith('"\'=Mira","mira@example.test",no,'+12*GB+',')).toBe(true);
  const chart=page.getByRole('slider',{name:/openBacky managed storage, last 20 days/});
  const day=(y:number,m:number,d:number)=>page.evaluate(stamp=>new Intl.DateTimeFormat(undefined,{day:'numeric',month:'short',year:'numeric',timeZone:'UTC'}).format(stamp),Date.UTC(y,m,d));
  await expect(chart).toHaveAttribute('aria-valuetext',`${await day(2026,10,20)}: 19.5 GB`);
  await chart.focus();await page.keyboard.press('Home');
  await expect(chart).toHaveAttribute('aria-valuetext',`${await day(2026,10,1)}: 10 GB`);
  await expect(page.getByText(`At this pace, openBacky storage reaches about 64.5 GB by ${await day(2027,1,18)}: about`)).toContainText(/\$[\d.]+ USD\/month at B2 rates\.$/);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  await chart.scrollIntoViewIfNeeded();await page.keyboard.press('ArrowRight');
  await page.screenshot({animations:'disabled',path:info.outputPath('storage-details.png')});
  trend=trend.slice(0,3);await page.getByRole('button',{name:'Refresh',exact:true}).click();
  await expect(page.getByText(`Recording daily totals since ${await day(2026,10,1)}: 3 of 7 days so far. The growth line appears after 7 days.`)).toBeVisible();
  await expect(page.getByRole('slider')).toHaveCount(0);
  // Past the report's account limit, chips count only the accounts the list can show.
  summary.users=10;summary.none=8;await page.getByRole('button',{name:'Refresh',exact:true}).click();
  await expect(page.getByText('Showing the 3 accounts using the most storage, of 10. Search, filter counts and sorting cover these accounts only.')).toBeVisible();
  await expect(page.getByRole('button',{name:'No files yet 1',exact:true})).toBeVisible();
  await expect(page.getByRole('button',{name:'All 3',exact:true})).toBeVisible();
});
test('admin estimates the cost of managed files independently of BYO storage',async({page,app},info)=>{
  const GiB=1024**3,albumBytes=Math.round(1.5*GiB);
  let managedBytes=Math.round(2.2*GiB),byoBytes=Math.round(29.9*GiB);
  let byoByProvider=[{provider:'b2',connections:2,accounts:1,files:2010,bytes:byoBytes}];
  await page.route('**/api/auth/status',route=>route.fulfill({json:{authProvider:'magic',user:{id:'admin',email:'admin@example.test',role:'ADMIN',onboardingComplete:true,isSuperadmin:true}}}));
  await page.route('**/api/admin/config',route=>route.fulfill({json:{entries:[]}}));
  await page.route('**/api/admin/storage',route=>{
    const first=Math.floor(managedBytes/2),summary={users:2,managedOnly:byoBytes?1:2,ownOnly:0,both:byoBytes?1:0,none:0,managedBytes,ownBytes:byoBytes,albumContributionBytes:albumBytes,files:3269};
    return route.fulfill({json:{summary,byoByProvider,users:[
      {id:'sam',email:'sam@example.test',displayName:'Sam',disabled:false,managedBytes:first,ownBytes:byoBytes,albumContributionBytes:albumBytes,files:3000},
      {id:'alex',email:'alex@example.test',displayName:'Alex',disabled:false,managedBytes:managedBytes-first,ownBytes:0,albumContributionBytes:0,files:269},
    ]}});
  });
  await page.goto(app.url+'/config');
  await page.getByRole('button',{name:'Storage',exact:true}).click();
  await expect(page.getByText('32.1 GB',{exact:true})).toBeVisible();
  const locations=page.getByLabel('Storage by location',{exact:true});
  const managed=locations.locator('div').filter({has:page.getByText('openBacky managed storage',{exact:true})});
  await expect(managed).toContainText('2.2 GB');
  await expect(managed).toContainText('$0.00 USD/month');
  const byo=locations.locator('div').filter({has:page.getByText('BYO storage',{exact:true})});
  await expect(byo).toContainText('29.9 GB');
  await expect(byo).not.toContainText('/month');
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  await page.screenshot({animations:'disabled',path:info.outputPath('managed-storage.png')});
  const connectors=page.getByRole('region',{name:'BYO storage by connector'}),chart=connectors.getByRole('figure');
  const providerRow=(name:string)=>chart.getByRole('listitem').filter({has:page.getByText(name,{exact:true})});
  const plottedShares=()=>chart.locator('.track').evaluateAll(tracks=>tracks.map(track=>track.firstElementChild!.getBoundingClientRect().width/track.getBoundingClientRect().width));
  await expect(chart).toContainText('Share of 29.9 GB stored on BYO connections');
  await expect(chart.getByRole('listitem')).toHaveCount(1);
  const b2=providerRow('Backblaze B2');
  await expect(b2).toContainText('29.9 GB · 100%');
  await expect(b2).toContainText('2,010 files · 1 account with files · 2 connections');
  expect(await plottedShares()).toEqual([1]);
  const accounts=page.getByRole('list',{name:'Storage by account'}).getByRole('listitem');
  await expect(accounts).toHaveCount(2);
  await expect(accounts.first()).toContainText('Sam');await expect(accounts.first()).toContainText('29.9 GB BYO, including 1.5 GB uploaded to albums by others');
  await page.getByRole('searchbox',{name:'Search accounts'}).fill('alex@');
  await expect(accounts).toHaveCount(1);await expect(accounts).toContainText('Alex');
  await page.getByRole('searchbox',{name:'Search accounts'}).fill('');
  await page.getByRole('button',{name:'BYO only 0',exact:true}).click();
  await expect(page.getByText('No accounts match.')).toBeVisible();
  await page.getByRole('button',{name:'Clear search and filters'}).click();
  await page.getByRole('button',{name:'openBacky and BYO 1',exact:true}).click();
  await expect(accounts).toHaveCount(1);await expect(accounts).toContainText('Sam');
  await page.getByRole('button',{name:'All 2',exact:true}).click();
  await page.getByLabel('Sort accounts').selectOption('name');
  await expect(accounts.first()).toContainText('Alex');
  await connectors.evaluate(region=>region.scrollIntoView({block:'center',behavior:'instant'}));
  await connectors.screenshot({animations:'disabled',path:info.outputPath('byo-connectors.png')});
  await page.getByText('B2 pricing and the 10 GB free allowance',{exact:true}).click();
  const pricing=page.locator('details').filter({has:page.getByRole('link',{name:'Backblaze B2 pricing'})});
  await expect(pricing).toContainText('$0.02 USD before the allowance');
  await expect(pricing.getByRole('link')).toHaveAttribute('href','https://www.backblaze.com/cloud-storage/pricing');
  await pricing.screenshot({animations:'disabled',path:info.outputPath('managed-storage-pricing.png')});
  // The two openBacky accounts each use 10 GB, sharing one B2 allowance.
  managedBytes=20e9;
  byoByProvider=[{provider:'b2',connections:2,accounts:1,files:1900,bytes:byoBytes-4*GiB},{provider:'aws',connections:1,accounts:1,files:110,bytes:4*GiB}];
  await page.getByRole('button',{name:'Refresh',exact:true}).click();
  await expect(managed).toContainText('$0.07 USD/month');
  await expect(b2).toContainText('25.9 GB · 86.6%');
  await expect(b2).toContainText('1,900 files · 1 account with files · 2 connections');
  const amazon=providerRow('Amazon S3');
  await expect(amazon).toContainText('4 GB · 13.4%');
  await expect(amazon).toContainText('110 files · 1 account with files · 1 connection');
  const [b2Share,amazonShare]=await plottedShares();
  expect(b2Share).toBeCloseTo(1-4*GiB/byoBytes,3);
  expect(amazonShare).toBeCloseTo(4*GiB/byoBytes,3);
  await expect(byo).toContainText('29.9 GB');
  await connectors.evaluate(region=>region.scrollIntoView({block:'center',behavior:'instant'}));
  await connectors.screenshot({animations:'disabled',path:info.outputPath('byo-multiple-providers.png')});
  byoByProvider=[{...byoByProvider[0],bytes:byoBytes-1},{...byoByProvider[1],bytes:1},{provider:'s3',connections:1,accounts:0,files:0,bytes:0}];
  await page.getByRole('button',{name:'Refresh',exact:true}).click();
  await expect(b2).toContainText('>99.9%');
  await expect(amazon).toContainText('1 B · <0.1%');
  await expect(providerRow('S3-compatible')).toContainText('0 B · 0%');
  byoBytes=0;byoByProvider=[{provider:'b2',connections:1,accounts:0,files:0,bytes:0}];
  await page.getByRole('button',{name:'Refresh',exact:true}).click();
  await expect(chart).toContainText('No BYO bytes stored yet.');
  await expect(b2).toContainText('0 files · 0 accounts with files · 1 connection');
  await expect(b2).not.toContainText('%');
  expect(await plottedShares()).toEqual([]);
  byoByProvider=[];
  await page.getByRole('button',{name:'Refresh',exact:true}).click();
  await expect(connectors.getByText('No BYO storage connections yet.')).toBeVisible();
  await expect(byo).toContainText('0 B');
});

test('superadmin rolls out live checkout in order with confirmations, and the panel shows server refusals',async({page,app},info)=>{
  const state={liveCheckout:false,scope:null as null|string},household={id:'riley-home',name:'Riley’s household',email:'riley@example.test'};
  const payments=()=>({environment:'sandbox',rolloutAvailable:true,liveReady:true,liveCheckout:state.liveCheckout,
    household:state.scope===null?{kind:'none'}:state.scope==='all'?{kind:'all'}:{kind:'household',...household},
    checkout:{testHousehold:state.liveCheckout&&state.scope?'live':'sandbox',everyone:state.liveCheckout&&state.scope==='all'?'live':'sandbox'}});
  const services=[{id:'email',label:'Email sign-in',detail:'Codes and magic links',configured:true},{id:'analytics',label:'Analytics report',detail:'PostHog query key',configured:false}];
  const puts:string[]=[];let refuseOn=false;
  await page.route('**/api/auth/status',route=>route.fulfill({json:{authProvider:'magic',setupRequired:false,user:{id:'admin',email:'admin@example.test',displayName:'Admin',role:'ADMIN',isSuperadmin:true,onboardingComplete:true}}}));
  await page.route('**/api/admin/storage-gift**',route=>route.request().method()==='GET'?route.fulfill({json:{total:0,gifts:[]}}):route.fulfill({json:{accountId:'riley',email:household.email,householdId:household.id,householdName:household.name,baseBytes:0,giftBytes:0,limitBytes:0}}));
  await page.route('**/api/admin/config',route=>{
    if(route.request().method()==='GET')return route.fulfill({json:{entries:[{name:'PADDLE_LIVE_CHECKOUT',kind:'flag',value:state.liveCheckout,description:'',updated_at:1,inUse:true},{name:'NEW_UPLOADER',kind:'flag',value:true,description:'',updated_at:Date.now()-3*86_400_000,inUse:false}],payments:payments(),services}});
    const body=route.request().postDataJSON();puts.push(body.name+'='+body.value);
    if(body.name==='PADDLE_LIVE_CHECKOUT'&&body.value===true&&refuseOn){refuseOn=false;return route.fulfill({status:409,json:{error:'Configure live Paddle credentials and annual prices before enabling live checkout.'}});}
    if(body.name==='PADDLE_LIVE_CHECKOUT')state.liveCheckout=body.value;else state.scope=body.value;
    return route.fulfill({json:{entry:{...body,updated_at:Date.now(),inUse:true}}});
  });
  await page.goto(app.url+'/config');
  const panel=page.getByRole('region',{name:'Payments'});
  await expect(panel).toContainText('Sandbox');await expect(panel).toContainText('Not chosen yet');
  await expect(panel.getByRole('button',{name:'Turn on live checkout'})).toBeDisabled();
  await expect(panel.getByRole('button',{name:'Open to everyone'})).toBeDisabled();
  await panel.getByLabel('Account email in the household').fill(household.email);await panel.getByRole('button',{name:'Choose'}).click();
  await expect(panel).toContainText('Riley’s household · riley@example.test');
  // Turning live checkout on asks first; cancelling changes nothing.
  await panel.getByRole('button',{name:'Turn on live checkout'}).click();
  const dialog=page.getByRole('dialog',{name:'Turn on live checkout?'});
  await expect(dialog).toContainText('Riley’s household’s next checkout will use real payments.');
  await dialog.getByRole('button',{name:'Cancel'}).click();expect(puts).toEqual(['PADDLE_LIVE_TEST_HOUSEHOLD=riley-home']);
  await panel.getByRole('button',{name:'Turn on live checkout'}).click();await dialog.getByRole('button',{name:'Turn on'}).click();
  await expect(panel).toContainText('Live for the test household');
  await expect(panel.getByLabel('Account email in the household')).toHaveCount(0);
  await panel.getByRole('button',{name:'Open to everyone'}).click();
  await page.getByRole('dialog',{name:'Open live checkout to everyone?'}).getByRole('button',{name:'Open to everyone'}).click();
  await expect(panel).toContainText('Live for everyone');
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  await page.screenshot({path:info.outputPath('payments-live.png'),fullPage:true});
  await panel.getByRole('button',{name:'Turn off'}).click();
  await expect(panel).toContainText('Sandbox');
  // From everyone, live checkout can't come back on until one household is chosen again.
  await expect(panel.getByRole('button',{name:'Turn on live checkout'})).toBeDisabled();
  await panel.getByLabel('Account email in the household').fill(household.email);await panel.getByRole('button',{name:'Choose'}).click();
  await expect(panel).toContainText('Riley’s household · riley@example.test');
  // The server has the last word: its refusal shows in the panel and nothing changes.
  refuseOn=true;await panel.getByRole('button',{name:'Turn on live checkout'}).click();await dialog.getByRole('button',{name:'Turn on'}).click();
  await expect(panel.getByRole('alert')).toContainText('Configure live Paddle credentials and annual prices before enabling live checkout.');
  await expect(panel).toContainText('Sandbox');
  const services$=page.getByRole('region',{name:'Service setup'});
  await expect(services$).toContainText('1 of 2 set');await expect(services$.getByRole('listitem').filter({hasText:'Analytics report'})).toContainText('Not set');
  await page.getByText('Other settings',{exact:true}).click();
  const others=page.locator('.config-row');
  await expect(others).toHaveCount(1);await expect(others).toContainText('NEW_UPLOADER');await expect(others).toContainText('Not in use');await expect(others).toContainText('3 days ago');
  await page.locator('.config-create').getByLabel('Name').fill('PADDLE_LIVE_CHECKOUT');await page.locator('.config-create').getByRole('button',{name:'Add setting'}).click();
  await expect(page.getByRole('alert').filter({hasText:'Use the Payments panel for live checkout.'})).toBeVisible();
});
test('live checkout can always be turned off, even when payment status is missing or the Worker left sandbox',async({page,app})=>{
  let liveCheckout=true,withPayments=false;const puts:unknown[]=[];
  await page.route('**/api/auth/status',route=>route.fulfill({json:{authProvider:'magic',setupRequired:false,user:{id:'admin',email:'admin@example.test',displayName:'Admin',role:'ADMIN',isSuperadmin:true,onboardingComplete:true}}}));
  await page.route('**/api/admin/storage-gift**',route=>route.fulfill({json:{total:0,gifts:[]}}));
  await page.route('**/api/admin/config',route=>{
    if(route.request().method()==='GET')return route.fulfill({json:{entries:[{name:'PADDLE_LIVE_CHECKOUT',kind:'flag',value:liveCheckout,description:'',updated_at:1,inUse:true}],
      ...(withPayments?{payments:{environment:'live',rolloutAvailable:false,liveReady:false,liveCheckout,household:{kind:'all'},checkout:{testHousehold:null,everyone:'live'}}}:{})}});
    const body=route.request().postDataJSON();puts.push(body);liveCheckout=body.value;
    return route.fulfill({json:{entry:{...body,updated_at:Date.now(),inUse:true}}});
  });
  await page.goto(app.url+'/config');
  // Without payment status, the setting falls back to Other settings with its own switch.
  await expect(page.getByRole('status').filter({hasText:'Payment status couldn’t load.'})).toBeVisible();
  await page.getByText('Other settings',{exact:true}).click();
  const row=page.locator('.config-row').filter({hasText:'PADDLE_LIVE_CHECKOUT'});
  await expect(row).toContainText('In use');await row.getByRole('switch').uncheck();
  await expect(row).toContainText('Off');expect(puts).toEqual([{name:'PADDLE_LIVE_CHECKOUT',kind:'flag',value:false,description:''}]);
  // On a Worker that is no longer in sandbox, a leftover live checkout still has a Turn off.
  liveCheckout=true;withPayments=true;await page.reload();
  const panel=page.getByRole('region',{name:'Payments'});
  await expect(panel).toContainText('Live Paddle');
  await panel.getByRole('button',{name:'Turn off'}).click();
  await expect(panel.getByRole('status')).toContainText('Live checkout is off.');
  expect(puts.at(-1)).toMatchObject({name:'PADDLE_LIVE_CHECKOUT',value:false});
});
test('payments changes keep saved descriptions and unsaved variable edits, and a failed refresh still reports the save',async({page,app})=>{
  let scope:string|null=null,failNextGet=false;const bodies:any[]=[];
  await page.route('**/api/auth/status',route=>route.fulfill({json:{authProvider:'magic',setupRequired:false,user:{id:'admin',email:'admin@example.test',displayName:'Admin',role:'ADMIN',isSuperadmin:true,onboardingComplete:true}}}));
  await page.route('**/api/admin/storage-gift**',route=>route.request().method()==='GET'?route.fulfill({json:{total:0,gifts:[]}}):route.fulfill({json:{accountId:'r',email:'riley@example.test',householdId:'riley-home',householdName:'Riley’s household',baseBytes:0,giftBytes:0,limitBytes:0}}));
  await page.route('**/api/admin/config',route=>{
    if(route.request().method()==='GET'){
      if(failNextGet){failNextGet=false;return route.fulfill({status:503,json:{error:'Try again shortly.'}});}
      const entries=[{name:'PUBLIC_LABEL',kind:'variable',value:'Hello',description:'',updated_at:1,inUse:false},...(scope?[{name:'PADDLE_LIVE_TEST_HOUSEHOLD',kind:'variable',value:scope,description:'Ticket 42',updated_at:1,inUse:true}]:[])];
      return route.fulfill({json:{entries,payments:{environment:'sandbox',rolloutAvailable:true,liveReady:true,liveCheckout:false,household:scope?{kind:'household',id:scope,name:'Riley’s household',email:'riley@example.test'}:{kind:'none'},checkout:{testHousehold:'sandbox',everyone:'sandbox'}}}});
    }
    const body=route.request().postDataJSON();bodies.push(body);scope=body.value;
    return route.fulfill({json:{entry:{...body,updated_at:Date.now(),inUse:true}}});
  });
  await page.goto(app.url+'/config');
  await page.getByText('Other settings',{exact:true}).click();
  const draft=page.getByRole('textbox',{name:'PUBLIC_LABEL'});await draft.fill('Unsaved draft');
  const panel=page.getByRole('region',{name:'Payments'}),choose=async()=>{await panel.getByLabel('Account email in the household').fill('riley@example.test');await panel.getByRole('button',{name:'Choose'}).click();};
  await choose();await expect(panel.getByRole('status')).toHaveText('Test household saved.');
  await expect(draft).toHaveValue('Unsaved draft');
  expect(bodies[0]).toMatchObject({name:'PADDLE_LIVE_TEST_HOUSEHOLD',value:'riley-home',description:'Household that tries live checkout first'});
  // Once saved, the setting's own description is kept.
  await choose();await expect(panel.getByRole('status')).toHaveText('Test household saved.');
  expect(bodies[1]).toMatchObject({description:'Ticket 42'});
  // A refresh that fails after a successful save says so instead of reporting a failure.
  failNextGet=true;await choose();
  await expect(panel.getByRole('status')).toContainText('Test household saved. The panel couldn’t refresh');
  await expect(panel.getByRole('alert')).toHaveCount(0);
});
test('superadmin changes a household’s space from its Storage account card, with a reason to reduce it',async({page,app},info)=>{
  const GB=1024**3,friend={email:'riley@example.test',accountId:'riley',householdId:'riley-home',householdName:'Riley’s household',baseBytes:10*GB,usedBytes:12*GB};
  let gift=0,lastChange:any=null,conflict=false,gone=false;const puts:any[]=[];
  const summary={users:3,managedOnly:1,ownOnly:0,both:0,none:2,managedBytes:3*GB,ownBytes:0,albumContributionBytes:0,files:12,disabled:1,trashBytes:0};
  const users=()=>[
    {id:'riley',email:friend.email,displayName:'Riley',disabled:false,managedBytes:3*GB,ownBytes:0,albumContributionBytes:0,files:12,trashBytes:0,lastUpload:Date.now(),household:{plan:'free',managedBytes:3*GB,limitBytes:10*GB+gift,giftBytes:gift,recovering:false}},
    {id:'new',email:'new@example.test',displayName:'New member',disabled:false,managedBytes:0,ownBytes:0,albumContributionBytes:0,files:0,trashBytes:0,lastUpload:null,household:null},
    {id:'old',email:'old@example.test',displayName:'Old',disabled:true,managedBytes:0,ownBytes:0,albumContributionBytes:0,files:0,trashBytes:0,lastUpload:null,household:null},
  ];
  await page.route('**/api/auth/status',route=>route.fulfill({json:{authProvider:'magic',setupRequired:false,user:{id:'admin',email:'admin@example.test',displayName:'Admin',role:'ADMIN',isSuperadmin:true,onboardingComplete:true}}}));
  await page.route('**/api/admin/config',route=>route.fulfill({json:{entries:[]}}));
  await page.route('**/api/admin/storage',route=>route.fulfill({json:{summary,users:users(),byoByProvider:[],generated:Date.now()}}));
  await page.route('**/api/admin/storage-gift**',route=>{
    const method=route.request().method();
    if(method==='GET')return route.fulfill({json:{total:gift?1:0,gifts:gift?[{householdId:friend.householdId,householdName:friend.householdName,email:friend.email,giftBytes:gift,baseBytes:friend.baseBytes,limitBytes:friend.baseBytes+gift,updated:Date.now()}]:[]}});
    const body=route.request().postDataJSON();
    if(body.email!==friend.email||gone&&method==='POST')return route.fulfill({status:404,json:{error:'No active account has that email address.'}});
    if(method==='PUT'){
      if(gone)return route.fulfill({status:409,json:{error:'The account changed. Open it again to see its current space.'}});
      puts.push(body);expect(body).toMatchObject({accountId:friend.accountId,householdId:friend.householdId,previousGiftBytes:gift});
      if(conflict){conflict=false;gift=2*GB;return route.fulfill({status:409,json:{error:'The extra space changed since you opened it. Check the current amount and try again.'}});}
      lastChange={previousBytes:gift,bytes:body.giftGB*GB,note:body.note??null,changed:Date.now()};gift=body.giftGB*GB;
    }
    return route.fulfill({json:{...friend,giftBytes:gift,limitBytes:friend.baseBytes+gift,lastChange}});
  });
  await page.goto(app.url+'/config');
  await expect(page.getByRole('region',{name:'Storage gifts'})).toHaveCount(0);
  await page.getByRole('button',{name:'Storage',exact:true}).click();
  await expect(page.getByText('No household has extra space yet.')).toBeVisible();
  const accounts=page.getByRole('list',{name:'Storage by account'}).getByRole('listitem'),riley=accounts.filter({hasText:'riley@example.test'});
  await expect(accounts.filter({hasText:'old@example.test'}).getByRole('button',{name:/Change space/})).toHaveCount(0);
  await riley.getByRole('button',{name:'Change space for Riley'}).click();
  let editor=riley.getByRole('group',{name:'Change space for Riley'}),amount=editor.getByRole('spinbutton');
  await expect(editor).toContainText('10 GB plan + 0 GB extra · 12 GB used');await expect(editor).toContainText('Applies to everyone in Riley’s household.');
  await expect(amount).toBeFocused();await expect(editor.getByRole('button',{name:'Review change'})).toBeDisabled();
  await editor.getByRole('button',{name:'1 GB more'}).click();await expect(amount).toHaveValue('1');await amount.fill('25');
  await expect(editor).toContainText('New total 35 GB (+25 GB)');
  await editor.getByRole('button',{name:'Review change'}).click();
  let dialog=page.getByRole('alertdialog',{name:'Give Riley’s household 25 GB more?'});
  await expect(dialog).toContainText('Managed space goes from 10 GB to 35 GB');await expect(dialog.getByRole('textbox',{name:'Reason'})).toHaveCount(0);
  await page.screenshot({path:info.outputPath('space-increase.png')});
  await dialog.getByRole('button',{name:'Add space'}).click();
  await expect(riley.getByRole('status')).toHaveText('Saved. Riley’s household now has 35 GB of managed space.');expect(puts.at(-1)).not.toHaveProperty('note');
  await expect(riley.getByRole('button',{name:'Change space for Riley'})).toBeFocused();
  await expect(riley).toContainText('25 GB extra');
  const extra=page.getByRole('list',{name:'Households with extra space'});await expect(extra).toContainText('Riley’s household');await expect(extra).toContainText('+25 GB');
  // Reducing from the extra-space list needs a reason, which is saved and shown next time.
  await extra.getByRole('button',{name:'Change space for Riley’s household'}).click();
  editor=extra.getByRole('group',{name:'Change space for Riley’s household'});amount=editor.getByRole('spinbutton');
  await expect(amount).toHaveValue('25');await amount.fill('1');await expect(editor).toContainText('That is less than the 12 GB this household uses.');await expect(editor.getByRole('button',{name:'Review change'})).toBeDisabled();
  await amount.fill('5');await expect(editor).toContainText('New total 15 GB (−20 GB)');await editor.getByRole('button',{name:'Review change'}).click();
  dialog=page.getByRole('alertdialog',{name:'Reduce Riley’s household by 20 GB?'});const reduce=dialog.getByRole('button',{name:'Reduce space'});
  await expect(reduce).toBeDisabled();await dialog.getByRole('textbox',{name:'Reason'}).fill('Trial ended');await expect(reduce).toBeEnabled();
  await page.setViewportSize({width:390,height:844});await page.screenshot({path:info.outputPath('space-reduce-mobile.png')});
  await reduce.click();await expect(extra.getByRole('status')).toHaveText('Saved. Riley’s household now has 15 GB of managed space.');expect(puts.at(-1)).toMatchObject({giftGB:5,note:'Trial ended'});
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  // A change made elsewhere first: the editor reloads the current amount and says why.
  await riley.getByRole('button',{name:'Change space for Riley'}).click();editor=riley.getByRole('group',{name:'Change space for Riley'});
  await expect(editor).toContainText('Last changed');await expect(editor).toContainText('Reason: Trial ended');
  conflict=true;await editor.getByRole('spinbutton').fill('9');await editor.getByRole('button',{name:'Review change'}).click();await page.getByRole('alertdialog').getByRole('button',{name:'Add space'}).click();
  await expect(editor.getByRole('alert')).toContainText('The extra space changed since you opened it.');await expect(editor.getByRole('spinbutton')).toHaveValue('2');
  // An account whose household the report did not resolve still opens from a fresh lookup.
  await editor.getByRole('button',{name:'Cancel'}).click();await accounts.filter({hasText:'new@example.test'}).getByRole('button',{name:'Change space for New member'}).click();
  await expect(accounts.filter({hasText:'new@example.test'}).getByRole('alert')).toContainText('No active account has that email address.');
  // Taking all extra space away removes the household from the list; the saved message stays, under the heading, with focus.
  friend.usedBytes=3*GB;await extra.getByRole('button',{name:'Change space for Riley’s household'}).click();editor=extra.getByRole('group',{name:'Change space for Riley’s household'});
  await editor.getByRole('spinbutton').fill('0');await editor.getByRole('button',{name:'Review change'}).click();dialog=page.getByRole('alertdialog');await dialog.getByRole('textbox',{name:'Reason'}).fill('Gift ended');await dialog.getByRole('button',{name:'Reduce space'}).click();
  const saved=page.getByRole('status').filter({hasText:'Saved. Riley’s household now has 10 GB of managed space.'});await expect(saved).toBeVisible();await expect(saved).toBeFocused();
  await expect(page.getByText('No household has extra space yet.')).toBeVisible();
  // A change refused because the account went away, and a fresh lookup that fails too: the stale values go and the reason shows.
  await riley.getByRole('button',{name:'Change space for Riley'}).click();editor=riley.getByRole('group',{name:'Change space for Riley'});await editor.getByRole('spinbutton').fill('4');
  gone=true;await editor.getByRole('button',{name:'Review change'}).click();await page.getByRole('alertdialog').getByRole('button',{name:'Add space'}).click();
  await expect(editor.getByRole('alert')).toContainText('No active account has that email address.');await expect(editor.getByRole('spinbutton')).toHaveCount(0);await expect(editor.getByRole('button',{name:'Try again'})).toBeVisible();
});

test('superadmin configuration page manages flags and variables and hides from other accounts',async({page,app},testInfo)=>{
  let superadmin=true,entries:{name:string;kind:'flag'|'variable';value:boolean|string;description:string;updated_at:number}[]=[];
  await page.route('**/api/auth/status',route=>route.fulfill({json:{authProvider:'magic',setupRequired:false,user:{id:'admin',email:'admin@example.test',displayName:'Admin',username:null,avatarVersion:0,role:'ADMIN',mustChangePassword:false,onboardingComplete:true,isSuperadmin:superadmin}}}));
  await page.route('**/api/admin/config',route=>{
    const method=route.request().method();
    if(method==='GET')return route.fulfill({json:{entries}});
    const body=route.request().postDataJSON();
    if(method==='DELETE'){entries=entries.filter(entry=>entry.name!==body.name);return route.fulfill({json:{ok:true}});}
    const entry={name:body.name,kind:body.kind,value:body.value,description:body.description,updated_at:Date.now()};
    entries=[...entries.filter(item=>item.name!==entry.name),entry];return route.fulfill({json:{entry}});
  });
  const period={sites:[{host:'openbacky.com',visitors:3,pageviews:8},{host:'app.openbacky.com',visitors:1,pageviews:7}],clicks:2,signups:2,activated:1,eligible:2,retained:1,failed:2,affected:1,retried:null};
  const database={current:{signups:2,activated:1,members:0},previous:{signups:1,activated:0,members:0},weeks:[0,0,0,0,0,0,0,0,0,0,1,2]};
  await page.route(url=>url.pathname==='/api/admin/analytics',route=>route.fulfill({json:{connected:true,days:7,generated:Date.now(),current:period,previous:{...period,activated:0},sources:[{name:'newsletter',current:8,previous:0}],database}}));
  await page.goto(app.url+'/config');
  await expect(page.getByRole('heading',{name:'Admin',exact:true})).toBeVisible();
  await page.getByRole('button',{name:'Analytics',exact:true}).click();
  await expect(page.getByRole('region',{name:'From visit to first backup'})).toContainText('50% of signups · prior 0%');
  await expect(page.getByRole('listitem').filter({hasText:'Uploads saved by a retry'})).toContainText('Prior not recorded');
  await page.screenshot({path:testInfo.outputPath('admin-traffic.png')});
  await page.setViewportSize({width:390,height:844});
  await expect(page.getByRole('region',{name:'Analytics'})).toBeVisible();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  await page.screenshot({path:testInfo.outputPath('analytics-mobile.png')});
  await page.setViewportSize({width:1280,height:720});
  await page.getByRole('button',{name:'Configuration',exact:true}).click();
  await page.getByText('Other settings',{exact:true}).click();
  const create=page.locator('.config-create');
  await create.getByLabel('Name').fill('TEST_FEATURE');
  await create.getByLabel('Enabled').check();
  await create.getByRole('button',{name:'Add setting'}).click();
  await expect(page.locator('.config-row').filter({hasText:'TEST_FEATURE'})).toContainText('On');
  await page.locator('.config-row').filter({hasText:'TEST_FEATURE'}).getByRole('switch').uncheck();
  await expect(page.locator('.config-row').filter({hasText:'TEST_FEATURE'})).toContainText('Off');
  await create.getByLabel('Type').selectOption('variable');
  await create.getByLabel('Name').fill('PUBLIC_LABEL');
  await create.getByLabel('Value').fill('Hello');
  await create.getByRole('button',{name:'Add setting'}).click();
  await expect(page.getByRole('textbox',{name:'PUBLIC_LABEL'})).toHaveValue('Hello');
  await page.evaluate(()=>window.scrollTo(0,0));
  await page.screenshot({path:testInfo.outputPath('config-desktop.png')});
  await page.setViewportSize({width:390,height:844});
  await page.evaluate(()=>window.scrollTo(0,0));
  await page.screenshot({path:testInfo.outputPath('config-mobile.png')});
  superadmin=false;await page.reload();
  await expect(page).toHaveURL(/\/library$/);
  await expect(page.getByRole('button',{name:'Admin',exact:true})).toHaveCount(0);
});

test('hosted entry serves sign-in and new accounts from one screen',async({page,app},testInfo)=>{
  await page.route('**/api/auth/status',route=>route.fulfill({json:{authProvider:'magic',signupEnabled:true,setupRequired:false,user:null}}));
  await page.route('**/api/auth/code',route=>route.fulfill({status:202,json:{ok:true,challenge:'C'.repeat(43),expiresIn:600,resendAfter:60}}));
  await page.goto(app.url+'/login');
  await expect(page.getByRole('heading',{name:'Welcome to openBacky'})).toBeVisible();
  await expect(page.getByRole('button',{name:'Continue with email'})).toBeVisible();
  await expect(page.getByText('New here? The same code creates your space.')).toBeVisible();
  await expect(page.getByRole('link',{name:'Terms of Service'})).toHaveAttribute('href','https://openbacky.com/terms/?from=app');
  await expect(page.getByRole('link',{name:'Privacy Policy'})).toHaveAttribute('href','https://openbacky.com/privacy/?from=app');
  await expect(page.getByRole('button',{name:'Create an account'})).toHaveCount(0);
  await expect(page.locator('.auth-card .auth-icon, .auth-foot, .security-note')).toHaveCount(0);
  await page.screenshot({path:testInfo.outputPath('login-desktop.png')});
  await page.setViewportSize({width:390,height:844});
  // Phones keep one calm column: the art panel is wide-screen only, and nothing scrolls sideways.
  await expect(page.locator('.auth-art')).toBeHidden();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  await page.screenshot({path:testInfo.outputPath('login-mobile.png')});
  // Older links to /signup land on the same single entry.
  await page.goto(app.url+'/signup');await expect(page).toHaveURL(/\/signup$/);
  await expect(page.getByRole('heading',{name:'Welcome to openBacky'})).toBeVisible();
  await page.getByLabel('Email').fill('person@example.test');
  await page.getByRole('button',{name:'Continue with email'}).click();
  await expect(page.getByRole('heading',{name:'Check your email',exact:true})).toBeVisible();
  await expect(page.getByRole('status')).toContainText('We sent a message to person@example.test. It has your code, or tells you what to do next.');
  await expect(page.getByText('If this address')).toHaveCount(0);
});

test('a likely email-domain typo is offered once before sending, and nothing is sent until the person continues',async({page,app})=>{
  const sent:any[]=[];
  await page.route('**/api/auth/status',route=>route.fulfill({json:{authProvider:'magic',signupEnabled:true,setupRequired:false,user:null}}));
  await page.route('**/api/auth/code',route=>{sent.push(route.request().postDataJSON());return route.fulfill({status:202,json:{ok:true,challenge:'C'.repeat(43),expiresIn:600,resendAfter:60}});});
  await page.goto(app.url+'/login');
  await page.getByLabel('Email').fill('alex@gmial.com');
  await expect(page.getByText('Did you mean')).toHaveCount(0);
  await page.getByRole('button',{name:'Continue with email'}).click();
  await expect(page.getByRole('status')).toContainText('Did you mean alex@gmail.com?');expect(sent).toHaveLength(0);
  await expect(page.getByLabel('Email')).toHaveValue('alex@gmial.com');
  await page.getByRole('button',{name:'Use this address'}).click();await expect(page.getByLabel('Email')).toHaveValue('alex@gmail.com');
  await page.getByRole('button',{name:'Continue with email'}).click();
  await expect(page.getByRole('heading',{name:'Check your email',exact:true})).toBeVisible();expect(sent.map(body=>body.email)).toEqual(['alex@gmail.com']);
  // Ignoring the hint, by Enter this time, still sends to the address as typed on the second try.
  await page.getByRole('button',{name:'Use another email',exact:true}).click();
  await page.getByLabel('Email').fill('sam@yaho.com');await page.getByLabel('Email').blur();
  await expect(page.getByText('Did you mean')).toHaveCount(0);
  await page.getByLabel('Email').press('Enter');
  await expect(page.getByRole('status')).toContainText('Did you mean sam@yahoo.com?');expect(sent).toHaveLength(1);
  await expect(page.getByLabel('Email')).toHaveValue('sam@yaho.com');
  await page.getByLabel('Email').press('Enter');
  await expect(page.getByRole('heading',{name:'Check your email',exact:true})).toBeVisible();expect(sent.map(body=>body.email)).toEqual(['alex@gmail.com','sam@yaho.com']);
});

test('a hidden Turnstile check runs only when a code is sent, and a failed check still sends',async({page,app})=>{
  await page.clock.install();
  const sent:any[]=[];
  await page.route('**/api/auth/status',route=>route.fulfill({json:{authProvider:'magic',signupEnabled:true,setupRequired:false,user:null,turnstileSiteKey:'1x00000000000000000000BB'}}));
  await page.route('**/api/auth/code',route=>{sent.push(route.request().postDataJSON());return route.fulfill({status:202,json:{ok:true,challenge:'C'.repeat(43),expiresIn:600,resendAfter:60}});});
  await page.route('https://challenges.cloudflare.com/**',route=>route.abort());
  await page.addInitScript(()=>{const w=window as any;w.turnstileCalls=[];let options:any,count=0;w.turnstileFail=false;
    w.turnstile={render(_holder:HTMLElement,value:any){options=value;w.turnstileCalls.push(['render',value.sitekey,value.action,value.execution]);return 'widget';},
      reset(){w.turnstileCalls.push(['reset']);},remove(){},
      execute(){w.turnstileCalls.push(['execute']);setTimeout(()=>w.turnstileFail?options['error-callback']():options.callback(`token-${++count}`),0);}};});
  await page.goto(app.url+'/login');
  await page.getByLabel('Email').fill('alex@gmial.com');await page.getByRole('button',{name:'Continue with email'}).click();
  await expect(page.getByRole('status')).toContainText('Did you mean alex@gmail.com?');
  expect(await page.evaluate(()=>(window as any).turnstileCalls)).toEqual([]);expect(sent).toHaveLength(0);
  await page.getByRole('button',{name:'Use this address'}).click();await page.getByRole('button',{name:'Continue with email'}).click();
  await expect(page.getByRole('heading',{name:'Check your email',exact:true})).toBeVisible();
  expect(sent.map(body=>body.turnstile)).toEqual(['token-1']);
  await page.clock.fastForward(61000);await page.getByRole('button',{name:'Send a new code',exact:true}).click();
  await expect.poll(()=>sent.length).toBe(2);expect(sent[1].turnstile).toBe('token-2');
  expect(await page.evaluate(()=>(window as any).turnstileCalls)).toEqual([['render','1x00000000000000000000BB','email-code','execute'],['execute'],['reset'],['execute']]);
  // A blocked or failing check never stops sign-in: the request goes without a token.
  await page.evaluate(()=>{(window as any).turnstileFail=true;});
  await page.clock.fastForward(61000);await page.getByRole('button',{name:'Send a new code',exact:true}).click();
  await expect.poll(()=>sent.length).toBe(3);expect(sent[2]).not.toHaveProperty('turnstile');expect(sent[2].email).toBe('alex@gmail.com');
});

test('after a minute without a code, the check-email screen offers the usual fixes and Google',async({page,app})=>{
  await page.clock.install();
  await page.route('**/api/auth/status',route=>route.fulfill({json:{authProvider:'magic',signupEnabled:true,setupRequired:false,user:null}}));
  await page.route('**/api/auth/google/status',route=>route.fulfill({json:{clientId:'123-test.apps.googleusercontent.com'}}));
  await page.route('**/api/auth/google/challenge',route=>route.fulfill({json:{nonce:'N'.repeat(43)}}));
  await page.route('**/api/auth/code',route=>route.fulfill({status:202,json:{ok:true,challenge:'C'.repeat(43),expiresIn:600,resendAfter:60}}));
  await page.addInitScript(()=>{(window as any).google={accounts:{id:{initialize(){},renderButton(holder:HTMLElement){const b=document.createElement('button');b.textContent='Continue with Google';holder.append(b);}}}};});
  await page.goto(app.url+'/login');await page.getByLabel('Email').fill('person@example.test');
  await page.getByRole('button',{name:'Continue with email'}).click();
  await expect(page.getByRole('heading',{name:'Check your email',exact:true})).toBeVisible();
  await expect(page.getByText('Nothing yet?')).toHaveCount(0);await expect(page.getByRole('button',{name:'Continue with Google'})).toHaveCount(0);
  await page.clock.fastForward(61000);
  await expect(page.getByText('Nothing yet?')).toBeVisible();
  await expect(page.getByRole('button',{name:'Send a new code',exact:true})).toBeEnabled();
  await expect(page.getByRole('button',{name:'Continue with Google'})).toBeVisible();
  await expect(page.getByRole('button',{name:'Use another email',exact:true})).toBeVisible();
});

test('adaptive video plays segments without adding video bytes to persistent preview storage',async({page,app},testInfo)=>{
  test.skip(!['chromium','webkit'].includes(testInfo.project.name),'H.264 playback is verified in Chromium and WebKit; physical WebView remains a device gate.');
  await setup(page,app);
  const directory=mkdtempSync(join(tmpdir(),'openbacky-hls-browser-'));
  let id:string;
  try{
    const file=join(directory,'video.mp4');execFileSync('ffmpeg',['-hide_banner','-loglevel','error','-f','lavfi','-i','color=c=blue:s=1920x1080:d=20','-c:v','libx264','-pix_fmt','yuv420p','-y',file]);
    const uploaded=await page.request.put(app.url+'/api/upload?name=adaptive-browser.mp4',{headers:{'X-Openbacky':'1','X-Upload-Id':randomUUID(),'Content-Type':'video/mp4'},data:readFileSync(file)});expect(uploaded.status()).toBe(201);id=(await uploaded.json()).entry.id;
  }finally{rmSync(directory,{recursive:true,force:true});}
  await expect.poll(async()=>{const response=await page.request.get(app.url+'/api/entries/'+id+'/playback?adaptive=1');return(await response.json()).type;},{timeout:20000}).toBe('hls');
  const original=await(await page.request.get(app.url+'/api/entries/'+id+'/playback')).json();let playbackChecks=0;
  await page.route('**/api/entries/'+id+'/playback?adaptive=1',route=>++playbackChecks===1?route.fulfill({json:{...original,type:'original',status:'pending'}}):route.continue());
  await page.reload();await page.getByRole('button',{name:'Preview adaptive-browser.mp4',exact:true}).click();
  const video=page.locator('video'),player=page.locator('.custom-video');await expect(player).toBeVisible();
  await player.getByRole('button',{name:'Play video',exact:true}).click();
  await expect.poll(()=>video.evaluate(node=>(node as HTMLVideoElement).currentTime)).toBeGreaterThan(.5);
  await player.getByRole('button',{name:'Pause video',exact:true}).click();
  await expect(page.getByText('Preparing adaptive playback')).toHaveCount(0);
  await expect.poll(()=>playbackChecks,{timeout:12000}).toBeGreaterThanOrEqual(2);
  await expect(page.getByText('480p')).toHaveCount(0);
  const settings=page.getByRole('button',{name:'Playback settings'});await expect(settings).toBeVisible();
  await expect.poll(()=>video.evaluate(node=>(node as HTMLVideoElement).paused)).toBe(true);
  await expect.poll(()=>video.evaluate(node=>(node as HTMLVideoElement).currentTime)).toBeGreaterThan(.4);
  await settings.click();const quality=page.getByRole('group',{name:'Playback quality'});
  await expect(quality.getByRole('button')).toHaveText([/^Auto/,/^1080p/,/^720p/,/^Original file/]);
  await page.keyboard.press('Escape');await expect(settings).toHaveAttribute('aria-expanded','false');await expect(page.getByRole('dialog',{name:'adaptive-browser.mp4'})).toBeVisible();
  await settings.click();
  await quality.getByRole('button',{name:'720p'}).click();
  await expect(settings).toContainText('720p');
  await player.getByRole('button',{name:'Play video',exact:true}).click();
  await expect.poll(()=>video.evaluate(node=>(node as HTMLVideoElement).videoHeight)).toBe(720);
  await expect.poll(()=>video.evaluate(node=>(node as HTMLVideoElement).paused)).toBe(false);
  await expect(settings).toHaveAttribute('aria-expanded','false');
  await settings.click();await quality.getByRole('button',{name:'1080p'}).click();
  await expect(settings).toContainText('1080p');
  await expect.poll(()=>video.evaluate(node=>(node as HTMLVideoElement).videoHeight)).toBe(1080);
  await expect.poll(()=>video.evaluate(node=>(node as HTMLVideoElement).paused)).toBe(false);
  await player.getByRole('button',{name:'Pause video',exact:true}).click();
  await settings.click();await expect(settings).toHaveAttribute('aria-expanded','true');await quality.getByRole('button',{name:'Auto'}).click();
  await expect(settings).toContainText('Auto');
  await expect.poll(()=>video.evaluate(node=>(node as HTMLVideoElement).readyState)).toBeGreaterThanOrEqual(2);
  await expect.poll(()=>video.evaluate(node=>(node as HTMLVideoElement).paused)).toBe(true);
  await expect(page.locator('media-player')).toHaveCount(0);
  const resumedFrom=await video.evaluate(node=>(node as HTMLVideoElement).currentTime);
  await video.evaluate(node=>{const media=node as HTMLVideoElement;media.muted=true;return media.play();});
  await expect.poll(()=>video.evaluate(node=>(node as HTMLVideoElement).currentTime)).toBeGreaterThan(resumedFrom+.2);
  await expect.poll(()=>video.evaluate(node=>(node as HTMLVideoElement).readyState)).toBeGreaterThanOrEqual(2);
  await expect(page.getByRole('button',{name:'Close preview'})).toBeVisible();
  await page.setViewportSize({width:844,height:390});
  await page.evaluate(()=>{document.documentElement.style.setProperty('--safe-area-inset-top','0px');document.documentElement.style.setProperty('--safe-area-inset-bottom','34px');});
  await expect(page.getByRole('button',{name:'Close preview'})).toBeVisible();
  const videoBox=(await video.boundingBox())!;expect(videoBox.width).toBeLessThanOrEqual(844);expect(videoBox.y+videoBox.height).toBeLessThanOrEqual(390);
  const actionsBox=(await page.getByRole('group',{name:'Video actions'}).boundingBox())!;expect(actionsBox.y+actionsBox.height).toBeLessThanOrEqual(390);
  await page.setViewportSize({width:390,height:844});
  const portraitVideo=(await video.boundingBox())!;// The glass control bar floats over a black stage that the video fills (phone feedback), so it stays within the screen.
  expect(portraitVideo.width).toBeCloseTo(390,0);expect(portraitVideo.height).toBeLessThanOrEqual(844);
  const rail=(await player.getByRole('group',{name:'Video controls'}).boundingBox())!;
  expect(rail.y+rail.height).toBeLessThanOrEqual(844-34);
  await expect(page.getByRole('link',{name:'Original',exact:true})).toHaveCount(0);
  await page.getByRole('button',{name:'Download options',exact:true}).click();
  await expect(page.getByRole('group',{name:'Download quality'}).getByRole('link',{name:'Original',exact:true})).toBeVisible();
  const cachedTypes=await page.evaluate(async()=>{const types:string[]=[];for(const name of await caches.keys())if(name.startsWith('openbacky-previews-')){const cache=await caches.open(name);for(const key of await cache.keys())types.push((await cache.match(key))!.headers.get('content-type')!);}return types;});
  expect(cachedTypes.every(type=>type==='image/webp')).toBe(true);
});

test('portrait video uses its generated poster and fits the mobile viewer',async({page,app},testInfo)=>{
  test.skip(testInfo.project.name!=='chromium','Video geometry is checked in Chromium; physical Android WebView remains a device gate.');
  await page.setViewportSize({width:390,height:844});
  await setup(page,app);
  const image=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=','base64');
  const uploadImage=async(name:string)=>{
    const response=await page.request.put(app.url+'/api/upload?name='+name,{headers:{'X-Openbacky':'1','X-Upload-Id':randomUUID(),'Content-Type':'image/png'},data:image});
    expect(response.status()).toBe(201);
    return (await response.json()).entry.id as string;
  };
  const beforeId=await uploadImage('before-video.png');
  const directory=mkdtempSync(join(tmpdir(),'openbacky-portrait-browser-'));
  let id:string;
  try{
    const file=join(directory,'portrait.mp4');
    execFileSync('ffmpeg',['-hide_banner','-loglevel','error','-f','lavfi','-i','color=c=orange:s=240x426:d=4','-c:v','libx264','-pix_fmt','yuv420p','-y',file]);
    const uploaded=await page.request.put(app.url+'/api/upload?name=portrait.mp4',{headers:{'X-Openbacky':'1','X-Upload-Id':randomUUID(),'Content-Type':'video/mp4'},data:readFileSync(file)});
    expect(uploaded.status()).toBe(201);id=(await uploaded.json()).entry.id;
  }finally{rmSync(directory,{recursive:true,force:true});}
  const afterId=await uploadImage('after-video.png');
  await expect.poll(async()=> (await page.request.get(app.url+'/api/entries/'+id+'/thumbnail?variant=viewer')).status(),{timeout:20000}).toBe(200);
  await page.route('**/api/entries/'+id+'/playback?adaptive=1',route=>route.fulfill({json:{url:'/api/entries/'+id+'/stream',type:'original'}}));
  await page.reload();
  await expect(page.locator('.media-card .media-preview')).toHaveCount(3);
  const order=await page.locator('.media-card .media-preview').evaluateAll(nodes=>nodes.map(node=>node.getAttribute('aria-label')!.replace(/^Preview /,'')));
  const index=order.indexOf('portrait.mp4');expect(index).toBeGreaterThan(0);expect(index).toBeLessThan(order.length-1);
  await page.getByRole('button',{name:'Preview portrait.mp4',exact:true}).click();
  const player=page.locator('.custom-video');
  await expect.poll(()=>player.locator('video').evaluate(node=>(node as HTMLVideoElement).poster)).toMatch(/^blob:/);
  await expect(page.locator('.video-poster img')).toBeVisible();
  await expect(page.getByRole('button',{name:'Play video'})).toBeVisible();
  await expect(player.locator('video')).toHaveCSS('opacity','0');
  await expect(player.getByRole('button',{name:'Play video',exact:true})).toHaveCount(1);
  const box=await player.boundingBox();
  expect(box!.height).toBeGreaterThan(box!.width*1.5);
  expect(box!.height).toBeLessThanOrEqual(844);
  expect(box!.width).toBeCloseTo(390,0);
  await expect(page.getByRole('button',{name:'More actions',exact:true})).toBeVisible();
  await expect(page.getByRole('dialog',{name:'More'})).toBeHidden();
  const session=await page.context().newCDPSession(page);
  const swipe=async(direction:-1|1)=>{
    await expect(page.locator('.video-stage')).toBeVisible();const bounds=(await page.locator('.video-stage').boundingBox())!;
    const y=bounds.y+bounds.height/2,start=bounds.x+bounds.width*(direction<0?.8:.2),end=bounds.x+bounds.width*(direction<0?.2:.8);
    await session.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:start,y,id:1}]});
    await session.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:end,y,id:1}]});
    await session.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
  };
  await swipe(-1);
  await expect(page.locator('#media-title')).toHaveText(order[index+1]);
  await page.keyboard.press('ArrowLeft');
  await expect(page.locator('#media-title')).toHaveText('portrait.mp4');
  await swipe(1);
  await expect(page.locator('#media-title')).toHaveText(order[index-1]);
  await page.keyboard.press('ArrowRight');
  await expect(page.locator('#media-title')).toHaveText('portrait.mp4');
  await expect(page.getByRole('button',{name:'Play video'})).toBeVisible();
  await page.evaluate(()=>{(window as any).__videoStarted=false;document.querySelector('.custom-video video')?.addEventListener('playing',()=>{(window as any).__videoStarted=true;},{once:true});});
  await page.getByRole('button',{name:'Play video'}).click();
  await expect.poll(()=>page.evaluate(()=>(window as any).__videoStarted)).toBe(true);
  await expect(player.locator('video')).toHaveCSS('opacity','1');
  await page.getByRole('button',{name:'Close preview'}).click();
  const created=await page.request.post(app.url+'/api/albums',{headers:{'X-Openbacky':'1'},data:{title:'Video gestures'}});
  expect(created.status()).toBe(201);const album=(await created.json()).album;
  for(const entryId of [beforeId,id,afterId])expect((await page.request.post(app.url+'/api/albums/'+album.id+'/items',{headers:{'X-Openbacky':'1'},data:{entryId}})).status()).toBe(201);
  await page.setViewportSize({width:1100,height:800});
  await page.goto(app.url+'/albums/'+album.id);
  await expect(page.locator('.album-media .media-preview')).toHaveCount(3);
  const albumOrder=await page.locator('.album-media .media-preview').evaluateAll(nodes=>nodes.map(node=>node.getAttribute('aria-label')!.replace(/^Preview /,'')));
  const albumIndex=albumOrder.indexOf('portrait.mp4');expect(albumIndex).toBeGreaterThan(0);expect(albumIndex).toBeLessThan(albumOrder.length-1);
  await page.getByRole('button',{name:'Preview portrait.mp4',exact:true}).click();
  await expect(page.getByRole('navigation',{name:'Album photos'})).toHaveCount(0);
  await expect(page.getByRole('button',{name:'Play video'})).toBeVisible();
  await expect(page.locator('.custom-video').getByRole('button',{name:'Play video',exact:true})).toHaveCount(1);
  const drag=async(direction:-1|1)=>{
    const box=(await page.locator('.video-viewer').boundingBox())!;
    const y=box.y+box.height*.4;
    await page.mouse.move(box.x+box.width*(direction<0?.8:.2),y);
    await page.mouse.down();
    await page.mouse.move(box.x+box.width*(direction<0?.2:.8),y,{steps:8});
    await page.mouse.up();
  };
  await drag(-1);
  await expect(page.locator('#media-title')).toHaveText(albumOrder[albumIndex+1]);
  await page.keyboard.press('ArrowLeft');
  await expect(page.locator('#media-title')).toHaveText('portrait.mp4');
  await drag(1);
  await expect(page.locator('#media-title')).toHaveText(albumOrder[albumIndex-1]);
  await page.keyboard.press('ArrowRight');
  await expect(page.locator('#media-title')).toHaveText('portrait.mp4');
  const viewer=(await page.locator('.video-viewer').boundingBox())!;
  const y=viewer.y+viewer.height*.4;
  await session.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:viewer.x+viewer.width*.8,y,id:1}]});
  await session.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:viewer.x+viewer.width*.2,y,id:1}]});
  await session.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
  await expect(page.locator('#media-title')).toHaveText(albumOrder[albumIndex+1]);
});

test('video remains playable when the enhanced player cannot load',async({page,app},testInfo)=>{
  test.skip(testInfo.project.name!=='chromium','The player load failure is checked in Chromium.');
  await page.setViewportSize({width:390,height:844});
  await setup(page,app);
  const directory=mkdtempSync(join(tmpdir(),'openbacky-video-fallback-'));
  let id:string;
  try{
    const file=join(directory,'fallback.mp4');
    execFileSync('ffmpeg',['-hide_banner','-loglevel','error','-f','lavfi','-i','color=c=blue:s=320x180:d=2','-c:v','libx264','-pix_fmt','yuv420p','-y',file]);
    const uploaded=await page.request.put(app.url+'/api/upload?name=fallback.mp4',{headers:{'X-Openbacky':'1','X-Upload-Id':randomUUID(),'Content-Type':'video/mp4'},data:readFileSync(file)});
    expect(uploaded.status()).toBe(201);id=(await uploaded.json()).entry.id;
  }finally{rmSync(directory,{recursive:true,force:true});}
  const manifest=JSON.parse(readFileSync('.svelte-kit/output/client/.vite/manifest.json','utf8'));
  const playerChunk=manifest['src/lib/VidstackVideo.svelte'].file as string;
  await page.route('**/'+playerChunk,route=>route.abort());
  await page.reload();
  await page.getByRole('button',{name:'Preview fallback.mp4',exact:true}).click();
  const video=page.locator('.native-video video');
  await expect(video).toBeVisible();
  await expect(video).toHaveAttribute('controls','');
  await expect.poll(()=>video.evaluate(node=>(node as HTMLVideoElement).readyState)).toBeGreaterThanOrEqual(2);
  await video.evaluate(node=>{const media=node as HTMLVideoElement;media.muted=true;return media.play();});
  await expect.poll(()=>video.evaluate(node=>(node as HTMLVideoElement).currentTime)).toBeGreaterThan(0.5);
  await expect(page.getByRole('alert')).toHaveCount(0);
  await page.screenshot({path:testInfo.outputPath('video-native-fallback-mobile.png')});
});

test('video switches to adaptive playback after the original cannot play',async({page,app},testInfo)=>{
  test.skip(testInfo.project.name!=='chromium','The original-to-HLS recovery is checked in Chromium.');
  await setup(page,app);
  const directory=mkdtempSync(join(tmpdir(),'openbacky-video-recovery-'));
  let id:string;
  try{
    const file=join(directory,'recovery.mp4');
    execFileSync('ffmpeg',['-hide_banner','-loglevel','error','-f','lavfi','-i','color=c=blue:s=640x360:d=3','-c:v','libx264','-pix_fmt','yuv420p','-y',file]);
    const uploaded=await page.request.put(app.url+'/api/upload?name=recovery.mp4',{headers:{'X-Openbacky':'1','X-Upload-Id':randomUUID(),'Content-Type':'video/mp4'},data:readFileSync(file)});
    expect(uploaded.status()).toBe(201);id=(await uploaded.json()).entry.id;
  }finally{rmSync(directory,{recursive:true,force:true});}
  await expect.poll(async()=>{const response=await page.request.get(app.url+'/api/entries/'+id+'/playback?adaptive=1');return(await response.json()).type;},{timeout:20000}).toBe('hls');
  const original=await(await page.request.get(app.url+'/api/entries/'+id+'/playback')).json();let playbackChecks=0;
  await page.route('**/api/entries/'+id+'/playback?adaptive=1',route=>++playbackChecks===1?route.fulfill({json:{...original,type:'original',status:'pending'}}):route.continue());
  await page.route('**/api/entries/'+id+'/stream*',route=>new URL(route.request().url()).searchParams.has('video')?route.continue():route.fulfill({status:415,contentType:'text/plain',body:'Unsupported video'}));
  await page.reload();await page.getByRole('button',{name:'Preview recovery.mp4',exact:true}).click();
  await expect(page.getByRole('alert')).toContainText('This phone cannot play the original video.');
  await expect.poll(()=>playbackChecks,{timeout:12000}).toBeGreaterThanOrEqual(2);
  const player=page.locator('.custom-video');await expect(player).toBeVisible();
  await expect.poll(()=>player.locator('video').evaluate(node=>(node as HTMLVideoElement).readyState)).toBeGreaterThanOrEqual(2);
  await expect(page.getByRole('alert')).toHaveCount(0);
});

test('private image bytes survive reload while access is rechecked and logout clears storage',async({page,app,browserName})=>{
  test.fixme(browserName==='webkit','This Playwright WebKit build loses Cache Storage on reload even on a minimal page; see docs/SELF_HOSTED_RELEASE.md.');
  await setup(page,app);
  const sharp=(await import('sharp')).default,bytes=await sharp({create:{width:600,height:400,channels:3,background:'#7564af'}}).png().toBuffer();
  const uploaded=await page.request.put(app.url+'/api/upload?name=cached-preview.png',{headers:{'X-Openbacky':'1','X-Upload-Id':randomUUID(),'Content-Type':'image/png'},data:bytes});
  expect(uploaded.status()).toBe(201);
  let downloads=0,checks=0;
  page.on('response',response=>{if(response.url().includes('/thumbnail')){if(response.status()===200)downloads++;if(response.status()===304)checks++;}});
  await page.reload();
  await expect(page.locator('img[src^="blob:"]').first()).toBeVisible();
  await expect.poll(()=>page.evaluate(async()=>{let count=0;for(const key of await caches.keys())if(key.startsWith('openbacky-previews-'))count+=(await(await caches.open(key)).keys()).length;return count;})).toBeGreaterThan(0);
  const before=downloads,heads=checks;
  await page.reload();await expect(page.locator('img[src^="blob:"]').first()).toBeVisible();
  expect(downloads).toBe(before);await expect.poll(()=>checks).toBeGreaterThan(heads);
  if(!await page.getByRole('button',{name:'Sign out',exact:true}).isVisible())await page.getByRole('button',{name:'You',exact:true}).click();
  await page.getByRole('button',{name:'Sign out',exact:true}).first().click();
  await expect.poll(()=>page.evaluate(async()=>(await caches.keys()).filter(key=>key.startsWith('openbacky-previews-')).length)).toBe(0);
});

test('private preview storage clears on sign out',async({page,app})=>{
  await setup(page,app);
  const bytes=await sharp({create:{width:600,height:400,channels:3,background:'#348571'}}).png().toBuffer();
  expect((await page.request.put(app.url+'/api/upload?name=logout-preview.png',{headers:{'X-Openbacky':'1','X-Upload-Id':randomUUID(),'Content-Type':'image/png'},data:bytes})).status()).toBe(201);
  await page.reload();await expect(page.getByRole('button',{name:'Preview logout-preview.png',exact:true})).toBeVisible();
  await expect.poll(()=>page.evaluate(async()=>{let count=0;for(const name of await caches.keys())if(name.startsWith('openbacky-previews-'))count+=(await(await caches.open(name)).keys()).length;return count;})).toBeGreaterThan(0);
  if(!await page.getByRole('button',{name:'Sign out',exact:true}).isVisible())await page.getByRole('button',{name:'You',exact:true}).click();
  await page.getByRole('button',{name:'Sign out',exact:true}).first().click();
  await expect.poll(()=>page.evaluate(async()=>(await caches.keys()).filter(name=>name.startsWith('openbacky-previews-')).length)).toBe(0);
  expect((await page.request.get(app.url+'/api/entries')).status()).toBe(401);
});

test('a busy button spins a ring beside its label until the request settles',async({page,app})=>{
  await page.route('**/api/auth/setup',async route=>{await new Promise(resolve=>setTimeout(resolve,1200));return route.continue();});
  await page.goto(app.url);await page.getByLabel('Setup key').fill('browser-setup-long-enough-key');
  await page.getByLabel('Email',{exact:true}).fill('browser@example.com');await page.getByLabel('Password',{exact:true}).fill('browser-test-password');
  const create=page.locator('button.primary.wide');await create.click();
  await expect(create).toHaveAttribute('aria-busy','true',{timeout:300});await expect(create.locator('.busy-ring')).toBeVisible();await expect(create.locator('.whale-loader')).toHaveCount(0);
  await page.screenshot({path:'factory/evidence/busy-feedback-1223a/after/create-space-busy.png'});
  await expect(page.locator('.library-page-header').getByRole('heading',{name:'Photos',exact:true})).toBeVisible();
});

test('sign out shows Backy while it works and runs once',async({page,app})=>{
  await setup(page,app);let logouts=0;
  await page.route('**/api/auth/logout',async route=>{logouts++;await new Promise(resolve=>setTimeout(resolve,1500));return route.continue();});
  if(!await page.getByRole('button',{name:'Sign out',exact:true}).isVisible())await page.getByRole('button',{name:'You',exact:true}).click();
  const signOut=page.getByRole('button',{name:'Sign out',exact:true}).first();await signOut.click();
  await expect(page.getByRole('status',{name:'Signing out'})).toBeVisible({timeout:600});
  await signOut.evaluate(button=>(button as HTMLButtonElement).click());
  await expect.poll(()=>page.locator('.signing-out').evaluate(node=>getComputedStyle(node).opacity)).toBe('1');
  await page.screenshot({path:'factory/evidence/busy-feedback-1223a/after/signing-out.png'});
  await expect(page.getByRole('status',{name:'Signing out'})).toHaveCount(0,{timeout:10_000});await expect(page).toHaveURL(/\/login$/);expect(logouts).toBe(1);
});

test('a page restored from the back/forward cache mid sign-out loads afresh',async({page,app})=>{
  await setup(page,app);
  await page.route('**/api/auth/logout',()=>{/* Held: the page leaves before it answers. */});
  if(!await page.getByRole('button',{name:'Sign out',exact:true}).isVisible())await page.getByRole('button',{name:'You',exact:true}).click();
  await page.getByRole('button',{name:'Sign out',exact:true}).first().click();
  await expect(page.getByRole('status',{name:'Signing out'})).toBeVisible();
  await page.evaluate(()=>{(window as unknown as {stale?:boolean}).stale=true;setTimeout(()=>dispatchEvent(new PageTransitionEvent('pageshow',{persisted:true})));});
  await expect.poll(()=>page.evaluate(()=>(window as unknown as {stale?:boolean}).stale??false).catch(()=>true)).toBe(false);
  await expect(page.getByRole('status',{name:'Signing out'})).toHaveCount(0);
});

test('hosted welcome requests a private email sign-in code', async ({ page, app }, testInfo) => {
  await page.route('**/api/auth/status', route => route.fulfill({ json: { authProvider: 'magic', setupRequired: false, user: null } }));
  await page.route('**/api/auth/code', route => route.fulfill({ status: 202, json: { ok: true,challenge:'C'.repeat(43),expiresIn:600,resendAfter:60 } }));
  await page.goto(app.url);
  await expect(page.getByRole('button', { name: 'Continue with email' })).toBeVisible();
  await expect(page.getByLabel('Password', { exact: true })).toHaveCount(0);
  await expect(page.getByLabel('Setup key')).toHaveCount(0);
  await expect(page.locator('.auth-intro')).toContainText('No password needed.');
  await page.screenshot({path:testInfo.outputPath('magic-link-entry.png'),fullPage:true});
  await page.getByLabel('Email').fill('owner@example.test');
  await page.getByRole('button', { name: 'Continue with email' }).click();
  await expect(page.getByRole('heading',{name:'Check your email',exact:true})).toBeVisible();
  await expect(page.getByRole('status')).toContainText('We sent a message to');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await expect(page.locator('.auth-intro')).toHaveCount(0);
  await page.screenshot({ path: testInfo.outputPath('magic-link-welcome.png'), fullPage: true });
  await page.getByRole('button',{name:'Use another email',exact:true}).click();
  await expect(page.getByRole('heading',{name:'Welcome to openBacky',exact:true})).toBeVisible();
  await expect(page.getByRole('button',{name:'Continue with email',exact:true})).toBeVisible();
});

test('a new-account code shows the new space before profile onboarding',async({page,app})=>{
  await page.route('**/api/auth/status',route=>route.fulfill({json:{authProvider:'magic',signupEnabled:true,setupRequired:false,user:null}}));
  await page.route('**/api/auth/code',route=>{expect(route.request().postDataJSON()).toMatchObject({email:'new@example.test',purpose:'signup'});return route.fulfill({status:202,json:{ok:true,challenge:'S'.repeat(43),expiresIn:600,resendAfter:60}});});
  await page.route('**/api/auth/code/verify',route=>{expect(route.request().postDataJSON()).toEqual({challenge:'S'.repeat(43),code:'012345'});return route.fulfill({status:201,json:{user:{id:'new-user',email:'new@example.test',displayName:'New',username:'new.user',role:'ADMIN',onboardingComplete:false,mustChangePassword:false,avatarVersion:0},returnTo:'/',created:true}});});
  await page.goto(app.url+'/signup');await page.getByLabel('Email',{exact:true}).fill('new@example.test');await page.getByRole('button',{name:'Continue with email'}).click();
  await page.getByLabel('Email code',{exact:true}).fill('012345');await page.getByRole('button',{name:'Continue',exact:true}).click();
  await expect(page.getByRole('heading',{name:'Make this space yours'})).toBeVisible();
  await expect(page.getByRole('status').filter({hasText:'Your new space is ready for new@example.test.'})).toBeVisible();
  await expect(page.getByText('Not what you meant? Sign out and use another email.')).toBeVisible();expect(await page.evaluate(()=>sessionStorage.getItem('openbacky_email_code'))).toBeNull();
});

for(const native of [false,true])test(`email OTP signs in ${native?'inside the open Android app':'in the requesting browser'}`,async({page,app},testInfo)=>{
  await page.clock.install();
  const owner=await page.request.post(app.url+'/api/auth/setup',{headers:{'X-Openbacky':'1'},data:{email:'code@example.test',password:'email-code-fixture-password',setupToken:'browser-setup-long-enough-key'}});
  const {user}=await owner.json();expect(user).toBeTruthy();
  if(native)await page.addInitScript(()=>{const w=window as any;w.androidBridge={};w.Capacitor={PluginHeaders:[{name:'App',methods:[{name:'getLaunchUrl',rtype:'promise'},{name:'addListener',rtype:'callback'},{name:'removeListener',rtype:'promise'}]},{name:'SystemBars',methods:[{name:'setStyle',rtype:'promise'}]}],nativeCallback:()=>Promise.resolve('code-listener'),nativePromise:async()=>({})};});
  let signedIn=false,sends=0,verifies=0,challenge='';
  await page.route('**/api/auth/status',route=>route.fulfill({json:{authProvider:'magic',signupEnabled:true,setupRequired:false,user:signedIn?user:null}}));
  await page.route('**/api/auth/code',route=>{expect(route.request().postDataJSON()).toEqual({email:'code@example.test',purpose:'signin',returnTo:'/'});challenge=String(++sends).repeat(43);return route.fulfill({status:202,json:{ok:true,challenge,expiresIn:600,resendAfter:60}});});
  await page.route('**/api/auth/code/verify',route=>{verifies++;const body=route.request().postDataJSON();expect(body.challenge).toBe(challenge);if(body.code!=='012345')return route.fulfill({status:410,json:{error:'That code is incorrect or expired. Request a new code if needed.'}});signedIn=true;return route.fulfill({json:{user,returnTo:'/'}});});
  await page.goto(app.url+'/login');await page.getByLabel('Email',{exact:true}).fill('code@example.test');await page.getByRole('button',{name:'Continue with email',exact:true}).click();
  const code=page.getByLabel('Email code',{exact:true});await expect(code).toBeFocused();await expect(code).toHaveAttribute('autocomplete','one-time-code');
  await expect(page.getByRole('button',{name:'Send a new code in 60s'})).toBeDisabled();
  await page.screenshot({path:testInfo.outputPath(native?'otp-android.png':'otp-desktop.png')});
  await page.setViewportSize({width:320,height:740});await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);await page.screenshot({path:testInfo.outputPath('otp-mobile.png')});
  await code.fill('000000');await page.getByRole('button',{name:'Continue',exact:true}).click();await expect(page.getByRole('alert')).toContainText('incorrect or expired');
  await page.reload();await expect(code).toBeVisible();expect(sends).toBe(1);await expect(code).toHaveValue('');
  await page.clock.fastForward(61000);await page.getByRole('button',{name:'Send a new code',exact:true}).click();expect(sends).toBe(2);await expect(code).toBeFocused();
  await code.fill('0 12345');await expect(code).toHaveValue('012345');await code.press('Enter');await expect(page).toHaveURL(app.url+'/library');expect(verifies).toBe(2);
  expect(await page.evaluate(()=>sessionStorage.getItem('openbacky_email_code'))).toBeNull();
});

test('email OTP boxes preserve editing, paste, focus and busy feedback',async({page,app,context,browserName},testInfo)=>{
  let verifies=0,finishVerification:()=>void=()=>{};
  const pendingVerification=new Promise<void>(resolve=>finishVerification=resolve);
  await page.route('**/api/auth/status',route=>route.fulfill({json:{authProvider:'magic',signupEnabled:true,setupRequired:false,user:null}}));
  await page.route('**/api/auth/code',route=>route.fulfill({status:202,json:{ok:true,challenge:'C'.repeat(43),expiresIn:600,resendAfter:60}}));
  await page.route('**/api/auth/code/verify',async route=>{verifies++;expect(route.request().postDataJSON().code).toBe('012345');await pendingVerification;await route.fulfill({status:410,json:{error:'That code is incorrect or expired. Request a new code if needed.'}});});
  await page.goto(app.url+'/login');await page.getByLabel('Email',{exact:true}).fill('code@example.test');await page.getByRole('button',{name:'Continue with email',exact:true}).click();
  const code=page.getByLabel('Email code',{exact:true}),cells=page.locator('.code-cell');
  await expect(cells).toHaveCount(6);await expect(code).toBeFocused();await expect(cells.nth(0)).toHaveClass(/active/);
  await code.pressSequentially('01a2');await expect(code).toHaveValue('012');await expect(cells.nth(3)).toHaveClass(/active/);
  await code.press('Backspace');await expect(code).toHaveValue('01');await code.pressSequentially('2345');
  await expect(cells).toHaveText(['0','1','2','3','4','5']);expect(verifies).toBe(0);
  await code.press('ArrowLeft');await expect(cells.nth(5)).toHaveClass(/active/);
  await code.press('ArrowLeft');await expect(cells.nth(4)).toHaveClass(/active/);
  const bounds=await cells.nth(2).boundingBox();expect(bounds).toBeTruthy();
  await page.mouse.click(bounds!.x+bounds!.width/2,bounds!.y+bounds!.height/2);await expect(cells.nth(2)).toHaveClass(/selected/);
  await code.press('9');await expect(code).toHaveValue('019345');
  await code.press('ControlOrMeta+A');await code.press('Backspace');await expect(code).toHaveValue('');
  if(browserName==='chromium'){
    await context.grantPermissions(['clipboard-read','clipboard-write']);await page.evaluate(()=>navigator.clipboard.writeText('0 12-345'));await code.press('ControlOrMeta+V');
  }else await code.fill('0 12-345');
  await expect(code).toHaveValue('012345');await expect(cells).toHaveText(['0','1','2','3','4','5']);
  await page.screenshot({path:testInfo.outputPath('otp-filled.png')});
  await code.press('Enter');await expect(page.getByRole('button',{name:/Verifying…/})).toBeDisabled();await expect(code).toHaveAttribute('readonly','');
  await code.press('9');await expect(code).toHaveValue('012345');await expect(page.getByRole('button',{name:'Use another email',exact:true})).toBeDisabled();
  finishVerification();await expect(page.getByRole('alert')).toContainText('incorrect or expired');await expect(code).toHaveAttribute('aria-invalid','true');await expect(code).toBeFocused();expect(verifies).toBe(1);
  await page.screenshot({path:testInfo.outputPath('otp-error.png')});
  await page.emulateMedia({forcedColors:'active',reducedMotion:'reduce'});await expect(cells.nth(5)).toHaveCSS('outline-style','solid');await page.screenshot({path:testInfo.outputPath('otp-forced-colors.png')});
  await page.getByRole('button',{name:'Use another email',exact:true}).click();await expect(page.getByLabel('Email',{exact:true})).toBeVisible();
});

for(const client of ['', '&client=android'])test(`open Android app still accepts a legacy sign-in fragment${client?' marked for Android':''}`,async({page,app})=>{
  const owner=await page.request.post(app.url+'/api/auth/setup',{headers:{'X-Openbacky':'1'},data:{email:'warm@example.test',password:'warm-signin-test-password',setupToken:'browser-setup-long-enough-key'}});
  const {user}=await owner.json();expect(user).toBeTruthy();
  await page.addInitScript(()=>{const w=window as any;w.androidBridge={};w.signinBoot=crypto.randomUUID();w.Capacitor={PluginHeaders:[{name:'App',methods:[{name:'getLaunchUrl',rtype:'promise'},{name:'addListener',rtype:'callback'},{name:'removeListener',rtype:'promise'}]},{name:'SystemBars',methods:[{name:'setStyle',rtype:'promise'}]}],nativeCallback:()=>Promise.resolve('signin-listener'),nativePromise:async()=>({})};});
  let signedIn=false,verifyCount=0,fail=false,token='B'.repeat(43);
  await page.route('**/api/auth/status',route=>route.fulfill({json:{authProvider:'magic',setupRequired:false,user:signedIn?user:null}}));
  await page.route('**/api/auth/code',route=>route.fulfill({status:202,json:{ok:true,challenge:'C'.repeat(43),expiresIn:600,resendAfter:60}}));
  await page.route('**/api/auth/magic/verify',route=>{verifyCount++;expect(new URL(page.url()).hash).toBe('');expect(route.request().postDataJSON()).toEqual({token});if(fail)return route.fulfill({status:401,json:{error:'This sign-in link has expired.'}});signedIn=true;return route.fulfill({json:{user}});});
  await page.goto(app.url+'/login');
  await page.getByLabel('Email').fill('warm@example.test');await page.getByRole('button',{name:'Continue with email'}).click();
  await expect(page.getByRole('heading',{name:'Check your email',exact:true})).toBeVisible();
  const boot=await page.evaluate(()=>(window as any).signinBoot);
  // MainActivity.loadUrl changes only the fragment when /login is already open.
  // Reproduce that navigation without a page reload or a Capacitor appUrlOpen event.
  fail=true;await page.evaluate(hash=>{location.hash=hash;},'#magic='+'B'.repeat(43)+client);
  await expect.poll(()=>verifyCount).toBe(1);
  await expect(page.getByRole('alert')).toContainText('This sign-in link has expired.');
  expect(verifyCount).toBe(1);
  await page.getByRole('button',{name:'Continue with email'}).click();
  await expect(page.getByRole('heading',{name:'Check your email',exact:true})).toBeVisible();
  fail=false;token='A'.repeat(43);await page.evaluate(hash=>{location.hash=hash;},'#magic='+token+client);
  // The Android app opens on Photos.
  await expect(page).toHaveURL(app.url+'/library');await expect(page.getByRole('heading',{name:'Photos',exact:true})).toBeVisible();
  expect(verifyCount).toBe(2);expect(await page.evaluate(()=>(window as any).signinBoot)).toBe(boot);
  signedIn=false;token='C'.repeat(43);await page.goto(app.url+'/login#magic='+token+client);
  // The Android app opens on Photos.
  await expect(page).toHaveURL(app.url+'/library');await expect(page.getByRole('heading',{name:'Photos',exact:true})).toBeVisible();
  expect(verifyCount).toBe(3);expect(await page.evaluate(()=>(window as any).signinBoot)).not.toBe(boot);
});

test('hosted Google Play review email reveals the password sign-in', async ({ page, app }, testInfo) => {
  let submitted:any, magicRequests=0;
  await page.route('**/api/auth/status', route => route.fulfill({ json: { authProvider: 'magic', setupRequired: false, user: null } }));
  await page.route('**/api/auth/code', route => { magicRequests += 1; return route.fulfill({ status: 202, json: { ok: true,challenge:'C'.repeat(43),expiresIn:600,resendAfter:60 } }); });
  await page.route('**/api/auth/review', async route => { submitted=route.request().postDataJSON(); await route.fulfill({ status: 401, json: { error: 'Review access details were not accepted.' } }); });
  await page.goto(app.url);
  await page.getByLabel('Email').fill('playreview@openbacky.com');
  await expect(page.getByLabel('Google Play review password')).toBeVisible();
  await expect(page.getByRole('heading',{name:'Google Play review',exact:true})).toBeVisible();
  await expect(page.locator('.auth-intro')).toHaveText('Sign in with the review details provided in Play Console.');
  await expect(page.getByRole('button', { name: 'Sign in for review' })).toBeVisible();
  await expect(page.getByText('Google Play reviewers can use the password provided in Play Console.')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: testInfo.outputPath('play-review-welcome.png'), fullPage: true });
  await page.getByLabel('Google Play review password').fill('review-password-with-entropy');
  await page.getByRole('button', { name: 'Sign in for review' }).click();
  await expect(page.getByRole('alert')).toContainText('Review access details were not accepted.');
  expect(submitted).toEqual({email:'playreview@openbacky.com',password:'review-password-with-entropy'});
  expect(magicRequests).toBe(0);
  await page.getByLabel('Email').fill('owner@example.test');
  await expect(page.getByLabel('Google Play review password')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Continue with email' })).toBeVisible();
});

test('private recipient destination survives the email-code request', async ({ page, app }) => {
  const grant = randomUUID();
  await page.route('**/api/auth/status', route => route.fulfill({ json: { authProvider: 'magic', setupRequired: false, user: null } }));
  let submitted:any;
  await page.route('**/api/auth/code', async route => { submitted=route.request().postDataJSON();await route.fulfill({ status:202,json:{ok:true,challenge:'C'.repeat(43),expiresIn:600,resendAfter:60} }); });
  await page.goto(app.url+'/received/'+grant);
  await page.getByLabel('Email').fill('recipient@example.test');
  await page.getByRole('button',{name:'Continue with email'}).click();
  await expect(page.getByRole('heading',{name:'Check your email',exact:true})).toBeVisible();
  await expect(page.getByRole('status')).toContainText('We sent a message to');
  expect(submitted).toEqual({email:'recipient@example.test',purpose:'signin',returnTo:'/received/'+grant});
  expect(new URL(page.url()).pathname).toBe('/received/'+grant);
});

test('android-requested magic links stay unconsumed in a desktop browser', async ({ page, app }) => {
  const token = 'A'.repeat(43);
  let verified = 0;
  await page.route('**/api/auth/status', route => route.fulfill({ json: { authProvider: 'magic', setupRequired: false, user: null } }));
  await page.route('**/api/auth/magic/verify', route => { verified += 1; return route.fulfill({ status: 410, json: { error: 'used' } }); });
  await page.goto(app.url + '/login#magic=' + token + '&client=android');
  await expect(page.getByRole('heading',{name:'Continue in openBacky'})).toBeVisible();
  await expect(page.getByRole('link', { name: 'Open in the Android app' })).toHaveCount(0);
  expect(verified).toBe(0);
});

test('android browser keeps a native handoff fallback without consuming the magic link',async({page,app},testInfo)=>{
  const token='A'.repeat(43);
  let verified=0;
  await page.setViewportSize({width:390,height:844});
  await page.addInitScript(()=>Object.defineProperty(navigator,'userAgent',{get:()=> 'Mozilla/5.0 (Linux; Android 15) AppleWebKit/537.36 Chrome/130 Mobile Safari/537.36'}));
  await page.route('**/api/auth/status',route=>route.fulfill({json:{authProvider:'magic',signupEnabled:true,setupRequired:false,user:null}}));
  await page.route('**/api/auth/magic/verify',route=>{verified++;return route.fulfill({status:410,json:{error:'used'}});});
  await page.goto(app.url+'/login#magic='+token+'&client=android');
  await expect(page.getByRole('heading',{name:'Continue in openBacky'})).toBeVisible();
  await expect(page.getByText('Tap below to sign in with the Android app.')).toBeVisible();
  await expect(page.getByRole('link',{name:'Open in the Android app'})).toHaveAttribute('href','intent://app/login?magic='+token+'&client=android#Intent;scheme=openbacky;package=app.openbacky.android;end');
  await expect(page.getByRole('button',{name:'Create an account'})).toHaveCount(0);
  const appLink=await page.getByRole('link',{name:'Open in the Android app'}).boundingBox(),browserButton=await page.getByRole('button',{name:'Sign in in this browser'}).boundingBox();
  expect(Math.abs(appLink!.width-browserButton!.width)).toBeLessThan(1);
  await page.screenshot({path:testInfo.outputPath('handoff-mobile.png')});
  expect(verified).toBe(0);
});

test('status bar insets reuse the web chrome instead of a second Android layout', async ({ page, app }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.route('**/api/auth/status', route => route.fulfill({ json: { authProvider: 'magic', setupRequired: false, user: null } }));
  await page.goto(app.url);
  const shell = page.locator('.auth-shell');
  await expect(shell).toBeVisible();
  const before = await shell.evaluate(el => parseFloat(getComputedStyle(el).paddingTop));
  await page.evaluate(() => {
    document.documentElement.style.setProperty('--safe-area-inset-top', '48px');
    document.documentElement.style.setProperty('--safe-area-inset-bottom', '34px');
  });
  const after = await shell.evaluate(el => ({
    top: parseFloat(getComputedStyle(el).paddingTop),
    bottom: parseFloat(getComputedStyle(el).paddingBottom),
  }));
  expect(before).toBe(58);
  expect(after.top).toBe(106);
  expect(after.bottom).toBe(66);
});

test('fullscreen shared preview reveals metadata and downloads all paginated originals',async({page,app},testInfo)=>{
 const invite=randomUUID(),photo=randomUUID(),second=randomUUID(),stamp=Date.now(),bytes=await sharp({create:{width:360,height:640,channels:3,background:'#507762'}}).webp().toBuffer(),downloads:string[]=[];let thumbnailRequests=0;
 page.on('download',item=>downloads.push(item.suggestedFilename()));
 await page.route('**/api/guest/**',async route=>{
  const url=new URL(route.request().url());
  if(url.pathname.endsWith('/invitation'))return route.fulfill({json:{title:'Preview fixture',status:'active',email:'fixture@example.test'}});
  if(url.pathname==='/api/guest/'+invite)return route.fulfill({json:{name:'Preview fixture',expires:stamp+86400000,allowDownload:true,entries:[{id:url.searchParams.has('cursor')?second:photo,name:url.searchParams.has('cursor')?'second.webp':'first.webp',size:bytes.length,kind:'image',created:stamp,media_width:360,media_height:640}],nextCursor:url.searchParams.has('cursor')?null:'page-two'}});
  if(url.pathname.endsWith('/media'))return route.fulfill({json:{kind:'image',status:'ready',created:stamp,captureTime:stamp-86400000,width:360,height:640,orientation:1,codec:'webp',container:'webp',mime:'image/webp'}});
  if(url.pathname.endsWith('/thumbnail'))return ++thumbnailRequests===1?route.fulfill({status:503,json:{error:'Preview service is warming up.'}}):route.fulfill({contentType:'image/webp',body:bytes});
  if(url.pathname.endsWith('/download'))return route.fulfill({headers:{'content-type':'image/webp','content-disposition':'attachment; filename="'+(url.pathname.includes(second)?'second.webp':'first.webp')+'"'},body:bytes});
  return route.fulfill({status:404,json:{error:'Not found'}});
 });
 await page.setViewportSize({width:390,height:844});await page.goto(app.url+'/guest/'+invite);await page.evaluate(()=>{document.documentElement.style.setProperty('--safe-area-inset-top','48px');document.documentElement.style.setProperty('--safe-area-inset-bottom','34px');});
 await page.getByRole('button',{name:'Preview first.webp',exact:true}).click();
 const viewer=page.locator('.media-viewer'),bounds=await viewer.boundingBox(),viewport=page.viewportSize()!;
 expect(bounds!.x).toBe(0);expect(bounds!.y).toBe(0);expect(bounds!.width).toBe(viewport.width);expect(bounds!.height).toBe(viewport.height);
 await expect(viewer.locator('.thumbnail.large img')).toBeVisible({timeout:10000});expect(thumbnailRequests).toBeGreaterThan(1);
 const stage=viewer.getByRole('group',{name:'Photo preview'}),surface=viewer.locator('.image-surface'),previewBox=await viewer.locator('.thumbnail.large').boundingBox(),surfaceBox=await surface.boundingBox(),stageBox=await stage.boundingBox();expect(Math.abs(previewBox!.height-surfaceBox!.height)).toBeLessThanOrEqual(1);expect(surfaceBox!.width).toBeLessThanOrEqual(stageBox!.width);expect(surfaceBox!.height).toBeLessThanOrEqual(stageBox!.height);
 // Both bars respect the safe areas.
 const closeBox=await viewer.getByRole('button',{name:'Close preview'}).boundingBox(),actionsBox=await viewer.getByRole('group',{name:'Photo actions'}).boundingBox();expect(closeBox!.y).toBeGreaterThanOrEqual(48);expect(viewport.height-actionsBox!.y-actionsBox!.height).toBeGreaterThanOrEqual(34);
 // Preview or original is chosen in Details.
 await viewer.getByRole('button',{name:'Show file information'}).click();await viewer.getByRole('dialog').getByRole('button',{name:'Original',exact:true}).click();await expect(viewer.locator('.original-image img')).toBeVisible();await page.keyboard.press('Escape');await expect.poll(()=>viewer.locator('.stage-lift').evaluate(node=>node.getAnimations().length)).toBe(0);const originalBox=await viewer.locator('.original-image').boundingBox(),originalSurfaceBox=await surface.boundingBox();expect(Math.abs(originalBox!.height-originalSurfaceBox!.height)).toBeLessThanOrEqual(1);expect(Math.abs(originalSurfaceBox!.width-surfaceBox!.width)).toBeLessThanOrEqual(1);expect(Math.abs(originalSurfaceBox!.height-surfaceBox!.height)).toBeLessThanOrEqual(1);
 await viewer.getByRole('button',{name:'Show file information'}).click();await viewer.getByRole('dialog').getByRole('button',{name:'Preview',exact:true}).click();await expect(viewer.locator('.original-image')).toHaveCount(0);await expect(viewer.locator('.thumbnail.large img')).toHaveClass(/ready/);await page.keyboard.press('Escape');
 await page.screenshot({path:testInfo.outputPath('fullscreen-preview.png')});
 await viewer.getByRole('button',{name:'Show file information'}).click();
 await expect.poll(()=>viewer.locator('.viewer-details').evaluate(el=>Math.round(el.getBoundingClientRect().top))).toBeGreaterThan(0);await expect(viewer.getByText('Uploaded',{exact:true})).toBeInViewport();await expect(viewer.locator('.details-facts').getByText('360 × 640')).toBeInViewport();await viewer.getByText('Technical details').click();await expect(viewer.getByText('Codec',{exact:true})).toBeVisible();
 const capturedHeading=await page.evaluate(value=>new Date(value).toLocaleString(undefined,{weekday:'long',day:'numeric',month:'long',year:'numeric',hour:'numeric',minute:'2-digit',timeZone:'UTC'}),stamp-86400000);
 await expect(viewer.locator('.details-heading h3')).toHaveText(capturedHeading);
 await page.screenshot({path:testInfo.outputPath('fullscreen-metadata.png')});
 await page.keyboard.press('Escape');await viewer.getByRole('button',{name:'Close preview'}).click();
 await page.getByRole('group',{name:'Shared album actions'}).getByRole('button',{name:'Download',exact:true}).click();await page.getByRole('dialog',{name:'Download'}).getByRole('button',{name:/^Original/}).click();
 await expect.poll(()=>downloads.length).toBe(2);expect(downloads).toEqual(['first.webp','second.webp']);
});
test('Library Details and fullscreen preview share metadata with tags below',async({page,app},testInfo)=>{
 await setup(page,app);
 const response=await page.request.put(app.url+'/api/upload?name=metadata-fixture.png',{headers:{'X-Openbacky':'1','X-Upload-Id':randomUUID(),'Content-Type':'image/png'},data:await sharp({create:{width:640,height:480,channels:3,background:'#507762'}}).png().toBuffer()}),entry=(await response.json()).entry;
 await expect.poll(async()=> (await (await page.request.get(app.url+'/api/entries/'+entry.id+'/media')).json()).width).toBe(640);
 await page.goto(app.url+'/library?mode=media');
 const card=page.locator('.media-card').filter({has:page.getByRole('button',{name:'Preview metadata-fixture.png',exact:true})});
 await openTileActions(page,'metadata-fixture.png',card);
 await page.getByRole('button',{name:'Details',exact:true}).click();
 const details=page.getByRole('dialog');await expect(details.getByText('Uploaded at',{exact:true})).toBeVisible();await expect(details.getByText('640 × 480')).toBeVisible();
 expect(await details.locator('.details-tags').evaluate(el=>el.getBoundingClientRect().top)).toBeGreaterThan(await details.locator('.media-metadata').evaluate(el=>el.getBoundingClientRect().bottom));
 await page.screenshot({path:testInfo.outputPath('library-details.png')});
 await page.getByRole('button',{name:'Done',exact:true}).click();
 await page.getByRole('button',{name:'Preview metadata-fixture.png',exact:true}).click();
 await page.getByRole('button',{name:'Show file information'}).click();
 await expect(page.locator('.viewer-details .details-facts').getByText('640 × 480')).toBeInViewport();
 expect(await page.locator('.viewer-tags').evaluate(el=>el.getBoundingClientRect().top)).toBeGreaterThan(await page.locator('.viewer-details .details-facts').evaluate(el=>el.getBoundingClientRect().bottom));
});

test('preview download size appears on first menu opening when the preview is briefly pending',async({page,app},testInfo)=>{
 await setup(page,app);
 const upload=await page.request.put(app.url+'/api/upload?name=first-open-size.png',{headers:{'X-Openbacky':'1','X-Upload-Id':randomUUID(),'Content-Type':'image/png'},data:await sharp({create:{width:640,height:480,channels:3,background:'#507762'}}).png().toBuffer()}),entry=(await upload.json()).entry;
 await expect.poll(async()=> (await page.request.head(app.url+'/api/entries/'+entry.id+'/download?quality=preview')).status()).toBe(200);
 await page.goto(app.url+'/library?mode=media');
 await page.getByRole('button',{name:'Preview first-open-size.png',exact:true}).click();
 let sizeRequests=0;
 await page.route('**/api/entries/'+entry.id+'/download?quality=preview',route=>{
  if(route.request().method()==='HEAD'&&++sizeRequests===1)return route.fulfill({status:409,body:''});
  return route.continue();
 });
 await page.getByRole('button',{name:'Download options'}).click();
 const size=page.getByRole('group',{name:'Download quality'}).getByRole('link',{name:'Preview'}).locator('small');
 await expect(size.getByRole('status',{name:'Loading preview size'})).toBeVisible();
 await page.screenshot({path:testInfo.outputPath('preview-size-pending.png')});
 await expect(size).toHaveText(/[\d.]+\s*(B|KB|MB)/,{timeout:10000});
 expect(sizeRequests).toBeGreaterThanOrEqual(2);
 await page.screenshot({path:testInfo.outputPath('preview-size-ready.png')});
});

test('preview size recovers from a temporary provider denial without reopening the menu',async({page,app},testInfo)=>{
 await setup(page,app);
 await page.setViewportSize({width:375,height:800});
 const upload=await page.request.put(app.url+'/api/upload?name=provider-size.png',{headers:{'X-Openbacky':'1','X-Upload-Id':randomUUID(),'Content-Type':'image/png'},data:await sharp({create:{width:640,height:480,channels:3,background:'#507762'}}).png().toBuffer()}),entry=(await upload.json()).entry;
 await expect.poll(async()=> (await page.request.head(app.url+'/api/entries/'+entry.id+'/download?quality=preview')).status()).toBe(200);
 await page.goto(app.url+'/library?mode=media');
 await page.getByRole('button',{name:'Preview provider-size.png',exact:true}).click();
 let sizeRequests=0;
 await page.route('**/api/entries/'+entry.id+'/download?quality=preview',route=>{
  if(route.request().method()==='HEAD'&&++sizeRequests===1)return route.fulfill({status:400,body:''});
  return route.continue();
 });
 await page.getByRole('button',{name:'Download options'}).click();
 const size=page.getByRole('group',{name:'Download quality'}).getByRole('link',{name:'Preview'}).locator('small');
 await expect(size.getByRole('status',{name:'Loading preview size'})).toBeVisible();
 await page.screenshot({path:testInfo.outputPath('preview-size-provider-pending.png')});
 await expect(size).toHaveText(/[\d.]+\s*(B|KB|MB)/,{timeout:10000});
 expect(sizeRequests).toBeGreaterThanOrEqual(2);
 await page.screenshot({path:testInfo.outputPath('preview-size-provider-ready.png')});
});

test.describe('image capture date in a non-UTC browser',()=>{
 test.use({timezoneId:'Pacific/Auckland'});
 test('mixed captures show the latest item on the first Photos page',async({page,app},info)=>{
  await setup(page,app);
  const photo=await sharp({create:{width:120,height:80,channels:3,background:'#7b8790'}}).jpeg().withExif({IFD2:{DateTimeOriginal:'2025:07:09 16:10:00'}}).toBuffer();
  const video=execFileSync('ffmpeg',['-hide_banner','-loglevel','error','-f','lavfi','-i','color=s=120x80:d=1','-c:v','libx264','-metadata','creation_time=2025-07-09T04:15:00Z','-movflags','frag_keyframe+empty_moov','-f','mp4','pipe:1']);
  for(const [name,mime,data] of [['earlier.jpg','image/jpeg',photo],['later.mp4','video/mp4',video]] as const){
   const response=await page.request.put(app.url+'/api/upload?name='+name,{headers:{'X-Openbacky':'1','X-Upload-Id':randomUUID(),'Content-Type':mime},data});
   expect(response.status()).toBe(201);
   const id=(await response.json()).entry.id;
   await expect.poll(async()=>(await (await page.request.get(app.url+'/api/entries/'+id+'/media')).json()).captureTime,{timeout:20000}).toBeTruthy();
  }
  await page.route(url=>url.pathname==='/api/library-feed',route=>{const url=new URL(route.request().url());url.searchParams.set('limit','1');return route.continue({url:url.href});});
  await page.goto(app.url+'/library');
  const cards=page.locator('.media-grid .media-preview');
  await expect(cards).toHaveCount(1);
  await page.screenshot({animations:'disabled',path:info.outputPath('mixed-first-page.png')});
  await expect(cards.first()).toHaveAccessibleName('Preview later.mp4');
  await page.getByRole('button',{name:'Load more media'}).click();
  await expect(cards).toHaveCount(2);await expect(cards.last()).toHaveAccessibleName('Preview earlier.jpg');
 });
 test('viewer keeps the EXIF wall time when detailed metadata arrives',async({page,app},testInfo)=>{
  await setup(page,app);
  const response=await page.request.put(app.url+'/api/upload?name=exif-wall-time.jpg',{headers:{'X-Openbacky':'1','X-Upload-Id':randomUUID(),'Content-Type':'image/jpeg'},data:await sharp({create:{width:640,height:480,channels:3,background:'#507762'}}).jpeg().toBuffer()});
  expect(response.status()).toBe(201);
  const entry=(await response.json()).entry,captured=Date.UTC(2026,8,24,12,47,25);
  await page.route('**/api/entries/'+entry.id+'/media',route=>route.fulfill({json:{kind:'image',status:'ready',created:entry.created,captureTime:captured,width:640,height:480,mime:'image/jpeg'}}));
  await page.goto(app.url+'/library?mode=media');
  const card=page.locator('.media-card').filter({has:page.getByRole('button',{name:'Preview exif-wall-time.jpg'})});
  await openTileActions(page,'exif-wall-time.jpg',card);
  await page.getByRole('button',{name:'Details',exact:true}).click();
  const created=await page.evaluate(value=>new Date(value).toLocaleString(undefined,{dateStyle:'long',timeStyle:'short',timeZone:'UTC'}),captured);
  await expect(page.getByRole('dialog').getByText(created,{exact:true})).toBeVisible();
  await page.getByRole('button',{name:'Done',exact:true}).click();
  await page.getByRole('button',{name:'Preview exif-wall-time.jpg'}).click();
  const viewer=page.locator('.media-viewer'),expected=await page.evaluate(value=>new Date(value).toLocaleString(undefined,{weekday:'long',day:'numeric',month:'long',year:'numeric',hour:'numeric',minute:'2-digit',timeZone:'UTC'}),captured);
  await viewer.getByRole('button',{name:'Show file information'}).click();
  await expect(viewer.locator('.details-heading h3')).toHaveText(expected);
  await expect(viewer.locator('.details-heading h3')).toBeInViewport();
  await page.screenshot({path:testInfo.outputPath('capture-wall-time.png')});
  await viewer.getByText('Technical details').click();await expect(viewer.getByText('Uploaded at',{exact:true})).toBeVisible();
 });
});
test('Photos date range finds earlier captures and puts the afternoon first',async({page,app},info)=>{
 await page.emulateMedia({reducedMotion:'reduce'});
 await setup(page,app);
 // The camera edit timestamps reverse the actual capture order, and both uploads happen this year.
 for(const [name,time,edited,color] of [['Afternoon.jpg','16:15:00','08:00:00','#d78846'],['Morning.jpg','08:30:00','18:00:00','#598999']]){
  const data=await sharp({create:{width:120,height:100,channels:3,background:color}}).jpeg().withExif({IFD0:{DateTime:'2025:07:09 '+edited},IFD2:{DateTimeOriginal:'2025:07:09 '+time}}).toBuffer();
  const upload=await page.request.put(app.url+'/api/upload?name='+name,{headers:{'X-Openbacky':'1','X-Upload-Id':randomUUID(),'Content-Type':'image/jpeg'},data});
  expect(upload.status()).toBe(201);
  const id=(await upload.json()).entry.id;
  await expect.poll(async()=>(await (await page.request.get(app.url+'/api/entries/'+id+'/media')).json()).captureTime,{timeout:15000}).toBeTruthy();
 }
 await page.goto(app.url+'/library');
 const cards=page.locator('.media-grid .media-preview');
 await expect(cards).toHaveCount(2);
 const unfiltered=await cards.evaluateAll(items=>items.map(item=>item.getAttribute('aria-label')));
 await page.getByRole('button',{name:'View options'}).click();
 const dialog=page.getByRole('dialog',{name:'View options'});
 await openFilter(dialog,'Date taken');
 const taken=dialog.getByRole('group',{name:'Date taken',exact:true});
 await taken.getByLabel('From',{exact:true}).fill('2025-01-01');
 await taken.getByLabel('To',{exact:true}).fill('2025-12-31');
 await dialog.getByRole('button',{name:'Done'}).click();
 await expect(dialog).toHaveCount(0);
 await page.screenshot({path:info.outputPath('photos-date-range.png')});
 expect.soft(unfiltered).toEqual(['Preview Afternoon.jpg','Preview Morning.jpg']);
 await expect(cards).toHaveCount(2);
 await expect(cards.first()).toHaveAccessibleName('Preview Afternoon.jpg');
 await expect(cards.last()).toHaveAccessibleName('Preview Morning.jpg');
 await page.getByRole('button',{name:'View options'}).click();
 await openFilter(dialog,'Date added');
 const added=dialog.getByRole('group',{name:'Date added',exact:true});
 await added.scrollIntoViewIfNeeded();
 await page.screenshot({animations:'disabled',path:info.outputPath('photos-date-options.png')});
 await added.getByLabel('To',{exact:true}).fill('2025-12-31');
 await chooseSort(dialog,'Date added','Newest first');
 await dialog.getByRole('button',{name:'Done'}).click();
 await expect(page.getByRole('heading',{name:'No media matches these filters.'})).toBeVisible();
 await page.reload();
 await page.getByRole('button',{name:'Remove date added filter'}).click();
 await expect(cards).toHaveCount(2);
 await expect(cards.first()).toHaveAccessibleName('Preview Morning.jpg');
 await expect(page.getByRole('button',{name:'Remove date taken filter'})).toBeVisible();
});
test('Library date jump loads the target page and sort controls reset pagination',async({page,app},testInfo)=>{
 await setup(page,app);
 const recent={id:randomUUID(),name:'recent.png',size:10,kind:'file',mime:'image/png',preview_kind:'image',created:new Date(2026,8,21).getTime(),modified:1,parent:null,connector_id:null},older={...recent,id:randomUUID(),name:'older.png',created:new Date(2026,0,20).getTime()};
 const queries:string[]=[];
 await page.route(/\/api\/(?:entries|library-feed)\?/,route=>{const url=new URL(route.request().url());queries.push(url.search);return route.fulfill({json:{entries:[url.searchParams.has('cursor')?older:recent],nextCursor:url.searchParams.has('cursor')?null:'older-page',breadcrumbs:[],limit:1}});});
 await page.goto(app.url+'/library?mode=media');
 await page.getByRole('button',{name:'View options'}).click();await page.getByRole('dialog',{name:'View options'}).getByRole('button',{name:'Month',exact:true}).click();await page.getByRole('button',{name:'Done'}).click();
 // Let View options finish its close transition so its Close buttons are gone before the next View options lookup.
 await expect(page.getByRole('dialog',{name:'View options'})).toHaveCount(0);
 const dateHeading=page.locator('.media-group-heading').first();
 // The month heading's calendar opens Jump to a date (the same sheet as the rail's).
 await expect(dateHeading.getByRole('button',{name:'Jump to a date from September 2026'})).toHaveText('');
 await page.screenshot({path:testInfo.outputPath('library-group-date-action.png')});
 await page.getByRole('button',{name:'Jump to a date from September 2026'}).click();
 const jump=page.getByRole('dialog',{name:'Jump to a date',exact:true});await expect(jump).toBeVisible();
 await expect(jump.getByRole('button',{name:'Sep 2026',exact:true})).toBeEnabled();
 await jump.getByLabel('Or pick a day').fill('2026-01-20');await expect(jump).toHaveCount(0);
 await expect(page.getByRole('button',{name:'Preview older.png',exact:true})).toBeVisible();
 expect(queries.some(query=>query.includes('cursor=older-page'))).toBe(true);
 await page.getByRole('button',{name:'View options'}).click();await chooseSort(page.getByRole('dialog',{name:'View options'}),'Name','A–Z');await page.getByRole('button',{name:'Done'}).click();
 await expect.poll(()=>queries.at(-1)).toContain('sort=name');
 await expect(page.getByRole('button',{name:'Preview older.png',exact:true})).toHaveCount(0);
});
test('mobile Library opens a bottom sheet with sort, group and filters',async({page,app},testInfo)=>{
 await setup(page,app);
 await page.setViewportSize({width:375,height:800});
 const item={id:randomUUID(),name:'sample.png',size:10,kind:'file',mime:'image/png',preview_kind:'image',created:Date.now(),modified:1,parent:null,connector_id:null};
 const queries:string[]=[];
 await page.route(/\/api\/(?:entries|library-feed)\?/,route=>{queries.push(new URL(route.request().url()).search);return route.fulfill({json:{entries:[item],nextCursor:null,breadcrumbs:[],limit:100}});});
 await page.route('**/api/organization/tags*',route=>route.fulfill({status:500,json:{error:'Unavailable'}}));
 await page.goto(app.url+'/library?mode=media');
 await page.getByRole('button',{name:'View options'}).click();
 const panel=page.getByRole('dialog',{name:'View options'});
 await expect(panel).toBeVisible();
 const box=await panel.boundingBox();expect(box!.y).toBeGreaterThan(0);expect(box!.y+box!.height).toBeGreaterThan(790);
 // A tag failure shows while the Tags row is folded.
 await expect(panel.getByRole('status').filter({hasText:'Tags could not be loaded.'})).toBeVisible();
 await expect(panel.locator('summary',{hasText:'Tags'})).toContainText('Unavailable');
 await page.waitForTimeout(380);
 await page.screenshot({path:testInfo.outputPath('library-sort-sheet-mobile.png')});
 await groupBy(panel).getByRole('button',{name:'None',exact:true}).click();
 await expect(page.locator('.media-group-heading')).toHaveCount(0);
 await chooseSort(panel,'Date taken','Oldest first');
 await expect.poll(()=>queries.at(-1)).toContain('sort=created&direction=asc');
 // A field starts in its natural order; moving between the two dates keeps the order.
 await chooseSort(panel,'Date added');await expectSort(panel,'Date added','Oldest first');await expect.poll(()=>queries.at(-1)).toContain('sort=uploaded&direction=asc');
 await chooseSort(panel,'Size');await expectSort(panel,'Size','Largest first');await expect(groupBy(panel)).toHaveCount(0);await expect.poll(()=>queries.at(-1)).toContain('sort=size&direction=desc');
 await chooseSort(panel,'Name');await expectSort(panel,'Name','A–Z');await expect.poll(()=>queries.at(-1)).toContain('sort=name&direction=asc');
 await chooseSort(panel,'Type');await expectSort(panel,'Type','A–Z');await expect.poll(()=>queries.at(-1)).toContain('sort=type&direction=asc');
 await chooseSort(panel,'Date taken');await expectSort(panel,'Date taken','Newest first');await expect.poll(()=>queries.at(-1)).toContain('sort=created&direction=desc');
 // Choosing the order already in place loads nothing.
 const settled=queries.length;await panel.getByRole('radiogroup',{name:'Sort order',exact:true}).getByRole('radio',{name:'Newest first',exact:true}).click();
 await page.waitForTimeout(400);expect(queries.length).toBe(settled);
 await panel.getByRole('searchbox',{name:'Filter by name'}).fill('sample');
 await expect.poll(()=>queries.at(-1)).toContain('filterName=sample');
 await panel.getByRole('button',{name:'Done'}).click();
 await expect(page.getByRole('button',{name:/View options/})).toContainText('1');
 await expect(page.getByRole('button',{name:'Preview sample.png'})).toBeVisible();
});
test('Library and Album sort by size and filter file formats before loading more',async({page,app},testInfo)=>{
 await setup(page,app);
 const names=['largest.png','other.jpg','smallest.png'],ids:string[]=[];
 for(const [index,name] of names.entries()){
  const jpeg=name.endsWith('.jpg'),side=[256,80,32][index];
  const image=sharp({create:{width:side,height:side,channels:3,background:'#507762'}});
  const data=await (jpeg?image.jpeg():image.png()).toBuffer();
  const response=await page.request.put(app.url+'/api/upload?name='+name,{headers:{'X-Openbacky':'1','X-Upload-Id':randomUUID(),'Content-Type':jpeg?'image/jpeg':'image/png'},data});
  expect(response.status()).toBe(201);ids.push((await response.json()).entry.id);
 }
 const response=await page.request.post(app.url+'/api/albums',{headers:{'X-Openbacky':'1'},data:{title:'File size examples',entryIds:ids}});
 expect(response.status()).toBe(201);
 const {album}=await response.json();
 const forcePageSize=(url:URL)=>url.pathname==='/api/library-feed'||url.pathname==='/api/albums/'+album.id;
 await page.route(forcePageSize,route=>{const url=new URL(route.request().url());url.searchParams.set('limit','1');return route.continue({url:url.href});});
 const preview=(name:string)=>page.getByRole('button',{name:'Preview '+name,exact:true});
 const panel=page.getByRole('dialog',{name:'View options'});
 const open=()=>page.getByRole('button',{name:'View options',exact:true}).click();
 const picker=panel.getByRole('combobox',{name:'File types'});
 async function selectOptions(sort:string,done:string,capture:string){
  await open();
  await chooseSort(panel,'Size',sort);
  await expect(groupBy(panel)).toHaveCount(0);
  await page.screenshot({path:testInfo.outputPath(capture+'-sort.png'),animations:'disabled',scale:'css'});
  await expect(picker.locator('optgroup[label="Photos"] option[value="jpeg"]')).toHaveCount(1);
  await expect(picker.locator('optgroup[label="Videos"] option[value="mp4"]')).toHaveCount(1);
  await picker.selectOption('png');
  await picker.scrollIntoViewIfNeeded();
  expect((await picker.boundingBox())?.height).toBeGreaterThanOrEqual(48);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  await page.screenshot({path:testInfo.outputPath(capture+'-types.png'),animations:'disabled',scale:'css'});
  await panel.getByRole('button',{name:done,exact:true}).click();
  await expect(page.getByRole('button',{name:'Remove file type filter'})).toContainText('PNG');
  await expect(page).toHaveURL(/fileType=png/);
 }
 await page.goto(app.url+'/library');
 await selectOptions('Largest first','Done','library');
 await expect(preview('largest.png')).toBeVisible();
 await expect(preview('smallest.png')).toHaveCount(0);
 await page.getByRole('button',{name:'Load more media'}).click();
 await expect(preview('smallest.png')).toBeVisible();
 await expect(preview('other.jpg')).toHaveCount(0);
 await page.reload();
 await expect(preview('largest.png')).toBeVisible();
 await open();
 await expect(picker).toHaveValue('png');
 await expectSort(panel,'Size','Largest first');
 await panel.getByRole('button',{name:'Done',exact:true}).click();
 await page.getByRole('button',{name:'Remove file type filter'}).click();
 await expect(page).not.toHaveURL(/fileType=/);

 await page.goto(app.url+'/albums/'+album.id);
 // Albums choose Photos or Videos under Show (option B); the format list stays in Library and hidden collections.
 await open();
 await chooseSort(panel,'Size','Smallest first');
 await expect(groupBy(panel)).toHaveCount(0);
 await expect(picker).toHaveCount(0);
 const show=panel.getByRole('group',{name:'Show',exact:true});
 await show.getByRole('button',{name:'Photos',exact:true}).click();await expect(show.getByRole('button',{name:'Photos',exact:true})).toHaveAttribute('aria-pressed','true');
 await page.screenshot({path:testInfo.outputPath('album-sort.png'),animations:'disabled',scale:'css'});
 await panel.getByRole('button',{name:'Show results',exact:true}).click();
 await expect(page.getByRole('button',{name:'Remove Photos filter',exact:true})).toBeVisible();
 await expect(page).toHaveURL(/kind=image/);
 await expect(preview('smallest.png')).toBeVisible();
 await expect(preview('largest.png')).toHaveCount(0);
 for(let page_=0;page_<2&&!await preview('largest.png').count();page_++){const count=await page.locator('.album-media .media-card').count();await page.getByRole('button',{name:'Load more',exact:true}).click();await expect(page.locator('.album-media .media-card')).toHaveCount(count+1);}
 await expect(preview('largest.png')).toBeVisible();
 await open();
 await panel.getByRole('button',{name:'Clear filters'}).click();
 await expect(show.getByRole('button',{name:'All',exact:true})).toHaveAttribute('aria-pressed','true');
 await expectSort(panel,'Size','Smallest first');
 await panel.getByRole('button',{name:'Show results'}).click();
 await expect(page.locator('.album-type-chip')).toHaveCount(0);
});

test('Slideshow remembers photo duration and keeps playback controls available',async({page,app},testInfo)=>{
 await setup(page,app);
 await page.goto(app.url+'/you');
 const duration=page.getByRole('combobox',{name:'Photo duration'});
 await expect(duration).toHaveValue('3');
 await duration.scrollIntoViewIfNeeded();
 await page.screenshot({path:testInfo.outputPath('slideshow-settings.png'),scale:'css'});
 await duration.selectOption('5');
 await page.reload();
 await expect(duration).toHaveValue('5');
 await page.clock.install();
 const image=await sharp({create:{width:640,height:360,channels:3,background:'#507762'}}).png().toBuffer();
 const uploadedEntries:any[]=[];
 for(const name of ['first-slide.png','second-slide.png']){
  const upload=await page.request.put(app.url+'/api/upload?name='+name,{headers:{'X-Openbacky':'1','X-Upload-Id':randomUUID(),'Content-Type':'image/png'},data:image});
  expect(upload.status()).toBe(201);
  uploadedEntries.push({...((await upload.json()).entry),preview_kind:'image'});
 }
 const pdf={id:randomUUID(),name:'between-slides.pdf',size:10,kind:'file',mime:'application/pdf',preview_kind:'pdf',created:Date.now(),modified:Date.now(),parent:null,connector_id:null};
 await page.route(/\/api\/(?:entries|library-feed)\?/,route=>{const cursor=new URL(route.request().url()).searchParams.get('cursor'),first=!cursor,pdfPage=cursor==='slide-page-2';return route.fulfill({json:{entries:[first?uploadedEntries[1]:pdfPage?pdf:uploadedEntries[0]],nextCursor:first?'slide-page-2':pdfPage?'slide-page-3':null,breadcrumbs:[],limit:1}});});
 await page.goto(app.url+'/library?mode=media');
 await page.getByRole('button',{name:'Preview second-slide.png',exact:true}).click();
 await expect(page.locator('#media-title')).toHaveText('second-slide.png');
 await expect(page.locator('.media-stage .thumbnail img.ready')).toBeVisible();
 await page.screenshot({path:testInfo.outputPath('before-slideshow.png')});
 await page.getByRole('button',{name:'More actions',exact:true}).click();await page.getByRole('button',{name:'Start slideshow'}).click();
 await expect(page.locator('.media-viewer')).toHaveClass(/presenting/);
 await expect(page.getByRole('group',{name:'Slideshow controls'})).toBeVisible();
 await expect(page.getByRole('dialog',{name:'More',exact:true})).toBeHidden();
 await page.screenshot({path:testInfo.outputPath('after-slideshow.png')});
 await page.getByRole('button',{name:'Pause slideshow'}).click();
 await page.mouse.move(2,2);
 await page.clock.fastForward(5500);
 await expect(page.getByRole('group',{name:'Slideshow controls'})).toHaveCSS('opacity','1');
 await expect(page.locator('#media-title')).toHaveText('second-slide.png');
 await page.getByRole('button',{name:'Next slide'}).click();
 await expect(page.locator('#media-title')).toHaveText('first-slide.png');
 await expect(page.getByRole('button',{name:'Resume slideshow'})).toBeVisible();
 await page.getByRole('button',{name:'Previous slide'}).click();
 await expect(page.locator('#media-title')).toHaveText('second-slide.png');
 await expect(page.locator('.media-stage .thumbnail img.ready')).toBeVisible();
 await page.getByRole('button',{name:'Resume slideshow'}).click();
 await page.mouse.move(2,2);
 await page.clock.fastForward(4000);
 await expect(page.locator('#media-title')).toHaveText('second-slide.png');
 const controls=page.getByRole('group',{name:'Slideshow controls'});
 await expect(controls).toHaveClass(/idle/);
 if(testInfo.project.name==='mobile-webkit')await page.locator('.media-stage').tap();
 else await page.locator('.media-stage').click();
 await expect(controls).not.toHaveClass(/idle/);
 await expect(controls.getByText(/Mirror this screen/)).toHaveCount(0);
 await page.clock.fastForward(1100);
 await expect(page.locator('#media-title')).toHaveText('first-slide.png',{timeout:2000});
 await page.keyboard.press('ArrowLeft');
 await expect(page.locator('#media-title')).toHaveText('second-slide.png');
 await page.getByRole('button',{name:'Stop slideshow'}).click();
 await expect(page.locator('.media-viewer')).not.toHaveClass(/presenting/);
 await expect(page.getByRole('button',{name:'More actions',exact:true})).toBeVisible();
});
test('PDF preview does not offer slideshow',async({page,app})=>{
 await setup(page,app);
 const pdf={id:randomUUID(),name:'document.pdf',size:10,kind:'file',mime:'application/pdf',preview_kind:'pdf',created:Date.now(),modified:Date.now(),parent:null,connector_id:null};
 await page.route(/\/api\/(?:entries|library-feed)\?/,route=>route.fulfill({json:{entries:[pdf],nextCursor:null,breadcrumbs:[],limit:100}}));
 await page.goto(app.url+'/library?mode=files');
 await page.locator('.file-name').filter({hasText:'document.pdf'}).click();
 await expect(page.locator('#media-title')).toHaveText('document.pdf');
 await page.getByRole('button',{name:'More actions',exact:true}).click();await expect(page.getByRole('dialog',{name:'More'})).toBeVisible();
 await expect(page.getByRole('button',{name:'Start slideshow'})).toHaveCount(0);
});
async function startMixedSlideshow(page:Page,app:{url:string}){
 await setup(page,app);
 const photo=await sharp({create:{width:640,height:360,channels:3,background:'#507762'}}).png().toBuffer();
 expect((await page.request.put(app.url+'/api/upload?name=after-video.png',{headers:{'X-Openbacky':'1','X-Upload-Id':randomUUID(),'Content-Type':'image/png'},data:photo})).status()).toBe(201);
 const directory=mkdtempSync(join(tmpdir(),'openbacky-slideshow-video-'));
 try{
  const file=join(directory,'short.mp4');execFileSync('ffmpeg',['-hide_banner','-loglevel','error','-f','lavfi','-i','color=c=blue:s=640x360:d=4','-c:v','libx264','-pix_fmt','yuv420p','-y',file]);
  expect((await page.request.put(app.url+'/api/upload?name=short.mp4',{headers:{'X-Openbacky':'1','X-Upload-Id':randomUUID(),'Content-Type':'video/mp4'},data:readFileSync(file)})).status()).toBe(201);
 }finally{rmSync(directory,{recursive:true,force:true});}
 expect((await page.request.put(app.url+'/api/upload?name=before-video.png',{headers:{'X-Openbacky':'1','X-Upload-Id':randomUUID(),'Content-Type':'image/png'},data:photo})).status()).toBe(201);
 await page.goto(app.url+'/library?mode=media');
 await page.getByRole('button',{name:'Preview before-video.png',exact:true}).click();
 await expect(page.locator('.media-stage .thumbnail img.ready')).toBeVisible();
 await page.getByRole('button',{name:'More actions',exact:true}).click();
 await page.getByRole('button',{name:'Start slideshow'}).click();
 await expect(page.locator('#media-title')).toHaveText('short.mp4',{timeout:5500});
}
test('Slideshow advances from a photo through a video to the last photo automatically',async({page,app},testInfo)=>{
 test.skip(!['chromium','mobile-webkit'].includes(testInfo.project.name));
 await startMixedSlideshow(page,app);
 await expect(page.getByRole('group',{name:'Slideshow controls'})).toHaveClass(/idle/);
 await expect(page.locator('.video-controls')).toHaveCSS('opacity','0');
 // Read the position before the viewer handles the event and unloads the video.
 const played=await page.locator('.custom-video video').evaluate(node=>new Promise<number>(resolve=>{
  node.addEventListener('ended',()=>resolve((node as HTMLVideoElement).currentTime),{capture:true,once:true});
 }));
 expect(played).toBeGreaterThan(3);
 await expect(page.locator('#media-title')).toHaveText('after-video.png',{timeout:20000});
 await expect(page.getByRole('group',{name:'Slideshow controls'})).toHaveCSS('opacity','1');
 await expect(page.locator('.media-viewer')).toHaveClass(/presenting/);
 await expect(page.getByRole('button',{name:'Resume slideshow'})).toBeVisible();
});
test('Slideshow restores controls when a video ends with Playback settings open',async({page,app},testInfo)=>{
 test.skip(!['chromium','mobile-webkit'].includes(testInfo.project.name));
 await startMixedSlideshow(page,app);
 const touch=testInfo.project.name==='mobile-webkit',video=page.locator('.custom-video video');
 if(touch)await video.tap();else await video.click();
 await page.getByRole('button',{name:/Playback settings/}).click();
 const playback=page.getByRole('dialog',{name:'Playback',exact:true});
 await expect(playback).toBeVisible();
 await expect(page.locator('.presentation-controls')).toHaveJSProperty('inert',true);
 await expect(page.locator('#media-title')).toHaveText('after-video.png',{timeout:20000});
 await expect(playback).toHaveCount(0);
 await expect(page.locator('.presentation-controls')).toHaveJSProperty('inert',false);
 const stop=page.getByRole('button',{name:'Stop slideshow'});
 await stop.focus();await expect(stop).toBeFocused();
 if(touch)await stop.tap();else await stop.click();
 await expect(page.locator('.media-viewer')).not.toHaveClass(/presenting/);
 await expect(page.getByRole('button',{name:'More actions',exact:true})).toBeVisible();
 await page.screenshot({path:testInfo.outputPath('after-stop.png'),scale:'css'});
});
test('Albums list offers sorting and date grouping',async({page,app})=>{
 await setup(page,app);
 for(const title of ['Alpha','Zulu'])expect((await page.request.post(app.url+'/api/albums',{headers:{'X-Openbacky':'1'},data:{title}})).status()).toBe(201);
 await page.goto(app.url+'/albums');
 await page.getByRole('button',{name:'View options'}).click();
 const panel=page.getByRole('dialog',{name:'View options'});
 await expect(panel.getByRole('button',{name:'Month',exact:true})).toBeVisible();
 await chooseSort(panel,'Name','Z–A');
 await expect(panel.getByRole('button',{name:'Month',exact:true})).toHaveCount(0);
 await panel.getByRole('button',{name:'Show results'}).click();
 await expect(page.locator('.album-name')).toHaveText(['Zulu','Alpha']);
});
test('Shared links sorts, groups and filters in the collection panel',async({page,app},testInfo)=>{
 await setup(page,app);
 const recent={id:randomUUID(),name:'family.png',size:100,created:new Date(2026,8,21).getTime(),expires:0},older={...recent,id:randomUUID(),name:'archive.png',created:new Date(2026,0,20).getTime()};
 const queries:string[]=[];
 await page.route('**/api/shares?*',route=>{const url=new URL(route.request().url());queries.push(url.search);return route.fulfill({json:{shares:url.searchParams.get('filterName')==='family'?[recent]:[recent,older],nextCursor:null}});});
 await page.goto(app.url+'/shares');
 await page.getByRole('button',{name:'View options'}).click();
 const panel=page.getByRole('dialog',{name:'View options'});
 await page.waitForTimeout(320);
 await page.screenshot({path:testInfo.outputPath('shares-sort-panel-open.png')});
 await panel.getByRole('button',{name:'Month',exact:true}).click();
 await expect(page.locator('.share-date-group h3')).toHaveCount(2);
 await chooseSort(panel,'Name','A–Z');
 await expect(panel.getByRole('button',{name:'Month',exact:true})).toHaveCount(0);
 await panel.getByRole('searchbox',{name:'Filter by name'}).fill('family');
 await expect.poll(()=>queries.at(-1)).toContain('filterName=family');
 await panel.getByRole('button',{name:'Favourites'}).click();
 await expect.poll(()=>queries.at(-1)).toContain('favourite=1');
 await page.screenshot({path:testInfo.outputPath('shares-sort-panel.png')});
 await panel.getByRole('button',{name:'Show results'}).click();
 await expect(page.locator('.share-row')).toContainText(['family.png']);
 await expect(page.locator('.share-row')).toHaveCount(1);
});
test('Library media actions stay reachable in a bottom sheet',async({page,app})=>{
 await setup(page,app);
 await page.setViewportSize({width:575,height:868});
 const created=Date.now(),entries=Array.from({length:10},(_,index)=>({id:randomUUID(),name:index===9?'last-video.mp4':`photo-${index}.jpg`,size:100,kind:'file',mime:index===9?'video/mp4':'image/jpeg',preview_kind:index===9?'video':'image',media_width:index===9?1280:400,media_height:index===9?720:600,created,modified:created,parent:null,connector_id:null}));
 await page.route(/\/api\/(?:entries|library-feed)\?/,route=>route.fulfill({json:{entries,nextCursor:null,breadcrumbs:[],limit:100}}));
 await page.goto(app.url+'/library?mode=media');
 const panel=await openTileActions(page,'last-video.mp4'),deleteAction=panel.getByRole('button',{name:'Move to Trash'});
 await expect(panel).toBeVisible();
 const bounds=await panel.boundingBox(),nav=await page.getByRole('navigation',{name:'Main',exact:true}).boundingBox();
 expect(bounds&&nav).toBeTruthy();
 expect(bounds!.height).toBeGreaterThan(300);
 expect(bounds!.y).toBeGreaterThanOrEqual(0);
 await expect.poll(async()=>{const box=await panel.boundingBox();return box!.y+box!.height;}).toBeLessThanOrEqual(869);
 await panel.locator('.shell-sheet-body').evaluate(element=>element.scrollTop=element.scrollHeight);
 await expect(deleteAction).toBeVisible();
 // The sheet grows from its tile and cascades its options in (about 0.7s); hit-test once it rests.
 await panel.evaluate(node=>Promise.all(node.getAnimations({subtree:true}).filter(animation=>animation.effect?.getComputedTiming().endTime!==Infinity).map(animation=>animation.finished.catch(()=>{}))));
 const hit=await deleteAction.evaluate(element=>{const rect=element.getBoundingClientRect();return document.elementFromPoint(rect.x+rect.width/2,rect.y+rect.height/2)?.closest('button')===element;});
 expect(hit).toBe(true);
});
test('shared page invites hosted visitors without blocking downloads and links to the website',async({page,app})=>{
 const headers={'X-Openbacky':'1'};
 expect((await page.request.post(app.url+'/api/auth/setup',{headers,data:{email:'share-fixture@example.test',password:'share-fixture-password',setupToken:'browser-setup-long-enough-key'}})).ok()).toBe(true);
 const uploaded=await page.request.put(app.url+'/api/upload?name=weekend.txt',{headers:{...headers,'X-Upload-Id':randomUUID(),'Content-Type':'text/plain'},data:'shared fixture'});expect(uploaded.status()).toBe(201);
 const file=(await uploaded.json()).entry;
 const shared=await page.request.post(app.url+'/api/shares',{headers,data:{entryId:file.id,hours:1,allowDownload:true}});expect(shared.status()).toBe(201);
 const path=(await shared.json()).path;await page.context().clearCookies();
 await page.route('**/api/auth/status',route=>route.fulfill({json:{authProvider:'magic',signupEnabled:true,user:null}}));
 await page.route('https://openbacky.com/',route=>route.fulfill({contentType:'text/html',body:'openBacky website'}));
 await page.goto(app.url+path);
 const invitation=page.getByRole('complementary',{name:'Shared with openBacky'}),appLink=page.getByRole('link',{name:'Get the Android app',exact:true}),start=invitation.getByRole('link',{name:'Start free'});
 await expect(invitation).toBeVisible();await expect(appLink).toBeVisible();
 await expect(appLink).toHaveAttribute('href','https://play.google.com/store/apps/details?id=app.openbacky.android');
 await expect(appLink).toHaveAttribute('target','_blank');await expect(appLink).toHaveAttribute('rel','noopener noreferrer');await expect(appLink).toHaveAttribute('referrerpolicy','no-referrer');
 await expect(start).toHaveAttribute('href','https://openbacky.com/');await expect(start).toHaveAttribute('referrerpolicy','no-referrer');
 // Phones fold the app links into one header button; the invitation stays at the end of the content.
 for(const width of [1280,390,320]){
  await page.setViewportSize({width,height:900});
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  for(const element of [width>720?appLink:page.getByRole('button',{name:'openBacky apps'}),start]){const bounds=await element.boundingBox();expect(bounds!.x).toBeGreaterThanOrEqual(0);expect(bounds!.x+bounds!.width).toBeLessThanOrEqual(width);expect(bounds!.height).toBeGreaterThanOrEqual(44);}
 }
 const downloadPromise=page.waitForEvent('download',{timeout:8000});await page.getByRole('link',{name:'Download file',exact:true}).click();const download=await downloadPromise;expect(download.suggestedFilename()).toBe('weekend.txt');expect(await download.failure()).toBeNull();expect(readFileSync((await download.path())!,'utf8')).toBe('shared fixture');
 const request=page.waitForRequest('https://openbacky.com/');await start.click();expect((await request).headers().referer).toBeUndefined();
});
test('shared page keeps access independent of signup availability and auth status failures',async({page,app})=>{
 let status:any={authProvider:'native',signupEnabled:false,user:null},authFails=false,shareStatus=200;
 await page.route('**/api/auth/status',route=>route.fulfill({status:authFails?503:200,json:authFails?{error:'Unavailable'}:status}));
 await page.route('**/api/public/**',route=>route.fulfill({status:shareStatus,json:shareStatus===200?{id:randomUUID(),name:'Shared document',size:100,type:'file',kind:null,allowDownload:true}:{error:shareStatus===401?'Password required':'Link unavailable'}}));
 for(const next of [{authProvider:'native',signupEnabled:false,user:null},{authProvider:'magic',signupEnabled:false,user:null},{authProvider:'magic',signupEnabled:true,user:{id:'member'}}]){
  // Only hosted visitors who are not signed in see the invitation; self-hosted installs never do.
  status=next;await page.goto(app.url+'/s/'+'r'.repeat(43));await expect(page.getByRole('link',{name:'Download file',exact:true})).toBeVisible();await expect(page.getByRole('link',{name:'Start free'})).toHaveCount(next.authProvider==='magic'&&!next.user?1:0);
 }
 authFails=true;await page.reload();await expect(page.getByRole('link',{name:'Download file',exact:true})).toBeVisible();await expect(page.getByRole('link',{name:'Start free'})).toHaveCount(0);await expect(page.getByRole('alert')).toHaveCount(0);
 authFails=false;status={authProvider:'magic',signupEnabled:true,user:null};
 for(const next of [401,404]){shareStatus=next;await page.reload();await expect(page.getByRole('heading',{name:next===401?'A little privacy.':'Link unavailable'})).toBeVisible();await expect(page.getByRole('link',{name:'Start free'})).toHaveCount(0);await expect(page.getByRole('link',{name:'Get the Android app'})).toHaveCount(0);}
});
test('shared page hides Android installation promotion inside the native app',async({page,app})=>{
 await page.addInitScript(()=>{const w=window as any;w.androidBridge={};w.Capacitor={PluginHeaders:[{name:'App',methods:[{name:'getLaunchUrl',rtype:'promise'},{name:'addListener',rtype:'callback'},{name:'removeListener',rtype:'promise'}]},{name:'SystemBars',methods:[{name:'setStyle',rtype:'promise'}]}],nativeCallback:()=>Promise.resolve('share-fixture-listener'),nativePromise:async()=>({})};});
 await page.route('**/api/auth/status',route=>route.fulfill({json:{authProvider:'magic',signupEnabled:true,user:null}}));
 await page.route('**/api/public/**',route=>route.fulfill({json:{id:randomUUID(),name:'Shared document',size:100,type:'file',kind:null,allowDownload:true}}));
 await page.goto(app.url+'/s/'+'n'.repeat(43));await expect(page.getByRole('link',{name:'Download file',exact:true})).toBeVisible();await expect(page.getByRole('link',{name:'Start free'})).toBeVisible();await expect(page.getByRole('link',{name:'Get the Android app'})).toHaveCount(0);
});
test('view-only shares have no quality or download controls',async({page,app})=>{
 const token='t'.repeat(43),photo=randomUUID();
 await page.route('**/api/public/**',route=>{const url=new URL(route.request().url());return route.fulfill({json:url.pathname.endsWith('/media')?{kind:'image',status:'ready'}:{id:photo,name:'Private preview',size:1,type:'file',kind:'image',created:Date.now(),allowDownload:false}});});
 await page.goto(app.url+'/s/'+token);
 await page.getByRole('button',{name:'Preview',exact:true}).click();
 await expect(page.locator('.quality-actions')).toHaveCount(0);await expect(page.getByRole('link',{name:'Original',exact:true})).toHaveCount(0);
});
test('a shared collection that is still filling says so and shows new photos as they arrive',async({page,app})=>{
 const token='a'.repeat(43),first=randomUUID(),second=randomUUID(),photo=(id:string,name:string)=>({id,name,size:100,type:'file',kind:'image',created:Date.now()});
 let stage=0;
 await page.route('**/api/public/**',route=>{
  const url=new URL(route.request().url());
  if(url.pathname!=='/api/public/'+token)return route.fulfill({status:202,json:{status:'pending'}});
  const entries=[[],[photo(first,'first.jpg')],[photo(first,'first.jpg'),photo(second,'second.jpg')]][stage];
  return route.fulfill({json:{id:'collection',name:'Shared by Sam',type:'album',allowDownload:true,arriving:stage<2,entries,nextCursor:null}});
 });
 await page.goto(app.url+'/s/'+token);
 await expect(page.getByText('Photos are on the way. This page updates by itself.',{exact:true})).toBeVisible();
 stage=1;
 await expect(page.getByRole('status').filter({hasText:'More photos are on the way. This page updates by itself.'})).toBeVisible({timeout:12000});
 await expect(page.getByRole('button',{name:/first\.jpg/}).first()).toBeVisible();
 stage=2;
 await expect(page.getByRole('button',{name:/second\.jpg/}).first()).toBeVisible({timeout:12000});
 await expect(page.getByText('More photos are on the way.',{exact:false})).toHaveCount(0);
});
test('public media groups offer a date picker beside the heading',async({page,app})=>{
 const token='p'.repeat(43),photo=randomUUID();
 await page.route('**/api/public/**',route=>route.fulfill({json:{id:randomUUID(),name:'Shared photos',type:'album',allowDownload:false,entries:[{id:photo,name:'photo.jpg',size:100,type:'file',kind:'image',created:Date.now()}],nextCursor:null}}));
 await page.goto(app.url+'/s/'+token);
 await expect(page.getByLabel('Jump to date',{exact:true})).toHaveCount(0);
 const button=page.locator('.album-group-heading .group-date-jump');
 await expect(button).toBeVisible();
 const input=page.locator('.album-group-heading input[type=date]');
 await input.evaluate((input:HTMLInputElement)=>{input.showPicker=()=>{};});await button.click();
 await expect(input).toHaveCSS('opacity','0');
});
test('guest media groups offer a date picker beside the heading',async({page,app})=>{
 const invite=randomUUID(),photo=randomUUID();
 await page.route('**/api/guest/**',route=>{
  const path=new URL(route.request().url()).pathname;
  return route.fulfill({json:path.endsWith('/invitation')?{title:'Guest album',email:'g***@example.test',durationHours:24,status:'active',accessExpires:Date.now()+86_400_000}:{name:'Guest album',expires:Date.now()+86_400_000,allowDownload:false,entries:[{id:photo,name:'photo.webp',size:100,kind:'image',created:Date.now()}],nextCursor:null}});
 });
 await page.goto(app.url+'/guest/'+invite);
 await expect(page.getByLabel('Jump to date',{exact:true})).toHaveCount(0);
 const button=page.locator('.album-group-heading .group-date-jump');
 await expect(button).toBeVisible();
 const input=page.locator('.album-group-heading input[type=date]');
 await input.evaluate((input:HTMLInputElement)=>{input.showPicker=()=>{};});await button.click();
 await expect(input).toHaveCSS('opacity','0');
});
test('guest contributors remove their uploads from a selection, which then clears',async({page,app})=>{
 const invite=randomUUID(),mine=randomUUID(),theirs=randomUUID(),removed=new Set<string>(),stamp=Date.now();
 await page.route('**/api/guest/**',route=>{
  const url=new URL(route.request().url());
  if(url.pathname.endsWith('/invitation'))return route.fulfill({json:{title:'Guest album',email:'g***@example.test',status:'active'}});
  if(route.request().method()==='DELETE'){removed.add(url.pathname.split('/').at(-1)!);return route.fulfill({json:{ok:true}});}
  if(url.pathname==='/api/guest/'+invite)return route.fulfill({json:{name:'Guest album',type:'album',permission:'CONTRIBUTE',expires:stamp+86_400_000,allowDownload:false,entries:[{id:mine,name:'mine.webp',size:1,type:'file',kind:'image',created:stamp,canRemove:true},{id:theirs,name:'theirs.webp',size:1,type:'file',kind:'image',created:stamp,canRemove:false}].filter(item=>!removed.has(item.id)),nextCursor:null}});
  return route.fulfill({status:404,json:{error:'Not found.'}});
 });
 await page.goto(app.url+'/guest/'+invite);
 // Without downloads only the guest's own upload can be selected.
 await page.getByRole('button',{name:'Select',exact:true}).click();await expect(page.getByRole('button',{name:'Select theirs.webp',exact:true})).toHaveCount(0);await page.getByRole('button',{name:'Select mine.webp',exact:true}).click();
 const bar=page.getByRole('region',{name:'Selected shared item actions'});await expect(bar).toContainText('1 selected');
 await bar.getByRole('button',{name:'Remove my upload'}).click();await page.getByRole('alertdialog',{name:'Remove this contribution?'}).getByRole('button',{name:'Remove',exact:true}).click();
 await expect(page.locator('.media-card')).toHaveCount(1);await expect(bar).toHaveCount(0);expect([...removed]).toEqual([mine]);
});
test('guest album previews use the guest media route exactly once', async ({ page, app }) => {
  const invite = randomUUID(), photo = randomUUID();
  const preview = Buffer.from('UklGRiIAAABXRUJQVlA4IBYAAADQAQCdASoBAAEAAUAmJZQCdAEO/gA=', 'base64');
  await page.addInitScript(()=>Object.defineProperty(window,'sessionStorage',{configurable:true,get(){throw new DOMException('Storage is disabled.','SecurityError');}}));
  await page.route('**/api/guest/**', async route => {
    const url = new URL(route.request().url());
    if (url.pathname === `/api/guest/${invite}/invitation`) return route.fulfill({ json: { title: 'Guest album', email: 'g***@example.test', durationHours: 24, status: 'active', accessExpires: Date.now() + 86_400_000 } });
    if (url.pathname === `/api/guest/${invite}`) return route.fulfill({ json: { name: 'Guest album', expires: Date.now() + 86_400_000, allowDownload: true, entries: [{ id: photo, name: 'guest-photo.webp', size: preview.length, kind: 'image', media_width: 4, media_height: 3, created: Date.now() }] } });
    if (url.pathname === `/api/guest/${invite}/items/${photo}/media`) return route.fulfill({ json: { kind: 'image', status: 'ready' } });
    if (url.pathname === `/api/guest/${invite}/items/${photo}/thumbnail`) return route.fulfill({ headers: { 'Content-Type': 'image/webp' }, body: preview });
    return route.fulfill({ status: 404, json: { error: 'Not found.' } });
  });
  await page.goto(app.url + `/guest/${invite}`);
  await expect(page.locator('.album-media img')).toBeVisible();
  await expect(page.getByLabel('Jump to date',{exact:true})).toHaveCount(0);
  await expect(page.locator('.album-group-heading .group-date-jump')).toBeVisible();
  const select=page.getByRole('button',{name:/Select guest-photo.webp/}),open=page.getByRole('button',{name:/^Preview guest-photo.webp$/i});
  if(await page.evaluate(()=>matchMedia('(any-hover:hover) and (any-pointer:fine)').matches)){await open.hover();await expect(select).toHaveCSS('pointer-events','auto');await select.click();}
  else await open.evaluate(async node=>{const event=(type:string)=>node.dispatchEvent(new PointerEvent(type,{bubbles:true,button:0,pointerType:'touch',clientX:10,clientY:10}));event('pointerdown');await new Promise(resolve=>setTimeout(resolve,550));event('pointerup');node.click();});
  await expect(page.getByRole('region',{name:'Selected shared item actions'})).toContainText('1 selected');
  await page.getByRole('button',{name:'Clear'}).click();
  await open.click();
  await expect(page.locator('.media-viewer')).toBeVisible();
  await expect(page.locator('.media-viewer .thumbnail img')).toBeVisible();
});

test('album owners choose account role, duration and copy access from one external flow',async({page,app})=>{
  await setup(page,app);const created=await page.request.post(app.url+'/api/albums',{headers:{'X-Openbacky':'1'},data:{title:'Private recipients'}}),album=(await created.json()).album,recipient=randomUUID();let submitted:any;
  await page.route('**/api/recipients?*',route=>route.fulfill({json:{recipients:[{id:recipient,display_name:'Email account',username:null,avatar_version:0,hasAccount:true,matchedBy:'email'}],guests:[],guestSupported:true}}));
  await page.route('**/api/recipient-shares',async route=>{submitted=route.request().postDataJSON();await route.fulfill({status:201,json:{id:randomUUID(),expiresAt:null}});});
  await page.goto(app.url+'/albums/'+album.id);await page.getByRole('button',{name:'Share album',exact:true}).click();const dialog=page.getByRole('dialog',{name:/^Share /});await expect(dialog.getByRole('tab',{name:'Household'})).toHaveAttribute('aria-selected','true');await dialog.getByRole('tab',{name:'People'}).click();await dialog.getByLabel('Find a person',{exact:true}).fill('account@example.test');
  await dialog.getByRole('group',{name:'Recipient'}).getByText('Email account',{exact:true}).click();await dialog.getByLabel('Access',{exact:true}).click();await page.getByRole('option',{name:'Contribute'}).click();await dialog.getByLabel('Access duration').click();await page.getByRole('option',{name:'Until revoked'}).click();await dialog.getByLabel('Allow downloads and copies').check();await dialog.getByRole('button',{name:'Share album'}).click();
  expect(submitted).toEqual({albumId:album.id,recipientId:recipient,permission:'CONTRIBUTE',allowDownload:true,hours:0});await expect(page.getByRole('status').filter({hasText:'Album shared'})).toContainText('Album shared with their openBacky account.');
});

test('album owners can give email-only guests contribute access without manager access',async({page,app})=>{
  await setup(page,app);const created=await page.request.post(app.url+'/api/albums',{headers:{'X-Openbacky':'1'},data:{title:'Guest contributors'}}),album=(await created.json()).album;let submitted:any;
  await page.route('**/api/recipients?*',route=>route.fulfill({json:{recipients:[],guests:[{email:'guest@example.test',hasAccount:false}],guestSupported:true}}));
  await page.route(`**/api/albums/${album.id}/guests`,async route=>{submitted=route.request().postDataJSON();await route.fulfill({status:201,json:{kind:'guest',id:randomUUID(),path:'/guest/example'}});});
  await page.goto(app.url+'/albums/'+album.id);await page.getByRole('button',{name:'Share album',exact:true}).click();const dialog=page.getByRole('dialog',{name:/^Share /});await dialog.getByRole('tab',{name:'People'}).click();await dialog.getByLabel('Find a person',{exact:true}).fill('guest@example.test');
  await dialog.getByRole('group',{name:'Recipient'}).getByText('guest@example.test',{exact:true}).click();await expect(dialog.getByLabel('Allow downloads',{exact:true})).toBeVisible();await expect(dialog.getByLabel('Allow downloads and copies')).toHaveCount(0);await dialog.getByLabel('Access',{exact:true}).click();await expect(page.getByRole('option',{name:'Manage'})).toHaveCount(0);await page.getByRole('option',{name:'Contribute'}).click();await dialog.getByRole('button',{name:'Invite email guest'}).click();
  expect(submitted).toMatchObject({email:'guest@example.test',permission:'CONTRIBUTE',hours:168});
});

test('album sharing opens active quick-link controls',async({page,app},testInfo)=>{
  await setup(page,app);const created=await page.request.post(app.url+'/api/albums',{headers:{'X-Openbacky':'1'},data:{title:'Shared moments'}}),album=(await created.json()).album;
  const quick=await page.request.post(app.url+'/api/albums/'+album.id+'/links',{headers:{'X-Openbacky':'1'},data:{minutes:30,allowDownload:false}});expect(quick.status()).toBe(201);
  await page.goto(app.url+'/albums/'+album.id);const summary=page.getByRole('button',{name:'Share album',exact:true});await expect(summary).toBeVisible();await summary.click();
  // Active quick links remain available in the Link tab. Creating another takes an explicit step.
  const dialog=page.getByRole('dialog',{name:/^Share /}),people=dialog.getByRole('region',{name:'People with access'}),quickRows=people.getByRole('listitem').filter({hasText:/^Link/});await expect(dialog.getByRole('tab',{name:'Household'})).toHaveAttribute('aria-selected','true');
  await expect(quickRows).toHaveCount(1);await expect(quickRows).toContainText('View only');await expect(quickRows.getByText(/Expires in (?:30m 0s|29m \d{1,2}s) · Downloads off/)).toBeVisible();await expect(dialog.getByText('Until '+new Date((await quick.json()).expires).toLocaleDateString(undefined,{month:'short',day:'numeric',year:'numeric'}))).toHaveCount(0);
  await dialog.getByRole('button',{name:'Edit access for Link'}).click();await expect(dialog.getByRole('button',{name:'Replace and copy this link'})).toBeVisible();await expect(dialog.getByRole('button',{name:'Revoke link',exact:true})).toBeVisible();
  await dialog.getByRole('tab',{name:'Link',exact:true}).click();await expect(dialog.getByRole('radio',{name:/People with access/})).toBeChecked();await dialog.getByRole('radio',{name:/Anyone can view/}).check();const view=dialog.getByRole('tabpanel',{name:'Link'});
  const oldLink=view.getByLabel('Your link',{exact:true});
  await expect(oldLink).toBeVisible();
  const original=await oldLink.inputValue();
  await expect(view.getByLabel('Link expires',{exact:true})).toHaveCount(0);
  await view.getByRole('button',{name:'Edit link',exact:true}).click();
  await view.getByLabel('Link expires',{exact:true}).click();
  await page.getByRole('option',{name:'Until revoked',exact:true}).click();
  await view.getByRole('button',{name:'Save changes'}).click();
  await expect(view.getByText(/View only · Until revoked/)).toBeVisible();
  expect(await oldLink.inputValue()===original).toBe(true);
  await view.getByRole('button',{name:'Create new link'}).click();
  await view.getByRole('button',{name:'Cancel',exact:true}).click();
  expect(await oldLink.inputValue()===original).toBe(true);
  await view.getByRole('button',{name:'Create new link'}).click();
  await expect(view).toContainText('Anyone with the link can open this album');
  await dialog.getByLabel('Link expires',{exact:true}).click();await expect(page.getByRole('option',{name:'5 minutes',exact:true})).toBeVisible();const thirtyDays=page.getByRole('option',{name:'30 days',exact:true});await expect(thirtyDays).toBeVisible();await thirtyDays.click();await expect(dialog.getByLabel('Link expires',{exact:true})).toContainText('30 days');
  await page.evaluate(()=>Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async()=>{}}}));const createdLong=page.waitForResponse(response=>response.url().endsWith('/api/albums/'+album.id+'/links')&&response.request().method()==='POST');await dialog.getByRole('button',{name:'Create link',exact:true}).click();const longResponse=await createdLong;expect(longResponse.status()).toBe(201);expect((await longResponse.json()).expires-Date.now()).toBeGreaterThan(43_199*60_000);await expect(quickRows).toHaveCount(2);
  await expect(view.getByLabel('Active view links')).toBeVisible();
  expect(await oldLink.inputValue()!==original).toBe(true);
  await view.getByLabel('Active view links').click();
  await page.getByRole('option',{name:/Link 2/}).click();
  expect(await oldLink.inputValue()===original).toBe(true);
  await expect(people.getByText(/Expires in (?:30d 0h|29d 23h)/)).toBeVisible();
  await page.setViewportSize({width:390,height:844});await dialog.getByRole('button',{name:'Edit access for Link'}).first().click();const copy=await dialog.getByRole('button',{name:'Replace and copy this link'}).first().boundingBox(),revoke=await dialog.getByRole('button',{name:'Revoke link',exact:true}).first().boundingBox();expect(copy).not.toBeNull();expect(revoke).not.toBeNull();
  // Copy and Revoke never overlap on a phone, and the sheet never scrolls sideways.
  expect(revoke!.y>=copy!.y+copy!.height||revoke!.x>=copy!.x+copy!.width).toBe(true);expect(await dialog.evaluate(node=>node.scrollWidth<=node.clientWidth)).toBe(true);await page.screenshot({path:testInfo.outputPath('album-sharing-tabs.png'),fullPage:true});
});

test('Library file sharing uses the album-style people and direct-link flow',async({page,app},testInfo)=>{
  await setup(page,app);const uploaded=await page.request.put(app.url+'/api/upload?name=library-share.txt',{headers:{'X-Openbacky':'1','X-Upload-Id':randomUUID(),'Content-Type':'text/plain'},data:'shared from Library'}),entry=(await uploaded.json()).entry,recipient=randomUUID();let submitted:any,updated:any,grant:any=null;
  await page.route('**/api/recipients?*',route=>route.fulfill({json:{recipients:[{id:recipient,display_name:'Library friend',username:'library.friend',avatar_version:0,household:false,hasAccount:true,matchedBy:'email'}],guests:[],guestSupported:true}}));
  await page.route('**/api/recipient-shares*',async route=>{const method=route.request().method();if(method==='POST'){submitted=route.request().postDataJSON();grant={id:randomUUID(),entry_id:entry.id,display_name:'Library friend',username:'library.friend',permission:'VIEW',allow_download:1,status:'active',created:Date.now()-168*3600000,expires_at:null};return route.fulfill({status:201,json:{id:grant.id,expiresAt:null}});}if(method==='PATCH'){updated=route.request().postDataJSON();if(updated.hours!==undefined)grant.expires_at=Date.now()+updated.hours*3600000;if(updated.allowDownload!==undefined)grant.allow_download=Number(updated.allowDownload);return route.fulfill({json:{ok:true,expiresAt:grant.expires_at}});}return route.fulfill({json:{shares:grant?[grant]:[],nextCursor:null}});});
  await page.route('**/api/recipient-shares/**',async route=>{updated=route.request().postDataJSON();grant.expires_at=Date.now()+720*3600000;await route.fulfill({json:{ok:true,expiresAt:grant.expires_at}});});
  await page.goto(app.url+'/library?mode=files');await page.getByRole('button',{name:'Actions for library-share.txt'}).click();await page.getByRole('button',{name:'Share',exact:true}).click();const dialog=page.getByRole('dialog',{name:/^Share /});await expect(dialog.getByRole('tab',{name:'Household'})).toHaveAttribute('aria-selected','true');await dialog.getByRole('tab',{name:'People'}).click();await expect(dialog.getByRole('tabpanel',{name:'People'})).toContainText('Share with another openBacky account');
  await dialog.getByLabel('Find a person',{exact:true}).fill('friend@example.test');await dialog.getByText('Library friend').click();await dialog.getByLabel('Access duration').click();await page.getByRole('option',{name:'Until revoked'}).click();await dialog.getByRole('button',{name:'Share file'}).click();expect(submitted).toEqual({entryId:entry.id,recipientId:recipient,permission:'VIEW',allowDownload:true,hours:0});await expect(dialog.getByText('View · Until revoked · Downloads & copies on')).toBeVisible();await dialog.getByRole('button',{name:'Edit access for library.friend'}).click();
  await dialog.getByLabel('Duration for library.friend').click();await page.getByRole('option',{name:'30 days',exact:true}).click();await expect.poll(()=>updated).toEqual({permission:'VIEW',allowDownload:true,hours:720});await expect(dialog.getByLabel('Duration for library.friend')).toContainText('30 days');updated=null;// The downloads switch hides its checkbox behind a drawn track, so press the switch itself.
  const downloads=dialog.getByRole('group',{name:'Access settings for Library friend'}).locator('.download-switch');await downloads.click();await expect.poll(()=>updated).toEqual({permission:'VIEW',allowDownload:false});
  await dialog.getByRole('tab',{name:'Link',exact:true}).click();await dialog.getByLabel('Link expires',{exact:true}).click();await page.getByRole('option',{name:'30 days',exact:true}).click();await dialog.getByLabel('Password (optional)').fill('library-link-password');await dialog.getByLabel('Allow downloads',{exact:true}).uncheck();await dialog.getByRole('button',{name:'Create link',exact:true}).click();await expect(dialog.getByLabel('Your link',{exact:true})).toHaveValue(/\/s\//);const linkRow=dialog.getByRole('region',{name:'People with access'}).getByRole('listitem').filter({hasText:/^Link/});await expect(linkRow).toContainText('View only · Password protected');await expect(linkRow).toContainText(/Until .* · Downloads off/);
  await page.setViewportSize({width:390,height:844});expect(await dialog.evaluate(node=>node.scrollWidth<=node.clientWidth)).toBe(true);await page.screenshot({path:testInfo.outputPath('library-file-sharing.png'),fullPage:true});await dialog.getByRole('button',{name:'Edit access for Link'}).click();await dialog.getByRole('button',{name:'Revoke link',exact:true}).click();await dialog.getByRole('button',{name:'Revoke',exact:true}).click();await expect(dialog.getByLabel('Your link',{exact:true})).toHaveCount(0);await expect(linkRow).toHaveCount(0);
});

test('file sharing shows inherited folder access without offering a duplicate account grant',async({page,app},testInfo)=>{
 await setup(page,app);
 const memberResponse=await page.request.post(app.url+'/api/users',{headers:{'X-Openbacky':'1'},data:{email:'inherited-browser@example.test',displayName:'Ada'}}),member=(await memberResponse.json()).id;
 const rootResponse=await page.request.post(app.url+'/api/folders',{headers:{'X-Openbacky':'1'},data:{name:'Shared root'}}),root=(await rootResponse.json()).entry;
 const childResponse=await page.request.post(app.url+'/api/folders',{headers:{'X-Openbacky':'1'},data:{name:'Nested folder',parent:root.id}}),child=(await childResponse.json()).entry;
 const fileId=randomUUID();expect((await page.request.post(app.url+'/api/uploads',{headers:{'X-Openbacky':'1'},data:{id:fileId,name:'inherited-note.txt',size:0,parent:child.id}})).status()).toBe(201);
 expect((await page.request.post(app.url+'/api/uploads/'+fileId+'/complete',{headers:{'X-Openbacky':'1'}})).status()).toBe(200);
 expect((await page.request.post(app.url+'/api/recipient-shares',{headers:{'X-Openbacky':'1'},data:{entryId:root.id,recipientId:member,permission:'VIEW',allowDownload:false,hours:0}})).status()).toBe(201);
 await page.goto(app.url+'/library/'+child.id+'?storage=managed&mode=files');await page.getByRole('button',{name:'Actions for inherited-note.txt'}).click();await page.getByRole('button',{name:'Share',exact:true}).click();
 const dialog=page.getByRole('dialog',{name:/^Share /}),people=dialog.getByRole('region',{name:'People with access'});
 // Inherited access is a row in People with access (Phase 6), changed only on the folder.
 await expect(people.getByRole('listitem').filter({hasText:'Ada'})).toContainText('Via Shared root');await expect(people.getByText('View · Until revoked · Downloads off')).toBeVisible();await expect(people.getByText('Change this on the shared folder.')).toBeVisible();await expect(people.getByRole('button',{name:/^Edit access for/})).toHaveCount(0);await expect(dialog.getByRole('group',{name:'Household members'}).getByRole('button',{name:'Ada'})).toHaveCount(0);
 await page.setViewportSize({width:390,height:844});expect(await dialog.evaluate(node=>node.scrollWidth<=node.clientWidth)).toBe(true);await page.screenshot({path:testInfo.outputPath('inherited-file-access-mobile.png')});
 await dialog.getByRole('tab',{name:'Link',exact:true}).click();await expect(dialog.getByText(/Anyone with the link can open this file/)).toBeVisible();await expect(dialog.getByLabel('Your link',{exact:true})).toHaveCount(0);
 await dialog.getByRole('button',{name:'Done'}).click();
 await page.route(`**/api/files/${fileId}/inherited-access`,route=>route.fulfill({json:{shares:[{share_id:randomUUID(),recipient:member,permission:'VIEW',allow_download:0,expires_at:null,folder_name:'Shared root',display_name:'Ada',username:'ada',household:false}]}}));
 await page.route('**/api/recipients?q=*',route=>route.fulfill({json:{recipients:[{id:member,display_name:'Ada',username:'ada',household:false,hasAccount:true}],guests:[],guestSupported:true}}));
 await page.getByRole('button',{name:'Actions for inherited-note.txt'}).click();await page.getByRole('button',{name:'Share',exact:true}).click();const externalDialog=page.getByRole('dialog',{name:/^Share /});await externalDialog.getByRole('tab',{name:'People'}).click();await externalDialog.getByLabel('Find a person',{exact:true}).fill('ada@example.test');await expect(externalDialog.getByRole('radio')).toBeDisabled();await expect(externalDialog.getByText('Already has access through a shared folder.')).toBeVisible();await expect(externalDialog.getByRole('button',{name:'Share file'})).toHaveCount(0);
});

test('household sharing uses multi-select chips for folders, files and albums',async({page,app},testInfo)=>{
 test.setTimeout(90_000);
 await setup(page,app);
 const people=[] as {id:string;name:string}[];
 for(const name of ['Ada','Bea']){const response=await page.request.post(app.url+'/api/users',{headers:{'X-Openbacky':'1'},data:{email:name.toLowerCase()+'@example.test',displayName:name}});expect(response.status()).toBe(201);people.push({id:(await response.json()).id,name});}
 const folderResponse=await page.request.post(app.url+'/api/folders',{headers:{'X-Openbacky':'1'},data:{name:'Shared folder'}});const folder=(await folderResponse.json()).entry;
 await page.goto(app.url+'/library/'+folder.id+'?storage=managed&mode=files');await page.getByRole('button',{name:'Folder settings',exact:true}).click();await page.getByRole('button',{name:'Share folder',exact:true}).click();let dialog=page.getByRole('dialog',{name:/^Share /}),chips=dialog.getByRole('group',{name:'Household members'});await expect(dialog.getByText('downloads and copies are a separate setting.',{exact:false})).toBeVisible();
 await expect(dialog.getByLabel('Username or email')).toHaveCount(0);for(const person of people)await chips.getByRole('button',{name:new RegExp('^'+person.name+'(?: @|$)')}).click();await expect(chips.getByRole('button',{name:'Ada'})).toHaveAttribute('aria-pressed','true');await page.screenshot({path:testInfo.outputPath('household-chips-desktop.png')});await page.setViewportSize({width:390,height:844});expect(await dialog.evaluate(node=>node.scrollWidth<=node.clientWidth)).toBe(true);await page.screenshot({path:testInfo.outputPath('household-chips-mobile.png')});await page.setViewportSize({width:1280,height:720});await dialog.getByRole('button',{name:'Share with 2 members'}).click();await expect(dialog.getByText('Ada',{exact:true})).toBeVisible();await expect(dialog.getByText('Bea',{exact:true})).toBeVisible();// Each grant is a row whose settings open under Edit (Phase 6); the summary names the household.
 await expect(dialog.getByRole('region',{name:'People with access'}).getByText(/· Downloads & copies on · Household$/)).toHaveCount(2);await expect(dialog.getByRole('button',{name:/^Edit access for /})).toHaveCount(2);await page.setViewportSize({width:390,height:844});expect(await dialog.evaluate(node=>node.scrollWidth<=node.clientWidth)).toBe(true);await page.screenshot({path:testInfo.outputPath('folder-access-grants-mobile.png')});await page.setViewportSize({width:1280,height:720});await dialog.getByRole('button',{name:'Done'}).click();
 const upload=await page.request.put(app.url+'/api/upload?name=household-note.txt',{headers:{'X-Openbacky':'1','X-Upload-Id':randomUUID(),'Content-Type':'text/plain'},data:'note'});expect(upload.status()).toBe(201);const file=(await upload.json()).entry;
 await page.goto(app.url+'/library?mode=files');await page.getByRole('button',{name:'Actions for household-note.txt'}).click();await page.getByRole('button',{name:'Share',exact:true}).click();dialog=page.getByRole('dialog',{name:/^Share /});chips=dialog.getByRole('group',{name:'Household members'});for(const person of people)await chips.getByRole('button',{name:new RegExp('^'+person.name+'(?: @|$)')}).click();await dialog.getByRole('button',{name:'Share with 2 members'}).click();await expect(dialog.getByText('Ada',{exact:true})).toBeVisible();await dialog.getByRole('button',{name:'Done'}).click();
 const albumResponse=await page.request.post(app.url+'/api/albums',{headers:{'X-Openbacky':'1'},data:{title:'Household album'}});const album=(await albumResponse.json()).album;
 await page.goto(app.url+'/albums/'+album.id);await page.getByRole('button',{name:'Share album',exact:true}).click();dialog=page.getByRole('dialog',{name:/^Share /});chips=dialog.getByRole('group',{name:'Household members'});for(const person of people)await chips.getByRole('button',{name:new RegExp('^'+person.name+'(?: @|$)')}).click();await expect(dialog.getByRole('checkbox',{name:'Allow downloads and copies'})).toBeChecked();await page.setViewportSize({width:390,height:844});await dialog.evaluate(element=>Promise.all(element.getAnimations().map(animation=>animation.finished)));await page.screenshot({path:testInfo.outputPath('album-household-access-mobile.png')});await page.setViewportSize({width:1280,height:720});await dialog.getByRole('button',{name:'Share with 2 members'}).click();await expect(dialog.getByRole('button',{name:/^Edit access for ada/})).toBeVisible();await expect(dialog.getByRole('button',{name:/^Edit access for bea/})).toBeVisible();
 // Each grant's settings open under Edit: removal and the downloads switch live there.
 await dialog.getByRole('button',{name:/^Edit access for ada/}).click();const adaSettings=dialog.getByRole('group',{name:'Access settings for Ada'}),adaExport=adaSettings.getByRole('checkbox',{name:'Downloads & copies'});await expect(adaSettings.getByRole('button',{name:'Revoke access'})).toBeVisible();await expect(adaExport).toBeChecked();await adaSettings.locator('.download-switch').click();await expect(adaExport).not.toBeChecked();const albumGrants=(await(await page.request.get(app.url+'/api/albums/'+album.id+'/grants')).json()).grants;expect(albumGrants.find((grant:any)=>grant.user_id===people[0].id).allow_download).toBe(0);
 const shared=(await(await page.request.get(app.url+'/api/recipient-shares?direction=sent')).json()).shares;expect(shared.filter((item:any)=>item.entry_id===folder.id).map((item:any)=>item.recipient).sort()).toEqual(people.map(person=>person.id).sort());expect(shared.filter((item:any)=>item.entry_id===file.id)).toHaveLength(2);
 expect(await dialog.evaluate(node=>node.scrollWidth<=node.clientWidth)).toBe(true);
 await page.screenshot({path:testInfo.outputPath('album-household-grants-desktop.png')});await page.setViewportSize({width:390,height:844});expect(await dialog.evaluate(node=>node.scrollWidth<=node.clientWidth)).toBe(true);await page.screenshot({path:testInfo.outputPath('album-household-grants-mobile.png')});
});

test('album viewer offers a Library copy only when exports are allowed',async({page,app})=>{
 await setup(page,app);
 const created=await page.request.post(app.url+'/api/albums',{headers:{'X-Openbacky':'1'},data:{title:'Shared view'}}),{album}=await created.json(),photo={id:randomUUID(),owner:'another-member',name:'shared-photo.png',size:67,kind:'file',mime:'image/png',preview_kind:'image',created:Date.now(),media_width:40,media_height:30};
 const poster=await sharp({create:{width:40,height:30,channels:3,background:'#507762'}}).png().toBuffer();
 let exportsAllowed=false,copied=false;
 await page.route('**/api/albums/'+album.id+'?*',route=>route.fulfill({json:{album:{...album,owner:'another-member',permission:'VIEW',allow_download:exportsAllowed},entries:[photo],contributors:[],contributorCount:0,nextCursor:null}}));
 await page.route('**/api/albums/'+album.id+'/items/'+photo.id+'/thumbnail*',route=>route.fulfill({contentType:'image/png',body:poster}));
 await page.route('**/api/albums/'+album.id+'/items/'+photo.id+'/copy',route=>{copied=true;expect(route.request().postDataJSON()).toMatchObject({name:photo.name,parent:null});return route.fulfill({status:201,json:{entry:{...photo,id:randomUUID()}}});});
 await page.goto(app.url+'/albums/'+album.id);await page.getByRole('button',{name:'Preview shared-photo.png'}).click();await expect(page.getByRole('button',{name:'Download options'})).toHaveCount(0);await page.getByRole('button',{name:'More actions',exact:true}).click();await expect(page.getByRole('dialog',{name:'More'})).toBeVisible();await expect(page.getByRole('button',{name:'Save to Library'})).toHaveCount(0);await page.keyboard.press('Escape');await page.getByRole('button',{name:'Close preview'}).click();
 exportsAllowed=true;await page.reload();await page.getByRole('button',{name:'Preview shared-photo.png'}).click();await expect(page.getByRole('button',{name:'Download options'})).toBeVisible();await page.getByRole('button',{name:'More actions',exact:true}).click();await page.getByRole('button',{name:'Save to Library'}).click();const dialog=page.getByRole('dialog',{name:'Save to Library'});await expect(dialog.getByLabel('Copy name')).toHaveValue(photo.name);await expect(dialog.getByRole('button',{name:'Save copy'})).toBeEnabled();await dialog.getByRole('button',{name:'Save copy'}).click();await expect(dialog).toHaveCount(0);expect(copied).toBe(true);
});

test('administrator retries a failed preview with accessible status feedback', async ({ page, app }, testInfo) => {
  await setup(page, app);
  const uploaded = await page.request.put(app.url + '/api/upload?name=damaged.png', {
    headers: { 'X-Openbacky': '1', 'X-Upload-Id': randomUUID(), 'Content-Type': 'image/png' }, data: Buffer.from('damaged image fixture'),
  });
  expect(uploaded.status()).toBe(201);
  const entry = (await uploaded.json()).entry;
  await app.failPreview(entry.id);
  await page.reload();
  await page.goto(app.url+'/library?mode=media');
  const card=page.locator('.media-card').filter({has:page.getByRole('button',{name:'Preview damaged.png',exact:true})});
  await openTileActions(page,'damaged.png',card);await page.getByRole('button',{name:'Details',exact:true}).click();
  const details=page.getByRole('dialog'),previewTerm=details.locator('dt').filter({hasText:'Preview'}),preview=previewTerm.locator('xpath=following-sibling::dd[1]');await expect(previewTerm).toBeVisible();await expect(preview).toContainText('Unavailable');await expect(preview).toContainText('Preview could not be generated.');await expect(preview.getByRole('button',{name:'Retry preview',exact:true})).toBeVisible();
  await page.getByRole('button',{name:'Done',exact:true}).click();await app.failPreview(entry.id);await page.reload();
  await navigation(page, 'System status');
  const retry = page.getByRole('button', { name: 'Retry preview for damaged.png' });
  await expect(retry).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath('preview-recovery.png'), fullPage: true });
  const requested = page.waitForResponse(response => response.url().endsWith('/previews/' + entry.id + '/retry'));
  await retry.click();
  expect((await requested).status()).toBe(202);
  await expect(page.getByRole('status')).toContainText('Preview queued. The original file is still available.');
  await expect(retry).toHaveCount(0);
  if (testInfo.project.name === 'reduced-motion') {
    expect(await page.getByRole('status').evaluate(node => node.getAnimations({ subtree: true }).filter(animation => animation.playState === 'running').length)).toBe(0);
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  expect(await (await page.request.get(app.url + '/api/entries/' + entry.id + '/download')).text()).toBe('damaged image fixture');
});

test('media tiles show only facts at rest and reveal controls by hover or keyboard, never by a tap', async ({ page, app }) => {
  await setup(page, app);
  await page.request.put(app.url + '/api/upload?name=accessible-photo.png', {
    headers: { 'X-Openbacky': '1', 'X-Upload-Id': randomUUID(), 'Content-Type': 'image/png' },
    data: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=', 'base64'),
  });
  // Recently added: Photos sorted by date added (the old Recent page).
  await page.goto(app.url+'/library?sort=uploaded');
  await expect(page.getByRole('button',{name:'Recently added',exact:true})).toHaveAttribute('aria-pressed','true');
  const card=page.getByRole('button',{name:'Preview accessible-photo.png'});
  const selector=page.getByRole('button',{name:'Select accessible-photo.png'});
  const favourite=page.getByRole('button',{name:'Add to favourites'});
  const actions=page.getByRole('button',{name:'More actions for accessible-photo.png'});
  const fine=await page.evaluate(()=>matchMedia('(hover:hover) and (pointer:fine)').matches);
  // 44px targets, 48px on touch screens (DESIGN.md).
  const target=await page.evaluate(()=>matchMedia('(pointer:coarse)').matches)?'48px':'44px';await expect(selector).toHaveCSS('width',target);await expect(selector).toHaveCSS('height',target);
  for(const control of [selector,actions])await expect(control).toHaveCSS('opacity','0');
  if(fine){
    await card.hover();for(const control of [selector,favourite,actions])await expect(control).toHaveCSS('opacity','1');
    await expect(actions).toHaveCSS('width','30px');
  }else{
    // Phones: a tap must not leave the selection circle showing, and the star toggle leaves the tile.
    await card.tap();await page.getByRole('button',{name:'Close preview'}).click();await expect(selector).toHaveCSS('opacity','0');
    await expect(favourite).toBeHidden();
  }
  // Keyboard users reach More actions, which opens the same sheet as a long press.
  await actions.focus();await expect(actions).toHaveCSS('opacity','1');await page.keyboard.press('Enter');
  await expect(page.getByRole('dialog',{name:'accessible-photo.png',exact:true})).toBeVisible();
});

test('Library and Albums retain square thumbnails without stretching sparse rows', async ({page,app},testInfo)=>{
  await setup(page,app);
  await page.setViewportSize({width:600,height:860});
  const entries=[{id:randomUUID(),name:'portrait-layout.png',size:100,kind:'file',mime:'image/png',preview_kind:'image',created:Date.now(),modified:Date.now(),parent:null,connector_id:null,media_width:400,media_height:800}];
  const poster=await sharp({create:{width:50,height:80,channels:3,background:'#507762'}}).png().toBuffer();
  await page.route(/\/api\/(?:entries|library-feed)\?/,route=>route.fulfill({json:{entries,nextCursor:null,breadcrumbs:[],limit:100}}));
  await page.route('**/api/entries/*/thumbnail*',route=>route.fulfill({contentType:'image/png',body:poster}));
  await page.goto(app.url+'/library?mode=media');
  await expect(page.locator('.media-grid .media-card')).toHaveCount(1);
  await expect(page.locator('.media-grid .item-selector')).toHaveCSS('width','48px');
  await expect(page.locator('.media-grid .item-selector')).toHaveCSS('padding','0px');
  const library=await page.locator('.media-grid').first().boundingBox(),libraryLast=await page.locator('.media-grid .media-card').last().boundingBox();
  await page.screenshot({path:testInfo.outputPath('library-row-600.png')});
  const created=await page.request.post(app.url+'/api/albums',{headers:{'X-Openbacky':'1'},data:{title:'Layout check'}}),{album}=await created.json();
  const albumEntries=[entries[0],{...entries[0],id:randomUUID(),name:'landscape-layout.png',media_width:1200,media_height:600},{...entries[0],id:randomUUID(),name:'video-layout.mp4',preview_kind:'video',media_width:1920,media_height:1080}];
  const contributors=[{id:'alex',display_name:'Alex Smith',initials:'AS'},{id:'jules',display_name:'Jules Morgan',initials:'JM'}];
  await page.route('**/api/albums/'+album.id+'?*',route=>route.fulfill({json:{album,entries:albumEntries,contributors,contributorCount:2,nextCursor:null}}));
  await page.route('**/api/albums/'+album.id+'/items/*/thumbnail*',route=>route.fulfill({contentType:'image/png',body:poster}));
  await page.goto(app.url+'/albums/'+album.id);
  await expect(page.locator('.album-media .media-card')).toHaveCount(3);
  await expect(page.locator('.album-media .item-remove')).toHaveCount(0);await expect(page.locator('.album-media .tile-controls').first()).toHaveCSS('right','6px');
  await expect(page.locator('.album-media .item-selector')).toHaveCount(3);
  await expect(page.locator('.album-media .item-selector').first()).toHaveCSS('width','48px');
  await expect(page.locator('.album-media .item-selector').first()).toHaveCSS('padding','0px');
  const albumGrid=await page.locator('.album-media').first().boundingBox(),albumLast=await page.locator('.album-media .media-card').last().boundingBox();
  await page.screenshot({path:testInfo.outputPath('album-row-600.png')});
  expect(Math.abs(libraryLast!.width-libraryLast!.height)).toBeLessThan(1);expect(libraryLast!.width).toBeLessThan(library!.width*.6);
  expect(albumLast!.x+albumLast!.width).toBeGreaterThanOrEqual(albumGrid!.x+albumGrid!.width-6);
  for(const box of await page.locator('.album-media .media-card').evaluateAll(nodes=>nodes.map(node=>{const r=node.getBoundingClientRect();return{width:r.width,height:r.height,y:r.y};}))){expect(Math.abs(box.width-box.height)).toBeLessThan(1);expect(box.y).toBeCloseTo(albumLast!.y,0);}
  await expect(page.locator('.album-detail-tools .album-add-media')).toBeVisible();
  await expect(page.locator('.app-page-header h1')).toHaveText('Layout check');await expect(page.locator('.app-page-header .shell-header-detail')).toContainText('item');await expect(page.locator('.app-page-header .shell-header-detail')).not.toContainText('Yours');
  // Option B: Add, Share, Select, View options and More in one row.
  await expect(page.locator('.album-detail-tools button')).toHaveCount(5);
  const avatars=await page.locator('.stack-avatar').evaluateAll(nodes=>nodes.map(node=>{const r=node.getBoundingClientRect();return{x:r.x,width:r.width};}));expect(avatars[1].x).toBeLessThan(avatars[0].x+avatars[0].width);
  await showAlbumMedia(page,'Videos');await expect(page.locator('.album-media .media-card')).toHaveCount(1);const filtered=await page.locator('.album-media .media-card').boundingBox();expect(Math.abs(filtered!.width-filtered!.height)).toBeLessThan(1);expect(filtered!.width).toBeLessThan(albumGrid!.width/2);await page.getByRole('button',{name:'Remove Videos filter',exact:true}).click();await expect(page.locator('.album-media .media-card')).not.toHaveCount(1);
  await page.locator('.album-add-media').click();await expect(page.getByRole('button',{name:'Upload new photos',exact:true})).toBeVisible();await page.keyboard.press('Escape');
  await page.setViewportSize({width:430,height:860});
  const narrowAlbum=await page.locator('.album-media').first().boundingBox(),narrowAlbumCard=await page.locator('.album-media .media-card').last().boundingBox();
  await page.screenshot({path:testInfo.outputPath('album-row-430.png')});
  expect(narrowAlbumCard!.x+narrowAlbumCard!.width).toBeGreaterThanOrEqual(narrowAlbum!.x+narrowAlbum!.width-6);expect(Math.abs(narrowAlbumCard!.width-narrowAlbumCard!.height)).toBeLessThan(1);
  await page.goto(app.url+'/library?mode=media');
  const narrowLibrary=await page.locator('.media-grid').first().boundingBox(),narrowLibraryCard=await page.locator('.media-grid .media-card').last().boundingBox();
  await page.screenshot({path:testInfo.outputPath('library-row-430.png')});
  expect(Math.abs(narrowLibraryCard!.width-narrowLibraryCard!.height)).toBeLessThan(1);expect(narrowLibraryCard!.width).toBeLessThan(narrowLibrary!.width*.6);
  await page.setViewportSize({width:1280,height:900});await page.goto(app.url+'/albums/'+album.id);await expect(page.locator('.album-detail-tools .album-add-media')).toBeVisible();const desktopCards=await page.locator('.album-media .media-card').evaluateAll(nodes=>nodes.map(node=>{const r=node.getBoundingClientRect();return{width:r.width,height:r.height};}));expect(desktopCards).toHaveLength(3);expect(desktopCards.every(box=>Math.abs(box.width-box.height)<1)).toBe(true);
});

test('photo owner drags the thumbnail focus and can restore automatic positioning',async({page,app},testInfo)=>{
  await setup(page,app);
  const image=await sharp({create:{width:600,height:1000,channels:3,background:'#6b7f6f'}}).png().toBuffer();
  const upload=await page.request.put(app.url+'/api/upload?name=focus-portrait.png',{headers:{'X-Openbacky':'1','X-Upload-Id':randomUUID(),'Content-Type':'image/png'},data:image});
  expect(upload.status()).toBe(201);const id=(await upload.json()).entry.id;
  await expect.poll(async()=>{const response=await page.request.get(app.url+'/api/entries/'+id+'/thumbnail?variant=viewer');return response.status()===200&&!response.headers()['x-preview-fallback'];},{timeout:20000}).toBe(true);
  await page.goto(app.url+'/library?mode=media');
  const card=page.locator('.media-card').filter({has:page.getByRole('button',{name:'Preview focus-portrait.png',exact:true})});
  await expect.poll(()=>card.locator('img').evaluate(node=>(node as HTMLImageElement).naturalWidth)).toBe(420);
  await page.getByRole('button',{name:'Preview focus-portrait.png',exact:true}).click();
  await page.screenshot({path:testInfo.outputPath('thumbnail-focus-before.png')});
  await expect(page.getByRole('button',{name:'Adjust thumbnail'})).toHaveCount(0);
  await page.getByRole('button',{name:'Show file information'}).click();
  await expect(page.locator('.media-viewer')).toHaveClass(/details-open/);
  await expect(page.getByRole('button',{name:'Custom thumbnail'})).toBeVisible();
  await page.screenshot({path:testInfo.outputPath('thumbnail-actions-in-details.png')});
  await page.getByRole('button',{name:'Custom thumbnail'}).click();
  const frame=page.locator('.focus-frame');await expect(frame).toBeVisible();
  const imageInFrame=frame.locator('img');await expect(imageInFrame).toHaveJSProperty('complete',true);
  const before=await imageInFrame.evaluate(node=>(node as HTMLImageElement).style.objectPosition),box=await frame.boundingBox();
  await page.mouse.move(box!.x+box!.width/2,box!.y+box!.height/2);await page.mouse.down();await page.mouse.move(box!.x+box!.width/2,box!.y+box!.height/2-110,{steps:8});await page.mouse.up();
  const dragged=await imageInFrame.evaluate(node=>(node as HTMLImageElement).style.objectPosition);expect(dragged).not.toBe(before);
  await frame.focus();await page.keyboard.press('ArrowDown');
  expect(await imageInFrame.evaluate(node=>(node as HTMLImageElement).style.objectPosition)).not.toBe(dragged);
  await page.screenshot({path:testInfo.outputPath('thumbnail-focus-editor.png')});
  await page.getByRole('button',{name:'Save thumbnail'}).click();
  await expect(page.locator('.focus-editor')).toHaveCount(0);
  await expect.poll(()=>card.locator('img').evaluate(node=>(node as HTMLImageElement).style.objectPosition)).not.toBe(before);
  await expect.poll(()=>card.locator('img').evaluate(node=>(node as HTMLImageElement).naturalWidth)).toBe(600);
  const saved=await(await page.request.get(app.url+'/api/entries?view=media')).json();expect(saved.entries.find((item:any)=>item.id===id).focal_manual).toBe(1);
  await page.screenshot({path:testInfo.outputPath('thumbnail-custom-saved.png')});
  await page.setViewportSize({width:390,height:844});await page.getByRole('button',{name:'Custom thumbnail'}).click();
  await expect(page.locator('.focus-square')).toBeVisible();await page.getByRole('button',{name:'Cancel'}).click();
  await expect(page.getByRole('button',{name:'Revert thumbnail'})).toBeVisible();
  await page.getByRole('button',{name:'Revert thumbnail'}).click();
  await expect(page.locator('.focus-editor')).toHaveCount(0);
  await expect(page.getByRole('button',{name:/^(Revert thumbnail|Reverting…)$/})).toHaveCount(0);
  await page.screenshot({path:testInfo.outputPath('thumbnail-reverted.png')});
  await expect.poll(()=>card.locator('img').evaluate(node=>(node as HTMLImageElement).naturalWidth)).toBe(420);
  const reset=await(await page.request.get(app.url+'/api/entries?view=media')).json();expect(reset.entries.find((item:any)=>item.id===id).focal_manual).toBe(0);
});

test('Library uses Media and Files across a location and folder path', async ({ page, app },testInfo) => {
  await setup(page, app);
  const folderResponse=await page.request.post(app.url+'/api/folders',{headers:{'X-Openbacky':'1'},data:{name:'Family photos'}});
  expect(folderResponse.status()).toBe(201);
  const folder=(await folderResponse.json()).entry;
  const emptyResponse=await page.request.post(app.url+'/api/folders',{headers:{'X-Openbacky':'1'},data:{name:'Empty folder'}});
  expect(emptyResponse.status()).toBe(201);
  const unavailableFolderResponse=await page.request.post(app.url+'/api/folders',{headers:{'X-Openbacky':'1'},data:{name:'Folder without image'}});
  expect(unavailableFolderResponse.status()).toBe(201);
  const unavailableFolder=(await unavailableFolderResponse.json()).entry;
  const image=await sharp({create:{width:32,height:32,channels:3,background:'#ef845c'}}).png().toBuffer();
  for(const [name,parent] of [['inside.png',folder.id],['outside.png',null]] as const){
    const response=await page.request.put(app.url+'/api/upload?name='+name+(parent?'&parent='+parent:''),{headers:{'X-Openbacky':'1','X-Upload-Id':randomUUID(),'Content-Type':'image/png'},data:image});
    expect(response.status()).toBe(201);
  }
  const document=await page.request.put(app.url+'/api/upload?name=note.txt&parent='+folder.id,{headers:{'X-Openbacky':'1','X-Upload-Id':randomUUID(),'Content-Type':'text/plain'},data:Buffer.from('A note')});
  expect(document.status()).toBe(201);
  const rootDocument=await page.request.put(app.url+'/api/upload?name=root-note.txt',{headers:{'X-Openbacky':'1','X-Upload-Id':randomUUID(),'Content-Type':'text/plain'},data:Buffer.from('A root note')});
  expect(rootDocument.status()).toBe(201);
  const unavailableCoverResponse=await page.request.put(app.url+'/api/upload?name=unavailable-cover.png&parent='+unavailableFolder.id,{headers:{'X-Openbacky':'1','X-Upload-Id':randomUUID(),'Content-Type':'image/png'},data:image});
  expect(unavailableCoverResponse.status()).toBe(201);
  const unavailableCover=(await unavailableCoverResponse.json()).entry;
  await page.route('**/api/connectors*',route=>route.request().method()==='GET'?route.fulfill({json:{connectors:[{id:'family-archive',name:'Family archive',files:0}],nextCursor:null}}):route.continue());
  await page.route('**/api/entries/'+unavailableCover.id+'/thumbnail*',route=>route.fulfill({status:404,body:'preview unavailable'}));
  await page.reload();
  // Photos has no switch; Files switches between Documents and All files.
  const tabs=page.getByRole('tablist',{name:'Files views'}),path=page.getByRole('navigation',{name:'Folder path'});
  await expect(page.getByRole('heading',{name:'Photos',level:1})).toBeVisible();await expect(tabs).toHaveCount(0);
  await page.getByRole('link',{name:'Files',exact:true}).or(page.getByRole('navigation',{name:'Main',exact:true}).getByRole('button',{name:'Files',exact:true})).first().click();
  await expect(tabs.getByRole('tab')).toHaveText(['Documents','All files']);
  await expect(tabs.getByRole('tab',{name:'All files'})).toHaveAttribute('aria-selected','true');
  await expect(path).toHaveCount(0);
  await expect(page.getByRole('region',{name:'Library overview'})).toHaveCount(0);
  await expect(page.getByRole('heading',{name:'Recent media'})).toHaveCount(0);
  await tabs.getByRole('tab',{name:'All files'}).click();
  await expect(page.locator('.file-list .file-row').filter({hasText:'Family photos'})).toHaveCount(1);
  const mediaFolder=page.locator('.file-row').filter({hasText:'Family photos'});
  await expect(mediaFolder.locator('.file-icon')).toHaveClass(/media-folder/);
  await page.setViewportSize({width:390,height:844});
  await expect(mediaFolder.locator('.folder-summary')).toContainText('2 items');
  await expect(mediaFolder.locator('.thumbnail img.ready')).toBeVisible({timeout:15_000});
  await expect(mediaFolder.locator('.folder-caption strong')).toHaveText('Family photos');
  const folderMenu=await mediaFolder.locator('.row-menu .icon-button').boundingBox(),target=await page.evaluate(()=>matchMedia('(pointer:coarse)').matches)?48:44;expect(folderMenu!.width).toBeGreaterThanOrEqual(target);expect(folderMenu!.height).toBeGreaterThanOrEqual(target);
  const cover=await mediaFolder.locator('.file-icon').boundingBox(),caption=await mediaFolder.locator('.folder-caption').boundingBox();
  // Grid folders are tiles (Phase 5): the cover sits above the caption, the menu at the top right.
  expect(cover!.width).toBe(44);expect(cover!.height).toBe(40);expect(caption!.y).toBeGreaterThanOrEqual(cover!.y+cover!.height);expect(folderMenu!.x).toBeGreaterThan(cover!.x+cover!.width);
  const emptyFolder=page.locator('.file-row').filter({hasText:'Empty folder'});
  await expect(emptyFolder.locator('.file-icon')).not.toHaveClass(/media-folder/);
  await expect(emptyFolder.locator('.file-icon > svg')).toHaveClass(/lucide-folder/);
  await expect(emptyFolder.locator('.folder-caption strong')).toHaveText('Empty folder');
  await expect(emptyFolder.locator('.folder-summary')).toContainText('Empty folder');
  const noBackgroundFolder=page.locator('.file-row').filter({hasText:'Folder without image'});
  await noBackgroundFolder.scrollIntoViewIfNeeded();
  const noBackgroundThumbnail=noBackgroundFolder.locator('.file-icon .thumbnail');
  await expect(noBackgroundThumbnail).toHaveAttribute('title','Preview unavailable');
  await expect(noBackgroundThumbnail.locator('svg')).toHaveClass(/lucide-folder/);
  if(process.env.CAPTURE_FOLDER_CARD_EVIDENCE)await page.screenshot({path:`factory/evidence/folder-card-overlay-0929a/after/${testInfo.project.name}.png`});
  if(process.env.CAPTURE_SKELETON_FOLDER_EVIDENCE)await page.screenshot({path:`factory/evidence/skeleton-folder-ui/after/root-${testInfo.project.name}.png`});
  await page.getByRole('button',{name:'View options'}).click();await chooseSort(page.getByRole('dialog',{name:'View options'}),'Date added','Oldest first');await page.getByRole('button',{name:'Done'}).click();
  await expect(page.getByRole('dialog',{name:'View options'})).toBeHidden();
  await expect(page.locator('.file-list .file-row').first()).toContainText('Family photos');
  if(process.env.CAPTURE_LIBRARY_FOLLOWUP_EVIDENCE)await page.screenshot({path:`factory/evidence/library-folder-first-0925a/after/root-${testInfo.project.name}.png`});
  const folderButton=page.locator('.file-name').filter({hasText:'Family photos'});
  await expect(folderButton).toBeVisible();
  await folderButton.click();
  await expect(path.getByRole('button',{name:'Home'})).toBeVisible();
  await expect(path.getByRole('button',{name:'Home'}).locator('svg')).toHaveCount(1);
  await expect(path).toContainText('Family photos');
  if(process.env.CAPTURE_SKELETON_FOLDER_EVIDENCE)await page.screenshot({path:`factory/evidence/skeleton-folder-ui/after/folder-${testInfo.project.name}.png`});
  await expect(tabs.getByRole('tab',{name:'All files'})).toHaveAttribute('aria-selected','true');
  const settings=page.getByRole('button',{name:'Folder settings',exact:true});
  await expect(settings).toBeVisible();
  await expect(page.getByRole('button',{name:'Pin folder',exact:true})).toBeVisible();
  expect((await settings.boundingBox())?.width).toBeGreaterThanOrEqual(44);
  if(process.env.CAPTURE_LIBRARY_FOLLOWUP_EVIDENCE)await page.screenshot({path:`factory/evidence/library-folder-first-0925a/after/folder-${testInfo.project.name}.png`});
  // A folder stays in Files; its own photos list here rather than in a per-folder media view.
  await expect(page.locator('.file-row').filter({hasText:'inside.png'})).toHaveCount(1);
  await expect(page.locator('.file-row').filter({hasText:'outside.png'})).toHaveCount(0);
  await page.reload();
  await expect(tabs.getByRole('tab',{name:'All files'})).toHaveAttribute('aria-selected','true');
  await expect(path).toContainText('Family photos');
  await path.getByRole('button',{name:'Home'}).click();
  await expect(path).toHaveCount(0);
  await expect(page.locator('.file-row').filter({hasText:'outside.png'})).toHaveCount(1);
  await page.getByRole('button',{name:'Choose storage location'}).click();
  await page.getByRole('navigation',{name:'Storage locations'}).getByRole('button',{name:'Local disk'}).click();
  await expect(tabs.getByRole('tab',{name:'All files'})).toHaveAttribute('aria-selected','true');
  await expect(path).toHaveCount(0);
  if(process.env.CAPTURE_LIBRARY_EVIDENCE)await page.screenshot({path:`factory/evidence/library-tabs-0925a/after-${testInfo.project.name}.png`});
});

test('Library location picker uses a readable mobile sheet only with multiple locations', async ({page,app}) => {
  await page.setViewportSize({width:375,height:800});
  await setup(page,app);
  const toggle=page.getByRole('button',{name:'Choose storage location'});
  await expect(toggle).toHaveCount(0);
  await page.route('**/api/connectors*',route=>route.request().method()==='GET'?route.fulfill({json:{connectors:[
    {id:'family',name:'Family storage',files:0},{id:'archive',name:'Archive storage',files:0},
    {id:'work',name:'Work storage',files:0},{id:'photos',name:'Photos storage',files:0}
  ],nextCursor:null}}):route.continue());
  await page.reload();
  await expect(toggle).toContainText('All storage');
  const header=page.locator('.library-page-header');
  const headerBox=await header.boundingBox(),toggleBox=await toggle.boundingBox();
  // The storage chip sits in the filter bar under the header.
  expect(toggleBox!.y).toBeGreaterThanOrEqual(headerBox!.y+headerBox!.height);expect(toggleBox!.x+toggleBox!.width).toBeLessThanOrEqual(headerBox!.x+headerBox!.width);
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-expanded','true');
  const options=page.getByRole('navigation',{name:'Storage locations'});
  const sheet=page.getByRole('dialog',{name:'Choose storage location'});await expect(sheet).toBeVisible();
  await expect(options.getByRole('button',{name:'Family storage',exact:true})).toBeVisible();
  await expect(options.getByRole('button')).toHaveCount(6);
  expect(await options.evaluate(element=>element.scrollWidth<=element.clientWidth+1)).toBe(true);
  await options.getByRole('button',{name:'Family storage',exact:true}).click();
  await expect(toggle).toContainText('Family storage');
  await expect(toggle).toHaveAttribute('aria-expanded','false');
  await expect(page).toHaveURL(/storage=family/);
});

test('Library folders stay compact before files in grid and list layouts',async({page,app})=>{
 await setup(page,app);
 const folder=randomUUID(),photo=randomUUID(),now=Date.now();
 await page.route(/\/api\/(?:entries|library-feed)\?/,route=>route.fulfill({json:{entries:[{id:folder,name:'A long family holidays folder name that must not stretch the phone viewport',kind:'folder',size:0,parent:null,connector_id:null,created:now,modified:now,folder_stats:{total:27,media:24,other_files:3,total_size:1234,cover_id:null}},{id:photo,name:'below-folder.png',kind:'file',size:10,mime:'image/png',preview_kind:'image',created:now,modified:now,parent:null,connector_id:null}],nextCursor:null,breadcrumbs:[]}}));
 for(const width of [320,390,1280])for(const layout of ['grid','list']){
  await page.setViewportSize({width,height:844});await page.goto(app.url+'/library?mode=files&layout='+layout);
  const row=page.locator('.folder-row'),file=page.locator('.file-row').filter({hasText:'below-folder.png'});
  await expect(row).toContainText('27 items');
  const bounds=await row.boundingBox(),next=await file.boundingBox();// Long folder names wrap on phones rather than truncate, so only wide rows stay one line tall.
  expect(bounds!.height).toBeLessThanOrEqual(layout==='grid'?240:width<721?160:88);expect(next!.y).toBeGreaterThanOrEqual(bounds!.y+ bounds!.height);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  const action=row.getByRole('button',{name:/Folder settings for/});expect((await action.boundingBox())!.width).toBe(await page.evaluate(()=>matchMedia('(pointer:coarse)').matches)?48:44);await action.click();
  // A folder's actions live in its settings sheet at every width.
  const panel=page.getByRole('dialog',{name:/^A long family holidays/});await expect(panel.getByRole('button',{name:'Share folder',exact:true})).toBeVisible();await expect(panel.getByRole('button',{name:'Delete',exact:true})).toBeVisible();await page.keyboard.press('Escape');
 }
});

test('Library empty states have one upload action, no touch drag copy and clear filter recovery',async({page,app})=>{
 await page.setViewportSize({width:390,height:844});await setup(page,app);
 for(const mode of ['media','files']){
  await page.goto(app.url+'/library?mode='+mode);const empty=page.locator('.library-workspace .empty');await expect(empty).toBeVisible();
  const upload=empty.getByRole('button',{name:mode==='media'?'Upload media':'Upload files',exact:true});await expect(upload).toHaveCount(1);await expect(empty.getByRole('button')).toHaveCount(1);
  await expect(page.locator('.drop-zone')).toHaveCount(0);await expect(page.locator('.library-drop-hint')).toHaveCount(0);await expect(empty).not.toContainText(/drag|drop files/i);
  // Photos and Files both open their one-step Add sheet.
  if(mode==='media'){await upload.click();const add=page.getByRole('dialog',{name:'Add photos',exact:true});await expect(add).toBeVisible();await expect(add).toContainText('Saving to');await add.getByRole('button',{name:'Close add photos',exact:true}).click();await expect(add).toHaveCount(0);}
  else{await upload.click();const add=page.getByRole('dialog',{name:'Add to Files',exact:true});await expect(add).toContainText('Saving to');await add.getByRole('button',{name:'Close add to Files',exact:true}).click();await expect(add).toHaveCount(0);}
  await page.context().setOffline(true);await expect(upload).toBeDisabled();await page.context().setOffline(false);await expect(upload).toBeEnabled();
  await page.goto(app.url+'/library?mode='+mode+'&favourite=1');await expect(empty.getByRole('button',{name:'Clear filters',exact:true})).toHaveCount(1);await expect(empty.getByRole('button',{name:/Upload/})).toHaveCount(0);
  await empty.getByRole('button',{name:'Clear filters'}).click();await expect(page).not.toHaveURL(/favourite/);await expect(empty.getByRole('button',{name:/Upload/})).toHaveCount(1);
 }
});

test('Library storage picker wraps long names, scrolls vertically and preserves collection settings',async({page,app})=>{
 await setup(page,app);
 const longName='Family archive with a very long storage location name '+ 'x'.repeat(90),connections=Array.from({length:12},(_,i)=>({id:'location-'+i,name:i===0?longName:'Storage location '+i,files:i}));
 await page.route('**/api/connectors*',route=>route.fulfill({json:{connectors:connections,nextCursor:null}}));
 await page.route(/\/api\/(?:entries|library-feed)\?/,route=>route.fulfill({json:{entries:[{id:randomUUID(),name:'trip.txt',kind:'file',mime:'text/plain',size:10,parent:null,connector_id:null,created:Date.now(),modified:Date.now()}],nextCursor:null,breadcrumbs:[]}}));
 for(const width of [320,390,1280]){
  await page.setViewportSize({width,height:844});await page.goto(app.url+'/library?mode=files&sort=name&direction=asc&group=none&filterName=trip');
  await page.locator('.library-select').click();await expect(page.locator('.library-select')).toHaveText('Done');
  const trigger=page.getByRole('button',{name:'Choose storage location',exact:true});await trigger.click();
  const panel=width<=720?page.getByRole('dialog',{name:'Choose storage location'}):page.locator('.dropdown-panel'),options=page.getByRole('navigation',{name:'Storage locations'});
  await expect(options.getByRole('button')).toHaveCount(14);expect(await options.evaluate(node=>node.scrollWidth<=node.clientWidth+1)).toBe(true);
  await options.getByRole('button',{name:'Storage location 11',exact:true}).scrollIntoViewIfNeeded();await expect(options.getByRole('button',{name:'Storage location 11',exact:true})).toBeInViewport();if(width<=720)await expect(panel.getByRole('button',{name:'Close storage picker'})).toBeInViewport();
  await page.keyboard.press('Escape');await expect(panel).toHaveCount(0);await expect(page.locator('.library-select')).toHaveText('Done');if(width<=720)await expect(trigger).toBeFocused();
  await trigger.click();await options.getByRole('button',{name:longName,exact:true}).click();await expect(trigger).toContainText(longName);await expect(panel).toHaveCount(0);
  await expect(page).toHaveURL(/storage=location-0/);await expect(page).toHaveURL(/filterName=trip/);await expect(page.getByRole('tablist',{name:'Files views'}).getByRole('tab',{name:'All files',exact:true})).toHaveAttribute('aria-selected','true');await expectLibrarySort(page,'Name','A–Z');
  await page.reload();await trigger.click();await expect(options.getByRole('button',{name:longName,exact:true})).toHaveAttribute('aria-pressed','true');await page.keyboard.press('Escape');
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
 }
});

test('Library storage dropdown stays visible beside the desktop sidebar',async({page,app},testInfo)=>{
 await setup(page,app);
 await page.route('**/api/connectors*',route=>route.fulfill({json:{connectors:[{id:'archive',name:'Family archive',files:3}],nextCursor:null}}));
 for(const width of [721,1024,1280]){
  await page.setViewportSize({width,height:844});await page.goto(app.url+'/library');
  const trigger=page.getByRole('button',{name:'Choose storage location',exact:true}),panel=page.locator('.storage-picker .dropdown-panel');
  await trigger.click();await expect(panel).toBeVisible();
  if(process.env.STORAGE_PICKER_EVIDENCE)await page.screenshot({path:`factory/evidence/storage-picker-desktop-1009a/${process.env.STORAGE_PICKER_EVIDENCE}-${testInfo.project.name}-${width}.png`});
  const bounds=await panel.boundingBox(),rail=await page.locator('.sidebar').boundingBox();
  expect(bounds!.x).toBeGreaterThanOrEqual(rail!.x+rail!.width);expect(bounds!.x+bounds!.width).toBeLessThanOrEqual(width);
  const choices=page.getByRole('navigation',{name:'Storage locations'}).getByRole('button');
  expect(await choices.first().evaluate(node=>{const box=node.getBoundingClientRect();return node.contains(document.elementFromPoint(box.left+8,box.top+box.height/2));})).toBe(true);
  await page.keyboard.press('Escape');await expect(panel).toHaveCount(0);
  await page.locator('.sidebar').hover();await expect(page.locator('.sidebar')).toHaveClass(/expanded/);
  await trigger.click();
  await page.getByRole('navigation',{name:'Storage locations'}).getByRole('button',{name:'Family archive',exact:true}).click();
  await expect(trigger).toContainText('Family archive');await expect(panel).toHaveCount(0);await expect(page).toHaveURL(/storage=archive/);
 }
});

test('bulk actions keep a selection-wash hover background', async ({ page, app }) => {
  await setup(page, app);
  await page.request.put(app.url + '/api/upload?name=sky-hover.png', {
    headers: { 'X-Openbacky': '1', 'X-Upload-Id': randomUUID(), 'Content-Type': 'image/png' },
    data: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=', 'base64'),
  });
  await page.reload();
  const preview=page.getByRole('button',{name:'Preview sky-hover.png'});
  if(await page.evaluate(()=>matchMedia('(any-hover:hover) and (any-pointer:fine)').matches)){
    await preview.hover();
    await page.getByRole('button', { name: 'Select sky-hover.png' }).click();
  }else{
    // Touch selects through Select here; a long press would select too.
    await page.locator('.library-select').click();await page.getByRole('button',{name:'Select sky-hover.png',exact:true}).first().click();
  }
  const move = page.getByRole('region', { name: 'Selected file actions' }).getByRole('button', { name: 'Move', exact: true });
  await move.hover();
  await expect(move).toHaveCSS('background-color', 'rgb(250, 230, 223)');
});

test('a touch long press selects at once, and long press then drag selects', async ({ page, app }) => {
  await setup(page, app);
  for (const name of ['touch-one.png','touch-two.png']) await page.request.put(app.url + '/api/upload?name=' + name, {
    headers: { 'X-Openbacky': '1', 'X-Upload-Id': randomUUID(), 'Content-Type': 'image/png' },
    data: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=', 'base64'),
  });
  await page.goto(app.url+'/library?sort=uploaded');
  // In selection mode the tile's button reads "Select …" or "Deselect …" instead of "Preview …".
  const tile=(name:string)=>page.locator('.media-card').filter({has:page.getByRole('button',{name:new RegExp('^(Preview|Select|Deselect) '+name.replace('.','\\.')+'$')})}).locator('.media-preview');
  const first=tile('touch-one.png');await expect(first).toBeVisible();
  // Hold: the tile is selected while the finger is still down, so selection shows before any drag.
  await first.evaluate(async node=>{const r=node.getBoundingClientRect(),event=(type:string)=>node.dispatchEvent(new PointerEvent(type,{bubbles:true,button:0,pointerType:'touch',clientX:r.x+20,clientY:r.y+20}));event('pointerdown');await new Promise(resolve=>setTimeout(resolve,550));});
  await expect(page.getByRole('region',{name:'Selected file actions'})).toContainText('1 selected');
  // Release in place (Android may cancel instead, then click late): selection stays on; no sheet, no viewer.
  await first.evaluate(node=>{const r=node.getBoundingClientRect();node.dispatchEvent(new PointerEvent('pointercancel',{bubbles:true,pointerType:'touch',clientX:r.x+20,clientY:r.y+20}));node.click();});
  await expect(page.getByRole('region',{name:'Selected file actions'})).toContainText('1 selected');
  await expect(page.getByRole('dialog',{name:'touch-one.png',exact:true})).toHaveCount(0);await expect(page.locator('.media-viewer')).toHaveCount(0);
  await page.getByRole('button',{name:'Clear selection'}).click();
  // Hold, then drag onto the next tile: both are selected.
  const target=await tile('touch-two.png').boundingBox();
  await first.evaluate(async (node,to)=>{const r=node.getBoundingClientRect(),event=(type:string,x:number,y:number)=>node.dispatchEvent(new PointerEvent(type,{bubbles:true,button:0,pointerType:'touch',clientX:x,clientY:y}));event('pointerdown',r.x+20,r.y+20);await new Promise(resolve=>setTimeout(resolve,550));event('pointermove',r.x+40,r.y+40);event('pointermove',to.x+to.width/2,to.y+to.height/2);
    // While the finger drags, the selection bar steps aside; it comes back on release.
    const during=document.documentElement.hasAttribute('data-drag-selecting');event('pointerup',to.x+to.width/2,to.y+to.height/2);node.click();return{during,after:document.documentElement.hasAttribute('data-drag-selecting')};},target!).then(flag=>expect(flag).toEqual({during:true,after:false}));
  await expect(page.getByRole('region',{name:'Selected file actions'})).toContainText('2 selected');
  await expect(page.locator('.media-viewer')).toHaveCount(0);
  await expect(page.getByRole('button',{name:'Deselect touch-one.png using checkbox'})).toBeVisible();
  await expect(page.getByRole('button',{name:'Deselect touch-two.png using checkbox'})).toBeVisible();
  await page.getByRole('button',{name:'Clear selection'}).click();
  await expect(page.getByRole('button',{name:'Preview touch-two.png'})).toBeVisible();
});

test('bulk delete defaults to Trash and requires an explicit permanent choice',async({page,app},testInfo)=>{
  await setup(page,app);
  const uploaded=await page.request.put(app.url+'/api/upload?name=bulk-delete-choice.png',{
    headers:{'X-Openbacky':'1','X-Upload-Id':randomUUID(),'Content-Type':'image/png'},
    data:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=','base64'),
  });
  expect(uploaded.status()).toBe(201);
  const id=(await uploaded.json()).entry.id;
  await page.reload();
  const preview=page.getByRole('button',{name:'Preview bulk-delete-choice.png'});
  if(await page.evaluate(()=>matchMedia('(any-hover:hover) and (any-pointer:fine)').matches)){
    await preview.hover();await page.getByRole('button',{name:'Select bulk-delete-choice.png'}).click();
  }else{
    // Touch selects through Select here; a long press would select too.
    await page.locator('.library-select').click();await page.getByRole('button',{name:'Select bulk-delete-choice.png',exact:true}).click();
  }
  const actions=page.getByRole('region',{name:'Selected file actions'});
  await expect(actions).toContainText('1 selected');
  await expect(actions.getByRole('button',{name:'Clear selection'})).toBeVisible();
  await actions.getByRole('button',{name:'Move to trash'}).click();
  const permanent=page.getByRole('checkbox',{name:/Permanently delete/});
  const dialog=page.getByRole('dialog');
  await expect(permanent).not.toBeChecked();
  await expect(dialog.getByText('Skip Trash. This cannot be undone.')).toBeVisible();
  await expect(dialog.getByRole('button',{name:'Move to trash',exact:true})).toBeVisible();
  await page.screenshot({path:testInfo.outputPath('bulk-delete-default.png')});
  await permanent.check();
  await expect(page.getByRole('heading',{name:'Permanently delete?'})).toBeVisible();
  await expect(dialog.getByRole('button',{name:'Permanently delete',exact:true})).toBeVisible();
  await page.screenshot({path:testInfo.outputPath('bulk-delete-permanent.png')});
  await permanent.uncheck();
  await expect(page.getByRole('heading',{name:'Move to trash?'})).toBeVisible();
  await permanent.check();
  await dialog.getByRole('button',{name:'Permanently delete',exact:true}).click();
  await expect(page.getByRole('region',{name:'Selected file actions'})).toHaveCount(0);
  const trash=await page.request.get(app.url+'/api/trash');
  expect((await trash.json()).entries.some((entry:{id:string})=>entry.id===id)).toBe(false);
});

for(const from of ['tile','viewer'])test('single file Delete uses the same Trash confirmation and JSON request from the '+from,async({page,app},testInfo)=>{
  await setup(page,app);
  const uploaded=await page.request.put(app.url+'/api/upload?name=single-trash.png',{
    headers:{'X-Openbacky':'1','X-Upload-Id':randomUUID(),'Content-Type':'image/png'},
    data:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=','base64'),
  });
  expect(uploaded.status()).toBe(201);
  const id=(await uploaded.json()).entry.id;
  await page.reload();
  if(from==='viewer'){
    await page.getByRole('button',{name:'Preview single-trash.png'}).click();
    await expect(page.locator('body')).toHaveCSS('overflow-y','hidden');
    await page.getByRole('button',{name:'Move single-trash.png to Trash'}).click();
  }else await (await openTileActions(page,'single-trash.png')).getByRole('button',{name:'Move to Trash',exact:true}).click();
  const dialog=from==='viewer'?page.getByRole('dialog',{name:'Confirm deletion'}):page.getByRole('dialog');
  if(from==='tile')await expect(dialog.getByRole('checkbox',{name:/Permanently delete/})).not.toBeChecked();
  await page.screenshot({path:testInfo.outputPath('single-delete-confirmation.png')});
  let body:unknown;
  await page.route('**/api/entries/'+id,async route=>{
    if(route.request().method()!=='DELETE')return route.continue();
    body=route.request().postDataJSON();
    if(!body)return route.fulfill({status:400,contentType:'application/json',body:JSON.stringify({error:'Use a JSON object for this request.'})});
    return route.continue();
  });
  await dialog.getByRole('button',{name:'Move to trash',exact:true}).click();
  await expect(dialog).toHaveCount(0);
  expect(body).toEqual({});
  const trash=await page.request.get(app.url+'/api/trash');
  expect((await trash.json()).entries.some((entry:{id:string})=>entry.id===id)).toBe(true);
  await expect(page.locator('body')).not.toHaveCSS('overflow-y','hidden');
  if(testInfo.project.name==='chromium'){
    // Leave room to scroll even after deleting the fixture's only photo.
    await page.addStyleTag({content:'body {min-height:200vh}'});
    await page.mouse.wheel(0,300);
    await expect.poll(()=>page.evaluate(()=>window.scrollY)).toBeGreaterThan(0);
  }
});

test('account profile edits inline and crops an avatar in desktop dialog or mobile sheet',async({page,app},testInfo)=>{
  test.skip(!['chromium','mobile-webkit'].includes(testInfo.project.name));
  await page.setViewportSize(testInfo.project.name==='chromium'?{width:1280,height:800}:{width:390,height:844});
  await setup(page,app);
  await page.goto(app.url+'/account');
  await expect(page.getByRole('heading',{name:'Your profile'})).toHaveCount(0);
  await page.getByRole('button',{name:'Edit display name'}).click();
  await page.getByLabel('Display name',{exact:true}).fill('Ashish Ansurkar');
  await page.getByRole('button',{name:'Save display name'}).click();
  await expect(page.getByRole('heading',{name:'Ashish Ansurkar'})).toBeVisible();
  await page.getByRole('button',{name:'Edit username'}).click();
  await page.getByLabel('Username',{exact:true}).fill('ashishansurkar');
  await page.getByRole('button',{name:'Save username'}).click();
  await expect(page.locator('.username-line')).toContainText('@ashishansurkar');

  await page.getByRole('button',{name:'Edit profile photo'}).click();
  const dialog=page.getByRole('dialog',{name:'Edit profile photo'});
  await expect(dialog).toBeVisible();
  if(testInfo.project.name==='mobile-webkit')await expect.poll(async()=>{const box=await dialog.boundingBox();return box?Math.abs(box.y+box.height-844):100;}).toBeLessThan(3);
  const sheet=await dialog.boundingBox();expect(sheet).not.toBeNull();
  if(testInfo.project.name==='mobile-webkit')expect(sheet!.x).toBeLessThan(2);
  else{expect(sheet!.x).toBeGreaterThan(200);expect(sheet!.y).toBeGreaterThan(0);}
  const right=await sharp({create:{width:300,height:400,channels:3,background:'#3268c9'}}).png().toBuffer();
  const photo=await sharp({create:{width:600,height:400,channels:3,background:'#e94f37'}}).composite([{input:right,left:300,top:0}]).png().toBuffer();
  await dialog.locator('input[type=file]').setInputFiles({name:'profile.png',mimeType:'image/png',buffer:photo});
  const viewport=dialog.getByRole('button',{name:/Drag photo to position it/});
  await expect(viewport.locator('img')).toBeVisible();
  const box=await viewport.boundingBox();expect(box).not.toBeNull();
  await page.mouse.move(box!.x+box!.width/2,box!.y+box!.height/2);
  await page.mouse.down();await page.mouse.move(box!.x+box!.width/2+45,box!.y+box!.height/2,{steps:5});await page.mouse.up();
  await page.screenshot({path:testInfo.outputPath('account-photo-editor.png')});
  await dialog.getByRole('button',{name:'Save photo'}).click();
  await expect(dialog).toHaveCount(0);
  const auth=await(await page.request.get(app.url+'/api/auth/status')).json(),avatar=await page.request.get(app.url+'/api/avatars/'+auth.user.id);
  expect(avatar.status()).toBe(200);const image=await avatar.body(),metadata=await sharp(image).metadata();
  expect(metadata.width).toBe(512);expect(metadata.height).toBe(512);expect(metadata.format).toBe('jpeg');
  const center=await sharp(image).extract({left:256,top:256,width:1,height:1}).raw().toBuffer();expect(center[0]).toBeGreaterThan(center[2]);
  await page.getByRole('button',{name:'Edit profile photo'}).click();
  await page.getByRole('dialog',{name:'Edit profile photo'}).getByRole('button',{name:'Remove photo'}).click();
  await expect(page.getByRole('dialog',{name:'Edit profile photo'})).toHaveCount(0);
  expect((await page.request.get(app.url+'/api/avatars/'+auth.user.id)).status()).toBe(404);
  await page.getByRole('button',{name:'Edit profile photo'}).click();
  await expect(page.getByRole('dialog',{name:'Edit profile photo'}).getByRole('button',{name:'Remove photo'})).toHaveCount(0);
});

test('Library square tiles expose selection and keep 44px mobile targets',async({page,app},testInfo)=>{
 await setup(page,app);
 const entries=[{id:randomUUID(),name:'portrait-selection.png',size:100,kind:'file',mime:'image/png',preview_kind:'image',created:Date.now(),modified:Date.now(),parent:null,connector_id:null,media_width:900,media_height:1200},{id:randomUUID(),name:'landscape-selection.png',size:100,kind:'file',mime:'image/png',preview_kind:'image',created:Date.now(),modified:Date.now(),parent:null,connector_id:null,media_width:1600,media_height:900}];
 await page.route(/\/api\/(?:entries|library-feed)\?/,route=>route.fulfill({json:{entries,nextCursor:null,breadcrumbs:[],limit:100}}));
 const image=await sharp({create:{width:400,height:300,channels:3,background:'#62a8e8'}}).webp().toBuffer();
 await page.route('**/api/entries/*/thumbnail*',route=>route.fulfill({contentType:'image/webp',body:image}));
 for(const width of [320,390,1280]){
  await page.setViewportSize({width,height:844});await page.mouse.move(width-1,0);await page.goto(app.url+'/library');await expect(page.locator('.media-card')).toHaveCount(2);
  const boxes=await page.locator('.media-card').evaluateAll(nodes=>nodes.map(node=>{const r=node.getBoundingClientRect();return{x:r.x,y:r.y,width:r.width,height:r.height};}));
  expect(boxes.every(box=>Math.abs(box.width-box.height)<1)).toBe(true);expect(boxes[0].y).toBeCloseTo(boxes[1].y,0);
  // Tiles carry no buttons at rest; the selection circle keeps a 44px target for when it shows.
  const selectorBox=await page.locator('.media-card .item-selector').first().boundingBox();expect(selectorBox!.width).toBeGreaterThanOrEqual(44);expect(selectorBox!.height).toBeGreaterThanOrEqual(44);
  // Thumbnail rule: the star never shows at rest; touch screens drop it and a fine pointer reveals it on hover.
  await expect(page.locator('.media-card .favourite-button').first()).toHaveCSS('opacity','0');
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  await page.locator('.library-select').click();await expect(page.locator('.library-select')).toHaveText('Done');
  await page.getByRole('button',{name:'Select portrait-selection.png',exact:true}).click();await expect(page.getByRole('region',{name:'Selected file actions'})).toContainText('1 selected');
  // Deselecting the last photo leaves selection mode (Phase 10b); Select with nothing chosen still enters it.
  await page.getByRole('button',{name:'Deselect portrait-selection.png',exact:true}).click();await expect(page.locator('.library-select')).toHaveAttribute('aria-pressed','false');await expect(page.getByRole('button',{name:'Preview portrait-selection.png',exact:true})).toBeVisible();
  await page.locator('.library-select').click();await expect(page.locator('.library-select')).toHaveAttribute('aria-pressed','true');await page.keyboard.press('Escape');await expect(page.locator('.library-select')).toHaveAttribute('aria-pressed','false');
  await page.screenshot({path:testInfo.outputPath(`library-squares-${width}.png`)});
 }
});

test('Library item actions use a mobile sheet and a complete desktop menu in both views',async({page,app})=>{
 await setup(page,app);
 const uploaded=await page.request.put(app.url+'/api/upload?name=action-photo.png',{headers:{'X-Openbacky':'1','X-Upload-Id':randomUUID(),'Content-Type':'image/png'},data:await sharp({create:{width:400,height:300,channels:3,background:'#62a8e8'}}).png().toBuffer()});expect(uploaded.status()).toBe(201);
 for(const width of [320,390,1280])for(const mode of ['media','files']){
  await page.setViewportSize({width,height:844});await page.goto(app.url+'/library?mode='+mode);
  if(mode==='media'){
   // Photos: one sheet at every width, reached from More actions (or a right-click); a long press selects.
   const sheet=await openTileActions(page,'action-photo.png');
   for(const name of ['Favourite','Share','Add to album','Move or copy','Rename','Details','Move to Trash'])await expect(sheet.getByRole('button',{name,exact:true})).toBeVisible();
   await expect(sheet.getByRole('link',{name:'Download',exact:true})).toBeVisible();
   await expect.poll(async()=>{const box=await sheet.boundingBox();return box!.y+box!.height;}).toBeLessThanOrEqual(845);
   await page.keyboard.press('Escape');await expect(sheet).toHaveCount(0);await expect(page.getByRole('button',{name:'More actions for action-photo.png',exact:true})).toBeFocused();
   await (await openTileActions(page,'action-photo.png')).getByRole('button',{name:'Rename',exact:true}).click();await expect(page.getByRole('dialog',{name:'Rename',exact:true})).toBeVisible();await expect(page.getByLabel('Name',{exact:true})).toHaveValue('action-photo.png');await page.getByRole('button',{name:'Cancel',exact:true}).click();
   continue;
  }
  const trigger=page.getByRole('button',{name:'Actions for action-photo.png',exact:true});await trigger.click();
  const panel=width<721?page.getByRole('dialog',{name:'Actions for action-photo.png'}):page.locator('.dropdown-panel');
  await expect(panel.getByRole('button',{name:'Delete',exact:true})).toBeVisible();await expect(panel.getByRole('button',{name:'Share',exact:true})).toBeVisible();
  await expect.poll(async()=>{const box=await panel.boundingBox();return box!.y+box!.height;}).toBeLessThanOrEqual(845);const box=await panel.boundingBox();expect(box!.y).toBeGreaterThanOrEqual(0);
  expect(await panel.evaluate(node=>node.scrollHeight<=node.clientHeight+1)).toBe(true);
  if(width<721){
   await expect(panel.getByRole('heading',{name:'action-photo.png'})).toBeVisible();
   await expect(panel.getByRole('button',{name:'Close file actions'})).toBeFocused();
   await page.keyboard.press('Tab');await expect(panel.getByRole('button',{name:'Rename',exact:true})).toBeFocused();
   await page.keyboard.press('Shift+Tab');await expect(panel.getByRole('button',{name:'Close file actions'})).toBeFocused();
   await page.keyboard.press('Shift+Tab');await expect(panel.getByRole('button',{name:'Delete',exact:true})).toBeFocused();
   await page.keyboard.press('Tab');await expect(panel.getByRole('button',{name:'Close file actions'})).toBeFocused();
  }
  await page.keyboard.press('Escape');await expect(panel).toHaveCount(0);if(width<721)await expect(trigger).toBeFocused();
  await trigger.click();await panel.getByRole('button',{name:'Rename',exact:true}).click();await expect(page.getByRole('dialog',{name:'Rename',exact:true})).toBeVisible();await expect(page.getByLabel('Name',{exact:true})).toHaveValue('action-photo.png');await page.getByRole('button',{name:'Cancel',exact:true}).click();
 }
});

test('Library keeps folder sharing and restores sort, filters and layout after reload and back',async({page,app})=>{
 await setup(page,app);
 const created=await page.request.post(app.url+'/api/folders',{headers:{'X-Openbacky':'1'},data:{name:'Persistent folder'}}),folder=(await created.json()).entry;
 const entries=[{id:randomUUID(),name:'persistent-photo.png',size:100,kind:'file',mime:'image/png',preview_kind:'image',favourite:true,created:Date.now(),modified:Date.now(),parent:folder.id,connector_id:null}];
 await page.route(/\/api\/(?:entries|library-feed)\?/,route=>route.fulfill({json:{entries,nextCursor:null,breadcrumbs:new URL(route.request().url()).searchParams.get('parent')?[{id:folder.id,name:folder.name}]:[],limit:100}}));
 await page.goto(app.url+'/library/'+folder.id+'?storage=managed');await expect(page.getByRole('button',{name:'Folder settings',exact:true})).toHaveCount(1);
 await page.getByRole('button',{name:'Folder settings',exact:true}).click();await page.getByRole('button',{name:'Share folder',exact:true}).click();await expect(page.getByRole('dialog',{name:/^Share /})).toBeVisible();await page.getByRole('button',{name:'Close sharing',exact:true}).click();
 await page.getByRole('tablist',{name:'Files views'}).getByRole('tab',{name:'All files',exact:true}).click();await expect(page.getByRole('button',{name:'Folder settings',exact:true})).toHaveCount(1);
 const panel=await openViewOptions(page);await panel.getByRole('radio',{name:'List',exact:true}).click();await chooseSort(panel,'Name','A–Z');await panel.getByRole('button',{name:'Favourites',exact:true}).click();await panel.getByRole('searchbox',{name:'Filter by name'}).fill('persistent');await panel.getByRole('button',{name:'Done',exact:true}).click();
 await expect(page).toHaveURL(/filterName=persistent/);await expect(page.getByLabel('Active filters',{exact:true})).toContainText('Favourites');
 const saved=page.url();await page.reload();await expect(page.getByLabel('Active filters',{exact:true})).toContainText('persistent');const restored=await openViewOptions(page);await expect(restored.getByRole('radio',{name:'List',exact:true})).toHaveAttribute('aria-checked','true');await expectSort(restored,'Name','A–Z');await expect(restored.locator('.shell-sheet-description')).toContainText('Name, A–Z');await restored.getByRole('button',{name:'Done',exact:true}).click();await expect(restored).toHaveCount(0);
 await page.getByRole('tablist',{name:'Files views'}).getByRole('tab',{name:'Documents',exact:true}).click();await page.goBack();await expect(page).toHaveURL(saved);await expect(page.getByLabel('Active filters',{exact:true})).toContainText('Favourites');await expect(page.getByRole('button',{name:'Folder settings',exact:true})).toHaveCount(1);
 await page.getByRole('button',{name:'Remove favourites filter'}).click();await expect(page).not.toHaveURL(/favourite=1/);await expect(page.getByRole('button',{name:'Remove name filter'})).toBeVisible();await page.getByRole('button',{name:'Remove name filter'}).click();await expect(page.getByLabel('Active filters',{exact:true})).toHaveCount(0);await page.reload();await expect(page.getByLabel('Active filters',{exact:true})).toHaveCount(0);
});

async function setup(page, app) {
  await page.goto(app.url);
  await expect(page.locator('img.brand-whale')).toBeVisible();
  await expect.poll(() => page.locator('img.brand-whale').evaluate(image => (image as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
  await expect(page.locator('link[rel="apple-touch-icon"]')).toHaveAttribute('href', /\/icons\/web\/apple-touch-icon\.png\?v=ink$/);
  await page.getByLabel('Setup key').fill('browser-setup-long-enough-key');
  await page.getByLabel('Email', { exact: true }).fill('browser@example.com');
  await page.getByLabel('Password', { exact: true }).fill('browser-test-password');
  await page.getByRole('button', { name: 'Create your space' }).click();
  await expect(page.locator('.library-page-header').getByRole('heading', { name: 'Photos', exact: true })).toBeVisible();
}
// Phones open search from the bar's round button; wider screens from the header.
async function openArchiveSearch(page) {
  const header = page.getByRole('button', { name: 'Search your archive', exact: true });
  await (await header.isVisible() ? header : page.getByRole('button', { name: 'Search', exact: true })).click();
}
// Desktops use the sidebar; phones, and tablets whose rail shows only the tabs, reach the same pages from You.
async function navigation(page, name) {
  await expect(page.getByRole('main', { name: 'File workspace' })).toBeVisible();
  const item = page.getByRole('navigation', { name: 'Main navigation', exact: true }).getByRole('link', { name, exact: true });
  if (await item.isVisible()) { await item.click(); return; }
  await page.getByRole('button', { name: 'You', exact: true }).click();
  await page.locator('.you-row').filter({ has: page.locator('strong', { hasText: new RegExp('^' + name + '$') }) }).click();
}

test('Library keeps selection guidance out of the layout and separates white previews; You opens from the avatar and leads to the account',async({page,app},testInfo)=>{
 await setup(page,app);const now=Date.now(),entries=Array.from({length:4},(_,i)=>({id:randomUUID(),name:`white-background-${i+1}.png`,kind:'file',size:100,mime:'image/png',preview_kind:'image',created:now-i,modified:now,parent:null,connector_id:null}));
 await page.route(/\/api\/(?:entries|library-feed)\?/,route=>route.fulfill({json:{entries,nextCursor:null,breadcrumbs:[],limit:100}}));
 const image=await sharp({create:{width:400,height:300,channels:3,background:'#ffffff'}}).composite([{input:Buffer.from('<svg width="400" height="300"><circle cx="200" cy="150" r="55" fill="#6e8cff"/></svg>')}]).webp().toBuffer();await page.route('**/api/entries/*/thumbnail*',route=>route.fulfill({contentType:'image/webp',body:image}));
 for(const width of [390,1280]){
  await page.setViewportSize({width,height:844});await page.goto(app.url+'/library?mode=media&group=none');await expect(page.locator('.media-card .thumbnail img.ready').first()).toBeVisible();
  await page.locator('.library-select').click();
  if(process.env.LIBRARY_UI_EVIDENCE)await page.screenshot({path:`factory/evidence/library-ui-polish-1006a/${process.env.LIBRARY_UI_EVIDENCE}/library-${width}.png`});
  {
   await expect(page.locator('.library-selection-help')).toHaveCount(0);await expect(page.locator('.toast:not([aria-hidden])')).toHaveCount(0);await page.locator('.media-card .item-selector').first().click();await expect(page.locator('.toast:not([aria-hidden])')).toHaveCount(0);
   const edge=await page.locator('.thumbnail').first().evaluate(element=>getComputedStyle(element,'::after').borderTopColor);expect(edge).not.toBe('rgba(255, 255, 255, 0.18)');expect(edge).not.toMatch(/255, 255, 255/);
  }
  await page.locator('.library-select').click();
  // Phones open You from the header avatar; wide screens from the sidebar's account button.
  if(width>=720)await page.locator('.sidebar').hover();
  if(process.env.LIBRARY_UI_EVIDENCE)await page.screenshot({animations:'disabled',path:`factory/evidence/library-ui-polish-1006a/${process.env.LIBRARY_UI_EVIDENCE}/drawer-${width}.png`});
  {
   const profile=width<720?page.locator('.shell-header-avatar'):page.locator('.sidebar .account-profile');const box=await profile.boundingBox();expect(box!.height).toBeGreaterThanOrEqual(44);
   await profile.click();await expect(page).toHaveURL(/\/you$/);await expect(page.getByRole('heading',{name:'You',exact:true})).toBeVisible();
   await page.locator('.you-profile').click();await expect(page).toHaveURL(/\/account$/);await expect(page.getByRole('heading',{name:'Profile and sign-in',exact:true})).toBeVisible();
  }
 }
});

test('Library exposes full search without a separate navigation destination',async({page,app})=>{
 await setup(page,app);
 await expect(page.getByLabel('Search all files')).toHaveCount(0);
 await openArchiveSearch(page);
 await expect(page.getByRole('dialog',{name:'Search your archive',exact:true})).toBeVisible();
 await expect(page.getByRole('searchbox',{name:'Names, tags or media format'})).toBeFocused();
});

test('mobile contextual actions keep Library and Album creation in their own context',async({page,app},testInfo)=>{
 test.skip(!['chromium','mobile-webkit'].includes(testInfo.project.name));
 await page.setViewportSize({width:390,height:844});
 await setup(page,app);
 await page.route('**/api/connectors*',route=>route.request().method()==='GET'?route.fulfill({json:{connectors:[{id:'family-archive',name:'Family archive',files:0}],nextCursor:null}}):route.continue());
 await page.goto(app.url+'/library?mode=files');
 const mobileNav=page.getByRole('navigation',{name:'Main',exact:true});
 await page.getByRole('button',{name:'Add',exact:true}).click();
 const addDialog=page.getByRole('dialog',{name:'Add to Files',exact:true});
 await expect(addDialog).toBeVisible();
 await expect(addDialog.getByText('All locations',{exact:true})).toHaveCount(0);
 await expect(addDialog.getByText('Current view',{exact:true})).toHaveCount(0);
 await expect(addDialog.getByRole('button',{name:'Create album'})).toHaveCount(0);
 await page.screenshot({path:testInfo.outputPath('library-add-sheet.png'),fullPage:true});
 await addDialog.getByRole('button',{name:/^New folder/}).click();
 await expect(page.getByRole('dialog').getByLabel('Destination folder')).toBeVisible();
 await page.getByLabel('Name',{exact:true}).fill('Tree destination');
 await page.getByRole('button',{name:'Create folder',exact:true}).click();
 const folderListing=await (await page.request.get(app.url+'/api/folders?connector=all')).json();
 const folder=folderListing.folders.find(item=>item.name==='Tree destination');
 expect(folder).toBeTruthy();
 await page.goto(app.url+'/library/'+folder.id+'?storage=managed');
 let uploadParent='';
 page.on('request',request=>{if(new URL(request.url()).pathname==='/api/uploads'&&request.method()==='POST')uploadParent=request.postDataJSON().parent;});
 await page.getByRole('button',{name:'Add',exact:true}).click();
 const destinationDialog=page.getByRole('dialog',{name:'Add to Tree destination',exact:true});
 await expect(destinationDialog).toContainText('Saving to');
 await destinationDialog.getByRole('button',{name:'Change'}).click();
 await expect(destinationDialog.getByLabel('Destination folder')).toBeVisible();
 // The picker opens inside the current folder; Back opens its storage and the folder row goes back in.
 const here=destinationDialog.locator('.location-picker-here');
 await expect(here).toHaveText('Tree destination');
 await destinationDialog.getByRole('button',{name:/^Back to Local disk/}).click();await expect(here).toHaveText(/^Local disk/);
 await destinationDialog.getByRole('button',{name:'Tree destination',exact:true}).click();await expect(here).toHaveText('Tree destination');
 await page.screenshot({path:testInfo.outputPath('library-add-destination.png'),fullPage:true});
 const fileChooserPromise=page.waitForEvent('filechooser');
 await destinationDialog.getByRole('button',{name:'Choose files',exact:true}).click();
 const fileChooser=await fileChooserPromise;
 await fileChooser.setFiles({name:'destination.txt',mimeType:'text/plain',buffer:Buffer.from('destination')});
 await expect.poll(()=>uploadParent).toBe(folder.id);
 await mobileNav.getByRole('button',{name:'Albums',exact:true}).click();
 const createAlbum=page.getByRole('button',{name:'Create album',exact:true});
 await expect(createAlbum).toBeVisible();
 await createAlbum.click();
 await expect(page.getByRole('dialog').getByRole('heading',{name:'Create album'})).toBeVisible();
 await page.screenshot({path:testInfo.outputPath('album-create-action.png'),fullPage:true});
});

test('mobile dialogs open as bottom sheets while desktop dialogs stay centered',async({page,app},testInfo)=>{
 test.skip(!['chromium','mobile-webkit'].includes(testInfo.project.name));
 await page.setViewportSize({width:390,height:844});
 await setup(page,app);
 await page.goto(app.url+'/library?mode=files');
 await page.getByRole('button',{name:'Add',exact:true}).click();
 let dialog=page.getByRole('dialog');
 await dialog.evaluate(element=>Promise.all(element.getAnimations().map(animation=>animation.finished)));
 let box=await dialog.boundingBox();
 expect(box).toBeTruthy();
 expect(Math.abs(box!.x)).toBeLessThan(2);
 expect(Math.abs(box!.y+box!.height-844)).toBeLessThan(2);
 await dialog.getByRole('button',{name:/^New folder/}).click();
 dialog=page.getByRole('dialog');
 await dialog.evaluate(element=>Promise.all(element.getAnimations().map(animation=>animation.finished)));
 box=await dialog.boundingBox();
 expect(box).toBeTruthy();
 expect(Math.abs(box!.y+box!.height-844)).toBeLessThan(2);
 await page.screenshot({path:testInfo.outputPath('folder-bottom-sheet.png')});
 await page.setViewportSize({width:1280,height:800});
 box=await dialog.boundingBox();
 expect(box).toBeTruthy();
 expect(box!.y+box!.height).toBeLessThan(790);
});

test('upload destination waits for nested folders to finish loading',async({page,app},testInfo)=>{
 await setup(page,app);
 const create=async(name:string,parent:string|null)=>{
  const response=await page.request.post(app.url+'/api/folders',{headers:{'X-Openbacky':'1'},data:{name,parent}});
  expect(response.status()).toBe(201);
  return (await response.json()).entry.id as string;
 };
 const parent=await create('Photos',null),child=await create('Trips',parent);
 let release!:()=>void,requested!:()=>void;
 const held=new Promise<void>(resolve=>release=resolve),started=new Promise<void>(resolve=>requested=resolve);
 await page.route('**/api/folders?connector=all',async route=>{requested();await held;await route.continue();});
 // Files and Photos each use their one-step Add sheet.
 await page.goto(app.url+'/library?mode=files');
 await expect(page.locator('.shell-blob').getByRole('button',{name:'Add',exact:true}).or(page.locator('.library-add')).filter({visible:true}).first()).toBeVisible();
 if(await page.locator('.shell-blob').getByRole('button',{name:'Add',exact:true}).isVisible())await page.locator('.shell-blob').getByRole('button',{name:'Add',exact:true}).click();
 else await page.locator('.library-add').click().then(()=>page.locator('.dropdown-panel').getByRole('button',{name:'Upload files',exact:true}).click());
 await started;
 const dialog=page.getByRole('dialog',{name:'Add to Files',exact:true});
 await dialog.getByRole('button',{name:'Change'}).click();
 try{
  await expect(dialog.getByRole('status',{name:'Loading folders…'})).toBeVisible();
  await expect(dialog.getByLabel('Destination folder')).toHaveCount(0);
  await page.screenshot({path:testInfo.outputPath('upload-folders-loading.png')});
 }finally{release();}
 await expect(dialog.getByRole('button',{name:'Photos',exact:true})).toBeVisible();
 await dialog.getByRole('button',{name:'Photos',exact:true}).click();
 await page.screenshot({path:testInfo.outputPath('upload-subfolder-expanded.png')});
 await expect(dialog.getByRole('button',{name:'Trips',exact:true})).toBeVisible();
 await page.screenshot({path:testInfo.outputPath('upload-subfolder-visible.png')});
 await dialog.getByRole('button',{name:'Trips',exact:true}).click();
 await expect(dialog.getByRole('button',{name:'Choose files'})).toBeEnabled();
 const chooser=page.waitForEvent('filechooser');
 await dialog.getByRole('button',{name:'Choose files'}).click();
 await (await chooser).setFiles({name:'trip.txt',mimeType:'text/plain',buffer:Buffer.from('trip')});
 await expect.poll(async()=>{
  const response=await page.request.get(app.url+'/api/entries?parent='+child);
  return (await response.json()).entries.some((entry:{name:string})=>entry.name==='trip.txt');
 }).toBe(true);
});

test('destination tree creates folders for upload and move',async({page,app},testInfo)=>{
 await setup(page,app);await page.goto(app.url+'/library?mode=files');
 await expect(page.locator('.shell-blob').getByRole('button',{name:'Add',exact:true}).or(page.locator('.library-add')).filter({visible:true}).first()).toBeVisible();
 if(await page.locator('.shell-blob').getByRole('button',{name:'Add',exact:true}).isVisible())await page.locator('.shell-blob').getByRole('button',{name:'Add',exact:true}).click();
 else await page.locator('.library-add').click().then(()=>page.locator('.dropdown-panel').getByRole('button',{name:'Upload files',exact:true}).click());
 const dialog=page.getByRole('dialog',{name:'Add to Files',exact:true});
 await dialog.getByRole('button',{name:'Change'}).click();
 await expect(dialog.getByLabel('Destination folder')).toBeVisible();
 await page.screenshot({path:testInfo.outputPath('destination-create-before.png')});
 // Open Local disk when the picker starts at the list of storages.
 const localDisk=dialog.getByRole('button',{name:/^Local disk/});if(await localDisk.isVisible())await localDisk.click();
 for(const [parent,name] of [['Local disk','Trips'],['Trips','2026']]){
  await dialog.getByRole('button',{name:'New folder in '+parent}).click();
  if(name==='Trips')await page.screenshot({path:testInfo.outputPath('destination-create-inline-editor.png')});
  await dialog.getByRole('textbox',{name:'New folder in '+parent}).fill(name);
  await dialog.getByRole('button',{name:'Create',exact:true}).click();
  await expect(dialog.locator('.location-picker-here')).toHaveText(name);
 }
 const listing=await(await page.request.get(app.url+'/api/folders?connector=all')).json();
 const trips=listing.folders.find((folder:{name:string})=>folder.name==='Trips');
 const year=listing.folders.find((folder:{name:string})=>folder.name==='2026');
 expect(trips).toBeTruthy();expect(year?.parent).toBe(trips.id);
 await page.screenshot({path:testInfo.outputPath('destination-create-after.png')});
 const chooser=page.waitForEvent('filechooser');
 await dialog.getByRole('button',{name:'Choose files'}).click();
 await(await chooser).setFiles({name:'new-destination.txt',mimeType:'text/plain',buffer:Buffer.from('destination')});
 await expect.poll(async()=>{
  const response=await page.request.get(app.url+'/api/entries?parent='+year.id);
  return(await response.json()).entries.some((entry:{name:string})=>entry.name==='new-destination.txt');
 }).toBe(true);
 await page.goto(app.url+'/library/'+year.id+'?storage=managed&mode=files');
 await page.getByRole('button',{name:'Actions for new-destination.txt'}).click();
 await page.getByRole('button',{name:'Move',exact:true}).click();
 const moveDialog=page.getByRole('dialog',{name:'Move to folder'});
 await expect(moveDialog).toContainText('Moved, not copied.');
 // Move opens at Pinned, Recent and Storage; browse to 2026 and create inside it.
 await moveDialog.getByRole('region',{name:'Storage'}).getByRole('button',{name:/^Local disk/}).click();
 await moveDialog.getByRole('button',{name:'Trips',exact:true}).click();await moveDialog.getByRole('button',{name:'2026',exact:true}).click();
 await moveDialog.getByRole('button',{name:'New folder in 2026'}).click();
 await moveDialog.getByRole('textbox',{name:'New folder in 2026'}).fill('Moved');
 await moveDialog.getByRole('button',{name:'Create',exact:true}).click();
 await expect(moveDialog.locator('.location-picker-here')).toHaveText('Moved');
 await moveDialog.getByRole('button',{name:'Move here'}).click();
 await expect(moveDialog).toHaveCount(0);
 const updated=await(await page.request.get(app.url+'/api/folders?connector=all')).json();
 const moved=updated.folders.find((folder:{name:string})=>folder.name==='Moved');
 expect(moved?.parent).toBe(year.id);
 await expect.poll(async()=>{
  const response=await page.request.get(app.url+'/api/entries?parent='+moved.id);
  return(await response.json()).entries.some((entry:{name:string})=>entry.name==='new-destination.txt');
 }).toBe(true);
});

test('album page selects a folder for future uploads',async({page,app},testInfo)=>{
 await setup(page,app);
 const created=await page.request.post(app.url+'/api/albums',{headers:{'X-Openbacky':'1'},data:{title:'Travel photos'}}),album=(await created.json()).album;
 await page.goto(app.url+'/albums/'+album.id);
 await expect(page.getByText('New uploads go to')).toHaveCount(0);
 await expect(page.getByRole('button',{name:/Upload destination/})).toHaveCount(0);
 await page.getByRole('button',{name:'Add media',exact:true}).click();
 await page.screenshot({path:testInfo.outputPath('album-add-media-before.png')});
 await page.getByRole('button',{name:'Change',exact:true}).click();
 const dialog=page.getByRole('dialog',{name:'Album upload folder'});
 await expect(dialog.getByLabel('Destination folder')).toBeVisible();
 await dialog.getByRole('button',{name:'New folder in openBacky storage'}).click();
 await dialog.getByRole('textbox',{name:'New folder in openBacky storage'}).fill('Travel originals');
 await dialog.getByRole('button',{name:'Create',exact:true}).click();
 await expect(dialog.locator('.location-picker-here')).toHaveText('Travel originals');
 await page.screenshot({path:testInfo.outputPath('album-destination-picker.png')});
 const chooserPromise=page.waitForEvent('filechooser');
 await dialog.getByRole('button',{name:'Upload here'}).click();
 const chooser=await chooserPromise;
 expect((await(await page.request.get(app.url+'/api/albums/'+album.id)).json()).album.upload_parent_id).toBeNull();
 await chooser.setFiles({name:'travel.jpg',mimeType:'image/jpeg',buffer:await sharp({create:{width:8,height:8,channels:3,background:'#fff'}}).jpeg().toBuffer()});
 await expect(dialog).toHaveCount(0);
 await expect(page.getByRole('button',{name:'More album actions'})).toBeVisible();
 await page.getByRole('button',{name:'More album actions'}).click();await page.getByRole('button',{name:'Edit album'}).click();
 await expect(page.getByLabel('Storage for new album uploads')).toHaveCount(0);
 await page.getByRole('button',{name:'Cancel'}).click();
 const saved=(await(await page.request.get(app.url+'/api/albums/'+album.id)).json()).album;
 expect(saved.upload_parent_id).toBeTruthy();
 const upload=randomUUID(),started=await page.request.post(app.url+'/api/uploads',{headers:{'X-Openbacky':'1'},data:{id:upload,albumId:album.id,name:'future.jpg',size:0,mime:'image/jpeg'}});
 expect(started.status()).toBe(201);expect((await started.json()).parent).toBe(saved.upload_parent_id);
 expect((await page.request.post(app.url+'/api/uploads/'+upload+'/complete',{headers:{'X-Openbacky':'1'}})).status()).toBe(200);
});

test('browser and server interruption resume verified bytes after file reselection', async ({ page, app }, testInfo) => {
  await setup(page, app);
  await page.goto(app.url+'/library?storage=managed');
  await expect(page.getByRole('button',{name:'Upload media',exact:true})).toBeEnabled();
  const bytes = Buffer.alloc(9 * 1024 * 1024, 65);
  const file = { name: 'resume.bin', mimeType: 'application/octet-stream', buffer: bytes };
  // Interrupt the second part; the first part is committed by the real server.
  await page.route('**/api/uploads/*', async route => {
    if (route.request().method() === 'PATCH' && route.request().headers()['upload-offset'] !== '0') await route.abort();
    else await route.continue();
  });
  await page.locator('input[type=file]').setInputFiles(file);
  await page.locator('.transfers-entry').click();
  await expect(page.getByRole('button', { name: 'Retry resume.bin' })).toBeVisible();
  await page.keyboard.press('Escape');
  const sessions = await (await page.request.get(app.url + '/api/uploads')).json();
  expect(sessions.uploads[0].offset).toBe(8 * 1024 * 1024);
  await page.unroute('**/api/uploads/*');
  await app.restart();
  await page.reload();
  await expect(page.getByText(/1 unfinished upload/)).toBeVisible();
  await page.locator('input[type=file]').setInputFiles({ ...file, buffer: Buffer.alloc(bytes.length, 66) });
  await page.locator('.transfers-entry').click();
  await expect(page.getByText('This is a different file. Reselect the original file to resume.')).toBeVisible();
  await page.keyboard.press('Escape');
  await page.reload();
  await page.locator('input[type=file]').setInputFiles(file);
  await expect(page.locator('.transfers-entry')).toHaveAttribute('aria-label','Transfers: Transfers complete');
  await page.locator('.transfers-entry').click();
  const transferDrawer=page.getByRole('dialog',{name:'Transfers'});
  await expect(transferDrawer.getByText('resume.bin',{exact:true})).toBeVisible();
  await expect(transferDrawer.getByText(/Uploaded/)).toBeVisible();
  await transferDrawer.getByRole('button',{name:'Dismiss upload history'}).click();
  await expect(transferDrawer.getByText('No uploads in progress.')).toBeVisible();
  await page.keyboard.press('Escape');
  const listing = await (await page.request.get(app.url + '/api/entries')).json();
  const downloaded = await page.request.get(app.url + '/api/entries/' + listing.entries[0].id + '/download');
  expect(await downloaded.body()).toEqual(bytes);
  await expect(page.getByRole('region', { name: 'Uploads' })).toHaveCount(0);
  await navigation(page, 'System status');
  await expect(page.getByText('0 unfinished uploads awaiting cleanup.')).toBeVisible();
  // Leave the desktop navigation's hover/focus expansion before clicking beneath it.
  await page.getByRole('button', { name: 'Retry cleanup', exact: true }).focus();
  await page.mouse.move(page.viewportSize()!.width-10,10);
  const cleanup=page.waitForResponse(response=>response.url().endsWith('/api/operations/retry')&&response.request().method()==='POST');
  await page.getByRole('button', { name: 'Retry cleanup', exact: true }).click();
  expect((await cleanup).status()).toBe(200);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.screenshot({ path: testInfo.outputPath('system-status.png'), fullPage: true });
});

test('file-operation panel auto-closes completed work and can be dismissed while active',async({page,app})=>{
  await setup(page,app);let status:'running'|'completed'='running';
  await page.route('**/api/batches*',route=>route.fulfill({json:{batches:[{id:'test-batch',kind:'move',status,total:1,completed:status==='completed'?1:0,failed:0}]}}));
  await page.reload();
  const panel=page.getByRole('region',{name:'File operations'});
  await expect(panel).toBeVisible();
  await page.getByRole('button',{name:'Dismiss file operations'}).click();
  await expect(panel).toHaveCount(0);
  status='completed';
  await page.reload();
  await expect(panel).toHaveCount(0);
});

test('password folder link, public browsing, revocation and trash restore work in the UI', async ({ page, browser, app }, testInfo) => {
  await setup(page, app);
  await page.goto(app.url+'/library?storage=managed&mode=files');
  if(testInfo.project.name==='mobile-webkit'){await page.getByRole('button',{name:'Add',exact:true}).click();await page.getByRole('dialog',{name:'Add to Files'}).getByRole('button',{name:/^New folder/}).click();}else await page.locator('.library-add').click().then(()=>page.getByRole('button',{name:'New folder',exact:true}).click());
  await page.getByLabel('Name', { exact: true }).fill('Family memories');
  await page.getByRole('button', { name: 'Create folder', exact: true }).click();
  await page.getByRole('button', { name: 'Folder settings for Family memories' }).click();
  await page.getByRole('button', { name: 'Share folder', exact: true }).click();
  await page.getByRole('tab', { name: 'Link', exact: true }).click();
  await page.getByLabel('Link expires',{exact:true}).click();
  await page.getByRole('option', { name: 'Until revoked' }).click();
  await page.getByLabel('Password (optional)').fill('family-link-password');
  await page.getByRole('button', { name: 'Create link', exact: true }).click();
  const link = await page.getByLabel('Your link',{exact:true}).inputValue();
  await page.getByRole('button', { name: 'Done', exact: true }).click();
  const visitor = await browser.newContext({ viewport: page.viewportSize()! });
  try {
    const publicPage = await visitor.newPage();
    await publicPage.goto(link);
    await expect(publicPage.getByRole('link',{name:'openBacky',exact:true})).toBeVisible();
    await publicPage.getByLabel('Link password').fill('wrong-password');
    await publicPage.getByRole('button', { name: 'Open shared content' }).click();
    await expect(publicPage.getByRole('alert')).toContainText('incorrect');
    await publicPage.getByLabel('Link password').fill('family-link-password');
    await publicPage.getByRole('button', { name: 'Open shared content' }).click();
    await expect(publicPage.getByRole('heading', { name: 'Family memories' })).toBeVisible();
    await expect(publicPage.getByText('browser@example.com')).toHaveCount(0);
    await publicPage.screenshot({ path: testInfo.outputPath('public-folder.png'), fullPage: true });
    await page.getByRole('button', { name: 'Folder settings for Family memories' }).click();
    await page.getByRole('button', { name: 'Delete', exact: true }).click();
    await page.getByRole('button', { name: 'Move to trash', exact: true }).click();
    await publicPage.reload();
    await expect(publicPage.getByRole('heading', { name: 'Link unavailable' })).toBeVisible();
    await expect(publicPage.getByRole('heading', { name: 'Family memories' })).toHaveCount(0);
    await navigation(page, 'Trash');
    await expect(page.getByRole('main').getByText('Family memories', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Restore', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Nothing in trash' })).toBeVisible();
    await publicPage.reload();
    await expect(publicPage.getByRole('heading', { name: 'Link unavailable' })).toBeVisible();
    await navigation(page, 'Activity');
    await expect(page.getByText('Item restored', { exact: true })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await page.screenshot({ path: testInfo.outputPath('activity.png'), fullPage: true });
  } finally { await visitor.close(); }
});

test('failed preview pages append, retain results on error, and reset on refresh',async({page,app})=>{
  await setup(page,app);let failMore=true;
  await page.route('**/api/operations?*',async route=>{
    const more=new URL(route.request().url()).searchParams.has('cursor');
    if(more&&failMore){await route.fulfill({status:503,json:{error:'Temporarily unavailable.'}});return;}
    await route.fulfill({json:{previews:[{status:'failed',count:2}],previewFailures:[{entry_id:more?'second':'first',name:more?'later.png':'first.png',attempts:3,error:'Preview could not be generated.'}],previewNextCursor:more?null:'next-page',remoteCleanup:0,localCleanupCount:0,localCleanup:[],remoteFailures:[],uploadFailures:[],expiredUploads:0,trashed:0}});
  });
  await navigation(page,'System status');
  const more=page.getByRole('button',{name:'Load more failed previews'});
  await more.click();await expect(page.getByRole('alert')).toContainText('Temporarily unavailable.');
  await expect(page.getByText('first.png',{exact:true})).toBeVisible();
  failMore=false;await more.click();await expect(page.getByText('later.png',{exact:true})).toBeVisible();
  await expect(page.getByText('first.png',{exact:true})).toBeVisible();await expect(more).toHaveCount(0);
  await page.getByRole('button',{name:'Refresh',exact:true}).click();await expect(more).toBeVisible();
  await expect(page.getByText('later.png',{exact:true})).toHaveCount(0);
});

test('album header and media type filters include later pages',async({page,app},testInfo)=>{
 await setup(page,app);
 const created=await page.request.post(app.url+'/api/albums',{headers:{'X-Openbacky':'1'},data:{title:'Filter album'}}),{album}=await created.json();
 const photo={id:randomUUID(),name:'photo.png',size:100,created:Date.now(),preview_kind:'image',media_width:640,media_height:480,favourite:false};
 const video={...photo,id:randomUUID(),name:'clip.mp4',preview_kind:'video',favourite:true};
 const contributors=[{id:album.owner,display_name:'Album Owner',username:null,avatar_version:0,initials:'AO'},{id:'manager-id',display_name:'Album Manager',username:null,avatar_version:1,initials:'AM'},{id:'guest:invite',display_name:null,username:null,avatar_version:0,initials:'CO',guest:true}];
 let laterPages=0;const albumQueries:string[]=[];
  await page.route('**/api/albums/'+album.id+'?*',route=>{const url=new URL(route.request().url()),later=url.searchParams.has('cursor'),type=url.searchParams.get('type');albumQueries.push(url.search);if(later)laterPages++;return route.fulfill({json:{album,contributors,contributorCount:3,entries:type==='video'||url.searchParams.get('favourite')==='1'?[video]:type==='image'?[photo]:later?[video]:[photo],nextCursor:type||url.searchParams.get('favourite')==='1'||later?null:'page-two'}});});
 const poster=await sharp({create:{width:64,height:48,channels:3,background:'#507762'}}).png().toBuffer();
 await page.route('**/api/avatars/manager-id?*',route=>route.fulfill({contentType:'image/png',body:poster}));
 await page.route('**/api/albums/'+album.id+'/items/*/thumbnail*',route=>route.fulfill({contentType:'image/png',body:poster}));
 await page.goto(app.url+'/albums/'+album.id);
 await expect(page.locator('.avatar-stack .stack-avatar')).toHaveCount(3);
 await expect(page.locator('.avatar-stack')).toContainText('AO');
 await expect(page.locator('.avatar-stack')).toContainText('CO');
 await expect(page.locator('.avatar-stack img')).toHaveCount(1);
 await expect(page.getByLabel('Jump to date',{exact:true})).toHaveCount(0);
 await expect(page.locator('.album-group-heading .group-date-jump')).toBeVisible();
 await page.getByRole('button',{name:'View options'}).click();
 let panel=page.getByRole('dialog',{name:'View options'});
 await panel.getByRole('button',{name:'Month',exact:true}).click();await page.screenshot({path:testInfo.outputPath('album-group-panel.png')});
 await groupBy(panel).getByRole('button',{name:'None',exact:true}).click();
 await expect(page.locator('.album-group-heading')).toHaveCount(0);
 await panel.getByRole('button',{name:'Show results'}).click();
 await page.setViewportSize({width:375,height:800});
 await page.getByRole('button',{name:'View options',exact:true}).click();
 panel=page.getByRole('dialog',{name:'View options'});const sheet=await panel.boundingBox();expect(sheet!.y).toBeGreaterThan(0);
 await page.waitForTimeout(380);
 await page.screenshot({path:testInfo.outputPath('album-sort-sheet-mobile.png')});
 await panel.getByRole('button',{name:'Show results'}).click();
 await page.setViewportSize({width:1280,height:720});
 await page.getByRole('button',{name:'View options',exact:true}).click();panel=page.getByRole('dialog',{name:'View options'});
 await chooseSort(panel,'Date taken','Oldest first');
 await expect.poll(()=>albumQueries.at(-1)).toContain('sort=created&direction=asc');
 await panel.getByRole('button',{name:'Show results'}).click();
 await expect(page.getByRole('navigation',{name:'Album media actions'})).toHaveCount(0);
 await showAlbumMedia(page,'Videos');
 await expect(page.getByRole('button',{name:'Preview clip.mp4',exact:true})).toBeVisible();
 await expect(page.getByRole('button',{name:'Preview photo.png',exact:true})).toHaveCount(0);
  expect(new URLSearchParams(albumQueries.at(-1)).get('type')).toBe('video');expect(laterPages).toBe(0);
 await showAlbumMedia(page,'Photos');
 await expect(page.getByRole('button',{name:'Preview photo.png',exact:true})).toBeVisible();
 await expect(page.getByRole('button',{name:'Preview clip.mp4',exact:true})).toHaveCount(0);
 await showAlbumMedia(page,'All');
 await page.getByRole('button',{name:'View options',exact:true}).click();panel=page.getByRole('dialog',{name:'View options'});
 await panel.getByRole('button',{name:'Favourites'}).click();
 await expect.poll(()=>albumQueries.at(-1)).toContain('favourite=1');
 await panel.getByRole('button',{name:'Show results'}).click();
 await expect(page.getByRole('button',{name:'Preview photo.png',exact:true})).toHaveCount(0);
 await page.getByRole('button',{name:/View options/}).click();panel=page.getByRole('dialog',{name:'View options'});
 await panel.getByRole('button',{name:'Clear filters'}).click();await panel.getByRole('button',{name:'Show results'}).click();
 await expect(panel).toHaveCount(0);
 await expect(page.getByRole('button',{name:'Preview photo.png',exact:true})).toBeVisible();
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
 await page.screenshot({path:testInfo.outputPath('album-header-filters-desktop.png')});
 await page.setViewportSize({width:390,height:844});
 await expect(page.locator('.album-detail-tools')).toBeVisible();
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
 await page.screenshot({path:testInfo.outputPath('album-header-filters-mobile.png')});
 await page.getByRole('button',{name:'Share album'}).click();
 await expect(page.getByRole('dialog',{name:/^Share /})).toBeVisible();
});

test('album reactions and private tags connect to structured search',async({page,app},testInfo)=>{
 await setup(page,app);
 const uploaded=await page.request.put(app.url+'/api/upload?name=summer-note.txt',{headers:{'X-Openbacky':'1','X-Upload-Id':randomUUID()},data:'summer original'});const entry=(await uploaded.json()).entry;
 const photoUpload=await page.request.put(app.url+'/api/upload?name=summer-photo.png',{headers:{'X-Openbacky':'1','X-Upload-Id':randomUUID(),'Content-Type':'image/png'},data:await sharp({create:{width:640,height:480,channels:3,background:'#507762'}}).png().toBuffer()});const photo=(await photoUpload.json()).entry;
 const created=await page.request.post(app.url+'/api/albums',{headers:{'X-Openbacky':'1'},data:{title:'Summer album'}});const album=(await created.json()).album;
 await page.request.post(app.url+'/api/albums/'+album.id+'/items',{headers:{'X-Openbacky':'1'},data:{entryId:photo.id}});
 await page.goto(app.url+'/albums/'+album.id);
 await page.getByRole('button',{name:'More album actions'}).click();await page.getByRole('button',{name:'Edit album'}).click();await expect(page.getByLabel('Storage for new album uploads')).toHaveCount(0);await page.getByRole('button',{name:'Cancel'}).click();
 await page.getByRole('button',{name:'Preview summer-photo.png',exact:true}).click();
 const stage=page.getByRole('group',{name:'Photo preview'}),surface=stage.locator('.image-surface'),previewImage=stage.locator('.thumbnail.large img');await expect(previewImage).toBeVisible();
 const [stageBox,surfaceBox,imageBox]=await Promise.all([stage.boundingBox(),surface.boundingBox(),previewImage.boundingBox()]);expect(imageBox!.width).toBeLessThanOrEqual(surfaceBox!.width);expect(imageBox!.height).toBeLessThanOrEqual(surfaceBox!.height);expect(surfaceBox!.width).toBeLessThanOrEqual(stageBox!.width);expect(surfaceBox!.height).toBeLessThanOrEqual(stageBox!.height);
 await expect(page.getByRole('group',{name:'Photo actions'})).toBeVisible();await expect(page.locator('.media-viewer').getByRole('button',{name:'Add to favourites'})).toBeVisible();await expect(page.getByRole('button',{name:'Show file information'})).toBeVisible();
 await page.getByRole('button',{name:'Download options',exact:true}).click();
 const downloads=page.getByRole('group',{name:'Download quality'});
 await expect(downloads.getByRole('link',{name:'Preview',exact:true}).locator('small')).toHaveText(/[\d.]+\s*(B|KB|MB)/);
 await expect(downloads.getByRole('link',{name:'Original',exact:true}).locator('small')).toHaveText(/[\d.]+\s*(B|KB|MB)/);
 await expect(downloads.getByRole('link',{name:'Preview',exact:true})).toHaveAttribute('href',/quality=preview/);
 await expect(downloads.getByRole('link',{name:'Original',exact:true})).toHaveAttribute('href',/\/download$/);
 await page.screenshot({path:testInfo.outputPath('download-options.png')});
 await page.keyboard.press('Escape');await expect(downloads).toHaveCount(0);await expect(page.locator('.media-viewer')).toBeVisible();
 await page.getByRole('button',{name:'Show file information'}).click();await page.locator('.details-sheet').getByRole('button',{name:'Original',exact:true}).click();await expect.poll(()=>page.locator('.original-image img').evaluate(image=>(image as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);await page.screenshot({path:testInfo.outputPath('viewer-overlay.png')});await page.locator('.details-sheet').getByRole('button',{name:'Preview',exact:true}).click();await page.keyboard.press('Escape');
 const launcher=page.getByRole('button',{name:'Choose a reaction',exact:true});await expect(launcher).toHaveAttribute('aria-expanded','false');await launcher.click();await expect(page.getByRole('group',{name:'Choose a reaction'}).locator('button')).toHaveCount(7);
 const love=page.getByRole('button',{name:'React with ❤️',exact:true});await love.click();await expect(launcher).toHaveAttribute('aria-expanded','false');await page.reload();await page.getByRole('button',{name:'Preview summer-photo.png',exact:true}).click();await page.getByRole('button',{name:'Choose a reaction',exact:true}).click();await expect(love).toHaveAttribute('aria-pressed','true');
 const laugh=page.getByRole('button',{name:'React with 😂',exact:true});await laugh.click();await expect(launcher).toHaveAttribute('aria-expanded','false');
 await page.getByRole('button',{name:'Close preview',exact:true}).click();
 await expect(page.getByLabel('1 reaction')).toContainText('😂');
 await openArchiveSearch(page);await page.getByRole('button',{name:'Search entire archive',exact:true}).click();await page.getByLabel('Names, tags or media format').fill('summer-note');await page.getByRole('button',{name:'Search',exact:true}).last().click();
 await page.getByRole('button',{name:/summer-note.txt/}).click();await page.getByLabel('Tag name',{exact:true}).fill('Holiday');await page.getByRole('button',{name:'Add tag',exact:true}).click();
 await expect(page.getByRole('button',{name:'Remove tag Holiday from file'})).toBeVisible();
 await page.getByRole('button',{name:'Close file details'}).click();await page.getByLabel('Names, tags or media format').fill('holiday');await page.getByRole('button',{name:'Search',exact:true}).last().click();
 await expect(page.getByRole('button',{name:/summer-note.txt/})).toBeVisible();
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBe(true);
});

test('mobile Search replaces Activity and exposes grouped filters',async({page,app})=>{
 await page.setViewportSize({width:390,height:844});
 await setup(page,app);
 const uploaded=await page.request.put(app.url+'/api/upload?name=favourite-photo.png',{headers:{'X-Openbacky':'1','X-Upload-Id':randomUUID(),'Content-Type':'image/png'},data:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=','base64')});const entry=(await uploaded.json()).entry;
 await page.request.put(app.url+'/api/entries/'+entry.id+'/favourite',{headers:{'X-Openbacky':'1'},data:{}});
 const mobileNav=page.getByRole('navigation',{name:'Main',exact:true});
 // Search is a button at the end of the bar's pill (G2), not a tab; Activity lives on You.
 await expect(mobileNav.getByRole('button',{name:'Search',exact:true})).toHaveCount(1);await expect(mobileNav.getByRole('button',{name:'Search',exact:true})).not.toHaveAttribute('data-tab',/./);
 await expect(mobileNav.getByRole('button',{name:'Activity',exact:true})).toHaveCount(0);
 await mobileNav.getByRole('button',{name:'Search',exact:true}).click();
 const search=page.getByRole('dialog',{name:'Search your archive',exact:true});await expect(search.getByRole('searchbox',{name:'Names, tags or media format'})).toBeVisible();
 if(await search.locator('.search-filters').getAttribute('open')===null)await search.locator('.search-filters summary').click();
 for(const heading of ['Media','Status','Tags','Albums','People','Date'])await expect(page.getByRole('heading',{name:heading,exact:true})).toBeVisible();
 await search.getByRole('button',{name:'Favourites',exact:true}).click();await expect(page.getByRole('button',{name:/^favourite-photo\.png/})).toBeVisible();
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBe(true);
});

test.describe('Offline shell',()=>{
 test.use({serviceWorkers:'allow'});
 test('offline reload shows dated metadata without cached private responses',async({page,context,app})=>{
 await setup(page,app);
 await page.request.post(app.url+'/api/folders',{headers:{'X-Openbacky':'1'},data:{name:'Offline memory folder'}});
 await page.goto(app.url+'/library?storage=all&mode=files');await expect(page.getByText('Offline memory folder',{exact:true}).first()).toBeVisible();
 await page.evaluate(async()=>{await navigator.serviceWorker.ready;});
 await expect.poll(()=>page.evaluate(()=>!!navigator.serviceWorker.controller)).toBe(true);
 await context.setOffline(true);await page.reload();
 await expect(page.getByRole('heading',{name:'You’re offline',exact:true})).toBeVisible();
 await expect(page.getByText('Offline memory folder',{exact:true})).toBeVisible();
 const cached=await page.evaluate(async()=>{const urls:string[]=[];for(const key of await caches.keys())for(const request of await(await caches.open(key)).keys())urls.push(request.url);return urls;});expect(cached.some(url=>new URL(url).pathname.startsWith('/api/'))).toBe(false);
 await page.getByRole('button',{name:'Clear saved metadata'}).click();await expect(page.getByText('Offline memory folder',{exact:true})).toHaveCount(0);
 await context.setOffline(false);await page.getByRole('button',{name:'Try reconnecting'}).click({timeout:1000}).catch(()=>{});await expect(page.getByRole('heading',{name:'Files',exact:true})).toBeVisible();
});

});

test('delete confirmation shows affected people, links, safe removal and retry before acting',async({page,app},testInfo)=>{
 await setup(page,app);
 const upload=await page.request.put(app.url+'/api/upload?name=deletion-impact.png',{headers:{'X-Openbacky':'1','X-Upload-Id':randomUUID(),'Content-Type':'image/png'},data:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=','base64')});
 expect(upload.status()).toBe(201);const id=(await upload.json()).entry.id;
 let mode:'shared'|'error'|'private'|'other-album'='shared';
 await page.route('**/api/entries/'+id+'/deletion-impact',route=>mode==='error'?route.fulfill({status:503,json:{error:'Unavailable'}}):route.fulfill({json:mode==='private'?{people:[],linkIds:[]}:mode==='other-album'?{people:[],linkIds:[],inOtherAlbums:true}:{people:[{id:'maya',name:'Maya'},{id:'kai',name:'Kai'},{id:'jordan',name:'Jordan'},{id:'sam',name:'Sam'}],linkIds:['link-one']}}));
 await page.reload();
 const open=async()=>{await (await openTileActions(page,'deletion-impact.png')).getByRole('button',{name:'Move to Trash',exact:true}).click();};
 await open();let dialog=page.getByRole('dialog',{name:/^(Move to trash|Permanently delete)\?$/});
 await expect(dialog.getByText('Jordan, Kai, Maya, Sam',{exact:true})).toBeVisible();
 await expect(dialog).toContainText('will lose access');await expect(dialog).toContainText('Anyone using a shared link');await expect(dialog.getByText('Safe to remove',{exact:true})).toHaveCount(0);
 await page.screenshot({animations:'disabled',path:'factory/evidence/delete-impact-1001a/after-shared-'+testInfo.project.name+'.png'});
 await dialog.getByRole('checkbox',{name:/Permanently delete/}).check();await expect(dialog.getByRole('heading',{name:'Permanently delete?'})).toBeVisible();await expect(dialog).toContainText('cannot be undone');
 await dialog.getByRole('button',{name:'Cancel',exact:true}).click();
 mode='other-album';await open();
 await expect(dialog).toContainText('It is also in an album someone else owns, and will leave it.');
 await expect(dialog.getByText('Safe to remove',{exact:true})).toHaveCount(0);
 await page.screenshot({animations:'disabled',path:'factory/evidence/received-album-parity-1109a/delete-impact-other-album-'+testInfo.project.name+'.png'});
 await dialog.getByRole('button',{name:'Cancel',exact:true}).click();
 mode='error';await open();await expect(dialog).toContainText('Could not check who has access');await expect(dialog.getByRole('button',{name:'Move to trash',exact:true})).toBeDisabled();await expect(dialog.getByText('Safe to remove',{exact:true})).toHaveCount(0);
 mode='private';await dialog.getByRole('button',{name:'Retry',exact:true}).click();await expect(dialog.getByText('Safe to remove',{exact:true})).toBeVisible();await expect(dialog.getByRole('button',{name:'Move to trash',exact:true})).toBeEnabled();
 await page.screenshot({animations:'disabled',path:'factory/evidence/delete-impact-1001a/after-safe-'+testInfo.project.name+'.png'});
 await dialog.getByRole('button',{name:'Cancel',exact:true}).click();
 await page.getByRole('button',{name:'Preview deletion-impact.png'}).click();
 await page.getByRole('button',{name:'Move deletion-impact.png to Trash',exact:true}).click();dialog=page.getByRole('dialog',{name:'Confirm deletion'});
 await expect(dialog.getByText('Safe to remove',{exact:true})).toBeVisible();
 await page.screenshot({animations:'disabled',path:'factory/evidence/delete-impact-1001a/after-viewer-'+testInfo.project.name+'.png'});
 await dialog.getByRole('button',{name:'Cancel',exact:true}).click();await expect(page.locator('.media-viewer')).toBeVisible();
 await page.getByRole('button',{name:'Move deletion-impact.png to Trash',exact:true}).click();await page.getByRole('dialog',{name:'Confirm deletion'}).getByRole('button',{name:'Move to trash',exact:true}).click();
 await expect(page.locator('.media-viewer')).toHaveCount(0);
 expect((await(await page.request.get(app.url+'/api/trash')).json()).entries.some((item:any)=>item.id===id)).toBe(true);
});

test('bulk deletion combines affected people once and expands the complete audience',async({page,app})=>{
 await setup(page,app);
 const people=['Maya','Kai','Jordan','Sam','Alex'].map(name=>({id:name,name}));
 for(const name of ['bulk-impact-one.png','bulk-impact-two.png']){
  const result=await page.request.put(app.url+'/api/upload?name='+name,{headers:{'X-Openbacky':'1','X-Upload-Id':randomUUID(),'Content-Type':'image/png'},data:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=','base64')});expect(result.status()).toBe(201);const id=(await result.json()).entry.id;
  await page.route('**/api/entries/'+id+'/deletion-impact',route=>route.fulfill({json:{people,linkIds:['same-link']}}));
 }
 await page.reload();
 const first=page.getByRole('button',{name:'Preview bulk-impact-one.png'});
 if(await page.evaluate(()=>matchMedia('(any-hover:hover) and (any-pointer:fine)').matches)){await first.hover();await page.getByRole('button',{name:'Select bulk-impact-one.png'}).click();}
 else{await page.locator('.library-select').click();await page.getByRole('button',{name:'Select bulk-impact-one.png',exact:true}).first().click();}
 await page.getByRole('button',{name:'Select bulk-impact-two.png',exact:true}).first().click();await page.getByRole('region',{name:'Selected file actions'}).getByRole('button',{name:'Move to trash'}).click();
 const dialog=page.getByRole('dialog');await expect(dialog).toContainText('2 selected files');await expect(dialog).toContainText('See everyone affected (5)');await expect(dialog).toContainText('Anyone using a shared link');
 await dialog.getByText('See everyone affected (5)',{exact:true}).click();await expect(dialog.locator('.deletion-impact li')).toHaveCount(5);await expect(dialog.getByRole('button',{name:'Move to trash',exact:true})).toBeEnabled();
 await dialog.getByRole('button',{name:'Cancel',exact:true}).click();await expect(page.getByRole('region',{name:'Selected file actions'})).toContainText('2 selected');
});

test('Library Files keeps square geometry and selection never shifts captions',async({page,app},testInfo)=>{
 await setup(page,app);
 const now=Date.now(),entries=[
  {id:randomUUID(),name:'A long portrait filename for checking truncation and selection.png',kind:'file',size:2400000,mime:'image/png',preview_kind:'image',media_width:900,media_height:1200,created:now,modified:now,parent:null,connector_id:null},
  {id:randomUUID(),name:'landscape-video.mp4',kind:'file',size:3400000,mime:'video/mp4',preview_kind:'video',media_width:1600,media_height:900,created:now,modified:now,parent:null,connector_id:null},
  {id:randomUUID(),name:'notes.txt',kind:'file',size:42,mime:'text/plain',created:now,modified:now,parent:null,connector_id:null}
 ];
 await page.route(/\/api\/(?:entries|library-feed)\?/,route=>route.fulfill({json:{entries:new URL(route.request().url()).searchParams.get('view')==='media'?entries.slice(0,2):entries,nextCursor:null,breadcrumbs:[],limit:100}}));
 const image=await sharp({create:{width:400,height:300,channels:3,background:'#62a8e8'}}).webp().toBuffer();
 await page.route('**/api/entries/*/thumbnail*',route=>route.fulfill({contentType:'image/webp',body:image}));
 for(const width of [320,390,600,1280]){
  await page.setViewportSize({width,height:844});await page.goto(app.url+'/library?mode=media');
  await expect(page.locator('.media-card')).toHaveCount(2);
  const media=await page.locator('.media-card').first().boundingBox();expect(media!.width).toBeCloseTo(media!.height,0);
  await page.goto(app.url+'/library?mode=files');
  const row=page.locator('.file-row').filter({hasText:entries[0].name}),frame=row.locator('.file-icon'),caption=row.locator('.file-name>span:last-child'),checkbox=row.locator('.item-selector');
  await expect(row.locator('img.ready')).toBeVisible();
  const box=await frame.boundingBox(),captionBox=await caption.boundingBox();
  expect(box!.height).toBeCloseTo(box!.width,0);
  // Tiles use the 6px --radius-tile token (harbour theme).
  await expect(frame).toHaveCSS('border-radius','6px');await expect(page.locator('.file-list')).toHaveCSS('column-gap','10px');
  expect(captionBox!.y).toBeGreaterThanOrEqual(box!.y+box!.height);await expect(caption.locator('small')).toContainText('2.3 MB');
  await expect(page.locator('.file-kind')).toHaveCount(1);await expect(page.locator('.file-kind')).toHaveAttribute('aria-hidden','true');
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  await page.locator('.library-select').click();
  const before=await row.evaluate(n=>{const frame=n.querySelector('.file-icon')!.getBoundingClientRect(),caption=n.querySelector('.file-name>span:last-child')!.getBoundingClientRect();return{width:frame.width,height:frame.height,captionWidth:caption.width,captionHeight:caption.height,captionOffset:caption.y-frame.y};});
  // Firefox can round bounding boxes by a fraction of a pixel after the selection bar appears.
  const target=await checkbox.boundingBox(),minimum=width<721?44:28;expect(target!.width).toBeGreaterThanOrEqual(minimum-.01);expect(target!.width).toBeLessThanOrEqual(48);expect(target!.height).toBeGreaterThanOrEqual(minimum-.01);expect(target!.height).toBeLessThanOrEqual(48);
  const selectionColor=()=>checkbox.evaluate(n=>getComputedStyle(n,'::before').backgroundColor);
  const uncheckedColor=await selectionColor();
  // Click the checkbox through the real pointer hit test: thumbnails must not cover it.
  await checkbox.click();await expect(checkbox).toHaveAttribute('aria-pressed','true');await expect(page.getByRole('region',{name:'Selected file actions'})).toContainText('1 selected');
  expect(await selectionColor()).not.toBe(uncheckedColor);
  const after=await row.evaluate(n=>{const frame=n.querySelector('.file-icon')!.getBoundingClientRect(),caption=n.querySelector('.file-name>span:last-child')!.getBoundingClientRect();return{width:frame.width,height:frame.height,captionWidth:caption.width,captionHeight:caption.height,captionOffset:caption.y-frame.y};});for(const key of Object.keys(before) as (keyof typeof before)[])expect(after[key]).toBeCloseTo(before[key],2);
  await row.locator('.row-selection-target').click();await expect(checkbox).toHaveAttribute('aria-pressed','false');
  await checkbox.focus();await page.keyboard.press('Space');await expect(checkbox).toHaveAttribute('aria-pressed','true');
  await page.locator('.library-select').click();
  await page.screenshot({path:testInfo.outputPath(`library-files-consistency-${width}.png`)});
  await setLibraryLayout(page,'List');
  // List rows use 46px file icons (Phase 5).
  const listFrame=await frame.boundingBox();expect(listFrame!.width).toBeLessThanOrEqual(46);expect(listFrame!.height).toBeLessThanOrEqual(48);
  if(width>720)await expect(row.locator('.file-size')).toBeVisible();
 }
});

test('Library loading placeholders match grids and compact folders before data arrives',async({page,app},testInfo)=>{
 await setup(page,app);
 const now=Date.now(),photos=[{id:randomUUID(),name:'loading-photo.png',kind:'file',size:100,mime:'image/png',preview_kind:'image',created:now,modified:now,parent:null,connector_id:null},{id:randomUUID(),name:'loading-video.mp4',kind:'file',size:100,mime:'video/mp4',preview_kind:'video',created:now,modified:now,parent:null,connector_id:null}],folders=['Family','Work'].map(name=>({id:randomUUID(),name,kind:'folder',size:0,mime:null,created:now,modified:now,parent:null,connector_id:null}));
 let release=()=>{},held:Promise<void>=Promise.resolve();
 await page.route(/\/api\/(?:entries|library-feed)\?/,async route=>{await held;return route.fulfill({json:{entries:new URL(route.request().url()).searchParams.get('view')==='media'?photos:[...folders,...photos],nextCursor:null,breadcrumbs:[],limit:100}});});
 const image=await sharp({create:{width:400,height:300,channels:3,background:'#62a8e8'}}).webp().toBuffer();await page.route('**/api/entries/*/thumbnail*',route=>route.fulfill({contentType:'image/webp',body:image}));
 for(const width of [320,1280])for(const mode of ['media','files','list']){
  held=new Promise<void>(resolve=>release=resolve);await page.setViewportSize({width,height:844});await page.goto(app.url+'/library?mode='+(mode==='media'?'media':'files')+(mode==='list'?'&layout=list':''));
  const loading=page.getByRole('status',{name:'Loading your library…'});await expect(loading).toBeVisible();await expect(loading).toHaveAttribute('aria-busy','true');await expect(page.locator('.empty')).toHaveCount(0);await expect(page.locator('.skeleton-toolbar')).toHaveCount(0);
  const skeletonFrame=mode==='list'?page.locator('.skeleton-file-row>b').first():page.locator(mode==='media'?'.skeleton-media>.skeleton-preview':'.skeleton-files.grid .skeleton-preview').first();
  const box=await skeletonFrame.boundingBox(),radius=await skeletonFrame.evaluate(n=>getComputedStyle(n).borderRadius);
  if(mode!=='list')expect(box!.width).toBeCloseTo(box!.height,0);
  if(mode!=='media'){const folder=await page.locator('.skeleton-folder').first().boundingBox(),cover=await page.locator('.skeleton-folder>b').first().boundingBox();expect(folder!.height).toBeLessThanOrEqual(88);expect(cover!.width).toBe(44);expect(cover!.height).toBe(44);}
  if(testInfo.project.name==='reduced-motion')await expect(skeletonFrame).toHaveCSS('animation-name','none');
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);await page.screenshot({path:testInfo.outputPath(`library-loading-${mode}-${width}.png`)});
  release();await expect(loading).toHaveCount(0);
  const loadedFrame=page.locator(mode==='media'?'.media-card':'.file-row:not(.folder-row) .file-icon').first();await expect(loadedFrame).toBeVisible();const loadedBox=await loadedFrame.boundingBox();expect(box!.width).toBeCloseTo(loadedBox!.width,0);expect(box!.height).toBeCloseTo(loadedBox!.height,0);await expect(loadedFrame).toHaveCSS('border-radius',radius);
 }
});

test('Library failures replace empty messages and refresh retains content with feedback',async({page,app},testInfo)=>{
 await setup(page,app);const now=Date.now(),entry={id:randomUUID(),name:'retained-photo.png',kind:'file',size:100,mime:'image/png',preview_kind:'image',created:now,modified:now,parent:null,connector_id:null};
 let fail=true,empty=false,held:Promise<void>=Promise.resolve(),release=()=>{};
 await page.route(/\/api\/(?:entries|library-feed)\?/,async route=>{await held;return fail?route.fulfill({status:503,json:{error:'Storage is temporarily unavailable.'}}):route.fulfill({json:{entries:empty?[]:[entry],nextCursor:null,breadcrumbs:[],limit:100}});});
 for(const mode of ['media','files']){
  fail=true;empty=false;await page.goto(app.url+'/library?mode='+mode);const error=page.getByRole('alert');await expect(error).toContainText('Couldn’t load your library.');await expect(page.locator('.empty')).toHaveCount(0);
  await page.screenshot({path:testInfo.outputPath(`library-error-${mode}.png`)});
  fail=false;held=new Promise<void>(resolve=>release=resolve);await error.getByRole('button',{name:'Try again'}).click();await expect(page.getByRole('status',{name:'Loading your library…'})).toBeVisible();await expect(error).toHaveCount(0);release();
  const item=page.locator(mode==='media'?'.media-card':'.file-row').first();await expect(item).toBeVisible();const before=await item.boundingBox();
  held=new Promise<void>(resolve=>release=resolve);const request=page.waitForRequest(r=>/^\/api\/(entries|library-feed)$/.test(new URL(r.url()).pathname));await page.evaluate(()=>window.dispatchEvent(new Event('online')));await request;
  const update=page.locator('.library-update-status');await expect(update).toContainText('Updating library…');await expect(item).toBeVisible();expect(await item.boundingBox()).toEqual(before);await expect(page.locator(mode==='media'?'.media-library':'.file-panel')).toHaveAttribute('aria-busy','true');
  await page.screenshot({path:testInfo.outputPath(`library-refresh-${mode}.png`)});
  fail=true;release();await expect(error).toContainText('Couldn’t update your library.');await expect(error).toContainText('Showing the last loaded items.');await expect(item).toBeVisible();await expect(page.locator('.empty')).toHaveCount(0);await expect(update).toBeEmpty();
  fail=false;empty=true;await error.getByRole('button',{name:'Try again'}).click();await expect(error).toHaveCount(0);await expect(page.locator('.empty')).toBeVisible();await expect(page.locator('.empty h2')).toHaveText(mode==='media'?'Your media will appear here.':'A fresh space for your files.');
 }
});

test('Library pagination reports progress and retries the failed page without discarding items',async({page,app})=>{
 await setup(page,app);const now=Date.now(),first={id:randomUUID(),name:'first-page.png',kind:'file',size:100,mime:'image/png',preview_kind:'image',created:now,modified:now,parent:null,connector_id:null},second={...first,id:randomUUID(),name:'second-page.png'};
 let fail=true,held:Promise<void>=Promise.resolve(),release=()=>{},rootRequests=0,pageRequests=0;
 await page.route(/\/api\/(?:entries|library-feed)\?/,async route=>{const cursor=new URL(route.request().url()).searchParams.get('cursor');if(!cursor){rootRequests++;return route.fulfill({json:{entries:[first],nextCursor:'next',breadcrumbs:[],limit:1}});}pageRequests++;await held;return fail?route.fulfill({status:503,json:{error:'Page is temporarily unavailable.'}}):route.fulfill({json:{entries:[second],nextCursor:null,breadcrumbs:[],limit:1}});});
 for(const mode of ['media','files']){
  rootRequests=0;pageRequests=0;fail=true;await page.goto(app.url+'/library?mode='+mode);await expect(page.locator(mode==='media'?'.media-card':'.file-row')).toHaveCount(1);
  held=new Promise<void>(resolve=>release=resolve);await page.getByRole('button',{name:/^Load more/}).click();await expect(page.getByRole('button',{name:'Loading more…'})).toBeDisabled();await expect(page.locator('.library-update-status')).toContainText('Loading more items…');release();
  const error=page.getByRole('alert');await expect(error).toContainText('Couldn’t load more items.');await expect(page.locator(mode==='media'?'.media-card':'.file-row')).toHaveCount(1);
  held=new Promise<void>(resolve=>release=resolve);fail=false;await error.getByRole('button',{name:'Try again'}).click();await expect(page.getByRole('button',{name:'Loading more…'})).toBeDisabled();release();
  await expect(page.locator(mode==='media'?'.media-card':'.file-row')).toHaveCount(2);await expect(error).toHaveCount(0);expect(rootRequests).toBe(1);expect(pageRequests).toBe(2);await expect(page.getByRole('button',{name:/^Load more/})).toHaveCount(0);
 }
});

test('Library waits for authentication and keeps upload unavailable until storage details load',async({page,app})=>{
 await setup(page,app);await page.setViewportSize({width:390,height:844});
 let authRelease=()=>{},entryRelease=()=>{};const authGate=new Promise<void>(resolve=>authRelease=resolve),entryGate=new Promise<void>(resolve=>entryRelease=resolve);
 await page.route('**/api/auth/status',async route=>{await authGate;await route.continue();});
 await page.route(/\/api\/(?:entries|library-feed)\?/,async route=>{await entryGate;await route.fulfill({json:{entries:[],nextCursor:null,breadcrumbs:[],limit:100}});});
 await page.goto(app.url+'/library');await expect(page.getByRole('status',{name:'Loading',exact:true})).toBeVisible();await expect(page.locator('.library-page-header')).toHaveCount(0);
 authRelease();await expect(page.getByRole('status',{name:'Loading your library…'})).toBeVisible();await expect(page.locator('.library-page-header')).toBeVisible();
 await page.getByRole('button',{name:'Add',exact:true}).click();const photosAdd=page.getByRole('dialog',{name:'Add photos',exact:true});if(await photosAdd.isVisible())await expect(photosAdd.getByRole('button',{name:'Choose photos',exact:true})).toBeDisabled();else await expect(page.getByRole('dialog').getByRole('button',{name:/^Upload files/})).toBeDisabled();await page.keyboard.press('Escape');
 entryRelease();await expect(page.locator('.library-add')).toBeEnabled();await expect(page.getByRole('button',{name:'Upload media',exact:true})).toBeEnabled();
});

test('Library ignores an obsolete page failure while a newer refresh is pending',async({page,app})=>{
 await setup(page,app);const now=Date.now(),entry={id:randomUUID(),name:'old-page.png',kind:'file',size:100,mime:'image/png',preview_kind:'image',created:now,modified:now,parent:null,connector_id:null},fresh={...entry,id:randomUUID(),name:'fresh-page.png'};
 let rootRequests=0,releaseMore=()=>{},releaseRefresh=()=>{};const moreGate=new Promise<void>(resolve=>releaseMore=resolve),refreshGate=new Promise<void>(resolve=>releaseRefresh=resolve);
 await page.route(/\/api\/(?:entries|library-feed)\?/,async route=>{const cursor=new URL(route.request().url()).searchParams.get('cursor');if(cursor){await moreGate;return route.fulfill({status:503,json:{error:'Obsolete page failure.'}});}rootRequests++;if(rootRequests>1)await refreshGate;return route.fulfill({json:{entries:[rootRequests>1?fresh:entry],nextCursor:rootRequests>1?null:'next',breadcrumbs:[],limit:1}});});
 await page.goto(app.url+'/library');await page.getByRole('button',{name:/^Load more/}).click();await expect(page.locator('.library-update-status')).toContainText('Loading more items…');
 const requested=page.waitForRequest(r=>/^\/api\/(entries|library-feed)$/.test(new URL(r.url()).pathname)&&!new URL(r.url()).searchParams.has('cursor'));await page.evaluate(()=>window.dispatchEvent(new Event('online')));await requested;
 const obsolete=page.waitForResponse(r=>new URL(r.url()).searchParams.has('cursor'));releaseMore();await obsolete;await page.evaluate(()=>new Promise<void>(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))));
 await expect(page.getByRole('alert')).toHaveCount(0);await expect(page.locator('.library-update-status')).toContainText('Updating library…');await expect(page.locator('.media-library')).toHaveAttribute('aria-busy','true');await expect(page.getByRole('button',{name:'Load more media'})).toBeDisabled();
 releaseRefresh();await expect(page.getByRole('button',{name:'Preview fresh-page.png'})).toBeVisible();await expect(page.getByRole('button',{name:'Preview old-page.png'})).toHaveCount(0);await expect(page.getByRole('alert')).toHaveCount(0);await expect(page.locator('.library-update-status')).toBeEmpty();
});

test('Library loaded selection respects visible files, filters and pagination in every layout',async({page,app},testInfo)=>{
 await setup(page,app);
 const now=Date.now(),photo={id:randomUUID(),name:'family-photo.png',kind:'file',size:100,mime:'image/png',preview_kind:'image',created:now,modified:now,parent:null,connector_id:null},video={...photo,id:randomUUID(),name:'family-video.mp4',mime:'video/mp4',preview_kind:'video'},document={...photo,id:randomUUID(),name:'family-notes.txt',mime:'text/plain',preview_kind:null},folder={...document,id:randomUUID(),name:'family-folder',kind:'folder',size:0},later={...photo,id:randomUUID(),name:'family-later.png'};
 let requests=0;
 await page.route(/\/api\/(?:entries|library-feed)\?/,route=>{requests++;const params=new URL(route.request().url()).searchParams;expect(params.get('filterName')).toBe('family');return route.fulfill({json:{entries:params.has('cursor')?[later]:[folder,photo,video,document],nextCursor:params.has('cursor')?null:'next',breadcrumbs:[],limit:4}});});
 const image=await sharp({create:{width:400,height:300,channels:3,background:'#62a8e8'}}).webp().toBuffer();await page.route('**/api/entries/*/thumbnail*',route=>route.fulfill({contentType:'image/webp',body:image}));
 for(const width of [320,1280])for(const mode of ['media','files','list']){
  requests=0;await page.setViewportSize({width,height:844});await page.goto(app.url+'/library?mode='+(mode==='media'?'media':'files')+'&group=none&filterName=family'+(mode==='list'?'&layout=list':''));
  const selectors=page.locator(mode==='media'?'.media-card .item-selector':'.file-row:not(.folder-row)>.item-selector'),count=mode==='media'?2:3;
  await page.locator('.library-select').click();await expect(selectors).toHaveCount(count);await expect(page.locator('#library-selection-scope')).toHaveText('Select files currently loaded in this view. Files on other pages are not included.');await expect(page.locator('.library-selection-help')).toHaveCount(0);await expect(page.locator('.toast:not([aria-hidden])')).toHaveCount(0);
  // Photos and Files share one selection bar (Phase 9); both call it Select all.
  const loaded=page.getByRole('button',{name:'Select all',exact:true});await loaded.click();await expect(page.getByRole('region',{name:'Selected file actions'})).toContainText(count+' selected');await expect(selectors.and(page.locator('[aria-pressed="false"]'))).toHaveCount(0);await expect(loaded).toBeDisabled();expect(requests).toBe(1);
  await page.getByRole('button',{name:/^Load more/}).click();await expect(selectors).toHaveCount(count+1);await expect(selectors.last()).toHaveAttribute('aria-pressed','false');await expect(page.getByRole('region',{name:'Selected file actions'})).toContainText(count+' selected');await expect(loaded).toBeEnabled();expect(requests).toBe(2);
  await loaded.click();await expect(page.getByRole('region',{name:'Selected file actions'})).toContainText((count+1)+' selected');await expect(page.locator('.toast:not([aria-hidden])')).toHaveCount(0);expect(requests).toBe(2);
  if(width<=720)for(const button of [loaded,page.getByRole('button',{name:'Clear selection',exact:true})]){const box=await button.boundingBox();expect(box!.width).toBeGreaterThanOrEqual(44-.01);expect(box!.height).toBeGreaterThanOrEqual(44-.01);}
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);await page.screenshot({path:testInfo.outputPath(`library-loaded-selection-${mode}-${width}.png`)});
  await page.getByRole('button',{name:'Clear selection',exact:true}).click();
  // Photos and Files both end selecting on Clear and return focus to Select (Phase 9).
  await expect(page.getByRole('region',{name:'Selected file actions'})).toHaveCount(0);await expect(page.locator('.library-select')).toHaveAttribute('aria-pressed','false');await expect(page.locator('.library-select')).toBeFocused();await expect(selectors.and(page.locator('[aria-pressed="true"]'))).toHaveCount(0);
  await page.keyboard.press('Space');await expect(page.locator('.library-select')).toHaveAttribute('aria-pressed','true');await loaded.click();await expect(page.getByRole('region',{name:'Selected file actions'})).toContainText((count+1)+' selected');await page.locator('.library-select').click();await expect(loaded).toHaveCount(0);await expect(page.locator('.library-select')).toHaveAttribute('aria-pressed','false');
  await page.locator('.library-select').click();await loaded.click();await page.keyboard.press('Escape');await expect(page.locator('.library-selection-help')).toHaveCount(0);await expect(page.getByRole('region',{name:'Selected file actions'})).toHaveCount(0);
 }
});

test('Library explains its selection cap, preserves manual choices and clears stale limit feedback',async({page,app},testInfo)=>{
 await setup(page,app);const now=Date.now(),entries=Array.from({length:101},(_,i)=>({id:randomUUID(),name:`limit-${String(i).padStart(3,'0')}.png`,kind:'file',size:100,mime:'image/png',preview_kind:'image',created:now-i,modified:now,parent:null,connector_id:null}));
 await page.route(/\/api\/(?:entries|library-feed)\?/,route=>route.fulfill({json:{entries,nextCursor:null,breadcrumbs:[],limit:101}}));const image=await sharp({create:{width:20,height:20,channels:3,background:'#62a8e8'}}).webp().toBuffer();await page.route('**/api/entries/*/thumbnail*',route=>route.fulfill({contentType:'image/webp',body:image}));
 await page.setViewportSize({width:390,height:844});await page.goto(app.url+'/library?mode=media&group=none');await page.locator('.library-select').click();
 const selectors=page.locator('.media-card .item-selector'),actions=page.getByRole('region',{name:'Selected file actions'}),loaded=page.getByRole('button',{name:'Select all',exact:true});await expect(selectors).toHaveCount(101);
 await selectors.last().click();await loaded.click();await expect(actions).toContainText('100 selected');await expect(selectors.last()).toHaveAttribute('aria-pressed','true');await expect(selectors.nth(99)).toHaveAttribute('aria-pressed','false');await expect(loaded).toBeDisabled();await expect(page.getByRole('alert')).toContainText('100-file selection limit reached.');
 await selectors.nth(99).click();await expect(selectors.nth(99)).toHaveAttribute('aria-pressed','false');await expect(actions).toContainText('100 selected');await expect(page.locator('.toast:not([aria-hidden])')).toContainText('You can select up to 100 files. Deselect a file to choose another.');
 await page.evaluate(()=>scrollTo(0,0));await page.screenshot({path:testInfo.outputPath('library-selection-cap-mobile.png')});
 await selectors.first().click();await expect(actions).toContainText('99 selected');await expect(loaded).toBeEnabled();await expect(page.locator('.toast:not([aria-hidden])')).toHaveCount(0);
 await selectors.nth(99).click();await expect(selectors.nth(99)).toHaveAttribute('aria-pressed','true');await expect(actions).toContainText('100 selected');await expect(page.locator('.toast:not([aria-hidden])')).toContainText('100-file selection limit reached.');
 // Closing the selection bar ends selecting, clears the 100-item warning and returns focus to Select.
 await actions.getByRole('button',{name:'Clear selection',exact:true}).click();await expect(actions).toHaveCount(0);await expect(page.locator('.toast:not([aria-hidden])')).toHaveCount(0);await expect(page.locator('.library-select')).toHaveAttribute('aria-pressed','false');await expect(page.locator('.library-select')).toBeFocused();await expect(page.locator('.library-selection-help')).toHaveCount(0);await expect(selectors.and(page.locator('[aria-pressed="true"]'))).toHaveCount(0);
 await page.screenshot({path:testInfo.outputPath('library-selection-cleared-mobile.png')});await expect(page.locator('.library-selection-help')).toHaveCount(0);await expect(page.getByRole('button',{name:'Preview '+entries[0].name,exact:true})).toBeVisible();
});

test('Library loaded selection waits for reliable results and reconciles files removed by refresh',async({page,app})=>{
 await setup(page,app);const now=Date.now(),first={id:randomUUID(),name:'selected-before-refresh.png',kind:'file',size:100,mime:'image/png',preview_kind:'image',created:now,modified:now,parent:null,connector_id:null},second={...first,id:randomUUID(),name:'selected-after-refresh.png'};
 let entries=[first,second],fail=false,held:Promise<void>=Promise.resolve(),release=()=>{};
 await page.route(/\/api\/(?:entries|library-feed)\?/,async route=>{await held;return fail?route.fulfill({status:503,json:{error:'Storage unavailable.'}}):route.fulfill({json:{entries,nextCursor:null,breadcrumbs:[],limit:100}});});const image=await sharp({create:{width:20,height:20,channels:3,background:'#62a8e8'}}).webp().toBuffer();await page.route('**/api/entries/*/thumbnail*',route=>route.fulfill({contentType:'image/webp',body:image}));
 await page.goto(app.url+'/library?mode=media&group=none');await page.locator('.library-select').click();await page.locator('.media-card .item-selector').first().click();const loaded=page.getByRole('button',{name:'Select all',exact:true}),actions=page.getByRole('region',{name:'Selected file actions'});await expect(loaded).toBeEnabled();
 held=new Promise<void>(resolve=>release=resolve);const requested=page.waitForRequest(r=>/^\/api\/(entries|library-feed)$/.test(new URL(r.url()).pathname));await page.evaluate(()=>window.dispatchEvent(new Event('online')));await requested;await expect(loaded).toBeDisabled();await expect(actions).toContainText('1 selected');
 fail=true;release();await expect(page.getByRole('alert')).toBeVisible();await expect(loaded).toBeDisabled();await expect(actions).toContainText('1 selected');
 fail=false;entries=[second];await page.getByRole('alert').getByRole('button',{name:'Try again'}).click();await expect(page.locator('.media-card')).toHaveCount(1);await expect(actions).toContainText('0 selected');await expect(loaded).toBeEnabled();await loaded.click();await expect(actions).toContainText('1 selected');await expect(page.locator('.toast:not([aria-hidden])')).toHaveCount(0);
 entries=[];const emptyRequest=page.waitForRequest(r=>/^\/api\/(entries|library-feed)$/.test(new URL(r.url()).pathname));await page.evaluate(()=>window.dispatchEvent(new Event('online')));await emptyRequest;await expect(page.locator('.library-selection-help')).toHaveCount(0);await expect(page.locator('.toast:not([aria-hidden])')).toHaveCount(0);await expect(page.locator('.media-library')).toHaveAttribute('aria-busy','false');await expect(loaded).toBeDisabled();await expect(page.locator('.library-select')).toBeEnabled();await page.locator('.library-select').click();await expect(loaded).toHaveCount(0);await expect(page.locator('.library-select')).toBeDisabled();
});

test('Library category tabs preserve folder, storage, filters and separate layout choices with keyboard navigation',async({page,app},testInfo)=>{
 await setup(page,app);const folder=crypto.randomUUID(),location=crypto.randomUUID(),now=Date.now(),photo={id:crypto.randomUUID(),name:'Family photo.jpg',kind:'file',mime:'image/jpeg',preview_kind:'image',size:100,created:now,modified:now,parent:folder,connector_id:location},pdf={...photo,id:crypto.randomUUID(),name:'Family policy.pdf',mime:'application/pdf',preview_kind:'pdf'},text={...photo,id:crypto.randomUUID(),name:'Family notes.txt',mime:'text/plain',preview_kind:null},zip={...text,id:crypto.randomUUID(),name:'Family backup.zip',mime:'application/zip'},audio={...text,id:crypto.randomUUID(),name:'Family interview.mp3',mime:'audio/mpeg'},nested={...text,id:crypto.randomUUID(),name:'Family folder',kind:'folder',mime:null,size:0};
 await page.route('**/api/connectors*',route=>route.fulfill({json:{connectors:[{id:location,name:'Family storage',files:6}],nextCursor:null}}));
 await page.route(/\/api\/(?:entries|library-feed)\?/,route=>{const params=new URL(route.request().url()).searchParams;expect(params.get('parent')).toBe(folder);expect(params.get('connector')).toBe(location);expect(params.get('filterName')).toBe('Family');const view=params.get('view');return route.fulfill({json:{entries:view==='documents'?[pdf,text]:view==='media'?[photo]:[nested,photo,pdf,text,zip,audio],breadcrumbs:[{id:folder,name:'Family records'}],nextCursor:null,limit:100}});});
 const image=await sharp({create:{width:20,height:20,channels:3,background:'#62a8e8'}}).webp().toBuffer();await page.route('**/api/entries/*/thumbnail*',route=>route.fulfill({contentType:'image/webp',body:image}));
 const path=`/library/${folder}?storage=${location}&filterName=Family&sort=name&direction=asc&group=none`,tabs=page.getByRole('tablist',{name:'Files views'}),documents=tabs.getByRole('tab',{name:'Documents',exact:true}),all=tabs.getByRole('tab',{name:'All files',exact:true});
 for(const width of [320,1280]){
  await page.setViewportSize({width,height:844});await page.goto(app.url+path);await expect(tabs.getByRole('tab')).toHaveText(['Documents','All files']);await expect(all).toHaveAttribute('aria-selected','true');await expect(page).toHaveURL(/mode=files/);await expect(page.getByRole('tabpanel',{name:'All files',exact:true})).toBeVisible();
  const toolbar=await page.locator('.library-collection-toolbar').boundingBox(),bar=await tabs.boundingBox();expect(toolbar!.y).toBeGreaterThanOrEqual(bar!.y+bar!.height-1);
  for(const tab of [documents,all]){const icon=await tab.locator('svg').boundingBox(),label=await tab.locator('span').boundingBox();expect(icon!.x+icon!.width).toBeLessThanOrEqual(label!.x);expect(Math.abs(icon!.y+icon!.height/2-label!.y-label!.height/2)).toBeLessThan(2);expect(await tab.evaluate(element=>element.scrollWidth<=element.clientWidth)).toBe(true);}
  await all.focus();await page.keyboard.press('ArrowRight');await expect(documents).toBeFocused();await expect(documents).toHaveAttribute('aria-selected','true');await expect(page).toHaveURL(/mode=documents/);await expect(page.locator('.file-row')).toHaveCount(2);await expect(page.locator('.file-list')).not.toHaveClass(/grid/);await expect(page.getByRole('tabpanel',{name:'Documents',exact:true})).toBeVisible();
  await expect(page.getByRole('navigation',{name:'Folder path'})).toContainText('Family records');await expect(page.getByRole('button',{name:'Folder settings',exact:true})).toBeVisible();await expect(page.getByLabel('Active filters',{exact:true})).toContainText('Family');await expectLibrarySort(page,'Name','A–Z');
  await page.locator('.library-select').click();await page.locator('.library-select-loaded').click();await expect(page.getByRole('region',{name:'Selected file actions'})).toContainText('2 selected');await expect(page.getByRole('button',{name:'Add to album',exact:true})).toHaveCount(0);
  if(width<=720)for(const button of [documents,page.locator('.file-row>.item-selector').first(),page.locator('.file-row .row-menu .icon-button').first()]){const box=await button.boundingBox();expect(box!.width).toBeGreaterThanOrEqual(44);expect(box!.height).toBeGreaterThanOrEqual(44);}
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);await page.screenshot({path:testInfo.outputPath(`library-documents-selected-${width}.png`)});
  await setLibraryLayout(page,'Grid');await expect(page).toHaveURL(/layout=grid/);await all.click();await expect(page.locator('.file-row')).toHaveCount(6);await expect(page.locator('.file-list')).toHaveClass(/grid/);await expect(page.getByRole('region',{name:'Selected file actions'})).toHaveCount(0);await expect(page.locator('.library-select')).toHaveAttribute('aria-pressed','false');
  await setLibraryLayout(page,'List');await documents.click();await expect(page.locator('.file-list')).toHaveClass(/grid/);await all.click();await expect(page.locator('.file-list')).not.toHaveClass(/grid/);await documents.click();await page.reload();await expect(documents).toHaveAttribute('aria-selected','true');await expect(page.locator('.file-list')).toHaveClass(/grid/);await expect(page).toHaveURL(/filterName=Family/);
  await page.goBack();await expect(all).toHaveAttribute('aria-selected','true');await expect(page.locator('.file-list')).not.toHaveClass(/grid/);await page.goForward();await expect(documents).toHaveAttribute('aria-selected','true');await expect(page.locator('.file-list')).toHaveClass(/grid/);
  await documents.focus();await page.keyboard.press('End');await expect(all).toBeFocused();await page.keyboard.press('ArrowRight');await expect(documents).toBeFocused();await page.keyboard.press('ArrowLeft');await expect(all).toBeFocused();await page.keyboard.press('Home');await expect(documents).toBeFocused();await expect(documents).toHaveAttribute('aria-selected','true');await expect(all).toHaveAttribute('tabindex','-1');await expect(documents).toHaveAttribute('tabindex','0');
 }
});

test('Library Documents pagination selects only loaded documents and retains the current view on later pages',async({page,app})=>{
 await setup(page,app);const now=Date.now(),first={id:crypto.randomUUID(),name:'first-document.txt',kind:'file',mime:'text/plain',size:100,created:now,modified:now,parent:null,connector_id:null},second={...first,id:crypto.randomUUID(),name:'second-document.txt'};let requests=0,release=()=>{};const held=new Promise<void>(resolve=>release=resolve);
 await page.route(/\/api\/(?:entries|library-feed)\?/,async route=>{requests++;const params=new URL(route.request().url()).searchParams;expect(params.get('view')).toBe('documents');if(params.has('cursor'))await held;return route.fulfill({json:{entries:params.has('cursor')?[second]:[first],nextCursor:params.has('cursor')?null:'next',breadcrumbs:[],limit:1}});});
 try{
  await page.goto(app.url+'/library?mode=documents&group=none');await expect(page.locator('.file-row')).toHaveCount(1);await page.locator('.library-select').click();const select=page.locator('.library-select-loaded');await select.click();await expect(page.getByRole('region',{name:'Selected file actions'})).toContainText('1 selected');expect(requests).toBe(1);
  await page.getByRole('button',{name:'Load more',exact:true}).click();await expect(select).toBeDisabled();await expect(page.getByRole('button',{name:'Loading more…',exact:true})).toBeDisabled();release();await expect(page.locator('.file-row')).toHaveCount(2);await expect(page.locator('.file-row>.item-selector').last()).toHaveAttribute('aria-pressed','false');await expect(page.getByRole('region',{name:'Selected file actions'})).toContainText('1 selected');await select.click();await expect(page.getByRole('region',{name:'Selected file actions'})).toContainText('2 selected');expect(requests).toBe(2);await expect(page.getByRole('tab',{name:'Documents',exact:true})).toHaveAttribute('aria-selected','true');
 }finally{release();}
});

test('Library Documents has folder-free loading and clear empty states including Photos without grouping',async({page,app},testInfo)=>{
 await setup(page,app);let release=()=>{},held:Promise<void>=new Promise<void>(resolve=>release=resolve);
 await page.route(/\/api\/(?:entries|library-feed)\?/,async route=>{await held;return route.fulfill({json:{entries:[],breadcrumbs:[],nextCursor:null,limit:100}});});
 try{
  await page.setViewportSize({width:320,height:844});await page.goto(app.url+'/library?mode=documents&group=none');const loading=page.getByRole('status',{name:'Loading your library…'});await expect(loading).toBeVisible();await expect(page.locator('.skeleton-folder')).toHaveCount(0);await expect(page.locator('.skeleton-file-row')).toHaveCount(6);await page.screenshot({path:testInfo.outputPath('library-documents-loading-mobile.png')});release();
  const empty=page.locator('.library-workspace .empty');await expect(empty.getByRole('heading',{name:'No documents here yet.'})).toBeVisible();await expect(empty).toContainText('PDFs, text, spreadsheets and presentations appear here.');await expect(empty.getByRole('button',{name:'Upload documents',exact:true})).toBeEnabled();
  await page.context().setOffline(true);await expect(empty.getByRole('button',{name:'Upload documents',exact:true})).toBeDisabled();await page.context().setOffline(false);await expect(empty.getByRole('button',{name:'Upload documents',exact:true})).toBeEnabled();await page.screenshot({path:testInfo.outputPath('library-documents-empty-mobile.png')});
  await page.goto(app.url+'/library?mode=documents&group=none&filterName=missing');await expect(empty.getByRole('heading',{name:'No documents match these filters.'})).toBeVisible();await expect(empty.getByRole('button')).toHaveText(['Clear filters']);await empty.getByRole('button',{name:'Clear filters',exact:true}).click();await expect(page).not.toHaveURL(/filterName/);await expect(page.getByRole('tab',{name:'Documents',exact:true})).toHaveAttribute('aria-selected','true');await expect(empty.getByRole('heading',{name:'No documents here yet.'})).toBeVisible();
  await page.getByRole('button',{name:'Photos',exact:true}).click();await expect(empty.getByRole('heading',{name:'Your media will appear here.'})).toBeVisible();await expect(page.locator('.media-group')).toHaveCount(0);await page.reload();await expect(empty.getByRole('heading',{name:'Your media will appear here.'})).toBeVisible();
 }finally{release();}
});

test('pending camera upload becomes a normal Library thumbnail without reopening',async({page,app},info)=>{
  const headers={'X-Openbacky':'1'},id=randomUUID(),name='Camera sample.png',api=app.url+'/api';
  const body=await sharp({create:{width:280,height:210,channels:3,background:'#56847a'}}).png().toBuffer();
  expect((await page.request.post(api+'/auth/setup',{headers,data:{email:'camera@example.test',password:'camera-fixture-password',setupToken:'browser-setup-long-enough-key'}})).ok()).toBeTruthy();
  await page.goto(app.url+'/library');
  await expect(page.getByText('Your media will appear here.')).toBeVisible();
  expect((await page.request.post(api+'/uploads',{headers,data:{id,name,size:body.length,mime:'image/png'}})).status()).toBe(201);
  const activity=await (await page.request.get(api+'/uploads?library=pending')).json();
  expect(activity.pending.map((item:any)=>item.id)).toEqual([id]);
  expect((await page.request.get(api+'/entries/'+id+'/download')).status()).toBe(404);
  const slot=page.getByRole('group',{name:'Unfinished upload: '+name,exact:true});
  await expect(slot).toBeVisible({timeout:20000});await expect(slot.locator('button,a,img')).toHaveCount(0);
  const before=await slot.boundingBox();expect(before).toBeTruthy();
  await page.screenshot({path:'factory/evidence/android-backup-trace-1104a/'+info.project.name+'-pending.png'});
  const checksum=(await import('node:crypto')).createHash('sha256').update(body).digest('hex');
  expect((await page.request.patch(api+'/uploads/'+id,{headers:{...headers,'upload-offset':'0','upload-checksum':checksum,'content-type':'application/octet-stream'},data:body})).ok()).toBeTruthy();
  await expect(slot).toBeVisible();
  expect((await page.request.post(api+'/uploads/'+id+'/complete',{headers,data:{}})).ok()).toBeTruthy();
  const card=page.locator('.media-card').filter({has:page.locator('img.ready')});
  await expect(card).toHaveCount(1,{timeout:20000});await expect(slot).toHaveCount(0);
  const after=await card.boundingBox();
  expect(Math.abs(after!.x-before!.x)).toBeLessThan(2);expect(Math.abs(after!.y-before!.y)).toBeLessThan(3);
  await page.screenshot({path:'factory/evidence/android-backup-trace-1104a/'+info.project.name+'-complete.png'});
});

test('all share pages link to the website and open the local web app',async({page,app})=>{
 await page.route('**/api/auth/status',route=>route.fulfill({json:{authProvider:'native',user:null}}));
 await page.route('https://openbacky.com/',route=>route.fulfill({contentType:'text/html',body:'openBacky website'}));
 const invite=randomUUID();
 for(const path of ['/s/'+'s'.repeat(43),'/guest/'+invite,'/folder-guest/'+invite]){
  await page.goto(app.url+path);
  const logo=page.getByRole('link',{name:/^open\s*Backy$/});
  await expect(logo).toHaveAttribute('href','https://openbacky.com/');
  const request=page.waitForRequest('https://openbacky.com/');
  await logo.click();
  expect((await request).headers().referer).toBeUndefined();
  await page.goBack();
  await page.getByRole('link',{name:'Open app',exact:true}).click();
  await expect(page).toHaveURL(app.url+'/login');
  await expect(page.getByRole('heading',{name:'Welcome back'})).toBeVisible();
  await expect(page.locator('.auth-legal')).toHaveCount(0);
 }
});

for(const signup of [false,true])test(`Google ${signup?'signup':'signin'} preserves email fallback and completes`,async({page,app},testInfo)=>{
 let signedIn=false,enabled=false;
 const user={id:'google-existing',email:'friend@gmail.com',displayName:'Friend',username:'friend',role:'MEMBER',mustChangePassword:false,onboardingComplete:false};
 await page.route('**/api/auth/status',r=>r.fulfill({json:{authProvider:'magic',signupEnabled:true,setupRequired:false,user:signedIn?user:null}}));
 await page.route('**/api/auth/google/status',r=>r.fulfill({json:{clientId:enabled?'123-test.apps.googleusercontent.com':null}}));
 await page.route('**/api/auth/google/challenge',r=>r.fulfill({json:{nonce:'N'.repeat(43)}}));
 await page.route('**/api/auth/google/verify',r=>{expect(r.request().postDataJSON()).toEqual({credential:'synthetic-google-token',nonce:'N'.repeat(43)});signedIn=true;return r.fulfill({json:{user}});});
 await page.route('**/api/auth/passkeys/status',r=>r.fulfill({json:{enabled:false}}));
 await page.addInitScript(()=>{(window as any).google={accounts:{id:{initialize(options:any){(window as any).googleOptions=options;},renderButton(holder:HTMLElement){const b=document.createElement('button');b.textContent='Continue with Google';b.onclick=()=>{(window as any).googleOptions.callback({credential:'synthetic-google-token'});};holder.append(b);},disableAutoSelect(){}}}};});
 await page.goto(app.url+(signup?'/signup':'/login'));
 await expect(page.getByRole('button',{name:'Continue with email',exact:true})).toBeVisible();
 await expect(page.getByRole('button',{name:'Continue with Google'})).toHaveCount(0);
 await page.screenshot({path:testInfo.outputPath('google-before.png')});
 enabled=true;await page.reload();
 await expect(page.getByRole('button',{name:'Continue with Google'})).toBeVisible();
 await page.screenshot({path:testInfo.outputPath('google-after.png')});
 await page.getByRole('button',{name:'Continue with Google'}).click();
 await expect(page.getByRole('heading',{name:'Welcome to openBacky',exact:true})).toHaveCount(0);
 expect(signedIn).toBe(true);
});
test('Google verification failure keeps email login usable',async({page,app})=>{
 await page.route('**/api/auth/status',r=>r.fulfill({json:{authProvider:'magic',signupEnabled:true,setupRequired:false,user:null}}));
 await page.route('**/api/auth/google/status',r=>r.fulfill({json:{clientId:'123-test.apps.googleusercontent.com'}}));
 await page.route('**/api/auth/google/challenge',r=>r.fulfill({json:{nonce:'N'.repeat(43)}}));
 await page.route('**/api/auth/google/verify',r=>r.fulfill({status:401,json:{error:'Google sign-in could not be verified. Please try again.'}}));
 await page.addInitScript(()=>{(window as any).google={accounts:{id:{initialize(options:any){(window as any).googleOptions=options;},renderButton(holder:HTMLElement){const b=document.createElement('button');b.textContent='Continue with Google';b.onclick=()=>{(window as any).googleOptions.callback({credential:'invalid'});};holder.append(b);}}}};});
 await page.goto(app.url+'/login');await page.getByRole('button',{name:'Continue with Google'}).click();
 await expect(page.getByRole('alert')).toContainText('could not be verified');
 await expect(page.getByRole('button',{name:'Continue with email',exact:true})).toBeEnabled();
});

test('Google signin keeps its challenge stable while the picker is open',async({page,app})=>{
 let challenges=0;
 await page.clock.install();
 await page.route('**/api/auth/status',r=>r.fulfill({json:{authProvider:'magic',signupEnabled:true,setupRequired:false,user:null}}));
 await page.route('**/api/auth/google/status',r=>r.fulfill({json:{clientId:'123-test.apps.googleusercontent.com'}}));
 await page.route('**/api/auth/google/challenge',r=>{challenges++;return r.fulfill({json:{nonce:'N'.repeat(43)}});});
 await page.addInitScript(()=>{(window as any).google={accounts:{id:{initialize(){},renderButton(holder:HTMLElement,options:any){const b=document.createElement('button');b.textContent='Continue with Google';b.onclick=options.click_listener;holder.append(b);}}}};});
 await page.goto(app.url+'/login');await expect(page.getByRole('button',{name:'Continue with Google'})).toBeVisible();
 await page.clock.fastForward(230000);await page.getByRole('button',{name:'Continue with Google'}).click();
 await page.clock.fastForward(20000);expect(challenges).toBe(1);
});

test('viewer rename reapplies library filename sort and filter',async({page,app},info)=>{
  const api=app.url+'/api',headers={'X-Openbacky':'1'};
  expect((await page.request.post(api+'/auth/setup',{headers,data:{email:'rename@example.test',password:'rename-fixture-password',setupToken:'browser-setup-long-enough-key'}})).ok()).toBeTruthy();
  for(const [name,background] of [['Trip A.png','#945956'],['Trip B.png','#426962']]){
    const id=randomUUID(),body=await sharp({create:{width:32,height:32,channels:3,background}}).png().toBuffer();
    expect((await page.request.post(api+'/uploads',{headers,data:{id,name,size:body.length,mime:'image/png'}})).ok()).toBeTruthy();
    const checksum=(await import('node:crypto')).createHash('sha256').update(body).digest('hex');
    expect((await page.request.patch(api+'/uploads/'+id,{headers:{...headers,'upload-offset':'0','upload-checksum':checksum,'content-type':'application/octet-stream'},data:body})).ok()).toBeTruthy();
    expect((await page.request.post(api+'/uploads/'+id+'/complete',{headers})).ok()).toBeTruthy();
  }
  await page.goto(app.url+'/library?sort=name&direction=asc&group=none&filterName=Trip');
  const cards=page.locator('.media-card button[aria-label^="Preview "]');
  async function rename(from:string,to:string){
    await page.getByRole('button',{name:'Preview '+from,exact:true}).click();
    await page.getByRole('button',{name:'More actions',exact:true}).click();await page.getByRole('button',{name:'Rename file',exact:true}).click();
    const dialog=page.getByRole('dialog',{name:'Rename file',exact:true});
    await dialog.getByLabel('Name',{exact:true}).fill(to);
    await dialog.getByRole('button',{name:'Rename',exact:true}).click();
    await expect(page.locator('#media-title')).toHaveText(to);
    await page.getByRole('button',{name:'Close preview'}).click();
  }
  await expect(cards.first()).toHaveAttribute('aria-label','Preview Trip A.png');
  await rename('Trip A.png','Trip Z.png');
  await expect(cards.first()).toHaveAttribute('aria-label','Preview Trip B.png');
  await expect(cards.nth(1)).toHaveAttribute('aria-label','Preview Trip Z.png');
  await page.screenshot({path:info.outputPath('sorted-after-rename.png')});
  await rename('Trip Z.png','Harbour.png');
  await expect(cards).toHaveCount(1);
  await expect(cards.first()).toHaveAttribute('aria-label','Preview Trip B.png');
});
