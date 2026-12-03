import {test as base,expect,type Page} from '@playwright/test';
import {spawn,type ChildProcess} from 'node:child_process';
import {mkdtempSync,rmSync,mkdirSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
const evidence='factory/evidence/household-mobile-1028a/after';
const test=base.extend<{app:string}>({app:async({},use)=>{
 const directory=mkdtempSync(join(tmpdir(),'openbacky-household-'));let child:ChildProcess|undefined;
 try{
  child=spawn('bun',['server/index.ts'],{env:{...process.env,DATA_DIR:directory,HOST:'127.0.0.1',PORT:'0',PUBLIC_ORIGIN:'',SETUP_TOKEN:'household-fixture-long-enough-key'},stdio:['ignore','pipe','pipe']});
  const url=await new Promise<string>((resolve,reject)=>{let logs='';const timer=setTimeout(()=>reject(Error(logs)),10000);child!.stderr!.on('data',d=>logs+=d);child!.stdout!.on('data',d=>{const match=/listening on 127.0.0.1:(\d+)/.exec(String(d));if(match){clearTimeout(timer);resolve('http://127.0.0.1:'+match[1]);}});child!.once('exit',()=>{clearTimeout(timer);reject(Error(logs));});});
  await use(url);
 }finally{if(child&&child.exitCode===null&&child.signalCode===null)await new Promise<void>(resolve=>{child!.once('exit',resolve);child!.kill('SIGTERM');});rmSync(directory,{recursive:true,force:true});}
}});
test.use({serviceWorkers:'block'});
async function prepare(page:Page,app:string){
 const response=await page.request.post(app+'/api/auth/setup',{headers:{'X-Openbacky':'1'},data:{email:'owner@example.test',password:'household-fixture-password',setupToken:'household-fixture-long-enough-key'}});expect(response.status()).toBe(200);
}
async function capture(page:Page,name:string){mkdirSync(evidence,{recursive:true});await page.screenshot({path:join(evidence,name+'.png'),animations:'disabled'});}

async function memberAction(page:Page,email:string,name:string){
 await page.getByRole('button',{name:'More actions for '+email,exact:true}).click();
 await page.getByRole('button',{name,exact:true}).click();
}

test('hosted household recovers a full seat, identifies revocation, and explains changed access',async({page,app},info)=>{
 await prepare(page,app);
 await page.route('**/api/auth/status',async route=>{const response=await route.fetch();await route.fulfill({response,json:{...await response.json(),authProvider:'magic'}});});
 const members=[{id:'accepted',email:'alex@example.test',display_name:'Alex Rivera',role:'MEMBER',disabled:0,magic_linked:1,invitation_expires:null,connectorIds:[],files:4,used:2048},{id:'pending',email:'sam@example.test',display_name:'Sam Taylor',role:'MEMBER',disabled:0,magic_linked:0,invitation_expires:Date.now()+900000,connectorIds:[],files:0,used:0}];
 await page.route('**/api/users**',async route=>{
  const req=route.request(),path=new URL(req.url()).pathname;
  if(req.method()==='GET'){const used=members.filter(m=>!m.disabled).length;return route.fulfill({json:{users:members,nextCursor:null,capacity:{used,limit:2,available:Math.max(0,2-used)}}});}
  if(req.method()==='PATCH'){Object.assign(members.find(m=>path==='/api/users/'+m.id)!,req.postDataJSON());return route.fulfill({json:{ok:true}});}
  if(req.method()==='POST'&&path.endsWith('/invite'))return route.fulfill({json:{ok:true,invited:true}});
  return route.fulfill({status:409,json:{error:'Household member limit reached.'}});
 });
 await page.goto(app+'/users');await expect(page.getByText('2 of 2 places used')).toBeVisible();await expect(page.getByRole('button',{name:'Invite member',exact:true})).toBeDisabled();
 const pending=page.locator('.member-row').filter({hasText:'sam@example.test'}),accepted=page.locator('.member-row').filter({hasText:'alex@example.test'});
 await expect(accepted).toContainText('Active');await memberAction(page,'sam@example.test','Revoke invitation');
 let dialog=page.getByRole('dialog',{name:'Revoke invitation?'});await expect(dialog).toContainText('Sam Taylor');await expect(dialog).toContainText('sam@example.test');await expect(dialog).toContainText('frees one household place');await capture(page,'revoke-'+info.project.name);await dialog.getByRole('button',{name:'Revoke invitation',exact:true}).click();
 await expect(page.getByText('1 of 2 places used')).toBeVisible();await expect(pending).toContainText('Invitation revoked');await expect(page.getByRole('button',{name:'Invite member',exact:true})).toBeEnabled();
 await accepted.getByRole('button',{name:'Manage alex@example.test',exact:true}).click();dialog=page.getByRole('dialog',{name:'Manage user access'});await expect(dialog.getByRole('button',{name:'Save access'})).toBeDisabled();await dialog.getByRole('button',{name:'Household role'}).click();await page.getByRole('option',{name:/^Administrator/}).click();await expect(dialog).toContainText('They cannot increase hosted allowances');await expect(dialog).toContainText('Changing this role signs Alex Rivera out');await capture(page,'access-'+info.project.name);await dialog.getByRole('button',{name:'Save access'}).click();await expect(accepted).toContainText('Administrator · Active');
 await memberAction(page,'sam@example.test','Enable');dialog=page.getByRole('dialog',{name:'Enable account?'});await expect(dialog).toContainText('sam@example.test');await dialog.getByRole('button',{name:'Enable account',exact:true}).click();await expect(page.getByText('2 of 2 places used')).toBeVisible();
 await memberAction(page,'sam@example.test','Resend invitation');dialog=page.getByRole('dialog',{name:'Resend invitation?'});await expect(dialog).toContainText('Sam Taylor');await dialog.getByRole('button',{name:'Resend invitation',exact:true}).click();await expect(page.getByRole('dialog',{name:'Invitation sent'})).toContainText('sam@example.test');await page.getByRole('button',{name:'Done',exact:true}).click();
 await page.setViewportSize({width:320,height:844});expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);await capture(page,'hosted-320-'+info.project.name);
});

test('native household confirmations name the person and mobile actions have usable targets',async({page,app},info)=>{
 await prepare(page,app);const created=await page.request.post(app+'/api/users',{headers:{'X-Openbacky':'1'},data:{email:'morgan@example.test',displayName:'Morgan Patel',role:'MEMBER'}});expect(created.status()).toBe(201);
 await page.setViewportSize({width:320,height:844});await page.goto(app+'/users');const member=page.locator('.member-row').filter({hasText:'morgan@example.test'});await expect(member).toBeVisible();
 for(const button of await member.getByRole('button').all()){const box=await button.boundingBox();expect(box!.height).toBeGreaterThanOrEqual(44);expect(box!.width).toBeGreaterThanOrEqual(44);expect(await button.evaluate(node=>node.scrollWidth<=node.clientWidth)).toBe(true);}
 await member.scrollIntoViewIfNeeded();await capture(page,'native-member-320-'+info.project.name);
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);await capture(page,'native-320-'+info.project.name);
 await memberAction(page,'morgan@example.test','Reset password for morgan@example.test');let dialog=page.getByRole('dialog',{name:'Reset password?'});await expect(dialog).toContainText('Morgan Patel');await expect(dialog).toContainText('morgan@example.test');await capture(page,'reset-'+info.project.name);await dialog.getByRole('button',{name:'Cancel',exact:true}).click();
 await memberAction(page,'morgan@example.test','Disable');dialog=page.getByRole('dialog',{name:'Disable account?'});await expect(dialog).toContainText('Morgan Patel');await expect(dialog).toContainText('Their files stay in place');await dialog.getByRole('button',{name:'Disable account',exact:true}).click();await expect(member).toContainText('Disabled');
 await memberAction(page,'morgan@example.test','Delete');dialog=page.getByRole('dialog',{name:'Delete account?'});await expect(dialog).toContainText('morgan@example.test');await dialog.getByRole('button',{name:'Cancel',exact:true}).click();
 await memberAction(page,'morgan@example.test','Enable');dialog=page.getByRole('dialog',{name:'Enable account?'});await expect(dialog).toContainText('Morgan Patel');await dialog.getByRole('button',{name:'Enable account',exact:true}).click();await expect(member).not.toContainText('Disabled');
});


test('household stays readable with long names at phone, tablet and desktop widths',async({page,app},info)=>{
 await prepare(page,app);
 await page.route('**/api/auth/status',async route=>{const response=await route.fetch();await route.fulfill({response,json:{...await response.json(),authProvider:'magic'}});});
 const email='alexandra.rivera.long.address@example.test';
 await page.route('**/api/users**',route=>route.fulfill({json:{users:[{id:'accepted',email,display_name:'Alexandra Rivera and a very long family name',role:'MEMBER',disabled:0,magic_linked:1,connectorIds:[],files:128,used:2048000},{id:'pending',email:'sam@example.test',display_name:'Sam Taylor',role:'MEMBER',disabled:0,magic_linked:0,connectorIds:[],files:0,used:0}],nextCursor:null,capacity:{used:2,limit:5,available:3}}}));
 await page.goto(app+'/users');
 for(const width of [320,390,600,768,1280]){
  await page.setViewportSize({width,height:900});
  const row=page.locator('.member-row').filter({hasText:email});await expect(row).toBeVisible();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  for(const button of await row.getByRole('button').all()){const box=await button.boundingBox();expect(box!.height).toBeGreaterThanOrEqual(44);expect(box!.width).toBeGreaterThanOrEqual(44);}
  const actions=await row.locator('.member-actions').boundingBox(),identity=await row.locator('.member-info').boundingBox();
  if(width<=768)expect(actions!.y).toBeGreaterThanOrEqual(identity!.y+identity!.height);
  await capture(page,'responsive-'+width+'-'+info.project.name);
 }
 await page.setViewportSize({width:390,height:844});
 await page.getByRole('button',{name:'More actions for sam@example.test',exact:true}).click();
 const sheet=page.getByRole('dialog',{name:'More actions for sam@example.test'});await expect(sheet).toBeVisible();
 // The sheet springs up and cascades its actions; wrap focus once it rests.
 await sheet.evaluate(node=>Promise.all(node.getAnimations({subtree:true}).filter(animation=>animation.effect?.getComputedTiming().endTime!==Infinity).map(animation=>animation.finished.catch(()=>{}))));
 await sheet.getByRole('button',{name:'Close member actions'}).focus();await page.keyboard.press('Shift+Tab');await expect(sheet.getByRole('button',{name:'Revoke invitation',exact:true})).toBeFocused();
 await capture(page,'member-actions-'+info.project.name);
 await sheet.getByRole('button',{name:'Close member actions'}).click();
 await expect(page.getByRole('button',{name:'More actions for sam@example.test',exact:true})).toBeFocused();
 await page.getByText('How places work',{exact:true}).click();await expect(page.getByText('Enabled accounts and pending invitations use places. Disabled accounts do not.',{exact:true})).toBeVisible();
 await page.getByRole('button',{name:'Invite member',exact:true}).click();const invite=page.getByRole('dialog',{name:'Invite a member'});await expect(invite).toBeVisible();await expect(invite.getByLabel('Display name')).toBeVisible();
});
