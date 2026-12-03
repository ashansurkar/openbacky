// Wordmark images in the Harbour Night style (user decision 2026-12-03): ink Backy beside "openBacky" in Archivo
// with the B in coral, on the Dark ink shell. Rendered in Chromium with the self-hosted Archivo, so no system font is needed.
//   static/icons/brand/logo-horizontal-dark.png   1200×300, transparent: the email header logo
//   static/icons/brand/social-card-1200x630.png   the app's link preview
//   marketing-site/assets/og-image.png            openbacky.com's link preview
// Image copy carries no numbers (allowances, prices, counts), so a product change never forces a redraw.
// Run after scripts/build-ink-backy.ts: bun scripts/build-ink-lockups.ts
import {chromium} from '@playwright/test';
import {readFile,mkdir} from 'node:fs/promises';
import {join} from 'node:path';

const root=join(import.meta.dir,'..');
const data=async(path:string,type:string)=>`data:${type};base64,${(await readFile(join(root,path))).toString('base64')}`;
const font=await data('static/fonts/archivo-latin-standard-normal.woff2','font/woff2');
const whale=await data('static/icons/brand/whale-ink-512.png','image/png');
const beach=await data('marketing-site/assets/family-beach.jpg','image/jpeg');
const base=`@font-face{font-family:Archivo;src:url(${font}) format('woff2');font-weight:100 900;font-stretch:62% 125%}
*{box-sizing:border-box;margin:0}body{font-family:Archivo,sans-serif;-webkit-font-smoothing:antialiased}
.lock{display:flex;align-items:center;gap:.28em;color:#f1eeea;font-weight:750;font-stretch:110%;letter-spacing:-.02em;line-height:1}
.lock img{height:1.25em;width:auto}.lock b{color:#ff8566;font-weight:inherit}`;
const lockup='<span class="lock"><img src="'+whale+'" alt=""><span>open<b>B</b>acky</span></span>';
const pages:{path:string;width:number;height:number;transparent?:boolean;html:string}[]=[
  {path:'static/icons/brand/logo-horizontal-dark.png',width:1200,height:300,transparent:true,
   html:`<style>${base}body{width:1200px;height:300px;display:grid;place-items:center;background:transparent}.lock{font-size:132px}</style>${lockup}`},
  {path:'static/icons/brand/social-card-1200x630.png',width:1200,height:630,
   html:`<style>${base}body{width:1200px;height:630px;display:grid;place-items:center;background:radial-gradient(70% 60% at 80% 110%,rgba(255,133,102,.28),transparent 70%),linear-gradient(165deg,#141923,#0e1016 60%,#161b25)}.lock{font-size:118px}</style>${lockup}`},
  {path:'marketing-site/assets/og-image.png',width:1200,height:630,
   html:`<style>${base}body{width:1200px;height:630px;position:relative;overflow:hidden;color:#f1eeea;background:radial-gradient(60% 70% at 85% 25%,rgba(255,133,102,.16),transparent 70%),linear-gradient(170deg,#10131a,#0e1016 55%,#161b25)}
.lock{position:absolute;left:72px;top:64px;font-size:40px}
h1{position:absolute;left:72px;top:170px;font-size:92px;line-height:.98;font-weight:800;font-stretch:116%;letter-spacing:-.035em}h1 span{display:block}h1 .c{color:#ff8566}
p{position:absolute;left:74px;bottom:64px;font-size:24px;color:#c9ccd3}
.print{position:absolute;right:86px;top:96px;width:300px;padding:12px 12px 18px;border-radius:8px;background:#1c2029;border:1px solid #2c313c;transform:rotate(5deg);box-shadow:0 40px 80px rgba(0,0,0,.5)}
.print i{display:block;aspect-ratio:4/5;border-radius:4px;background:url(${beach}) 55% 50%/cover}
.tag{position:absolute;right:62px;top:122px;padding:10px 16px;border-radius:999px;background:#ff8566;color:#1a0b06;font-weight:700;font-size:20px;transform:rotate(-3deg)}
.tide{position:absolute;left:0;right:0;bottom:0;height:120px;background:repeating-linear-gradient(180deg,transparent 0 22px,rgba(241,238,234,.05) 22px 23px)}</style>
<div class="tide"></div>${lockup}<h1><span>Your photos.</span><span>Your own</span><span class="c">cloud.</span></h1><p>Photo and file backup, hosted for you</p><div class="print"><i></i></div><span class="tag">✓ Backed up</span>`},
];
const browser=await chromium.launch();
try{
  for(const item of pages){
    const page=await browser.newPage({viewport:{width:item.width,height:item.height},deviceScaleFactor:1});
    await page.setContent(`<!doctype html><html><head><meta charset="utf-8"></head><body>${item.html}</body></html>`);
    await page.evaluate(()=>document.fonts.ready);
    await mkdir(join(root,item.path,'..'),{recursive:true});
    await page.screenshot({path:join(root,item.path),omitBackground:!!item.transparent,clip:{x:0,y:0,width:item.width,height:item.height}});
    await page.close();
  }
}finally{await browser.close();}
console.log('lockups written');
