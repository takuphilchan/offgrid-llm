import {test,expect} from '@playwright/test';
import {craftFixture} from './helpers/craft-fixture';
import {ar} from '../src/i18n/locales/ar';
import {en} from '../src/i18n/locales/en';

test.use({launchOptions:{ignoreDefaultArgs:['--hide-scrollbars']},deviceScaleFactor:1.5});
for(const theme of ['light','dark']){
test('short '+theme+' drawer scrolls conversations with navigation in place',async({page},info)=>{
 await page.setViewportSize({width:768,height:526});
 await craftFixture(page,'en',theme);
 const titles=['Workshop agenda','Solar project notes','Review the field report','Translate the introduction','Draft a supply list'];
 await page.route('**/v1/sessions',r=>r.fulfill({json:{sessions:Array.from({length:70},(_,i)=>({name:titles[i] || 'Conversation '+i,model_id:'fixture',updated_at:'2026-10-30T00:00:00Z',messages:[]}))}}));
 await page.goto('/ui/#/chat');
 await page.locator('.navigation-trigger').click();
 const drawer=page.locator('.sidebar.open'), history=drawer.locator('.history-list');
 const create=drawer.getByRole('button',{name:'New chat'}), settings=drawer.locator('a[href="#/settings"]');
 await expect(history.locator('.history-row').first()).toBeVisible();
 const header=await create.boundingBox(),footer=await settings.boundingBox();
 const heading=await drawer.locator('.drawer-heading').boundingBox();
 const firstLink=drawer.locator('.primary-nav .nav-link').first();
 expect(header!.y).toBeGreaterThanOrEqual(heading!.y+heading!.height);
 expect(header!.y+header!.height).toBeLessThanOrEqual((await firstLink.boundingBox())!.y+1);
 for(const part of ['svg','span']){
  const action=await create.locator(part).boundingBox(),link=await firstLink.locator(part).boundingBox();
  expect(Math.abs(action!.x-link!.x)).toBeLessThanOrEqual(1);
 }
 expect(footer!.y+footer!.height).toBeLessThanOrEqual(526);
 expect(await drawer.evaluate(el=>el.scrollHeight-el.clientHeight)).toBeLessThanOrEqual(1);
 await history.hover(); await page.mouse.wheel(0,480);
 await expect.poll(()=>history.evaluate(el=>el.scrollTop)).toBeGreaterThan(0);
 expect(await create.boundingBox()).toEqual(header);
 expect(await settings.boundingBox()).toEqual(footer);
 expect(await history.evaluate(el=>getComputedStyle(el,'::-webkit-scrollbar-button').display)).toBe('none');
 await history.evaluate(el=>el.scrollTop=0); await page.mouse.move(500,40);
 await page.screenshot({path:info.outputPath('drawer-'+theme+'.png'),animations:'disabled'});
});
}

test('desktop New chat belongs to the conversation column and survives collapsing the rail',async({page},info)=>{
 await page.setViewportSize({width:1280,height:780});await craftFixture(page,'en','light');
 await page.goto('/ui/#/chat');
 const sidebar=page.locator('#workspace-sidebar'), create=sidebar.getByRole('button',{name:'New chat',exact:true});
 const column=sidebar.locator('.sidebar-detail');
 await expect(column.getByRole('button',{name:'New chat',exact:true})).toBeVisible();
 const heading=await column.locator('.sidebar-heading').boundingBox(), action=await create.boundingBox();
 expect(action!.y).toBeGreaterThanOrEqual(heading!.y+heading!.height);
 expect(action!.x).toBeGreaterThanOrEqual((await column.boundingBox())!.x);
 await page.getByRole('button',{name:'Collapse navigation'}).click();
 await expect(sidebar.locator('.sidebar-rail').getByRole('button',{name:'New chat',exact:true})).toBeVisible();
 await page.getByRole('button',{name:'Expand navigation'}).click();
 await expect(column.getByRole('button',{name:'New chat',exact:true})).toBeVisible();
 await expect(create).toHaveCount(1);
 await create.click();
 await expect(page.locator('.composer textarea')).toHaveValue('');
 await expect(page.locator('.composer textarea')).toBeFocused();
 await expect(page.locator('.work-home')).toBeVisible();
 await page.mouse.move(950,55);
 await page.screenshot({path:info.outputPath('desktop.png'),animations:'disabled'});
});

for (const [locale, theme, width] of [['en','light',1280], ['ar','dark',768], ['ar','dark',390]] as const) {
 test(`Quick actions keeps the Chat search icon across workspace routes at ${width}px`,async({page},info)=>{
  const label=(locale==='ar' ? ar : en).shell.quickActions;
  await craftFixture(page,locale,theme);
  await page.setViewportSize({width,height:800});
  const routes=['chat','knowledge','models','agents/profiles','settings/general','activity/history','activity'];
  const trigger=page.getByRole('button',{name:`${label} (Ctrl K)`,exact:true});
  for(const route of routes) {
   await page.goto('/ui/#/'+route);
   await expect(page.locator('main.workspace')).toHaveAttribute('data-page',route.split('/')[0]);
   await expect(trigger).toBeVisible();
   await expect(trigger,route).toHaveText('',{useInnerText:true});
   await expect(trigger.locator('svg')).toBeVisible();
   await expect(trigger).toHaveAttribute('title',`${label} (Ctrl K)`);
   await expect(trigger).toHaveCSS('background-color','rgba(0, 0, 0, 0)');
   const box=await trigger.boundingBox();
   expect(box!.width).toBe(box!.height);
  }
  await page.locator('.topbar').screenshot({path:info.outputPath('activity-header.png'),animations:'disabled'});
  await trigger.click();
  const palette=page.getByRole('dialog',{name:label,exact:true});
  await expect(palette.getByRole('combobox')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(trigger).toBeFocused();
  await page.keyboard.press('Control+k');
  await expect(palette.getByRole('combobox')).toBeFocused();
 });
}

test('Quick actions starts a draft from Library using the keyboard',async({page})=>{
 await craftFixture(page,'en','light');await page.goto('/ui/#/knowledge');
 await expect(page.locator('.knowledge-workspace')).toBeVisible();
 await page.keyboard.press('Control+k');
 const search=page.getByRole('dialog').getByRole('combobox');
 await expect(search).toBeFocused();
 await expect(search).toHaveAttribute('aria-activedescendant','command-new-chat');
 await expect(page.getByRole('option',{name:'Library',exact:true})).toBeVisible();
 await search.press('Enter');
 await expect(page.getByRole('dialog')).toHaveCount(0);
 await expect(page.locator('.work-home')).toBeVisible();
 await expect(page.locator('.composer textarea')).toBeFocused();
});

for (const [locale, theme] of [['en', 'light'], ['ar', 'dark']]) {
 test(`drawer joins the native title bar at a rounded workspace corner (${locale})`, async ({page}, info) => {
  await page.setViewportSize({width:768, height:526});
  await craftFixture(page, locale, theme);
  await page.goto('/ui/#/chat');
  await page.addStyleTag({content: `:root { --native-chrome-height: 32px; --workspace-viewport: calc(100dvh - 32px); }
    body { padding-block-start: 32px; background: var(--surface-0); }`});
  const trigger = page.locator('.navigation-trigger');
  await expect(page.locator('#workspace-startup')).toHaveCount(0);
  await trigger.focus();
  await expect(trigger).toBeFocused();
  await trigger.press('Enter');
  const drawer = page.locator('.sidebar.open');
  const close = drawer.locator('.sidebar-toggle');
  const scrim = page.locator('.navigation-scrim');
  await expect(close).toBeFocused();
  const drawerBox = (await drawer.boundingBox())!;
  const scrimBox = (await scrim.boundingBox())!;
  expect(scrimBox.y).toBe(drawerBox.y);
  expect(scrimBox.y).toBe(32);
  if (locale === 'ar') expect(scrimBox.x + scrimBox.width).toBe(drawerBox.x);
  else expect(scrimBox.x).toBe(drawerBox.x + drawerBox.width);
  const radius = await page.locator('.workspace').evaluate(el => getComputedStyle(el).borderStartStartRadius);
  expect(parseFloat(radius)).toBeGreaterThan(0);
  expect(await scrim.evaluate(el => getComputedStyle(el, '::before').borderStartStartRadius)).toBe(radius);
  await expect(close).toHaveCSS('outline-style', 'solid');
  await expect(close).toHaveCSS('box-shadow', 'none');
  await expect(close).toHaveCSS('border-top-width', '0px');
  await page.screenshot({path:info.outputPath('corner-' + locale + '.png'), animations:'disabled'});
  await scrim.click({position:{x:locale === 'ar' ? scrimBox.width - 2 : 2, y:2}});
  await expect(trigger).toBeFocused();
  await expect(drawer).toHaveCount(0);
 });
}

test('welcome keyboard navigation goes directly to its actions, even in a short window', async ({page}, info) => {
 await page.setViewportSize({width:768, height:460});
 await craftFixture(page, 'en', 'light');
 await page.route('**/api/v2/system', route => route.fulfill({json:{
  product:'offgrid', workspace_id:'craft', api_version:2, capabilities:['session-files-v1']
 }}));
 const sessions = ['Workshop agenda', 'Class notes', 'Draft proposal'].map(name => ({
  name, updated_at:'2026-11-28T10:30:00Z', messages:[]
 }));
 await page.route('**/v1/sessions', route => route.fulfill({json:{sessions}}));
 await page.goto('/ui/#/chat');
 const welcome = page.locator('.work-home');
 await expect(welcome.getByRole('button',{name:'Add files',exact:true})).toBeVisible();
 await expect(welcome.getByRole('link',{name:'Library',exact:true})).toBeVisible();
 await expect(welcome.locator('.work-home-recent button')).toHaveCount(3);
 const pane = page.locator('.conversation');
 await expect.poll(() => pane.evaluate(el => el.scrollTop)).toBe(0);
 await expect(pane).toHaveCSS('scrollbar-width','none');
 const overflow = () => pane.evaluate(el => el.scrollHeight - el.clientHeight);
 await expect.poll(overflow).toBeLessThanOrEqual(1);
 await page.setViewportSize({width:768, height:526});
 for (const row of await welcome.locator('.work-home-recent button').all()) await expect(row).toBeInViewport({ratio:1});
 await expect.poll(overflow).toBeLessThanOrEqual(1);
 const action = welcome.locator('.work-home-actions :is(button:enabled,a[href])').first();
 await page.locator('.topbar button:visible').last().focus();
 await page.keyboard.press('Tab');
 await expect(action).toBeFocused();
 await expect(action).toHaveCSS('outline-style', 'solid');
 await expect(pane).toHaveCSS('outline-style', 'none');
 await welcome.getByRole('heading', {level:2}).click();
 await expect(action).not.toBeFocused();
 await expect(pane).toHaveCSS('outline-style', 'none');
 await page.screenshot({path:info.outputPath('welcome.png'), animations:'disabled'});
 const library = welcome.locator('a[href="#/knowledge"]');
 await library.focus();
 await library.press('Enter');
 await expect(page.locator('.knowledge-workspace')).toBeVisible();
});

test('Windows high contrast keeps a system focus indicator on a keyboard-scrolled transcript', async ({page}) => {
 await craftFixture(page, 'en', 'light');
 await page.emulateMedia({forcedColors:'active'});
 await page.goto('/ui/#/chat');
 await expect(page.locator('.message.assistant').first()).toBeVisible();
 const pane = page.locator('.conversation');
 await page.keyboard.press('Tab');
 await pane.focus();
 await expect(pane).toBeFocused();
 await expect(pane).toHaveCSS('outline-style', 'solid');
 await expect(pane).toHaveCSS('outline-width', '1px');
 await pane.press('Home');
 await expect.poll(() => pane.evaluate(el => el.scrollTop)).toBe(0);
});
