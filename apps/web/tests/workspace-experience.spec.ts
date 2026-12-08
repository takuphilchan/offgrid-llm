import {languageRegistry} from '../src/i18n/language';
import {workspaceShell} from '../src/i18n/workspace-shell';
import { chooseSettingsSection, openSettings } from './helpers/workspace-actions';
import { expect, test, type Page } from '@playwright/test';

const now = '2026-09-15T12:00:00Z';

async function mockWorkspace(page: Page, hasChatModel: boolean) {
  await page.addInitScript(() => {
    try { if (!localStorage.getItem('offgrid.locale')) localStorage.setItem('offgrid.locale', 'en'); } catch { /* Storage-denial fixture. */ }
  });
  await page.route('**/health', route => route.fulfill({ contentType: 'application/json', body: '{"status":"healthy"}' }));
  await page.route('**/api/v2/system', route => route.fulfill({ json: { product: 'offgrid', version: 'test', revision: 'test-revision', workspace_id: 'experience-fixture', api_version: 2, ui_build_id: 'a'.repeat(64), capabilities: ['sessions-v1', 'chat-streaming-v1', 'durable-agent-runs-v1', 'task-first-agents-v2'] } }));
  await page.route(/\/(?:v1\/|api\/v2\/(?:computer\/|jobs(?:\/|$)))/, route => {
    const path = new URL(route.request().url()).pathname;
    const model = { id: 'workspace-test-model', type: 'chat', context_window: 8192 };
    const user = { role: 'user', content: 'Say hello', timestamp: now };
    const assistant = { role: 'assistant', content: ['## Hello from OffGrid', '', '- Private', '- Local', '', '| Mode | State |', '| --- | --- |', '| Inference | Ready |', '', '```go', 'fmt.Println("offgrid")', '```', '', '![Remote diagram](https://example.com/tracker.png)'].join('\n'), timestamp: now };
    let body: unknown = {};
    let status = 200;
    if (path === '/v1/models') body = { data: hasChatModel ? [model] : [] };
    else if (path === '/v1/users/me') body = { user: null, authenticated: false, guest: true };
    else if (path === '/v1/sessions' && route.request().method() === 'GET') body = { sessions: [] };
    else if (path === '/v1/sessions' && route.request().method() === 'POST') {
      const request = route.request().postDataJSON() as { name: string; model_id: string };
      body = { name: request.name, model_id: request.model_id, messages: [], created_at: now, updated_at: now };
      status = 201;
    } else if (/^\/v1\/sessions\/[^/]+\/generate$/.test(path)) {
      const sessionName = decodeURIComponent(path.split('/')[3]);
      body = { type: 'done', session: { name: sessionName, model_id: model.id, messages: [user, assistant], created_at: now, updated_at: now }, message: assistant };
      return route.fulfill({ contentType: 'text/event-stream', body: `data: ${JSON.stringify(body)}\n\n` });
    } else if (path === '/v1/catalog') body = { models: [] };
    else if (path === '/v1/models/download/progress') body = {};
    else if (path === '/v1/system/config') body = { version: 'test', inference_slots: 1 };
    else if (path === '/v1/rag/status') body = { enabled: false };
    else if (path === '/api/v2/computer/status') body = { available: false, emergency_stop: false, active_sessions: 0 };
    return route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
  });
}

test('model guidance distinguishes local files, online discovery and document search without starting work', async ({ page }) => {
  await mockWorkspace(page, true);
  await page.addInitScript(() => localStorage.setItem('offgrid.onboarding.complete', 'true'));
  const mutations: string[] = [];
  page.on('request', request => { if (request.method() !== 'GET') mutations.push(request.url()); });
  await page.goto('/ui/#/models');
  await expect(page.getByText(/Language models write replies/)).toBeVisible();
  await page.locator('.model-category-filter').selectOption({label:'Embeddings'});
  await expect(page.getByText(/They do not write chat replies/)).toBeVisible();
  await page.locator('.model-library-navigation').getByRole('button', { name: 'Discover models', exact: true }).click();
  await expect(page.getByText(/Discovery uses the internet/)).toBeVisible();
  await page.locator('.model-library-navigation').getByRole('button', { name: 'Installed', exact: true }).click();
  await expect(page.getByText(/Discovery uses the internet/)).toHaveCount(0);
  expect(mutations).toEqual([]);
});

test('language is directly discoverable in Settings and preserves the selected locale', async ({ page }) => {
  await mockWorkspace(page, true);
  await page.addInitScript(() => localStorage.setItem('offgrid.onboarding.complete', 'true'));
  await page.goto('/ui/#/settings');
  const language = page.locator('#settings-language');
  await expect(language).toHaveAccessibleName('Language');
  await expect(language.locator('option')).toHaveCount(Object.keys(languageRegistry).length);
  for (const locale of ['en','fr','es','de','ar','sw','sn','nd','zu']) {
    await language.selectOption(locale);
    await expect(page.locator('.workspace-options')).toHaveCount(0);
    await expect(page.locator('html')).toHaveAttribute('lang',locale);
  }
  await language.selectOption('ar');
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  await page.reload();
  await expect(language).toHaveValue('ar');
  await expect(page.locator('html')).toHaveAttribute('lang', 'ar');
});

test('browser chrome uses the monochrome workspace identity', async ({ page }) => {
  await mockWorkspace(page, false);
  await page.goto('/ui/');
  await expect(page.locator('link[rel="icon"]')).toHaveAttribute('href', '/ui/app-mark.svg');
  await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute('content', /#(?:101011|f7f7f6)/);

  await page.goto('/ui/app-mark.svg');
  const mark = page.locator('svg .mark path').first();
  await page.emulateMedia({ colorScheme: 'light' });
  await expect(mark).toHaveCSS('stroke', 'rgb(32, 33, 36)');
  await page.emulateMedia({ colorScheme: 'dark' });
  await expect(mark).toHaveCSS('stroke', 'rgb(245, 245, 244)');
});

test('first-run stays pending while a chat model is not available', async ({ page }) => {
  await mockWorkspace(page, false);
  await page.goto('/ui/#/chat');
  await expect(page.getByRole('region', { name: 'Your AI workspace' })).toBeVisible();
  await page.getByRole('region', { name: 'Your AI workspace' }).getByRole('button', { name: 'Choose a chat model' }).click();
  await expect(page).toHaveURL(/#\/models\/discover$/);
  expect(await page.evaluate(() => localStorage.getItem('offgrid.onboarding.complete'))).toBeNull();
  await expect(page.getByText('Download a chat model to begin working.').first()).toBeVisible();
});

test('IME confirmation does not accidentally submit a chat turn', async ({ page }) => {
  await mockWorkspace(page, true);
  await page.addInitScript(() => localStorage.setItem('offgrid.onboarding.complete', 'true'));
  await page.goto('/ui/#/chat');
  const composer = page.locator('.composer textarea');
  await composer.fill('日本語の入力');
  let submissions = 0;
  page.on('request', request => { if (request.method() === 'POST') submissions++; });
  await composer.dispatchEvent('keydown', { key: 'Enter', code: 'Enter', isComposing: true });
  await expect(composer).toHaveValue('日本語の入力');
  await composer.dispatchEvent('keydown', { key: 'Enter', code: 'Enter', keyCode: 229 });
  await expect(composer).toHaveValue('日本語の入力');
  expect(submissions).toBe(0);
  await composer.press('Shift+Enter');
  expect(submissions).toBe(0);
  await composer.press('Enter');
  await expect(page.locator('.message.assistant')).toBeVisible();
  // Playwright may deliver the request event just after the streamed response
  // has updated the DOM. Wait for the observable network boundary instead of
  // making this IME regression test depend on event-loop ordering.
  await expect.poll(() => submissions).toBe(2); // create conversation, submit turn
});

test('denied browser storage does not blank the workspace or discard its draft', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await mockWorkspace(page, true);
  // Keep initialization in one script so storage is seeded before it is denied.
  await page.addInitScript(() => {
    localStorage.setItem('offgrid.onboarding.complete', 'true');
    for (const method of ['getItem', 'setItem', 'removeItem']) {
      Object.defineProperty(Storage.prototype, method, { configurable: true, value() { throw new DOMException('Storage is disabled', 'SecurityError'); } });
    }
  });
  await page.goto('/ui/#/chat');
  await page.getByRole('button', { name: 'Start your first chat' }).click();
  const composer = page.locator('.composer textarea');
  await composer.fill('Keep this unsent text');
  await expect(page.locator('.chat-workspace [role="alert"]')).toBeVisible();
  await openSettings(page);
  await chooseSettingsSection(page,'appearance');
  await page.getByRole('button', { name: 'Light', exact: true }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  await page.locator('.sidebar').getByRole('link', { name: 'Chat', exact: true }).click();
  await expect(composer).toHaveValue('Keep this unsent text');
  expect(errors).toEqual([]);
});

test('first-run completes only after a returned assistant message', async ({ page }) => {
  await mockWorkspace(page, true);
  await page.goto('/ui/#/chat');
  await page.getByRole('button', { name: 'Start your first chat' }).click();
  expect(await page.evaluate(() => localStorage.getItem('offgrid.onboarding.complete'))).toBeNull();
  const composer = page.locator('.composer textarea');
  await composer.fill('First line\nSecond line\nThird line');
  expect((await composer.boundingBox())?.height ?? 0).toBeGreaterThan(50);
  await composer.fill('Say hello');
  await page.getByRole('button', { name: 'Send', exact: true }).click();
  await expect(page.locator('.message.assistant').getByRole('heading', { name: 'Hello from OffGrid' })).toBeVisible();
  await expect(page.locator('.message.assistant table')).toBeVisible();
  await expect(page.locator('.message.assistant pre code')).toContainText('fmt.Println("offgrid")');
  await expect(page.locator('.message.assistant .code-language')).toHaveText('go');
  await page.evaluate(() => {
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async (value: string) => { (window as unknown as { copiedSource: string }).copiedSource = value; } } });
  });
  await page.locator('.message.assistant .code-block > button').click();
  expect(await page.evaluate(() => (window as unknown as { copiedSource: string }).copiedSource)).toBe('fmt.Println("offgrid")');
  await expect(page.locator('.message.assistant img')).toHaveCount(0);
  await expect(page.locator('.message.assistant .blocked-image')).toContainText('Remote diagram');
  await page.getByRole('button', { name: 'Copy response' }).click();
  await expect(page.getByRole('button', { name: 'Copied' }).first()).toBeVisible();
  await expect.poll(() => page.evaluate(() => localStorage.getItem('offgrid.onboarding.complete'))).toBe('true');
  if (process.env.OFFGRID_VISUAL_CAPTURE) await page.screenshot({ path: test.info().outputPath('chat.png') });
});

test('appearance choice survives reload and changes the whole shell', async ({ page }) => {
  await mockWorkspace(page, false);
  await page.addInitScript(() => localStorage.setItem('offgrid.onboarding.complete', 'true'));
  await page.goto('/ui/#/settings');
  await chooseSettingsSection(page,'appearance');
  await page.getByRole('button', { name: 'Light', exact: true }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  await expect(page.locator('.sidebar')).toHaveCSS('background-color', 'rgb(247, 247, 246)');
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  await chooseSettingsSection(page,'appearance');
  await page.getByRole('button', { name: 'Dark', exact: true }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  if (process.env.OFFGRID_VISUAL_CAPTURE) await page.screenshot({ path: test.info().outputPath('settings.png') });
});

test('desktop diagnostics distinguish a compatible external service from an upgraded desktop', async ({ page }) => {
  await mockWorkspace(page, false);
  await page.addInitScript(() => {
    localStorage.setItem('offgrid.onboarding.complete', 'true');
    window.electron = {
      isDesktop:true, platform:'win32',
      getPaths:async()=>{throw Error('external workspace');},
      getBackendInfo:async()=>({state:'ready',url:location.origin,desktopVersion:'0.4.15',version:'0.4.14',managedByDesktop:false,compatibilityBasis:'reviewed-legacy',bridgeProtocol:1}),
      getSystemTheme:async()=> 'light', onThemeChange:()=>()=>{}
    } as unknown as NonNullable<Window['electron']>;
  });
  await page.goto('/ui/#/settings');
  await chooseSettingsSection(page,'advanced');
  await page.getByText('Diagnostics', {exact:true}).click();
  await expect(page.getByText('Reviewed legacy build · 1', {exact:true})).toBeVisible();
  await expect(page.getByText('Separately managed service', {exact:true})).toBeVisible();
  await expect(page.locator('.desktop-local-paths')).toHaveCount(0);
  await expect(page.locator('.settings-page').getByText('0.4.15', {exact:true})).toBeVisible();
});

test('southern African languages are selectable and persistent', async ({ page }) => {
  await mockWorkspace(page, false);
  await page.addInitScript(() => localStorage.setItem('offgrid.onboarding.complete', 'true'));
  await page.goto('/ui/#/settings');

  const language = page.locator('#settings-language');
  await expect(language.locator('option')).toHaveCount(Object.keys(languageRegistry).length);

  await language.selectOption('sn');
  await expect(page.locator('html')).toHaveAttribute('lang', 'sn');
  await expect(page.locator('#settings-language')).toHaveValue('sn');

  await page.locator('#settings-language').selectOption('nd');
  await expect(page.locator('html')).toHaveAttribute('lang', 'nd');
  await expect(page.locator('#settings-language')).toHaveValue('nd');

  await page.locator('#settings-language').selectOption('zu');
  await expect(page.locator('html')).toHaveAttribute('lang', 'zu');
  await page.locator('#settings-language').selectOption('de');
  await expect(page.locator('html')).toHaveAttribute('lang', 'de');
  await expect.poll(() => page.evaluate(() => localStorage.getItem('offgrid.locale'))).toBe('de');
  await page.reload();
  await chooseSettingsSection(page,'general');
  await expect(page.locator('#settings-language')).toHaveValue('de');
  await expect(page.locator('html')).toHaveAttribute('lang', 'de');
});

test('conversation history remains accessible at narrow desktop width', async ({ page }) => {
  await mockWorkspace(page, true);
  await page.addInitScript(() => localStorage.setItem('offgrid.onboarding.complete', 'true'));
  await page.setViewportSize({ width: 800, height: 700 });
  await page.goto('/ui/#/chat');
  await page.getByRole('button', { name: 'Primary navigation' }).click();
  await expect(page.locator('.conversation-history')).toBeVisible();
  await page.locator('.sidebar-toggle').click();
  await expect(page.locator('.conversation-history')).toBeHidden();
});

test('command palette navigates and applies appearance with the keyboard', async ({ page }) => {
  const errors: string[] = [];
  page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
  await mockWorkspace(page, true);
  await page.addInitScript(() => localStorage.setItem('offgrid.onboarding.complete', 'true'));
  await page.goto('/ui/#/chat');
  await expect(page.locator('.composer textarea')).toBeEnabled();
  await expect(page.locator('#workspace-startup')).toHaveCount(0);
  await page.keyboard.press('Control+K');
  const palette = page.getByRole('dialog', { name: 'Quick actions' });
  await expect(palette).toBeVisible();
  await expect(palette.getByRole('group', { name: 'System', exact: true })).toHaveCount(1);
  const search = palette.getByRole('combobox', { name: 'Search pages and actions…' });
  await expect(search).toHaveCSS('outline-style', 'none');
  await expect(search).toHaveCSS('box-shadow', 'none');
  await search.fill('models');
  if (process.env.OFFGRID_VISUAL_CAPTURE) await page.screenshot({ path: test.info().outputPath('command-palette.png') });
  await search.press('Enter');
  await expect(page).toHaveURL(/#\/models$/);

  await page.keyboard.press('Control+K');
  await search.fill('dark');
  await search.press('Enter');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  expect(errors.filter(message => message.includes('same key'))).toEqual([]);
});
