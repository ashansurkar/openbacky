import {chromium,expect} from '@playwright/test';
import {mkdir} from 'node:fs/promises';
import {join,resolve} from 'node:path';

// Captures the real app from the static preview (`bun run preview:build`): fictional data, no network, no accounts.
// Phone size with the simulated Android shell so the Backup tab shows. Run from the worktree root.
const output=resolve('store-assets/play-2026-11/demo'),preview='file://'+resolve('.preview/index.html');
await mkdir(output,{recursive:true});
const browser=await chromium.launch();
const context=await browser.newContext({viewport:{width:390,height:700},deviceScaleFactor:3,reducedMotion:'reduce',serviceWorkers:'block'});
const page=await context.newPage(),errors=[];
page.on('pageerror',error=>errors.push(error.message));
const open=async(query,route)=>{await page.goto(`${preview}?controls=hide&phone=1${query}#${route}`);await page.evaluate(()=>document.fonts.ready);await page.waitForTimeout(1200);};
const ready=async()=>{await page.waitForFunction(()=>[...document.querySelectorAll('main img')].every(img=>img.complete&&img.naturalWidth>0));await page.waitForTimeout(400);};
async function capture(name){await ready();await expect(page.getByRole('button',{name:/^Transfers: (Needs attention|\d+ failed)/})).toHaveCount(0);await page.screenshot({path:join(output,name+'.png'),animations:'disabled'});console.log('Captured '+name);}
try{
 await open('','/library');await expect(page.getByRole('button',{name:'Preview Summer together.jpg'})).toBeVisible();
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);await capture('photos');
 await page.getByRole('button',{name:'Preview Summer together.jpg'}).click();await expect(page.getByRole('dialog')).toBeVisible();await page.waitForTimeout(800);await capture('viewer');
 // Albums with sharing: the album page, and Photos' selection share sheet, which leads with New shared album.
 await open('','/albums');await page.getByRole('button',{name:'Open album Summer together'}).click();await page.waitForTimeout(1200);await capture('album');
 await open('','/library');await page.getByRole('button',{name:'Select',exact:true}).click();
 for(const name of ['Summer together.jpg','Beach afternoon.jpg','Harbour walk.jpg'])await page.getByRole('button',{name:'Select '+name,exact:true}).click();
 await page.getByRole('button',{name:'Share',exact:true}).click();await expect(page.getByText('New shared album').first()).toBeVisible();await page.waitForTimeout(800);await capture('selection-share');
 await open('','/library?mode=files');
 for(const folder of ['Documents','Family archive']){await page.getByRole('button',{name:'Folder settings for '+folder}).click();await page.getByRole('button',{name:/^Pin/}).first().click();await page.waitForTimeout(600);if(await page.getByRole('dialog').isVisible())await page.keyboard.press('Escape');await page.waitForTimeout(400);}
 await expect(page.getByText('Pinned',{exact:false}).first()).toBeVisible();
 // Let the Pinned toast go, drop the focus ring and show the pinned row from its start.
 await page.locator('.toast button, [role=status] button').first().click().catch(()=>{});await page.evaluate(()=>{document.activeElement?.blur();for(const el of document.querySelectorAll('main *'))if(el.scrollLeft)el.scrollLeft=0;});await page.waitForTimeout(800);await capture('files');
 await open('&backup=uploading','/device-backup');await expect(page.getByRole('button',{name:/^Transfers: Backing up/})).toBeVisible();await capture('backup');
 expect(errors).toEqual([]);
}finally{await browser.close();}
