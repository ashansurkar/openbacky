// Deliberately fictional data. This module never reads a database or runtime directory.
export const id=(value:number)=>`00000000-0000-4000-8000-${String(value).padStart(12,'0')}`;
export const sampleToken='openBackySampleCollection'.padEnd(43,'0');
export const sampleTime=Date.UTC(2026,9,18,10);
export type PreviewState='populated'|'empty'|'loading'|'error';
export type SampleEntry={id:string;owner:string;parent:string|null;name:string;kind:'file'|'folder';size:number;mime:string|null;created:number;modified:number;connector_id:string|null;preview_kind?:'image'|'video'|'pdf'|null;media_width?:number;media_height?:number;favourite?:boolean;deleted?:number;sample?:string;[key:string]:unknown};
export function createSeed(empty=false){
 const user={id:id(1),email:'alex@example.test',displayName:'Alex Morgan',username:'alex',avatarVersion:0,hasAvatar:false,role:'ADMIN',mustChangePassword:false,onboardingComplete:true,isSuperadmin:true};
 const members=[user,{...user,id:id(2),email:'jamie@example.test',displayName:'Jamie Morgan',username:'jamie',role:'MEMBER',isSuperadmin:false},{...user,id:id(3),email:'sam@example.test',displayName:'Sam Taylor',username:'sam',role:'MEMBER',isSuperadmin:false}];
 const file=(n:number,name:string,mime:string,preview_kind:SampleEntry['preview_kind'],sample:string,parent:string|null=null):SampleEntry=>({id:id(n),owner:user.id,parent,name,kind:'file',size:preview_kind==='image'?2457600:preview_kind==='video'?186000:2048,mime,created:sampleTime-(n%5)*86400000,modified:sampleTime,connector_id:null,preview_kind,media_width:preview_kind==='image'&&n%4!==1?4032:1200,media_height:preview_kind==='image'&&n%4!==1?3024:900,favourite:n%3===0,sample,thumbnail_uncropped:true,duration_ms:preview_kind==='video'?8000+n%7*9000:null});
 const entries:SampleEntry[]=empty?[]:[
  {id:id(10),owner:user.id,parent:null,name:'Family archive',kind:'folder',size:0,mime:null,created:sampleTime,modified:sampleTime,connector_id:null,folder_stats:{total:2,media:1,other_files:1,total_size:2460000,cover_id:id(26)}},
  {id:id(11),owner:user.id,parent:null,name:'Documents',kind:'folder',size:0,mime:null,created:sampleTime-86400000,modified:sampleTime,connector_id:null,folder_stats:{total:1,media:0,other_files:1,total_size:2048}},
  file(20,'Beach afternoon.jpg','image/jpeg','image','beach'),file(21,'Summer together.jpg','image/jpeg','image','family'),
  file(22,'A day by the sea.jpg','image/jpeg','image','beach'),file(23,'Sunday memories.jpg','image/jpeg','image','family'),
  file(24,'Weekend highlights.mp4','video/mp4','video','video'),file(25,'Weekend packing list.pdf','application/pdf','pdf','pdf'),
  file(26,'Our favourite afternoon.jpg','image/jpeg','image','family',id(10)),file(27,'Family notes.txt','text/plain',null,'text',id(10)),
  file(28,'Trip budget.csv','text/csv',null,'csv',id(11)),file(29,'Archive guide.md','text/markdown',null,'text'),
  {...file(30,'Old itinerary.txt','text/plain',null,'text'),deleted:sampleTime-86400000},file(31,'Harbour walk.jpg','image/jpeg','image','beach')
 ];
 const albums=empty?[]:[{id:id(40),title:'Summer together',name:'Summer together',owner:user.id,permission:'OWNER',created:sampleTime,modified:sampleTime,archived:0,hidden:0,cover_entry_id:id(20),cover_kind:'image',item_count:5,items:[id(20),id(21),id(22),id(23),id(24)],allow_download:true,upload_connector_id:null,upload_parent_id:null},{id:id(41),title:'Family favourites',name:'Family favourites',owner:user.id,permission:'OWNER',created:sampleTime-86400000,modified:sampleTime,archived:0,hidden:0,cover_entry_id:id(21),cover_kind:'image',item_count:2,items:[id(21),id(26)],allow_download:true,upload_connector_id:null,upload_parent_id:null}];
 if(!empty){
  const names=['Picnic by the water','A windy afternoon','Little discoveries','Walking home','Weekend laughter','Before the rain','The long way round','A quiet morning','At the shore','Stories over lunch','One more wave','Golden hour','See you next summer'];
  // Spread over the past year or so, so Photos has several months, the rail and Jump to a date to show.
  names.forEach((name,i)=>{const video=i%4===0;entries.push({...file(100+i,name+(video?'.mp4':'.jpg'),video?'video/mp4':'image/jpeg',video?'video':'image',video?'video':i%2?'family':'beach'),capture_time:sampleTime-(i+1)*34*86400000,...(i===2?{reaction_summaries:[{reaction:'❤️',count:3}]}:{})});});
  const media=entries.filter(e=>!e.deleted&&(e.preview_kind==='image'||e.preview_kind==='video'));
  for(const album of albums){album.items=media.map(e=>e.id);album.item_count=media.length;}
  const titles=['A little time away','Sunday walks','Summer notes','Small celebrations','Our favourite places','Along the coast','Time together','A day outdoors','Afternoons at home','The long weekend','Family stories','A quieter kind of day','Where we wandered','Light through the trees','Days by the water','Little adventures','The people we love','Until next time'];
  titles.forEach((title,i)=>albums.push({...albums[0],id:id(200+i),title,name:title,created:sampleTime-(i+2)*86400000,modified:sampleTime-(i+2)*86400000,cover_entry_id:media.filter(e=>e.preview_kind==='image')[i%15].id,items:media.slice(i%20).concat(media.slice(0,i%20)).map(e=>e.id),item_count:20}));
 }
 const person={id:id(2),display_name:'Jamie Morgan',username:'jamie',avatar_version:0};
 // Jamie's folder shared with Alex: it appears in Files with Jamie's name (Library shares), never as Alex's own.
 const sharedEntries:SampleEntry[]=empty?[]:[
  {id:id(12),owner:person.id,parent:null,name:'Garden plans',kind:'folder',size:0,mime:null,created:sampleTime-2*86400000,modified:sampleTime,connector_id:null,folder_stats:{total:2,media:1,other_files:1,total_size:2459648,cover_id:id(33)}},
  {...file(33,'Raised beds.jpg','image/jpeg','image','family',id(12)),owner:person.id},{...file(32,'Seed order.txt','text/plain',null,'text',id(12)),owner:person.id}
 ];
 const received=empty?[]:[{id:id(50),name:'Summer together',type:'album',kind:null,size:12288000,permission:'VIEW',allow_download:true,expires_at:null,person},{id:id(51),name:'Family archive',type:'folder',kind:null,size:2459600,permission:'CONTRIBUTE',allow_download:true,expires_at:null,person},{id:id(52),name:'Garden plans',type:'folder',kind:null,size:2459648,permission:'CONTRIBUTE',allow_download:true,expires_at:null,person,root:id(12)}];
 const shares=empty?[]:[{id:id(60),entry_id:null,album_id:id(40),owner:user.id,kind:'album',name:'Summer together',size:12288000,created:sampleTime,expires:sampleTime+30*86400000,protected:false,allow_download:true}];
 const notifications=empty?[]:[{id:1,revision:1,kind:'album_shared',message:'Jamie shared Summer together with you.',title:'A new album to explore',path:'/received/'+id(50),created:sampleTime,read:false},{id:2,revision:1,kind:'upload_completed',message:'Your six sample photos are ready to browse.',title:'Your archive is up to date',path:'/library',created:sampleTime-3600000,read:true}];
 const photos=entries.filter(e=>!e.deleted&&e.preview_kind==='image');
 const phoneEntries=empty?[]:Array.from({length:20},(_,i)=>({...photos[i%photos.length],id:id(300+i),size:1500000+i*1024,name:'Phone memory '+String(i+1).padStart(2,'0')+'.jpg',parent:null,created:sampleTime-i*60000}));
 return{phoneEntries,user,members,entries,sharedEntries,albums,received,shares,notifications,tags:empty?[]:[{id:id(70),name:'Family',count:4},{id:id(71),name:'Travel',count:3}],connectors:empty?[]:[{id:id(80),name:'Family cloud',provider:'b2',bucket:'sample-archive',prefix:'photos/',region:'sample-region',endpoint:null,created:sampleTime-30*86400000,checked:sampleTime,last_error:null,files:12,used:48000000,spaceUsed:48000000,entries:12,pending:0}],signedIn:true};
}
export type Seed=ReturnType<typeof createSeed>;

// A small valid PDF built in the same way as the existing media test fixture.
export function samplePdf(){
 const content='BT /F1 22 Tf 40 250 Td (Weekend packing list) Tj 0 -40 Td /F1 13 Tf (Camera - Walking shoes - A good book) Tj 0 -30 Td (Fictional sample file for layout previews.) Tj ET';
 const objects=['<< /Type /Catalog /Pages 2 0 R >>','<< /Type /Pages /Kids [3 0 R] /Count 1 >>','<< /Type /Page /Parent 2 0 R /MediaBox [0 0 500 330] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>','<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',`<< /Length ${content.length} >>\nstream\n${content}\nendstream`];
 let output='%PDF-1.4\n';const offsets=[0];for(let i=0;i<objects.length;i++){offsets.push(output.length);output+=`${i+1} 0 obj\n${objects[i]}\nendobj\n`;}
 const start=output.length;output+='xref\n0 6\n0000000000 65535 f \n'+offsets.slice(1).map(value=>String(value).padStart(10,'0')+' 00000 n \n').join('')+`trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${start}\n%%EOF`;
 return output;
}
