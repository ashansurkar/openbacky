import {test,expect,beforeAll,afterAll} from 'bun:test';
import {spawn,type ChildProcess} from 'node:child_process';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';

const directory=mkdtempSync(join(tmpdir(),'openbacky-documents-'));
let child:ChildProcess,base='',owner='',foreign='';
async function request(path:string,method='GET',body?:unknown,cookie=owner){
  const response=await fetch(base+'/api'+path,{method,headers:{'X-Openbacky':'1',Cookie:cookie,'Content-Type':'application/json'},body:body===undefined?undefined:JSON.stringify(body)});
  return {status:response.status,value:await response.json() as any,headers:response.headers};
}
async function upload(name:string,mime:string,parent='',cookie=owner){
  const response=await fetch(base+'/api/upload?name='+encodeURIComponent(name)+(parent?'&parent='+parent:''),{method:'PUT',headers:{'X-Openbacky':'1',Cookie:cookie,'Content-Type':mime,'X-Upload-Id':crypto.randomUUID()},body:'fixture'});
  expect(response.status).toBe(201);return (await response.json() as any).entry.id as string;
}
beforeAll(async()=>{
  child=spawn(process.execPath,['server/index.ts'],{env:{...process.env,DATA_DIR:directory,PORT:'0',HOST:'127.0.0.1',SETUP_TOKEN:'documents-test-setup-long-enough-key'},stdio:['ignore','pipe','pipe']});
  await new Promise<void>((resolve,reject)=>{let logs='';const timer=setTimeout(()=>reject(Error('Server startup timed out: '+logs)),10000);child.stderr!.on('data',data=>logs+=data);child.stdout!.on('data',data=>{const match=/listening on 127.0.0.1:(\d+)/.exec(String(data));if(match){base='http://127.0.0.1:'+match[1];clearTimeout(timer);resolve();}});child.once('error',error=>{clearTimeout(timer);reject(error);});});
  const setup=await request('/auth/setup','POST',{email:'documents-owner@example.test',password:'documents-owner-password',setupToken:'documents-test-setup-long-enough-key'});expect(setup.status).toBe(200);owner=setup.headers.get('set-cookie')!.split(';')[0];
  const member=await request('/users','POST',{email:'documents-member@example.test'});expect(member.status).toBe(201);
  const login=await request('/auth/login','POST',{email:'documents-member@example.test',password:member.value.temporaryPassword});foreign=login.headers.get('set-cookie')!.split(';')[0];
  const password=await request('/auth/password','POST',{currentPassword:member.value.temporaryPassword,newPassword:'documents-member-password'},foreign);expect(password.status).toBe(200);foreign=password.headers.get('set-cookie')!.split(';')[0];
});
afterAll(async()=>{if(child&&child.exitCode===null)await new Promise<void>(resolve=>{child.once('exit',()=>resolve());child.kill('SIGTERM');});rmSync(directory,{recursive:true,force:true});});

test('self-hosted Documents filters before pagination and stays within folder, owner and cursor scope',async()=>{
  const folder=(await request('/folders','POST',{name:'Reports'})).value.entry.id,otherFolder=(await request('/folders','POST',{name:'Outside'})).value.entry.id,nested=(await request('/folders','POST',{name:'Nested',parent:folder})).value.entry.id;
  const pdf=await upload('report-a.pdf','application/pdf',folder),text=await upload('report-b.txt','text/plain',folder),office=await upload('report-c.docx','application/vnd.openxmlformats-officedocument.wordprocessingml.document',folder),outside=await upload('report-outside.txt','text/plain',otherFolder),deep=await upload('report-deep.csv','text/csv',nested);
  await upload('report-audio.mp3','audio/mpeg',folder);await upload('report-archive.zip','application/zip',folder);await upload('report-photo.png','image/png',folder);await upload('report-video.mp4','video/mp4',folder);await upload('report-unknown.bin','application/octet-stream',folder);
  const foreignFolder=(await request('/folders','POST',{name:'Foreign'},foreign)).value.entry.id,hidden=await upload('report-private.txt','text/plain',foreignFolder,foreign);
  for(const suffix of ['','&sort=uploaded&direction=desc']){
    const result=await request('/entries?view=documents&parent='+folder+suffix);expect(result.status).toBe(200);expect(new Set(result.value.entries.map((entry:any)=>entry.id))).toEqual(new Set([pdf,text,office]));expect(result.value.breadcrumbs).toEqual([{id:folder,name:'Reports'}]);
    const root=await request('/entries?view=documents&connector=all'+suffix);expect(root.status).toBe(200);expect(new Set(root.value.entries.map((entry:any)=>entry.id))).toEqual(new Set([pdf,text,office,outside,deep]));expect(JSON.stringify(root.value)).not.toContain(hidden);
  }
  for(const sort of ['uploaded','created','name','type'])for(const direction of ['asc','desc']){
    const ids:string[]=[];let cursor:string|null=null;
    do{const result=await request(`/entries?view=documents&parent=${folder}&sort=${sort}&direction=${direction}&limit=1`+(cursor?'&cursor='+encodeURIComponent(cursor):''));expect(result.status).toBe(200);ids.push(...result.value.entries.map((entry:any)=>entry.id));cursor=result.value.nextCursor;}while(cursor);
    expect(ids).toHaveLength(3);expect(new Set(ids)).toEqual(new Set([pdf,text,office]));
  }
  expect((await request('/entries?view=documents&parent='+foreignFolder+'&sort=uploaded')).status).toBe(404);
  expect((await request('/entries?view=documents&parent='+folder+'&sort=uploaded', 'GET',undefined,foreign)).status).toBe(404);
  expect((await request('/entries/'+pdf+'/favourite','PUT',{})).status).toBe(400);
  expect((await request('/entries?view=documents&parent='+folder+'&sort=name&favourite=1')).value.entries).toEqual([]);
  const tagged=await request('/organization/tags?entry='+pdf,'POST',{name:'Reports'});expect(tagged.status).toBe(200);const tag=tagged.value.tags[0].id,day=new Date().toISOString().slice(0,10);
  expect((await request('/entries?view=documents&parent='+folder+'&sort=name&filterName=report&tag='+tag+'&from='+day+'&to='+day)).value.entries.map((entry:any)=>entry.id)).toEqual([pdf]);
  expect((await request('/entries?view=documents&parent='+folder+'&sort=name&q=report-a')).value.entries.map((entry:any)=>entry.id)).toEqual([pdf]);
  const page=await request('/entries?view=documents&parent='+folder+'&sort=uploaded&limit=1'),cursor=encodeURIComponent(page.value.nextCursor);
  expect((await request('/entries?view=media&parent='+folder+'&sort=uploaded&limit=1&cursor='+cursor)).status).toBe(400);
});

test('self-hosted search Documents includes text and Office files before pagination without exposing private files',async()=>{
  const folder=(await request('/folders','POST',{name:'Search documents'})).value.entry.id;
  const expected=[];
  for(const [name,mime] of [['searchreport-a.txt','text/plain'],['searchreport-b.pdf','application/pdf'],['searchreport-c.docx','application/vnd.openxmlformats-officedocument.wordprocessingml.document'],['searchreport-d.xlsx','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'],['searchreport-e.pptx','application/vnd.openxmlformats-officedocument.presentationml.presentation'],['searchreport-f.odt','application/vnd.oasis.opendocument.text'],['searchreport-g.DOCX','application/octet-stream']])expected.push(await upload(name,mime,folder));
  const photo=await upload('searchreport-photo.png','image/png',folder);
  await upload('searchreport-archive.zip','application/zip',folder);await upload('searchreport-audio.mp3','audio/mpeg',folder);
  await upload('searchreport-private.txt','text/plain','',foreign);
  const ids:string[]=[];let cursor='';
  do{const result=await request('/search?q=searchreport&type=documents&limit=2'+(cursor?'&cursor='+encodeURIComponent(cursor):''));expect(result.status).toBe(200);expect(result.value.results.every((item:any)=>item.kind==='file'&&item.can_download===true)).toBe(true);ids.push(...result.value.results.map((item:any)=>item.id));cursor=result.value.nextCursor||'';}while(cursor);
  expect(new Set(ids)).toEqual(new Set(expected));expect(ids.length).toBe(expected.length);
  expect((await request('/search?q=searchreport&type=pdf')).value.results.map((item:any)=>item.id)).toEqual([expected[1]]);
  expect((await request('/search?q=searchreport&type=documents','GET',undefined,foreign)).value.results.map((item:any)=>item.name)).toEqual(['searchreport-private.txt']);
  const first=await request('/search?q=searchreport&type=documents&limit=1');expect(first.value.nextCursor).toBeTruthy();expect((await request('/search?q=searchreport&type=pdf&cursor='+encodeURIComponent(first.value.nextCursor))).status).toBe(400);
  const album=(await request('/albums','POST',{title:'Search report album'})).value.album,member=(await request('/auth/status','GET',undefined,foreign)).value.user;
  expect((await request('/albums/'+album.id+'/items','POST',{entryId:photo})).status).toBe(201);
  expect((await request('/albums/'+album.id+'/grants','PUT',{userId:member.id,permission:'VIEW',allowDownload:false})).status).toBe(200);
  let shared=(await request('/search?q=searchreport-photo','GET',undefined,foreign)).value.results;expect(shared.map((item:any)=>[item.id,item.album_id,item.can_download])).toEqual([[photo,album.id,false]]);
  expect((await request('/albums/'+album.id+'/items/'+photo+'/download','GET',undefined,foreign)).status).toBe(403);
  await request('/albums/'+album.id+'/grants','PUT',{userId:member.id,permission:'VIEW',allowDownload:true});
  shared=(await request('/search?q=searchreport-photo','GET',undefined,foreign)).value.results;expect(shared[0].can_download).toBe(true);
  await request('/albums/'+album.id+'/grants','PUT',{userId:member.id,permission:null});expect((await request('/search?q=searchreport-photo','GET',undefined,foreign)).value.results).toEqual([]);
});

test('self-hosted pending Library slots disappear on cancellation and stay private',async()=>{
 const id=crypto.randomUUID(),path='/uploads?library=pending';
 expect((await request('/uploads','POST',{id,name:'Private camera.mp4',mime:'video/mp4',size:50})).status).toBe(201);
 const pending=(await request(path)).value.pending;
 expect(pending.map((p:any)=>p.id)).toContain(id);
 expect(Object.keys(pending.find((p:any)=>p.id===id)).sort()).toEqual(['id','parent','connector_id','name','created','mime','size'].sort());
 expect((await request(path,'GET',undefined,foreign)).value.pending).toEqual([]);
 expect((await request(path+'&space=foreign')).status).not.toBe(200);
 expect((await request('/uploads/'+id,'DELETE')).status).toBe(200);
 expect((await request(path)).value.pending.map((p:any)=>p.id)).not.toContain(id);
});
