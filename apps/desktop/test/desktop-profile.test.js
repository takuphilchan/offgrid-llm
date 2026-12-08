'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {openDesktopProfile, reportStartupError} = require('../desktop-profile.cjs');

function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'offgrid profile '));
  t.after(() => fs.rmSync(root, {recursive: true, force: true}));
  const paths = {};
  const app = {
    name: 'offgrid-llm-desktop',
    getPath(key) { throw Error('Unavailable OS path: ' + key); },
    setName(name) { this.name = name; },
    setPath(key, value) {
      assert.ok(fs.statSync(value).isDirectory(), 'Electron needs an existing directory');
      paths[key] = value;
    }
  };
  return {root, app, paths};
}

test('an explicit profile starts on first use without looking up OS home or userData', t => {
  const {app, root, paths} = fixture(t);
  const home = path.join(root, 'isolated workspace');
  const config = openDesktopProfile(app, false, ['--offgrid-test-profile=ignored'], {OFFGRID_DESKTOP_HOME: home});
  assert.equal(config.configRoot, home);
  assert.equal(config.name, 'OffGrid');
  assert.deepEqual(paths, {userData: path.join(home, 'electron'), sessionData: path.join(home, 'electron')});
  fs.writeFileSync(path.join(paths.userData, 'marker'), 'keep');
  openDesktopProfile(app, false, [], {OFFGRID_DESKTOP_HOME: home});
  assert.equal(fs.readFileSync(path.join(paths.userData, 'marker'), 'utf8'), 'keep');
});

test('installed launches pin their original Electron path before rebranding', t => {
  const {app, root, paths} = fixture(t);
  const original = path.join(root, app.name);
  app.getPath = key => key === 'home' ? root : path.join(root, app.name);
  assert.equal(openDesktopProfile(app, false, [], {}).configRoot, path.join(root, '.offgrid-llm'));
  assert.deepEqual(paths, {userData: original});
});

test('installer test arguments select the isolated profile even when Explorer drops its environment', t => {
  const {app, root, paths} = fixture(t);
  const target = path.join(root, 'installer profile');
  const argv = ['--offgrid-test-profile=' + target];
  assert.equal(openDesktopProfile(app, true, argv, {}).customHome, target);
  assert.equal(openDesktopProfile(app, true, argv, {OFFGRID_DESKTOP_HOME: root}).customHome, target);
  assert.equal(paths.userData, path.join(target, 'electron'));
});

test('missing and invalid profiles fail before acquiring a different profile', t => {
  const {app, root, paths} = fixture(t);
  assert.throws(() => openDesktopProfile(app, true, [], {}), /isolated profile/);
  assert.throws(() => openDesktopProfile(app, false, [], {OFFGRID_DESKTOP_HOME: 'relative'}), /absolute path/);
  fs.writeFileSync(path.join(root, 'electron'), 'existing file');
  assert.throws(() => openDesktopProfile(app, false, [], {OFFGRID_DESKTOP_HOME: root}), {code: 'EEXIST'});
  assert.equal(fs.readFileSync(path.join(root, 'electron'), 'utf8'), 'existing file');
  assert.equal(app.name, 'offgrid-llm-desktop');
  assert.deepEqual(paths, {});
});

test('a startup failure gives one diagnostic and hidden fixtures never open an OS dialog', t => {
  const log = t.mock.method(console, 'error', () => {});
  const dialogs = [], exits = [];
  const app = {exit: code => exits.push(code)};
  const dialog = {showErrorBox: (...args) => dialogs.push(args)};
  reportStartupError(app, dialog, 'Check the profile folder.', Error('access denied'), true);
  assert.equal(dialogs.length, 0);
  reportStartupError(app, dialog, 'Check the profile folder.', Error('access denied'), false);
  assert.deepEqual(dialogs, [['OffGrid could not start', 'Check the profile folder.\n\naccess denied']]);
  assert.deepEqual(exits, [1, 1]);
  assert.equal(log.mock.callCount(), 2);
});
