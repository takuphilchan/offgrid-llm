import {expect, test} from '@playwright/test';
import {mkdirSync, writeFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {craftFixture} from './helpers/craft-fixture';
import {workspaceExperience} from '../src/i18n/workspace-experience';

// Repeat with the same production bundle, local routes, one worker and the
// same machine. requestAnimationFrame is a main-thread proxy for display lag.
test('typing into a populated chat preserves draft, focus and reading position', async ({page}) => {
  test.setTimeout(120_000);
  await craftFixture(page,'en','light');
  const session = {name:'Field notes',model_id:'Local-Research-7B-Instruct-Q4_K_M-long-model-name',
    messages:Array.from({length:120},(_,i)=>({role:i%2?'assistant':'user',content:i%2?
      '## Visit '+i+'\n\nReview the water supply and verify the maintenance log. '.repeat(4)+'\n\n- Inspect the pump\n- Check the previous entry':
      'What information was recorded during visit '+i+'?'}))};
  await page.route('**/v1/sessions',r=>r.fulfill({json:{sessions:[session]}}));
  await page.route('**/v1/sessions/Field%20notes',r=>r.fulfill({json:session}));
  await page.route('**/v1/sessions/*/turn',r=>r.fulfill({json:{turn:null}}));
  const cdp=await page.context().newCDPSession(page);
  await cdp.send('Emulation.setCPUThrottlingRate',{rate:4});
  await page.goto('/ui/#/chat');
  const area=page.locator('.composer textarea'), pane=page.locator('.conversation');
  await expect(page.locator('.conversation article.message')).toHaveCount(120);
  await expect(area).toBeEnabled();
  await pane.hover();await page.mouse.wheel(0,-1200);
  await expect(page.locator('.chat-latest')).toBeVisible();
  await area.focus();
  const startScroll=await pane.evaluate(el=>el.scrollTop);
  await area.evaluate(node=>{
    const times:number[]=[];
    const probe={unrelatedVoiceReads:0};
    const read=Storage.prototype.getItem;
    Storage.prototype.getItem=function(key:string){
      if(key.includes(':voice-preferences:'))probe.unrelatedVoiceReads++;
      return read.call(this,key);
    };
    Object.assign(node,{draftProbe:probe});
    node.addEventListener('input',()=>{
      const at=performance.now();
      requestAnimationFrame(()=>times.push(performance.now()-at));
    },{capture:true});
    Object.assign(node,{inputFrames:times});
  });
  const draft='Please compare the two field reports and list the differences.';
  await area.pressSequentially(draft,{delay:12});
  await expect(area).toHaveValue(draft);await expect(area).toBeFocused();
  await expect(page.locator('.conversation article.message')).toHaveCount(120);
  const results=await area.evaluate(async node=>{
    await new Promise(requestAnimationFrame);
    return [...((node as HTMLTextAreaElement & {inputFrames:number[]}).inputFrames)].sort((a,b)=>a-b);
  });
  expect(results).toHaveLength(draft.length);
  const endScroll=await pane.evaluate(el=>el.scrollTop);
  expect(Math.abs(endScroll-startScroll)).toBeLessThanOrEqual(1);
  const unrelatedVoiceReads=await area.evaluate(node=>(node as HTMLTextAreaElement & {draftProbe:{unrelatedVoiceReads:number}}).draftProbe.unrelatedVoiceReads);
  expect(unrelatedVoiceReads).toBe(0);
  const summary={unrelatedVoiceReads,messages:session.messages.length,slowdown:4,keystrokes:results.length,scroll_delta:endScroll-startScroll,
    input_to_frame_ms:{p50:results[Math.ceil(results.length*.50)-1],p95:results[Math.ceil(results.length*.95)-1],max:results.at(-1)}};
  const dir=resolve('../../build/ui-craft/chat');mkdirSync(dir,{recursive:true});
  writeFileSync(resolve(dir,'populated-typing.json'),JSON.stringify(summary,null,2)+'\n');
  console.log(JSON.stringify(summary));
});


test('two open workspaces reflect the same saved draft, clear and storage reset', async ({page,context}) => {
  const other=await context.newPage();
  await craftFixture(page,'en','light');
  await craftFixture(other,'en','light');
  for (const tab of [page,other]) {
    await tab.goto('/ui/#/chat');
    await expect(tab.locator('.composer textarea')).toBeEnabled();
  }
  const here=page.locator('.composer textarea'), there=other.locator('.composer textarea');
  await here.fill('Review pump 14');
  await expect(there).toHaveValue('Review pump 14');
  await there.fill('');
  await expect(here).toHaveValue('');
  await here.fill('Keep the latest revision');
  await expect(there).toHaveValue('Keep the latest revision');
  // A real clear from the sibling document sends a null-key storage event.
  await other.evaluate(()=>localStorage.clear());
  await expect(here).toHaveValue('');
});


for(const view of [
  {locale:'en',theme:'light',width:1280,height:800},
  {locale:'ar',theme:'dark',width:360,height:640}
]) test('saved exchanges and their controls fit the reading direction in '+view.locale,async({page})=>{
  await page.setViewportSize({width:view.width,height:view.height});
  await craftFixture(page,view.locale,view.theme);
  const session={name:'Field notes',model_id:'Local-Research-7B-Instruct-Q4_K_M-long-model-name',messages:[
    {role:'user',content:'Which pump needs attention?'},
    {role:'assistant',content:'The pump at the east gate. Its last maintenance entry mentions a leaking seal.',job_id:'run-field-notes'},
    {role:'user',content:'What should I check first?'},
    {role:'assistant',content:'Compare the last two entries for that pump. Look for a change in pressure or any recorded seal repairs.'}
  ]};
  await page.route('**/v1/sessions',r=>r.fulfill({json:{sessions:[session]}}));
  await page.route('**/v1/sessions/Field%20notes',r=>r.fulfill({json:session}));
  await page.route('**/v1/sessions/*/turn',r=>r.fulfill({json:{turn:null}}));
  await page.goto('/ui/#/chat');
  await expect(page.locator('article.message')).toHaveCount(4);
  const first=page.locator('article.message.assistant').first();
  const details=first.getByRole('button',{name:workspaceExperience[view.locale as 'en'|'ar'].responseDetails,exact:true});
  const work=first.locator('.message-job-link');
  await expect(work).toBeHidden();
  await details.click();
  await expect(work).toBeVisible();
  await expect(work).toHaveAttribute('href','#/agents/task/run-field-notes');
  await page.keyboard.press('Escape');
  await expect(details).toBeFocused();
  const user=page.locator('.message.user').last(),bubble=user.locator('.message-body');
  const row=(await user.boundingBox())!,body=(await bubble.boundingBox())!;
  expect(body.width).toBeLessThan(row.width);
  await expect(bubble).toHaveCSS('direction','ltr');
  expect(Math.abs(view.locale==='ar'?body.x-row.x:row.x+row.width-body.x-body.width)).toBeLessThanOrEqual(1);
  const actions=page.locator('.message-actions').last().getByRole('button');
  await expect(actions).toHaveCount(2);
  for(const button of await actions.all()){
    await expect(button).toHaveAccessibleName(/\S/);
    await expect(button).toBeInViewport();
  }
  const overflow=await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth);
  expect(overflow).toBeLessThanOrEqual(1);
  await expect(page.locator('#workspace-startup')).toHaveCount(0);
  await page.evaluate(()=>document.fonts.ready);
  const dir=resolve('../../build/ui-craft/chat');mkdirSync(dir,{recursive:true});
  await page.screenshot({path:resolve(dir,'kit-chat-'+view.locale+'.png')});
});
