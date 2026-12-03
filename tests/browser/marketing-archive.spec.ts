import {test,expect,type Page} from '@playwright/test';
import {readFile} from 'node:fs/promises';
import {extname,resolve} from 'node:path';

const marketing=process.env.MARKETING_URL||'http://127.0.0.1:8276';
test.beforeEach(async({page})=>{await page.goto(marketing);});

const overflows=(page:Page)=>page.evaluate(()=>document.documentElement.scrollWidth>innerWidth);

test('app screen tabs support pointer and keyboard navigation',async({page})=>{
  const photos=page.getByRole('tab',{name:'Photos',exact:true}),files=page.getByRole('tab',{name:'Files',exact:true}),sharing=page.getByRole('tab',{name:'Sharing',exact:true});
  await expect(photos).toHaveAttribute('aria-selected','true');
  await expect(page.getByRole('tabpanel',{name:'Photos',exact:true})).toBeVisible();
  await files.click();await expect(page.getByRole('tabpanel',{name:'Files',exact:true})).toBeVisible();
  await expect(page.getByRole('tabpanel',{name:'Photos',exact:true})).toBeHidden();
  await files.press('ArrowRight');await expect(sharing).toBeFocused();await expect(sharing).toHaveAttribute('aria-selected','true');
  await sharing.press('ArrowRight');await expect(photos).toBeFocused();
  await photos.press('End');await expect(sharing).toBeFocused();
  await sharing.press('Home');await expect(photos).toBeFocused();
});

test('each tab shows a real app capture that loads, with a description',async({page})=>{
  for(const [tab,alt] of [['Photos',/Summer together album/],['Files',/two pinned folders/],['Sharing',/share sheet/]] as const){
    await page.getByRole('tab',{name:tab,exact:true}).click();
    const image=page.getByRole('tabpanel',{name:tab,exact:true}).getByRole('img');
    await expect(image).toHaveAttribute('alt',alt);
    await expect.poll(()=>image.evaluate((img:HTMLImageElement)=>img.complete&&img.naturalWidth>0)).toBe(true);
  }
});

test('the first screen shows the headline, both actions and the app at phone and desktop sizes',async({page})=>{
  for(const [width,height] of [[390,844],[1440,900]]){
    await page.setViewportSize({width,height});await page.goto(marketing);
    await expect(page.getByRole('heading',{level:1})).toHaveText('Your photos.Your own cloud.');
    for(const action of [page.locator('.hero-start'),page.locator('.hero-android'),page.locator('.hero-stage .phone').first()])await expect(action).toBeInViewport();
    await expect(page.locator('.hero-start')).toHaveAttribute('href','https://app.openbacky.com');
    await expect(page.locator('.hero-android')).toHaveAttribute('referrerpolicy','no-referrer');
    expect(await overflows(page)).toBe(false);
  }
});

test('below-the-fold screens wait to load, and the page never scrolls sideways',async({page})=>{
  expect(await page.locator('#own-cloud img').getAttribute('loading')).toBe('lazy');
  expect(await page.locator('#panel-photos img').getAttribute('fetchpriority')).toBe('high');
  for(const width of [320,360,390,768,1024,1440]){await page.setViewportSize({width,height:900});expect(await overflows(page)).toBe(false);}
});

test('reduced motion keeps screens visible without an entrance animation',async({page})=>{
  await page.emulateMedia({reducedMotion:'reduce'});await page.getByRole('tab',{name:'Files',exact:true}).click();
  await expect(page.locator('#panel-files')).toBeVisible();
  expect(await page.locator('#panel-files').evaluate(element=>getComputedStyle(element).animationName)).toBe('none');
});

test('own storage links to plans and keeps the operator-confirmed billing facts',async({page})=>{
  await expect(page.locator('#own-cloud')).toContainText('Keep originals in your Backblaze B2 account. We run the app.');
  await expect(page.locator('#own-cloud')).toContainText('US$30/year plus B2 charges');
  await expect(page.locator('#own-cloud')).toContainText('Your free 10 GB remains available alongside it.');
  await expect(page.getByRole('link',{name:'Connect your storage',exact:true})).toHaveAttribute('href','/pricing/#byo');
  await page.getByRole('link',{name:'Explore plans',exact:true}).click();await expect(page).toHaveURL(/\/pricing\/#compare$/);
  for(const plan of ['My storage','Plus','Family'])await expect(page.getByRole('link',{name:'Choose '+plan,exact:true}).first()).toHaveAttribute('href','https://app.openbacky.com/billing');
  await expect(page.locator('.room-comparison-heading')).toContainText('10 GB free forever.');
});

test('FAQ keeps free-forever and export answers',async({page})=>{
  await page.getByText('Really free forever?',{exact:true}).click();await expect(page.getByText('Your 10 GB of managed storage is free forever, including after beta.',{exact:false})).toBeVisible();
  await page.getByText('Can I export my library?',{exact:true}).click();await expect(page.getByText('A single archive export of your entire library is not available yet.')).toBeVisible();
});

test.describe('without JavaScript',()=>{
  test.use({javaScriptEnabled:false,viewport:{width:390,height:844}});
  test('screens switch through links, and signup and disclosures still work',async({page})=>{
    await expect(page.locator('#tab-photos')).toHaveAttribute('href','#panel-photos');
    await expect(page.locator('#panel-photos')).toBeVisible();await expect(page.locator('#panel-sharing')).toBeHidden();
    await page.locator('#tab-sharing').click();
    await expect(page.locator('#panel-sharing')).toBeVisible();await expect(page.locator('#panel-photos')).toBeHidden();
    await expect(page.locator('.hero-start')).toHaveAttribute('href','https://app.openbacky.com');
    await page.getByText('Really free forever?',{exact:true}).click();await expect(page.getByText('free forever, including after beta.',{exact:false})).toBeVisible();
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
    await page.locator('#own-cloud').evaluate(section=>scrollTo(0,(section as HTMLElement).offsetTop));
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
    await page.locator('#own-cloud').evaluate(section=>scrollTo(0,(section as HTMLElement).offsetTop));
    await page.getByRole('button',{name:'Analytics choices'}).click();
    await expect(page.getByRole('button',{name:'Allow analytics'})).toBeDisabled();
    // Collapsed, the bar still says why Allow is unavailable.
    await expect(page.locator('.analytics-status')).toHaveText('Your browser’s privacy preference keeps analytics off.');await expect(page.locator('.analytics-status')).toBeVisible();
  });
});
