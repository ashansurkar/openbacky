import {test as base,expect,type Page} from '@playwright/test';
import {spawn,type ChildProcess} from 'node:child_process';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import sharp from 'sharp';

// Make a card against the self-hosted server: cards from Library photos upload to Photos, cards from
// an album join the album, and the option only appears where the photo may be downloaded.
const test=base.extend<{app:string}>({app:async({},use)=>{
 const directory=mkdtempSync(join(tmpdir(),'openbacky-cards-'));let child:ChildProcess|undefined;
 try{
  child=spawn('bun',['server/index.ts'],{env:{...process.env,DATA_DIR:directory,HOST:'127.0.0.1',PORT:'0',PUBLIC_ORIGIN:'',SETUP_TOKEN:'card-designer-fixture-long-enough-key'},stdio:['ignore','pipe','pipe']});
  const url=await new Promise<string>((resolve,reject)=>{let logs='';const timer=setTimeout(()=>reject(Error(logs)),10000);child!.stderr!.on('data',d=>logs+=d);child!.stdout!.on('data',d=>{const match=/listening on 127.0.0.1:(\d+)/.exec(String(d));if(match){clearTimeout(timer);resolve('http://127.0.0.1:'+match[1]);}});child!.once('exit',()=>{clearTimeout(timer);reject(Error(logs));});});
  await use(url);
 }finally{if(child&&child.exitCode===null&&child.signalCode===null)await new Promise<void>(resolve=>{child!.once('exit',resolve);child!.kill('SIGTERM');});rmSync(directory,{recursive:true,force:true});}
}});
test.use({serviceWorkers:'block'});
const headers={'X-Openbacky':'1'};

async function setup(page:Page,app:string,email='cards@example.test'){
 expect((await page.request.post(app+'/api/auth/setup',{headers,data:{email,password:'card-fixture-password',setupToken:'card-designer-fixture-long-enough-key'}})).ok()).toBe(true);
}
async function upload(page:Page,app:string,name:string){
 const bytes=await sharp('marketing-site/assets/family-moment.jpg').resize(900,600).jpeg().toBuffer();
 const response=await page.request.put(app+'/api/upload?name='+encodeURIComponent(name),{headers:{...headers,'Content-Type':'image/jpeg','X-Upload-Id':crypto.randomUUID()},data:bytes});
 expect(response.ok()).toBe(true);return (await response.json()).entry.id as string;
}
async function openDesigner(page:Page){
 const viewer=page.locator('.media-viewer');
 await viewer.getByRole('button',{name:'More actions'}).click();
 await viewer.getByRole('button',{name:'Make a card'}).click();
 const designer=page.getByRole('dialog',{name:'Make a card'});
 await expect(designer.getByRole('button',{name:'Save card'})).toBeEnabled();
 await expect(designer.getByRole('button',{name:'Move title'})).toBeVisible();
 return designer;
}
async function dimensions(page:Page,app:string,id:string){
 const meta=await sharp(Buffer.from(await (await page.request.get(app+'/api/entries/'+id+'/download')).body())).metadata();
 return [meta.width,meta.height,meta.format];
}

test('a card from a Photos photo saves to the Uploads folder with typed words, a drawing and the chosen size',async({page,app})=>{
 await page.addInitScript(()=>localStorage.setItem('openbacky.theme','ink'));
 await setup(page,app);await upload(page,app,'Moment.jpg');
 // A fresh account in the Photos view: no Uploads folder exists until the first Photos upload makes it.
 expect(((await (await page.request.get(app+'/api/entries?q=Uploads')).json()).entries as {kind:string}[]).filter(e=>e.kind==='folder')).toEqual([]);
 await page.goto(app+'/library');
 await page.getByRole('button',{name:'Preview Moment.jpg',exact:true}).click();
 const designer=await openDesigner(page);
 await expect(designer.getByText(/saves to .*Uploads/)).toBeVisible();
 // The card faces are self-hosted and loaded before anything is drawn, Devanagari included.
 expect(await page.evaluate(()=>['400 48px "Rozha One"','700 48px "Baloo 2"','700 48px "Kalam"','400 48px "Yellowtail"'].every(font=>document.fonts.check(font,'Aa')))).toBe(true);
 expect(await page.evaluate(()=>document.fonts.check('700 48px "Kalam"','जन्मदिन'))).toBe(true);
 await designer.getByRole('button',{name:'Portrait',exact:true}).click();
 await designer.getByRole('button',{name:'Words',exact:true}).click();
 await designer.getByLabel('Title text').fill('जन्मदिन मुबारक, Asha');
 await designer.getByRole('button',{name:'Handwritten',exact:true}).click();
 await expect(designer.locator('canvas[aria-label^="Card preview"]')).toHaveAttribute('aria-label',/जन्मदिन मुबारक, Asha/);
 // Keyboard alternative to dragging: arrows move the selected words.
 const title=designer.getByRole('button',{name:'Move title'}),before=(await title.boundingBox())!;
 await title.focus();await page.keyboard.press('Shift+ArrowDown');
 await expect.poll(async()=>(await title.boundingBox())!.y).toBeGreaterThan(before.y+5);
 await designer.getByRole('button',{name:'Draw',exact:true}).click();
 const frame=(await designer.getByRole('group',{name:'Card',exact:true}).boundingBox())!;
 await page.mouse.move(frame.x+frame.width*.2,frame.y+frame.height*.2);await page.mouse.down();
 await page.mouse.move(frame.x+frame.width*.5,frame.y+frame.height*.3,{steps:6});await page.mouse.up();
 await expect(designer.getByRole('button',{name:'Undo the last line'})).toBeEnabled();
 await designer.getByRole('button',{name:'Save card'}).click();
 await expect(designer).toHaveCount(0);
 const note=page.getByRole('status').filter({hasText:/Saving your card to /});
 await expect(note).toBeVisible();
 const ratios=await note.evaluate(element=>{
  function luminance(rgb:string){
   const [r,g,b]=rgb.match(/\d+/g)!.slice(0,3).map(channel=>Number(channel)/255)
    .map(value=>value<=.04045?value/12.92:((value+.055)/1.055)**2.4);
   return .2126*r+.7152*g+.0722*b;
  }
  const style=getComputedStyle(element),background=luminance(style.backgroundColor);
  function contrast(colour:string){
   const foreground=luminance(colour);
   return (Math.max(foreground,background)+.05)/(Math.min(foreground,background)+.05);
  }
  return {text:contrast(style.color),star:contrast(getComputedStyle(element.querySelector('svg')!).fill)};
 });
 expect(ratios.text).toBeGreaterThanOrEqual(4.5);
 expect(ratios.star).toBeGreaterThanOrEqual(3);
 // The card uploads like any photo: a Birthday card JPEG at 2160 × 2700.
 let card:{id:string;name:string;parent:string|null}|undefined;
 await expect.poll(async()=>{const list=(await (await page.request.get(app+'/api/entries?q=Birthday%20card')).json()).entries as {id:string;name:string;parent:string|null}[];card=list.find(e=>/^Birthday card .*\.jpg$/.test(e.name));return !!card;},{timeout:20000}).toBe(true);
 const folders=((await (await page.request.get(app+'/api/entries?q=Uploads')).json()).entries as {id:string;kind:string;name:string;parent:string|null}[]).filter(e=>e.kind==='folder'&&e.name==='Uploads'&&!e.parent);
 expect(folders).toHaveLength(1);expect(card!.parent).toBe(folders[0].id);
 expect(await dimensions(page,app,card!.id)).toEqual([2160,2700,'jpeg']);
});

test('a card made in an album joins the album, and unsaved changes ask before closing',async({page,app})=>{
 await setup(page,app);const photo=await upload(page,app,'Beach day.jpg');
 const {album}=await(await page.request.post(app+'/api/albums',{headers,data:{title:'Summer weekend'}})).json();
 expect((await page.request.post(app+'/api/albums/'+album.id+'/items',{headers,data:{entryId:photo}})).ok()).toBe(true);
 await page.goto(app+'/albums/'+album.id);
 await page.getByRole('button',{name:'Preview Beach day.jpg',exact:true}).click();
 let designer=await openDesigner(page);
 await expect(designer.getByText('saves to Summer weekend')).toBeVisible();
 await designer.getByRole('button',{name:'Invitation',exact:true}).click();
 await designer.getByRole('button',{name:'Close card'}).click();
 await expect(designer.getByRole('alertdialog',{name:'Discard this card?'})).toBeVisible();
 await expect(designer.getByRole('button',{name:'Keep editing'})).toBeFocused();
 await designer.getByRole('button',{name:'Keep editing'}).click();
 await designer.getByRole('button',{name:'Story',exact:true}).click();
 await designer.getByRole('button',{name:'Save card'}).click();
 await expect(designer).toHaveCount(0);
 await expect(page.getByText('Card added to Summer weekend.')).toBeVisible();
 const items=(await (await page.request.get(app+'/api/albums/'+album.id)).json()).entries as {id:string;name:string}[];
 const card=items.find(item=>/^Invitation .*\.jpg$/.test(item.name));expect(card).toBeTruthy();
 expect(await dimensions(page,app,card!.id)).toEqual([2160,3840,'jpeg']);
 designer=await openDesigner(page);await designer.getByRole('button',{name:'Close card'}).click();await expect(designer).toHaveCount(0);
});

test('a contributor makes a card in a shared album only when its photos may be downloaded',async({page,app,browser})=>{
 await setup(page,app,'owner@example.test');const photo=await upload(page,app,'Family.jpg');
 const {album}=await(await page.request.post(app+'/api/albums',{headers,data:{title:'Family'}})).json();
 expect((await page.request.post(app+'/api/albums/'+album.id+'/items',{headers,data:{entryId:photo}})).ok()).toBe(true);
 const person=await(await page.request.post(app+'/api/users',{headers,data:{email:'member@example.test',displayName:'Mira',role:'MEMBER'}})).json();
 // The contributor can add to the album, so download is the only thing that can hide Make a card.
 const share=await(await page.request.post(app+'/api/recipient-shares',{headers,data:{albumId:album.id,recipientId:person.id,permission:'CONTRIBUTE',allowDownload:false}})).json();
 const member=await browser.newContext({serviceWorkers:'block'}),memberPage=await member.newPage();
 const openPhoto=async()=>{await memberPage.goto(app+'/received/'+share.id);await memberPage.getByRole('button',{name:'Preview Family.jpg',exact:true}).click();await memberPage.getByRole('button',{name:'More actions'}).click();await expect(memberPage.getByRole('button',{name:'Details'})).toBeVisible();};
 try{
  expect((await memberPage.request.post(app+'/api/auth/login',{headers,data:{email:'member@example.test',password:person.temporaryPassword}})).ok()).toBe(true);
  expect((await memberPage.request.post(app+'/api/auth/password',{headers,data:{currentPassword:person.temporaryPassword,newPassword:'member-fixture-password'}})).ok()).toBe(true);
  await openPhoto();
  await expect(memberPage.getByRole('button',{name:'Make a card'})).toHaveCount(0);
  expect((await page.request.patch(app+'/api/recipient-shares/'+share.id,{headers,data:{allowDownload:true}})).ok()).toBe(true);
  await openPhoto();
  await memberPage.getByRole('button',{name:'Make a card'}).click();
  const designer=memberPage.getByRole('dialog',{name:'Make a card'});
  await expect(designer.getByRole('button',{name:'Save card'})).toBeEnabled();
  await expect(designer.getByText('saves to Family')).toBeVisible();
  await designer.getByRole('button',{name:'Thank you',exact:true}).click();
  await designer.getByRole('button',{name:'Save card'}).click();
  await expect(memberPage.getByText('Card added to Family.')).toBeVisible();
  const items=(await (await page.request.get(app+'/api/albums/'+album.id)).json()).entries as {name:string;owner:string}[];
  const card=items.find(item=>/^Thank you card .*\.jpg$/.test(item.name));expect(card).toBeTruthy();
 }finally{await member.close();}
});

test('words tilt, snap to the centre lines, and Save the date makes a round portrait card',async({page,app})=>{
 await setup(page,app);await upload(page,app,'Couple.jpg');
 await page.goto(app+'/library?mode=files');
 await page.locator('button.file-name').filter({hasText:'Couple.jpg'}).click();
 const designer=await openDesigner(page);
 await designer.getByRole('button',{name:'Save the date',exact:true}).click();
 await designer.getByRole('button',{name:'Words',exact:true}).click();
 // Tilt turns the selected words; the on-card box turns with them.
 const tilt=designer.getByRole('slider',{name:/Tilt/});
 await tilt.evaluate((el:HTMLInputElement)=>{el.value='-8';el.dispatchEvent(new Event('input',{bubbles:true}));});
 await expect(designer.getByRole('button',{name:'Move title'})).toHaveAttribute('style',/rotate\(-8deg\)/);
 await designer.getByRole('button',{name:'Straighten the words'}).click();
 // Dragged words snap to the vertical centre line, which shows while they hold there.
 const frame=(await designer.getByRole('group',{name:'Card',exact:true}).boundingBox())!;
 const title=designer.getByRole('button',{name:'Move title'}),start=(await title.boundingBox())!;
 const cx=start.x+start.width/2,cy=start.y+start.height/2;
 await page.mouse.move(cx,cy);await page.mouse.down();
 await page.mouse.move(cx-frame.width*.2,cy,{steps:4});await expect(designer.locator('.guide.vertical')).toHaveCount(0);
 await page.mouse.move(frame.x+frame.width/2+frame.width*.012,cy,{steps:4});
 await expect(designer.locator('.guide.vertical')).toHaveCount(1);
 await page.mouse.up();await expect(designer.locator('.guide.vertical')).toHaveCount(0);
 const snapped=(await title.boundingBox())!;expect(Math.abs(snapped.x+snapped.width/2-(frame.x+frame.width/2))).toBeLessThan(1.5);
 await designer.getByRole('button',{name:'Save card'}).click();await expect(designer).toHaveCount(0);
 await expect.poll(async()=>((await (await page.request.get(app+'/api/entries?q=Save%20the%20date')).json()).entries as {name:string}[]).some(e=>/^Save the date .*\.jpg$/.test(e.name)),{timeout:20000}).toBe(true);
});

test('a card from an album shared for viewing goes to the viewer\'s own Photos when download is allowed',async({page,app,browser})=>{
 await setup(page,app,'owner@example.test');const photo=await upload(page,app,'Family.jpg');
 const {album}=await(await page.request.post(app+'/api/albums',{headers,data:{title:'Family'}})).json();
 expect((await page.request.post(app+'/api/albums/'+album.id+'/items',{headers,data:{entryId:photo}})).ok()).toBe(true);
 const person=await(await page.request.post(app+'/api/users',{headers,data:{email:'viewer@example.test',displayName:'Vik',role:'MEMBER'}})).json();
 const share=await(await page.request.post(app+'/api/recipient-shares',{headers,data:{albumId:album.id,recipientId:person.id,permission:'VIEW',allowDownload:true}})).json();
 const member=await browser.newContext({serviceWorkers:'block'}),memberPage=await member.newPage();
 try{
  expect((await memberPage.request.post(app+'/api/auth/login',{headers,data:{email:'viewer@example.test',password:person.temporaryPassword}})).ok()).toBe(true);
  expect((await memberPage.request.post(app+'/api/auth/password',{headers,data:{currentPassword:person.temporaryPassword,newPassword:'viewer-fixture-password'}})).ok()).toBe(true);
  await memberPage.goto(app+'/received/'+share.id);
  await memberPage.getByRole('button',{name:'Preview Family.jpg',exact:true}).click();
  const designer=await openDesigner(memberPage);
  await expect(designer.getByText('saves to Photos')).toBeVisible();
  await designer.getByRole('button',{name:'Save card'}).click();await expect(designer).toHaveCount(0);
  // The card is the viewer's own upload, in their Uploads folder; the shared album is unchanged.
  await expect.poll(async()=>((await (await memberPage.request.get(app+'/api/entries?q=Birthday%20card')).json()).entries as {name:string}[]).length,{timeout:20000}).toBe(1);
  const items=(await (await page.request.get(app+'/api/albums/'+album.id)).json()).entries as {name:string}[];
  expect(items.map(item=>item.name)).toEqual(['Family.jpg']);
 }finally{await member.close();}
});

test('every template draws, and a Festival card saves with a Hindi greeting',async({page,app})=>{
 await setup(page,app);await upload(page,app,'Lamps.jpg');
 await page.goto(app+'/library?mode=files');
 await page.locator('button.file-name').filter({hasText:'Lamps.jpg'}).click();
 const designer=await openDesigner(page);
 const names=await designer.locator('.template span').allTextContents();
 expect(names).toEqual(['Photo and words','Birthday','Christmas','New Year','Season’s greetings','Invitation','Thank you','Save the date','Congratulations','Anniversary','Welcome baby','Festival','Get well soon','Graduation']);
 const preview=designer.locator('canvas[aria-label^="Card preview"]');
 for(const name of names){await designer.getByRole('button',{name,exact:true}).click();await expect(designer.getByRole('button',{name,exact:true})).toHaveAttribute('aria-pressed','true');await expect(designer.getByRole('button',{name:'Move title'})).toBeVisible();}
 // The seasonal templates open with their own greeting.
 for(const [name,title] of [['Christmas',/Merry Christmas/],['New Year',/Happy New Year/],['Season’s greetings',/Season’s greetings/]] as const){await designer.getByRole('button',{name,exact:true}).click();await expect(preview).toHaveAttribute('aria-label',title);}
 await designer.getByRole('button',{name:'Festival',exact:true}).click();await expect(preview).toHaveAttribute('aria-label',/Happy Diwali/);
 await designer.getByRole('button',{name:'Words',exact:true}).click();await designer.getByLabel('Title text').fill('शुभ दीपावली');
 await expect(preview).toHaveAttribute('aria-label',/शुभ दीपावली/);
 await designer.getByRole('button',{name:'Save card'}).click();await expect(designer).toHaveCount(0);
 await expect.poll(async()=>((await (await page.request.get(app+'/api/entries?q=Festival')).json()).entries as {name:string}[]).some(e=>/^Festival greeting .*\.jpg$/.test(e.name)),{timeout:20000}).toBe(true);
});

test('stickers: replace in place, add, move, remove, and the saved card includes them',async({page,app})=>{
 await setup(page,app);await upload(page,app,'Party.jpg');
 await page.goto(app+'/library?mode=files');
 await page.locator('button.file-name').filter({hasText:'Party.jpg'}).click();
 const designer=await openDesigner(page);
 // Birthday suggests a balloon and a party popper; choosing the balloon on the card offers to replace it.
 await designer.getByRole('button',{name:'Stickers',exact:true}).click();
 const balloon=designer.getByRole('button',{name:'Move balloon sticker'}),before=(await balloon.boundingBox())!;
 await balloon.click();
 await expect(designer.getByText(/Replace balloon/)).toBeVisible();
 await designer.getByRole('button',{name:'Crown',exact:true}).click();
 const crown=designer.getByRole('button',{name:'Move crown sticker'});await expect(crown).toBeVisible();await expect(balloon).toHaveCount(0);
 const after=(await crown.boundingBox())!;expect(Math.abs(after.x-before.x)+Math.abs(after.y-before.y)).toBeLessThan(2);expect(Math.abs(after.width-before.width)).toBeLessThan(2);
 // Add new: a gift near the middle, then dragged onto the plain colour below the words.
 await designer.getByRole('button',{name:'Add new'}).click();
 await designer.getByRole('button',{name:'Gift',exact:true}).click();
 const gift=designer.getByRole('button',{name:'Move gift sticker'}),start=(await gift.boundingBox())!;
 const frame=(await designer.getByRole('group',{name:'Card',exact:true}).boundingBox())!;
 await page.mouse.move(start.x+start.width/2,start.y+start.height/2);await page.mouse.down();
 await page.mouse.move(Math.round(frame.x+frame.width*.12),Math.round(frame.y+frame.height*.9),{steps:6});await page.mouse.up();
 const moved=(await gift.boundingBox())!;expect(moved.x).toBeLessThan(start.x-20);
 // Delete removes a focused sticker.
 await designer.getByRole('button',{name:'Move party popper sticker'}).focus();await page.keyboard.press('Delete');
 await expect(designer.getByRole('button',{name:'Move party popper sticker'})).toHaveCount(0);
 await designer.getByRole('button',{name:'Save card'}).click();await expect(designer).toHaveCount(0);
 let id='';
 await expect.poll(async()=>{const list=(await (await page.request.get(app+'/api/entries?q=Birthday%20card')).json()).entries as {id:string;name:string}[];id=list[0]?.id??'';return id;},{timeout:20000}).not.toBe('');
 // The saved card has the gift drawn over the apricot background below the words.
 const {data,info}=await sharp(Buffer.from(await (await page.request.get(app+'/api/entries/'+id+'/download')).body())).raw().toBuffer({resolveWithObject:true});
 const at=(x:number,y:number)=>{const i=(Math.round(y*info.height)*info.width+Math.round(x*info.width))*info.channels;return [data[i],data[i+1],data[i+2]];};
 const background=at(.97,.97),sticker=at(.12,.9);
 expect(Math.abs(background[0]-255)+Math.abs(background[1]-177)+Math.abs(background[2]-100)).toBeLessThan(30);
 expect(Math.abs(sticker[0]-background[0])+Math.abs(sticker[1]-background[1])+Math.abs(sticker[2]-background[2])).toBeGreaterThan(60);
});

test('frames: one at a time, replace, recolour, remove, and the saved card includes the frame',async({page,app})=>{
 await setup(page,app);await upload(page,app,'Frame.jpg');
 await page.goto(app+'/library?mode=files');
 await page.locator('button.file-name').filter({hasText:'Frame.jpg'}).click();
 const designer=await openDesigner(page),picker=designer.getByRole('group',{name:'Frame',exact:true});
 // Birthday suggests Confetti edge; Thank you suggests no frame; picking replaces, None removes.
 await expect(picker.getByRole('button',{name:'Confetti edge'})).toHaveAttribute('aria-pressed','true');
 await designer.getByRole('button',{name:'Thank you',exact:true}).click();
 await expect(picker.getByRole('button',{name:'None'})).toHaveAttribute('aria-pressed','true');
 await picker.getByRole('button',{name:'Ribbons & bows'}).click();
 await expect(picker.getByRole('button',{name:'Ribbons & bows'})).toHaveAttribute('aria-pressed','true');
 await designer.getByRole('group',{name:'Frame colour'}).getByRole('button',{name:'Navy'}).click();
 await expect(designer.getByRole('group',{name:'Frame colour'}).getByRole('button',{name:'Navy'})).toHaveAttribute('aria-pressed','true');
 // A frame the person chose stays when the template changes.
 await designer.getByRole('button',{name:'Festival',exact:true}).click();
 await expect(picker.getByRole('button',{name:'Ribbons & bows'})).toHaveAttribute('aria-pressed','true');
 await picker.getByRole('button',{name:'None'}).click();await expect(picker.getByRole('button',{name:'None'})).toHaveAttribute('aria-pressed','true');
 // On this dark card the film strip picks white by itself; choose black to match a real film strip.
 await picker.getByRole('button',{name:'Film strip'}).click();
 await expect(designer.getByRole('group',{name:'Frame colour'}).getByRole('button',{name:'White'})).toHaveAttribute('aria-pressed','true');
 await designer.getByRole('group',{name:'Frame colour'}).getByRole('button',{name:'Black'}).click();
 await designer.getByRole('button',{name:'Save card'}).click();await expect(designer).toHaveCount(0);
 let id='';
 await expect.poll(async()=>{const list=(await (await page.request.get(app+'/api/entries?q=Festival')).json()).entries as {id:string}[];id=list[0]?.id??'';return id;},{timeout:20000}).not.toBe('');
 // The film strip's black band runs along the top of the saved card, with light sprocket holes in it.
 const {data,info}=await sharp(Buffer.from(await (await page.request.get(app+'/api/entries/'+id+'/download')).body())).raw().toBuffer({resolveWithObject:true});
 const at=(x:number,y:number)=>{const i=(Math.round(y*info.height)*info.width+Math.round(x*info.width))*info.channels;return data[i]+data[i+1]+data[i+2];};
 expect(at(.5,.006)).toBeLessThan(90);expect(at(.5,.994)).toBeLessThan(90);
 let holes=0;for(let x=0;x<1;x+=.005)if(at(x,.0375)>500)holes++;expect(holes).toBeGreaterThan(20);
});
