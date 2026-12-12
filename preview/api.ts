import {photoCalendarTime} from '../src/lib/media-presentation';
import {localDateBounds} from '../src/lib/collection-query';
import {albumAvatarInitials} from '../src/lib/album-people';
import {createSeed,id,sampleTime,sampleToken,type PreviewState,type SampleEntry} from './fixtures';

const json=(value:unknown,status=200)=>Response.json(value,{status,headers:{'Cache-Control':'no-store'}});
const mediaEntry=(entry:SampleEntry)=>({...entry,type:entry.kind,kind:entry.preview_kind||null,canRemove:entry.owner===id(1)});
const primaryList=/^\/(entries|library-feed|albums|notifications|recipient-shares|trash|activity|operations|search)$/;
export function createPreviewApi(state:PreviewState='populated',asset:(entry:SampleEntry,path:string)=>Promise<Response>=async()=>new Response(null,{status:404}),config:{authProvider?:'native'|'magic';setupRequired?:boolean;authError?:''|'error'|'code';recoverable?:boolean;batches?:boolean}={}){
 const data=createSeed(state==='empty'),unhandled:{method:string;path:string}[]=[],pins:{id:string;pinned:number}[]=[];let serial=1000;
 const unsupported=(method:string,path:string)=>{unhandled.push({method,path});return json({error:`This action is not simulated in the visual preview (${method} ${path}). Reset samples to restore the starting layout.`},501);};
 const keptOut=(entry:SampleEntry)=>{for(let folder=data.entries.find(item=>item.id===entry.parent);folder;folder=data.entries.find(item=>item.id===folder!.parent))if(folder.keep_out_of_photos)return true;return false;};
 const sharedShare=(entryId:string)=>{const share=data.received.find(share=>(share as {root?:string}).root&&data.sharedEntries.some(entry=>entry.id===entryId)),root=data.sharedEntries.find(entry=>entry.id===(share as {root?:string}|undefined)?.root);return share&&root?{share,root}:null;};
 const librarySharesFor=(entry:string)=>data.received.flatMap(share=>{const root=data.sharedEntries.find(item=>item.id===(share as {root?:string}).root);if(!root||(entry&&!data.sharedEntries.some(item=>item.id===entry)))return [];return [{id:share.id,entryId:root.id,location:{id:'',name:'openBacky storage'},path:[{id:root.id,name:root.name}],permission:share.permission,allowDownload:!!share.allow_download}];});
 const pinnedFolder=(entry:SampleEntry,pinned:number)=>{const shared=entry.owner!==data.user.id?sharedShare(entry.id):null,owner=shared?shared.share.person:{id:data.user.id,display_name:data.user.displayName,username:data.user.username,avatar_version:0};
  return{id:entry.id,name:entry.name,parent:shared&&entry.id===shared.root.id?null:entry.parent,connector_id:entry.connector_id,keep_out_of_photos:entry.keep_out_of_photos?1:0,pinned,owner,shared:!!shared,libraryShare:shared?{id:shared.share.id,entryId:shared.root.id,permission:shared.share.permission,allowDownload:!!shared.share.allow_download}:null};};
 function listing(params:URLSearchParams,feed=false){
  let entries=data.entries.filter(entry=>!entry.deleted&&entry.owner===data.user.id),parent=params.get('parent')||null,view=params.get('view');
  if(feed&&params.get('favourite')!=='1')entries=entries.filter(entry=>!keptOut(entry));
  if(view==='media'||view==='recent')entries=entries.filter(entry=>['image','video'].includes(entry.preview_kind||''));
  else if(view==='documents')entries=entries.filter(entry=>entry.kind==='file'&&!!entry.mime&&(/^(text\/|application\/pdf)/.test(entry.mime)));
  else entries=entries.filter(entry=>entry.parent===parent);
  const query=(params.get('q')||params.get('filterName')||params.get('name')||'').toLowerCase();if(query)entries=entries.filter(entry=>entry.name.toLowerCase().includes(query));
  if(params.get('favourite')==='1'||params.get('filterFavourite')==='1')entries=entries.filter(entry=>entry.favourite);
  const connector=params.get('connector');if(connector&&!['all','root'].includes(connector))entries=entries.filter(entry=>(entry.connector_id||'')===connector);
  const taken=(entry:SampleEntry)=>Number(entry.capture_time??entry.created);
  if(view==='media'){
    const start=params.get('takenFrom')||'',end=params.get('takenTo')||'',local=localDateBounds(start,end),added=localDateBounds(params.get('from')||'',params.get('to')||'');
    entries=entries.filter(entry=>{
      const exif=entry.capture_time!=null&&entry.preview_kind==='image';
      const from=exif&&start?Date.parse(start):local.from,until=exif&&end?Date.parse(end)+86400000:local.until;
      return taken(entry)>=(from??-Infinity)&&taken(entry)<(until??Infinity)&&entry.created>=(added.from??-Infinity)&&entry.created<(added.until??Infinity);
    });
  }
  const contentTime=view==='media'?photoCalendarTime:taken;
  entries.sort((a,b)=>params.get('sort')==='name'?a.name.localeCompare(b.name):params.get('sort')==='uploaded'?b.created-a.created:contentTime(b)-contentTime(a));if(params.get('direction')==='asc')entries.reverse();
  return{entries,breadcrumbs:parent?data.entries.filter(entry=>entry.id===parent).map(({id,name})=>({id,name})):[],nextCursor:null,limit:100};
 }
 function collection(){const entries=data.entries.filter(entry=>entry.kind==='file'&&['image','video'].includes(entry.preview_kind||'')&&!entry.deleted);return{id:id(40),name:'Summer together',title:'Summer together',type:'album',cover_entry_id:id(20),cover_kind:'image',cover_focal_x:null,cover_focal_y:null,cover_focal_manual:false,permission:'VIEW',allowDownload:true,allow_download:true,expires:sampleTime+30*86400000,entries:entries.map(mediaEntry),nextCursor:null};}
 async function request(input:string|URL,method='GET',body?:unknown):Promise<Response>{
  const url=new URL(input,'https://visual-preview.invalid'),path=url.pathname.replace(/^\/api/,'').replace(/\/$/,'')||'/',params=url.searchParams;
  const write=!['GET','HEAD'].includes(method),value=(body&&typeof body==='object'?body:{}) as Record<string,any>;
  const supportedWrite=/^(?:POST \/auth\/[^/]+(?:\/[^/]+)?|PATCH \/profile|DELETE \/profile\/avatar|POST \/folders|POST \/albums|(?:PATCH|DELETE) \/albums\/[^/]+|POST \/albums\/[^/]+\/(?:items|entries)|DELETE \/albums\/[^/]+\/items\/[^/]+|POST \/shares|DELETE \/shares\/[^/]+|(?:PATCH|DELETE) \/entries\/[^/]+|(?:POST|PUT|PATCH|DELETE) \/entries\/[^/]+\/favourite|(?:PUT|DELETE) \/entries\/[^/]+\/keep-out-of-photos|(?:PUT|DELETE) \/pinned-folders\/[^/]+|POST \/notifications\/.*|DELETE \/trash|(?:POST|DELETE) \/trash\/[^/]+(?:\/restore)?)$/;
  // Opt-in media timing diagnostics are fire-and-forget; the preview accepts and drops them.
  if(method==='POST'&&path==='/diagnostics/media')return new Response(null,{status:204});
  if(write&&!supportedWrite.test(method+' '+path))return unsupported(method,path);
  if(!write&&primaryList.test(path)){
   if(state==='error')return json({error:'Sample error: this view could not be loaded. Choose Populated in the preview controls to recover.'},503);
   if(state==='loading')return new Promise<Response>(()=>{});
  }
  if(path==='/auth/status')return json({user:data.signedIn?data.user:null,setupRequired:!!config.setupRequired&&!data.signedIn,authProvider:config.authProvider||'magic',signupEnabled:config.authProvider!=='native'});
  if(path==='/auth/logout'){data.signedIn=false;return json({ok:true});}
  // Sign-in variants for visual review: a code challenge that keeps the session signed out, and the real error wording.
  if(config.authError==='error'&&path==='/auth/code')return json({error:'Too many code requests. Wait a minute before trying again.'},429);
  if(config.authError==='code'&&path==='/auth/code/verify')return json({error:'That code is incorrect, expired, or already used. Request a new code if needed.'},400);
  if(config.authError==='error'&&path==='/auth/login')return json({error:'Email or password is incorrect.'},401);
  if(path==='/auth/code')return json({challenge:'C'.repeat(43),resendAfter:30,expiresIn:600});
  if(path==='/auth/password')data.user.mustChangePassword=false;
  if(path.startsWith('/auth/')){data.signedIn=true;return json({ok:true,user:data.user});}
  if(path==='/profile'){Object.assign(data.user,value,{onboardingComplete:true});return json({user:data.user});}
  if(path==='/profile/avatar')return json({user:data.user});
  if(path==='/storage')return json({used:2480000000,quota:10737418240,maxUpload:2147483648,files:data.entries.filter(entry=>entry.kind==='file'&&!entry.deleted).length,managedUsed:2432000000,connectedUsed:48000000,householdManagedUsed:config.authProvider==='native'?undefined:4180000000});
  if(path==='/connectors')return json({connectors:data.connectors,nextCursor:null});
  if(path==='/batches')return json({batches:config.batches?[{id:id(70),kind:'move',status:'running',total:24,completed:9,failed:0},{id:id(71),kind:'copy',status:'completed_with_errors',total:6,completed:4,failed:2,items:[{entryId:id(5),status:'failed',error:'A file with this name already exists.'}]}]:[]});
  // Fictional weekly counts for the Admin page's Analytics tab.
  if(path==='/admin/analytics'){const days=params.get('days')==='28'?28:7,f=days/7,r=(n:number)=>Math.round(n);
    const week=(scale:number)=>({sites:[{host:'openbacky.com',visitors:r(412*scale),pageviews:r(1180*scale)},{host:'app.openbacky.com',visitors:r(96*scale),pageviews:r(640*scale)}],clicks:r(88*scale),signups:r(14*scale),activated:r(9*scale),retained:r(6*scale),eligible:r(11*scale),failed:r(3*scale),affected:r(2*scale),retried:r(5*scale),
      pricing:r(120*scale),android:r(31*scale),selfHost:r(18*scale),storageConnected:r(3*scale),albums:r(12*scale),shares:r(7*scale),onboarded:r(8*scale),active:r(27*scale),errors:r(4*scale),errorAccounts:r(2*scale)});
    return json({connected:true,days,generated:Date.now(),current:week(f),previous:week(f*.8),sources:[{name:'Search',current:r(380*f),previous:r(300*f)},{name:'Direct',current:r(210*f),previous:r(190*f)},{name:'newsletter',current:r(40*f),previous:0}],
      database:{current:{signups:r(16*f),activated:r(10*f),members:r(3*f)},previous:{signups:r(12*f),activated:r(8*f),members:r(2*f)},weeks:[3,5,4,6,2,7,5,8,6,7,7,9]}});}
  // Fictional accounts only: the operator's Storage tab, sorted by total bytes.
  if(path==='/admin/storage'){const GiB=1024**3,MiB=1024**2,users=[
    {id:id(901),email:'river.harbour@example.test',displayName:'River Harbour',disabled:false,managedBytes:Math.round(8.4*GiB),ownBytes:Math.round(212*GiB),albumContributionBytes:2*GiB,files:18420},
    {id:id(902),email:'alex@example.test',displayName:'Alex Morgan',disabled:false,managedBytes:Math.round(6.2*GiB),ownBytes:0,albumContributionBytes:32*MiB,files:4310},
    {id:id(903),email:'sam.quay@example.test',displayName:'Sam Quay',disabled:false,managedBytes:0,ownBytes:Math.round(48*GiB),albumContributionBytes:4*GiB,files:2905},
    {id:id(904),email:'jamie@example.test',displayName:'Jamie Morgan',disabled:false,managedBytes:Math.round(1.1*GiB),ownBytes:0,albumContributionBytes:0,files:812},
    {id:id(905),email:'morgan.longname-with-a-very-long-address@example.test',displayName:null,disabled:true,managedBytes:Math.round(240*MiB),ownBytes:0,albumContributionBytes:0,files:96},
    {id:id(906),email:'new.member@example.test',displayName:'New Member',disabled:false,managedBytes:0,ownBytes:0,albumContributionBytes:0,files:0}];
    const ownBytes=users.reduce((n,u)=>n+u.ownBytes,0),byoByProvider=[{provider:'b2',connections:2,accounts:2,files:17905,bytes:ownBytes}];
    // Account details, household plans and 30 recorded days of totals, as the hosted Worker reports them.
    const day=86_400_000,plans=['family','family','byo','plus','free','free'],limits:Record<string,number>={free:10,byo:10,plus:100,family:1024};
    const detailed=users.map((u,i)=>({...u,managedFiles:u.managedBytes?Math.ceil(u.files/(u.ownBytes?20:1)):0,ownFiles:u.ownBytes?u.files-(u.managedBytes?Math.ceil(u.files/20):0):0,
      trashBytes:Math.round(u.managedBytes*[.04,.12,0,.02,0,0][i]),lastUpload:u.files?Date.now()-[0,2,21,40,400,0][i]*day:null,
      household:{plan:plans[i],managedBytes:plans[i]==='family'?Math.round(14.6*GiB):u.managedBytes,limitBytes:limits[plans[i]]*GiB,recovering:false}}));
    const managedBytes=users.reduce((n,u)=>n+u.managedBytes,0),total=managedBytes+users.reduce((n,u)=>n+u.ownBytes,0);
    const trend=Array.from({length:30},(_,i)=>({day:new Date(Date.now()-(29-i)*day).toISOString().slice(0,10),managedBytes:Math.round(managedBytes*(0.82+i*0.006)),ownBytes:Math.round(ownBytes*(0.9+i*0.003)),files:24000+i*40,users:users.length}));
    return json({summary:{users:users.length,managedOnly:3,ownOnly:1,both:1,none:1,managedBytes,ownBytes,albumContributionBytes:users.reduce((n,u)=>n+u.albumContributionBytes,0),files:users.reduce((n,u)=>n+u.files,0),
      disabled:1,trashBytes:detailed.reduce((n,u)=>n+u.trashBytes,0),media:{photoBytes:Math.round(total*.55),videoBytes:Math.round(total*.38),otherBytes:total-Math.round(total*.55)-Math.round(total*.38)}},
      users:detailed,byoByProvider,trend,generated:Date.now(),households:{resolved:5,total:5,plans:[{plan:'free',households:2},{plan:'byo',households:1},{plan:'family',households:1},{plan:'plus',households:1}],nearLimit:0,recovering:0}});}
  if(path==='/push')return json({configured:false,publicKey:'',subscriptions:[]});
  // Photos' pending poll: `latest` moves when the simulated phone finishes an upload, so the feed reloads.
  if(path==='/uploads'&&params.get('library')==='pending')return json({pending:[],latest:(data as {latestUpload?:string}).latestUpload??null});
  if(path==='/uploads')return json({uploads:config.recoverable?[{id:id(72),name:'Harbour walk.mov',size:734003200,offset:281018368,parent:null,connectorId:null},{id:id(73),name:'Tax return 2025.pdf',size:2400000,offset:1200000,parent:null,connectorId:null}]:[]});
  if(path==='/library-shares')return json({folders:librarySharesFor(params.get('entry')||''),nextCursor:null});
  if(path==='/entries'||path==='/library-feed')return json(listing(params,path==='/library-feed'));
  if(path==='/pinned-folders')return json({folders:pins.flatMap(pin=>{const entry=[...data.entries,...data.sharedEntries].find(entry=>entry.id===pin.id&&entry.kind==='folder'&&!entry.deleted);return entry?[pinnedFolder(entry,pin.pinned)]:[];})});
  const pinMatch=/^\/pinned-folders\/([^/]+)$/.exec(path);
  if(pinMatch){
   const folder=[...data.entries,...data.sharedEntries].find(entry=>entry.id===pinMatch[1]&&!entry.deleted);
   if(method==='DELETE'){const index=pins.findIndex(pin=>pin.id===pinMatch[1]);if(index>=0)pins.splice(index,1);return json({pinned:false});}
   if(!folder)return json({error:'Folder not found.'},404);if(folder.kind!=='folder')return json({error:'Only folders can be pinned.'},400);
   if(!pins.some(pin=>pin.id===folder.id))pins.unshift({id:folder.id,pinned:Date.now()});
   return json({pinned:true,folder:pinnedFolder(folder,pins.find(pin=>pin.id===folder.id)!.pinned)});
  }
  if(path==='/search'){
   const query=(params.get('q')||'').toLowerCase(),type=params.get('type')||'all';
   const results=data.entries.filter(entry=>entry.kind==='file'&&!entry.deleted&&entry.name.toLowerCase().includes(query)&&(type==='all'||entry.preview_kind===type)&&(!params.has('favourite')||entry.favourite));
   const albums=type==='all'&&!params.has('album')&&!params.has('favourite')?data.albums.filter(album=>album.title.toLowerCase().includes(query)).map(album=>({...album,kind:'album',type:'album',name:album.title})):[];
   return json({results:[...albums,...results.map(entry=>({...entry,type:'file',entryId:entry.id,canDownload:true}))],nextCursor:null});
  }
  if(path==='/organization/tags')return json({tags:data.tags});
  if(path==='/organization/albums')return json({albums:data.albums});
  if(path==='/organization/members')return json({members:data.members.map(member=>({...member,display_name:member.displayName}))});
  if(path==='/search/people')return json({members:data.members.map(member=>({...member,display_name:member.displayName}))});
  if(path==='/folders'&&method==='POST'){const entry:SampleEntry={id:id(serial++),owner:data.user.id,parent:value.parent||null,name:value.name||'New folder',kind:'folder',mime:null,size:0,created:sampleTime,modified:sampleTime,connector_id:value.connectorId||null};data.entries.push(entry);return json({entry},201);}
  if(path==='/folders')return json({folders:data.entries.filter(entry=>entry.kind==='folder'&&!entry.deleted&&entry.owner===data.user.id),nextCursor:null});
  if(path==='/tags'){if(write){const tag={id:id(serial++),name:String(value.name||'New tag'),count:0};data.tags.push(tag);return json({tag});}return json({tags:data.tags,nextCursor:null});}
  if(path==='/users')return json({users:data.members.map((member,index)=>({...member,display_name:member.displayName,avatar_version:0,disabled:0,must_change_password:0,magic_linked:index<2?1:0,files:index<2?8:0,used:index<2?32000000:0,connectorIds:[]})),nextCursor:null,capacity:{used:3,limit:5,available:2,maxMembers:5}});
  if(path==='/recipients')return json({recipients:data.members.slice(1).map(member=>({...member,display_name:member.displayName,household:true})),guestSupported:true,nextCursor:null});
  if(path==='/recipient-shares')return json({shares:params.get('direction')==='received'?data.received:[],nextCursor:null});
  if(path==='/shares'){
   if(method==='POST'){const entry=data.entries.find(entry=>entry.id===value.entryId);const share={...data.shares[0],id:id(serial++),entry_id:value.entryId||null,album_id:value.albumId||null,name:entry?.name||'Summer together',kind:entry?.kind||'album',owner:data.user.id,size:entry?.size||0,created:sampleTime,expires:sampleTime+86400000,protected:false,allow_download:true};data.shares.push(share);return json({...share,path:'/s/'+sampleToken});}
   return json({shares:data.shares,nextCursor:null});
  }
  if(/^\/shares\/[^/]+$/.test(path)&&method==='DELETE'){data.shares=data.shares.filter(share=>share.id!==path.split('/')[2]);return json({ok:true});}
  if(path==='/albums'){
   if(method==='POST'){const album={...data.albums[0],id:id(serial++),title:String(value.title||'New album'),name:String(value.title||'New album'),owner:data.user.id,permission:'OWNER',created:sampleTime,modified:sampleTime,archived:0,hidden:0,cover_entry_id:'',cover_kind:'image',item_count:0,items:[],allow_download:true,upload_connector_id:null,upload_parent_id:null};data.albums.push(album);return json({album});}
   return json({albums:data.albums.filter(album=>!!album.archived===(params.get('archived')==='1')),nextCursor:null});
  }
  if(/^\/albums\/[^/]+\/uploaders$/.test(path))return json({uploaders:[{key:data.user.id,id:data.user.id,name:data.user.displayName,username:data.user.username}]});
  // The second sample album is shared every way, as the hosted worker reports it: Jamie manages, Sam adds,
  // a fictional email guest views for 30 days without downloads, and a 7-day quick link is active.
  if(/^\/albums\/[^/]+\/grants$/.test(path)){const shared=path.split('/')[2]===id(41),person=(member:typeof data.members[number])=>({display_name:member.displayName,username:member.username,avatar_version:0}),stamp=Date.now();
   const grants=shared?[{user_id:id(2),permission:'MANAGE',allow_download:1,...person(data.members[1])},{user_id:id(3),permission:'CONTRIBUTE',allow_download:1,...person(data.members[2])}]:[];
   return json({grants,members:data.members.filter(member=>member.id!==data.user.id&&!grants.some(grant=>grant.user_id===member.id)).map(member=>({id:member.id,...person(member)})),recipients:[],
    guests:shared?[{id:id(74),email:'robin.lee@example.test',permission:'VIEW',allow_download:0,duration_hours:720,accepted_at:stamp-86400000,access_expires:stamp+29*86400000,created:stamp-86400000,verified:1,has_account:0,status:'active'}]:[],
    links:shared?[{id:id(75),expires:stamp+7*86400000,created:stamp,allow_download:0,status:'active'}]:[],canManageExternal:true});}
  if(/^\/albums\/[^/]+\/links$/.test(path))return json({links:[],id:id(serial++),path:'/s/'+sampleToken});
  if(/^\/received\/[^/]+\/candidates$/.test(path))return request('/api/albums/'+data.albums[0]?.id+'/candidates'+url.search);
  if(/^\/albums\/[^/]+\/candidates$/.test(path)){const album=data.albums.find(album=>album.id===path.split('/')[2]),inAlbum=params.get('include')==='in-album',entries=listing(new URLSearchParams({view:'media',sort:params.get('sort')||'',direction:params.get('direction')||'',filterName:params.get('filterName')||''})).entries.filter(entry=>entry.owner===data.user.id&&(inAlbum||!album?.items.includes(entry.id)));return json({entries:entries.map(entry=>({...entry,...(inAlbum?{in_album:!!album?.items.includes(entry.id)}:{})})),nextCursor:null});}
  // Remove from album, and the second half of Move to album: the album lets go; the file stays.
  const albumItem=/^\/albums\/([^/]+)\/items\/([^/]+)$/.exec(path);
  if(albumItem&&method==='DELETE'){const album=data.albums.find(album=>album.id===albumItem[1]);if(album){album.items=album.items.filter(item=>item!==albumItem[2]);album.item_count=album.items.length;}return json({ok:true});}
  const albumMatch=/^\/albums\/([^/]+)(?:\/(items|entries))?$/.exec(path);
  if(albumMatch){const album=data.albums.find(album=>album.id===albumMatch[1]);if(!album)return json({error:'This sample album no longer exists. Reset the samples to restore it.'},404);
   if(method==='PATCH')Object.assign(album,value,value.coverEntryId!==undefined?{cover_entry_id:value.coverEntryId}:{});
   if(method==='DELETE'){data.albums=data.albums.filter(item=>item!==album);return json({ok:true});}
   if(method==='POST'&&value.entryId&&!album.items.includes(value.entryId)){album.items.push(value.entryId);album.item_count=album.items.length;}
   // The first sample album is a shared family album: its owner and Jamie can both add, as the server reports contributors.
   // The second adds Sam too, matching its grants above.
   const contributors=album.id===id(40)||album.id===id(41)?data.members.slice(0,album.id===id(40)?2:3).map(member=>({id:member.id,display_name:member.displayName,username:member.username,avatar_version:0,initials:albumAvatarInitials(member.displayName,member.email)})):[];
   // Album pages filter by Date taken with the viewer's local days, as the servers do.
   const taken=localDateBounds(params.get('takenFrom')||'',params.get('takenTo')||''),takenAt=(entry:SampleEntry)=>Number(entry.capture_time??entry.created);
   return json({album,entries:data.entries.filter(entry=>album.items.includes(entry.id)&&!entry.deleted&&takenAt(entry)>=(taken.from??-Infinity)&&takenAt(entry)<(taken.until??Infinity)),nextCursor:null,contributors,contributorCount:contributors.length,permission:album.permission});
  }
  if(/^\/received\/[^/]+\/uploaders$/.test(path))return json({uploaders:[]});
  if(/^\/received\/[^/]+$/.test(path)){const share=data.received.find(share=>share.id===path.split('/')[2]);if(!share)return json({error:'Sample share not found.'},404);const mounted=(share as {root?:string}).root,root=mounted||(share.type==='folder'?id(10):id(40)),album=data.albums[0],pool=mounted?data.sharedEntries:data.entries,open=mounted&&params.get('entry')||root,folder=pool.find(entry=>entry.id===open);return json({...share,id:open,root,shareId:share.id,allowDownload:true,expiresAt:null,breadcrumbs:mounted&&folder?[{id:root,name:share.name},...(open!==root?[{id:open,name:folder.name}]:[])]:[{id:root,name:share.name}],entries:(share.type==='folder'?pool.filter(entry=>entry.parent===open&&!entry.deleted):data.entries.filter(entry=>album?.items.includes(entry.id))).map(mediaEntry),album,nextCursor:null});}
  // Fictional link variants beside the album sample: a folder, a single file, a password prompt and an expired link.
  const variant=/^\/public\/openBackySample(Folder|File|Locked|Expired)0/.exec(path)?.[1];
  if(variant==='Expired')return json({error:'This share link has expired or was revoked.'},404);
  if(variant==='Locked'&&!/\/(thumbnail|download|media|playback)$/.test(path))return json({error:'This link requires a password.'},401);
  if(variant==='Folder'&&!/\/(thumbnail|download|media|playback)$/.test(path)){const open=params.get('entry')||id(10),folder=data.entries.find(entry=>entry.id===open)!,children=data.entries.filter(entry=>entry.parent===open&&!entry.deleted);return json({...mediaEntry(folder),root:id(10),expires:sampleTime+7*86400000,allowDownload:true,entries:[...new Set(open===id(10)?[data.entries.find(entry=>entry.id===id(11))!,...data.entries.filter(entry=>entry.kind==='file'&&entry.preview_kind&&entry.preview_kind!=='pdf'&&!entry.deleted).slice(0,8),...children]:children)].map(mediaEntry),nextCursor:null});}
  if(variant==='File'&&!/\/(thumbnail|download|media|playback)$/.test(path)){const file=data.entries.find(entry=>entry.id===id(20))!;return json({...mediaEntry(file),root:file.id,expires:sampleTime+86400000,allowDownload:true,entries:[],nextCursor:null});}
  if(path.startsWith('/public/')||path.startsWith('/guest/')||path.startsWith('/folder-guest/')){
   if(path.endsWith('/invitation'))return json({title:'Summer together',email:'j***@example.test',status:'active',durationHours:24,accessExpires:sampleTime+30*86400000});
   if(!/\/(thumbnail|download|media|playback|reactions)(?:\?|$)/.test(path))return json(path.startsWith('/folder-guest/')?{...collection(),id:id(10),name:'Family archive',type:'folder',entries:data.entries.filter(entry=>entry.parent===id(10)).map(mediaEntry)}:{...collection(),permission:path.startsWith('/guest/')?'CONTRIBUTE':'VIEW'});
  }
  const entryId=(/^\/entries\/([^/]+)/.exec(path)||/\/items\/([^/]+)/.exec(path))?.[1]||(path.startsWith('/public/')?params.get('entry'):null),entry=data.entries.find(entry=>entry.id===entryId)||data.sharedEntries.find(entry=>entry.id===entryId);
  // A file in Trash answers 404, as both runtimes do.
  if(/\/(thumbnail|download)$/.test(path)&&entry&&'deleted' in entry&&entry.deleted)return json({error:'File or folder not found.'},404);
  if(/\/(thumbnail|download)$/.test(path)){
   const response=await asset(entry||data.entries.find(entry=>entry.kind==='file')||{sample:'beach',mime:'image/jpeg'} as SampleEntry,path);
   // A HEAD answers with the file's own size, as the servers do, so Backup's receipt checks can confirm a copy.
   if(method==='HEAD'){const headers=new Headers(response.headers);if(entry&&path.endsWith('/download'))headers.set('Content-Length',String(entry.size));return new Response(null,{status:response.status,headers});}return response;
  }
  if(path.endsWith('/media'))return json(entry?{width:entry.media_width,height:entry.media_height,kind:entry.preview_kind,status:'ready',durationMs:entry.preview_kind==='video'?2000:null,mime:entry.mime,filename:entry.name}:{});
  if(path.endsWith('/playback')){const response=await asset(entry||{sample:'video',mime:'video/mp4'} as SampleEntry,path);return json({url:URL.createObjectURL(await response.blob()),mime:'video/mp4',type:'original',qualities:[],adaptive:false});}
  if(path.endsWith('/reactions'))return json({reactions:[],summaries:[],mine:[]});
  if(path.endsWith('/tags'))return json({tags:write?data.tags.slice(0,1):[],available:data.tags});
  if(/\/(access|inherited-access)$/.test(path))return json({recipients:[],guests:[],inherited:[],shares:[],grants:[],members:data.members,canManage:true});
  if(entry&&/^\/entries\/[^/]+$/.test(path)){
   if(method==='PATCH')Object.assign(entry,value);
   if(method==='DELETE'){if(value.permanent)data.entries=data.entries.filter(item=>item!==entry);else entry.deleted=sampleTime;}
   return json({entry,ok:true});
  }
  if(entry&&path.endsWith('/keep-out-of-photos')){
   if(entry.kind!=='folder')return json({error:'Choose a folder to keep out of Photos.'},400);
   if(write)entry.keep_out_of_photos=method==='PUT'?1:0;
   return json({keepOutOfPhotos:!!entry.keep_out_of_photos,inherited:keptOut(entry)});
  }
  if(entry&&path.endsWith('/favourite')){entry.favourite=method==='DELETE'?false:value.favourite??true;return json({favourite:entry.favourite});}
  if(entry&&path.endsWith('/audience')){const albums=data.albums.filter(album=>album.owner===data.user.id&&album.items.includes(entry.id)).map(album=>({id:album.id,title:album.title}));return json({albums,inOtherAlbums:false,people:albums.length?data.members.filter(member=>member.id!==data.user.id).slice(0,1).map(member=>({id:member.id,name:member.displayName,username:member.username,access:[{route:'album-member',source:{id:albums[0].id,name:albums[0].title},permission:'VIEW',expiresAt:null,allowDownload:true}]})):[],guests:[],links:[]});}
  if(path.endsWith('/deletion-impact'))return json({people:[],linkIds:[],inOtherAlbums:false});
  if(path.endsWith('/delete-impact'))return json({entries:[],links:0,albums:0,recipients:0,guestInvitations:0});
  if(path==='/notifications')return json({notifications:params.get('unread')==='1'?data.notifications.filter(item=>!item.read):data.notifications,unread:data.notifications.filter(item=>!item.read).length,nextCursor:null});
  if(path.startsWith('/notifications/')&&write){data.notifications.forEach(item=>item.read=true);return json({unread:0,ok:true});}
  if(path==='/trash'){
   if(method==='DELETE')data.entries=data.entries.filter(entry=>!entry.deleted);
   return json({entries:data.entries.filter(entry=>entry.deleted).map(entry=>({...entry,deleted_at:entry.deleted})),retentionDays:30,nextCursor:null});
  }
  if(/^\/trash\/[^/]+/.test(path)){const entry=data.entries.find(entry=>entry.id===path.split('/')[2]);if(entry&&path.endsWith('/restore'))delete entry.deleted;else data.entries=data.entries.filter(item=>item!==entry);return json({ok:true});}
  if(path==='/activity')return json({events:state==='empty'?[]:[{id:4,action:'POST /api/uploads/sample/complete',time:Date.now()-3600000,outcome:'success',target_name:'IMG_20260811_1502.jpg',request_id:'sample-4'},{id:3,action:'POST /api/shares',time:Date.now()-7200000,outcome:'success',target_name:'Lisbon itinerary.pdf',request_id:'sample-3'},{id:2,action:'POST /api/auth/login',time:Date.now()-90000000,outcome:'success',request_id:'sample-2'},{id:1,action:'DELETE /api/entries/sample',time:Date.now()-93600000,outcome:'success',target_name:'Receipts 2024',request_id:'sample-1'}],nextCursor:null});
  if(path==='/operations')return json({previews:[],previewFailures:[],previewItems:[],previewNextCursor:null,remoteCleanup:0,localCleanupCount:0,expiredUploads:0,trashed:data.entries.filter(entry=>entry.deleted).length,remoteFailures:[],localCleanup:[],uploadFailures:[]});
  if(path==='/device-sessions')return json({deviceSessions:[{id:id(90),name:'Sample phone',deviceName:'Sample phone',platform:'android',created:sampleTime,lastSeen:sampleTime,last_active:sampleTime}],nativePush:{available:false}});
  if(path==='/device-sync/destinations')return json({destinations:[{id:'managed',name:'openBacky storage',kind:'managed',connectorId:null,writable:true}],folders:data.entries.filter(entry=>entry.kind==='folder').map(entry=>({...entry,parentId:entry.parent,connectorId:entry.connector_id})),nextCursor:null});
  if(path==='/billing')return json({plan:'free',status:'active',available:false,canManage:false,canPurchase:false,environment:'sample',periodEnd:null});
  if(path==='/admin/config')return json({entries:[{name:'SAMPLE_PREVIEW',kind:'flag',value:true,description:'Fictional sample configuration',updated_at:sampleTime}]});
  // Unsupported operations fail locally instead of falling through to a real API.
  return unsupported(method,path);
 }
 return{data,request,listing,unhandled};
}
