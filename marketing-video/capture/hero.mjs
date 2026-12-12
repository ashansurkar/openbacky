// Records the hero film's app scenes against a throwaway self-hosted server with sample data:
// restore (scene 4), album + story (scene 8) and card (scene 9). Run from the repository root:
//   bun run build && bun marketing-video/capture/hero.mjs
import {chromium} from '@playwright/test';
import {mkdirSync} from 'node:fs';
import {join} from 'node:path';
import {startServer,seedFamily,phoneContext,recorder,out} from './lib.mjs';

const only=process.argv.slice(2);
const want=name=>!only.length||only.includes(name);
const debug=join(out,'debug');mkdirSync(debug,{recursive:true});
const server=await startServer();
const browser=await chromium.launch();
const pause=ms=>new Promise(done=>setTimeout(done,ms));

// Every tile and preview loaded, fonts ready; reload while the server is still making previews.
async function settle(page,timeout=90000){
 const started=Date.now();
 for(;;){
  await page.evaluate(()=>document.fonts.ready);
  const ok=await page.waitForFunction(()=>{const images=[...document.querySelectorAll('main img, header img, .media-viewer img')];return images.length>0&&images.every(img=>img.complete&&img.naturalWidth>0);},null,{timeout:10000}).then(()=>true,()=>false);
  if(ok)return;if(Date.now()-started>timeout)throw Error('Images did not load on '+page.url());
  await page.reload();
 }
}

try{
 const {albumId}=await seedFamily(server.url,{
  extra:[['R1-faded','Grandmas print.jpg']],
  owner:[['A1','IMG_20261225_131502.jpg'],['A3','IMG_20261220_174010.jpg'],['A4','IMG_20261225_160233.jpg'],['A12','IMG_20261225_091544.jpg'],['C1','IMG_20261231_203011.jpg'],['A10','IMG_20261221_195530.jpg']],
  jamie:[['A2','IMG_20261225_083120.jpg'],['A11','IMG_20261224_201145.jpg'],['A7','IMG_20261225_190412.jpg'],['A13','IMG_20261223_110215.jpg'],['A5','IMG_20261222_103344.jpg']],
  stars:['A4','A2','A11','A1','C1','A12','A13'],
 });
 const context=await phoneContext(browser);
 await context.request.post(server.url+'/api/auth/login',{headers:{'X-Openbacky':'1'},data:{email:'alex@example.test',password:'alex-sample-password'}});
 const page=await context.newPage();page.on('pageerror',e=>console.log('pageerror',e.message));
 const rec=await recorder(context,page);
 const fail=async(name,error)=>{await page.screenshot({path:join(debug,name+'.png')});console.log('FAILED',name,error.message.split('\n')[0]);};

 // Warm every preview once before recording anything.
 await page.goto(server.url+'/library',{waitUntil:'domcontentloaded'});await settle(page);
 await page.goto(server.url+'/albums',{waitUntil:'domcontentloaded'});await settle(page);

 if(want('restore'))try{
  await page.goto(server.url+'/library',{waitUntil:'domcontentloaded'});await settle(page);
  const tile=page.getByRole('button',{name:'Preview Grandmas print.jpg',exact:true});
  await tile.scrollIntoViewIfNeeded();await page.mouse.wheel(0,40);await pause(600);
  await rec.start();await pause(1200);
  await tile.click();await pause(1800);
  await page.getByRole('button',{name:'Edit photo'}).click();await pause(1800);
  await page.getByRole('button',{name:'Adjust',exact:true}).click();await pause(1200);
  await page.getByRole('button',{name:'Restore faded colour'}).click();await pause(2800);
  const compare=page.getByRole('button',{name:'Compare original'});
  await compare.click();await pause(1600);await compare.click();await pause(1400);
  await page.getByRole('button',{name:'Save edited copy'}).click();await pause(3000);
  await rec.stop('restore');
 }catch(error){await fail('restore',error);}

 if(want('album'))try{
  await page.goto(server.url+'/albums',{waitUntil:'domcontentloaded'});await settle(page);
  await rec.start();await pause(1000);
  await page.getByRole('button',{name:'Our family',exact:true}).first().click();await settle(page);await pause(2600);
  for(let i=0;i<6;i++){await page.mouse.wheel(0,90);await pause(140);}
  await pause(1400);
  const star=page.locator('main').getByRole('button',{name:'Add to favourites'}).first();
  if(await star.count()){await star.click();await pause(1200);}
  for(let i=0;i<6;i++){await page.mouse.wheel(0,-90);await pause(120);}
  await pause(900);
  await rec.stop('album');
 }catch(error){await fail('album',error);}

 if(want('story'))try{
  await page.goto(server.url+'/albums',{waitUntil:'domcontentloaded'});await settle(page);
  await rec.start();await pause(800);
  await page.getByRole('button',{name:'Play highlight for Our family'}).click();await pause(13000);
  await rec.stop('story');
  await page.keyboard.press('Escape');
 }catch(error){await fail('story',error);}

 // The card is made inside the family album, so it saves there ("Card added to Our family")
 // instead of naming self-hosted storage. The restored copy from the restore scene joins the
 // album first; without it, the faded original does.
 if(want('card'))try{
  const found=await (await context.request.get(server.url+'/api/entries?q=Grandmas',{headers:{'X-Openbacky':'1'}})).json();
  const prints=(found.entries||[]).filter(entry=>entry.kind==='file'&&/^Grandmas print/.test(entry.name));
  const print=prints.find(entry=>/edit/i.test(entry.name))||prints[0];
  const added=await context.request.post(`${server.url}/api/albums/${albumId}/items`,{headers:{'X-Openbacky':'1'},data:{entryId:print.id}});
  if(!added.ok())throw Error('add print to album: '+added.status()+' '+await added.text());
  await page.goto(server.url+'/albums',{waitUntil:'domcontentloaded'});await settle(page);
  await page.getByRole('button',{name:'Our family',exact:true}).first().click();await settle(page);
  const source=page.getByRole('button',{name:'Preview '+print.name,exact:true}).first();
  await source.scrollIntoViewIfNeeded();await page.mouse.wheel(0,60);await pause(700);
  await rec.start();await pause(900);
  await source.click();await pause(1500);
  const viewer=page.locator('.media-viewer');
  await viewer.getByRole('button',{name:'More actions'}).click();await pause(900);
  await viewer.getByRole('button',{name:'Make a card'}).click();
  const designer=page.getByRole('dialog',{name:'Make a card'});
  await designer.getByRole('button',{name:'Save card'}).waitFor();await pause(1200);
  await designer.getByRole('button',{name:'Birthday',exact:true}).click();await pause(1500);
  await designer.getByRole('button',{name:'Words',exact:true}).click();await pause(800);
  const title=designer.getByLabel('Title text');await title.fill('');await title.pressSequentially('Happy birthday, Dad',{delay:70});await pause(1600);
  await designer.getByRole('button',{name:'Save card'}).click();await pause(2600);
  await rec.stop('card');
 }catch(error){await fail('card',error);}
}finally{await browser.close();await server.stop();}
