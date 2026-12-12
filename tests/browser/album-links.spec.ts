import {test as base,expect,type APIRequestContext,type Browser} from '@playwright/test';
import {spawn,type ChildProcess} from 'node:child_process';
import {mkdtempSync,rmSync,mkdirSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';

const evidence='factory/evidence/sharing-unify-1210s/album-links';
const test=base.extend<{app:string}>({app:async({},use)=>{
  const directory=mkdtempSync(join(tmpdir(),'openbacky-album-links-browser-'));let child:ChildProcess|undefined;
  try{
    child=spawn('bun',['server/index.ts'],{env:{...process.env,DATA_DIR:directory,HOST:'127.0.0.1',PORT:'0',PUBLIC_ORIGIN:'',SETUP_TOKEN:'album-links-browser-long-enough-key'},stdio:['ignore','pipe','pipe']});
    const url=await new Promise<string>((resolve,reject)=>{let logs='';const timer=setTimeout(()=>reject(Error(logs)),10000);child!.stderr!.on('data',d=>logs+=d);child!.stdout!.on('data',d=>{const match=/listening on 127.0.0.1:(\d+)/.exec(String(d));if(match){clearTimeout(timer);resolve('http://127.0.0.1:'+match[1]);}});child!.once('exit',()=>{clearTimeout(timer);reject(Error(logs));});});
    await use(url);
  }finally{if(child&&child.exitCode===null&&child.signalCode===null)await new Promise<void>(resolve=>{child!.once('exit',()=>resolve());child!.kill('SIGTERM');});rmSync(directory,{recursive:true,force:true});}
}});
test.use({serviceWorkers:'block'});
const headers={'X-Openbacky':'1'};
async function capture(page:any,name:string,project:string){mkdirSync(evidence,{recursive:true});await page.screenshot({path:join(evidence,project+'-'+name+'.png'),animations:'disabled',fullPage:true});}
async function signedIn(browser:Browser,app:string,email:string,password:string){
  const context=await browser.newContext({serviceWorkers:'block'});const page=await context.newPage();
  expect((await page.request.post(app+'/api/auth/login',{headers,data:{email,password}})).ok()).toBe(true);
  return page;
}
async function prepare(request:APIRequestContext,app:string){
  expect((await request.post(app+'/api/auth/setup',{headers,data:{email:'owner@example.test',password:'album-link-owner-password',setupToken:'album-links-browser-long-enough-key'}})).ok()).toBe(true);
  const created=await (await request.post(app+'/api/users',{headers,data:{email:'asha@example.test',role:'MEMBER'}})).json();
  const memberRequest=await request.post(app+'/api/auth/login',{headers:{...headers,Cookie:''},data:{email:'asha@example.test',password:created.temporaryPassword}});
  const cookie=memberRequest.headers()['set-cookie'].split(';')[0];
  expect((await request.post(app+'/api/auth/password',{headers:{...headers,Cookie:cookie},data:{currentPassword:created.temporaryPassword,newPassword:'album-link-member-password'}})).ok()).toBe(true);
  // The request context keeps the latest cookie; sign the owner back in.
  expect((await request.post(app+'/api/auth/login',{headers,data:{email:'owner@example.test',password:'album-link-owner-password'}})).ok()).toBe(true);
  const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=','base64');
  const photo=(await (await request.put(app+'/api/upload?name=trip.png',{headers:{...headers,'X-Upload-Id':crypto.randomUUID(),'Content-Type':'image/png'},data:png})).json()).entry;
  return (await (await request.post(app+'/api/albums',{headers,data:{title:'Family trip',entryIds:[photo.id]}})).json()).album;
}

test('an album link lets the group ask for access, and opens the album once approved',async({page,app,browser},info)=>{
  const album=await prepare(page.request,app);
  await page.goto(app+'/albums/'+album.id);
  await page.getByRole('button',{name:'Share album',exact:true}).click();
  const dialog=page.getByRole('dialog',{name:/^Share /});
  await dialog.getByRole('tab',{name:'Link',exact:true}).click();
  await expect(dialog.getByRole('radio',{name:/People with access/})).toBeChecked();
  await expect(dialog.getByRole('radio',{name:/Anyone can view/})).toBeVisible();
  // Self-hosted has no guest uploads, so the add-photos choice is not offered.
  await expect(dialog.getByRole('radio',{name:/Anyone can add photos/})).toHaveCount(0);
  await page.evaluate(()=>Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async()=>{}}}));
  await dialog.getByRole('button',{name:'Create album link',exact:true}).click();
  const address=dialog.getByLabel('Your album link');
  await expect(address).toHaveValue(/\/a\/[A-Za-z0-9_-]{43}$/);
  const link=await address.inputValue();
  await capture(page,'01-owner-link',info.project.name);
  await dialog.getByRole('button',{name:'Done',exact:true}).click();

  // A household member without access opens the link and asks.
  const member=await signedIn(browser,app,'asha@example.test','album-link-member-password');
  await member.goto(link);
  await expect(member.getByText('This album hasn’t been shared with you yet.',{exact:false})).toBeVisible();
  await capture(member,'02-ask',info.project.name);
  await member.getByRole('button',{name:'Ask for access',exact:true}).click();
  await expect(member.getByRole('status')).toContainText('Request sent.');

  // The owner sees the request on the album and approves it with a role.
  await page.reload();
  const review=page.getByRole('button',{name:/1 person is asking for access/});
  await expect(review).toBeVisible();
  await capture(page,'03-owner-notice',info.project.name);
  await review.click();
  const requests=dialog.getByRole('region',{name:'Access requests'});
  await expect(requests).toContainText('asha');
  await requests.getByRole('button',{name:'Approve',exact:true}).click();
  await expect(requests).toHaveCount(0);
  await expect(dialog.getByRole('region',{name:'People with access'})).toContainText(/asha/i);
  await dialog.getByRole('button',{name:'Done',exact:true}).click();

  // Now the same link opens the album itself.
  await member.goto(link);
  await member.waitForURL(app+'/albums/'+album.id);
  await member.context().close();
});

test('signed-out visitors are asked to sign in and the link stays generic until previews are turned on',async({page,app,browser})=>{
  const album=await prepare(page.request,app);
  const created=await (await page.request.put(app+'/api/albums/'+album.id+'/member-link',{headers,data:{}})).json();
  const visitor=await (await browser.newContext({serviceWorkers:'block'})).newPage();
  await visitor.goto(app+created.link.path);
  await expect(visitor.getByRole('heading',{name:'An openBacky album'})).toBeVisible();
  await expect(visitor.getByRole('button',{name:'Sign in',exact:true})).toBeVisible();
  await page.request.put(app+'/api/albums/'+album.id+'/member-link',{headers,data:{preview:true}});
  await visitor.reload();
  await expect(visitor.getByRole('heading',{name:'Family trip'})).toBeVisible();
  await visitor.getByRole('button',{name:'Sign in',exact:true}).click();
  await visitor.waitForURL(app+'/login');
  await visitor.context().close();
});

test('Shared lists every album, folder and file you share, with every way and waiting requests',async({page,app,browser},info)=>{
  const album=await prepare(page.request,app);
  await page.request.put(app+'/api/albums/'+album.id+'/member-link',{headers,data:{}});
  await page.request.post(app+'/api/albums/'+album.id+'/links',{headers,data:{minutes:60}});
  const folder=(await (await page.request.post(app+'/api/folders',{headers,data:{name:'Receipts'}})).json()).entry;
  await page.request.post(app+'/api/shares',{headers,data:{entryId:folder.id,minutes:0}});
  const token=(await (await page.request.get(app+'/api/albums/'+album.id+'/member-link')).json()).link.path.split('/').at(-1);
  const member=await signedIn(browser,app,'asha@example.test','album-link-member-password');
  expect((await member.request.post(app+'/api/album-links/'+token+'/requests',{headers,data:{}})).ok()).toBe(true);
  await member.context().close();
  await page.goto(app+'/shared?show=links');
  await page.getByRole('button',{name:/Albums & folders/}).click();
  const list=page.getByRole('region',{name:'Albums and folders you share'});
  const albumRow=list.getByRole('link',{name:/Family trip/});
  await expect(albumRow).toContainText('1 link');await expect(albumRow).toContainText('Album link');
  await expect(albumRow).toContainText('1 person is asking for access');
  await expect(list.getByRole('link',{name:/Receipts/})).toContainText('1 link');
  await capture(page,'04-shared-everything',info.project.name);
  await albumRow.click();
  await page.waitForURL(app+'/albums/'+album.id);
  await expect(page.getByRole('button',{name:/1 person is asking for access/})).toBeVisible();
});

test('signing in from an album link returns to it: members land in the album, others can ask',async({page,app,browser})=>{
  const album=await prepare(page.request,app);
  const created=await (await page.request.put(app+'/api/albums/'+album.id+'/member-link',{headers,data:{}})).json(),link=app+created.link.path;
  const signInThrough=async(email:string,password:string)=>{
    const visitor=await (await browser.newContext({serviceWorkers:'block'})).newPage();
    await visitor.goto(link);
    await visitor.getByRole('button',{name:'Sign in',exact:true}).click();
    await visitor.waitForURL(app+'/login');
    await visitor.getByLabel('Email',{exact:true}).fill(email);
    await visitor.getByLabel('Password',{exact:true}).fill(password);
    await visitor.getByRole('button',{name:'Sign in',exact:true}).click();
    return visitor;
  };
  // Without access, the link comes back after sign-in and offers to ask.
  const outsider=await signInThrough('asha@example.test','album-link-member-password');
  await outsider.waitForURL(link);
  await expect(outsider.getByRole('button',{name:'Ask for access',exact:true})).toBeVisible();
  await outsider.context().close();
  // With access, the same round trip opens the album.
  const asha=(await (await page.request.get(app+'/api/users')).json()).users.find((user:any)=>user.email==='asha@example.test');
  expect((await page.request.put(app+'/api/albums/'+album.id+'/grants',{headers,data:{userId:asha.id,permission:'VIEW'}})).ok()).toBe(true);
  const member=await signInThrough('asha@example.test','album-link-member-password');
  await member.waitForURL(app+'/albums/'+album.id);
  await member.context().close();
});
