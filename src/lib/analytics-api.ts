import {setAnalyticsUser,trackAnalytics} from './analytics';

/** Called only after a successful API response; bodies and resource IDs are never forwarded. */
export function analyticsApiSuccess(path:string,method:string,userId?:string,status=200){
  if(method!=='POST')return;
  if(path==='/auth/logout'){setAnalyticsUser(null);return;}
  if(['/auth/login','/auth/review','/auth/code/verify','/auth/magic/verify','/auth/signup/verify'].includes(path)){
    setAnalyticsUser(userId||null);trackAnalytics(path==='/auth/signup/verify'||(path==='/auth/code/verify'&&status===201)?'signup_completed':'signed_in');
  }
  else if(path==='/connectors')trackAnalytics('storage_connected');
  else if(path==='/albums')trackAnalytics('album_created');
  else if(/^\/(?:shares|recipient-shares|albums\/[a-zA-Z0-9_-]+\/(?:links|guests)|folders\/[a-zA-Z0-9_-]+\/guests)$/.test(path))trackAnalytics('share_created');
}
