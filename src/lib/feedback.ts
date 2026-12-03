// Help and feedback for the hosted service (docs/PLAY_STORE_OPEN_TESTING.md, "Feedback").
// Problems go privately by email; ideas go to the public UserJot board, opened as a plain link so
// the app loads no third-party script. The email draft carries only the app and system versions:
// no account ID, filenames or library details, and nothing is sent until the person presses Send.
export const supportEmail='support@openbacky.com';
export const ideasBoardUrl='https://openbacky.userjot.com/?openFeedback';

const mailto=(subject:string,body?:string)=>'mailto:'+supportEmail+'?subject='+encodeURIComponent(subject)+(body?'&body='+encodeURIComponent(body):'');
export const signInHelpHref=mailto('Trouble signing in to openBacky');

/** A short operating system and browser label from the user agent, such as "Android 15" or "Chrome 131 on macOS". */
export function systemLabel(userAgent:string){
  const android=userAgent.match(/Android (\d+(?:\.\d+)?)/),ios=userAgent.match(/(?:iPhone|iPad|iPod).*? OS (\d+)_(\d+)/);
  const os=android?'Android '+android[1]:ios?'iOS '+ios[1]+'.'+ios[2]:/CrOS/.test(userAgent)?'ChromeOS':/Mac OS X|Macintosh/.test(userAgent)?'macOS':/Windows/.test(userAgent)?'Windows':/Linux/.test(userAgent)?'Linux':'';
  // Most browsers also claim "Chrome" or "Safari", so check the specific names first.
  const browsers:[string,RegExp][]=[['Edge',/Edg\/(\d+)/],['Opera',/OPR\/(\d+)/],['Samsung Internet',/SamsungBrowser\/(\d+)/],['Firefox',/Firefox\/(\d+)/],['Chrome',/Chrome\/(\d+)/],['Safari',/Version\/(\d+).*Safari\//]];
  let label='';
  for(const [name,pattern] of browsers){const match=userAgent.match(pattern);if(match){label=name+' '+match[1];break;}}
  return label&&os?label+' on '+os:label||os||'Unknown system';
}

/** The "Send feedback" email draft. `appVersion` is the Android app's version, or null on the web. */
export function feedbackHref({appVersion,userAgent}:{appVersion:string|null;userAgent:string}){
  const system=appVersion?(userAgent.match(/Android (\d+(?:\.\d+)?)/)?.[0]??systemLabel(userAgent)):systemLabel(userAgent);
  const body=['What happened?','','','What did you expect?','','','—','Details for support (you can delete these):','App: '+(appVersion?'Android app '+appVersion:'web app'),'System: '+system].join('\r\n');
  return mailto('openBacky feedback',body);
}
