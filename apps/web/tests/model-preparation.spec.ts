import {expect,test,type Page} from '@playwright/test';
import {craftFixture} from './helpers/craft-fixture';
import {mkdirSync} from 'node:fs';
import {startupCopy} from '../src/lib/workspace-startup';
import type {LanguageCode} from '../src/i18n/language';

const first='Local-Research-7B-Instruct-Q4_K_M-long-model-name';
const second='Second-local-model';
function latch(){let release!:()=>void;const promise=new Promise<void>(resolve=>{release=resolve;});return {promise,release};}
async function boot(page:Page,desktop=true,supported=true,theme='light',locale:LanguageCode='en'){
 await craftFixture(page,locale,theme);
 if(desktop)await page.addInitScript(({theme,locale,copy})=>{Object.assign(window,{electron:{isDesktop:true,getSystemTheme:async()=>theme,onThemeChange:()=>()=>{},presentation:{locale,effectiveTheme:theme,direction:locale==='ar'?'rtl':'ltr',copy}}});},{theme,locale,copy:startupCopy(locale)});
 await page.route('**/api/v2/system',route=>route.fulfill({json:{product:'offgrid',api_version:2,workspace_id:'preparation-fixture',capabilities:supported?['selected-model-preparation-v1']:[]}}));
 await page.route('**/v1/models',route=>route.fulfill({json:{data:[{id:first,type:'chat',format:'gguf'},{id:second,type:'chat',format:'gguf'}]}}));
}

for(const locale of ['en','ar'] as const) test('long selected model keeps its own indicator space in '+locale,async({page})=>{
 await boot(page,true,true,'light',locale);
 const id='NVIDIA-Nemotron-3.5-Bolt-E4B-UD-Q4_K_XL-47d072be609f', gate=latch();
 await page.emulateMedia({reducedMotion:'reduce'});
 await page.route('**/v1/models',r=>r.fulfill({json:{data:[{id,type:'chat',format:'gguf'}]}}));
 await page.route('**/v1/inference/prepare',async r=>{await gate.promise;await r.fulfill({json:{model:id,prepared:true}});});
 await page.goto('/ui/#/chat');
 await page.getByRole('button',{name:startupCopy(locale).startupOpenPreparing,exact:true}).click();
 const trigger=page.locator('.composer .model-select-trigger');
 try {
  for(const width of [1120,390,320]){
   await page.setViewportSize({width,height:760});
   const layout=await trigger.evaluate(el=>{
    const label=el.querySelector('.model-trigger-name')!,status=el.querySelector('.model-warm-indicator')!;
    const a=label.getBoundingClientRect(),b=status.getBoundingClientRect(),box=el.getBoundingClientRect();
    return {gap:getComputedStyle(el).direction==='rtl'?a.left-b.right:b.left-a.right,inside:b.left>=box.left&&b.right<=box.right,overflow:getComputedStyle(label).overflowX};
   });
   expect(layout.gap).toBeGreaterThanOrEqual(3);
   expect(layout.inside).toBe(true);
   expect(layout.overflow).toBe('hidden');
  }
 } finally {gate.release();}
 await expect(trigger.locator('.model-warm-indicator')).toHaveCount(0);
});

test('desktop prepares only the selection before Send and keeps the draft editable',async({page})=>{
 await boot(page);const ready=latch();const calls:string[]=[];
 await page.route('**/v1/inference/prepare',async route=>{calls.push(route.request().postDataJSON().model);await ready.promise;await route.fulfill({json:{model:first,prepared:true,elapsed_ms:100,context_window:4096}});});
 await page.goto('/ui/#/chat');const status=page.locator('.model-preparation'),input=page.locator('.composer textarea');
 await expect(page.locator('#workspace-startup .startup-stage')).toHaveText('Preparing your model');
 await page.getByRole('button',{name:'Open workspace while preparing',exact:true}).click();
 await expect(page.locator('#workspace-startup')).toHaveCount(0);
 await expect(status).toHaveAttribute('data-state','preparing');await expect(input).toBeEnabled();
 await expect(page.locator('.composer .model-warm-indicator')).toBeVisible();
 expect((await status.boundingBox())!.height).toBeLessThanOrEqual(1);
 await input.fill('Keep this draft while the model loads');await input.press('Enter');
 await expect(input).toHaveValue('Keep this draft while the model loads');await expect(page.getByRole('button',{name:'Send',exact:true})).toBeDisabled();
 expect(calls).toEqual([first]);ready.release();await expect(status).toHaveAttribute('data-state','ready');
 await expect(page.locator('.model-warm-indicator')).toHaveCount(0);
 // Readiness stays available to assistive technology and navigation observers,
 // without retaining a technical status line above every conversation.
 expect((await status.boundingBox())!.height).toBeLessThanOrEqual(1);
 await expect(page.getByRole('button',{name:'Send',exact:true})).toBeEnabled();await expect(input).toHaveValue('Keep this draft while the model loads');
 await page.evaluate(()=>window.dispatchEvent(new Event('focus')));await expect(status).toHaveAttribute('data-state','ready');expect(calls).toEqual([first]);
});

test('preparation failure offers a retry without losing the draft',async({page})=>{
 await boot(page);let attempts=0;
 await page.route('**/v1/inference/prepare',route=>++attempts===1?route.fulfill({status:503,json:{error:{message:'Not enough available memory'}}}):route.fulfill({json:{model:first,prepared:true,elapsed_ms:10,context_window:4096}}));
 await page.goto('/ui/#/chat');const status=page.locator('.model-preparation');await expect(status).toHaveAttribute('data-state','failed');
 await page.getByRole('button',{name:'Open workspace',exact:true}).click();
 await expect(page.locator('#workspace-startup')).toHaveCount(0);
 await page.locator('.composer textarea').fill('My retained draft');await status.getByRole('button',{name:'Try again',exact:true}).click();
 await expect(status).toHaveAttribute('data-state','ready');await expect(page.locator('.composer textarea')).toHaveValue('My retained draft');expect(attempts).toBe(2);
});

test('a late result cannot prepare another selected model',async({page})=>{
 await boot(page);const a=latch(),b=latch();const calls:string[]=[];
 await page.addInitScript(()=>{
  const fetch=window.fetch.bind(window);
  window.fetch=(input,init)=>{
   if(String(input)==='/v1/inference/prepare')init?.signal?.addEventListener('abort',()=>document.documentElement.dataset.preparationAborted='true',{once:true});
   return fetch(input,init);
  };
 });
 await page.route('**/v1/inference/prepare',async route=>{const model=route.request().postDataJSON().model;calls.push(model);await (model===first?a:b).promise;await route.fulfill({json:{model,prepared:true,elapsed_ms:10,context_window:4096}}).catch(()=>{});});
 await page.goto('/ui/#/chat');const status=page.locator('.model-preparation');await expect(status).toHaveAttribute('data-state','preparing');
 await page.getByRole('button',{name:'Open workspace while preparing',exact:true}).click();
 await page.locator('.model-select-trigger').click();await page.getByRole('option').filter({hasText:'Second local model'}).click();
 await expect.poll(()=>calls).toEqual([first,second]);await expect(page.locator('html')).toHaveAttribute('data-preparation-aborted','true');a.release();await expect(status).toHaveAttribute('data-state','preparing');
 b.release();await expect(status).toHaveAttribute('data-state','ready');
 await expect(page.locator('#workspace-startup')).toHaveCount(0);
});

test('the open picker follows actual residency across a switch and an external eviction',async({page})=>{
 await boot(page);
 let resident=first;
 const switching=latch();
 const calls:string[]=[];
 await page.route('**/v1/models',route=>route.fulfill({json:{data:[first,second].map(id=>({id,loaded:id===resident,type:'chat',format:'gguf'}))}}));
 await page.route('**/v1/inference/prepare',async route=>{
  const id=route.request().postDataJSON().model;
  calls.push(id);
  if(id===second)await switching.promise;
  resident=id;
  await route.fulfill({json:{model:id,prepared:true}});
 });
 await page.goto('/ui/#/chat');
 const picker=page.locator('.composer .model-select-trigger'), options=page.getByRole('option');
 await expect(page.locator('.model-preparation')).toHaveAttribute('data-state','ready');
 await picker.click();
 await expect(options.first()).toContainText('Loaded');
 await options.last().click();
 await expect(page.locator('.model-warm-indicator')).toBeVisible();
 await picker.click();
 await expect(options.last()).toHaveAttribute('aria-selected','true');
 switching.release();
 await expect(options.last()).toContainText('Loaded');
 await expect(options.first()).not.toContainText('Loaded');
 await page.keyboard.press('Escape');
 resident=first;
 await picker.click();
 await expect(options.first()).toContainText('Loaded');
 await expect(options.last()).not.toContainText('Loaded');
 await options.last().click();
 await expect.poll(()=>calls).toEqual([first,second,second]);
 await expect(page.locator('.model-preparation')).toHaveAttribute('data-state','ready');
});

for (const [width,height,locale] of [[1280,800,'en'],[900,620,'en'],[390,844,'ar']] as const) {
 test(`progress track stays put when the selected model starts preparing at ${width}px`,async({page})=>{
   await boot(page,true,true,'light',locale);
   const inventory=latch(), prepared=latch();
   await page.route('**/v1/models',async route=>{await inventory.promise;await route.fallback();});
   await page.route('**/v1/inference/prepare',async route=>{await prepared.promise;await route.fulfill({json:{model:first,prepared:true}});});
   await page.setViewportSize({width,height});
   try {
     await page.goto('/ui/#/chat');
     const entrance=page.locator('#workspace-startup'), copy=startupCopy(locale);
     const track=entrance.locator('.startup-progress');
     await expect(entrance.locator('.startup-stage')).toHaveText(copy.opening);
     await expect(track).toBeVisible();
     const opening=await track.boundingBox();
     inventory.release();
     await expect(entrance.locator('.startup-stage')).toHaveText(copy.startupPreparing);
     await expect(entrance.getByRole('button',{name:copy.startupOpenPreparing})).toBeVisible();
     expect(await track.boundingBox()).toEqual(opening);
   } finally {inventory.release();prepared.release();}
 });
}

test('startup waits for preparation, keeps a stable layout during a long load and reveals once ready',async({page})=>{
 await boot(page);await page.clock.install();const ready=latch();
 await page.route('**/v1/inference/prepare',async route=>{await ready.promise;await route.fulfill({json:{model:first,prepared:true,prefix_prepared:true,prefix_tokens:578}});});
 await page.goto('/ui/#/chat');const splash=page.locator('#workspace-startup');
 await expect(splash.locator('.startup-stage')).toHaveText('Preparing your model');
 await expect(page.locator('#root')).toHaveAttribute('inert','');
 await expect(splash.getByRole('button',{name:'Open workspace while preparing',exact:true})).toBeVisible();
 const before=await splash.locator('.startup-brand').boundingBox();
 mkdirSync('../../build/ui-craft/startup-v5',{recursive:true});
 await page.screenshot({path:'../../build/ui-craft/startup-v5/model-light.png',animations:'disabled'});
 await page.clock.fastForward(31000);
 await expect(splash.locator('.startup-message')).toContainText('Still preparing');
 await expect(splash.getByRole('button',{name:/Retry/})).toHaveCount(0);
 expect(await splash.locator('.startup-brand').boundingBox()).toEqual(before);
 const square=splash.locator('.game-cell').first();
 await square.focus();await square.press('Space');
 await expect(splash.locator('.game-cell').nth(4)).toHaveText('O');
 ready.release();await expect(splash).toHaveCount(0);
 await expect(page.locator('#root')).not.toHaveAttribute('inert');
 await expect(page.locator('.composer textarea')).toBeFocused();
 await page.evaluate(()=>window.dispatchEvent(new Event('focus')));await expect(splash).toHaveCount(0);
});

test('startup preparation failure offers an actual retry and keeps the workspace accessible',async({page})=>{
 await boot(page);let attempts=0;
 await page.route('**/v1/inference/prepare',route=>++attempts===1?route.fulfill({status:503,json:{error:{message:'Not enough available memory'}}}):route.fulfill({json:{model:first,prepared:true,prefix_prepared:true}}));
 await page.goto('/ui/#/chat');const splash=page.locator('#workspace-startup');
 await expect(splash).toHaveAttribute('data-startup-state','recovery');
 await expect(splash.locator('.startup-message')).toHaveText('Not enough available memory');
 await expect(splash.locator('.startup-progress span')).toHaveCSS('animation-name','none');
 await expect(splash.getByRole('button',{name:'Open workspace',exact:true})).toBeVisible();
 await splash.getByRole('button',{name:'Retry preparation',exact:true}).click();
 await expect(splash).toHaveCount(0);expect(attempts).toBe(2);
});

for(const theme of ['light','dark'])for(const locale of ['en','ar'] as const)test(`model preparation layout and keyboard entry ${theme} ${locale}`,async({page})=>{
 await boot(page,true,true,theme,locale);const ready=latch();
 await page.route('**/v1/inference/prepare',async route=>{await ready.promise;await route.fulfill({json:{model:first,prepared:true}});});
 await page.setViewportSize({width:960,height:640});await page.goto('/ui/#/chat');
 const splash=page.locator('#workspace-startup'),copy=startupCopy(locale);
 await expect(splash.locator('.startup-stage')).toHaveText(copy.startupPreparing);
 mkdirSync('../../build/ui-craft/startup-v5',{recursive:true});
 await page.screenshot({path:`../../build/ui-craft/startup-v5/model-${theme}-${locale}.png`,animations:'disabled'});
 const button=splash.getByRole('button',{name:copy.startupOpenPreparing,exact:true});
 for(const size of [{width:360,height:740},{width:480,height:220}]){
  await page.setViewportSize(size);expect(await splash.evaluate(el=>el.scrollWidth<=el.clientWidth&&el.scrollHeight<=el.clientHeight)).toBe(true);await expect(button).toBeVisible();
 }
 await page.keyboard.press('Tab');await expect(button).toBeFocused();await page.keyboard.press('Enter');
 await expect(splash).toHaveCount(0);await expect(page.locator('.composer textarea')).toBeFocused();
 ready.release();await expect(page.locator('.model-preparation')).toHaveAttribute('data-state','ready');
});

for(const [label,desktop,supported] of [['browser',false,true],['older service',true,false]] as const)test(`${label} does not start automatic model preparation`,async({page})=>{
 await boot(page,desktop,supported);let calls=0;await page.route('**/v1/inference/prepare',route=>{calls++;return route.abort();});
 await page.goto('/ui/#/chat');await expect(page.locator('.composer textarea')).toBeEnabled();await expect(page.locator('.model-preparation')).toHaveCount(0);expect(calls).toBe(0);
});

for(const complete of [false,true])test(`navigation retains ${complete?'ready':'pending'} model preparation`,async({page})=>{
 await boot(page);const ready=latch();let calls=0;
 await page.addInitScript(()=>{const original=window.fetch.bind(window);window.fetch=(input,init)=>{if(String(input)==='/v1/inference/prepare')init?.signal?.addEventListener('abort',()=>document.documentElement.dataset.preparationAborted='true',{once:true});return original(input,init);};});
 await page.route('**/v1/inference/prepare',async route=>{calls++;await ready.promise;await route.fulfill({json:{model:first,prepared:true,prefix_prepared:true}}).catch(()=>{});});
 await page.goto('/ui/#/chat');await expect(page.locator('#workspace-startup .startup-stage')).toHaveText('Preparing your model');
 await page.getByRole('button',{name:'Open workspace while preparing',exact:true}).click();
 await expect(page.locator('#workspace-startup')).toHaveCount(0);
 if(complete){ready.release();await expect(page.locator('.model-preparation')).toHaveAttribute('data-state','ready');}
 for(let i=0;i<3;i++){
  await page.evaluate(()=>{location.hash='#/settings';});await expect(page.locator('.composer textarea')).toHaveCount(0);
  await page.evaluate(()=>{location.hash='#/chat';});await expect(page.locator('.composer textarea')).toBeVisible();
  await expect(page.locator('.model-preparation')).toHaveAttribute('data-state',complete?'ready':'preparing');
 }
 expect(calls).toBe(1);await expect(page.locator('html')).not.toHaveAttribute('data-preparation-aborted','true');
 ready.release();await expect(page.locator('.model-preparation')).toHaveAttribute('data-state','ready');
 await page.locator('.composer textarea').fill('Still ready');await expect(page.getByRole('button',{name:'Send',exact:true})).toBeEnabled();
});

test('a mismatched preparation receipt keeps the localized failure and retry action',async({page})=>{
 await boot(page,true,true,'light','sw');
 await page.route('**/v1/inference/prepare',route=>route.fulfill({json:{model:second,prepared:true,elapsed_ms:10,context_window:4096}}));
 await page.goto('/ui/#/chat');
 await expect(page.locator('.model-preparation')).toHaveAttribute('data-state','failed');
 await expect(page.locator('#workspace-startup')).toContainText(startupCopy('sw').startupModelFailed);
 await expect(page.locator('#workspace-startup .startup-retry')).toBeEnabled();
});
