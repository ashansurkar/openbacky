import {test as base, expect, type Page, type CDPSession} from '@playwright/test';
import {spawn} from 'node:child_process';
import {appendFileSync,mkdirSync,mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';

const evidence='factory/evidence/android-refresh-1104a';
const test=base.extend<{app:string}>({app:async({},use)=>{
  const directory=mkdtempSync(join(tmpdir(),'openbacky-refresh-'));
  const child=spawn('bun',['--no-env-file','server/index.ts'],{env:{...process.env,DATA_DIR:directory,HOST:'127.0.0.1',PORT:'0',SETUP_TOKEN:'refresh-fixture-long-enough-key'},stdio:['ignore','pipe','pipe']});
  try{
    const url=await new Promise<string>((resolve,reject)=>{
      const timer=setTimeout(()=>reject(Error('Refresh fixture did not start')),10000);
      child.once('error',reject);
      child.stdout!.on('data',chunk=>{const port=/listening on 127.0.0.1:(\d+)/.exec(String(chunk));if(port){clearTimeout(timer);resolve('http://127.0.0.1:'+port[1]);}});
    });
    mkdirSync(evidence,{recursive:true});appendFileSync(join(evidence,'fixtures.txt'),`PID ${child.pid} ${url} DATA_DIR ${directory}\n`);await use(url);
  }finally{
    if(child.exitCode===null&&child.signalCode===null)await new Promise<void>(resolve=>{child.once('exit',()=>resolve());child.kill();});
    rmSync(directory,{recursive:true,force:true});
  }
}});
test.use({viewport:{width:390,height:844},isMobile:true,hasTouch:true,serviceWorkers:'block'});
test.skip(({browserName})=>browserName!=='chromium','Uses Chromium touch input');
test.beforeEach(async({page,app})=>{
  expect((await page.request.post(app+'/api/auth/setup',{headers:{'X-Openbacky':'1'},data:{email:'refresh@example.test',password:'refresh-test-password',setupToken:'refresh-fixture-long-enough-key'}})).ok()).toBe(true);
});
async function post(page:Page,app:string,path:string,data:object){
  const response=await page.request.post(app+'/api/'+path,{headers:{'X-Openbacky':'1'},data});
  expect(response.ok()).toBe(true);return response.json();
}
async function drag(cdp:CDPSession,x:number,y:number,dx:number,dy:number){
  await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x,y}]});
  for(let step=1;step<=6;step++)await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:x+dx*step/6,y:y+dy*step/6}]});
}
async function release(cdp:CDPSession){
  await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
}
test.describe('Android app',()=>{
  test.beforeEach(async({page})=>{
    await page.addInitScript(()=>{const w=window as any;w.androidBridge={};w.Capacitor={PluginHeaders:[],nativeCallback:()=>Promise.resolve('fixture'),nativePromise:async()=>({})};});
  });
  for(const view of ['library','albums','trash'])test('pull fetches changed '+view+' data in place',async({page,app})=>{
    const path=view==='library'?'/library?mode=files&storage=managed':'/'+view;
    await page.goto(app+path);
    await expect(page.locator('.workspace')).toBeVisible();
    const empty=view==='library'?'A fresh space for your files.':view==='albums'?'No albums':'Nothing in trash';
    await expect(page.getByText(empty,{exact:false}).first()).toBeVisible();
    const name='New '+view+' item';
    if(view==='albums')await post(page,app,'albums',{title:name});
    else{
      const {entry}=await post(page,app,'folders',{name});
      if(view==='trash')expect((await page.request.delete(app+'/api/entries/'+entry.id,{headers:{'X-Openbacky':'1'},data:{}})).ok()).toBe(true);
    }
    await expect(page.getByText(name,{exact:true})).toHaveCount(0);
    const original=page.url(),cdp=await page.context().newCDPSession(page);
    await drag(cdp,175,310,0,135);
    if(process.env.REFRESH_EVIDENCE)await page.screenshot({path:join(evidence,process.env.REFRESH_EVIDENCE+'-'+view+'.png')});
    await release(cdp);
    await expect(page.getByText(name,{exact:true}).first()).toBeVisible();
    expect(page.url()).toBe(original);
  });

  test('only a completed single pull from the top refreshes the album list',async({page,app})=>{
    for(let n=0;n<12;n++)await post(page,app,'albums',{title:'Sample '+n});
    let requests=0;
    page.on('request',request=>{if(new URL(request.url()).pathname==='/api/albums'&&request.method()==='GET')requests++;});
    await page.goto(app+'/albums');
    await expect(page.getByText('Sample 11',{exact:true})).toBeVisible();
    const initial=requests,cdp=await page.context().newCDPSession(page);
    // Start below the toolbar: like Photos, its sideways chip row keeps its own gestures.
    await drag(cdp,28,310,0,110);
    await expect(page.getByText('Release to refresh')).toBeVisible();
    await cdp.send('Input.dispatchTouchEvent',{type:'touchCancel',touchPoints:[]});
    await expect(page.getByText('Release to refresh')).toHaveCount(0);
    await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:170,y:315,id:1},{x:210,y:315,id:2}]});
    await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:170,y:435,id:1},{x:210,y:435,id:2}]});
    await release(cdp);
    expect(requests).toBe(initial);

    await page.getByRole('button',{name:'Select albums',exact:true}).click();
    await drag(cdp,175,315,0,125);await release(cdp);
    await expect(page.getByRole('button',{name:'Done',exact:true})).toBeVisible();
    expect(requests).toBe(initial);
    await page.getByRole('button',{name:'Done',exact:true}).click();
    await page.getByRole('button',{name:'Create album',exact:true}).last().click();
    const title=page.getByLabel('Album title');
    await title.fill('Unsaved album title');
    await drag(cdp,175,315,0,125);await release(cdp);
    await expect(title).toHaveValue('Unsaved album title');
    expect(requests).toBe(initial);
    // The dialog springs away (about 0.8s) and holds the page until it has gone.
    await page.keyboard.press('Escape');await expect(page.locator('.album-modal')).toHaveCount(0);
    for(const [dx,dy] of [[0,35],[110,40],[0,-150]]){
      await drag(cdp,175,315,dx,dy);await release(cdp);
    }
    await expect.poll(()=>page.evaluate(()=>scrollY)).toBeGreaterThan(0);
    await drag(cdp,175,315,0,150);await release(cdp);
    expect(requests).toBe(initial);
  });

  test('album detail refresh keeps the route and cannot overlap a pending pull',async({page,app})=>{
    const {album}=await post(page,app,'albums',{title:'Original album'});
    await page.goto(app+'/albums/'+album.id+'?group=month');
    await expect(page.getByRole('heading',{name:'Original album'}).first()).toBeVisible();
    const url=page.url(),path='/api/albums/'+album.id,cdp=await page.context().newCDPSession(page);
    expect((await page.request.patch(app+path,{headers:{'X-Openbacky':'1'},data:{title:'Updated album'}})).ok()).toBe(true);
    let requests=0,unblock!:()=>void;
    const gate=new Promise<void>(resolve=>unblock=resolve);
    await page.route(u=>u.pathname===path,async route=>{requests++;await gate;await route.continue();});
    await drag(cdp,170,315,0,130);await release(cdp);
    await expect(page.getByText('Refreshing…',{exact:true})).toBeVisible();
    await drag(cdp,170,315,0,130);await release(cdp);
    expect(requests).toBe(1);unblock();
    await expect(page.getByRole('heading',{name:'Updated album'}).first()).toBeVisible();
    expect(page.url()).toBe(url);
  });

  test('other browsing pages fetch their own data after a pull',async({page,app})=>{
    const cdp=await page.context().newCDPSession(page);
    for(const [path,apiPath] of [
      ['/search','/api/search'],['/shared?show=links','/api/shares'],
      ['/shared','/api/recipient-shares'],['/inbox','/api/notifications'],
      ['/activity','/api/activity'],['/operations','/api/operations']
    ]){
      const isListing=(url:URL)=>url.pathname===apiPath&&(apiPath!=='/api/notifications'||url.searchParams.get('limit')!=='1');
      await Promise.all([page.waitForResponse(response=>isListing(new URL(response.url()))),page.goto(app+path)]);
      const url=page.url();
      const title=await page.locator('.app-page-header h1').boundingBox();
      expect(title).not.toBeNull();
      await drag(cdp,Math.max(24,title!.x+12),title!.y+title!.height/2,0,120);
      await expect(page.getByText('Release to refresh')).toBeVisible();
      await Promise.all([page.waitForResponse(response=>isListing(new URL(response.url()))&&response.ok()),release(cdp)]);
      expect(page.url()).toBe(url);
    }
  });

  test('the header offers a tappable refresh without changing the current page',async({page,app})=>{
    await page.goto(app+'/albums');
    await expect(page.getByText('No albums yet.')).toBeVisible();
    const url=page.url();
    await post(page,app,'albums',{title:'From header'});
    await page.locator('.shell-header').getByRole('button',{name:'Refresh page'}).tap();
    await expect(page.getByText('From header',{exact:true})).toBeVisible();
    expect(page.url()).toBe(url);
  });

});

test('ordinary mobile browsers keep their default gesture',async({page,app})=>{
  await page.goto(app+'/albums');
  await expect(page.getByText('No albums yet.')).toBeVisible();
  await expect(page.locator('.pull-status')).toHaveCount(0);
  await expect(page.getByRole('button',{name:'Refresh page'})).toHaveCount(0);
});
