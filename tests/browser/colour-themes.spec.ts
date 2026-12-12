import {test,expect,type Page} from '@playwright/test';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';

const file=pathToFileURL(resolve(process.env.VISUAL_PREVIEW_FILE||'.preview/index.html')).href;
const preview=(page:Page,route:string)=>page.goto(file+'?controls=hide#'+route);
const rootTheme=(page:Page)=>page.evaluate(()=>document.documentElement.dataset.theme??null);
const themeColor=(page:Page)=>page.locator('meta[name="theme-color"]').getAttribute('content');
test.use({serviceWorkers:'block'});

test('System tracks device changes and explicit modes persist',async({page})=>{
  await page.emulateMedia({colorScheme:'light'});
  await preview(page,'/you');
  const modes=page.getByRole('group',{name:'Colour mode'});
  await expect(modes.getByRole('radio')).toHaveCount(3);
  await expect(modes.getByRole('radio',{name:'Light Ink',exact:true})).toBeVisible();
  await expect(modes.getByRole('radio',{name:'Dark Charcoal',exact:true})).toBeVisible();
  await expect(modes.getByRole('radio',{name:'System'})).toBeChecked();
  await expect.poll(()=>rootTheme(page)).toBe('coral');
  await page.emulateMedia({colorScheme:'dark'});
  await expect.poll(()=>rootTheme(page)).toBe('ink');
  await expect.poll(()=>themeColor(page)).toBe('#0e1016');
  await modes.getByText('Light',{exact:true}).click();
  await page.reload();
  await expect(modes.getByRole('radio',{name:'Light'})).toBeChecked();
  await expect.poll(()=>rootTheme(page)).toBe('coral');
  await modes.getByRole('radio',{name:'Light'}).focus();
  await page.keyboard.press('ArrowRight');
  await expect(modes.getByRole('radio',{name:'Dark'})).toBeChecked();
  await page.emulateMedia({colorScheme:'light'});
  await expect.poll(()=>rootTheme(page)).toBe('ink');
  await modes.getByText('System',{exact:true}).click();
  await expect.poll(()=>themeColor(page)).toBe('#f6f4f1');
  expect(await page.evaluate(()=>localStorage.getItem('openbacky.theme'))).toBeNull();
});

  test('selected shared-item counts use the same foreground as their labels in dark ink',async({page})=>{
    await page.addInitScript(()=>localStorage.setItem('openbacky.theme','ink'));
    await preview(page,'/shared');
    const filters=page.getByRole('group',{name:'Show shared items'});
    await expect(filters).toBeVisible();
    for(const button of await filters.getByRole('button').all()){
      await button.click();
      await expect(button).toHaveAttribute('aria-pressed','true');
      await expect(button.locator('small')).toHaveCSS('color',await button.evaluate(el=>getComputedStyle(el).color));
    }
    await expect(filters.locator('[aria-pressed=true] small')).toBeVisible();
  });
