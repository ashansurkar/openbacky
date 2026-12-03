import {chromium} from '@playwright/test';
import sharp from 'sharp';
import {mkdtemp,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';

// Composes the five 1080 × 1920 Play screenshots around the captures in demo/ (run capture.mjs first).
// Each frame is HTML rendered in Chromium so the headline uses the app's self-hosted Archivo; harbour tokens from DESIGN.md.
const dir=import.meta.dirname,root=resolve(dir,'../..');
const url=path=>'file://'+join(root,path),shot=name=>'file://'+join(dir,'demo',name+'.png');
const cards=[
 {file:'01-photos',shots:['photos'],tag:'A home for your memories',lines:['Every memory.','One home.'],sub:'Photos, videos and files, together in your private library.'},
 {file:'02-viewer',shots:['viewer'],tag:'Enjoy every detail',lines:['Every detail.','Every original.'],sub:'Enjoy your photos and favourites. Download the originals you keep.'},
 {file:'03-albums-sharing',shots:['album','selection-share'],tag:'Make more of your moments',lines:['Good moments.','Better together.'],sub:'Organize your photos into albums and share with the people you choose.'},
 {file:'04-files',shots:['files'],tag:'The useful things, too',lines:['Your files.','Close at hand.'],sub:'Folders for paperwork and plans. Pin the ones you open most.'},
 {file:'05-backup',shots:['backup'],tag:'Back up your phone',lines:['Your phone.','Backed up.'],sub:'Automatic backup on Android. See each photo arrive safely.'},
];
const esc=value=>value.replaceAll('&','&amp;').replaceAll('<','&lt;');
const page=(card,index)=>`<!doctype html><html><head><meta charset="utf-8"><style>
@font-face{font-family:Archivo;src:url('${url('static/fonts/archivo-latin-standard-normal.woff2')}') format('woff2');font-weight:100 900;font-stretch:62% 125%}
*{box-sizing:border-box;margin:0}html,body{width:1080px;height:1920px;overflow:hidden}
body{position:relative;background:#f2f6f5;font-family:Archivo,sans-serif;color:#fff}
.band{position:absolute;inset:0 0 auto;height:760px;background:#0d5a55;border-radius:0 0 50% 50%/0 0 140px 140px}
.brand{position:absolute;left:76px;top:62px;display:flex;align-items:center;gap:16px;font-size:44px;font-weight:700;letter-spacing:-.035em}
.brand img{width:80px;height:66px;object-fit:contain;filter:brightness(0) invert(1)}
.count{position:absolute;right:80px;top:84px;font-size:24px;font-weight:600;color:#c8e6e1}
.tag{position:absolute;left:80px;top:192px;display:flex;align-items:center;gap:14px;font-size:24px;font-weight:650;letter-spacing:.08em;text-transform:uppercase;color:#c8e6e1}
.tag::before{content:'';width:16px;height:16px;border-radius:50%;background:#ffb164}
h1{position:absolute;left:76px;top:246px;font-size:88px;line-height:1.02;font-weight:700;letter-spacing:-.035em}
p{position:absolute;left:80px;top:448px;width:860px;font-size:32px;line-height:1.35;color:#c8e6e1}
.phone{position:absolute;padding:14px;background:#10272a;border-radius:64px;box-shadow:0 40px 80px rgb(16 39 42 / .28)}
.phone img{display:block;border-radius:50px}
.one{left:146px;top:580px}.one img{width:760px}
.back{left:64px;top:640px;transform:rotate(-4deg)}.back img{width:560px}
.front{left:436px;top:700px;transform:rotate(3deg)}.front img{width:560px}
</style></head><body><div class="band"></div>
<div class="brand"><img src="${url('static/icons/brand/whale-512.png')}" alt=""><span>openBacky</span></div><div class="count">0${index+1} / 05</div>
<div class="tag">${esc(card.tag)}</div><h1>${card.lines.map(esc).join('<br>')}</h1><p>${esc(card.sub)}</p>
${card.shots.length===1?`<div class="phone one"><img src="${shot(card.shots[0])}" alt=""></div>`:`<div class="phone back"><img src="${shot(card.shots[0])}" alt=""></div><div class="phone front"><img src="${shot(card.shots[1])}" alt=""></div>`}
</body></html>`;
// The frame pages hold absolute file URLs, so they stay in a temporary folder outside the repository.
const work=await mkdtemp(join(tmpdir(),'openbacky-play-')),browser=await chromium.launch();
try{
 const tab=await browser.newPage({viewport:{width:1080,height:1920},deviceScaleFactor:1});
 for(const [index,card] of cards.entries()){
  const html=join(work,card.file+'.html');await writeFile(html,page(card,index));
  await tab.goto('file://'+html);await tab.evaluate(()=>document.fonts.ready);
  if(!await tab.evaluate(()=>document.fonts.check('700 88px Archivo')))throw Error('Archivo did not load');
  await tab.waitForFunction(()=>[...document.images].every(img=>img.complete&&img.naturalWidth>0));
  // Opaque RGB PNG, as Play requires.
  await sharp(await tab.screenshot({type:'png'})).removeAlpha().png().toFile(join(dir,card.file+'.png'));console.log(card.file+'.png 1080x1920');
 }
}finally{await browser.close();await rm(work,{recursive:true,force:true});}
const tiles=await Promise.all(cards.map(card=>sharp(join(dir,card.file+'.png')).resize(270,480).png().toBuffer()));
await sharp({create:{width:1350,height:480,channels:3,background:'#0d5a55'}}).composite(tiles.map((input,i)=>({input,left:270*i,top:0}))).png().toFile(join(dir,'screenshots-preview.png'));
console.log('screenshots-preview.png 1350x480');
