import {test,expect} from '@playwright/test';
import {createServer,type ViteDevServer} from 'vite';
import {resolve} from 'node:path';
import sharp from 'sharp';
import {readFile} from 'node:fs/promises';
import {renderPhoto} from '../../media-container/render-photo';
import {flip,fullCrop,original,rotateRight,versioned,type PhotoRecipe} from '../../media-container/photo-edit/recipe';
import {looks} from '../../media-container/photo-edit/color';
import type {Page} from '@playwright/test';

let server:ViteDevServer,base:string;
test.beforeAll(async()=>{
  server=await createServer({configFile:resolve('editor/vite.config.ts'),server:{port:0,host:'127.0.0.1'},logLevel:'error'});
  await server.listen();
  const address=server.httpServer!.address();
  if(!address||typeof address==='string')throw Error('Missing editor test port.');
  base='http://127.0.0.1:'+address.port;
});
test.afterAll(async()=>{await server?.close();});

test('local photo editor crops an oriented photo, compares, undoes and exports the recipe',async({page},info)=>{
  const api:string[]=[];
  page.on('request',r=>{if(new URL(r.url()).pathname.startsWith('/api/')) api.push(r.url());});
  await page.goto(base);
  await expect(page.getByRole('heading',{name:'Beach afternoon.jpg'})).toBeVisible();
  await page.screenshot({path:info.outputPath('01-editor.png'),fullPage:true});

  const raw=Buffer.alloc(80*40*3);
  for(let y=0;y<40;y++)for(let x=0;x<80;x++){const i=(y*80+x)*3;raw[i]=x*3;raw[i+1]=y*6;raw[i+2]=x+y;}
  const input=await sharp(raw,{raw:{width:80,height:40,channels:3}}).jpeg({quality:100}).withMetadata({orientation:6}).toBuffer();
  await page.locator('input[type=file]').setInputFiles({name:'Portrait.jpg',mimeType:'image/jpeg',buffer:input});
  await expect(page.getByText('40 × 80 px')).toBeVisible();
  await page.getByRole('button',{name:'Crop',exact:true}).click();
  await page.getByRole('button',{name:'Square'}).click();
  await page.getByRole('button',{name:'Apply crop'}).click();
  await expect(page.getByText('34 × 34 px')).toBeVisible();
  await page.getByRole('button',{name:'Rotate 90°'}).click();
  await page.getByRole('button',{name:'Sepia',exact:true}).click();
  const slider=page.getByRole('slider',{name:/Sepia strength/});
  await slider.focus();await slider.press('Home');await slider.press('End');
  await page.getByRole('button',{name:'Compare original'}).click();
  await expect(page.getByLabel('Original photo',{exact:true})).toHaveAttribute('height','80');
  await page.getByRole('button',{name:'Compare original'}).click();
  await page.getByRole('button',{name:'Undo',exact:true}).click();
  await page.getByRole('button',{name:'Redo',exact:true}).click();
  const download=page.waitForEvent('download');
  await page.getByRole('button',{name:'Download edited copy'}).click();
  const result=await download;
  expect(result.suggestedFilename()).toBe('Portrait-edited.jpg');
  const exported=await sharp((await result.path())!).removeAlpha().raw().toBuffer({resolveWithObject:true});
  expect([exported.info.width,exported.info.height]).toEqual([34,34]);
  const upright=await sharp(input).autoOrient().png().toBuffer();
  const reference=await sharp(upright).rotate(90).extract({left:23,top:3,width:34,height:34})
    .recomb([[.393,.769,.189],[.349,.686,.168],[.272,.534,.131]]).removeAlpha().raw().toBuffer();
  const error=reference.reduce((sum,v,i)=>sum+Math.abs(v-exported.data[i]),0)/reference.length;
  expect(error).toBeLessThan(4);
  expect(api).toEqual([]);
});

test('the preview is drawn at the screen\'s pixel size, lighter only while a slider moves',async({page})=>{
  await page.goto(base);
  const big=await sharp({create:{width:4000,height:3000,channels:3,background:{r:90,g:120,b:150}}}).jpeg().toBuffer();
  await page.locator('input[type=file]').setInputFiles({name:'Large.jpg',mimeType:'image/jpeg',buffer:big});
  await expect(page.getByText('4000 × 3000 px')).toBeVisible();
  const canvas=page.locator('.picture canvas.fitted');
  const sizes=()=>canvas.evaluate((c:HTMLCanvasElement)=>({backing:Math.max(c.width,c.height),screen:Math.ceil(Math.max(c.getBoundingClientRect().width,c.getBoundingClientRect().height)*devicePixelRatio)}));
  await expect.poll(async()=>{const s=await sizes();return Math.abs(s.backing-Math.min(4000,s.screen));}).toBeLessThanOrEqual(1);
  await page.getByRole('button',{name:'Light',exact:true}).click();
  const exposure=page.getByRole('slider',{name:/Exposure/});
  await exposure.evaluate((el:HTMLInputElement)=>{el.value='25';el.dispatchEvent(new Event('input',{bubbles:true}));});
  await expect.poll(async()=>(await sizes()).backing).toBeLessThanOrEqual(1280);
  await exposure.evaluate((el:HTMLInputElement)=>el.dispatchEvent(new Event('change',{bubbles:true})));
  await expect.poll(async()=>{const s=await sizes();return Math.abs(s.backing-Math.min(4000,s.screen));}).toBeLessThanOrEqual(1);
});

// A faded, warm print: every channel squeezed into the middle of its range, more so in blue.
async function fadedPhoto(width:number,height:number){
  const raw=Buffer.alloc(width*height*3);
  for(let y=0;y<height;y++)for(let x=0;x<width;x++){const t=x/(width-1),i=(y*width+x)*3;raw[i]=90+t*120;raw[i+1]=60+t*110;raw[i+2]=50+t*90;}
  return sharp(raw,{raw:{width,height,channels:3}}).png().toBuffer();
}

test('Restore fixes a faded photo, and copied edits paste onto the next photo',async({page})=>{
  await page.goto(base);
  await page.locator('input[type=file]').setInputFiles({name:'Faded.png',mimeType:'image/png',buffer:await fadedPhoto(120,80)});
  await expect(page.getByText('120 × 80 px')).toBeVisible();
  const edge=()=>page.locator('.picture canvas.fitted').evaluate((c:HTMLCanvasElement)=>{const d=c.getContext('2d')!;return [Array.from(d.getImageData(0,c.height>>1,1,1).data.slice(0,3)),Array.from(d.getImageData(c.width-1,c.height>>1,1,1).data.slice(0,3))];});
  const [dark,light]=await edge();expect(Math.min(...dark)).toBeGreaterThan(45);expect(Math.max(...light)).toBeLessThan(215);
  await page.getByRole('button',{name:'Light',exact:true}).click();
  const restore=page.getByRole('button',{name:'Restore faded colour'});
  await restore.click();await expect(restore).toHaveAttribute('aria-pressed','true');
  const [black,white]=await edge();expect(Math.max(...black)).toBeLessThan(8);expect(Math.min(...white)).toBeGreaterThan(246);
  await page.getByRole('button',{name:'Undo',exact:true}).click();await expect(restore).toHaveAttribute('aria-pressed','false');
  await page.getByRole('button',{name:'Redo',exact:true}).click();await expect(restore).toHaveAttribute('aria-pressed','true');
  await page.getByRole('button',{name:'Filters',exact:true}).click();await page.getByRole('button',{name:'Film',exact:true}).click();
  await expect(page.getByRole('button',{name:'Paste edits'})).toBeDisabled();
  await page.getByRole('button',{name:'Copy edits'}).click();
  await expect(page.getByRole('status').filter({hasText:'Edits copied'})).toBeVisible();

  // A second faded photo takes the look and is measured for Restore afresh.
  await page.locator('input[type=file]').setInputFiles({name:'Second.png',mimeType:'image/png',buffer:await fadedPhoto(90,60)});
  await expect(page.getByText('90 × 60 px')).toBeVisible();
  await page.getByRole('button',{name:'Paste edits'}).click();
  await expect(page.getByRole('button',{name:'Film',exact:true})).toHaveAttribute('aria-pressed','true');
  await page.getByRole('button',{name:'Light',exact:true}).click();
  await expect(page.getByRole('button',{name:'Restore faded colour'})).toHaveAttribute('aria-pressed','true');

  // A photo that already uses the full range needs no Restore.
  const full=Buffer.alloc(64*40*3);for(let i=0;i<64*40;i++)full.fill((i%64)*4,i*3,i*3+3);
  await page.locator('input[type=file]').setInputFiles({name:'Full.png',mimeType:'image/png',buffer:await sharp(full,{raw:{width:64,height:40,channels:3}}).png().toBuffer()});
  await expect(page.getByText('64 × 40 px')).toBeVisible();
  await page.getByRole('button',{name:'Light',exact:true}).click();
  await page.getByRole('button',{name:'Restore faded colour'}).click();
  await expect(page.getByRole('status').filter({hasText:'already look balanced'})).toBeVisible();
  await expect(page.getByRole('button',{name:'Restore faded colour'})).toHaveAttribute('aria-pressed','false');
  await expect(page.getByRole('button',{name:'Undo',exact:true})).toBeDisabled();
});

test('Straighten a print turns a photographed card into a flat picture, matching the saved copy',async({page})=>{
  await page.goto(base);
  // A light card photographed at an angle: narrower at the top, on a dark table.
  const width=240,height=180,raw=Buffer.alloc(width*height*3,35);
  for(let y=0;y<height;y++)for(let x=0;x<width;x++){const v=(y+.5)/height,t=(v-.2)/.65,left=.3-.15*t,right=.7+.15*t;if(t>=0&&t<=1&&(x+.5)/width>=left&&(x+.5)/width<=right)raw.fill(230,(y*width+x)*3,(y*width+x)*3+3);}
  await page.locator('input[type=file]').setInputFiles({name:'Print.png',mimeType:'image/png',buffer:await sharp(raw,{raw:{width,height,channels:3}}).png().toBuffer()});
  await expect(page.getByText('240 × 180 px')).toBeVisible();
  await page.getByRole('button',{name:'Crop',exact:true}).click();
  await page.getByRole('button',{name:'Straighten a print'}).click();
  const outline=page.getByRole('group',{name:'Print outline'}),box=(await outline.boundingBox())!;
  const targets:[string,number,number][]=[['top left',.3,.2],['top right',.7,.2],['bottom right',.85,.85],['bottom left',.15,.85]];
  for(const [label,x,y] of targets){
    const handle=(await page.getByRole('button',{name:'Move the '+label+' corner'}).boundingBox())!;
    await page.mouse.move(handle.x+handle.width/2,handle.y+handle.height/2);await page.mouse.down();
    await page.mouse.move(Math.round(box.x+box.width*x),Math.round(box.y+box.height*y),{steps:4});await page.mouse.up();
  }
  await page.getByRole('button',{name:'Straighten',exact:true}).click();
  await expect(page.getByRole('button',{name:'Adjust print outline'})).toHaveAttribute('aria-pressed','true');
  await page.getByRole('button',{name:'Apply crop'}).click();
  // The flat card fills the picture: its size follows the card's edges, not the photo's.
  // Width follows the longer (bottom) edge, 0.7 × 240; height follows the card's recovered proportions.
  await expect(page.getByText(/^16[6-9] × 2[01]\d px$/)).toBeVisible();
  const light=await page.locator('.picture canvas.fitted').evaluate((c:HTMLCanvasElement)=>{const d=c.getContext('2d')!.getImageData(0,0,c.width,c.height).data;let n=0;for(let i=0;i<d.length;i+=4)if(d[i]>180)n++;return n/(c.width*c.height);});
  expect(light).toBeGreaterThan(.93);
  // Undo removes the straightening in one step.
  await page.getByRole('button',{name:'Undo',exact:true}).click();await expect(page.getByText('240 × 180 px')).toBeVisible();
});

async function startCrop(page:Page){
  await page.getByRole('button',{name:'Crop',exact:true}).click();
  await page.getByRole('button',{name:'Square 1:1'}).click();
}
const frameBox=(page:Page)=>page.getByRole('button',{name:'Move crop frame'}).boundingBox();
const photoBox=(page:Page)=>page.getByRole('group',{name:'Image framing'}).boundingBox();
// WebKit delivers whole-pixel pointer positions, so drags use them and report the distance sent.
async function drag(page:Page,x:number,y:number,dx:number,dy:number){
  const sx=Math.round(x),sy=Math.round(y),ex=Math.round(x+dx),ey=Math.round(y+dy);
  await page.mouse.move(sx,sy);await page.mouse.down();
  await page.mouse.move(ex,ey,{steps:8});await page.mouse.up();
  return {dx:ex-sx,dy:ey-sy};
}

test('a locked frame moves, resizes from an anchored corner and stays inside its photo',async({page},info)=>{
  await page.goto(base);await startCrop(page);
  await page.getByRole('button',{name:'4:5',exact:true}).click();
  const b=(await frameBox(page))!,photo=(await photoBox(page))!;
  const step=await drag(page,b.x+b.width/2,b.y+b.height/2,photo.width*.08,-photo.height*.04);
  const moved=(await frameBox(page))!;
  expect(moved.x-b.x).toBeCloseTo(step.dx,0);expect(moved.y).toBeLessThan(b.y-2);
  expect(Math.abs(moved.width-b.width)).toBeLessThan(.2);
  expect(Math.abs(moved.height-b.height)).toBeLessThan(.2);
  const corner=(await page.getByRole('button',{name:'Resize bottom right corner'}).boundingBox())!;
  await drag(page,corner.x+corner.width/2,corner.y+corner.height/2,-35,-48);
  const smaller=(await frameBox(page))!;
  expect(smaller.width).toBeLessThan(moved.width-15);expect(smaller.width/smaller.height).toBeCloseTo(.8,2);
  expect(smaller.x).toBeCloseTo(moved.x,0);expect(smaller.y).toBeCloseTo(moved.y,0);
  const cx=smaller.x+smaller.width/2,cy=smaller.y+smaller.height/2;
  await drag(page,cx,cy,photo.x+photo.width-cx-1,photo.y+photo.height-cy-1);
  const clamped=(await frameBox(page))!;
  expect(Math.abs(clamped.x+clamped.width-photo.x-photo.width)).toBeLessThan(1);
  expect(Math.abs(clamped.y+clamped.height-photo.y-photo.height)).toBeLessThan(1);
  await page.screenshot({path:info.outputPath('02-crop.png')});
  await page.getByRole('button',{name:'Cancel',exact:true}).click();
  await expect(page.getByText('1080 × 720 px')).toBeVisible();
  await expect(page.getByRole('button',{name:'Undo',exact:true})).toBeDisabled();
  await page.locator('input[type=file]').setInputFiles({name:'bad.jpg',mimeType:'image/jpeg',buffer:Buffer.from('not a JPEG')});
  await expect(page.getByRole('alert')).toHaveText('Choose a JPEG or PNG photo.');
  for(const format of ['jpeg','png'] as const){
    const panorama=await sharp({create:{width:17000,height:4,channels:3,background:'white'}}).toFormat(format).toBuffer();
    await page.locator('input[type=file]').setInputFiles({name:'Panorama.'+format,mimeType:'image/'+format,buffer:panorama});
    await expect(page.getByRole('alert')).toContainText('16,384 pixels per side');
    await expect(page.getByText('1080 × 720 px')).toBeVisible();
  }
});

test('crop positions match downloaded pixels with keyboard and a tap; PNG alpha survives',async({page})=>{
  await page.goto(base);
  const raw=Buffer.alloc(80*60*4);
  for(let y=0;y<60;y++)for(let x=0;x<80;x++){const i=(y*80+x)*4;raw[i]=x*2;raw[i+1]=y*4;raw[i+2]=24;raw[i+3]=128;}
  const input=await sharp(raw,{raw:{width:80,height:60,channels:4}}).png().toBuffer();
  await page.locator('input[type=file]').setInputFiles({name:'Badge.png',mimeType:'image/png',buffer:input});
  await expect(page.getByText('80 × 60 px')).toBeVisible();await startCrop(page);
  // Tap the unused upper left, then move exactly ten source pixels right and one down.
  const p=(await photoBox(page))!;
  await page.mouse.click(p.x+1,p.y+1);
  const frame=page.getByRole('button',{name:'Move crop frame'});
  await frame.focus();await frame.press('Shift+ArrowRight');await frame.press('ArrowDown');
  const moved=(await frameBox(page))!;
  expect(Math.round((moved.x-p.x)/p.width*80)).toBe(10);
  expect(Math.round((moved.y-p.y)/p.height*60)).toBe(1);
  await frame.press('Enter');
  await expect(page.getByText('51 × 51 px')).toBeVisible();
  await page.getByRole('button',{name:'Crop',exact:true}).click();
  await expect(page.getByRole('button',{name:'Square 1:1'})).toHaveAttribute('aria-pressed','true');
  await page.getByRole('button',{name:'Reset to full frame'}).click();await page.keyboard.press('Escape');
  await expect(page.getByText('51 × 51 px')).toBeVisible();
  const download=page.waitForEvent('download');await page.getByRole('button',{name:'Download edited copy'}).click();
  const result=await download;expect(result.suggestedFilename()).toBe('Badge-edited.png');
  const {data,info}=await sharp((await result.path())!).raw().toBuffer({resolveWithObject:true});
  expect([info.width,info.height,info.channels]).toEqual([51,51,4]);
  expect(data[3]).toBe(128);expect(Math.abs(data[0]-20)).toBeLessThanOrEqual(2);expect(Math.abs(data[1]-4)).toBeLessThanOrEqual(2);
});

test('filters and automatic light corrections compose, compare and undo independently',async({page})=>{
  await page.goto(base);
  const input=await sharp({create:{width:48,height:32,channels:3,background:{r:40,g:30,b:20}}}).png().toBuffer();
  await page.locator('input[type=file]').setInputFiles({name:'Dim.png',mimeType:'image/png',buffer:input});
  await expect(page.getByRole('heading',{name:'Dim.png'})).toBeVisible();
  const pixel=()=>page.locator('.picture canvas.fitted').evaluate((el:HTMLCanvasElement)=>Array.from(el.getContext('2d')!.getImageData(0,0,1,1).data));
  const first=await pixel();
  await page.getByRole('button',{name:'Film',exact:true}).click();
  const film=await pixel();expect(film).not.toEqual(first);
  const strength=page.getByRole('slider',{name:/Film strength/});await strength.focus();await strength.press('Home');
  expect(await pixel()).toEqual(first);await strength.press('End');
  await page.getByRole('button',{name:'Light',exact:true}).click();
  await page.getByRole('button',{name:'Auto correction'}).click();const auto=await pixel();expect(auto[0]).toBeGreaterThan(film[0]);
  await expect(page.getByRole('slider',{name:/Exposure/})).not.toHaveValue('0');
  await page.getByRole('button',{name:'Undo',exact:true}).click();expect(await pixel()).toEqual(film);
  await page.getByRole('button',{name:'Redo',exact:true}).click();expect(await pixel()).toEqual(auto);
  // A tap on the photo waits briefly for a second tap (a double tap zooms) before it compares.
  await page.getByRole('button',{name:'Toggle photo comparison'}).click();await expect.poll(pixel).toEqual(first);
  await page.getByRole('button',{name:'Compare original'}).click();expect(await pixel()).toEqual(auto);
  // A click without pointer events, as a screen reader sends, compares at once.
  await page.getByRole('button',{name:'Toggle photo comparison'}).dispatchEvent('click');expect(await pixel()).toEqual(first);
  await page.getByRole('button',{name:'Compare original'}).click();expect(await pixel()).toEqual(auto);
  // Phones show one slider at a time: each control's chip carries its value and selects its slider.
  if(await page.getByRole('button',{name:/^Shadows/}).isVisible())await expect(page.getByRole('button',{name:/^Exposure [+−]\d+$/})).toBeVisible();
  await page.getByRole('button',{name:'Colour',exact:true}).click();
  const saturationChip=page.getByRole('button',{name:/^Saturation/});
  if(await saturationChip.isVisible()){await saturationChip.click();await expect(saturationChip).toHaveAttribute('aria-pressed','true');}
  const saturation=page.getByRole('slider',{name:/Saturation/});
  await saturation.focus();await saturation.press('ArrowRight');await expect(saturation).toHaveValue('1');
  if((page.viewportSize()?.width??1000)<760){
    await saturation.scrollIntoViewIfNeeded();
    const preview=(await photoBox(page))!;
    expect(preview.y).toBeGreaterThanOrEqual(0);
    expect(preview.y+preview.height).toBeLessThan(page.viewportSize()!.height);
  }
  await page.getByRole('button',{name:'Reset colour'}).click();
  await page.getByRole('button',{name:'Light',exact:true}).click();
  await page.getByRole('button',{name:'Reset light'}).click();expect(await pixel()).toEqual(film);
});

test('touch drags reposition a story crop without scrolling or changing its size',async({page,browserName},info)=>{
  test.skip(browserName!=='chromium'||info.project.name!=='chromium','Uses Chromium touch input dispatch.');
  await page.setViewportSize({width:390,height:844});await page.goto(base);await startCrop(page);
  await page.getByRole('button',{name:'9:16',exact:true}).click();
  await page.getByRole('button',{name:'Move crop frame'}).scrollIntoViewIfNeeded();
  const before=(await frameBox(page))!,startX=before.x+before.width/2,startY=before.y+before.height/2;
  const scroll=await page.evaluate(()=>scrollY),cdp=await page.context().newCDPSession(page);
  await cdp.send('Emulation.setTouchEmulationEnabled',{enabled:true});
  await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:startX,y:startY}]});
  await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:startX+36,y:startY+6}]});
  await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
  const after=(await frameBox(page))!;expect(after.x-before.x).toBeCloseTo(36,0);
  expect(after.width).toBeCloseTo(before.width,1);expect(after.height).toBeCloseTo(before.height,1);
  expect(await page.evaluate(()=>scrollY)).toBe(scroll);
  const x=after.x+after.width/2,y=after.y+after.height/2;
  await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x,y}]});
  await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:x-25,y}]});
  expect((await frameBox(page))!.x).toBeLessThan(after.x-10);
  await cdp.send('Input.dispatchTouchEvent',{type:'touchCancel',touchPoints:[]});
  expect((await frameBox(page))!.x).toBeCloseTo(after.x,1);
});

test('flip and straighten preview together, cancel cleanly and save as one undo step',async({page},info)=>{
  await page.goto(base);
  const input=await sharp(resolve('marketing-site/assets/family-beach.jpg')).resize(324).png().toBuffer();
  await page.locator('input[type=file]').setInputFiles({name:'Level.png',mimeType:'image/png',buffer:input});
  await expect(page.getByText('324 × 216 px')).toBeVisible();
  await page.getByRole('button',{name:'Crop',exact:true}).click();
  const flipX=page.getByRole('button',{name:'Flip horizontally'}),tilt=page.getByRole('slider',{name:'Straighten'});
  await flipX.click();await tilt.focus();await tilt.press('End');
  await expect(tilt).toHaveValue('45');
  await page.getByRole('button',{name:'Reset angle'}).click();await expect(tilt).toHaveValue('0');
  await page.getByRole('button',{name:'Cancel',exact:true}).click();
  await expect(page.getByRole('button',{name:'Undo',exact:true})).toBeDisabled();
  await page.getByRole('button',{name:'Crop',exact:true}).click();
  await flipX.click();await page.getByRole('button',{name:'Rotate 90°'}).click();await tilt.focus();await tilt.press('Home');
  await tilt.press('ArrowRight');await expect(tilt).toHaveValue('-44.9');
  await page.getByRole('button',{name:'Apply crop'}).click();
  const reference=await renderPhoto(input,{...rotateRight(flip(original(),'horizontal')),angle:-44.9});
  const meta=await sharp(reference).metadata();
  await expect(page.getByText(meta.width+' × '+meta.height+' px')).toBeVisible();
  await page.getByRole('button',{name:'Undo',exact:true}).click();
  await expect(page.getByText('324 × 216 px')).toBeVisible();await expect(page.getByRole('button',{name:'Undo',exact:true})).toBeDisabled();
  await page.getByRole('button',{name:'Redo',exact:true}).click();
  const download=page.waitForEvent('download');await page.getByRole('button',{name:'Download edited copy'}).click();
  const exported=await readFile((await (await download).path())!);
  const diff=await difference(exported,reference);
  expect(diff.mean).toBeLessThan(6);
  expect(diff.opaque).toBe(true);
  await page.getByRole('button',{name:'Crop',exact:true}).click();await expect(tilt).toHaveValue('-44.9');
  await tilt.scrollIntoViewIfNeeded();await page.screenshot({path:info.outputPath('03-straighten.png')});
});

async function difference(preview:Buffer,reference:Buffer){
  const decoded=await Promise.all([preview,reference].map(bytes=>sharp(bytes).ensureAlpha().raw().toBuffer({resolveWithObject:true})));
  const [a,b]=decoded;expect([a.info.width,a.info.height]).toEqual([b.info.width,b.info.height]);
  let sum=0,peak=0,opaque=true;const counts=new Uint32Array(256);
  for(let i=0;i<a.data.length;i++){
    const delta=Math.abs(a.data[i]-b.data[i]);sum+=delta;peak=Math.max(peak,delta);counts[delta]++;
    if(i%4===3&&(a.data[i]!==255||b.data[i]!==255))opaque=false;
  }
  // The difference that 99% of channel values stay within.
  let p99=0;for(let seen=0;p99<255&&(seen+=counts[p99])<a.data.length*.99;)p99++;
  return {mean:sum/a.data.length,peak,p99,opaque};
}

test('browser and Sharp agree on filter strength, tone, mirrors, quarter turns and signed horizon angles',async({page})=>{
  await page.goto(base);
  const width=97,height=61,raw=Buffer.alloc(width*height*4);
  for(let y=0;y<height;y++)for(let x=0;x<width;x++){
    const i=(y*width+x)*4;
    raw[i]=x*2;raw[i+1]=y*4;raw[i+2]=x+y;raw[i+3]=255;
  }
  const input=await sharp(raw,{raw:{width,height,channels:4}}).png().toBuffer();
  const crop={x:.08,y:.2,width:.68,height:.63};
  const light={exposure:18,highlights:-21,shadows:16,contrast:12,warmth:9,saturation:13};
  const cases:PhotoRecipe[]=[
    ...looks.map(name=>({...original(),crop,look:{name,amount:61},adjust:light})),
    {version:1,turns:0,crop,sepia:68},
    {version:2,turns:1,crop,restore:{black:[14,22,9],white:[180,200,150]},look:{name:'Film',amount:40},adjust:light},
    {version:4,turns:0,flipY:true,crop,restore:{black:[30,12,20],white:[230,190,240],gamma:[.62,1.4,2.1]},adjust:light},
    {version:3,turns:1,flipX:true,crop,perspective:{tl:[.1,.05],tr:[.85,.12],br:[.95,.9],bl:[.05,.95]},look:{name:'Classic',amount:60}},
    ...[0,1,2,3].flatMap(turns=>[0,7.4,-11].map(angle=>({...original(),turns,angle,flipX:true,flipY:turns%2===0,crop})))
  ];
  for(const recipe of cases){
    const browser=await browserRender(page,input,'image/png',recipe);
    const diff=await difference(browser,await renderPhoto(input,recipe));
    expect(diff.mean,JSON.stringify(recipe)).toBeLessThan(recipe.angle?2:.25);
    expect(diff.peak,JSON.stringify(recipe)).toBeLessThan(recipe.angle?9:3);
    expect(diff.opaque).toBe(true);
  }

  // Orientation tags can encode a mirror as well as a quarter turn.
  for(const orientation of [2,5,6,7,8]){
    const image=await sharp(input).jpeg({quality:98}).withMetadata({orientation}).toBuffer();
    const recipe={...original(),crop:fullCrop(),turns:1,flipX:true};
    const diff=await difference(await browserRender(page,image,'image/jpeg',recipe),await renderPhoto(image,recipe));
    expect(diff.mean,'EXIF '+orientation).toBeLessThan(2);
  }
});

async function browserRender(page:Page,input:Buffer,mime:string,recipe:PhotoRecipe){
  const png=await page.evaluate(async({url,recipe})=>{
    const modulePath='/lib/recipe.ts';
    const {draw}=await import(/* @vite-ignore */modulePath);
    const img=new Image();img.src=url;await img.decode();
    const canvas=document.createElement('canvas');draw(canvas,img,recipe);
    return canvas.toDataURL('image/png').split(',')[1];
  },{url:'data:'+mime+';base64,'+input.toString('base64'),recipe});
  return Buffer.from(png,'base64');
}

test('levelled real photos and transparent edges agree with the native render',async({page})=>{
  await page.goto(base);
  const recipe:PhotoRecipe={...original(),angle:-8.5,flipY:true,look:{name:'Film',amount:45},
    adjust:{exposure:8,highlights:-16,shadows:15}};
  for(const photo of ['family-beach','family-moment']){
    const image=await sharp(resolve('marketing-site/assets/'+photo+'.jpg')).resize({width:420}).png().toBuffer();
    const diff=await difference(await browserRender(page,image,'image/png',recipe),await renderPhoto(image,recipe));
    expect(diff.opaque,photo).toBe(true);expect(diff.mean,photo).toBeLessThan(4);
  }
  const width=91,height=73,pixels=Buffer.alloc(width*height*4);
  for(let y=0;y<height;y++)for(let x=0;x<width;x++){
    const i=(y*width+x)*4,visible=Math.hypot(x-width/2,y-height/2)<26;
    pixels[i]=visible?240:0;pixels[i+1]=visible?20:240;pixels[i+2]=64;
    pixels[i+3]=visible?(x<width/2?128:255):0;
  }
  const image=await sharp(pixels,{raw:{width,height,channels:4}}).png().toBuffer();
  const browser=await browserRender(page,image,'image/png',recipe),native=await renderPhoto(image,recipe);
  // Ignore RGB hidden behind alpha zero, but make halos visible on both backgrounds.
  for(const background of ['white','black']){
    const [a,b]=await Promise.all([browser,native].map(v=>sharp(v).flatten({background}).png().toBuffer()));
    const diff=await difference(a,b);expect(diff.mean,background).toBeLessThan(1.5);
  }
  const [a,b]=await Promise.all([browser,native].map(v=>sharp(v).extractChannel('alpha').raw().toBuffer()));
  expect(a.includes(0)&&a.includes(128)&&a.includes(255)).toBe(true);
  expect(a.reduce((sum,v,i)=>sum+Math.abs(v-b[i]),0)/a.length).toBeLessThan(2);
});

test('browser and Sharp agree on Sharpness, Clarity, Vignette, Grain and the new light and colour settings',async({page})=>{
  await page.goto(base);
  const photo=await sharp(resolve('marketing-site/assets/family-beach.jpg')).resize({width:420}).png().toBuffer();
  const crop={x:.08,y:.2,width:.68,height:.63},detail={sharpness:70,clarity:40,vignette:-40,grain:30};
  const cases:[Partial<PhotoRecipe>,number,number][]=[
    // Without straightening the browser and Sharp produce the same pixels.
    [{adjust:{sharpness:80}},.3,4],[{adjust:{clarity:60}},.3,4],[{adjust:{clarity:-50}},.3,4],
    [{adjust:{vignette:-70}},.3,4],[{adjust:{vignette:60}},.3,4],[{adjust:{grain:50}},.3,4],
    [{adjust:{whites:40,blacks:-30,tint:25,vibrance:45,exposure:8}},.3,4],
    [{crop,flipX:true,look:{name:'Film',amount:40},adjust:detail},.3,4],
    // Browsers resample a straightened photo a little differently from Sharp, and sharpening magnifies
    // that at a few edges, so this case is held to its typical (99th percentile) difference.
    [{crop,turns:1,angle:7.4,adjust:detail},2.5,0]
  ];
  for(const [edit,mean,peak] of cases){
    const recipe=versioned({...original(),...edit} as PhotoRecipe);expect(recipe.version).toBe(5);
    const diff=await difference(await browserRender(page,photo,'image/png',recipe),await renderPhoto(photo,recipe));
    expect(diff.mean,JSON.stringify(edit)).toBeLessThan(mean);
    if(peak)expect(diff.peak,JSON.stringify(edit)).toBeLessThan(peak);else expect(diff.p99,JSON.stringify(edit)).toBeLessThanOrEqual(20);
  }
});

test('the zoomed view draws its part of the photo exactly as the whole photo is drawn',async({page})=>{
  await page.goto(base);
  const photo=await sharp(resolve('marketing-site/assets/family-moment.jpg')).resize({width:640}).png().toBuffer();
  for(const edit of [{adjust:{sharpness:90,clarity:60,vignette:-50,grain:40}},{crop:{x:.1,y:.05,width:.8,height:.9},flipY:true,adjust:{clarity:-40,sharpness:30}}]){
    const recipe=versioned({...original(),...edit} as PhotoRecipe);
    const result=await page.evaluate(async({url,recipe})=>{
      const modulePath='/lib/recipe.ts';
      const {draw,drawRegion}=await import(/* @vite-ignore */modulePath);
      const img=new Image();img.src=url;await img.decode();
      const whole=document.createElement('canvas'),part=document.createElement('canvas');
      draw(whole,img,recipe);
      const region={x:181,y:97,width:150,height:110};drawRegion(part,img,recipe,1,region);
      const a=whole.getContext('2d')!.getImageData(region.x,region.y,region.width,region.height).data,b=part.getContext('2d')!.getImageData(0,0,region.width,region.height).data;
      let peak=0;for(let i=0;i<a.length;i++)peak=Math.max(peak,Math.abs(a[i]-b[i]));
      return {peak,size:[part.width,part.height]};
    },{url:'data:image/png;base64,'+photo.toString('base64'),recipe});
    expect(result.size).toEqual([150,110]);expect(result.peak,JSON.stringify(edit)).toBeLessThanOrEqual(1);
  }
});

test('Detail opens at 100% on the photo, and zoom, the histogram, vignette and copied detail edits work',async({page})=>{
  await page.goto(base);
  const big=await sharp(resolve('marketing-site/assets/family-beach.jpg')).resize({width:2400,height:1600,fit:'fill'}).jpeg({quality:92}).toBuffer();
  await page.locator('input[type=file]').setInputFiles({name:'Beach.jpg',mimeType:'image/jpeg',buffer:big});
  await expect(page.getByText('2400 × 1600 px')).toBeVisible();
  const tag=page.locator('.zoom-tag'),view=page.locator('canvas.zoomed-view'),zoomButton=page.getByRole('button',{name:'Zoom to 100%'});
  // Light shows a histogram of the edit.
  await page.getByRole('button',{name:'Light',exact:true}).click();
  await expect(page.getByRole('img',{name:'Brightness histogram'})).toBeVisible();
  // Detail zooms to 100%, where one photo pixel fills one screen pixel, and draws the visible part sharp.
  await page.getByRole('button',{name:'Detail',exact:true}).click();
  await expect(tag).toHaveText('100%');await expect(zoomButton).toHaveAttribute('aria-pressed','true');
  await expect(view).toHaveClass(/shown/);
  const size=await view.evaluate((c:HTMLCanvasElement)=>({backing:c.width,screen:Math.round(c.getBoundingClientRect().width*devicePixelRatio)}));
  expect(Math.abs(size.backing-size.screen)).toBeLessThanOrEqual(1);
  const sum=()=>view.evaluate((c:HTMLCanvasElement)=>{const d=c.getContext('2d')!.getImageData(0,0,c.width,c.height).data;let edges=0;for(let i=4;i<d.length;i+=4)edges+=Math.abs(d[i]-d[i-4]);return edges;});
  const before=await sum();
  const sharpness=page.getByRole('slider',{name:/Sharpness/});
  await sharpness.focus();await sharpness.press('End');await expect(sharpness).toHaveValue('100');
  await expect.poll(sum).toBeGreaterThan(before*1.05);
  // Leaving Detail goes back to fit; the zoom button and a double tap zoom in and out again.
  await page.getByRole('button',{name:'Light',exact:true}).click();
  await expect(tag).toHaveCount(0);await expect(zoomButton).toHaveAttribute('aria-pressed','false');
  await zoomButton.click();await expect(tag).toHaveText('100%');
  await zoomButton.click();await expect(tag).toHaveCount(0);
  await page.getByRole('button',{name:'Toggle photo comparison'}).dblclick();await expect(tag).toBeVisible();
  await page.getByRole('button',{name:'Toggle photo comparison'}).dblclick();await expect(tag).toHaveCount(0);
  // Vignette sits in Detail too; choosing it shows the whole photo, and a negative vignette darkens the corners.
  const corner=()=>page.locator('.picture canvas.fitted').evaluate((c:HTMLCanvasElement)=>Array.from(c.getContext('2d')!.getImageData(2,2,1,1).data).slice(0,3).reduce((a,b)=>a+b,0));
  const light=await corner();
  await page.getByRole('button',{name:'Detail',exact:true}).click();await expect(tag).toHaveText('100%');
  const vignetteChip=page.getByRole('button',{name:/^Vignette/});
  if(await vignetteChip.isVisible())await vignetteChip.click();
  const vignette=page.getByRole('slider',{name:/Vignette/});
  await vignette.focus();await expect(tag).toHaveCount(0);
  await vignette.press('Home');await expect(vignette).toHaveValue('-100');
  await expect.poll(corner).toBeLessThan(light*.6);
  // Copied edits carry Sharpness and Vignette to the next photo.
  await page.getByRole('button',{name:'Copy edits'}).click();
  await page.locator('input[type=file]').setInputFiles({name:'Next.jpg',mimeType:'image/jpeg',buffer:big});
  await expect(page.getByRole('heading',{name:'Next.jpg'})).toBeVisible();
  await page.getByRole('button',{name:'Paste edits'}).click();
  await page.getByRole('button',{name:'Detail',exact:true}).click();
  await expect(page.getByRole('slider',{name:/Sharpness/})).toHaveValue('100');
  const download=page.waitForEvent('download');
  await page.getByRole('button',{name:'Download edited copy'}).click();
  const saved=await sharp((await (await download).path())!).raw().toBuffer({resolveWithObject:true});
  const original=await sharp(big).raw().toBuffer();
  expect(saved.info.width).toBe(2400);expect(saved.data[0]+saved.data[1]+saved.data[2]).toBeLessThan((original[0]+original[1]+original[2])*.6);
});

test('seven photo tools fit a 320px phone over the photo, and Detail picks its controls with chips',async({page})=>{
  // The local page keeps 14px margins; in the library the editor fills the screen. Size it to 320px.
  await page.setViewportSize({width:348,height:640});
  await page.goto(base);
  await expect(page.getByRole('heading',{name:'Beach afternoon.jpg'})).toBeVisible();
  const editor=(await page.locator('.layout').boundingBox())!;expect(editor.width).toBe(320);
  // The photo tools are slim (38px) pills over the photo; the tabs keep full-height targets.
  for(const name of ['Undo','Redo','Copy edits','Paste edits','Compare original','Zoom to 100%','Rotate 90°','Crop','Filters','Light','Colour','Detail']){
    const box=(await page.getByRole('button',{name,exact:true}).first().boundingBox())!;
    expect(box.x,name).toBeGreaterThanOrEqual(editor.x);expect(box.x+box.width,name).toBeLessThanOrEqual(editor.x+editor.width);
    expect(box.height,name).toBeGreaterThanOrEqual(['Crop','Filters','Light','Colour','Detail'].includes(name)?44:38);
  }
  // The tools float over the bottom of the photo area, not in a row of their own.
  const stage=(await page.getByRole('region',{name:'Photo preview'}).boundingBox())!,undo=(await page.getByRole('button',{name:'Undo',exact:true}).boundingBox())!;
  expect(undo.y+undo.height).toBeLessThanOrEqual(stage.y+stage.height);expect(undo.y).toBeGreaterThan(stage.y+stage.height-60);
  await page.getByRole('button',{name:'Detail',exact:true}).click();
  for(const name of ['Sharpness','Clarity','Vignette','Grain'])await expect(page.getByRole('button',{name:new RegExp('^'+name)})).toBeAttached();
  await expect(page.getByRole('slider',{name:/Sharpness/})).toBeVisible();
});
