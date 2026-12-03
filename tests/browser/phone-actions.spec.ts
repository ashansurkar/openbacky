import {test,expect,type Page} from '@playwright/test';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';

// Photos on the Android app, step 2: actions on phone and openBacky tiles (src/lib/phone-actions.ts).
// The static preview runs as the app (phone=1). Its phone simulates uploadDeviceMedia (a job that
// completes as a new library entry) and trashDeviceMedia (Android's confirmation: confirm removes the
// items; window.__previewPhoneTrash='cancel' cancels). Set PHONE_ACTIONS_EVIDENCE to a directory to
// save 390×844 screenshots there.
const file=pathToFileURL(resolve(process.env.VISUAL_PREVIEW_FILE||'.preview/index.html')).href;
const evidence=process.env.PHONE_ACTIONS_EVIDENCE||'';
const preview=(page:Page,options='')=>page.goto(file+'?controls=hide&phone=1'+(options?'&'+options:'')+'#/library');
const phoneOnly='On this phone only, not backed up',both='On this phone and in openBacky',cloud='In openBacky only';
const named=(page:Page,label:string)=>page.locator(`.media-card .media-preview[aria-label$="${label}"]`);
const bar=(page:Page)=>page.getByRole('region',{name:'Selected file actions'});
const calls=(page:Page,method:string)=>page.evaluate(name=>(window as any).__openbackyPreview.phoneArgs.filter((call:{method:string})=>call.method===name).map((call:{args:any})=>call.args),method);
async function capture(page:Page,name:string){
  if(!evidence)return;
  await page.waitForTimeout(700);
  await page.screenshot({path:resolve(evidence,name+'.png')});
}
async function ready(page:Page,options=''){
  await preview(page,options);
  await expect(named(page,phoneOnly).first()).toBeVisible();await expect(named(page,both).first()).toBeVisible();
  // The phone's own match finishes about 1.5s in and marks one more photo; counts settle after it.
  await expect(page.getByRole('button',{name:'Preview Phone memory matched later.jpg, '+phoneOnly})).toHaveCount(1,{timeout:10000});
}
/** Selection mode, then the nth tile with this place. */
async function select(page:Page,label:string,nth=0){
  if(!await bar(page).isVisible())await page.getByRole('button',{name:'Select',exact:true}).click();
  await named(page,label).nth(nth).click();
}
const nameOf=async(page:Page,label:string,nth=0)=>(await named(page,label).nth(nth).getAttribute('aria-label'))!.replace(/^(Select|Deselect|Preview) /,'').replace(', '+label,'');
const toast=(page:Page)=>page.locator('.toast,[role="status"]').filter({hasText:/./}).last();

test.describe('phone actions',()=>{
  test.beforeEach(async({page})=>{await page.setViewportSize({width:390,height:844});});

  test('a mixed selection shows its counts and only the actions that fit',async({page})=>{
    await ready(page);
    await select(page,phoneOnly);await select(page,phoneOnly,1);await select(page,both);await select(page,both,1);await select(page,cloud);
    await expect(bar(page).locator('.selection-bar-count')).toHaveText('5 selected');
    await expect(bar(page).locator('.selection-bar-summary')).toHaveText('2 phone only · 2 on both · 1 only in openBacky');
    const actions=bar(page).getByRole('group',{name:'Selection actions'});
    await expect(actions.getByRole('button')).toHaveText(['Back up 2','Free up 2','Share 3','Delete…','More']);
    await capture(page,'01-selection-bar');
  });

  test('Back up queues phone-only photos to the Auto Backup destination, and their marks move to both',async({page})=>{
    await ready(page);
    const name=await nameOf(page,phoneOnly);await select(page,phoneOnly);
    await bar(page).getByRole('button',{name:'Back up 1'}).click();
    const sheet=page.getByRole('dialog',{name:'Back up 1 photo'});
    await expect(sheet).toBeVisible();await expect(sheet.getByText('Backing up to')).toBeVisible();
    await sheet.getByRole('button',{name:'Back up 1 photo'}).click();
    await expect(page.getByText('1 photo queued. Uploads continue in the background.')).toBeVisible();
    const [upload]=await calls(page,'uploadDeviceMedia');
    expect(upload.items).toHaveLength(1);expect(upload.deviceSessionId).toBeTruthy();
    // The job completes as a library entry; the phone tile and the new entry become one both tile.
    await expect(page.getByRole('button',{name:`Preview ${name}, ${both}`})).toHaveCount(1,{timeout:20000});
    await expect(page.getByRole('button',{name:new RegExp(`^Preview ${name.replace(/[.]/g,'\\.')}`)})).toHaveCount(1);
    // The refresh restarted the timeline; the actions still work for the next photo.
    await select(page,phoneOnly);
    await bar(page).getByRole('button',{name:'Back up 1'}).click();
    await page.getByRole('dialog',{name:'Back up 1 photo'}).getByRole('button',{name:'Back up 1 photo'}).click();
    await expect.poll(async()=>(await calls(page,'uploadDeviceMedia')).length).toBe(2);
  });

  test('the Not backed up card backs up what is loaded, with an honest count',async({page})=>{
    await ready(page);
    await page.getByRole('button',{name:'View options'}).click();
    const sheet=page.getByRole('dialog',{name:'View options'});
    await sheet.getByRole('group',{name:'Show'}).getByRole('button',{name:'Not backed up',exact:true}).click();
    await sheet.getByRole('button',{name:'Done'}).click();await expect(sheet).toBeHidden();
    const card=page.getByRole('region',{name:/backed up yet/});
    await expect(card.getByText('Back them up now, or turn on Auto Backup for this folder.')).toBeVisible();
    const shown=await named(page,phoneOnly).count();
    await expect(card.getByRole('button',{name:new RegExp(`^Back up ${shown}( shown)?$`)})).toBeVisible();
    await expect(card.getByRole('button',{name:'Auto Backup'})).toBeVisible();
    await capture(page,'05-not-backed-up-card');
    await card.getByRole('button',{name:/^Back up/}).click();
    await expect(page.getByRole('dialog',{name:`Back up ${shown} photos`})).toBeVisible();
  });

  test('Free up verifies again at the moment of action: a copy that no longer answers stays on the phone',async({page})=>{
    await ready(page);
    await select(page,both);await select(page,both,1);
    // Between the mark and the action, the second copy goes to openBacky Trash elsewhere.
    const gone=await named(page,both).nth(1).locator('xpath=ancestor::article').getAttribute('data-entry-id');
    await page.evaluate(id=>(window as any).__openbackyPreview.request('/api/entries/'+id,'DELETE',{}),gone);
    await bar(page).getByRole('button',{name:'Free up 2'}).click();
    await expect(page.getByText('1 photo moved to this phone’s trash. 1 couldn’t be confirmed in openBacky, so it stays on this phone.')).toBeVisible();
    await capture(page,'07-free-up-result-with-exclusion');
    const [trash]=await calls(page,'trashDeviceMedia');
    expect(trash.items).toHaveLength(1);
  });

  test('the Delete sheet offers the choices that fit: both only, phone only, mixed',async({page})=>{
    await ready(page);
    const sheet=page.getByRole('dialog',{name:/^Delete \d+ (photos?|items?|videos?)\?$/});
    const choices=sheet.getByRole('group',{name:'Where to delete from'}).getByRole('button');
    await select(page,both);await select(page,both,1);
    await bar(page).getByRole('button',{name:'Delete…'}).click();
    await expect(sheet.getByText('Both are on this phone and in openBacky.')).toBeVisible();
    await expect(choices).toHaveCount(3);
    await expect(choices.nth(0)).toContainText('Frees space. They stay safe in openBacky.');
    await expect(choices.nth(1)).toContainText('Keeps them on this phone. Auto Backup won’t upload them again unless they’re edited.');
    await expect(choices.nth(2)).toContainText('Phone trash and openBacky Trash. Recoverable for about 30 days on the phone and 30 days in openBacky.');
    await capture(page,'02-delete-sheet-both');
    await page.keyboard.press('Escape');await expect(sheet).toBeHidden();
    await page.getByRole('button',{name:'Clear selection'}).click();
    await select(page,phoneOnly);
    await bar(page).getByRole('button',{name:'Delete…'}).click();
    await expect(choices).toHaveText([/Delete from this phone only/]);
    await capture(page,'03-delete-sheet-phone-only');
    await page.keyboard.press('Escape');await expect(sheet).toBeHidden();
    await select(page,both);await select(page,cloud);
    await bar(page).getByRole('button',{name:'Delete…'}).click();
    await expect(sheet.getByText('1 only on this phone, 1 on both, 1 only in openBacky.')).toBeVisible();
    await expect(choices).toHaveText([/Delete from this phone only \(2\)/,/Delete from openBacky only \(2\)/,/Delete everywhere/]);
    await capture(page,'04-delete-sheet-mixed');
  });

  test('deleting phone-only photos warns about the only copy, then asks Android',async({page})=>{
    await ready(page);
    const name=await nameOf(page,phoneOnly);
    await select(page,phoneOnly);
    await bar(page).getByRole('button',{name:'Delete…'}).click();
    await page.getByRole('button',{name:/^Delete from this phone only/}).click();
    const warning=page.getByRole('alertdialog',{name:'Delete from this phone?'});
    await expect(warning.getByText('1 isn’t backed up. Deleting it from this phone removes the only copy (recoverable from the phone\'s trash for about 30 days).')).toBeVisible();
    expect(await calls(page,'trashDeviceMedia')).toHaveLength(0);
    await capture(page,'06-only-copy-warning');
    await warning.getByRole('button',{name:'Delete from this phone'}).click();
    await expect(page.getByText('1 photo moved to this phone’s trash.')).toBeVisible();
    expect(await calls(page,'trashDeviceMedia')).toHaveLength(1);
    await expect(page.getByRole('button',{name:new RegExp(`^Preview ${name.replace(/[.]/g,'\\.')}`)})).toHaveCount(0);
  });

  test('a cancelled Android confirmation deletes nothing',async({page})=>{
    await ready(page);
    await page.evaluate(()=>(window as any).__previewPhoneTrash='cancel');
    const count=await named(page,both).count();
    await select(page,both);
    await bar(page).getByRole('button',{name:'Free up 1'}).click();
    await expect(page.getByText('Nothing was deleted. Android’s confirmation was cancelled.')).toBeVisible();
    await expect(named(page,both)).toHaveCount(count);
  });

  test('Delete everywhere asks Android first; when that is cancelled nothing is deleted in openBacky',async({page})=>{
    await ready(page);
    await page.evaluate(()=>(window as any).__previewPhoneTrash='cancel');
    const bothCount=await named(page,both).count(),cloudCount=await named(page,cloud).count();
    await select(page,both);await select(page,cloud);
    await bar(page).getByRole('button',{name:'Delete…'}).click();
    await page.getByRole('button',{name:/^Delete everywhere/}).click();
    const dialog=page.getByRole('dialog',{name:'Delete everywhere?'});
    await expect(dialog.getByText('First, Android asks to move 1 from this phone to its trash. If you cancel there, nothing is deleted in openBacky.')).toBeVisible();
    await expect(dialog.getByText('Permanently delete')).toHaveCount(0);
    await dialog.getByRole('button',{name:'Delete everywhere'}).click();
    await expect(page.getByText('Nothing was deleted. Android’s confirmation was cancelled.')).toBeVisible();
    await expect(named(page,both)).toHaveCount(bothCount);await expect(named(page,cloud)).toHaveCount(cloudCount);
    // Confirmed this time (the selection is still there): the phone item goes to the phone's trash,
    // then both copies go to openBacky Trash.
    await page.evaluate(()=>(window as any).__previewPhoneTrash='confirm');
    await expect(bar(page).locator('.selection-bar-count')).toHaveText('2 selected');
    await bar(page).getByRole('button',{name:'Delete…'}).click();
    await page.getByRole('button',{name:/^Delete everywhere/}).click();
    await page.getByRole('dialog',{name:'Delete everywhere?'}).getByRole('button',{name:'Delete everywhere'}).click();
    await expect(page.getByText('1 item moved to this phone’s trash. 2 items moved to openBacky Trash.')).toBeVisible();
    await expect(named(page,both)).toHaveCount(bothCount-1);await expect(named(page,cloud)).toHaveCount(cloudCount-1);
  });

  test('Delete from openBacky only uses the Photos delete; the phone copy shows as not backed up once its copy is gone',async({page})=>{
    await ready(page);
    const bothCount=await named(page,both).count(),phoneCount=await named(page,phoneOnly).count();
    await select(page,both);
    await bar(page).getByRole('button',{name:'Delete…'}).click();
    await page.getByRole('button',{name:/^Delete from openBacky only/}).click();
    const dialog=page.getByRole('dialog',{name:'Move to trash?'});
    await expect(dialog.getByText('Permanently delete')).toHaveCount(0);
    await dialog.getByRole('button',{name:'Move to trash'}).click();
    await expect(page.getByText('1 item moved to openBacky Trash.')).toBeVisible();
    expect(await calls(page,'trashDeviceMedia')).toHaveLength(0);
    // Its receipt now answers 404, so the phone item is its own tile again, marked not backed up.
    await expect(named(page,both)).toHaveCount(bothCount-1);
    await expect(named(page,phoneOnly)).toHaveCount(phoneCount+1,{timeout:10000});
  });

  test('without device trash (before Android 11) the phone choices are hidden, with the reason',async({page})=>{
    await ready(page,'device-trash=0');
    await select(page,both);
    await expect(bar(page).getByRole('button',{name:/^Free up/})).toBeDisabled();
    await bar(page).getByRole('button',{name:'Delete…'}).click();
    const sheet=page.getByRole('dialog',{name:/^Delete 1 /});
    await expect(sheet.getByRole('group',{name:'Where to delete from'}).getByRole('button')).toHaveText([/Delete from openBacky only/]);
    await expect(sheet.getByText('Deleting from this phone needs Android 11 or later. You can still delete from openBacky.')).toBeVisible();
  });

  test('existing bulk actions ignore phone tiles',async({page})=>{
    await ready(page);
    await select(page,phoneOnly);await select(page,cloud);
    await bar(page).getByRole('button',{name:'More'}).click();
    await page.getByRole('button',{name:'Download',exact:true}).click();
    await expect(page.getByText(/Your browser will start 1 separate download totalling/)).toBeVisible();
    await page.getByRole('button',{name:'Cancel'}).click();
    await expect(bar(page).getByRole('button',{name:'Share 1'})).toBeEnabled();
  });

  test('the phone viewer offers Back up and Delete from this phone; the regular viewer offers Remove from this phone',async({page})=>{
    await ready(page);
    const name=await nameOf(page,phoneOnly);
    await named(page,phoneOnly).first().click();
    const viewer=page.getByRole('dialog',{name});
    await expect(viewer.getByRole('button',{name:'Back up'})).toBeVisible();
    await expect(viewer.getByRole('button',{name:'Delete from this phone'})).toBeVisible();
    await capture(page,'08-phone-viewer-actions');
    await viewer.getByRole('button',{name:'Delete from this phone'}).click();
    await expect(page.getByRole('alertdialog',{name:'Delete from this phone?'})).toBeVisible();
    await page.getByRole('button',{name:'Keep on this phone'}).click();
    await expect(page.getByText('Nothing was deleted.')).toBeVisible();
    expect(await calls(page,'trashDeviceMedia')).toHaveLength(0);
    await named(page,both).first().click();
    await page.getByRole('button',{name:'More actions',exact:true}).click();
    await expect(page.getByRole('button',{name:'Remove from this phone'})).toBeVisible();
  });
});

test.describe('phone actions in another theme',()=>{
  test('the selection bar and Delete sheet stay legible in plum',async({page})=>{
    await page.setViewportSize({width:390,height:844});
    await page.addInitScript(()=>localStorage.setItem('openbacky.theme','plum'));
    await ready(page);await expect(page.locator('html')).toHaveAttribute('data-theme','plum');
    await select(page,phoneOnly);await select(page,both);await select(page,cloud);
    await expect(bar(page).locator('.selection-bar-summary')).toHaveText('1 phone only · 1 on both · 1 only in openBacky');
    await bar(page).getByRole('button',{name:'Delete…'}).click();
    await expect(page.getByRole('button',{name:/Delete everywhere/})).toBeVisible();
    await capture(page,'09-theme-plum-delete-sheet');
  });
});
