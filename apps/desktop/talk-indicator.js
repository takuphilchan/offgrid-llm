'use strict';

const phases = new Set(['listening','working','speaking','transcribing','permission','checking']);
const escapeText = value => value.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');

// Owned by the trusted workspace window. The indicator has no preload, input
// or IPC capability. Its text comes from the packaged locale, never a transcript.
function createTalkIndicator({BrowserWindow, screen, owner, labels}) {
  let phase = 'off', indicator, generation = 0;
  function close() {
    generation++;
    if (indicator && !indicator.isDestroyed()) indicator.destroy();
    indicator = undefined;
  }
  function refresh() {
    const window = owner(), copy = labels();
    if (!phases.has(phase) || !window || window.isDestroyed() || !window.isVisible() || window.isMinimized() || window.isFocused() || !copy?.[phase]) {
      close();
      return;
    }
    if (!indicator || indicator.isDestroyed()) {
      const area = screen.getDisplayMatching(window.getBounds()).workArea;
      const width = Math.min(234, area.width);
      indicator = new BrowserWindow({
        width, height:44, x:area.x+area.width-width-12, y:area.y+area.height-56,
        show:false, frame:false, focusable:false, alwaysOnTop:true, skipTaskbar:true,
        resizable:false, movable:false, fullscreenable:false, autoHideMenuBar:true, backgroundColor:'#182322',
        webPreferences:{sandbox:true,contextIsolation:true,nodeIntegration:false,javascript:false}
      });
      indicator.setIgnoreMouseEvents(true);
      indicator.webContents.setWindowOpenHandler(()=>({action:'deny'}));
    }
    const current = ++generation, target = indicator;
    const label = escapeText(copy[phase]);
    const html = `<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'"><style>body{margin:0;background:#182322;color:#fff;font:14px system-ui;display:flex;align-items:center;gap:9px;height:44px;padding:0 12px}span{border-inline-start:2px solid #7ed9bf;padding-inline-start:9px}</style><b>OffGrid</b><span dir="auto">${label}</span>`;
    void target.loadURL('data:text/html;charset=utf-8,'+encodeURIComponent(html)).then(()=>{
      if (generation === current && !target.isDestroyed()) target.showInactive();
    }).catch(()=>{if (generation === current) close();});
  }
  return {
    set(next) {
      if (next !== 'off' && !phases.has(next)) throw Error('Invalid Talk phase');
      if (next === phase) return;
      phase = next;
      refresh();
    },
    refresh,
    reset() { phase = 'off'; close(); }
  };
}
module.exports = {createTalkIndicator};
