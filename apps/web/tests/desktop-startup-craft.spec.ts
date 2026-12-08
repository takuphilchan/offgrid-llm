import {pathToFileURL} from 'node:url';
import { test, expect } from '@playwright/test';
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

// Chromium rendering of the real startup assets with an inert bridge. This
// does not launch Electron, connect a service or exercise native window controls.
const root=resolve('../..'), desktop=process.env.OFFGRID_E2E_STARTUP_ASSETS ?? resolve(root,'apps/desktop');
const copy=JSON.parse(readFileSync(resolve(root,'apps/web/src/i18n/desktop-presentation.json'),'utf8'));
// Exact startup.css from 7357acae431e40092fd40a5458207d3649d503e8.
// Keep the historical comparison reproducible in shallow checkouts/source archives.
const oldCSS=readFileSync(resolve(root,'apps/web/tests/fixtures/desktop-startup-before.css'),'utf8');
test('the desktop scan keeps its phase across the first turnaround and the workspace handoff', async ({page}, info) => {
  const startedAt = Date.now();
  await page.addInitScript(({startedAt, copy}) => {
    Object.assign(window, {electron: {
      presentation: {startupStartedAt: startedAt, locale: 'en', effectiveTheme: 'light', copy},
      getBackendInfo: async () => ({state: 'starting'}),
      onStartupState: () => () => {}
    }});
  }, {startedAt, copy: copy.en});
  // Hold only the React bundle so the real workspace entrance remains measurable.
  await page.route(/\/(?:src\/main\.tsx(?:\?.*)?|ui\/assets\/index-[^/]+\.js(?:\?.*)?)$/, route => route.abort());
  await page.goto(pathToFileURL(resolve(desktop, 'loading.html')).href);
  const scan = page.locator('.startup-progress span');
  const sample = (atTurn=false) => scan.evaluate(async (el,atTurn) => {
    const animation = el.getAnimations()[0];
    await animation.ready;
    const timing = animation.effect!.getTiming();
    const duration = Number(timing.duration);
    // Use one rendered frame for both the turnaround and its geometry. A second
    // trip from the test runner can arrive after the bar has started returning.
    do {
      await new Promise(requestAnimationFrame);
    } while (atTurn && Math.abs(Number(animation.currentTime) % (2 * duration) - duration) > 40);
    const track = el.parentElement!.getBoundingClientRect();
    const head = el.getBoundingClientRect();
    return {
      at: performance.timeOrigin + Number(document.timeline.currentTime),
      epoch: performance.timeOrigin + Number(animation.startTime),
      width: track.width,
      left: head.left - track.left,
      travel: track.width - head.width,
      duration,
      direction: timing.direction
    };
  },atTurn);
  const initial = await sample();
  const turn = await sample(true);
  expect(turn.left).toBeGreaterThan(turn.travel * .96);
  await page.goto('/ui/');
  const after = await sample();
  const file = info.outputPath('scan-handoff.json');
  writeFileSync(file, JSON.stringify({startedAt, initial, turn, after}, null, 2));
  await info.attach('scan-handoff', {contentType: 'application/json', path: file});
  expect(Math.abs(after.epoch - initial.epoch)).toBeLessThan(2);
  expect(Math.abs(initial.epoch - startedAt)).toBeLessThan(2);
  expect(after.width).toBe(turn.width);
  expect(turn.direction).toBe('alternate');
  expect(after.direction).toBe(turn.direction);
  await page.emulateMedia({reducedMotion: 'reduce'});
  await expect(scan).toHaveCSS('animation-name', 'none');
  await page.emulateMedia({reducedMotion: 'no-preference'});
  await expect.poll(async () => Math.abs((await sample()).epoch - startedAt)).toBeLessThan(2);
  await page.evaluate(() => dispatchEvent(new CustomEvent('offgrid-workspace-startup', {
    detail: {error: 'Offline', onRetry: () => {}}
  })));
  await expect(scan).toBeHidden();
  await page.locator('.startup-retry').click();
  await expect.poll(async () => Math.abs((await sample()).epoch - startedAt)).toBeLessThan(2);
});
test('the startup scan turns smoothly at both ends without lingering at the edge', async ({page}) => {
  await page.addInitScript(() => {
    Object.assign(window, {electron: {getBackendInfo: async () => ({state:'starting'}), onStartupState: () => () => {}}});
  });
  await page.route(/\/(?:src\/main\.tsx(?:\?.*)?|ui\/assets\/index-[^/]+\.js(?:\?.*)?)$/, route => route.abort());
  for (const target of [pathToFileURL(resolve(desktop,'loading.html')).href, '/ui/']) {
    await page.goto(target);
    const turns = await page.locator('.startup-progress span').evaluate(async element => {
      const animation = element.getAnimations()[0];
      animation.pause();
      await animation.ready;
      const track = element.parentElement!.getBoundingClientRect();
      const duration = Number(animation.effect!.getTiming().duration);
      // Sample actual transformed geometry at fixed times so a busy test host
      // cannot skip over a stationary endpoint.
      return [1,2].map(turn => [-100,-50,0,50,100].map(offset => {
        animation.currentTime = turn * duration + offset;
        const head = element.getBoundingClientRect();
        return turn === 1 ? track.right - head.right : head.left - track.left;
      }));
    });
    for (const [approaching,before,edge,after,departing] of turns) {
      expect(Math.abs(edge)).toBeLessThan(.1);
      expect(before).toBeGreaterThan(1);
      expect(after).toBeGreaterThan(1);
      expect(approaching).toBeGreaterThan(before);
      expect(departing).toBeGreaterThan(after);
      expect(Math.abs(before - after)).toBeLessThan(.1);
    }
  }
});
for(const theme of ['light','dark']) for(const locale of ['en','ar']) for(const width of [390,1440]) test(`startup surface ${theme} ${locale} ${width}`,async({page})=>{
  await page.setViewportSize({width,height:900});
  let before=false;
  await page.addInitScript(({theme,locale,copy})=>{
    Object.defineProperty(window,'electron',{value:{
      presentation:{locale,effectiveTheme:theme,copy},
      getBackendInfo:async()=>({state:'starting',desktopVersion:'fixture',url:'http://isolated-fixture.invalid',elapsedMs:1200}),
      onStartupState:(listener: (state: object) => void)=>{Object.assign(window,{fixtureStartupState:listener});return ()=>{};}
    }});
  },{theme,locale,copy:copy[locale]});
  await page.route('**/*',r=>{
    const name=new URL(r.request().url()).pathname.slice(1);
    if(!['loading.html','startup.css','startup-surface.css','action-colors.css','scrollbars.css','startup-game.js','startup-motion.js','startup.js'].includes(name))return r.abort();
    if(name==='startup-surface.css'&&before)return r.fulfill({body:'',contentType:'text/css'});
    if(name==='startup-game.js'&&before)return r.fulfill({body:'',contentType:'text/javascript'});
    return r.fulfill({body:name==='startup.css'&&before?oldCSS:readFileSync(resolve(desktop,name),'utf8'),contentType:name.endsWith('.html')?'text/html':name.endsWith('.css')?'text/css':'text/javascript'});
  });
  const dir=resolve(root,'build/ui-craft/startup',`${theme}-${locale}-${width}`);mkdirSync(dir,{recursive:true});
  for(const phase of ['before','after']){
    before=phase==='before';await page.goto('http://desktop-fixture.invalid/loading.html');
    await expect(page.locator('html')).toHaveAttribute('data-theme',theme);
    await expect(page.locator('#status-title')).toHaveText(copy[locale].opening);
    await expect(page.locator('#desktop-version')).toBeHidden();
    await expect(page.locator('#technical')).toBeHidden();
    if(phase==='after'){
      const cells=page.locator('.game-cell');
      await expect(cells).toHaveCount(9);
      await cells.nth(0).focus(); await cells.nth(0).press('Space');
      await expect(cells.nth(0)).toHaveText('X'); await expect(cells.nth(4)).toHaveText('O');
      await cells.nth(8).click(); await expect(cells.nth(8)).toHaveText('X');
    }
    await page.screenshot({path:resolve(dir,phase+'-loading.png'),fullPage:true,animations:'disabled'});
    await page.evaluate(()=>{(window as unknown as {fixtureStartupState:(state:object)=>void}).fixtureStartupState({state:'unavailable',desktopVersion:'fixture',url:'http://isolated-fixture.invalid',elapsedMs:1200});});
    await page.locator('#technical > summary').click();
    await expect(page.locator('#desktop-version')).toHaveText('fixture');
    await expect(page.locator('#address')).toHaveText('http://isolated-fixture.invalid');
    await page.locator('#technical > summary').click();
    expect(await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth)).toBeLessThanOrEqual(1);
    await page.screenshot({path:resolve(dir,`${phase}.png`),fullPage:true,animations:'disabled'});
    await expect(page.locator('body')).toHaveCSS('background-image','none');
  }
});

test('first paint uses the opening message and a late snapshot cannot rewind startup', async ({ page }) => {
  await page.addInitScript(({ copy }) => {
    Object.assign(window, { electron: {
      presentation: {locale:'en', effectiveTheme:'light', copy},
      getBackendInfo: () => new Promise(resolve => Object.assign(window, {finishSnapshot:resolve})),
      onStartupState: (listener: (state: object) => void) => {Object.assign(window, {sendState:listener});return () => {};},
    } });
  }, {copy:copy.en});
  await page.goto(pathToFileURL(resolve(desktop,'loading.html')).href);
  await expect(page.locator('#status-title')).toHaveText(copy.en.opening);
  await expect(page.locator('#status-text')).toHaveText(copy.en.startupOpeningBody);
  await page.evaluate(() => {
    (window as any).sendState({state:'unavailable'});
    (window as any).finishSnapshot({state:'checking'});
  });
  await expect(page.locator('#status-title')).toHaveText(copy.en.unavailable);
  await expect(page.locator('#retry')).toBeVisible();
});

test('game and loading actions fit a short landscape window while a round is in progress',async({page},info)=>{
  await page.setViewportSize({width:680,height:410});
  await page.addInitScript(()=>Object.assign(window,{electron:{
    presentation:{locale:'en',effectiveTheme:'light',copy:{opening:'Opening your workspace',startupOpeningBody:'Restoring your workspace and getting things ready.'}},
    getBackendInfo:async()=>({state:'starting'}),onStartupState:()=>()=>{}
  }}));
  await page.goto(pathToFileURL(resolve(desktop,'loading.html')).href);
  const board=page.locator('.game-board'), status=page.locator('#status-title');
  await expect(board).toBeVisible();
  expect((await board.boundingBox())!.x).toBeGreaterThan((await status.boundingBox())!.x);
  await board.locator('button').first().click();
  const opponent=board.locator('[data-mark=O]');
  await expect(opponent).toHaveCount(1);
  expect(await opponent.evaluate(el=>getComputedStyle(el,'::before').animationName)).toBe('startup-mark-in');
  await page.emulateMedia({reducedMotion:'reduce'});
  expect(await opponent.evaluate(el=>getComputedStyle(el,'::before').animationName)).toBe('none');
  await expect.poll(()=>page.locator('#native-entrance').evaluate(el=>el.scrollHeight-el.clientHeight)).toBe(0);
  await page.mouse.move(1,1);
  await page.screenshot({path:info.outputPath('loading-landscape.png')});
});

test('the native game follows every installed palette in each supported mode', async ({page})=>{
  const catalog=JSON.parse(readFileSync(resolve(desktop,'theme-palettes.json'),'utf8')).themes;
  await page.addInitScript(()=>{
    const bridge:any={presentation:{locale:'en',effectiveTheme:'light',copy:{}},
      getBackendInfo:async()=>({state:'starting'}),onStartupState:()=>()=>{}};
    bridge.getPresentation=async()=>bridge.presentation;
    bridge.onThemeChange=(listener:()=>void)=>{bridge.recolor=listener;return ()=>{};};
    Object.assign(window,{electron:bridge});
  });
  await page.goto(pathToFileURL(resolve(desktop,'loading.html')).href);
  const rgb=(hex:string)=>'rgb('+hex.slice(1).match(/../g)!.map(value=>parseInt(value,16)).join(', ')+')';
  for(const modes of Object.values(catalog) as Record<string,Record<string,string>>[]) {
    for(const [mode,tokens] of Object.entries(modes)){
      await page.evaluate(({mode,tokens})=>{
        const bridge=(window as any).electron;
        bridge.presentation={...bridge.presentation,effectiveTheme:mode,palette:tokens};
        bridge.recolor();
      },{mode,tokens});
      await expect(page.locator('.startup-game')).toHaveCSS('background-color',rgb(tokens['surface-1']));
      await expect(page.locator('.game-cell:first-child')).toHaveCSS('background-color',rgb(tokens['surface-2']));
      await expect(page.locator('.game-status')).toHaveCSS('color',rgb(tokens.muted));
      await expect(page.locator('.startup-game h2')).toHaveCSS('color',rgb(tokens.text));
      await expect(page.locator('.game-cell:first-child')).toHaveCSS('color',rgb(tokens.accent));
    }
  }
});
