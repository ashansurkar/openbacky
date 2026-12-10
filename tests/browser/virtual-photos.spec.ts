import {test,expect,type Page} from '@playwright/test';
import {pathToFileURL} from 'node:url';
import {resolve,join} from 'node:path';
import {mkdirSync} from 'node:fs';

test.use({timezoneId:'UTC'});
const file=pathToFileURL(resolve(process.env.VISUAL_PREVIEW_FILE||'.preview/index.html')).href;
const evidence=process.env.VIRTUAL_PHOTOS_EVIDENCE;
const loaded=(page:Page)=>page.locator('.library-count').first().textContent().then(label=>parseInt(label!.replaceAll(',','')));

async function seedPhotos(page:Page,phone:boolean){
  await page.goto(file+'?controls=hide'+(phone?'&phone=1':'')+'#/library');
  await expect(page.locator('.media-card').first()).toBeVisible();
  await page.evaluate(()=>{
    const original=window.fetch.bind(window),day=86400000;
    const photos=Array.from({length:2000},(_,i)=>({id:'window-photo-'+i,name:'Grid photo '+i+'.jpg',kind:'file',mime:'image/jpeg',preview_kind:'image',size:100,
      created:Date.UTC(2026,11,7,12)-i*day,modified:0,parent:null,connector_id:null}));
    window.fetch=async(input,init)=>{
      const url=new URL(input instanceof Request?input.url:String(input),'https://visual-preview.invalid');
      if(url.pathname==='/api/entries/window-photo-0/favourite')return Response.json({favourite:true});
      if(url.pathname==='/api/library-feed'){
        const offset=Number(url.searchParams.get('cursor'))||0,limit=Number(url.searchParams.get('limit'))||100;
        return Response.json({entries:photos.slice(offset,offset+limit),nextCursor:offset+limit<photos.length?String(offset+limit):null,limit,breadcrumbs:[]});
      }
      return original(input,init);
    };
  });
  if(phone)await page.getByRole('button',{name:/^Refresh/}).first().click();
  else await page.getByRole('button',{name:'Recently added',exact:true}).click();
  await expect(page.getByRole('button',{name:/^Preview Grid photo 0\.jpg/})).toBeAttached();
}

for(const phone of [false,true]){
  test((phone?'Android Photos':'desktop Photos')+' windows a long gallery during date jumps, paging and return scrolling',async({page},info)=>{
    await page.setViewportSize(phone?{width:390,height:844}:{width:1440,height:900});
    await page.emulateMedia({reducedMotion:'reduce'});
    await seedPhotos(page,phone);
    const cards=page.locator('.media-card'),first=page.locator('[data-entry-id="window-photo-0"]');
    const firstLoaded=await loaded(page);
    await first.locator('.favourite-button').press('Enter');
    await expect(first.locator('.tile-star')).toBeAttached();
    await page.getByRole('button',{name:'View options'}).click();
    await page.getByRole('dialog',{name:'View options'}).getByRole('button',{name:'Jump to a date',exact:true}).click();
    await page.getByRole('dialog',{name:'Jump to a date'}).getByLabel('Or pick a day').fill('2024-05-10');
    const index=(Date.UTC(2026,11,7)-Date.UTC(2024,4,10))/86400000,target=page.locator('[data-entry-id="window-photo-'+index+'"]');
    await expect(target).toBeInViewport();await expect.poll(()=>loaded(page)).toBeGreaterThan(900);
    if(phone)await expect(page.getByRole('button',{name:/Jump to a date, currently May 2024/})).toBeAttached();
    const afterJump=await loaded(page),mounted=await cards.count();
    if(evidence){
      mkdirSync(evidence,{recursive:true});
      await page.screenshot({path:join(evidence,info.project.name+'-'+(phone?'phone':'desktop')+'.png')});
      console.log(JSON.stringify({phone,firstLoaded,afterJump,mounted}));
    }
    await expect(first).toHaveCount(0);expect(mounted).toBeLessThan(150);
    const heading=page.getByRole('heading',{name:'May 2024',exact:true});
    const checkbox=heading.locator('..').getByRole('checkbox');await checkbox.check();
    await page.getByRole('button',{name:'Load more media',exact:true}).click();
    await expect.poll(()=>loaded(page)).toBeGreaterThan(afterJump);
    await page.evaluate(()=>scrollTo(0,0));
    await expect(first).toBeInViewport();
    await expect(first.locator('.tile-star')).toBeAttached();
    await expect(target).toHaveCount(0);
    await page.evaluate(()=>scrollTo(0,document.documentElement.scrollHeight));
    await expect(first).toHaveCount(0);
    expect(await cards.count()).toBeLessThan(150);
    // The selection summary survives unmounting every photo in the selected month.
    await expect(page.getByRole('region',{name:'Selected file actions'})).toBeVisible();
  });
}

test('an ungrouped Photos grid keeps keyboard focus and the current photo across a resize',async({page,browserName})=>{
  await page.setViewportSize({width:1440,height:900});
  await page.emulateMedia({reducedMotion:'reduce'});
  await seedPhotos(page,false);
  await page.getByRole('button',{name:'View options'}).click();
  const options=page.getByRole('dialog',{name:'View options'});
  await options.getByRole('group',{name:'Group by',exact:true}).getByRole('button',{name:'None',exact:true}).click();
  await options.getByRole('button',{name:'Jump to a date',exact:true}).click();
  await page.getByRole('dialog',{name:'Jump to a date'}).getByLabel('Or pick a day').fill('2024-05-10');
  const target=page.locator('[data-entry-id="window-photo-941"]');
  await expect(target).toBeInViewport();
  const preview=target.locator('.media-preview'),favourite=target.locator('.favourite-button');
  await favourite.focus();
  await page.setViewportSize({width:390,height:844});
  await expect(target).toBeInViewport();
  await expect(favourite).toBeFocused();
  await preview.focus();
  await page.evaluate(()=>scrollTo(0,0));
  const newest=page.locator('[data-entry-id="window-photo-0"]');
  await expect(newest).toBeInViewport();
  await expect(preview).toBeFocused();
  // Reflow again while the focused row is far outside the viewport.
  await page.setViewportSize({width:1440,height:900});
  await expect(preview).toBeFocused();
  await expect(newest).toBeInViewport();
  await page.keyboard.press(browserName==='webkit'?'Alt+Tab':'Tab');
  await expect.poll(()=>target.evaluate(node=>node.contains(document.activeElement))).toBe(true);
  await expect(target).toBeInViewport();
  expect(await page.locator('.media-card').count()).toBeLessThan(150);
});
