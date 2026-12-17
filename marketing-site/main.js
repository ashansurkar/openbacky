// openbacky.com: motion, the light/dark switch and the analytics choice's place on the page. No network requests.
// openBacky Harbour Night: shared motion for every page. Each scene runs only where its markup exists.
(()=>{
const $=(s,r=document)=>r.querySelector(s),$$=(s,r=document)=>[...r.querySelectorAll(s)];
const root=document.documentElement;
const motion=matchMedia('(prefers-reduced-motion: reduce)');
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

// The last row repeats the first so the upward roll can wrap without reversing.
const roll=$('#roll'),rollToggle=$('.roll-toggle');
if(roll&&rollToggle){
  const easing=getComputedStyle(roll).getPropertyValue('--glide').trim();
  const row=i=>`translateY(${-100*i/roll.children.length}%)`;
  let index=0,visible=false,paused=false,timer;
  function advanceWord(){
    const next=index+1;
    roll.animate([{transform:row(index)},{transform:row(next)}],{duration:800,easing});
    index=next%(roll.children.length-1);
    roll.style.transform=row(index);
  }
  function syncHeadline(){
    clearInterval(timer);
    rollToggle.hidden=motion.matches;
    if(motion.matches){
      roll.getAnimations().forEach(animation=>animation.cancel());
      index=0;
      roll.style.transform='none';
    }else if(visible&&!document.hidden&&!paused)timer=setInterval(advanceWord,2600);
  }
  rollToggle.addEventListener('click',()=>{
    paused=!paused;
    rollToggle.classList.toggle('paused',paused);
    rollToggle.setAttribute('aria-label',paused?'Resume rotating headline':'Pause rotating headline');
    syncHeadline();
  });
  new IntersectionObserver(([entry])=>{visible=entry.isIntersecting;syncHeadline()}).observe($('.roll'));
  document.addEventListener('visibilitychange',syncHeadline);
  motion.addEventListener('change',syncHeadline);
}

// One entrance per offer. A direct link or keyboard focus should land on settled content.
if(!motion.matches&&'IntersectionObserver' in window){
  const arrivals=new IntersectionObserver(entries=>{
    for(const {target,isIntersecting} of entries){
      if(!isIntersecting)continue;
      arrivals.unobserve(target);
      if(motion.matches||target.matches(':focus-within')||target.closest(':target')||target.querySelector(':target'))continue;
      target.classList.add('arriving');
    }
  });
  $$('.band-card,.home-plan,.open-card,.hosting-options').forEach(el=>arrivals.observe(el));
}

// Keep the silent preview idle until it is visible. Opening the film is a user gesture.
const dialog=$('#film-dialog');
if(dialog){
  const preview=$('#film-loop'),film=$('#full-film'),watch=$('.film-watch'),toggle=$('.film-toggle');
  let visible=false,pausedByVisitor=false;
  function syncPreview(){
    if(visible&&!document.hidden&&!motion.matches&&!pausedByVisitor&&!dialog.open){
      if(!preview.childElementCount){
        preview.append($('#film-loop-sources').content.cloneNode(true));
        preview.load();
      }
      preview.play().catch(()=>{});
    }else preview.pause();
  }
  function syncMotion(){
    toggle.hidden=motion.matches;
    if(motion.matches&&preview.childElementCount){
      preview.replaceChildren();
      preview.load(); // Restore the poster after a live preference change.
    }
    syncPreview();
  }
  new IntersectionObserver(([entry])=>{visible=entry.isIntersecting;syncPreview()}).observe(preview);
  motion.addEventListener('change',syncMotion);
  document.addEventListener('visibilitychange',syncPreview);
  toggle.addEventListener('click',()=>{
    pausedByVisitor=!pausedByVisitor;
    toggle.textContent=pausedByVisitor?'Play preview':'Pause preview';
    syncPreview();
  });
  watch.hidden=false;
  watch.addEventListener('click',()=>{
    dialog.showModal();
    syncPreview();
    film.play().catch(()=>{}); // Native controls remain available if playback is blocked.
  });
  $('.film-close').addEventListener('click',()=>dialog.close());
  dialog.addEventListener('close',()=>{
    film.pause();
    film.currentTime=0;
    watch.focus({preventScroll:true});
    syncPreview();
  });
  syncMotion();
}

// Use native wheel and anchor navigation. Collapse narrow navigation before following a link.
const menu=$('.nav-toggle'),nav=$('#main-nav'),contents=$('.toc-toggle');
for(const button of [menu,contents]){
  if(!button)continue;
  const panel=document.getElementById(button.getAttribute('aria-controls'));
  const close=()=>button.setAttribute('aria-expanded','false');
  button.addEventListener('click',()=>button.setAttribute('aria-expanded',String(button.getAttribute('aria-expanded')!=='true')));
  panel.addEventListener('click',e=>{if(e.target.closest('a'))close()});
  document.addEventListener('keydown',e=>{
    if(e.key==='Escape'&&button.getAttribute('aria-expanded')==='true'){close();button.focus()}
  });
}
if(menu&&nav){
  const dismiss=e=>{
    if(menu.getAttribute('aria-expanded')==='true'&&!menu.contains(e.target)&&!nav.contains(e.target))menu.setAttribute('aria-expanded','false');
  };
  document.addEventListener('click',dismiss);
  document.addEventListener('focusin',dismiss);
  matchMedia('(max-width:860px)').addEventListener('change',()=>menu.setAttribute('aria-expanded','false'));
}

// Scroll-linked scenes, each only if present.
const bar=$('#bar'),tidePath=$('#tidePath'),barTide=$('#barTide');
const hero=$('.home-hero'),heroTrack=$('.hero-track'),pile=$('.prints');
const chaps=$$('.chap'),rlist=$('#rlist'),rindex=$('#rindex'),roomLinks=$$('#rindex a');
const cTrack=$('.c-track'),scene=$('#cscene'),svg=$('#csvg'),ghost=$('#ghost'),wake=$('#wake'),phone=$('#cphone'),shelf=$('#shelf'),targets=$$('.slot.target'),travs=$$('.trav'),tide=$('#tide'),ccount=$('#ccount'),cstate=$('#cstate');
const arch=$('#arch'),sphone=$('#sphone'),archStage=$('#archStage'),horizon=$('.horizon'),swimmer=$('#swimmer');
const tocLinks=$$('.toc a'),tocTargets=tocLinks.map(a=>document.getElementById(decodeURIComponent(a.hash.slice(1)))).filter(Boolean);
let L=0,start={x:0,y:0},end={x:0,y:0},slotPts=[],lastDone=-1,lastRoom=-1,pinned=false,pileStart=0,staticBackup=false;

function measure(){
  setVH();
  if(bar&&barTide&&tidePath){const bw=bar.clientWidth;barTide.setAttribute('viewBox',`0 0 ${bw} 22`);tidePath.setAttribute('d',`M0,0 A${bw/2},22 0 0 0 ${bw},0`)}
  if(hero&&pile){
    hero.style.setProperty('--hero-top',Math.min(0,VH()-hero.offsetHeight)+'px');
    pinned=getComputedStyle(hero).position==='sticky';
    pileStart=Math.max(0,pile.getBoundingClientRect().top+st()-VH()*.66);
  }
  if(scene&&wake){
    staticBackup=getComputedStyle(scene.parentElement).position!=='sticky';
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
  if(tocTargets.length){
    let on=0;
    tocTargets.forEach((target,i)=>{if(target.getBoundingClientRect().top<vh*.35)on=i});
    const current=tocLinks[on];
    if(!current.hasAttribute('aria-current')){
      tocLinks.forEach(link=>link.removeAttribute('aria-current'));
      current.setAttribute('aria-current','location');
      const list=current.closest('.toc'),item=current.getBoundingClientRect(),box=list.getBoundingClientRect();
      if(list.scrollHeight>list.clientHeight&&(item.top<box.top||item.bottom>box.bottom))list.scrollTop+=item.top-box.top-box.height/2;
    }
  }
  // Rooms: each card plays in as its room arrives; the index marks the room you are reading.
  chaps.forEach(c=>{if(motion.matches||c.getBoundingClientRect().top<vh*.82)c.classList.add('on')});
  if(rindex&&rlist){
    let on=0;chaps.forEach((c,i)=>{if(c.getBoundingClientRect().top<vh*.45)on=i});
    const l=rlist.getBoundingClientRect();rindex.style.setProperty('--rp',clamp((vh*.45-l.top)/l.height).toFixed(4));
    if(on!==lastRoom){lastRoom=on;roomLinks.forEach((a,i)=>{a.classList.toggle('on',i===on);if(i===on)a.setAttribute('aria-current','location');else a.removeAttribute('aria-current')})}
  }
  if(motion.matches){finishReduced();return}
  // The prints straighten beside the album. CSS owns their size and position at every width.
  if(hero&&pile){
    const track=rect(heroTrack);
    const progress=pinned?-track.top/Math.max(1,track.h-vh):(st()-pileStart)/(vh*.26);
    pile.style.setProperty('--filed',easeInOut(clamp(progress/.9)).toFixed(3));
  }
  if(cTrack&&wake){
    const c=rect(cTrack),bp=staticBackup?1:clamp(-c.top/(c.h-vh));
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
  if(sphone){sphone.style.transform='none';sphone.style.opacity='1'}
  if(swimmer)swimmer.style.removeProperty('transform');
}
let ticking=false;const onScroll=()=>{if(!ticking){ticking=true;requestAnimationFrame(()=>{ticking=false;update()})}};
addEventListener('scroll',onScroll,{passive:true});
addEventListener('resize',()=>{measure();update()});
motion.addEventListener('change',()=>{measure();update()});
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
$$('.q').forEach(q=>{
  const b=$('button',q);
  b.disabled=false;
  b.setAttribute('aria-expanded','false');
  b.addEventListener('click',()=>b.setAttribute('aria-expanded',q.classList.toggle('open')));
});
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
