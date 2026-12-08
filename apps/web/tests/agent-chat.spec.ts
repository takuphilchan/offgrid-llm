import { expect, test, type Page } from '@playwright/test';
import {refreshWorkspace} from './helpers/workspace-actions';
import { agentProfilesText } from '../src/i18n/agent-profiles';
import { workspaceHelp } from '../src/i18n/workspace-help';
import { conversationWorkText } from '../src/i18n/conversation-work';
import { chatUncertainHint, chatWorkBlockerText } from '../src/i18n/chat-work-blocker';
import type { LocaleCode } from '../src/i18n';
import { executionWorkspaceText,executionNativeText,executionPolicyText,attachWorkspaceText } from '../src/i18n/execution-workspace';

const jobID = `run-${'b'.repeat(32)}`, model = 'local-chat-model';
const profile = { id:'writer', revision:1, actor:'local', workspace:'chat-agent-fixture', digest:'fixture', archived:false, created_at:'2026-10-13T00:00:00Z', settings:{ name:'Writer', description:'Write with evidence', model, max_iterations:10, instructions:'Keep it clear.', tools:[], knowledge:[], computer:false } };

test('on-demand access keeps an unused folder selector out of the composer',async({page})=>{
  const f=await fixture(page);
  await page.route('**/api/v2/system',route=>route.fulfill({json:{product:'offgrid',api_version:2,version:'fixture',workspace_id:'chat-agent-fixture',capabilities:['agent-profiles-v1','agent-conversations-v1','native-execution-preview-v1','execution-access-request-v1']}}));
  await page.goto('/ui/#/chat');await page.locator('.composer-context-menu > button').click();await page.getByRole('button',{name:'Agent',exact:true}).click();
  await page.getByRole('radio',{name:/Writer Write with evidence/}).check();await page.keyboard.press('Escape');
  await expect(page.locator('.composer .chat-execution-workspace')).toHaveCount(0);
  await expect(page.getByRole('button',{name:'Agent settings',exact:true})).toBeVisible();
  expect(f.submissions).toEqual([]);expect(f.commands).toEqual([]);
});

for(const locale of Object.keys(attachWorkspaceText) as LocaleCode[]) test(`on-demand folder access attaches once without computer consent in ${locale}`,async({page})=>{
  const f=await fixture(page,'waiting_for_input');
  f.setStatus('waiting_for_input',{pending_input:{id:'input-folder',call_id:'call-folder',kind:'workspace',mode:'read',target:'Local workspace'}});
  await page.addInitScript(value=>localStorage.setItem('offgrid.locale',value),locale);
  const resource={reference:{host:'approved-host',session:'session',grant:'grant',revision:1},backend:'local',root:'/disposable',directory:'.',permissions:{read:true,write:false,processes:false}};
  await page.route('**/api/v2/system',route=>route.fulfill({json:{product:'offgrid',api_version:2,version:'fixture',workspace_id:'chat-agent-fixture',capabilities:['agent-profiles-v1','agent-conversations-v1','native-execution-preview-v1','execution-access-request-v1']}}));
  await page.route('**/api/v2/execution/workspaces',route=>route.fulfill({json:{protocol:1,workspaces:[resource]}}));
  await page.setViewportSize({width:390,height:844});await page.goto('/ui/#/chat');
  const access=page.locator('.task-access');await expect(access).toBeVisible();
  expect(f.commands).toEqual([]);expect(f.submissions).toEqual([]);
  await access.getByRole('button',{name:executionWorkspaceText[locale].label,exact:true}).click();
  await page.getByRole('radio',{name:/approved-host/}).check();await page.keyboard.press('Escape');
  await access.getByRole('button',{name:attachWorkspaceText[locale],exact:true}).click();
  await expect.poll(()=>f.commands.length).toBe(1);
  expect(f.commands[0]).toEqual({action:'input',input_id:'input-folder',execution:resource.reference});expect(f.submissions).toEqual([]);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
});

test('desktop folder UI invokes only an access enum, pins the native grant and stops without submitting',async({page},info)=>{
  const f=await fixture(page);await desktopFixture(page);
  const resource={reference:{host:'desktop fixture',session:'native-session',grant:'native-grant',revision:1},backend:'local',root:'C:/disposable folder',directory:'.',permissions:{read:true,write:true,processes:false}};
  await page.addInitScript(resource=>{
    const state={starts:[] as unknown[],stops:0,state:'idle'};
    Object.assign(window,{executionFixture:state});
    Object.assign(window.electron!,{
      startExecutionWorkspace:async(request:unknown)=>{state.starts.push(request);state.state='ready';return {state:state.state,resource};},
      getExecutionWorkspace:async()=>({state:state.state,...(state.state==='ready'?{resource}:{})}),
      stopExecutionWorkspace:async()=>{state.stops++;state.state='stopped';return {state:state.state};},
    });
  },resource);
  await page.route('**/api/v2/system',route=>route.fulfill({json:{product:'offgrid',api_version:2,version:'fixture',workspace_id:'chat-agent-fixture',capabilities:['agent-profiles-v1','agent-conversations-v1','native-execution-preview-v1']}}));
  await page.route('**/api/v2/execution/workspaces',async route=>route.fulfill({json:{protocol:1,workspaces:await page.evaluate(()=> (window as any).executionFixture.state==='ready')?[resource]:[]}}));
  await page.goto('/ui/#/chat');await page.locator('.composer-context-menu > button').click();await page.getByRole('button',{name:'Agent',exact:true}).click();await page.getByRole('radio',{name:/Writer Write with evidence/}).check();await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');await page.locator('.composer-attachments-menu > button').click();
  await page.getByRole('button',{name:'Workspace',exact:true}).click();
  const panel=page.locator('.execution-workspace-panel');
  const heading=panel.locator('.execution-workspace-heading strong');
  const titleLines=await heading.evaluate(el=>{const range=document.createRange();range.selectNodeContents(el);return new Set([...range.getClientRects()].filter(rect=>rect.width>0).map(rect=>Math.round(rect.top))).size;});
  expect(titleLines).toBe(1);
  await expect(panel.getByRole('combobox',{name:executionNativeText.en.access})).toBeVisible();
  await expect(panel.getByText(executionNativeText.en.access,{exact:true})).toHaveCount(1);
  await expect(panel).not.toContainText('offgrid agent workspace start');
  await expect(panel).not.toContainText(executionWorkspaceText.en.local);
  await panel.getByRole('combobox').selectOption('trusted');
  await expect(panel).toContainText(executionWorkspaceText.en.local);
  await panel.getByRole('combobox').selectOption('edit');
  const choose=panel.getByRole('button',{name:executionNativeText.en.choose,exact:true});
  expect((await choose.boundingBox())!.width).toBeLessThan((await panel.boundingBox())!.width-32);
  await page.screenshot({path:info.outputPath('desktop-workspace-picker.png')});
  await page.getByRole('button',{name:executionNativeText.en.choose,exact:true}).click();
  await expect(page.getByRole('radio',{name:/desktop fixture/})).toBeChecked();
  expect(await page.evaluate(()=>(window as any).executionFixture.starts)).toEqual([{access:'edit'}]);expect(f.submissions).toEqual([]);
  await page.getByRole('button',{name:executionNativeText.en.stop,exact:true}).click();
  await expect(page.getByText(executionWorkspaceText.en.unavailable,{exact:true})).toBeVisible();expect(f.submissions).toEqual([]);
});

test('command activity preserves running, failed exit and incomplete output instead of claiming completion',async({page})=>{
  const f=await fixture(page,'interrupted');
  f.setStatus('interrupted',{steps:[{id:1,type:'action',tool_name:'workspace_process_start',tool_args:JSON.stringify({program:'go',arguments:['test','.']}),tool_result:JSON.stringify({receipt:{state:'dispatched',result:{state:'running',directory:'/workspace',exit_code:null}},text:'starting tests'})},{id:2,type:'action',tool_name:'workspace_process_wait',tool_result:JSON.stringify({receipt:{state:'complete',result:{state:'failed',exit_code:9,output_truncated:true}},text:'assertion failed'})}]});
  await page.goto('/ui/#/chat');const details=page.locator('.conversation-work-details');await details.locator(':scope > summary').click();
  await expect(details.locator('.execution-step').first()).toContainText('Running');await expect(details.locator('.execution-step').first()).toContainText('go test .');
  await expect(details.locator('.execution-step').last()).toContainText('Failed');await expect(details.getByText(`${executionPolicyText.en.exit}: 9`,{exact:true})).toBeVisible();await expect(details.getByText(executionPolicyText.en.incomplete,{exact:true})).toBeVisible();
  expect(f.submissions).toEqual([]);expect(f.commands).toEqual([]);
});

for(const locale of Object.keys(executionWorkspaceText) as LocaleCode[]) test(`input-source writes reuse localized edit activity in ${locale}`,async({page})=>{
  const f=await fixture(page,'interrupted');
  await page.addInitScript(value=>localStorage.setItem('offgrid.locale',value),locale);
  f.setStatus('interrupted',{steps:[{id:1,type:'action',tool_name:'workspace_write_from_input',tool_args:JSON.stringify({path:'result.txt',input:'request',after:'<content>',before:'</content>'}),tool_result:JSON.stringify({operation:'file_write',receipt:{state:'complete',result:{verified:true,bytes:45}},source_input:{version:1,input:'request',start_byte:10,end_byte:55},text:'Selected user-input bytes written and independently read back exactly.'})}]});
  await page.goto('/ui/#/chat');const details=page.locator('.conversation-work-details');await details.locator(':scope > summary').click();
  const step=details.locator('.execution-step');await expect(step.locator('strong')).toContainText(executionWorkspaceText[locale].edit);await expect(step.getByText('result.txt',{exact:true})).toBeVisible();
  await expect(step.getByRole('button',{name:/workspace_write_from_input/})).toBeVisible();
  await expect(page.locator('.inspect-text-dialog')).toHaveCount(0);
  expect(f.submissions).toEqual([]);expect(f.commands).toEqual([]);
});

test('approved execution selection is observation-only and pins one canonical submission', async ({page}) => {
  const f=await fixture(page);
  const reference={host:'fixture host',session:'session-reviewed',grant:'grant-reviewed',revision:2};
  let connected=true, grants=0;
  await page.route('**/api/v2/system',route=>route.fulfill({json:{product:'offgrid',api_version:2,version:'fixture',workspace_id:'chat-agent-fixture',capabilities:['agent-profiles-v1','agent-conversations-v1','task-first-agents-v2','durable-agent-events-v2','native-execution-preview-v1']}}));
  await page.route('**/api/v2/execution/**',route=>{
    if(route.request().method()!=='GET'){grants++;return route.fulfill({status:403,json:{error:'no implicit grant'}});}
    return route.fulfill({json:{protocol:1,workspaces:connected?[{reference,backend:'local',root:'C:/disposable workspace',directory:'.',permissions:{read:true,write:true,processes:true}}]:[]}});
  });
  await page.goto('/ui/#/chat');
  await page.locator('.composer-context-menu > button').click();await page.getByRole('button',{name:'Agent',exact:true}).click();
  await page.getByRole('radio',{name:/Writer Write with evidence/}).check();await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');await page.locator('.composer-attachments-menu > button').click();
  const selector=page.getByRole('button',{name:'Workspace',exact:true});await selector.click();
  await page.getByRole('radio',{name:/fixture host/}).check();await page.keyboard.press('Escape');await expect(selector).toBeFocused();
  expect(f.submissions).toHaveLength(0);expect(grants).toBe(0);
  connected=false;await selector.click();await expect(page.getByText(executionWorkspaceText.en.unavailable,{exact:true})).toBeVisible();await page.keyboard.press('Escape');
  await page.locator('.composer textarea').fill('List the approved folder.');await page.locator('.composer-actions').getByRole('button',{name:'Send',exact:true}).click();
  expect(f.submissions).toHaveLength(0);
  connected=true;await page.locator('.composer-attachments-menu > button').click();await selector.click();await page.getByRole('radio',{name:/fixture host/}).check();await page.keyboard.press('Escape');
  await page.locator('.composer-actions').getByRole('button',{name:'Send',exact:true}).click();
  await expect.poll(()=>f.submissions.length).toBe(1);expect(f.submissions[0].execution).toEqual(reference);expect(grants).toBe(0);
  await page.reload();expect(f.submissions).toHaveLength(1);
});

for(const locale of Object.keys(executionWorkspaceText) as LocaleCode[]) test(`execution controls explain unavailable authority in ${locale}`,async({page})=>{
  await fixture(page);await page.addInitScript(value=>localStorage.setItem('offgrid.locale',value),locale);
  await page.setViewportSize({width:390,height:844});await page.goto('/ui/#/chat');
  await page.locator('.composer-context-menu > button').click();await page.getByRole('button',{name:agentProfilesText[locale].selector,exact:true}).click();await page.getByRole('radio',{name:/Writer Write with evidence/}).check();await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');await page.locator('.composer-attachments-menu > button').click();
  const copy=executionWorkspaceText[locale];await page.getByRole('button',{name:copy.label,exact:true}).click();await expect(page.getByText(copy.unsupported,{exact:true})).toBeVisible();
  await expect(page.getByRole('radio',{name:copy.none,exact:true})).toBeChecked();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await page.keyboard.press('Escape');
});

async function fixture(page: Page, startStatus?: string, computer = false, initialPrompt = 'Prepare an outline.') {
  await page.addInitScript(() => { if (!localStorage.getItem('offgrid.locale')) localStorage.setItem('offgrid.locale','en'); localStorage.setItem('offgrid.onboarding.complete','true'); });
  let workspace='chat-agent-fixture', actor='', selectedProfile:any={...profile,settings:{...profile.settings,computer}};
  let status = startStatus ?? 'running', requestID = 'saved-turn-0001', prompt = initialPrompt, supported = true;
  let conversation: any = startStatus ? { name:'Existing work', model_id:model, messages:[], jobs:[{turn_id:requestID,job_id:jobID}], created_at:'2026-10-13T00:00:00Z', updated_at:'2026-10-13T00:00:00Z' } : null;
  let pending: any[] = [], extra: any = {}, cursor = 1;
  const submissions: any[] = [], commands: any[] = [], deletes: string[] = [];
  const run = () => ({ run_id:jobID, task_id:jobID, prompt, model, status, steps:[], output:status === 'completed' ? 'A saved, verified outline.' : '', can_steer:status === 'running', event_cursor:String(cursor), pending_instructions:pending, ...extra });
  const turn = () => ({ id:requestID, prompt, model, profile:'interactive', status, output:run().output, job_id:jobID, job_admission:'linked', agent:{id:profile.id,revision:profile.revision} });
  const commit = () => { conversation.messages = [{role:'user',content:prompt,turn_id:requestID,job_id:jobID}, {role:'assistant',content:run().output,turn_id:requestID,job_id:jobID}]; };
  await page.route('**/health', route => route.fulfill({json:{status:'healthy'}}));
  await page.route(/\/(?:api\/v2|v1)\//, async route => {
    const req = route.request(), url = new URL(req.url()), path = decodeURIComponent(url.pathname);
    let data: any = {};
    if (path === '/api/v2/system') data = { product:'offgrid',api_version:2,version:'fixture',workspace_id:workspace,capabilities:['agent-profiles-v1','task-first-agents-v2','durable-agent-events-v2', ...(supported ? ['agent-conversations-v1'] : [])] };
    else if (path === '/v1/system/config') data = {require_auth:false,version:'fixture'};
    else if (path === '/v1/users/me') data = actor ? {user:{id:actor,username:actor,role:'admin'},authenticated:true,auth_required:true,guest:false} : {user:null,authenticated:false,guest:true};
    else if (path === '/v1/models') data = {data:[{id:model,type:'chat',context_window:8192}]};
    else if (path === '/v1/rag/status') data = {enabled:true};
    else if (path === '/v1/audio/status') data = {tts:{available:true}};
    else if (path === '/api/v2/agent-profiles') data = {profiles:[selectedProfile]};
    else if (path === '/api/v2/jobs' || path === '/v1/agents/tasks') data = startStatus ? [{...run(),id:jobID,created_at:'2026-10-13T00:00:00Z',deletable:true}] : [];
    else if (path === '/api/v2/computer/sessions') data = {sessions:[]};
    else if (path === '/v1/sessions') {
      if (req.method() === 'POST') { const body=req.postDataJSON(); conversation = {name:body.name, model_id:model, messages:[],jobs:[],created_at:'2026-10-13T00:00:00Z',updated_at:'2026-10-13T00:00:00Z'}; data=conversation; }
      else data = {sessions:conversation ? [conversation] : []};
    } else if (path.startsWith('/v1/sessions/')) {
      if (path.endsWith('/generate')) {
        const body = req.postDataJSON(); submissions.push(body); requestID=body.request_id; prompt=body.content;
        conversation.jobs=[{turn_id:requestID,job_id:jobID}];
        return route.fulfill({status:202,json:{turn:turn(),job:run()}});
      }
      if (path.endsWith('/turn/recover')) { commands.push({action:'recover'}); commit(); data={turn:turn(),job:run()}; }
      else if (path.endsWith('/turn')) data = {turn:conversation?.jobs.length ? turn() : null,job:conversation?.jobs.length ? run() : undefined};
      else if (req.method() === 'DELETE') { deletes.push(url.searchParams.get('work') ?? ''); if (!url.searchParams.has('work') && !['completed','failed','cancelled'].includes(status)) return route.fulfill({status:409,json:{error:'Active work requires an explicit choice'}}); conversation=null; data={success:true}; }
      else data = conversation;
    } else if (path.startsWith(`/api/v2/jobs/${jobID}`)) {
      if (req.method() === 'POST') {
        const action = path.split('/').pop()!, body = req.postDataJSON(); commands.push({action,...body});
        if (action === 'steer') pending=[{request_id:body.request_id,text:body.instruction,at:'2026-10-13T00:00:00Z'}];
        if (action === 'cancel') status='cancelled';
        if (action === 'pause') status='interrupted';
        if (action === 'input') { status='running'; extra={}; }
        cursor++; data=run();
      } else if (path.endsWith('/events')) return route.fulfill({contentType:'text/event-stream',body:`data: ${JSON.stringify({...run(),type:'snapshot'})}\n\n`});
      else data=run();
    }
    return route.fulfill({json:data});
  });
  return { submissions, commands, deletes, setMessages:(messages:any[])=>{if(conversation)conversation.messages=messages;}, setStatus:(value:string,fields:any={})=>{status=value;extra=fields;cursor++;}, complete:(saved=true)=>{status='completed';cursor++;if(saved)commit();}, unsupported:()=>{supported=false;}, profile:(settings:any)=>{selectedProfile={...selectedProfile,settings:{...selectedProfile.settings,...settings}};}, identity:(nextWorkspace:string,nextActor='')=>{workspace=nextWorkspace;actor=nextActor;conversation=null;} };
}

test('small upward scroll stays put when output grows and Latest resumes following', async ({page}) => {
  const f=await fixture(page,'completed');
  f.setMessages(Array.from({length:18},(_,i)=>({role:i%2?'assistant':'user',content:`Message ${i}: ${'content '.repeat(30)}`})));
  await page.setViewportSize({width:1280,height:800});
  await page.goto('/ui/#/chat');
  const pane=page.locator('.conversation');
  const distance=()=>pane.evaluate(el=>el.scrollHeight-el.clientHeight-el.scrollTop);
  await expect.poll(distance).toBeLessThan(2);
  await pane.hover(); await page.mouse.wheel(0,-48);
  await expect.poll(distance).toBeGreaterThan(30);
  const pausedAt=await pane.evaluate(el=>el.scrollTop);
  await page.evaluate(()=>{
    const growth=document.createElement('div');growth.style.height='220px';growth.textContent='Streaming answer continues';
    document.querySelector('.conversation-content')?.append(growth);
  });
  await expect.poll(()=>pane.evaluate(el=>el.scrollTop)).toBe(pausedAt);
  await expect(page.locator('.chat-latest')).toBeVisible();
  await page.locator('.chat-latest').click();
  await expect.poll(distance).toBeLessThan(2);
  await pane.focus(); await page.keyboard.press('Home');
  await expect.poll(()=>pane.evaluate(el=>el.scrollTop)).toBe(0);
  await expect(pane).toBeFocused();
  await expect(pane).toHaveCSS('outline-style', 'none');
  await expect(pane).toHaveCSS('background-size', '32px 2px');
  await page.keyboard.press('End');
  await expect.poll(distance).toBeLessThan(2);
});

for(const [locale,theme,width] of [['en','light',1160],['ar','dark',420]] as const) test(`Chat keeps content away from the scrollbar when computer access starts in ${locale}`,async({page},info)=>{
  await page.setViewportSize({width,height:720});
  const f=await fixture(page,'completed',true);
  f.setMessages(Array.from({length:24},(_,i)=>({role:i%2?'user':'assistant',content:`${i+1}. ${i%2?'Write me a Python program.':'I saved the workshop list.'}`})));
  await page.addInitScript(({locale,theme})=>{localStorage.setItem('offgrid.locale',locale);localStorage.setItem('offgrid.theme',theme);},{locale,theme});
  let session=false;
  await page.route('**/api/v2/computer/sessions',r=>r.fulfill({json:{sessions:session?[{id:'editor',origin:'Demo editor',driver:'windows-uia',state:'in_use',desktop:true,approval_mode:'full_task',remaining_actions:12}]:[]}}));
  await page.goto('/ui/#/chat');
  const pane=page.locator('.conversation');
  await expect(page.getByText('24. Write me a Python program.',{exact:true})).toBeVisible();
  const bounds=()=>pane.evaluate(el=>{
    const box=el.getBoundingClientRect();
    const bubble=el.querySelector('.message.user .message-body')!.getBoundingClientRect();
    const rtl=getComputedStyle(el).direction==='rtl';
    return {top:box.top,height:el.clientHeight,overflows:el.scrollHeight>el.clientHeight,rtl,
      gap:rtl?bubble.left-(box.left+el.clientLeft):box.left+el.clientLeft+el.clientWidth-bubble.right};
  });
  const before=await bounds();
  expect(before.overflows).toBe(true); expect(before.rtl).toBe(locale==='ar');
  expect(before.gap).toBeGreaterThanOrEqual(15);
  session=true;
  await expect(page.locator('.composer-device-control button')).toBeVisible({timeout:15_000});
  await expect(page.locator('.workspace > .computer-activity')).toHaveCount(0);
  await expect(page.locator('.command-trigger > span')).toBeHidden();
  const after=await bounds();
  expect(after.top).toBe(before.top); expect(after.height).toBe(before.height);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth)).toBeLessThanOrEqual(1);
  await page.screenshot({path:info.outputPath('chat-device-'+theme+'.png'),animations:'disabled'});
});

test('Chat follows growing activity without scrolling the page or stealing a manual scroll-up', async ({page}) => {
  const f=await fixture(page,'completed');
  f.setMessages(Array.from({length:18},(_,i)=>({role:i%2?'assistant':'user',content:`Message ${i}: ${'content '.repeat(30)}`})));
  await page.setViewportSize({width:1280,height:800});
  await page.goto('/ui/#/chat');
  await expect(page.getByText('Message 17:',{exact:false})).toBeAttached();
  const pane=page.locator('.conversation');
  await expect.poll(()=>pane.evaluate(el=>el.scrollHeight-el.clientHeight-el.scrollTop)).toBeLessThan(2);
  await page.evaluate(()=>{
    const notice=document.createElement('aside'); notice.className='computer-activity'; notice.textContent='Application connected'; notice.style.height='96px';
    document.querySelector('.workspace > .topbar')?.after(notice);
  });
  await expect.poll(()=>pane.evaluate(el=>el.scrollHeight-el.clientHeight-el.scrollTop)).toBeLessThan(2);
  expect(await page.evaluate(()=>document.documentElement.scrollHeight-document.documentElement.clientHeight)).toBeLessThanOrEqual(1);
  expect(await pane.evaluate(el=>getComputedStyle(el,'::-webkit-scrollbar').width)).toBe('10px');
  await pane.hover(); await page.mouse.wheel(0,-1500);
  await expect.poll(()=>pane.evaluate(el=>el.scrollHeight-el.clientHeight-el.scrollTop)).toBeGreaterThan(1000);
  const pausedAt=await pane.evaluate(el=>el.scrollTop);
  await page.evaluate(()=>{
    const growth=document.createElement('div');growth.style.height='220px';growth.textContent='New activity details';
    document.querySelector('.conversation-content')?.append(growth);
  });
  await expect.poll(()=>pane.evaluate(el=>el.scrollTop)).toBe(pausedAt);
  await pane.hover(); await page.mouse.wheel(0,5000);
  await expect.poll(()=>pane.evaluate(el=>el.scrollHeight-el.clientHeight-el.scrollTop)).toBeLessThan(2);
  await page.evaluate(()=>{
    const growth=document.createElement('div');growth.style.height='220px';growth.textContent='More activity details';
    document.querySelector('.conversation-content')?.append(growth);
  });
  await expect.poll(()=>pane.evaluate(el=>el.scrollHeight-el.clientHeight-el.scrollTop)).toBeLessThan(2);
});

test('Chat pins the selected profile, steers the same job, and reload is observation-only', async ({ page }) => {
  const f = await fixture(page);
  await page.goto('/ui/#/chat');
  await page.locator('.composer-context-menu > button').click();
  const selector = page.getByRole('button',{name:'Agent',exact:true});
  await selector.click();
  await page.getByRole('radio',{name:/Writer Write with evidence/}).check();
  await page.keyboard.press('Escape');
  await expect(selector).toBeFocused();
  await page.locator('.composer textarea').fill('Prepare an outline.');
  await page.locator('.composer-actions').getByRole('button',{name:'Send',exact:true}).click();
  await expect(page.getByRole('region',{name:'Agent activity'})).toContainText('Running');
  expect(f.submissions).toHaveLength(1);
  expect(f.submissions[0]).toMatchObject({agent:{id:'writer',revision:1},model_id:model});
  await page.locator('.composer textarea').fill('Use three sections.');
  await page.getByRole('button',{name:'Send instruction',exact:true}).click();
  await expect(page.getByRole('region',{name:'Agent activity'})).toContainText('Instruction queued');
  expect(f.commands[0]).toMatchObject({action:'steer',instruction:'Use three sections.'});
  await page.reload();
  await expect(page.getByRole('region',{name:'Agent activity'})).toContainText('Running');
  expect(f.submissions).toHaveLength(1); expect(f.commands).toHaveLength(1);
  await expect(page.getByRole('heading',{name:'Prepare an outline.',exact:true})).toHaveCount(0);
  f.complete();
  await page.reload();
  await expect(page.getByText('A saved, verified outline.',{exact:true})).toHaveCount(1);
  await expect(page.getByRole('textbox',{name:/outcome/i})).toHaveCount(0);
  expect(f.commands).toHaveLength(1); expect(f.submissions).toHaveLength(1);
});

test('Chat exposes specialist handoffs without expanding technical payloads', async ({page}) => {
  const f=await fixture(page,'waiting_for_children');
  f.setStatus('waiting_for_children',{children:[
    {id:`run-${'c'.repeat(32)}`,spec:{key:'research',goal:'Research sources',depends_on:[],tools:[],profile_id:'researcher'}},
    {id:`run-${'d'.repeat(32)}`,spec:{key:'draft',goal:'Draft the document',depends_on:['research'],tools:[],profile_id:'writer'}},
  ]});
  await page.goto('/ui/#/chat');
  const activity=page.getByRole('region',{name:'Agent activity'});
  await expect(activity.locator('.specialist-row summary').filter({hasText:'Research sources'})).toBeVisible();
  await expect(activity.locator('.specialist-row summary').filter({hasText:'Draft the document'})).toBeVisible();
  await activity.locator('.specialist-row summary').filter({hasText:'Research sources'}).click();
  await expect(activity.locator('.specialist-row').first().getByRole('link', {name:'Inspect work'})).toHaveAttribute('href', `#/agents/task/run-${'c'.repeat(32)}`);
  await expect(activity.locator('.conversation-work-details')).not.toHaveAttribute('open');
  expect(f.submissions).toEqual([]);
  f.complete();
  await page.reload();
  const finalAnswer=page.locator('.message.assistant').filter({hasText:'A saved, verified outline.'});
  await expect(finalAnswer).toHaveCount(1);
  await expect(page.locator('.conversation-work-delegates .specialist-row')).toHaveCount(2);
  expect(await activity.evaluate((work,answer)=>!!(work.compareDocumentPosition(document.querySelector(answer)!) & Node.DOCUMENT_POSITION_FOLLOWING),'.message.assistant')).toBe(true);
  await activity.locator('.conversation-work-details > summary').click();
  await expect(activity.locator('.conversation-work-delegates')).toHaveCount(1);
});

test('Chat steers delegated work and reload never resubmits the correction', async ({page}) => {
  const f=await fixture(page,'waiting_for_children');
  f.setStatus('waiting_for_children',{can_steer:true,children:[
    {id:`run-${'c'.repeat(32)}`,spec:{key:'research',goal:'Research sources',depends_on:[],tools:[]}},
  ]});
  await page.goto('/ui/#/chat');
  await page.locator('.composer textarea').fill('Use the revised source count.');
  await page.getByRole('button',{name:'Send instruction',exact:true}).click();
  await expect.poll(()=>f.commands.length).toBe(1);
  expect(f.commands[0]).toMatchObject({action:'steer',instruction:'Use the revised source count.'});
  await page.reload();
  await expect(page.getByRole('region',{name:'Agent activity'})).toBeVisible();
  expect(f.commands).toHaveLength(1);
  expect(f.submissions).toHaveLength(0);
});

test('Chat restores accepted restrictions and specialization from service state after reload',async({page})=>{
  const f=await fixture(page,'completed',true);
  const pinned={...profile,settings:{...profile.settings,computer:true,tools:[{provider:'builtin',tool:'calculator',schema_revision:'v1',location:'service'}]}};
  f.setStatus('completed',{conversation_configuration:{version:1,profile:pinned,model,restrictions:{tools:[],computer:false}}});
  for(let visit=0;visit<2;visit++) {
    if(visit===0) await page.goto('/ui/#/chat'); else await page.reload();
    await page.locator('.composer-context-menu > button').click();
    await page.getByRole('button',{name:'Agent settings',exact:true}).click();
    await expect(page.getByRole('checkbox',{name:/calculator/})).not.toBeChecked();
    await expect(page.getByRole('checkbox',{name:new RegExp(agentProfilesText.en.computer)})).not.toBeChecked();
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
  }
  expect(f.commands).toEqual([]);expect(f.submissions).toEqual([]);
  await page.locator('.composer textarea').fill('Continue with the same restrictions.');
  await page.locator('.composer-actions').getByRole('button',{name:'Send',exact:true}).click();
  await expect.poll(()=>f.submissions.length).toBe(1);
  expect(f.submissions[0]).toMatchObject({agent:{id:pinned.id,revision:pinned.revision},restrictions:{tools:[],computer:false}});
});

async function desktopFixture(page: Page, deferred = false) {
  await page.addInitScript(({ deferred }) => {
    const state = { starts:0, enables:0, stops:0, release: (() => {}) as () => void };
    Object.assign(window, { desktopFixture:state, electron:{
      isDesktop:true, platform:'win32', desktopComputerProtocol:3, desktopSessionReuseProtocol:1,
      getApiUrl:async()=>location.origin, getVersion:async()=>'fixture', getServerStatus:async()=>true,
      getSystemTheme:async()=>'light', onThemeChange:()=>()=>{}, getComputerStatus:async()=>({state:'idle',installed:true}),
      getDesktopAccess:async()=>({enabled:!deferred,workspace:'chat-agent-fixture'}),
      enableDesktopAccess:async()=>{state.enables++;return {enabled:true,workspace:'chat-agent-fixture'};},
      startComputerDesktop:async()=>{state.starts++;if(deferred)await new Promise<void>(resolve=>{state.release=resolve;});return {state:'ready',target:{id:'desktop-host',scope:'desktop'}};},
      stopComputerAccess:async()=>{state.stops++;return {state:'stopped'};},
      stopComputerBrowser:async()=>{state.stops++;return {state:'stopped'};},
    }});
  }, {deferred});
}

const desktopInput = {requested_computer_scope:'desktop',requested_computer_approval_mode:'full_task',pending_input:{id:'desktop-input',kind:'computer',mode:'desktop'}};
async function sendWithWriter(page: Page, prompt = 'Open an application.') {
  await page.locator('.composer-context-menu > button').click();await page.getByRole('button',{name:'Agent',exact:true}).click();
  await page.getByRole('radio',{name:/Writer Write with evidence/}).check();
  await page.keyboard.press('Escape');
  await page.locator('.composer textarea').fill(prompt);
  await page.locator('.composer-actions').getByRole('button',{name:'Send',exact:true}).click();
}

for (const mode of ['desktop', 'app']) test(`Chat continues a live ${mode} request once with remembered access, without another consent`, async ({page}) => {
  const f=await fixture(page,undefined,true); await desktopFixture(page);
  f.setStatus('waiting_for_input',{...desktopInput,pending_input:{...desktopInput.pending_input,mode,target:'Microsoft Edge'}});
  await page.goto('/ui/#/chat'); await sendWithWriter(page);
  await expect.poll(()=>f.commands.filter(c=>c.action==='input').length).toBe(1);
  expect(await page.evaluate(()=>({starts:(window as any).desktopFixture.starts,enables:(window as any).desktopFixture.enables}))).toEqual({starts:1,enables:0});
  await page.reload(); await expect(page.getByRole('region',{name:'Agent activity'})).toContainText('Running');
  expect(await page.evaluate(()=>(window as any).desktopFixture.starts)).toBe(0);
  expect(f.submissions).toHaveLength(1); expect(f.commands).toHaveLength(1);
});

for (const variant of ['selected-window', 'managed-browser', 'recovery']) test(`remembered Full access does not automatically attach ${variant} work`, async ({page}) => {
  const f=await fixture(page,undefined,true); await desktopFixture(page);
  f.setStatus('waiting_for_input',{
    ...desktopInput,
    requested_computer_scope:variant==='selected-window'?'selected_window':'desktop',
    pending_input:{...desktopInput.pending_input,mode:variant==='managed-browser'?'browser':'app',target:'Microsoft Edge',
      ...(variant==='recovery'?{previous_session:'previous-host'}:{})},
  });
  await page.goto('/ui/#/chat'); await sendWithWriter(page);
  await expect(page.getByRole('region',{name:'Agent activity'})).toContainText('Access needed');
  expect(await page.evaluate(()=>({starts:(window as any).desktopFixture.starts,enables:(window as any).desktopFixture.enables}))).toEqual({starts:0,enables:0});
  expect(f.commands).toEqual([]); expect(f.submissions).toHaveLength(1);
});

test('reopening pending desktop access is observation-only even with remembered Full access', async ({page}) => {
  const f=await fixture(page,'waiting_for_input',true); await desktopFixture(page);
  f.setStatus('waiting_for_input',desktopInput);
  await page.goto('/ui/#/chat');
  await expect(page.getByRole('button',{name:'Allow desktop access',exact:true})).toBeVisible();
  expect(await page.evaluate(()=>(window as any).desktopFixture.starts)).toBe(0);
  expect(f.commands).toEqual([]); expect(f.submissions).toEqual([]);
});

test('a conversational Chat response never requests desktop access', async ({page}) => {
  const f=await fixture(page,undefined,true); await desktopFixture(page);
  f.setStatus('completed',{outcome:'answer_only'});
  await page.goto('/ui/#/chat'); await sendWithWriter(page,'Hello');
  await expect(page.getByRole('region',{name:'Agent activity'})).toBeVisible();
  expect(await page.evaluate(()=>({starts:(window as any).desktopFixture.starts,enables:(window as any).desktopFixture.enables}))).toEqual({starts:0,enables:0});
  expect(f.commands).toEqual([]);
});

test('Stop while Chat waits for consent cannot start input after a late consent reply', async ({page}) => {
  const f=await fixture(page,undefined,true); await desktopFixture(page,true);
  f.setStatus('waiting_for_input',desktopInput);
  await page.goto('/ui/#/chat'); await sendWithWriter(page);
  const allow=page.getByRole('button',{name:'Allow desktop access',exact:true});
  await expect(allow).toBeVisible();
  expect(await page.evaluate(()=>(window as any).desktopFixture.enables)).toBe(0);
  await allow.click();
  await expect.poll(()=>page.evaluate(()=>(window as any).desktopFixture.starts)).toBe(1);
  expect(await page.evaluate(()=>(window as any).desktopFixture.enables)).toBe(0);
  await page.getByRole('region',{name:'Agent activity'}).getByRole('button',{name:'Stop',exact:true}).first().click();
  await expect.poll(()=>f.commands.some(c=>c.action==='cancel')).toBe(true);
  await page.evaluate(()=>(window as any).desktopFixture.release());
  await expect(page.getByRole('region',{name:'Agent activity'})).toContainText('Cancelled');
  expect(await page.evaluate(()=>(window as any).desktopFixture.starts)).toBe(1);
  expect(f.commands.filter(c=>c.action==='input')).toEqual([]);
});

test('lost final persistence attaches the saved result without another submission', async ({ page }) => {
  const f = await fixture(page,'completed');
  await page.goto('/ui/#/chat');
  await expect(page.getByRole('button',{name:'Attach saved result',exact:true})).toBeVisible();
  await page.getByRole('button',{name:'Attach saved result',exact:true}).click();
  await expect(page.getByText('A saved, verified outline.',{exact:true})).toHaveCount(1);
  await expect(page.getByRole('button',{name:'Attach saved result',exact:true})).toHaveCount(0);
  expect(f.submissions).toEqual([]); expect(f.commands).toEqual([{action:'recover'}]);
});

test('blocked conversation offers recovery without the generic Enter error and preserves its draft', async ({page}, info) => {
  const f = await fixture(page, 'uncertain');
  f.setStatus('uncertain', {uncertain_call:{tool:'skill_draft',arguments:{}},uncertain_call_id:'call-1'});
  await page.goto('/ui/#/chat');
  const blocker = page.locator('.chat-work-blocker'), draft = page.locator('.composer textarea');
  await expect(blocker).toContainText(chatUncertainHint.en);
  await page.screenshot({path:info.outputPath('blocked-conversation.png')});
  await draft.fill('A separate question — café 日本語');
  await draft.press('Enter');
  await expect(page.locator('.conversation-work')).toBeFocused();
  await expect(page.getByText(conversationWorkText.en.unavailable, {exact:true})).toHaveCount(0);
  await expect(draft).toHaveValue('A separate question — café 日本語');
  await expect(page.locator('.composer-actions button').last()).toBeDisabled();
  await blocker.getByRole('button', {name:'New chat', exact:true}).click();
  await expect(blocker).toHaveCount(0);
  await expect(draft).toHaveValue('');
  await page.getByRole('button', {name:'Existing work', exact:true}).click();
  await expect(draft).toHaveValue('A separate question — café 日本語');
  await expect(blocker).toBeVisible();
  expect(f.submissions).toEqual([]); expect(f.commands).toEqual([]);
});

test('blocked guidance clears when the canonical task settles without a reload', async ({page}) => {
  const f = await fixture(page, 'interrupted');
  await page.goto('/ui/#/chat');
  const blocker = page.locator('.chat-work-blocker'), draft = page.locator('.composer textarea');
  await expect(blocker).toBeVisible(); await draft.fill('My next question');
  f.complete();
  await expect(blocker).toHaveCount(0);
  await expect(page.locator('.composer-actions button').last()).toBeEnabled();
  await expect(draft).toHaveValue('My next question');
  expect(f.submissions).toEqual([]); expect(f.commands).toEqual([]);
});

test('blocked guidance yields to service-authorized steering without stale errors', async ({page}) => {
  const f = await fixture(page, 'interrupted');
  await page.goto('/ui/#/chat');
  await expect(page.locator('.chat-work-blocker')).toBeVisible();
  f.setStatus('running', {can_steer:true});
  await expect(page.locator('.chat-work-blocker')).toHaveCount(0);
  await page.locator('.composer textarea').fill('A safe correction');
  await page.getByRole('button', {name:'Send instruction',exact:true}).click();
  await expect.poll(()=>f.commands.length).toBe(1);
  expect(f.commands[0]).toMatchObject({action:'steer',instruction:'A safe correction'});
  expect(f.submissions).toEqual([]);
});

for (const [state, index] of [['waiting_for_input',1],['waiting_for_approval',2],['waiting_for_children',3]] as const) test(`blocked ${state} guidance identifies the actual wait`, async ({page}) => {
  const f = await fixture(page, state);
  await page.goto('/ui/#/chat');
  const blocker = page.locator('.chat-work-blocker');
  await expect(blocker).toContainText(chatWorkBlockerText.en[index]);
  await blocker.getByRole('button',{name:'Inspect work',exact:true}).click();
  await expect(page.locator('.conversation-work')).toBeFocused();
  expect(f.commands).toEqual([]); expect(f.submissions).toEqual([]);
});

for(const locale of Object.keys(chatWorkBlockerText) as LocaleCode[]) test(`blocked-work controls fit narrow ${locale} layouts`,async({page})=>{
  const f=await fixture(page,'waiting_for_children');
  await page.addInitScript(value=>localStorage.setItem('offgrid.locale',value),locale);
  await page.setViewportSize({width:390,height:844}); await page.goto('/ui/#/chat');
  const blocker=page.locator('.chat-work-blocker');
  await expect(blocker).toContainText(chatWorkBlockerText[locale][3]);
  await blocker.getByRole('button').first().click();
  await expect(page.locator('.conversation-work')).toBeFocused();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  expect(f.commands).toEqual([]);expect(f.submissions).toEqual([]);
});

for (const state of ['pending','waiting_for_children','waiting_for_approval','failed','uncertain','interrupted','cancelled']) test(`inline ${state} work does not dispatch or hide its recovery boundary`, async ({ page }) => {
  const f = await fixture(page,state);
  if(state==='waiting_for_approval') f.setStatus(state,{pending_approval:{id:'approval',tool:'write_file',arguments:{path:'allowed/file'},expires_at:'2099-01-01T00:00:00Z'}});
  if(state==='uncertain') f.setStatus(state,{uncertain_call:{tool:'type_text',arguments:{text:'exact text'}},uncertain_call_id:'call-1'});
  if(state==='failed') f.setStatus(state,{error:'Provider is unavailable. No retry was sent.'});
  await page.goto('/ui/#/chat');
  await expect(page.getByRole('region',{name:'Agent activity'})).toBeVisible();
  if(state==='uncertain') { await expect(page.getByText(conversationWorkText.en.uncertain,{exact:true})).toBeVisible(); await expect(page.getByRole('textbox',{name:'Report what you observed',exact:true})).not.toBeVisible(); }
  await page.reload();
  await expect(page.getByRole('region',{name:'Agent activity'})).toBeVisible();
  expect(f.submissions).toEqual([]); expect(f.commands).toEqual([]);
});

const windowDiagnostic = 'Tool outcome is unknown. Inspect the target and reconcile before continuing.';
async function uncertainNotepad(page: Page) {
  const f = await fixture(page,'uncertain',true,'Open Notepad');
  const target = {id:'initial-window',driver:'windows-uia',os_session:'session',process_generation:'process',surface:'surface'};
  f.setStatus('uncertain',{computer_session:'desktop',uncertain_call_id:'focus-4',
    work_id:'work-history-example',uncertain_call:{tool:'computer_focus_window',arguments:{target_id:'rediscovered-window'}},error:windowDiagnostic,steps:[
      {type:'action',call_id:'lookup',tool_name:'computer_find_applications',tool_result:JSON.stringify({resolution:'unique',total_matches:1,applications:[{id:'editor',name:'Notepad'}]})},
      {type:'action',call_id:'verify',tool_name:'computer_verify_application',tool_args:'{"application_id":"editor"}',tool_result:JSON.stringify({verified:true,readiness:'ready',check:'application_open',application_id:'editor',target,view:{observation:{target}}})},
      {type:'action',call_id:'windows',tool_name:'computer_windows',tool_result:JSON.stringify({surfaces:[{application_id:'editor',identity:{...target,id:'rediscovered-window'}}]})}
    ]});
  return f;
}

test('the saved Notepad check survives an uncertain focus, with the diagnostic behind Activity details', async ({page},info) => {
  const f = await uncertainNotepad(page);
  await page.goto('/ui/#/chat');
  const work = page.getByRole('region',{name:'Agent activity'}), summary = work.locator('.conversation-work-recovery');
  await expect(summary.getByText('Notepad was open when I checked. I couldn’t confirm whether its window came to the front.',{exact:true})).toBeVisible();
  await expect(work.getByText(windowDiagnostic,{exact:true})).toBeHidden();
  expect(await summary.locator('details').evaluate(el=>getComputedStyle(el).borderTopWidth)).toBe('0px');
  await work.screenshot({path:info.outputPath('uncertain-window.png'),animations:'disabled'});
  await summary.locator('summary').click();
  await expect(summary.getByRole('button',{name:'Record observation'})).toBeDisabled();
  await expect(summary.locator('pre')).toHaveCount(0);
  await work.locator('.conversation-work-details > summary').click();
  await expect(work.getByText(windowDiagnostic,{exact:true})).toBeVisible();
  await work.getByRole('button',{name:'Technical details',exact:true}).click();
  await expect(page.getByRole('dialog').locator('pre')).toContainText('rediscovered-window');
  await page.keyboard.press('Escape');
  await page.reload();
  await expect(summary.locator('textarea')).toBeHidden();
  expect(f.commands).toEqual([]); expect(f.submissions).toEqual([]);
});

test('Activity puts the observed result before its records at desktop and phone widths', async ({page}, info) => {
  const f = await uncertainNotepad(page);
  await page.goto(`/ui/#/activity/task/${jobID}`);
  const surface = page.locator('.task-surface');
  await expect(surface.getByRole('heading',{name:'Open Notepad'})).toBeVisible();
  const outcome = surface.getByText('Notepad was open when I checked. I couldn’t confirm whether its window came to the front.',{exact:true});
  const report = surface.locator('.conversation-work-recovery summary');
  const changes = surface.locator('.work-changes > summary');
  const details = surface.locator('.conversation-work-details > summary');
  const records = surface.locator('.work-inspector-record');
  for (const boundary of [records, records.locator('.work-changes'), records.locator('.conversation-work-details')]) {
    await expect(boundary).toHaveCSS('border-block-start-width','0px');
    await expect(boundary).toHaveCSS('border-block-end-width','0px');
  }
  for (const [width,height] of [[1440,900],[390,844]]) {
    await page.setViewportSize({width,height});
    for (const element of [outcome,report,changes,details]) await expect(element).toBeVisible();
    const [resultBox,reportBox,changesBox,detailsBox,recordBox] = await Promise.all([outcome,report,changes,details,records].map(locator=>locator.boundingBox()));
    expect(resultBox!.y + resultBox!.height).toBeLessThanOrEqual(reportBox!.y + 1);
    expect(reportBox!.y + reportBox!.height).toBeLessThanOrEqual(changesBox!.y + 1);
    expect(changesBox!.y + changesBox!.height).toBeLessThanOrEqual(detailsBox!.y + 1);
    for (const row of [changesBox!,detailsBox!]) {
      expect(row.height).toBeGreaterThanOrEqual(44);
      expect(row.width).toBeLessThan(recordBox!.width);
    }
    expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    await expect(surface.getByText(windowDiagnostic,{exact:true})).toBeHidden();
    await surface.screenshot({path:info.outputPath(`activity-detail-${width}.png`),animations:'disabled'});
  }
  await report.focus();
  await page.keyboard.press('Enter');
  await expect(surface.getByRole('textbox',{name:'Report what you observed'})).toBeVisible();
  await expect(surface.getByRole('button',{name:'Record observation'})).toBeDisabled();
  await details.focus();
  await page.keyboard.press('Enter');
  await expect(details).toBeFocused();
  await expect(details).not.toHaveCSS('outline-style','none');
  await expect(surface.getByText(windowDiagnostic,{exact:true})).toBeVisible();
  expect(f.commands).toEqual([]); expect(f.submissions).toEqual([]);
});

test('an old service never silently receives a profile-enabled message as plain Chat', async ({ page }) => {
  const f = await fixture(page);
  await page.goto('/ui/#/chat');
  await page.locator('.composer-context-menu > button').click();await page.getByRole('button',{name:'Agent',exact:true}).click();
  await page.getByRole('radio',{name:/Writer Write with evidence/}).check();
  await page.keyboard.press('Escape');
  f.unsupported();
  await page.locator('.composer textarea').fill('Do not fall back.');
  await page.locator('.composer-actions').getByRole('button',{name:'Send',exact:true}).click();
  await expect(page.getByRole('alert')).toContainText('does not support agent conversations');
  expect(f.submissions).toEqual([]);
  await expect(page.locator('.composer textarea')).toHaveValue('Do not fall back.');
});

test('agent and Tools selection preserve the draft and dismiss without submitting', async ({page}) => {
  const f=await fixture(page); f.profile({tools:[{provider:'fixture',tool:'read_docs',schema_revision:'1',location:'remote',policy:'read'}]});
  await page.goto('/ui/#/chat');
  const draft=page.locator('.composer textarea'); await draft.fill('Draft — café 日本語');
  await page.locator('.composer-context-menu > button').click();const agent=page.getByRole('button',{name:'Agent',exact:true}); await agent.click();
  await page.getByRole('radio',{name:/Writer Write with evidence/}).check();
  await page.keyboard.press('Escape'); await expect(agent).toBeFocused();
  const tools=page.getByRole('button',{name:'Agent settings',exact:true}); await tools.click();
  await page.getByRole('checkbox',{name:/read_docs/}).uncheck();
  await page.keyboard.press('Escape'); await expect(tools).toBeFocused();
  await agent.click(); await draft.click();
  await expect(page.getByRole('region',{name:'Agent',exact:true})).not.toBeVisible();
  await expect(draft).toBeFocused(); await expect(draft).toHaveValue('Draft — café 日本語');
  await draft.dispatchEvent('keydown',{key:'Enter',code:'Enter',keyCode:229,isComposing:true});
  expect(f.submissions).toEqual([]);
  await page.locator('.composer-actions').getByRole('button',{name:'Send',exact:true}).click();
  await expect.poll(()=>f.submissions.length).toBe(1);
  expect(f.submissions[0].restrictions.tools).toEqual([]);
});

test('profile and tool choices do not leak into another workspace or actor',async({page})=>{
  const f=await fixture(page); await page.goto('/ui/#/chat');
  for(const [workspace,actor] of [['other-workspace',''],['other-workspace','second-user']]) {
    await page.locator('.composer-context-menu > button').click();await page.getByRole('button',{name:'Agent',exact:true}).click();
    await page.getByRole('radio',{name:/Writer Write with evidence/}).check(); await page.keyboard.press('Escape');
    f.identity(workspace,actor);
    await refreshWorkspace(page);
    // Each new workspace/actor has its own setup state. Wait for that identity
    // transition, then dismiss setup before inspecting its agent selection.
    const onboarding=page.locator('.workspace-setup');
    await expect(onboarding).toBeVisible();
    await onboarding.locator('.onboarding-close').click();
    await expect(onboarding).toHaveCount(0);
    await page.keyboard.press('Escape');
    await page.locator('.composer-context-menu > button').click();await expect(page.getByRole('button',{name:'Agent',exact:true})).toContainText('No agent');
    await page.keyboard.press('Escape');
    await expect(page.getByRole('button',{name:'Agent settings',exact:true})).toHaveCount(0);
  }
  expect(f.submissions).toEqual([]); expect(f.commands).toEqual([]);
});

test('localized agent controls fit short screens, scroll and preserve IME in both themes', async ({page},info)=>{
  test.setTimeout(120000);
  const f=await fixture(page,'interrupted');
  f.profile({tools:Array.from({length:18},(_,i)=>({provider:'fixture',tool:`read_${i}`,schema_revision:'1',location:'remote',policy:'read'}))});
  await page.setViewportSize({width:600,height:500}); await page.goto('/ui/#/chat');
  for(const locale of ['en','fr','de','es','ar','sw','sn','nd','zu'] as LocaleCode[]) {
    await page.evaluate(locale=>localStorage.setItem('offgrid.locale',locale),locale); await page.reload();
    const copy=agentProfilesText[locale];
    await expect(page.getByRole('region',{name:conversationWorkText[locale].activity,exact:true})).toBeVisible();
    if(locale==='ar') await expect(page.locator('html')).toHaveAttribute('dir','rtl');
    await page.locator('.composer-context-menu > button').click();const selector=page.getByRole('button',{name:copy.selector,exact:true}); await selector.click();
    await page.getByRole('radio',{name:/Writer Write with evidence/}).check(); await page.keyboard.press('Escape');
    await expect(selector).toBeFocused();
    const trigger=page.getByRole('button',{name:workspaceHelp[locale].settings,exact:true});
    for(const theme of ['light','dark']) {
      await page.evaluate(theme=>{document.documentElement.dataset.theme=theme;},theme);
      await trigger.click();
      const panel=page.getByRole('region',{name:workspaceHelp[locale].settings,exact:true});
      await panel.focus(); await page.keyboard.press('End');
      await expect.poll(()=>panel.evaluate(el=>el.scrollHeight-el.clientHeight-el.scrollTop)).toBeLessThan(2);
      const box=await panel.boundingBox(); expect(box!.x).toBeGreaterThanOrEqual(0); expect(box!.x+box!.width).toBeLessThanOrEqual(600); expect(box!.y+box!.height).toBeLessThanOrEqual(500);
      if(locale==='en'||locale==='ar') await page.screenshot({path:info.outputPath(`chat-tools-${locale}-${theme}.png`)});
      await page.keyboard.press('Escape'); await expect(trigger).toBeFocused();
    }
    const draft=page.locator('.composer textarea'); await draft.fill('日本語');
    await draft.dispatchEvent('keydown',{key:'Enter',code:'Enter',keyCode:229,isComposing:true});
    await expect(draft).toHaveValue('日本語');
  }
  expect(f.submissions).toEqual([]); expect(f.commands).toEqual([]);
});

test('Chat resource popovers keep separated rows, fields and recovery actions', async ({page},info)=>{
  const f=await fixture(page);
  f.profile({knowledge:['brief','notes'],tools:[{provider:'fixture',tool:'read_docs',schema_revision:'1',location:'remote'}],computer:true});
  await page.route('**/v1/documents',route=>route.fulfill({json:{documents:[{id:'brief',name:'Project brief'},{id:'notes',name:'Notes 日本語'}]}}));
  await page.route('**/v1/audio/status',route=>route.fulfill({status:503,json:{error:'Speech service unavailable'}}));
  await page.goto('/ui/#/chat');
  await page.locator('.composer-context-menu > button').click();await page.getByRole('button',{name:'Agent',exact:true}).click();
  await page.getByRole('radio',{name:/Writer Write with evidence/}).check();
  await page.keyboard.press('Escape');
  for(const size of [{width:1280,height:800},{width:390,height:600}]) {
    await page.setViewportSize(size);
    for(const theme of ['light','dark']) {
      await page.evaluate(theme=>{document.documentElement.dataset.theme=theme;},theme);
      const trigger=page.getByRole('button',{name:'Agent settings',exact:true});
      await trigger.click();
      const panel=page.getByRole('region',{name:'Agent settings',exact:true});
      await expect.poll(()=>panel.evaluate(el=>el.getAnimations().every(animation=>animation.playState==='finished'))).toBe(true);
      const details=panel.locator('details');
      if(!(await details.evaluate(el=>(el as HTMLDetailsElement).open))) await details.locator('summary').click();
      const rows=panel.locator('.agent-resource-options .profile-option');
      await expect(rows).toHaveCount(2);
      const gap=await rows.evaluateAll(rows=>rows[1].getBoundingClientRect().top-rows[0].getBoundingClientRect().bottom);
      expect(gap).toBeGreaterThanOrEqual(12);
      expect(await panel.locator('.agent-resource-options').evaluate(el=>el.getBoundingClientRect().top-el.previousElementSibling!.getBoundingClientRect().bottom)).toBeGreaterThanOrEqual(12);
      await panel.focus(); await page.keyboard.press('End');
      const box=await panel.boundingBox();
      expect(box!.x).toBeGreaterThanOrEqual(0); expect(box!.x+box!.width).toBeLessThanOrEqual(size.width);
      expect(box!.y+box!.height).toBeLessThanOrEqual(size.height);
      await page.screenshot({path:info.outputPath(`resource-spacing-${size.width}-${theme}.png`)});
      await page.keyboard.press('Escape'); await expect(trigger).toBeFocused();
    }
  }
  const voice=page.getByRole('button',{name:'Response settings',exact:true}); if(await voice.getAttribute('aria-expanded')!=='true') await voice.click();
  const voicePanel=page.getByRole('region',{name:'Response settings',exact:true});
  await expect.poll(()=>voicePanel.evaluate(el=>el.getAnimations().every(animation=>animation.playState==='finished'))).toBe(true);
  await voicePanel.getByRole('link',{name:'Voice settings',exact:true}).click();
  const alert=page.locator('.voice-settings-inline').getByRole('alert'); await expect(alert).toBeVisible();
  const gap=await alert.evaluate(el=>el.querySelector('button')!.getBoundingClientRect().top-el.querySelector('small')!.getBoundingClientRect().bottom);
  expect(gap).toBeGreaterThanOrEqual(12);
  await page.goto('/ui/#/chat');
  expect(f.submissions).toEqual([]); expect(f.commands).toEqual([]);
});

test('partial results and attachments stay inline with collapsed technical payloads',async({page},info)=>{
  const f=await fixture(page,'completed');
  f.setStatus('completed',{verification:{version:1,revision:1,state:'partial',checks:[]},output:'The outline is ready; the requested export is unavailable.',steps:[{id:1,type:'tool',tool_name:'read_docs',tool_result:'technical fixture payload'}],artifacts:[{name:'outline.txt',format:'txt',bytes:12,sha256:'a'.repeat(64),verified:true,check:'stored_bytes_sha256_and_format'}]});
  await page.goto('/ui/#/chat');
  await expect(page.getByText('The outline is ready; the requested export is unavailable.',{exact:true})).toBeVisible();
  await expect(page.getByRole('button',{name:/Download.*outline.txt/})).toBeVisible();
  await expect(page.getByText('technical fixture payload',{exact:true})).not.toBeVisible();
  await expect(page.getByRole('textbox',{name:/outcome/i})).toHaveCount(0);
  await expect(page.getByRole('region',{name:'Agent activity'}).locator('header')).not.toContainText('Completed');
  for(const width of [1280,390]) {
    await page.setViewportSize({width,height:720});
    await page.getByRole('button',{name:/Download.*outline.txt/}).scrollIntoViewIfNeeded();
    await page.screenshot({path:info.outputPath(`chat-partial-${width}.png`),fullPage:true});
    expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  }
  expect(f.commands).toEqual([]); expect(f.submissions).toEqual([]);
});

test('speech waits for the parent response and never narrates child activity or reconnect',async({page})=>{
  const f=await fixture(page);const speech:any[]=[];
  await page.route('**/v1/audio/speech',route=>{speech.push(route.request().postDataJSON());return route.fulfill({status:503,json:{error:{message:'Fixture playback unavailable'}}});});
  await page.goto('/ui/#/chat');
  await page.getByRole('button', { name: 'Response settings', exact: true }).click();
  await page.getByRole('checkbox',{name:'Speak responses',exact:true}).focus();
  await page.keyboard.press('Space');
  await expect(page.getByRole('checkbox',{name:'Speak responses',exact:true})).toBeChecked();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('button', { name: 'Response settings', exact: true })).toBeFocused();
  f.setStatus('waiting_for_children',{progress:{preview:'PRIVATE child draft'},steps:[{id:1,type:'tool',tool_name:'read_docs',tool_result:'PRIVATE tool payload'}]});
  await sendWithWriter(page);
  await expect(page.getByRole('region',{name:'Agent activity'})).toBeVisible();
  expect(speech).toEqual([]);
  // A five-minute research task must not consume the audio preparation deadline.
  await page.clock.install();await page.clock.fastForward(301000);
  expect(speech).toEqual([]);
  f.complete();
  await page.clock.fastForward(3000);
  await expect.poll(()=>speech.length).toBe(1);
  expect(JSON.stringify(speech[0])).toContain('A saved, verified outline.');
  expect(JSON.stringify(speech)).not.toContain('PRIVATE');
  await page.reload();await expect(page.getByText('A saved, verified outline.',{exact:true})).toHaveCount(1);
  expect(speech).toHaveLength(1);
});

test('Activity keeps saved work but never offers a second task composer', async ({page}) => {
  const f=await fixture(page,'completed');
  await page.goto('/ui/#/agents/workspace');
  await expect(page.locator('.primary-nav a[href="#/activity"]')).toHaveAttribute('aria-current','page');
  await expect(page.locator('.task-composer')).toHaveCount(0);
  await expect(page.getByRole('button',{name:'Start task',exact:true})).toHaveCount(0);
  await expect(page.getByRole('link',{name:'Chat',exact:true}).first()).toBeVisible();
  await page.locator('.task-list-item').filter({hasText:'Prepare an outline.'}).click();
  await expect(page.locator('.task-surface')).toContainText('A saved, verified outline.');
  await page.goto('/ui/#/agents/new');
  await expect(page.locator('.task-composer')).toHaveCount(0);
  expect(f.submissions).toEqual([]); expect(f.commands).toEqual([]);
});

test('agent activity and composer controls keep their spacing as work changes',async({page},info)=>{
  const f=await fixture(page,'waiting_for_approval');
  f.setStatus('waiting_for_approval',{pending_approval:{id:'approval',tool:'write_file',arguments:{path:'approved/notes.txt'},canonical_arguments:'reviewed write',expires_at:'2099-01-01T00:00:00Z'},profile:{name:'Writer',revision:1}});
  await page.goto('/ui/#/chat');
  await page.locator('.composer-context-menu > button').click();await page.getByRole('button',{name:'Agent',exact:true}).click();
  await page.getByRole('radio',{name:/Writer Write with evidence/}).check();
  await page.keyboard.press('Escape');
  for(const width of [390,600,900]) {
    await page.setViewportSize({width,height:560});
    const region=page.getByRole('region',{name:'Agent activity'});
    await expect(region).toBeVisible();
    await expect(page.locator('.composer-actions')).toBeInViewport();
    expect(await page.evaluate(()=>document.documentElement.scrollWidth-window.innerWidth)).toBeLessThanOrEqual(1);
    const card=await region.boundingBox(), composer=await page.locator('.composer').boundingBox();
    expect(card && composer && card.x >= 0 && card.x + card.width <= width + 1 && composer.x >= 0 && composer.x + composer.width <= width + 1).toBeTruthy();
    const approvalActions=region.locator('.approval-card .button-row');
    expect(await approvalActions.evaluate(el=>getComputedStyle(el).flexWrap)).toBe('wrap');
    expect(await approvalActions.evaluate(el=>parseFloat(getComputedStyle(el).gap))).toBeGreaterThanOrEqual(8);
    await page.screenshot({path:info.outputPath(`agent-spacing-${width}.png`)});
  }
  expect(f.submissions).toEqual([]); expect(f.commands).toEqual([]);
});

test('response actions align and agent notices, results and steps share readable spacing',async({page},info)=>{
  const f=await fixture(page,'failed');
  f.setMessages([{role:'assistant',content:'## Previous result\n\nA clear answer with **evidence**.',job_id:`run-${'a'.repeat(32)}`}]);
  f.setStatus('failed',{
    output:'## What happened\n\nThe document is still available.\n\n- No edit was repeated.\n- Review the result before continuing.',
    error:'The selected application could not be inspected. Your earlier result is retained; refresh to check its saved state before taking another action.',
    context:{estimated_tokens:1495,window:8192,archived_messages:0},
    steps:[{id:1,type:'tool',tool_name:'read_document',tool_result:'A recorded observation, not a new action.'}],
  });
  await page.goto('/ui/#/chat');
  for(const width of [1280,390]) {
    await page.setViewportSize({width,height:900});
    for(const theme of ['light','dark']) {
      await page.evaluate(theme=>{document.documentElement.dataset.theme=theme;},theme);
      const actions=page.locator('.message-actions').first();
      await actions.scrollIntoViewIfNeeded();
      // Capture all geometry in one browser turn. Follow-latest can change the
      // scroll offset between separate boundingBox calls; comparing those would
      // report misalignment even when the controls share the same row.
      const details=actions.locator('.response-details > button');
      await details.click();
      await expect(actions.getByRole('link',{name:'Inspect work'})).toHaveAttribute('href',`#/agents/task/run-${'a'.repeat(32)}`);
      await page.keyboard.press('Escape');
      await expect(details).toBeFocused();
      const positions=await actions.locator(':scope > button, :scope > a, :scope > .utility-popover > button').evaluateAll(elements=>elements.map(el=>{const box=el.getBoundingClientRect();return {tag:el.tagName,label:el.getAttribute('aria-label'),top:box.top,bottom:box.bottom,left:box.left,right:box.right};}));
      expect(positions.length).toBeGreaterThanOrEqual(2);
      const inspect=positions.find(position=>position.label==='Response details');
      const copy=positions.find(position=>position.tag==='BUTTON'&&position.label==='Copy response');
      expect(inspect).toBeDefined(); expect(copy).toBeDefined();
      if(width===1280) expect(Math.abs(inspect!.top-copy!.top)).toBeLessThan(1);
      for(let i=1;i<positions.length;i++) {
        const a=positions[i-1],b=positions[i];
        if(Math.abs(a.top-b.top)<1) expect(b.left-a.right).toBeGreaterThanOrEqual(8);
        else expect(b.top-a.bottom).toBeGreaterThanOrEqual(8);
      }
      await page.screenshot({path:info.outputPath(`response-actions-${width}-${theme}.png`)});
      const region=page.getByRole('region',{name:'Agent activity'});
      const result=region.locator('.task-result .message-body');
      await expect(result).toBeVisible();
      expect(await result.evaluate(el=>parseFloat(getComputedStyle(el).lineHeight))).toBeGreaterThanOrEqual(24);
      const notice=region.getByRole('alert');
      const gap=await notice.evaluate(el=>{const text=el.firstElementChild!.getBoundingClientRect(),action=el.lastElementChild!.getBoundingClientRect();return action.top>=text.bottom? action.top-text.bottom:action.left-text.right;});
      expect(gap).toBeGreaterThanOrEqual(12);
      const activity=region.locator('.conversation-work-details');
      if(!await activity.evaluate(el=>(el as HTMLDetailsElement).open)) await activity.locator(':scope > summary').click();
      const context=activity.locator('details').filter({has:page.locator('summary',{hasText:'Context usage'})}).first();
      if(!await context.evaluate(el=>(el as HTMLDetailsElement).open)) await context.locator('summary').click();
      expect(await context.locator('button').evaluate(el=>el.getBoundingClientRect().top-el.previousElementSibling!.getBoundingClientRect().bottom)).toBeGreaterThanOrEqual(12);
      const step=activity.getByRole('button',{name:'read_document'});
      await step.click();
      const inspector=page.getByRole('dialog',{name:'read_document'});
      await expect(inspector.locator('pre')).toHaveText('A recorded observation, not a new action.');
      expect(await inspector.locator('pre').evaluate(el=>el.getBoundingClientRect().top-el.previousElementSibling!.getBoundingClientRect().bottom)).toBeGreaterThanOrEqual(12);
      await page.keyboard.press('Escape');
      await expect(step).toBeFocused();
      await step.scrollIntoViewIfNeeded();
      expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
      await page.screenshot({path:info.outputPath(`response-details-${width}-${theme}.png`)});
    }
  }
  expect(f.commands).toEqual([]); expect(f.submissions).toEqual([]);
});
