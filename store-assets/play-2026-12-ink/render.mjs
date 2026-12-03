import {chromium} from '@playwright/test';
import sharp from 'sharp';
import {createHash} from 'node:crypto';
import {copyFile,mkdtemp,readFile,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';

// Composes the Play listing pack around the captures in demo/ (run capture.mjs first): eight 1080 × 1920
// phone screenshots, the 1024 × 500 feature graphic, the 512 × 512 icon, a contact sheet and manifest.json.
// Harbour Night (2026-12-03): Dark ink and coral, ink Backy beside the coral-B wordmark, the arched shell with
// tide lines. Frames are HTML rendered in Chromium so type is the app's self-hosted Archivo.
// Image copy carries no numbers (counts, sizes, prices or positions in the set), so a change to the app
// or the listing never forces every image to be redrawn (user decision 2026-12-03).
const dir=import.meta.dirname,root=resolve(dir,'../..');
const url=path=>'file://'+join(root,path),shot=name=>'file://'+join(dir,'demo',name+'.png');
const cards=[
 {file:'01-own-cloud',shot:'own-cloud',tag:'Bring your own storage',lines:['Your photos.','Your own cloud.'],sub:'Keep originals in your Backblaze B2 account. We run the app.'},
 {file:'02-sharing',shot:'sharing',tag:'Fully featured sharing',lines:['Share it','your way.'],sub:'Albums, folders or files. Choose who can view, add or manage, and for how long.'},
 {file:'03-photos',shot:'photos',tag:'A home for your memories',lines:['Every memory.','One home.'],sub:'Photos, videos and files, together in your private library.'},
 {file:'04-albums',shot:'album',tag:'Make more of your moments',lines:['Good moments.','Better together.'],sub:'Albums the people you choose can see and add to.'},
 {file:'05-files',shot:'files',tag:'The useful things, too',lines:['Your files.','Close at hand.'],sub:'Folders for paperwork and plans. Pin the ones you open most.'},
 {file:'06-backup',shot:'backup',tag:'Back up your phone',lines:['Your phone.','Backed up.'],sub:'Automatic backup on Android. See each photo arrive safely.'},
 {file:'07-viewer',shot:'viewer',tag:'Enjoy every detail',lines:['Every detail.','Every original.'],sub:'Enjoy your photos and favourites. Open the original with one tap.'},
 {file:'08-themes',shot:'themes',tag:'Make it yours',lines:['Your colours.','Your way.'],sub:'Choose your colours, including Dark ink and coral.'},
];
const esc=value=>value.replaceAll('&','&amp;').replaceAll('<','&lt;');
const font=`@font-face{font-family:Archivo;src:url('${url('static/fonts/archivo-latin-standard-normal.woff2')}') format('woff2');font-weight:100 900;font-stretch:62% 125%}
*{box-sizing:border-box;margin:0}body{position:relative;overflow:hidden;font-family:Archivo,sans-serif;color:#f1eeea;-webkit-font-smoothing:antialiased}
.lock{display:flex;align-items:center;gap:16px;font-weight:750;font-stretch:110%;letter-spacing:-.025em}.lock img{object-fit:contain}.lock b{color:#ff8566;font-weight:inherit}
.kicker{display:flex;align-items:center;gap:14px;font:600 24px/1 'SF Mono',SFMono-Regular,Menlo,monospace;letter-spacing:.14em;text-transform:uppercase;color:#ff8566}
.kicker::before{content:'';width:26px;height:13px;border:2.4px solid currentColor;border-bottom:0;border-radius:26px 26px 0 0}`;
const lock=(size,whale)=>`<div class="lock" style="font-size:${size}px"><img src="${url('static/icons/brand/whale-ink-512.png')}" alt="" style="width:${whale}px;height:${whale}px"><span>open<b>B</b>acky</span></div>`;
// Sine tide lines whose wavelengths divide the width, as on openbacky.com.
const tides=(width,height,rows)=>`<svg width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" style="position:absolute;left:0;bottom:0">${rows.map(([y,amp,len,phase,opacity,coral])=>{let d=`M0,${y}`;for(let x=0;x<=width;x+=8)d+=` L${x},${(y+Math.sin(x/len*Math.PI*2+phase)*amp).toFixed(1)}`;return `<path d="${d}" fill="none" stroke="${coral?'#ff8566':'#f1eeea'}" stroke-opacity="${opacity}" stroke-width="${coral?2.4:1.8}"/>`}).join('')}</svg>`;
const frame=(card,index)=>{
 const arc=`<svg width="1080" height="160" viewBox="0 0 1080 160" style="position:absolute;left:0;top:620"><path d="M0,0 A540,140 0 0 0 1080,0" fill="none" stroke="#ff8566" stroke-width="5" pathLength="1" stroke-opacity=".7" stroke-linecap="round"/></svg>`;
 return `<!doctype html><html><head><meta charset="utf-8"><style>${font}
html,body{width:1080px;height:1920px}body{background:radial-gradient(70% 40% at 80% 100%,rgba(255,133,102,.16),transparent 70%),#0e1016}
.band{position:absolute;inset:0 0 auto;height:760px;background:radial-gradient(60% 70% at 90% 10%,rgba(255,133,102,.10),transparent 70%),linear-gradient(170deg,#1a2030,#161b25);border-radius:0 0 50% 50%/0 0 140px 140px}
.brand{position:absolute;left:76px;top:58px}
.tag{position:absolute;left:80px;top:196px}
h1{position:absolute;left:76px;top:244px;font-size:86px;line-height:1.02;font-weight:800;font-stretch:116%;letter-spacing:-.035em}h1 span{display:block}h1 span+span{color:#ff8566}
p{position:absolute;left:80px;top:452px;width:930px;font-size:32px;line-height:1.35;color:#a7adb8}
.phone{position:absolute;left:146px;top:580px;padding:14px;background:#07080b;border:2px solid #2c313c;border-radius:64px;box-shadow:0 50px 100px rgba(0,0,0,.55)}
.phone img{display:block;width:760px;border-radius:50px}
</style></head><body>${tides(1080,520,[[300,10,540,0,.06],[350,14,360,1,.05],[400,9,270,2,.07],[455,12,540,3,.05]])}<div class="band"></div>${arc}
<div class="brand">${lock(46,84)}</div>
<div class="tag kicker">${esc(card.tag)}</div><h1>${card.lines.map(line=>`<span>${esc(line)}</span>`).join('')}</h1><p>${esc(card.sub)}</p>
<div class="phone"><img src="${shot(card.shot)}" alt=""></div></body></html>`;
};
// Feature graphic: openbacky.com's hero in miniature. Every element stays at least 24px inside the canvas.
const print=(x,y,r,pos,label,tone='none')=>`<figure style="position:absolute;left:${x}px;top:${y}px;width:150px;padding:7px 7px 10px;border-radius:5px;background:#1c2029;border:1px solid #2c313c;box-shadow:0 24px 44px rgba(0,0,0,.5);transform:rotate(${r}deg)"><i style="display:block;aspect-ratio:4/5;border-radius:3px;background:url('${url('marketing-site/assets/family-beach.jpg')}') ${pos}/cover;filter:${tone}"></i><figcaption style="display:flex;justify-content:space-between;padding-top:7px;font:500 9.5px 'SF Mono',Menlo,monospace;color:#9aa0ab">${label}</figcaption></figure>`;
const feature=`<!doctype html><html><head><meta charset="utf-8"><style>${font}
html,body{width:1024px;height:500px}body{background:radial-gradient(55% 70% at 82% 105%,rgba(255,133,102,.28),transparent 70%),radial-gradient(50% 60% at 8% -10%,rgba(132,148,196,.16),transparent 65%),linear-gradient(165deg,#141923,#0e1016 60%,#161b25)}
.brand{position:absolute;left:64px;top:96px}
.kicker{position:absolute;left:68px;top:64px;font-size:15px}.kicker::before{width:18px;height:9px;border-width:1.8px}
h1{position:absolute;left:64px;top:186px;font-size:58px;line-height:1;font-weight:800;font-stretch:116%;letter-spacing:-.035em}h1 span{display:block}h1 .c{color:#ff8566}
.chip{position:absolute;left:790px;top:72px;padding:9px 14px;border-radius:999px;background:#ff8566;color:#1a0b06;font-weight:700;font-size:16px;transform:rotate(-3deg);box-shadow:0 12px 26px rgba(255,133,102,.3)}
.whale{position:absolute;left:470px;top:378px;width:86px;height:86px;object-fit:contain;transform:rotate(-3deg)}
</style></head><body>${tides(1024,140,[[60,5,256,0,.07],[84,7,341,1,.06],[104,5,205,2,.45,true],[124,8,512,3,.06]])}
<p class="kicker">Photo and file backup</p><div class="brand">${lock(50,70)}</div>
<h1><span>Your photos.</span><span>Your own <span class="c">cloud.</span></span></h1>
${print(600,92,-8,'15% 60%','Old scan<span>PDF</span>','saturate(.7) brightness(.95)')}${print(800,118,7,'85% 50%','Summer trip<span>JPG</span>')}${print(698,150,-2,'center','Beach afternoon<span>JPG</span>')}
<span class="chip">✓ Backed up</span><img class="whale" src="${url('static/icons/brand/whale-ink-512.png')}" alt=""></body></html>`;
// The frame pages hold absolute file URLs, so they stay in a temporary folder outside the repository.
const work=await mkdtemp(join(tmpdir(),'openbacky-play-')),browser=await chromium.launch();
async function render(tab,name,html,size){
 const path=join(work,name+'.html');await writeFile(path,html);await tab.setViewportSize(size);await tab.goto('file://'+path);await tab.evaluate(()=>document.fonts.ready);
 if(!await tab.evaluate(()=>document.fonts.check('800 44px Archivo')))throw Error('Archivo did not load');
 await tab.waitForFunction(()=>[...document.images].every(img=>img.complete&&img.naturalWidth>0));
 // Opaque RGB PNG, as Play requires.
 await sharp(await tab.screenshot({type:'png'})).removeAlpha().png().toFile(join(dir,name+'.png'));console.log(`${name}.png ${size.width}x${size.height}`);
}
try{
 const tab=await browser.newPage({deviceScaleFactor:1});
 for(const [index,card] of cards.entries())await render(tab,card.file,frame(card,index),{width:1080,height:1920});
 await render(tab,'feature-graphic',feature,{width:1024,height:500});
}finally{await browser.close();await rm(work,{recursive:true,force:true});}
// The launcher icon master: ink Backy on the Dark ink shell #161b25 (scripts/build-brand-assets.ts), unchanged pixels.
await copyFile(join(root,'static/icons/android/play-store-icon-512.png'),join(dir,'app-icon.png'));
// Contact sheet for review, not an upload: icon and feature graphic above the eight screenshots.
const files=['app-icon.png','feature-graphic.png',...cards.map(card=>card.file+'.png')];
const tiles=await Promise.all(cards.map(card=>sharp(join(dir,card.file+'.png')).resize(300,533).png().toBuffer()));
await sharp({create:{width:2500,height:910,channels:3,background:'#0e1016'}}).composite([
 {input:await sharp(join(dir,'app-icon.png')).resize(300,300).png().toBuffer(),left:20,top:20},
 {input:await sharp(join(dir,'feature-graphic.png')).resize(615,300).png().toBuffer(),left:340,top:20},
 ...tiles.map((input,i)=>({input,left:20+310*i,top:357}))]).removeAlpha().png().toFile(join(dir,'listing-preview.png'));
console.log('listing-preview.png 2500x910');
const assets=[];
for(const file of files){const data=await readFile(join(dir,file)),meta=await sharp(data).metadata();assets.push({file,size:[meta.width,meta.height],mode:meta.hasAlpha?'RGBA':meta.channels===3?'RGB':'other',bytes:data.length,sha256:createHash('sha256').update(data).digest('hex')});}
await writeFile(join(dir,'manifest.json'),JSON.stringify({sourceCommit:process.env.SOURCE_COMMIT||'f5ac3c4',uiCapture:'Dark ink and coral UI from the static preview with fictional sample data and the simulated Android shell; not native Android qualification',font:'Archivo (self-hosted, static/fonts)',palette:['#0E1016','#161B25','#F1EEEA','#FF8566','#A7ADB8','#07080B'],assets},null,2)+'\n');
console.log('manifest.json');
