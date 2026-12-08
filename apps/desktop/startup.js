'use strict';
const byId = id => document.getElementById(id);
const bridge = window.electron;
let actionPending = false;
let preferences = bridge?.presentation;
const game = window.OffGridGame?.mount(document.querySelector('.startup-game'), {
  locale: preferences?.locale,
  onCommit: (moves) => { void bridge?.keepStartupMoves?.(moves)?.catch(()=>{}); }
});
window.addEventListener('pagehide',()=>game?.dispose(),{once:true});
let lastState = { state: 'checking' };
// Keep the first painted state observable even after a fast handshake.
requestAnimationFrame(() => {
  const surface = byId('recovery').hidden ? 'loading' : 'recovery';
  performance.mark('offgrid-startup-first-frame', {detail: surface});
});
const t = key => preferences?.copy?.[key] ?? key;
function applyPresentation(value) {
  preferences = value;
  game?.setLocale(value.locale);
  game?.restore(value.startupMoves);
  document.documentElement.lang = value.locale;
  document.documentElement.dir = value.direction === 'rtl' || value.locale === 'ar' ? 'rtl' : 'ltr';
  document.documentElement.dataset.theme = value.effectiveTheme;
  document.documentElement.dataset.reduceMotion = String(value.appearance?.reduceMotion === true);
  // Reuse the selected app palette even before the service UI is available.
  for (const [name,token] of Object.entries({bg:'surface-0',panel:'surface-1','surface-1':'surface-1','surface-2':'surface-2',accent:'accent','line-strong':'line-strong',text:'text',muted:'muted',line:'line',button:'text','on-button':'surface-1'})) {
    const color=value.palette?.[token];
    if (typeof color==='string' && /^#[0-9a-f]{6}$/i.test(color)) document.documentElement.style.setProperty(`--${name}`,color);
    else document.documentElement.style.removeProperty(`--${name}`);
  }
  for (const node of document.querySelectorAll('[data-copy]')) node.textContent = t(node.dataset.copy);
  document.title = 'OffGrid';
  if (lastState) render(lastState);
}
if (preferences) applyPresentation(preferences);
window.OffGridStartupMotion?.attach(document.querySelector('.startup-progress span'));
if (bridge?.getPresentation) void bridge.getPresentation().then(applyPresentation).catch(() => {});
if (bridge?.onThemeChange && bridge?.getPresentation) {
  const unsubscribe=bridge.onThemeChange(()=>void bridge.getPresentation().then(applyPresentation).catch(()=>{}));
  window.addEventListener('pagehide',unsubscribe,{once:true});
}

function render(state) {
  lastState = state;
  const busy = ['checking', 'starting'].includes(state.state);
  const ready = state.state === 'ready';
  document.documentElement.dataset.startupState = busy || ready || state.autoReconnect ? 'loading' : 'recovery';
  const recoveryKind = state.code === 'bundle_inconsistent' ? 'bundleRepair' : state.state === 'incompatible' ? (state.canOpenBrowser ? 'serviceUpdate' : 'addressConflict') : null;
  document.title = 'OffGrid';
  byId('status-title').textContent = t(({ checking: 'opening', starting: 'opening', ready: 'opening', incompatible: 'incompatible', unavailable: 'unavailable', error: 'attention', offline: 'unavailable' })[state.state] || 'opening');
  byId('status-text').hidden = false;
  byId('status-text').textContent = t(busy || ready ? 'startupOpeningBody' : 'guidance');
  if (recoveryKind) {
    byId('status-title').textContent = t(recoveryKind + 'Title');
    byId('status-text').textContent = t(recoveryKind + 'Body');
  } else if (['unavailable','offline'].includes(state.state)) byId('status-text').textContent = t('unavailableBody');
  if (state.autoReconnect) {
    byId('status-text').hidden = false;
    byId('status-title').textContent = t('reconnecting');
    byId('status-text').textContent = t('reconnectingBody');
  }
  byId('technical-reason').hidden = !state.reason;
  byId('technical-reason').textContent = state.reason || '';
  byId('desktop-version').textContent = state.desktopVersion || '—';
  byId('service-version').textContent = state.version || t(busy ? 'checking' : 'unknown');
  byId('address').textContent = state.url || '—';
  byId('timing').textContent = state.elapsedMs ? `${(state.elapsedMs / 1000).toFixed(1)}s` : '';
  byId('recovery').hidden = busy || ready;
  byId('technical').hidden = busy || ready;
  byId('retry').hidden = recoveryKind === 'bundleRepair';
  byId('repair').hidden = recoveryKind !== 'bundleRepair';
  byId('help').hidden = recoveryKind === 'bundleRepair';
  byId('browser').hidden = !state.canOpenBrowser;
  byId('separate').hidden = Boolean(state.managedByDesktop);
}

async function perform(action) {
  if (actionPending) return;
  actionPending = true;
  byId('action-error').hidden = true;
  for (const button of document.querySelectorAll('button')) button.disabled = true;
  try {
    const state = await action();
    if (state) render(state);
  } catch {
    byId('action-error').textContent = t('actionError');
    byId('action-error').hidden = false;
  } finally {
    actionPending = false;
    for (const button of document.querySelectorAll('button')) button.disabled = false;
  }
}

byId('retry').addEventListener('click', () => void perform(() => bridge.retryStartup()));
byId('local').addEventListener('click', () => void perform(() => bridge.startDesktopWorkspace()));
byId('browser').addEventListener('click', () => void perform(() => bridge.openExistingWorkspace()));
byId('help').addEventListener('click', () => void perform(() => bridge.openStartupHelp()));
byId('repair').addEventListener('click', () => void perform(() => bridge.openStartupHelp()));
if (bridge?.getBackendInfo && bridge?.onStartupState) {
  let receivedUpdate = false;
  const unsubscribe = bridge.onStartupState(state => { receivedUpdate = true; render(state); });
  window.addEventListener('pagehide', unsubscribe, { once: true });
  // Subscribe first; this read is a cached snapshot, not another network probe.
  void bridge.getBackendInfo().then(state => { if (!receivedUpdate) render(state); }).catch(() => {
    if (!receivedUpdate) render({ state: 'error', reason: preferences?.nativeCopy?.bridge || t('actionError') });
  });
} else render({ state: 'error', reason: preferences?.nativeCopy?.bridge || t('actionError') });
