import {expect,test} from '@playwright/test';
import {canonicalTalkFixture,utterance} from './fixtures/canonical-talk';

for (const verified of [false,true]) test(`Talk waits for the delegated save receipt (verified=${verified})`, async ({page}) => {
  const f=await canonicalTalkFixture(page,{agent:true});
  const workID='work-save',runID='run-'+'d'.repeat(32);
  const run={run_id:runID,status:'running',execution:{host:'local',session:'executor',grant:'test-grant',revision:1},steps:[] as any[],prompt:'Save list',model:'fixture',output:'Saved it.'};
  await page.route('**/api/v2/work-items/'+workID,route=>route.fulfill({json:{work:{id:workID,run_id:runID,revision:1},run}}));
  await page.getByRole('button',{name:'Talk',exact:true}).click();
  await utterance(page,'Keep my list in the workshop folder.',0);
  await expect.poll(()=>f.submissions().length).toBe(1);
  f.conversation.focused_work_id=workID;
  f.inputs[1].created_work_id=workID;
  f.complete(1,'It is already saved.');
  await expect(page.locator('.message.assistant').last()).toContainText('already saved');
  expect(f.spoken).toEqual([]);
  run.steps.push({id:1,call_id:'read-1',type:'action',tool_name:'computer_read_text',tool_result:JSON.stringify({complete:true,text_sha256:'a'.repeat(64),bytes:20})});
  run.steps.push({id:2,call_id:'save-1',type:'action',tool_name:'workspace_save_document',tool_args:JSON.stringify({name:'Workshop.txt',read_step:1}),tool_result:JSON.stringify({
    host:'local',session:'executor',operation:'file_write',receipt:{state:'complete',result:{host:'local',path:'C:\\demo\\Workshop.txt',revision:'a'.repeat(64),bytes:20,created:true,verified}},
    editor_reopen:'unavailable',text:'Saved on disk. Editor reopen was unavailable.',
  })});
  run.status='completed';
  await expect.poll(()=>f.spoken.join(' ')).toBe(verified?'Workshop.txt. Saved on disk. Editor reopen unavailable.':'Not verified');
  await page.reload();
  await expect(page.locator('.canonical-response-summary')).toBeVisible();
  expect(f.submissions()).toHaveLength(1);
  expect(f.spoken.join(' ')).not.toContain('already saved');
});

test('Talk speaks a clarification from its own worker and accepts the answer', async ({page})=>{
  const f=await canonicalTalkFixture(page,{agent:true});
  const workID='work-question',runID='run-'+'d'.repeat(32);
  await page.route('**/api/v2/work-items/'+workID,route=>route.fulfill({json:{work:{id:workID,run_id:runID,revision:1},run:{run_id:runID,status:'waiting_for_input',steps:[],prompt:'Save',model:'fixture'}}}));
  await page.getByRole('button',{name:'Talk',exact:true}).click();
  await utterance(page,'Save the workshop list.',0);
  await expect.poll(()=>f.submissions().length).toBe(1);
  f.conversation.focused_work_id=workID;
  f.inputs[1].created_work_id=workID;
  f.conversation.pending_question={id:'new-name',work_id:workID,run_id:runID,content:'That name exists. What name should I use?'};
  f.complete(1,'Saving now.');
  await expect.poll(()=>f.spoken.join(' ')).toBe('That name exists. What name should I use?');
  await page.evaluate(()=>(window as any).players.at(-1).dispatchEvent(new Event('ended')));
  await utterance(page,'Workshop backup.',1);
  await expect.poll(()=>f.submissions().length).toBe(2);
  expect(f.submissions()[1].payload).toMatchObject({question_id:'new-name',intent:'answer',focused_work_id:workID});
  expect(f.spoken.join(' ')).toBe('That name exists. What name should I use?');
});

test('spoken controls affect playback, work and capture independently', async ({page}) => {
  const fixture = await canonicalTalkFixture(page, {agent:true});
  await page.getByRole('button', {name:'Talk', exact:true}).click();
  await utterance(page, 'Stop speaking.', 0);
  await expect.poll(() => page.evaluate(() => (window as any).mic.starts)).toBe(2);
  expect(fixture.commands).toEqual([]);
  await utterance(page, 'Please stop the task.', 1);
  await expect.poll(() => fixture.commands.filter(c => c.kind === 'stop').length).toBe(1);
  await utterance(page, 'Stop Talk.', 2);
  await expect(page.locator('.talk-surface')).toHaveCount(0);
  expect(fixture.submissions()).toHaveLength(0);
});

test('Talk keeps the saved approval policy and uses the supported native scope', async ({page}) => {
  const f = await canonicalTalkFixture(page,{agent:true,selectedWindowHost:true});
  await page.getByRole('button',{name:'Talk',exact:true}).click();
  await utterance(page,'Please open an editor.',0);
  await expect.poll(()=>f.submissions().length).toBe(1);
  const config = f.commands.find(command=>command.kind==='configure_conversation');
  expect(config?.payload.preferences.restrictions).toMatchObject({computer:true,computer_scope:'selected_window',computer_approval_mode:'ask_every_time'});
  expect(f.commands.indexOf(config)).toBeLessThan(f.commands.indexOf(f.submissions()[0]));
});

test('spoken Stop targets the editor work after its foreground reply completed', async ({page}) => {
  const f = await canonicalTalkFixture(page, {agent:true});
  const runID = 'run-' + 'c'.repeat(32);
  const workID = f.conversation.focused_work_id;
  const commands: unknown[] = [];
  await page.route('**/api/v2/work-items/' + workID, route => route.fulfill({json:{
    work:{id:workID,run_id:runID,revision:4},run:{run_id:runID,status:'running',steps:[],model:'fixture',prompt:'Edit the workshop list'},
  }}));
  await page.route('**/api/v2/work-items/' + workID + '/commands', route => {
    commands.push(route.request().postDataJSON());
    return route.fulfill({status:202,json:{}});
  });
  Object.assign(f.inputs[0], {created_work_id:workID});
  f.complete(0,'I started your packing list.');
  await expect(page.locator('.conversation-work-details')).toBeAttached();
  await page.getByRole('button', {name:'Talk',exact:true}).click();
  await utterance(page,'Cancel this job.',0);
  await expect.poll(()=>commands.length).toBe(1);
  expect(commands[0]).toMatchObject({kind:'stop',target_id:workID,expected_revision:4});
  expect(f.submissions()).toEqual([]);
});

for(const agent of [false,true])test(`explicit spoken correction and side question preserve active canonical ${agent?'agent':'conversation'} work`,async({page})=>{
  const general={instructions:'Introduce yourself as Optimus.'};
  await page.addInitScript(generation=>localStorage.setItem('offgrid.chat.preferences:local',JSON.stringify({generation})),general);
  const f=await canonicalTalkFixture(page,{agent});
  // Entering Talk during work must not hide the existing explicit job Stop.
  await expect(page.getByRole('button',{name:'Stop',exact:true})).toBeVisible();
  if(!agent){
    await page.locator('.composer-context-menu > button').click();
    await page.locator('.composer-input-mode select').selectOption('new_work');
    await page.keyboard.press('Escape');
  }
  await page.getByRole('button',{name:'Talk',exact:true}).click();
  await utterance(page,'Actually, use the offline option.',0);
  await expect.poll(()=>f.submissions().length).toBe(1);
  const first=f.submissions()[0];
  expect(first.target_id).toBe(f.conversation.id);
  expect(first.payload).toMatchObject({content:'Actually, use the offline option.',origin:'dictation'});
  expect(first.payload.generation).toEqual(agent ? undefined : general);
  expect(first.payload.intent).toBeUndefined();
  await expect(page.getByRole('button',{name:'Talk now',exact:true})).toBeVisible();
  expect(await page.evaluate(()=>(window as any).mic.starts)).toBe(1);
  await page.getByRole('button',{name:'Talk now',exact:true}).click();
  await expect.poll(()=>page.evaluate(()=>(window as any).mic.starts)).toBe(2);
  f.complete(1,'Older correction response.');
  await expect(page.locator('.message.assistant').last()).toContainText('Older correction response.');
  expect(f.spoken).toEqual([]);
  await utterance(page,'What will that cost?',1);
  await expect.poll(()=>f.submissions().length).toBe(2);
  expect(f.submissions()[1].request_id).not.toBe(first.request_id);
  expect(f.submissions()[1].payload).toMatchObject({content:'What will that cost?',origin:'dictation'});
  expect(f.submissions()[1].payload.generation).toEqual(agent ? undefined : general);
  expect(f.submissions()[1].payload.intent).toBeUndefined();
  expect(f.conversation.focused_work_id).toBe('existing-work');
  expect(f.inputs[0]).toMatchObject({id:'original-input',run_id:'existing-run',run_status:'running'});
  expect(f.commands.some(command=>command.kind==='stop')).toBe(false);
  expect(f.writes.filter(path=>/\/(generate|agent-turn)$/.test(path))).toEqual([]);
  f.complete(2,'The cost is unchanged.');
  await expect.poll(()=>f.spoken).toEqual(['The cost is unchanged.']);
  await expect.poll(()=>page.evaluate(()=>(window as any).players.length)).toBe(1);
  await page.evaluate(()=>(window as any).players[0].dispatchEvent(new Event('ended')));
  await expect.poll(()=>page.evaluate(()=>(window as any).mic.starts)).toBe(3);
  await page.getByRole('button',{name:'Stop Talk',exact:true}).click();
  await expect(page.locator('.talk-surface')).toHaveCount(0);
  expect(f.commands.filter(command=>command.kind==='stop')).toHaveLength(0);
  expect(f.submissions()).toHaveLength(2);
});

test('lost spoken correction acknowledgment pauses with the retained draft and never resubmits on reload',async({page})=>{
  const f=await canonicalTalkFixture(page,{lost:true});
  await page.getByRole('button',{name:'Talk',exact:true}).click();
  await utterance(page,'Keep this correction for review.',0);
  await expect.poll(()=>f.submissions().length).toBe(1);
  await expect(page.locator('.talk-surface-copy').getByRole('status')).toContainText('Talk paused');
  await expect(page.locator('.composer textarea')).toHaveValue('Keep this correction for review.');
  const request=f.submissions()[0].request_id;
  expect(f.inputs.filter(input=>input.request_id===request)).toHaveLength(1);
  expect(f.commands.some(command=>command.kind==='stop')).toBe(false);
  await page.reload();
  await expect(page.locator('.canonical-response-summary')).toBeVisible();
  await expect(page.locator('.composer textarea')).toHaveValue('Keep this correction for review.');
  expect(f.submissions()).toHaveLength(1);
  expect(await page.evaluate(()=>(window as any).mic.permissions)).toBe(0);
  expect(f.writes.filter(path=>/\/(generate|agent-turn)$/.test(path))).toEqual([]);
});

test('ending explicit correction capture sends no partial utterance and preserves normal job Stop',async({page})=>{
  const f=await canonicalTalkFixture(page);
  await page.getByRole('button',{name:'Talk',exact:true}).click();
  await expect.poll(()=>page.evaluate(()=>(window as any).mic.starts)).toBe(1);
  await page.getByRole('button',{name:'Stop Talk',exact:true}).click();
  await expect(page.locator('.talk-surface')).toHaveCount(0);
  expect(f.commands.filter(command=>command.kind==='stop')).toHaveLength(0);
  await page.getByRole('button',{name:'Stop',exact:true}).click();
  await expect.poll(()=>f.commands.filter(command=>command.kind==='stop').length).toBe(1);
  expect(f.submissions()).toHaveLength(0);
  expect(await page.evaluate(()=>(window as any).mic.pending.length)).toBe(0);
  expect(await page.evaluate(()=>(window as any).mic.stops)).toBeGreaterThan(0);
});

for(const staleNewWork of [false,true])test(`spoken worker answer re-arms listening without a new reply in ${staleNewWork?'stale new-work':'automatic'} mode`,async({page})=>{
  const f=await canonicalTalkFixture(page,{question:true});
  await expect(page.locator('.composer-question')).toContainText('Use the offline option?');
  if(staleNewWork){
    await page.locator('.composer-context-menu > button').click();
    await page.locator('.composer-input-mode select').selectOption('new_work');
    await page.keyboard.press('Escape');
  }
  await page.getByRole('button',{name:'Talk',exact:true}).click();
  await utterance(page,'Yes, use the offline option.',0);
  await expect.poll(()=>f.submissions().length).toBe(1);
  expect(f.submissions()[0].payload).toMatchObject({intent:'answer',question_id:'worker-question',focused_work_id:'existing-work',origin:'dictation'});
  await expect.poll(()=>page.evaluate(()=>(window as any).mic.starts)).toBe(2);
  await expect(page.locator('.talk-surface-copy [role=status]')).toHaveText('Listening');
  expect(f.inputs[1]).toMatchObject({incorporation:'worker_answer',state:'responded'});
  expect(f.inputs[1].run_id).toBeUndefined();
  expect(f.spoken).toEqual([]);
  expect(f.commands.some(command=>command.kind==='stop')).toBe(false);
  expect(f.writes.filter(path=>/\/(generate|agent-turn)$/.test(path))).toEqual([]);
});

test('Chat leaves an accepted voice turn running and returns keyboard focus to the draft', async ({page})=>{
  const fixture=await canonicalTalkFixture(page);
  const primary=page.locator('.composer-actions > button:last-child');
  await expect(primary).toHaveAccessibleName('Stop');
  await page.getByRole('button',{name:'Talk',exact:true}).click();
  await utterance(page,'Give me a short answer.',0);
  await expect.poll(()=>fixture.submissions().length).toBe(1);
  await page.locator('.talk-options').getByRole('button',{name:'Chat',exact:true}).click();
  await expect(page.locator('.composer textarea')).toBeFocused();
  fixture.complete(1,'A short answer.');
  await expect(page.locator('.message.assistant').last()).toContainText('A short answer.');
  expect(fixture.spoken).toEqual([]);
  expect(fixture.commands.filter(c=>c.kind==='stop')).toHaveLength(0);
  expect(await page.evaluate(()=>(window as any).mic.starts)).toBe(1);
});

test('delayed synthesis only announces speaking after playback begins', async({page})=>{
  const fixture=await canonicalTalkFixture(page);
  let ready!:()=>void;
  const release=new Promise<void>(resolve=>{ready=resolve;});
  await page.route('**/v1/audio/speech',async route=>{await release;await route.fulfill({contentType:'audio/wav',body:Buffer.alloc(100)});});
  await page.getByRole('button',{name:'Talk',exact:true}).click();
  await utterance(page,'Explain offline use.',0);
  await expect.poll(()=>fixture.submissions().length).toBe(1);
  fixture.complete(1,'Everything stays on this computer.');
  const surface=page.locator('.talk-surface'), status=surface.locator('.talk-surface-copy [role=status]');
  try {
    await expect(status).toHaveText('Preparing audio');
    await expect(surface.locator('.talk-visual')).toHaveAttribute('data-state','preparing');
    expect(await page.evaluate(()=>(window as any).players.length)).toBe(0);
  } finally { ready(); }
  await expect(status).toHaveText('Speaking');
  expect(await page.evaluate(()=>(window as any).players.length)).toBe(1);
});
