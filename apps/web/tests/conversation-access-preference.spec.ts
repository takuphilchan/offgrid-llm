import { expect, test } from '@playwright/test';
import { canonicalTalkFixture } from './fixtures/canonical-talk';

test.skip(!!process.env.OFFGRID_E2E_URL, 'Exercises the source helper in the isolated renderer fixture.');

test('a visitor can prepare forecast sites before starting Talk without submitting a task or opening a page', async ({page}) => {
  const prepared: any[] = [];
  await page.exposeFunction('recordBrowserSetup', (request: unknown) => { prepared.push(request); });
  await page.addInitScript(() => {
    const win = window as any;
    let access: any = {enabled:false};
    win.electron = {isDesktop:true, platform:'linux', desktopComputerProtocol:0, browserSessionGrantProtocol:1,
      getSystemTheme:async()=>'dark', onThemeChange:()=>()=>{}, getApiUrl:async()=>location.origin, getVersion:async()=>'fixture',
      getServerStatus:async()=>true, getComputerStatus:async()=>({state:'idle'}), getBrowserSessionAccess:async()=>access,
      prepareBrowserSessionAccess:async(request: any)=>{
        await win.recordBrowserSetup(request);
        return access = {...request,enabled:true};
      }};
  });
  const f=await canonicalTalkFixture(page,{computer:true});
  await page.getByRole('button',{name:'Computer access',exact:true}).click();
  await page.getByRole('region',{name:'Computer access'}).getByRole('button',{name:'Settings',exact:true}).click();
  await page.locator('summary').filter({hasText:'Approved browser sites'}).click();
  await page.getByLabel('Website (HTTPS)',{exact:true}).fill('https://open-meteo.com/');
  await page.getByLabel('Additional sites',{exact:true}).fill('https://api.open-meteo.com');
  await page.getByLabel('Network settings',{exact:true}).selectOption('trusted-vpn');
  expect(prepared).toEqual([]);
  await page.getByRole('button',{name:'Allow',exact:true}).click();
  await expect.poll(()=>prepared.length).toBe(1);
  expect(prepared[0]).toEqual({workspace:'craft',approvalMode:'scoped_changes',networkMode:'trusted-vpn',origins:['https://open-meteo.com','https://api.open-meteo.com']});
  await expect(page.locator('.access-sites')).toContainText('https://api.open-meteo.com');
  expect(f.submissions()).toHaveLength(0);
});

test('explicit access changes preserve other preferences and respect concurrent changes', async ({page}) => {
  const id = 'conversation-access-preference';
  const previous = {computer_scope: 'selected_window', computer_approval_mode: 'ask_every_time'};
  const next = {computer_scope: 'desktop', computer_approval_mode: 'full_task'};
  const other = {knowledge: [], execution: {read: true, write: false, processes: false}};
  let current = {...previous, ...other};
  const writes: Record<string, any>[] = [];
  await page.route('**/ui/access-fixture.html', route => route.fulfill({contentType: 'text/html', body: '<title>Access fixture</title>'}));
  await page.route('**/api/v2/conversations/**', route => {
    const prefs = {model: 'local', delegation: false, restrictions: current};
    if (route.request().method() === 'GET') return route.fulfill({json: {id, revision: 7, preferences: prefs}});
    const command = route.request().postDataJSON();
    writes.push(command);
    current = command.payload.preferences.restrictions;
    return route.fulfill({json: {conversation: {id, revision: 8, preferences: {...prefs, restrictions: current}}}});
  });
  await page.goto('/ui/access-fixture.html');
  const select = () => page.evaluate(async ({id, previous}) => {
    const {setConversationAccessPreference} = await import('/ui/src/features/chat/conversation-access-preference.ts');
    return setConversationAccessPreference(id, previous, 'desktop', 'full_task', 'Review the current access choice.');
  }, {id, previous});
  expect(await select()).toEqual({...other, ...next});
  expect(await select()).toEqual(current);
  expect(writes).toHaveLength(1);
  expect(writes[0]).toMatchObject({target_id: id, expected_revision: 7, kind: 'configure_conversation',
    payload: {preferences: {model: 'local', delegation: false, restrictions: {...other, ...next}}}});
  current = {...current, computer_approval_mode: 'scoped_changes'};
  await expect(select()).rejects.toThrow('Review the current access choice.');
  expect(writes).toHaveLength(1);
});
