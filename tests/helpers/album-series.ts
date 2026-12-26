import {expect} from 'bun:test';

type Person={id:string;[name:string]:any};
type Request=(person:Person,path:string,method?:string,body?:any)=>Promise<{status:number;value:any}>;
export const seriesChecks=['private recipient summaries','archived outing counts','inherited share errors'] as const;
export async function checkAlbumSeries(request:Request,check:typeof seriesChecks[number],
 {host,author,viewer,manager,admin}:{host:Person;author:Person;viewer:Person;manager:Person;admin:Person}){
 const call=async(person:Person,path:string,method='GET',body?:any)=>{
  const result=await request(person,path,method,body);
  expect(result.status,method+' '+path+' '+(result.value?.error||'')).toBe(method==='POST'?201:200);
  return result.value;
 };
 const {id}=await call(host,'/album-series','POST',{title:'Summer outings'});
 const series='/album-series/'+id;
 await call(host,series+'/members','POST',{userId:author.id,role:'CONTRIBUTE',allowDownload:false});
 await call(host,series+'/members','POST',{userId:viewer.id,role:'VIEW',allowDownload:false});
 const {id:outing}=await call(author,series+'/albums','POST',{title:'Beach walk',date:'2026-12-26'});
 const album='/albums/'+outing;
 if(check==='private recipient summaries'){
  await call(author,album+'/grants','PUT',{userId:manager.id,permission:'MANAGE'});
  await call(author,album+'/grants','PUT',{userId:admin.id,permission:'VIEW'});
  const audience=async(person:Person)=>{
   const {accounts,accountCount}=(await call(person,album)).accessSummary;
   return {ids:accounts.map(a=>a.id).sort(),count:accountCount};
  };
  for(const person of [manager,admin])expect(await audience(person)).toEqual({ids:[],count:0});
  const direct=await call(author,'/recipient-shares','POST',{albumId:outing,recipientId:host.id,permission:'VIEW',hours:0});
  expect(await audience(author)).toEqual({ids:[host.id,viewer.id].sort(),count:2});
  for(const person of [manager,admin])expect(await audience(person)).toEqual({ids:[host.id],count:1});
  const shared=(await call(author,'/sharing/overview')).items.find(item=>item.id===outing);
  expect(shared.accounts).toBe(2);
  await call(author,'/recipient-shares/'+direct.id,'DELETE',{});
  expect(await audience(manager)).toEqual({ids:[],count:0});
  expect(await audience(author)).toEqual({ids:[host.id,viewer.id].sort(),count:2});
 }else if(check==='archived outing counts'){
  const checkCount=async(person:Person,count:number)=>{
   const detail=await call(person,series),list=await call(person,'/album-series');
   expect(detail.albums.map(a=>a.id)).toEqual(count?[outing]:[]);
   expect(detail.series.album_count).toBe(count);
   expect(list.series.find(s=>s.id===id).album_count).toBe(count);
  };
  await call(author,album,'PATCH',{archived:true});
  await checkCount(host,1);await checkCount(author,1);await checkCount(viewer,0);
  await call(author,album,'PATCH',{archived:false});
  for(const person of [host,author,viewer])await checkCount(person,1);
 }else{
  const inherited=(await call(viewer,series)).albums[0].share_id;
  for(const method of ['PATCH','DELETE']){
   const body=method==='PATCH'?{allowDownload:true}:{};
   for(const person of [manager,admin,host,viewer]){
    const missing=await request(person,'/recipient-shares/'+crypto.randomUUID(),method,body);
    const denied=await request(person,'/recipient-shares/'+inherited,method,body);
    expect(denied.status).toBe(404);
    expect(denied.value.error).toBe(missing.value.error);
   }
   expect((await request(author,'/recipient-shares/'+inherited,method,body)).status).toBe(409);
  }
  expect(await call(viewer,'/received/'+inherited)).toMatchObject({permission:'VIEW',allowDownload:false});
 }
}

export async function exerciseAlbumSeries(request:Request,owner:Person,friend:Person,viewer:Person){
 const call=async(person:Person,path:string,method='GET',data?:any,status=method==='POST'?201:200)=>{
  const result=await request(person,path,method,data);
  expect(result.status,method+' '+path+' '+(result.value?.error||'')).toBe(status);return result.value;
 };
 const {id}=await call(owner,'/album-series','POST',{title:'Summer'});
 const s='/album-series/'+id,add=s+'/albums',invite=s+'/members';
 const member=(userId:string,role='VIEW')=>({userId,role,allowDownload:false});
 await call(friend,s,'GET',undefined,404);
 expect((await call(friend,'/album-series')).series).toEqual([]);
 await call(owner,invite,'POST',member(owner.id),400);
 await call(owner,invite,'POST',member(friend.id,'MANAGE'),400);
 const existing=(await call(owner,'/albums','POST',{title:'Day two'})).album.id;
 const direct=await call(owner,'/recipient-shares','POST',{albumId:existing,recipientId:friend.id,permission:'VIEW',hours:0});
 const hidden=(await call(owner,'/albums','POST',{title:'Unlisted',hidden:true})).album.id;
 await call(owner,add,'POST',{albumId:hidden,date:'2026-12-26'},404);
 await call(owner,add,'POST',{albumId:existing,date:'2026-02-29'},400);
 await call(owner,add,'POST',{albumId:existing,date:'2026-12-27'});
 await call(owner,add,'POST',{albumId:existing,date:'2026-12-27'},409);
 await call(friend,s,'GET',undefined,404);
 await call(owner,invite,'POST',member(friend.id));
 expect((await call(friend,s)).people).toEqual([]);
 await call(friend,add,'POST',{title:'Not allowed',date:'2026-12-26'},403);
 await call(friend,invite,'POST',member(viewer.id),403);
 await call(owner,invite+'/'+friend.id,'PATCH',member(friend.id,'CONTRIBUTE'));
 const inherited=(await call(friend,s)).albums[0].share_id;
 const grantList=await call(owner,'/albums/'+existing+'/grants');
 expect(grantList.recipients.map(r=>r.id)).toEqual([direct.id]);
 expect(grantList.seriesPeople.map(r=>r.share_id)).toEqual([inherited]);
 expect(inherited).not.toBe(direct.id);
 expect((await call(friend,'/received/'+inherited)).permission).toBe('CONTRIBUTE');
 expect((await call(friend,'/received/'+direct.id)).permission).toBe('VIEW');
 // The regular album card and its member link keep using the direct invitation.
 const card=async()=>(await call(friend,'/albums')).albums.find(a=>a.id===existing);
 const inviteLink=await call(owner,'/albums/'+existing+'/member-link','PUT',{});
 const openLink=()=>call(friend,'/album-links/'+inviteLink.link.path.split('/').at(-1));
 expect(await card()).toMatchObject({received_share_id:direct.id,received_permission:'VIEW'});
 expect((await openLink()).receivedId).toBe(direct.id);
 await call(owner,'/recipient-shares/'+inherited,'PATCH',{allowDownload:true},409);
 await call(owner,'/recipient-shares/'+inherited,'DELETE',{},409);
 await call(friend,add,'POST',{albumId:existing,date:'2026-12-26'},404);
 const {id:day1}=await call(friend,add,'POST',{title:'Day one',date:'2026-12-26'});
 expect((await call(owner,s)).albums.map(a=>a.title)).toEqual(['Day one','Day two']);
 await call(friend,add+'/'+existing,'DELETE',{},409);
 await call(friend,add+'/'+existing,'PATCH',{date:'2027-01-01'},409);
 await call(owner,add+'/'+existing,'PATCH',{date:'2026-12-28'});
 expect((await call(friend,s)).albums[1].outing_date).toBe('2026-12-28');
 const link=await call(owner,'/albums/'+existing+'/links','POST',{minutes:60});
 const publicPath='/public/'+link.path.split('/').at(-1);
 const albumOnly=await request(viewer,publicPath);
 expect(albumOnly.status).toBe(200);
 expect(JSON.stringify(albumOnly.value)).not.toContain(id);
 expect(JSON.stringify(albumOnly.value)).not.toContain(day1);
 await call(viewer,s,'GET',undefined,404);
 await call(owner,invite,'POST',member(viewer.id));
 const viewed=await call(viewer,s);
 expect(viewed.albums).toHaveLength(2);
 const viewPath='/received/'+viewed.albums[0].share_id;
 expect((await call(viewer,viewPath)).permission).toBe('VIEW');
 await call(owner,invite+'/'+viewer.id,'PATCH',{role:'CONTRIBUTE',allowDownload:true});
 expect(await call(viewer,viewPath)).toMatchObject({permission:'CONTRIBUTE',allowDownload:true});
 await call(owner,invite+'/'+viewer.id,'PATCH',member(viewer.id));
 expect(await call(viewer,viewPath)).toMatchObject({permission:'VIEW',allowDownload:false});
 await call(viewer,'/received/'+inherited,'GET',undefined,404);
 await call(owner,invite+'/'+viewer.id,'DELETE',{});
 await call(viewer,s,'GET',undefined,404);
 await call(viewer,viewPath,'GET',undefined,404);
 await call(owner,invite+'/'+friend.id,'DELETE',{});
 await call(friend,'/received/'+inherited,'GET',undefined,404);
 expect((await call(friend,'/received/'+direct.id)).permission).toBe('VIEW');
 expect((await call(friend,'/albums/'+day1)).album.title).toBe('Day one');
 expect((await call(owner,s)).albums).toHaveLength(1);
 await call(owner,invite,'POST',member(friend.id));
 const next=(await call(friend,s)).albums[0].share_id;
 await call(owner,'/recipient-shares/'+direct.id,'DELETE',{});
 expect((await call(friend,'/received/'+next)).permission).toBe('VIEW');
 expect((await card()).received_share_id).toBe(next);
 expect((await openLink()).receivedId).toBe(next);
 const separate=await call(owner,'/recipient-shares','POST',{albumId:existing,recipientId:friend.id,permission:'CONTRIBUTE',hours:0});
 expect(await card()).toMatchObject({received_share_id:separate.id,received_permission:'CONTRIBUTE'});
 expect((await openLink()).receivedId).toBe(separate.id);
 await call(owner,add+'/'+existing,'DELETE',{});
 await call(friend,'/received/'+next,'GET',undefined,404);
 expect((await call(owner,'/albums/'+existing)).album.title).toBe('Day two');
 const last=await call(owner,add,'POST',{title:'Last outing',date:'2027-01-03'});
 const received=(await call(friend,s)).albums[0].share_id;
 await call(owner,s,'DELETE',{});
 await call(friend,'/received/'+received,'GET',undefined,404);
 expect((await call(owner,'/albums/'+last.id)).album.title).toBe('Last outing');
 expect((await request(viewer,publicPath)).status).toBe(200);
 expect((await call(friend,'/received/'+separate.id)).permission).toBe('CONTRIBUTE');
}
