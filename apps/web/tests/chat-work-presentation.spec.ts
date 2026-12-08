import {expect, test, type Page} from '@playwright/test';
import {craftFixture} from './helpers/craft-fixture';

const model = 'Local-Research-7B-Instruct-Q4_K_M-long-model-name';
const prompt = 'Open Notepad and start a packing list for tomorrow’s workshop.';
const routingReceipt = 'Your work request is recorded.';
const appliedReceipt = 'Ongoing work was accepted. Its result is recorded separately.';
const workID = 'work-packing', workerID = 'run-' + 'b'.repeat(32);

async function workingConversation(page: Page, theme: string) {
  const observations = await craftFixture(page, 'en', theme);
  const accepted = '2026-11-30T09:00:00Z';
  const conversation = {id:'conversation-packing',revision:3,focused_work_id:workID,configuration_known:true,preferences:{model,restrictions:{computer:true}}};
  const input = {id:'request-packing',sequence:1,conversation_id:conversation.id,request_id:'request-1',input:{content:prompt},
    state:'responded',accepted_at:accepted,applied_at:accepted,run_id:'foreground-1',run_status:'completed',created_work_id:workID,
    decision:{kind:'new_work'},incorporation:'new_work'};
  const messages = [
    {role:'user', content:prompt, turn_id:input.id, job_id:input.run_id},
    {role:'assistant', content:routingReceipt, turn_id:input.id, job_id:input.run_id},
    {role:'assistant', content:appliedReceipt, turn_id:input.id, job_id:input.run_id},
  ];
  const session = {name:'Workshop packing list',canonical_id:conversation.id,model_id:model,updated_at:accepted,messages};
  const run = {run_id:workerID,task_id:workerID,work_id:workID,prompt,model,status:'running',computer_session:'demo-desktop',output:'',event_cursor:'3',
    steps:[{id:1,type:'action',tool_name:'computer_applications'},{id:2,type:'action',tool_name:'computer_windows'},{id:3,type:'action',tool_name:'computer_observe'}]};
  await page.route('**/api/v2/system', route => route.fulfill({json:{product:'offgrid',workspace_id:'craft',capabilities:['conversation-inputs-v1','conversation-input-admission-v1','agent-conversations-v1','agent-profiles-v1','conversation-computer-policy-v1']}}));
  await page.route('**/v1/sessions', route => route.fulfill({json:{sessions:[session]}}));
  await page.route('**/v1/sessions/Workshop%20packing%20list', route => route.fulfill({json:session}));
  await page.route('**/api/v2/conversations/**', route => {
    const path = new URL(route.request().url()).pathname;
    return route.fulfill({json:path.endsWith('/inputs') ? {items:[input],has_more:false,next_cursor:1}
      : path.endsWith('/configuration') ? {...conversation.preferences,provenance:{},resources:[]} : conversation});
  });
  await page.route('**/api/v2/work-items/work-packing', route => route.fulfill({json:{work:{id:workID,run_id:workerID},run}}));
  await page.goto('/ui/#/chat');
  return {run, session, input, conversation, observations};
}

test('interleaved follow-ups keep activity with its input and a late reply at delivery time',async({page},info)=>{
  const {session,input,run}=await workingConversation(page,'light');
  const followup='Search the latest AI news in Edge instead.';
  Object.assign(session,{control_revision:3});
  session.messages.push({role:'user',content:followup,turn_id:'input-2',job_id:'foreground-2'});
  const thread=page.locator('.conversation-content');
  const timeline=()=>thread.locator('article.message,[aria-label="Agent activity"]').evaluateAll(rows=>rows.map(r=>r.querySelector('.message-body')?.textContent??'work'));
  await expect.poll(timeline).toEqual([prompt,'work',followup]);
  await page.reload();
  await expect.poll(timeline).toEqual([prompt,'work',followup]);
  await page.screenshot({path:info.outputPath('followup-timeline.png'),animations:'disabled'});
  const late='Your earlier task finished.';
  Object.assign(session,{control_revision:4});
  Object.assign(run,{status:'completed',output:late});
  session.messages.push({role:'assistant',content:late,turn_id:input.id,job_id:run.run_id});
  await expect.poll(()=>thread.locator('article.message .message-body').allTextContents()).toEqual([prompt,followup,late]);
  await expect(thread.locator('article.assistant .message-reply-context')).toHaveText(prompt);
  await expect(thread.locator('.work-status').filter({hasText:'Running'})).toHaveCount(0);
  let staleReads=0;
  await page.route('**/v1/sessions/Workshop%20packing%20list',route=>{
    staleReads++;
    return route.fulfill({json:{...session,control_revision:3,messages:session.messages.slice(0,-1)}});
  });
  await expect.poll(()=>staleReads).toBeGreaterThan(0);
  await expect(thread.locator('article.message').last().locator('.message-body')).toHaveText(late);
  await page.screenshot({path:info.outputPath('late-reply.png'),animations:'disabled'});
});

for (const theme of ['light','dark']) test(`a work request occupies one quiet row in ${theme} Chat`, async ({page}, info) => {
  await page.setViewportSize({width:1120,height:760});
  const {observations} = await workingConversation(page, theme);
  const thread = page.locator('.conversation-content');
  const work = thread.getByRole('region',{name:'Agent activity'});
  await expect(work.locator('.work-status')).toHaveText('Running');
  await expect(thread.locator('article.user .message-body')).toHaveText(prompt);
  await expect(thread.locator('article.assistant')).toHaveCount(0);
  await expect(work.getByText('Changes',{exact:true})).toBeHidden();
  await expect(page.locator('[popover]:popover-open')).toHaveCount(0);
  for (const action of ['Pause','Take over','Stop']) await expect(work.getByRole('button',{name:action,exact:true})).toBeVisible();
  const height = await work.boundingBox();
  expect(height!.height).toBeLessThanOrEqual(48);
  await page.screenshot({path:info.outputPath(`chat-work-${theme}.png`),animations:'disabled'});
  const disclosure = work.locator('.conversation-work-details > summary');
  await disclosure.focus(); await disclosure.press('Enter');
  await expect(work.getByText('Changes',{exact:true})).toBeVisible();
  await expect(work.getByRole('link',{name:'Inspect work'})).toHaveAttribute('href',`#/agents/task/${workerID}`);
  await disclosure.press('Enter');
  await expect(work.getByText('Changes',{exact:true})).toBeHidden();
  expect(observations.writes).toEqual([]);
});

test('the worker’s genuine saved answer survives even with the exact words of an old receipt', async ({page}) => {
  const {input,run,session} = await workingConversation(page, 'light');
  await expect(page.locator('.inline-work .work-status')).toBeVisible();
  run.status='completed';run.output=routingReceipt;
  session.messages.push({role:'assistant',content:routingReceipt,turn_id:input.id,job_id:workerID});
  await page.reload();
  const replies = page.locator('.conversation-content article.assistant');
  await expect(replies).toHaveCount(1);
  await expect(replies.locator('.message-body')).toHaveText(routingReceipt);
  await expect(page.getByText(appliedReceipt,{exact:true})).toHaveCount(0);
});

test('a worker clarification appears once as a question and leaves the access picker closed', async ({page}) => {
  const {run,conversation} = await workingConversation(page, 'light');
  const content = 'Which workshop should this list be for?';
  Object.assign(run, {status:'waiting_for_input',pending_input:{kind:'worker_clarification',id:'question-1',mode:'clarification',target:content}});
  Object.assign(conversation, {pending_question:{id:'question-1',run_id:workerID,work_id:workID,content}});
  await page.reload();
  await expect(page.locator('.work-question')).toHaveText(content);
  await expect(page.getByText(content,{exact:true})).toHaveCount(1);
  await expect(page.getByText('Access needed',{exact:true})).toHaveCount(0);
  await expect(page.locator('[popover]:popover-open')).toHaveCount(0);
});
