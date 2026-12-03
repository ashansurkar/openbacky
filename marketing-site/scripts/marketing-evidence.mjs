// Local evidence only: `node marketing-site/scripts/marketing-evidence.mjs <label>` writes factory/evidence/marketing-harbour/<label>/.
// Needs the marketing preview on 8276 (`MARKETING_PORT=8276 bun scripts/marketing-preview.ts`), which also prepares .alchemy/marketing-assets.
import {chromium} from '@playwright/test';
import {readFile,mkdir} from 'node:fs/promises';
import {resolve,extname} from 'node:path';
const label=process.argv[2],out=resolve('factory/evidence/marketing-harbour',label),local=process.argv[3]||'http://127.0.0.1:8276';
await mkdir(out,{recursive:true});
const browser=await chromium.launch();
const types={'.html':'text/html','.css':'text/css','.js':'text/javascript','.png':'image/png','.jpg':'image/jpeg','.webp':'image/webp','.avif':'image/avif','.svg':'image/svg+xml','.woff2':'font/woff2','.ico':'image/x-icon'};
const report=[];
for(const [w,h] of [[390,844],[1440,900]]){
  const ctx=await browser.newContext({viewport:{width:w,height:h},deviceScaleFactor:w<500?3:1,reducedMotion:'reduce'});
  const page=await ctx.newPage();const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto(local);await page.evaluate(()=>document.fonts.ready);await page.waitForLoadState('networkidle');
  await page.screenshot({path:`${out}/home-${w}.png`});
  // Scroll once so lazy app screens load before the full-page capture.
  await page.evaluate(async()=>{for(let y=0;y<document.body.scrollHeight;y+=innerHeight/2){scrollTo(0,y);await new Promise(r=>setTimeout(r,60));}scrollTo(0,0);});
  await page.waitForLoadState('networkidle');await page.waitForTimeout(300);
  await page.screenshot({path:`${out}/home-${w}-full.png`,fullPage:true});
  await page.goto(local+'/pricing/');await page.evaluate(()=>document.fonts.ready);await page.screenshot({path:`${out}/pricing-${w}-full.png`,fullPage:true});
  // Consent: serve the built site on the real origin so the shared banner mounts; never contact PostHog.
  const real=await ctx.newPage();
  await real.route('**/*',async route=>{const url=new URL(route.request().url());
    if(url.origin!=='https://openbacky.com')return route.abort();
    let p=url.pathname;if(p.endsWith('/'))p+='index.html';
    try{await route.fulfill({body:await readFile(resolve('.alchemy/marketing-assets'+p)),contentType:types[extname(p)]||'application/octet-stream'});}catch{await route.fulfill({status:404,body:'x'});}});
  await real.goto('https://openbacky.com/');await real.evaluate(()=>document.fonts.ready);await real.waitForTimeout(800);
  await real.screenshot({path:`${out}/consent-${w}.png`});
  const overlap=await real.evaluate(()=>{const bar=document.querySelector('.analytics-panel:not([hidden])')||document.querySelector('.analytics-choice');if(!bar)return 'no banner';if(getComputedStyle(document.querySelector('.analytics-choice')).visibility==='hidden')return 'banner waits below the hero';const b=bar.getBoundingClientRect();
    return [...document.querySelectorAll('h1,.hero-actions a,.archive-start,.hero-stage .phone,.screen-tabs,.archive-tabs')].filter(e=>{const r=e.getBoundingClientRect();return r.width&&r.bottom>0&&r.top<innerHeight;}).map(e=>{const r=e.getBoundingClientRect();const hit=!(r.right<=b.left||r.left>=b.right||r.bottom<=b.top||r.top>=b.bottom);return (e.className||e.tagName)+':'+(hit?'COVERED':'clear');});});
  const state=()=>real.evaluate(()=>{const c=document.querySelector('.analytics-choice'),p=document.querySelector('.analytics-panel');return c?{visibility:getComputedStyle(c).visibility,open:!p.hidden,height:Math.round(p.getBoundingClientRect().height),bottom:Math.round(innerHeight-p.getBoundingClientRect().bottom)}:null;});
  const first=await state();
  // Past the hero the bar appears; capture it over the first section.
  await real.evaluate(()=>scrollTo(0,document.querySelector('#own-cloud')?.offsetTop??600));await real.waitForTimeout(700);
  await real.screenshot({path:`${out}/consent-${w}-scrolled.png`});
  const later=await state();
  await real.getByRole('button',{name:'Analytics details'}).click().catch(()=>{});await real.waitForTimeout(300);
  await real.screenshot({path:`${out}/consent-${w}-expanded.png`});
  await real.getByRole('button',{name:'Analytics details'}).click().catch(()=>{});
  // Pages without a hero show the bar on load.
  await real.goto('https://openbacky.com/privacy/');await real.waitForTimeout(700);await real.screenshot({path:`${out}/consent-${w}-privacy.png`});
  report.push(`${w}: errors=${JSON.stringify(errors)} consent=${JSON.stringify(overlap)} atLoad=${JSON.stringify(first)} pastHero=${JSON.stringify(later)}`);
  await ctx.close();
}
await browser.close();console.log(report.join('\n'));
