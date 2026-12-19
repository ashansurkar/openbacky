import {analyticsAvailable,analyticsChoice,analyticsCountsAnonymously,analyticsIsAndroid,analyticsPrivacySignal,chooseAnalytics,onAnalyticsChange,prepareAnalyticsDeletion,refreshAnalyticsConsent,type AnalyticsConsentState} from './analytics';

/** Shared, non-modal choice controls for the hosted app and marketing pages. */
export function mountAnalyticsConsent(){
  if(!analyticsAvailable()||analyticsIsAndroid())return ()=>{};
  const root=document.createElement('aside');root.className='analytics-choice';root.setAttribute('aria-label','Optional analytics');
  root.innerHTML='<button type="button" class="analytics-open" aria-expanded="false" aria-controls="analytics-panel">Analytics choices</button><section id="analytics-panel" class="analytics-panel" aria-labelledby="analytics-heading" hidden><h2 id="analytics-heading">Help improve openBacky?</h2><p>Allow optional analytics to understand visits, feature use and app errors. File contents, filenames and search terms are excluded. No session recordings.<span class="analytics-anonymous" hidden> Without permission, this website only counts visits anonymously, with no cookies or stored identifiers.</span></p><a href="https://openbacky.com/privacy#analytics">Privacy details</a><p class="analytics-status" aria-live="polite"></p><div class="analytics-actions"><button type="button" data-choice="decline">Decline analytics</button><button type="button" data-choice="allow">Allow analytics</button></div><details class="analytics-deletion"><summary>Delete previous analytics</summary><p>Prepare an email request to delete previous analytics. This turns analytics off here.</p><button type="button" class="analytics-prepare-deletion">Prepare deletion request</button><div class="analytics-deletion-result" role="status" hidden><p class="analytics-reference"></p><a class="analytics-deletion-email">Open deletion request email</a><p>Nothing has been sent or deleted. Review and send the email draft.</p></div></details><button type="button" class="analytics-close">Close choices</button></section>';
  const opener=root.querySelector<HTMLButtonElement>('.analytics-open')!,panel=root.querySelector<HTMLElement>('section')!,status=root.querySelector<HTMLElement>('.analytics-status')!;
  const show=(open:boolean,focus=false)=>{panel.hidden=!open;opener.setAttribute('aria-expanded',String(open));if(focus)(open?panel.querySelector<HTMLButtonElement>('button'):opener)?.focus();};
  const choices=root.querySelectorAll<HTMLButtonElement>('[data-choice]');
  let displayed:AnalyticsConsentState;
  const update=()=>{
    const choice=analyticsChoice(),privacy=analyticsPrivacySignal(),anonymous=analyticsCountsAnonymously();
    displayed={choice,privacy};
    root.querySelector<HTMLElement>('.analytics-anonymous')!.hidden=!anonymous;
    // A browser privacy signal forces analytics off without selecting Decline.
    for(const button of choices){
      button.setAttribute('aria-pressed',String(!privacy&&button.dataset.choice===choice));
      button.disabled=privacy&&button.dataset.choice==='allow';
    }
    status.textContent=privacy?'Your browser’s privacy preference keeps analytics off.':
      choice==='allow'?'Analytics are allowed on this browser.':
      choice==='decline'?(anonymous?'Analytics are off on this browser. Visits are still counted anonymously, without cookies.':'Analytics are off on this browser.'):
      'Your choice is optional. You can change it here anytime.';
  };
  opener.onclick=()=>{
    const open=panel.hidden!==false;
    if(open)refreshAnalyticsConsent(displayed);
    show(open,true);
  };
  root.querySelector<HTMLButtonElement>('.analytics-close')!.onclick=()=>show(false,true);
  choices.forEach(button=>button.onclick=()=>{chooseAnalytics(button.dataset.choice==='allow'?'allow':'decline');show(false,true);});
  root.querySelector<HTMLButtonElement>('.analytics-prepare-deletion')!.onclick=()=>{const draft=prepareAnalyticsDeletion();root.querySelector<HTMLElement>('.analytics-deletion-result')!.hidden=false;root.querySelector<HTMLElement>('.analytics-reference')!.textContent=draft.reference?'Analytics reference: '+draft.reference:'No reference is available here. Include your sign-in email if you have an account.';root.querySelector<HTMLAnchorElement>('.analytics-deletion-email')!.href=draft.href;};
  root.onkeydown=event=>{if(event.key==='Escape'&&!panel.hidden){show(false,true);event.stopPropagation();}};
  document.body.append(root);update();show(analyticsChoice()===null);
  const stop=onAnalyticsChange(update);
  return ()=>{stop();root.remove();};
}
