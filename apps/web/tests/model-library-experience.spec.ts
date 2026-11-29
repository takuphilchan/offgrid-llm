import { chooseModel } from './helpers/model-choice';
import { expect, test, type Page } from '@playwright/test';

async function fixture(page: Page, role = 'admin') {
  const state = { searches: [] as string[], mutations: [] as string[], calls: [] as string[] };
  const pkg = (id: string, category: string) => ({ id, name: id, kind: 'package', category, revision: 'r1', provenance: { kind: 'import' }, readiness: {}, package: { installed: true, integrity: 'checked', runtime_compatible: false, issue: 'Matching runtime is unavailable', manifest: { artifacts: [{ size: 4096 }], runtime: { adapter: 'fixture', revision: 'test' }, license: 'MIT' } } });
  await page.addInitScript(() => { localStorage.setItem('offgrid.onboarding.complete', 'true'); localStorage.setItem('offgrid.locale', 'en'); });
  await page.route('**/health', route => route.fulfill({ json: { status: 'healthy' } }));
  await page.route(/\/(?:v1|api\/v2)\//, route => {
    const url = new URL(route.request().url()), path = url.pathname;
    state.calls.push(path);
    if (route.request().method() !== 'GET') state.mutations.push(path);
    if (path === '/v1/search' || (path === '/api/v2/models/catalog' && url.searchParams.has('q'))) state.searches.push(url.searchParams.get('query') ?? url.searchParams.get('q')!);
    const bodies: Record<string, unknown> = {
      '/api/v2/system': { product: 'offgrid', api_version: 2, workspace_id: 'library-fixture', capabilities: [] },
      '/v1/system/config': { require_auth: true }, '/v1/users/me': { authenticated: true, auth_required: true, user: { id: 'reader', username: 'reader', role } },
      '/v1/models': { data: [{ id: 'fixture-chat', type: 'llm', size: 2048 }, { id: 'fixture-embed', type: 'embedding' }, { id: 'must-not-be-chat', type: 'asr' }] },
      '/v1/catalog': { models: [] }, '/v1/models/download/progress': {}, '/api/v2/jobs': [], '/v1/sessions': { sessions: [] },
      '/api/v2/models': { models: [pkg('recognition-fixture', 'speech_recognition'), pkg('synthesis-fixture', 'speech_generation')].filter(item => !url.searchParams.has('category') || item.category === url.searchParams.get('category')) },
      '/api/v2/models/operations': { operations: [] }, '/api/v2/models/packages': { packages: [] },
      '/api/v2/models/catalog': { models: [], repositories: [{ id: 'publisher/speech', size_bytes: 8192 }] },
      '/v1/search': { results: [{ id: 'publisher/chat', name: 'Chat', author: 'publisher' }] },
    };
    return route.fulfill({ json: bodies[path] ?? {} });
  });
  return state;
}

for (const theme of ['light', 'dark']) test(`library location and category stay explicit in ${theme}`, async ({ page }) => {
  const state = await fixture(page);
  await page.addInitScript(theme => localStorage.setItem('offgrid.theme', theme), theme);
  await page.goto('/ui/#/models');
  const location=page.locator('.model-library-navigation [aria-current=page]');
  await expect(location).toHaveText('Installed');
  await page.locator('.model-library-navigation').getByRole('button', { name: 'Discover models', exact: true }).click();
  await expect(location).toHaveText('Discover models');
  await expect(location).toBeFocused();
  await page.locator('.model-category-filter').selectOption({label:'Embeddings'});
  await expect(page.locator('.model-category-filter')).toHaveValue('embeddings');
  await page.locator('.model-library-navigation').getByRole('button', { name: 'Installed', exact: true }).click();
  await expect(location).toHaveText('Installed');
  await expect(location).toBeFocused();
  await expect(page.locator('.model-category-filter')).toHaveValue('embeddings');
  expect(state.mutations).toEqual([]);
});

for(const theme of ['light','dark']) test(`category navigation keeps its active source at narrow and desktop widths in ${theme}`,async({page},info)=>{
  await fixture(page);
  await page.addInitScript(theme=>localStorage.setItem('offgrid.theme',theme),theme);
  await page.goto('/ui/#/models');
  const category=page.getByRole('combobox',{name:'Model category',exact:true});
  const navigation=page.locator('.model-library-navigation');
  for(const width of [390,1160]){
    await page.setViewportSize({width,height:800});
    await navigation.getByRole('button',{name:'Installed',exact:true}).click();
    for(const kind of ['language','embeddings','speech_recognition','speech_generation']){
      await category.selectOption(kind);
      await expect(page.locator('.installed-model-toolbar h2')).toHaveText(/Installed · 1/);
      await expect(page.locator('.installed-model-toolbar input[type=search]')).toBeVisible();
    }
    await category.focus();
    if(width===390)await page.screenshot({path:info.outputPath('category-mobile.png')});
    await navigation.getByRole('button',{name:'Search Hugging Face'}).click();
    await category.selectOption('language');
    await category.selectOption('speech_recognition');
    await expect(navigation.locator('[aria-current=page]')).toHaveText('Search Hugging Face');
    await expect(page.locator('#model-search-title')).toBeVisible();
    await expect(page.locator('.model-search-form input')).toBeVisible();
    expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  }
});

test('all four categories keep Installed local and Discover explicit, with retained independent filters', async ({ page }) => {
  const state = await fixture(page); await page.goto('/ui/#/models');
  for (const [category, name] of [['Language', 'fixture-chat'], ['Embeddings', 'fixture-embed'], ['Speech recognition', 'recognition-fixture'], ['Speech generation', 'synthesis-fixture']]) {
    await page.locator('.model-category-filter').selectOption({label:category});
    await expect(page.locator('.model-library-navigation [aria-current=page]')).toHaveText('Installed');
    const inventory = page.getByRole('region', { name: 'Installed', exact: true });
    await expect(inventory).toContainText(name); await expect(inventory).not.toContainText('must-not-be-chat');
    await expect(page.getByRole('searchbox')).toHaveCount(1);
    await page.getByRole('searchbox').fill('absent');
    await expect(inventory).toContainText('No models match this filter');
    await expect(inventory).not.toContainText('No local models');
    await page.locator('.model-library-navigation').getByRole('button', { name: 'Discover models', exact: true }).click();
    await expect(page.getByText('No catalog models in this category.', { exact: false })).toBeVisible();
    await page.getByRole('button', { name: 'Search Hugging Face', exact: true }).click();
    await expect(page.getByRole('searchbox')).toHaveCount(1);
    await page.getByRole('searchbox').fill(category);
    expect(state.searches).toEqual([]);
    await page.locator('.model-library-navigation').getByRole('button', { name: 'Installed', exact: true }).click();
    await expect(page.getByRole('searchbox')).toHaveValue('absent');
    await page.getByRole('searchbox').fill('');
  }
  await expect(page.locator('.package-card')).toContainText('Matching runtime is unavailable');
  expect(state.mutations).toEqual([]);
});

test('offline native text packages remain visible but cannot masquerade as qualified chat models', async ({ page }) => {
  const state = await fixture(page);
  await page.route('**/api/v2/models?*', route => route.fulfill({ json: { models: [{
    id: 'offline-mlx', revision: 'r1', name: 'Offline MLX', kind: 'package', category: 'language',
    engine: 'mlx', format: 'mlx_safetensors', backend: 'metal', provenance: { kind: 'local_untrusted' },
    readiness: { installed: true, integrity: 'checked', runtime_ready: false, smoke_tested: false, qualified: false, issue: 'runtime_unavailable' },
    package: { installed: true, integrity: 'checked', runtime_compatible: false, smoke_tested: false, qualified: false,
      manifest: { context_length: 4096, artifacts: [{ size: 4096 }], runtime: { adapter: 'mlx-lm', revision: 'pinned' }, license: 'MIT' } }
  }] } }));
  await page.goto('/ui/#/models');
  const card = page.locator('.package-card').filter({ hasText: 'Offline MLX' });
  await expect(card).toContainText('mlx_safetensors');
  await card.getByText('Provider status').click();
  await expect(card).toContainText('Runtime ready');
  await expect(card).toContainText('Qualified');
  await expect(card.getByRole('button', { name: /select/i })).toHaveCount(0);
  expect(state.mutations).toEqual([]);
});

test('navigation keeps the reviewed intent without online re-search and supports keyboard', async ({ page }) => {
  const state = await fixture(page); await page.goto('/ui/#/models');
  await page.locator('.model-category-filter').selectOption({label:'Speech recognition'});
  await page.getByRole('button',{name:'Discover models',exact:true}).focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('.model-library-navigation [aria-current=page]')).toBeFocused();
  await page.getByRole('button', { name: 'Search Hugging Face', exact: true }).click();
  await page.getByRole('searchbox').fill('speech'); await page.getByRole('button', { name: 'Search', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'publisher/speech', exact: true })).toBeVisible();
  await page.locator('.sidebar a[href="#/chat"]').click(); await page.locator('.sidebar a[href="#/settings"]').click(); await page.getByRole('button',{name:'Models & responses',exact:true}).click(); await page.locator('.settings-group a[href="#/models"]').click();
  await expect(page.getByRole('searchbox')).toHaveValue('speech');
  await expect(page.getByRole('heading', { name: 'publisher/speech', exact: true })).toBeVisible();
  expect(state.searches).toEqual(['speech']); expect(state.mutations).toEqual([]);
});

test('non-administrators cannot initiate discovery transfers or package administration', async ({ page }) => {
  const state = await fixture(page, 'user'); await page.goto('/ui/#/models');
  await page.getByRole('button', { name: 'Model actions: fixture-chat', exact: true }).click();
  await expect(page.getByRole('region', { name: 'Model actions: fixture-chat', exact: true }).getByRole('button', { name: 'Delete', exact: true })).toBeDisabled();
  await page.keyboard.press('Escape');
  await page.locator('.model-library-navigation').getByRole('button', { name: 'Discover models', exact: true }).click();
  await page.getByRole('button', { name: 'Search Hugging Face', exact: true }).click();
  await expect(page.getByText('Administrator access required', { exact: true })).toBeVisible();
  await page.locator('.model-category-filter').selectOption({label:'Speech generation'});
  await page.getByRole('button', { name: 'Search Hugging Face', exact: true }).click();
  await page.getByRole('searchbox').fill('voice');
  await expect(page.getByRole('button', { name: 'Search', exact: true })).toBeDisabled();
  expect(state.calls).not.toContain('/api/v2/models/operations');
  expect(state.mutations).toEqual([]);
});

test('curated legacy review keeps focus and downloads only after the explicit decision', async ({ page }) => {
  const state = await fixture(page);
  await page.route('**/v1/catalog', route => route.fulfill({ json: { models: [{ id: 'review-chat', name: 'Review chat', type: 'llm', repo: 'publisher/chat', file: 'model.Q4.gguf', size_bytes: 4096, license: 'MIT' }] } }));
  await page.goto('/ui/#/models'); await page.locator('.model-library-navigation').getByRole('button', { name: 'Discover models', exact: true }).click();
  const card = page.locator('article').filter({ has: page.getByRole('heading', { name: 'Review chat', exact: true }) });
  const review = card.getByRole('button', { name: 'Review download', exact: true });
  const height = (await card.boundingBox())!.height;
  await review.focus(); await page.keyboard.press('Enter');
  const dialog = card.getByRole('dialog');
  await expect(dialog.getByRole('button', { name: 'Close', exact: true })).toBeFocused();
  expect((await card.boundingBox())!.height).toBe(height);
  await page.keyboard.press('Escape');
  await expect(review).toBeFocused(); await expect(dialog).toBeHidden();
  await review.click(); await dialog.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(review).toBeFocused(); await expect(dialog).toBeHidden();
  await review.click(); await page.mouse.click(2,2);
  await expect(dialog).toBeHidden(); expect(state.mutations).toEqual([]);
  await review.click();
  await expect(card).toContainText('disk-space preflight'); expect(state.mutations).toEqual([]);
  await expect(card.getByRole('link', { name: 'Model card and license' })).toHaveAttribute('href', 'https://huggingface.co/publisher/chat');
  await card.getByRole('button', { name: 'Download', exact: true }).dblclick();
  expect(state.mutations.filter(path => path === '/v1/models/download')).toHaveLength(1);
});

test('a review with insufficient space stays dismissible and permits no transfer', async ({page}) => {
  const state = await fixture(page);
  await page.route('**/api/v2/system',route=>route.fulfill({json:{product:'offgrid',api_version:2,capabilities:['gguf-storage-estimate-v1']}}));
  await page.route('**/v1/catalog',route=>route.fulfill({json:{models:[{id:'small',name:'Small chat',type:'llm',repo:'publisher/chat',file:'chat.gguf',size_bytes:4096}]}}));
  await page.route('**/v1/models/download/estimate?*',route=>route.fulfill({json:{total_bytes:4096,required_free_bytes:4096,available_bytes:128,revision:'123456789abcdef'}}));
  await page.goto('/ui/#/models');
  await page.locator('.model-library-navigation').getByRole('button',{name:'Discover models',exact:true}).click();
  const review=page.getByRole('button',{name:'Review download',exact:true});
  await review.click();
  const dialog=page.getByRole('dialog');
  await expect(dialog).toContainText('128 B');
  await expect(dialog.getByRole('status')).toContainText('Free up');
  await expect(dialog).not.toContainText('Unpinned revision');
  await expect(dialog).not.toContainText('vision projector');
  await dialog.locator('.review-source summary').click();
  await expect(dialog.locator('.review-source code')).toHaveText('123456789abcdef');
  await expect(dialog.getByRole('button',{name:'Download',exact:true})).toBeDisabled();
  await page.keyboard.press('Escape');
  await expect(review).toBeFocused();expect(state.mutations).toEqual([]);
});

test('Download accepts the first click while checking storage and respects dismissal and a shortfall', async ({page}) => {
  const state = await fixture(page);
  await page.route('**/api/v2/system', r => r.fulfill({json:{product:'offgrid',api_version:2,capabilities:['gguf-storage-estimate-v1']}}));
  await page.route('**/v1/catalog', r => r.fulfill({json:{models:[{id:'review-chat',name:'Review chat',type:'llm',repo:'publisher/chat',file:'chat.gguf',size_bytes:4096}]}}));
  let complete!: (available: number) => void;
  await page.route('**/v1/models/download/estimate?*', async route => {
    const available = await new Promise<number>(resolve => { complete = resolve; });
    await route.fulfill({json:{total_bytes:4096,required_free_bytes:4096,available_bytes:available,revision:'a'.repeat(40)}});
  });
  await page.goto('/ui/#/models/discover');
  const dialog = page.getByRole('dialog');
  const button = dialog.getByRole('button', {name:'Download',exact:true});
  const transfers = () => state.mutations.filter(path => path === '/v1/models/download');
  for (const outcome of ['dismiss', 'shortfall', 'start']) {
    const estimate = page.waitForRequest('**/v1/models/download/estimate?*');
    await page.getByRole('button', {name:'Review download',exact:true}).click();
    await estimate;
    await expect(button).toBeEnabled();
    await button.click();
    await expect(button).toBeDisabled();
    expect(transfers()).toHaveLength(0);
    if (outcome === 'dismiss') await page.keyboard.press('Escape');
    complete(outcome === 'shortfall' ? 8 : 4096);
    if (outcome === 'shortfall') {
      await expect(dialog.getByRole('status')).toContainText('Free up');
      await expect(button).toBeDisabled();
      await page.keyboard.press('Escape');
    }
    await expect(dialog).toBeHidden();
  }
  await expect.poll(transfers).toHaveLength(1);
});

test('failed download review retries the space check without starting a transfer',async({page})=>{
  const state=await fixture(page);
  await page.route('**/api/v2/system',r=>r.fulfill({json:{product:'offgrid',api_version:2,capabilities:['gguf-bundles-v1','gguf-storage-estimate-v1']}}));
  await page.route('**/v1/catalog',r=>r.fulfill({json:{models:[{id:'vision',name:'Vision chat',type:'llm',repo:'publisher/vision',file:'v.gguf',size_bytes:1024}]}}));
  let attempts=0;
  await page.route('**/v1/models/download/estimate?*',r=>++attempts===1?r.fulfill({status:503,json:{error:'Cannot read model drive'}}):r.fulfill({json:{total_bytes:3072,required_free_bytes:2048,available_bytes:8192,revision:'a'.repeat(40),includes_projector:true}}));
  await page.goto('/ui/#/models/discover');
  await page.getByRole('button',{name:'Review download',exact:true}).click();
  const dialog=page.getByRole('dialog');
  await expect(dialog.getByRole('alert')).toBeVisible();
  await expect(dialog.getByRole('button',{name:'Download',exact:true})).toBeDisabled();
  await dialog.getByRole('button',{name:'Try again'}).click();
  await expect(dialog).toContainText('Includes the vision projector.');
  await expect(dialog.getByRole('button',{name:'Download',exact:true})).toBeEnabled();
  expect(attempts).toBe(2);expect(state.mutations).toEqual([]);
});

test('curated package alternatives resolve the selected identity in place, never transfer on review', async ({ page }) => {
  const state = await fixture(page);
  const manifest = (id: string) => ({ id, name: id, revision: 'r1', license: 'MIT', artifacts: [] });
  await page.route('**/api/v2/models/catalog?*', route => route.fulfill({ json: { models: [{ id: 'voice-collection', name: 'Voice collection', category: 'speech_generation', description: 'Two reviewed profiles', license: 'MIT', variants: ['small', 'large'].map((id, i) => ({ id, name: id, size_bytes: (i + 1) * 4096, provenance: { repository: 'publisher/voice' }, target: { kind: 'package', package: manifest(id) } })) }], repositories: [] } }));
  const resolutions: string[] = [];
  await page.route('**/api/v2/models/resolve', route => {
    const id = route.request().postDataJSON().catalog_id; resolutions.push(id);
    return route.fulfill({ json: { id: `resolution-${id}`, preflight: { transfer_bytes: id === 'small' ? 4096 : 8192, required_free_bytes: 16384, warnings: ['Fixture runtime unavailable'] }, resolution: { manifest: manifest(id), provenance: { repository: 'publisher/voice', revision: 'r1' } } } });
  });
  await page.goto('/ui/#/models'); await page.locator('.model-library-navigation').getByRole('button', { name: 'Discover models', exact: true }).click();
  await page.locator('.model-category-filter').selectOption({label:'Speech generation'});
  const card = page.locator('article').filter({ has: page.getByRole('heading', { name: 'Voice collection', exact: true }) });
  await card.getByRole('button', { name: 'Review download' }).click();
  expect(resolutions).toEqual([]); await expect(card.getByRole('button', { name: 'Download', exact: true })).toHaveCount(0);
  await chooseModel(card, 'Model variant', 'large');
  await expect(card.locator('.package-download-details')).toContainText('8 KB');
  await expect(card).toContainText('Required free space'); expect(resolutions).toEqual(['large']); expect(state.mutations).toEqual([]);
  await chooseModel(card, 'Model variant', 'small');
  await expect(card.locator('.package-download-details')).toContainText('4 KB');
  expect(resolutions).toEqual(['large', 'small']); expect(state.mutations).toEqual([]);
  for (const width of [320, 390]) {
    await page.setViewportSize({ width, height: 600 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  }
});

test('failed operations retain the exact model and safe recovery across library and route changes', async ({ page }) => {
  const state = await fixture(page);
  let failRead = false;
  const operation = { id: 'operation-fixture', request_id: 'once', state: 'interrupted', bytes_done: 2048, bytes_total: 8192, retained_bytes: 2048, artifacts: [], message: 'Fixture: transfer was interrupted', provenance: { repository: 'publisher/speech', revision: 'pinned' }, target: { kind: 'package', package: { id: 'recognition-fixture', revision: 'r1', name: 'Recognition download', capabilities: ['transcription'] } } };
  await page.route('**/api/v2/models/operations', route => failRead ? route.fulfill({ status: 503, json: { error: 'Operation status offline' } }) : route.fulfill({ json: { operations: [operation] } }));
  await page.goto('/ui/#/models'); await page.locator('.model-category-filter').selectOption({label:'Speech recognition'});
  const card = page.locator('[data-operation-id="operation-fixture"]');
  await expect(card).toContainText('recognition-fixture · r1');
  await expect(card.getByRole('status')).toContainText('Interrupted');
  await expect(card.getByRole('button', { name: 'Resume', exact: true })).toBeEnabled();
  await page.locator('.model-library-navigation').getByRole('button', { name: 'Discover models', exact: true }).click();
  await expect(card).toBeVisible();
  await page.locator('.sidebar a[href="#/chat"]').click(); await page.locator('.sidebar a[href="#/settings"]').click(); await page.getByRole('button',{name:'Models & responses',exact:true}).click(); await page.locator('.settings-group a[href="#/models"]').click();
  await expect(card).toContainText('Retained data: 2 KB'); expect(state.mutations).toEqual([]);
  failRead = true;
  await page.locator('.model-library-navigation').getByRole('button', { name: 'Installed', exact: true }).click();
  await refreshWorkspace(page);
  await expect(page.getByRole('alert')).toContainText('Operation status offline');
  await expect(page.getByRole('region', { name: 'Installed', exact: true })).toContainText('Matching runtime is unavailable');
  await expect(card).toContainText('Fixture: transfer was interrupted');
  expect(state.mutations).toEqual([]);
});

test('model actions are compact rows and deletion still requires confirmation', async ({page}, info) => {
  const state = await fixture(page);
  await page.goto('/ui/#/models');
  const trigger = page.getByRole('button',{name:'Model actions: fixture-chat',exact:true});
  await trigger.click();
  const menu = page.getByRole('region',{name:'Model actions: fixture-chat',exact:true});
  await expect(menu).toHaveCSS('opacity','1');
  expect((await menu.boundingBox())!.width).toBeLessThanOrEqual(240);
  expect((await menu.boundingBox())!.height).toBeLessThan(110);
  const verify=menu.getByRole('button',{name:'Verify',exact:true});
  await expect(verify).toHaveCSS('justify-content','flex-start');
  await expect(verify).toHaveCSS('background-color','rgba(0, 0, 0, 0)');
  await page.screenshot({path:info.outputPath('model-actions.png')});
  await page.keyboard.press('Escape'); await expect(trigger).toBeFocused();
  await trigger.click(); await menu.getByRole('button',{name:'Delete',exact:true}).click();
  await expect(menu).toBeHidden(); await expect(page.getByRole('dialog')).toBeVisible();
  expect(state.mutations).toEqual([]);
  await page.getByRole('dialog').getByRole('button',{name:'Cancel',exact:true}).click();
  expect(state.mutations).toEqual([]);
});

test('legacy verification remains attached to its model after navigating away and back', async ({ page }) => {
  await fixture(page); let checks = 0;
  await page.route('**/v1/models/verify?*', route => {
    checks++;
    return route.fulfill({ json: { verified: true, file_name: 'fixture-chat', message: 'Fixture integrity evidence', sha256: 'a'.repeat(64) } });
  });
  await page.goto('/ui/#/models'); await page.getByRole('button', { name: 'Model actions: fixture-chat', exact: true }).click(); await page.getByRole('button', { name: 'Verify', exact: true }).click();
  await expect(page.locator('.installed-model')).toContainText('Fixture integrity evidence');
  await page.locator('.model-library-navigation').getByRole('button', { name: 'Discover models', exact: true }).click();
  await expect(page.getByText('Fixture integrity evidence')).toHaveCount(0);
  await page.locator('.sidebar a[href="#/chat"]').click(); await page.locator('.sidebar a[href="#/settings"]').click(); await page.getByRole('button',{name:'Models & responses',exact:true}).click(); await page.locator('.settings-group a[href="#/models"]').click();
  await page.locator('.model-library-navigation').getByRole('button', { name: 'Installed', exact: true }).click();
  await expect(page.locator('.installed-model')).toContainText('Fixture integrity evidence'); expect(checks).toBe(1);
});
import { refreshWorkspace } from './helpers/workspace-actions';

for (const theme of ['light', 'dark']) test(`model library separates view and category navigation in ${theme}`, async ({ page }, info) => {
  const state = await fixture(page);
  await page.addInitScript(theme => localStorage.setItem('offgrid.theme', theme), theme);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/ui/#/models');
  await expect(page.locator('.installed-model')).toBeVisible();
  const categories = await page.locator('.model-category-filter').boundingBox();
  const panel = await page.locator('#model-library-panel').boundingBox();
  expect(categories!.y + categories!.height).toBeLessThanOrEqual(panel!.y);
  await page.screenshot({ path: info.outputPath(`models-installed-${theme}.png`) });
  await page.locator('.model-category-filter').selectOption({label:'Speech recognition'});
  await expect(page.locator('.installed-package-list')).toContainText('Matching runtime is unavailable');
  await page.screenshot({ path: info.outputPath(`models-speech-${theme}.png`) });
  await page.setViewportSize({ width: 390, height: 740 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await expect(page.locator('.model-category-filter')).toBeInViewport();
  await page.screenshot({ path: info.outputPath(`models-mobile-${theme}.png`), fullPage: true });
  expect(state.mutations).toEqual([]);
});
