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
    const photo=readFileSync('static/icon-192.png');
    await guest.getByLabel('Choose event photos and videos').setInputFiles({name:'camera.png',mimeType:'image/png',buffer:photo});
    await expect(guest.getByText('1 of 1 saved')).toBeVisible();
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
    await expect(guest.getByText('1 of 1 saved')).toBeVisible();
    await expect(guest.getByRole('button',{name:'Open photo 1'})).toBeVisible();
    const thumb=other.getByRole('button',{name:'Open photo 1'});
    await expect(thumb.locator('img.ready')).toBeVisible({timeout:15000});
    await expect(other.getByText('camera.png')).toHaveCount(0);
    expect(await other.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
    if(evidence){
      await thumb.evaluate(async element=>{await Promise.all(element.getAnimations({subtree:true}).map(animation=>animation.finished));});
      await other.screenshot({path:join(evidence,runtime+'-guest-'+info.project.name+'.png'),scale:'css'});
    }
    await thumb.click();
    const viewer=other.getByRole('dialog',{name:'Guest preview'});
    await expect(viewer.locator('img.ready')).toBeVisible();
    const original=viewer.getByRole('link',{name:'Download original'});
    const verifyDownload=async()=>{
      const href=await original.getAttribute('href'),url=new URL(href!,other.url()).href;
      expect((await (await other.request.get(url)).body()).equals(photo)).toBe(true);
      return url;
    };
    const previous=runtime==='hosted'?await verifyDownload():null;
    if(!previous)await expect(original).toHaveCount(0);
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
    await thumb.click();
    await expect(viewer.locator('img.ready')).toBeVisible();
    if(previous){
      await expect(original).toHaveCount(0);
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
    let reserved=false;
    guest.on('request',request=>{if(request.method()==='POST'&&request.url().endsWith('/collect/uploads'))reserved=true;});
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
