import {test,expect,type Page} from '@playwright/test';
import {readFile} from 'node:fs/promises';
import {extname,resolve} from 'node:path';

const marketing=process.env.MARKETING_URL||'http://127.0.0.1:8276';
test.beforeEach(async({page})=>{await page.goto(marketing);});

const overflows=(page:Page)=>page.evaluate(()=>document.documentElement.scrollWidth>innerWidth);

// The prints straighten beside the sample album, followed by the four library features.
const pastHero=(page:Page)=>page.locator('.reel').evaluate(reel=>scrollTo(0,reel.getBoundingClientRect().top+scrollY+10));

test('the first screen shows the album, both actions and the unobstructed free offer',async({page})=>{
  for(const [width,height] of [[390,844],[1280,720],[1440,900]]){
    await page.setViewportSize({width,height});await page.goto(marketing);
    await expect(page.getByRole('heading',{level:1,name:'Back up photos. Share albums.'})).toBeVisible();
    for(const action of [page.locator('.hero-start'),page.locator('.hero-android')])await expect(action).toBeInViewport();
    await expect(page.locator('.hero-start')).toHaveAttribute('href','https://app.openbacky.com');
    await expect(page.locator('.hero-android')).toHaveAttribute('referrerpolicy','no-referrer');
    await page.evaluate(()=>document.fonts.ready);
    await expect(page.locator('.album-phone img')).toBeInViewport();
    const offer=page.locator('.offer');
    await expect(offer).toBeInViewport({ratio:1});
    const [text,whale]=await Promise.all([offer.boundingBox(),page.locator('.hero-whale').boundingBox()]);
    expect(text!.y+text!.height).toBeLessThan(whale!.y);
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

test('scrolling aligns the prints beside the album and confirms backup',async({page},testInfo)=>{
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

test('photos fan out once and the hosting comparison stays still on a direct link',async({page})=>{
  await page.emulateMedia({reducedMotion:'no-preference'});
  await page.goto(marketing);
  await expect(page.locator('.print.portrait')).toHaveCSS('animation-name','unfold-print');
  const saved=page.locator('.print.saved');
  await expect(saved).toHaveCSS('animation-name','unfold-print');
  await expect(saved).toHaveCSS('rotate','none');
  await expect(saved).toHaveCSS('translate','none');
  await page.goto(marketing+'/pricing/#self-host');
  const comparison=page.locator('.hosting-options');
  await expect(comparison).toBeInViewport();
  await expect(comparison).toHaveCSS('animation-name','none');
  await page.goto(marketing+'/pricing/?scheme=dark');
  await expect(page.locator('#plan-free')).toHaveCSS('animation-name','rise-in');
  await comparison.scrollIntoViewIfNeeded();
  await expect(comparison).toHaveCSS('animation-name','rise-in');
  await expect(comparison).toHaveCSS('translate','none');
  await page.evaluate(()=>scrollTo(0,0));
  await comparison.scrollIntoViewIfNeeded();
  await expect(comparison).toHaveCSS('translate','none');
});

test('the pause control fits beside the heading on narrow phones',async({page})=>{
  await page.emulateMedia({reducedMotion:'no-preference'});
  await page.setViewportSize({width:320,height:720});
  await page.evaluate(()=>document.fonts.ready);
  const toggle=page.getByRole('button',{name:'Pause rotating headline'});
  await expect(toggle).toBeInViewport({ratio:1});
  const [button,word]=await Promise.all([toggle.boundingBox(),page.locator('.roll').boundingBox()]);
  expect(button!.x).toBeGreaterThanOrEqual(word!.x+word!.width);
});

test('the headline rolls within a fixed line and can be paused or reduced',async({page})=>{
  await page.emulateMedia({reducedMotion:'no-preference'});await page.goto(marketing);
  const title=page.getByRole('heading',{level:1,name:'Back up photos. Share albums.'});
  const word=()=>page.locator('.roll').evaluate(slot=>{
    const box=slot.getBoundingClientRect(),mid=box.top+box.height/2;
    const visible=[...slot.querySelectorAll('.roll-track span')].find(el=>{
      const row=el.getBoundingClientRect();return mid>=row.top&&mid<row.bottom;
    });
    return visible?.textContent||(visible&&getComputedStyle(visible,'::before').content.replace(/^"|"$/g,''));
  });
  await page.evaluate(()=>document.fonts.ready);
  const height=await title.evaluate(el=>el.offsetHeight);
  expect(await word()).toBe('photos.');
  await expect.poll(word,{timeout:6000}).toBe('videos.');
  await page.getByRole('button',{name:'Pause rotating headline'}).click();
  await page.waitForTimeout(2800);
  expect(await word()).toBe('videos.');
  expect(await title.evaluate(el=>el.offsetHeight)).toBe(height);
  await page.getByRole('button',{name:'Resume rotating headline'}).click();
  await expect.poll(word,{timeout:6000}).toBe('files.');
  await page.emulateMedia({reducedMotion:'reduce'});
  await expect(page.locator('.roll-toggle')).toBeHidden();
  await expect.poll(word).toBe('photos.');
});

test('reduced motion shows every hero element without an entrance animation',async({page})=>{
  await page.emulateMedia({reducedMotion:'reduce'});await page.goto(marketing);
  for(const element of [page.locator('.hero-start'),page.locator('.print.saved')])await expect(element).toBeVisible();
  await expect.poll(()=>page.locator('.lede').evaluate(element=>getComputedStyle(element).opacity)).toBe('1');
  expect(await page.locator('.lede').evaluate(element=>getComputedStyle(element).transform)).toBe('none');
  for(const selector of ['.intro','.album-phone','.print.saved'])await expect(page.locator(selector)).toHaveCSS('animation-name','none');
  await page.goto(marketing+'/pricing/');
  await expect(page.locator('.plan.featured')).toHaveCSS('animation-name','none');
  await page.locator('.hosting-options').scrollIntoViewIfNeeded();
  await expect(page.locator('.hosting-options')).toHaveCSS('animation-name','none');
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
  await expect(page.locator('#own-cloud')).toContainText('Use your own Backblaze B2 account. We run the app, so you don’t need a server.');
  await expect(page.locator('#own-cloud')).toContainText('Your free 10 GB remains available alongside it.');
  await expect(page.locator('.band')).toContainText('US$30/year plus B2 charges');
  await expect(page.getByRole('link',{name:'Connect your storage',exact:true})).toHaveAttribute('href','/pricing/#byo');
  await page.getByRole('link',{name:'Explore plans',exact:true}).click();await expect(page).toHaveURL(/\/pricing\/#compare$/);
  for(const plan of ['My storage','Plus','Family'])await expect(page.getByRole('link',{name:'Choose '+plan,exact:true}).first()).toHaveAttribute('href','https://app.openbacky.com/billing');
  await expect(page.locator('#compare')).toContainText('10 GB free forever.');
});

test('FAQ keeps free-forever and export answers',async({page})=>{
  const question=page.getByRole('heading',{name:'How much photo storage is free?'}).getByRole('button');
  await expect(question).toHaveAttribute('aria-controls','answer-free-storage');
  await expect(question).toHaveAttribute('aria-expanded','false');
  await question.click();
  await expect(question).toHaveAttribute('aria-expanded','true');
  await expect(page.getByText('Your 10 GB of managed storage is free forever. No card needed.',{exact:false})).toBeVisible();
  await question.click();
  await expect(page.locator('#answer-free-storage')).toBeHidden();
  await page.getByText('Can I export my library?',{exact:true}).click();await expect(page.getByText('A single archive export of your entire library is not available yet.')).toBeVisible();
});

test.describe('without JavaScript',()=>{
  test.use({javaScriptEnabled:false,viewport:{width:390,height:844}});
  test('everything reads, signup works and answers are open',async({page})=>{
    await expect(page.getByRole('heading',{level:1})).toBeVisible();
    await expect(page.locator('.roll-toggle')).toBeHidden();
    await expect(page.locator('.roll-track span').first()).toBeInViewport();
    await expect(page.locator('.hero-start')).toHaveAttribute('href','https://app.openbacky.com');
    await expect(page.getByText('Your 10 GB of managed storage is free forever.',{exact:false})).toBeVisible();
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

test('self-hosting stays reachable from the mobile menu and leads to the install section',async({page})=>{
  await page.setViewportSize({width:390,height:844});
  const menu=page.getByRole('button',{name:'Main menu'});
  const guide=page.locator('#main-nav a[href="/docs/"]');
  await expect(guide).toBeHidden();
  await menu.click();
  await expect(guide).toBeVisible();
  await guide.focus();await page.keyboard.press('Escape');
  await expect(menu).toBeFocused();await expect(guide).toBeHidden();
  await menu.click();await guide.click();
  await expect(page).toHaveURL(/\/docs\/$/);
  await page.locator('.docs-start a[href="#install"]').click();
  await expect(page).toHaveURL(/\/docs\/#install$/);
  await expect(page.locator('#install-title')).toBeInViewport();
  expect(await overflows(page)).toBe(false);
});

test('self-hosting shortcuts open the server panel instructions on desktop and mobile',async({page})=>{
  for(const width of [1440,390]){
    await page.setViewportSize({width,height:840});
    if(width===1440){
      await page.goto(marketing+'/#self-host');
      await page.locator('.guide-links a[href="/docs/#install-with-a-server-panel"]').click();
    }else{
      await page.goto(marketing+'/docs/');
      await page.locator('.docs-start a[href="#install-with-a-server-panel"]').click();
    }
    await expect(page).toHaveURL(/\/docs\/#install-with-a-server-panel$/);
    await expect(page.locator('#install-with-a-server-panel')).toBeInViewport();
    for(const id of ['dokploy','portainer'])await expect(page.locator('#'+id)).toBeVisible();
    expect(await overflows(page)).toBe(false);
  }
});

test('pricing distinguishes B2 from running the open-source app on a server',async({page})=>{
  await page.goto(marketing+'/pricing/');
  await expect(page.locator('#plan-byo .price')).toHaveText('$2.50/month $30 billed annually + B2 fees');
  await expect(page.locator('#plan-byo .billing')).toBeVisible();
  expect(await overflows(page)).toBe(false);
  await page.locator('.pricing-head a[href="#self-host"]').click();
  await expect(page.locator('#hosting-title')).toBeInViewport();
  await expect(page.locator('#byo .cost')).toHaveText('US$2.50/month US$30 billed annually + B2 fees');
  await expect(page.locator('#self-host a[href="/docs/"]')).toBeInViewport();
  await expect(page.locator('#self-host .ext')).toHaveAttribute('href','https://github.com/ashansurkar/openbacky');
  await page.locator('#self-host a[href="/docs/"]').click();
  await page.locator('.docs-start a[href="#configuration"]').click();
  await expect(page.locator('#configuration-title')).toBeInViewport();
});

test('policy contents collapse on phones and the in-app privacy page has no site navigation',async({page})=>{
  await page.setViewportSize({width:360,height:780});
  await page.goto(marketing+'/terms/');
  const contents=page.locator('#policy-sections');
  await expect(contents).toBeHidden();await page.locator('.toc-toggle').click();
  await contents.locator('a[href="#plans-and-payment"]').click();
  await expect(contents).toBeHidden();
  await expect(page.locator('#plans-and-payment')).toBeInViewport();
  await page.goto(marketing+'/privacy/?from=app#delete-data');
  await expect(page.locator('#delete-data')).toBeInViewport();
  for(const selector of ['.nav-toggle','#main-nav','.bar-actions','.foot-main'])await expect(page.locator(selector)).toBeHidden();
  await page.goto(marketing+'/terms/?from=app');
  await expect(page.getByRole('heading',{name:'Terms of Service',level:1})).toBeVisible();
  for(const selector of ['.nav-toggle','#main-nav','.bar-actions','.foot-main'])await expect(page.locator(selector)).toBeHidden();
  await expect(page.getByRole('link',{name:'Pricing'})).toHaveCount(0);
});
