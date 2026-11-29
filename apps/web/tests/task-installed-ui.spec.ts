import {expect, test as base, type Page} from '@playwright/test';

// Refuse writes even if a regression submits an action while opening a review.
const test = base.extend<{readOnly: void}>({
  readOnly: [async ({page, baseURL}, use) => {
    const url = new URL(baseURL!);
    expect(url.protocol).toBe('http:');
    expect(url.hostname).toBe('127.0.0.1');
    if (process.env.OFFGRID_E2E_DISPOSABLE !== '1') expect(url.port).toBe('11611');
    const writes: string[] = [], errors: string[] = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.route(/\/(?:api\/v2|v1)\//, route => {
      if (['GET', 'HEAD'].includes(route.request().method())) return route.continue();
      writes.push(route.request().method() + ' ' + new URL(route.request().url()).pathname);
      return route.abort();
    });
    await page.addInitScript(() => {
      localStorage.setItem('offgrid.locale', 'en');
      localStorage.setItem('offgrid.onboarding.complete', 'true');
    });
    await use();
    expect(writes).toEqual([]);
    expect(errors).toEqual([]);
  }, {auto: true}]
});
test.skip(process.env.OFFGRID_E2E_DISPOSABLE !== '1' && process.env.OFFGRID_TASK_INSTALLED_UI !== '1', 'Requires a disposable service or explicit installed check');

async function openAllWork(page: Page, route: string) {
  const requested = page.waitForResponse(response => {
    const url = new URL(response.url());
    return url.pathname === '/api/v2/work' && url.searchParams.get('bucket') === 'all' && url.searchParams.get('limit') === '20';
  });
  await page.goto('/ui/#/' + route);
  const response = await requested;
  expect(response.ok()).toBe(true);
  return response.json();
}

test('old task bookmarks open Activity and existing work can be inspected', async ({page}, info) => {
  const work = await openAllWork(page, 'agents/new');
  const history = page.locator('.activity-page .work-history');
  await expect(history.getByRole('button', {name: 'All work ' + work.counts.all, exact: true})).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('button', {name: 'Start task', exact: true})).toHaveCount(0);
  await expect(history.locator('.task-history-row')).toHaveCount(work.items.length);
  await page.screenshot({path: info.outputPath('installed-activity-desktop.png')});
  await page.setViewportSize({width:390,height:844});
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({path: info.outputPath('installed-activity-mobile.png')});
  if (work.items.length) {
    const item = work.items[0];
    await history.locator('a.task-list-item').first().click();
    await expect(page).toHaveURL(url => url.hash === '#/activity/task/' + item.id);
    await expect(page.locator('#task-title')).toBeVisible();
    await expect(page.locator('.task-surface')).toContainText(item.title);
  }
});

test('tools, connections and history can be reviewed without altering saved work', async ({page}, info) => {
  await page.goto('/ui/#/agents/tools');
  const panel = page.locator('.connector-panel');
  await expect(page.getByRole('link', {name:'Tools & MCP',exact:true})).toHaveAttribute('aria-current','page');
  await expect(page.locator('.tool-list article').first()).toBeVisible();
  await panel.getByRole('button',{name:'Connect',exact:true}).click();
  await expect(panel.getByRole('form',{name:'Connect',exact:true})).toBeVisible();
  const servers = await page.request.get('/v1/agents/mcp');
  expect(servers.ok()).toBe(true);
  const count = (await servers.json()).servers.length;
  await expect(panel.locator('.connector-remove')).toHaveCount(count);
  if (count) {
    await panel.locator('.connector-remove').first().click();
    await page.getByRole('dialog').getByRole('button',{name:'Cancel',exact:true}).click();
    await expect(panel.locator('.connector-remove')).toHaveCount(count);
  }
  await page.screenshot({path:info.outputPath('installed-connections.png')});
  const work=await openAllWork(page,'activity');
  const history=page.locator('.work-history');
  await expect(history.getByRole('button',{name:'All work '+work.counts.all,exact:true})).toHaveAttribute('aria-pressed','true');
  const review=history.locator('.history-clear-visible');
  if (!work.counts.all && !work.counts.archived) {
    await expect(review).toHaveCount(0);
  } else if (work.archivable_history_count || work.removable_count) {
    await review.click();
    await page.getByRole('dialog').getByRole('button',{name:'Cancel',exact:true}).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
  } else {
    await expect(review).toBeDisabled();
  }
});
