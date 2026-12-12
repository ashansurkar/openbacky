import {test as base,expect} from '@playwright/test';
import {spawn,type ChildProcess} from 'node:child_process';
import {mkdtempSync,rmSync,mkdirSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
const test=base.extend<{app:string}>({app:async({},use)=>{
 const directory=mkdtempSync(join(tmpdir(),'openbacky-contacts-browser-'));let child:ChildProcess|undefined;
 try{child=spawn('bun',['server/index.ts'],{env:{...process.env,DATA_DIR:directory,HOST:'127.0.0.1',PORT:'0',PUBLIC_ORIGIN:'',SETUP_TOKEN:'contacts-browser-fixture'},stdio:['ignore','pipe','pipe']});
 const app=await new Promise<string>((resolve,reject)=>{let logs='';const timer=setTimeout(()=>reject(Error(logs)),10000);child!.stderr!.on('data',data=>logs+=data);child!.stdout!.on('data',data=>{const match=/listening on 127.0.0.1:(\d+)/.exec(String(data));if(match){clearTimeout(timer);resolve('http://127.0.0.1:'+match[1]);}});child!.once('exit',()=>{clearTimeout(timer);reject(Error(logs));});});await use(app);
 }finally{if(child&&child.exitCode===null&&child.signalCode===null)await new Promise<void>(resolve=>{child!.once('exit',resolve);child!.kill('SIGTERM');});rmSync(directory,{recursive:true,force:true});}
}});
test.use({serviceWorkers:'block',trace:'off'});
for(const kind of ['album','folder'] as const)test(kind+' contact rows contain wrapped identities and access notices',async({page,app},info)=>{
 const headers={'X-Openbacky':'1'};await page.request.post(app+'/api/auth/setup',{headers,data:{email:'owner@example.test',password:'contacts-browser-password',setupToken:'contacts-browser-fixture'}});
 const created=await(await page.request.post(app+'/api/'+(kind==='album'?'albums':'folders'),{headers,data:kind==='album'?{title:'Contact layout fixture'}:{name:'Contact layout fixture'}})).json(),id=created[kind==='album'?'album':'entry'].id;
 const people=Array.from({length:4},(_,index)=>({id:'layout-'+index,display_name:index===0?'Alexandria Catherine Montgomery':index===1?'Jamie Friend':'Contact '+index,username:'long.contact.username.'+index,email:'long.contact.address.'+index+'@example.test',household:false}));
 const recipients=people.slice(0,2).map(person=>({...person,id:'share-'+person.id,recipient:person.id,permission:'VIEW',expires_at:null,allow_download:1,status:'active'}));
 await page.route('**/api/recipients?scope=contacts',route=>route.fulfill({json:{recipients:people,guests:[{email:'averylongguestemailaddress@example.test'}],guestSupported:true}}));
 await page.route('**/api/'+(kind==='album'?'albums/'+id+'/grants':'folders/'+id+'/access'),route=>route.fulfill({json:{members:[],grants:[],guests:[],recipients,links:[],canManageExternal:true}}));
 await page.goto(app+(kind==='album'?'/albums/'+id:'/library/'+id+'?storage=managed&mode=files'));if(kind==='album')await page.getByRole('button',{name:'Share album',exact:true}).click();else{await page.getByRole('button',{name:'Folder settings',exact:true}).click();await page.getByRole('button',{name:'Share folder',exact:true}).click();}const dialog=page.getByRole('dialog',{name:/^Share /});await dialog.getByRole('tab',{name:'People',exact:true}).click();
 const options=dialog.locator('.recipient-options');await expect(options.getByRole('radio')).toHaveCount(5);await expect(options.getByRole('radio').first()).toBeDisabled();
 const evidence='factory/evidence/contact-row-overlap-1026b/'+(process.env.CONTACT_LAYOUT_PHASE||'after');mkdirSync(evidence,{recursive:true});
 for(const [width,textSize] of [[390,16],[320,20],[1280,16]]){
  await page.setViewportSize({width,height:900});await page.evaluate(size=>document.documentElement.style.fontSize=size+'px',textSize);await options.scrollIntoViewIfNeeded();await page.screenshot({path:evidence+'/'+kind+'-'+info.project.name+'-'+width+'.png'});
  const violations=await options.evaluate(list=>Array.from(list.querySelectorAll(':scope>label')).flatMap((row,index)=>{const bounds=row.getBoundingClientRect();return Array.from(row.querySelectorAll('.recipient-identity,.unavailable')).flatMap(content=>{const box=content.getBoundingClientRect();return box.top<bounds.top-1||box.bottom>bounds.bottom+1||box.left<bounds.left-1||box.right>bounds.right+1?['Row '+index+' content escapes its bounds']:[];});}));expect(violations).toEqual([]);
  expect(await dialog.evaluate(node=>node.scrollWidth<=node.clientWidth)).toBe(true);
 }
 await page.setViewportSize({width:390,height:900});await options.getByRole('radio').nth(4).click();await expect(dialog.locator('.chosen-recipient')).toContainText('averylongguestemailaddress@example.test');await dialog.getByRole('button',{name:'Change person',exact:true}).click();await expect(options.getByRole('radio')).toHaveCount(5);
});
for(const kind of ['album','folder'] as const)test(kind+' External tab offers saved account and guest contacts without searching',async({page,app},info)=>{
 const headers={'X-Openbacky':'1'};await page.request.post(app+'/api/auth/setup',{headers,data:{email:'owner@example.test',password:'contacts-browser-password',setupToken:'contacts-browser-fixture'}});
 const created=await(await page.request.post(app+'/api/'+(kind==='album'?'albums':'folders'),{headers,data:kind==='album'?{title:'Holiday memories'}:{name:'Holiday documents'}})).json(),id=created[kind==='album'?'album':'entry'].id,person={id:crypto.randomUUID(),display_name:'Alex Friend',username:'alex.friend',email:'alex@example.test',avatar_path:'/api/recipient-avatars/fixture?q=%40alex',household:false,hasAccount:true};let shares:any[]=[],searches=0;
 await page.route('**/api/recipient-avatars/**',route=>route.fulfill({contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" width="36" height="36"><rect width="36" height="36" fill="#116A63"/></svg>'}));
 await page.route('**/api/recipients?scope=contacts',route=>route.fulfill({json:{recipients:[person],guests:[{email:'guest@example.test',hasAccount:false}],guestSupported:true}}));
 await page.route('**/api/recipients?q=*',route=>{searches++;return route.fulfill({json:{recipients:[],guests:[],guestSupported:true}});});
 await page.route('**/api/recipient-shares',route=>{shares.push(route.request().postDataJSON());return route.fulfill({status:201,json:{id:crypto.randomUUID()}});});
 await page.route('**/api/'+(kind==='album'?'albums':'folders')+'/'+id+'/guests',route=>{shares.push(route.request().postDataJSON());return route.fulfill({status:201,json:{kind:'guest',id:crypto.randomUUID()}});});
 await page.goto(app+(kind==='album'?'/albums/'+id:'/library/'+id+'?storage=managed&mode=files'));if(kind==='album')await page.getByRole('button',{name:'Share album',exact:true}).click();else{await page.getByRole('button',{name:'Folder settings',exact:true}).click();await page.getByRole('button',{name:'Share folder',exact:true}).click();}const dialog=page.getByRole('dialog',{name:/^Share /});await dialog.getByRole('tab',{name:'People',exact:true}).click();
 const evidence='factory/evidence/sharing-contacts-1026a/after';mkdirSync(evidence,{recursive:true});
 await expect(dialog.getByRole('radio',{name:/Alex Friend/})).toBeVisible();await expect(dialog.getByText('alex@example.test',{exact:true})).toBeVisible();await dialog.getByRole('radio',{name:/Alex Friend/}).click();
 await expect(dialog.locator('.chosen-recipient .recipient-avatar img')).toHaveJSProperty('complete',true);
 await page.screenshot({path:evidence+'/'+kind+'-'+info.project.name+'.png'});
 await dialog.getByRole('button',{name:kind==='album'?'Share album':'Share folder',exact:true}).click();await expect.poll(()=>shares.length).toBe(1);expect(shares[0].recipientId).toBe(person.id);
 await dialog.getByRole('radio',{name:/guest@example.test/}).click();
 await dialog.getByRole('button',{name:'Invite email guest',exact:true}).click();await expect.poll(()=>shares.length).toBe(2);expect(shares[1].email).toBe('guest@example.test');expect(searches).toBe(0);
 expect(await dialog.evaluate(node=>node.scrollWidth<=node.clientWidth)).toBe(true);
});

for(const kind of ['album','folder'] as const)test(kind+' resolves full email to account options and searches @username while typing',async({page,app},info)=>{
 const headers={'X-Openbacky':'1'};await page.request.post(app+'/api/auth/setup',{headers,data:{email:'owner@example.test',password:'contacts-browser-password',setupToken:'contacts-browser-fixture'}});
 const created=await(await page.request.post(app+'/api/'+(kind==='album'?'albums':'folders'),{headers,data:kind==='album'?{title:'Account identity album'}:{name:'Account identity folder'}})).json(),id=created[kind==='album'?'album':'entry'].id,person={id:crypto.randomUUID(),display_name:'Ashley Friend',username:'ashley.friend',email:'ashley@example.test',household:false,hasAccount:true};let searches:string[]=[],shared:any;
 await page.route('**/api/recipients?scope=contacts',route=>route.fulfill({json:{recipients:[],guests:[],guestSupported:true}}));
 await page.route('**/api/recipients?q=*',route=>{const query=new URL(route.request().url()).searchParams.get('q')||'';searches.push(query);return route.fulfill({json:{recipients:['@ash','ashley@example.test'].includes(query)?[person]:[],guests:[],guestSupported:true}});});
 await page.route('**/api/recipient-shares',route=>{shared=route.request().postDataJSON();return route.fulfill({status:201,json:{id:crypto.randomUUID()}});});
 await page.goto(app+(kind==='album'?'/albums/'+id:'/library/'+id+'?storage=managed&mode=files'));if(kind==='album')await page.getByRole('button',{name:'Share album',exact:true}).click();else{await page.getByRole('button',{name:'Folder settings',exact:true}).click();await page.getByRole('button',{name:'Share folder',exact:true}).click();}const dialog=page.getByRole('dialog',{name:/^Share /});await dialog.getByRole('tab',{name:'People',exact:true}).click();
 const input=dialog.getByLabel('Find a person',{exact:true});await input.fill('ashley@');await expect(dialog.getByRole('radio')).toHaveCount(0);expect(searches).toHaveLength(0);
 await input.fill('@ash');await expect(dialog.getByRole('radio',{name:/Ashley Friend/})).toBeVisible();await expect(dialog.getByText('ashley@example.test',{exact:true})).toBeVisible();expect(searches).toEqual(['@ash']);
 await input.fill('ashley@example.test');const account=dialog.getByRole('radio',{name:/Ashley Friend/});await expect(account).toBeVisible();await account.click();
 await dialog.getByLabel('Access duration',{exact:true}).click();await expect(page.getByRole('option',{name:'Until revoked',exact:true})).toBeVisible();await page.getByRole('option',{name:'Until revoked',exact:true}).click();
 await page.screenshot({path:'factory/evidence/sharing-contacts-1026a/after/'+kind+'-email-'+info.project.name+'.png'});
 await dialog.getByRole('button',{name:kind==='album'?'Share album':'Share folder',exact:true}).click();await expect.poll(()=>shared?.recipientId).toBe(person.id);expect(shared.hours).toBe(0);expect(shared.email).toBeUndefined();
});

test('Contacts page adds, persists, filters and removes an account without granting access',async({page,app},info)=>{
 const headers={'X-Openbacky':'1'};await page.request.post(app+'/api/auth/setup',{headers,data:{email:'owner@example.test',password:'contacts-browser-password',setupToken:'contacts-browser-fixture'}});
 const friend=await(await page.request.post(app+'/api/users',{headers,data:{email:'ashley@example.test',username:'ashley.friend',displayName:'Ashley Friend'}})).json();
 await page.goto(app+'/contacts');const input=page.getByLabel('Find a person',{exact:true});await input.fill('ash');await expect(page.getByRole('radio')).toHaveCount(0);
 await input.fill('@ash');await page.getByRole('radio',{name:/Ashley Friend/}).click();await page.getByRole('button',{name:'Add contact',exact:true}).click();
 const saved=page.getByRole('region',{name:'Saved contacts 1'});await expect(saved.getByText('ashley@example.test')).toBeVisible();await expect(page.locator('.status')).toHaveText('Contact added.');
 expect((await(await page.request.get(app+'/api/recipient-shares')).json()).shares).toEqual([]);
 await page.reload();await expect(page.getByRole('region',{name:'Saved contacts 1'})).toBeVisible();await page.getByLabel('Find a person',{exact:true}).fill('ashley@');await expect(page.getByRole('radio',{name:/Ashley Friend/})).toBeDisabled();
 await expect(page.getByRole('radio',{name:/Ashley Friend/})).toHaveCSS('content-visibility','visible');await page.getByRole('radio',{name:/Ashley Friend/}).scrollIntoViewIfNeeded();
 await page.screenshot({path:'factory/evidence/sharing-contacts-1026a/after/contacts-'+info.project.name+'.png'});
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
 await page.getByRole('button',{name:'Remove ashley.friend from contacts'}).click();await expect(page.locator('.status')).toContainText('Contact removed. Their existing access is unchanged.');
 expect((await(await page.request.get(app+'/api/recipients?scope=contacts')).json()).recipients).toEqual([]);expect(friend.id).toBeTruthy();await page.getByRole('button',{name:'Undo',exact:true}).click();await expect(page.getByRole('region',{name:'Saved contacts 1'})).toBeVisible();
});

test('recipient picker ignores old responses and recovers from a failed lookup',async({page,app})=>{
 const headers={'X-Openbacky':'1'};await page.request.post(app+'/api/auth/setup',{headers,data:{email:'owner@example.test',password:'contacts-browser-password',setupToken:'contacts-browser-fixture'}});
 await page.route('**/api/recipients?scope=contacts',route=>route.fulfill({json:{recipients:[],guests:[],guestSupported:false}}));
 let release:()=>void=()=>{},failed=true;const pending=new Promise<void>(resolve=>release=resolve);
 await page.route('**/api/recipients?q=*',async route=>{const query=new URL(route.request().url()).searchParams.get('q');if(query==='@old'){await pending;await route.fulfill({json:{recipients:[{id:'old',username:'old.friend',email:'old@example.test'}]}});}else if(failed){failed=false;await route.fulfill({status:503,json:{error:'Lookup unavailable. Try again.'}});}else await route.fulfill({json:{recipients:[{id:'new',username:'new.friend',email:'new@example.test'}]}});});
 await page.goto(app+'/contacts');const input=page.getByLabel('Find a person',{exact:true});const sent=page.waitForRequest('**/api/recipients?q=%40old');await input.fill('@old');await sent;await input.fill('@new');await expect(page.getByRole('alert')).toHaveText('Lookup unavailable. Try again.');release();
 await page.getByRole('button',{name:'Try again',exact:true}).click();await expect(page.getByRole('radio',{name:/new.friend/})).toBeVisible();await expect(page.getByRole('radio',{name:/old.friend/})).toHaveCount(0);
 await input.clear();await expect(page.getByRole('radio')).toHaveCount(0);await expect(page.getByRole('button',{name:'Add contact',exact:true})).toBeDisabled();
});

for(const kind of ['album','folder'] as const)test(kind+' complete guest email remains selectable beside a saved longer email',async({page,app})=>{
 const headers={'X-Openbacky':'1'};await page.request.post(app+'/api/auth/setup',{headers,data:{email:'owner@example.test',password:'contacts-browser-password',setupToken:'contacts-browser-fixture'}});
 const created=await(await page.request.post(app+'/api/'+(kind==='album'?'albums':'folders'),{headers,data:kind==='album'?{title:'Exact guest identity'}:{name:'Exact guest identity'}})).json(),id=created[kind==='album'?'album':'entry'].id;let invitation:any;
 const directory={recipients:[],guests:[{email:'friend@example.test.au',hasAccount:false}],guestSupported:true};
 await page.route('**/api/recipients?scope=contacts',route=>route.fulfill({json:directory}));await page.route('**/api/recipients?q=*',route=>route.fulfill({json:directory}));
 await page.route('**/api/'+(kind==='album'?'albums':'folders')+'/'+id+'/guests',route=>{invitation=route.request().postDataJSON();return route.fulfill({status:201,json:{kind:'guest',id:crypto.randomUUID()}});});
 await page.goto(app+(kind==='album'?'/albums/'+id:'/library/'+id+'?storage=managed&mode=files'));if(kind==='album')await page.getByRole('button',{name:'Share album',exact:true}).click();else{await page.getByRole('button',{name:'Folder settings',exact:true}).click();await page.getByRole('button',{name:'Share folder',exact:true}).click();}const dialog=page.getByRole('dialog',{name:/^Share /});await dialog.getByRole('tab',{name:'People',exact:true}).click();await dialog.getByLabel('Find a person',{exact:true}).fill('friend@example.test');
 await dialog.getByRole('radio',{name:'friend@example.test Email guest',exact:true}).click();await dialog.getByRole('button',{name:'Invite email guest',exact:true}).click();await expect.poll(()=>invitation?.email).toBe('friend@example.test');
});
test('Contacts lists people invited by email with accounts, and removes and restores them the same way',async({page,app})=>{
 const headers={'X-Openbacky':'1'};await page.request.post(app+'/api/auth/setup',{headers,data:{email:'owner@example.test',password:'contacts-browser-password',setupToken:'contacts-browser-fixture'}});
 let guests=[{email:'cousin@example.test',hasAccount:false}];const calls:string[]=[];
 await page.route('**/api/recipients?scope=contacts',route=>route.fulfill({json:{recipients:[],guests,guestSupported:true}}));
 await page.route('**/api/contacts**',route=>{const request=route.request();calls.push(request.method()+' '+new URL(request.url()).search+' '+(request.postData()||''));if(request.method()==='DELETE')guests=[];else guests=[{email:'cousin@example.test',hasAccount:false}];return route.fulfill({json:{ok:true}});});
 await page.goto(app+'/contacts');
 const list=page.locator('.contacts-list');
 await expect(list).toContainText('cousin@example.test');
 await list.getByRole('button',{name:'Remove cousin@example.test from contacts'}).click();
 await expect(list).not.toContainText('cousin@example.test');
 await page.getByRole('button',{name:'Undo',exact:true}).click();
 await expect(list).toContainText('cousin@example.test');
 expect(calls).toEqual(['DELETE ?email=cousin%40example.test {}','POST  {"email":"cousin@example.test"}']);
});
