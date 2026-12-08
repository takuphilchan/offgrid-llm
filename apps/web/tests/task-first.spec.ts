import { expect, test, type Page } from "@playwright/test";
import { installChatJob, openAgentChat, selectTaskAgent, sendAgentMessage } from './fixtures/chat-job';

const id = "run-" + "a".repeat(32),
  model = "task-test-model";

test('unknown approval keeps exact arguments visible, including integers beyond JS precision', async ({ page }) => {
  const f = await fixture(page);
  f.setState('waiting_for_approval', { pending_approval: { id: 'exact-1', tool: 'external_transfer', arguments: { destination: 'Approved recipient', quantity: 9007199254740992 }, canonical_arguments: '{"destination":"Approved recipient","quantity":9007199254740993}', expires_at: '2099-01-01T00:00:00Z' } });
  await page.goto(`/ui/#/agents/task/${id}`);
  const card = page.locator('.approval-card');
  await expect(card).toContainText('effects are not described here');
  await expect(card.locator('pre')).toContainText('9007199254740993');
  await card.getByRole('button', { name: 'Approve exact call', exact: true }).click();
  expect(f.commands.map(c => [c.action, c.data.approval_id])).toEqual([['approve', 'exact-1']]);
});

test('expiry changes approval to a read-only refresh without resuming or approving', async ({ page }) => {
  const f = await fixture(page), at = new Date(Date.now() + 30_000);
  f.setState('waiting_for_approval', { pending_approval: { id: 'expiring', tool: 'write_file', arguments: { path: '/allowed/draft.txt' }, expires_at: new Date(+at + 1500).toISOString() } });
  await page.goto(`/ui/#/agents/task/${id}`);
  await expect(page.locator('.approval-card').getByRole('button', { name: 'Approve exact call', exact: true })).toBeVisible();
  await page.clock.install({ time: at });
  await page.clock.pauseAt(at);
  await page.clock.fastForward(2000);
  await expect(page.locator('.approval-card')).toContainText('This approval has expired');
  await expect(page.locator('.approval-card').getByRole('button', { name: 'Approve exact call', exact: true })).toHaveCount(0);
  await page.locator('.approval-card').getByRole('button', { name: 'Refresh', exact: true }).click();
  await expect(page.locator('.approval-card')).toContainText('does not approve or resume');
  expect(f.commands).toEqual([]);
});

test('uncertain effects remain explicit and cannot be resumed without reconciliation', async ({ page }) => {
  const f = await fixture(page);
  f.setState('uncertain', { uncertain_call_id: 'call-uncertain', uncertain_call: { tool: 'external_submission', arguments: { recipient: 'Chosen recipient' } } });
  await page.goto(`/ui/#/agents/task/${id}`);
  await expect(page.locator('.work-status')).toContainText('Outcome unknown');
  await page.getByText('Report what you observed', { exact: true }).first().click();
  await expect(page.getByRole('button', { name: 'Resume', exact: true })).toHaveCount(0);
  const reconcile = page.getByRole('button', { name: 'Record observation', exact: true });
  await expect(reconcile).toBeDisabled();
  await page.getByRole('textbox', { name: 'Report what you observed' }).fill('Inspected acknowledgment: submitted once.');
  await reconcile.click();
  expect(f.commands.map(c => [c.action, c.data.call_id])).toEqual([['reconcile', 'call-uncertain']]);
});

test('stop responds immediately and labels a failed acknowledgment without claiming rollback', async ({ page }) => {
  const f = await fixture(page); f.setState('running');
  let release: (() => Promise<void>) | undefined;
  await page.route(`**/api/v2/jobs/${id}/cancel`, r => new Promise<void>(resolve => { release = async () => { await r.fulfill({ status: 503, json: { error: 'Connection interrupted' } }); resolve(); }; }));
  await page.goto(`/ui/#/agents/task/${id}`);
  await page.getByRole('button', { name: 'Stop', exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Stop requested' })).toBeVisible();
  await expect.poll(() => !!release).toBeTruthy(); await release!();
  await expect(page.getByRole('alert').filter({ hasText: 'Stopping is not confirmed' })).toBeVisible();
  await expect(page.locator('.work-status')).toContainText('Running');
  expect(f.commands).toEqual([]);
});

test("task styles preserve the established monochrome layers in both themes", async ({
  page,
}, testInfo) => {
  await fixture(page);
  for (const theme of ["light", "dark"]) {
    await page.goto(`/ui/#/agents/task/${id}`);
    await page.evaluate(
      (theme) => localStorage.setItem("offgrid.theme", theme),
      theme,
    );
    await page.reload();
    await expect(
      page.locator('.task-surface'),
    ).toBeVisible();
    const palette = await page.evaluate(() => {
      const style = getComputedStyle(document.documentElement);
      return {
        accent: style.getPropertyValue("--accent").trim(),
        // Assert the rendered color: production minification can shorten
        // #ffffff to #fff without changing the established palette.
        surface: getComputedStyle(document.querySelector(".workspace")!)
          .backgroundColor,
        font: style.fontFamily,
        link: getComputedStyle(document.querySelector(".task-inspector-toolbar a")!)
          .color,
        text: style.getPropertyValue("--text").trim(),
      };
    });
    expect(palette.accent).toBe(theme === "light" ? "#171717" : "#f5f5f4");
    expect(palette.surface).toBe(theme === "light" ? "rgb(255, 255, 255)" : "rgb(24, 24, 25)");
    expect(palette.font).toContain("IBM Plex Sans");
    expect(palette.link).toBe(
      theme === "light" ? "rgb(83, 83, 81)" : "rgb(185, 185, 183)",
    );
    await page.screenshot({
      path: testInfo.outputPath(`task-${theme}.png`),
      fullPage: true,
    });
  }
});
async function fixture(
  page: Page,
  { desktop = false, lost = false }: { desktop?: boolean; lost?: boolean } = {},
) {
  await page.addInitScript(
    ({ desktop }) => {
      if (!localStorage.getItem("offgrid.locale"))
        localStorage.setItem("offgrid.locale", "en");
      localStorage.setItem("offgrid.onboarding.complete", "true");
      if (desktop)
        Object.assign(window, {
          electron: {
            isDesktop: true,
            platform: "win32",
            getApiUrl: async () => location.origin,
            getVersion: async () => "test",
            getServerStatus: async () => true,
            getSystemTheme: async () => "light",
            onThemeChange: () => () => {},
            discoverComputerApps: async () => ({
              state: "selecting",
              targets: [
                {
                  id: "opaque-target",
                  title: "Untitled - Notepad",
                  driver: "windows-uia",
                },
              ],
            }),
            startComputerApp: async (request: unknown) => {
              (window as any).hostRequest = request;
              return {
                state: "ready",
                target: { id: "host-session", origin: "Untitled - Notepad" },
              };
            },
            getComputerStatus: async () => ({ state: "idle", installed: true }),
            stopComputerAccess: async (request: unknown) => {
              (window as any).scopedStop = request;
              return {state: 'stopped'};
            },
          },
        });
    },
    { desktop },
  );
  let state = "waiting_for_input",
    prompt = "";
  let proposedPolicy: string | undefined;
  const submissions: any[] = [];
  const commands: {action: string; data: any}[] = [];
  let extra: Record<string, unknown> = {};
  let inputCount = 0;
  const snapshot = () => ({
    run_id: id,
    task_id: id,
    prompt,
    model,
    requested_computer_approval_mode: proposedPolicy,
    status: state,
    steps: [],
    output: state === "completed" ? "Verified result from the saved task." : "",
    pending_approval: null,
    resumable: state === 'interrupted',
    pending_input:
      state === "waiting_for_input"
        ? {
            id: "input-1",
            call_id: "call-1",
            kind: "computer",
            mode: "app",
            target: "Notepad",
          }
        : null,
    ...extra,
  });
  await page.route("**/health", (r) =>
    r.fulfill({ json: { status: "healthy" } }),
  );
  await page.route(/\/(?:api\/v2|v1)\//, async (route) => {
    const path = new URL(route.request().url()).pathname;
    let data: unknown = {};
    if (path === "/api/v2/system")
      data = {
        product: "offgrid",
        api_version: 2,
        version: "test",
        workspace_id: "workspace-test",
        capabilities: ["task-first-agents-v2", "durable-agent-events-v2"],
      };
    else if (path === "/v1/system/config")
      data = { version: "test", require_auth: false };
    else if (path === "/v1/users/me")
      data = { user: null, authenticated: false, guest: true };
    else if (path === "/v1/models")
      data = { data: [{ id: model, type: "chat", context_window: 8192 }] };
    else if (path === "/v1/agents/tasks" || (path === '/api/v2/jobs' && route.request().method() === 'GET'))
      data = prompt
        ? [
            {
              id,
              prompt,
              status: state,
              created_at: "2026-09-24T00:00:00Z",
              deletable: state === "completed",
            },
          ]
        : [];
    else if (path === "/api/v2/jobs" && route.request().method() === "POST") {
      const body = route.request().postDataJSON();
      submissions.push(body);
      prompt = body.prompt;
      proposedPolicy = body.computer_approval_mode;
      if (lost && submissions.length === 1) return route.abort("failed");
      return route.fulfill({ status: 202, json: snapshot() });
    } else if (path === `/api/v2/jobs/${id}/input`) {
      expect(route.request().postDataJSON()).toEqual({
        input_id: "input-1",
        computer_session: "host-session",
      });
      inputCount++;
      state = "completed";
      return route.fulfill({ status: 202, json: snapshot() });
    } else if (path === `/api/v2/jobs/${id}/events`) {
      return route.fulfill({contentType: 'text/event-stream', body: `data: ${JSON.stringify({...snapshot(), type: 'snapshot'})}\n\n`});
    } else if (path.startsWith(`/api/v2/jobs/${id}/`) && route.request().method() === 'POST') {
      const action = path.split('/').pop()!;
      const data = route.request().postDataJSON(); commands.push({action, data});
      if (action === 'pause' || action === 'takeover') state = 'interrupted';
      if (action === 'takeover') extra.computer_session_expired = true;
      if (action === 'resume') state = 'running';
      if (action === 'cancel') state = 'cancelled';
      if (action === 'steer') extra[state === 'running' ? 'pending_instructions' : 'instructions'] = [{request_id: data.request_id, text: data.instruction, at: new Date().toISOString()}];
      return route.fulfill({status: 202, json: snapshot()});
    } else if (path === `/api/v2/jobs/${id}/export`) data = {...snapshot(), format: 'offgrid-task-evidence-v1'};
    else if (path === `/api/v2/jobs/${id}`) data = snapshot();
    else if (path === "/api/v2/computer/sessions") data = { sessions: [] };
    else if (path === "/v1/catalog") data = { models: [] };
    else if (path === "/v1/sessions") data = { sessions: [] };
    else if (path === "/api/v2/computer/status")
      data = { available: false, active_sessions: 0, emergency_stop: false };
    return route.fulfill({ json: data });
  });
  await installChatJob(page, {workspace:'workspace-test',model,snapshot,submit:body=>{
    submissions.push(body); prompt=body.content; proposedPolicy=body.computer_approval_mode;
    if(lost && submissions.length===1)return 'lost';
    return snapshot();
  }});
  return { submissions, commands, setState: (value: string, fields: Record<string, unknown> = {}) => {state = value; extra = fields;}, inputCount: () => inputCount };
}

test('empty installed-app selection cannot launch, discover or grant access', async ({ page }) => {
  const f = await fixture(page, { desktop: true });
  await page.goto(`/ui/#/agents/task/${id}`);
  await page.evaluate(() => {
    const host = (window as any).electron;
    host.listComputerApplications = async () => ({ targets: [] });
    host.launchComputerApplication = async () => { throw Error('must not launch'); };
    host.discoverComputerApps = async () => { throw Error('must not discover'); };
  });
  // Refresh the task snapshot to render the newly exposed fixture capability.
  await refreshWorkspace(page);
  await page.getByRole('button', { name: 'Open an application', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Launch selected application', exact: true })).toBeDisabled();
  await expect(page.getByText(/No launchable applications were found/)).toBeVisible();
  expect(f.inputCount()).toBe(0);
  expect(await page.evaluate(() => (window as any).hostRequest)).toBeUndefined();
});

test('pause, steering, resume and evidence export use one saved job', async ({page}) => {
  const f = await fixture(page);
  f.setState('running');
  await page.goto(`/ui/#/agents/task/${id}`);
  await page.getByRole('button', {name:'Pause',exact:true}).click();
  await page.getByRole('textbox',{name:'Update instruction'}).fill('Use three sections.');
  await page.getByRole('button',{name:'Save instruction'}).click();
  await expect.poll(() => f.commands.length).toBe(2);
  expect(f.commands[1].action).toBe('steer'); expect(f.commands[1].data.request_id).toBeTruthy();
  await page.getByRole('button',{name:'Resume',exact:true}).click();
  await expect(page.getByRole('button',{name:'Pause',exact:true})).toBeVisible();
  await page.getByRole('button',{name:'Stop',exact:true}).click();
  await page.locator('.conversation-work-details > summary').click();
  await page.getByText('Context usage',{exact:true}).click();
  const downloading=page.waitForEvent('download'); await page.getByRole('button',{name:'Export evidence'}).click();
  expect((await downloading).suggestedFilename()).toBe(`${id}.json`);
  expect(f.commands.map(command=>command.action)).toEqual(['pause','steer','resume','cancel']);
  expect(f.submissions).toHaveLength(0);
});

test('subtasks are linked evidence, not a second task composer', async ({page}) => {
  const f=await fixture(page); const child='run-'+'b'.repeat(32);
  f.setState('waiting_for_children',{children:[{id:child,spec:{key:'compare',goal:'Compare the two findings',tools:[],depends_on:[]}}]});
  await page.goto(`/ui/#/agents/task/${id}`);
  await expect(page.getByText('Waiting for subtasks',{exact:true}).first()).toBeVisible();
  await page.locator('.specialist-row summary').filter({ hasText: 'Compare the two findings' }).click();
  await expect(page.locator('.specialist-row').getByRole('link',{name:'Inspect work'})).toHaveAttribute('href',`#/agents/task/${child}`);
  await expect(page.getByRole('button',{name:'Pause',exact:true})).toBeVisible();
  expect(f.submissions).toHaveLength(0);
});

test('running corrections distinguish queued from applied without pause or replay', async ({page}) => {
  const f = await fixture(page);
  f.setState('running', {can_steer: true});
  await page.goto(`/ui/#/agents/task/${id}`);
  await page.getByRole('textbox', {name: 'Update instruction'}).fill('Summarize instead of making another change.');
  await page.getByRole('button', {name: 'Save instruction', exact: true}).click();
  await expect(page.getByRole('status').filter({hasText: 'Instruction queued for the next safe step'})).toBeVisible();
  await expect(page.getByText('Instruction applied.', {exact:true})).toHaveCount(0);
  expect(f.commands.map(c => c.action)).toEqual(['steer']);
  await page.reload();
  await expect(page.getByRole('status').filter({hasText: 'Instruction queued for the next safe step'})).toBeVisible();
  expect(f.commands.map(c => c.action)).toEqual(['steer']);
});

test('completed subtasks do not hide paused instruction updates; active delegation does', async ({page}) => {
  const f=await fixture(page);
  const children=[{id:'run-'+'b'.repeat(32),spec:{key:'past',goal:'Completed analysis',tools:[],depends_on:[]}}];
  f.setState('interrupted',{children,can_steer:true});
  await page.goto(`/ui/#/agents/task/${id}`);
  await page.getByRole('textbox',{name:'Update instruction'}).fill('Summarize the completed findings.');
  await page.getByRole('button',{name:'Save instruction'}).click();
  expect(f.commands.at(-1)?.action).toBe('steer');
  expect(f.commands.at(-1)?.data.instruction).toBe('Summarize the completed findings.');
  f.setState('interrupted',{children,can_steer:false});await page.reload();
  await expect(page.locator('.specialist-row summary').filter({ hasText: 'Completed analysis' })).toBeVisible();
  await expect(page.getByRole('textbox',{name:'Update instruction'})).toHaveCount(0);
});

test('retry after launching an editor refreshes windows without another launch', async ({page}) => {
  const f = await fixture(page, {desktop:true});
  await page.goto(`/ui/#/agents/task/${id}`);
  await page.evaluate(() => {
    const host = window.electron!;
    const calls = {launch:0, discover:0};
    (window as any).pickerCalls = calls;
    host.listComputerApplications = async () => ({state:'selecting', targets:[{id:'launcher',title:'Text Editor',driver:'linux-atspi'}]});
    host.launchComputerApplication = async () => {
      calls.launch++;
      return {id:'launcher', title:'Text Editor', driver:'linux-atspi'};
    };
    host.discoverComputerApps = async () => {
      if (++calls.discover === 1) throw Error('computer_window_unavailable');
      return {state:'selecting', targets:[{id:'fresh',title:'Workshop — Text Editor',driver:'linux-atspi'}]};
    };
  });
  const panel = page.locator('.task-access');
  await panel.getByRole('button',{name:'Open an application',exact:true}).click();
  await panel.locator('select').filter({has:page.getByRole('option',{name:'Text Editor',exact:true})}).selectOption('launcher');
  await panel.getByRole('button',{name:'Launch selected application',exact:true}).click();
  await expect(panel.getByRole('alert')).toBeVisible();
  await panel.getByRole('button',{name:'Choose an application',exact:true}).click();
  await expect(panel.getByRole('option',{name:'Workshop — Text Editor'})).toHaveCount(1);
  expect(await page.evaluate(() => (window as any).pickerCalls)).toEqual({launch:1, discover:2});
  expect(f.inputCount()).toBe(0);
});

test('access-panel Stop cannot stop another task when only the launch picker is open', async ({page}) => {
  const f=await fixture(page,{desktop:true});
  await page.goto(`/ui/#/agents/task/${id}`);
  const requests:string[]=[];
  page.on('request',request=>{if(request.method()==='POST')requests.push(new URL(request.url()).pathname)});
  await page.evaluate(()=>{
    (window as any).stops=[];
    window.electron!.listComputerApplications=async()=>({state:'selecting',targets:[{id:'launcher',title:'Notepad',driver:'windows-uia'}]});
    window.electron!.getComputerStatus=async()=>({state:'ready',installed:true,target:{id:'other-session',origin:'Another task'}});
    window.electron!.stopComputerBrowser=async()=>{(window as any).globalStop=true;return{state:'stopped'}};
    window.electron!.stopComputerAccess=async request=>{(window as any).stops.push(request);return{state:'not_owned'}};
  });
  await page.getByRole('button',{name:'Open an application',exact:true}).click();
  await page.locator('.task-access').getByRole('button',{name:'Stop control',exact:true}).click();
  await expect.poll(()=>f.commands.map(c=>c.action)).toEqual(['cancel']);
  expect(await page.evaluate(()=>(window as any).stops)).toEqual([{requestId:'input-1'}]);
  expect(await page.evaluate(()=>(window as any).globalStop)).toBeUndefined();
  expect(requests).not.toContain('/api/v2/computer/stop');
  expect(f.inputCount()).toBe(0);
});

for (const control of ['panel', 'toolbar']) test(`${control} stop during startup rejects late host attachment even when cancellation is offline`, async ({page}) => {
  const f=await fixture(page,{desktop:true});
  await page.goto(`/ui/#/agents/task/${id}`);
  await page.evaluate(()=>{
    window.electron!.startComputerApp=async()=>new Promise(resolve=>{(window as any).completeStart=resolve;});
    window.electron!.stopComputerBrowser=async()=>{throw Error('global stop must not be called')};
  });
  await page.getByRole('button',{name:'Choose an application',exact:true}).click();
  await page.getByRole('button',{name:'Allow access and continue'}).click();
  await expect.poll(()=>page.evaluate(()=>typeof (window as any).completeStart)).toBe('function');
  await page.route(`**/api/v2/jobs/${id}/cancel`,route=>route.fulfill({status:503,json:{error:{message:'Offline'}}}));
  const revoked:string[]=[];
  await page.route('**/api/v2/computer/sessions/stop',route=>{revoked.push(route.request().postDataJSON().session_id);return route.fulfill({json:{status:'revoked'}})});
  if (control === 'panel') await page.locator('.task-access').getByRole('button',{name:'Stop control',exact:true}).click();
  else await page.getByRole('button',{name:'Stop',exact:true}).click();
  await expect(page.getByRole('alert').first()).toBeVisible();
  await page.evaluate(()=>(window as any).completeStart({state:'ready',target:{id:'late-session',origin:'Notepad'}}));
  await expect.poll(()=>revoked).toEqual(['late-session']);
  expect(f.inputCount()).toBe(0);
});

test('takeover stops only the matching host session even if server stop fails', async ({page}) => {
  const f=await fixture(page,{desktop:true});f.setState('running',{computer_session:'own-session'});
  await page.goto(`/ui/#/agents/task/${id}`);
  await page.evaluate(()=>{
    window.electron!.getComputerStatus=async()=>({state:'ready',installed:true,target:{id:'own-session',origin:'Editor'}});
    window.electron!.stopComputerBrowser=async()=>{(window as any).stopped=true;return{state:'stopped'}};
    window.electron!.stopComputerAccess=async request=>{if ('session' in request && request.session==='own-session')(window as any).stopped=true;return{state:'stopped'}};
  });
  await page.route(`**/api/v2/jobs/${id}/takeover`, route=>route.fulfill({status:503,json:{error:{message:'Service disconnected'}}}));
  await page.getByRole('button',{name:'Take over',exact:true}).click();
  await expect.poll(()=>page.evaluate(()=>(window as any).stopped)).toBe(true);
  expect(f.submissions).toHaveLength(0);
});

test("task first: no setup wall; saved task hands off without a pairing code or duplicate submission", async ({
  page,
}, testInfo) => {
  const f = await fixture(page);
  await openAgentChat(page);
  await expect(
    page.locator('.composer textarea'),
  ).toBeVisible();
  await page.screenshot({
    path: testInfo.outputPath("task-composer.png"),
    fullPage: true,
  });
  await expect(page.getByText("How should OffGrid work?")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Pair browser" })).toHaveCount(
    0,
  );
  await sendAgentMessage(page,"Read the open Notepad document and summarize it.");
  await expect(
    page.getByRole("heading", { name: "Access needed" }),
  ).toBeVisible();
  await page.screenshot({
    path: testInfo.outputPath("task-access.png"),
    fullPage: true,
  });
  await expect(
    page.getByRole("link", { name: "Continue in desktop" }),
  ).toHaveAttribute("href", `offgrid://computer?task=${id}`);
  await page.reload();
  await expect(
    page.getByRole("heading", { name: "Access needed" }),
  ).toBeVisible();
  expect(f.submissions).toHaveLength(1);
  await page.locator('.new-chat-button').click();
  await expect(
    page.locator('.composer textarea'),
  ).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Access needed" }),
  ).toHaveCount(0);
});

test("all nine interface locales keep the task-first composer usable, including RTL", async ({
  page,
}) => {
  test.setTimeout(180000); // Nine navigations; individual action deadlines remain unchanged.
  await fixture(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await openAgentChat(page);
  for (const locale of [
    "en",
    "fr",
    "de",
    "es",
    "ar",
    "sw",
    "sn",
    "nd",
    "zu",
  ] as const) {
    await page.evaluate(
      (locale) => localStorage.setItem("offgrid.locale", locale),
      locale,
    );
    await page.reload();
    await expect(
      page.locator('.composer textarea'),
    ).toBeVisible();
    await expect(
      page.locator('.composer-actions .talk-toggle'),
    ).toBeVisible();
    await expect(page.locator('.composer-actions .talk-toggle')).toHaveAccessibleName(/\S/);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
      locale,
    ).toBeTruthy();
    await expect(page.locator("html")).toHaveAttribute(
      "dir",
      locale === "ar" ? "rtl" : "ltr",
    );
  }
});

test("desktop continues the same saved task with host-issued target and local policy", async ({
  page,
}) => {
  const f = await fixture(page, { desktop: true });
  f.setState('waiting_for_input',{requested_computer_approval_mode:'full_task'});
  await page.goto(`/ui/#/agents/task/${id}`);
  await expect(page.getByRole("button", { name: "Allow access and continue" })).toHaveCount(0);
  await page.getByRole("button", { name: "Choose an application", exact: true }).click();
  await expect(
    page.getByRole("combobox", { name: "Choose an application" }),
  ).toHaveValue("opaque-target");
  expect(f.inputCount()).toBe(0);
  expect(await page.evaluate(() => (window as any).hostRequest)).toBeUndefined();
  await page.getByRole("button", { name: "Allow access and continue" }).click();
  await expect(
    page.getByText("Verified result from the saved task."),
  ).toBeVisible();
  expect(f.submissions).toHaveLength(0);
  expect(f.inputCount()).toBe(1);
  expect(await page.evaluate(() => (window as any).hostRequest)).toEqual({
    workspace: "workspace-test",
    requestId: "input-1",
    target: "opaque-target",
    approvalMode: "full_task",
  });
});

test("task-first native failures do not prescribe browser repair", async ({
  page,
}) => {
  await fixture(page, { desktop: true });
  await page.goto(`/ui/#/agents/task/${id}`);
  await page.evaluate(() => {
    window.electron!.discoverComputerApps = async () => {
      throw new Error("Unexpected native IPC failure");
    };
  });
  await page.getByRole("button", { name: "Choose an application", exact: true }).click();
  const error = page.locator(".task-access [role=alert]");
  await expect(error).toBeVisible();
  await expect(error).not.toContainText(/browser|Unexpected native IPC/i);
});

test('native OS permission denial stays actionable in the current access panel', async ({page}) => {
  const f=await fixture(page,{desktop:true});
  await page.goto(`/ui/#/agents/task/${id}`);
  await page.evaluate(()=>{window.electron!.discoverComputerApps=async()=>{throw Error('computer_permission_denied')}});
  await page.getByRole('button',{name:'Choose an application',exact:true}).click();
  await expect(page.locator('.task-access [role=alert]')).toContainText('Allow accessibility access in your operating system settings');
  expect(f.inputCount()).toBe(0);
  expect(f.submissions).toEqual([]);
});

test('browser task access retains local consent, routing choices and recoverable network errors', async ({page}) => {
  const f=await fixture(page,{desktop:true});
  f.setState('waiting_for_input',{pending_input:{id:'input-1',call_id:'call-1',kind:'computer',mode:'browser',target:'Public reference',url:'https://example.com/article'}});
  await page.addInitScript(()=>{
    (window as any).browserStarts=[];
    window.electron!.startComputerBrowser=async request=>{
      (window as any).browserStarts.push(request);
      if ((window as any).browserStarts.length===1) return {state:'idle',code:'consent_declined'};
      throw Error('network_blocked');
    };
  });
  await page.goto(`/ui/#/agents/task/${id}`);
  await page.getByRole('combobox',{name:/^Action approvals/}).selectOption('full_task');
  await page.getByText('Network settings',{exact:true}).first().click();
  await page.getByRole('combobox',{name:'Network settings',exact:true}).selectOption('trusted-vpn');
  await expect(page.locator('.task-access')).toContainText('Only enable this for a VPN you trust');
  await expect(page.locator('.task-access')).toContainText('Credentials, payments');
  await page.getByRole('button',{name:'Allow access and continue',exact:true}).click();
  await expect(page.locator('.task-access [role=alert]')).toContainText('Permission was declined');
  await page.getByRole('button',{name:'Allow access and continue',exact:true}).click();
  await expect(page.locator('.task-access [role=alert]')).toContainText('select Trusted VPN routing');
  await expect(page.locator('.task-access [role=alert]')).not.toContainText('Repair the matching desktop package');
  expect(await page.evaluate(()=>(window as any).browserStarts)).toEqual([
    {workspace:'workspace-test',requestId:'input-1',origin:'https://example.com/article',approvalMode:'full_task',networkMode:'trusted-vpn'},
    {workspace:'workspace-test',requestId:'input-1',origin:'https://example.com/article',approvalMode:'full_task',networkMode:'trusted-vpn'}
  ]);
  expect(f.inputCount()).toBe(0);
  expect(f.submissions).toEqual([]);
});

test('unrelated finished sessions never attach to a new saved task',async({page})=>{
  const f=await fixture(page,{desktop:true});
  await page.route('**/api/v2/computer/sessions',r=>r.fulfill({json:{sessions:[{id:'used',run_id:'other-task',state:'finished',origin:'Other task'}]}}));
  await page.goto(`/ui/#/agents/task/${id}`);
  await expect(page.getByRole('button',{name:'Choose an application',exact:true})).toBeVisible();
  await expect(page.getByRole('button',{name:'Allow access and continue',exact:true})).toHaveCount(0);
  expect(f.inputCount()).toBe(0);
  expect(await page.evaluate(()=>(window as any).hostRequest)).toBeUndefined();
});

test("lost acknowledgment preserves request identity across reload", async ({
  page,
}) => {
  const f = await fixture(page, { lost: true });
  await openAgentChat(page);
  await sendAgentMessage(page,"Read Notepad.");
  await expect(page.getByRole('alert').first()).toBeVisible();
  await page.reload();
  await selectTaskAgent(page);
  await expect(
    page.locator('.composer textarea'),
  ).toHaveValue("Read Notepad.", { timeout: 15000 });
  await page.locator('.composer-actions').getByRole("button", { name: "Send", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Access needed" }),
  ).toBeVisible();
  expect(f.submissions).toHaveLength(2);
  expect(f.submissions[0].request_id).toBe(f.submissions[1].request_id);
});

test("task composer fits narrow screens and keeps the saved result out of a new draft", async ({
  page,
}) => {
  await fixture(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await openAgentChat(page);
  await page
    .locator('.composer textarea')
    .fill("日本語 — مرحبا — Zimbabwe");
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBeTruthy();
  await page.locator('.composer-actions').getByRole("button", { name: "Send", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Access needed" }),
  ).toBeVisible();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBeTruthy();
});
import { refreshWorkspace } from './helpers/workspace-actions';
