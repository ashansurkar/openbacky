import sharp from 'sharp';
import {readFile,writeFile} from 'node:fs/promises';
import {join} from 'node:path';

const dir=import.meta.dirname,navy='#00132F',white='#FFF8EC',sky='#6E8CFF',gold='#EFB94D',muted='#A9B3CC';
const whale=(await readFile(join(dir,'../../static/icons/brand/whale-512.png'))).toString('base64');
const esc=value=>value.replaceAll('&','&amp;').replaceAll('<','&lt;');
const text=(value,x,y,size,color=white,weight=600,extra='')=>`<text x="${x}" y="${y}" fill="${color}" font-family="Arial,Helvetica,sans-serif" font-size="${size}" font-weight="${weight}" ${extra}>${esc(value)}</text>`;
const cards=[
 {file:'01-library',source:'library',tag:'A HOME FOR YOUR MEMORIES',lines:['Every memory.','One home.'],sub:['Photos, videos and files,','together in your private library.']},
 {file:'02-own-storage',source:'storage',tag:'BRING YOUR OWN STORAGE',lines:['Your bucket.','Your choice.'],sub:['Connect Backblaze B2.','Keep one familiar library.']},
 {file:'03-albums',source:'album',tag:'MAKE MORE OF YOUR MOMENTS',lines:['Good moments.','Better together.'],sub:['Organize your photos into albums','and share with the people you choose.']},
 {file:'04-viewer',source:'viewer',tag:'ENJOY EVERY DETAIL',lines:['Every detail.','Every original.'],sub:['Enjoy your photos and favourites.','Download the originals you keep.']},
 {file:'05-sharing',source:'sharing',tag:'YOU CHOOSE THE ACCESS',lines:['Share on','your terms.'],sub:['Set link expiry and download access.','Add a password when you need one.']},
];
for(let i=0;i<cards.length;i++){
 const card=cards[i],shot=await readFile(join(dir,'demo',card.source+'.png')),meta=await sharp(shot).metadata();
 const storage=card.source==='storage',width=storage?900:card.source==='sharing'?700:760,height=Math.round(width*meta.height/meta.width),x=(1080-width)/2,y=storage?740:520;
 const header=`<image href="data:image/png;base64,${whale}" x="76" y="54" width="82" height="82"/><text x="177" y="112" fill="${white}" font-family="Arial,Helvetica,sans-serif" font-size="43" font-weight="650" letter-spacing="-.6">Open<tspan fill="${gold}" font-weight="750">Backy</tspan></text>${text(`0${i+1} / 05`,1000,105,23,muted,600,'text-anchor="end"')}`;
 const art=storage?`<image href="data:image/png;base64,${whale}" x="406" y="1495" width="268" height="268"/>${text('Your bucket. One library.',540,1450,34,white,600,'text-anchor="middle"')}`:'';
 const svg=`<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="1920" viewBox="0 0 1080 1920"><defs><clipPath id="screen"><rect x="${x}" y="${y}" width="${width}" height="${height}" rx="${storage?28:34}"/></clipPath><linearGradient id="wash" x1="0" y1="0" x2="0" y2="1"><stop stop-color="${navy}"/><stop offset="1" stop-color="#0B2147"/></linearGradient></defs>
 <rect width="1080" height="1920" fill="url(#wash)"/>
 <path d="M-100 1650 C200 1500 480 1760 1200 1570 L1200 2000 L-100 2000Z" fill="${sky}" opacity=".08"/><path d="M-100 1700 C280 1510 670 1800 1200 1550" fill="none" stroke="${sky}" stroke-width="3" opacity=".24"/>
 ${header}${text(card.tag,80,182,21,sky,700,'letter-spacing="2.4"')}${text(card.lines[0],75,277,84,white,700,'letter-spacing="-3"')}${text(card.lines[1],75,372,84,white,700,'letter-spacing="-3"')}${text(card.sub[0],80,439,29,muted,400)}${text(card.sub[1],80,480,29,muted,400)}
 <rect x="${x-12}" y="${y-12}" width="${width+24}" height="${height+24}" rx="${storage?38:46}" fill="#142C57" stroke="${sky}" stroke-opacity=".25" stroke-width="2"/>
 <image href="data:image/png;base64,${shot.toString('base64')}" x="${x}" y="${y}" width="${width}" height="${height}" clip-path="url(#screen)"/>${art}</svg>`;
 await writeFile(join(dir,card.file+'.svg'),svg);await sharp(Buffer.from(svg)).removeAlpha().png().toFile(join(dir,card.file+'.png'));console.log(card.file+'.png 1080x1920');
}
const tiles=await Promise.all(cards.map(card=>sharp(join(dir,card.file+'.png')).resize(270,480).png().toBuffer()));
await sharp({create:{width:1350,height:480,channels:3,background:navy}}).composite(tiles.map((input,i)=>({input,left:270*i,top:0}))).png().toFile(join(dir,'screenshots-preview.png'));
// Normalize the generated artwork to Play's exact export dimensions.
await sharp(join(dir,'source/feature-graphic-generated.png')).resize(1024,500,{fit:'fill'}).removeAlpha().png().toFile(join(dir,'feature-graphic.png'));
const feature=await sharp(join(dir,'feature-graphic.png')).resize(675,330).png().toBuffer();
await sharp({create:{width:1350,height:860,channels:3,background:navy}}).composite([{input:feature,left:338,top:15},{input:await readFile(join(dir,'screenshots-preview.png')),left:0,top:380}]).png().toFile(join(dir,'listing-preview.png'));
