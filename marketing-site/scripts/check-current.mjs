import {chromium,firefox,webkit} from '@playwright/test';

const target=process.argv[2];
if(!target||!['127.0.0.1','localhost'].includes(new URL(target).hostname))throw Error('Pass the isolated local marketing preview URL.');
const widths=[320,390,522,768,1024,1440,1920];
let checks=0,maxDistance=0;
const settle=page=>page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
async function inspect(page){
  return page.evaluate(()=>{
    const actor=document.querySelector('.current-companion'),box=actor.getBoundingClientRect();
    const phase=actor.dataset.phase,center={x:box.x+box.width/2,y:box.y+box.height/2};
    const path=document.querySelector(phase==='slide'?'.river-glint':'.tank-route');
    let distance=null;
    if(['tank','launch','slide','still'].includes(phase)){
      const matrix=path.getScreenCTM(),length=path.getTotalLength();
      const at=position=>{const p=path.getPointAtLength(position).matrixTransform(matrix);return Math.hypot(p.x-center.x,p.y-center.y);};
      let nearest=Infinity,position=0;
      for(let i=0;i<=512;i++){const n=length*i/512,d=at(n);if(d<nearest){nearest=d;position=n;}}
      let low=Math.max(0,position-length/512),high=Math.min(length,position+length/512);
      for(let i=0;i<24;i++){const a=low+(high-low)/3,b=high-(high-low)/3;if(at(a)<at(b))high=b;else low=a;}
      distance=at((low+high)/2);
    }
    return {phase,distance,center,opacity:Number(getComputedStyle(actor).opacity),count:document.querySelectorAll('.backy-tickle').length,
      overflow:document.documentElement.scrollWidth>innerWidth+1,inBounds:box.left>=-1&&box.right<=innerWidth+1,transform:actor.style.transform,tilt:new DOMMatrix(getComputedStyle(actor).transform).b,swim:getComputedStyle(actor.querySelector('img')).animationName};
  });
}
function assertState(state,label){
  if(state.count!==1)throw Error(label+': duplicate Backy');
  if(state.overflow)throw Error(label+': horizontal overflow');
  if(!state.inBounds)throw Error(label+': Backy is clipped at the page edge');
  if(state.distance!==null){
    if(state.distance>1)throw Error(`${label}: Backy is ${state.distance.toFixed(2)}px away from the tank/slide`);
    maxDistance=Math.max(maxDistance,state.distance);
  }
  if(state.opacity<=0)throw Error(label+': Backy disappears');
  checks++;
}
for(const [name,engine] of [['Chromium',chromium],['WebKit',webkit],['Firefox',firefox]]){
  const browser=await engine.launch();
  try{
    const page=await browser.newPage();
    await page.addInitScript(()=>sessionStorage.setItem('openbacky-marketing-motion','paused'));
    const errors=[];page.on('pageerror',error=>errors.push(error.message));
    for(const width of widths){
      await page.setViewportSize({width,height:width<700?844:1000});await page.goto(target);
      await page.evaluate(()=>{document.documentElement.style.scrollBehavior='auto';return document.fonts.ready;});await settle(page);
      const start=await inspect(page);assertState(start,`${name} ${width}px hero`);
      if(start.phase!=='tank')throw Error(`${name} ${width}px: Backy does not start in the fish tank`);
      const end=await page.evaluate(()=>document.querySelector('.journey-ocean').getBoundingClientRect().bottom+scrollY-innerHeight*.25);
      const phases=new Set();
      for(const reverse of [false,true])for(let i=0;i<=64;i++){
        await page.evaluate(y=>scrollTo(0,y),end*(reverse?1-i/64:i/64));await settle(page);
        const state=await inspect(page);assertState(state,`${name} ${width}px step ${i} ${reverse?'reverse':'forward'}`);phases.add(state.phase);
        if(state.phase==='ocean'&&(state.opacity<.99||Math.abs(state.tilt)>.001||state.swim!=='backy-swim'))throw Error(name+': ocean whale is faded, tilted or not swimming');
      }
      for(const phase of ['tank','slide','jump','ocean'])if(!phases.has(phase))throw Error(`${name} ${width}px: missing ${phase} phase`);
    }
    // The resting whale remains upright while only its swimming/wake animate.
    await page.setViewportSize({width:390,height:844});
    await page.evaluate(()=>scrollTo(0,document.querySelector('.journey-ocean').getBoundingClientRect().top+scrollY));await settle(page);
    const resting=await inspect(page);assertState(resting,name+' ocean rest');
    if(resting.phase!=='ocean'||resting.opacity!==1||Math.abs(resting.tilt)>.001)throw Error(name+': unstable ocean ending');
    if(await page.locator('.current-companion>img').evaluate(el=>getComputedStyle(el).animationPlayState)!=='running')throw Error(name+': visible whale is not swimming');
    await page.evaluate(()=>scrollBy(0,20));await settle(page);
    if((await inspect(page)).transform!==resting.transform)throw Error(name+': ocean resting pose moves with further scrolling');
    await page.setViewportSize({width:390,height:500});await page.evaluate(()=>scrollTo(0,document.documentElement.scrollHeight));await settle(page);
    if(await page.locator('.current-companion').evaluate(el=>el.getBoundingClientRect().bottom)>=0)throw Error(name+': offscreen precondition failed');
    if(await page.locator('.current-companion>img').evaluate(el=>getComputedStyle(el).animationPlayState)!=='paused')throw Error(name+': offscreen swimming keeps running');
    // Layout changes must rebuild the route without duplicating or losing the actor.
    await page.locator('#whole-life').scrollIntoViewIfNeeded();
    for(const width of [390,1440,522,768]){
      await page.setViewportSize({width,height:844});await settle(page);assertState(await inspect(page),`${name} resized ${width}px`);
    }
    await page.emulateMedia({reducedMotion:'reduce'});await settle(page);
    const still=await inspect(page);if(still.phase!=='still')throw Error(name+': reduced motion does not use the static fish tank illustration');
    await page.evaluate(()=>scrollTo(0,0));await settle(page);
    const home=await inspect(page);assertState(home,name+' reduced motion');
    if(home.transform!==still.transform)throw Error(name+': reduced motion actor changes with scroll');
    await page.locator('.backy-tickle').click();
    if(await page.locator('[data-whale-message]').textContent()!=='Whale, hello there!')throw Error(name+': tickle interaction failed');
    await page.emulateMedia({reducedMotion:'no-preference'});await settle(page);
    if(await page.locator('body').evaluate(el=>el.classList.contains('motion-paused')))throw Error(name+': automatic motion did not resume');
    await page.locator('.detail-button').click();
    if(await page.locator('.detail-button').getAttribute('aria-pressed')!=='true')throw Error(name+': detail lens failed');
    await page.locator('input[value="b2"]').check({force:true});
    if(await page.locator('[data-storage-title]').textContent()!=='Your storage. We run the app.')throw Error(name+': storage choice failed');
    if(errors.length)throw Error(name+': '+errors.join(', '));
    const fallback=await browser.newPage({javaScriptEnabled:false,viewport:{width:390,height:844}});await fallback.goto(target);
    if(await fallback.locator('.backy-tickle').count()!==1||await fallback.locator('.fish-tank').count()!==1||await fallback.locator('.journey-ocean').count()!==1)throw Error(name+': incomplete static adventure');
    await fallback.locator('#questions summary').first().click();
    if(!await fallback.locator('#questions details').first().getAttribute('open')&& !await fallback.locator('#questions details').first().evaluate(el=>el.open))throw Error(name+': FAQ fallback failed');
    await fallback.close();
    console.log(`${name}: tank, ride, jump, ocean, reverse scroll, resizing, reduced motion, interactions and no-JavaScript fallback passed`);
  }finally{await browser.close();}
}
console.log(`${checks} positions checked; maximum tank/slide distance ${maxDistance.toFixed(3)}px`);
