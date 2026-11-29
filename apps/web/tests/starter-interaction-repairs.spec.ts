import {expect,test} from '@playwright/test';
import {craftFixture} from './helpers/craft-fixture';
import {resolveModelMark} from '../src/features/models/model-marks';
import {readFileSync} from 'node:fs';
import {mkdirSync} from 'node:fs';
import {resolve} from 'node:path';

test('offline marks resolve the six PC identities and retain third-party attribution',()=>{
  for(const [id,label] of [['Meta-Llama-3.1-8B-Instruct-Q4_K_L-f1e3673a9589','Meta'],['NVIDIA-Nemotron-3.5-Bolt-E4B-UD-Q4_K_XL-47d072be609f','NVIDIA'],['Qwen2.5-7B-Instruct-Q4_K_M','Qwen'],['bge-m3','BAAI'],['phi-3.5-mini-instruct.Q4_K_M','Microsoft'],['qwen2.5-3b-instruct-q4_k_m','Qwen'],['unsloth/DeepSeek-R1-Distill-Llama-8B-GGUF','DeepSeek'],['bartowski/gemma-3-4b-it-GGUF','Google']]){
    expect(resolveModelMark({id,architecture:id.startsWith('NVIDIA')?'gemma4':undefined}).brand?.label).toBe(label);
  }
  expect(resolveModelMark({repository:'example-author/custom-model'}).owner).toBe('example-author');
  const registry=readFileSync(resolve('src/features/models/model-marks.ts'),'utf8');
  for(const match of registry.matchAll(/'([\w-]+\.(?:svg|png))'/g)){
    const bytes=readFileSync(resolve('public/brands',match[1]));
    expect(bytes.length).toBeGreaterThan(30);
    if(match[1].endsWith('.svg'))expect(bytes.toString()).not.toMatch(/<script\b|(?:href|src)=["']https?:/i);
  }
});

test('edit sends one follow-up, preserves the original and an unrelated draft',async({page,context})=>{
  await craftFixture(page,'en','dark');
  await context.grantPermissions(['clipboard-read','clipboard-write']);
  await page.goto('/ui/#/chat');
  await page.getByRole('button',{name:/Demo briefing/}).first().click();
  const user=page.locator('article.message.user').first(), original='Prepare a concise briefing with an example.';
  await expect(user).toContainText(original);
  await user.hover();await user.getByRole('button',{name:'Copy',exact:true}).click();
  expect(await page.evaluate(()=>navigator.clipboard.readText())).toBe(original);
  const draft=page.locator('.composer textarea');
  await draft.fill('A separate draft');
  await user.getByRole('button',{name:'Edit message'}).click();
  const dialog=page.getByRole('dialog'), field=dialog.getByRole('textbox');
  await expect(field).toHaveValue(original);
  await field.fill('Revised prompt');await page.keyboard.press('Escape');await expect(dialog).toHaveCount(0);
  await expect(draft).toHaveValue('A separate draft');
  await user.getByRole('button',{name:'Edit message'}).click();await field.fill('Revised prompt');
  await dialog.getByRole('button',{name:'Send again'}).click();
  await expect(page.locator('.message.user')).toHaveCount(2);
  await expect(page.locator('.message.user').last()).toContainText('Revised prompt');
  await expect(user).toContainText(original);await expect(draft).toHaveValue('A separate draft');
});

test('first prompt remains on screen during delayed session creation',async({page})=>{
  await craftFixture(page,'en','light');
  let resume!:()=>void;
  const gate=new Promise<void>(resolve=>{resume=resolve;});
  await page.route('**/v1/sessions',async route=>{if(route.request().method()==='POST')await gate;await route.fallback();});
  await page.goto('/ui/#/chat/new');const draft=page.locator('.composer textarea');
  await draft.fill('First question');await draft.press('Enter');
  try{await expect(page.locator('.work-home')).toHaveCount(0);await expect(page.locator('.message.user')).toHaveText(/First question/);}
  finally{resume();}
  await expect(page.locator('.message.assistant .message-body')).toContainText('A calm answer');
  await expect(page.locator('.message.user')).toHaveCount(1);
});

test('drop on empty Library selects Workspace and waits for audience review',async({page})=>{
  const state=await craftFixture(page,'en','dark');state.mode='empty';
  await page.goto('/ui/#/knowledge');const drop=page.locator('.library-first-document');
  await expect(drop).toBeVisible();
  await expect(drop.getByRole('button',{name:'Add document'})).toBeEnabled();
  await expect(page.locator('.knowledge-workflows,.knowledge-file-list:visible')).toHaveCount(0);
  const out=resolve('../../build/ui-craft/workspace-repair');mkdirSync(out,{recursive:true});
  await page.screenshot({path:resolve(out,'empty-library.png')});
  const transfer=await page.evaluateHandle(()=>{const dt=new DataTransfer();dt.items.add(new File(['Workshop notes'],'field.txt',{type:'text/plain'}));return dt;});
  await drop.dispatchEvent('drop',{dataTransfer:transfer});
  const dialog=page.locator('.library-import-review');await expect(dialog.getByRole('combobox')).toHaveValue('workspace');
  await expect(dialog.getByRole('button',{name:'Add document'})).toBeDisabled();
  await expect(dialog).toContainText('field.txt');
  await page.mouse.click(1,1);await expect(dialog).toContainText('field.txt');expect(state.writes).toEqual([]);
  await dialog.getByRole('button',{name:'Cancel',exact:true}).click();await expect(dialog).toHaveCount(0);
});

test('choosing a Library file before setup keeps it for review after enablement',async({page})=>{
  const state=await craftFixture(page,'en','light');state.mode='empty';
  let enabled=false;
  await page.route('**/v1/models',r=>r.fulfill({json:{data:[{id:'bge-m3',type:'embedding',size:1024}]}}));
  await page.route('**/v1/rag/status',r=>r.fulfill({json:{enabled,stats:{}}}));
  await page.route('**/v1/rag/enable',r=>{expect(r.request().postDataJSON()).toEqual({embedding_model:'bge-m3'});enabled=true;return r.fulfill({json:{success:true}});});
  await page.goto('/ui/#/knowledge');
  await page.locator('[data-knowledge-import]').setInputFiles({name:'draft.txt',mimeType:'text/plain',buffer:Buffer.from('test')});
  await expect(page.locator('.library-pending')).toContainText('draft.txt');
  await page.locator('.knowledge-setup-controls .primary-button').click();
  await expect(page.locator('.library-import-review')).toContainText('draft.txt');
  await expect(page.locator('.library-import-review').getByRole('combobox')).toHaveValue('workspace');
  expect(state.writes.some(path=>path.includes('imports'))).toBe(false);
});

test('General preferences persist and control Enter in Chat',async({page})=>{
  await craftFixture(page,'en','light');await page.goto('/ui/#/settings/general');
  await page.locator('#general-enter').uncheck();await page.locator('#general-recent').uncheck();
  await page.reload();await expect(page.locator('#general-enter')).not.toBeChecked();
  await page.goto('/ui/#/chat/new');const field=page.locator('.composer textarea');
  await field.fill('Line one');await field.press('End');await field.press('Enter');await expect(field).toHaveValue('Line one\n');
  await expect(page.locator('.work-home-recent')).toHaveCount(0);
  await field.press('Control+Enter');await expect(page.locator('.message.user')).toContainText('Line one');
});

test('an attached image offers the installed vision model and preserves the question',async({page})=>{
  const state=await craftFixture(page,'en','dark');
  await page.route('**/api/v2/system',r=>r.fulfill({json:{product:'offgrid',workspace_id:'craft',capabilities:['session-images-v1']}}));
  await page.route('**/v1/models',r=>r.fulfill({json:{data:[
    {id:'Qwen2.5-7B-Instruct-Q4_K_M',type:'llm',loaded:true,capability_status:{vision:'unavailable'}},
    {id:'Qwen3.5-2B-Q4_K_M',type:'vlm',runtime_ready:true,capability_status:{vision:'unknown'}},
  ]}}));await page.goto('/ui/#/chat/new');
  const url=await page.evaluate(()=>document.createElement('canvas').toDataURL());
  const field=page.locator('.composer textarea');await field.fill('What is in this image?');
  await page.locator('input[accept="image/png,image/jpeg"]').setInputFiles({name:'field.png',mimeType:'image/png',buffer:Buffer.from(url.split(',')[1],'base64')});
  const use=page.getByRole('button',{name:'Use Qwen3.5 2B'});await expect(use).toBeVisible();
  await expect(page.locator('.model-preparation')).toHaveCount(0);await use.click();
  await expect(field).toHaveValue('What is in this image?');await expect(page.locator('.composer .image-attachments img')).toBeVisible();
  await expect(page.getByRole('button',{name:'Send',exact:true})).toBeEnabled();
  await page.locator('.model-select-trigger').click();await expect(page.getByRole('option')).toHaveCount(1);
  await expect(page.getByRole('option')).toContainText('Qwen3.5');expect(state.writes).toEqual([]);
});

test('Quick Window opens through its desktop action and stores its size choice',async({page})=>{
  await craftFixture(page,'en','dark');
  await page.addInitScript(()=>{
    const state={mode:'full',shortcut:'Alt+Space',registered:true};
    Object.assign(window,{quickOpened:0,electron:{getSystemTheme:async()=>'dark',onThemeChange:()=>()=>{},getCommandWindow:async()=>state,onCommandWindow:()=>()=>{},setCommandShortcut:async(shortcut:string)=>({...state,shortcut}),openCommandWindow:async()=>{(window as any).quickOpened++;return state;}}});
  });
  await page.goto('/ui/#/settings/shortcuts');
  await page.getByRole('button',{name:'Open quick window'}).click();
  expect(await page.evaluate(()=>(window as any).quickOpened)).toBe(1);
  await page.locator('#quick-expanded').check();await page.reload();await expect(page.locator('#quick-expanded')).toBeChecked();
  const out=resolve('../../build/ui-craft/workspace-repair');mkdirSync(out,{recursive:true});
  await page.screenshot({path:resolve(out,'quick-window-settings.png')});
  await page.goto('/ui/#/settings/general');await expect(page.locator('#general-enter')).toBeVisible();
  await page.screenshot({path:resolve(out,'general-settings.png')});
});

for(const kind of ['image','document'] as const)test(`choosing a ${kind} closes only the upload menu`,async({page})=>{
  await craftFixture(page,'en','dark');
  await page.route('**/api/v2/system',route=>route.fulfill({json:{product:'offgrid',workspace_id:'craft',capabilities:['session-images-v1','session-files-v1']}}));
  await page.goto('/ui/#/chat/new');
  const menu=page.locator('.composer-attachments-menu'), trigger=menu.locator('button[popovertarget]').first();
  await trigger.click();const panel=menu.locator('[popover]').first();
  const input=panel.locator(kind==='image'?'input[accept="image/png,image/jpeg"]':'input[data-attachment="files"]');
  await expect(panel).toBeVisible();
  await input.dispatchEvent('cancel');await expect(panel).toBeVisible();
  const photo=await page.evaluate(()=>document.createElement('canvas').toDataURL().split(',')[1]);
  await input.setInputFiles(kind==='image'?{name:'photo.png',mimeType:'image/png',buffer:Buffer.from(photo,'base64')}:{name:'notes.txt',mimeType:'text/plain',buffer:Buffer.from('Field note.')});
  await expect(trigger).toHaveAttribute('aria-expanded','false');await expect(panel).toBeHidden();
  if(kind==='image')await expect(page.locator('.composer .image-attachments img')).toBeVisible();
});
