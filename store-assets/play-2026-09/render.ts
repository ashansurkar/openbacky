import sharp from 'sharp';
import {readFileSync,writeFileSync} from 'node:fs';
const dir=import.meta.dir;
const esc=(s:string)=>s.replaceAll('&','&amp;').replaceAll('<','&lt;');
const whale=readFileSync(dir+'/../../static/icons/brand/whale-512.png','base64');
const cards=[
 {file:'01-library',source:'library',tag:'A HOME FOR YOUR MEMORIES',lines:['Every memory.','One home.'],sub:['Keep your photos, videos and files','together in your private library.'],bg:'#FFF8EE',accent:'#F16C29'},
 {file:'02-own-storage',source:'storage',tag:'BRING YOUR OWN STORAGE',lines:['Bring your own','storage.'],sub:['Connect a Backblaze B2 bucket.','Keep one workspace.'],bg:'#F5F1E8',accent:'#DD641F'},
 {file:'03-albums',source:'album',tag:'MAKE MORE OF YOUR MOMENTS',lines:['Good moments.','Better together.'],sub:['Gather photos into albums','and share them with your people.'],bg:'#FFF0DF',accent:'#EB6E2C'},
 {file:'04-viewer',source:'viewer',tag:'ENJOY THE DETAILS',lines:['Relive every','little detail.'],sub:['Open your photos, find your favourites','and download the moments you keep.'],bg:'#EDF2ED',accent:'#F16C29'},
 {file:'05-sharing',source:'sharing',tag:'YOU CHOOSE THE ACCESS',lines:['Share on','your terms.'],sub:['Choose when links expire','and whether downloads are allowed.'],bg:'#FFF8EE',accent:'#EB6E2C'},
];
for(let i=0;i<cards.length;i++){
 const c=cards[i];
 // Remove only empty capture padding outside the rendered app viewport.
 const crop=c.source==='storage'?{left:0,top:95,width:373,height:300}:{left:0,top:0,width:396,height:793};
 const shot=await sharp(dir+'/demo/'+c.source+'.png').extract(crop).png().toBuffer();
 const width=c.source==='storage'?820:690;
 const height=Math.round(width*crop.height/crop.width);
 const x=(1080-width)/2,y=c.source==='storage'?790:1920-height-60;
 const svg=`<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="1920" viewBox="0 0 1080 1920">
 <defs><clipPath id="screen"><rect x="${x}" y="${y}" width="${width}" height="${height}" rx="28"/></clipPath><filter id="shadow" x="-30%" y="-15%" width="160%" height="140%"><feGaussianBlur stdDeviation="25"/></filter></defs>
 <rect width="1080" height="1920" fill="${c.bg}"/>
 <circle cx="1040" cy="1740" r="540" fill="${c.accent}" opacity=".12"/>
 <path d="M-100 1540 C280 1350 670 1640 1200 1330" fill="none" stroke="${c.accent}" stroke-width="2" opacity=".3"/>
 <image href="data:image/png;base64,${whale}" x="70" y="42" width="66" height="66"/>
 <text x="149" y="90" font-family="Arial, sans-serif" font-size="37" font-weight="700" fill="#202522">openBacky</text>
 <text x="998" y="87" text-anchor="end" font-family="Arial,sans-serif" font-size="25" font-weight="700" fill="#7C8076">0${i+1} / 05</text>
 <text x="80" y="160" font-family="Arial,sans-serif" font-size="21" letter-spacing="2.7" font-weight="700" fill="${c.accent}">${esc(c.tag)}</text>
 <text x="75" y="259" font-family="Arial,sans-serif" font-size="86" letter-spacing="-3.5" font-weight="700" fill="#202522">${esc(c.lines[0])}</text>
 <text x="75" y="352" font-family="Arial,sans-serif" font-size="86" letter-spacing="-3.5" font-weight="700" fill="#202522">${esc(c.lines[1])}</text>
 <text x="80" y="411" font-family="Arial,sans-serif" font-size="29" fill="#535B54">${esc(c.sub[0])}</text>
 <text x="80" y="451" font-family="Arial,sans-serif" font-size="29" fill="#535B54">${esc(c.sub[1])}</text>
 <rect x="${x-12}" y="${y+25}" width="${width+24}" height="${height}" rx="42" fill="#2A3027" opacity=".2" filter="url(#shadow)"/>
 <rect x="${x-12}" y="${y-12}" width="${width+24}" height="${height+24}" rx="40" fill="#2C302D"/>
 <image href="data:image/png;base64,${shot.toString('base64')}" x="${x}" y="${y}" width="${width}" height="${height}" clip-path="url(#screen)"/>
 </svg>`;
 writeFileSync(dir+'/'+c.file+'.svg',svg);
 await sharp(Buffer.from(svg)).png().toFile(dir+'/'+c.file+'.png');
 console.log(c.file+'.png 1080x1920');
}
const tiles=await Promise.all(cards.map(c=>sharp(dir+'/'+c.file+'.png').resize(270,480).png().toBuffer()));
await sharp({create:{width:1350,height:480,channels:3,background:'#ffffff'}}).composite(tiles.map((input,i)=>({input,left:i*270,top:0}))).png().toFile(dir+'/screenshots-preview.png');
