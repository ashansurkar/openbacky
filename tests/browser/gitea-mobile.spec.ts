import {test as base,expect,type Locator,type Page} from '@playwright/test';
import {openTileActions} from './tile-actions';
import {spawn} from 'node:child_process';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
import sharp from 'sharp';

const test=base.extend<{app:string}>({app:async({},use)=>{
  const directory=mkdtempSync(join(tmpdir(),'openbacky-mobile-issues-'));
  const child=spawn(process.env.BUN_BINARY||'bun',['server/index.ts'],{env:{...process.env,DATA_DIR:directory,HOST:'127.0.0.1',PORT:'0',PUBLIC_ORIGIN:'',SETUP_TOKEN:'browser-setup-long-enough-key'},stdio:['ignore','pipe','pipe']});
  try{
    const url=await new Promise<string>((resolve,reject)=>{
      const timer=setTimeout(()=>reject(Error('Isolated API did not start')),10000);
      child.stdout!.on('data',data=>{const match=/listening on 127.0.0.1:(\d+)/.exec(String(data));if(match){clearTimeout(timer);resolve('http://127.0.0.1:'+match[1]);}});
      child.once('error',error=>{clearTimeout(timer);reject(error);});
      child.once('exit',()=>{clearTimeout(timer);reject(Error('Isolated API exited'));});
    });
    await use(url);
  }finally{
    if(child.exitCode===null&&child.signalCode===null)await new Promise<void>(resolve=>{child.once('exit',()=>resolve());child.kill('SIGTERM');});
    rmSync(directory,{recursive:true,force:true});
  }
}});
test.use({serviceWorkers:'block'});
test.setTimeout(20000);

async function setup(page:Page,app:string){
  await page.goto(app);
  await page.getByLabel('Setup key').fill('browser-setup-long-enough-key');
  await page.getByLabel('Email',{exact:true}).fill('long-account-name-for-mobile-layout@example.test');
  await page.getByLabel('Password',{exact:true}).fill('browser-test-password');
  await page.getByRole('button',{name:'Create your space'}).click();
  await expect(page.locator('.library-page-header')).toBeVisible();
}
async function upload(page:Page,app:string){
  const response=await page.request.put(app+'/api/upload?name=mobile-issue.png',{headers:{'X-Openbacky':'1','X-Upload-Id':randomUUID(),'Content-Type':'image/png'},data:await sharp({create:{width:400,height:300,channels:3,background:'#62a8e8'}}).png().toBuffer()});
  expect(response.status()).toBe(201);
  return(await response.json()).entry;
}
async function receivesPointer(locator:Locator){
  return locator.evaluate(node=>{const box=node.getBoundingClientRect(),hit=document.elementFromPoint(box.x+box.width/2,box.y+box.height/2);return hit===node||node.contains(hit);});
}

test('Gitea #3 You keeps sign out reachable above the bottom bar',async({page,app},testInfo)=>{
  await page.setViewportSize({width:360,height:780});await setup(page,app);
  await page.evaluate(()=>document.documentElement.style.setProperty('--safe-area-inset-bottom','24px'));
  await page.getByRole('button',{name:'You',exact:true}).click();
  // Let the page change finish before hit-testing.
  await page.waitForFunction(()=>!document.documentElement.dataset.transition);
  const logout=page.getByRole('button',{name:'Sign out',exact:true});
  await page.evaluate(()=>window.scrollTo(0,document.documentElement.scrollHeight));
  await page.screenshot({path:testInfo.outputPath('logout.png')});
  await expect(logout).toBeVisible();
  expect(await receivesPointer(logout)).toBe(true);
  const button=await logout.boundingBox(),nav=await page.locator('.shell-bar-dock').boundingBox();
  expect(button!.x+button!.width).toBeLessThanOrEqual(360);
  // Scrolled to the end, Sign out sits clear of the floating bar and the device's bottom inset.
  expect(nav).not.toBeNull();expect(button!.y+button!.height).toBeLessThanOrEqual(nav!.y);expect(nav!.y+nav!.height).toBeLessThanOrEqual(780-24);
  await logout.click();await expect(page.getByRole('button',{name:'Sign in',exact:true})).toBeVisible();
});

test('Gitea #4 mobile action sheet covers raised media cards',async({page,app},testInfo)=>{
  await page.setViewportSize({width:390,height:844});await setup(page,app);await upload(page,app);
  for(const mode of ['media','files']){
    await page.goto(app+'/library?mode='+mode);
    // Photos opens the tile's sheet; Files keeps the row menu.
    await expect(page.getByRole('button',{name:(mode==='media'?'More actions for ':'Actions for ')+'mobile-issue.png',exact:true})).toBeAttached();
    await page.locator('.library-load-reveal').evaluateAll(nodes=>Promise.all(nodes.flatMap(node=>node.getAnimations().map(animation=>animation.finished))));
    if(mode==='media')await openTileActions(page,'mobile-issue.png');else await page.getByRole('button',{name:'Actions for mobile-issue.png',exact:true}).click();
    const dialog=page.getByRole('dialog',{name:mode==='media'?'mobile-issue.png':'Actions for mobile-issue.png'});
    await expect(dialog).toBeVisible();
    await dialog.evaluate(node=>Promise.all(node.getAnimations().map(animation=>animation.finished)));
    await page.screenshot({path:testInfo.outputPath('actions-'+mode+'.png')});
    expect(await dialog.evaluate(node=>{
      const box=node.getBoundingClientRect();
      const cards=Array.from(document.querySelectorAll<HTMLElement>('.media-card,.file-row'));const previous=cards.map(card=>card.style.pointerEvents);cards.forEach(card=>card.style.pointerEvents='auto');
      let covered=true;const radius=parseFloat(getComputedStyle(node).borderTopLeftRadius)||0;
      // Skip probes outside the sheet's rounded top corners; they are not part of the sheet.
      const outsideCorner=(x:number,y:number)=>{const dy=box.top+radius-y,dx=Math.max(box.left+radius-x,x-(box.right-radius));return dy>0&&dx>0&&dx*dx+dy*dy>radius*radius;};
      for(let y=box.top+8;y<box.bottom;y+=16)for(let x=box.left+8;x<box.right;x+=16){if(outsideCorner(x,y))continue;const hit=document.elementFromPoint(x,y);if(hit!==node&&!node.contains(hit))covered=false;}
      cards.forEach((card,index)=>card.style.pointerEvents=previous[index]);return covered;
    })).toBe(true);
    await dialog.getByRole('button',{name:'Rename',exact:true}).click();
    await expect(page.getByRole('dialog',{name:'Rename',exact:true})).toBeVisible();
    await page.getByRole('button',{name:'Cancel',exact:true}).click();
  }
});

test('Gitea #6 album can be selected and files added from a mobile dialog',async({page,app},testInfo)=>{
  await page.setViewportSize({width:360,height:780});await setup(page,app);const entry=await upload(page,app);
  const response=await page.request.post(app+'/api/albums',{headers:{'X-Openbacky':'1'},data:{title:'Family'}});expect(response.status()).toBe(201);const album=(await response.json()).album;
  for(let index=0;index<10;index++)expect((await page.request.post(app+'/api/albums',{headers:{'X-Openbacky':'1'},data:{title:'Trip '+index}})).status()).toBe(201);
  await page.goto(app+'/library');await page.locator('.library-select').click();await page.getByRole('button',{name:'Select mobile-issue.png',exact:true}).click();
  for(const [width,height] of [[360,780],[640,390]]){
    await page.setViewportSize({width,height});
    await page.getByRole('region',{name:'Selected file actions'}).getByRole('button',{name:'Album',exact:true}).click();
    const dialog=page.getByRole('dialog',{name:'Add 1 photo to an album',exact:true});await expect(dialog).toBeVisible();
    // Albums are a ticked list in the sheet; every choice stays reachable inside the viewport.
    const option=dialog.getByRole('checkbox',{name:/^Family/});await option.scrollIntoViewIfNeeded();await expect(option).toBeInViewport();
    await page.screenshot({path:testInfo.outputPath('album-select-'+width+'.png')});
    const last=dialog.getByRole('checkbox',{name:/^Trip 9/});await last.scrollIntoViewIfNeeded();await expect(last).toBeInViewport();
    await option.check();await expect(dialog.getByRole('button',{name:'Add to Family',exact:true})).toBeEnabled();
    if(width===360){await dialog.getByRole('button',{name:'Cancel',exact:true}).click();await expect(dialog).toHaveCount(0);}
    else{await dialog.getByRole('button',{name:'Add to Family',exact:true}).click();
      // The sheet confirms in place under a new title (Phase 6).
      const added=page.getByRole('dialog',{name:'Added to Family',exact:true});await expect(added.getByRole('status')).toContainText('Added 1 photo to Family.');await added.getByRole('button',{name:'Done',exact:true}).click();await expect(added).toHaveCount(0);}
  }
  const items=await(await page.request.get(app+'/api/albums/'+album.id)).json();expect(items.entries.map((item:{id:string})=>item.id)).toContain(entry.id);
});
