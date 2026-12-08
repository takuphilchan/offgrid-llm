'use strict';
const fs = require('node:fs');
const path = require('node:path');
const {applyBranding} = require('./branding.cjs');
const portableKit = require('./portable-kit.cjs');

// Installer-test builds receive their profile on the command line because
// Explorer can drop the installer's environment when it launches the app.
function testArgument(installerTest, name, argv = process.argv) {
  return installerTest ? argv.find(arg => arg.startsWith(name + '='))?.slice(name.length + 1) : undefined;
}

function openDesktopProfile(app, installerTest, argv = process.argv, env = process.env) {
  const portable = app.isPackaged ? portableKit.detect(app.getPath('exe')) : null;
  if (portable) portableKit.initialize(portable);
  const customHome = portable?.workspace || testArgument(installerTest, '--offgrid-test-profile', argv) || env.OFFGRID_DESKTOP_HOME;
  if (installerTest && !customHome) throw Error('Installer test package requires an isolated profile.');
  if (customHome && !path.isAbsolute(customHome)) throw Error('OFFGRID_DESKTOP_HOME must be an absolute path.');

  const configRoot = customHome || path.join(app.getPath('home'), '.offgrid-llm');
  let profile;
  if (portable) {
    const relative = path.relative(portable.root, path.join(portable.hostRoot, 'electron'));
    profile = portableKit.confined(portable.root, relative.split(path.sep).join('/'), true);
  } else if (customHome) {
    profile = path.join(configRoot, 'electron');
  } else {
    // Electron resolves the existing install's identity before the public name changes.
    profile = app.getPath('userData');
  }
  fs.mkdirSync(profile, {recursive: true, mode: 0o700});
  const name = applyBranding(app, profile);
  if (customHome) app.setPath('sessionData', profile);
  return {name, configRoot, customHome, portable};
}

function reportStartupError(app, dialog, message, error, hidden) {
  const detail = error instanceof Error ? error.message : String(error);
  console.error(message, detail);
  try {
    if (!hidden) dialog.showErrorBox('OffGrid could not start', message + '\n\n' + detail);
  } finally {
    app.exit(1);
  }
}

module.exports = {openDesktopProfile, reportStartupError, testArgument};
