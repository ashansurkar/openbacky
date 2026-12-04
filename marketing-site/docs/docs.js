// Self-hosting guide: copy buttons for code and the agent prompt, and an "On this page" quick reference that
// follows the reader. The page works without this script; copy buttons stay hidden until it runs.
(()=>{
const docs=document.querySelector('.docs');
if(!docs)return;
const status=docs.querySelector('[data-copy-status]');

async function copyText(text){
 try{await navigator.clipboard.writeText(text);return true}catch{}
 // Older browsers and non-secure previews: copy through a temporary, off-screen selection.
 const area=document.createElement('textarea');
 area.value=text;area.setAttribute('readonly','');area.style.position='fixed';area.style.top='0';area.style.opacity='0';
 document.body.append(area);area.select();
 let copied=false;try{copied=document.execCommand('copy')}catch{}
 area.remove();return copied;
}

docs.addEventListener('click',async event=>{
 const button=event.target instanceof Element&&event.target.closest('[data-copy]');
 if(!button)return;
 const code=button.closest('figure')?.querySelector('pre code');
 if(!code)return;
 const copied=await copyText(code.textContent),label=button.querySelector('[data-copy-text]');
 clearTimeout(button.resetTimer);
 button.classList.toggle('done',copied);
 if(label)label.textContent=copied?'Copied':'Copy failed';
 if(status)status.textContent=copied?'Copied to the clipboard.':'Could not copy. Select the text and copy it instead.';
 button.resetTimer=setTimeout(()=>{button.classList.remove('done');if(label)label.textContent='Copy';if(status)status.textContent=''},2200);
});

// The agent prompt opens to its first lines; the copy button always copies all of it.
docs.addEventListener('click',event=>{
 const toggle=event.target instanceof Element&&event.target.closest('[data-prompt-toggle]');
 const figure=toggle&&toggle.previousElementSibling;
 if(!figure)return;
 const open=figure.classList.toggle('open');
 toggle.setAttribute('aria-expanded',String(open));
 toggle.textContent=open?'Show less':'Show the whole prompt';
});

// Quick reference: mark the section being read in both lists.
const desktop=docs.querySelector('.docs-aside'),mobile=docs.querySelector('.docs-toc-mobile'),current=docs.querySelector('[data-toc-current]');
const links=[...docs.querySelectorAll('.toc-list a')];
const targets=[];
for(const link of links){const target=document.getElementById(decodeURIComponent(link.hash.slice(1)));if(target&&!targets.includes(target))targets.push(target)}
let active;
function sectionName(target){const heading=target.closest('section')?.querySelector('h2');return heading?heading.textContent.trim():''}
function update(){
 const line=Math.min(220,innerHeight*.35);let next=null;
 for(const target of targets){if(target.getBoundingClientRect().top-line<=0)next=target;else break}
 if(next===active)return;
 active=next;
 for(const link of links){if(next&&link.hash==='#'+next.id)link.setAttribute('aria-current','location');else link.removeAttribute('aria-current')}
 if(current)current.textContent=next?sectionName(next):'';
 // Keep the highlighted entry visible when the desktop list is taller than the window.
 const marked=desktop?.querySelector('a[aria-current]');
 if(desktop&&marked&&desktop.scrollHeight>desktop.clientHeight){
  const box=desktop.getBoundingClientRect(),item=marked.getBoundingClientRect();
  if(item.top<box.top+12||item.bottom>box.bottom-12)desktop.scrollTop+=item.top-box.top-box.height/3;
 }
}
let queued=false;
const schedule=()=>{if(queued)return;queued=true;requestAnimationFrame(()=>{queued=false;update()})};
addEventListener('scroll',schedule,{passive:true});
addEventListener('resize',schedule);
addEventListener('hashchange',schedule);
update();

// Settings tables are keyboard-focusable only while they scroll sideways; on phones they are stacked rows.
const tables=[...docs.querySelectorAll('.docs-table')];
const focusable=()=>{for(const table of tables){if(table.scrollWidth>table.clientWidth+1)table.tabIndex=0;else table.removeAttribute('tabindex')}};
focusable();addEventListener('resize',focusable);

// In-page links land where a shared link does: below the sticky header and, on narrow screens, below the
// quick-reference bar (the root's scroll-padding-top in docs.css). Choosing a section from the narrow-screen
// list closes it first, so the landing point is measured after. Focus moves to the section's heading, so the
// next Tab continues from there.
const reduceMotion=matchMedia('(prefers-reduced-motion: reduce)').matches;
const landing=()=>parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop)||96;
docs.addEventListener('click',event=>{
 const link=event.target instanceof Element&&event.target.closest('a[href^="#"]');
 if(!link||event.defaultPrevented||event.metaKey||event.ctrlKey||event.shiftKey||event.altKey)return;
 const target=document.getElementById(decodeURIComponent(link.hash.slice(1)));
 if(!target)return;
 event.preventDefault();event.stopPropagation();
 if(mobile?.contains(link))mobile.open=false;
 scrollTo({top:target.getBoundingClientRect().top+scrollY-landing(),behavior:reduceMotion?'auto':'smooth'});
 history.pushState(null,'',link.hash);
 const heading=target.matches('section')?target.querySelector('h2'):target;
 if(heading){if(!heading.hasAttribute('tabindex'))heading.tabIndex=-1;heading.focus({preventScroll:true})}
});

// The site's smooth wheel scrolling (main.js) moves the page; over a quick-reference list that can scroll,
// let the wheel scroll the list instead.
for(const list of [desktop,mobile?.querySelector('nav')])list?.addEventListener('wheel',event=>{if(list.scrollHeight>list.clientHeight+1)event.stopPropagation()},{passive:true});
})();
