import type { Page } from '@playwright/test';
import type {LocaleCode} from '../../src/i18n';
import {workspaceManagement} from '../../src/i18n/workspace-management';

export async function openWorkspaceHelp(page:Page) {
  const navigation=page.locator('.navigation-trigger');
  await page.locator('.topbar').waitFor({state:'visible'});
  const narrow=await navigation.isVisible();
  if(narrow && await navigation.getAttribute('aria-expanded')!=='true')await navigation.click();
  const help=page.locator('.sidebar-foot .help-trigger');
  await help.click();
  return narrow?navigation:help;
}

export async function openLibraryTool(page:Page, label:string, locale:LocaleCode='en') {
  const trigger=page.getByRole('button',{name:workspaceManagement(locale).manageKnowledge,exact:true});
  await trigger.click();
  const option=page.locator('.knowledge-management-menu:popover-open').getByRole('button',{name:label,exact:true});
  await option.focus();
  await option.press('Enter');
  return trigger;
}

export async function openSettings(page: Page) {
  await page.locator('.sidebar').waitFor({state:'attached'});
  if (await page.evaluate(()=>matchMedia('(max-width:1023px)').matches) && !await page.locator('.sidebar').isVisible()) await page.locator('.navigation-trigger').click();
  await page.locator('.sidebar-foot a[href="#/settings"]').click();
}

export async function chooseSettingsSection(page: Page, section: string) {
  const navigation = page.locator('.settings-navigation');
  await navigation.waitFor();
  const compact = navigation.locator('.settings-section-picker');
  if (await compact.isVisible()) await compact.selectOption(section);
  else await navigation.locator(`button[data-section="${section}"]`).click();
}

export async function changePreferences(page: Page, values: {locale?: string; theme?: string}) {
  const previous = page.url();
  await openSettings(page);
  if (values.locale) await page.locator('#settings-language').selectOption(values.locale);
  if (values.theme) { await chooseSettingsSection(page,'appearance'); await page.locator('#setting-theme button').nth(['system','light','dark'].indexOf(values.theme)).click(); }
  if (!previous.endsWith('#/settings')) await page.goto(previous);
}

// Simulate preference synchronization from another window while recording stays
// mounted. This deliberately does not claim an in-place Settings UI interaction.
export async function syncPreferences(page: Page, values: {locale?: string; theme?: string}) {
  await page.evaluate(values => {
    for (const [name,value] of Object.entries(values)) {
      const key='offgrid.'+name;localStorage.setItem(key,value);
      window.dispatchEvent(new StorageEvent('storage',{key,newValue:value}));
    }
  },values);
}

export async function openActivityArchive(page: Page) {
  const archive = page.locator('.activity-archive');
  await archive.waitFor({state:'visible'});
  if (!await archive.evaluate(el => (el as HTMLDetailsElement).open)) await archive.locator(':scope > summary').click();
}

export async function openWorkDetails(page: Page) {
  const details = page.locator('.conversation-work-details');
  if (!await details.evaluate(el => (el as HTMLDetailsElement).open)) await details.locator(':scope > summary').click();
}

// Simulate returning from CLI or another app: this refreshes data in place.
export async function refreshWorkspace(page: Page) {
  const response=page.waitForResponse(r=>new URL(r.url()).pathname==='/v1/models');
  await page.evaluate(()=>window.dispatchEvent(new Event('focus')));
  await response;
}
