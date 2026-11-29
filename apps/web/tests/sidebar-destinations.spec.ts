import { expect, test } from '@playwright/test';
import { craftFixture } from './helpers/craft-fixture';

for (const collapsed of [false, true]) test(`one Chat destination on management pages, collapsed preference ${collapsed}`, async ({ page }) => {
  await craftFixture(page, 'en', 'light');
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/ui/#/chat/new');
  if (collapsed) await page.locator('.sidebar-collapse').click();
  for (const route of ['models', 'knowledge', 'agents', 'activity', 'settings']) {
    await page.goto(`/ui/#/${route}`);
    const sidebar = page.locator('#workspace-sidebar');
    await expect(sidebar.getByRole('link', { name: 'Chat', exact: true })).toHaveCount(1);
    await expect(sidebar.getByRole('button', { name: 'Chat', exact: true })).toHaveCount(0);
    await expect(sidebar.locator('.rail-brand svg.brand-symbol')).toBeVisible();
    const toggle = page.locator('.topbar').getByRole('button', { name: collapsed ? 'Expand navigation' : 'Collapse navigation' });
    await expect(toggle).toHaveAttribute('aria-controls','workspace-sidebar');
    const box = await toggle.boundingBox();
    expect(box!.height).toBeGreaterThanOrEqual(44);
    expect(box!.width).toBeGreaterThanOrEqual(44);
    expect(box!.y).toBeLessThan(65);
    await sidebar.getByRole('link', { name: 'Chat', exact: true }).click();
    await expect(page.locator('.composer textarea')).toBeVisible();
    await expect(toggle).toBeVisible();
  }
});
