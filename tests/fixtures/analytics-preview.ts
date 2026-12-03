import {resolve} from 'node:path';
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {compile} from 'svelte/compiler';

// Synthetic project only. All third-party requests are intercepted by the browser tests.
const config=await Bun.file('analytics.config.json').json();
const plugin={name:'synthetic-analytics-project',setup(build:any){build.onLoad({filter:/analytics\.config\.json$/},()=>({contents:JSON.stringify({...config,projectToken:'phc_openbacky_fixture'}),loader:'json'}));}};
const sveltePlugin={name:'analytics-settings-component',setup(build:any){build.onLoad({filter:/\.svelte$/},async(args:any)=>({contents:compile(await Bun.file(args.path).text(),{filename:args.path,generate:'client',css:'injected'}).js.code,loader:'js'}));}};
const appSource=`import {initAnalytics,setAnalyticsUser,trackAnalytics,analyticsNavigation,captureFrontendError} from ${JSON.stringify(resolve('src/lib/analytics.ts'))};
import {mountAnalyticsConsent} from ${JSON.stringify(resolve('src/lib/analytics-consent.ts'))};
import {mount} from 'svelte';
import AnalyticsPrivacy from ${JSON.stringify(resolve('src/lib/AnalyticsPrivacy.svelte'))};
import {api} from ${JSON.stringify(resolve('src/lib/api.ts'))};
initAnalytics('app',new URLSearchParams(location.search).has('android-fixture')?'android':'web');setAnalyticsUser(null);mountAnalyticsConsent();
mount(AnalyticsPrivacy,{target:document.querySelector('#reminder'),props:{reminder:true}});mount(AnalyticsPrivacy,{target:document.querySelector('#privacy')});
document.querySelector('#login').onclick=()=>api('/auth/login','POST',{email:'private@email.test',password:'private-password'});
document.querySelector('#logout').onclick=()=>api('/auth/logout','POST');
document.querySelector('#album').onclick=()=>api('/albums','POST',{title:'private-album-title'});
document.querySelector('#failed').onclick=()=>api('/connectors','POST',{secretAccessKey:'private-key'}).catch(()=>{});
document.querySelector('#navigate').onclick=()=>{history.pushState(null,'','/albums/private-id?q=private-query#private-token');analyticsNavigation();};
const frontendFailure=()=>{const error=new TypeError('private-filename.jpg https://private.test?token=private-secret');error.stack='TypeError: private-secret\\n    at privateFunction (https://app.openbacky.com/_app/immutable/chunks/Abcd1234.js?token=private-secret:12:34)\\n    at privateFunction (https://private.test/private.js:56:78)';return error;};
document.querySelector('#crash').onclick=()=>setTimeout(()=>{throw frontendFailure();},0);
document.querySelector('#reject').onclick=()=>Promise.reject(frontendFailure());
document.querySelector('#report').onclick=()=>{const error=frontendFailure();captureFrontendError(error);captureFrontendError(error);};
document.querySelector('#other-account').onclick=()=>setAnalyticsUser('opaque-user-two');
document.querySelector('#console').onclick=()=>console.error('private-console-secret');
document.querySelector('#server-error').onclick=()=>{document.querySelector('#server-error').dataset.complete='false';api('/fixture-error').catch(()=>{}).finally(()=>document.querySelector('#server-error').dataset.complete='true');};
document.querySelector('#backup').onclick=()=>trackAnalytics('upload_batch_completed',{completed:3,failed:1,filename:'private.jpg',source:'browser'});`;
const bundles=new Map<string,Blob>();
const temporary=mkdtempSync(resolve('node_modules/openbacky-analytics-'));
const appEntry=resolve(temporary,'app.ts');writeFileSync(appEntry,appSource);
for(const [name,source] of [['analytics','src/lib/analytics-marketing.ts'],['app-entry',appSource]]){
  const result=await Bun.build({entrypoints:[name==='analytics'?source:appEntry],naming:name+'.[ext]',target:'browser',minify:false,conditions:['browser'],plugins:[plugin,sveltePlugin]});
  if(!result.success){console.error('Synthetic analytics bundle failed',result.logs);process.exit(1);}
  for(const output of result.outputs)bundles.set('/'+output.path.split('/').at(-1),output);
}
rmSync(temporary,{recursive:true,force:true});
const appHtml='<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><title>private-library-title</title><link rel="stylesheet" href="/analytics.css"><link rel="stylesheet" href="/settings.css"></head><body><main><h1>App analytics fixture</h1><div id="reminder"></div><button id="login">Sign in</button><button id="logout">Sign out</button><button id="album">Create album</button><button id="failed">Fail connection</button><button id="navigate">Open album</button><button id="backup">Finish backup</button><button id="crash">Crash frontend</button><button id="reject">Reject promise</button><button id="report">Report render error</button><button id="other-account">Switch account</button><button id="console">Log console error</button><button id="server-error">Fail server request</button><div id="privacy"></div></main><script type="module" src="/app-entry.js"></script></body></html>';
const server=Bun.serve({hostname:'127.0.0.1',port:0,async fetch(request){
  const url=new URL(request.url),path=url.pathname;
  if(bundles.has(path))return new Response(bundles.get(path));
  if(path==='/settings.css')return new Response(await Bun.file('src/app.css').text()+'\n'+await Bun.file('src/daylight.css').text()+'\nbody{padding:24px}main{max-width:720px;margin:auto}',{headers:{'Content-Type':'text/css'}});
  if(path==='/real-app-fixture')return new Response(Bun.file('build/index.html'));
  if(/^\/(?:_app|fonts|icons|textures)\//.test(path)&&!path.includes('..'))return new Response(Bun.file(resolve('build','.'+path)));
  if(path==='/app-fixture')return new Response(appHtml,{headers:{'Content-Type':'text/html'}});
  if(path==='/api/auth/login')return Response.json({user:{id:'opaque-user-one'}});
  if(path==='/api/auth/logout')return Response.json({ok:true});
  if(path==='/api/fixture-error')return Response.json({error:'private-server-secret'},{status:500,headers:{'X-Request-ID':'b4b7d698-1c97-42e8-869c-6e06322d9445','X-Correlation-ID':request.headers.get('X-Correlation-ID')||''}});
  if(path==='/api/connectors')return Response.json({error:'Synthetic failure'},{status:400});
  if(path.startsWith('/api/'))return Response.json({ok:true});
  if(/%2e|%2f|%5c|\\/i.test(path))return new Response('Not found',{status:404});
  const file=Bun.file(resolve('marketing-site','.'+path+(path.endsWith('/')?'index.html':'')));
  if(await file.exists())return new Response(file);
  const index=Bun.file(resolve('marketing-site','.'+path,'index.html'));
  return await index.exists()?new Response(index):new Response('Not found',{status:404});
}});
console.log(`Analytics fixture: ${server.url}`);
