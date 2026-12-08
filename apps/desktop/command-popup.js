'use strict';
const {randomUUID} = require('node:crypto');

const clamp = (n, min, max) => Math.max(min, Math.min(n, max));
const finite = n => typeof n === 'number' && Number.isFinite(n);
const positive = n => finite(n) && n > 0;

// The request contains only a CSS-pixel trigger rectangle and desired menu
// dimensions. The host owns the display, zoom, parent and native options.
function popupBounds(parent, area, zoom, anchor, size) {
  const left = parent.x + clamp(anchor.x * zoom, 0, parent.width);
  const right = parent.x + clamp((anchor.x + anchor.width) * zoom, 0, parent.width);
  const width = Math.min(area.width, Math.ceil(Math.min(640, size.width) * zoom));
  const wanted = Math.ceil(Math.min(720, size.height) * zoom);
  const gap = Math.ceil(6 * zoom);
  const desired = Math.ceil(Math.min(720, anchor.panelHeight) * zoom);
  const outside = Math.max(parent.y - gap - area.y, area.y + area.height - parent.y - parent.height - gap) >= desired;
  const top = parent.y + (outside ? 0 : clamp(anchor.y * zoom, 0, parent.height));
  const bottom = parent.y + (outside ? parent.height : clamp((anchor.y + anchor.height) * zoom, 0, parent.height));
  const above = Math.max(0, Math.floor(top - gap - area.y));
  const below = Math.max(0, Math.floor(area.y + area.height - bottom - gap));
  // Retain the chosen edge as a search filters its list to fewer rows.
  const upwards = below < desired && above > below;
  const room = upwards ? above : below;
  // On very short screens a usable menu may overlap its owner, just like
  // approvals. The owner itself stays in the same rectangle throughout.
  const height = Math.min(wanted, room < 120 * zoom ? area.height : room);
  const alignRight = (anchor.align === 'end') !== anchor.rtl;
  return {
    x:clamp(Math.round(alignRight ? right - width : left), area.x, area.x + area.width - width),
    y:clamp(Math.round(upwards ? top - gap - height : bottom + gap), area.y, area.y + area.height - height),
    width, height,
  };
}

function createCommandPopup({BrowserWindow, screen, parentWindow, available, hidden}) {
  let active;
  const dispose = (state, restoreFocus = false) => {
    if (state !== active || !state) return;
    active = undefined;
    clearImmediate(state.focusCheck);
    for (const [emitter, event, callback] of state.listeners) emitter.removeListener(event, callback);
    const {child, parent, name} = state;
    const ownedFocus = restoreFocus && child && !child.isDestroyed() && child.isFocused();
    if (child && !child.isDestroyed()) child.destroy();
    if (!parent.isDestroyed() && !parent.webContents.isDestroyed()) {
      parent.webContents.send('command-popup-closed', name);
      if (ownedFocus && parent.isVisible()) parent.focus();
    }
  };
  const prepare = anchor => {
    const parent = parentWindow();
    if (!parent || parent.isDestroyed() || !available() ||
        !anchor || !finite(anchor.x) || !finite(anchor.y) || !positive(anchor.width) || !positive(anchor.height) ||
        !positive(anchor.panelWidth) || !positive(anchor.panelHeight) || typeof anchor.rtl !== 'boolean' ||
        !['start','end'].includes(anchor.align)) throw Error('invalid_command_popup');
    dispose(active);
    const state = {name:'offgrid-composer-' + randomUUID(), parent, anchor,
      size:{width:anchor.panelWidth,height:anchor.panelHeight}, listeners:[], expires:Date.now()+5000};
    active = state;
    const close = () => dispose(state);
    const listen = (emitter, event, callback) => {
      emitter.on(event, callback);
      state.listeners.push([emitter, event, callback]);
    };
    for (const event of ['hide','minimize','closed','move','resize']) listen(parent,event,close);
    for (const event of ['did-start-navigation','render-process-gone','destroyed']) listen(parent.webContents,event,close);
    // Native blur fires before focus arrives in the other window. Destroying
    // here would make the owner's subsequent trigger click reopen the menu.
    state.onBlur = () => {
      if (!state.showing) { close(); return; }
      if (state.fileDialogOpen || state.focusCheck) return;
      state.focusCheck = setImmediate(() => {
        state.focusCheck = undefined;
        if (!state.fileDialogOpen && !parent.isFocused() && !state.child.isFocused()) close();
      });
    };
    listen(parent,'blur',state.onBlur);
    return {name:state.name};
  };
  const bounds = state => {
    const parent = state.parent.getContentBounds();
    return popupBounds(parent, screen.getDisplayMatching(parent).workArea, state.parent.webContents.getZoomFactor(), state.anchor, state.size);
  };
  const open = (parent, details) => {
    const state = active;
    if (!state || state.parent !== parent || !available() || state.consumed ||
        state.expires < Date.now() || details.url !== 'about:blank' ||
        details.frameName !== state.name || details.features || details.postBody) return {action:'deny'};
    state.consumed = true;
    const geometry = bounds(state);
    return {
      action:'allow',
      overrideBrowserWindowOptions:{parent,...geometry,useContentSize:true,show:false,frame:false,transparent:true,
        hasShadow:true,skipTaskbar:true,title:'OffGrid',autoHideMenuBar:true,
        resizable:false,minimizable:false,maximizable:false,fullscreenable:false,
        webPreferences:{nodeIntegration:false,contextIsolation:true,sandbox:true,webviewTag:false,devTools:false,spellcheck:false}},
      createWindow(options) {
        const child = new BrowserWindow(options);
        state.child = child;
        child.setMenu(null);
        child.webContents.setWindowOpenHandler(()=>({action:'deny'}));
        child.webContents.on('will-frame-navigate',event=>event.preventDefault());
        child.webContents.on('will-navigate',event=>event.preventDefault());
        child.webContents.on('will-redirect',event=>event.preventDefault());
        child.webContents.on('will-attach-webview',event=>event.preventDefault());
        child.webContents.setZoomFactor(parent.webContents.getZoomFactor());
        child.on('closed',()=>dispose(state));
        child.on('blur',state.onBlur);
        child.webContents.on('render-process-gone',()=>dispose(state));
        return child.webContents;
      },
    };
  };
  const update = (name, size) => {
    const state = active;
    if (!state || state.name !== name || !state.child || state.child.isDestroyed()) return;
    if (!size || !positive(size.height) || (size.width !== undefined && !positive(size.width))) throw Error('invalid_command_popup');
    state.size = {width:size.width ?? state.size.width,height:size.height};
    const next = bounds(state);
    if (!state.bounds || Object.keys(next).some(key => next[key] !== state.bounds[key])) state.child.setBounds(next);
    state.bounds = next;
    if (!state.showing) {
      state.showing = true;
      if (!hidden()) { state.child.show(); state.child.focus(); }
    }
  };
  const fileDialog = (name,open) => {
    if (!active || active.name !== name || !active.showing || active.child.isDestroyed() || typeof open !== 'boolean') return false;
    active.fileDialogOpen = open;
    return true;
  };
  return {prepare,open,update,fileDialog,dismiss:name=>{if(active?.name===name)dispose(active,true);},close:()=>dispose(active)};
}
module.exports = {createCommandPopup,popupBounds};
