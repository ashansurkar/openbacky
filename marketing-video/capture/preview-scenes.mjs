// Records the scenes the self-hosted server cannot stage: phone backup (simulated Android shell),
// storage locations with the fictional "Family cloud" B2 bucket, and the album share sheet with an
// expiring guest. Uses the static visual preview: fictional data, no network, no accounts.
//   bun run preview:build && bun marketing-video/capture/preview-scenes.mjs
import {chromium,expect} from '@playwright/test';
import {join,resolve} from 'node:path';
import {phoneContext,recorder,root,out} from './lib.mjs';

const only=process.argv.slice(2),want=name=>!only.length||only.includes(name);
const preview='file://'+resolve(root,'..','.preview/index.html');
const browser=await chromium.launch();
const pause=ms=>new Promise(done=>setTimeout(done,ms));
try{
 const context=await phoneContext(browser);
 const page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
 const rec=await recorder(context,page);
 const open=async(query,route)=>{await page.goto(`${preview}?controls=hide&phone=1${query}#${route}`);await page.evaluate(()=>document.fonts.ready);await page.waitForFunction(()=>[...document.querySelectorAll('main img, header img')].every(img=>img.complete&&img.naturalWidth>0));await pause(1200);};

 if(want('backup')){
  await open('&backup=uploading','/device-backup');
  await expect(page.getByRole('button',{name:/^Transfers: Backing up/})).toBeVisible();
  await rec.start();await pause(9000);await rec.stop('backup');
 }
 if(want('storage')){
  await open('','/storage');await expect(page.getByText('Family cloud')).toBeVisible();
  await expect(page.getByRole('button',{name:/Get more room|Upgrade|Buy/})).toHaveCount(0);
  expect(await page.locator('main').innerText()).not.toMatch(/[$€£]/);
  await rec.start();await pause(900);
  const heading=page.getByRole('heading',{name:'Storage locations'});
  const distance=await heading.evaluate(h=>h.getBoundingClientRect().top-112);
  for(let i=0;i<10;i++){await page.mouse.wheel(0,distance/10);await pause(70);}
  await pause(3600);await rec.stop('storage');
 }
 if(want('sharing')){
  await open('','/albums');
  await rec.start();await pause(900);
  await page.getByRole('button',{name:'Open album Family favourites'}).click();await pause(1500);
  await page.getByRole('button',{name:/^Share/}).first().click();await pause(1400);
  const body=page.locator('.shell-sheet-body').first();
  for(let i=0;i<3;i++){await body.evaluate(el=>el.scrollBy(0,40));await pause(90);}
  await pause(3200);await rec.stop('sharing');
 }
 if(errors.length)console.log('page errors',errors);
}finally{await browser.close();}
