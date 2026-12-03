import {test,expect,type Page} from '@playwright/test';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';

// Phase 11 colour themes on the static preview: the You page picker is a radio group, a choice
// sets data-theme on <html> at once, survives a reload, updates theme-color and recolours the
// shell header. Harbour is the default and has no attribute.
const file=pathToFileURL(resolve(process.env.VISUAL_PREVIEW_FILE||'.preview/index.html')).href;
const preview=(page:Page,route:string)=>page.goto(file+'?controls=hide#'+route);
const themes={harbour:{shell:'rgb(13, 90, 85)',bg:'#f2f6f5'},cobalt:{shell:'rgb(24, 47, 140)',bg:'#f3f5fa'},coral:{shell:'rgb(27, 34, 48)',bg:'#f6f4f1'},plum:{shell:'rgb(75, 30, 120)',bg:'#f7f4fa'},ink:{shell:'rgb(22, 27, 37)',bg:'#0e1016'}};
const rootTheme=(page:Page)=>page.evaluate(()=>document.documentElement.dataset.theme??null);
const themeColor=(page:Page)=>page.locator('meta[name="theme-color"]').getAttribute('content');
const headerColor=(page:Page)=>page.locator('.shell-header-arch').first().evaluate(element=>getComputedStyle(element).backgroundColor);
const colours=(page:Page)=>page.getByRole('radiogroup',{name:'Colour'});

test.use({serviceWorkers:'block'});
test.describe('colour themes',()=>{
  test.beforeEach(async({page})=>{await page.setViewportSize({width:390,height:844});});

  test('the picker is a labelled radio group with harbour chosen by default',async({page})=>{
    await preview(page,'/you');
    await expect(page.getByRole('heading',{name:'Appearance',level:2})).toBeVisible();
    const group=colours(page);
    await expect(group.getByRole('radio')).toHaveCount(5);
    await expect(group.getByRole('radio',{name:'Harbour teal and apricot'})).toBeChecked();
    await expect(group.getByRole('radio',{name:'Plum and tangerine'})).toHaveAccessibleDescription('Warmer and playful; feels like a family app');
    expect(await rootTheme(page)).toBeNull();
    expect(await headerColor(page)).toBe(themes.harbour.shell);
  });

  test('choosing a theme applies it at once, updates theme-color and the header, and survives a reload',async({page})=>{
    await preview(page,'/you');
    for(const [id,name] of [['cobalt','Cobalt and marigold'],['coral','Ink and coral'],['ink','Dark ink and coral'],['plum','Plum and tangerine']] as const){
      await colours(page).getByText(name,{exact:true}).click();
      await expect(colours(page).getByRole('radio',{name,exact:true})).toBeChecked();
      await expect.poll(()=>rootTheme(page)).toBe(id);
      await expect.poll(()=>themeColor(page)).toBe(themes[id].bg);
      await expect.poll(()=>headerColor(page)).toBe(themes[id].shell);
    }
    await page.reload();
    expect(await rootTheme(page)).toBe('plum');
    await expect(colours(page).getByRole('radio',{name:'Plum and tangerine'})).toBeChecked();
    // A key screen shows the chosen header colour too.
    await preview(page,'/library');
    await expect(page.getByRole('heading',{name:'Photos',level:1})).toBeVisible();
    expect(await headerColor(page)).toBe(themes.plum.shell);
    // Back to harbour removes the attribute and the stored key.
    await preview(page,'/you');
    await colours(page).getByText('Harbour teal and apricot',{exact:true}).click();
    await expect.poll(()=>rootTheme(page)).toBeNull();
    await expect.poll(()=>themeColor(page)).toBe(themes.harbour.bg);
    expect(await page.evaluate(()=>localStorage.getItem('openbacky.theme'))).toBeNull();
  });

  test('arrow keys move the choice like any radio group',async({page})=>{
    await preview(page,'/you');
    const harbour=colours(page).getByRole('radio',{name:'Harbour teal and apricot'});
    await harbour.focus();
    await page.keyboard.press('ArrowDown');
    await expect(colours(page).getByRole('radio',{name:'Cobalt and marigold'})).toBeChecked();
    await expect.poll(()=>rootTheme(page)).toBe('cobalt');
    await page.keyboard.press('ArrowUp');
    await expect(harbour).toBeChecked();
    await expect.poll(()=>rootTheme(page)).toBeNull();
  });

  test('an unknown stored value falls back to harbour',async({page})=>{
    await page.addInitScript(()=>{try{localStorage.setItem('openbacky.theme','midnight');}catch{}});
    await preview(page,'/you');
    expect(await rootTheme(page)).toBeNull();
    await expect(colours(page).getByRole('radio',{name:'Harbour teal and apricot'})).toBeChecked();
  });
});
