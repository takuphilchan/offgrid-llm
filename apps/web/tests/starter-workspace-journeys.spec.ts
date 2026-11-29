import {expect, test} from '@playwright/test';
import {mkdirSync} from 'node:fs';
import {resolve} from 'node:path';
import {craftFixture} from './helpers/craft-fixture';

test('home offers the local file picker without starting a session or upload', async ({page})=>{
  const state=await craftFixture(page,'en','light');
  await page.route('**/api/v2/system',route=>route.fulfill({json:{product:'offgrid',workspace_id:'craft',capabilities:['session-files-v1']}}));
  await page.goto('/ui/#/home');
  const home=page.locator('.work-home-actions');
  const chooser=page.waitForEvent('filechooser');
  await home.getByRole('button',{name:'Add files',exact:true}).click();
  expect(await (await chooser).element().getAttribute('data-attachment')).toBe('files');
  await expect(page.locator('.composer textarea')).toHaveValue('');
  expect(state.writes).toEqual([]);
});

test('installed models work offline and a discovery error stays in discovery', async ({page})=>{
  await craftFixture(page,'en','dark');
  let reads=0;
  await page.route('**/v1/catalog',route=>{reads++;return route.fulfill({status:503,json:{error:{message:'Catalog offline'}}});});
  await page.goto('/ui/#/models');
  await expect(page.locator('.installed-model').first()).toBeVisible();
  expect(reads).toBe(0);
  await page.locator('#model-view-discover').click();
  await expect(page.locator('.model-section [role=alert]')).toContainText('Catalog offline');
  await page.locator('#model-view-installed').click();
  await expect(page.locator('.installed-model').first()).toBeVisible();
  await expect(page.getByText('Catalog offline',{exact:false})).toHaveCount(0);
  expect(reads).toBe(1);
});

test('offline model identity uses measured family metadata and bundled artwork', async ({page,baseURL}) => {
  await craftFixture(page,'en','light');
  await page.route('**/v1/models', route => route.fulfill({json:{data:[
    {id:'Field-Assistant',type:'llm',architecture:'qwen35'},
    {id:'Qwen-Lookalike',type:'llm'},
  ]}}));
  const external: string[] = [];
  page.on('request', request => {if (new URL(request.url()).origin !== new URL(baseURL!).origin) external.push(request.url());});
  await page.goto('/ui/#/models');
  const family = page.locator('.installed-model').filter({hasText:'Field'});
  await expect(family.locator('.model-mark')).toHaveAttribute('title','Qwen');
  await expect(page.locator('.installed-model').filter({hasText:'Lookalike'}).locator('.model-mark')).toHaveAttribute('src','./brands/model.svg');
  await expect(page.locator('.model-library-navigation :is(img,svg)')).toHaveCount(0);
  await expect.poll(() => family.locator('.model-mark').evaluate(el => (el as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
  await page.locator('#model-view-search').click();
  await expect(page.locator('.model-search-source img')).toHaveAttribute('title','Hugging Face');
  await expect.poll(() => page.locator('img.model-mark').evaluateAll(images => images.every(el =>
    el instanceof HTMLImageElement && el.complete && el.naturalWidth > 0 && new URL(el.src).origin === location.origin
  ))).toBe(true);
  expect(external).toEqual([]);
});

test('returning to Models shows current residency without a preparation request', async ({page}) => {
  await craftFixture(page,'en','light');
  let loaded = false;
  const prepares: string[] = [];
  page.on('request', request => {if (new URL(request.url()).pathname === '/v1/inference/prepare') prepares.push(request.url());});
  await page.route('**/v1/models', route => route.fulfill({json:{data:[{id:'Field-Assistant',type:'llm',loaded}]}}));
  await page.goto('/ui/#/models');
  const card=page.locator('.installed-model').filter({hasText:'Field'});
  await expect(card).toContainText('Runtime unchecked');
  await page.getByRole('link',{name:'Chat',exact:true}).first().click();
  await expect(page.locator('.composer textarea')).toBeVisible();
  loaded = true;
  await page.getByRole('link',{name:'Models',exact:true}).first().click();
  await expect(card).toContainText('Loaded');
  expect(prepares).toEqual([]);
});

test('global search cannot take focus from a document dialog and a held shortcut opens once', async ({page})=>{
  await craftFixture(page,'en','light');
  await page.goto('/ui/#/knowledge');
  await page.getByRole('button',{name:'View source',exact:true}).first().click();
  const source = page.locator('dialog.document-source-dialog:modal');
  await expect(source.getByRole('alert')).toBeVisible();
  await page.keyboard.press('Control+k');
  await expect(page.locator('.command-palette')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(page.getByRole('main').getByRole('heading', {name:'Library', exact:true})).toBeVisible();
  await page.keyboard.press('Control+k');
  await expect(page.locator('.command-palette')).toBeVisible();
  await page.evaluate(()=>window.dispatchEvent(new KeyboardEvent('keydown',{key:'k',ctrlKey:true,repeat:true})));
  await expect(page.locator('.command-palette input')).toBeFocused();
});

test('Library keeps its empty state visible throughout a background refresh', async ({page}) => {
  const state = await craftFixture(page, 'en', 'light');
  state.mode = 'empty';
  await page.goto('/ui/#/knowledge');
  const empty = page.getByRole('heading', {name:'Add your first document'});
  await expect(empty).toBeVisible();
  let release!: () => void;
  const pending = new Promise<void>(resolve => { release = resolve; });
  await page.route('**/v1/documents', async route => {
    await pending;
    await route.fulfill({json:{documents:[]}});
  });
  const requested = page.waitForRequest(request => new URL(request.url()).pathname === '/v1/documents');
  await page.evaluate(() => window.dispatchEvent(new CustomEvent('offgrid:refresh-workspace', {detail:[]})));
  await requested;
  try {
    await expect(empty).toBeVisible();
    await expect(page.locator('.skeleton-card')).toHaveCount(0);
  } finally {
    release();
  }
});

test('Activity schedules follow reload and browser history without creating work', async ({page}) => {
  const state = await craftFixture(page, 'en', 'light');
  await page.goto('/ui/#/activity');
  const schedules = page.getByRole('button', {name:'Schedules', exact:true});
  await schedules.click();
  await expect(page).toHaveURL(/#\/activity\/schedules$/);
  await page.reload();
  await expect(schedules).toHaveAttribute('aria-pressed','true');
  await page.goBack();
  await expect(page.getByRole('button',{name:'Work', exact:true})).toHaveAttribute('aria-pressed','true');
  expect(state.writes).toEqual([]);
});

test('returning to the Settings root restores General and Appearance ignores unrelated failures', async({page})=>{
  await craftFixture(page,'en','light');
  let diagnosticReads=0;
  await page.route('**/v1/rag/status',route=>{diagnosticReads++;return route.fulfill({status:503,json:{error:{message:'Library unavailable'}}});});
  await page.goto('/ui/#/settings');
  await page.locator('[data-section=appearance]').click();
  await expect(page.locator('[data-section=appearance]')).toHaveAttribute('aria-current','page');
  await expect(page.locator('.settings-content')).not.toContainText('Library unavailable');
  expect(diagnosticReads).toBe(0);
  await page.goBack();
  await expect(page.locator('[data-section=general]')).toHaveAttribute('aria-current','page');
});

for(const view of [{locale:'en',theme:'light',width:1280,height:800},{locale:'ar',theme:'dark',width:360,height:640}])
  test('workspace journey at '+view.width,async({page})=>{
    const state=await craftFixture(page,view.locale,view.theme);
    await page.route('**/api/v2/system', route => route.fulfill({json:{product:'offgrid', workspace_id:'craft', capabilities:['session-files-v1','task-first-agents-v2','agent-profiles-v1']}}));
    await page.route('**/api/v2/inference-endpoints', route => route.fulfill({status:404,json:{error:'Not found'}}));
    await page.setViewportSize({width:view.width,height:view.height});
    const errors:string[]=[];
    page.on('pageerror',e=>errors.push(e.message));
    const dir=resolve('../../build/ui-craft',process.env.OFFGRID_JOURNEY_CAPTURE || 'kit-workspace-journeys',view.locale);
    mkdirSync(dir,{recursive:true});
    const destinations=[
      ['home','.work-home'],['models','.installed-model'],['knowledge','.knowledge-documents article'],
      ['activity','.task-list-item'],['agents/profiles','.profile-list-item'],['settings/appearance','.settings-content']
    ];
    for(const [route,selector] of destinations){
      await page.goto('/ui/#/'+route);
      await expect(page.locator(selector).first()).toBeVisible();
      await expect(page.locator('#workspace-startup')).toHaveCount(0);
      await page.evaluate(()=>document.fonts.ready);
      expect(await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth)).toBeLessThanOrEqual(1);
      await page.screenshot({path:resolve(dir,route.replace('/','-')+'.png'),animations:'disabled'});
    }
    expect(errors).toEqual([]);
    expect(state.writes).toEqual([]);
  });

test.describe('touch navigation', () => {
  test.use({hasTouch: true});
  for (const width of [360, 1368]) {
    test('essential actions have independent touch targets at ' + width, async ({page}) => {
      await craftFixture(page, 'en', 'light');
      await page.setViewportSize({width, height: width === 360 ? 640 : 912});
      await page.goto('/ui/#/home');
      await expect(page.locator('.work-home')).toBeVisible();
      await expect(page.locator('#workspace-startup')).toHaveCount(0);

      async function checkTarget(selector: string) {
        const target = page.locator(selector).first();
        await expect(target).toBeVisible();
        await target.scrollIntoViewIfNeeded();
        const bounds = await target.boundingBox();
        expect.soft(Math.round(bounds!.height), selector + ' height').toBeGreaterThanOrEqual(44);
        expect.soft(Math.round(bounds!.width), selector + ' width').toBeGreaterThanOrEqual(44);
        const reachable = await target.evaluate(el => {
          const {left, right, top, bottom, width, height} = el.getBoundingClientRect();
          const x = left + width / 2, y = top + height / 2;
          return [[x,y],[left+5,y],[right-5,y],[x,top+5],[x,bottom-5]]
            .every(([px,py]) => el.contains(document.elementFromPoint(px,py)));
        });
        expect.soft(reachable, selector + ' unobstructed touch area').toBe(true);
      }

      if (width < 1024) await checkTarget('.navigation-trigger');
      if(width>=1024) await checkTarget('.sidebar-foot .help-trigger');
      await checkTarget('.topbar .command-trigger');
      await checkTarget('.work-home-actions a');
      await checkTarget('.composer .model-select-trigger');
      await page.goto('/ui/#/knowledge');
      await checkTarget('.knowledge-documents article .resource-actions > button:not(:disabled)');
      await checkTarget('.knowledge-documents article .utility-popover > button');
      await page.goto('/ui/#/activity');
      await checkTarget('.work-state-filters button');
      await expect(page.locator('html')).toHaveJSProperty('scrollWidth', width);
    });
  }
});

test('Schedules pauses the task list and Work resumes with its search intact', async ({page}) => {
  await craftFixture(page, 'en', 'light');
  await page.clock.install();
  let jobReads = 0;
  page.on('request', request => {
    if (new URL(request.url()).pathname === '/api/v2/jobs') jobReads++;
  });
  await page.goto('/ui/#/activity');
  const search = page.getByRole('searchbox', {name:'Search task history'});
  await expect(page.locator('.task-list-item')).toBeVisible();
  await search.fill('briefing');
  await page.getByRole('button', {name:'Schedules', exact:true}).click();
  await expect(page.locator('.agent-schedules')).toBeVisible();
  const readsBefore = jobReads;
  await page.evaluate(async () => {
    const pending: Promise<unknown>[] = [];
    window.dispatchEvent(new CustomEvent('offgrid:refresh-workspace', {detail: pending}));
    await Promise.all(pending);
  });
  await page.clock.runFor(5500);
  expect(jobReads).toBe(readsBefore);
  await page.getByRole('button', {name:'Work', exact:true}).click();
  await expect(search).toHaveValue('briefing');
  await expect.poll(() => jobReads).toBeGreaterThan(readsBefore);
});

test('paged Activity does no hidden list reads while Schedules is open', async ({page}) => {
  await craftFixture(page, 'en', 'light');
  await page.route('**/api/v2/system', route => route.fulfill({json:{
    product:'offgrid', workspace_id:'craft', capabilities:['task-first-agents-v2','work-summary-v1']
  }}));
  const queries: string[] = [];
  await page.route('**/api/v2/work?*', route => {
    const params = new URL(route.request().url()).searchParams;
    if (params.get('bucket') === 'attention' && params.get('limit') === '20') queries.push(params.get('query') ?? params.get('q') ?? '');
    return route.fulfill({json:{
      counts:{all:1,attention:1,running:0,history:0,archived:0}, removable_count:0, has_more:false, scope:'actor_jobs',
      items:[{id:'run-'+'a'.repeat(32),title:'Demo briefing',status:'uncertain',created_at:'2026-10-26T00:00:00Z',deletable:false}]
    }});
  });
  await page.goto('/ui/#/activity/schedules');
  await expect(page.locator('.agent-schedules')).toBeVisible();
  expect(queries).toEqual([]);
  await page.getByRole('button', {name:'Work', exact:true}).click();
  const search = page.getByRole('searchbox', {name:'Search task history'});
  await search.fill('briefing');
  await expect.poll(() => queries.at(-1)).toBe('briefing');
  await expect(page.locator('.task-list-item')).toContainText('Demo briefing');
  await page.getByRole('button', {name:'Schedules', exact:true}).click();
  await expect(page.locator('.agent-schedules')).toBeVisible();
  await expect(search).toBeHidden();
  const readsBefore = queries.length;
  await page.evaluate(async () => {
    const pending: Promise<unknown>[] = [];
    window.dispatchEvent(new CustomEvent('offgrid:refresh-workspace', {detail: pending}));
    await Promise.all(pending);
  });
  expect(queries).toHaveLength(readsBefore);
  await page.getByRole('button', {name:'Work', exact:true}).click();
  await expect(search).toHaveValue('briefing');
  await expect.poll(() => queries.length).toBeGreaterThan(readsBefore);
});
