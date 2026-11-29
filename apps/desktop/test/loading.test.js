const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const source = fs.readFileSync(path.join(__dirname, '../startup.js'), 'utf8');
const translations = require('../../web/src/i18n/desktop-presentation.json');

test('startup shows recovery and subscribes once without authorizing navigation', async () => {
  const elements = new Map();
  let subscription;
  let probes = 0;
  let paint;
  const marks = [];
  const sandbox = vm.createContext({
    requestAnimationFrame: callback => { paint = callback; },
    performance: {mark:(name,{detail})=>marks.push([name,detail])},
    document: { documentElement: { dataset: {}, style: {setProperty(){},removeProperty(){}} }, querySelectorAll: () => [], getElementById(id) {
      if (!elements.has(id)) elements.set(id, { hidden: false, classList: { toggle() {} }, textContent: '', addEventListener() {} });
      return elements.get(id);
    } },
    window: {
      electron: {
        presentation: { locale: 'en', effectiveTheme: 'light', copy: translations.en },
        getBackendInfo: async () => { probes++; return { state: 'incompatible', reason: 'Versions differ', version: '0.4.3-history-dev', desktopVersion: '0.4.4', url: 'http://127.0.0.1:11611', canOpenBrowser: true }; },
        onStartupState: callback => { subscription = callback; return () => {}; }
      }, addEventListener() {},
      location: { assign() { assert.fail('Only main may authorize navigation'); } }
    }
  });
  new vm.Script(source).runInContext(sandbox);
  paint();
  assert.deepEqual(marks,[['offgrid-startup-first-frame','loading']]);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(probes, 1);
  assert.equal(elements.get('service-version').textContent, '0.4.3-history-dev');
  assert.equal(elements.get('desktop-version').textContent, '0.4.4');
  assert.equal(elements.get('recovery').hidden, false);
  assert.equal(elements.get('browser').hidden, false);
  subscription({ state: 'starting', managedByDesktop: true });
  assert.equal(elements.get('recovery').hidden, true);
  assert.equal(elements.get('technical').hidden, true);
  subscription({ state: 'ready', managedByDesktop: true });
  assert.equal(elements.get('status-title').textContent, translations.en.opening);
  assert.equal(probes, 1);
  subscription({state:'incompatible', code:'service_contract_unsupported',canOpenBrowser:true});
  assert.equal(elements.get('status-title').textContent, translations.en.serviceUpdateTitle);
  assert.equal(elements.get('status-text').textContent, translations.en.serviceUpdateBody);
  subscription({state:'incompatible', code:'bundle_inconsistent',managedByDesktop:true});
  assert.equal(elements.get('status-title').textContent, translations.en.bundleRepairTitle);
  assert.equal(elements.get('retry').hidden, true);
  assert.equal(elements.get('repair').hidden, false);
  assert.equal(elements.get('technical').hidden, false);
  assert.equal(elements.get('separate').hidden, true);
  subscription({state:'incompatible',code:'service_not_offgrid'});
  assert.equal(elements.get('status-title').textContent, translations.en.addressConflictTitle);
  subscription({state:'unavailable'});
  assert.equal(elements.get('retry').hidden, false);
  assert.equal(elements.get('repair').hidden, true);
  assert.equal(elements.get('status-text').textContent, translations.en.unavailableBody);
  assert.doesNotMatch(fs.readFileSync(path.join(__dirname, '../loading.html'), 'utf8'), /id="guidance"/);
});

test('startup has a strict local CSP without inline executable content', () => {
  const html = fs.readFileSync(path.join(__dirname, '../loading.html'), 'utf8');
  assert.ok(!html.includes('unsafe-inline'));
  assert.ok(!html.includes('onclick='));
  assert.match(html, /script src="startup.js" defer/);
  assert.equal((html.match(/<h1\b/g) || []).length, 1);
  assert.doesNotMatch(html, /class="(?:welcome|eyebrow|edition)"|<footer/);
});
