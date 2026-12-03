import {test as base,expect,type Page} from '@playwright/test';
import {spawn} from 'node:child_process';
import {mkdtempSync,rmSync,mkdirSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';

const test=base.extend<{app:string}>({app:async({},use)=>{
  const directory=mkdtempSync(join(tmpdir(),'openbacky-navigation-'));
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

async function setup(page:Page,app:string){
  await page.goto(app);
  await page.getByLabel('Setup key').fill('browser-setup-long-enough-key');
  await page.getByLabel('Email',{exact:true}).fill('navigation@example.test');
  await page.getByLabel('Password',{exact:true}).fill('browser-test-password');
  await page.getByRole('button',{name:'Create your space'}).click();
  await expect(page.locator('.library-page-header')).toBeVisible();
}
async function capture(page:Page,name:string){
  const directory=process.env.NAVBAR_EVIDENCE;if(!directory)return;
  mkdirSync(directory,{recursive:true});await page.screenshot({path:join(directory,name+'.png'),animations:'disabled'});
}

// Phones replaced the drawer with the bottom bar and the You page (Phase 2C).
test('phones have no drawer: the bar and You page reach every destination and sign out resets',async({page,app})=>{
  await page.setViewportSize({width:360,height:780});await setup(page,app);
  await expect(page.getByRole('button',{name:'Open navigation',exact:true})).toHaveCount(0);
  await expect(page.getByRole('dialog',{name:'Navigation',exact:true})).toHaveCount(0);
  const bar=page.getByRole('navigation',{name:'Main',exact:true});
  // One bar at 360px: the four tabs and the search button fit inside the pill without scrolling.
  await expect(bar.getByRole('button',{name:'Search',exact:true})).toBeVisible();
  expect(await page.locator('.shell-bar').evaluate(node=>node.scrollWidth<=node.clientWidth)).toBe(true);
  await bar.getByRole('button',{name:'Albums',exact:true}).click();
  await expect(page.getByRole('heading',{name:'Albums',exact:true})).toBeVisible();
  await bar.getByRole('button',{name:'Photos',exact:true}).click();
  await expect(page.locator('.library-page-header')).toBeVisible();
  await page.getByRole('button',{name:'You',exact:true}).click();
  await capture(page,'mobile-you');
  for(const name of ['Profile and sign-in','Devices','Inbox','Storage','Free up space','Trash','Household','Activity','System status'])
    await expect(page.locator('.you-row').filter({hasText:name}).first()).toBeVisible();
  await page.getByRole('button',{name:'Sign out',exact:true}).click();
  await expect(page.getByRole('button',{name:'Sign in',exact:true})).toBeVisible();
  await page.getByLabel('Email',{exact:true}).fill('navigation@example.test');
  await page.getByLabel('Password',{exact:true}).fill('browser-test-password');
  await page.getByRole('button',{name:'Sign in',exact:true}).click();
  await expect(page.locator('.library-page-header')).toBeVisible();
  await expect(page.getByRole('heading',{name:'Photos',exact:true})).toBeVisible();
});

test('the You page keeps Sign out reachable in narrow and short viewports',async({page,app})=>{
  await page.setViewportSize({width:320,height:568});await setup(page,app);
  await page.evaluate(()=>document.documentElement.style.setProperty('--safe-area-inset-bottom','24px'));
  await page.getByRole('button',{name:'You',exact:true}).click();
  // Let the page change finish before hit-testing.
  await page.waitForFunction(()=>!document.documentElement.dataset.transition);
  for(const [width,height] of [[320,568],[360,780],[640,390]]){
    await page.setViewportSize({width,height});
    const logout=page.getByRole('button',{name:'Sign out',exact:true});await logout.scrollIntoViewIfNeeded();
    const button=(await logout.boundingBox())!,dock=(await page.locator('.shell-bar-dock').boundingBox())!;
    expect(button.x+button.width).toBeLessThanOrEqual(width);
    // Scrolled into view, it clears the floating bar and answers a tap.
    await page.evaluate(()=>window.scrollTo(0,document.documentElement.scrollHeight));
    const after=(await logout.boundingBox())!;expect(after.y+after.height).toBeLessThanOrEqual(dock.y);
    expect(await logout.evaluate(node=>{const box=node.getBoundingClientRect(),hit=document.elementFromPoint(box.x+box.width/2,box.y+box.height/2);return hit===node||node.contains(hit);})).toBe(true);
    await capture(page,'mobile-you-footer-'+width);
  }
});

test('desktop navigation reserves space for persistent labels and clears modal state across resize',async({page,app})=>{
  await page.setViewportSize({width:1280,height:900});await setup(page,app);
  const rail=page.locator('.sidebar');const search=rail.getByRole('link',{name:'Trash',exact:true});
  await page.mouse.move(900,400);await search.focus();await expect(rail).toHaveClass(/expanded/);
  await page.mouse.move(30,300);await page.mouse.move(900,300);await expect(rail).toHaveClass(/expanded/);await expect(search).toBeFocused();
  await page.keyboard.press('Enter');await expect(page.getByRole('heading',{name:'Trash',exact:true})).toBeVisible();await expect(rail).toHaveClass(/expanded/);
  await page.locator('.transfers-entry').focus();await expect(rail).toHaveClass(/expanded/);
  await page.mouse.move(30,300);await expect(rail).toHaveClass(/expanded/);await capture(page,'desktop-expanded');
  await page.mouse.move(900,300);await expect(rail).toHaveClass(/expanded/);
  await page.setViewportSize({width:390,height:844});
  await expect(rail).toHaveCount(0);await expect(page.getByRole('navigation',{name:'Main',exact:true})).toBeVisible();
  await page.setViewportSize({width:1280,height:900});await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.locator('.transfers-entry')).toBeEnabled();await page.locator('.transfers-entry').click();
  const transfers=page.getByRole('dialog',{name:'Transfers',exact:true});await expect(transfers).toBeVisible();
  await expect.poll(()=>transfers.evaluate(node=>node.contains(document.activeElement))).toBe(true);
  await page.keyboard.press('Escape');await expect(transfers).toHaveCount(0);
  await page.setViewportSize({width:390,height:844});await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByRole('button',{name:'Open navigation',exact:true})).toHaveCount(0);
});
