// Records the holiday shorts' app scenes: the "Holidays together" album shared with Jamie
// (Contribute) and Sam (View), its highlight story, and a New Year card made inside the album.
// Save toasts are kept out of frame. Run from the repository root:
//   bun run build && bun marketing-video/capture/holiday.mjs [share] [album] [story] [card]
import {chromium} from '@playwright/test';
import {startServer,seedFamily,phoneContext,recorder} from './lib.mjs';

const only=process.argv.slice(2),want=name=>!only.length||only.includes(name);
const server=await startServer(),browser=await chromium.launch();
const pause=ms=>new Promise(done=>setTimeout(done,ms));
const headers={'X-Openbacky':'1'};
async function settle(page,timeout=90000){
 const started=Date.now();
 for(;;){
  await page.evaluate(()=>document.fonts.ready);
  if(await page.waitForFunction(()=>{const images=[...document.querySelectorAll('main img, header img')];return images.length>0&&images.every(img=>img.complete&&img.naturalWidth>0);},null,{timeout:10000}).then(()=>true,()=>false))return;
  if(Date.now()-started>timeout)throw Error('Images did not load on '+page.url());
  await page.reload({waitUntil:'domcontentloaded'});
 }
}
try{
 const {albumId}=await seedFamily(server.url,{album:'Holidays together',
  owner:[['A1','IMG_20261225_131502.jpg'],['A3','IMG_20261220_174010.jpg'],['A4','IMG_20261225_160233.jpg'],['A12','IMG_20261225_091544.jpg'],['C1','IMG_20261231_203011.jpg'],['A10','IMG_20261221_195530.jpg'],['A9','IMG_20261224_221005.jpg']],
  jamie:[['A2','IMG_20261225_083120.jpg'],['A11','IMG_20261224_201145.jpg'],['A7','IMG_20261225_190412.jpg'],['A13','IMG_20261223_110215.jpg'],['A5','IMG_20261222_103344.jpg'],['A6','IMG_20261223_154510.jpg']],
  stars:['A4','A2','A11','A1','C1','A12','A13']});
 const context=await phoneContext(browser);
 await context.request.post(server.url+'/api/auth/login',{headers,data:{email:'alex@example.test',password:'alex-sample-password'}});
 // Sam can look but not add: a View grant beside Jamie's Contribute.
 const people=await (await context.request.get(server.url+'/api/users',{headers})).json();
 const sam=(people.users||[]).find(user=>/sam/i.test(user.email||user.display_name||user.displayName||''));
 if(sam)await context.request.put(`${server.url}/api/albums/${albumId}/grants`,{headers,data:{userId:sam.id,permission:'VIEW',allowDownload:false}});
 const page=await context.newPage();const rec=await recorder(context,page);
 const openAlbum=async()=>{await page.goto(server.url+'/albums',{waitUntil:'domcontentloaded'});await settle(page);await page.getByRole('button',{name:'Holidays together',exact:true}).first().click();await settle(page);};
 await openAlbum();

 if(want('share')){
  await openAlbum();await pause(500);
  await rec.start();await pause(700);
  await page.getByRole('button',{name:/^Share/}).first().click();
  await page.getByRole('dialog',{name:/^Share /}).waitFor();await pause(3600);
  await rec.stop('holiday-share');await page.keyboard.press('Escape');
 }
 if(want('album')){
  await page.goto(server.url+'/albums',{waitUntil:'domcontentloaded'});await settle(page);
  await rec.start();await pause(600);
  await page.getByRole('button',{name:'Holidays together',exact:true}).first().click();await settle(page);await pause(2400);
  for(let i=0;i<12;i++){await page.mouse.wheel(0,55);await pause(240);}
  await pause(1400);
  const star=page.locator('main').getByRole('button',{name:'Add to favourites'}).first();
  if(await star.count()){await star.click();await pause(1600);}
  await rec.stop('holiday-album');
 }
 if(want('story')){
  await page.goto(server.url+'/albums',{waitUntil:'domcontentloaded'});await settle(page);
  const play=page.getByRole('button',{name:'Play highlight for Holidays together'});
  await play.waitFor({timeout:60000});await pause(500);
  await rec.start();await pause(500);
  await play.click();await pause(11000);
  await rec.stop('holiday-story');await page.keyboard.press('Escape');
 }
 if(want('card')){
  // A New Year card: Photo and words, Story size, words, a pen stroke, then Save. The recording stops
  // as Save is pressed so the confirmation toast stays out of frame.
  await openAlbum();
  const photo=page.getByRole('button',{name:'Preview IMG_20261231_203011.jpg',exact:true}).first();
  await photo.scrollIntoViewIfNeeded();await page.mouse.wheel(0,40);await pause(600);
  await rec.start();await pause(600);
  await photo.click();await pause(1300);
  const viewer=page.locator('.media-viewer');
  await viewer.getByRole('button',{name:'More actions'}).click();await pause(800);
  await viewer.getByRole('button',{name:'Make a card'}).click();
  const designer=page.getByRole('dialog',{name:'Make a card'});
  await designer.getByRole('button',{name:'Save card'}).waitFor();await pause(900);
  await designer.getByRole('button',{name:'Photo and words',exact:true}).click().catch(()=>{});await pause(900);
  await designer.getByRole('button',{name:'Story',exact:true}).click();await pause(1100);
  await designer.getByRole('button',{name:'Words',exact:true}).click();await pause(600);
  const title=designer.getByLabel('Title text');await title.fill('');await title.pressSequentially('Happy New Year!',{delay:70});await pause(1000);
  await designer.getByRole('button',{name:'Draw',exact:true}).click();await pause(800);
  const canvas=designer.locator('canvas').first(),box=await canvas.boundingBox();
  if(box){
   // A small heart near the top of the card.
   const cx=box.x+box.width*0.5,cy=box.y+box.height*0.18,r=box.width*0.06;
   await page.mouse.move(cx,cy+r*1.2);await page.mouse.down();
   for(let a=0;a<=40;a++){const t=Math.PI*2*a/40,x=16*Math.sin(t)**3,y=13*Math.cos(t)-5*Math.cos(2*t)-2*Math.cos(3*t)-Math.cos(4*t);await page.mouse.move(cx+x*r/16,cy-y*r/16);await pause(18);}
   await page.mouse.up();
  }
  await pause(1300);
  await designer.getByRole('button',{name:'Save card'}).click();await pause(250);
  await rec.stop('holiday-card');
  // After the toast has gone, show the card in the album.
  await pause(5500);
  await page.keyboard.press('Escape');await pause(800);
  await openAlbum();await pause(400);
  await rec.start();await pause(2600);await rec.stop('holiday-card-in-album');
 }
}finally{await browser.close();await server.stop();}
