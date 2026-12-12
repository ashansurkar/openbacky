import {test,expect,type Page} from '@playwright/test';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';

// Fixes from the 2026-11-26 phone check: layered Android Back, system bar styles over
// full-screen layers, the shell Sheet's drag and backdrop on touch, and header titles.
// The static preview runs as the Android app (phone=1); a wrapped bridge records the
// back-button listener and every SystemBars.setStyle call.
const file=pathToFileURL(resolve(process.env.VISUAL_PREVIEW_FILE||'.preview/index.html')).href;
const preview=(page:Page,route:string,options='')=>page.goto(file+'?controls=hide'+(options?'&'+options:'')+'#'+route);

async function phoneBridge(page:Page,withNavigationBar=false){
  await page.addInitScript((withNavigationBar)=>{
    const w=window as any;w.phoneBack=[];w.phoneBars={};w.phoneExits=0;let capacitor:any;
    Object.defineProperty(w,'Capacitor',{configurable:true,get:()=>capacitor,set(value){
      if(value?.PluginHeaders&&!value.recorded){
        if(withNavigationBar)value.PluginHeaders.push({name:'NavigationBar',methods:[{name:'setSurface',rtype:'promise'}]});
        value.recorded=true;const callback=value.nativeCallback,promise=value.nativePromise;
        value.nativeCallback=(plugin:string,method:string,options:any,listener:unknown)=>{if(plugin==='App'&&method==='addListener'&&options?.eventName==='backButton')w.phoneBack.push(listener);return callback?callback(plugin,method,options,listener):Promise.resolve('listener');};
        value.nativePromise=(plugin:string,method:string,options:any)=>{
          if(plugin==='NavigationBar'&&method==='setSurface'){w.darkNavigation=options.dark;return Promise.resolve({});}
          if(plugin==='SystemBars'&&method==='setStyle'){w.phoneBars[options.bar]=options.style;return Promise.resolve({});}
          if(plugin==='App'){if(method==='exitApp')w.phoneExits=(w.phoneExits||0)+1;return Promise.resolve({});}
          return promise?promise(plugin,method,options):Promise.resolve({});
        };
      }
      capacitor=value;
    }});
  },withNavigationBar);
}
async function pressPhoneBack(page:Page){
  await expect.poll(()=>page.evaluate(()=>(window as any).phoneBack.length)).toBeGreaterThan(0);
  await page.evaluate(()=>{for(const listener of (window as any).phoneBack)listener({canGoBack:false});});
}
const bars=(page:Page)=>page.evaluate(()=>{const bars=(window as any).phoneBars;return {status:bars.StatusBar,navigation:bars.NavigationBar};});

test.describe('phone layers',()=>{
  test.beforeEach(async({page})=>{await page.setViewportSize({width:390,height:844});});

  test('Back closes the topmost layer only: a viewer sheet, then the viewer, the Add sheet and search',async({page})=>{
    await phoneBridge(page);await preview(page,'/library','phone=1');
    await page.locator('.media-card:not([data-entry-id^="phone:"])').first().click();
    const viewer=page.locator('.media-viewer');await expect(viewer).toBeVisible();
    await page.getByRole('button',{name:'Show file information'}).click();await expect(viewer).toHaveClass(/details-open/);
    await pressPhoneBack(page);
    await expect(viewer).not.toHaveClass(/details-open/);await expect(viewer).toBeVisible();
    await pressPhoneBack(page);await expect(viewer).toHaveCount(0);
    await page.getByRole('button',{name:'Add',exact:true}).click();
    const add=page.getByRole('dialog',{name:'Add'});await expect(add).toBeVisible();
    await pressPhoneBack(page);await expect(add).toHaveCount(0);await expect(page.getByRole('heading',{name:'Photos',level:1})).toBeVisible();
    await page.getByRole('button',{name:'Search',exact:true}).click();
    const search=page.getByRole('dialog',{name:'Search your archive'});await expect(search).toBeVisible();
    await pressPhoneBack(page);await expect(search).toHaveCount(0);await expect(page.getByRole('heading',{name:'Photos',level:1})).toBeVisible();
  });

  // Android navigation principles: Photos is the start destination, other tab roots return to it
  // and Back on Photos exits. Back never retraces the tabs visited before.
  test('Back from any tab root goes straight to Photos, then exits',async({page})=>{
    await phoneBridge(page);await preview(page,'/library','phone=1');
    const bar=page.getByRole('navigation',{name:'Main',exact:true}),photos=page.getByRole('heading',{name:'Photos',level:1}),exits=()=>page.evaluate(()=>(window as any).phoneExits);
    for(const name of ['Albums','Files','Shared','Backup'])await bar.getByRole('button',{name,exact:true}).click();
    await expect(bar.locator('[aria-current=page]')).toHaveText('Backup');
    await pressPhoneBack(page);await expect(photos).toBeVisible();expect(await exits()).toBe(0);
    await pressPhoneBack(page);await expect.poll(exits).toBe(1);
  });

  test('Back leaves a You section for You, then Photos',async({page})=>{
    await phoneBridge(page);await preview(page,'/library','phone=1');
    await page.getByRole('button',{name:'You',exact:true}).click();await page.getByRole('button',{name:/^Trash/}).click();
    await expect(page.getByRole('heading',{name:'Trash',level:1})).toBeVisible();
    await pressPhoneBack(page);await expect(page.getByRole('heading',{name:'You',level:1})).toBeVisible();
    await pressPhoneBack(page);await expect(page.getByRole('heading',{name:'Photos',level:1})).toBeVisible();
    expect(await page.evaluate(()=>(window as any).phoneExits)).toBe(0);
  });

  test('Back ends album-list selection before leaving Albums',async({page})=>{
    await phoneBridge(page);await preview(page,'/albums','phone=1');
    const select=page.locator('.album-list-select');await select.click();await expect(select).toHaveAttribute('aria-pressed','true');
    await pressPhoneBack(page);await expect(select).toHaveAttribute('aria-pressed','false');await expect(page.getByRole('heading',{name:'Albums',exact:true})).toBeVisible();
    await pressPhoneBack(page);await expect(page.getByRole('heading',{name:'Photos',level:1})).toBeVisible();
  });

  test('Back closes the viewer\'s Delete confirmation before the viewer',async({page})=>{
    await phoneBridge(page);await preview(page,'/library','phone=1');
    await page.locator('.media-card:not([data-entry-id^="phone:"])').first().click();
    const viewer=page.locator('.media-viewer');await expect(viewer).toBeVisible();
    await page.getByRole('button',{name:/^Move .* to Trash$/}).click();
    const confirm=page.getByRole('dialog',{name:'Confirm deletion'});await expect(confirm).toBeVisible();
    await pressPhoneBack(page);await expect(confirm).toHaveCount(0);await expect(viewer).toBeVisible();
    await pressPhoneBack(page);await expect(viewer).toHaveCount(0);
  });

  test('Back closes the Add storage dialog before the Storage page',async({page})=>{
    await phoneBridge(page);await preview(page,'/storage','phone=1');
    await page.getByRole('button',{name:'Add Backblaze B2 storage'}).click();
    const dialog=page.getByRole('dialog',{name:'Backblaze B2'});await expect(dialog).toBeVisible();
    await pressPhoneBack(page);await expect(dialog).toHaveCount(0);await expect(page.getByRole('heading',{name:'Storage',level:1})).toBeVisible();
  });

  test('deleting from the search viewer returns focus to the results, not the page',async({page})=>{
    await preview(page,'/library');
    await page.getByRole('button',{name:'Search',exact:true}).click();
    const search=page.getByRole('dialog',{name:'Search your archive'});await search.getByRole('searchbox').fill('beach');
    const first=search.locator('.search-result',{hasText:'Beach afternoon.jpg'}).first();await expect(first).toBeVisible();await first.click();
    await page.getByRole('button',{name:/^Move .* to Trash$/}).click();
    await page.getByRole('dialog',{name:'Confirm deletion'}).getByRole('button',{name:'Move to trash',exact:true}).click();
    await expect(page.locator('.media-viewer')).toHaveCount(0);
    await expect.poll(()=>page.evaluate(()=>document.activeElement?.matches('.search-result, input[type=search]'))).toBe(true);
  });

  // A fresh page, so only one backButton listener is recorded.
  test('Back closes a guest removal dialog before the page',async({page})=>{
    await phoneBridge(page);await preview(page,'/guest/00000000-0000-4000-8000-000000000095','phone=1');
    // As in an album, removal starts from a selection: Select, a tile, then the selection bar.
    await page.getByRole('button',{name:'Select',exact:true}).click();await page.locator('.media-card:not([data-entry-id^="phone:"])').first().click();
    await page.getByRole('region',{name:'Selected shared item actions'}).getByRole('button',{name:'Remove my upload'}).click();
    const remove=page.getByRole('alertdialog',{name:'Remove this contribution?'});await expect(remove).toBeVisible();
    await pressPhoneBack(page);await expect(remove).toHaveCount(0);await expect(page.getByRole('heading',{level:1})).toBeVisible();
  });

  test('public and guest pages take the shell bars under the full-width arched header',async({page})=>{
    await phoneBridge(page);await preview(page,'/s/'+'openBackySampleCollection'.padEnd(43,'0'),'phone=1');
    const header=page.locator('.public-header');await expect(header.getByRole('heading',{level:1})).toBeVisible();
    await expect.poll(()=>bars(page)).toEqual({status:'DARK',navigation:'LIGHT'});
    expect(await header.evaluate(node=>node.getBoundingClientRect().top)).toBe(0);
    // Open app and Get the Android app fold into one sheet on phones, which Back closes.
    await header.getByRole('button',{name:'openBacky apps'}).click();const apps=page.getByRole('dialog',{name:'openBacky'});
    await expect(apps.getByRole('link',{name:/Open app/})).toBeVisible();await pressPhoneBack(page);await expect(apps).toHaveCount(0);
  });

  test('the bars use dark icons over the light viewer and search, light ones on black, and return to the shell style',async({page})=>{
    await phoneBridge(page);await preview(page,'/library','phone=1');
    await expect.poll(()=>bars(page)).toEqual({status:'DARK',navigation:'LIGHT'});
    await page.locator('.media-card:not([data-entry-id^="phone:"])').first().click();await expect(page.locator('.media-viewer')).toBeVisible();
    await expect.poll(()=>bars(page)).toEqual({status:'LIGHT',navigation:'LIGHT'});
    const surface=page.locator('.image-surface');
    await surface.click({position:{x:150,y:150}});await expect.poll(()=>bars(page)).toEqual({status:'DARK',navigation:'DARK'});
    await surface.click({position:{x:150,y:150}});await expect.poll(()=>bars(page)).toEqual({status:'LIGHT',navigation:'LIGHT'});
    await page.getByRole('button',{name:'Close preview'}).click();
    await expect(page.locator('.media-viewer')).toHaveCount(0);
    await expect.poll(()=>bars(page)).toEqual({status:'DARK',navigation:'LIGHT'});
    await page.getByRole('button',{name:'Search',exact:true}).click();
    await expect.poll(()=>bars(page)).toEqual({status:'LIGHT',navigation:'LIGHT'});
    await page.keyboard.press('Escape');
    await expect.poll(()=>bars(page)).toEqual({status:'DARK',navigation:'LIGHT'});
  });

  test('Android navigation follows System and explicit appearance, including open search',async({page})=>{
    await phoneBridge(page,true);
    await page.emulateMedia({colorScheme:'light'});
    await preview(page,'/you','phone=1');
    const modes=page.getByRole('group',{name:'Colour mode'});
    const darkNavigation=()=>page.evaluate(()=>(window as any).darkNavigation);
    await expect.poll(darkNavigation).toBe(false);
    await modes.getByText('Dark',{exact:true}).click();
    await expect.poll(darkNavigation).toBe(true);
    await modes.getByText('System',{exact:true}).click();
    await expect.poll(darkNavigation).toBe(false);
    await page.getByRole('button',{name:'Search',exact:true}).click();
    await page.emulateMedia({colorScheme:'dark'});
    await expect.poll(darkNavigation).toBe(true);
    await pressPhoneBack(page);
    await modes.getByText('Light',{exact:true}).click();
    await expect.poll(darkNavigation).toBe(false);
  });

  test('the Add sheet closes by a touch drag on its grip or title, and by a tap on the backdrop',async({page,context},info)=>{
    test.skip(!['chromium','reduced-motion'].includes(info.project.name),'Touch input goes through the Chrome DevTools protocol');
    await preview(page,'/library');
    const cdp=await context.newCDPSession(page);
    const touch=(type:string,x:number,y:number)=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints:type==='touchEnd'?[]:[{x,y}]} as never);
    const swipe=async(x:number,y:number,dy:number)=>{await touch('touchStart',x,y);for(let step=1;step<=10;step++)await touch('touchMove',x,y+dy*step/10);await touch('touchEnd',x,y+dy);};
    const sheet=page.locator('.shell-sheet');
    const open=async()=>{await page.getByRole('button',{name:'Add',exact:true}).click();await expect(page.getByRole('dialog',{name:'Add'})).toBeVisible();await page.waitForTimeout(700);};
    await open();
    // The drag area covers the grip and the header.
    expect((await page.locator('.shell-sheet-drag').boundingBox())!.height).toBeGreaterThanOrEqual(44);
    // A touch on the grip bar starts captured to the bar itself; the drag must survive that.
    const grip=(await page.locator('.shell-sheet-handle span').boundingBox())!;
    await swipe(grip.x+grip.width/2,grip.y+grip.height/2,360);await expect(sheet).toHaveCount(0);
    await open();
    const title=(await page.locator('.shell-sheet-title').boundingBox())!;
    await swipe(title.x+10,title.y+title.height/2,40);await page.waitForTimeout(700);await expect(sheet).toBeVisible();
    await swipe(title.x+10,title.y+title.height/2,360);await expect(sheet).toHaveCount(0);
    await open();
    await touch('touchStart',195,150);await touch('touchEnd',195,150);
    await expect(sheet).toHaveCount(0);
  });

  test('Details wraps its title beside the close button',async({page})=>{
    await preview(page,'/library');
    await page.locator('.media-card:not([data-entry-id^="phone:"])').first().click();
    await page.getByRole('button',{name:'Show file information'}).click();
    const title=page.locator('#details-title');await expect(title).toBeVisible();await page.waitForTimeout(700);
    const close=(await page.getByRole('button',{name:'Close details'}).boundingBox())!;
    // The text's own box, not the heading's padded one, ends before the close button.
    const text=await title.evaluate(node=>{const range=document.createRange();range.selectNodeContents(node);return [...range.getClientRects()].map(rect=>({right:rect.right,top:rect.top,bottom:rect.bottom}));});
    for(const line of text)if(line.top<close.y+close.height&&line.bottom>close.y)expect(line.right).toBeLessThanOrEqual(close.x);
  });

  test('section titles shrink, then wrap, before they truncate, and the condensed title keeps room under the arch',async({page})=>{
    for(const width of [390,360]){
      await page.setViewportSize({width,height:844});await preview(page,'/device-backup');
      const heading=page.getByRole('heading',{name:'Device backup',level:1});await expect(heading).toBeVisible();
      await expect.poll(()=>heading.evaluate(node=>node.scrollWidth<=node.clientWidth&&node.scrollHeight<=node.clientHeight+1)).toBe(true);
      expect(await heading.evaluate(node=>parseFloat(getComputedStyle(node).fontSize))).toBeGreaterThanOrEqual(22);
    }
    await page.setViewportSize({width:390,height:844});await preview(page,'/you');
    await page.evaluate(()=>{document.querySelector<HTMLElement>('.workspace')!.style.minHeight='3000px';window.scrollTo(0,600);});
    await expect.poll(async()=>{const arch=(await page.locator('.shell-header-arch').boundingBox())!,title=(await page.locator('.shell-header h1').boundingBox())!;return Math.round(arch.y+arch.height-(title.y+title.height));}).toBeGreaterThanOrEqual(12);
  });
});
