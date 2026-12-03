const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createCommandWindow, saveShortcut } = require('../command-window');
function fixture() {
  let bounds = { x: 80, y: 60, width: 1200, height: 800 }, maximized = false, visible = true, focused = true;
  const messages = [], calls = [], callbacks = new Map();
  const window = { isDestroyed: () => false, isVisible: () => visible, isFocused: () => focused, isMinimized: () => false, isFullScreen: () => false,
    isMaximized: () => maximized, getNormalBounds: () => ({ ...bounds }), setBounds: value => { bounds = value; }, setMinimumSize: (...value) => calls.push(['minimum', ...value]),
    setAlwaysOnTop: value => calls.push(['top', value]), unmaximize: () => { maximized = false; }, maximize: () => { maximized = true; },
    setResizable: value=>calls.push(['resizable',value]),setMaximizable:value=>calls.push(['maximizable',value]),setFullScreenable:value=>calls.push(['fullscreenable',value]),setMaximumSize:(...value)=>calls.push(['maximum',...value]),
    show: () => { visible = true; }, hide: () => { visible = false; }, focus: () => { focused = true; }, webContents: { send: (...value) => messages.push(value) } };
  const area = { x: 0, y: 0, width: 1920, height: 1080 };
  let currentWindow = window;
  const shortcuts = { register: (key, callback) => { if (key === 'Alt+Space') return false; callbacks.set(key, callback); return true; }, unregister: key => callbacks.delete(key) };
  const control = createCommandWindow({ window: () => currentWindow, screen: { getCursorScreenPoint: () => ({}), getDisplayNearestPoint: () => ({workArea: area}), getDisplayMatching: () => ({workArea: area}) }, globalShortcut: shortcuts, ready: () => true, changed: value => messages.push(value), hideTerminal: () => calls.push(['terminal']) });
  return { control, window, calls, messages, callbacks, area, bounds: () => bounds, replaceWindow: () => {currentWindow = {...window};} };
}
test('compact and expanded modes preserve one window and full geometry', async () => {
  const f = fixture(), original = f.bounds();
  await f.control.open(); assert.equal(f.control.snapshot().mode, 'compact'); assert.equal(f.bounds().width, 680);
  assert.deepEqual(f.control.fullState().bounds, original);
  f.control.dismiss(); assert.equal(f.window.isVisible(), false);
  assert.ok(f.messages.some(value => Array.isArray(value) && value[0] === 'command-window-dismiss'));
  await f.control.open(); await f.control.expand(); assert.deepEqual(f.bounds(), original); assert.equal(f.control.fullState(), null);
  assert.ok(f.calls.some(value => value[0] === 'top' && value[1] === false));
});
test('shortcut collision is reported and registration is released on quit', async () => {
  const f = fixture();
  assert.equal(f.control.configure('CommandOrControl+Shift+Space').registered, true);
  f.callbacks.get('CommandOrControl+Shift+Space')(); assert.equal(f.control.snapshot().mode, 'compact');
  f.callbacks.get('CommandOrControl+Shift+Space')(); assert.equal(f.window.isVisible(), false);
  assert.equal(f.control.configure('Alt+Space').registered, false); assert.equal(f.callbacks.size, 0);
  assert.throws(() => f.control.configure('path/to/program'), /invalid/);
  f.control.configure('CommandOrControl+Alt+Space'); f.control.dispose(); assert.equal(f.callbacks.size, 0);
});
test('display removal restores full geometry within remaining work area', async () => {
  const f = fixture(); await f.control.open(); f.area.width = 1024; f.area.height = 768; await f.control.expand();
  assert.deepEqual(f.bounds(), {x: 0, y: 0, width: 1024, height: 768});
});

test('compact window grows for work and voice without overwriting full-window bounds', async () => {
 const f=fixture(), original=f.bounds();
 await f.control.open();assert.equal(f.bounds().height,164);
 await f.control.setLayout('voice');assert.equal(f.bounds().height,540);assert.equal(f.bounds().width,420);
 await f.control.setLayout('work');assert.equal(f.bounds().height,480);
 assert.throws(()=>f.control.setLayout({width:4000}),/invalid/);
 await f.control.expand();assert.deepEqual(f.bounds(),original);
 await f.control.setLayout('voice');assert.deepEqual(f.bounds(),original);
});

test('failed preference writes preserve the active shortcut and invalid choices never reach disk', async () => {
 const f = fixture(); f.control.configure('CommandOrControl+Shift+Space');
 await assert.rejects(saveShortcut('Alt+Space', async () => {throw Error('disk full');}, f.control.configure), /disk full/);
 assert.equal(f.control.snapshot().shortcut, 'CommandOrControl+Shift+Space');
 assert.equal(f.callbacks.size, 1);
 await assert.rejects(saveShortcut('arbitrary command', async () => {assert.fail('must not persist');}, f.control.configure), /invalid/);
 let stored;
 const status = await saveShortcut('Alt+Space', async value => {stored=value;}, f.control.configure);
 assert.equal(stored, 'Alt+Space'); assert.equal(status.registered, false);
});

test('full-screen state and small display constraints survive compact mode', async () => {
 const f=fixture(); let fullScreen=true;
 f.window.isFullScreen=()=>fullScreen; f.window.setFullScreen=value=>{fullScreen=value;};
 await f.control.open(); assert.equal(fullScreen,false);
 f.area.width=600;f.area.height=400;await f.control.expand();
 assert.equal(fullScreen,true);assert.deepEqual(f.bounds(),{x:0,y:0,width:600,height:400});
 assert.deepEqual(f.calls.filter(value=>value[0]==='minimum').at(-1),['minimum',600,400]);
});

test('repeated compact toggles do not accumulate native DPI rounding', async () => {
 const f=fixture(),original=f.bounds(),setBounds=f.window.setBounds;
 f.window.setBounds=value=>setBounds({...value,height:value.height+1});
 for(let i=0;i<5;i++){await f.control.open();await f.control.expand();assert.equal(f.bounds().height,original.height+1);}
 setBounds({...original,width:1000,height:700});
 await f.control.open();await f.control.expand();assert.equal(f.bounds().width,1000);assert.equal(f.bounds().height,701);
});

test('a recreated native window starts with fresh presentation geometry', async () => {
 const f=fixture();await f.control.open();await f.control.setLayout('voice');
 f.replaceWindow();assert.equal(f.control.snapshot().mode,'full');assert.equal(f.control.fullState(),null);
 await f.control.open();assert.equal(f.bounds().height,164);
});

test('compact presentation disables native maximize and resizing, then restores both',async()=>{
 const f=fixture();f.window.maximize();await f.control.open();
 assert.equal(f.window.isMaximized(),false);
 for(const name of ['resizable','maximizable','fullscreenable'])assert.deepEqual(f.calls.filter(call=>call[0]===name).at(-1),[name,false]);
 await f.control.expand();assert.equal(f.window.isMaximized(),true);
 for(const name of ['resizable','maximizable','fullscreenable'])assert.deepEqual(f.calls.filter(call=>call[0]===name).at(-1),[name,true]);
});

test('measured menus extend the input below or above on a zoomed offset display and restore its rectangle',async()=>{
 const f=fixture(),full={x:-1320,y:160,width:1200,height:800};
 Object.assign(f.area,{x:-1440,y:120,width:1440,height:900});
 f.window.setBounds(full);
 f.window.webContents.getZoomFactor=()=>1.25;
 await f.control.open();
 const input=f.bounds();
 const below=await f.control.setLayout('input',{}, {height:200});
 assert.deepEqual(below.menuPlacement,{edge:'below',reserve:216});
 assert.deepEqual(f.bounds(),{...input,height:input.height+270});
 const small=await f.control.setLayout('input',{}, {height:64});
 assert.deepEqual(small.menuPlacement,{edge:'below',reserve:80});
 assert.deepEqual(f.bounds(),{...input,height:input.height+100});
 await f.control.setLayout('input');assert.deepEqual(f.bounds(),input);
 const bottom={...input,y:800};
 f.window.setBounds(bottom);
 const above=await f.control.setLayout('input',{}, {height:200});
 assert.deepEqual(above.menuPlacement,{edge:'above',reserve:216});
 assert.deepEqual(f.bounds(),{...bottom,y:530,height:bottom.height+270});
 f.window.setBounds({...f.bounds(),x:bottom.x+14,y:540});
 await f.control.setLayout('input');assert.deepEqual(f.bounds(),{...bottom,x:bottom.x+14,y:810});
 await f.control.expand();assert.deepEqual(f.bounds(),full);
});

test('a constrained display limits the reserve, and larger layouts use their own viewport',async()=>{
 const f=fixture();
 Object.assign(f.area,{x:-500,y:-250,width:500,height:250});
 await f.control.open();
 const input=f.bounds();
 const room=f.area.y+f.area.height-input.y-input.height;
 const limited=await f.control.setLayout('input',{}, {height:30000});
 assert.deepEqual(limited.menuPlacement,{edge:'below',reserve:room});
 assert.equal(f.bounds().y+f.bounds().height,0);
 const work=await f.control.setLayout('work',{}, {height:250});
 assert.equal(work.menuPlacement,undefined);assert.equal(f.bounds().height,f.area.height);
 f.area.height=164;
 const none=await f.control.setLayout('input',{}, {height:200});
 assert.equal(none.menuPlacement.reserve,0);assert.deepEqual(f.bounds(),{...input,y:f.area.y});
 assert.throws(()=>f.control.setLayout('input',{}, {height:NaN}),/invalid_command_menu/);
 assert.throws(()=>f.control.setLayout('input',{}, {x:1000,height:100}),/invalid_command_menu/);
 await f.control.expand();
 const expanded=f.bounds();
 assert.equal((await f.control.setLayout('input',{}, {height:100})).menuPlacement,undefined);
 assert.deepEqual(f.bounds(),expanded);
});

test('menu open, dismiss and resummon do not accumulate native DPI rounding or stale reserves',async()=>{
 const f=fixture(),apply=f.window.setBounds;
 f.window.setBounds=value=>apply({...value,height:value.height+1});
 await f.control.open();
 const actualInput=f.bounds();
 for(let i=0;i<3;i++){
  await f.control.setLayout('input',{}, {height:120});
  assert.equal(f.bounds().height,actualInput.height+136);
  f.control.dismiss();assert.deepEqual(f.bounds(),actualInput);
  await f.control.open();assert.deepEqual(f.bounds(),actualInput);
 }
 await f.control.setLayout('input',{}, {height:120});
 f.replaceWindow();assert.equal(f.control.snapshot().mode,'full');
 await f.control.open();assert.equal(f.bounds().height,actualInput.height);
});

test('display changes refit an open accessory and oversized menu input stays bounded',async()=>{
 const f=fixture();f.area.height=10000;
 await f.control.open();
 const large=await f.control.setLayout('input',{}, {height:Number.MAX_VALUE});
 assert.equal(large.menuPlacement.reserve,2064);
 Object.assign(f.area,{x:150,y:-400,width:560,height:400});
 const refit=await f.control.setLayout('input',{}, {height:400});
 assert.equal(refit.menuPlacement.edge,'above');
 assert.deepEqual(f.bounds(),{x:150,y:-400,width:560,height:400});
 await f.control.setLayout('input');
 assert.deepEqual(f.bounds(),{x:150,y:-164,width:560,height:164});
});
