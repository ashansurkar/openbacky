import {test as base,expect} from '@playwright/test';
import {spawn,type ChildProcess} from 'node:child_process';
import {mkdtempSync,rmSync,mkdirSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';

const test=base.extend<{app:string}>({app:async({},use)=>{
  const directory=mkdtempSync(join(tmpdir(),'openbacky-passkeys-'));
  let child:ChildProcess;
  try{
    child=spawn(process.env.BUN_BINARY||'bun',['--no-env-file','server/index.ts'],{env:{...process.env,DATA_DIR:directory,HOST:'127.0.0.1',PORT:'0',PUBLIC_ORIGIN:'',SETUP_TOKEN:'passkey-browser-setup-long-enough-key'},stdio:['ignore','pipe','pipe']});
    const url=await new Promise<string>((resolve,reject)=>{let logs='';const timer=setTimeout(()=>reject(Error('Isolated API did not start')),10000);child.stdout!.on('data',value=>{logs+=value;const match=logs.match(/listening on 127\.0\.0\.1:(\d+)/);if(match){clearTimeout(timer);resolve('http://localhost:'+match[1]);}});child.once('exit',()=>{clearTimeout(timer);reject(Error('Isolated API exited'));});});
    await use(url);
  }finally{if(child!&&child.exitCode===null){await new Promise<void>(resolve=>{child.once('exit',()=>resolve());child.kill('SIGTERM');});}rmSync(directory,{recursive:true,force:true});}
}});
test.use({serviceWorkers:'block'});
const evidence='factory/evidence/passkeys-1026a/after';
async function logout(page:any,url:string){if(await page.getByRole('button',{name:'Sign out',exact:true}).isVisible())await page.getByRole('button',{name:'Sign out',exact:true}).click();else{await page.request.post(url+'/api/auth/logout',{headers:{'X-Openbacky':'1'},data:{}});await page.goto(url+'/login');}}
async function setup(page:any,url:string){
  const result=await page.request.post(url+'/api/auth/setup',{headers:{'X-Openbacky':'1'},data:{email:'passkey@example.test',password:'synthetic-passkey-password',setupToken:'passkey-browser-setup-long-enough-key'}});expect(result.ok()).toBeTruthy();
  await page.request.patch(url+'/api/profile',{headers:{'X-Openbacky':'1'},data:{displayName:'Passkey Tester',username:'passkeytester',onboardingComplete:true}});
}

test('real browser WebAuthn enrollment, alternative sign-in, removal and fallback',async({page,app,browserName},info)=>{
  test.skip(browserName!=='chromium','Virtual authenticators use the Chromium protocol.');
  if(info.project.name==='reduced-motion')await page.setViewportSize({width:390,height:844});
  const cdp=await page.context().newCDPSession(page);await cdp.send('WebAuthn.enable');
  await cdp.send('WebAuthn.addVirtualAuthenticator',{options:{protocol:'ctap2',transport:'internal',hasResidentKey:true,hasUserVerification:true,isUserVerified:true,automaticPresenceSimulation:true}});
  await setup(page,app);await page.goto(app+'/');
  const prompt=page.getByRole('region',{name:'Set up passkey sign-in'});await expect(prompt).toBeVisible();
  mkdirSync(evidence,{recursive:true});await page.screenshot({animations:'disabled',path:evidence+'/01-invitation-'+info.project.name+'.png'});
  await prompt.getByRole('button',{name:'Add a passkey',exact:true}).click();await expect(prompt).toHaveCount(0);
  await page.goto(app+'/account');
  const settings=page.getByRole('region',{name:'Passkeys',exact:true});await expect(settings.getByText('Passkey',{exact:true})).toBeVisible();
  if(info.project.name!=='reduced-motion')await expect.poll(async()=>{const sidebar=await page.locator('aside.sidebar').boundingBox(),section=await settings.boundingBox();return !!sidebar&&!!section&&section.x>=sidebar.x+sidebar.width;}).toBeTruthy();
  await page.screenshot({animations:'disabled',path:evidence+'/02-account-'+info.project.name+'.png',fullPage:true});
  await logout(page,app);await expect(page.getByRole('button',{name:'Sign in with a passkey'})).toBeVisible();
  await page.screenshot({animations:'disabled',path:evidence+'/03-login-'+info.project.name+'.png'});
  await page.getByRole('button',{name:'Sign in with a passkey'}).click();await expect(page.locator('.app-shell')).toBeVisible();
  await page.goto(app+'/account');await settings.getByRole('button',{name:'Remove Passkey',exact:true}).click();await settings.getByRole('button',{name:'Confirm removal'}).click();await expect(settings.getByText('No passkeys yet. Add one on a device you trust.')).toBeVisible();await expect(settings.getByRole('button',{name:'Add a passkey',exact:true})).toBeFocused();
  await logout(page,app);await page.getByLabel('Email',{exact:true}).fill('passkey@example.test');await page.getByLabel('Password',{exact:true}).fill('synthetic-passkey-password');await page.getByRole('button',{name:'Sign in',exact:true}).click();await expect(page.locator('.app-shell')).toBeVisible();
});

test('Not now survives a reload and account settings remain available',async({page,app,browserName})=>{
  test.skip(browserName!=='chromium','Virtual authenticators use the Chromium protocol.');
  const cdp=await page.context().newCDPSession(page);await cdp.send('WebAuthn.enable');await cdp.send('WebAuthn.addVirtualAuthenticator',{options:{protocol:'ctap2',transport:'internal',hasResidentKey:true,hasUserVerification:true,isUserVerified:true,automaticPresenceSimulation:true}});
  await setup(page,app);await page.goto(app+'/');const prompt=page.getByRole('region',{name:'Set up passkey sign-in'});await prompt.getByRole('button',{name:'Not now'}).click();await page.reload();await expect(prompt).toHaveCount(0);await page.goto(app+'/account');await expect(page.getByRole('region',{name:'Passkeys',exact:true}).getByRole('button',{name:'Add a passkey'})).toBeVisible();
});

test('unavailable browser keeps ordinary sign-in and unsupported enrollment help',async({page,app})=>{
  await page.addInitScript(()=>{Object.defineProperty(window,'PublicKeyCredential',{value:undefined});});
  await setup(page,app);await page.goto(app+'/account');await expect(page.getByText('This browser cannot add passkeys. Use a current browser on a device with a screen lock.')).toBeVisible();await logout(page,app);await expect(page.getByRole('button',{name:'Sign in with a passkey'})).toHaveCount(0);await expect(page.getByRole('button',{name:'Sign in',exact:true})).toBeVisible();
});


test('cancelled device confirmation leaves normal login usable',async({page,app})=>{
  await page.addInitScript(()=>{Object.defineProperty(navigator.credentials,'get',{value:()=>Promise.reject(new DOMException('Cancelled','NotAllowedError'))});});
  await setup(page,app);await page.request.post(app+'/api/auth/logout',{headers:{'X-Openbacky':'1'},data:{}});await page.goto(app+'/login');
  const supported=await page.evaluate(()=>typeof PublicKeyCredential!=='undefined');test.skip(!supported,'This browser does not expose passkey APIs.');const button=page.getByRole('button',{name:'Sign in with a passkey'});await expect(button).toBeVisible();
  await button.click();await expect(page.getByRole('alert')).toContainText('usual sign-in method');await expect(page.getByRole('button',{name:'Sign in',exact:true})).toBeEnabled();
});
