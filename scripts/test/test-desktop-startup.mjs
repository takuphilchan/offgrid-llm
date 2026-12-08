// Exercise the real packaged Electron main/preload/renderer boundary against
// an isolated HTTP fixture and the bundled Go service, never a user's instance.
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { mkdtemp, readFile, mkdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { resolve, join, basename, dirname } from 'node:path';
import { createRequire } from 'node:module';
import { createHash } from 'node:crypto';
import { performance } from 'node:perf_hooks';
import { setTimeout as delay } from 'node:timers/promises';

const root = resolve(import.meta.dirname, '../..');
const require = createRequire(join(root, 'apps/web/package.json'));
const { _electron: electron } = require('playwright');
const binary = resolve(process.argv[2] || '');
assert.ok(process.argv[2], 'Pass the packaged desktop executable');
const version = JSON.parse(await readFile(join(root, 'apps/desktop/package.json'), 'utf8')).version;
require(join(root,'apps/desktop/presentation-pack.cjs')).verifyExecutable(binary,version);
const uiBuild = createHash('sha256').update((await readFile(join(root, 'apps/web/dist/index.html'), 'utf8')).replace(/\r\n/g, '\n')).digest('hex');
const evidence = await mkdtemp(join(tmpdir(), 'offgrid-desktop-startup-'));
let responseVersion = `${version}-older-fixture`;
let bridgeProtocol = 2;
let legacy = false;
const legacyBuild = JSON.parse(await readFile(join(root, 'apps/desktop/legacy-compatibility.json'), 'utf8')).entries[0].ui_build_id;
let requests = 0;
let hang = false;
const server = createServer(async (request, response) => {
  if (request.url === '/api/v2/system') {
    requests++;
    if (hang) return;
    response.setHeader('Content-Type', 'application/json');
    response.end(JSON.stringify({ product: 'offgrid', version: responseVersion, api_version: 2, ui_build_id: legacy ? legacyBuild : uiBuild,
      workspace_id:'startup-fixture', ...(legacy ? {} : {desktop_bridge:{status:'ready',schema_version:1,protocol:bridgeProtocol,ui_build_id:uiBuild}}),
      capabilities: ['sessions-v1', 'chat-streaming-v1', 'durable-agent-runs-v1'] }));
  } else { response.setHeader('Content-Type', 'text/html'); response.end('<!doctype html><title>Fixture workspace</title><h1>Fixture workspace</h1>'); }
});
server.listen(0, '127.0.0.1'); await once(server, 'listening');
const url = `http://127.0.0.1:${server.address().port}`;
const workspaceURL = `${url}/ui/?build=${uiBuild}`;
const legacyWorkspaceURL = `${url}/ui/?build=${legacyBuild}`;
const fixturePort = server.address().port;
const launch = async profile => {
  await mkdir(profile, { recursive: true });
  const env = { ...process.env, OFFGRID_PORT: String(fixturePort), OFFGRID_DESKTOP_HOME: profile };
  delete env.OFFGRID_DESKTOP_TEST_HIDDEN;
  delete env.ELECTRON_RUN_AS_NODE;
  // Start-menu launches inherit the installed application's directory, where
  // Electron ships a lowercase `version` file. On Windows VERSION is the same
  // path: an unversioned service must not accidentally identify as Electron.
  return electron.launch({ executablePath: binary, cwd: dirname(binary), env, timeout: 30000 });
};
let app;
async function capture(filename) {
  // Hidden native windows may not have a compositor frame on the first call.
  // Keep them hidden; retry only the transient capture error, not app assertions.
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.setBackgroundThrottling(false));
  for (let attempt = 0; attempt < 10; attempt++) {
    try {
      const png = await app.evaluate(async ({ BrowserWindow }) => (await BrowserWindow.getAllWindows()[0].webContents.capturePage(undefined, { stayHidden: true, stayAwake: true })).toPNG().toString('base64'));
      await writeFile(join(evidence, filename), Buffer.from(png, 'base64'));
      return;
    } catch (error) {
      if (!String(error).includes('UnknownVizError') || attempt === 9) throw error;
      await delay(200);
    }
  }
}
try {
  const profile = join(evidence, 'isolated-profile');
  await mkdir(profile);
  const start = performance.now();
  app = await launch(profile);
  const page = await app.firstWindow();
  // The driver may attach after recovery is already visible. Read the state
  // captured on the renderer's first frame, then verify the live transition.
  await require('@playwright/test').expect.poll(() =>
    app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].isVisible())
  ).toBe(true);
  const firstWindowMs = Math.round(performance.now() - start);
  await require('@playwright/test').expect.poll(() => page.evaluate(() =>
    performance.getEntriesByName('offgrid-startup-first-frame')[0]?.detail
  )).toBe('loading');
  await page.locator('#recovery:not([hidden])').waitFor();
  assert.equal(await page.title(), 'OffGrid', 'Startup keeps a stable, uncluttered app title');
  const recoveryMs = Math.round(performance.now() - start);
  assert.equal(await page.locator('#technical').getAttribute('open'), null,
    'Startup keeps version and address metadata secondary to recovery');
  await page.locator('#technical > summary').click();
  assert.equal(await page.locator('#service-version').innerText(), responseVersion);
  assert.equal(await page.locator('#desktop-version').innerText(), version);
  assert.equal(await page.locator('#address').innerText(), url);
  await page.locator('#technical > summary').click();
  assert.equal(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length), 1);
  assert.equal(requests, 1, 'One startup controller, no duplicate renderer probes');
  const status = await page.evaluate(() => window.electron.getBackendInfo());
  assert.equal(status.managedByDesktop, false);
  assert.equal(status.code, 'service_contract_unsupported');
  assert.match(await page.locator('#status-title').innerText(), /service needs an update/);
  assert.equal(await page.evaluate(async () => { try { await window.electron.launchComputerApplication({id:'invalid'}); return 'allowed'; } catch(error) { return error.message; } }), "Error invoking remote method 'computer-launch-app': Error: Desktop workspace access is not ready");
  await capture('version-recovery.png');
  await page.locator('#technical > summary').click();
  await page.locator('#separate').click();
  await page.locator('#local').click();
  await page.waitForURL(/^http:\/\/127\.0\.0\.1:\d+\/ui\//, { timeout: 40000 });
  const separateURL = new URL(page.url()).origin;
  assert.notEqual(separateURL, url);
  const ready = await page.evaluate(() => window.electron.getBackendInfo());
  assert.equal(ready.state, 'ready');
  assert.equal(ready.version, version, 'Owned service identity must come from its build, not the launch directory');
  assert.equal(ready.managedByDesktop, true);
  assert.equal(ready.workspaceMode, 'isolated');
  const paths = await page.evaluate(() => window.electron.getPaths());
  assert.equal(paths.data, join(profile, 'desktop-workspace/data'));
  assert.equal(await page.evaluate(async () => { try { await window.electron.startDesktopWorkspace(); return 'allowed'; } catch { return 'denied'; } }), 'denied', 'Web UI cannot invoke startup-only process controls');
  await app.close(); app = null;
  assert.equal((await fetch(`${url}/api/v2/system`)).status, 200, 'Quitting never stops the external fixture');
  // A legacy preference must not silently strand normal launches in a second
  // workspace. Preserve its data, but require an explicit recovery choice.
  await writeFile(join(profile, 'desktop-connection.json'), JSON.stringify({mode:'isolated'}));
  await writeFile(join(paths.data, 'startup-recovery-proof'), 'owned fixture');
  app = await launch(profile);
  const resumed = await app.firstWindow();
  await resumed.locator('#recovery:not([hidden])').waitFor();
  assert.equal((await resumed.evaluate(() => window.electron.getBackendInfo())).managedByDesktop, false);
  await resumed.locator('#technical > summary').click();
  await resumed.locator('#separate').click();
  await resumed.locator('#local').click();
  await resumed.waitForURL(/^http:\/\/127\.0\.0\.1:\d+\/ui\//, { timeout: 40000 });
  assert.equal((await resumed.evaluate(() => window.electron.getPaths())).data, paths.data);
  assert.equal(await readFile(join(paths.data, 'startup-recovery-proof'), 'utf8'), 'owned fixture');
  assert.equal((await resumed.evaluate(() => window.electron.getBackendInfo())).workspaceMode, 'isolated');
  await app.close(); app = null;
  // A matching external service attaches without a native child, and remains
  // alive after Electron quits. It does not adopt the isolated profile's data.
  bridgeProtocol = 1;
  app = await launch(profile);
  const external = await app.firstWindow();
  await external.waitForURL(workspaceURL);
  assert.equal((await external.evaluate(() => window.electron.getBackendInfo())).managedByDesktop, false);
  assert.equal((await external.evaluate(() => window.electron.getBackendInfo())).version, responseVersion);
  assert.notEqual(responseVersion, version, 'Compatible cross-version attachment must be exercised');
  // A changed contract on full reload is checked before the new UI can use IPC.
  bridgeProtocol = 2;
  await external.evaluate(() => location.reload());
  await external.locator('#recovery:not([hidden])').waitFor();
  assert.equal((await external.evaluate(() => window.electron.getBackendInfo())).code, 'service_contract_unsupported');
  await app.close(); app = null;
  assert.equal((await fetch(`${url}/api/v2/system`)).status, 200);
  bridgeProtocol = 1;
  legacy = true; responseVersion = '0.4.14';
  assert.notEqual(legacyBuild, uiBuild, 'Regression requires a newly rebuilt desktop renderer');
  for (let launchIndex = 0; launchIndex < 2; launchIndex++) {
    app = await launch(profile);
    const legacyPage = await app.firstWindow();
    await legacyPage.waitForURL(legacyWorkspaceURL);
    const legacyState = await legacyPage.evaluate(() => window.electron.getBackendInfo());
    assert.equal(legacyState.compatibilityBasis, 'reviewed-legacy');
    assert.equal(legacyState.managedByDesktop, false);
    await app.close(); app = null;
  }
  legacy = false; responseVersion = version;
  // A prior external attachment must survive a full app restart when Docker or
  // WSL has not started yet. Never substitute a new empty bundled workspace.
  server.closeAllConnections();
  await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  app = await launch(profile);
  const offline = await app.firstWindow();
  await offline.waitForFunction(() => document.getElementById('status-title').textContent === 'Waiting for your workspace');
  assert.equal((await offline.evaluate(() => window.electron.getBackendInfo())).state, 'checking');
  await capture('waiting-for-existing-workspace.png');
  await offline.locator('#recovery:not([hidden])').waitFor({timeout:45000});
  const offlineInfo = await offline.evaluate(() => window.electron.getBackendInfo());
  assert.equal(offlineInfo.state, 'unavailable');
  assert.equal(offlineInfo.managedByDesktop, false);
  assert.equal(offlineInfo.autoReconnect, true);
  assert.equal(offlineInfo.code, 'service_unavailable');
  const reconnectMessage = await offline.evaluate(async () => (await window.electron.getPresentation()).copy.reconnectingBody);
  assert.ok(reconnectMessage);
  assert.equal(offlineInfo.reason, reconnectMessage);
  assert.equal(await offline.locator('#status-text').innerText(), reconnectMessage);
  await assert.rejects(fetch(`${url}/api/v2/system`), 'Offline retry must not create a new listener');
  server.listen(fixturePort, '127.0.0.1'); await once(server, 'listening');
  await offline.waitForURL(workspaceURL, {timeout:15000});
  assert.equal((await offline.evaluate(() => window.electron.getBackendInfo())).workspaceID, 'startup-fixture');
  assert.equal((await offline.evaluate(() => window.electron.getBackendInfo())).managedByDesktop, false);
  await app.close(); app = null;
  // Tamper only this test package's metadata, then restore it even on failure.
  const resources = process.platform === 'darwin' ? resolve(dirname(binary), '../Resources') : join(dirname(binary), 'resources');
  const manifestPath = join(resources, 'ui/desktop-compatibility.json');
  const originalManifest = await readFile(manifestPath);
  try {
    await writeFile(manifestPath, JSON.stringify({schema_version:1,protocol:1,ui_build_id:'b'.repeat(64)}));
    bridgeProtocol = 2;
    app = await launch(join(evidence, 'mixed-bundle-profile'));
    const mixed = await app.firstWindow();
    await mixed.locator('#recovery:not([hidden])').waitFor();
    await mixed.locator('#technical > summary').click();
    await mixed.locator('#separate').click(); await mixed.locator('#local').click();
    await mixed.waitForFunction(() => document.getElementById('status-title').textContent === 'Desktop files need repair');
    assert.equal((await mixed.evaluate(() => window.electron.getBackendInfo())).code, 'bundle_inconsistent');
  } finally {
    if (app) { await app.close(); app = null; }
    await writeFile(manifestPath, originalManifest);
    bridgeProtocol = 1;
  }
  // A hung port still gets an interactive recovery window, not a blank screen,
  // duplicate startup loop or an unapproved replacement process.
  hang = true;
  app = await launch(join(evidence, 'timeout-profile'));
  const timeout = await app.firstWindow();
  await timeout.locator('#recovery:not([hidden])').waitFor();
  const timeoutState = await timeout.evaluate(() => window.electron.getBackendInfo());
  assert.equal(timeoutState.state, 'unavailable');
  assert.match(timeoutState.reason, /timed out/);
  assert.equal(timeoutState.managedByDesktop, false);
  const presentation = await timeout.evaluate(() => window.electron.getPresentation());
  assert.equal(await timeout.locator('#status-text').innerText(), presentation.copy.unavailableBody);
  // Recovery guidance stays readable; the underlying failure remains available
  // in the expandable details rather than replacing the localized guidance.
  assert.equal(await timeout.locator('#technical').getAttribute('open'), null);
  await timeout.locator('#technical > summary').focus();
  await timeout.keyboard.press('Enter');
  assert.equal(await timeout.locator('#technical').getAttribute('open'), '');
  assert.match(await timeout.locator('#technical-reason').innerText(), /timed out/);
  // Reduced motion, dark mode, keyboard recovery, and minimum window size.
  await timeout.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' });
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(760, 560));
  assert.equal(await timeout.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  await timeout.locator('#separate > summary').focus();
  await timeout.keyboard.press('Enter');
  assert.equal(await timeout.locator('#separate').getAttribute('open'), '');
  assert.equal(await timeout.locator('.startup-brand svg path').first().evaluate(element => getComputedStyle(element).animationName), 'none');
  await capture('timeout-recovery-dark.png');
  hang = false;
  await timeout.locator('#retry').focus();
  await timeout.keyboard.press('Enter');
  await timeout.waitForURL(workspaceURL);
  await app.close(); app = null;
  if (basename(binary) === 'OffGrid Desktop Install Test.exe') {
    // Explorer-based launch from an elevated installer drops environment
    // overrides. Verify the test-only arguments still isolate profile and port.
    const testProfile = join(evidence, 'installer-argument-profile');
    await mkdir(testProfile);
    const env = { ...process.env, OFFGRID_DESKTOP_TEST_HIDDEN: '1' };
    delete env.ELECTRON_RUN_AS_NODE;
    delete env.OFFGRID_DESKTOP_HOME;
    delete env.OFFGRID_PORT;
    app = await electron.launch({ executablePath: binary, env, args: [`--offgrid-test-profile=${testProfile}`, `--offgrid-test-port=${server.address().port}`] });
    const argumentWindow = await app.firstWindow();
    await argumentWindow.waitForURL(workspaceURL);
    assert.equal(await app.evaluate(({ app }) => app.getPath('userData')), join(testProfile, 'electron'));
    await app.close(); app = null;
  }
  console.log(JSON.stringify({ passed: true, platform: process.platform, firstWindowMs, recoveryMs, evidence }, null, 2));
} finally {
  if (app) await app.close();
  server.closeAllConnections();
  server.close();
}
