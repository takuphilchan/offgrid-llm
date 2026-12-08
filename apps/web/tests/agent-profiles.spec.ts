import {refreshWorkspace} from './helpers/workspace-actions';
import { expect, test, type Page } from '@playwright/test';
import type { AgentProfile, AgentProfileSettings } from '../src/api/client';
import { executionPolicyText } from '../src/i18n/execution-workspace';
import { agentPurpose } from '../src/i18n/agent-purpose';
import { agentProfilesText } from '../src/i18n/agent-profiles';
import type { LocaleCode } from '../src/i18n';

const model = 'installed-local-model';
const profile = (id: string, settings: Partial<AgentProfileSettings> = {}, revision = 1): AgentProfile => ({
  id, actor: 'local', workspace: 'profile-test', revision, digest: 'fixture-digest', archived: false, created_at: '2026-10-13T00:00:00Z',
  settings: { name: id, model, instructions: 'Answer accurately.', max_iterations: 10, ...settings },
});

async function fixture(page: Page, initial = [profile('Researcher')], locale: LocaleCode = 'en') {
  await page.addInitScript(locale => {
    localStorage.setItem('offgrid.locale', locale); localStorage.setItem('offgrid.onboarding.complete', 'true');
  }, locale);
  let profiles = structuredClone(initial), conflict = false, supported = true, blocked = false, deleteConflict = false;
  const mutations: { path: string; body: any }[] = [];
  await page.route('**/health', route => route.fulfill({ json: { status: 'healthy' } }));
  await page.route(/\/(?:api\/v2|v1)\//, async route => {
    const request = route.request(), url = new URL(request.url()), path = url.pathname;
    let data: unknown = {};
    if (path === '/api/v2/system') data = { product: 'offgrid', api_version: 2, version: 'fixture', workspace_id: 'profile-test', capabilities: supported ? ['task-first-agents-v2', 'durable-agent-events-v2', 'agent-profiles-v1', 'agent-profile-deletion-v1'] : [] };
    else if (path === '/v1/system/config') data = { version: 'fixture', require_auth: false };
    else if (path === '/v1/users/me') data = { user: null, authenticated: false, guest: true };
    else if (path === '/v1/models') data = { data: [{ id: model, type: 'chat', context_window: 8192 }] };
    else if (path === '/v1/documents') data = { documents: [{ id: 'doc-one', name: 'Design notes' }] };
    else if (path === '/v1/rag/status') data = { enabled: true };
    else if (path === '/v1/sessions') data = { sessions: [] };
    else if (path === '/api/v2/jobs' || path === '/v1/agents/tasks') data = [];
    else if (path === '/api/v2/computer/sessions') data = { sessions: [] };
    else if (path === '/api/v2/agent-profiles/resources') data = { computer_permitted: true, connection_scope: 'workspace-admin', tools: {
      read_docs: { name: 'read_docs', namespace: 'mcp', source: 'docs-connection', revision: 'schema-1', location: 'remote', kind: 'read', risk: 'low', description: 'Search approved documentation.' },
    } };
    else if (path.startsWith('/api/v2/agent-profiles')) {
      const [, tail = ''] = path.split('/api/v2/agent-profiles'), [, encodedID, action] = tail.split('/'), id = decodeURIComponent(encodedID ?? '');
      if (request.method() === 'GET') {
        const selected = profiles.find(item => item.id === id);
        if (!id) data = { profiles: profiles.filter(item => !item.archived || url.searchParams.get('archived')==='true') };
        else if (!selected) return route.fulfill({ status: 404, json: { error: 'Profile not found' } });
        else if (action === 'deletion') data = {revision:selected.revision,jobs:2,memory:1,blocked_jobs:blocked?1:0,dependencies:0,token:'a'.repeat(64)};
        else if (action === 'effective') data = { profile: selected, ready: selected.settings.model === model, capabilities: {}, issues: selected.settings.model === model ? [] : [{kind:'model',reference:selected.settings.model,code:'model_unavailable',message:'Select an installed model.'}] };
        else data = selected;
      } else {
        const body = request.postDataJSON(); mutations.push({ path, body });
        if (conflict && request.method() === 'PUT') return route.fulfill({ status: 409, json: { error: { message: 'Revision conflict' } } });
        if(request.method()==='DELETE') { if(deleteConflict)return route.fulfill({status:409,json:{error:{message:'Review changed'}}}); profiles=profiles.filter(item=>item.id!==id);data={id,deleted:true}; }
        else if (action === 'archive') { profiles = profiles.map(item => item.id === id ? { ...item, archived: true } : item); data = { id, archived: true }; }
        else { const saved = profile(id || `created-${mutations.length}`, body.settings, id ? body.expected_revision + 1 : 1); profiles = [saved, ...profiles.filter(item => item.id !== saved.id)]; data = saved; }
      }
    }
    return route.fulfill({ json: data });
  });
  return { mutations, conflict: () => { conflict = true; }, get: () => profiles, withdraw:()=>{supported=false;}, blockDeletion:()=>{blocked=true;}, failDeletion:()=>{deleteConflict=true;} };
}

test('permanent deletion reviews archived profile work and sends the confirmed snapshot once',async({page})=>{
 const archived={...profile('Old writer'),archived:true},f=await fixture(page,[archived]);await page.goto('/ui/#/agents/profiles');
 await page.locator('.profile-archive-filter input').check();await page.getByRole('button',{name:/Old writer/}).click();
 await page.locator('.profile-delete-action').click();const dialog=page.getByRole('dialog');
 await expect(dialog).toContainText('2');await expect(dialog).toContainText('1');expect(f.mutations).toHaveLength(0);
 await dialog.getByRole('button',{name:'Confirm delete',exact:true}).click();await expect(dialog).toHaveCount(0);
 expect(f.mutations).toEqual([{path:'/api/v2/agent-profiles/Old%20writer',body:{expected_revision:1,review_token:'a'.repeat(64)}}]);
 await expect(page.locator('.profile-list-item')).toHaveCount(0);
});

test('profile deletion blocks active work without deleting anything',async({page})=>{
 const f=await fixture(page);f.blockDeletion();await page.goto('/ui/#/agents/profiles');await page.getByRole('button',{name:/Researcher/}).click();await page.locator('.profile-delete-action').click();
 const dialog=page.getByRole('dialog');await expect(dialog.getByRole('button',{name:'Confirm delete',exact:true})).toHaveCount(0);await expect(dialog.getByRole('status')).toContainText('1');expect(f.mutations).toHaveLength(0);
 await dialog.getByRole('button',{name:'Cancel',exact:true}).click();
});

test('profile deletion conflict requires a fresh review and never replays the request',async({page})=>{
 const f=await fixture(page);f.failDeletion();await page.goto('/ui/#/agents/profiles');await page.getByRole('button',{name:/Researcher/}).click();await page.locator('.profile-delete-action').click();
 const dialog=page.getByRole('dialog');await expect(dialog.getByRole('button',{name:'Confirm delete',exact:true})).toBeEnabled();
 await dialog.getByRole('button',{name:'Confirm delete',exact:true}).click();await expect(dialog.getByRole('alert')).toBeVisible();
 await expect(dialog.getByRole('button',{name:'Confirm delete',exact:true})).toHaveCount(0);expect(f.mutations).toHaveLength(1);
 await dialog.getByRole('button',{name:'Refresh',exact:true}).click();await expect(dialog.getByRole('button',{name:'Confirm delete',exact:true})).toBeEnabled();expect(f.mutations).toHaveLength(1);
 await dialog.getByRole('button',{name:'Cancel',exact:true}).click();expect(f.get()).toHaveLength(1);
});

test('archived delegates remain removable but cannot be selected again', async ({page}) => {
  const f = await fixture(page, [profile('Coordinator', {delegates:['Old helper']}), {...profile('Old helper'), archived:true}, profile('Active helper')]);
  await page.goto('/ui/#/agents/profiles');
  await page.locator('.profile-archive-filter input').check();
  await expect(page.getByRole('button', {name:/Old helper/})).toContainText('Archived');
  await page.getByRole('button', {name:/Coordinator/}).click();
  const editor = page.locator('.profile-editor');
  const old = editor.getByRole('checkbox', {name:/Old helper/});
  await expect(old).toBeChecked();
  await expect(old).toHaveAccessibleName(`Old helper ${agentProfilesText.en.unavailable}`);
  await old.click();
  await expect(old).toHaveCount(0);
  await editor.getByRole('checkbox', {name:'Active helper',exact:true}).check();
  await editor.getByRole('button', {name:'Save agent',exact:true}).click();
  await expect.poll(() => f.mutations.length).toBe(1);
  expect(f.mutations[0].body.settings.delegates).toEqual(['Active helper']);
  await page.getByRole('button', {name:/Old helper/}).click();
  await expect(editor.getByRole('button', {name:'Save agent',exact:true})).toBeDisabled();
  await expect(editor.getByRole('textbox', {name:'Instructions',exact:true})).toBeDisabled();
});

for (const [locale, theme, width] of [['en','light',1440],['en','dark',1440],['ar','dark',390]] as const) {
  test(`profile editor hierarchy and keyboard examples ${locale} ${theme} ${width}`, async ({page}, info) => {
    const f = await fixture(page, undefined, locale);
    await page.addInitScript(theme => localStorage.setItem('offgrid.theme', theme), theme);
    await page.setViewportSize({width, height:960});
    await page.goto('/ui/#/agents/profiles');
    await page.getByRole('button', {name:agentProfilesText[locale].create, exact:true}).click();
    const editor=page.locator('.profile-editor');
    const checkbox=page.locator('.profile-archive-filter input');
    if (width < 600) await expect(checkbox).toBeHidden();
    else expect((await checkbox.boundingBox())!.width).toBeLessThanOrEqual(24);
    expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
    await expect(editor.locator('.profile-primary-actions')).toBeVisible();
    await expect(editor.locator('.profile-resource-settings')).not.toHaveAttribute('open');
    await page.screenshot({path:info.outputPath('new-agent.png'),fullPage:true});
    await page.emulateMedia({reducedMotion:'reduce'});
    const example=editor.locator('.agent-example').first();
    // Shared motion policy uses a near-zero duration to preserve transition events.
    await expect.poll(() => example.evaluate(node => parseFloat(getComputedStyle(node).transitionDuration))).toBeLessThanOrEqual(0.001);
    await example.focus();
    await page.keyboard.press('Enter');
    const instructions=editor.getByRole('textbox',{name:agentProfilesText[locale].instructions,exact:true});
    await expect(instructions).toBeFocused();
    await expect(instructions).toHaveValue(agentPurpose[locale].options[0][1]);
    expect(f.mutations).toEqual([]);
  });
}

test('profile execution ceilings are explicit configuration and do not grant a host',async({page})=>{
  const f=await fixture(page);await page.goto('/ui/#/agents/profiles');await page.getByRole('button',{name:/Researcher/}).click();
  const advanced=page.locator('.profile-advanced');await advanced.locator(':scope > summary').click();
  const selector=advanced.getByRole('checkbox',{name:executionPolicyText.en.limit,exact:true});await expect(selector).not.toBeChecked();await selector.check();
  await expect(advanced.getByRole('checkbox',{name:'Read files',exact:true})).toBeChecked();await expect(advanced.getByRole('checkbox',{name:'Edit files',exact:true})).not.toBeChecked();
  await expect(advanced.getByText(executionPolicyText.en.hint,{exact:true})).toBeVisible();await page.getByRole('button',{name:'Save agent',exact:true}).click();
  await expect.poll(()=>f.mutations.length).toBe(1);expect(f.mutations[0].body.settings.execution).toEqual({read:true,write:false,processes:false});expect(f.mutations[0].body.execution).toBeUndefined();
});

for (const locale of Object.keys(agentProfilesText) as LocaleCode[]) test(`optional profile capabilities preserve selections and drafts: ${locale}`, async ({page}) => {
  const f=await fixture(page,[profile('Researcher',{knowledge:['doc-one']})],locale),copy=agentProfilesText[locale];
  await page.setViewportSize({width:390,height:720});await page.goto('/ui/#/agents/profiles');
  await page.getByRole('button',{name:/Researcher/}).click();
  const editor=page.locator('.profile-editor'),knowledge=editor.locator('.profile-capability').filter({has:page.locator('summary').filter({hasText:copy.knowledge})});
  await expect(knowledge).toHaveAttribute('open');
  await expect(knowledge).toHaveCSS('border-top-width','0px');
  await expect(knowledge.getByRole('checkbox',{name:'Design notes',exact:true})).toBeChecked();
  await knowledge.locator('summary').focus();await page.keyboard.press('Enter');
  await expect(knowledge).not.toHaveAttribute('open');
  await editor.getByRole('textbox',{name:copy.instructions,exact:true}).fill('Keep these exact instructions.');
  await expect(knowledge).not.toHaveAttribute('open');
  await knowledge.locator('summary').click();
  await expect(knowledge.getByRole('checkbox',{name:'Design notes',exact:true})).toBeChecked();
  await page.getByRole('button',{name:copy.create,exact:true}).click();
  await page.getByRole('dialog').getByRole('button',{name:copy.discard,exact:true}).click();
  await expect(editor.locator('.profile-capability[open]')).toHaveCount(0);
  await expect(editor.getByRole('textbox',{name:copy.instructions,exact:true})).toHaveValue('');
  expect(f.mutations).toEqual([]);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
});

test('a temporary capability withdrawal cannot restore task composition over the profile home',async({page})=>{
  const f=await fixture(page);await page.goto('/ui/#/agents');
  await page.getByRole('button',{name:/Researcher/}).click();
  await page.getByRole('textbox',{name:'Instructions',exact:true}).fill('Keep this draft.');
  f.withdraw();await refreshWorkspace(page);
  await expect(page.locator('.profile-back')).toHaveAccessibleName('Agent profiles');
  await expect(page.getByRole('textbox',{name:'Instructions',exact:true})).toHaveValue('Keep this draft.');
  await expect(page.getByRole('button',{name:'Start task',exact:true})).toHaveCount(0);
  expect(f.mutations).toEqual([]);
});

test('profile creation, revision editing, duplication and archive do not execute work', async ({ page }) => {
  const f = await fixture(page);
  await page.goto('/ui/#/agents/profiles');
  await page.getByRole('button', { name: 'New agent', exact: true }).click();
  const editor = page.locator('.profile-editor');
  await editor.getByRole('textbox', { name: 'Name', exact: true }).fill('Writing assistant');
  await editor.getByRole('button', { name: 'Model', exact: true }).click();
  await editor.getByRole('option').filter({ hasText: 'installed local model' }).click();
  await editor.getByRole('textbox', { name: 'Instructions', exact: true }).fill('Use short paragraphs. Cite supporting documents.');
  await editor.locator('.profile-resource-settings > summary').click();
  await editor.locator('.profile-capability > summary').filter({hasText:agentProfilesText.en.tools}).click();
  await expect(editor.getByRole('checkbox', { name: /read_docs/ })).toBeVisible();
  await editor.getByRole('checkbox', { name: /read_docs/ }).check();
  await editor.locator('.profile-capability > summary').filter({hasText:agentProfilesText.en.knowledge}).click();
  await expect(editor.getByRole('checkbox', { name: 'Design notes', exact: true })).toBeVisible();
  await editor.getByRole('checkbox', { name: 'Design notes', exact: true }).check();
  await expect(editor.locator('.profile-advanced')).not.toHaveAttribute('open');
  await editor.locator('.profile-capability > summary').filter({hasText:agentProfilesText.en.delegates}).click();
  await editor.getByRole('checkbox', { name: 'Researcher', exact: true }).check();
  await editor.getByRole('button', { name: 'Save agent', exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Agent saved' })).toBeVisible();
  expect(f.mutations[0].body.settings).toMatchObject({ name: 'Writing assistant', model, knowledge: ['doc-one'], delegates: ['Researcher'], tools: [{ provider:'docs-connection', tool:'read_docs', schema_revision:'schema-1', location:'remote' }] });
  await editor.locator('.profile-advanced > summary').click();
  await editor.getByRole('textbox', { name: 'Description', exact: true }).fill('Draft with evidence');
  await editor.getByRole('button', { name: 'Save agent', exact: true }).click();
  await expect(editor).toContainText('Revision 2');
  expect(f.mutations[1].body.expected_revision).toBe(1);
  await editor.getByRole('button', { name: 'Duplicate', exact: true }).click();
  await expect(editor.getByRole('textbox', { name: 'Name', exact: true })).toHaveValue('Copy of Writing assistant');
  await editor.getByRole('button', { name: 'Save agent', exact: true }).click();
  await expect(editor).toContainText('Revision 1');
  await editor.getByRole('button', { name: 'Archive', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('Existing conversations and recorded revisions are kept');
  await dialog.getByRole('button', { name: 'Archive', exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Agent archived' })).toBeVisible();
  expect(f.mutations).toHaveLength(4);
});

test('Enter in model search cannot submit the enclosing profile form', async ({ page }) => {
  const f = await fixture(page);
  await page.route('**/v1/models',r=>r.fulfill({json:{data:[model,'alternative-3b'].map(id=>({id,type:'chat',context_window:8192}))}}));
  await page.goto('/ui/#/agents/profiles');
  await page.getByRole('button', { name: /Researcher/ }).click();
  await page.locator('.profile-advanced > summary').click();
  await page.getByRole('textbox', { name: 'Description', exact: true }).fill('An unsaved change');
  await page.getByRole('button', { name: 'Model', exact: true }).click();
  await page.getByRole('searchbox', { name: 'Filter installed models' }).fill(model);
  await page.keyboard.press('Enter');
  await expect(page.getByRole('listbox', { name: 'Model', exact: true }).getByRole('option')).toBeFocused();
  expect(f.mutations).toEqual([]);
  await page.keyboard.press('Escape');
  await expect(page.getByRole('textbox', { name: 'Description', exact: true })).toHaveValue('An unsaved change');
  await page.getByRole('button', { name: 'Save agent', exact: true }).click();
  await expect.poll(() => f.mutations.length).toBe(1);
});

test('purpose examples edit only instructions and hand off the explicitly saved revision', async ({ page }) => {
  const f = await fixture(page);
  await page.goto('/ui/#/agents/profiles');
  await page.getByRole('button', { name: 'New agent', exact: true }).click();
  await page.getByRole('button', { name: 'Draft and refine', exact: true }).click();
  const instructions = page.getByRole('textbox', { name: 'Instructions', exact: true });
  await expect(instructions).toBeFocused();
  await expect(instructions).toHaveValue(/unless I explicitly ask you to save or publish/);
  await expect(page.getByRole('group', { name: 'Start from an example' })).toHaveCount(0);
  await expect(page.locator('.profile-resource-settings')).not.toHaveAttribute('open');
  await expect(page.locator('.profile-resource-settings input[type=checkbox]')).toHaveCount(0);
  expect(f.mutations).toEqual([]);
  await instructions.fill('My reviewed writing instructions.');
  await page.getByRole('textbox', { name: 'Name', exact: true }).fill('Demo writer');
  await page.getByRole('button', { name: 'Model', exact: true }).click();
  await page.getByRole('listbox', { name: 'Model', exact: true }).getByRole('option').click();
  await page.getByRole('button', { name: 'Save agent', exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Agent saved' })).toBeVisible();
  expect(f.mutations[0].body.settings).toMatchObject({ instructions: 'My reviewed writing instructions.', tools: [], knowledge: [], delegates: [], computer: false });
  await page.getByRole('button', { name: 'Use in Chat', exact: true }).click();
  await expect(page).toHaveURL(/#\/chat$/);
  await expect(page.locator('.chat-agent-selector > button')).toContainText('Demo writer');
  expect(f.mutations).toHaveLength(1);
});

for (const locale of Object.keys(agentPurpose) as LocaleCode[]) test(`purpose-first creation fits ${locale} at narrow width without granting resources`, async ({ page }) => {
  const f = await fixture(page, undefined, locale);
  await page.setViewportSize({ width: 390, height: 640 });
  await page.goto('/ui/#/agents/profiles');
  await page.getByRole('button', { name: agentProfilesText[locale].create, exact: true }).click();
  const purpose = page.getByRole('region', { name: agentPurpose[locale].title });
  await expect(purpose).toBeVisible();
  await expect(purpose.getByRole('button')).toHaveCount(3);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await purpose.getByRole('button').first().click();
  await expect(purpose.getByRole('textbox')).toHaveValue(agentPurpose[locale].options[0][1]);
  expect(f.mutations).toEqual([]);
});

test('conflict keeps draft, cannot overwrite, and allows explicit save as a new profile', async ({ page }) => {
  const f = await fixture(page); f.conflict();
  await page.goto('/ui/#/agents/profiles');
  await page.getByRole('button', { name: /Researcher/ }).click();
  const editor = page.locator('.profile-editor');
  await editor.getByRole('textbox', { name: 'Instructions', exact: true }).fill('Keep my uncommitted edit.');
  await editor.getByRole('button', { name: 'Save agent', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('Your draft is kept');
  await expect(editor.getByRole('button', { name: 'Save agent', exact: true })).toBeDisabled();
  await expect(editor.getByRole('textbox', { name: 'Instructions', exact: true })).toHaveValue('Keep my uncommitted edit.');
  await editor.getByRole('button', { name: 'Save as new agent', exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Agent saved' })).toBeVisible();
  expect(f.get().find(item => item.id === 'Researcher')?.settings.instructions).toBe('Answer accurately.');
  expect(f.mutations).toHaveLength(2);
});

test('unavailable model and changed tools stay explicit without substituting resources', async ({ page }) => {
  const f = await fixture(page, [profile('Old profile', { model: 'removed-model', tools: [{ provider:'docs-connection', tool:'read_docs', schema_revision:'old-schema', location:'remote' }] })]);
  await page.goto('/ui/#/agents/profiles');
  await page.getByRole('button', { name: /Old profile/ }).click();
  const editor = page.locator('.profile-editor');
  await expect(editor).toContainText('nothing will be downloaded');
  await expect(editor.getByRole('button', { name: 'Save agent', exact: true })).toBeDisabled();
  const unavailable = editor.getByRole('checkbox', { name: /read_docs.*Unavailable selection/ });
  await expect(unavailable).toBeChecked();
  await expect(editor.getByRole('checkbox', { name: /read_docs Search approved/ })).not.toBeChecked();
  await unavailable.click();
  await expect(unavailable).toHaveCount(0);
  await editor.getByRole('button', { name: 'Model', exact: true }).click();
  await editor.getByRole('option').filter({ hasText: 'installed local model' }).click();
  await editor.getByRole('button', { name: 'Save agent', exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Agent saved' })).toBeVisible();
  expect(f.mutations[0].body.settings.tools).toEqual([]);
});

test('profile editor preserves unsaved work across navigation and fits narrow and short screens', async ({ page }, info) => {
  const f = await fixture(page);
  await page.goto('/ui/#/agents/profiles');
  await page.getByRole('button', { name: /Researcher/ }).click();
  await page.getByRole('textbox', { name: 'Instructions', exact: true }).fill('An unsaved instruction');
  await page.getByRole('button', { name: 'New agent', exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Cancel', exact: true }).click();
  await page.evaluate(() => { location.hash = '#/chat'; });
  await page.evaluate(() => { location.hash = '#/agents/profiles'; });
  await expect(page.getByRole('textbox', { name: 'Instructions', exact: true })).toHaveValue('An unsaved instruction');
  for (const theme of ['light', 'dark']) {
    await page.evaluate(theme => { document.documentElement.dataset.theme = theme; }, theme);
    await page.setViewportSize({ width: 1100, height: 700 });
    await expect(page.locator('.profile-editor > .profile-actions')).toHaveCSS('position', 'static');
    await page.screenshot({ path: info.outputPath(`profiles-${theme}.png`), fullPage: true });
    await page.setViewportSize({ width: 390, height: 540 });
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
    await page.getByRole('button', { name: 'Save agent', exact: true }).scrollIntoViewIfNeeded();
    await expect(page.getByRole('button', { name: 'Save agent', exact: true })).toBeInViewport();
    await page.screenshot({ path: info.outputPath(`profiles-narrow-${theme}.png`), fullPage: true });
  }
  expect(f.mutations).toEqual([]);
});

for (const width of [390, 1280]) test('directory fits the window and opens the chosen chat at ' + width, async ({page}, info) => {
  const entries = [
    profile('Drafting partner', {description:'Write and revise drafts'}),
    profile('Source B analyst', {model:'NVIDIA-Nemotron-3.5-Bolt-E4B'}),
    profile('Document analyst', {description:'Summarize and compare documents'}),
    profile('Source A analyst', {model:'NVIDIA-Nemotron-3.5-Bolt-E4B'}),
    profile('Demo coordinator'), profile('Brief writer'), profile('Everyday assistant')
  ];
  const state = await fixture(page, entries);
  await page.setViewportSize({width, height:800});
  await page.goto('/ui/#/agents');
  await page.evaluate(theme => { document.documentElement.dataset.theme = theme; }, width === 1280 ? 'dark' : 'light');
  const directory = page.locator('.profile-directory');
  await expect(directory.getByRole('listitem')).toHaveCount(7);
  const row = directory.getByRole('listitem').filter({hasText:'Document analyst'});
  const frame = await directory.boundingBox(), bounds = await row.boundingBox();
  expect(bounds!.width).toBeGreaterThan(frame!.width * .94);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({path:info.outputPath('directory-' + width + '.png')});
  await row.getByRole('button', {name:/Document analyst/}).click();
  await page.getByRole('textbox', {name:'Name', exact:true}).fill('Unsaved name');
  await page.locator('.profile-back').click();
  await page.getByRole('dialog').getByRole('button', {name:'Cancel'}).click();
  await expect(page.getByRole('textbox', {name:'Name', exact:true})).toHaveValue('Unsaved name');
  await page.locator('.profile-back').click();
  await page.getByRole('dialog').getByRole('button').last().click();
  await expect(row.locator('.profile-list-item')).toBeFocused();
  await row.getByRole('button', {name:'Use in Chat'}).click();
  await expect(page.locator('.chat-agent-selector > button')).toContainText('Document analyst');
  expect(state.mutations).toEqual([]);
});

test('new computer agent offers Talk before its first canonical turn', async ({page}) => {
  await fixture(page, [profile('Workshop assistant', {computer:true})]);
  await page.route('**/api/v2/system', route => route.fulfill({json:{product:'offgrid', api_version:2, workspace_id:'profile-test', capabilities:['agent-profiles-v1','task-first-agents-v2','durable-agent-events-v2','conversation-input-admission-v1']}}));
  await page.goto('/ui/#/agents');
  await page.getByRole('button', {name:'Use in Chat',exact:true}).click();
  await expect(page.locator('.chat-agent-selector > button')).toContainText('Workshop assistant');
  await expect(page.getByRole('button', {name:'Talk',exact:true})).toBeEnabled();
});

test('directory chat opens a profile needing attention and keeps the local workspace available', async ({page}) => {
  const state = await fixture(page, [profile('Unavailable', {model:'missing-model'})]);
  await page.goto('/ui/#/agents');
  await page.getByRole('button', {name:'Use in Chat'}).click();
  await expect(page.locator('.profile-editor .profile-issues')).toContainText('Select an installed model.');
  await expect(page.locator('.profile-editor').getByRole('button', {name:'Use in Chat'})).toBeDisabled();
  expect(state.mutations).toEqual([]);
});

test('profile search matches compact history controls and filters without submitting work', async ({ page }, info) => {
  const entries = Array.from({ length: 24 }, (_, i) => profile(`Research ${i + 1}`));
  const f = await fixture(page, [...entries, profile('Document specialist')]);
  await page.setViewportSize({ width: 900, height: 620 });
  await page.goto('/ui/#/agents/profiles');
  const search = page.getByRole('searchbox', { name: 'Search agents' });
  await expect(search).toHaveAttribute('placeholder', 'Search agents');
  await expect(page.locator('.profile-library-list .profile-search svg')).toBeVisible();
  const list = page.locator('.profile-library-list ul');
  await expect(list).toHaveCSS('overflow-y','visible');
  await page.getByRole('button', {name:/Document specialist/}).scrollIntoViewIfNeeded();
  await expect(page.getByRole('button', {name:/Document specialist/})).toBeInViewport();
  await search.fill('Document');
  await expect(page.locator('.profile-list-item')).toHaveCount(1);
  await expect(page.getByRole('button', { name: /Document specialist/ })).toBeVisible();
  await page.screenshot({ path: info.outputPath('profile-search.png') });
  expect(f.mutations).toEqual([]);
});
