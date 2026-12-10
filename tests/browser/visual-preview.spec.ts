import {test,expect} from '@playwright/test';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {mkdirSync} from 'node:fs';
import {sampleToken} from '../../preview/fixtures';

const file=pathToFileURL(resolve(process.env.VISUAL_PREVIEW_FILE||'.preview/index.html')).href;
const routes=['/library','/library?mode=documents','/library?mode=files','/albums','/albums/00000000-0000-4000-8000-000000000040','/inbox','/received','/received/00000000-0000-4000-8000-000000000050','/received/00000000-0000-4000-8000-000000000051','/shares','/shared','/shared?show=links','/you','/library?sort=uploaded','/search','/storage','/users','/account','/billing','/trash','/activity','/operations','/device-backup','/config','/s/'+sampleToken,'/guest/00000000-0000-4000-8000-000000000095','/folder-guest/00000000-0000-4000-8000-000000000096'];
test.use({serviceWorkers:'block'});
test('single HTML opens directly, renders real app screens and makes no network requests',async({page},info)=>{
 const errors:string[]=[],network:string[]=[];page.on('pageerror',error=>{if(!/^ResizeObserver loop/.test(error.message))errors.push(error.message);});// WebKit reports a benign ResizeObserver loop notice.
 page.on('request',request=>{if(/^https?:/.test(request.url()))network.push(request.method()+' '+request.url());});
 for(const route of routes){
  await page.goto(file+'?controls=hide#'+route);await expect(page.locator('#app')).not.toBeEmpty();
  await expect(page.locator('.auth-entry')).toHaveCount(0);
  await expect(page.locator('.whale-loader.fullscreen')).toHaveCount(0);
  await page.waitForTimeout(100);
  expect(errors,route).toEqual([]);
  expect(await page.evaluate(()=>(window as any).__openbackyPreview.unhandled),route).toEqual([]);
 }
 expect(network).toEqual([]);
 await page.setViewportSize({width:1280,height:844});await page.goto(file+'?controls=hide#/library');await expect(page.locator('.media-card')).toHaveCount(20);
 // Thumbnails load as they come into view, so bring each tile on screen before expecting all of them.
 for(const card of await page.locator('.media-card').all())await card.scrollIntoViewIfNeeded();await expect(page.locator('.media-card img.ready')).toHaveCount(20);await page.evaluate(()=>scrollTo(0,0));
 await expect(page.locator('body')).toHaveCSS('background-color','rgb(246, 244, 241)');
 for(const width of [390,1280]){await page.setViewportSize({width,height:844});const evidence='factory/evidence/static-preview-1020a/after';mkdirSync(evidence,{recursive:true});await page.screenshot({path:resolve(evidence,info.project.name+'-'+width+'.png')});expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);}
});
test('sample selection, preview, folder creation and reset work without an API',async({page})=>{
 await page.goto(file+'?controls=hide#/library');await expect(page.locator('.media-card')).toHaveCount(20);
 await page.getByRole('button',{name:'Select',exact:true}).click();await page.getByRole('button',{name:'Select all',exact:true}).click();await expect(page.getByRole('region',{name:'Selected file actions'})).toContainText('20 selected');
 await page.getByRole('button',{name:'Clear selection',exact:true}).click();await page.locator('.media-preview').first().click();await expect(page.locator('.media-viewer')).toBeVisible();await page.getByRole('button',{name:'Close preview',exact:true}).focus();await page.keyboard.press('Escape');await expect(page.locator('.media-viewer')).toHaveCount(0);
 await page.setViewportSize({width:1280,height:844});await page.locator('.library-add').click().then(()=>page.getByRole('button',{name:'New folder',exact:true}).click());await page.getByPlaceholder('Folder name').fill('Preview folder');await page.getByRole('button',{name:'Create folder',exact:true}).click();
 await page.getByRole('navigation',{name:'Main navigation'}).getByRole('link',{name:'Files',exact:true}).click();await expect(page.getByText('Preview folder',{exact:true})).toBeVisible();
 await page.reload();await expect(page.getByText('Preview folder',{exact:true})).toHaveCount(0);
});

test('video, PDF download, phone sample and loading state work without live services',async({page})=>{
 const network:string[]=[];page.on('request',request=>{if(/^https?:/.test(request.url()))network.push(request.url());});
 await page.goto(file+'?controls=hide#/library');await page.getByRole('button',{name:'Preview Weekend highlights.mp4',exact:true}).click();
 await expect(page.locator('video')).toBeVisible();await expect.poll(()=>page.locator('video').evaluate((node:HTMLVideoElement)=>node.readyState)).toBeGreaterThanOrEqual(1);
 await page.goto(file+'?controls=hide#/library?mode=documents');await page.locator('.file-row').filter({hasText:'Weekend packing list.pdf'}).locator('.file-name').click();await expect(page.locator('.media-viewer')).toContainText('Weekend packing list.pdf');
 const download=page.waitForEvent('download');await page.getByRole('link',{name:'Original',exact:true}).click();expect((await download).suggestedFilename()).toBe('Weekend packing list.pdf');
 await page.goto(file+'?phone=1&controls=hide#/device-backup');await expect(page.getByRole('region',{name:'Device backup',exact:true})).toBeVisible();await expect(page.getByText('Use the Android app',{exact:true})).toHaveCount(0);
 await expect.poll(()=>page.evaluate(()=>(window as any).__openbackyPreview.phoneCalls)).toContain('getStatus');
 await page.goto(file+'?state=loading&controls=hide#/library');await expect(page.getByRole('status',{name:'Loading your library…'})).toBeVisible();
 expect(network).toEqual([]);
});
test('preview controls expose empty and error states without a login',async({page})=>{
 await page.goto(file+'?state=empty&controls=hide#/library');await expect(page.getByText('Your media will appear here.',{exact:true})).toBeVisible();
 await page.goto(file+'?state=error&controls=hide#/library');await expect(page.getByRole('alert')).toContainText('Sample error');
 await page.goto(file+'?session=login&controls=hide#/login');await expect(page.locator('.auth-entry')).toBeVisible();
});

test('inspector changes role and fixtures, and sample actions still work fully offline',async({page,context})=>{
 await page.goto(file+'#/library');await page.getByText('Sample preview',{exact:true}).click();
 await page.locator('#preview-state').selectOption('empty');await expect(page.getByText('Your media will appear here.',{exact:true})).toBeVisible();
 await page.getByText('Sample preview',{exact:true}).click();await page.locator('#preview-state').selectOption('populated');await expect(page.locator('.media-card')).toHaveCount(20);
 await page.getByText('Sample preview',{exact:true}).click();await Promise.all([page.waitForURL(url=>url.searchParams.get('role')==='member'),page.getByRole('combobox',{name:'Role',exact:true}).selectOption('member')]);await expect(page.locator('.media-card')).toHaveCount(20);
 await expect.poll(()=>page.evaluate(async()=>(await(await(window as any).__openbackyPreview.request('/api/auth/status')).json()).user.role)).toBe('MEMBER');
 // WebKit's driver cannot navigate file:// while its offline switch is set;
 // exercise the already-loaded standalone document with the network disabled.
 await context.setOffline(true);await expect(page.locator('.media-card')).toHaveCount(20);
 await page.getByRole('button',{name:'Select',exact:true}).click();await page.getByRole('button',{name:'Select all',exact:true}).click();await expect(page.getByRole('region',{name:'Selected file actions'})).toContainText('20 selected');
 const blocked=await page.evaluate(async()=>{try{await fetch('https://example.test/api/write',{method:'POST'});return false;}catch{return true;}});expect(blocked).toBe(true);
 await context.setOffline(false);
});
