import {chromium,expect} from '@playwright/test';
import {mkdir} from 'node:fs/promises';
import {join,resolve} from 'node:path';

// Captures the real app for openbacky.com from the static preview (`bun run preview:build`): fictional data, no network,
// no accounts. A variant of store-assets/play-2026-11-harbour/capture.mjs at a full 390×844 phone. Run from the worktree root,
// then `bun marketing-site/scripts/encode-app.ts` to write the AVIF, WebP and JPEG copies the site serves.
const output=resolve('store-assets/marketing-2026-11'),preview='file://'+resolve('.preview/index.html');
await mkdir(output,{recursive:true});
const browser=await chromium.launch();
const context=await browser.newContext({viewport:{width:390,height:844},deviceScaleFactor:2,reducedMotion:'reduce',serviceWorkers:'block'});
const page=await context.newPage(),errors=[];
page.on('pageerror',error=>errors.push(error.message));
const open=async(query,route)=>{await page.goto(`${preview}?controls=hide&phone=1${query}#${route}`);await page.evaluate(()=>document.fonts.ready);await page.waitForTimeout(1200);};
const ready=async()=>{await page.waitForFunction(()=>[...document.querySelectorAll('main img, header img')].every(img=>img.complete&&img.naturalWidth>0));await page.waitForTimeout(400);};
async function capture(name){await ready();await page.mouse.move(150,158);await page.waitForTimeout(300);await expect(page.getByRole('button',{name:/^Transfers: (Needs attention|\d+ failed)/})).toHaveCount(0);expect(errors).toEqual([]);await page.screenshot({path:join(output,name+'.png'),animations:'disabled'});console.log('Captured '+name);}
try{
 // The album cover hero with the option B icon row and its two contributors.
 await open('','/albums');await page.getByRole('button',{name:'Open album Summer together'}).click();
 await expect(page.getByText('2 people can add')).toBeVisible();await page.waitForTimeout(1200);await capture('album');
 // Photos from the top: the arched header, chips and the first month.
 await open('','/library');await expect(page.getByRole('button',{name:'Preview Beach afternoon.jpg'})).toBeVisible();
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);await capture('photos');
 // The album share sheet: Jamie manages, Sam contributes, an email guest views until a date, and a quick link is active.
 await open('','/albums');await page.getByRole('button',{name:'Open album Family favourites'}).click();await page.getByRole('button',{name:/^Share/}).first().click();
 for(const [person,role] of [['jamie','Manage'],['sam','Contribute'],['robin.lee@example.test','View']])await expect(page.getByRole('button',{name:'Edit access for '+person})).toHaveText(role);
 await page.getByText('People with access').first().evaluate(heading=>{const body=heading.closest('.shell-sheet-body');body.scrollTop+=heading.getBoundingClientRect().top-body.getBoundingClientRect().top-12;});await page.waitForTimeout(600);
 for(const way of ['Household','People','Link'])await expect(page.getByRole('dialog').getByText(way,{exact:true})).toBeInViewport();
 await expect(page.getByText(/^View · Until .* · Downloads off$/)).toBeInViewport();await capture('sharing');
 // Storage locations: the included openBacky storage beside a connected Backblaze B2 bucket (fictional "Family cloud").
 await open('','/storage');await expect(page.getByText('Connected',{exact:true})).toBeVisible();await expect(page.getByText('Family cloud')).toBeVisible();
 await page.getByRole('heading',{name:'Storage locations'}).evaluate(heading=>scrollBy(0,heading.getBoundingClientRect().top-112));await page.waitForTimeout(600);await capture('own-cloud');
 // Files with two folders pinned through the app's own folder settings.
 await open('','/library?mode=files');
 for(const folder of ['Documents','Family archive']){await page.getByRole('button',{name:'Folder settings for '+folder}).click();await page.getByRole('button',{name:/^Pin/}).first().click();await page.waitForTimeout(600);if(await page.getByRole('dialog').isVisible())await page.keyboard.press('Escape');await page.waitForTimeout(400);}
 await page.locator('.toast button, [role=status] button').first().click().catch(()=>{});await page.evaluate(()=>{document.activeElement?.blur();for(const el of document.querySelectorAll('main *'))if(el.scrollLeft)el.scrollLeft=0;});await page.waitForTimeout(800);await capture('files');
 // The same folder's settings: Pin and the owner's Keep out of Photos switch.
 await page.getByRole('button',{name:'Folder settings for Family archive'}).last().click();await expect(page.getByRole('switch')).toBeVisible();await page.waitForTimeout(800);await capture('folder-settings');
 await open('&backup=uploading','/device-backup');await expect(page.getByRole('button',{name:/^Transfers: Backing up/})).toBeVisible();await capture('backup');
 expect(errors).toEqual([]);
}finally{await browser.close();}
