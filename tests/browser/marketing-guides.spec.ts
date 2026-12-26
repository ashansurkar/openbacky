import {expect,test} from '@playwright/test';

const origin=process.env.MARKETING_URL||'http://127.0.0.1:8276';
const guides=['group-photos','whatsapp-originals','free-up-android-space','self-hosted-photo-storage'];
test.beforeAll(async()=>{test.skip(!(await fetch(origin).then(response=>response.ok,()=>false)),'Start the marketing preview first.');});

test('the homepage leads to all photo guides and the trust page, even without JavaScript',async({browser,request})=>{
  const page=await browser.newPage({javaScriptEnabled:false,viewport:{width:360,height:760}});
  try{
    const sitemap=await (await request.get(origin+'/sitemap.xml')).text();
    await page.goto(origin);
    const whatsappSteps=/Send link.*Upload and get link.*Send link.*WhatsApp.*Copy link.*paste/s;
    await expect(page.locator('#answer-whatsapp')).toContainText(whatsappSteps);
    await page.locator('footer a[href="/guides/"]').click();
    for(const path of ['/guides/',...guides.map(name=>'/guides/'+name+'/'),'/trust/']){
      if(path!=='/guides/'){
        await page.goto(origin+'/guides/');
        await page.locator('main a[href="'+path+'"]').first().click();
      }
      await expect(page).toHaveURL(origin+path);
      await expect(page.locator('h1')).toBeVisible();
      await expect(page.locator('link[rel=canonical]')).toHaveAttribute('href','https://openbacky.com'+path);
      expect(sitemap).toContain('<loc>https://openbacky.com'+path+'</loc>');
      await expect(page.locator('main a[href^="https://play.google.com/"]:not([rel~="noreferrer"]),main a[href^="https://github.com/"]:not([rel~="noreferrer"])')).toHaveCount(0);
      if(path==='/guides/whatsapp-originals/'){
        await expect(page.locator('.legal-intro')).toContainText(whatsappSteps);
        await expect(page.locator('#send')).toContainText(whatsappSteps);
      }
      if(path==='/guides/free-up-android-space/'){
        const intro=page.locator('.legal-hero');
        const download=intro.getByRole('link',{name:'Get openBacky for Android'});
        await expect(download).toBeInViewport({ratio:1});
        await expect(download).toHaveAttribute('href','https://play.google.com/store/apps/details?id=app.openbacky.android');
        const verify=intro.getByRole('link',{name:'Check a downloaded photo'});
        await expect(verify).toBeInViewport({ratio:1});
        await expect(verify).toHaveAttribute('href','/trust/#check');
      }
      if(path==='/trust/'){
        await expect(page.locator('#access')).toContainText(/album name and cover photo before sign-in/);
        await expect(page.locator('#access')).toContainText(/Show name and cover in chat is on by default.*Turn it off/);
        await expect(page.locator('#access')).toContainText(/Send link.*Android.*30 days/);
        await expect(page.locator('#access')).toContainText('until you revoke');
      }
      if(path==='/guides/group-photos/'){
        await expect(page.locator('#invite')).toContainText(/email guest.*browser.*code/);
        await expect(page.locator('#invite')).toContainText('view-only invitation');
        await expect(page.locator('#view')).toContainText(/Email guests use their own invitation/);
      }
      expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
    }
    await expect(page.locator('#manual-check')).toBeVisible();
    await expect(page.locator('#photo-check')).toBeHidden();
  }finally{await page.close();}
});

test('pricing names photo backup and cloud storage in search and social previews',async({page})=>{
  await page.goto(origin+'/pricing/');
  const title='Photo Backup & Cloud Storage Pricing | openBacky';
  await expect(page).toHaveTitle(title);
  await expect(page.locator('meta[property="og:title"]')).toHaveAttribute('content',title);
  await expect(page.locator('meta[name="twitter:title"]')).toHaveAttribute('content',title);
});

test('the static HTML gives readers and search engines the same titles, summaries and guide links',async({browser})=>{
  const page=await browser.newPage({javaScriptEnabled:false});
  try{
    const titles=new Set<string>(),descriptions=new Set<string>();
    const articles=new Map<string,string>();
    for(const path of ['/','/trust/','/guides/',...guides.map(name=>'/guides/'+name+'/')]){
      await page.goto(origin+path);
      const url='https://openbacky.com'+path;
      const title=await page.title(),heading=await page.locator('main h1').textContent();
      const description=await page.locator('meta[name=description]').getAttribute('content');
      expect(title).toContain('openBacky');
      expect(description).toBeTruthy();
      expect(titles.has(title)).toBe(false);
      expect(descriptions.has(description!)).toBe(false);
      titles.add(title);descriptions.add(description!);
      await expect(page.locator('main h1')).toHaveAccessibleName(heading!);
      await expect(page.locator(path==='/'?'.intro .lede':'.legal-intro')).toBeVisible();
      await expect(page.locator('link[rel=canonical]')).toHaveAttribute('href',url);
      await expect(page.locator('meta[property="og:title"]')).toHaveAttribute('content',title);
      await expect(page.locator('meta[property="og:description"]')).toHaveAttribute('content',description!);
      await expect(page.locator('meta[property="og:url"]')).toHaveAttribute('content',url);
      const data=JSON.parse((await page.locator('script[type="application/ld+json"]').textContent())!);
      expect(data).toMatchObject({'@context':'https://schema.org',url,description,inLanguage:'en'});
      if(path==='/'){
        expect(data).toMatchObject({'@type':'WebSite',name:'openBacky'});
        expect(heading).toBe('Back up photos. Share albums.');
        await expect(page.locator('.qs h3 button[disabled][aria-expanded="true"]')).toHaveCount(10);
        for(const name of guides)await expect(page.locator('main a[href="/guides/'+name+'/"]').first()).toBeVisible();
      }else if(path==='/trust/'){
        expect(data).toMatchObject({'@type':'WebPage',name:heading});
        await expect(page.locator('.legal-intro')).toContainText('not end-to-end encrypted');
      }else if(path==='/guides/'){
        expect(data).toMatchObject({'@type':'CollectionPage',name:heading});
        expect(data.hasPart).toHaveLength(guides.length);
        for(const item of data.hasPart)articles.set(item.url,item.headline);
      }else{
        expect(data).toMatchObject({'@type':'Article',headline:heading,mainEntityOfPage:url,isPartOf:{url:'https://openbacky.com/guides/'}});
        expect(articles.get(url)).toBe(heading);
      }
    }
  }finally{await page.close();}
});

test('photo comparison checks contents locally, reports errors and clears stale results',async({page})=>{
  await page.goto(origin+'/trust/');
  const file=(data:string,name='image.jpg')=>({name,mimeType:'image/jpeg',buffer:Buffer.from(data)});
  const check=page.locator('#photo-check'),original=check.getByLabel('Original photo'),download=check.getByLabel('Downloaded photo');
  const status=check.getByRole('status'),requests:string[]=[];
  await expect(check).toBeVisible();
  page.on('request',request=>requests.push(request.url()));
  await original.setInputFiles(file('abc'));
  await expect(status).toContainText('Choose the downloaded');
  await download.setInputFiles(file('abc','saved-copy.jpg'));
  await expect(status).toContainText('files match');
  await check.locator('summary').click();
  await expect(check.locator('dd')).toHaveText(Array(2).fill('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad'));
  await download.setInputFiles(file('abd'));
  await expect(status).toContainText('files differ');
  await original.setInputFiles(file(''));
  await expect(status).toContainText('non-empty');
  await expect(check.locator('dd')).toHaveCount(0);
  await check.getByRole('button',{name:'Clear both files'}).click();
  await expect(original).toBeFocused();
  await expect(download).toHaveValue('');
  await expect(original).toHaveValue('');
  await expect(status).toBeEmpty();
  expect(requests).toEqual([]);
});
