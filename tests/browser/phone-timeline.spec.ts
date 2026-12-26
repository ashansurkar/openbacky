import {test,expect,type Page} from '@playwright/test';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';

// Photos on the Android app: phone media and openBacky media in one timeline (step 1, view only).
// The static preview runs as the app (phone=1) with a fictional phone library: copies of sample
// photos (both), photos only on the phone, a phone video and one copy that cannot be confirmed.
// Set PHONE_TIMELINE_EVIDENCE to a directory to save 390×844 screenshots there.
const file=pathToFileURL(resolve(process.env.VISUAL_PREVIEW_FILE||'.preview/index.html')).href;
const evidence=process.env.PHONE_TIMELINE_EVIDENCE||'';
const preview=(page:Page,options='',route='/library')=>page.goto(file+'?controls=hide&phone=1'+(options?'&'+options:'')+'#'+route);
const tiles=(page:Page)=>page.locator('.media-card .media-preview');
const named=(page:Page,label:string)=>page.locator(`.media-card .media-preview[aria-label$="${label}"]`);
async function capture(page:Page,name:string){
  if(!evidence)return;
  // Let sheets finish closing and visible thumbnails finish loading.
  await expect(page.locator('.view-options-sheet')).toHaveCount(0);
  await page.waitForFunction(()=>[...document.querySelectorAll('.media-card img')].filter(img=>{const box=img.getBoundingClientRect();return box.bottom>0&&box.top<innerHeight;}).every(img=>(img as HTMLImageElement).complete&&!img.closest('.loading')),undefined,{timeout:8000}).catch(()=>{});
  await page.waitForTimeout(1200);
  await page.screenshot({path:resolve(evidence,name+'.png')});
}
// Records the app's Android Back listener, as tests/browser/phone-layers.spec.ts does.
async function recordBack(page:Page){
  await page.addInitScript(()=>{
    const w=window as any;w.phoneBack=[];let capacitor:any;
    Object.defineProperty(w,'Capacitor',{configurable:true,get:()=>capacitor,set(value){
      if(value?.PluginHeaders&&!value.recorded){value.recorded=true;const callback=value.nativeCallback;value.nativeCallback=(plugin:string,method:string,options:any,listener:unknown)=>{if(plugin==='App'&&method==='addListener'&&options?.eventName==='backButton')w.phoneBack.push(listener);return callback?callback(plugin,method,options,listener):Promise.resolve('listener');};}
      capacitor=value;
    }});
  });
}
async function pressBack(page:Page){
  await expect.poll(()=>page.evaluate(()=>(window as any).phoneBack.length)).toBeGreaterThan(0);
  await page.evaluate(()=>{for(const listener of (window as any).phoneBack)listener({canGoBack:false});});
}
async function chooseShow(page:Page,label:string){
  await page.getByRole('button',{name:'View options'}).click();
  const sheet=page.getByRole('dialog',{name:'View options'});
  await sheet.getByRole('group',{name:'Show'}).getByRole('button',{name:label,exact:true}).click();
  await sheet.getByRole('button',{name:'Done'}).click();await expect(sheet).toBeHidden();
}
async function expirePhonePage(page:Page,recoverable:boolean){
  await page.evaluate(recoverable=>{
    const w=window as any,read=w.__previewNativePromise;
    let expired=true;
    w.__previewNativePromise=async(plugin:string,method:string,args:any)=>{
      if(expired&&plugin==='NativeSync'&&method==='listDeviceMedia'&&args?.sort==='content'){
        if(args.cursor||!recoverable)throw Error('This device page expired. Refresh before continuing.');
        expired=false;
      }
      return read(plugin,method,args);
    };
  },recoverable);
}

test.describe('phone timeline',()=>{
  test.beforeEach(async({page})=>{await page.setViewportSize({width:390,height:844});});

  test('merges phone and openBacky media by date, once per photo, with a mark for where it lives',async({page})=>{
    await preview(page);
    await expect(named(page,'On this phone only, not backed up').first()).toBeVisible();
    // Beach afternoon is on the phone (a receipt with the same size) and in openBacky: one tile.
    await expect(page.getByRole('button',{name:'Preview Beach afternoon.jpg, On this phone and in openBacky'})).toHaveCount(1);
    await expect(page.getByRole('button',{name:'Preview Summer together.jpg, In openBacky only'})).toHaveCount(1);
    await expect(page.getByRole('button',{name:/^Preview PXL_2026_/})).toHaveCount(0);
    // A copy that cannot be confirmed shows no mark yet.
    await expect(page.getByRole('button',{name:'Preview Phone memory copy.jpg',exact:true})).toHaveCount(1);
    // Never checked (no receipt, no native verdict) is not "not backed up": no mark.
    await expect(page.getByRole('button',{name:'Preview Phone memory unchecked.jpg',exact:true})).toHaveCount(1);
    // Photos asks the phone for its own account match once; when it completes, the loaded pages are
    // read again and the new verdict shows.
    await expect(page.getByRole('button',{name:'Preview Phone memory matched later.jpg, On this phone only, not backed up'})).toHaveCount(1,{timeout:10000});
    const matches=()=>page.evaluate(()=>(window as any).__openbackyPreview.phoneCalls.filter((call:string)=>call==='checkDeviceBackups').length);
    expect(await matches()).toBe(1);
    await page.getByRole('button',{name:'Refresh page'}).first().click();await expect(named(page,'In openBacky only').first()).toBeVisible();
    await page.waitForTimeout(500);expect(await matches()).toBe(1);
    await expect(page.getByRole('button',{name:'Preview Phone memory unchecked.jpg',exact:true})).toHaveCount(1);
    const first=page.locator('.media-card').first();
    await expect(first.locator('.presence-mark.pill')).toBeVisible();
    const box=await first.locator('.presence-mark').boundingBox();expect(Math.round(box!.width)).toBe(30);expect(Math.round(box!.height)).toBe(16);
    // Phone-only marks carry the apricot dot; marks never overlap the star or the video length.
    for(const card of await page.locator('.media-card:has(.tile-star), .media-card:has(.media-kind)').all()){
      const mark=await card.locator('.presence-mark').boundingBox(),other=await card.locator('.tile-star, .media-kind').first().boundingBox();
      if(mark&&other)expect(mark.x+mark.width<=other.x||mark.y+mark.height<=other.y).toBe(true);
    }
    // Dates stay in order across both sources, newest first.
    const months=await page.locator('.media-group-heading h2').allTextContents();
    expect(months.length).toBeGreaterThan(3);
    expect(months.map(month=>Date.parse('1 '+month))).toEqual([...months.map(month=>Date.parse('1 '+month))].sort((a,b)=>b-a));
    await capture(page,'01-timeline-pill-marks');
    await page.evaluate(()=>scrollTo(0,1400));await page.waitForTimeout(300);await capture(page,'02-timeline-pill-marks-older-months');
  });

  test('photos not backed up can be switched off on this device while backed-up photos keep their marks',async({page})=>{
    await preview(page);await expect(named(page,'On this phone and in openBacky').first()).toBeVisible();
    await expect(page.getByRole('button',{name:'Preview Phone memory matched later.jpg, On this phone only, not backed up'})).toHaveCount(1,{timeout:10000});
    const all=await tiles(page).count(),phoneOnly=await named(page,'On this phone only, not backed up').count();
    expect(phoneOnly).toBeGreaterThan(0);
    await page.getByRole('button',{name:'View options'}).click();
    let sheet=page.getByRole('dialog',{name:'View options'}),toggle=sheet.getByRole('switch',{name:/Include photos only on this phone/});
    await expect(toggle).toBeChecked();
    await toggle.click();await expect(toggle).not.toBeChecked();
    await expect(sheet.getByRole('group',{name:'Show'}).getByRole('button')).toHaveText(['Everything','Only in openBacky']);
    if(evidence)await sheet.screenshot({path:resolve(evidence,'07-view-options-phone-only-off.png')});
    await sheet.getByRole('button',{name:'Done'}).click();await expect(sheet).toBeHidden();
    await expect(named(page,'On this phone only, not backed up')).toHaveCount(0);
    // Phone photos not yet checked leave too: only what is in openBacky stays, with its marks.
    await expect(page.getByRole('button',{name:'Preview Phone memory unchecked.jpg',exact:true})).toHaveCount(0);
    await expect(named(page,'On this phone and in openBacky').first()).toBeVisible();await expect(named(page,'In openBacky only').first()).toBeVisible();
    expect(await tiles(page).count()).toBeLessThanOrEqual(all-phoneOnly);
    expect(await page.evaluate(()=>localStorage.getItem('openbacky.photos.phone-only'))).toBe('hidden');
    await capture(page,'08-timeline-phone-only-off');
    // Saved on this device, not a filter: a reload keeps phone-only photos out.
    await page.reload();await expect(named(page,'On this phone and in openBacky').first()).toBeVisible();
    await expect(named(page,'On this phone only, not backed up')).toHaveCount(0);
    await page.getByRole('button',{name:'View options'}).click();
    sheet=page.getByRole('dialog',{name:'View options'});toggle=sheet.getByRole('switch',{name:/Include photos only on this phone/});
    await expect(toggle).not.toBeChecked();await toggle.click();await expect(toggle).toBeChecked();
    await sheet.getByRole('button',{name:'Done'}).click();
    await expect(named(page,'On this phone only, not backed up').first()).toBeVisible();
    expect(await page.evaluate(()=>localStorage.getItem('openbacky.photos.phone-only'))).toBeNull();
  });

  test('Show filters by where items live, with a chip, a count and the Not backed up card',async({page})=>{
    await preview(page);await expect(named(page,'On this phone and in openBacky').first()).toBeVisible();
    await expect(page.getByRole('button',{name:'Preview Phone memory matched later.jpg, On this phone only, not backed up'})).toHaveCount(1,{timeout:10000});
    const all=await tiles(page).count();
    await chooseShow(page,'Not backed up');
    await expect(page.getByRole('button',{name:'Remove Not backed up filter'})).toBeVisible();
    await expect(page.getByRole('button',{name:'View options'}).locator('.filter-count')).toHaveText('1');
    const card=page.getByRole('region',{name:/photos? (aren’t|isn’t) backed up yet/});
    await expect(card).toBeVisible();
    const shown=await tiles(page).count();
    expect(shown).toBeGreaterThan(0);expect(shown).toBeLessThan(all);
    await expect(card.getByRole('heading')).toHaveText(`${shown} photos aren’t backed up yet`);
    await expect(named(page,'In openBacky only')).toHaveCount(0);await expect(named(page,'On this phone and in openBacky')).toHaveCount(0);
    expect(page.url()).toContain('show=not-backed-up');
    await capture(page,'04-filter-not-backed-up-card');
    await chooseShow(page,'On this phone');
    await expect(named(page,'In openBacky only')).toHaveCount(0);await expect(named(page,'On this phone and in openBacky').first()).toBeVisible();
    await capture(page,'05-filter-on-this-phone');
    await chooseShow(page,'Only in openBacky');
    await expect(named(page,'On this phone only, not backed up')).toHaveCount(0);await expect(named(page,'In openBacky only').first()).toBeVisible();
    await capture(page,'06-filter-only-in-openbacky');
    await page.getByRole('button',{name:'Remove Only in openBacky filter'}).click();
    await expect(tiles(page)).toHaveCount(all);
    await chooseShow(page,'Not backed up');
    await expect(page.getByRole('region',{name:/backed up yet/}).getByRole('button',{name:/^Back up \d+/})).toBeVisible();
    await page.getByRole('button',{name:'Auto Backup'}).click();
    await expect(page.getByRole('region',{name:'Device backup',exact:true})).toBeVisible();
  });

  test('a capture range reaches phone-only photos beyond the first device page',async({page})=>{
    await preview(page,'phone-library=large','/library?takenFrom=2024-06-01&takenTo=2024-06-30');
    const first=page.getByRole('button',{name:/^Preview Older phone photo/}).first();
    await expect(first).toBeVisible();
    await expect(page.locator('.media-group-heading h2')).toHaveText(['June 2024']);
    await expect(page.getByRole('button',{name:'Load more media'})).toHaveCount(0);
    await expect(page.getByRole('heading',{name:'No media matches these filters.'})).toHaveCount(0);
    await expect(page.getByRole('button',{name:'Select',exact:true})).toBeEnabled();
    await capture(page,'12-capture-range');
  });

  test('other filters apply to openBacky items; phone-only tiles leave and Recently added is server-only',async({page})=>{
    await preview(page);await expect(named(page,'On this phone only, not backed up').first()).toBeVisible();
    await page.getByRole('button',{name:'Favourites',exact:true}).click();
    await expect(named(page,'On this phone only, not backed up')).toHaveCount(0);
    await expect(page.locator('.media-card .presence-mark').first()).toBeVisible();
    await page.getByRole('button',{name:'Favourites',exact:true}).click();await expect(named(page,'On this phone only, not backed up').first()).toBeVisible();
    await page.getByRole('button',{name:'Recently added'}).click();
    await expect(page.locator('.presence-mark')).toHaveCount(0);
    await page.getByRole('button',{name:'View options'}).click();
    await expect(page.getByRole('dialog',{name:'View options'}).getByRole('group',{name:'Show'})).toHaveCount(0);
  });

  test('phone-only tiles join a selection, and a month selects them too (step 2)',async({page})=>{
    await preview(page);await expect(named(page,'On this phone only, not backed up').first()).toBeVisible();
    await page.getByRole('button',{name:'Select',exact:true}).click();
    await expect(page.getByText('Photos only on this phone can\'t be selected yet.')).toHaveCount(0);
    await named(page,'On this phone only, not backed up').first().click();
    await expect(page.locator('.selected-card')).toHaveCount(1);
    await page.getByRole('button',{name:'Select Beach afternoon.jpg, On this phone and in openBacky'}).click();
    await expect(page.locator('.selected-card')).toHaveCount(2);
    // A whole month selects its phone tiles as well as its openBacky items.
    await page.locator('.media-group-heading').first().getByRole('checkbox',{name:/^Select items in /}).click();
    await expect(page.locator('.selected-card .media-preview[aria-label*="On this phone only"]').first()).toBeVisible();
  });

  test('a phone-only photo opens in the viewer from a phone preview; a phone video opens in the phone player',async({page})=>{
    await preview(page);
    await page.getByRole('button',{name:'Preview Phone memory 01.jpg, On this phone only, not backed up'}).click();
    const viewer=page.getByRole('dialog',{name:'Phone memory 01.jpg'});
    await expect(viewer.getByRole('img',{name:'Phone memory 01.jpg'})).toBeVisible();
    await expect(viewer.getByText('On this phone only, not backed up')).toBeVisible();
    await capture(page,'07-phone-only-photo-in-viewer');
    await page.keyboard.press('Escape');await expect(viewer).toBeHidden();
    await page.getByRole('button',{name:'Preview Phone memory 05.mp4, On this phone only, not backed up'}).click();
    await expect.poll(()=>page.evaluate(()=>(window as any).__openbackyPreview.phoneCalls)).toContain('openDeviceMedia');
    await expect(page.getByRole('dialog')).toHaveCount(0);
  });

  test('asks for photo access once, and shows a note with limited access',async({page})=>{
    await preview(page,'photos=none');
    const card=page.getByRole('region',{name:'Show photos from this phone'});
    await expect(card).toBeVisible();await expect(page.locator('.presence-mark')).toHaveCount(0);
    await capture(page,'08-permission-card');
    await card.getByRole('button',{name:'Dismiss'}).click();await expect(card).toBeHidden();
    await page.reload();await expect(page.locator('.media-card').first()).toBeVisible();await expect(card).toHaveCount(0);
    await page.evaluate(()=>localStorage.clear());await page.reload();
    await card.getByRole('button',{name:'Allow access'}).click();
    await expect(named(page,'On this phone only, not backed up').first()).toBeVisible();await expect(card).toBeHidden();
    await preview(page,'photos=limited');
    await expect(page.getByText('Showing only the phone photos Android lets openBacky see.')).toBeVisible();
    await expect(named(page,'In openBacky only')).toHaveCount(0);
    await capture(page,'09-limited-access');
  });

  test('outside the Android app Photos stays server-only',async({page})=>{
    await page.goto(file+'?controls=hide#/library');
    await expect(page.locator('.media-card')).toHaveCount(20);await expect(page.locator('.presence-mark')).toHaveCount(0);
  });

  test('marks stay legible in another colour theme',async({page})=>{
    await page.addInitScript(()=>localStorage.setItem('openbacky.theme','plum'));
    await preview(page);await expect(named(page,'On this phone only, not backed up').first()).toBeVisible();
    await expect(page.locator('html')).toHaveAttribute('data-theme','plum');
    await capture(page,'10-theme-plum');
  });

  test('Load more resumes an expired phone listing; refresh, date jumps and Android Back still work',async({page})=>{
    await recordBack(page);await preview(page,'phone-library=large');
    await expect(named(page,'On this phone only, not backed up').first()).toBeVisible();
    // The first phone page reaches back only so far; the rest waits for Load more.
    await expect(page.getByRole('button',{name:'Load more media'})).toBeVisible();
    const loaded=async()=>Number((await page.locator('.library-count').first().textContent())!.replace(/[^0-9]/g,''));
    const first=await loaded();expect(first).toBeLessThan(330);
    await expirePhonePage(page,true);
    await page.getByRole('button',{name:'Load more media'}).click();
    await expect.poll(loaded).toBeGreaterThan(first);
    // A refresh starts over and keeps the same openBacky items in view.
    await page.evaluate(()=>scrollTo(0,0));
    await page.getByRole('button',{name:/^Refresh/}).first().click();
    await expect.poll(loaded).toBe(first);
    // Jump to a date loads phone pages until it reaches a month that holds only phone photos.
    await page.evaluate(()=>scrollTo(0,600));
    const bubble=page.getByRole('button',{name:/^Jump to a date, currently /});await expect(bubble).toBeVisible();await bubble.click();
    const sheet=page.getByRole('dialog',{name:'Jump to a date',exact:true});await expect(sheet).toBeVisible();
    await sheet.getByLabel('Or pick a day').fill('2024-06-15');await expect(sheet).toHaveCount(0);
    await expect(page.getByRole('heading',{name:'June 2024'})).toHaveCount(1);
    await expect(bubble).toHaveAccessibleName(/(May|Jun) 2024$/);
    await capture(page,'11-jump-to-phone-only-month');
    // Android Back closes the phone viewer before anything else.
    const older=page.getByRole('button',{name:/^Preview Older phone photo/}).first();await older.focus();await older.press('Enter');
    const viewer=page.getByRole('dialog',{name:/^Older phone photo/});await expect(viewer).toBeVisible();
    await pressBack(page);await expect(viewer).toBeHidden();
    await expect(page.getByRole('heading',{name:'June 2024'})).toHaveCount(1);
  });

  test('a failed phone listing keeps the On this phone filter and offers access to saved photos',async({page})=>{
    await preview(page,'phone-library=large');
    await expect(named(page,'On this phone only, not backed up').first()).toBeVisible();
    await chooseShow(page,'On this phone');
    await expirePhonePage(page,false);
    await page.getByRole('button',{name:'Load more media',exact:true}).click();
    const notice=page.getByRole('status').filter({hasText:'Photos couldn’t check which items are on this phone.'});
    await expect(notice).toBeVisible();
    await expect(tiles(page)).toHaveCount(0);
    await notice.getByRole('button',{name:'Refresh Photos'}).click();
    await expect(notice).toBeVisible();await expect(tiles(page)).toHaveCount(0);
    await notice.getByRole('button',{name:'Show all photos'}).click();
    await expect(page.getByRole('button',{name:'Preview Summer together.jpg',exact:true})).toBeVisible();
  });
});
