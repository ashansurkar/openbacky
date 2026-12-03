// Home only: the app screens tablist and the analytics choice's place on the page. No network requests.
document.documentElement.classList.add('js');
const tabs=[...document.querySelectorAll('.screen-tabs a')];
const panels=[...document.querySelectorAll('.screen')];
if(tabs.length&&panels.length){
  document.querySelector('.screen-tabs').setAttribute('role','tablist');
  function selectTab(tab,focus=false){
    tabs.forEach(item=>{const selected=item===tab;item.setAttribute('aria-selected',String(selected));item.tabIndex=selected?0:-1;});
    panels.forEach(panel=>panel.hidden=panel.id!==tab.hash.slice(1));
    if(focus)tab.focus();
  }
  tabs.forEach((tab,index)=>{
    tab.setAttribute('role','tab');tab.setAttribute('aria-controls',tab.hash.slice(1));
    tab.addEventListener('click',event=>{event.preventDefault();selectTab(tab);});
    tab.addEventListener('keydown',event=>{
      let target=index;
      if(event.key==='ArrowRight')target=(index+1)%tabs.length;
      else if(event.key==='ArrowLeft')target=(index+tabs.length-1)%tabs.length;
      else if(event.key==='Home')target=0;
      else if(event.key==='End')target=tabs.length-1;
      else if(event.key===' '){event.preventDefault();selectTab(tab);return;}
      else return;
      event.preventDefault();selectTab(tabs[target],true);
    });
  });
  panels.forEach(panel=>{panel.setAttribute('role','tabpanel');panel.tabIndex=0;});
  selectTab(tabs.find(tab=>tab.hash===location.hash)||tabs[0]);
}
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
