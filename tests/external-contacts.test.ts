import {test,expect} from 'bun:test';
import {spawn} from 'node:child_process';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';

test('external contacts are owner scoped and survive revoked album and folder shares',async()=>{
 const directory=mkdtempSync(join(tmpdir(),'openbacky-contacts-')),child=spawn(process.execPath,['server/index.ts'],{env:{...process.env,DATA_DIR:directory,HOST:'127.0.0.1',PORT:'0',SETUP_TOKEN:'contacts-fixture-long-enough-key'},stdio:['ignore','pipe','pipe']});
 try{
  const origin=await new Promise<string>((resolve,reject)=>{let logs='';const timer=setTimeout(()=>reject(Error(logs)),10000);child.stderr.on('data',data=>logs+=data);child.stdout.on('data',data=>{const match=/listening on 127.0.0.1:(\d+)/.exec(String(data));if(match){clearTimeout(timer);resolve('http://127.0.0.1:'+match[1]);}});child.once('exit',()=>{clearTimeout(timer);reject(Error(logs));});});
  async function request(path:string,method='GET',data?:any,cookie=''){return fetch(origin+'/api'+path,{method,headers:{'X-Openbacky':'1','Content-Type':'application/json',cookie},body:data===undefined?undefined:JSON.stringify(data)});}
  const setup=await request('/auth/setup','POST',{email:'owner@example.test',password:'contacts-fixture-password',setupToken:'contacts-fixture-long-enough-key'}),cookie=setup.headers.get('set-cookie')!.split(';')[0];
  const person=await(await request('/users','POST',{email:'friend@example.test',username:'friend',displayName:'Friend'},cookie)).json();
  const stranger=await(await request('/users','POST',{email:'ashley@example.test',username:'ashley.friend',displayName:'Ashley Friend'},cookie)).json();
  expect((await(await request('/recipients?q=ash','GET',undefined,cookie)).json()).recipients).toEqual([]);
  expect((await(await request('/recipients?q=ashley@','GET',undefined,cookie)).json()).recipients).toEqual([]);
  const lookup=await(await request('/recipients?q=%40ash','GET',undefined,cookie)).json();expect(lookup.recipients).toEqual([expect.objectContaining({id:stranger.id,username:'ashley.friend',email:'ashley@example.test'})]);
  expect((await(await request('/recipients?q=ASHLEY%40EXAMPLE.TEST','GET',undefined,cookie)).json()).recipients[0].id).toBe(stranger.id);
  expect((await request('/contacts','POST',{recipientId:stranger.id})).status).toBe(401);
  expect((await request('/contacts','POST',{recipientId:stranger.id},cookie)).status).toBe(200);
  expect((await request('/contacts','POST',{recipientId:stranger.id},cookie)).status).toBe(200);
  expect((await(await request('/recipients?scope=contacts','GET',undefined,cookie)).json()).recipients).toHaveLength(1);
  expect((await(await request('/recipients?q=ashley@','GET',undefined,cookie)).json()).recipients[0].id).toBe(stranger.id);
  expect((await request('/contacts/'+stranger.id,'DELETE',{},cookie)).status).toBe(200);

  expect((await request('/recipients?scope=contacts')).status).toBe(401);
  expect((await(await request('/recipients?scope=contacts','GET',undefined,cookie)).json()).recipients).toEqual([]);
  const album=(await(await request('/albums','POST',{title:'Contacts album'},cookie)).json()).album,folder=(await(await request('/folders','POST',{name:'Contacts folder'},cookie)).json()).entry;
  const ids=[];for(const target of [{albumId:album.id},{entryId:folder.id}]){const share=await request('/recipient-shares','POST',{...target,recipientId:person.id,hours:1},cookie);expect(share.status).toBe(201);ids.push((await share.json()).id);}
  const albumAccess=await(await request('/albums/'+album.id+'/grants','GET',undefined,cookie)).json();expect(albumAccess.recipients[0].email).toBe('friend@example.test');expect(albumAccess.recipients[0]).not.toHaveProperty('avatar_mime');
  const folderAccess=await(await request('/folders/'+folder.id+'/access','GET',undefined,cookie)).json();expect(folderAccess.recipients[0].email).toBe('friend@example.test');
  const sentAccess=await(await request('/recipient-shares?direction=sent','GET',undefined,cookie)).json();expect(sentAccess.shares[0].person.email).toBe('friend@example.test');
  expect((await request('/contacts/'+person.id,'DELETE',{},cookie)).status).toBe(200);expect((await(await request('/recipient-shares?direction=sent','GET',undefined,cookie)).json()).shares).toHaveLength(2);
  expect((await request('/contacts','POST',{recipientId:person.id},cookie)).status).toBe(200);
  for(const id of ids)expect((await request('/recipient-shares/'+id,'DELETE',undefined,cookie)).status).toBe(200);
  const contacts=await(await request('/recipients?scope=contacts','GET',undefined,cookie)).json();expect(contacts.recipients).toEqual([expect.objectContaining({id:person.id,username:'friend',display_name:'Friend',email:'friend@example.test',avatar_version:0,household:true,hasAccount:true})]);expect(contacts.guestSupported).toBe(false);
  const login=await request('/auth/login','POST',{email:'friend@example.test',password:person.temporaryPassword}),friendCookie=login.headers.get('set-cookie')!.split(';')[0];
  const changed=await request('/auth/password','POST',{currentPassword:person.temporaryPassword,newPassword:'friend-contacts-password'},friendCookie),changedCookie=changed.headers.get('set-cookie')!.split(';')[0];
  expect((await(await request('/recipients?scope=contacts','GET',undefined,changedCookie)).json()).recipients).toEqual([]);
  await request('/users/'+person.id,'PATCH',{disabled:true},cookie);
  expect((await(await request('/recipients?scope=contacts','GET',undefined,cookie)).json()).recipients).toEqual([]);
 }finally{if(child.exitCode===null&&child.signalCode===null)await new Promise<void>(resolve=>{child.once('exit',resolve);child.kill('SIGTERM');});rmSync(directory,{recursive:true,force:true});}
});
