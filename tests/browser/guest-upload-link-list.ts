import {readFileSync} from 'node:fs';
import {expect,type Page,type Browser,type Locator,type TestInfo} from '@playwright/test';
import {join} from 'node:path';

export async function checkListedGuestLink(page:Page,origin:string,album:string,address:string,fixture:string){
  await page.goto(origin+'/shares');
  const links=page.getByRole('region',{name:'Public share links'});
  await expect(links).toHaveAttribute('aria-busy','false');
  const row=links.locator('.share-row').filter({hasText:album}).filter({hasText:'Guest upload link'});
  await expect(row.getByRole('button',{name:'View files in '+album})).toBeVisible();
  await expect(row.locator('.metadata')).not.toContainText('Album created');
  if(fixture.startsWith('self-hosted'))await expect(row.locator('.sample').first()).toBeVisible();
  if(process.env.SHARED_UPLOAD_LINK_EVIDENCE){
    await expect(links.getByRole('heading',{name:/Shared links \d/})).toBeAttached();
    await links.screenshot({path:join(process.env.SHARED_UPLOAD_LINK_EVIDENCE,fixture+'.png')});
  }
  await expect(row.getByRole('button',{name:'Close uploads'})).toBeVisible();
  // Exercise the selectable-address fallback without logging the link.
  await page.evaluate(()=>Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:()=>Promise.reject(Error('Clipboard unavailable'))}}));
  await row.getByRole('button',{name:'Copy link'}).click();
  const field=row.getByLabel('Copy this address');
  await expect(field).toBeVisible();
  expect(await field.inputValue()===address).toBe(true);
  return row;
}

export async function checkGuestGallery(browser:Browser,sharing:Locator,info:TestInfo,runtime:string){
  const shared=sharing.getByRole('radio',{name:/Shared gallery/});
  await expect(sharing.getByRole('radio',{name:/Collect privately/})).toBeChecked();
  const downloads=sharing.getByRole('checkbox',{name:'Allow original downloads'});
  await expect(downloads).toHaveCount(0);
  const evidence=process.env.GUEST_GALLERY_EVIDENCE;
  await sharing.getByRole('button',{name:'Create add-photos link'}).click();
  const field=sharing.getByLabel('Add-photos link',{exact:true}),address=await field.inputValue();
  const edit=sharing.getByRole('button',{name:'Edit link',exact:true}),save=sharing.getByRole('button',{name:'Save changes',exact:true});
  const deadline=sharing.getByLabel('Keep uploads open for',{exact:true});
  const ownerPage=sharing.page();
  const endpointUrl=new URL('/api/albums/'+new URL(address).searchParams.get('event')+'/event',ownerPage.url()).href;
  const read=async()=>(await (await ownerPage.request.get(endpointUrl)).json()).event;
  const initial=await read();
  await expect(sharing.getByRole('button',{name:'Extend',exact:true})).toHaveCount(0);
  await sharing.getByRole('button',{name:'Create new link'}).click();
  await expect(sharing.getByText(/Replacing this link stops/)).toBeVisible();
  await sharing.getByRole('button',{name:'Cancel',exact:true}).click();
  expect(await field.inputValue()===address).toBe(true);
  await edit.click();
  await expect(save).toBeDisabled();
  await deadline.click();
  await ownerPage.getByRole('option',{name:'7 days',exact:true}).click();
  expect((await read()).closes).toBe(initial.closes);
  await save.click();
  await expect(edit).toBeEnabled();
  const saved=await read();
  expect(Math.abs(saved.closes-Date.now()-7*86400000)).toBeLessThan(60000);
  expect(saved.collectionId===initial.collectionId).toBe(true);
  const confirm=sharing.getByRole('button',{name:'Share 1 upload',exact:true});
  const sameLink=async()=>{
    await expect(edit).toBeEnabled();
    expect(await field.inputValue()===address).toBe(true);
  };
  const options={...info.project.use,ignoreHTTPSErrors:true,serviceWorkers:'block' as const};
  const first=await browser.newContext(options),second=await browser.newContext(options);
  try{
    const guest=await first.newPage(),other=await second.newPage();
    await guest.goto(address);
    await expect(guest.getByText(/Uploads are private now.*later share/)).toBeVisible();
    await other.goto(address);
    await expect(other.getByText(/Uploads are private now/)).toBeVisible();
    const capture=async(page:Page,step:string)=>{
      if(evidence)await page.screenshot({path:join(evidence,runtime+'-'+step+'-'+info.project.name+'.png'),scale:'css'});
    };
    await capture(guest,'name');
    const untouched=await first.newPage();
    await untouched.goto(address);
    await expect(untouched.getByLabel('Your name (optional)')).toHaveValue('');
    const name=guest.getByRole('textbox',{name:'Your name (optional)'});
    await expect(name).toHaveValue('');
    await name.fill('Mia\u202eChen');
    await expect(guest.getByRole('alert')).toContainText('single line');
    await name.fill('  Mia Chen  ');
    await expect(guest.getByRole('alert')).toHaveCount(0);
    const photo=readFileSync('static/icon-192.png');
    await name.press('Enter');
    await expect(untouched.getByText('Uploading as Mia Chen')).toBeVisible();
    await untouched.getByLabel('Choose event photos and videos').setInputFiles({name:'camera.png',mimeType:'image/png',buffer:photo});
    await expect(untouched.getByText('1 of 1 saved')).toBeVisible();
    await untouched.getByRole('button',{name:'Change name'}).click();
    await untouched.getByLabel('Your name (optional)').fill('Unsubmitted draft');
    const albumPage=await ownerPage.context().newPage();
    try{
      await albumPage.goto(ownerPage.url());
      const badge=albumPage.locator('.uploader-badge').filter({hasText:'Mia Chen'}).first();
      await expect(badge).toHaveAttribute('title','Uploaded by Mia Chen (guest)');
      await expect(badge).toBeVisible();
      await expect(badge.getByText('Guest',{exact:true})).toBeVisible();
      await expect.poll(()=>badge.locator('span').evaluate(node=>node.scrollWidth<=node.clientWidth)).toBe(true);
      await capture(albumPage,'badge');
    }finally{await albumPage.close();}
    await expect(guest.getByText('Uploading as Mia Chen')).toBeVisible();
    const reopened=await first.newPage();
    try{
      await reopened.goto(address);
      await expect(reopened.getByText('Uploading as Mia Chen')).toBeVisible();
      await expect(reopened.getByRole('textbox')).toHaveCount(0);
      await capture(reopened,'remembered');
      await reopened.getByRole('button',{name:'Change name'}).click();
      const editName=reopened.getByLabel('Your name (optional)');
      await expect(editName).toBeFocused();
      await editName.fill('Mei');
      await reopened.getByRole('button',{name:'Save',exact:true}).click();
      await reopened.reload();
      await expect(reopened.getByText('Uploading as Mei')).toBeVisible();
      await reopened.getByRole('button',{name:'Change name'}).click();
      await editName.clear();
      await reopened.getByRole('button',{name:'Save',exact:true}).click();
      await reopened.reload();
      await expect(reopened.getByText('Uploading without a name')).toBeVisible();
      await reopened.getByRole('button',{name:'Add name'}).click();
      await editName.fill('Mei');
      await editName.press('Enter');
      await expect(reopened.getByText('Uploading as Mei')).toBeVisible();
      await expect(guest.getByText('Uploading as Mei')).toBeVisible();
      await expect(untouched.getByLabel('Your name (optional)')).toHaveValue('Unsubmitted draft');
    }finally{await reopened.close();}
    await expect(other.getByLabel('Your name (optional)')).toHaveValue('');
    await expect(other.getByRole('region',{name:'Guest gallery'})).toHaveCount(0);
    await edit.click();
    await shared.check();
    await expect(downloads).not.toBeChecked();
    await expect(confirm).toBeEnabled();
    await sharing.getByRole('button',{name:'Cancel',exact:true}).click();
    await sameLink();
    await edit.click();
    await expect(sharing.getByRole('radio',{name:/Collect privately/})).toBeChecked();
    await shared.check();
    if(runtime==='hosted')await downloads.check();
    await deadline.click();
    await ownerPage.getByRole('option',{name:'1 day',exact:true}).click();
    await expect(sharing.getByText(/1 upload already added/)).toBeVisible();
    await expect(sharing.getByRole('checkbox')).toHaveCount(1);
    if(evidence)await sharing.screenshot({path:join(evidence,runtime+'-owner-'+info.project.name+'.png'),mask:[field],scale:'css'});
    await confirm.click();
    await sameLink();
    expect(Math.abs((await read()).closes-Date.now()-86400000)).toBeLessThan(60000);
    const refocus=(page:Page)=>page.evaluate(()=>window.dispatchEvent(new Event('focus')));
    await refocus(guest);await refocus(other);
    await expect(guest.getByText(/Anyone with this link can see previews/)).toBeVisible();
    await expect(guest.getByText(/you add\. They can also download the originals/)).toHaveCount(runtime==='hosted'?1:0);
    await refocus(untouched);
    await expect(untouched.getByText('1 of 1 saved')).toBeVisible();
    await untouched.close();
    await expect(guest.getByRole('button',{name:'Open photo 1'})).toBeVisible();
    const thumb=other.getByRole('button',{name:'Open photo 1'});
    await expect(thumb.locator('img.ready')).toBeVisible({timeout:15000});
    await expect(other.getByText('camera.png')).toHaveCount(0);
    await expect(other.getByText(/Mia Chen/)).toHaveCount(0);
    expect(await other.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
    if(evidence){
      await thumb.evaluate(async element=>{await Promise.all(element.getAnimations({subtree:true}).map(animation=>animation.finished));});
      await other.screenshot({path:join(evidence,runtime+'-guest-'+info.project.name+'.png'),scale:'css'});
    }
    let requests=0;
    other.on('request',request=>{if(request.url().endsWith('/download'))requests++;});
    await thumb.click();
    const viewer=other.getByRole('dialog',{name:'Guest preview'});
    await expect(viewer.locator('img.ready')).toBeVisible();
    const original=viewer.getByRole('link',{name:'Download original'});
    const full=viewer.getByRole('button',{name:'View original'}),image=viewer.getByAltText('Full resolution original');
    const zoom=async()=>{
      const button=viewer.getByRole('button',{name:'Zoom in'});
      const width=await button.evaluate(node=>node.clientWidth);
      await button.click();
      const out=viewer.getByRole('button',{name:'Zoom out'});
      await expect.poll(()=>out.evaluate(node=>node.clientWidth)).toBe(width*2);
      await out.click();
    };
    const previewOnly=async()=>{
      const before=requests;
      await expect(original).toHaveCount(0);
      await expect(full).toHaveCount(0);
      await expect(image).toHaveCount(0);
      await zoom();
      expect(requests).toBe(before);
    };
    const verifyDownload=async()=>{
      await expect(full).toBeVisible();
      await zoom();
      expect(requests).toBe(0);
      if(evidence)await viewer.screenshot({path:join(evidence,runtime+'-preview-'+info.project.name+'.png'),scale:'css'});
      const href=await original.getAttribute('href'),url=new URL(href!,other.url()).href;
      expect((await (await other.request.get(url)).body()).equals(photo)).toBe(true);
      // Track the actual object URL lifecycle. Self-hosted CSP allows displaying blobs but blocks fetching them.
      await other.evaluate(()=>{
        const create=URL.createObjectURL.bind(URL),revoke=URL.revokeObjectURL.bind(URL);
        const live=new Map<string,Blob>();
        (window as any).guestImages=live;
        URL.createObjectURL=object=>{
          const address=create(object);
          if(object instanceof Blob)live.set(address,object);
          return address;
        };
        URL.revokeObjectURL=address=>{live.delete(address);revoke(address);};
      });
      // Simulate a format the browser cannot decode. The preview and download must remain usable.
      await other.route(url,route=>route.fulfill({contentType:'application/octet-stream',body:'undecodable'}),{times:1});
      await full.click();
      await expect(viewer.getByRole('alert')).toContainText('Couldn’t display the original');
      await expect(viewer.locator('img.ready')).toBeVisible();
      await expect(original).toBeVisible();
      await full.click();
      await expect(image).toBeVisible();
      const displayed=await image.evaluate(async(img:HTMLImageElement)=>({
        width:img.naturalWidth,bytes:Array.from(new Uint8Array(await (window as any).guestImages.get(img.src).arrayBuffer()))
      }));
      expect(displayed.width).toBe(192);
      expect(Buffer.from(displayed.bytes).equals(photo)).toBe(true);
      expect(requests).toBe(2);
      if(evidence)await viewer.screenshot({path:join(evidence,runtime+'-original-'+info.project.name+'.png'),scale:'css'});
      await zoom();
      const blob=await image.getAttribute('src');
      await viewer.getByRole('button',{name:'Show preview'}).click();
      await expect(image).toHaveCount(0);
      await expect(viewer.locator('img.ready')).toBeVisible();
      expect(await other.evaluate(url=>(window as any).guestImages.has(url),blob)).toBe(false);
      // A delayed response must not replace the preview after cancellation.
      let release!:()=>void;
      const gate=new Promise<void>(resolve=>{release=resolve;});
      await other.route(url,async route=>{await gate;await route.fulfill({body:photo,contentType:'application/octet-stream'}).catch(()=>{});},{times:1});
      try{
        await full.click();
        await expect.poll(()=>requests).toBe(3);
        await viewer.getByRole('button',{name:'Cancel loading'}).click();
      }finally{release();}
      await expect(full).toBeVisible();
      await expect(image).toHaveCount(0);
      await full.click();
      await expect(image).toBeVisible();
      return url;
    };
    const previous=runtime==='hosted'?await verifyDownload():null;
    if(!previous)await previewOnly();
    const shown=previous?await image.getAttribute('src'):null;
    await edit.click();
    if(previous){
      await downloads.uncheck();
      await save.click();
    }else{
      await downloads.check();
      await sharing.getByRole('button',{name:'Allow downloads',exact:true}).click();
    }
    await sameLink();
    await refocus(other);
    await expect(viewer).toHaveCount(0);
    if(shown)expect(await other.evaluate(url=>(window as any).guestImages.has(url),shown)).toBe(false);
    await thumb.click();
    await expect(viewer.locator('img.ready')).toBeVisible();
    if(previous){
      await previewOnly();
      expect((await other.request.get(previous)).status()).toBe(404);
    }else await verifyDownload();
    await edit.click();
    await sharing.getByRole('radio',{name:/Collect privately/}).check();
    await expect(confirm).toHaveCount(0);
    await save.click();
    await sameLink();
    await refocus(other);
    await expect(other.getByText(/Uploads are private now/)).toBeVisible();
    await expect(viewer).toHaveCount(0);
    await expect(thumb).toHaveCount(0);
    await refocus(guest);
    await expect(guest.getByText(/Uploads are private now/)).toBeVisible();
    // Stop after the bytes arrive and before completion. A new anonymous selection
    // must start fresh, but the explicit retry must retain its original identity.
    const file={name:'resume.png',mimeType:'image/png',buffer:photo};
    const picker=other.getByLabel('Choose event photos and videos');
    await other.getByLabel('Your name (optional)').fill('You');
    let interruptedId='';
    await other.route('**/collect/uploads/*/complete',route=>{
      interruptedId=new URL(route.request().url()).pathname.split('/').at(-2)!;
      return route.fulfill({status:403,json:{error:'Interrupted for test'}});
    },{times:1});
    await picker.setInputFiles(file);
    const retry=other.getByRole('button',{name:'Retry resume.png'});
    await expect(retry).toBeVisible();
    expect(interruptedId).not.toBe('');
    await other.getByRole('button',{name:'Change name'}).click();
    await other.getByLabel('Your name (optional)').clear();
    await other.getByRole('button',{name:'Save',exact:true}).click();
    await expect(other.getByText('Uploading without a name')).toBeVisible();
    await picker.setInputFiles(file);
    await expect(other.getByText('1 of 2 saved')).toBeVisible();
    const entries=async()=>(await (await ownerPage.request.get(endpointUrl.slice(0,-'/event'.length))).json()).entries;
    const anonymous=await entries();
    expect(anonymous.some((item:any)=>item.id===interruptedId)).toBe(false);
    expect(anonymous.some((item:any)=>item.uploader.name==='Guest uploader')).toBe(true);
    await retry.click();
    await expect(other.getByText('2 of 2 saved')).toBeVisible();
    expect((await entries()).find((item:any)=>item.id===interruptedId).uploader).toMatchObject({kind:'guest',name:'You'});
    const ownerAlbum=await ownerPage.context().newPage();
    try{
      await ownerAlbum.goto(ownerPage.url());
      const badge=ownerAlbum.locator('.uploader-badge[title="Uploaded by You (guest)"]');
      await expect(badge.getByText('Guest',{exact:true})).toBeVisible();
      await expect(badge.getByText('You',{exact:true})).toBeVisible();
      await capture(ownerAlbum,'guest-identity');
    }finally{await ownerAlbum.close();}
    // Hold the first tab on its old state while another tab replaces the scoped cookie.
    await guest.route('**/collect',route=>route.abort());
    await sharing.getByRole('button',{name:'Close uploads'}).click();
    await expect(sharing.getByRole('radio',{name:/Collect privately/})).toBeChecked();
    await refocus(other);
    await expect(other.getByRole('alert')).toContainText('closed');
    await expect(thumb).toHaveCount(0);
    await sharing.getByRole('button',{name:'Create add-photos link'}).click();
    const replacement=await field.inputValue();
    expect(replacement!==address).toBe(true);
    const fresh=await first.newPage();
    await fresh.goto(replacement);
    await expect(fresh.getByText(/Uploads are private now/)).toBeVisible();
    await expect(fresh.getByLabel('Your name (optional)')).toHaveValue('');
    // A storage policy may block remembering a name without blocking uploads.
    await fresh.addInitScript(()=>{
      const read=Storage.prototype.getItem,write=Storage.prototype.setItem;
      Storage.prototype.getItem=function(key){if(key.startsWith('openbacky:guest-name:'))throw new DOMException('Blocked','SecurityError');return read.call(this,key);};
      Storage.prototype.setItem=function(key,value){if(key.startsWith('openbacky:guest-name:'))throw new DOMException('Blocked','SecurityError');write.call(this,key,value);};
    });
    await fresh.reload();
    await fresh.getByLabel('Your name (optional)').fill('Zoë');
    await fresh.getByLabel('Choose event photos and videos').setInputFiles({name:'second.png',mimeType:'image/png',buffer:photo});
    await expect(fresh.getByText('1 of 1 saved')).toBeVisible();
    await fresh.reload();
    await expect(fresh.getByLabel('Your name (optional)')).toHaveValue('');
    let reserved=false;
    guest.on('request',request=>{if(request.method()==='POST'&&request.url().endsWith('/collect/uploads')&&request.postDataJSON().action!=='resume')reserved=true;});
    await guest.getByLabel('Choose event photos and videos').setInputFiles({name:'camera.png',mimeType:'image/png',buffer:photo});
    await expect(guest.getByText(/This link was replaced/)).toBeVisible();
    expect(reserved).toBe(false);
    // Only the explicit replacement action can invalidate the active address.
    await sharing.getByRole('button',{name:'Create new link'}).click();
    await expect(sharing.getByRole('radio',{name:/Collect privately/})).toBeChecked();
    await deadline.click();
    await ownerPage.getByRole('option',{name:'7 days',exact:true}).click();
    expect((await read()).collectKey===new URL(replacement).hash.slice(1)).toBe(true);
    await sharing.getByRole('button',{name:'Replace link',exact:true}).click();
    await expect(edit).toBeEnabled();
    const confirmed=await field.inputValue();
    expect(confirmed!==replacement).toBe(true);
    expect(Math.abs((await read()).closes-Date.now()-7*86400000)).toBeLessThan(60000);
    // Set a real deadline through the owner's API, then leave the panel open past expiry.
    const owner=sharing.page(),albumId=new URL(replacement).searchParams.get('event');
    const endpoint=new URL('/api/albums/'+albumId+'/event',owner.url()).href;
    const active=(await (await owner.request.get(endpoint)).json()).event;
    const closes=Date.now()+6000;
    const extended=await owner.request.post(endpoint,{headers:{'X-Openbacky':'1'},data:{
      action:'extend',collectionId:active.collectionId,title:active.title,closes
    }});
    expect(extended.ok()).toBe(true);
    expect((await extended.json()).event.closes).toBe(closes);
    await owner.reload();
    await owner.getByRole('button',{name:'Share album',exact:true}).click();
    await sharing.getByRole('tab',{name:'Link',exact:true}).click();
    await sharing.getByRole('radio',{name:/Anyone can add photos/}).check();
    await expect(edit).toBeEnabled();
    expect(await field.inputValue()===confirmed).toBe(true);
    await expect(sharing.getByRole('button',{name:'Create add-photos link'})).toBeVisible({timeout:8000});
    await expect(edit).toHaveCount(0);
  }finally{await first.close();await second.close();}
}
