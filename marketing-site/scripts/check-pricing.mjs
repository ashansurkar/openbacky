import {chromium,firefox,webkit} from '@playwright/test';

const target=process.argv[2];
if(!target||!['127.0.0.1','localhost'].includes(new URL(target).hostname))throw Error('Pass the isolated local marketing preview URL.');
const pricing=new URL('/pricing/',target).href;
const widths=[320,390,522,768,1024,1440];
const settle=page=>page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
function assert(value,message){if(!value)throw Error(message);}
const engines=[['Chromium',chromium],['WebKit',webkit],['Firefox',firefox]];
const selected=process.argv[3];
if(selected&&!engines.some(([name])=>name===selected))throw Error('Optional browser must be Chromium, WebKit or Firefox.');
let layouts=0;
for(const [name,engine] of engines.filter(([name])=>!selected||name===selected)){
  const browser=await engine.launch();
  try{
    const page=await browser.newPage();
    await page.addInitScript(()=>sessionStorage.setItem('openbacky-marketing-motion','paused'));
    const errors=[];page.on('pageerror',error=>errors.push(error.message));
    for(const width of widths){
      await page.setViewportSize({width,height:900});await page.goto(pricing);
      await page.evaluate(()=>{document.documentElement.style.scrollBehavior='auto';return document.fonts.ready;});await settle(page);
      const nav=await page.locator('.nav-app').boundingBox();
      assert(nav.x>=0&&nav.x+nav.width<=width+1,`${name} ${width}px app navigation is clipped`);
      for(const section of ['.room-hero','#compare','.room-ownership','.room-self-host','.room-faq']){
        await page.locator(section).scrollIntoViewIfNeeded();await settle(page);
        assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),`${name} ${width}px overflow in ${section}`);
      }
      const prices=await page.locator('[data-plan-price]').allTextContents();
      assert(JSON.stringify(prices)===JSON.stringify(['$0','$30','$48','$99']),`${name} ${width}px incorrect annual prices: ${prices}`);
      const periods=await page.locator('[data-plan-period]').allTextContents();
      assert(periods[0]==='forever'&&periods.slice(1).every(value=>value==='/ year'),`${name}: annual price periods are incorrect`);
      assert(await page.locator('input[name="billing"]').count()===0,`${name}: billing-period selector remains`);
      assert((await page.locator('.room-availability').textContent()).includes('including applicable tax'),`${name}: tax disclosure missing`);
      for(const plan of await page.locator('.room-plan').all()){
        const link=plan.locator('.room-plan-action'),box=await link.boundingBox();
        assert(box.x>=0&&box.x+box.width<=width+1&&box.height>=44,`${name} ${width}px plan action does not fit or is too small`);
        assert(await link.getAttribute('href')===((await plan.locator('h3').textContent())==='Free'?'https://app.openbacky.com':'https://app.openbacky.com/billing'),`${name}: incorrect plan destination`);
      }
      assert((await page.locator('.room-availability').textContent()).includes('renew yearly through Paddle'),`${name}: missing paid availability disclosure`);
      const question=page.getByText('What does “My storage” mean?',{exact:true});await question.focus();await page.keyboard.press('Enter');
      assert(await question.evaluate(element=>element.parentElement.open),`${name}: keyboard FAQ failed`);await page.keyboard.press('Enter');
      assert(await page.locator('.room-self-host a').getAttribute('href')==='https://github.com/ashishventures/openbacky',`${name}: self-host destination changed`);
      const home=await page.locator('.self-host-home').boundingBox(),rack=await page.locator('.self-host-rack').boundingBox();
      assert(home.width>=250&&rack.width>=50,`${name} ${width}px house or server is too small`);
      assert(rack.x>home.x&&rack.x+rack.width<home.x+home.width&&rack.y>home.y&&rack.y+rack.height<home.y+home.height,`${name}: server does not sit inside the house visual`);
      assert((await page.locator('.self-host-facts').textContent()).includes('Free · MIT license'),`${name}: self-host license not visible`);
      assert(await page.locator('img').evaluateAll(images=>images.every(image=>image.complete&&image.naturalWidth>0)),`${name} ${width}px missing image`);
      layouts++;
    }
    await page.locator('.room-hero').scrollIntoViewIfNeeded();await settle(page);
    assert(await page.locator('[data-motion-toggle]').count()===0,`${name}: motion control still exists`);
    assert(!await page.locator('body').evaluate(element=>element.classList.contains('motion-paused')),`${name}: old stored pause prevents automatic motion`);
    assert(await page.locator('.room-backy').evaluate(element=>getComputedStyle(element).animationPlayState)==='running',`${name}: Backy does not start automatically`);
    const before=await page.locator('.room-hero').getAttribute('style');
    await page.evaluate(()=>window.scrollBy(0,150));await settle(page);
    assert(await page.locator('.room-hero').getAttribute('style')!==before,`${name}: automatic scroll drift is inactive`);
    await page.locator('.room-self-host').scrollIntoViewIfNeeded();await settle(page);
    assert(await page.locator('.self-host-light').first().evaluate(element=>getComputedStyle(element).animationPlayState)==='running',`${name}: server light does not start automatically`);
    await page.goto(new URL('/',target).href);
    assert(await page.locator('[data-motion-toggle]').count()===0,`${name}: home still has a motion control`);
    assert(!await page.locator('body').evaluate(element=>element.classList.contains('motion-paused')),`${name}: motion not automatic on home navigation`);
    await page.goto(pricing);
    await page.emulateMedia({reducedMotion:'reduce'});await settle(page);
    assert(await page.locator('.room-backy').evaluate(element=>getComputedStyle(element).animationName)==='none',`${name}: reduced-motion Backy still animates`);
    assert(await page.locator('.self-host-light').first().evaluate(element=>getComputedStyle(element).animationName)==='none',`${name}: reduced-motion server light still animates`);
    assert(await page.locator('.room-byo [data-plan-price]').textContent()==='$30',`${name}: reduced motion disables price control`);
    await page.emulateMedia({reducedMotion:'no-preference'});await settle(page);
    assert(!await page.locator('body').evaluate(element=>element.classList.contains('motion-paused')),`${name}: motion did not restart after reduced motion was disabled`);
    const noJs=await browser.newPage({javaScriptEnabled:false,viewport:{width:390,height:844}});await noJs.goto(pricing);
    assert(await noJs.locator('input[name="billing"]').count()===0,`${name}: billing control shown without JS`);
    assert(await noJs.locator('[data-motion-toggle]').count()===0,`${name}: motion control shown without JS`);
    assert(await noJs.locator('.room-byo [data-plan-price]').textContent()==='$30',`${name}: annual price unavailable without JS`);
    await noJs.getByText('Full quality, even on Free?',{exact:true}).click();
    assert(await noJs.locator('details').first().getAttribute('open')!==null,`${name}: no-JS FAQ failed`);
    await noJs.close();
    assert(!errors.length,`${name}: page errors: ${errors.join(', ')}`);
    console.log(`${name}: layouts, annual totals, tax disclosure, keyboard FAQ, links, autostart, reduced motion and no-JS passed`);
  }finally{await browser.close();}
}
console.log(`${layouts} responsive pricing layouts passed.`);
