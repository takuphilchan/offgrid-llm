import {expect,test,type Page} from '@playwright/test';
import {canonicalTalkFixture,utterance} from './fixtures/canonical-talk';

const workID='work-browser', runID='run-'+'a'.repeat(32);
const origin='https://open-meteo.com', dataOrigin='https://api.open-meteo.com';
const url=origin+'/en/docs?latitude=-17.83#api_response';
async function nativeFixture(page:Page,remembered=true,priorState='ready',sites=[origin,dataOrigin],options:{directReview?:boolean;compactZoom?:number}={}){
  await page.addInitScript(({remembered,priorState,origin,dataOrigin,directReview,compactZoom})=>{
    const f=window as any;
    f.enables=0;f.revokes=0;f.full=false;f.starts=[];f.siteReads=0;f.desktopReads=0;
    f.electron={isDesktop:true,platform:'win32',desktopComputerProtocol:3,browserTaskBindingProtocol:1,browserTaskHandoffProtocol:1,browserSessionGrantProtocol:1,
      getApiUrl:async()=>location.origin,getVersion:async()=>'fixture',getServerStatus:async()=>true,getSystemTheme:async()=>'dark',onThemeChange:()=>()=>{},
      getDesktopAccess:async()=>{f.desktopReads++;return {workspace:'craft',enabled:f.full};},
      enableDesktopAccess:async()=>{f.enables++;f.full=true;return {workspace:'craft',enabled:true};},
      getBrowserSessionAccess:async()=>{f.siteReads++;return {workspace:'craft',enabled:remembered&&!f.revokes,approvalMode:'scoped_changes',networkMode:'direct',origins:[origin,dataOrigin]};},
      prepareBrowserSessionAccess:async()=>({enabled:false}),
      getComputerStatus:async()=>({state:priorState,installed:true,active:priorState!=='idle',...(priorState!=='idle'?{target:{id:'prior-editor',origin:'Task desktop',scope:'desktop'}}:{})}),
      stopComputerBrowser:async()=>{f.revokes++;f.full=false;return {state:'stopped'};},stopComputerAccess:async()=>({state:'stopped'}),
      startComputerBrowser:async(request:unknown)=>{f.starts.push(request);return {state:'ready',target:{id:'new-browser',origin}};},
    };
    if(compactZoom){
      const state={mode:'compact',registered:true,shortcut:''};
      Object.assign(f.electron,{
        commandWindowProtocol:1,getCommandWindow:async()=>state,onCommandWindow:()=>()=>{},
        getCommandZoomFactor:()=>compactZoom,setCommandLayout:async()=>state,
      });
    }
    if(directReview){
      f.desktopReviews=[];f.policyReviews=0;
      Object.assign(f.electron,{
        desktopSessionReuseProtocol:1,
        chooseDesktopPolicy:async()=>{f.policyReviews++;return {choice:'dismissed'};},
        startComputerDesktop:async(request:unknown)=>{
          f.desktopReviews.push(request);
          await new Promise<void>(resolve=>{f.finishReview=resolve;});
          if(f.failReview)throw Error("Error invoking remote method 'computer-desktop-start': Error: session_active");
          return {state:'ready',target:{id:'active-editor',scope:'desktop'}};
        },
      });
    }
  },{remembered,priorState,origin:sites[0],dataOrigin:sites[1],...options});
  await page.route('**/api/v2/computer/sessions',route=>route.fulfill({json:{sessions:[]}}));
}

test('Talk keeps a direct device Stop beside the selected policy when the service goes offline',async({page},info)=>{
  await page.setViewportSize({width:360,height:660});
  await nativeFixture(page,false,'access_ready');
  const fixture=await canonicalTalkFixture(page,{computer:true});
  const chat=page.locator('.composer');
  await expect(chat.getByRole('button',{name:'Stop control',exact:true})).toBeInViewport();
  const talkButton=chat.getByRole('button',{name:'Talk',exact:true});
  await expect(talkButton).toBeInViewport();
  await page.screenshot({path:info.outputPath('chat-device-controls.png'),animations:'disabled'});
  const size=await chat.evaluate(el=>({inner:el.clientWidth,content:el.scrollWidth}));
  expect(size.content).toBeLessThanOrEqual(size.inner);
  await chat.locator('.voice-input-compact .voice-button').click();
  const discard=chat.locator('.voice-input-compact .voice-discard');
  await expect(discard).toBeVisible();
  await expect(chat.getByRole('button',{name:'Stop control',exact:true})).toBeInViewport();
  const feedback=chat.locator('.voice-capture-feedback');
  expect(await feedback.evaluate(meter=>{
    const area=meter.getBoundingClientRect();
    return [...meter.children].every(child=>{
      const rect=child.getBoundingClientRect();
      return rect.left>=area.left&&rect.right<=area.right;
    });
  })).toBe(true);
  await discard.click();
  await talkButton.click();
  const controls=page.locator('.talk-access');
  const stop=controls.getByRole('button',{name:'Stop control',exact:true});
  await expect(controls.locator('.access-mode-trigger')).toBeInViewport();
  await expect(stop).toBeInViewport();
  await expect(page.locator('aside.computer-activity')).toHaveCount(0);
  await page.screenshot({path:info.outputPath('talk-device-controls.png'),animations:'disabled'});
  await page.route('**/api/v2/computer/**',route=>route.abort('failed'));
  await stop.click();
  await expect.poll(()=>page.evaluate(()=>(window as any).revokes)).toBe(1);
  await expect(page.locator('.talk-surface .composer-device-feedback').getByRole('alert')).toBeVisible();
  expect(fixture.submissions()).toEqual([]);
});

for(const zoom of [1.5,2])test(`Quick Window keeps linked work controls clickable at ${zoom*100}% zoom`,async({page})=>{
  // The native work window is 680 by 480 device-independent pixels.
  await page.setViewportSize({width:Math.round(680/zoom),height:Math.round(480/zoom)});
  await nativeFixture(page,false,'access_ready',undefined,{compactZoom:zoom});
  const fixture=await canonicalTalkFixture(page,{computer:true});
  const chat=page.locator('.command-window .composer');
  const stop=chat.getByRole('button',{name:'Stop control',exact:true});
  await expect(stop).toBeInViewport();
  const toolbar=chat.locator('.composer-footer');
  await expect.poll(()=>toolbar.locator('button:visible').evaluateAll(buttons=>buttons.filter(button=>{
    const rect=button.getBoundingClientRect();
    const target=document.elementFromPoint(rect.left+rect.width/2,rect.top+rect.height/2);
    return rect.width<24||target?.closest('button')!==button;
  }).map(button=>button.getAttribute('aria-label')))).toEqual([]);
  const model=toolbar.getByRole('button',{name:'Model',exact:true});
  await model.click();
  await expect(chat.locator('.model-select-panel:popover-open')).toBeVisible();
  await page.keyboard.press('Escape');
  const settings=toolbar.getByRole('button',{name:'Response settings',exact:true});
  await settings.click();await expect(settings).toHaveAttribute('aria-expanded','true');
  await page.keyboard.press('Escape');
  const input=chat.locator('textarea');
  await input.fill('Keep my workshop note');
  await stop.click();
  await expect.poll(()=>page.evaluate(()=>(window as any).revokes)).toBe(1);
  await expect(input).toHaveValue('Keep my workshop note');
  expect(fixture.submissions()).toEqual([]);
});

for(const review of ['Talk button','Chat status','busy host'] as const)test('an explicit native task review uses one device prompt: '+review,async({page})=>{
  test.setTimeout(90_000);
  await nativeFixture(page,false,'idle',[origin,dataOrigin],{directReview:true});
  const f=await canonicalTalkFixture(page,{computer:true});
  const run={run_id:runID,prompt:'Open my editor',status:'waiting_for_input',steps:[],requested_computer_scope:'desktop',requested_computer_approval_mode:'full_task',
    pending_input:{id:'editor-request',kind:'computer',mode:'desktop',target:'Text editor'}};
  await page.route('**/api/v2/work-items/'+workID,route=>route.fulfill({json:{work:{id:workID,run_id:runID,revision:1},run}}));
  const resolved:any[]=[];await page.route('**/api/v2/jobs/'+runID+'/input',route=>{resolved.push(route.request().postDataJSON());return route.fulfill({json:{run_id:runID}});});
  await page.getByRole('button',{name:'Talk',exact:true}).click();
  await utterance(page,'Open my editor.',0);
  await expect.poll(()=>f.submissions().length).toBe(1);
  f.conversation.focused_work_id=workID;f.inputs[1].created_work_id=workID;f.complete(1,'Opening the editor.');
  const chip=page.locator('.talk-surface .access-mode-trigger');
  await expect(chip).toHaveClass(/access-requested/);
  await expect(chip).toHaveAttribute('aria-expanded','false');
  expect(await page.evaluate(()=>(window as any).desktopReviews)).toEqual([]);
  if(review==='busy host')await page.evaluate(()=>{(window as any).failReview=true;});
  if(review==='Talk button'){
    await chip.click();
  }else{
    await page.locator('.talk-surface .talk-chat').click();
    await page.locator('.work-review-trigger').click();
  }
  await expect.poll(()=>page.evaluate(()=>(window as any).desktopReviews)).toEqual([{workspace:'craft',runId:runID,requestId:'editor-request'}]);
  const reviewingChip=page.locator('.access-mode-trigger:visible');
  await expect(reviewingChip).toContainText('Reviewing desktop access');
  await expect(reviewingChip.locator('.access-mode-label')).toHaveText('Reviewing');
  await expect(reviewingChip).toHaveAccessibleDescription('Reviewing desktop access');
  await expect(reviewingChip).not.toHaveAttribute('title');
  if(review!=='Talk button')await expect(page.locator('.work-review-trigger')).toContainText('Reviewing desktop access');
  await reviewingChip.click();
  expect(await page.evaluate(()=>[(window as any).enables,(window as any).policyReviews])).toEqual([0,0]);
  expect(await page.evaluate(()=>(window as any).desktopReviews.length)).toBe(1);
  await page.evaluate(()=>(window as any).finishReview());
  if(review==='busy host'){
    const alert=page.getByRole('alert').filter({hasText:'Another computer session'});
    await expect(alert).toBeVisible();
    await expect(alert).toContainText('Another computer session');
    await expect(alert).not.toContainText('remote method');
    await expect(page.locator('.access-mode-panel:popover-open')).toHaveCount(0);
    await expect(reviewingChip).not.toContainText('Reviewing desktop access');
    expect(resolved).toEqual([]);
  }else{
    await expect.poll(()=>resolved).toEqual([{input_id:'editor-request',computer_session:'active-editor'}]);
    await expect(page.locator('.access-mode-panel:popover-open')).toHaveCount(0);
  }
});

test('a closed access menu performs no recurring permission checks in ordinary Chat',async({page})=>{
  await nativeFixture(page,false,'idle');
  await canonicalTalkFixture(page,{computer:true});
  const trigger=page.getByRole('button',{name:'Computer access',exact:true});
  const reads=()=>page.evaluate(()=>[(window as any).desktopReads,(window as any).siteReads]);
  await expect(trigger).toHaveAccessibleDescription('Approve scoped changes');
  const idle=await reads();
  await page.clock.install();
  await page.clock.runFor(5200);
  expect(await reads()).toEqual(idle);
  expect(idle[1]).toBe(0);
  await trigger.click();
  const panel=page.getByRole('region',{name:'Computer access'});
  await panel.getByRole('button',{name:'Settings',exact:true}).click();
  await expect.poll(async()=>(await reads())[1]).toBeGreaterThan(0);
  await page.keyboard.press('Escape');
  await expect(panel).toBeHidden();
  const closed=await reads();
  await page.clock.runFor(5200);
  expect(await reads()).toEqual(closed);
});

test('a native status notification during access menu dismissal does not reread permissions',async({page})=>{
  await nativeFixture(page,false,'idle');
  await canonicalTalkFixture(page,{computer:true});
  await page.evaluate(()=>{
    const f=window as any;
    const listeners=new Set<()=>void>();
    f.electron.onComputerStatusChanged=(listener:()=>void)=>{listeners.add(listener);return ()=>listeners.delete(listener);};
    f.notifyAccessStatus=()=>{for(const listener of listeners)listener();return listeners.size;};
  });
  await page.getByRole('button',{name:'Computer access',exact:true}).click();
  const panel=page.getByRole('region',{name:'Computer access'});
  await panel.getByRole('button',{name:'Settings',exact:true}).click();
  await expect.poll(()=>page.evaluate(()=>(window as any).siteReads)).toBeGreaterThan(0);
  const result=await panel.evaluate(element=>{
    const f=window as any;
    const desktop=f.desktopReads,sites=f.siteReads;
    (element as HTMLElement).hidePopover();
    const notified=f.notifyAccessStatus();
    return {notified,reads:[f.desktopReads-desktop,f.siteReads-sites]};
  });
  expect(result.notified).toBeGreaterThan(0);
  expect(result.reads).toEqual([0,0]);
});

test('the renderer menu changes policy in Chat and Talk on a host without the Windows chooser',async({page},info)=>{
  await page.setViewportSize({width:1120,height:760});
  await nativeFixture(page,false,'idle');
  const f=await canonicalTalkFixture(page,{computer:true});
  const trigger=page.getByRole('button',{name:'Computer access',exact:true});
  await expect(trigger).toContainText('Approve scoped changes');await trigger.focus();await page.keyboard.press('Enter');
  const menu=page.getByRole('region',{name:'Computer access'});
  await expect(menu.getByRole('radio',{name:/Approve scoped changes/})).toBeChecked();
  const settings=menu.getByRole('button',{name:'Settings',exact:true});
  await expect(menu.locator('summary').filter({hasText:'Workspace'})).toBeHidden();
  expect(await page.evaluate(()=>(window as any).enables)).toBe(0);
  await page.screenshot({path:info.outputPath('renderer-fallback-menu.png')});
  await settings.focus();await page.keyboard.press('Enter');
  const back=menu.getByRole('button',{name:'Action approvals',exact:true});
  await expect(back).toBeFocused();
  await expect(menu.locator('summary').filter({hasText:'Workspace'})).toBeVisible();
  await page.keyboard.press('Enter');await expect(settings).toBeFocused();
  await menu.getByRole('radio',{name:/Ask every time/}).click();
  await expect.poll(()=>f.conversation.preferences.restrictions.computer_approval_mode).toBe('ask_every_time');
  await expect(menu).toBeHidden(); await trigger.click();
  await menu.getByRole('radio',{name:/Full task access/}).click();
  await expect.poll(()=>f.conversation.preferences.restrictions.computer_approval_mode).toBe('full_task');
  await expect(menu).toBeHidden();await expect(trigger).toBeFocused();
  await page.getByRole('button',{name:'Talk',exact:true}).click();await expect(page.locator('.talk-surface')).toBeVisible();
  await trigger.click();await expect(menu.getByRole('radio',{name:/Full task access/})).toBeChecked();
  await menu.getByRole('radio',{name:/Approve scoped changes/}).click();
  await expect.poll(()=>f.conversation.preferences.restrictions.computer_approval_mode).toBe('scoped_changes');
  expect(await page.evaluate(()=>[(window as any).enables,(window as any).revokes])).toEqual([1,1]);
  await expect(menu).toBeHidden();await expect(trigger).toBeFocused();await expect(page.locator('.talk-surface')).toBeVisible();
  expect(f.submissions()).toEqual([]);
});

for (const outcome of ['full_task','task','busy','settings','dismissed'] as const) test('one Windows policy chooser handles '+outcome,async({page},info)=>{
  await page.setViewportSize({width:outcome==='busy'?488:732,height:760});
  await nativeFixture(page,false,'idle');
  await page.addInitScript(()=>{
    const f=window as any;
    f.choices=[];
    f.electron.chooseDesktopPolicy=(request:unknown)=>new Promise(resolve=>{
      f.choices.push(request);
      f.finishChoice=(choice:string)=>{
        f.full=choice==='full_task';
        resolve({choice,enabled:f.full,workspace:'craft',...(choice==='task'?{approvalMode:'scoped_changes'}:{})});
      };
    });
  });
  const f=await canonicalTalkFixture(page,{computer:true,theme:outcome==='busy'?'dark':'light'});
  const trigger=page.getByRole('button',{name:'Computer access',exact:true});
  const panel=page.getByRole('region',{name:'Computer access',exact:true});
  await trigger.click();
  const compactLabel=trigger.locator('.access-mode-label');
  await expect(compactLabel).toHaveText('Approve scoped changes');
  await expect(trigger).toHaveAccessibleDescription('Approve scoped changes');
  await expect(trigger).toHaveAttribute('aria-expanded','true');
  await expect(trigger).not.toHaveAttribute('title');
  if(page.viewportSize()!.width>600)expect(await compactLabel.evaluate(el=>el.clientWidth>=el.scrollWidth)).toBe(true);
  await expect(panel).toBeHidden();
  await expect.poll(()=>page.evaluate(()=>(window as any).choices.length)).toBe(1);
  await page.evaluate(choice=>(window as any).finishChoice(choice),outcome);
  if(outcome==='full_task'){
    await expect.poll(()=>f.conversation.preferences.restrictions.computer_approval_mode).toBe('full_task');
    await expect(trigger).toContainText('Full task access');
  }
  if(outcome==='full_task'||outcome==='dismissed')await expect(panel).toBeHidden();
  if(outcome==='busy'||outcome==='task'){
    await expect(panel).toContainText(outcome==='task'?'Access granted for this task':'A task is using the computer.');
    const rows=panel.getByRole('radio');
    await expect(rows).toHaveCount(3);
    for(const row of await rows.all())await expect(row).toBeDisabled();
    if(outcome==='task')await expect(panel.getByRole('radio',{name:'Approve scoped changes'})).toBeChecked();
    else await expect(panel.getByRole('radio',{checked:true})).toHaveCount(0);
    await expect(panel.getByRole('combobox')).toHaveCount(0);
    await page.screenshot({path:info.outputPath('access-'+outcome+'.png')});
    await panel.getByRole('button',{name:'Settings',exact:true}).click();
    const future=panel.getByRole('combobox',{name:'For new tasks'});
    await expect(future).toBeVisible();
    await expect(future.locator('option[value="full_task"]')).toHaveJSProperty('disabled',true);
    await expect(panel).not.toContainText(/session_active|Error invoking/);
  }
  if(outcome==='settings'){
    await expect(panel).toBeVisible();
    await expect(panel.getByRole('radio')).toHaveCount(0);
    await expect(panel.getByText('Approved browser sites')).toBeVisible();
  }
  expect(await page.evaluate(()=>(window as any).enables)).toBe(0);
  expect(f.submissions()).toHaveLength(0);
});

test('access stays readable while the conversation admits a new input',async({page})=>{
  await nativeFixture(page,false,'idle',[origin,dataOrigin],{directReview:true});
  const f=await canonicalTalkFixture(page,{computer:true});
  f.complete(0,'The research is ready.');
  await expect(page.getByText('The research is ready.',{exact:true})).toBeVisible();
  let release!:()=>void;
  const held=new Promise<void>(resolve=>{release=resolve;});
  await page.route('**/api/v2/conversations/**',async route=>{
    if(route.request().method()==='POST')await held;
    await route.fallback();
  });
  try{
    await page.locator('.composer textarea').fill('Tell me more.');
    const admitted=page.waitForRequest(request=>request.method()==='POST'&&request.url().includes('/api/v2/conversations/'));
    await page.locator('.composer textarea').press('Enter');
    await admitted;
    const trigger=page.getByRole('button',{name:'Computer access',exact:true});
    await trigger.click();
    const panel=page.getByRole('region',{name:'Computer access',exact:true});
    await expect(panel.getByText('Policy selected before starting')).toBeVisible();
    await expect(panel.getByRole('radio')).toHaveCount(3);
    await expect(panel.getByRole('radio',{name:'Approve scoped changes'})).toBeChecked();
    for(const row of await panel.getByRole('radio').all())await expect(row).toBeDisabled();
    await expect(panel.getByRole('button',{name:'Settings',exact:true})).toBeVisible();
    expect(await page.evaluate(()=>(window as any).policyReviews)).toBe(0);
  }finally{release();}
});

for(const theme of ['light','dark'] as const)test('Windows returns from scoped changes to Full in '+theme,async({page},info)=>{
  await page.setViewportSize({width:1120,height:760});
  await nativeFixture(page,false,'idle');
  await page.addInitScript(()=>{
    const f=window as any;
    f.full=true; f.policyOpens=[]; f.decisions=[]; f.subscribers=new Set<()=>void>();
    f.electron.onComputerStatusChanged=(cb:()=>void)=>{f.subscribers.add(cb);return ()=>f.subscribers.delete(cb);};
    f.electron.desktopPolicyPlacementProtocol=1;
    f.electron.chooseDesktopPolicy=(request:unknown)=>{
      f.policyOpens.push(request);
      if(f.full)return Promise.resolve({choice:'existing',enabled:true,workspace:'craft'});
      return new Promise(resolve=>{f.finishPolicy=(choice:string)=>{
        f.decisions.push(choice); f.full=choice==='full_task';
        resolve({choice,enabled:f.full,workspace:'craft'});
      };});
    };
  });
  const f=await canonicalTalkFixture(page,{computer:true,theme});
  f.conversation.preferences.restrictions.computer_approval_mode='full_task';
  await page.reload();
  const trigger=page.getByRole('button',{name:'Computer access',exact:true});
  const panel=page.getByRole('region',{name:'Computer access',exact:true});
  const full=panel.getByRole('radio',{name:'Full task access',exact:true});
  await trigger.click(); await expect(full).toBeChecked();
  await expect(panel.getByRole('button',{name:'Settings',exact:true})).toBeVisible();
  await expect(panel.getByRole('combobox')).toHaveCount(0);
  await expect(panel.getByRole('button',{name:'Revoke Full access'})).toHaveCount(0);
  const geometry=()=>panel.evaluate(el=>{
    const {left,top,bottom,width}=el.getBoundingClientRect();
    return {left,top,bottom,width};
  });
  const nativeBounds=()=>page.evaluate(()=>(window as any).policyOpens.at(-1));
  for(const layout of ['normal','narrow RTL','room below'] as const){
    if(layout==='narrow RTL'){
      await page.keyboard.press('Escape'); await page.setViewportSize({width:332,height:596});
      await page.evaluate(()=>document.documentElement.dir='rtl');
      await trigger.click(); await expect(full).toBeChecked();
    }
    if(layout==='room below'){
      await page.keyboard.press('Escape');
      await page.locator('.composer:visible').evaluate(el=>{Object.assign((el as HTMLElement).style,{position:'fixed',top:'24px',bottom:'auto',width:'95vw'});});
      await trigger.click(); await expect(full).toBeChecked();
    }
    const request=await nativeBounds();
    expect(request.placement).toBe(layout==='room below'?'below':'above');
    // Let the opening transition settle before comparing compositor geometry.
    await expect.poll(async()=>{
      const rect=await geometry();
      return Math.max(Math.abs(rect.left-request.x),Math.abs(rect.width-request.width),
        Math.abs((request.placement==='above'?rect.bottom:rect.top)-request.y));
    }).toBeLessThan(1);
    const actual=await geometry();
    expect(Math.abs(actual.left-request.x)).toBeLessThan(1);
    expect(Math.abs(actual.width-request.width)).toBeLessThan(1);
    expect(Math.abs((request.placement==='above'?actual.bottom:actual.top)-request.y)).toBeLessThan(1);
    expect(actual.bottom-actual.top).toBeLessThanOrEqual(request.maxHeight+1);
    if(layout==='normal')await page.screenshot({path:info.outputPath('windows-existing-full-'+theme+'.png')});
  }
  await panel.getByRole('radio',{name:'Approve scoped changes',exact:true}).click();
  await expect.poll(()=>f.conversation.preferences.restrictions.computer_approval_mode).toBe('scoped_changes');
  await expect(panel).toBeHidden(); await expect(trigger).toBeFocused();
  expect(await page.evaluate(()=>[(window as any).revokes,(window as any).full])).toEqual([1,false]);
  for(const outcome of ['dismissed','full_task']){
    await trigger.click();
    await expect.poll(async()=>(await nativeBounds()).mode).toBe('scoped_changes');
    await expect(trigger).toHaveAttribute('aria-expanded','true');
    await page.evaluate(choice=>(window as any).finishPolicy(choice),outcome);
    await expect(trigger).toHaveAttribute('aria-expanded','false');
    await expect.poll(()=>f.conversation.preferences.restrictions.computer_approval_mode).toBe(outcome==='dismissed'?'scoped_changes':'full_task');
  }
  await trigger.click(); await expect(full).toBeChecked();
  // A device can revoke access while the existing-grant panel is still open.
  // Keep the Full row usable and dispatch exactly one owner chooser on selection.
  await page.evaluate(()=>{const f=window as any;f.full=false;f.subscribers.forEach((cb:()=>void)=>cb());});
  await expect(full).not.toBeChecked(); await expect(full).toBeEnabled();
  const before=await page.evaluate(()=>(window as any).policyOpens.length);
  await full.click(); await expect(panel).toBeHidden();
  await expect.poll(()=>page.evaluate(()=>(window as any).policyOpens.length)).toBe(before+1);
  await page.evaluate(()=>(window as any).finishPolicy('full_task'));
  await expect(trigger).toHaveAttribute('aria-expanded','false');
  await trigger.click(); await expect(full).toBeChecked();
  await panel.getByRole('button',{name:'Settings',exact:true}).click();
  await panel.getByRole('button',{name:'Revoke Full access',exact:true}).click();
  await expect(panel).toBeHidden();
  await expect(trigger.locator('.access-mode-label')).toHaveText('Access needed');
  await trigger.click(); await expect.poll(async()=>(await nativeBounds()).mode).toBe('full_task');
  await page.evaluate(()=>(window as any).finishPolicy('dismissed'));
  expect(await page.evaluate(()=>[(window as any).decisions,(window as any).revokes,(window as any).enables])).toEqual([['dismissed','full_task','full_task','dismissed'],2,0]);
  expect(f.submissions()).toEqual([]);
});

test('a narrow composer keeps the current policy name readable beside its other actions',async({page})=>{
 await nativeFixture(page,false,'idle');
 await canonicalTalkFixture(page,{computer:true});
 for(const width of [332,390,600]){
   await page.setViewportSize({width,height:760});
   const trigger=page.locator('.composer:visible .access-mode-trigger');
   await expect(trigger.locator('.access-mode-label')).toHaveText('Approve scoped changes');
   const geometry=await trigger.evaluate(el=>{
     const bounds=el.getBoundingClientRect();
     const label=el.querySelector('.access-mode-label')!.getBoundingClientRect();
     const composer=el.closest('.composer')!;
     const buttons=[...composer.querySelectorAll('.composer-footer button')].filter(b=>b!==el&&b.checkVisibility());
     const overlaps=buttons.filter(b=>{
       const other=b.getBoundingClientRect();
       return other.left<bounds.right-1&&other.right>bounds.left+1&&other.top<bounds.bottom-1&&other.bottom>bounds.top+1;
     }).map(b=>b.getAttribute('aria-label')||b.textContent);
     return {overlaps,bodyWidth:document.documentElement.scrollWidth,visible:label.width>8&&label.height>8};
   });
   expect(geometry).toEqual({overlaps:[],bodyWidth:width,visible:true});
 }
});

test('folder-only access is labelled Workspace when no pending task needs a decision',async({page})=>{
 await canonicalTalkFixture(page,{computer:false});
 const button=page.locator('.composer:visible .access-mode-trigger');
 await expect(button).toHaveAccessibleName('Workspace');
 await expect(button).toHaveText('Workspace');
 await button.click();
 const panel=page.getByRole('region',{name:'Workspace',exact:true});
 await expect(panel).toBeVisible();await expect(panel.locator('.access-policies')).toHaveCount(0);
});

for (const scenario of ['same editor','manual takeover','new site','approved related sites','secondary site alone'] as const) test('Talk handles browser access in place: '+scenario,async({page})=>{
  const generic=scenario==='approved related sites'||scenario==='secondary site alone';
  const sites=generic?['https://workshop.example.com','https://data.example.com']:[origin,dataOrigin];
  const destination=generic?(scenario==='secondary site alone'?sites[1]:sites[0])+'/materials':url;
  await nativeFixture(page,scenario!=='new site',scenario==='manual takeover'?'manual':'ready',sites);
  const f=await canonicalTalkFixture(page,{computer:true});
  const previous=scenario==='new site'?undefined:'prior-editor';
  const run={run_id:runID,prompt:'Open the source',status:'waiting_for_input',steps:[],requested_computer_approval_mode:'scoped_changes',pending_input:{id:'browser-request',kind:'computer',mode:'browser',target:'Requested source',url:destination,previous_session:previous}};
  await page.route('**/api/v2/work-items/'+workID,route=>route.fulfill({json:{work:{id:workID,run_id:runID,revision:1},run}}));
  const resolved:any[]=[];await page.route('**/api/v2/jobs/'+runID+'/input',route=>{resolved.push(route.request().postDataJSON());return route.fulfill({json:{run_id:runID}});});
  await page.getByRole('button',{name:'Talk',exact:true}).click();
  await utterance(page,'Show me the forecast source.',0);await expect.poll(()=>f.submissions().length).toBe(1);
  f.conversation.focused_work_id=workID;f.inputs[1].created_work_id=workID;f.complete(1,'Opening the forecast.');
  const starts=()=>page.evaluate(()=>(window as any).starts);
  if(scenario==='same editor'||generic){
    await expect.poll(()=>resolved).toEqual([{input_id:'browser-request',computer_session:'new-browser'}]);
    const requests=await starts();expect(requests).toHaveLength(1);expect(requests[0]).toMatchObject({origin:destination,previousSession:previous,reuseOnly:true,runId:runID,requestId:'browser-request'});
    if(scenario==='secondary site alone')expect(requests[0]).not.toHaveProperty('additionalOrigins');
    else expect(requests[0].additionalOrigins).toEqual([sites[1]]);
  }else{
    const menu=page.locator('.talk-surface').getByRole('region',{name:'Computer access',exact:true});
    const trigger=page.locator('.talk-surface .access-mode-trigger');
    await expect(trigger).toHaveAttribute('aria-expanded','false');
    await expect(menu).toBeHidden();
    await trigger.click();
    await expect(menu.getByText('Requested source',{exact:true})).toBeVisible();
    expect(await starts()).toEqual([]);expect(resolved).toEqual([]);
    if(scenario==='new site'){
      await menu.getByRole('button',{name:'Allow access and continue',exact:true}).click();
      await expect.poll(()=>resolved.length).toBe(1);
      const requests=await starts();expect(requests).toHaveLength(1);expect(requests[0]).not.toHaveProperty('reuseOnly');
    }
  }
  await expect(page.locator('.talk-surface')).toBeVisible();
  // A restored waiting job shows its request without dispatching another start.
  await page.reload();await expect(page.getByRole('textbox',{name:/Ask, draft, analyze/})).toBeVisible();expect(await starts()).toEqual([]);
});

for(const scenario of ['matching folder','additional permission','replaced grant'] as const)test('a spoken save checks its selected folder: '+scenario,async({page})=>{
  const f=await canonicalTalkFixture(page,{computer:true});
  const folder={protocol:1,reference:{session:'folder-session',host:'demo-host',grant:'user-approved',revision:1},permissions:{read:true,write:true,processes:false},backend:'local_host',root:'/demo/Workshop'};
  let current=folder;
  await page.route('**/api/v2/conversations/talk-conversation/configuration',route=>route.fulfill({json:{...f.conversation.preferences,folder:{available:true,session:folder.reference.session}}}));
  await page.route('**/api/v2/execution/workspaces',route=>route.fulfill({json:{protocol:1,workspaces:[current]}}));
  await page.reload();await expect(page.locator('.composer-active-folder')).toContainText('Workshop');
  const run={run_id:runID,prompt:'Save',status:'waiting_for_input',steps:[],pending_input:{id:'folder-request',kind:'workspace',mode:scenario==='additional permission'?'trusted':'edit',target:'folder'}};
  await page.route('**/api/v2/work-items/'+workID,route=>route.fulfill({json:{work:{id:workID,run_id:runID,revision:1},run}}));
  const resolved:any[]=[];await page.route('**/api/v2/jobs/'+runID+'/input',route=>{resolved.push(route.request().postDataJSON());return route.fulfill({json:{run_id:runID}});});
  // The current selection must be ready to admit the dictation in this fixture.
  await page.route('**/api/v2/system',route=>route.fulfill({json:{product:'offgrid',workspace_id:'craft',capabilities:['conversation-inputs-v1','conversation-input-admission-v1','conversation-computer-policy-v1','native-execution-preview-v1']}}));
  await page.getByRole('button',{name:'Talk',exact:true}).click();
  await utterance(page,'Save my notes in the workshop folder.',0);
  await expect.poll(()=>f.submissions().length).toBe(1);
  if(scenario==='replaced grant')current={...folder,reference:{...folder.reference,revision:2}};
  f.conversation.focused_work_id=workID;f.inputs[1].created_work_id=workID;f.complete(1,'Checking the folder.');
  if(scenario==='matching folder'){
    await expect.poll(()=>resolved).toEqual([{input_id:'folder-request',execution:folder.reference}]);
  }else{
    const request=page.locator('.talk-surface').getByRole('region',{name:'Computer access'}).locator('.task-access');
    const trigger=page.locator('.talk-surface .access-mode-trigger');
    await expect(trigger).toHaveAttribute('aria-expanded','false');
    await trigger.click();
    await expect(request).toBeVisible();
    await expect(request.getByRole('button',{name:'Use this workspace',exact:true})).toBeDisabled();
    expect(resolved).toEqual([]);
  }
});
