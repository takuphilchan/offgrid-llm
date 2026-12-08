import {expect,test,type Page} from '@playwright/test';
import {canonicalTalkFixture,utterance} from './fixtures/canonical-talk';

const workId='work-packing', runId='run-'+'a'.repeat(32), inputId='input-notepad';

async function desktopFixture(page:Page,remembered=true){
  await page.addInitScript(remembered=>{
    const fixture=window as any;
    fixture.desktopStarts=[];fixture.policyPrompts=0;fixture.enables=0;
    fixture.electron={
      isDesktop:true,platform:'win32',desktopComputerProtocol:3,desktopSessionReuseProtocol:1,desktopSessionPolicyReuseProtocol:1,
      getApiUrl:async()=>location.origin,getVersion:async()=>'test',getServerStatus:async()=>true,getSystemTheme:async()=>'dark',onThemeChange:()=>()=>{},
      getDesktopAccess:async()=>({enabled:remembered,workspace:'craft'}),
      enableDesktopAccess:async()=>{fixture.enables++;throw Error('Unexpected session prompt');},
      chooseDesktopPolicy:async()=>{fixture.policyPrompts++;return {choice:'dismissed',enabled:false};},
      getComputerStatus:async()=>({state:remembered?'access_ready':'idle',active:remembered,installed:true}),
      startComputerDesktop:async(request:unknown)=>{
        fixture.desktopStarts.push(request);
        if(fixture.holdStart)await new Promise<void>(resolve=>{fixture.finishStart=resolve;});
        return {state:'ready',target:{id:'notepad-lease',scope:'desktop'}};
      },
    };
  },remembered);
  return canonicalTalkFixture(page,{computer:true});
}

async function requestEditor(page:Page,fixture:Awaited<ReturnType<typeof desktopFixture>>,mode:string,previous?:string,attachment?:Promise<void>){
  const run={run_id:runId,prompt:'Open my editor',status:'waiting_for_input',steps:[],requested_computer_scope:'desktop',requested_computer_approval_mode:mode,
    pending_input:{id:inputId,kind:'computer',mode:'app',target:'Notepad',previous_session:previous}};
  await page.route('**/api/v2/work-items/'+workId,route=>route.fulfill({json:{work:{id:workId,run_id:runId,revision:1},run}}));
  const resolved:any[]=[];
  await page.route('**/api/v2/jobs/'+runId+'/input',async route=>{
    resolved.push(route.request().postDataJSON());
    await attachment;
    return route.fulfill({json:{run_id:runId}});
  });
  await page.getByRole('button',{name:'Talk',exact:true}).click();
  await utterance(page,'Open my editor.',0);
  await expect.poll(()=>fixture.submissions().length).toBe(1);
  fixture.conversation.focused_work_id=workId;fixture.inputs[1].created_work_id=workId;fixture.complete(1,'Opening the editor.');
  return resolved;
}

for(const mode of ['ask_every_time','scoped_changes'] as const)test('a spoken '+mode+' task and a click share the same existing desktop authorization',async({page})=>{
  const fixture=await desktopFixture(page);
  let finishAttachment!:()=>void;
  const gate=new Promise<void>(resolve=>{finishAttachment=resolve;});
  await page.route('**/api/v2/computer/sessions',route=>route.fulfill({json:{sessions:[]}}));
  await page.evaluate(()=>{(window as any).holdStart=true;});
  const resolved=await requestEditor(page,fixture,mode,mode==='ask_every_time'?'previous-browser':undefined,gate);
  await expect.poll(()=>page.evaluate(()=>(window as any).desktopStarts.length)).toBe(1);
  const chip=page.locator('.talk-surface .access-mode-trigger');
  await chip.click();
  await expect(chip).toContainText('Reviewing desktop access');
  await page.evaluate(()=>(window as any).finishStart());
  await expect.poll(()=>resolved).toEqual([{input_id:inputId,computer_session:'notepad-lease'}]);
  await expect(chip).toContainText('Access granted for this task');
  // A stale snapshot still shows the request. Neither switching to Chat nor
  // reviewing it again should prompt, start or reattach it.
  await chip.click();
  const policy=page.locator('.talk-surface .access-mode-panel:popover-open');
  await expect(policy.getByRole('radio')).toHaveCount(3);
  const selected=policy.locator('input[value="'+mode+'"]');
  await expect(selected).toBeChecked();await expect(selected).toBeDisabled();
  await page.keyboard.press('Escape');
  await page.locator('.talk-surface .talk-chat').click();
  await expect(page.locator('.access-mode-trigger:visible')).toContainText('Access granted for this task');
  await expect(page.locator('.work-review-trigger')).toHaveCount(0);
  finishAttachment();
  expect(await page.evaluate(()=>({starts:(window as any).desktopStarts,prompts:(window as any).policyPrompts,enables:(window as any).enables}))).toEqual({
    starts:[{workspace:'craft',runId,requestId:inputId,reuseOnly:true}],prompts:0,enables:0});
  expect(resolved).toHaveLength(1);
});

test('a live request reconciles its own previous desktop approval without a remembered session',async({page})=>{
  const fixture=await desktopFixture(page,false);
  const own={id:'own',origin:'Task desktop',remaining_actions:500,state:'in_use',run_id:runId,input_id:inputId,desktop:{},approval_mode:'scoped_changes'};
  await page.route('**/api/v2/computer/sessions',route=>route.fulfill({json:{sessions:[
    {...own,id:'unapproved',state:'awaiting_consent'},{...own,id:'older',input_id:'older-input'},{...own,id:'other-task',run_id:'another-run'},own]}}));
  const resolved=await requestEditor(page,fixture,'scoped_changes');
  await expect.poll(()=>resolved).toEqual([{input_id:inputId,computer_session:'own'}]);
  expect(await page.evaluate(()=>[(window as any).enables,(window as any).policyPrompts,(window as any).desktopStarts.length])).toEqual([0,0,0]);
  await page.reload();
  await expect(page.getByRole('textbox',{name:/Ask, draft, analyze/})).toBeVisible();
  expect(resolved).toHaveLength(1);
});

test('an ordinary spoken answer enters no desktop admission or prompt',async({page})=>{
  const fixture=await desktopFixture(page);
  let attachments=0;
  await page.route('**/api/v2/jobs/*/input',route=>{attachments++;return route.fulfill({json:{}});});
  await page.getByRole('button',{name:'Talk',exact:true}).click();
  await utterance(page,'Hello there.',0);
  await expect.poll(()=>fixture.submissions().length).toBe(1);
  fixture.complete(1,'Good morning.');
  await expect.poll(()=>fixture.spoken).toContain('Good morning.');
  expect(attachments).toBe(0);
  expect(await page.evaluate(()=>[(window as any).enables,(window as any).policyPrompts,(window as any).desktopStarts.length])).toEqual([0,0,0]);
});
