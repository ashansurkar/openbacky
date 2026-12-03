// Real app captures for openbacky.com, from the static preview's fictional sample data (no account, no network).
// The site shows Dark ink and coral in its dark scheme and light Ink and coral in its light scheme.
// From the repository root: bun run preview:build && node marketing-site/scripts/capture-app.mjs
import {chromium} from '@playwright/test';
import sharp from 'sharp';
import {mkdir} from 'node:fs/promises';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';

const preview=pathToFileURL(resolve('.preview/index.html')).href,out=resolve('marketing-site/assets/app');
await mkdir(out,{recursive:true});
const shots=[
  {name:'phone-photos',route:'/library',viewport:{width:390,height:844},scale:2,width:600},
  {name:'phone-album',route:'album',viewport:{width:390,height:844},scale:2,width:600},
  {name:'desk-photos',route:'/library',viewport:{width:1440,height:900},scale:1,width:1400},
];
const browser=await chromium.launch();
try{
  for(const [scheme,theme] of [['ink','ink'],['light','coral']]){
    for(const shot of shots){
      const context=await browser.newContext({viewport:shot.viewport,deviceScaleFactor:shot.scale,serviceWorkers:'block',isMobile:shot.viewport.width<500,hasTouch:shot.viewport.width<500});
      await context.addInitScript(id=>{try{localStorage.setItem('openbacky.theme',id)}catch{}},theme);
      const page=await context.newPage();
      let route=shot.route;
      if(route==='album'){await page.goto(preview+'?controls=hide#/albums');await page.waitForTimeout(600);route=await page.evaluate(()=>window.__openbackyPreview.routes.find(entry=>entry[0]==='Album detail')[1]);}
      await page.goto(`${preview}?controls=hide#${route}`);await page.waitForTimeout(1500);
      const png=await page.screenshot();
      await sharp(png).resize({width:shot.width}).jpeg({quality:74,mozjpeg:true}).toFile(resolve(out,`${scheme}-${shot.name}.jpg`));
      await context.close();
    }
  }
}finally{await browser.close();}
console.log('captured app screens into marketing-site/assets/app');
