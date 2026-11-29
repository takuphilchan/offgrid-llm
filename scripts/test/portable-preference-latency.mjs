import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';

// Only call on a disposable Electron kit. Hold its first preference rename so
// the test exercises input while persistence is genuinely unfinished.
export async function verifyPortableDraftLatency(app, page, kitRoot) {
  const composer = page.locator('.composer textarea');
  const file = path.join(kitRoot, 'workspace', 'portable-preferences.json');
  await app.evaluate(() => {
    const io = process.mainModule.require('original-fs').promises;
    const rename = io.rename.bind(io);
    const probe = globalThis.preferenceProbe = {writes: 0, release: null};
    io.rename = async (from, to) => {
      if (String(to).endsWith('portable-preferences.json') && ++probe.writes === 1) {
        await new Promise(resolve => { probe.release = resolve; });
      }
      return rename(from, to);
    };
    probe.restore = () => { probe.release?.(); io.rename = rename; };
  });
  const until = async (condition, message) => {
    const deadline = Date.now() + 15000;
    while (!await condition()) {
      if (Date.now() > deadline) throw Error(message);
      await delay(80);
    }
  };
  try {
    await composer.fill('First portable draft');
    await until(() => app.evaluate(() => !!globalThis.preferenceProbe.release), 'No asynchronous save');
    const latest = 'Newest edit during pending disk write';
    await composer.fill(latest, {timeout: 1500});
    assert.equal(await composer.inputValue(), latest);
    await app.evaluate(() => globalThis.preferenceProbe.release());
    await until(async () => (await fs.readFile(file, 'utf8').catch(() => '')).includes(latest), 'Newer edit was lost');
    const writes = await app.evaluate(() => globalThis.preferenceProbe.writes);
    await delay(3250);
    assert.equal(await app.evaluate(() => globalThis.preferenceProbe.writes), writes);
    await composer.fill('Final draft saved on close');
  } finally {
    await app.evaluate(() => globalThis.preferenceProbe.restore());
  }
}
