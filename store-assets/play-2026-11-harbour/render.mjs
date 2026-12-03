import {chromium} from '@playwright/test';
import sharp from 'sharp';
import {createHash} from 'node:crypto';
import {copyFile,mkdtemp,readFile,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';

// Composes the Play listing pack around the captures in demo/ (run capture.mjs first): eight 1080 × 1920
// phone screenshots, the 1024 × 500 feature graphic, the 512 × 512 icon, a contact sheet and manifest.json.
// Frames are HTML rendered in Chromium so type is the app's self-hosted Archivo; harbour tokens from DESIGN.md.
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
 {file:'08-themes',shot:'themes',tag:'Make it yours',lines:['Your colours.','Your way.'],sub:'Pick one of four colour themes for the app on each device.'},
];
const esc=value=>value.replaceAll('&','&amp;').replaceAll('<','&lt;');
const font=`@font-face{font-family:Archivo;src:url('${url('static/fonts/archivo-latin-standard-normal.woff2')}') format('woff2');font-weight:100 900;font-stretch:62% 125%}
*{box-sizing:border-box;margin:0}body{position:relative;overflow:hidden;font-family:Archivo,sans-serif;color:#fff}`;
const whale=`<img class="whale" src="${url('static/icons/brand/whale-512.png')}" alt="">`;
const frame=(card,index)=>`<!doctype html><html><head><meta charset="utf-8"><style>${font}
html,body{width:1080px;height:1920px}body{background:#f2f6f5}
.band{position:absolute;inset:0 0 auto;height:760px;background:#0d5a55;border-radius:0 0 50% 50%/0 0 140px 140px}
.brand{position:absolute;left:76px;top:62px;display:flex;align-items:center;gap:16px;font-size:44px;font-weight:700;letter-spacing:-.035em}
.whale{width:80px;height:66px;object-fit:contain;filter:brightness(0) invert(1)}
.count{position:absolute;right:80px;top:84px;font-size:24px;font-weight:600;color:#c8e6e1}
.tag{position:absolute;left:80px;top:192px;display:flex;align-items:center;gap:14px;font-size:24px;font-weight:650;letter-spacing:.08em;text-transform:uppercase;color:#c8e6e1}
.tag::before{content:'';width:16px;height:16px;border-radius:50%;background:#ffb164}
h1{position:absolute;left:76px;top:246px;font-size:88px;line-height:1.02;font-weight:700;letter-spacing:-.035em}
p{position:absolute;left:80px;top:448px;width:930px;font-size:32px;line-height:1.35;color:#c8e6e1}
.phone{position:absolute;left:146px;top:580px;padding:14px;background:#10272a;border-radius:64px;box-shadow:0 40px 80px rgb(16 39 42 / .28)}
.phone img{display:block;width:760px;border-radius:50px}
</style></head><body><div class="band"></div>
<div class="brand">${whale}<span>openBacky</span></div><div class="count">0${index+1} / 0${cards.length}</div>
<div class="tag">${esc(card.tag)}</div><h1>${card.lines.map(esc).join('<br>')}</h1><p>${esc(card.sub)}</p>
<div class="phone"><img src="${shot(card.shot)}" alt=""></div></body></html>`;
// Feature graphic: the shell with its arched edge, the white whale and wordmark, apricot only as a mark, and
// Backy carrying files across the harbour (backy-harbour.svg in this pack: the sign-in art until 2026-12-04), whole and uncropped at half size
// against the right edge. Its first pixel column is stretched leftwards so open sky and sea separate Backy's
// tail from the shell; the clouds and sun stay inside the canvas.
const feature=`<!doctype html><html><head><meta charset="utf-8"><style>${font}
html,body{width:1024px;height:500px}body{background:#0d5a55}
.scene{position:absolute;right:0;top:0;width:400px;height:500px}.sea{position:absolute;left:520px;top:0;width:104px;height:500px}
.shell{position:absolute;left:0;top:0;width:600px;height:500px;background:#0d5a55;border-radius:0 50% 50% 0/0 260px 260px 0}
.brand{position:absolute;left:64px;top:132px;display:flex;align-items:center;gap:16px;font-size:68px;font-weight:700;letter-spacing:-.04em}
.whale{width:96px;height:80px;object-fit:contain;filter:brightness(0) invert(1)}
.line{position:absolute;left:68px;top:258px;font-size:32px;line-height:1.25;font-weight:600;letter-spacing:-.01em;color:#c8e6e1}
.mark{position:absolute;left:68px;top:108px;width:44px;height:8px;border-radius:4px;background:#ffb164}
</style></head><body><canvas class="sea" width="104" height="500"></canvas><img class="scene" src="${url('store-assets/play-2026-11-harbour/backy-harbour.svg')}" alt=""><div class="shell"></div>
<div class="brand">${whale}<span>openBacky</span></div><div class="line">Your photos.<br>Your own cloud.</div><div class="mark"></div><script>
const scene=document.querySelector('.scene'),draw=()=>{const art=Object.assign(document.createElement('canvas'),{width:400,height:500});art.getContext('2d').drawImage(scene,0,0,400,500);document.querySelector('.sea').getContext('2d').drawImage(art,0,0,1,500,0,0,104,500);document.body.dataset.ready='1';};
scene.complete?draw():scene.addEventListener('load',draw);
</script></body></html>`;
// The frame pages hold absolute file URLs, so they stay in a temporary folder outside the repository.
const work=await mkdtemp(join(tmpdir(),'openbacky-play-')),browser=await chromium.launch();
async function render(tab,name,html,size){
 const path=join(work,name+'.html');await writeFile(path,html);await tab.setViewportSize(size);await tab.goto('file://'+path);await tab.evaluate(()=>document.fonts.ready);
 if(!await tab.evaluate(()=>document.fonts.check('700 44px Archivo')))throw Error('Archivo did not load');
 await tab.waitForFunction(()=>[...document.images].every(img=>img.complete&&img.naturalWidth>0)&&(!document.querySelector('.sea')||document.body.dataset.ready==='1'));
 // Opaque RGB PNG, as Play requires.
 await sharp(await tab.screenshot({type:'png'})).removeAlpha().png().toFile(join(dir,name+'.png'));console.log(`${name}.png ${size.width}x${size.height}`);
}
try{
 const tab=await browser.newPage({deviceScaleFactor:1});
 for(const [index,card] of cards.entries())await render(tab,card.file,frame(card,index),{width:1080,height:1920});
 await render(tab,'feature-graphic',feature,{width:1024,height:500});
}finally{await browser.close();await rm(work,{recursive:true,force:true});}
// The approved icon master (whale on #0D5A55), unchanged pixels; it matches the launcher icon.
await copyFile(join(root,'static/icons/android/play-store-icon-512.png'),join(dir,'app-icon.png'));
// Contact sheet for review, not an upload: icon and feature graphic above the eight screenshots.
const files=['app-icon.png','feature-graphic.png',...cards.map(card=>card.file+'.png')];
const tiles=await Promise.all(cards.map(card=>sharp(join(dir,card.file+'.png')).resize(300,533).png().toBuffer()));
await sharp({create:{width:2500,height:910,channels:3,background:'#f2f6f5'}}).composite([
 {input:await sharp(join(dir,'app-icon.png')).resize(300,300).png().toBuffer(),left:20,top:20},
 {input:await sharp(join(dir,'feature-graphic.png')).resize(615,300).png().toBuffer(),left:340,top:20},
 ...tiles.map((input,i)=>({input,left:20+310*i,top:357}))]).removeAlpha().png().toFile(join(dir,'listing-preview.png'));
console.log('listing-preview.png 2500x910');
const assets=[];
for(const file of files){const data=await readFile(join(dir,file)),meta=await sharp(data).metadata();assets.push({file,size:[meta.width,meta.height],mode:meta.hasAlpha?'RGBA':meta.channels===3?'RGB':'other',bytes:data.length,sha256:createHash('sha256').update(data).digest('hex')});}
await writeFile(join(dir,'manifest.json'),JSON.stringify({sourceCommit:process.env.SOURCE_COMMIT||'4b48c3a',uiCapture:'Final harbour UI from the static preview with fictional sample data and the simulated Android shell; not native Android qualification',font:'Archivo (self-hosted, static/fonts)',palette:['#0D5A55','#F2F6F5','#C8E6E1','#FFB164','#10272A'],assets},null,2)+'\n');
console.log('manifest.json');
