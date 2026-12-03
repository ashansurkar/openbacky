import {initAnalytics,trackAnalytics} from './analytics';
import {mountAnalyticsConsent} from './analytics-consent';
import './analytics.css';

initAnalytics('marketing');
mountAnalyticsConsent();
document.addEventListener('click',event=>{
  const target=event.target instanceof Element?event.target.closest('a'):null;
  if(!target)return;
  const url=new URL(target.href,location.href);
  if(url.origin==='https://app.openbacky.com')trackAnalytics('signup_clicked');
  else if(url.origin==='https://play.google.com'&&url.pathname==='/store/apps/details')trackAnalytics('android_clicked');
  else if((url.origin==='https://github.com'&&url.pathname==='/ashansurkar/openbacky')||(url.origin===location.origin&&url.hash==='#self-host'))trackAnalytics('self_host_clicked');
});
