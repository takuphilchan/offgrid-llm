'use strict';

// A presentation of the existing trusted window, never a second renderer or
// executor. Only a bounded shortcut choice crosses IPC; paths/commands do not.
const shortcuts = ['CommandOrControl+Shift+Space', 'Alt+Space', 'CommandOrControl+Alt+Space'];
async function saveShortcut(value, persist, configure) {
  if (value !== '' && !shortcuts.includes(value)) throw Error('invalid_command_shortcut');
  // A failed disk write must leave the active OS binding unchanged. A collision
  // after saving remains an explicit, retryable registration state.
  await persist(value);
  return configure(value);
}
function createCommandWindow({ window, screen, globalShortcut, ready, changed, hideTerminal = () => {}, motion = require('./command-window-motion').createCommandWindowMotion() }) {
  let mode = 'full', previous = null, shortcut = '', registered = false, layout = 'input', lastExpandedBounds = null, owner = null, destinationMode = null;
  let compactBase = null, lastCompactBounds = null, menuBaseHeight = null;
  const forgetCompact = () => { compactBase = null; lastCompactBounds = null; menuBaseHeight = null; };
  const present = (target, destination, update) => {
    destinationMode = destination;
    return motion.run(target, update);
  };
  const sameBounds = (a, b) => a && b && ['x','y','width','height'].every(key => a[key] === b[key]);
  const validWindow = () => {
    const value = window();
    if (!value || value.isDestroyed()) return null;
    if (owner && owner !== value) { motion.cancel(); mode = 'full'; previous = null; lastExpandedBounds = null; layout = 'input'; forgetCompact(); }
    owner = value;
    return value;
  };
  const snapshot = () => { validWindow(); return { mode, shortcut, registered }; };
  const publish = () => { const value = snapshot(); changed(value); return value; };
  const size = area => ({width:Math.min(layout === 'voice' ? 420 : 680,area.width),height:Math.min(layout === 'voice' ? 540 : layout === 'work' ? 480 : 164,area.height)});
  const anchorBounds = target => {
    const current = target.getNormalBounds();
    if (!compactBase) return current;
    if (!lastCompactBounds || motion.active) return compactBase;
    if (menuBaseHeight === null && (current.width !== lastCompactBounds.width || current.height !== lastCompactBounds.height)) return current;
    // Keep the requested rectangle across native DPI rounding. If the user
    // dragged the command window, translate its input rectangle by that move.
    return {...compactBase, x:compactBase.x + current.x - lastCompactBounds.x, y:compactBase.y + current.y - lastCompactBounds.y};
  };
  const fitBounds = (bounds, next, area) => {
    const width = Math.min(next.width, area.width), height = Math.min(next.height, area.height);
    return {width, height,
      x:Math.round(Math.max(area.x, Math.min(bounds.x + (bounds.width - width) / 2, area.x + area.width - width))),
      y:Math.max(area.y, Math.min(bounds.y, area.y + area.height - height))};
  };
  const settleCompact = target => { lastCompactBounds = target.getNormalBounds(); };
  const setLayout = (value, options = {}, menu) => {
    if (!['input','work','voice'].includes(value)) throw Error('invalid_command_layout');
    if (menu !== undefined && (!menu || !Number.isFinite(menu.height) || menu.height <= 0 || Object.keys(menu).some(key => key !== 'height'))) throw Error('invalid_command_menu');
    const target = validWindow();
    const previousLayout = layout, wantsMenu = !!menu && value === 'input';
    layout = value;
    if (!target || mode !== 'compact') return snapshot();
    if (motion.active && destinationMode === 'full') return motion.settled.then(snapshot);
    const hadMenu = menuBaseHeight !== null;
    if (value === previousLayout && !wantsMenu && !hadMenu) return motion.active ? motion.settled.then(snapshot) : snapshot();
    const bounds = anchorBounds(target), area = screen.getDisplayMatching(bounds).workArea;
    compactBase = fitBounds(bounds, previousLayout === value ? bounds : size(area), area);
    lastCompactBounds = null;
    if (wantsMenu) {
      const base = compactBase;
      const current = target.getNormalBounds();
      if (!hadMenu) menuBaseHeight = previousLayout === 'input' && !motion.active ? current.height : base.height;
      motion.cancel();
      const zoom = target.webContents.getZoomFactor?.() || 1;
      // Electron rectangles are device-independent screen pixels. The menu
      // reports CSS pixels; display scaling is already included by Electron.
      const desired = Math.ceil((Math.min(menu.height, 2048) + 16) * zoom);
      const above = base.y - area.y, below = area.y + area.height - base.y - base.height;
      const edge = below >= desired || below >= above ? 'below' : 'above';
      const extra = Math.min(desired, edge === 'below' ? below : above);
      const next = {...base, y:edge === 'above' ? base.y - extra : base.y, height:base.height + extra};
      if (!sameBounds(current, next)) target.setBounds(next);
      settleCompact(target);
      return {...snapshot(), menuPlacement:{edge, reserve:Math.max(0, lastCompactBounds.height - menuBaseHeight) / zoom}};
    }
    menuBaseHeight = null;
    if (hadMenu && value === 'input') {
      motion.cancel();
      target.setBounds(compactBase);
      settleCompact(target);
      return snapshot();
    }
    return motion.run(target, (resize, after) => {
      resize(compactBase);
      after(() => settleCompact(target));
    }, options).then(snapshot);
  };
  const dismiss = () => {
    motion.cancel();
    const target = validWindow();
    if (target && mode === 'compact') {
      target.webContents.send('command-window-dismiss'); target.hide();
      if (menuBaseHeight !== null) setLayout('input');
    }
    return snapshot();
  };
  const expand = () => {
    const target = validWindow();
    if (!target) return snapshot();
    if (mode === 'compact') {
      return present(target, 'full', (resize, after) => {
      mode = 'full'; forgetCompact(); target.setAlwaysOnTop(false);
      target.setResizable(true); target.setMaximizable(true); target.setFullScreenable(true);
      target.setMaximumSize(0, 0);
      const area = screen.getDisplayMatching(previous?.bounds ?? target.getNormalBounds()).workArea;
      if (previous) {
        const display = screen.getDisplayMatching(previous.bounds).workArea;
        const width = Math.min(previous.bounds.width, display.width), height = Math.min(previous.bounds.height, display.height);
        resize({ width, height, x: Math.max(display.x, Math.min(previous.bounds.x, display.x + display.width - width)), y: Math.max(display.y, Math.min(previous.bounds.y, display.y + display.height - height)) });
      }
      after(() => {
        target.setMinimumSize(Math.min(760, area.width), Math.min(560, area.height));
        lastExpandedBounds = target.getNormalBounds();
        if (previous?.maximized) target.maximize();
        if (previous?.fullScreen) target.setFullScreen(true);
        if (target.isMinimized()) target.restore();
        target.show(); target.focus();
      });
      publish();
      }).then(snapshot);
    }
    // Repeated activation must not freeze an in-progress expansion halfway.
    if (motion.active && destinationMode === 'full') return motion.settled.then(snapshot);
    // Expanding while a summon is still preparing must cancel that summon.
    motion.cancel();
    if (target.isMinimized()) target.restore();
    target.show(); target.focus();
    return snapshot();
  };
  const open = () => {
    const target = validWindow();
    if (!target || !ready()) return expand();
    hideTerminal();
    if (mode !== 'compact') {
      const bounds = target.getNormalBounds();
      // Windows can round setBounds by a DIP on scaled displays. Keep the
      // requested full geometry until the user actually moves/resizes it; using
      // the rounded result each time slowly grows the window on every toggle.
      if (!motion.active || !previous) previous = { bounds: sameBounds(bounds, lastExpandedBounds) && previous ? previous.bounds : bounds, maximized: target.isMaximized(), fullScreen: target.isFullScreen() };
      return present(target, 'compact', (resize, after) => {
      mode = 'compact';
      if (target.isFullScreen()) target.setFullScreen(false);
      if (target.isMaximized()) target.unmaximize();
      target.setMaximizable(false); target.setFullScreenable(false);
      const area = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea;
      target.setMinimumSize(Math.min(320,area.width), Math.min(144,area.height));
      const {width,height} = size(area);
      compactBase = { x: Math.round(area.x + (area.width - width) / 2), y: Math.round(area.y + Math.max(0, (area.height - height) * .3)), width, height };
      lastCompactBounds = null; resize(compactBase);
      target.setResizable(false);
      target.setAlwaysOnTop(true);
      publish();
      after(() => {settleCompact(target); if (target.isMinimized()) target.restore(); target.show(); target.focus();});
      }).then(snapshot);
    }
    if (menuBaseHeight !== null && target.isVisible()) {
      if (target.isMinimized()) target.restore();
      target.focus(); return snapshot();
    }
    const bounds = anchorBounds(target);
    return present(target, 'compact', (resize, after) => {
      // Dismissal can interrupt a resize. Reopening always fits the final
      // requested layout instead of exposing an intermediate native rectangle.
      const area = screen.getDisplayMatching(bounds).workArea;
      compactBase = fitBounds(bounds, size(area), area);
      lastCompactBounds = null; menuBaseHeight = null; resize(compactBase);
      publish();
      after(()=>{settleCompact(target);if(target.isMinimized())target.restore();target.show();target.focus();});
    }).then(snapshot);
  };
  const configure = value => {
    if (value !== '' && !shortcuts.includes(value)) throw Error('invalid_command_shortcut');
    if (value === shortcut && (registered || !value)) return snapshot();
    if (registered) globalShortcut.unregister(shortcut);
    shortcut = value; registered = false;
    if (value) {
      try { registered = globalShortcut.register(value, () => {
        const target = validWindow();
        if (mode === 'compact' && target?.isVisible() && target.isFocused()) dismiss(); else open();
      }); } catch { registered = false; }
    }
    return publish();
  };
  const dispose = () => { motion.cancel(); if (registered) globalShortcut.unregister(shortcut); registered = false; };
  return { open, expand, dismiss, configure, setLayout, snapshot, dispose, fullState: () => mode === 'compact' || motion.active ? previous : null };
}
module.exports = { createCommandWindow, shortcuts, saveShortcut };
