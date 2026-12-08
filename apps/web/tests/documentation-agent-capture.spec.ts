import { expect, test } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { craftFixture } from './helpers/craft-fixture';

// Real UI with explicitly staged task receipts. This is a presentation capture,
// not evidence that a model completed the task or that commands ran on a host.
test('capture documentation light agent workspace', async ({ page }) => {
  test.skip(!process.env.OFFGRID_DOC_CAPTURES, 'Set OFFGRID_DOC_CAPTURES=1 to refresh documentation images.');
  await page.setViewportSize({ width: 1440, height: 900 });
  await craftFixture(page, 'en', 'light');
  const id = 'run-' + 'd'.repeat(32);
  const model = 'Qwen2.5-7B-Instruct-Q4_K_M';
  const step = (tool: string, args: object, result: object, text: string) => ({
    type: 'tool_result', tool_name: tool, tool_args: JSON.stringify(args),
    tool_result: JSON.stringify({ receipt: { state: 'complete', result }, text }),
  });
  const run = {
    id, run_id: id, prompt: 'Prepare the field workshop from my notes', model,
    status: 'completed', created_at: '2026-11-29T09:00:00Z',
    output: '## A workshop for 24 learners\n\nSeat two people at each of the 12 laptops. Give each partner a turn at the keyboard.\n\n| Time | Activity |\n| --- | --- |\n| 0–10 min | Open the starter kit and ask a first question |\n| 10–25 min | Read the handout and find one answer in its source |\n| 25–40 min | Swap roles and compare the two answers |\n| 40–45 min | Share one finding with the group |\n\nI saved the agenda and a facilitator checklist in the workshop folder.',
    profile: { id: 'project-assistant', name: 'Workshop assistant', revision: 1 },
    execution_workspace: { reference: { host: 'This computer' }, root: 'Demo:/field-workshop', backend: 'local' },
    steps: [
      step('workspace_read', { path: 'workshop-notes.md' }, {}, 'Read the equipment list and learning objectives.'),
      step('workspace_write', { path: 'agenda.md' }, {}, 'Saved the 45-minute agenda.'),
      step('workspace_write', { path: 'facilitator-checklist.md' }, {}, 'Saved the checklist for paired practice.'),
    ],
    artifacts: [], instructions: [], pending_input: null, pending_approval: null, can_steer: false,
  };
  await page.route('**/api/v2/jobs', r => r.fulfill({ json: [run] }));
  await page.route(`**/api/v2/jobs/${id}`, r => r.fulfill({ json: run }));
  await page.route('**/v1/models', r => r.fulfill({ json: { data: [{ id: model, type: 'chat', size: 4.4 * 1024 ** 3 }] } }));
  const turn = { id: 'request-demo', prompt: run.prompt, model, status: run.status, output: run.output, job_id: id, job_admission: 'linked', agent: { id: 'project-assistant', revision: 1 } };
  const session = { name: 'Prepare the field workshop', model_id: model, updated_at: run.created_at,
    jobs: [{ turn_id: turn.id, job_id: id }],
    messages: [
      { role: 'user', content: 'Prepare the field workshop from my notes. Write an agenda for 12 laptops and 24 learners.', turn_id: turn.id, job_id: id },
      { role: 'assistant', content: run.output, turn_id: turn.id, job_id: id },
    ],
  };
  await page.route('**/v1/sessions', r => r.fulfill({ json: { sessions: [session,
    { ...session, name: 'Review the equipment list', messages: [], jobs: [] },
    { ...session, name: 'Draft the facilitator notes', messages: [], jobs: [] },
  ] } }));
  await page.route('**/v1/sessions/Prepare%20the%20field%20workshop', r => r.fulfill({ json: session }));
  await page.route('**/v1/sessions/*/turn', r => r.fulfill({ json: { turn } }));
  await page.goto('/ui/#/chat');
  await page.locator('.history-open').filter({ hasText: session.name }).click();
  await expect(page.getByRole('heading', { name: 'A workshop for 24 learners', exact: true })).toBeVisible();
  await expect(page.locator('.work-status')).toHaveText('Completed');
  await expect(page.locator('.conversation-work-details > summary')).toContainText('3');
  await page.evaluate(() => document.fonts.ready);
  const output = resolve('../../build/documentation-captures');
  mkdirSync(output, { recursive: true });
  await page.screenshot({ path: resolve(output, 'agent-workspace-light.png'), animations: 'disabled' });

  await page.goto('/ui/#/activity/task/' + id);
  const activity = page.locator('.work-inspector');
  await expect(activity.locator('.work-status')).toHaveText('Completed');
  await expect(activity.locator('.conversation-work-details > summary')).toContainText('3');
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: resolve(output, 'activity.png'), animations: 'disabled' });
});
