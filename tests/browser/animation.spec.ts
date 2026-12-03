import {test,expect,type Page} from '@playwright/test';
import {buildSync} from 'esbuild';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';

// Loads src/lib/animation in a test-only page served by page.route; no app route or server.
const root=join(import.meta.dirname,'../..');
const bundle=buildSync({entryPoints:[join(root,'src/lib/animation/index.ts')],bundle:true,format:'iife',globalName:'animation',platform:'browser',target:'es2022',write:false}).outputFiles[0].text;
const css=readFileSync(join(root,'src/lib/animation/tokens.css'),'utf8')+readFileSync(join(root,'src/lib/animation/animation.css'),'utf8');
const html=`<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><style>${css}
body{margin:0;font:16px sans-serif}#thumb{position:absolute;left:20px;top:20px;width:60px;height:60px;background:#2b7a78}
#viewer{position:fixed;inset:0;display:grid;place-items:center}#photo{width:240px;height:240px;background:#2b7a78}
#box{position:absolute;left:20px;top:120px;width:40px;height:40px;background:#f4a261}
#tap{position:fixed;left:40px;bottom:40px;width:120px;height:48px;z-index:1}[data-presence]{position:absolute;left:20px;top:200px;width:160px;height:80px;background:#eee}
#scroller{height:200px;overflow:auto;position:absolute;right:0;top:0;width:150px}#scroller>div{height:1200px}#header{height:40px;background:#ddd}</style></head>
<body><main id="page"><div id="thumb"></div><div id="box"></div><div id="scroller"><div><div id="header"></div></div></div></main>
<div id="viewer" hidden><div id="photo"></div></div><button id="tap"><svg width="24" height="24" viewBox="0 0 24 24"><path d="M0 0h24v24H0z" fill="currentColor"/></svg> Tap</button><script>${bundle}</script></body></html>`;

declare global{interface Window{animation:typeof import('../../src/lib/animation/index');clicks:{at:number;target:string}[]}}

async function open(page:Page,reducedMotion:'reduce'|'no-preference'){
 await page.emulateMedia({reducedMotion});
 await page.route('http://animation.test/**',route=>route.fulfill({contentType:'text/html',body:html}));
 await page.goto('http://animation.test/');
 await page.evaluate(()=>{window.clicks=[];document.getElementById('tap')!.addEventListener('click',event=>window.clicks.push({at:performance.now(),target:(event.currentTarget as Element).id+'<'+(event.target as Element).nodeName.toLowerCase()}));});
}

const translateX=(page:Page,selector:string)=>page.$eval(selector,element=>new DOMMatrix(getComputedStyle(element).transform).m41);

test('a shared-element transition completes and cleans up, with View Transitions or the spring fallback',async({page})=>{
 await open(page,'no-preference');
 for(const native of [true,false]){
  const result=await page.evaluate(async native=>{
   if(!native)Object.defineProperty(document,'startViewTransition',{value:undefined,configurable:true});
   const thumb=document.getElementById('thumb')!,photo=document.getElementById('photo')!,viewer=document.getElementById('viewer')!;
   viewer.hidden=true;photo.removeAttribute('style');
   const started=performance.now(),usesViewTransition=typeof document.startViewTransition==='function';
   const transition=window.animation.sharedTransition(()=>{viewer.hidden=false;},{direction:'forward',from:{photo:thumb},to:()=>({photo}),root:viewer});
   await transition.updated;
   const during={direction:document.documentElement.dataset.transition??null,transform:getComputedStyle(photo).transform};
   await transition.finished;
   return {usesViewTransition,during,elapsed:performance.now()-started,after:{direction:document.documentElement.dataset.transition??null,names:[thumb.style.viewTransitionName,photo.style.viewTransitionName],inline:photo.getAttribute('style')??'',visible:!viewer.hidden}};
  },native);
  expect(result.after.visible).toBe(true);
  expect(result.after.direction).toBeNull();
  expect(result.after.names).toEqual(['','']);
  expect(result.after.inline).toBe('');
  expect(result.elapsed).toBeLessThan(2500);
  if(result.usesViewTransition)expect(result.during.direction).toBe('forward');
  else expect(result.during.transform).not.toBe('none');// the photo starts in the thumbnail's box
 }
});

test('a running spring can be interrupted and reversed without a jump',async({page})=>{
 await open(page,'no-preference');
 await page.evaluate(()=>{const w=window as unknown as Record<string,unknown>;const spring=new window.animation.ElementSpring(document.getElementById('box')!,{x:0},'space-slow');w.spring=spring;w.first=spring.to({x:300});});
 await page.waitForTimeout(180);
 const turn=await page.evaluate(async()=>{
  const w=window as unknown as Record<string,any>,box=document.getElementById('box')!;
  const read=()=>new DOMMatrix(getComputedStyle(box).transform).m41;
  const before=read(),velocity=w.spring.velocity.x;
  w.second=w.spring.reverse();
  const after=read(),samples:number[]=[];
  for(let index=0;index<40;index++){await new Promise(requestAnimationFrame);samples.push(read());}
  return {before,after,velocity,samples,first:await w.first};
 });
 expect(turn.before).toBeGreaterThan(20);
 expect(turn.before).toBeLessThan(300);
 expect(turn.velocity).toBeGreaterThan(0);
 expect(Math.abs(turn.after-turn.before)).toBeLessThan(2);
 expect(turn.first).toBe(false);
 // Momentum carries it on briefly, then it turns back towards the start.
 const peak=Math.max(...turn.samples);
 expect(peak).toBeGreaterThanOrEqual(turn.before-1);
 expect(turn.samples.at(-1)!).toBeLessThan(peak-10);
 expect(await page.evaluate(()=>(window as unknown as Record<string,Promise<boolean>>).second)).toBe(true);
 expect(Math.abs(await translateX(page,'#box'))).toBeLessThan(.5);
});

test('reduced motion finishes immediately',async({page})=>{
 await open(page,'reduce');
 const result=await page.evaluate(async()=>{
  const {ElementSpring,sharedTransition,present}=window.animation,box=document.getElementById('box')!,viewer=document.getElementById('viewer')!;
  const spring=new ElementSpring(box,{x:0});
  let started=performance.now();
  const moved=spring.to({x:300});
  const jumped=new DOMMatrix(getComputedStyle(box).transform).m41;
  await moved;const springTime=performance.now()-started;
  started=performance.now();
  const transition=sharedTransition(()=>{viewer.hidden=false;},{direction:'forward',from:{photo:document.getElementById('thumb')},to:()=>({photo:document.getElementById('photo')})});
  await transition.finished;const transitionTime=performance.now()-started;
  started=performance.now();
  const menu=document.createElement('div');
  window.animation.presence(menu,'menu');document.body.append(menu);
  await new Promise(requestAnimationFrame);await new Promise(requestAnimationFrame);
  started=performance.now();
  await present(menu,true,'menu');
  const shown=getComputedStyle(menu).display;
  await present(menu,false,'menu');
  return {jumped,springTime,transitionTime,presenceTime:performance.now()-started,shown,hidden:getComputedStyle(menu).display,visible:!viewer.hidden};
 });
 expect(result.jumped).toBe(300);
 expect(result.springTime).toBeLessThan(100);
 expect(result.transitionTime).toBeLessThan(100);
 expect(result.visible).toBe(true);
 expect(result.shown).not.toBe('none');
 expect(result.hidden).toBe('none');
 // Presence becomes a short fade: two fade-fast moves.
 expect(result.presenceTime).toBeLessThan(700);
});

for(const touch of [false,true])test.describe(touch?'touch':'mouse',()=>{
 if(touch)test.use({hasTouch:true});
test('input reaches the page during a transition and skips it',async({page})=>{
 await open(page,'no-preference');
 await page.evaluate(()=>{
  const w=window as unknown as Record<string,unknown>,viewer=document.getElementById('viewer')!;
  w.started=performance.now();
  const transition=window.animation.sharedTransition(()=>{viewer.hidden=false;},{direction:'forward',spring:'space-slow',from:{photo:document.getElementById('thumb')},to:()=>({photo:document.getElementById('photo')}),root:document.getElementById('page')});
  w.done=transition.finished.then(()=>performance.now());
 });
 await page.waitForTimeout(120);
 expect(await page.evaluate(()=>document.documentElement.dataset.transition??(document.getElementById('photo')!.style.transform||null))).not.toBeNull();
 // A raw click with no actionability wait: it must land while the transition is still running.
 // Aim at the icon, as on a Lucide icon button.
 const icon=(await page.locator('#tap path').boundingBox())!;
 if(touch)await page.touchscreen.tap(icon.x+icon.width/2,icon.y+icon.height/2);
 else await page.mouse.click(icon.x+icon.width/2,icon.y+icon.height/2);
 const result=await page.evaluate(async()=>{const w=window as unknown as Record<string,any>;return {started:w.started as number,done:await w.done as number,clicks:window.clicks};});
 expect(result.clicks).toHaveLength(1);
 expect(result.clicks[0].target).toBe('tap<path');
 expect(result.clicks[0].at-result.started).toBeLessThan(600);
 // The tap skipped the rest of the transition.
 expect(result.done-result.clicks[0].at).toBeLessThan(300);
});
});

test('presence can be interrupted and scroll-linked effects never hold up settling',async({page})=>{
 await open(page,'no-preference');
 const result=await page.evaluate(async()=>{
  const {presence,present,scrollLinked,animationsSettled}=window.animation,modes=[];
  for(const css of [true,false]){
   const menu=document.createElement('div');
   menu.textContent='Menu';presence(menu,'menu');document.body.append(menu);// as on mount
   if(!css)delete menu.dataset.presenceCss;// the spring fallback
   await new Promise(requestAnimationFrame);await new Promise(requestAnimationFrame);
   const opening=present(menu,true,'menu');
   for(let index=0;index<6;index++)await new Promise(requestAnimationFrame);
   const midway=Number(getComputedStyle(menu).opacity);
   const closing=present(menu,false,'menu');
   modes.push({midway,interrupted:await opening,closed:await closing,display:getComputedStyle(menu).display,inline:menu.getAttribute('style')??''});
  }
  const effect=scrollLinked(document.getElementById('header')!,[{opacity:1},{opacity:.4}],{source:document.getElementById('scroller'),end:100});
  const settled=await Promise.race([animationsSettled().then(()=>true),new Promise(resolve=>setTimeout(()=>resolve(false),1000))]);
  const scroller=document.getElementById('scroller')!;scroller.scrollTop=100;
  await new Promise(resolve=>setTimeout(resolve,100));
  const opacity=getComputedStyle(document.getElementById('header')!).opacity;
  effect.destroy();
  return {modes,settled,opacity,disallowed:(()=>{try{scrollLinked(document.body,[{width:'10px'}]);return false;}catch{return true;}})()};
 });
 for(const mode of result.modes){
  expect(mode.midway).toBeGreaterThan(0);
  expect(mode.midway).toBeLessThan(1);
  expect(mode.interrupted).toBe(false);
  expect(mode.closed).toBe(true);
  expect(mode.display).toBe('none');
  expect(mode.inline).toBe('');
 }
 expect(result.settled).toBe(true);
 expect(Number(result.opacity)).toBeCloseTo(.4,1);
 expect(result.disallowed).toBe(true);
});
