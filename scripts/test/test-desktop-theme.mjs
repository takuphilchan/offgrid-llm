// Installed Electron main/preload/renderer check, with an isolated profile and
// local HTTP fixture. This never changes OS appearance or the user's workspace.
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {mkdtemp, readFile, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join, resolve, sep, extname} from 'node:path';
import {createRequire} from 'node:module';
import {createHash} from 'node:crypto';
import {dismissWorkspaceSetup} from './desktop-onboarding.mjs';
import {openWorkspaceHelp} from './desktop-workspace-help.mjs';
const root = resolve(import.meta.dirname, '../..');
const require = createRequire(join(root, 'apps/web/package.json'));
const {_electron: electron} = require('playwright');
const {expect} = require('@playwright/test');
assert.ok(process.argv[2], 'Pass the packaged desktop executable');
const binary = resolve(process.argv[2]);
const ui = join(root, 'apps/web/dist');
const version = JSON.parse(await readFile(join(root, 'apps/desktop/package.json'), 'utf8')).version;
const uiBuild = createHash('sha256').update((await readFile(join(ui, 'index.html'), 'utf8')).replace(/\r\n/g, '\n')).digest('hex');
const evidence = await mkdtemp(join(tmpdir(), 'offgrid-desktop-theme-'));
await writeFile(join(evidence, 'desktop-presentation.json'), JSON.stringify({locale:'en',theme:'dark'}));
const server = createServer(async (request, response) => {
  try {
    const pathname = new URL(request.url, 'http://127.0.0.1').pathname;
    if (pathname.startsWith('/ui/')) {
      const file = resolve(ui, pathname.slice(4) || 'index.html');
      assert.ok(file.startsWith(ui + sep));
      const types = {'.html':'text/html','.js':'text/javascript','.css':'text/css','.json':'application/json','.svg':'image/svg+xml','.woff2':'font/woff2'};
      response.setHeader('Content-Type', types[extname(file)] || 'application/octet-stream');
      response.end(await readFile(file)); return;
    }
    const data = {
      '/api/v2/system': {product:'offgrid',version,api_version:2,workspace_id:'packaged-theme-fixture',ui_build_id:uiBuild,desktop_bridge:{status:'ready',schema_version:1,protocol:1,ui_build_id:uiBuild},capabilities:['sessions-v1','chat-streaming-v1','durable-agent-runs-v1','task-first-agents-v2','agent-profiles-v1']},
      '/health': {status:'healthy'}, '/v1/users/me': {authenticated:false,auth_required:false,user:null},
      '/v1/models': {data:[{id:'theme-fixture',type:'chat'}]}, '/v1/sessions': {sessions:[]},
      '/v1/catalog': {models:[]}, '/v1/models/download/progress': {},
      '/v1/rag/status': {enabled:false,stats:{}}, '/v1/documents': {documents:[],count:0},
      '/api/v2/models': {models:[]}, '/api/v2/models/packages': {packages:[]}, '/api/v2/models/operations': {operations:[]},
      '/v1/agents/tasks': [], '/v1/agents/tools': {tools:[],enabled_count:0},
      '/api/v2/jobs': [],
      '/api/v2/agent-profiles': {profiles:[]},
      '/api/v2/agent-profiles/resources': {tools:{},computer_permitted:false,connection_scope:'workspace-admin'},
      '/v1/agents/mcp': {servers:[]}, '/v1/integrations': {integrations:[]},
      '/api/v2/computer/sessions': {sessions:[]}
    };
    response.setHeader('Content-Type','application/json');
    response.end(JSON.stringify(data[pathname] || {}));
  } catch { response.statusCode = 500; response.end('{}'); }
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const env = {...process.env,OFFGRID_DESKTOP_HOME:evidence,OFFGRID_PORT:String(server.address().port)};
delete env.ELECTRON_RUN_AS_NODE;
let app;
// Some OS-owned UI blocks Electron's protocol rather than rejecting a call.
// Bound the harness itself and stop only the isolated process it launched.
const deadline = setTimeout(() => {
  console.error('Packaged theme check exceeded its three-minute deadline');
  app?.process().kill('SIGKILL');
  process.exit(1);
}, 180000);
deadline.unref();
async function launch() {
  console.log('Launching isolated packaged theme check');
  app = await electron.launch({executablePath:binary,env,timeout:30000});
  app.context().setDefaultTimeout(15000);
  app.context().setDefaultNavigationTimeout(15000);
  const page = await app.firstWindow();
  // Electron's process handshake can finish before its first BrowserWindow.
  // Wait for that window before sizing it, including after a saved-state restart.
  if (process.argv.includes('--narrow')) await app.evaluate(({BrowserWindow}) => BrowserWindow.getAllWindows()[0].setSize(960,720));
  await page.waitForURL(/\/ui\//);
  await page.reload();
  await dismissWorkspaceSetup(page,'packaged-theme-fixture');
  console.log('Packaged theme fixture connected');
  return page;
}
try {
  let page = await launch();
  assert.equal(await app.evaluate(({nativeTheme}) => nativeTheme.themeSource), 'dark', 'Saved preference must reach native controls on startup');
  // Appearance controls are intentionally grouped under their own settings
  // section. Opening the settings landing page selects General, so explicitly
  // enter Appearance before interacting with its theme mode controls.
  await page.goto(`http://127.0.0.1:${server.address().port}/ui/#/settings/appearance`);
  await expect(page.locator('#setting-theme')).toBeVisible();
  for (const theme of ['light','dark','system','dark']) {
    if (!await page.locator('#setting-theme').isVisible()) {
      await page.goto(`http://127.0.0.1:${server.address().port}/ui/#/settings/appearance`);
      await expect(page.locator('#setting-theme')).toBeVisible();
    }
    console.log(`Checking ${theme} appearance on ${process.platform}`);
    await page.getByRole('button',{name:{light:'Light',dark:'Dark',system:'System'}[theme],exact:true}).click();
    await expect.poll(() => app.evaluate(({nativeTheme}) => nativeTheme.themeSource)).toBe(theme);
    const effective = await app.evaluate(({nativeTheme}) => nativeTheme.shouldUseDarkColors ? 'dark' : 'light');
    await expect(page.locator('html')).toHaveAttribute('data-theme', effective);
    // Locale controls belong to General settings, separate from Appearance.
    await page.goto(`http://127.0.0.1:${server.address().port}/ui/#/settings/general`);
    await expect(page.locator('#settings-language')).toBeVisible();
    const language = page.locator('#settings-language');
    await expect(language.locator('option')).toHaveCount(Object.keys(require(join(root,'apps/desktop/language-registry.json'))).length);
    for (const option of await language.locator('option').all()) {
      await expect(option).toHaveCSS('color', effective === 'dark' ? 'rgb(245, 245, 244)' : 'rgb(23, 23, 23)');
      await expect(option).toHaveCSS('background-color', effective === 'dark' ? 'rgb(24, 24, 25)' : 'rgb(255, 255, 255)');
    }
    // selectOption updates the native control deterministically across Windows
    // and macOS. ArrowDown is not equivalent: the system menu can open without
    // changing the selected locale, leaving the packaged check platform-flaky.
    await language.selectOption('fr');
    await expect(language).toHaveValue('fr');
    await language.selectOption('en');
  }
  console.log('Checking named palettes in the real packaged renderer and native chrome');
  const palettes=require(join(root,'apps/desktop/theme-palettes.json'));
  await page.goto(`http://127.0.0.1:${server.address().port}/ui/#/settings/appearance`);
  await expect(page.locator('#setting-theme')).toBeVisible();
  for(const mode of ['light','dark']){
    await page.locator('#setting-theme').getByRole('button',{name:mode==='light'?'Light':'Dark',exact:true}).click();
    for(const id of Object.keys(palettes.sources)){
      const tokens=palettes.themes[id][mode];if(!tokens)continue;
      await page.locator('.theme-summary').nth(mode==='light'?0:1).click();
      await page.getByRole('dialog',{name:'Choose a theme'}).getByRole('button',{name:palettes.labels[id][mode],exact:true}).click();
      await page.getByRole('button',{name:'Apply',exact:true}).click();
      await expect(page.locator('html')).toHaveAttribute('data-palette',id);
      await expect.poll(()=>app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].getBackgroundColor().toLowerCase())).toBe(tokens['surface-0']);
      await expect.poll(()=>page.evaluate(async mode=>(await window.electron.getPresentation()).appearance[mode],mode)).toBe(id);
    }
  }
  await page.getByRole('button',{name:'Reset appearance',exact:true}).click();
  // Hidden packaged fixtures may not produce the compositor frame awaited by
  // Playwright screenshots. Capture through Electron, as in the zoom checks.
  const darkControls = await app.evaluate(async ({BrowserWindow}) =>
    (await BrowserWindow.getAllWindows()[0].webContents.capturePage()).toPNG().toString('base64'));
  await writeFile(join(evidence,'dark-controls.png'),Buffer.from(darkControls,'base64'));
  // Real Chromium browser zoom, not CSS zoom or viewport-only simulation.
  await app.evaluate(({BrowserWindow}) => {
    const window = BrowserWindow.getAllWindows()[0];
    window.setSize(1280, 900); window.webContents.setZoomFactor(2);
  });
  for (const route of ['chat','agents','agents/workspace','models','knowledge','activity','settings']) {
    console.log(`Checking 200% zoom on ${route}`);
    const routePath = route === 'settings' ? 'settings/appearance' : route;
    const origin = `http://127.0.0.1:${server.address().port}`;
    const [operations] = await Promise.all([
      route === 'models' ? page.waitForResponse(response => response.request().method() === 'GET' && response.url() === origin+'/api/v2/models/operations') : undefined,
      page.goto(`${origin}/ui/#/${routePath}`)
    ]);
    // Hash navigation completes before React commits the new route. Wait for
    // its heading so a generic locator cannot focus the previous page's button.
    await expect(page.locator('.topbar h1')).toHaveText({chat:'Chat',agents:'Agents','agents/workspace':'Activity',models:'Models',knowledge:'Library',activity:'Activity',settings:'Settings'}[route]);
    await expect(page.locator('.page-content')).toBeVisible();
    // Empty Activity intentionally has no page-level action: its refresh belongs
    // to the shared header. Exercise the remaining diagnostics disclosure.
    // Agents configures profiles; the legacy work link now opens an inspector,
    // not a second composer. Keep both routes in packaged zoom coverage.
    if (route.startsWith('agents')) await expect(page.getByRole('textbox',{name:'Task',exact:true})).toHaveCount(0);
    if (operations) {
      assert.equal(operations.status(),200,'Model operations must load from the fixture');
      assert.deepEqual(await operations.json(),{operations:[]});
      await expect(page.getByRole('alert'),'Models must load without an error').toHaveText([]);
    }
    const target = route === 'chat' ? page.locator('.composer textarea') : route === 'agents' ? page.locator('.profile-library-header > button') : route === 'agents/workspace' ? page.getByRole('region',{name:'Recent tasks',exact:true}).getByRole('link',{name:'Chat',exact:true}) : route === 'models' ? page.locator('.model-category-filter') : route === 'knowledge' ? page.getByRole('button',{name:'Open model manager',exact:true}) : route === 'activity' ? page.locator('.activity-diagnostics > summary') : page.locator('#appearance-text-size');
    await expect(target).toBeVisible(); await expect(target).toBeEnabled(); await target.focus(); await target.scrollIntoViewIfNeeded();
    await expect(target).toBeFocused();
    await page.evaluate(() => document.fonts.ready);
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1);
    const capture = await app.evaluate(async ({BrowserWindow}) => {
      const window=BrowserWindow.getAllWindows()[0];
      return {zoom:window.webContents.getZoomFactor(),image:(await window.webContents.capturePage()).toPNG().toString('base64')};
    });
    assert.equal(capture.zoom,2);
    await writeFile(join(evidence,`zoom-200-${route.replaceAll('/','-')}.png`),Buffer.from(capture.image,'base64'));
  }
  console.log('Checking Help at 200% zoom');
  const helpReturn = await openWorkspaceHelp(page);
  const help = page.getByRole('region', {name:'Help',exact:true});
  await expect(help).toBeVisible();
  await expect(help.getByRole('button',{name:'Close help'})).toBeInViewport();
  await help.locator('.help-scroll').evaluate(el=>{el.scrollTop=el.scrollHeight;});
  await expect(help.getByRole('button',{name:'Close help'})).toBeInViewport();
  const helpBounds=await help.boundingBox(), viewport=await page.evaluate(()=>({width:innerWidth,height:innerHeight}));
  assert.ok(helpBounds.x>=0&&helpBounds.y>=0&&helpBounds.x+helpBounds.width<=viewport.width+1&&helpBounds.y+helpBounds.height<=viewport.height+1);
  const helpCapture=await app.evaluate(async({BrowserWindow})=>(await BrowserWindow.getAllWindows()[0].webContents.capturePage()).toPNG().toString('base64'));
  await writeFile(join(evidence,'help-zoom-200.png'),Buffer.from(helpCapture,'base64'));
  await page.keyboard.press('Escape');
  await expect(helpReturn).toBeFocused();
  console.log('Checking theme chooser at native 200% zoom');
  await page.locator('.theme-summary').nth(1).click();
  const chooser=page.getByRole('dialog',{name:'Choose a theme'});
  await chooser.getByRole('searchbox').fill('Catppuccin');
  await chooser.getByRole('button',{name:'Catppuccin Mocha',exact:true}).click();
  await expect(chooser.getByRole('button',{name:'Apply',exact:true})).toBeInViewport();
  assert.ok(await chooser.evaluate(el=>el.scrollWidth<=el.clientWidth));
  const chooserCapture=await app.evaluate(async({BrowserWindow})=>(await BrowserWindow.getAllWindows()[0].webContents.capturePage()).toPNG().toString('base64'));
  await writeFile(join(evidence,'theme-chooser-zoom-200.png'),Buffer.from(chooserCapture,'base64'));
  await page.keyboard.press('Escape');
  await expect(page.locator('.theme-summary').nth(1)).toBeFocused();
  await app.evaluate(({BrowserWindow}) => BrowserWindow.getAllWindows()[0].webContents.setZoomFactor(1));
  await page.locator('.theme-summary').nth(1).click();
  await page.getByRole('button',{name:'Catppuccin Mocha',exact:true}).click();
  await page.getByRole('button',{name:'Apply',exact:true}).click();
  // Locale lives under General; the final palette selection leaves Appearance
  // active, whose hidden General section contains this select in the DOM.
  await page.goto(`http://127.0.0.1:${server.address().port}/ui/#/settings/general`);
  await expect(page.locator('#settings-language')).toBeVisible();
  await page.locator('#settings-language').selectOption('ur');
  await expect.poll(()=>page.evaluate(async()=>(await window.electron.getPresentation()).locale)).toBe('ur');
  await app.close(); app = null;
  console.log('Checking saved appearance after restart');
  page = await launch();
  assert.equal(await app.evaluate(({nativeTheme}) => nativeTheme.themeSource), 'dark');
  await expect(page.locator('html')).toHaveAttribute('data-theme','dark');
  await expect(page.locator('html')).toHaveAttribute('data-palette','catppuccin');
  await expect(page.locator('html')).toHaveAttribute('lang','ur');
  await expect(page.locator('html')).toHaveAttribute('dir','rtl');
  console.log(JSON.stringify({passed:true,platform:process.platform,savedAndLiveNativeTheme:true,namedPaletteVariants:13,previewLanguageSurvivesRestart:true,readableOptions:Object.keys(require(join(root,'apps/desktop/language-registry.json'))).length,evidence}));
} finally {
  await app?.close(); server.closeAllConnections(); await new Promise(resolve => server.close(resolve));
  clearTimeout(deadline);
}
