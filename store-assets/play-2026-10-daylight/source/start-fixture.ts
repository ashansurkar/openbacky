import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import sharp from 'sharp';

// Disposable sample library. Never connects to hosted accounts or storage providers.
const data=await mkdtemp(join(tmpdir(),'openbacky-play-daylight-'));
const api='http://127.0.0.1:8225',origin='http://10.0.2.2:8226';
const child=Bun.spawn(['bun','server/index.ts'],{env:{...process.env,DATA_DIR:data,HOST:'127.0.0.1',PORT:'8225',PUBLIC_ORIGIN:origin,SETUP_TOKEN:'listing-fixture-only'},stdout:'ignore',stderr:'inherit'});
let cookie='';
const headers={'X-Openbacky':'1',Origin:origin};
async function request(path:string,init:RequestInit={}){
 return fetch(api+path,{...init,headers:{...headers,...(cookie?{Cookie:cookie}:{}),...init.headers}});
}
for(let i=0;i<100;i++){
 try{if((await request('/api/auth/status')).ok)break;}catch{}
 await Bun.sleep(100);
}
const setup=await request('/api/auth/setup',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({email:'alex@example.test',displayName:'Alex',password:'sample-library-fixture-only',setupToken:'listing-fixture-only'})});
if(!setup.ok)throw Error('Sample setup failed: '+setup.status);
cookie=setup.headers.get('set-cookie')?.split(';')[0]??'';
if(!cookie)throw Error('Sample session missing');
const sources=['store-assets/play-2026-10-daylight/source/samples/sample-0.png','store-assets/play-2026-10-daylight/source/samples/sample-1.png','store-assets/play-2026-10-daylight/source/samples/sample-2.png','store-assets/play-2026-10-daylight/source/samples/sample-3.png','marketing-site/assets/family-beach.jpg','marketing-site/assets/family-moment.jpg'];
const names=['Forest walk.jpg','Fresh flowers.jpg','At the coast.jpg','Mountain morning.jpg','Harbour walk.jpg','Sunday afternoon.jpg'];
const entries:any[]=[];
for(let i=0;i<sources.length;i++){
 const input=await readFile(sources[i]);
 const image=await sharp(input).resize({width:1200,height:1200,fit:'inside',withoutEnlargement:true}).jpeg({quality:90}).toBuffer();
 const r=await request('/api/upload?name='+encodeURIComponent(names[i]),{method:'PUT',headers:{'X-Upload-Id':crypto.randomUUID(),'Content-Type':'image/jpeg'},body:image});
 if(r.status!==201)throw Error('Sample photo upload failed: '+r.status);
 entries.push((await r.json()).entry);
}
for(const [name,content,type] of [['Weekend plans.txt','Saturday: a walk by the harbour. Sunday: lunch with family.','text/plain'],['Home inventory.csv','Room,Item\nKitchen,Espresso machine\nLiving room,Bookshelf\n','text/csv']]){
 const r=await request('/api/upload?name='+encodeURIComponent(name),{method:'PUT',headers:{'X-Upload-Id':crypto.randomUUID(),'Content-Type':type},body:content});
 if(r.status!==201)throw Error('Sample file upload failed: '+r.status);
}
const albumResponse=await request('/api/albums',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({title:'Weekends together'})});
if(albumResponse.status!==201)throw Error('Sample album failed');
const {album}=await albumResponse.json();
for(const entry of entries.slice(0,4)){
 const r=await request('/api/albums/'+album.id+'/items',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({entryId:entry.id})});
 if(!r.ok)throw Error('Sample album item failed');
}
const proxy=Bun.serve({hostname:'127.0.0.1',port:8226,async fetch(req){
 const url=new URL(req.url);
 if(url.pathname==='/fixture/start')return new Response(null,{status:302,headers:{Location:'/library?mode=media','Set-Cookie':cookie+'; Path=/; HttpOnly; SameSite=Lax'}});
 if(url.pathname==='/fixture/album')return Response.redirect(origin+'/albums/'+album.id,302);
 const forwarded=new Request(api+url.pathname+url.search,req);
 if(forwarded.headers.has('origin'))forwarded.headers.set('origin',origin);
 const response=await fetch(forwarded);
 if(url.pathname==='/api/auth/status'){
  const status=await response.json();return Response.json({...status,authProvider:'magic'},{status:response.status,headers:{'cache-control':'no-store'}});
 }
 return response;
}});
console.log('Sample library ready at http://127.0.0.1:8226/fixture/start');
console.log('Native capture URL: http://10.0.2.2:8226/fixture/start');
for(const signal of ['SIGINT','SIGTERM'] as const)process.on(signal,async()=>{proxy.stop(true);child.kill();await child.exited;await rm(data,{recursive:true,force:true});process.exit();});
await new Promise(()=>{});
