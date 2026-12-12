// Records the "Two families. One album." hero scenes: the shared Weekends album, with the
// other family's photos marked by who added them, and its highlight story.
//   bun run build && bun marketing-video/capture/weekends.mjs [album] [story]
import {chromium} from '@playwright/test';
import {startServer,seedFamily,phoneContext,recorder} from './lib.mjs';

const only=process.argv.slice(2),want=name=>!only.length||only.includes(name);
const server=await startServer(),browser=await chromium.launch();
const pause=ms=>new Promise(done=>setTimeout(done,ms));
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
 await seedFamily(server.url,{album:'Weekends',member:{email:'priya@example.test',name:'Priya'},
  owner:[['W01','IMG_20261018_103012.jpg'],['W03','IMG_20261018_183455.jpg'],['W07','IMG_20261025_201510.jpg'],['W10','IMG_20261101_131205.jpg'],['W11','IMG_20261108_104433.jpg'],['W14','IMG_20261115_161020.jpg']],
  jamie:[['W02','IMG_20261018_112240.jpg'],['W04','IMG_20261018_121507.jpg'],['W05','IMG_20261018_170122.jpg'],['W06','IMG_20261019_095510.jpg'],['W12','IMG_20261108_111845.jpg'],['W13','IMG_20261108_114002.jpg'],['W15','IMG_20261122_123015.jpg'],['W08','IMG_20261025_203344.jpg']],
  stars:['W02','W04','W14','W10','W06','W01','W13']});
 const context=await phoneContext(browser);
 await context.request.post(server.url+'/api/auth/login',{headers:{'X-Openbacky':'1'},data:{email:'alex@example.test',password:'alex-sample-password'}});
 const page=await context.newPage();const rec=await recorder(context,page);
 await page.goto(server.url+'/albums',{waitUntil:'domcontentloaded'});await settle(page);
 await page.getByRole('button',{name:'Weekends',exact:true}).first().click();await settle(page);
 if(want('album')){
  await page.goto(server.url+'/albums',{waitUntil:'domcontentloaded'});await settle(page);
  await rec.start();await pause(700);
  await page.getByRole('button',{name:'Weekends',exact:true}).first().click();await settle(page);await pause(2600);
  // A slow scroll through both families' photos, then a star, long enough for two scenes.
  for(let i=0;i<14;i++){await page.mouse.wheel(0,55);await pause(260);}
  await pause(1500);
  const star=page.locator('main').getByRole('button',{name:'Add to favourites'}).first();
  if(await star.count()){await star.click();await pause(1800);}
  await rec.stop('weekends-album');
 }
 if(want('story')){
  await page.goto(server.url+'/albums',{waitUntil:'domcontentloaded'});await settle(page);
  await rec.start();await pause(700);
  await page.getByRole('button',{name:'Play highlight for Weekends'}).click();await pause(12000);
  await rec.stop('weekends-story');
 }
 if(want('link')){
  await context.grantPermissions(['clipboard-read','clipboard-write'],{origin:server.url});
  // A view-only quick link for the grandparents: Share, Link, a 30-day expiry, Create link.
  await page.goto(server.url+'/albums',{waitUntil:'domcontentloaded'});await settle(page);
  await page.getByRole('button',{name:'Weekends',exact:true}).first().click();await settle(page);await pause(600);
  await rec.start();await pause(700);
  await page.getByRole('button',{name:/^Share/}).first().click();
  const dialog=page.getByRole('dialog',{name:/^Share /});await dialog.waitFor();await pause(1100);
  await dialog.getByRole('tab',{name:'Link',exact:true}).click();await pause(1000);
  const duration=dialog.getByLabel('Quick-link duration');
  if(await duration.evaluate(el=>el.tagName==='SELECT'))await duration.selectOption({label:'30 days'}).catch(()=>{});
  else{await duration.click();await pause(400);await page.getByRole('option',{name:'30 days',exact:true}).click().catch(()=>{});}
  await pause(900);
  await dialog.getByRole('button',{name:'Create and copy',exact:true}).click();await pause(2800);
  await rec.stop('weekends-link');
  await page.keyboard.press('Escape');
 }
 if(want('card')){
  // A birthday card from the cake photo, made inside the album so it saves there.
  await page.goto(server.url+'/albums',{waitUntil:'domcontentloaded'});await settle(page);
  await page.getByRole('button',{name:'Weekends',exact:true}).first().click();await settle(page);
  const cake=page.getByRole('button',{name:'Preview IMG_20261115_161020.jpg',exact:true}).first();
  await cake.scrollIntoViewIfNeeded();await page.mouse.wheel(0,60);await pause(700);
  await rec.start();await pause(700);
  await cake.click();await pause(1300);
  const viewer=page.locator('.media-viewer');
  await viewer.getByRole('button',{name:'More actions'}).click();await pause(800);
  await viewer.getByRole('button',{name:'Make a card'}).click();
  const designer=page.getByRole('dialog',{name:'Make a card'});
  await designer.getByRole('button',{name:'Save card'}).waitFor();await pause(1000);
  await designer.getByRole('button',{name:'Birthday',exact:true}).click();await pause(1300);
  await designer.getByRole('button',{name:'Words',exact:true}).click();await pause(700);
  const title=designer.getByLabel('Title text');await title.fill('');await title.pressSequentially('Happy birthday, Maya!',{delay:65});await pause(1400);
  await designer.getByRole('button',{name:'Save card'}).click();await pause(2600);
  await rec.stop('weekends-card');
 }
}finally{await browser.close();await server.stop();}
