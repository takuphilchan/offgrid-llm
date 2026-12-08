const test = require('node:test');
const assert = require('node:assert/strict');
const { createApplicationLauncher, parseDesktopFile, titleFrom } = require('../application-launcher');
const path = require('node:path');

function fakeFs(files, dirs = {}) {
  const key = value => value.replaceAll('\\', '/');
  return {
    readdirSync(root, options) {
      const normalized = key(root);
      if (dirs[normalized]) return dirs[normalized].map(name => ({ name, isDirectory: () => dirs[`${normalized}/${name}`] !== undefined }));
      throw new Error('missing');
    },
    readFileSync(file) { if (files[key(file)] !== undefined) return files[key(file)]; throw new Error('missing'); }
  };
}

test('desktop entries are parsed without exposing arbitrary commands', () => {
  const fs = { readFileSync: () => '[Desktop Entry]\nType=Application\nName=Writer\nExec=writer %F\n' };
  const parsed = parseDesktopFile('/writer.desktop', fs);
  assert.equal(parsed.name, 'Writer');
  assert.equal(typeof parsed.revision, 'string');
  assert.equal(parsed.exec, undefined);
  assert.equal(parseDesktopFile('/hidden.desktop', { readFileSync: () => '[Desktop Entry]\nType=Application\nName=X\nHidden=true\nExec=x' }), null);
  assert.equal(titleFrom('/Applications/Text.app'), 'Text');
});

test('Windows catalog launches only a selected opaque shortcut id', async () => {
  const root = 'C:/Start';
  const fs = fakeFs({}, { [root]: ['Writer.lnk', 'nested'], [`${root}/nested`]: [] });
  let opened = '';
  const launcher = createApplicationLauncher({ platform: 'win32', env: {}, applicationRoots: { windows: [root] }, fs, shell: { openPath: async value => { opened = value; return ''; } } });
  const apps = launcher.discover();
  assert.equal(apps.length, 1); assert.equal(apps[0].title, 'Writer');
  await launcher.launch(apps[0].id); assert.equal(opened, path.join(root, 'Writer.lnk'));
  await assert.rejects(launcher.launch(apps[0].id), /application_not_selected/);
  const [fresh] = launcher.discover();
  assert.notEqual(fresh.id, apps[0].id);
  await assert.rejects(launcher.launch(apps[0].id), /application_not_selected/);
  await assert.rejects(launcher.launch('not-from-catalog'), /application_not_selected/);
});

test('Linux launches the selected desktop file once through GIO', async () => {
  const root = '/apps'; let called;
  const fs = fakeFs({ [`${root}/writer.desktop`]: '[Desktop Entry]\nType=Application\nName=Writer\nExec=writer %F\n' }, { [root]: ['writer.desktop'] });
  const launcher = createApplicationLauncher({ platform: 'linux', env: {}, applicationRoots: { linux: [root] }, fs, spawn: (file, args, options) => { called = { file, args, options }; return { once: (event, cb) => event === 'exit' && cb(0) }; } });
  const apps = launcher.discover(); assert.equal(apps[0].driver, 'linux-atspi');
  await launcher.launch(apps[0].id); assert.deepEqual(called, { file: 'gio', args: ['launch', path.join(root,'writer.desktop')], options: { stdio: 'ignore' } });
  await assert.rejects(launcher.launch(apps[0].id), /application_not_selected/);
});

test('XDG discovery honors hidden overrides and rejects a changed reviewed entry', async () => {
  const app = '[Desktop Entry]\nType=Application\nName=Example Editor\nDBusActivatable=true\n';
  const files = {
    '/user/applications/old.desktop': app + 'Hidden=true\n',
    '/system/applications/old.desktop': app,
    '/vendor/applications/editor.desktop': app,
  };
  const fs = fakeFs(files, {
    '/user/applications': ['old.desktop'], '/system/applications': ['old.desktop'], '/vendor/applications': ['editor.desktop'],
  });
  const launcher = createApplicationLauncher({
    platform: 'linux', env: { XDG_DATA_HOME: '/user', XDG_DATA_DIRS: '/system:/vendor' }, fs,
    spawn() { assert.fail('changed entry was launched'); },
  });
  const entries = launcher.discover();
  assert.deepEqual(entries.map(entry => entry.title), ['Example Editor']);
  files['/vendor/applications/editor.desktop'] += 'Exec=another-app\n';
  await assert.rejects(launcher.launch(entries[0].id), /application_not_selected/);
});

test('Linux picker reports a GLib dispatch failure after a successful spawn', async () => {
  const fs = fakeFs({'/apps/e.desktop': '[Desktop Entry]\nType=Application\nName=Editor\nExec=editor\n'}, {'/apps': ['e.desktop']});
  const launcher = createApplicationLauncher({
    platform: 'linux', env: {}, applicationRoots: { linux: ['/apps'] }, fs,
    spawn: () => ({ once(event, cb) { if (event === 'spawn') cb(); if (event === 'exit') cb(1); } }),
  });
  const [entry] = launcher.discover();
  await assert.rejects(launcher.launch(entry.id), /application_launch_failed/);
});

test('macOS picker retains a single-use TextEdit bundle selection', async () => {
  const fs = fakeFs({}, {'/apps': ['TextEdit.app'], '/apps/TextEdit.app': []});
  let opened;
  const launcher = createApplicationLauncher({
    platform: 'darwin', env: {}, applicationRoots: { macos: ['/apps'] }, fs,
    shell: { openPath: async file => { opened = file; return ''; } },
  });
  const [entry] = launcher.discover();
  assert.equal(entry.driver, 'macos-accessibility');
  await launcher.launch(entry.id);
  assert.equal(opened, path.join('/apps', 'TextEdit.app'));
  await assert.rejects(launcher.launch(entry.id), /application_not_selected/);
});
