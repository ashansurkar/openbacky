import {expect,type Locator,type Page} from '@playwright/test';

export async function openViewOptions(page:Page){
 await page.getByRole('button',{name:'View options',exact:true}).click();
 const panel=page.getByRole('dialog',{name:'View options',exact:true});
 await expect(panel).toBeVisible();return panel;
}

// Layout is a segmented radio group (bb3bdc2).
export async function setLibraryLayout(page:Page,layout:'List'|'Grid'){
 const panel=await openViewOptions(page),choice=panel.getByRole('radiogroup',{name:'Layout',exact:true}).getByRole('radio',{name:layout,exact:true});
 await choice.click();await expect(choice).toBeChecked();
 await panel.getByRole('button',{name:'Done',exact:true}).click();await expect(panel).toHaveCount(0);
}

/** Sorting is a field and an order (2026-12-10): Size, then Largest first. */
export async function chooseSort(panel:Locator,field:string,order?:string){
 await panel.getByRole('group',{name:'Sort by',exact:true}).getByRole('button',{name:field,exact:true}).click();
 if(order)await panel.getByRole('radiogroup',{name:'Sort order',exact:true}).getByRole('radio',{name:order,exact:true}).click();
}

export async function expectSort(panel:Locator,field:string,order:string){
 await expect(panel.getByRole('group',{name:'Sort by',exact:true}).getByRole('button',{name:field,exact:true})).toHaveAttribute('aria-pressed','true');
 await expect(panel.getByRole('radiogroup',{name:'Sort order',exact:true}).getByRole('radio',{name:order,exact:true})).toBeChecked();
}

/** Group by only appears for date sorts. */
export const groupBy=(panel:Locator)=>panel.getByRole('group',{name:'Group by',exact:true});

/** Tags and date ranges sit behind a row that names the filter and shows its value. */
export async function openFilter(panel:Locator,name:string){await panel.locator('summary',{hasText:name}).click();}

export async function expectLibrarySort(page:Page,field:string,order:string){
 const panel=await openViewOptions(page);
 await expectSort(panel,field,order);
 await expect(panel.locator('.shell-sheet-description')).toContainText(field+', '+(/^[A-Z][a-z]/.test(order)?order.toLowerCase():order));
 await panel.getByRole('button',{name:'Done',exact:true}).click();await expect(panel).toHaveCount(0);
}

/** Album pages choose Photos or Videos in View options (option B, 2026-11-27); the row then shows a chip. */
export async function showAlbumMedia(page:Page,choice:'All'|'Photos'|'Videos',chip=true){
 const panel=await openViewOptions(page),button=panel.getByRole('group',{name:'Show',exact:true}).getByRole('button',{name:choice,exact:true});
 await button.click();
 // Without a chip check the request may fail and unmount the album (and this sheet) instead.
 if(!chip){if(await panel.count())await panel.getByRole('button',{name:'Show results',exact:true}).click({timeout:2000}).catch(()=>{});return;}
 await expect(button).toHaveAttribute('aria-pressed','true');
 await panel.getByRole('button',{name:'Show results',exact:true}).click();await expect(panel).toHaveCount(0);
 if(choice==='All')await expect(page.locator('.album-type-chip')).toHaveCount(0);else await expect(page.getByRole('button',{name:'Remove '+choice+' filter',exact:true})).toBeVisible();
}
