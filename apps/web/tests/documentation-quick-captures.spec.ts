import { expect, test } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { craftFixture } from './helpers/craft-fixture';

// Capture the real compact renderer with an isolated desktop bridge fixture.
// No global shortcut registration, native app actions or model inference.
test('capture documentation quick access input and reply', async ({ page }) => {
  test.skip(!process.env.OFFGRID_DOC_CAPTURES, 'Set OFFGRID_DOC_CAPTURES=1 to refresh documentation images.');
  await craftFixture(page, 'en', 'light');
  await page.addInitScript(() => {
    let state = { mode: 'compact', shortcut: 'CommandOrControl+Shift+Space', registered: true };
    const listeners = new Set<(value: typeof state) => void>();
    const change = async (mode: string) => { state = { ...state, mode }; listeners.forEach(callback => callback(state)); return state; };
    Object.assign(window, { electron: {
      isDesktop: true, platform: 'win32', commandWindowProtocol: 1,
      desktopComputerProtocol: 3, desktopPolicyPlacementProtocol: 1,
      getDesktopAccess: async () => ({enabled: false}),
      chooseDesktopPolicy: async () => { throw Error('Documentation capture must not request access'); },
      getSystemTheme: async () => 'light', onThemeChange: () => () => {},
      getCommandWindow: async () => state,
      onCommandWindow: (callback: (value: typeof state) => void) => { listeners.add(callback); return () => { listeners.delete(callback); }; },
      openCommandWindow: () => change('compact'), expandCommandWindow: () => change('full'),
      setCommandLayout: async (layout: string) => { (window as any).documentationLayout = layout; return state; },
    } });
  });
  await page.route('**/api/v2/system', r => r.fulfill({json:{
    product:'offgrid', workspace_id:'craft', capabilities:['session-files-v1','agent-profiles-v1',
      'agent-conversations-v1','conversation-input-admission-v1','conversation-inputs-v1','conversation-computer-policy-v1'],
  }}));
  const model = 'Qwen2.5-7B-Instruct-Q4_K_M';
  const session = { name: 'Workshop packing list', model_id: model,
    updated_at: '2026-11-16T09:00:00Z', messages: [
      { role: 'user', content: 'What should I pack for an offline workshop?' },
      { role: 'assistant', content: '**Pack these three things**\n\n1. A prepared OffGrid USB and a tested laptop.\n2. The handout and a sample document for paired practice.\n3. A charger and the display adapter for the room.' },
    ] };
  await page.route('**/v1/models', r => r.fulfill({ json: { data: [{ id: model, type: 'chat' }] } }));
  await page.route('**/v1/sessions', r => r.fulfill({ json: { sessions: [session] } }));
  await page.route('**/v1/sessions/Workshop%20packing%20list', r => r.fulfill({ json: session }));
  await page.setViewportSize({ width: 720, height: 164 });
  await page.goto('/ui/#/chat/new');
  await expect(page.locator('.app-shell')).toHaveClass(/command-window/);
  const editor = page.locator('.composer textarea');
  await editor.fill('What should I pack for an offline workshop?');
  await expect(editor).toBeInViewport();
  await expect(page.locator('.composer-actions .model-select-trigger')).toBeInViewport();
  const access = page.getByRole('button', {name:'Computer access', exact:true});
  await expect(access).toBeInViewport();
  await expect(access).toHaveText('Approve scoped changes');
  await page.evaluate(() => document.fonts.ready);
  const output = resolve('../../build/documentation-captures');
  mkdirSync(output, { recursive: true });
  await page.screenshot({ path: resolve(output, 'quick-access-input.png'), animations: 'disabled' });
  await page.evaluate(() => window.electron!.expandCommandWindow!());
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.locator('.history-open').filter({ hasText: session.name }).click();
  await expect(page.locator('.message.assistant')).toContainText('Pack these three things');
  await page.evaluate(() => window.electron!.openCommandWindow!());
  await page.setViewportSize({ width: 720, height: 540 });
  await expect(page.locator('#workspace-sidebar')).toBeHidden();
  await expect.poll(() => page.evaluate(() => (window as any).documentationLayout)).toBe('work');
  await page.locator('.conversation').hover();
  await page.mouse.wheel(0, -1000);
  await expect.poll(() => page.locator('.conversation').evaluate(el => el.scrollTop)).toBe(0);
  await page.screenshot({ path: resolve(output, 'quick-access-reply.png'), animations: 'disabled' });
});
