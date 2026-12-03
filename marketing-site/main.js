// openbacky.com: motion, the light/dark switch and the analytics choice's place on the page. No network requests.
// openBacky Harbour Night: shared motion for every page. Each scene runs only where its markup exists.
(()=>{
const $=(s,r=document)=>r.querySelector(s),$$=(s,r=document)=>[...r.querySelectorAll(s)];
const root=document.documentElement;
const reduce=matchMedia('(prefers-reduced-motion: reduce)').matches;
const scrollEl=document.scrollingElement;
const VH=()=>innerHeight,st=()=>scrollEl.scrollTop;
const clamp=(v,a=0,b=1)=>Math.min(b,Math.max(a,v)),lerp=(a,b,t)=>a+(b-a)*t;
const easeOut=t=>1-Math.pow(1-t,3),easeInOut=t=>t<.5?4*t*t*t:1-Math.pow(-2*t+2,3)/2;
const rect=el=>{const r=el.getBoundingClientRect();return{top:r.top,h:r.height}};
const through=el=>{const r=rect(el),vh=VH();return clamp((vh-r.top)/(vh+r.h))};
const setVH=()=>root.style.setProperty('--vh',VH()+'px');setVH();

// Tide lines: sine paths whose wavelengths divide 1200, so a 50% drift loops seamlessly.
const wave=(y,amp,len,phase)=>{let d=`M0,${y}`;for(let x=0;x<=2400;x+=12)d+=` L${x},${(y+Math.sin((x/len)*Math.PI*2+phase)*amp).toFixed(1)}`;return d};
const sets={back:[[110,7,400,0,.05],[140,10,600,1,.06],[175,8,300,2,.05],[205,12,400,3,.045]],front:[[155,9,600,.5,.08],[190,6,300,1.4,.5,'coral']],horizon:[[90,6,400,0,.07],[120,9,600,1,.06],[150,7,300,2,.1],[118,5,400,.7,.45,'coral'],[185,10,600,3,.06]],page:[[70,6,400,0,.06],[100,8,600,1,.05],[120,5,300,.4,.4,'coral']]};
// Stroke colours come from the surface's tokens, so the lines follow the light and dark schemes.
function drawTides(){$$('[data-tides]').forEach(svg=>{const cs=getComputedStyle(svg),tide=cs.getPropertyValue('--tide').trim()||'#f1eeea',coral=cs.getPropertyValue('--coral').trim()||'#ff8566';svg.innerHTML=(sets[svg.dataset.tides]||[]).map(([y,a,l,p,o,c])=>`<path d="${wave(y,a,l,p)}" stroke="${c?coral:tide}" stroke-opacity="${o}" stroke-width="${c?1.6:1.2}"/>`).join('')})}
drawTides();

requestAnimationFrame(()=>requestAnimationFrame(()=>root.classList.add('ready')));

// Rolling headline word.
const roll=$('#roll');
if(roll&&!reduce){let i=0;const n=roll.children.length;setInterval(()=>{i++;roll.style.transition='';roll.style.transform=`translateY(${-i*1.02}em)`;if(i===n-1)setTimeout(()=>{roll.style.transition='none';roll.style.transform='translateY(0)';i=0},850)},2600)}

// Reveal once on entry.
const io=new IntersectionObserver(es=>es.forEach(e=>{if(e.isIntersecting){e.target.classList.add('in');io.unobserve(e.target)}}),{rootMargin:'0px 0px -12% 0px'});
$$('[data-rise],[data-wipe]').forEach(el=>io.observe(el));

// Smooth wheel glide on desktop pointers.
let smooth=null;
if(!reduce&&matchMedia('(pointer:fine)').matches){
  let target=st(),cur=target,running=false;
  const max=()=>scrollEl.scrollHeight-VH();
  const loop=()=>{cur+=(target-cur)*.09;if(Math.abs(target-cur)<.5){cur=target;running=false}scrollEl.scrollTop=cur;if(running)requestAnimationFrame(loop)};
  addEventListener('wheel',e=>{if(e.ctrlKey||e.defaultPrevented)return;if(e.target instanceof Element&&e.target.closest('pre,.docs-table,.code'))return;const dy=e.deltaY*(e.deltaMode===1?16:e.deltaMode===2?VH():1);if(Math.abs(e.deltaX)>Math.abs(dy))return;if(!running){target=st();cur=target}const m=max();if((dy<0&&target<=0)||(dy>0&&target>=m-1))return;e.preventDefault();target=clamp(target+dy,0,m);if(!running){running=true;requestAnimationFrame(loop)}},{passive:false});
  addEventListener('scroll',()=>{if(!running){target=st();cur=target}},{passive:true});
  smooth={to:y=>{target=clamp(y,0,max());if(!running){cur=st();running=true;requestAnimationFrame(loop)}}};
}
// Where an in-page anchor should land. A chapter inside the pinned film strip lands where the strip shows it.
const reelTrack=$('.r-track'),chaps=$$('.chap');
function anchorY(el){
  const i=chaps.indexOf(el.closest?.('.chap')??el);
  if(reelTrack&&i>=0){const t=reelTrack.getBoundingClientRect().top+st(),span=reelTrack.offsetHeight-VH();return t+span*(chaps.length>1?i/(chaps.length-1):0)}
  return el.getBoundingClientRect().top+st()-96;
}
function go(hash,instant){const el=hash&&hash.length>1&&document.getElementById(decodeURIComponent(hash.slice(1)));if(!el)return false;const y=anchorY(el);if(smooth&&!instant)smooth.to(y);else scrollEl.scrollTo({top:y,behavior:instant||reduce?'auto':'smooth'});return true}
document.addEventListener('click',e=>{const a=e.target instanceof Element&&e.target.closest('a[href*="#"]');if(!a)return;const url=new URL(a.href,location.href);if(url.origin!==location.origin||url.pathname!==location.pathname||url.search!==location.search)return;if(go(url.hash)){e.preventDefault();history.pushState(null,'',url.hash)}});
if(location.hash&&reelTrack)addEventListener('load',()=>go(location.hash,true));

// Scroll-linked scenes, each only if present.
const bar=$('#bar'),tidePath=$('#tidePath'),barTide=$('#barTide');
const hero=$('.hero'),prints=$$('.print').map(el=>({el,depth:+(el.dataset.depth||1)}));
const sweeps=$$('.sweep');
const row=$('#row'),strip=$('.r-strip'),scrubFill=$('#scrubFill'),bubble=$('#bubble');
const cTrack=$('.c-track'),scene=$('#cscene'),svg=$('#csvg'),ghost=$('#ghost'),wake=$('#wake'),phone=$('#cphone'),shelf=$('#shelf'),targets=$$('.slot.target'),travs=$$('.trav'),tide=$('#tide'),ccount=$('#ccount'),cstate=$('#cstate');
const arch=$('#arch'),sphone=$('#sphone'),archStage=$('#archStage'),horizon=$('.horizon'),swimmer=$('#swimmer');
const tocLinks=$$('.toc a'),tocTargets=tocLinks.map(a=>document.getElementById(decodeURIComponent(a.hash.slice(1)))).filter(Boolean);
let L=0,start={x:0,y:0},end={x:0,y:0},slotPts=[],lastChap=-1,lastDone=-1;

function measure(){
  setVH();
  if(bar&&barTide&&tidePath){const bw=bar.clientWidth;barTide.setAttribute('viewBox',`0 0 ${bw} 22`);tidePath.setAttribute('d',`M0,0 A${bw/2},22 0 0 0 ${bw},0`)}
  if(scene&&wake){
    const s=scene.getBoundingClientRect(),p=phone.getBoundingClientRect(),h=shelf.getBoundingClientRect();
    svg.setAttribute('viewBox',`0 0 ${s.width} ${s.height}`);
    start={x:p.right-s.left-16,y:p.top-s.top+p.height*.3};end={x:h.left-s.left+10,y:h.top-s.top+h.height*.42};
    const k=clamp((end.x-start.x)*.38,50,190),top=Math.min(start.y,end.y)-k;
    const d=`M${start.x},${start.y} C${start.x+(end.x-start.x)*.3},${top} ${start.x+(end.x-start.x)*.72},${top} ${end.x},${end.y}`;
    ghost.setAttribute('d',d);wake.setAttribute('d',d);L=wake.getTotalLength();wake.style.strokeDasharray=L;
    slotPts=targets.map(t=>{const r=t.getBoundingClientRect();return{x:r.left-s.left+r.width/2,y:r.top-s.top+r.height/2,w:r.width}});
    travs.forEach(t=>{t._w=t.offsetWidth;t._h=t.offsetHeight});
  }
}
const place=(t,x,y,scale,rot,op)=>{t.style.transform=`translate(${(x-t._w/2).toFixed(1)}px,${(y-t._h/2).toFixed(1)}px) rotate(${rot.toFixed(2)}deg) scale(${scale.toFixed(3)})`;t.style.opacity=op.toFixed(3)};
const fill=(tg,tr,on)=>{if(on){if(tg.classList.contains('filled'))return;tg.classList.add('filled');if(tr.dataset.kind==='photo'){tg.style.backgroundImage=`var(--img-${tr.dataset.img})`;tg.style.backgroundPosition=tr.dataset.pos}else{tg.classList.add('chipslot');tg.textContent=tr.dataset.label}}else if(tg.classList.contains('filled')){tg.classList.remove('filled','chipslot');tg.style.backgroundImage='';tg.textContent=''}};

function update(){
  const vh=VH(),page=clamp(st()/Math.max(1,scrollEl.scrollHeight-vh));
  if(bar)bar.classList.toggle('scrolled',st()>30);
  if(tidePath)tidePath.style.strokeDashoffset=(1-page).toFixed(4);
  sweeps.forEach(h=>{const r=rect(h),q=reduce?1:clamp((vh*.9-r.top)/(vh*.5));h.style.setProperty('--f',(q*114-4).toFixed(1)+'%')});
  if(tocTargets.length){let on=0;tocTargets.forEach((t,i)=>{if(t.getBoundingClientRect().top<vh*.35)on=i});tocLinks.forEach((a,i)=>a.classList.toggle('on',i===on))}
  if(row&&reelTrack){
    const t=rect(reelTrack),rp=clamp(-t.top/(t.h-vh)),travel=Math.max(0,row.scrollWidth-strip.clientWidth+64),n=chaps.length;
    row.style.transform=reduce&&innerWidth<=860?'none':`translateX(${(-rp*travel).toFixed(1)}px)`;
    chaps.forEach((c,i)=>{if(Math.abs(rp*(n-1)-i)<.6||reduce)c.classList.add('on')});
    const ci=Math.min(n-1,Math.round(rp*(n-1)));
    if(scrubFill)scrubFill.style.transform=`scaleX(${rp.toFixed(4)})`;
    if(bubble){bubble.style.left=(rp*100).toFixed(2)+'%';if(ci!==lastChap){lastChap=ci;bubble.textContent=chaps[ci].dataset.label}}
  }
  if(reduce){finishReduced();return}
  if(hero)prints.forEach(({el,depth})=>{el.style.translate=`0 ${(-through(hero)*depth*160).toFixed(1)}px`});
  if(cTrack&&wake){
    const c=rect(cTrack),bp=clamp(-c.top/(c.h-vh));
    wake.style.strokeDashoffset=(L*(1-clamp(bp*1.2))).toFixed(1);
    let done=0;
    travs.forEach((tr,i)=>{
      const s=.06+i*.2,q=clamp((bp-s)/.26),slot=slotPts[i];
      if(q<=0){place(tr,start.x,start.y,.6,0,0);fill(targets[i],tr,false);return}
      if(q>=1){done++;tr.style.opacity=0;fill(targets[i],tr,true);return}
      fill(targets[i],tr,false);
      if(q<.8){const e=easeInOut(q/.8),pt=wake.getPointAtLength(L*e);place(tr,pt.x,pt.y,.72+Math.sin(Math.PI*e)*.28,Math.sin(e*Math.PI*2)*6,clamp(q*8))}
      else{const u=easeOut((q-.8)/.2);place(tr,lerp(end.x,slot.x,u),lerp(end.y,slot.y,u),lerp(.72,slot.w/tr._w,u),0,1)}
    });
    if(done!==lastDone){lastDone=done;ccount.textContent=`${done} of 4 safely home`;tide.style.setProperty('--th',(8+done*13)+'%')}
    cstate.textContent=done===4?'All backed up ✓':bp<.04?'Waiting for Wi-Fi':'Backing up';
  }
  if(arch&&archStage){
    const a=rect(archStage),e=easeOut(clamp((vh*.98-a.top)/(vh*.72))),w=arch.offsetWidth,R=lerp(w*.42,18,e);
    arch.style.clipPath=`inset(${((1-e)*16).toFixed(2)}% ${((1-e)*26).toFixed(2)}% 0% ${((1-e)*26).toFixed(2)}% round ${R.toFixed(1)}px ${R.toFixed(1)}px 18px 18px)`;
    if(sphone){sphone.style.transform=`translateY(${((1-e)*140).toFixed(1)}px)`;sphone.style.opacity=clamp(e*1.6).toFixed(3)}
  }
  if(horizon&&swimmer){const hz=through(horizon),hw=horizon.clientWidth;swimmer.style.transform=`translateX(${lerp(-.12*hw,.78*hw,hz).toFixed(1)}px)`}
}
function finishReduced(){
  travs.forEach((tr,i)=>{tr.style.opacity=0;if(targets[i])fill(targets[i],tr,true)});
  if(wake)wake.style.strokeDashoffset=0;if(ccount)ccount.textContent='4 of 4 safely home';if(cstate)cstate.textContent='All backed up ✓';if(tide)tide.style.setProperty('--th','60%');
  if(arch)arch.style.clipPath='none';
}
let ticking=false;const onScroll=()=>{if(!ticking){ticking=true;requestAnimationFrame(()=>{ticking=false;update()})}};
addEventListener('scroll',onScroll,{passive:true});
addEventListener('resize',()=>{measure();update()});
measure();update();
if(document.fonts)document.fonts.ready.then(()=>{measure();update()});

// Light or dark, remembered on this device (the head script applies it before first paint).
const schemeBtn=$('#scheme');
// With no saved choice the page keeps following the device setting as it changes.
const stored=()=>{try{return localStorage.getItem('openbacky.site.scheme')}catch{return null}};
matchMedia('(prefers-color-scheme: light)').addEventListener?.('change',e=>{if(stored())return;root.dataset.scheme=e.matches?'light':'dark';schemeBtn?.setAttribute('aria-label',e.matches?'Switch to dark':'Switch to light');drawTides();measure();update()});
if(schemeBtn){const label=()=>schemeBtn.setAttribute('aria-label',root.dataset.scheme==='light'?'Switch to dark':'Switch to light');label();
  schemeBtn.addEventListener('click',()=>{const next=root.dataset.scheme==='light'?'dark':'light';root.dataset.scheme=next;try{localStorage.setItem('openbacky.site.scheme',next)}catch{}label();drawTides();measure();update()})}
// Questions open and close in place.
$$('.q button').forEach(b=>b.addEventListener('click',()=>{const q=b.parentElement,open=!q.classList.contains('open');q.classList.toggle('open',open);b.setAttribute('aria-expanded',open)}));
})();

// The shared analytics choice (opt-in, default off; visits are otherwise only counted cookielessly) waits until the hero has scrolled away, so it never covers the
// headline, actions or app screens. Hidden means visibility:hidden, which also keeps it out of the tab order.
const hero=document.querySelector('.home-hero');
if(hero&&'IntersectionObserver' in window){
  const root=document.documentElement;root.classList.add('consent-waits');
  new IntersectionObserver(([entry])=>root.classList.toggle('past-hero',!entry.isIntersecting&&entry.boundingClientRect.top<0)).observe(hero);
}
// Reserve room under the page for an open choice bar, so the footer and focused controls are never hidden behind it.
// A slim bar: the short question and Decline / Allow stay in view; Details reveals the explanation, Privacy details,
// deletion and Close. The panel's own buttons, focus handling and consent rules (src/lib/analytics-consent.ts) are untouched.
function slimConsent(panel){
  const actions=panel.querySelector('.analytics-actions');if(!actions||panel.querySelector('.analytics-more'))return;
  const more=document.createElement('button');more.type='button';more.className='analytics-more';more.textContent='Details';
  more.setAttribute('aria-label','Analytics details');more.setAttribute('aria-expanded','false');more.setAttribute('aria-controls',panel.id);
  // Decline and Allow stay first, so opening the panel still focuses Decline; revealed details follow the toggle.
  const rest=[...panel.children].filter(child=>child.tagName!=='H2'&&child!==actions);
  panel.append(actions,more,...rest);panel.classList.add('slim');
  more.addEventListener('click',()=>{const open=panel.classList.toggle('is-expanded');more.setAttribute('aria-expanded',String(open));});
}
function reserveConsentSpace(panel){
  slimConsent(panel);
  const size=()=>document.documentElement.style.setProperty('--consent-space',panel.hidden?'0px':panel.offsetHeight+'px');
  new ResizeObserver(size).observe(panel);new MutationObserver(size).observe(panel,{attributes:true,attributeFilter:['hidden']});size();
}
const consent=document.querySelector('.analytics-panel');
if(consent)reserveConsentSpace(consent);
else new MutationObserver((_,observer)=>{const panel=document.querySelector('.analytics-panel');if(panel){observer.disconnect();reserveConsentSpace(panel);}}).observe(document.body,{childList:true});
