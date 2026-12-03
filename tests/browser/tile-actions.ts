import {expect,type Locator,type Page} from '@playwright/test';

/**
 * Opens a Photos tile's action sheet (the long-press sheet) through the tile's
 * keyboard-reachable More actions control, which phones keep visually hidden.
 */
export async function openTileActions(page:Page,name:string,scope:Page|Locator=page){
 const more=scope.getByRole('button',{name:'More actions for '+name,exact:true});
 await more.focus();await page.keyboard.press('Enter');
 const sheet=page.getByRole('dialog',{name,exact:true});await expect(sheet).toBeVisible();
 return sheet;
}

/** Chooses Move or Copy from a tile sheet, opening the Move or copy choice first when both exist. */
export async function chooseMoveOrCopy(sheet:Locator,action:'Move'|'Copy'){
 const both=sheet.getByRole('button',{name:'Move or copy',exact:true});
 if(await both.count()){await both.click();await sheet.getByRole('button',{name:action==='Move'?'Move to a folder':'Copy to a folder',exact:true}).click();}
 else await sheet.getByRole('button',{name:action,exact:true}).click();
}
