// Takes the README screenshots: the shared Weekends album (Alex and Priya both add photos) on a
// desktop and on a phone, the same album as a guest sees it through a public link with no sign-in,
// and the album's highlight story from its starred photos. Every shot is taken in the light theme
// (Ink and coral, stored as 'coral') and the dark theme (Dark ink and coral, 'ink'), and saved as a
// still WebP in docs/images/readme/<shot>-light.webp and <shot>-dark.webp. No overlays or captions.
// The server runs on a throwaway data directory and port with fictional accounts (example.test).
//   bun run build && bun marketing-video/capture/readme.mjs [desktop-album] [phone-album] [phone-highlights] [phone-shared-link]
// The W-series photos must be in marketing-video/media/photos/ (gitignored; see lib.mjs photo()).
// The shared-link shot waits until the album has had no new photo for two minutes, because the
// guest page says "More photos are on the way" until then, so a full run takes about three minutes.
import {chromium} from '@playwright/test';
import {mkdirSync,statSync} from 'node:fs';
import {join,resolve} from 'node:path';
import sharp from 'sharp';
import {root,startServer,seedFamily,session,upload,photo,phoneContext} from './lib.mjs';

const target=resolve(root,'..','docs','images','readme');
const themes=[['light','coral'],['dark','ink']];
const shots=['desktop-album','phone-album','phone-highlights','phone-shared-link'];
const only=process.argv.slice(2),want=name=>!only.length||only.includes(name);
const pause=ms=>new Promise(done=>setTimeout(done,ms));
const alex={email:'alex@example.test',password:'alex-sample-password'};
const uuid=/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g;

// Every photo on screen has loaded; otherwise reload until it has.
async function settle(page,timeout=90000){
 const started=Date.now();
 for(;;){
  await page.evaluate(()=>document.fonts.ready);
  if(await page.waitForFunction(()=>{const images=[...document.querySelectorAll('main img, header img')];return images.length>0&&images.every(img=>img.complete&&img.naturalWidth>0);},null,{timeout:10000}).then(()=>true,()=>false))return;
  if(Date.now()-started>timeout)throw Error('Images did not load on '+page.url());
  await page.reload({waitUntil:'domcontentloaded'});
 }
}

// A toast, alert or status message on screen fails the shot rather than shipping in the README.
async function clean(page,name){
 const notices=await page.evaluate(()=>[...document.querySelectorAll('[role=alert],[role=status],[aria-live],.toast')].filter(el=>{const r=el.getBoundingClientRect();return r.width>2&&r.height>2&&r.bottom>0&&r.top<innerHeight&&getComputedStyle(el).visibility!=='hidden'&&el.innerText.trim();}).map(el=>el.innerText.trim()));
 if(notices.length)throw Error(`${name}: notice on screen: ${notices.join(' | ')}`);
}

// The photo slots on screen, for the README photo credits: tiles by their file names, story slides
// by their addresses, plus the album cover in the page header.
async function visibleSlots(page,slots,cover){
 const found=await page.evaluate(()=>{
  const inView=el=>{const r=el.getBoundingClientRect();return r.width>8&&r.height>8&&r.bottom>0&&r.top<innerHeight&&r.right>0&&r.left<innerWidth;};
  const story=[...document.querySelectorAll('.story .slide.current img')];
  if(story.length)return story.map(img=>img.src).join(' ');
  return [...document.querySelectorAll('[aria-label]')].filter(inView).map(el=>el.getAttribute('aria-label')).join(' ');
 });
 const story=found.includes('/thumbnail');
 const hits=story?(found.match(uuid)||[]).map(id=>slots[id]):(found.match(/IMG_\d{8}_\d{6}\.jpg/g)||[]).map(name=>slots[name]);
 return [...new Set([...hits,...(story?[]:[cover])].filter(Boolean))].sort();
}

const credits={};
async function shoot(page,name,width,slots,cover){
 await clean(page,name);
 credits[name]=await visibleSlots(page,slots,cover);
 const png=await page.screenshot({animations:'disabled',caret:'hide'});
 const file=join(target,name+'.webp');
 await sharp(png).resize({width,kernel:'lanczos3'}).webp({quality:80,effort:6,smartSubsample:true}).toFile(file);
 console.log(`${name}.webp ${(statSync(file).size/1024).toFixed(0)} KB · photos ${credits[name].join(' ')}`);
}

async function signedIn(context,url){
 const response=await context.request.post(url+'/api/auth/login',{headers:{'X-Openbacky':'1'},data:alex});
 if(!response.ok())throw Error('Sign in: HTTP '+response.status());
}

// Previews for every album photo, so tiles and the story show real images.
async function previews(url,albumId,ids,timeout=120000){
 const api=await session(url,alex.email,alex.password),pending=new Set(Object.values(ids)),started=Date.now();
 try{
  while(pending.size&&Date.now()-started<timeout){
   for(const id of [...pending]){
    const response=await api.get(`/api/albums/${albumId}/items/${id}/thumbnail?variant=viewer`);
    if(response.ok()&&(response.headers()['content-type']||'').startsWith('image/'))pending.delete(id);
   }
   if(pending.size)await pause(1500);
  }
  if(pending.size)throw Error(pending.size+' previews did not finish');
 }finally{await api.dispose();}
}

// The guest page shows "More photos are on the way" for two minutes after the last photo was added.
async function settledLink(url,link,timeout=200000){
 const started=Date.now();
 while(Date.now()-started<timeout){
  const response=await fetch(url+'/api/public/'+link.slice(3));
  if(response.ok&&(await response.json()).arriving===false)return;
  await pause(5000);
 }
 throw Error('The shared album still reports photos arriving');
}

const server=await startServer(),browser=await chromium.launch();
try{
 mkdirSync(target,{recursive:true});
 // The same Weekends album as weekends.mjs: Alex owns it and Priya adds her photos too.
 const ownerPhotos=[['W01','IMG_20261018_103012.jpg'],['W03','IMG_20261018_183455.jpg'],['W07','IMG_20261025_201510.jpg'],['W10','IMG_20261101_131205.jpg'],['W11','IMG_20261108_104433.jpg'],['W14','IMG_20261115_161020.jpg']];
 const priyaPhotos=[['W02','IMG_20261018_112240.jpg'],['W04','IMG_20261018_121507.jpg'],['W05','IMG_20261018_170122.jpg'],['W06','IMG_20261019_095510.jpg'],['W12','IMG_20261108_111845.jpg'],['W13','IMG_20261108_114002.jpg'],['W15','IMG_20261122_123015.jpg'],['W08','IMG_20261025_203344.jpg']];
 const stars=['W02','W04','W14','W10','W06','W01','W13'];
 // Alex adds two photos after Priya, so the newest-first grid opens with both people's photos.
 const later=['W10','W11'],first=([slot])=>!later.includes(slot);
 const {albumId,ids}=await seedFamily(server.url,{album:'Weekends',member:{email:'priya@example.test',name:'Priya'},owner:ownerPhotos.filter(first),jamie:priyaPhotos,stars:stars.filter(slot=>!later.includes(slot))});
 const owner=await session(server.url,alex.email,alex.password);
 for(const [slot,name] of ownerPhotos.filter(entry=>!first(entry))){
  ids[slot]=await upload(owner,photo(slot),name);
  const added=await owner.post(`/api/albums/${albumId}/items`,{data:{entryId:ids[slot]}});if(!added.ok())throw Error('Add '+slot+': HTTP '+added.status());
  if(stars.includes(slot)){const starred=await owner.put(`/api/entries/${ids[slot]}/favourite`,{data:{favourite:true}});if(!starred.ok())throw Error('Star '+slot+': HTTP '+starred.status());}
 }
 // Slots by entry id (story addresses) and by file name (tile labels).
 const slots=Object.fromEntries([...Object.entries(ids).map(([slot,id])=>[id,slot]),...[...ownerPhotos,...priyaPhotos].map(([slot,name])=>[name,slot])]);
 await previews(server.url,albumId,ids);
 // A view-only public link for the grandparents, made as Alex through the album links API. It lasts
 // until revoked, so the guest page shows no expiry date.
 const created=await owner.post(`/api/albums/${albumId}/links`,{data:{minutes:0,allowDownload:false}});
 if(!created.ok())throw Error('Create link: HTTP '+created.status()+' '+await created.text());
 const link=(await created.json()).path;
 const summary=await (await owner.get('/api/albums/'+albumId)).json(),cover=slots[summary.album?.cover_entry_id??summary.cover_entry_id];
 console.log('Album cover slot:',cover);await owner.dispose();

 for(const shot of shots.filter(want)){
  if(shot==='phone-shared-link')await settledLink(server.url,link);
  for(const [label,theme] of themes){
   const scheme={colorScheme:label,reducedMotion:'reduce'},name=shot+'-'+label;
   const context=shot==='desktop-album'?await browser.newContext({viewport:{width:1440,height:900},deviceScaleFactor:2,serviceWorkers:'block',...scheme}):await phoneContext(browser,scheme,theme);
   try{
    if(shot==='desktop-album')await context.addInitScript(id=>{try{localStorage.setItem('openbacky.theme',id)}catch{}},theme);
    // The guest opens the link in a fresh context with no sign-in.
    if(shot!=='phone-shared-link')await signedIn(context,server.url);
    const page=await context.newPage();
    if(shot==='desktop-album'||shot==='phone-album'){
     await page.goto(server.url+'/albums/'+albumId,{waitUntil:'domcontentloaded'});await settle(page);await pause(1500);
     if(shot==='desktop-album'){
      // End the frame just above the third row of tiles instead of on a sliver of it.
      const tops=[...new Set(await page.locator('main .media-card').evaluateAll(cards=>cards.map(card=>Math.round(card.getBoundingClientRect().top))))].sort((a,b)=>a-b);
      if(tops[2]&&tops[2]<900){await page.setViewportSize({width:1440,height:tops[2]-6});await pause(1200);await settle(page);}
     }
     await shoot(page,name,shot==='desktop-album'?1600:720,slots,cover);
    }
    if(shot==='phone-highlights'){
     await page.goto(server.url+'/highlights?album='+albumId,{waitUntil:'domcontentloaded'});
     const current='.story .slide.current img.photo';
     await page.locator(current).waitFor();
     // Space pauses the story; arrow keys step to the first photo that fills the screen. No taps, so no tap ring.
     await page.keyboard.press(' ');
     const count=await page.locator('.story .segments span').count();
     for(let i=0;i<count&&!await page.locator(current).evaluate(img=>img.classList.contains('fill'));i++){await page.keyboard.press('ArrowRight');await pause(400);}
     if(!await page.locator(current).evaluate(img=>img.classList.contains('fill')))throw Error('No highlight photo fills the screen');
     await page.waitForFunction(selector=>{const img=document.querySelector(selector);return !!img&&img.complete&&img.naturalWidth>0;},current);await pause(1500);
     await shoot(page,name,720,slots,cover);
    }
    if(shot==='phone-shared-link'){
     await page.goto(server.url+link,{waitUntil:'domcontentloaded'});await settle(page);await pause(1500);
     await shoot(page,name,720,slots,cover);
    }
   }finally{await context.close();}
  }
 }
 console.log('Photo slots by shot:',JSON.stringify(credits));
}finally{await browser.close();await server.stop();}
