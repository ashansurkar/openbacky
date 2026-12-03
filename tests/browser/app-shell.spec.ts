import {test as base,expect,type Page} from '@playwright/test';
import {spawn} from 'node:child_process';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';

// The phone app shell (Phase 2C): route table, bottom bar, You page gating, header
// condense and reduced motion. Roles and runtimes use the static preview; direct loads
// and old addresses use an isolated self-hosted server.
const file=pathToFileURL(resolve(process.env.VISUAL_PREVIEW_FILE||'.preview/index.html')).href;
const preview=(page:Page,route:string,options='')=>page.goto(file+'?controls=hide'+(options?'&'+options:'')+'#'+route);
const test=base.extend<{app:string}>({app:async({},use)=>{
  const directory=mkdtempSync(join(tmpdir(),'openbacky-shell-'));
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
const bar=(page:Page)=>page.getByRole('navigation',{name:'Main',exact:true});
const activeTab=(page:Page)=>bar(page).locator('[aria-current=page]');

test.describe('phone shell',()=>{
  test.beforeEach(async({page})=>{await page.setViewportSize({width:390,height:844});});

  test('the bottom bar is one glass pill with search at its end and an accent active tab with an apricot mark',async({page})=>{
    await preview(page,'/library');await expect(activeTab(page)).toHaveText('Photos');
    // Search lives inside the bar after a divider; there is no separate circle beside it.
    const search=bar(page).getByRole('button',{name:'Search',exact:true});await expect(search).toBeVisible();
    await expect(page.getByRole('button',{name:'Search',exact:true})).toHaveCount(1);
    const box=(await search.boundingBox())!,pill=(await page.locator('.shell-bar').boundingBox())!,shared=(await bar(page).getByRole('button',{name:'Shared',exact:true}).boundingBox())!;
    // Compact density (2026-11-29): a 40px circle painted inside a touch box of at least 44px.
    expect(box.width).toBeGreaterThanOrEqual(44);expect(box.height).toBeGreaterThanOrEqual(44);expect(await search.evaluate(node=>{const s=getComputedStyle(node);return Math.round(node.clientHeight-parseFloat(s.paddingTop)-parseFloat(s.paddingBottom));})).toBe(40);expect(box.x+box.width).toBeLessThanOrEqual(pill.x+pill.width);expect(box.x).toBeGreaterThan(shared.x+shared.width);
    await expect(page.locator('.shell-bar-divider')).toBeVisible();
    for(const name of ['Photos','Albums','Files','Shared'])expect((await bar(page).getByRole('button',{name,exact:true}).boundingBox())!.height).toBeGreaterThanOrEqual(44);
    // Dense frosted glass where supported, an opaque surface otherwise; tokens drive every colour.
    const style=await page.locator('.shell-bar').evaluate(node=>{const css=getComputedStyle(node);return{filter:css.backdropFilter||(css as any).webkitBackdropFilter,background:css.backgroundColor};});
    if(style.filter&&style.filter!=='none')expect(style.filter).toContain('blur(28px)');
    const colours=await page.evaluate(()=>{const read=(selector:string,property:string)=>getComputedStyle(document.querySelector(selector)!).getPropertyValue(property);const probe=document.createElement('i');document.body.append(probe);const token=(name:string)=>{probe.style.color=`var(${name})`;return getComputedStyle(probe).color;};const result={mark:getComputedStyle(document.querySelector('.shell-bar-mark')!,'::after').backgroundColor,active:read('.shell-tab.active','color'),weight:read('.shell-tab.active','font-weight'),idle:read('.shell-tab:not(.active)','color'),signal:token('--signal'),accent:token('--accent'),muted:token('--muted')};probe.remove();return result;});
    expect(colours.mark).toBe(colours.signal);expect(colours.active).toBe(colours.accent);expect(colours.weight).toBe('700');expect(colours.idle).toBe(colours.muted);
    // The mark stays inside the bar and clear of the active icon.
    const room=await page.evaluate(()=>{const mark=document.querySelector('.shell-bar-mark')!,after=getComputedStyle(mark,'::after'),top=mark.getBoundingClientRect().top+parseFloat(after.top),icon=document.querySelector('.shell-tab.active svg')!.getBoundingClientRect(),rim=document.querySelector('.shell-bar')!.getBoundingClientRect();return{toIcon:icon.top-(top+parseFloat(after.height)),toRim:top-rim.top};});
    expect(room.toIcon).toBeGreaterThanOrEqual(4);expect(room.toRim).toBeGreaterThanOrEqual(2);
    // No bubble behind the active tab: the glass shows through it.
    expect(await activeTab(page).evaluate(n=>getComputedStyle(n).backgroundColor)).toBe('rgba(0, 0, 0, 0)');
    // The glass blurs the page: no ancestor is a backdrop root.
    expect(await page.locator('.shell-bar-dock').evaluate(n=>getComputedStyle(n).viewTransitionName)).toBe('none');
    // The mark springs to the chosen tab.
    await bar(page).getByRole('button',{name:'Albums',exact:true}).click();await expect(activeTab(page)).toHaveText('Albums');
    await expect.poll(async()=>{const tab=(await bar(page).getByRole('button',{name:'Albums',exact:true}).boundingBox())!,mark=(await page.locator('.shell-bar-mark').boundingBox())!;return Math.round(Math.abs(mark.x-tab.x));}).toBeLessThanOrEqual(1);
  });

  test('the bottom bar names its tabs, marks the active one and works from the keyboard',async({page},info)=>{
    const webkit=info.project.name.includes('webkit');
    await preview(page,'/library');
    await expect(page.getByRole('heading',{name:'Photos',level:1})).toBeVisible();
    for(const name of ['Photos','Albums','Files','Shared'])await expect(bar(page).getByRole('button',{name,exact:true})).toBeVisible();
    await expect(bar(page).getByRole('button',{name:'Backup',exact:true})).toHaveCount(0);
    await expect(page.getByRole('button',{name:'Search',exact:true})).toBeVisible();
    await expect(activeTab(page)).toHaveText('Photos');
    await expect(page.getByRole('button',{name:'Open navigation'})).toHaveCount(0);
    // WebKit leaves buttons out of the Tab order by default, so it moves focus directly.
    const next=async(name:string)=>{const target=name==='Search'?page.getByRole('button',{name,exact:true}):bar(page).getByRole('button',{name,exact:true});if(webkit)await target.focus();else await page.keyboard.press('Tab');await expect(target).toBeFocused();};
    await bar(page).getByRole('button',{name:'Photos',exact:true}).focus();
    await next('Albums');await page.keyboard.press('Enter');
    await expect(page.getByRole('heading',{name:'Albums',level:1})).toBeVisible();await expect(activeTab(page)).toHaveText('Albums');
    await next('Files');await page.keyboard.press('Space');
    await expect(page.getByRole('heading',{name:'Files',level:1})).toBeVisible();await expect(activeTab(page)).toHaveText('Files');
    await expect(page).toHaveURL(/#\/library\?mode=files(&|$)/);
    await next('Shared');await page.keyboard.press('Enter');
    await expect(page.getByRole('heading',{name:'Shared',level:1})).toBeVisible();await expect(page).toHaveURL(/#\/shared$/);
    await next('Search');await page.keyboard.press('Enter');
    const search=page.getByRole('dialog',{name:'Search your archive'});await expect(search).toBeVisible();
    await page.keyboard.press('Escape');await expect(search).toHaveCount(0);
    await expect(page.getByRole('button',{name:'Search',exact:true})).toBeFocused();
  });

  test('Files has a two-way switch, Photos has none, and the Files side is remembered',async({page})=>{
    await preview(page,'/library');
    await expect(page.getByRole('tablist',{name:'Files views'})).toHaveCount(0);
    await bar(page).getByRole('button',{name:'Files',exact:true}).click();
    const views=page.getByRole('tablist',{name:'Files views'});
    await expect(views.getByRole('tab')).toHaveText(['Documents','All files']);
    await expect(views.getByRole('tab',{name:'All files'})).toHaveAttribute('aria-selected','true');
    await views.getByRole('tab',{name:'All files'}).focus();await page.keyboard.press('ArrowLeft');
    await expect(views.getByRole('tab',{name:'Documents'})).toHaveAttribute('aria-selected','true');
    await expect(page).toHaveURL(/mode=documents/);
    await bar(page).getByRole('button',{name:'Photos',exact:true}).click();await expect(activeTab(page)).toHaveText('Photos');
    await bar(page).getByRole('button',{name:'Files',exact:true}).click();
    await expect(page).toHaveURL(/mode=documents/);
  });

  test('Shared switches between From others and Your links',async({page})=>{
    await preview(page,'/shared');
    const sides=page.getByRole('tablist',{name:'Shared views'});
    await expect(sides.getByRole('tab',{name:'From others'})).toHaveAttribute('aria-selected','true');
    await sides.getByRole('tab',{name:'Your links'}).click();
    await expect(page).toHaveURL(/#\/shared\?show=links/);await expect(activeTab(page)).toHaveText('Shared');
    await expect(page.locator('#shared-view-panel')).toBeVisible();
    await page.keyboard.press('ArrowLeft');await expect(page).toHaveURL(/#\/shared$/);
  });

  // Like Android's bottom navigation, tab switches don't pile up history: leaving Photos adds one
  // entry, later switches between tab roots replace it, and Photos steps back onto its own entry.
  test('browser Back after several tab switches returns to Photos instead of cycling through tabs',async({page})=>{
    await preview(page,'/library');
    await bar(page).getByRole('button',{name:'Albums',exact:true}).click();await expect(page).toHaveURL(/#\/albums$/);
    await bar(page).getByRole('button',{name:'Files',exact:true}).click();await expect(activeTab(page)).toHaveText('Files');
    await bar(page).getByRole('button',{name:'Shared',exact:true}).click();await expect(page).toHaveURL(/#\/shared$/);
    await page.getByRole('tablist',{name:'Shared views'}).getByRole('tab',{name:'Your links'}).click();await expect(page).toHaveURL(/#\/shared\?show=links/);
    await page.goBack();await expect(activeTab(page)).toHaveText('Photos');await expect(page).toHaveURL(/#\/library$/);
    await bar(page).getByRole('button',{name:'Albums',exact:true}).click();await expect(page).toHaveURL(/#\/albums$/);
    await bar(page).getByRole('button',{name:'Photos',exact:true}).click();await expect(activeTab(page)).toHaveText('Photos');
    await page.goForward();await expect(page).toHaveURL(/#\/albums$/);
  });

  test('the avatar opens You, its sections highlight no tab and come back to You',async({page})=>{
    await preview(page,'/library');
    await page.getByRole('button',{name:'You',exact:true}).click();
    await expect(page.getByRole('heading',{name:'You',level:1})).toBeVisible();await expect(page).toHaveURL(/#\/you$/);
    await expect(activeTab(page)).toHaveCount(0);
    await page.getByRole('button',{name:/^Trash/}).click();
    await expect(page.getByRole('heading',{name:'Trash',level:1})).toBeVisible();await expect(activeTab(page)).toHaveCount(0);
    await page.getByRole('button',{name:'Back to You'}).click();
    await expect(page.getByRole('heading',{name:'You',level:1})).toBeVisible();
    await page.getByRole('button',{name:'Sign out',exact:true}).waitFor();
  });

  test('the header links unfinished uploads to their recovery list',async({page})=>{
    await preview(page,'/library','uploads=recoverable');
    // Phase 10b: the idle status icon and the shortened link stay on the title's row.
    const middle=async(selector:string)=>{const box=(await page.locator('.shell-header '+selector).first().boundingBox())!;return Math.round(box.y+box.height/2);};
    const row=await middle('.shell-header-title');for(const selector of ['.transfers-entry','.status-recover','.shell-header-avatar'])expect(Math.abs(await middle(selector)-row)).toBeLessThanOrEqual(8);
    await page.getByRole('button',{name:'Review 2 unfinished uploads',exact:true}).click();
    const summary=page.locator('.recover-banner summary');await expect(summary).toBeFocused();
    await expect(page.locator('.recover-banner details')).toHaveAttribute('open','');
    await expect(page.getByRole('button',{name:'Discard upload',exact:true})).toHaveCount(2);
    await expect(page.getByRole('heading',{name:'Photos',level:1})).toBeVisible();
  });

  test('the Backup tab has no back arrow; Backup opened from You leads back to You',async({page})=>{
    await preview(page,'/library','phone=1');
    await bar(page).getByRole('button',{name:'Backup',exact:true}).click();
    await expect(activeTab(page)).toHaveText('Backup');
    await expect(page.locator('.shell-header .page-back')).toHaveCount(0);
    await page.getByRole('button',{name:'You',exact:true}).click();
    await page.locator('.you-row[data-destination="device-backup"]').click();
    // Phase 10b: the origin lives in the address, so it survives a reload and a trip to phone cleanup.
    await expect(page).toHaveURL(/#\/device-backup\?from=you$/);await page.reload();
    await expect(page.getByRole('button',{name:'Back to You',exact:true})).toBeVisible();
    await page.locator('.cleanup-entry').click();await expect(page).toHaveURL(/#\/device-cleanup\?backup=you$/);await page.reload();
    await page.getByRole('button',{name:'Back to Backup',exact:true}).click();
    await page.getByRole('button',{name:'Back to You',exact:true}).click();
    await expect(page.getByRole('heading',{name:'You',level:1})).toBeVisible();
  });

  const youRows=(page:Page)=>page.locator('.you-row').evaluateAll(rows=>rows.map(row=>(row as HTMLElement).dataset.destination));
  const drawerOnly=['users','billing','operations','config','device-backup'];
  for(const [name,options,expected] of [
    ['hosted owner on the web','',['users','billing','operations','config']],
    ['self-hosted owner','runtime=selfhosted',['users','operations','config']],
    ['hosted member','role=member',['billing']],
    ['self-hosted member','role=member&runtime=selfhosted',[]],
    ['hosted owner in the Android app','phone=1',['users','operations','config','device-backup']],
  ] as const)test(`You lists exactly the drawer pages allowed for a ${name}`,async({page})=>{
    await preview(page,'/you',options);
    await expect(page.getByRole('heading',{name:'You',level:1})).toBeVisible();
    const rows=await youRows(page);
    // Recent left You in Phase 3; /recent now opens Photos sorted by date added.
    for(const id of ['account','devices','inbox','storage','free-up-space','trash','activity'])expect(rows).toContain(id);
    expect(rows).not.toContain('recent');
    expect(rows.filter(id=>drawerOnly.includes(id!)).sort()).toEqual([...expected].sort());
    if(options.includes('phone=1'))await expect(bar(page).getByRole('button',{name:'Backup',exact:true})).toBeVisible();
    else await expect(bar(page).getByRole('button',{name:'Backup',exact:true})).toHaveCount(0);
  });

  test('the condensed header never blocks taps on the page beneath it',async({page})=>{
    await preview(page,'/library');
    await page.locator('.media-card').first().waitFor();
    await page.evaluate(()=>{document.querySelector<HTMLElement>('.workspace')!.style.minHeight='3000px';window.scrollTo(0,600);});
    await page.waitForTimeout(150);
    const header=await page.locator('.shell-header').boundingBox(),arch=await page.locator('.shell-header-arch').boundingBox();
    // The compact header (2026-11-29) leaves a narrower strip under the risen arch, but still one.
    expect(arch!.y+arch!.height).toBeLessThan(header!.y+header!.height-10);
    // The point between the risen arch and the header's layout edge belongs to the page.
    const x=200,y=Math.round((arch!.y+arch!.height+header!.y+header!.height)/2);
    const hit=await page.evaluate(([x,y])=>{const element=document.elementFromPoint(x,y);return !!element&&!element.closest('.shell-header');},[x,y]);
    expect(hit).toBe(true);
    // The title row's controls still answer.
    await page.getByRole('button',{name:'You',exact:true}).click();
    await expect(page.getByRole('heading',{name:'You',level:1})).toBeVisible();
  });

  test('the blob opens the Add sheet with today’s actions and closes with Escape',async({page},info)=>{
    // Photos adds photos only (Phase 3); Files adds files and new folders (Phase 5).
    await preview(page,'/library');
    const blob=page.getByRole('button',{name:'Add',exact:true});
    // A true circle (user decision 2026-11-27), not a blob: 52px on compact phones (2026-11-29).
    expect(await blob.locator('.blob-shape').evaluate(node=>{const s=getComputedStyle(node),r=node.getBoundingClientRect();return [Math.round(r.width),Math.round(r.height),s.borderRadius,s.clipPath];})).toEqual([52,52,'50%','none']);
    await blob.click();
    const photos=page.getByRole('dialog',{name:'Add photos'});await expect(photos.getByRole('button',{name:'Choose photos',exact:true})).toBeVisible();await expect(photos.getByRole('button',{name:/New folder/})).toHaveCount(0);
    await page.keyboard.press('Escape');await expect(photos).toHaveCount(0);
    await bar(page).getByRole('button',{name:'Files',exact:true}).click();await blob.click();
    const sheet=page.getByRole('dialog',{name:'Add to Files'});await expect(sheet).toBeVisible();
    await expect(sheet.getByRole('button',{name:'Choose files',exact:true})).toBeVisible();await expect(sheet.getByRole('button',{name:/New folder/})).toBeVisible();
    await expect(blob).toHaveAttribute('aria-expanded','true');
    await page.keyboard.press('Escape');
    // A closing sheet never holds the page: the next tap lands at once.
    expect(await page.evaluate(()=>!document.elementFromPoint(195,300)?.closest('.shell-sheet,.shell-sheet-backdrop'))).toBe(true);
    // WebKit does not focus a clicked button, so only browsers that do can restore focus to it.
    await expect(sheet).toHaveCount(0);if(!info.project.name.includes('webkit'))await expect(blob).toBeFocused();
    await blob.click();await sheet.getByRole('button',{name:/New folder/}).click();
    await expect(page.getByRole('dialog',{name:'New folder'})).toBeVisible();await expect(sheet).toHaveCount(0);
  });

  test('a tab change never waits for its transition before the next tap',async({page})=>{
    await preview(page,'/library');
    await bar(page).getByRole('button',{name:'Albums',exact:true}).click();
    await bar(page).getByRole('button',{name:'Files',exact:true}).click();
    await expect(activeTab(page)).toHaveText('Files');await expect(page.getByRole('heading',{name:'Files',level:1})).toBeVisible();
  });

  test('reduced motion opens sheets and changes tabs without movement',async({page},info)=>{
    test.skip(info.project.name!=='reduced-motion','Runs in the reduced-motion project');
    await preview(page,'/library');
    await page.getByRole('button',{name:'Add',exact:true}).click();
    const sheet=page.locator('.shell-sheet');await expect(sheet).toBeVisible();
    expect(await sheet.evaluate(node=>getComputedStyle(node).transform)).toMatch(/^(none|matrix\(1, 0, 0, 1, 0, 0\))$/);
    expect(await sheet.evaluate(node=>node.getAnimations().filter(animation=>animation.effect&&(animation.effect as KeyframeEffect).getKeyframes().some(frame=>'transform' in frame||'clipPath' in frame)).length)).toBe(0);
    await page.keyboard.press('Escape');
    await bar(page).getByRole('button',{name:'Albums',exact:true}).click();
    expect(await page.evaluate(()=>document.documentElement.dataset.transition)).toBeUndefined();
    await expect(page.getByRole('heading',{name:'Albums',level:1})).toBeVisible();
  });

  test('toasts sit above the bar and swipe away',async({page})=>{
    await preview(page,'/library?mode=files');
    await page.getByRole('button',{name:'Add',exact:true}).click();
    await page.getByRole('dialog',{name:'Add to Files'}).getByRole('button',{name:/New folder/}).click();
    const dialog=page.getByRole('dialog',{name:'New folder'});await dialog.getByLabel('Name',{exact:true}).fill('Toast folder');
    await dialog.getByRole('button',{name:'Create folder',exact:true}).click();await expect(dialog).toHaveCount(0);
    const toasts=page.locator('.toast-stack .toast');await expect(toasts).toHaveCount(1);await expect(toasts).toHaveRole('status');
    const box=(await toasts.boundingBox())!,barBox=(await bar(page).boundingBox())!;
    expect(box.y+box.height).toBeLessThanOrEqual(barBox.y);
    await page.mouse.move(box.x+40,box.y+box.height/2);await page.mouse.down();
    await page.mouse.move(box.x+box.width,box.y+box.height/2,{steps:8});await page.mouse.up();
    await expect(toasts).toHaveCount(0);
  });
});

test.describe('wide screens',()=>{
  // Phase 9: tablets (720 to 1024px) get a rail, desktops the full sidebar; the bottom bar never shows beside either.
  test('the desktop sidebar groups Library, Albums, Shared and You, and marks the open page',async({page})=>{
    await page.setViewportSize({width:1440,height:900});await preview(page,'/library');
    const sidebar=page.getByRole('navigation',{name:'Main navigation'});
    await expect(page.getByRole('navigation',{name:'Main',exact:true})).toBeHidden();
    await expect(sidebar.getByRole('list',{name:'Library'})).toContainText('Photos');await expect(sidebar.getByRole('list',{name:'Library'})).toContainText('Files');
    await expect(sidebar.getByRole('link',{name:'Photos',exact:true})).toHaveAttribute('aria-current','page');
    for(const name of ['Albums','Shared','Storage','Trash'])await expect(sidebar.getByRole('link',{name,exact:true})).toBeVisible();
    await expect(sidebar.getByRole('link',{name:/^Inbox, \d+ unread$/})).toBeVisible();
    await expect(page.locator('.storage-card')).toBeVisible();await expect(page.getByRole('button',{name:'Sign out',exact:true})).toBeVisible();
    await sidebar.getByRole('link',{name:'Files',exact:true}).click();await expect(page).toHaveURL(/mode=files/);await expect(sidebar.getByRole('link',{name:'Files',exact:true})).toHaveAttribute('aria-current','page');
    await sidebar.getByRole('link',{name:'Shared',exact:true}).click();await expect(page).toHaveURL(/#\/shared$/);
    await page.getByRole('tab',{name:'Your links',exact:true}).click();await expect(page).toHaveURL(/#\/shared\?show=links/);await expect(sidebar.getByRole('link',{name:'Shared',exact:true})).toHaveAttribute('aria-current','page');
    await sidebar.getByRole('link',{name:'Trash',exact:true}).click();await expect(sidebar.getByRole('link',{name:'Trash',exact:true})).toHaveAttribute('aria-current','page');
    await page.getByRole('button',{name:'You',exact:true}).click();await expect(page).toHaveURL(/#\/you$/);
    await expect(page.getByRole('heading',{name:'You',level:1})).toBeVisible();
  });
  test('the sidebar hides gated pages from a member',async({page})=>{
    await page.setViewportSize({width:1280,height:800});await preview(page,'/library','role=member');
    const sidebar=page.getByRole('navigation',{name:'Main navigation'});
    await expect(sidebar.getByRole('link',{name:'Photos',exact:true})).toBeVisible();
    for(const name of ['Household','System status','Admin'])await expect(sidebar.getByRole('link',{name,exact:true})).toHaveCount(0);
  });
  test('tablets show a rail with the tabs, Inbox and You, and the bar and rail never show together',async({page})=>{
    for(const width of [721,768,1023]){
      await page.setViewportSize({width,height:900});await preview(page,'/library');
      const sidebar=page.getByRole('navigation',{name:'Main navigation'});
      await expect(page.getByRole('navigation',{name:'Main',exact:true})).toBeHidden();
      for(const name of ['Photos','Files','Albums','Shared'])await expect(sidebar.getByRole('link',{name,exact:true})).toBeVisible();
      await expect(sidebar.getByRole('link',{name:'Trash',exact:true})).toBeHidden();await expect(page.locator('.storage-card')).toBeHidden();
      const rail=(await page.locator('aside.sidebar').boundingBox())!,main=(await page.locator('main.workspace').boundingBox())!;
      expect(rail.width).toBeLessThanOrEqual(96);expect(main.x).toBeGreaterThanOrEqual(rail.x+rail.width-1);
    }
    await page.setViewportSize({width:720,height:900});await expect(page.locator('aside.sidebar')).toHaveCount(0);await expect(page.getByRole('navigation',{name:'Main',exact:true})).toBeVisible();
  });
  test('shortcuts open search, switch tabs and list themselves, but never from a field',async({page})=>{
    await page.setViewportSize({width:1440,height:900});await preview(page,'/library');
    await page.locator('main.workspace').click({position:{x:4,y:4}});
    await page.keyboard.press('g');await page.keyboard.press('a');await expect(page).toHaveURL(/#\/albums/);
    await page.keyboard.press('g');await page.keyboard.press('f');await expect(page).toHaveURL(/mode=files/);
    await page.keyboard.press('Shift+?');const sheet=page.getByRole('dialog',{name:'Keyboard shortcuts'});await expect(sheet).toBeVisible();await expect(sheet).toContainText('Go to Photos');await expect(sheet).toContainText('Move to Trash');
    // Keys inside the open sheet are its own.
    await page.keyboard.press('g');await page.keyboard.press('p');await expect(page).toHaveURL(/mode=files/);
    await page.keyboard.press('Escape');await expect(sheet).toHaveCount(0);
    await page.keyboard.press('/');const search=page.getByRole('searchbox').or(page.getByRole('textbox',{name:/Search/})).first();await expect(search).toBeFocused();
    await page.keyboard.type('g p');await expect(page).toHaveURL(/mode=files/);
  });
  test('tile favourite and More actions appear on hover and on keyboard focus',async({page},info)=>{
    test.skip(info.project.name==='mobile-webkit','Hover needs a fine pointer; touch screens drop the star and menu from tiles.');
    await page.setViewportSize({width:1440,height:900});await preview(page,'/library');
    const card=page.locator('.media-card').nth(1),more=card.locator('.tile-more'),favourite=card.locator('.favourite-button');
    await expect(more).toHaveCSS('opacity','0');
    await card.hover();await expect(more).toHaveCSS('opacity','1');await expect(favourite).toHaveCSS('opacity','1');
    await page.mouse.move(4,4);await expect(more).toHaveCSS('opacity','0');
    await card.locator('.media-preview').focus();for(let i=0;i<4&&!(await more.evaluate(node=>node===document.activeElement));i++)await page.keyboard.press('Tab');
    await expect(more).toBeFocused();await expect(more).toHaveCSS('opacity','1');await expect(favourite).toHaveCSS('opacity','1');
    await page.keyboard.press('Enter');await expect(page.getByRole('dialog')).toBeVisible();
  });
  test('dropping files shows where they will be saved, and pages without Add refuse it',async({page})=>{
    await page.setViewportSize({width:1440,height:900});await preview(page,'/library');
    const drag=(type:string)=>page.evaluate(type=>{const transfer=new DataTransfer();transfer.items.add(new File(['x'],'x.jpg',{type:'image/jpeg'}));document.querySelector('main.workspace')!.dispatchEvent(new DragEvent(type,{bubbles:true,cancelable:true,dataTransfer:transfer}));},type);
    await drag('dragenter');await expect(page.getByText('Drop to upload',{exact:true})).toBeVisible();await expect(page.locator('.drop-target')).toContainText('Saving to');
    await drag('dragleave');await expect(page.locator('.drop-target')).toHaveCount(0);
    // A dragged link or text is not a file drop.
    await page.evaluate(()=>{const transfer=new DataTransfer();transfer.setData('text/plain','hello');document.querySelector('main.workspace')!.dispatchEvent(new DragEvent('dragenter',{bubbles:true,cancelable:true,dataTransfer:transfer}));});await expect(page.locator('.drop-target')).toHaveCount(0);
    // Phase 10b: a real OS drag never fires drop on a refusing page, so the reason shows as the drag enters, once.
    await preview(page,'/albums');await drag('dragenter');await expect(page.locator('.drop-target')).toHaveCount(0);
    const refusal=page.getByText('Open Photos or Files to upload by dropping files.');await expect(refusal).toBeVisible();
    await drag('dragenter');await drag('drop');await expect(refusal).toHaveCount(1);
  });
});

test('self-hosted serves /you and /shared directly and old addresses land on their new homes',async({page,app})=>{
  for(const path of ['/you','/shared'])expect((await page.request.get(app+path)).status(),path).toBe(200);
  await page.setViewportSize({width:390,height:844});
  await page.goto(app+'/you');
  await page.getByLabel('Setup key').fill('browser-setup-long-enough-key');
  await page.getByLabel('Email',{exact:true}).fill('shell@example.test');
  await page.getByLabel('Password',{exact:true}).fill('browser-test-password');
  await page.getByRole('button',{name:'Create your space'}).click();
  await expect(page.getByRole('navigation',{name:'Main',exact:true})).toBeVisible();
  const folder=await page.evaluate(async()=>{const response=await fetch('/api/folders',{method:'POST',headers:{'Content-Type':'application/json','X-Openbacky':'1'},body:JSON.stringify({name:'Shell folder',parent:null})});return (await response.json()).entry.id as string;});
  const table:[string,RegExp,string|null,string][]=[
    ['/you',/\/you$/,null,'You'],
    ['/shared',/\/shared$/,'Shared','Shared'],
    ['/received',/\/shared$/,'Shared','Shared'],
    ['/shares',/\/shared\?show=links(&sort=uploaded)?$/,'Shared','Shared'],
    ['/shares?sort=name',/\/shared\?show=links&sort=name/,'Shared','Shared'],
    ['/',/\/library$/,'Photos','Photos'],
    ['/library?mode=media',/\/library$/,'Photos','Photos'],
    ['/library?mode=documents',/\/library\?mode=documents$/,'Files','Files'],
    ['/library?mode=files',/\/library\?mode=files$/,'Files','Files'],
    // A folder page is titled with the folder's name and still highlights Files.
    ['/library/'+folder,new RegExp('/library/'+folder+'\\?mode=files$'),'Files','Shell folder'],
    ['/recent',/\/library\?sort=uploaded$/,'Photos','Photos'],
    ['/albums',/\/albums$/,'Albums','Albums'],
    ['/storage',/\/storage$/,null,'Storage'],
    ['/trash',/\/trash$/,null,'Trash'],
    ['/account',/\/account$/,null,'Profile and sign-in'],
    ['/device-backup',/\/device-backup$/,null,'Device backup'],
  ];
  for(const [address,url,tab,heading] of table){
    await page.goto(app+address);
    await expect(page.getByRole('heading',{name:heading,level:1}),address).toBeVisible();
    await expect(page,address).toHaveURL(url);
    if(tab)await expect(activeTab(page),address).toHaveText(tab);else await expect(activeTab(page),address).toHaveCount(0);
  }
});
