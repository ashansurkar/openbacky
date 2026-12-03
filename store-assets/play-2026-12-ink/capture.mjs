import {chromium,expect} from '@playwright/test';
import {mkdir} from 'node:fs/promises';
import {join,resolve} from 'node:path';

// Captures the app in Dark ink and coral (the fifth colour theme, 2026-12-03) from the static preview
// (`bun run preview:build`): fictional data, no network, no accounts.
// Phone size with the simulated Android shell so the Backup tab shows. Run from the worktree root.
const output=resolve('store-assets/play-2026-12-ink/demo'),preview='file://'+resolve('.preview/index.html');
await mkdir(output,{recursive:true});
const browser=await chromium.launch();
const context=await browser.newContext({viewport:{width:390,height:700},deviceScaleFactor:3,reducedMotion:'reduce',serviceWorkers:'block'});
// The theme is stored on the device, so set it before the app starts.
await context.addInitScript(()=>{try{localStorage.setItem('openbacky.theme','ink')}catch{}});
const page=await context.newPage(),errors=[];
page.on('pageerror',error=>errors.push(error.message));
const open=async(query,route)=>{await page.goto(`${preview}?controls=hide&phone=1${query}#${route}`);await page.evaluate(()=>document.fonts.ready);await page.waitForTimeout(1200);expect(await page.evaluate(()=>document.documentElement.dataset.theme)).toBe('ink');};
const ready=async()=>{await page.waitForFunction(()=>[...document.querySelectorAll('main img, header img')].every(img=>img.complete&&img.naturalWidth>0));await page.waitForTimeout(400);};
async function capture(name,settled=true){if(settled)await ready();await expect(page.getByRole('button',{name:/^Transfers: (Needs attention|\d+ failed)/})).toHaveCount(0);expect(errors).toEqual([]);await page.screenshot({path:join(output,name+'.png'),animations:'disabled'});console.log('Captured '+name);}
try{
 // Storage locations: the included openBacky storage beside a connected Backblaze B2 bucket (fictional "Family cloud").
 // The Android app never sells plans, so no purchase control may be in frame.
 await open('','/storage');await expect(page.getByText('Connected',{exact:true})).toBeVisible();await expect(page.getByText('Family cloud')).toBeVisible();
 await page.getByRole('heading',{name:'Storage locations'}).evaluate(heading=>scrollBy(0,heading.getBoundingClientRect().top-112));await page.waitForTimeout(600);
 await expect(page.getByRole('button',{name:/Get more room|Upgrade|Buy/})).toHaveCount(0);expect(await page.locator('main').innerText()).not.toMatch(/[$€£]/);await capture('own-cloud');
 // The album share sheet: Jamie manages, Sam adds, an email guest views until a date, and a quick link is active.
 await open('','/albums');await page.getByRole('button',{name:'Open album Family favourites'}).click();await page.getByRole('button',{name:/^Share/}).first().click();
 for(const role of ['Manage','Contribute','View'])await expect(page.getByRole('button',{name:'Edit access for '+{Manage:'jamie',Contribute:'sam',View:'robin.lee@example.test'}[role]})).toHaveText(role);
 await page.getByText('People with access').first().evaluate(heading=>{const body=heading.closest('.shell-sheet-body');body.scrollTop+=heading.getBoundingClientRect().top-body.getBoundingClientRect().top-12;});await page.waitForTimeout(600);
 for(const way of ['Household','People','Link'])await expect(page.getByRole('dialog').getByText(way,{exact:true})).toBeInViewport();
 await expect(page.getByText(/^View · Until .* · Downloads off$/)).toBeInViewport();await expect(page.getByText('Quick link')).toBeInViewport();await capture('sharing');
 // Photos mid-scroll, so the scroll rail shows its month bubble beside the grid.
 await open('','/library');await expect(page.getByRole('button',{name:'Preview Beach afternoon.jpg'})).toBeVisible();
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);await ready();
 await page.mouse.move(200,420);await page.mouse.wheel(0,260);await expect(page.locator('.rail-bubble')).toBeVisible();await page.waitForTimeout(250);await capture('photos',false);
 // The viewer on a 4032px photo, so the Original pill shows beside details.
 await open('','/library');await page.getByRole('button',{name:'Preview Beach afternoon.jpg'}).click();await expect(page.getByRole('dialog')).toBeVisible();
 await expect(page.locator('.viewer-original')).toBeVisible();await page.waitForTimeout(800);await capture('viewer');
 // The album cover hero with the option B icon row and its two contributors.
 await open('','/albums');await page.getByRole('button',{name:'Open album Summer together'}).click();
 await expect(page.getByText('2 people can add')).toBeVisible();await page.waitForTimeout(1200);await capture('album');
 // Files with two folders pinned through the app's own folder settings.
 await open('','/library?mode=files');
 for(const folder of ['Documents','Family archive']){await page.getByRole('button',{name:'Folder settings for '+folder}).click();await page.getByRole('button',{name:/^Pin/}).first().click();await page.waitForTimeout(600);if(await page.getByRole('dialog').isVisible())await page.keyboard.press('Escape');await page.waitForTimeout(400);}
 await expect(page.getByText('Pinned',{exact:false}).first()).toBeVisible();
 // Let the Pinned toast go, drop the focus ring and show the pinned row from its start.
 await page.locator('.toast button, [role=status] button').first().click().catch(()=>{});await page.evaluate(()=>{document.activeElement?.blur();for(const el of document.querySelectorAll('main *'))if(el.scrollLeft)el.scrollLeft=0;});await page.waitForTimeout(800);await capture('files');
 await open('&backup=uploading','/device-backup');await expect(page.getByRole('button',{name:/^Transfers: Backing up/})).toBeVisible();await capture('backup');
 // You > Appearance > Colour: five themes, with Dark ink and coral chosen and fully in view.
 await open('','/you');const themes=page.getByRole('radiogroup',{name:/Colour/i});await themes.scrollIntoViewIfNeeded();
 await expect(themes.getByRole('radio')).toHaveCount(5);await expect(themes.getByRole('radio',{name:'Dark ink and coral',exact:true})).toBeChecked();
 await page.locator('[data-theme-option=ink]').evaluate(option=>scrollBy(0,option.getBoundingClientRect().bottom-(innerHeight-118)));await page.waitForTimeout(600);
 await expect(page.locator('[data-theme-option=ink]')).toBeInViewport({ratio:1});await capture('themes');
 expect(errors).toEqual([]);
}finally{await browser.close();}
