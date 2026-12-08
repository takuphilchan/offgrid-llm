import {syncPreferences} from './helpers/workspace-actions';
import { voiceText } from '../src/i18n/voice';
import { chooseModel } from './helpers/model-choice';
import { expect, test, type Page } from '@playwright/test';
import { installChatJob, openAgentChat } from './fixtures/chat-job';
import { SpeechPauseGate } from '../src/lib/speech-pause';
import {talkText} from '../src/i18n/talk';
import {mkdirSync} from 'node:fs';
import {resolve} from 'node:path';

test('pause detector ignores silence and a short spike, then ends a spoken utterance', () => {
  const gate = new SpeechPauseGate();
  const ended = [
    gate.sample(0.004, 10), gate.sample(0.004, 1500),
    gate.sample(0.07, 1600), gate.sample(0.004, 1700),
    gate.sample(0.07, 2000), gate.sample(0.07, 2250),
    gate.sample(0.003, 2800), gate.sample(0.003, 3400)
  ];
  expect(ended).toEqual([false, false, false, false, false, false, false, true]);
});

async function fixture(page: Page, content = 'Hello. This is a saved response.') {
  await page.addInitScript(() => {
    localStorage.setItem('offgrid.locale', 'en');
    localStorage.setItem('offgrid.onboarding.complete', 'true');
    (window as any).speechRequests = [];
    (window as any).speechAborts = 0;
    const original = window.fetch.bind(window);
    window.fetch = async (input, init) => {
      if (String(input).endsWith('/generate')) {
        const encoder = new TextEncoder();
        return new Response(new ReadableStream({ start(controller) {
          let output = '';
          const emit = (event: unknown) => controller.enqueue(encoder.encode(`data: ${JSON.stringify(event)}\n\n`));
          (window as any).emitText = (delta: string) => { output += delta; emit({ type: 'delta', delta }); };
          (window as any).finishText = (fail = false) => {
            if (!fail) {
              const message = { role: 'assistant', content: output };
              emit({ type: 'done', message, session: { name: (window as any).voiceSessionName || 'Speech test', messages: [message] }, metrics: { first_text_ms: 100, context_window: 8192 } });
            }
            controller.close();
          };
          init?.signal?.addEventListener('abort', () => controller.error(new DOMException('Stopped', 'AbortError')), { once: true });
        } }), { headers: { 'Content-Type': 'text/event-stream' } });
      }
      if (!String(input).endsWith('/v1/audio/speech')) return original(input, init);
      (window as any).speechRequests.push(JSON.parse(init!.body as string));
      return new Promise<Response>((resolve, reject) => {
        (window as any).finishSpeech = (failure: boolean) => resolve(failure
          ? new Response(JSON.stringify({ error: { message: 'Read-aloud requires CustomVoice; Base is unsupported.' } }), { status: 503, headers: { 'Content-Type': 'application/json' } })
          : new Response(wav(), { headers: { 'Content-Type': 'audio/wav' } }));
        init?.signal?.addEventListener('abort', () => {
          (window as any).speechAborts++;
          reject(new DOMException('Stopped', 'AbortError'));
        }, { once: true });
      });
    };
    function wav() {
      const buffer = new ArrayBuffer(364), view = new DataView(buffer);
      const word = (at: number, s: string) => [...s].forEach((c, i) => view.setUint8(at + i, c.charCodeAt(0)));
      word(0, 'RIFF'); view.setUint32(4, 356, true); word(8, 'WAVE'); word(12, 'fmt ');
      view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 1, true);
      view.setUint32(24, 16000, true); view.setUint32(28, 32000, true); view.setUint16(32, 2, true); view.setUint16(34, 16, true);
      word(36, 'data'); view.setUint32(40, 320, true); return buffer;
    }
    HTMLMediaElement.prototype.play = function () { (window as any).player = this; return Promise.resolve(); };
    HTMLMediaElement.prototype.pause = function () { (window as any).paused = true; };
    HTMLMediaElement.prototype.load = function () {};
  });
  const session = { name: 'Speech test', model_id: 'model', messages: [{ role: 'assistant', content }], updated_at: new Date().toISOString() };
  await page.route('**/health', route => route.fulfill({ json: { status: 'healthy' } }));
  await page.route('**/api/v2/**', route => route.fulfill({ json: { product: 'offgrid', version: 'test', api_version: 2, capabilities: [] } }));
  await page.route('**/v1/**', route => {
    const path = new URL(route.request().url()).pathname;
    let json: unknown = {};
    if (path === '/v1/users/me') json = { authenticated: false, user: null };
    else if (path === '/v1/models') json = { data: [{ id: 'model', type: 'chat' }] };
    else if (path === '/v1/audio/status') json = { tts: { available: true } };
    else if (path === '/v1/sessions') json = { sessions: [session] };
    else if (path.endsWith('/turn')) json = { turn: null };
    else if (path.startsWith('/v1/sessions/')) json = session;
    return route.fulfill({ json });
  });
  await page.goto('/ui/#/chat');
  await expect(page.getByRole('button', { name: 'Read aloud', exact: true })).toBeVisible();
}

test('read aloud immediately shows preparation, stops pending work and shows actionable errors', async ({ page }) => {
  await fixture(page);
  await page.getByRole('button', { name: 'Read aloud', exact: true }).click();
  await expect.poll(() => page.evaluate(() => (window as any).speechRequests.length)).toBe(1);
  await expect(page.getByRole('button', { name: 'Stop reading' })).toHaveText('Stop reading');
  await expect(page.locator('.message-speech [role="status"]')).toContainText('Generating speech');
  await expect(page.locator('.speech-preparing-indicator')).toBeVisible();
  await page.getByRole('button', { name: 'Stop reading' }).click();
  await expect(page.getByRole('button', { name: 'Read aloud', exact: true })).toBeVisible();
  expect(await page.evaluate(() => (window as any).speechAborts)).toBe(1);
  await page.getByRole('button', { name: 'Read aloud', exact: true }).click();
  await expect.poll(() => page.evaluate(() => (window as any).speechRequests.length)).toBe(2);
  await page.evaluate(() => (window as any).finishSpeech(true));
  await expect(page.getByRole('alert')).toContainText('Base is unsupported');
  expect(await page.evaluate(() => (window as any).speechRequests.length)).toBe(2);
});

for(const phase of ['preparing','playing'] as const)test(`hiding desktop stops read-aloud while ${phase} and retains the draft`,async({page})=>{
 await fixture(page);
 await page.locator('.composer textarea').fill('Keep this draft');
 await page.getByRole('button',{name:'Read aloud',exact:true}).click();
 await expect.poll(()=>page.evaluate(()=>(window as any).speechRequests.length)).toBe(1);
 if(phase==='playing'){
  await page.evaluate(()=>(window as any).finishSpeech(false));
  await expect(page.locator('.message-speech')).toHaveAttribute('data-state','playing');
 }
 await page.evaluate(()=>{(window as any).paused=false;window.dispatchEvent(new Event('offgrid-desktop-dismiss'));});
 await expect(page.getByRole('button',{name:'Read aloud',exact:true})).toBeVisible();
 expect(await page.evaluate(()=>(window as any).paused)).toBe(true);
 expect(await page.evaluate(()=>(window as any).speechAborts)).toBeGreaterThan(0);
 await expect(page.locator('.composer textarea')).toHaveValue('Keep this draft');
});

for (const width of [390, 1440]) for (const theme of ['light', 'dark']) {
  test(`read-aloud preparation stays in a compact action row at ${width} ${theme}`, async ({ page }, info) => {
    await page.setViewportSize({ width, height: 900 });
    await page.addInitScript(theme => localStorage.setItem('offgrid.theme', theme), theme);
    await fixture(page);
    const row = page.locator('.message-actions');
    const before = await row.boundingBox();
    await page.getByRole('button', { name: 'Read aloud', exact: true }).click();
    const stop = page.getByRole('button', { name: 'Stop reading', exact: true });
    await expect(stop).toBeVisible();
    expect((await row.boundingBox())!.height).toBe(before!.height);
    const copy = await row.locator('.message-copy').first().boundingBox();
    expect((await stop.boundingBox())!.y).toBe(copy!.y);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.screenshot({ path: info.outputPath('speech-toolbar.png') });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await expect(page.locator('.speech-preparing-indicator')).toHaveCSS('animation-name', 'none');
    await stop.click();
    await expect(page.getByRole('button', { name: 'Read aloud', exact: true })).toBeVisible();
  });
}

test('long answers start with a bounded chunk, prefetch one chunk, and cancel on navigation', async ({ page }) => {
  await fixture(page, 'This is the first sentence. ' + 'Another useful sentence to read aloud. '.repeat(20));
  await page.getByRole('button', { name: 'Read aloud', exact: true }).click();
  await expect.poll(() => page.evaluate(() => (window as any).speechRequests.length)).toBe(1);
  expect(await page.evaluate(() => (window as any).speechRequests[0].input.length)).toBeLessThanOrEqual(160);
  await page.evaluate(() => (window as any).finishSpeech(false));
  await expect(page.getByRole('button', { name: 'Stop reading' })).toHaveText('Stop reading');
  await expect.poll(() => page.evaluate(() => (window as any).speechRequests.length)).toBe(2);
  await page.goto('/ui/#/models');
  await expect.poll(() => page.evaluate(() => (window as any).speechAborts)).toBeGreaterThan(0);
  expect(await page.evaluate(() => (window as any).paused)).toBe(true);
});

async function startSpokenTurn(page: Page) {
  await fixture(page);
  await openVoicePreferences(page);
  await page.getByText('Speak responses', { exact: true }).click();
  await openVoicePreferences(page);
  await expect(page.getByRole('checkbox', { name: 'Speak responses' })).toBeChecked();
  expect(await page.evaluate(() => (window as any).speechRequests.length)).toBe(0); // no history replay
  await page.locator('.composer textarea').fill('Answer with speech');
  await page.locator('.composer-actions > button').click();
  await expect.poll(() => page.evaluate(() => typeof (window as any).emitText)).toBe('function');
}

test('speech starts during text streaming and flushes the committed tail without replay', async ({ page }) => {
  await startSpokenTurn(page);
  await page.evaluate(() => (window as any).emitText('Hello there. Next'));
  await expect.poll(() => page.evaluate(() => (window as any).speechRequests.map((r: any) => r.input))).toEqual(['Hello there.']);
  await page.evaluate(() => (window as any).finishSpeech(false));
  await expect(page.locator('.chat-speech-controls')).toContainText('Speaking the draft');
  await expect(page.locator('.composer-actions > button')).toHaveAccessibleName('Stop');
  await page.evaluate(() => { (window as any).player.onended(); (window as any).emitText(' sentence'); });
  expect(await page.evaluate(() => (window as any).speechRequests.length)).toBe(1);
  await page.evaluate(() => (window as any).finishText());
  await expect.poll(() => page.evaluate(() => (window as any).speechRequests.map((r: any) => r.input))).toEqual(['Hello there.', 'Next sentence']);
  await page.evaluate(() => (window as any).finishSpeech(false));
  await expect.poll(() => page.evaluate(() => Boolean((window as any).player.onended))).toBe(true);
  await page.evaluate(() => (window as any).player.onended());
  await expect(page.locator('.chat-speech-controls').getByRole('button', { name: 'Stop reading' })).toHaveCount(0);
});

for (const sentence of ['هل نبدأ الآن؟', 'ሰላም።']) test('recognized sentence ending starts speech during generation ' + sentence, async ({page}) => {
  await startSpokenTurn(page);
  await page.evaluate(sentence => (window as any).emitText(sentence), sentence);
  await expect.poll(() => page.evaluate(() => (window as any).speechRequests[0]?.input)).toBe(sentence);
  await expect(page.locator('.composer-actions > button')).toHaveAccessibleName('Stop');
});

test('failed text stream cancels pending audio and never speaks the unfinished tail', async ({ page }) => {
  await startSpokenTurn(page);
  await page.evaluate(() => (window as any).emitText('This is provisional. Unfinished'));
  await expect.poll(() => page.evaluate(() => (window as any).speechRequests.length)).toBe(1);
  await page.evaluate(() => (window as any).finishText(true));
  await expect.poll(() => page.evaluate(() => (window as any).speechAborts)).toBe(1);
  await expect(page.getByRole('alert')).toContainText('before the conversation was confirmed saved');
  expect(await page.evaluate(() => (window as any).speechRequests.length)).toBe(1);
});

test('unavailable speech is explained before a synthesis request', async ({ page }) => {
  await fixture(page);
  await page.route('**/v1/audio/status', route => route.fulfill({ json: { tts: { available: false, issue: 'Base requires reference audio. Install CustomVoice in Models.' } } }));
  await openVoicePreferences(page);
  await page.getByText('Speak responses', { exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('Install CustomVoice');
  await openVoicePreferences(page);
  await expect(page.getByRole('checkbox', { name: 'Speak responses' })).not.toBeChecked();
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Read aloud', exact: true }).click();
  await expect(page.locator('.voice-error')).toContainText('Install CustomVoice');
  expect(await page.evaluate(() => (window as any).speechRequests.length)).toBe(0);
});

test('streamed reasoning and unfinished code are not spoken; overloaded audio stops without stopping chat', async ({ page }) => {
  await startSpokenTurn(page);
  await page.evaluate(() => (window as any).emitText('<think>Private reasoning. '));
  expect(await page.evaluate(() => (window as any).speechRequests.length)).toBe(0);
  await page.evaluate(() => (window as any).emitText('</think>Visible sentence. ```secret code. '));
  // No terminal fragment is flushed until the prose is complete/committed.
  await page.evaluate(() => (window as any).emitText('``` More visible text. Tail'));
  await expect.poll(() => page.evaluate(() => (window as any).speechRequests.length)).toBe(1);
  expect(await page.evaluate(() => (window as any).speechRequests[0].input)).not.toMatch(/Private|secret|think/);
  await page.evaluate(() => (window as any).emitText(' Many sentences. '.repeat(200)));
  await expect(page.getByRole('alert')).toContainText('cannot keep up');
  await expect(page.locator('.composer-actions > button')).toHaveAccessibleName('Stop');
  await expect.poll(() => page.evaluate(() => (window as any).speechAborts)).toBe(1);
});

test('streamed speech prefetches at most one chunk and Stop reading leaves generation running', async ({ page }) => {
  await startSpokenTurn(page);
  await page.evaluate(() => (window as any).emitText('A useful first sentence. '.repeat(24)));
  await expect.poll(() => page.evaluate(() => (window as any).speechRequests.length)).toBe(1);
  await page.evaluate(() => (window as any).finishSpeech(false));
  await expect.poll(() => page.evaluate(() => (window as any).speechRequests.length)).toBe(2);
  await page.evaluate(() => (window as any).finishSpeech(false));
  expect(await page.evaluate(() => (window as any).speechRequests.length)).toBe(2);
  await page.locator('.chat-speech-controls').getByRole('button', { name: 'Stop reading' }).click();
  await expect(page.locator('.composer-actions > button')).toHaveAccessibleName('Stop');
  await page.evaluate(() => { (window as any).emitText(' More text. '); (window as any).finishText(); });
  await expect(page.getByRole('button', { name: 'Talk', exact: true })).toBeVisible();
  await expect(page.locator('.composer-submit')).toHaveCount(0);
  expect(await page.evaluate(() => (window as any).speechRequests.length)).toBe(2);
});

test('leaving Chat cancels live speech and does not restore playback on return', async ({ page }) => {
  await startSpokenTurn(page);
  await page.evaluate(() => (window as any).emitText('A useful first sentence. Tail'));
  await expect.poll(() => page.evaluate(() => (window as any).speechRequests.length)).toBe(1);
  await page.goto('/ui/#/models');
  await expect.poll(() => page.evaluate(() => (window as any).speechAborts)).toBe(1);
  await page.goto('/ui/#/chat');
  await openVoicePreferences(page);
  await expect(page.getByRole('checkbox', { name: 'Speak responses' })).not.toBeChecked();
  expect(await page.evaluate(() => (window as any).speechRequests.length)).toBe(1);
});

async function microphoneFixture(page: Page) {
  await page.addInitScript(() => {
    const state = (window as any).micTest = { starts: 0, stops: 0, permissions: 0, requests: 0 };
    Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: {
      getUserMedia: () => { state.permissions++; return new Promise(resolve => { state.allow = () => resolve({ getTracks: () => [{ stop: () => state.stops++ }] }); }); }
    } });
    (window as any).AudioContext = undefined;
    (window as any).MediaRecorder = class {
      static isTypeSupported() { return true; }
      state = 'inactive'; mimeType = 'audio/wav'; ondataavailable?: (event: any) => void; onstop?: () => void;
      start() { this.state = 'recording'; state.starts++; }
      stop() { this.state = 'inactive'; this.ondataavailable?.({ data: new Blob(state.empty ? [] : ['synthetic fixture'], { type: 'audio/wav' }) }); this.onstop?.(); }
    };
    const original = window.fetch.bind(window);
    window.fetch = (input, init) => {
      if (!String(input).endsWith('/audio/transcriptions')) return original(input, init);
      state.requests++; state.model = (init!.body as FormData).get('model');
      return new Promise((resolve, reject) => {
        state.finish = (text = 'spoken text') => resolve(new Response(JSON.stringify({ text }), { headers: { 'Content-Type': 'application/json' } }));
        state.disconnect = () => reject(new TypeError('Failed to fetch'));
        init?.signal?.addEventListener('abort', () => reject(new DOMException('Cancelled', 'AbortError')), { once: true });
      });
    };
  });
  await fixture(page);
  await page.route('**/v1/audio/status', route => route.fulfill({ json: { asr: { available: true }, tts: { available: true }, profiles: [
    { id: 'asr-a', revision: 'r1', name: 'Recognition A', capabilities: ['transcription'], available: true },
    { id: 'asr-b', revision: 'r2', name: 'Recognition B', capabilities: ['transcription'], available: true },
    { id: 'tts-a', revision: 'r1', name: 'Speech A', capabilities: ['speech_synthesis'], available: true, voices: [{ id: '0', language: 'en' }] },
    { id: 'tts-b', revision: 'r2', name: 'Speech B', capabilities: ['speech_synthesis'], available: true }
  ] } }));
}

test('missing speech runtime offers settings without capture or a model download', async ({ page }) => {
  await microphoneFixture(page);
  let downloads = 0;
  await page.route('**/v1/audio/status', route => route.fulfill({ json: {
    asr: { available: false, issue: 'Install the matching qwen3-asr speech runtime for this model.' },
    tts: { available: false }, profiles: [{ id: 'qwen-asr', revision: 'r1', name: 'Qwen ASR', capabilities: ['transcription'], available: false, issue: 'Runtime missing' }]
  } }));
  await page.route('**/download**', route => { downloads++; return route.abort(); });
  await page.goto('/ui/#/chat');
  const mic = page.locator('.voice-input-control[data-capture-phase]');
  await mic.getByRole('button', { name: 'Use microphone', exact: true }).click();
  await expect(mic).toContainText('qwen3-asr');
  await expect(mic.locator('.composer-voice-recovery > .utility-popover-panel')).toBeVisible();
  await expect(mic.locator('.voice-settings-inline')).toHaveCount(0);
  await mic.getByRole('link', { name: 'Voice settings', exact: true }).click();
  await expect(page.locator('.voice-settings-panel:visible')).toContainText('Re-downloading a model will not fix a missing runtime');
  const manage = page.getByRole('navigation', {name:'Manage speech models'}).getByRole('link');
  await expect(manage).toHaveCount(2);
  await expect(manage.first()).toHaveAttribute('href', '#/models');
  expect(downloads).toBe(0);
  expect(await page.evaluate(() => (window as any).micTest.permissions)).toBe(0);
  expect(await page.evaluate(() => (window as any).micTest.requests)).toBe(0);
});

test('empty voice setup identifies missing models and opens the matching discovery category', async ({ page }) => {
  await microphoneFixture(page);
  await page.route('**/api/v2/models**', route => route.fulfill({ json: { models: [], repositories: [], operations: [] } }));
  await page.route('**/v1/catalog', route => route.fulfill({ json: { models: [] } }));
  await page.route('**/v1/audio/status', route => route.fulfill({ json: { asr: { available: false }, tts: { available: false }, profiles: [] } }));
  await page.goto('/ui/#/chat');
  const mic = page.locator('.voice-input-control[data-capture-phase]');
  await mic.getByRole('button', { name: 'Use microphone', exact: true }).click();
  await mic.getByRole('link', { name: 'Voice settings', exact: true }).click();
  const panel = page.locator('.voice-settings-panel:visible');
  await expect(panel.getByText('No model is installed for this speech feature.')).toHaveCount(2);
  await expect(panel.getByRole('link', { name: 'Set up recognition', exact: true })).toBeVisible();
  await panel.getByRole('link', { name: 'Set up spoken responses', exact: true }).click();
  await expect(page.locator('.model-category-filter')).toHaveValue('speech_generation');
  expect(await page.evaluate(() => (window as any).micTest.permissions)).toBe(0);
});

test('microphone readiness and permission waiting have distinct cancellable feedback', async ({ page }) => {
  await microphoneFixture(page);
  let release!: () => void;
  const held = new Promise<void>(resolve => { release = resolve; });
  await page.route('**/v1/audio/status', async route => {
    await held;
    await route.fulfill({ json: { asr: { available: true } } });
  });
  await page.getByRole('button', { name: 'Use microphone', exact: true }).click();
  await expect(page.getByText('Checking voice availability…', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Cancel microphone setup', exact: true })).toBeEnabled();
  expect(await page.evaluate(() => (window as any).micTest.permissions)).toBe(0);
  release();
  await expect(page.getByText('Waiting for microphone permission…', { exact: true })).toBeVisible();
  await expect(page.getByText('Transcribing…', { exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: 'Cancel microphone setup', exact: true }).click();
  await page.evaluate(() => (window as any).micTest.allow());
  await expect.poll(() => page.evaluate(() => (window as any).micTest.stops)).toBe(1);
  expect(await page.evaluate(() => (window as any).micTest.starts)).toBe(0);
  await expect(page.getByRole('button', { name: 'Use microphone', exact: true })).toBeVisible();
});

test('empty capture and blank recognition quietly return to the same draft', async ({ page }) => {
  await microphoneFixture(page);
  const editor = page.locator('.composer textarea');
  const mic = page.getByRole('button', { name: 'Use microphone', exact: true });
  await editor.fill('Keep my draft');
  for (const [index, empty] of [true, false].entries()) {
    await page.evaluate(empty => { (window as any).micTest.empty = empty; }, empty);
    await mic.click();
    await expect.poll(() => page.evaluate(() => (window as any).micTest.permissions)).toBe(index + 1);
    await page.evaluate(() => (window as any).micTest.allow());
    await page.getByRole('button', { name: 'Stop recording', exact: true }).click();
    if (!empty) {
      await expect.poll(() => page.evaluate(() => (window as any).micTest.requests)).toBe(1);
      await page.evaluate(() => (window as any).micTest.finish('  '));
    }
    await expect(mic).toBeEnabled();
    await expect(editor).toHaveValue('Keep my draft');
    await expect(page.locator('.composer-voice-recovery, .voice-error')).toHaveCount(0);
    expect(await page.evaluate(() => (window as any).micTest.requests)).toBe(index);
  }
});

test('cancelling transcription preserves the draft and ignores late text', async ({ page }) => {
  await microphoneFixture(page);
  await page.locator('.composer textarea').fill('Keep my draft');
  await page.getByRole('button', { name: 'Use microphone', exact: true }).click();
  await expect.poll(() => page.evaluate(() => (window as any).micTest.permissions)).toBe(1);
  await page.evaluate(() => (window as any).micTest.allow());
  await page.getByRole('button', { name: 'Stop recording', exact: true }).click();
  await expect(page.getByText('Transcribing…', { exact: true })).toBeVisible();
  await expect.poll(() => page.evaluate(() => (window as any).micTest.requests)).toBe(1);
  await page.getByRole('button', { name: 'Cancel transcription', exact: true }).click();
  await page.evaluate(() => (window as any).micTest.finish());
  await expect(page.locator('.composer textarea')).toHaveValue('Keep my draft');
  await expect(page.getByRole('button', { name: 'Use microphone', exact: true })).toBeVisible();
});

test('Quick Window keeps the footer and focus ring visible throughout manual dictation',async({page},info)=>{
 await microphoneFixture(page);
 await page.addInitScript(()=>{
  const state={mode:'compact',registered:true,shortcut:''};
  Object.assign(window,{electron:{isDesktop:true,commandWindowProtocol:1,getSystemTheme:async()=>'light',onThemeChange:()=>()=>{},getCommandWindow:async()=>state,onCommandWindow:()=>()=>{},setCommandLayout:async()=>state}});
 });
 await page.setViewportSize({width:680,height:164});
 await page.route('**/api/v2/system',route=>route.fulfill({json:{product:'offgrid',workspace_id:'quick-dictation',api_version:2,capabilities:[]}}));
 await page.goto('/ui/#/chat/new');
 await page.reload();
 const mic=page.getByRole('button',{name:'Use microphone',exact:true});
 await expect(page.locator('.command-window')).toBeVisible();
 await expect(mic).toBeVisible();
 const measure=()=>page.evaluate(()=>{
  const editor=document.querySelector<HTMLElement>('.composer')!;
  const actions=Array.from(editor.querySelectorAll<HTMLElement>('.composer-footer button')).filter(el=>el.getClientRects().length && !el.closest('[popover]'));
  const clipping=actions.filter(el=>{
   const box=el.getBoundingClientRect();
   const bottom=Math.min(innerHeight,editor.getBoundingClientRect().bottom);
   return box.bottom>bottom+1||box.top<0||box.right>innerWidth+1||box.left< -1;
  }).map(el=>el.getAttribute('aria-label')??el.textContent);
  return {clipping,scrolling:editor.scrollHeight>editor.clientHeight+1&&['auto','scroll'].includes(getComputedStyle(editor).overflowY)};
 });
 await mic.focus();expect(await measure()).toEqual({clipping:[],scrolling:false});
 await mic.click();
 await expect.poll(()=>page.evaluate(()=>(window as any).micTest.permissions)).toBe(1);
 await page.evaluate(()=>(window as any).micTest.allow());
 const stop=page.getByRole('button',{name:'Stop recording',exact:true});
 await expect(stop).toBeVisible();expect(await measure()).toEqual({clipping:[],scrolling:false});
 await stop.click();
 await expect(page.getByText('Transcribing…',{exact:true})).toBeVisible();
 expect(await measure()).toEqual({clipping:[],scrolling:false});
 await page.screenshot({path:info.outputPath('quick-transcribing.png')});
 await page.evaluate(()=>(window as any).micTest.finish('One, two, three, four, five, six, seven.'));
 await expect(page.locator('.composer textarea')).toHaveValue('One, two, three, four, five, six, seven.');
 await mic.click();
 await expect.poll(()=>page.evaluate(()=>(window as any).micTest.permissions)).toBe(2);
 await page.evaluate(()=>(window as any).micTest.allow());
 await stop.click();
 await expect.poll(()=>page.evaluate(()=>(window as any).micTest.requests)).toBe(2);
 await page.evaluate(()=>(window as any).micTest.finish(''));
 await expect(mic).toBeEnabled();
 await expect(page.locator('.composer-voice-recovery, .voice-error')).toHaveCount(0);
 await expect(page.locator('.composer textarea')).toHaveValue('One, two, three, four, five, six, seven.');
 await mic.focus();expect(await measure()).toEqual({clipping:[],scrolling:false});
});

test('dictation feedback follows input levels, fits narrow screens and discards without transcribing', async ({ page }, info) => {
  await microphoneFixture(page);
  await page.evaluate(() => {
    (window as any).microphoneLevel = 0.06;
    (window as any).AudioContext = class {
      createMediaStreamSource() { return { connect() {} }; }
      createAnalyser() { return { fftSize: 1024, getFloatTimeDomainData(samples: Float32Array) { samples.fill((window as any).microphoneLevel); } }; }
      close() { return Promise.resolve(); }
    };
  });
  await page.locator('.composer textarea').fill('Keep this typed draft');
  await page.getByRole('button', { name: 'Use microphone', exact: true }).click();
  await expect.poll(() => page.evaluate(() => (window as any).micTest.permissions)).toBe(1);
  await page.evaluate(() => (window as any).micTest.allow());
  await expect(page.locator('.voice-capture-feedback')).toContainText('Recording');
  await expect.poll(() => page.locator('.voice-wave i').last().evaluate(el => el.getBoundingClientRect().height)).toBeGreaterThan(3);
  await page.evaluate(() => { (window as any).microphoneLevel = 0; });
  await expect.poll(() => page.locator('.voice-wave i').last().evaluate(el => el.getBoundingClientRect().height)).toBe(3);
  await page.evaluate(() => { (window as any).microphoneLevel = 0.06; });
  await page.screenshot({ path: info.outputPath('dictation-recording-desktop.png'), fullPage: true });
  await page.setViewportSize({ width: 320, height: 640 });
  await expect(page.getByRole('button', { name: 'Stop recording', exact: true })).toBeInViewport();
  await expect(page.locator('.voice-discard')).toBeInViewport();
  await expect(page.locator('.voice-wave')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: info.outputPath('dictation-recording-narrow.png'), fullPage: true });
  await page.setViewportSize({ width: 1280, height: 720 });
  await syncPreferences(page,{theme:'dark'});
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await page.setViewportSize({ width: 320, height: 640 });
  await page.screenshot({ path: info.outputPath('dictation-recording-dark.png'), fullPage: true });
  await page.locator('.voice-discard').click();
  await expect(page.getByRole('button', { name: 'Use microphone', exact: true })).toBeVisible();
  expect(await page.evaluate(() => (window as any).micTest.requests)).toBe(0);
  await expect(page.locator('.composer textarea')).toHaveValue('Keep this typed draft');
  await page.getByRole('button', { name: 'Use microphone', exact: true }).click();
  await expect.poll(() => page.evaluate(() => (window as any).micTest.permissions)).toBe(2);
  await page.evaluate(() => (window as any).micTest.allow());
  await page.getByRole('button', { name: 'Stop recording', exact: true }).click();
  await expect(page.getByText('Transcribing…', { exact: true })).toBeVisible();
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await expect(page.locator('.voice-progress')).toHaveCSS('animation-name', 'none');
  await page.screenshot({ path: info.outputPath('dictation-transcribing-narrow.png'), fullPage: true });
  await page.getByRole('button', { name: 'Cancel transcription', exact: true }).click();
  await expect(page.locator('.composer textarea')).toHaveValue('Keep this typed draft');
});

test('late microphone permission after navigation releases tracks without starting capture', async ({ page }) => {
  await microphoneFixture(page);
  await page.getByRole('button', { name: 'Use microphone', exact: true }).click();
  await expect.poll(() => page.evaluate(() => (window as any).micTest.permissions)).toBe(1);
  await page.goto('/ui/#/models');
  await page.evaluate(() => (window as any).micTest.allow());
  await expect.poll(() => page.evaluate(() => (window as any).micTest.stops)).toBe(1);
  expect(await page.evaluate(() => (window as any).micTest.starts)).toBe(0);
});

test('dictation retains concurrent draft edits and sends the selected recognition model', async ({ page }) => {
  await microphoneFixture(page);
  await openVoiceSetup(page);
  await chooseModel(page, 'Recognition model', 'asr-b@r2');
  await page.evaluate(()=>{location.hash='#/chat';});
  await page.locator('.composer textarea').fill('original');
  await page.getByRole('button', { name: 'Use microphone', exact: true }).click();
  await expect.poll(() => page.evaluate(() => (window as any).micTest.permissions)).toBe(1);
  await page.evaluate(() => (window as any).micTest.allow());
  await expect.poll(() => page.evaluate(() => (window as any).micTest.starts)).toBe(1);
  await page.locator('.composer textarea').fill('original plus typed edits');
  await page.getByRole('button', { name: 'Stop recording', exact: true }).click();
  await expect.poll(() => page.evaluate(() => (window as any).micTest.requests)).toBe(1);
  await page.evaluate(() => (window as any).micTest.finish());
  await expect(page.locator('.composer textarea')).toHaveValue('original plus typed edits spoken text');
  expect(await page.evaluate(() => (window as any).micTest.model)).toBe('asr-b@r2');
});

test('dictation ends after speech and a pause without sending the editable draft', async ({ page }) => {
  await microphoneFixture(page);
  await page.evaluate(() => {
    (window as any).micLevel = 0.06;
    (window as any).AudioContext = class {
      createMediaStreamSource() { return { connect() {} }; }
      createAnalyser() { return { fftSize: 1024, getFloatTimeDomainData(samples: Float32Array) { samples.fill((window as any).micLevel); } }; }
      close() { return Promise.resolve(); }
    };
  });
  await page.getByRole('button', { name: 'Use microphone', exact: true }).click();
  await expect.poll(() => page.evaluate(() => (window as any).micTest.permissions)).toBe(1);
  await page.evaluate(() => (window as any).micTest.allow());
  await expect.poll(() => page.evaluate(() => (window as any).micTest.starts)).toBe(1);
  await page.waitForTimeout(350);
  await page.evaluate(() => { (window as any).micLevel = 0; });
  await expect.poll(() => page.evaluate(() => (window as any).micTest.requests), { timeout: 4000 }).toBe(1);
  await page.evaluate(() => (window as any).micTest.finish());
  await expect(page.locator('.composer textarea')).toHaveValue('spoken text');
  await expect(page.locator('.message.user')).toHaveCount(0);
});

test('Talk sends one completed utterance, does not capture speaker output, and relistens after playback', async ({ page }) => {
  await microphoneFixture(page);
  await page.getByRole('button', { name: 'Talk', exact: true }).click();
  await expect.poll(() => page.evaluate(() => (window as any).micTest.permissions)).toBe(1);
  await page.evaluate(() => (window as any).micTest.allow());
  await expect.poll(() => page.evaluate(() => (window as any).micTest.starts)).toBe(1);
  await page.getByRole('button', { name: 'Stop recording', exact: true }).click();
  await expect.poll(() => page.evaluate(() => (window as any).micTest.requests)).toBe(1);
  await page.evaluate(() => (window as any).micTest.finish());
  await expect.poll(() => page.evaluate(() => typeof (window as any).emitText)).toBe('function');
  await page.evaluate(() => { (window as any).emitText('Hello there.'); (window as any).finishText(); });
  await expect.poll(() => page.evaluate(() => (window as any).speechRequests.length)).toBe(1);
  expect(await page.evaluate(() => (window as any).micTest.permissions)).toBe(1);
  await page.evaluate(() => (window as any).finishSpeech(false));
  await expect.poll(() => page.evaluate(() => Boolean((window as any).player?.onended))).toBe(true);
  await page.evaluate(() => (window as any).player.onended());
  await expect.poll(() => page.evaluate(() => (window as any).micTest.permissions)).toBe(2);
  await page.getByRole('button', { name: 'Stop Talk', exact: true }).click();
  await page.evaluate(() => (window as any).micTest.allow());
  await expect.poll(() => page.evaluate(() => (window as any).micTest.stops)).toBeGreaterThanOrEqual(2);
  expect(await page.evaluate(() => (window as any).micTest.starts)).toBe(1);
});

test('Talk creates one new conversation and keeps the transcribed turn in it', async ({ page }) => {
  await microphoneFixture(page);
  let createdName = '';
  let creates = 0;
  await page.route('**/v1/sessions', async route => {
    if (route.request().method() !== 'POST') return route.fallback();
    creates++;
    const request = route.request().postDataJSON();
    createdName = request.name;
    await route.fulfill({ json: { name: createdName, model_id: request.model_id, messages: [], updated_at: new Date().toISOString() } });
  });
  await page.getByRole('button', { name: 'New chat', exact: true }).click();
  await page.getByRole('button', { name: 'Talk', exact: true }).click();
  await expect.poll(() => page.evaluate(() => (window as any).micTest.permissions)).toBe(1);
  await page.evaluate(() => (window as any).micTest.allow());
  await page.getByRole('button', { name: 'Stop recording', exact: true }).click();
  await expect.poll(() => page.evaluate(() => (window as any).micTest.requests)).toBe(1);
  await page.evaluate(() => (window as any).micTest.finish());
  await expect.poll(() => createdName).not.toBe('');
  await expect.poll(() => page.evaluate(() => typeof (window as any).finishText)).toBe('function');
  await page.evaluate(name => { (window as any).voiceSessionName = name; (window as any).emitText('A saved reply.'); (window as any).finishText(); }, createdName);
  await expect.poll(() => page.evaluate(() => (window as any).speechRequests.length)).toBe(1);
  expect(creates).toBe(1);
  await expect(page.locator('.composer textarea')).toHaveValue('');
  await page.getByRole('button', { name: 'Stop Talk', exact: true }).click();
});

test('Stop Talk during generation ends capture and permits silent completion', async ({ page }) => {
  await microphoneFixture(page);
  await page.getByRole('button', { name: 'Talk', exact: true }).click();
  await expect.poll(() => page.evaluate(() => (window as any).micTest.permissions)).toBe(1);
  await page.evaluate(() => (window as any).micTest.allow());
  await page.getByRole('button', { name: 'Stop recording', exact: true }).click();
  await expect.poll(() => page.evaluate(() => (window as any).micTest.requests)).toBe(1);
  await page.evaluate(() => (window as any).micTest.finish());
  await expect.poll(() => page.evaluate(() => typeof (window as any).finishText)).toBe('function');
  await page.getByRole('button', { name: 'Stop Talk', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Stop', exact: true })).toBeVisible();
  await page.evaluate(() => (window as any).finishText());
  await expect(page.locator('.composer textarea')).toHaveValue('');
  await expect.poll(() => page.evaluate(() => (window as any).micTest.permissions)).toBe(1);
  expect(await page.evaluate(() => (window as any).speechRequests.length)).toBe(0);
});

test('Talk failure preserves its transcript and does not submit another request', async ({ page }) => {
  await microphoneFixture(page);
  await page.getByRole('button', { name: 'Talk', exact: true }).click();
  await expect.poll(() => page.evaluate(() => (window as any).micTest.permissions)).toBe(1);
  await page.evaluate(() => (window as any).micTest.allow());
  await page.getByRole('button', { name: 'Stop recording', exact: true }).click();
  await expect.poll(() => page.evaluate(() => (window as any).micTest.requests)).toBe(1);
  await page.evaluate(() => (window as any).micTest.finish());
  await expect.poll(() => page.evaluate(() => typeof (window as any).finishText)).toBe('function');
  await page.evaluate(() => (window as any).finishText(true));
  await expect(page.locator('.talk-surface')).toContainText('Talk paused');
  await expect(page.locator('.composer textarea')).toHaveValue('spoken text');
  expect(await page.evaluate(() => (window as any).micTest.permissions)).toBe(1);
});

test('Escape exits Talk, releases capture and returns to typing without submitting microphone audio', async ({ page }) => {
  await microphoneFixture(page);
  await page.getByRole('button', { name: 'Talk', exact: true }).click();
  await expect.poll(() => page.evaluate(() => (window as any).micTest.permissions)).toBe(1);
  await page.evaluate(() => (window as any).micTest.allow());
  await expect.poll(() => page.evaluate(() => (window as any).micTest.starts)).toBe(1);
  await page.keyboard.press('Escape');
  await expect(page.getByRole('region',{name:'Talk',exact:true})).toHaveCount(0);
  await expect(page.locator('.composer textarea')).toBeFocused();
  await page.locator('.composer textarea').fill('Typed instead');
  await expect(page.locator('.composer textarea')).toHaveValue('Typed instead');
  await expect(page.getByRole('button', { name: 'Send', exact: true })).toBeEnabled();
  await expect(page.getByRole('button', { name: 'Talk', exact: true })).toHaveCount(0);
  await expect.poll(() => page.evaluate(() => (window as any).micTest.stops)).toBeGreaterThan(0);
  expect(await page.evaluate(() => (window as any).micTest.requests)).toBe(0);
});

test('Talk control remains usable in a narrow Chat composer', async ({ page }) => {
  await microphoneFixture(page);
  await page.setViewportSize({ width: 390, height: 740 });
  await expect(page.getByRole('button', { name: 'Talk', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Use microphone', exact: true })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test('Talk exit returns to its composer when launch has no focused trigger', async ({ page }) => {
  await microphoneFixture(page);
  // Programmatic activation does not focus the trigger, as can also happen
  // when the launch button is removed before Talk's mount effect runs.
  await page.evaluate(() => (document.activeElement as HTMLElement)?.blur());
  await page.getByRole('button', { name: 'Talk', exact: true }).dispatchEvent('click');
  await expect.poll(() => page.evaluate(() => (window as any).micTest.permissions)).toBe(1);
  await page.evaluate(() => (window as any).micTest.allow());
  await expect.poll(() => page.evaluate(() => (window as any).micTest.starts)).toBe(1);
  await page.getByRole('button', { name: 'Stop Talk', exact: true }).click();
  await expect(page.getByRole('region', { name: 'Talk', exact: true })).toHaveCount(0);
  await expect(page.locator('.composer textarea')).toBeFocused();
  expect(await page.evaluate(() => (window as any).micTest.requests)).toBe(0);
});

test('one primary composer action follows the draft without starting capture', async ({ page }, info) => {
  await microphoneFixture(page);
  const editor = page.locator('.composer textarea');
  await expect(page.getByRole('button', { name: 'Talk', exact: true })).toBeVisible();
  await expect(page.locator('.composer-submit')).toHaveCount(0);
  await page.screenshot({ path: info.outputPath('composer-voice-idle.png') });
  await editor.fill('Tell me a story');
  await expect(page.getByRole('button', { name: 'Send', exact: true })).toBeEnabled();
  await expect(page.getByRole('button', { name: 'Talk', exact: true })).toHaveCount(0);
  await expect(editor).toBeFocused();
  await page.screenshot({ path: info.outputPath('composer-send-ready.png') });
  await editor.fill('  ');
  await expect(page.getByRole('button', { name: 'Talk', exact: true })).toBeVisible();
  expect(await page.evaluate(() => (window as any).micTest.permissions)).toBe(0);
});

test('Stop recording remains usable while a text response is generating', async ({ page }) => {
  await microphoneFixture(page);
  await page.locator('.composer textarea').fill('typed request');
  await page.getByRole('button', { name: 'Use microphone', exact: true }).click();
  await expect.poll(() => page.evaluate(() => (window as any).micTest.permissions)).toBe(1);
  await page.evaluate(() => (window as any).micTest.allow());
  await expect.poll(() => page.evaluate(() => (window as any).micTest.starts)).toBe(1);
  await page.locator('.composer-actions > button').click();
  await expect(page.locator('.composer-actions > button')).toHaveAccessibleName('Stop');
  await expect(page.getByRole('button', { name: 'Stop recording', exact: true })).toBeEnabled();
  await page.getByRole('button', { name: 'Stop recording', exact: true }).click();
  await expect.poll(() => page.evaluate(() => (window as any).micTest.stops)).toBeGreaterThan(0);
});

test('speech selection stays pinned across chunks when preferences change', async ({ page }, info) => {
  await microphoneFixture(page);
  await openVoiceSetup(page);
  await chooseModel(page, 'Speech model', 'tts-a@r1');
  await page.getByRole('combobox', { name: 'Voice', exact: true }).selectOption('0');
  await page.screenshot({ path: info.outputPath('voice-settings.png'), fullPage: true });
  await page.evaluate(()=>{location.hash='#/chat';});
  await openVoicePreferences(page);
  await page.getByText('Speak responses', { exact: true }).click();
  await openVoicePreferences(page);
  await expect(page.getByRole('checkbox', { name: 'Speak responses' })).toBeChecked();
  await page.locator('.composer textarea').fill('speak');
  await page.getByRole('button',{name:'Send',exact:true}).click();
  await expect.poll(() => page.evaluate(() => typeof (window as any).emitText)).toBe('function');
  await page.evaluate(() => (window as any).emitText('First sentence. Tail'));
  await expect.poll(() => page.evaluate(() => (window as any).speechRequests.length)).toBe(1);
  // A preference sync must not change the identity pinned to active playback.
  await page.evaluate(()=>{const key=Object.keys(localStorage).find(key=>key.includes(':voice-preferences:'))!;const value=JSON.stringify({...JSON.parse(localStorage.getItem(key)!),tts:'tts-b@r2'});localStorage.setItem(key,value);window.dispatchEvent(new StorageEvent('storage',{key,newValue:value}));});
  await page.evaluate(() => (window as any).finishSpeech(false));
  await expect.poll(() => page.evaluate(() => Boolean((window as any).player?.onended))).toBe(true);
  await page.evaluate(() => { (window as any).player.onended(); (window as any).finishText(); });
  await expect.poll(() => page.evaluate(() => (window as any).speechRequests.length)).toBe(2);
  expect(await page.evaluate(() => (window as any).speechRequests.map((r: any) => [r.model, r.voice]))).toEqual([['tts-a@r1', '0'], ['tts-a@r1', '0']]);
});

test('a removed explicit speech selection never falls back or opens the microphone', async ({ page }) => {
  await microphoneFixture(page);
  await openVoiceSetup(page);
  await chooseModel(page, 'Recognition model', 'asr-b@r2');
  await chooseModel(page, 'Speech model', 'tts-b@r2');
  await page.evaluate(()=>{location.hash='#/chat';});
  await page.route('**/v1/audio/status', route => route.fulfill({ json: { asr: { available: true }, tts: { available: true }, profiles: [] } }));
  await page.getByRole('button', { name: 'Use microphone', exact: true }).click();
  await expect(page.locator('.composer .voice-error')).toContainText('no longer installed');
  expect(await page.evaluate(() => (window as any).micTest.permissions)).toBe(0);
  await page.getByRole('button', { name: 'Read aloud', exact: true }).click();
  await expect(page.locator('.message .voice-error')).toContainText('no longer installed');
  expect(await page.evaluate(() => (window as any).speechRequests.length)).toBe(0);
});

test('voice settings remain visible and keyboard reachable on narrow light and dark layouts', async ({ page }, info) => {
  await microphoneFixture(page);
  await page.setViewportSize({ width: 390, height: 844 });
  for (const theme of ['light', 'dark']) {
    await page.evaluate(theme => localStorage.setItem('offgrid.theme', theme), theme);
    await page.goto('/ui/#/chat');
    await openVoiceSetup(page);
    const panel = page.locator('.settings-group:not([hidden])');
    await expect(panel).toBeVisible();
    // Readiness temporarily disables selectors while installed profiles load.
    await expect(page.getByRole('button', { name: 'Recognition model', exact: true })).toContainText('Recognition A');
    await expect(page.getByLabel('Recognition model', { exact: true })).toBeEnabled();
    await page.getByLabel('Recognition model', { exact: true }).focus();
    await expect(page.getByLabel('Recognition model', { exact: true })).toBeFocused();
    const box = await panel.boundingBox();
    expect(box!.x).toBeGreaterThanOrEqual(0);
    expect(box!.x + box!.width).toBeLessThanOrEqual(390);
    expect(box!.y).toBeGreaterThanOrEqual(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.screenshot({ path: info.outputPath(`voice-${theme}-mobile.png`), fullPage: true });
  }
});

test('voice utility remains bounded after resizing to a short viewport', async ({ page }) => {
  await microphoneFixture(page);
  await page.setViewportSize({ width: 320, height: 480 });
  const trigger = page.getByRole('button', { name: 'Response settings', exact: true });
  await trigger.click();
  const panel = page.getByRole('region', { name: 'Response settings', exact: true });
  await expect(panel).toBeVisible();
  await expect.poll(async () => {
    const box = await panel.boundingBox();
    return !!box && box.x >= 0 && box.x + box.width <= 320 && box.y >= 0 && box.y + box.height <= 480;
  }).toBe(true);
  await panel.getByRole('link', { name: 'Voice settings' }).focus();
  await expect(panel.getByRole('link', { name: 'Voice settings' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(panel).toBeHidden();
  await expect(trigger).toBeFocused();
});

test('leaving voice settings cancels metadata and prevents stale replacement on return', async ({ page }) => {
  await fixture(page);
  await page.evaluate(() => {
    const original = window.fetch.bind(window);
    const pending = (window as any).metadata = { replies: [] as { signal: AbortSignal; reply: (name: string) => void }[] };
    window.fetch = (input, init) => {
      if (!String(input).endsWith('/v1/audio/status')) return original(input, init);
      // Deliberately allow a late response after abort to exercise the stale guard.
      return new Promise(resolve => pending.replies.push({ signal: init!.signal!, reply: (name: string) => resolve(new Response(JSON.stringify({ profiles: [
        { id: name, revision: 'r1', name, available: true, capabilities: ['transcription'] },
      ] }), { headers: { 'Content-Type': 'application/json' } })) }));
    };
  });
  await page.evaluate(()=>{location.hash='#/settings/voice';});
  // Development StrictMode mounts effects twice; assert the live operation,
  // not the total number of correctly cancelled development-only requests.
  await expect.poll(() => page.evaluate(() => (window as any).metadata.replies.filter((item: any) => !item.signal.aborted).length)).toBe(1);
  await page.evaluate(()=>{location.hash='#/chat';});
  await expect.poll(() => page.evaluate(() => (window as any).metadata.replies.every((item: any) => item.signal.aborted))).toBe(true);
  await page.evaluate(()=>{location.hash='#/settings/voice';});
  await expect.poll(() => page.evaluate(() => (window as any).metadata.replies.filter((item: any) => !item.signal.aborted).length)).toBe(1);
  await page.evaluate(() => (window as any).metadata.replies.find((item: any) => !item.signal.aborted).reply('Current profile'));
  await expect(page.getByLabel('Recognition model', { exact: true })).toContainText('Current profile');
  await page.evaluate(() => (window as any).metadata.replies.filter((item: any) => item.signal.aborted).forEach((item: any) => item.reply('Stale profile')));
  await expect(page.getByLabel('Recognition model', { exact: true })).not.toContainText('Stale profile');
});

for (const surface of ['chat', 'agents']) {
  test(`${surface} voice settings dismiss outside and with Escape, retaining selections`, async ({ page }, info) => {
    await microphoneFixture(page);
    if (surface === 'agents') {
      await installChatJob(page,{workspace:'voice-agent',model:'model',snapshot:()=>({}),submit:()=>{throw Error('Voice preferences must not submit work');}});
      await page.route('**/api/v2/jobs*', route => route.fulfill({ json: [] }));
      await page.route('**/v1/agents/tasks', route => route.fulfill({ json: [] }));
      await page.route('**/v1/agents/tools', route => route.fulfill({ json: { tools: [], enabled_count: 0 } }));
      await page.route('**/v1/agents/mcp', route => route.fulfill({ json: { servers: [] } }));
      await openAgentChat(page);
    }
    const button = page.getByRole('button', { name: 'Response settings', exact: true });
    const panel = page.getByRole('region', { name: 'Response settings', exact: true });
    const editor = page.locator('.composer textarea');
    const outside = page.locator('.topbar h1');
    await expect(panel).toBeHidden();
    await button.click();
    await expect(button).toHaveAttribute('aria-expanded', 'true');
    await expect(panel.getByRole('link',{name:'Voice settings',exact:true})).toHaveAttribute('href','#/settings/voice');
    await expect(panel).toBeVisible();
    await outside.click();
    await expect(panel).toBeHidden();
    await expect(button).toHaveAttribute('aria-expanded', 'false');
    if (surface === 'chat') { await editor.click(); await expect(editor).toBeFocused(); }
    await button.click();
    await expect(page.getByRole('button', { name: 'Recognition model', exact: true })).toHaveCount(0);
    await panel.getByRole('link',{name:'Voice settings',exact:true}).focus();
    await page.keyboard.press('Escape');
    await expect(panel).toBeHidden();
    await expect(button).toBeFocused();
    await button.press('Enter');
    await expect(panel).toBeVisible();
    await button.click();
    await expect(panel).toBeHidden();
    if (surface === 'chat') {
      await expect(page.locator('.composer').getByRole('button', { name: 'Response settings', exact: true })).toBeVisible();
      await openVoicePreferences(page);
      await expect(page.locator('.composer').getByRole('checkbox', { name: 'Speak responses' })).toBeVisible();
    }
    await page.screenshot({ path: info.outputPath(`${surface}-voice-controls.png`), fullPage: true });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.evaluate(() => document.documentElement.dir = 'rtl');
    await openVoicePreferences(page);
    const box = await panel.boundingBox();
    expect(box!.x).toBeGreaterThanOrEqual(0);
    expect(box!.x + box!.width).toBeLessThanOrEqual(390);
    expect(box!.y).toBeGreaterThanOrEqual(0);
    await page.screenshot({ path: info.outputPath(`${surface}-voice-rtl.png`), fullPage: true });
    // On narrow layouts the panel legitimately overlays the editor. Use the
    // exposed header as the outside target, rather than clicking through it.
    await page.locator('.topbar h1').click();
    await expect(panel).toBeHidden();
    await expect(page.getByRole('alert')).toHaveCount(0);
  });
}
async function openVoicePreferences(page: import('@playwright/test').Page) {
  const trigger = page.getByRole('button', { name: 'Response settings', exact: true });
  if (await trigger.getAttribute('aria-expanded') !== 'true') await trigger.click();
}

async function openVoiceSetup(page: Page) {
 await openVoicePreferences(page);
 const link=page.getByRole('region',{name:'Response settings',exact:true}).getByRole('link',{name:'Voice settings',exact:true});
 await link.focus();await page.keyboard.press('Enter');
 await expect(page.locator('#voice-settings-title')).toBeVisible();
}

for(const locale of ['en','ar','zh-Hans'] as const) for(const theme of ['light','dark'] as const) test(`focused voice surface ${locale} ${theme}`,async({page})=>{
 await microphoneFixture(page);await syncPreferences(page,{locale,theme});
 await page.setViewportSize({width:720,height:740});
 const copy=talkText(locale);
 await page.getByRole('button',{name:copy.start,exact:true}).click();
 const panel=page.getByRole('region',{name:copy.start,exact:true});
 await expect(panel).toBeVisible();
 await expect.poll(()=>page.evaluate(()=>(window as any).micTest.permissions)).toBe(1);
 await page.evaluate(()=>(window as any).micTest.allow());
 await expect(panel.locator('.talk-surface-copy [role=status]')).toHaveText(copy.listening);
 await expect(panel).not.toHaveCSS('app-region','drag');
 await expect(panel.getByRole('button',{name:copy.stop,exact:true})).toBeVisible();
 await expect(panel).toHaveCSS('opacity','1');
 await expect(page.locator('.app-shell')).toBeHidden();
 expect(await page.locator('.app-shell').evaluate(el=>(el as HTMLElement).inert)).toBe(true);
 await expect(page.locator('.composer textarea')).toBeHidden();
 await expect(page.locator('dialog:modal')).toHaveCount(0);
 const dir=resolve('../../build/ui-craft/desktop-agent');mkdirSync(dir,{recursive:true});
 await page.screenshot({path:resolve(dir,`voice-${locale}-${theme}.png`)});
 await page.setViewportSize({width:320,height:400});
 await expect(panel.getByRole('button',{name:copy.stop,exact:true})).toBeInViewport();
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
 await page.emulateMedia({reducedMotion:'reduce'});
 await expect(panel.locator('.voice-core')).toHaveCSS('animation-name','none');
 await page.keyboard.press('Escape');
 await expect(panel).toHaveCount(0);
 await expect(page.locator('.app-shell')).toBeVisible();
 expect(await page.locator('.app-shell').evaluate(el=>(el as HTMLElement).inert)).toBe(false);
 await expect(page.locator('.composer textarea')).toBeVisible();
 await expect(page.locator('.message.assistant').first()).toContainText('Hello. This is a saved response.');
 expect(await page.evaluate(()=>(window as any).micTest.requests)).toBe(0);
});

for(const theme of ['light','dark'] as const) test(`compact voice uses one surface and bounded motion ${theme}`,async({page})=>{
 await page.addInitScript(()=>{
  const state={mode:'compact',shortcut:'',registered:false};
  Object.assign(window,{electron:{isDesktop:true,getSystemTheme:async()=>'light',onThemeChange:()=>()=>{},getCommandWindow:async()=>state,onCommandWindow:()=>()=>{},setCommandLayout:async()=>state}});
 });
 await microphoneFixture(page);await syncPreferences(page,{locale:'en',theme});
 await page.setViewportSize({width:420,height:540});
 await page.getByRole('button',{name:'Talk',exact:true}).click();
 const panel=page.locator('.talk-surface');await expect(panel).toBeVisible();
 await expect.poll(() => page.evaluate(() => (window as any).micTest.permissions)).toBe(1);
 await page.evaluate(()=>(window as any).micTest.allow());
 await expect(panel.locator('.talk-surface-copy [role=status]')).toHaveText('Listening');
 await expect(panel).toHaveCSS('opacity','1');
 const box=await panel.boundingBox();expect(box!.x).toBe(0);expect(box!.y).toBe(0);expect(box!.height).toBe(540);
 await expect(panel).toHaveCSS('border-top-width','0px');await expect(panel).toHaveCSS('outline-style','none');
 await expect(panel).toHaveCSS('app-region','drag');
 for(const control of await panel.getByRole('button').all())await expect(control).toHaveCSS('app-region','no-drag');
 await expect(panel.getByRole('button',{name:'Stop Talk',exact:true})).toBeInViewport();
 await expect(page.locator('.app-shell')).toBeHidden();
 await expect(page.locator('dialog:modal')).toHaveCount(0);
 const dir=resolve('../../build/ui-craft/quick-access-repair');mkdirSync(dir,{recursive:true});
 await page.screenshot({path:resolve(dir,`voice-${theme}.png`)});
 // Isolated visual fixture for motion inspection; no model result is implied.
 await panel.locator('.talk-visual').evaluate(el=>el.setAttribute('data-state','thinking'));
 await expect(panel.locator('.voice-core')).toHaveCSS('animation-name','voice-breathe');
 for(const time of [0,2500]) {
  await panel.evaluate((el,time)=>el.getAnimations({subtree:true}).forEach(animation=>{animation.pause();animation.currentTime=time;}),time);
  await page.screenshot({path:resolve(dir,`voice-${theme}-motion-${time}.png`)});
 }
 await page.emulateMedia({reducedMotion:'reduce'});
 await expect(panel.locator('.voice-core')).toHaveCSS('animation-name','none');
 await panel.getByRole('button',{name:'Stop Talk',exact:true}).click();await expect(panel).toHaveCount(0);
 await expect(page.locator('.app-shell')).toBeVisible();
 await expect(page.locator('.composer textarea')).toBeVisible();
 expect(await page.evaluate(()=>(window as any).micTest.requests)).toBe(0);
});

for (const theme of ['light', 'dark'] as const) test(`capture documentation full workspace voice ${theme}`, async ({ page }) => {
 test.skip(!process.env.OFFGRID_DOC_CAPTURES, 'Set OFFGRID_DOC_CAPTURES=1 to refresh documentation images.');
 await page.setViewportSize({ width: 1440, height: 900 });
 await microphoneFixture(page);
 await syncPreferences(page, { locale: 'en', theme });
 await page.getByRole('button', { name: 'Talk', exact: true }).click();
 const panel = page.locator('.talk-surface');
 await expect.poll(() => page.evaluate(() => (window as any).micTest.permissions)).toBe(1);
 await page.evaluate(() => (window as any).micTest.allow());
 await expect(panel.locator('.talk-surface-copy [role=status]')).toHaveText('Listening');
 await expect(panel).toHaveCSS('opacity', '1');
 await expect(page.locator('.app-shell')).toBeHidden();
 await expect(page.locator('dialog:modal')).toHaveCount(0);
 await page.evaluate(() => document.fonts.ready);
 const output = resolve('../../build/documentation-captures');
 mkdirSync(output, { recursive: true });
 await page.screenshot({ path: resolve(output, `voice-listening-${theme}.png`), animations: 'disabled' });
 await page.keyboard.press('Escape');
 await expect(panel).toHaveCount(0);
 await expect(page.locator('.composer textarea')).toBeVisible();
 expect(await page.evaluate(() => (window as any).micTest.requests)).toBe(0);
});

test('hiding the desktop during microphone consent releases late tracks without reopening Talk',async({page})=>{
 await microphoneFixture(page);
 await page.getByRole('button',{name:'Talk',exact:true}).click();
 await expect.poll(()=>page.evaluate(()=>(window as any).micTest.permissions)).toBe(1);
 await page.evaluate(()=>window.dispatchEvent(new Event('offgrid-desktop-dismiss')));
 await expect(page.locator('.talk-surface')).toHaveCount(0);
 await page.evaluate(()=>(window as any).micTest.allow());
 await expect.poll(()=>page.evaluate(()=>(window as any).micTest.stops)).toBeGreaterThan(0);
 expect(await page.evaluate(()=>(window as any).micTest.starts)).toBe(0);
 expect(await page.evaluate(()=>(window as any).micTest.requests)).toBe(0);
 await expect(page.getByRole('button',{name:'Talk',exact:true})).toBeVisible();
});


test('silence produces no message and keeps the composer available', async ({page}) => {
  await microphoneFixture(page);
  const editor=page.locator('.composer textarea');
  await editor.fill('Keep my words');
  await page.getByRole('button',{name:'Use microphone',exact:true}).click();
  await expect.poll(()=>page.evaluate(()=>(window as any).micTest.permissions)).toBe(1);
  await page.evaluate(()=>(window as any).micTest.allow());
  await page.getByRole('button',{name:'Stop recording',exact:true}).click();
  await expect.poll(()=>page.evaluate(()=>(window as any).micTest.requests)).toBe(1);
  await page.evaluate(()=>(window as any).micTest.finish(''));
  await expect(page.getByRole('button',{name:'Use microphone',exact:true})).toBeEnabled();
  await expect(page.locator('.composer-voice-recovery, .voice-error')).toHaveCount(0);
  await expect(page.locator('.message-user')).toHaveCount(0);
  await expect(editor).toHaveValue('Keep my words');
});

test('manual microphone recovery selects a device and preserves the editable draft', async ({page}) => {
  await microphoneFixture(page);
  await page.evaluate(() => {
    const media = navigator.mediaDevices, original = media.getUserMedia.bind(media);
    media.enumerateDevices = async () => [{kind:'audioinput', deviceId:'headset', label:'Test headset'}] as MediaDeviceInfo[];
    media.getUserMedia = constraints => {(window as any).micTest.constraints = constraints; return original(constraints);};
  });
  const editor = page.locator('.composer textarea');
  await editor.fill('Keep my draft');
  await page.getByRole('button', {name:'Use microphone', exact:true}).click();
  await expect.poll(() => page.evaluate(() => (window as any).micTest.permissions)).toBe(1);
  await page.evaluate(() => (window as any).micTest.allow());
  await page.getByRole('button', {name:'Stop recording', exact:true}).click();
  await expect.poll(() => page.evaluate(() => (window as any).micTest.requests)).toBe(1);
  await page.evaluate(() => (window as any).micTest.disconnect());
  await page.getByRole('combobox', {name:'Microphone', exact:true}).selectOption('headset');
  await page.getByRole('button', {name:'Use microphone', exact:true}).click();
  await expect.poll(() => page.evaluate(() => (window as any).micTest.permissions)).toBe(2);
  expect(await page.evaluate(() => (window as any).micTest.constraints.audio.deviceId)).toEqual({exact:'headset'});
  await page.evaluate(() => (window as any).micTest.allow());
  await page.getByRole('button', {name:'Stop recording', exact:true}).click();
  await expect.poll(() => page.evaluate(() => (window as any).micTest.requests)).toBe(2);
  await page.evaluate(() => (window as any).micTest.finish('recognized speech'));
  await expect(editor).toHaveValue('Keep my draft recognized speech');
  await page.evaluate(() => {location.hash = '#/models';});
  await expect(editor).toHaveCount(0);
  await page.evaluate(() => {
    const original = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
    navigator.mediaDevices.getUserMedia = constraints => {
      if ((constraints?.audio as MediaTrackConstraints)?.deviceId) return Promise.reject(new DOMException('Selected microphone disconnected', 'NotFoundError'));
      return original(constraints);
    };
    location.hash = '#/chat';
  });
  await page.getByRole('button', {name:'Use microphone', exact:true}).click();
  await page.getByRole('combobox', {name:'Microphone', exact:true}).selectOption('');
  await page.getByRole('button', {name:'Use microphone', exact:true}).click();
  await expect.poll(() => page.evaluate(() => (window as any).micTest.permissions)).toBe(3);
  expect(await page.evaluate(() => (window as any).micTest.constraints.audio.deviceId)).toBeUndefined();
  await page.getByRole('button', {name:'Cancel microphone setup', exact:true}).click();
  await page.evaluate(() => (window as any).micTest.allow());
});

test('disconnected manual microphone cancels recording without sending partial audio', async ({page}) => {
  await microphoneFixture(page);
  await page.evaluate(() => {
    const original = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
    navigator.mediaDevices.getUserMedia = async constraints => {
      const stream = await original(constraints), track = Object.assign(new EventTarget(), stream.getTracks()[0], {readyState:'live'});
      (window as any).micTest.track = track;
      return {getTracks:() => [track]} as unknown as MediaStream;
    };
  });
  await page.locator('.composer textarea').fill('Keep this');
  await page.getByRole('button', {name:'Use microphone', exact:true}).click();
  await expect.poll(() => page.evaluate(() => (window as any).micTest.permissions)).toBe(1);
  await page.evaluate(() => (window as any).micTest.allow());
  await expect(page.getByRole('button', {name:'Stop recording', exact:true})).toBeVisible();
  await page.evaluate(() => (window as any).micTest.track.dispatchEvent(new Event('ended')));
  await expect(page.getByText('The microphone disconnected. Choose a microphone and try again. Your draft is unchanged.', {exact:true})).toBeVisible();
  await expect(page.locator('.composer textarea')).toHaveValue('Keep this');
  expect(await page.evaluate(() => (window as any).micTest.requests)).toBe(0);
  expect(await page.evaluate(() => (window as any).micTest.stops)).toBeGreaterThan(0);
});


test('changing language during microphone permission keeps one request and localizes its failure', async ({page}) => {
  await microphoneFixture(page);
  await page.evaluate(()=>Object.defineProperty(navigator,'mediaDevices',{configurable:true,value:{getUserMedia:()=>{
    (window as any).micTest.permissions++;
    return new Promise((_resolve,reject)=>{(window as any).micTest.deny=()=>reject(new DOMException('denied','NotAllowedError'));});
  }}}));
  await page.getByRole('button',{name:'Use microphone',exact:true}).click();
  await expect.poll(()=>page.evaluate(()=>(window as any).micTest.permissions)).toBe(1);
  await syncPreferences(page,{locale:'ar'});
  await page.evaluate(()=>(window as any).micTest.deny());
  await expect(page.getByText(voiceText('ar').permission,{exact:true})).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('dir','rtl');
  expect(await page.evaluate(()=>(window as any).micTest.permissions)).toBe(1);
});


test('Talk survives three replies, shows one transcription status and recovers from silence without model setup', async ({ page }) => {
  await microphoneFixture(page);
  await page.getByRole('button', { name: 'Talk', exact: true }).click();
  for (let turn = 1; turn <= 3; turn++) {
    await expect.poll(() => page.evaluate(() => (window as any).micTest.permissions)).toBe(turn);
    await page.evaluate(() => (window as any).micTest.allow());
    await expect.poll(() => page.evaluate(() => (window as any).micTest.starts)).toBe(turn);
    await page.getByRole('button', { name: 'Stop recording', exact: true }).click();
    await expect.poll(() => page.evaluate(() => (window as any).micTest.requests)).toBe(turn);
    await expect(page.locator('.talk-surface-copy [role=status]')).toHaveText('Transcribing');
    await expect(page.locator('.talk-surface [role=status]:visible')).toHaveCount(1);
    await page.evaluate(() => { (window as any).emitText = null; (window as any).micTest.finish(); });
    await expect.poll(() => page.evaluate(() => typeof (window as any).emitText)).toBe('function');
    await page.evaluate(() => { (window as any).emitText('Hello again.'); (window as any).finishText(); });
    await expect.poll(() => page.evaluate(() => (window as any).speechRequests.length)).toBe(turn);
    await page.evaluate(() => (window as any).finishSpeech(false));
    await expect.poll(() => page.evaluate(() => Boolean((window as any).player?.onended))).toBe(true);
    await page.evaluate(() => (window as any).player.onended());
  }
  await expect.poll(() => page.evaluate(() => (window as any).micTest.permissions)).toBe(4);
  await page.evaluate(() => (window as any).micTest.allow());
  await page.getByRole('button', { name: 'Stop recording', exact: true }).click();
  await expect.poll(() => page.evaluate(() => (window as any).micTest.requests)).toBe(4);
  await page.evaluate(() => (window as any).micTest.finish(''));
  await expect.poll(() => page.evaluate(() => (window as any).micTest.permissions)).toBe(5);
  await expect(page.locator('.chat-speech-controls a[href="#/models"]')).toHaveCount(0);
  await expect(page.locator('.composer textarea')).toHaveValue('');
  expect(await page.evaluate(() => (window as any).speechRequests.length)).toBe(3);
  await expect(page.locator('.chat-speech-controls [role=alert]')).toHaveCount(0);
  await page.getByRole('button', { name: 'Stop Talk', exact: true }).click();
});

test('Talk keeps listening through repeated empty transcripts, then Stop releases the microphone', async ({ page }) => {
  await microphoneFixture(page);
  await page.getByRole('button', { name: 'Talk', exact: true }).click();
  for (let cycle = 1; cycle <= 3; cycle++) {
    await expect.poll(() => page.evaluate(() => (window as any).micTest.permissions)).toBe(cycle);
    await page.evaluate(() => (window as any).micTest.allow());
    await page.getByRole('button', { name: 'Stop recording', exact: true }).click();
    await expect.poll(() => page.evaluate(() => (window as any).micTest.requests)).toBe(cycle);
    await page.evaluate(() => (window as any).micTest.finish(''));
    await expect(page.locator('.chat-speech-controls [role=alert]')).toHaveCount(0);
  }
  await expect.poll(() => page.evaluate(() => (window as any).micTest.permissions)).toBe(4);
  await page.evaluate(() => (window as any).micTest.allow());
  await expect.poll(() => page.evaluate(() => (window as any).micTest.starts)).toBe(4);
  await page.getByRole('button', { name: 'Stop Talk', exact: true }).click();
  await page.waitForTimeout(1000);
  expect(await page.evaluate(() => (window as any).micTest.permissions)).toBe(4);
  expect(await page.evaluate(() => (window as any).micTest.stops)).toBeGreaterThanOrEqual(4);
  expect(await page.evaluate(() => (window as any).speechRequests.length)).toBe(0);
  await expect(page.locator('.message.user')).toHaveCount(0);
});

test('Stop during the silence re-arm delay prevents another microphone request', async ({ page }) => {
  await microphoneFixture(page);
  await page.getByRole('button', { name: 'Talk', exact: true }).click();
  await expect.poll(() => page.evaluate(() => (window as any).micTest.permissions)).toBe(1);
  await page.evaluate(() => (window as any).micTest.allow());
  await page.getByRole('button', { name: 'Stop recording', exact: true }).click();
  await expect.poll(() => page.evaluate(() => (window as any).micTest.requests)).toBe(1);
  await page.evaluate(() => (window as any).micTest.finish(''));
  await expect(page.locator('.voice-input-control[data-capture-phase="idle"]')).toHaveCount(1);
  await page.getByRole('button', { name: 'Stop Talk', exact: true }).click();
  await page.waitForTimeout(1000);
  expect(await page.evaluate(() => (window as any).micTest.permissions)).toBe(1);
  await expect(page.getByRole('button', { name: 'Talk', exact: true })).toBeVisible();
});

test('leaving Chat during silence recovery cancels re-arming and does not reopen Talk on return', async ({ page }) => {
  await microphoneFixture(page);
  await page.getByRole('button', { name: 'Talk', exact: true }).click();
  await expect.poll(() => page.evaluate(() => (window as any).micTest.permissions)).toBe(1);
  await page.evaluate(() => (window as any).micTest.allow());
  await page.getByRole('button', { name: 'Stop recording', exact: true }).click();
  await expect.poll(() => page.evaluate(() => (window as any).micTest.requests)).toBe(1);
  await page.evaluate(() => (window as any).micTest.finish(''));
  await expect(page.locator('.voice-input-control[data-capture-phase="idle"]')).toHaveCount(1);
  await page.evaluate(() => { window.location.hash = '#/models'; });
  await expect(page.locator('.composer')).toHaveCount(0);
  await page.waitForTimeout(1000);
  await page.evaluate(() => { window.location.hash = '#/chat'; });
  await expect(page.getByRole('button', { name: 'Talk', exact: true })).toBeVisible();
  expect(await page.evaluate(() => (window as any).micTest.permissions)).toBe(1);
});

test('a real transcription disconnect still pauses Talk without retrying or sending', async ({ page }) => {
  await microphoneFixture(page);
  await page.getByRole('button', { name: 'Talk', exact: true }).click();
  await expect.poll(() => page.evaluate(() => (window as any).micTest.permissions)).toBe(1);
  await page.evaluate(() => (window as any).micTest.allow());
  await page.getByRole('button', { name: 'Stop recording', exact: true }).click();
  await expect.poll(() => page.evaluate(() => (window as any).micTest.requests)).toBe(1);
  await page.evaluate(() => (window as any).micTest.disconnect());
  await expect(page.getByRole('button', { name: /^(Retry|Try again)$/, exact: true })).toBeVisible();
  await page.waitForTimeout(1000);
  expect(await page.evaluate(() => (window as any).micTest.permissions)).toBe(1);
  expect(await page.evaluate(() => (window as any).micTest.requests)).toBe(1);
  expect(await page.evaluate(() => (window as any).micTest.stops)).toBeGreaterThan(0);
  await expect(page.locator('.message.user')).toHaveCount(0);
});

for(const theme of ['light','dark'] as const) test('listening moves without synthetic audio and follows theme '+theme,async({page})=>{
 await microphoneFixture(page);await syncPreferences(page,{locale:'en',theme});await page.setViewportSize({width:420,height:540});
 await page.getByRole('button',{name:'Talk',exact:true}).click();await expect.poll(()=>page.evaluate(()=>(window as any).micTest.permissions)).toBe(1);await page.evaluate(()=>(window as any).micTest.allow());
 const visual=page.locator('.talk-visual'),core=page.locator('.voice-core');await expect(visual).toHaveAttribute('data-state','listening');
 await expect(core).toHaveCSS('animation-name','voice-breathe');
 const out=resolve('../../build/ui-craft/control-refinement');mkdirSync(out,{recursive:true});
 const before=await core.evaluate(el=>{const a=el.getAnimations()[0];a.pause();a.currentTime=0;return getComputedStyle(el).transform;});
 await page.screenshot({path:resolve(out,'orb-'+theme+'-0.png')});
 const after=await core.evaluate(el=>{el.getAnimations()[0].currentTime=2400;return getComputedStyle(el).transform;});expect(after).not.toBe(before);
 await page.screenshot({path:resolve(out,'orb-'+theme+'-2400.png')});
 const original=await core.evaluate(el=>getComputedStyle(el).backgroundImage);
 await page.evaluate(()=>document.documentElement.style.setProperty('--accent','#815ac0'));
 expect(await core.evaluate(el=>getComputedStyle(el).backgroundImage)).not.toBe(original);
 await page.screenshot({path:resolve(out,'orb-'+theme+'-violet.png')});
 await page.evaluate(()=>document.documentElement.dataset.reduceMotion='true');await expect(core).toHaveCSS('animation-name','none');
 await visual.evaluate(el=>(el as HTMLElement).style.setProperty('--voice-energy','1'));await expect(visual).toHaveCSS('transform','none');
 await page.evaluate(()=>document.documentElement.dataset.reduceMotion='false');await expect(core).toHaveCSS('animation-name','voice-breathe');
 await page.emulateMedia({reducedMotion:'reduce'});await expect(core).toHaveCSS('animation-name','none');
 await page.keyboard.press('Escape');expect(await page.evaluate(()=>(window as any).micTest.requests)).toBe(0);
});

for (const preference of ['motion','system-reduced','app-reduced'] as const) test(`quick text and voice wait for native geometry and preserve work: ${preference}`,async({page})=>{
 await page.addInitScript(()=>{
  const state={mode:'compact',shortcut:'',registered:false};
  (window as any).layoutRequests=[];
  Object.assign(window,{electron:{isDesktop:true,getSystemTheme:async()=>'light',onThemeChange:()=>()=>{},getCommandWindow:async()=>state,onCommandWindow:()=>()=>{},
   setCommandLayout:async(layout:string,motion:unknown)=>{
    (window as any).layoutRequests.push({layout,motion});
    if ((window as any).holdLayout) await new Promise(resolve=>{(window as any).finishLayout=resolve;});
    return state;
   }
  }});
 });
 await microphoneFixture(page);await page.setViewportSize({width:680,height:480});
 if(preference==='system-reduced')await page.emulateMedia({reducedMotion:'reduce'});
 if(preference==='app-reduced')await page.evaluate(()=>{document.documentElement.dataset.reduceMotion='true';});
 const content=await page.locator('.message-body').allTextContents();
 await page.evaluate(()=>{(window as any).holdLayout=true;});
 await page.getByRole('button',{name:'Talk',exact:true}).click();
 await expect(page.locator('html')).toHaveAttribute('data-window-transition','resizing');
 const surface=page.locator('.talk-surface');
 await expect(surface).toHaveCSS('opacity','0');
 await expect(page.locator('.app-shell')).toBeHidden();
 expect(await page.evaluate(()=>(window as any).layoutRequests.at(-1))).toEqual({layout:'voice',motion:{prepared:true,reduceMotion:preference!=='motion'}});
 await page.setViewportSize({width:420,height:540});
 await page.evaluate(()=>{(window as any).finishLayout();(window as any).micTest.allow();});
 await expect(page.locator('html')).not.toHaveAttribute('data-window-transition',/./);
 await expect(surface).toHaveCSS('opacity','1');
 await expect(surface.getByRole('button',{name:'Stop Talk',exact:true})).toBeInViewport();
 await expect(surface.locator('[role=status]').first()).toHaveText('Listening');
 await page.getByRole('button',{name:'Stop Talk',exact:true}).click();
 // Capture stops before native resizing finishes, not after a decorative fade.
 await expect.poll(()=>page.evaluate(()=>(window as any).micTest.stops)).toBeGreaterThan(0);
 await expect(page.locator('html')).toHaveAttribute('data-window-transition','resizing');
 await expect(surface).toHaveCount(0);
 await expect(page.locator('.app-shell')).toHaveCSS('opacity','0');
 await page.setViewportSize({width:680,height:480});
 await page.evaluate(()=>(window as any).finishLayout());
 await expect(page.locator('html')).not.toHaveAttribute('data-window-transition',/./);
 await expect(page.locator('.composer textarea')).toBeInViewport();
 expect(await page.locator('.message-body').allTextContents()).toEqual(content);
 expect(await page.evaluate(()=>(window as any).micTest.requests)).toBe(0);
});
