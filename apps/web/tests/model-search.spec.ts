import { chooseModel } from './helpers/model-choice';
import { expect, test } from '@playwright/test';

test('model discovery is explicit, offers large quantizations, and downloads only the chosen file', async ({ page }) => {
  let searches = 0, fileQueries = 0, downloads = 0;
  await page.addInitScript(() => localStorage.setItem('offgrid.onboarding.complete', 'true'));
  await page.route('**/api/v2/system', route => route.fulfill({json:{product:'offgrid',version:'test',api_version:2,workspace_id:'legacy-model-search',capabilities:[]}}));
  await page.route('**/health', route => route.fulfill({ json: { status: 'healthy' } }));
  await page.route('**/v1/users/me', route => route.fulfill({ json: { authenticated: false, user: null } }));
  await page.route('**/v1/models', route => route.fulfill({ json: { data: [] } }));
  await page.route('**/v1/catalog', route => route.fulfill({ json: { models: [] } }));
  await page.route('**/v1/models/download/progress', route => route.fulfill({ json: {} }));
  await page.route('**/v1/search?*', route => {
    searches++;
    expect(new URL(route.request().url()).searchParams.get('query')).toBe('large model');
    return route.fulfill({ json: { total: 1, results: [{ id: 'owner/large-GGUF', author: 'owner', name: 'large-GGUF', downloads: 5, likes: 1 }] } });
  });
  await page.route('**/v1/search/files?*', route => {
    fileQueries++;
    expect(new URL(route.request().url()).searchParams.get('repo')).toBe('owner/large-GGUF');
    return route.fulfill({ json: { repo: 'owner/large-GGUF', files: [
      { id: 'model-q4-aaa', file: 'nested/model.Q4_K_M.gguf', quant: 'Q4_K_M', size_bytes: 40 * 1024 ** 3, supported: true },
      { id: 'model-q8-bbb', file: 'nested/model.Q8_0.gguf', quant: 'Q8_0', size_bytes: 80 * 1024 ** 3, supported: true },
      { id: 'model-split-ccc', file: 'model-00001-of-00002.gguf', quant: 'Q8_0', size_bytes: 1024, supported: false, reason: 'split_weights' }
    ] } });
  });
  await page.route('**/v1/models/download', async route => {
    downloads++;
    expect(route.request().postDataJSON()).toMatchObject({ model_id: 'model-q8-bbb', repository: 'owner/large-GGUF', file_name: 'nested/model.Q8_0.gguf' });
    await new Promise(resolve => setTimeout(resolve, 300));
    await route.fulfill({ json: { success: true, file_name: 'model-q8-bbb.gguf' } });
  });
  await page.goto('/ui/#/models');
  await page.locator('.model-library-navigation').getByRole('button', { name: 'Discover models', exact: true }).click();
  await page.getByRole('button', { name: 'Search Hugging Face', exact: true }).click();
  const search = page.getByRole('region', { name: 'Find more models' });
  await expect(search).toBeVisible();
  expect(searches).toBe(0);
  await search.getByRole('searchbox').fill('large model');
  expect(searches).toBe(0);
  await search.getByRole('button', { name: 'Search', exact: true }).click();
  await expect(search.getByRole('heading', { name: 'owner/large-GGUF' })).toBeVisible();
  expect(fileQueries).toBe(0);
  await search.getByRole('button', { name: 'Review download' }).click();
  await expect(search.getByRole('radio', { checked:true })).toHaveValue('model-q4-aaa');
  await expect(search.getByRole('radio', { name: /80.0 GB/ })).toHaveCount(1);
  await expect(search.getByRole('radio', { name: /model-00001/ })).toBeDisabled();
  await chooseModel(search, 'GGUF file / quantization', 'model-q8-bbb');
  expect(downloads).toBe(0);
  await expect(search.locator('.review-facts')).toContainText('80.0 GB');
  await expect(search.locator('.legacy-download-review')).toContainText('disk-space preflight');
  await expect(search.locator('.review-source')).not.toContainText('Unpinned revision');
  await search.getByRole('button', { name: 'Download', exact: true }).dblclick();
  await expect.poll(() => downloads).toBe(1);
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  // Recover from an upstream error: no false "no results" success state.
  await page.route('**/v1/search?*', route => route.fulfill({ status: 502, json: { error: 'Unavailable' } }));
  await search.getByRole('button', { name: 'Search', exact: true }).click();
  await expect(search.getByRole('alert')).toContainText('unavailable');
  await expect(search.getByText('No matching public GGUF repositories. Try a different name.')).toHaveCount(0);
});

test('complete-model services expose explicit repair without silently downloading companions', async ({ page }) => {
  let downloads = 0;
  await page.addInitScript(() => localStorage.setItem('offgrid.onboarding.complete', 'true'));
  await page.route('**/health', route => route.fulfill({ json: { status: 'healthy' } }));
  await page.route('**/v1/users/me', route => route.fulfill({ json: { authenticated: false, user: null } }));
  await page.route('**/api/v2/system', route => route.fulfill({ json: { product: 'offgrid', api_version: 2, capabilities: ['gguf-bundles-v1'] } }));
  await page.route('**/v1/models', route => route.fulfill({ json: { data: [{ id: 'nemotron-fixture', object: 'model', type: 'llm' }] } }));
  await page.route('**/v1/catalog', route => route.fulfill({ json: { models: [] } }));
  await page.route('**/v1/models/download/progress', route => route.fulfill({ json: {} }));
  await page.route('**/v1/search?*', route => route.fulfill({ json: { results: [{ id: 'fixture/vision', name: 'vision' }] } }));
  await page.route('**/v1/search/files?*', route => route.fulfill({ json: { files: [{ id: 'nemotron-fixture', file: 'Nemotron-UD-Q4_K_XL.gguf', size_bytes: 5060482240, quant: 'Q4_K_XL', supported: true }] } }));
  await page.route('**/v1/models/download', route => {
    downloads++;
    expect(route.request().postDataJSON()).toMatchObject({ repository: 'fixture/vision', model_id: 'nemotron-fixture', file_name: 'Nemotron-UD-Q4_K_XL.gguf' });
    return route.fulfill({ json: { success: true } });
  });
  await page.goto('/ui/#/models');
  await page.locator('.model-library-navigation').getByRole('button', { name: 'Discover models', exact: true }).click();
  await page.getByRole('button', { name: 'Search Hugging Face', exact: true }).click();
  const search = page.getByRole('region', { name: 'Find more models' });
  await search.getByRole('searchbox').fill('vision');
  await search.getByRole('button', { name: 'Search', exact: true }).click();
  await search.getByRole('button', { name: 'Review download' }).click();
  await expect(search.getByText('Disk space isn’t checked by this service.')).toBeVisible();
  await expect(search.locator('.legacy-download-review')).not.toContainText('Includes the vision projector.');
  await expect(search.getByRole('button', { name: 'Check and repair files' })).toBeVisible();
  expect(downloads).toBe(0);
  await search.getByRole('button', { name: 'Check and repair files' }).click();
  await expect.poll(() => downloads).toBe(1);
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});
