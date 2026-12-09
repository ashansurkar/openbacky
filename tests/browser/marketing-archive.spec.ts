import {test,expect,type Page} from '@playwright/test';
import {readFile} from 'node:fs/promises';
import {extname,resolve} from 'node:path';

const marketing=process.env.MARKETING_URL||'http://127.0.0.1:8276';
test.beforeEach(async({page})=>{await page.goto(marketing);});

const overflows=(page:Page)=>page.evaluate(()=>document.documentElement.scrollWidth>innerWidth);

// Harbour Night (2026-12-03): one hero whose pile of prints tidies into a library, four rooms read top to bottom, and light and dark schemes.
const pastHero=(page:Page)=>page.locator('.reel').evaluate(reel=>scrollTo(0,reel.getBoundingClientRect().top+scrollY+10));

test('the first screen shows the headline and both actions at phone and desktop sizes',async({page})=>{
  for(const [width,height] of [[390,844],[1440,900]]){
    await page.setViewportSize({width,height});await page.goto(marketing);
    await expect(page.getByRole('heading',{level:1,name:'Your photos. Your own cloud.'})).toBeVisible();
    for(const action of [page.locator('.hero-start'),page.locator('.hero-android')])await expect(action).toBeInViewport();
    await expect(page.locator('.hero-start')).toHaveAttribute('href','https://app.openbacky.com');
    await expect(page.locator('.hero-android')).toHaveAttribute('referrerpolicy','no-referrer');
    expect(await overflows(page)).toBe(false);
  }
});

test('footer links to Your storage and Sharing land on their rooms, and the room index follows',async({page})=>{
  await page.setViewportSize({width:1440,height:900});
  await page.goto(marketing+'/pricing/');
  await page.locator('footer a[href="/#sharing"]').click();
  await expect(page).toHaveURL(/\/#sharing$/);
  await expect(page.locator('#sharing')).toBeInViewport();
  await expect(page.locator('#sharing-title')).toBeInViewport();
  await expect(page.locator('.r-index a[aria-current="location"]')).toHaveText('02Sharing');
  // The index is a working table of contents: Files lands on its room and becomes current.
  await page.locator('.r-index a[href="#files"]').click();
  await expect(page.locator('#files-title')).toBeInViewport();
  await expect.poll(()=>page.locator('.r-index a[aria-current="location"]').textContent()).toBe('04Files');
});

test('scrolling from the top files the scattered prints into a tidy library',async({page},testInfo)=>{
  for(const [width,height] of [[1440,900],[390,844]]){
    await page.setViewportSize({width,height});await page.goto(marketing);await page.waitForTimeout(2200);
    if(testInfo.project.name==='reduced-motion'){
      // Reduced motion keeps one still picture: the hero never holds the page and the pile never reshuffles.
      await expect(page.locator('.home-hero')).toHaveCSS('position','relative');
      await page.evaluate(()=>scrollTo(0,600));await expect(page.locator('#tidy')).toHaveCSS('opacity','0');
      continue;
    }
    // The largest tilt among the prints, in whole degrees.
    const tilt=()=>page.locator('.print').evaluateAll(prints=>Math.max(...prints.map(print=>{const m=new DOMMatrix(getComputedStyle(print).transform);return Math.round(Math.abs(Math.atan2(m.b,m.a)*180/Math.PI))})));
    expect(await tilt()).toBeGreaterThan(3);
    await expect(page.locator('#tidy')).toHaveCSS('opacity','0');
    await page.evaluate(top=>scrollTo(0,top),width<500?600:900);
    await expect.poll(tilt).toBe(0);
    await expect(page.locator('#tidy')).toHaveCSS('opacity','1');
    expect(await overflows(page)).toBe(false);
  }
});

test('below-the-fold screens wait to load, and the page never scrolls sideways',async({page})=>{
  for(const image of [page.locator('.arch img'),page.locator('.s-phone img')])expect(await image.getAttribute('loading')).toBe('lazy');
  for(const width of [320,360,390,768,1024,1440]){await page.setViewportSize({width,height:900});expect(await overflows(page)).toBe(false);}
});

test('reduced motion shows every hero element without an entrance animation',async({page})=>{
  await page.emulateMedia({reducedMotion:'reduce'});await page.goto(marketing);
  for(const element of [page.locator('.hero-start'),page.locator('.print.saved')])await expect(element).toBeVisible();
  await expect.poll(()=>page.locator('.lede').evaluate(element=>getComputedStyle(element).opacity)).toBe('1');
  expect(await page.locator('.lede').evaluate(element=>getComputedStyle(element).transform)).toBe('none');
});

test('the scheme follows the device and the switch overrides it on every page',async({page})=>{
  await page.emulateMedia({colorScheme:'light'});await page.goto(marketing);
  await expect(page.locator('html')).toHaveAttribute('data-scheme','light');
  await page.getByRole('button',{name:'Switch to dark'}).click();
  await expect(page.locator('html')).toHaveAttribute('data-scheme','dark');
  await page.goto(marketing+'/privacy/');await expect(page.locator('html')).toHaveAttribute('data-scheme','dark');
  await expect(page.getByRole('button',{name:'Switch to light'})).toBeVisible();
});

test('own storage links to plans and keeps the operator-confirmed billing facts',async({page})=>{
  await expect(page.locator('#own-cloud')).toContainText('Keep originals in your Backblaze B2 account. We run the app.');
  await expect(page.locator('#own-cloud')).toContainText('Your free 10 GB remains available alongside it.');
  await expect(page.locator('.band')).toContainText('US$30/year plus B2 charges');
  await expect(page.getByRole('link',{name:'Connect your storage',exact:true})).toHaveAttribute('href','/pricing/#byo');
  await page.getByRole('link',{name:'Explore plans',exact:true}).click();await expect(page).toHaveURL(/\/pricing\/#compare$/);
  for(const plan of ['My storage','Plus','Family'])await expect(page.getByRole('link',{name:'Choose '+plan,exact:true}).first()).toHaveAttribute('href','https://app.openbacky.com/billing');
  await expect(page.locator('#compare')).toContainText('10 GB free forever.');
});

test('FAQ keeps free-forever and export answers',async({page})=>{
  await page.getByText('Really free forever?',{exact:true}).click();await expect(page.getByText('Your 10 GB of managed storage is free forever, including after early access.',{exact:false})).toBeVisible();
  await page.getByText('Can I export my library?',{exact:true}).click();await expect(page.getByText('A single archive export of your entire library is not available yet.')).toBeVisible();
});

test.describe('without JavaScript',()=>{
  test.use({javaScriptEnabled:false,viewport:{width:390,height:844}});
  test('everything reads, signup works and answers are open',async({page})=>{
    await expect(page.getByRole('heading',{level:1})).toBeVisible();
    await expect(page.locator('.hero-start')).toHaveAttribute('href','https://app.openbacky.com');
    await expect(page.getByText('free forever, including after early access.',{exact:false})).toBeVisible();
    await expect(page.locator('#own-cloud')).toBeVisible();
  });
});

// The shared analytics choice mounts only on a configured origin, so serve the prepared site as https://openbacky.com
// and refuse every other request (PostHog included). Allow is never clicked.
test.describe('analytics choice',()=>{
  const types:Record<string,string>={'.html':'text/html','.css':'text/css','.js':'text/javascript','.png':'image/png','.jpg':'image/jpeg','.webp':'image/webp','.avif':'image/avif','.svg':'image/svg+xml','.woff2':'font/woff2','.ico':'image/x-icon'};
  async function openOnSiteOrigin(page:Page,width:number){
    await page.setViewportSize({width,height:width<500?844:900});
    await page.route('**/*',async route=>{
      const url=new URL(route.request().url());if(url.origin!=='https://openbacky.com')return route.abort();
      const path=url.pathname.endsWith('/')?url.pathname+'index.html':url.pathname;
      try{await route.fulfill({body:await readFile(resolve('.alchemy/marketing-assets'+path)),contentType:types[extname(path)]||'application/octet-stream'});}catch{await route.fulfill({status:404,body:''});}
    });
    await page.goto('https://openbacky.com/');
    await expect(page.locator('.analytics-choice')).toBeAttached();
  }
  for(const width of [390,1440])test(`stays off the hero at ${width}px, then offers Decline and Allow in a bottom bar`,async({page,browserName})=>{
    await openOnSiteOrigin(page,width);
    const choice=page.locator('.analytics-choice'),decline=page.getByRole('button',{name:'Decline analytics'});
    await expect(choice).toHaveCSS('visibility','hidden');
    // visibility:hidden takes the waiting bar out of the accessibility tree and the tab order.
    await expect(decline).toHaveCount(0);
    await pastHero(page);
    await expect(choice).toHaveCSS('visibility','visible');await expect(page.getByRole('complementary',{name:'Optional analytics'})).toBeVisible();
    const size=page.viewportSize()!;
    await expect.poll(async()=>{const bar=await page.locator('.analytics-panel').boundingBox();return Math.round(bar!.y+bar!.height);}).toBe(size.height);
    // Slim: one line and Decline / Allow side by side; Details reveals the explanation and the other controls.
    const panel=page.locator('.analytics-panel'),allow=page.getByRole('button',{name:'Allow analytics'}),details=page.getByRole('button',{name:'Analytics details'});
    expect((await panel.boundingBox())!.height).toBeLessThanOrEqual(width<500?120:80);
    const [declineBox,allowBox]=[await decline.boundingBox(),await allow.boundingBox()];expect(Math.abs(declineBox!.y-allowBox!.y)).toBeLessThan(2);
    await expect(allow).toBeEnabled();await expect(page.getByRole('link',{name:'Privacy details'})).toBeHidden();
    await expect(details).toHaveAttribute('aria-expanded','false');
    // WebKit only tabs to buttons with Safari's "Press Tab to highlight each item" setting, so focus directly there.
    await allow.focus();if(browserName==='webkit')await details.focus();else await page.keyboard.press('Tab');
    await expect(details).toBeFocused();await page.keyboard.press('Enter');
    await expect(details).toHaveAttribute('aria-expanded','true');
    await expect(page.getByText('File contents, filenames and search terms are excluded.',{exact:false})).toBeVisible();
    await expect(page.getByRole('link',{name:'Privacy details'})).toHaveAttribute('href','https://openbacky.com/privacy#analytics');
    for(const control of [page.getByText('Delete previous analytics',{exact:true}),page.getByRole('button',{name:'Close choices'})])await expect(control).toBeVisible();
    if(browserName!=='webkit'){await page.keyboard.press('Tab');await expect(page.getByRole('link',{name:'Privacy details'})).toBeFocused();}
    await details.click();await expect(page.getByRole('link',{name:'Privacy details'})).toBeHidden();
    await decline.focus();await page.keyboard.press('Enter');
    await expect(panel).toBeHidden();await expect(page.getByRole('button',{name:'Analytics choices'})).toBeFocused();
    await page.getByRole('button',{name:'Analytics choices'}).press('Enter');await expect(decline).toBeFocused();
    await details.click();await expect(page.locator('.analytics-status')).toHaveText('Analytics are off on this browser. Visits are still counted anonymously, without cookies.');await expect(page.locator('.analytics-status')).toBeVisible();
  });
  test('a browser privacy signal keeps Allow unavailable',async({page})=>{
    await page.addInitScript(()=>Object.defineProperty(Navigator.prototype,'globalPrivacyControl',{get:()=>true}));
    await openOnSiteOrigin(page,1440);
    await pastHero(page);
    await page.getByRole('button',{name:'Analytics choices'}).click();
    await expect(page.getByRole('button',{name:'Allow analytics'})).toBeDisabled();
    // Collapsed, the bar still says why Allow is unavailable.
    await expect(page.locator('.analytics-status')).toHaveText('Your browser’s privacy preference keeps analytics off.');await expect(page.locator('.analytics-status')).toBeVisible();
  });
});

test('the film preview respects motion preferences and the dialog returns focus',async({page})=>{
  const media:string[]=[];
  page.on('request',request=>{if(/\.(mp4|webm)$/.test(request.url()))media.push(request.url());});
  await page.emulateMedia({reducedMotion:'reduce'});
  await page.goto(marketing);
  const preview=page.locator('#film-loop'),watch=page.getByRole('button',{name:'Watch the film'});
  await watch.scrollIntoViewIfNeeded();
  await expect(preview).toHaveJSProperty('paused',true);
  await expect(preview.locator('source')).toHaveCount(0);
  expect(media).toEqual([]);

  await page.emulateMedia({reducedMotion:'no-preference'});
  await preview.scrollIntoViewIfNeeded();
  await expect.poll(()=>preview.evaluate((video:HTMLVideoElement)=>video.currentTime)).toBeGreaterThan(0);
  // Drive the visibility event explicitly; headless tabs can all report visible.
  await page.evaluate(()=>{
    Object.defineProperty(document,'hidden',{configurable:true,value:true});
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await expect(preview).toHaveJSProperty('paused',true);
  await page.evaluate(()=>{
    Reflect.deleteProperty(document,'hidden');
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await expect(preview).toHaveJSProperty('paused',false);
  await page.evaluate(()=>scrollTo(0,0));
  await expect(preview).toHaveJSProperty('paused',true);
  await watch.click();
  const film=page.locator('#full-film');
  await expect(page.getByRole('dialog',{name:'Two families. One album.'})).toBeVisible();
  await expect(preview).toHaveJSProperty('paused',true);
  await expect(film).toHaveJSProperty('muted',false);
  await expect.poll(()=>film.evaluate((video:HTMLVideoElement)=>video.currentTime)).toBeGreaterThan(0);
  await film.evaluate((video:HTMLVideoElement)=>{video.textTracks[0].mode='showing';});
  await expect.poll(()=>film.evaluate((video:HTMLVideoElement)=>video.textTracks[0].cues?.length)).toBe(20);
  await page.keyboard.press('Escape');
  await expect(watch).toBeFocused();
  await expect(film).toHaveJSProperty('paused',true);
  await watch.click();
  await page.getByRole('button',{name:'Close',exact:true}).click();
  await expect(watch).toBeFocused();
});
