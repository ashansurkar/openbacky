export const phoneMethods=['getCapabilities','getStatus','getSettings','setSettings','getPermissionState','listMediaFolders','listDeviceMedia','deviceThumbnail','listJobs','exportDiagnostics','getDownloadTracking','listDownloads','getBiometricStatus','addListener','removeListener','start','pause','resume','retryJobs','cancelJobs','requestMediaAccess','openMediaAccessSettings','openDeviceMedia','checkDeviceBackups','uploadDeviceMedia','trashDeviceMedia','verifyDeviceCopy','cacheDeviceMediaStatus'];
// Backup states for screenshots: `?phone=1&backup=uploading|finishing|safe|permission`; finishing confirms a file every
// two seconds until the batch is safe, so the step fill, Safe check and arrivals run. Answers getStatus and listJobs and
// hands every other call to the simulator in browser.ts. Uploading confirms bytes over time so time left appears.
// Entry IDs are sample photos the preview API already serves thumbnails for.
const backupScenario=`(()=>{const scenario=new URLSearchParams(window.location.search).get('backup');if(!['uploading','finishing','safe','permission'].includes(scenario||''))return;
const origin=location.protocol==='file:'?'https://visual-preview.invalid':location.origin,session='00000000-0000-4000-8000-000000000090',entry=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const started=Date.now(),day=new Date();day.setHours(10,0,0,0);const morning=Math.min(day.getTime(),Date.now()-60000),MB=1048576;
const counts=(c)=>({queued:0,active:0,complete:0,waiting:0,blocked:0,failed:0,...c});
const job=(id,state,n,at,mime='image/jpeg',size=4.2*MB,offset=0)=>({id:'job-'+id,source:'media',state,mediaKey:'m'+id,mime,size,confirmedOffset:offset,attempts:1,nextAttemptAt:null,errorCode:null,destination:null,entryId:state==='COMPLETE'?entry(n):null,updatedAt:at,name:'PXL_20261127_'+String(id).padStart(4,'0')+'.jpg',sourceFolder:{id:'sample:Camera',name:'Camera'}});
const today=[20,21,22,23,100,101,102,103].map((n,i)=>job(i,'COMPLETE',n,morning-i*300000,n===24||n===100?'video/mp4':'image/jpeg'));
const yesterday=[104,105,106,107,108,109,110,111,112,113,114,115].map((n,i)=>job(20+i,'COMPLETE',n,morning-86400000-i*600000));
const earlier=[116,117,118,119,120].map((n,i)=>job(40+i,'COMPLETE',n,morning-3*86400000-i*600000));
const finished=()=>scenario==='finishing'?Math.min(8,5+Math.floor((Date.now()-started)/2000)):0;
function status(){
  const uploading=scenario==='uploading',permission=scenario==='permission',done=finished(),finishing=scenario==='finishing'&&done<8;
  const total=35*MB,confirmed=uploading?Math.min(total*.92,14*MB+(Date.now()-started)/1000*(.35*MB)):finishing?total*done/8:total,complete=uploading?3:finishing?done:8;
  const live=counts(uploading?{active:2,queued:3,complete}:finishing?{active:1,queued:7-done,complete}:permission?{blocked:4,complete:3}:{complete});
  return {enrolled:true,origin,deviceSessionId:session,
    settings:{enabled:true,paused:false,mediaTypes:['image','video'],destination:{connectorId:null,parentId:null},constraints:['unmetered'],baselineAt:started-86400000,includeExisting:false,sourceFolders:null,preserveFolders:true,createAlbums:false},
    permission:permission?{images:'none',videos:'none',notifications:'granted',limitedAccess:false}:{images:'full',videos:'full',notifications:'granted',limitedAccess:false},
    counts:live,queuedBytes:uploading?12*MB:0,
    uploadProgress:{batchId:'preview-batch',groups:[],counts:live,totalFiles:permission?7:8,confirmedBytes:permission?13*MB:confirmed,totalBytes:permission?30*MB:total},
    lastRunAt:Date.now()-60000,lastErrorCode:permission?'SYNC_BLOCKED_PERMISSION':null,stopped:false};
}
window.__previewBackupOverride=(plugin,method,args)=>{
  if(plugin!=='NativeSync')return undefined;
  if(method==='getStatus')return status();
  if(method==='getSettings')return status().settings;
  if(method==='listJobs'){
    const states=args&&args.states||[];
    const arrived=scenario==='finishing'?[24,31,20].slice(0,Math.max(0,finished()-5)).map((n,i)=>job(80+i,'COMPLETE',n,started+(i+1)*2000,n===24?'video/mp4':'image/jpeg')).reverse():[];
    if(states.includes('COMPLETE'))return {jobs:[...arrived,...today,...yesterday,...earlier],nextCursor:null};
    if(scenario==='finishing'&&finished()<8)return {jobs:Array.from({length:8-finished()},(_,i)=>job(90+i,i?'QUEUED':'UPLOADING_PARTS',0,Date.now())),nextCursor:null};
    if(scenario==='uploading')return {jobs:[job(60,'UPLOADING_PARTS',0,Date.now(),'image/jpeg',4.2*MB,2.6*MB),job(61,'UPLOADING_PARTS',0,Date.now(),'video/mp4',9.8*MB,1.1*MB),job(62,'QUEUED',0,Date.now()),job(63,'QUEUED',0,Date.now()),job(64,'QUEUED',0,Date.now())],nextCursor:null};
    if(scenario==='permission')return {jobs:[0,1,2,3].map(i=>job(70+i,'BLOCKED_PERMISSION',0,Date.now())),nextCursor:null};
    return {jobs:[],nextCursor:null};
  }
  return undefined;
};})();`;
// Capacitor detects its platform when imported. This prelude runs before the
// module graph, with all real behavior delegated to the in-memory simulator.
export const phonePrelude=`if(new URLSearchParams(window.location.search).get('phone')==='1'){${backupScenario}window.androidBridge={};window.Capacitor={PluginHeaders:[{name:'NativeSync',methods:${JSON.stringify(phoneMethods.map(name=>({name,rtype:'promise'})))}},{name:'App',methods:[{name:'getLaunchUrl',rtype:'promise'},{name:'exitApp',rtype:'promise'},{name:'addListener',rtype:'callback'},{name:'removeListener',rtype:'promise'}]},{name:'SystemBars',methods:[{name:'setStyle',rtype:'promise'}]}],nativeCallback:()=>Promise.resolve('sample-listener'),nativePromise:(...args)=>{const value=window.__previewBackupOverride?.(...args);return value===undefined?window.__previewNativePromise(...args):Promise.resolve(value);}};}`;
