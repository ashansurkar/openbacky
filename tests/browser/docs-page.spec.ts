import {test,expect,type Page} from '@playwright/test';

// The self-hosting guide on openbacky.com/docs/, served from the packaged marketing site:
//   MARKETING_PORT=8276 bun scripts/marketing-preview.ts
const marketing=process.env.MARKETING_URL||'http://127.0.0.1:8276';
test.beforeAll(async()=>{test.skip(!(await fetch(marketing+'/docs/').then(response=>response.ok,()=>false)),'Start the marketing preview first.');});

const phone={width:390,height:844},desktop={width:1440,height:900};
const top=(page:Page,id:string)=>page.locator(`[id="${id}"]`).evaluate(element=>Math.round(element.getBoundingClientRect().top));
const focusedId=(page:Page)=>page.evaluate(()=>document.activeElement?.id||'');

test('a shared link to a section lands below the header and the quick reference names it',async({page})=>{
  await page.setViewportSize(desktop);await page.goto(marketing+'/docs/#configuration');
  await expect.poll(()=>top(page,'configuration')).toBeGreaterThanOrEqual(70);
  expect(await top(page,'configuration')).toBeLessThanOrEqual(130);
  await expect(page.locator('.docs-aside a[aria-current]')).toHaveAttribute('href','#configuration');
  await page.setViewportSize(phone);await page.goto(marketing+'/docs/#required');
  await expect.poll(()=>top(page,'required')).toBeGreaterThanOrEqual(150);
  expect(await top(page,'required')).toBeLessThanOrEqual(200);
  await expect(page.locator('[data-toc-current]')).toHaveText('Configuration');
});

test('the earlier per-page addresses forward to the same place on the single page',async({page})=>{
  await page.goto(marketing+'/docs/install/#2-create-the-env-file');
  await expect(page).toHaveURL(/\/docs\/#2-create-the-env-file$/);
  await expect(page.locator('[id="2-create-the-env-file"]')).toBeInViewport();
  await page.goto(marketing+'/docs/configuration/');
  await expect(page).toHaveURL(/\/docs\/#configuration$/);
});

test('choosing a quick-reference entry with the keyboard moves focus to that section',async({page,browserName})=>{
  await page.setViewportSize(desktop);await page.goto(marketing+'/docs/');
  await page.locator('.docs-aside a[href="#security"]').focus();await page.keyboard.press('Enter');
  await expect.poll(()=>focusedId(page)).toBe('security');
  // Safari moves between links with Option+Tab; plain Tab skips links unless Full Keyboard Access is on.
  await page.keyboard.press(browserName==='webkit'?'Alt+Tab':'Tab');
  expect(await page.evaluate(()=>{const active=document.activeElement!,heading=document.getElementById('security')!;return !!active.closest('.docs-main')&&!!(heading.compareDocumentPosition(active)&Node.DOCUMENT_POSITION_FOLLOWING)})).toBe(true);
  await page.setViewportSize(phone);await page.goto(marketing+'/docs/');
  await page.locator('.docs-toc-mobile summary').click();
  await page.locator('.docs-toc-mobile a[href="#required"]').focus();await page.keyboard.press('Enter');
  await expect.poll(()=>focusedId(page)).toBe('required');
  expect(await page.locator('.docs-toc-mobile').evaluate(element=>(element as HTMLDetailsElement).open)).toBe(false);
  await expect.poll(()=>top(page,'required')).toBeGreaterThanOrEqual(150);
});

test('the wheel scrolls the quick reference when it is taller than the window',async({page},testInfo)=>{
  test.skip(testInfo.project.name==='mobile-webkit','Touch devices have no wheel.');
  await page.setViewportSize({width:1280,height:700});await page.goto(marketing+'/docs/');
  const aside=page.locator('.docs-aside');
  expect(await aside.evaluate(element=>element.scrollHeight>element.clientHeight)).toBe(true);
  await aside.hover();
  const before=await page.evaluate(()=>scrollY);
  await page.mouse.wheel(0,400);
  await expect.poll(()=>aside.evaluate(element=>element.scrollTop)).toBeGreaterThan(100);
  expect(Math.abs(await page.evaluate(()=>scrollY)-before)).toBeLessThan(5);
});

test('copy buttons copy their own block and say so',async({page,browserName,context})=>{
  await page.setViewportSize(desktop);await page.goto(marketing+'/docs/');
  const blocks=page.locator('figure.code');
  expect(await blocks.count()).toBeGreaterThan(5);
  const block=blocks.nth(2),button=block.locator('[data-copy]');
  await expect(button).toBeVisible();
  if(browserName==='chromium')await context.grantPermissions(['clipboard-read','clipboard-write'],{origin:marketing});
  await button.click();
  await expect(button).toContainText('Copied');
  await expect(page.locator('[data-copy-status]')).toHaveText('Copied to the clipboard.');
  if(browserName==='chromium')expect(await page.evaluate(()=>navigator.clipboard.readText())).toBe(await block.locator('pre code').textContent());
});

test('headings are named by their text, and each settings table is a distinct region',async({page})=>{
  await page.goto(marketing+'/docs/');
  for(const name of ['Self-host openBacky','Set up with a coding agent','Overview','Install with Docker Compose','Configuration','Storage and uploads'])
    await expect(page.getByRole('heading',{name,exact:true})).toHaveCount(1);
  const regions=await page.locator('.docs-table').evaluateAll(elements=>elements.map(element=>element.getAttribute('aria-label')));
  expect(new Set(regions).size).toBe(regions.length);
});

test.describe('without JavaScript',()=>{
  test.use({javaScriptEnabled:false});
  test('the guide is complete: no copy buttons, the whole prompt and every section',async({page})=>{
    await page.goto(marketing+'/docs/');
    await expect(page.locator('[data-copy]').first()).toBeHidden();
    expect(await page.locator('figure.prompt pre').evaluate(element=>element.scrollHeight<=element.clientHeight+1)).toBe(true);
    for(const id of ['ai-agent','overview','install','configuration'])await expect(page.locator(`#${id}`)).toHaveCount(1);
  });
});
