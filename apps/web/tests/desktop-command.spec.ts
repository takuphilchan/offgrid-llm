import {expect,test,type Locator,type Page} from '@playwright/test';
import {craftFixture} from './helpers/craft-fixture';
import {desktopCommand} from '../src/i18n/desktop-command';
import {mkdirSync} from 'node:fs';
import {resolve} from 'node:path';

type MenuEdge='above'|'below';

async function desktop(page:Page,locale:'en'|'ar'|'zh-Hans'='en',approvalCard=false,menuEdge?:MenuEdge) {
 const fixture=await craftFixture(page,locale,'dark');
 if(menuEdge)await page.exposeFunction('resizeCommandFixture',(height:number)=>page.setViewportSize({width:680,height}));
 await page.addInitScript(({approvalCard,menuEdge})=>{
  let state={mode:'full',shortcut:'CommandOrControl+Shift+Space',registered:true};
  const listeners=new Set<(value:typeof state)=>void>();
  const publish=()=>listeners.forEach(listener=>listener(state));
  Object.defineProperty(window,'outerWidth',{configurable:true,get:()=>innerWidth*((window as any).nativeZoom??1)});
  const change=(mode:string)=>{state={...state,mode};publish();return Promise.resolve(state);};
  Object.assign(window,{electron:{isDesktop:true,platform:'win32',commandWindowProtocol:1,
   getSystemTheme:async()=>'dark',onThemeChange:()=>()=>{},getBackendInfo:async()=>({state:'ready',managedByDesktop:false}),
   getCommandWindow:async()=>state,onCommandWindow:(callback:(value:typeof state)=>void)=>{listeners.add(callback);return()=>{listeners.delete(callback);};},
   openCommandWindow:()=>change('compact'),expandCommandWindow:()=>change('full'),
   dismissCommandWindow:async()=>{window.dispatchEvent(new Event('offgrid-desktop-dismiss'));return state;},
   setCommandShortcut:async(shortcut:string)=>{state={...state,shortcut,registered:shortcut!==''&&shortcut!=='Alt+Space'};publish();return state;},
   ...(menuEdge?{commandMenuLayoutProtocol:1}:{}),
   setCommandLayout:async(layout:string,_motion?:unknown,menu?:{height:number})=>{
    (window as any).commandLayout=layout;
    if(!menuEdge||state.mode!=='compact')return state;
    // The host adds a gutter, bounded by the space on this side of the monitor.
    const reserve=layout==='input'&&menu?Math.min(420,Math.ceil(menu.height)+16):0;
    const height=layout==='voice'?540:layout==='work'?480:164+reserve;
    if(innerHeight!==height)await (window as any).resizeCommandFixture(height);
    return reserve?{...state,menuPlacement:{edge:menuEdge,reserve}}:state;
   }
  }});
  if(approvalCard){
   const f=window as any;f.policyOpens=0;
   Object.assign(f.electron,{desktopComputerProtocol:3,desktopPolicyPlacementProtocol:1,
    getDesktopAccess:async()=>({enabled:false}), enableDesktopAccess:async()=>{throw Error('Unexpected grant');},
    chooseDesktopPolicy:()=>{f.policyOpens++;return new Promise(resolve=>{f.finishPolicy=resolve;});}
   });
  }
 },{approvalCard,menuEdge});
 return fixture;
}

async function compactMenuFixture(page:Page,edge:MenuEdge) {
 const fixture=await desktop(page,'en',true,edge);
 await page.route('**/api/v2/system',route=>route.fulfill({json:{product:'offgrid',workspace_id:'craft',
  capabilities:['agent-conversations-v1','agent-profiles-v1','session-files-v1','session-images-v1',
   'conversation-input-admission-v1','conversation-inputs-v1','conversation-computer-policy-v1']}}));
 await page.route('**/v1/models',route=>route.fulfill({json:{data:Array.from({length:9},(_,i)=>({id:`Workshop-Model-${i+1}`,type:'chat'}))}}));
 await page.goto('/ui/#/chat/new');
 await page.evaluate(()=>window.electron!.openCommandWindow!());
 await page.setViewportSize({width:680,height:164});
 await page.locator('.composer textarea').fill('Keep this workshop draft');
 return fixture;
}

async function expectClickable(control:Locator) {
 await control.scrollIntoViewIfNeeded();
 await expect(control).toBeInViewport();
 await expect.poll(()=>control.evaluate(el=>{
  const rect=el.getBoundingClientRect();
  return el.contains(document.elementFromPoint(rect.x+rect.width/2,rect.y+rect.height/2));
 })).toBe(true);
}

async function expectMenuOnEdge(page:Page,edge:MenuEdge,panel:Locator) {
 await expect(panel).toBeVisible();
 await expect.poll(()=>panel.evaluate((el,edge)=>{
  const draft=document.querySelector('.composer textarea')!.getBoundingClientRect();
  const menu=el.getBoundingClientRect();
  return innerHeight>164&&(edge==='above'?menu.bottom<=draft.top:menu.top>=draft.bottom);
 },edge)).toBe(true);
 await expect.poll(()=>page.evaluate(()=>(window as any).commandLayout)).toBe('input');
}

for(const edge of ['above','below'] as const)for(const surface of ['attachments','model','settings'] as const) {
 test(`compact ${surface} menu opens ${edge} the draft`,async({page})=>{
  const fixture=await compactMenuFixture(page,edge);
  const selector={attachments:'.composer-attachments-menu',model:'.composer-actions .model-select',settings:'.composer-context-menu'}[surface];
  const root=page.locator(selector);
  const trigger=root.getByRole('button').first();
  const panel=root.locator('[popover]').first();
  const access=page.getByRole('button',{name:'Computer access',exact:true});
  await expect(access).toBeInViewport();
  const draft=page.locator('.composer textarea');
  const draftTop=await draft.evaluate(el=>el.getBoundingClientRect().top);
  await trigger.click();
  await expectMenuOnEdge(page,edge,panel);
  // Above-edge growth changes the window origin. In screen coordinates the
  // draft should remain where the user clicked, whichever edge supplied room.
  await expect.poll(()=>draft.evaluate((el,{draftTop,edge})=>Math.abs(
   el.getBoundingClientRect().top-draftTop-(edge==='above'?innerHeight-164:0)
  ),{draftTop,edge})).toBeLessThan(2);
  if(surface==='attachments'){
   const actions=panel.getByRole('button');
   await expect(actions.first()).toBeEnabled();
   expect(await actions.count()).toBeGreaterThan(1);
   await expectClickable(actions.first());
   await expectClickable(actions.last());
   await page.keyboard.press('Escape');
  }else if(surface==='model'){
   const options=panel.getByRole('option');
   await expect(options).toHaveCount(9);
   await expectClickable(options.first());
   await expectClickable(options.last());
   await panel.getByRole('searchbox').fill('Model-9');
   await expect(options).toHaveCount(1);
   await options.click();
   await expect(trigger.locator('[title="Workshop-Model-9"]')).toHaveCount(1);
  }else{
   const agent=panel.locator('.chat-agent-selector');
   const agentTrigger=agent.getByRole('button').first();
   await expectClickable(agentTrigger);
   await expectClickable(panel.locator('.composer-settings-link').last());
   await agentTrigger.click();
   const child=agent.getByRole('region');
   await expectMenuOnEdge(page,edge,child);
   await expect(child.getByRole('radio',{name:/Researcher/})).toBeVisible();
   await expectClickable(child.locator('.profile-option').first());
   await expectClickable(child.locator('.profile-option').last());
   await expectClickable(child.getByRole('link'));
   await page.keyboard.press('Escape');
   await expect(child).toBeHidden();
   await expect(agentTrigger).toBeFocused();
   await expectMenuOnEdge(page,edge,panel);
   await page.keyboard.press('Escape');
  }
  await expect(panel).toBeHidden();
  await expect(trigger).toBeFocused();
  await expect.poll(()=>page.evaluate(()=>innerHeight)).toBe(164);
  await expect(draft).toHaveValue('Keep this workshop draft');
  await expect(access).toHaveAttribute('aria-expanded','false');
  expect(await page.evaluate(()=>(window as any).policyOpens)).toBe(0);
  expect(fixture.writes).toEqual([]);
 });
}

test('a compact menu keeps the current work layout for a longer draft',async({page})=>{
 const fixture=await compactMenuFixture(page,'below');
 const draft=page.locator('.composer textarea');
 const text='Please review the upcoming workshop agenda. '.repeat(5);
 await draft.fill(text);
 await expect.poll(()=>page.evaluate(()=>innerHeight)).toBe(480);
 const picker=page.locator('.composer .model-select-trigger');
 await picker.click();
 await expect(page.getByRole('searchbox')).toBeInViewport();
 await expect(page.locator('.command-window')).not.toHaveAttribute('data-menu-edge',/./);
 await page.keyboard.press('Escape');
 await expect(picker).toBeFocused();
 expect(await page.evaluate(()=>({height:innerHeight,layout:(window as any).commandLayout}))).toEqual({height:480,layout:'work'});
 await expect(draft).toHaveValue(text);
 expect(fixture.writes).toEqual([]);
});

test('compact approvals return from device Settings to the same draft and input height',async({page})=>{
 const fixture=await desktop(page,'en',true);
 await page.route('**/api/v2/system',route=>route.fulfill({json:{product:'offgrid',workspace_id:'craft',
  capabilities:['conversation-input-admission-v1','conversation-inputs-v1','conversation-computer-policy-v1']}}));
 await page.goto('/ui/#/chat/new');
 await page.evaluate(()=>window.electron!.openCommandWindow!());
 await page.setViewportSize({width:680,height:164});
 const draft=page.locator('.composer textarea');
 await draft.fill('Keep this workshop draft');
 const access=page.getByRole('button',{name:'Computer access',exact:true});
 const layout=()=>page.evaluate(()=>(window as any).commandLayout);
 await expect.poll(layout).toBe('input');
 await access.click();
 await expect(access).toHaveAttribute('aria-expanded','true');
 await expect(page.locator(':popover-open')).toHaveCount(0);
 expect(await layout()).toBe('input');
 await page.evaluate(()=>(window as any).finishPolicy({choice:'settings',enabled:false,workspace:'craft'}));
 await expect.poll(layout).toBe('work');
 await page.setViewportSize({width:680,height:480});
 const panel=page.getByRole('region',{name:'Computer access',exact:true});
 await expect(panel.getByText('Settings',{exact:true})).toBeInViewport();
 await expect(panel.locator('select').first()).toBeInViewport();
 await page.keyboard.press('Escape');
 await expect(access).toBeFocused();
 await expect.poll(layout).toBe('input');
 await page.setViewportSize({width:680,height:164});
 await expect(draft).toHaveValue('Keep this workshop draft');
 expect(await page.evaluate(()=>(window as any).policyOpens)).toBe(1);
 expect(fixture.writes).toEqual([]);
});

test('summon and expand preserve the draft without submitting or duplicating work',async({page})=>{
 const fixture=await desktop(page);
 await page.goto('/ui/#/chat');
 const input=page.locator('.composer textarea');
 await input.fill('Open the application I choose');
 const before=fixture.writes.length;
 await page.evaluate(()=>window.electron!.openCommandWindow!());
 await page.setViewportSize({width:720,height:480});
 await expect(page.locator('.app-shell')).toHaveClass(/command-window/);
 await expect(input).toHaveValue('Open the application I choose');
 await expect(page.locator('#workspace-sidebar')).toBeHidden();
 await page.getByRole('button',{name:desktopCommand('en').expand,exact:true}).click();
 await expect(page.locator('.app-shell')).not.toHaveClass(/command-window/);
 await expect(input).toHaveValue('Open the application I choose');
 expect(fixture.writes.length).toBe(before);
});

test('settings is the configuration destination and shortcut conflict is recoverable',async({page})=>{
 await desktop(page);await page.goto('/ui/#/settings/shortcuts');
 await expect(page.locator('.desktop-command-settings')).toBeVisible();
 await page.getByLabel(desktopCommand('en').shortcut,{exact:true}).selectOption('Alt+Space');
 await expect(page.getByText(desktopCommand('en').conflict,{exact:true})).toBeVisible();
 await page.getByLabel(desktopCommand('en').shortcut,{exact:true}).selectOption('CommandOrControl+Alt+Space');
 await expect(page.getByText(desktopCommand('en').conflict,{exact:true})).toHaveCount(0);
 await page.getByRole('button',{name:desktopCommand('en').open,exact:true}).click();
 await expect(page.locator('.composer textarea')).toBeVisible();
 await expect(page.locator('.app-shell')).toHaveClass(/command-window/);
});

for(const locale of ['en','ar','zh-Hans'] as const) test(`compact rendering ${locale}`,async({page})=>{
 await desktop(page,locale);await page.setViewportSize({width:720,height:480});await page.goto('/ui/#/chat');
 await page.evaluate(()=>window.electron!.openCommandWindow!());
 await expect(page.locator('.command-window-header')).toBeVisible();
 await expect(page.locator('.composer textarea')).toBeVisible();
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
 const directory=resolve('../../build/ui-craft/desktop-agent');mkdirSync(directory,{recursive:true});
 await page.screenshot({path:resolve(directory,`quick-${locale}.png`)});
});

test('idle command input stays compact and typing does not submit a task',async({page})=>{
 const fixture=await desktop(page);await page.goto('/ui/#/chat/new');
 await page.evaluate(()=>window.electron!.openCommandWindow!());
 await page.setViewportSize({width:720,height:144});
 const input=page.locator('.composer textarea');
 await expect(input).toBeInViewport();
 const before=fixture.writes.length;
 await input.fill('Find the browser tab I was working on');
 await expect(page.getByRole('button',{name:'Send',exact:true})).toBeInViewport();
 const directory=resolve('../../build/ui-craft/desktop-agent');mkdirSync(directory,{recursive:true});
 await page.screenshot({path:resolve(directory,'quick-input.png')});
 expect(fixture.writes.length).toBe(before);
});

test('saved reduced motion applies on first Chat load before visiting Settings',async({page})=>{
 await desktop(page);
 await page.addInitScript(()=>localStorage.setItem('offgrid.appearance.v1',JSON.stringify({version:1,light:'offgrid',dark:'offgrid',textSize:100,reduceMotion:true})));
 await page.goto('/ui/#/chat');
 await expect(page.locator('html')).toHaveAttribute('data-reduce-motion','true');
 await page.getByRole('button',{name:'Response settings',exact:true}).click();
 await expect(page.getByRole('region',{name:'Response settings',exact:true})).toHaveCSS('animation-duration','1e-05s');
 await page.keyboard.press('Escape');
 await expect(page.getByRole('button',{name:'Response settings',exact:true})).toBeFocused();
});

test('compact input grows when native zoom leaves too little room and settles after resizing',async({page})=>{
 const fixture=await desktop(page);await page.goto('/ui/#/chat/new');
 const input=page.locator('.composer textarea');await input.fill('Keep this unsent request');
 await page.evaluate(()=>window.electron!.openCommandWindow!());
 // The viewport sizes match a 680x164 native window at 200% zoom and its
 // existing 680x480 work layout. This fixture checks the resize protocol;
 // the packaged native check separately exercises actual Chromium zoom.
 await page.setViewportSize({width:340,height:82});
 await expect.poll(()=>page.evaluate(()=>(window as any).commandLayout)).toBe('work');
 await page.setViewportSize({width:340,height:240});
 const picker=page.locator('.composer .model-select-trigger');
 await expect(input).toBeInViewport();await expect(picker).toBeInViewport();
 await picker.click();await page.keyboard.press('Escape');
 await expect(picker).toBeFocused();
 await expect.poll(()=>page.evaluate(()=>(window as any).commandLayout)).toBe('work');
 await page.setViewportSize({width:680,height:164});
 await expect.poll(()=>page.evaluate(()=>(window as any).commandLayout)).toBe('input');
 await expect(input).toHaveValue('Keep this unsent request');
 await expect(page.locator('.composer .model-select-trigger')).toHaveCount(1);
 expect(fixture.writes).toEqual([]);
});

test('native resize reads the page zoom even when the outer and inner widths disagree',async({page})=>{
 const fixture=await desktop(page);await page.goto('/ui/#/chat/new');
 await page.evaluate(()=>window.electron!.openCommandWindow!());
 await page.setViewportSize({width:680,height:164});
 await expect.poll(()=>page.evaluate(()=>(window as any).commandLayout)).toBe('input');
 const applyFrame=(outer:number,zoom:number)=>page.evaluate(async({outer,zoom})=>{
  // The real window can have acquired its next width while Chromium still
  // paints the previous viewport. Only the page zoom is authoritative.
  Object.defineProperty(window,'outerWidth',{configurable:true,get:()=>outer});
  window.electron!.getCommandZoomFactor=()=>zoom;
  window.dispatchEvent(new Event('resize'));
  await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
 },{outer,zoom});
 await applyFrame(896,1);
 expect(await page.evaluate(()=>(window as any).commandLayout)).toBe('input');
 await applyFrame(680,1.25);
 expect(await page.evaluate(()=>(window as any).commandLayout)).toBe('work');
 expect(fixture.writes).toEqual([]);
});

test('an intermediate native resize does not retain a larger input layout',async({page})=>{
 const fixture=await desktop(page);await page.goto('/ui/#/chat/new');
 await page.evaluate(()=>window.electron!.openCommandWindow!());
 await page.setViewportSize({width:680,height:164});
 await expect.poll(()=>page.evaluate(()=>(window as any).commandLayout)).toBe('input');
 await page.evaluate(()=>document.documentElement.dataset.windowTransition='resizing');
 await page.setViewportSize({width:680,height:82});
 await page.evaluate(()=>new Promise<void>(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))));
 await page.setViewportSize({width:680,height:164});
 await page.evaluate(()=>delete document.documentElement.dataset.windowTransition);
 await expect.poll(()=>page.evaluate(()=>(window as any).commandLayout)).toBe('input');
 // Chromium can expose the resized innerHeight before CSS viewport units
 // settle. The old workspace geometry must not become a retained overflow.
 await page.locator('.workspace').evaluate(node=>(node as HTMLElement).style.height='480px');
 await page.setViewportSize({width:680,height:82});
 await page.evaluate(()=>new Promise<void>(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))));
 await page.setViewportSize({width:680,height:164});
 await page.locator('.workspace').evaluate(node=>(node as HTMLElement).style.removeProperty('height'));
 await expect.poll(()=>page.evaluate(()=>(window as any).commandLayout)).toBe('input');
 expect(fixture.writes).toEqual([]);
});

test('zooming while the model menu closes keeps enough room for input',async({page})=>{
 const fixture=await desktop(page);await page.goto('/ui/#/chat/new');
 await page.evaluate(()=>window.electron!.openCommandWindow!());
 const input=page.locator('.composer textarea');await input.fill('Retain the request');
 await page.setViewportSize({width:680,height:164});
 const picker=page.locator('.composer .model-select-trigger');await picker.click();
 await expect.poll(()=>page.evaluate(()=>(window as any).commandLayout)).toBe('work');
 await page.evaluate(()=>(window as any).nativeZoom=2);
 await page.setViewportSize({width:340,height:240});
 await page.keyboard.press('Escape');await expect(picker).toBeFocused();
 await expect(page.locator('html')).not.toHaveAttribute('data-window-transition',/./);
 await expect.poll(()=>page.evaluate(()=>(window as any).commandLayout)).toBe('work');
 await expect(input).toHaveValue('Retain the request');expect(fixture.writes).toEqual([]);
});

for(const locale of ['en','ar','zh-Hans'] as const) for(const width of [320,680]) test(`quick model menu grows and preserves input ${locale} ${width}`,async({page})=>{
 const fixture=await desktop(page,locale);await page.goto('/ui/#/chat/new');
 await page.evaluate(()=>window.electron!.openCommandWindow!());await page.setViewportSize({width,height:164});
 const input=page.locator('.composer textarea');await input.fill('Keep this request');
 const model=page.locator('.composer-actions .model-select-trigger');
 await expect(model).toBeInViewport();await expect(input).toBeInViewport();
 await model.click();await expect.poll(()=>page.evaluate(()=>(window as any).commandLayout)).toBe('work');
 await page.setViewportSize({width,height:480});
 await expect(page.locator('.model-select-options [role=option]').first()).toBeInViewport();
 await page.keyboard.press('Escape');await expect(model).toBeFocused();
 await expect.poll(()=>page.evaluate(()=>(window as any).commandLayout)).toBe('input');
 await expect(input).toHaveValue('Keep this request');expect(fixture.writes).toEqual([]);
});
