import {test as base,expect,type Page} from '@playwright/test';
import {spawn} from 'node:child_process';
import {createServer,type IncomingMessage,type ServerResponse} from 'node:http';
const previewHandlers=new Map<string,(request:IncomingMessage,response:ServerResponse)=>Promise<boolean>>();
import {mkdtempSync,rmSync,mkdirSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import sharp from 'sharp';

const test=base.extend<{app:string}>({app:async({},use)=>{
  const directory=mkdtempSync(join(tmpdir(),'openbacky-preview-performance-'));
  const child=spawn('bun',['server/index.ts'],{env:{...process.env,DATA_DIR:directory,HOST:'127.0.0.1',PORT:'0',PUBLIC_ORIGIN:'',SETUP_TOKEN:'preview-performance-fixture'},stdio:['ignore','pipe','pipe']});
  try{
    const url=await new Promise<string>((resolve,reject)=>{let logs='';const timer=setTimeout(()=>reject(Error(logs)),15000);child.stderr!.on('data',data=>logs+=data);child.stdout!.on('data',data=>{const match=/listening on 127.0.0.1:(\d+)/.exec(String(data));if(match){clearTimeout(timer);resolve('http://127.0.0.1:'+match[1]);}});child.once('error',error=>{clearTimeout(timer);reject(error);});child.once('exit',()=>{clearTimeout(timer);reject(Error(logs));});});
    // WebKit cannot route.fulfill a 304. Serve synthetic previews over real HTTP
    // so every browser exercises the same conditional-response protocol.
    let app='';
    const proxy=createServer(async(request,response)=>{
      try{
        if(await previewHandlers.get(app)?.(request,response))return;
        const headers=new Headers();for(const [key,value] of Object.entries(request.headers))if(value!==undefined&&!['host','connection','content-length'].includes(key))headers.set(key,Array.isArray(value)?value.join(','):value);
        if(headers.has('origin'))headers.set('origin',url);
        const upstream=await fetch(new URL(request.url!,url),{method:request.method,headers,body:['GET','HEAD'].includes(request.method!)?undefined:request,duplex:'half',redirect:'manual'} as any);
        response.writeHead(upstream.status,Object.fromEntries(upstream.headers));response.end(Buffer.from(await upstream.arrayBuffer()));
      }catch{response.writeHead(500);response.end();}
    });
    await new Promise<void>(resolve=>proxy.listen(0,'127.0.0.1',resolve));app='http://127.0.0.1:'+(proxy.address() as {port:number}).port;
    try{await use(app);}finally{previewHandlers.delete(app);proxy.closeAllConnections();await new Promise<void>(resolve=>proxy.close(()=>resolve()));}
  }finally{if(child.exitCode===null&&child.signalCode===null)await new Promise<void>(resolve=>{child.once('exit',resolve);child.kill('SIGTERM');});rmSync(directory,{recursive:true,force:true});}
}});
test.use({serviceWorkers:'block'});

async function navigate(page:Page,direction:'Next'|'Previous'){
  const button=page.getByRole('button',{name:direction+' item',exact:true});
  // On phones the buttons stay reachable by keyboard and screen readers but are visually hidden (1px).
  const shown=await button.boundingBox();if(shown&&shown.width>1){await button.click();return;}
  // Phone layouts use horizontal swipes instead of visible navigation buttons.
  const box=(await page.locator('.media-viewer .media-stage').boundingBox())!,forward=direction==='Next';
  await page.mouse.move(box.x+box.width*(forward?.75:.25),box.y+box.height*.5);await page.mouse.down();
  await page.mouse.move(box.x+box.width*(forward?.25:.75),box.y+box.height*.5,{steps:5});await page.mouse.up();
}

async function fixture(page:Page,app:string){
  await page.request.post(app+'/api/auth/setup',{headers:{'X-Openbacky':'1'},data:{email:'fixture@example.test',password:'preview-performance-password',setupToken:'preview-performance-fixture'}});
  const {album}=await(await page.request.post(app+'/api/albums',{headers:{'X-Openbacky':'1'},data:{title:'Preview fixture'}})).json();
  const entries=['First.webp','Next.webp','Later.webp','Video.mp4'].map((name,index)=>({id:crypto.randomUUID(),owner:album.owner,name,kind:'file',preview_kind:index===3?'video':'image',mime:index===3?'video/mp4':'image/webp',size:100,created:Date.now()-index,modified:Date.now(),parent:null,connector_id:null,media_width:600,media_height:400}));
  await page.route('**/api/albums/'+album.id+'?*',route=>route.fulfill({json:{album:{...album,permission:'OWNER',allow_download:true},entries,nextCursor:null,contributors:[]}}));
  await page.route('**/api/albums/'+album.id+'/uploaders',route=>route.fulfill({json:{uploaders:[]}}));
  await page.route('**/api/albums/'+album.id+'/items/*/media*',route=>route.fulfill({json:{kind:'image',status:'ready',width:600,height:400}}));
  const small=await sharp({create:{width:80,height:60,channels:3,background:'#4f92a8'}}).webp().toBuffer(),large=await sharp({create:{width:600,height:400,channels:3,background:'#e2bd68'}}).webp().toBuffer();
  let release!:()=>void,releaseRevisit!:()=>void;const gate=new Promise<void>(resolve=>release=resolve),revisitGate=new Promise<void>(resolve=>releaseRevisit=resolve),state={holdFirst:true,denyNext:false,holdRevisit:false,denyFirst:false};
  const requests:{id:string;method:string;conditional:boolean}[]=[],nonPreview:string[]=[];
  page.on('request',request=>{if(/\/(download|playback)(\?|$)/.test(request.url()))nonPreview.push(request.url());});
  previewHandlers.set(app,async(request,response)=>{
    const url=new URL(request.url!,app);if(!url.pathname.startsWith('/api/albums/'+album.id+'/items/')||!url.pathname.endsWith('/thumbnail'))return false;
    const id=url.pathname.split('/').at(-2)!,method=request.method!,viewer=url.searchParams.get('variant')==='viewer';
    const tag='"'+id+'-'+(viewer?'viewer':'small')+'"',conditional=request.headers['if-none-match']===tag;
    if(viewer){requests.push({id,method,conditional});if(state.holdRevisit&&id===entries[0].id&&(method==='HEAD'||conditional))await revisitGate;if(state.denyNext&&id===entries[1].id||state.denyFirst&&id===entries[0].id){response.writeHead(403,{'Content-Type':'application/json'});response.end(JSON.stringify({error:'Access revoked'}));return true;}if(state.holdFirst&&id===entries[0].id&&method==='GET')await gate;}
    response.writeHead(conditional?304:200,{'Content-Type':'image/webp','Cache-Control':'private, no-store',etag:tag,'x-preview-cache':'private',...(viewer?{'x-preview-layout':'uncropped'}:{})});response.end(method==='HEAD'||conditional?undefined:viewer?large:small);return true;
  });
  await page.goto(app+'/albums/'+album.id);await expect(page.locator('.album-media .media-card img.ready')).toHaveCount(4);
  return{entries,requests,nonPreview,state,release,releaseRevisit};
}

test('Previous immediately restores the viewed full preview while access revalidates, and closing clears it',async({page,app},testInfo)=>{
  const {entries,requests,state,release,releaseRevisit}=await fixture(page,app);release();
  const image=page.locator('.media-viewer .image-surface img.ready'),evidence='factory/evidence/preview-revisit-1012a/'+(process.env.UI_EVIDENCE_PHASE||'after');mkdirSync(evidence,{recursive:true});
  try{
    await page.getByRole('button',{name:'Preview First.webp',exact:true}).click();
    await expect.poll(()=>image.evaluate(node=>(node as HTMLImageElement).naturalWidth)).toBe(600);
    await navigate(page,'Next');
    await expect(page.locator('#media-title')).toHaveText('Next.webp');await expect.poll(()=>image.evaluate(node=>(node as HTMLImageElement).naturalWidth)).toBe(600);
    state.holdRevisit=true;await navigate(page,'Previous');
    await expect(page.locator('#media-title')).toHaveText('First.webp');
    await expect.poll(()=>requests.filter(item=>item.id===entries[0].id&&item.conditional).length).toBe(1);
    // The authorization response remains blocked: full quality must already be visible.
    await expect.poll(()=>image.evaluate(node=>(node as HTMLImageElement).naturalWidth),{timeout:1000}).toBe(600);
    await page.screenshot({path:evidence+'/revisit-'+testInfo.project.name+'.png'});
    expect(requests.filter(item=>item.id===entries[0].id).map(item=>item.method)).toEqual(['GET','GET']);
    await page.getByRole('button',{name:'Close preview',exact:true}).click();
    await page.getByRole('button',{name:'Preview First.webp',exact:true}).focus();await page.keyboard.press('Enter');
    await expect.poll(()=>image.evaluate(node=>(node as HTMLImageElement).naturalWidth)).toBe(80);
    releaseRevisit();await expect.poll(()=>image.evaluate(node=>(node as HTMLImageElement).naturalWidth)).toBe(600);
    expect(requests.filter(item=>item.id===entries[0].id&&item.method==='GET'&&!item.conditional)).toHaveLength(1);
  }catch(error){await page.screenshot({path:evidence+'/revisit-'+testInfo.project.name+'.png'}).catch(()=>{});throw error;}finally{release();releaseRevisit();}
});

test('revocation on Previous removes and forgets the retained full preview',async({page,app})=>{
  const {entries,requests,state,release,releaseRevisit}=await fixture(page,app);release();
  const image=page.locator('.media-viewer .image-surface img.ready');
  try{
    await page.getByRole('button',{name:'Preview First.webp',exact:true}).click();await expect.poll(()=>image.evaluate(node=>(node as HTMLImageElement).naturalWidth)).toBe(600);
    await navigate(page,'Next');await expect.poll(()=>image.evaluate(node=>(node as HTMLImageElement).naturalWidth)).toBe(600);
    state.holdRevisit=true;state.denyFirst=true;await navigate(page,'Previous');
    await expect.poll(()=>requests.filter(item=>item.id===entries[0].id&&item.conditional).length).toBe(1);releaseRevisit();
    await expect(image).toHaveCount(0);await expect(page.locator('.media-viewer .image-surface .thumbnail')).toHaveAttribute('title','Preview unavailable');
    await navigate(page,'Next');await expect.poll(()=>image.evaluate(node=>(node as HTMLImageElement).naturalWidth)).toBe(600);
    await navigate(page,'Previous');await expect(image).toHaveCount(0);
    // Denial evicted the cache, so the next attempt has no validator and is denied again.
    await expect.poll(()=>requests.filter(item=>item.id===entries[0].id&&item.method==='GET'&&!item.conditional).length).toBe(2);
  }finally{release();releaseRevisit();}
});

test('prefetch waits for the current derivative, warms exactly the next image, and swipes revalidate without another image body',async({page,app})=>{
  const {entries,requests,nonPreview,release}=await fixture(page,app);
  try{
    await page.getByRole('button',{name:'Preview First.webp',exact:true}).click();const image=page.locator('.media-viewer .image-surface img.ready');
    await expect.poll(()=>image.evaluate(node=>(node as HTMLImageElement).naturalWidth)).toBe(80);
    await expect.poll(()=>requests.filter(item=>item.id===entries[0].id&&item.method==='GET').length).toBe(1);
    expect(requests.filter(item=>item.id!==entries[0].id)).toEqual([]);release();
    await expect.poll(()=>image.evaluate(node=>(node as HTMLImageElement).naturalWidth)).toBe(600);
    await expect.poll(()=>requests.filter(item=>item.id===entries[1].id&&item.method==='GET').length).toBe(1);
    await expect.poll(()=>page.evaluate(async id=>{for(const key of await caches.keys()){const cache=await caches.open(key);if((await cache.keys()).some(request=>request.url.includes(id)&&request.url.includes('variant=viewer')))return true;}return false;},entries[1].id)).toBe(true);
    expect(requests.filter(item=>item.id===entries[2].id||item.id===entries[3].id)).toEqual([]);
    await page.keyboard.press('ArrowRight');await expect(page.locator('#media-title')).toHaveText('Next.webp');
    await expect.poll(()=>image.evaluate(node=>(node as HTMLImageElement).naturalWidth)).toBe(600);
    expect(requests.filter(item=>item.id===entries[1].id).map(item=>item.method)).toEqual(['GET','GET']);expect(nonPreview).toEqual([]);
  }finally{release();}
});

test('a prefetched image is never shown after the mandatory conditional request denies access',async({page,app})=>{
  const {entries,requests,state,release}=await fixture(page,app);release();
  await page.getByRole('button',{name:'Preview First.webp',exact:true}).click();
  await expect.poll(()=>requests.filter(item=>item.id===entries[1].id&&item.method==='GET').length).toBe(1);
  state.denyNext=true;await page.keyboard.press('ArrowRight');await expect(page.locator('#media-title')).toHaveText('Next.webp');
  await expect(page.locator('.media-viewer .image-surface img')).toHaveCount(0);await expect(page.locator('.media-viewer .image-surface .thumbnail')).toHaveAttribute('title','Preview unavailable');
  expect(requests.filter(item=>item.id===entries[1].id).map(item=>item.method)).toEqual(['GET','GET']);
});

test('adjacent videos are not prefetched and are not skipped to speculate on later images',async({page,app})=>{
  const {entries,requests,nonPreview,release}=await fixture(page,app);entries[1].preview_kind='video';entries[1].mime='video/mp4';release();await page.reload();
  await page.getByRole('button',{name:'Preview First.webp',exact:true}).click();
  await expect.poll(()=>page.locator('.media-viewer .image-surface img.ready').evaluate(node=>(node as HTMLImageElement).naturalWidth)).toBe(600);
  await page.waitForTimeout(500);expect(requests.filter(item=>item.id!==entries[0].id)).toEqual([]);expect(nonPreview).toEqual([]);
});
