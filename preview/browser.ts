import {deviceStamp} from '../src/lib/phone-timeline';
import {createPreviewApi} from './api';
import {id,sampleTime,sampleToken,samplePdf,type PreviewState,type SampleEntry} from './fixtures';
import {assets} from 'virtual:preview-assets';
import {DEFAULT_SYNC_SETTINGS,EMPTY_COUNTS,WEB_CAPABILITIES} from '../src/lib/native-sync-contract';

const actualLocation=window.location,actualFetch=window.fetch.bind(window);
const options=new URLSearchParams(actualLocation.search),origin=actualLocation.protocol==='file:'?'https://visual-preview.invalid':actualLocation.origin;
const routeUrl=()=>new URL(actualLocation.hash.startsWith('#/')?actualLocation.hash.slice(1):'/library',origin);
function notice(message:string){const node=document.getElementById('preview-notice');if(node){node.textContent=message;node.hidden=false;}}
function navigate(value:string|URL,reload=false){
 const url=new URL(String(value),routeUrl());
 if(url.pathname.startsWith('/api/')){void download(url);return;}
 if(url.origin!==origin){notice('External navigation is disabled in this sample preview.');return;}
 actualLocation.hash=url.pathname+url.search+url.hash;if(reload)actualLocation.reload();
}
// Build-only substitutions use this URL facade. Production routing is untouched.
export const previewLocation={get origin(){return origin;},get href(){return routeUrl().href;},set href(value:string){navigate(value);},get pathname(){return routeUrl().pathname;},get search(){return routeUrl().search;},get hash(){return routeUrl().hash;},assign:(value:string)=>navigate(value),replace:(value:string)=>navigate(value),reload:()=>actualLocation.reload()};
const state=(['populated','empty','loading','error'].includes(options.get('state')||'')?options.get('state'):'populated') as PreviewState;
const cache=new Map<string,Blob>();
const phoneCalls:string[]=[],phoneArgs:{method:string;args:unknown}[]=[];
async function asset(entry:SampleEntry,path:string){
 const name=path.endsWith('/thumbnail')?(entry.sample==='pdf'?'pdf-thumbnail':entry.sample==='family'?'family':'beach'):entry.sample||'beach';
 let blob=cache.get(name);
 if(!blob){
  if(name==='pdf')blob=new Blob([samplePdf()],{type:'application/pdf'});
  else if(name==='pdf-thumbnail')blob=new Blob(['<svg xmlns="http://www.w3.org/2000/svg" width="500" height="330" viewBox="0 0 500 330"><rect width="500" height="330" fill="white"/><g fill="#10272a" font-family="Archivo, sans-serif"><text x="40" y="80" font-size="24">Weekend packing list</text><text x="40" y="120" font-size="15">Camera · Walking shoes · A good book</text><text x="40" y="150" font-size="13">Fictional sample file for layout previews.</text></g></svg>'],{type:'image/svg+xml'});
  else if(name==='csv')blob=new Blob(['Category,Amount\nTravel,240\nFood,85\nActivities,60\n'],{type:'text/csv'});
  else if(name==='text')blob=new Blob(['openBacky sample archive\n\nThese fictional files are bundled for visual review.\nChanges reset when you reload this preview.\n'],{type:entry.mime||'text/plain'});
  else{const response=await actualFetch(assets[name]||assets.beach);blob=await response.blob();}
  cache.set(name,blob);
 }
 return new Response(blob,{headers:{'Content-Type':blob.type,'Content-Length':String(blob.size),'Cache-Control':'no-store','Accept-Ranges':'bytes'}});
}
const session=options.get('session')||'member';
const api=createPreviewApi(state,asset,{authProvider:options.get('runtime')==='selfhosted'||session==='setup'?'native':'magic',setupRequired:session==='setup',authError:(['error','code'] as const).find(value=>value===options.get('auth'))||'',recoverable:options.get('uploads')==='recoverable',batches:options.get('batches')==='running'});
if(['login','setup'].includes(session))api.data.signedIn=false;
if(session==='onboarding')api.data.user.onboardingComplete=false;
if(session==='password')api.data.user.mustChangePassword=true;
if(options.get('role')==='member'){api.data.user.role='MEMBER';api.data.user.isSuperadmin=false;}
async function download(url:URL){const response=await api.request(url),blob=await response.blob(),anchor=document.createElement('a');anchor.href=URL.createObjectURL(blob);anchor.download=api.data.entries.find(entry=>url.pathname.includes(entry.id))?.name||'sample-file';anchor.click();setTimeout(()=>URL.revokeObjectURL(anchor.href),1000);}

export function installPreview(){
 try{Object.defineProperty(navigator,'onLine',{configurable:true,get:()=>true});}catch{/* In-memory requests still need no network connection. */}
 const push=history.pushState.bind(history),replace=history.replaceState.bind(history);
 function update(method:typeof push,data:unknown,title:string,url?:string|URL|null){
  if(url==null){method(data,title);return;}
  const next=new URL(String(url),routeUrl());if(next.origin!==origin){notice('External navigation is disabled in this sample preview.');return;}
  const actual=new URL(actualLocation.href);actual.hash=next.pathname+next.search+next.hash;method(data,title,actual.href);
 }
 history.pushState=(data,title,url)=>update(push,data,title,url);history.replaceState=(data,title,url)=>update(replace,data,title,url);
 window.fetch=(async(input:RequestInfo|URL,init?:RequestInit)=>{
  const address=typeof input==='string'?input:input instanceof URL?input.href:input.url;
  if(address.startsWith('blob:')||address.startsWith('data:'))return actualFetch(input,init);
  const url=new URL(address,origin);
  if(url.origin!==origin||!url.pathname.startsWith('/api/'))throw new TypeError('Network requests are disabled in this visual preview.');
  const method=(init?.method||(input instanceof Request?input.method:'GET')).toUpperCase();
  let body=init?.body;if(body===undefined&&input instanceof Request&&!['GET','HEAD'].includes(method))body=await input.clone().text();
  let data:unknown;try{data=typeof body==='string'?JSON.parse(body):body;}catch{data=body;}
  const response=await api.request(url,method,data);
  if(init?.signal?.aborted)throw new DOMException('Aborted','AbortError');return response;
 }) as typeof window.fetch;
 // Upload/provider transports must never escape the fixture API, even on a real host.
 window.XMLHttpRequest=class extends XMLHttpRequest{override open(..._args:any[]){throw new Error('Uploads are disabled in this visual preview.');}} as typeof XMLHttpRequest;
 navigator.sendBeacon=()=>false;
 window.open=()=>{notice('Opening external windows is disabled in this sample preview.');return null;};
 // Links the app handles itself (sidebar rows, the skip link) call preventDefault; the rest
 // navigate inside the preview once the click has bubbled, so a click never navigates twice.
 window.addEventListener('click',event=>{
  const anchor=(event.target as Element)?.closest?.('a[href]') as HTMLAnchorElement|null;if(!anchor||event.defaultPrevented)return;
  const href=anchor.getAttribute('href')||'';if(href.startsWith('blob:')||href.startsWith('data:'))return;
  event.preventDefault();const url=new URL(href,routeUrl());if(url.pathname.startsWith('/api/'))void download(url);else navigate(url);
 });
 // A plain <img src="/api/…"> (search results) cannot reach the in-memory API under the
 // preview's CSP, so it gets a blob URL from the fixture API instead.
 const placeholder='data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';
 async function previewImage(img:HTMLImageElement){
  const src=img.getAttribute('src')||'';if(!src.startsWith('/api/'))return;
  img.src=placeholder;const response=await api.request(new URL(src,origin));
  if(response.ok&&img.isConnected)img.src=URL.createObjectURL(await response.blob());else img.dispatchEvent(new Event('error'));
 }
 new MutationObserver(records=>{for(const record of records){
  if(record.type==='attributes'&&record.target instanceof HTMLImageElement)void previewImage(record.target);
  for(const node of record.addedNodes)if(node instanceof Element)for(const img of node.matches('img')?[node as HTMLImageElement]:node.querySelectorAll('img'))void previewImage(img);
 }}).observe(document.documentElement,{subtree:true,childList:true,attributes:true,attributeFilter:['src']});
 if('serviceWorker' in navigator){
  // The standalone build has no registration code; prevent imported components
  // from registering a production worker on a shared static origin.
  try{Object.defineProperty(navigator.serviceWorker,'register',{value:async()=>{throw new Error('Service workers are disabled in the visual preview.');}});}catch{/* No worker is registered by this build. */}
 }
 if(options.get('phone')==='1')installPhone();
 renderControls();
 (window as any).__openbackyPreview={version:1,state,source:'sample-only',routes:screens,request:api.request,unhandled:api.unhandled,phoneCalls,phoneArgs};
}
const screens=[['Photos','/library'],['Files: Documents','/library?mode=documents'],['Files: All files','/library?mode=files'],['Albums','/albums'],['Album detail','/albums/'+id(40)],['Shared: From others','/shared'],['Received album','/received/'+id(50)],['Received folder','/received/'+id(51)],['Shared: Your links','/shared?show=links'],['You','/you'],['Inbox','/inbox'],['Photos: Recently added','/library?sort=uploaded'],['Search','/search'],['Storage','/storage'],['Household','/users'],['Profile and sign-in','/account'],['Billing','/billing'],['Trash','/trash'],['Activity','/activity'],['System status','/operations'],['Device backup','/device-backup'],['System configuration','/config'],['Public collection','/s/'+sampleToken],['Guest album','/guest/'+id(95)],['Guest folder','/folder-guest/'+id(96)]];
function renderControls(){
 const panel=document.createElement('details');panel.id='preview-controls';
 panel.innerHTML='<summary>Sample preview</summary><div class="preview-controls-body"><strong>openBacky visual preview</strong><p>Fictional files. Changes stay in this browser and reset on reload.</p><label>Screen<select id="preview-screen"></select></label><label>State<select id="preview-state"><option value="populated">Populated</option><option value="empty">Empty</option><option value="loading">Loading</option><option value="error">Error</option></select></label><label><input id="preview-phone" type="checkbox">Simulate Android shell</label><label><input id="preview-login" type="checkbox">Show sign-in screen</label><button id="preview-reset">Reset sample data</button><p id="preview-notice" role="status" hidden></p><small>Use the app to select files, open menus, edit folders and review dialogs. Uploads, emails and payments are disabled.</small></div>';
 const style=document.createElement('style');style.textContent='#preview-controls{position:fixed;z-index:2147483647;right:12px;bottom:calc(168px + env(safe-area-inset-bottom,0px));width:max-content;max-width:calc(100vw - 24px);font:14px/1.45 Archivo,ui-sans-serif,system-ui,sans-serif;color:#10272a;background:#ffffff;border:1px solid #74878a;border-radius:16px;box-shadow:0 8px 24px rgb(16 39 42 / .12)}#preview-controls summary{min-height:44px;padding:12px 16px;cursor:pointer;color:#0c6660;font-weight:600}#preview-controls[open]{width:310px}.preview-controls-body{display:grid;gap:12px;padding:0 16px 16px;max-height:65vh;overflow:auto}.preview-controls-body p{margin:0;color:#4e6366}.preview-controls-body label{display:flex;gap:10px;align-items:center;justify-content:space-between}.preview-controls-body select{max-width:180px;font:inherit;min-height:36px;padding:4px}.preview-controls-body button{min-height:44px;border:1px solid #74878a;border-radius:999px;background:#dbefeb;color:#10272a}.preview-controls-body small{color:#4e6366}#preview-notice{color:#b4232c}@media(min-width:721px){#preview-controls{bottom:16px}}';
 document.head.append(style);document.body.append(panel);if(options.get('controls')==='hide')panel.hidden=true;
 const select=panel.querySelector('#preview-screen') as HTMLSelectElement;
 for(const [label,path] of screens){const option=document.createElement('option');option.value=path;option.textContent=label;select.append(option);}select.value=routeUrl().pathname+routeUrl().search;
 select.onchange=()=>navigate(select.value,true);
 const change=(key:string,value:string)=>{const url=new URL(actualLocation.href);url.searchParams.set(key,value);actualLocation.href=url.href;};
 const states=panel.querySelector('#preview-state') as HTMLSelectElement;states.value=state;states.onchange=()=>change('state',states.value);
 for(const [key,label,choices] of [['runtime','Runtime',[['hosted','Hosted'],['selfhosted','Self-hosted']]],['role','Role',[['admin','Administrator'],['member','Member']]]] as const){const row=document.createElement('label');row.textContent=label;const select=document.createElement('select');select.setAttribute('aria-label',label);for(const [value,text] of choices){const option=document.createElement('option');option.value=value;option.textContent=text;select.append(option);}select.value=options.get(key)||choices[0][0];select.onchange=()=>change(key,select.value);row.append(select);states.parentElement!.after(row);}
 const phone=panel.querySelector('#preview-phone') as HTMLInputElement;phone.checked=options.get('phone')==='1';phone.onchange=()=>change('phone',phone.checked?'1':'0');
 const login=panel.querySelector('#preview-login') as HTMLInputElement;login.checked=options.get('session')==='login';login.onchange=()=>change('session',login.checked?'login':'member');
 (panel.querySelector('#preview-reset') as HTMLButtonElement).onclick=()=>actualLocation.reload();
}
// The phone's library for Photos and On this phone: copies already in the sample library (a receipt
// with the same size), photos only on the phone spread over months, a video, and one whose copy
// cannot be confirmed. `?photos=none|limited` previews the access states.
function phoneLibrary(){
 const media=api.data.entries.filter(entry=>!entry.deleted&&!entry.parent&&(entry.preview_kind==='image'||entry.preview_kind==='video')),day=86400000;
 const taken=(entry:SampleEntry)=>Number(entry.capture_time??entry.created);
 const both=[20,22,24,31,101,103,104,107,110].map(n=>media.find(entry=>entry.id===id(n))).filter((entry):entry is SampleEntry=>!!entry).map((entry,i)=>({id:'sample:copy-'+i,revision:'sample-1',name:'PXL_2026_'+String(i).padStart(4,'0')+(entry.preview_kind==='video'?'.mp4':'.jpg'),kind:entry.preview_kind as 'image'|'video',size:entry.size,takenAt:taken(entry),addedAt:taken(entry)+60000,modifiedAt:taken(entry),folderId:'sample:Camera',folderPath:'DCIM/Camera',backups:[{jobId:'job-copy-'+i,state:'COMPLETE',entryId:entry.id,destination:null}],sample:entry.sample}));
 const only=api.data.phoneEntries.map((entry,i)=>{const at=entry.created-(i<6?i*3600000:Math.floor(i/3)*29*day+i*3600000);return{id:entry.id,revision:'sample-1',name:i===4?'Phone memory 05.mp4':entry.name,kind:(i===4?'video':'image') as 'image'|'video',size:entry.size,takenAt:at,addedAt:at+60000,modifiedAt:at,folderId:'sample:Camera',folderPath:'DCIM/Camera',backups:[],cachedStatus:{state:'not-backed-up',entryId:null,checkedAt:Date.now()} as {state:'not-backed-up'|'backed-up';entryId:string|null;checkedAt:number}|undefined,sample:entry.sample};});
 const unsure=only.length?[{...only[1],id:'sample:unconfirmed',name:'Phone memory copy.jpg',takenAt:only[1].takenAt-1800000,addedAt:only[1].addedAt-1800000,cachedStatus:undefined,backups:[{jobId:'job-unconfirmed',state:'COMPLETE',entryId:id(299),destination:null}]},
  // Never checked: no receipt and no native verdict, so no mark. The phone's own match (simulated
  // below) gives the second one a verdict, which Photos reads again when the match completes.
  {...only[2],id:'sample:unchecked',name:'Phone memory unchecked.jpg',takenAt:only[2].takenAt-1800000,addedAt:only[2].addedAt-1800000,cachedStatus:undefined},
  {...only[3],id:'sample:matched-later',name:'Phone memory matched later.jpg',takenAt:only[3].takenAt-1800000,addedAt:only[3].addedAt-1800000,cachedStatus:undefined}]:[];
 // `?phone-library=large` adds three years of phone-only photos, so pages and the horizon split.
 const older=options.get('phone-library')==='large'?Array.from({length:260},(_,i)=>{const at=sampleTime-400*day-i*4*day;return{...only[i%only.length],id:'sample:older-'+i,name:'Older phone photo '+(i+1)+'.jpg',kind:'image' as const,takenAt:at,addedAt:at+60000,modifiedAt:at,backups:[],cachedStatus:{state:'not-backed-up' as const,entryId:null,checkedAt:Date.now()}};}):[];
 return [...both,...only,...unsure,...older].sort((a,b)=>b.addedAt-a.addedAt);
}
function installPhone(){
 const access=options.get('photos'),library=phoneLibrary();
 const w=window as any;w.androidBridge={};const status={enrolled:true,origin,deviceSessionId:id(90),settings:{...DEFAULT_SYNC_SETTINGS,sourceFolders:[]},permission:{images:access==='none'?'none':access==='limited'?'selected':'full',videos:access==='none'?'none':access==='limited'?'selected':'full',notifications:'granted',limitedAccess:access==='limited'},matching:{state:'idle',accountId:null,deviceSessionId:id(90),origin,total:0,checked:0,matched:0,reused:0,updatedAt:0,completedAt:null} as Record<string,unknown>,counts:EMPTY_COUNTS,lastRunAt:null,lastErrorCode:null,stopped:false};
 w.__previewNativePromise=async(plugin:string,method:string,args?:any)=>{
  if(plugin!=='NativeSync')return {};
  phoneCalls.push(method);
  if(method==='getCapabilities')return {...WEB_CAPABILITIES,nativeSync:true,platform:'android',androidSdk:36,pickedUpload:true,folderBackup:true,instantFolderBackup:true,deviceLibrary:true,deviceContentDates:true,deviceTrash:options.get('device-trash')!=='0',downloadTracking:true,backgroundMatching:true};
  if(method==='getStatus')return status;if(method==='getSettings')return status.settings;if(method==='getPermissionState')return status.permission;
  if(method==='setSettings'){Object.assign(status.settings,args?.settings||args);return status;}
  if(method==='exportDiagnostics')return {pushRegistered:false,counts:EMPTY_COUNTS};
  if(method==='listMediaFolders')return{folders:[{id:'sample:Camera',name:'Camera',path:'DCIM/Camera',images:api.data.phoneEntries.length,videos:0}],limitedAccess:false};
  // The phone's own account match: running, then complete about 1.5s later with one new verdict.
  if(method==='checkDeviceBackups'){
   status.matching={...status.matching,state:'running',accountId:id(1),updatedAt:Date.now()};
   setTimeout(()=>{const later=library.find(item=>item.id==='sample:matched-later');if(later)Object.assign(later,{cachedStatus:{state:'not-backed-up',entryId:null,checkedAt:Date.now()}});status.matching={...status.matching,state:'complete',total:library.length,checked:library.length,completedAt:Date.now(),updatedAt:Date.now()};},1500);
   return {status:'accepted',accepted:1};
  }
  // Step 2 actions. Back up queues a job and, about a second later, completes it as a new library
  // entry. The phone's trash answers like Android: `?phone-trash=cancel` (or setting
  // window.__previewPhoneTrash) cancels the system dialog; confirming removes the items.
  if(method==='uploadDeviceMedia'||method==='trashDeviceMedia')phoneArgs.push({method,args});
  if(method==='uploadDeviceMedia'){
   const jobs=(args?.items||[]).map((selected:{id:string},n:number)=>{
    const item=library.find(value=>value.id===selected.id) as any;if(!item)return null;
    const job={jobId:'job-up-'+Date.now()+'-'+n,state:'QUEUED',entryId:null as string|null,destination:args.destination};item.backups=[...item.backups,job];item.cachedStatus=undefined;status.counts={...status.counts,queued:status.counts.queued+1};
    setTimeout(()=>{const source=api.data.phoneEntries.find(entry=>entry.id===item.id)||api.data.entries.find(entry=>entry.preview_kind==='image')!;const entryId=item.id.startsWith('sample:')?id(600+n):item.id;
     if(!api.data.entries.some(entry=>entry.id===entryId))api.data.entries.push({...source,id:entryId,name:item.name,size:item.size,parent:null,created:Date.now(),capture_time:item.takenAt??item.addedAt,deleted:undefined});
     Object.assign(job,{state:'COMPLETE',entryId});(api.data as {latestUpload?:string}).latestUpload=entryId;status.counts={...status.counts,queued:status.counts.queued-1,complete:status.counts.complete+1};},1000);
    return {id:job.jobId,state:'QUEUED'};
   }).filter(Boolean);
   return {jobs,skipped:0};
  }
  if(method==='trashDeviceMedia'){
   if((w.__previewPhoneTrash||options.get('phone-trash'))==='cancel')return {status:'ignored',accepted:0};
   const ids=new Set((args?.items||[]).map((item:{id:string})=>item.id));
   for(let i=library.length-1;i>=0;i--)if(ids.has(library[i].id))library.splice(i,1);
   return {status:'accepted',accepted:ids.size};
  }
  if(method==='verifyDeviceCopy')return {verified:false};
  if(method==='requestMediaAccess'){status.permission={...status.permission,images:'full',videos:'full',limitedAccess:false};return status.permission;}
  if(method==='listDeviceMedia'){
   const shown=status.permission.images==='none'&&status.permission.videos==='none'?[]:status.permission.limitedAccess?library.slice(0,8):library;
   const ids=Array.isArray(args?.ids)?new Set(args.ids):null,offset=Number(args?.cursor)||0,limit=Math.min(100,Number(args?.limit)||50);
   const matching=ids?shown.filter(item=>ids.has(item.id)):args?.sort==='content'?shown.filter(item=>deviceStamp(item)>=(args.takenFromMs??-Infinity)&&deviceStamp(item)<(args.takenUntilMs??Infinity)).sort((a,b)=>deviceStamp(b)-deviceStamp(a)):shown;
   const page=matching.slice(offset,offset+limit);
   return{items:page.map(({sample,...item})=>item),total:matching.length,nextCursor:!ids&&offset+limit<matching.length?String(offset+limit):null,limitedAccess:status.permission.limitedAccess,origin,deviceSessionId:id(90)};
  }
  if(method==='deviceThumbnail')return {data:library.find(e=>e.id===args?.items?.[0]?.id)?.sample==='family'?assets.family:assets.beach};if(method==='listJobs')return{jobs:[],nextCursor:null};if(method==='listDownloads')return{downloads:[]};
  if(method==='getBiometricStatus')return{available:false,enrolled:false,enabled:false};return{status:'accepted',accepted:1};
 };
}
