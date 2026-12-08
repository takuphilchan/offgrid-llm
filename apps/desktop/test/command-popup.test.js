const test = require('node:test');
const assert = require('node:assert/strict');
const {EventEmitter} = require('node:events');
const {createCommandPopup, popupBounds} = require('../command-popup');
const {workspaceChannelAllowed} = require('../backend');

const trigger = {x:480,y:112,width:120,height:32,panelHeight:340,panelWidth:320,rtl:false,align:'end'};
const area = {x:-1440,y:80,width:1440,height:900};
const settleFocus = () => new Promise(resolve => setImmediate(resolve));

test('a floating card fits on either side of its owner and retains its edge while filtering', () => {
  const parent = {x:-1020,y:190,width:680,height:164};
  const size = {width:320,height:340}, zoom = 1.25;
  const below = popupBounds(parent,area,zoom,trigger,size);
  assert.equal(below.width,400);
  assert.equal(below.height,425);
  assert.ok(below.y > parent.y+parent.height);
  for (const rtl of [false,true]) {
    const bottom = {...parent,y:760};
    const above = popupBounds(bottom,area,zoom,{...trigger,rtl},size);
    const filtered = popupBounds(bottom,area,zoom,{...trigger,rtl},{width:320,height:80});
    assert.ok(above.y+above.height < bottom.y);
    assert.equal(above.y+above.height,filtered.y+filtered.height);
    assert.equal(above.x,rtl ? bottom.x+600 : bottom.x+680-400);
  }
});

test('a small display contains both ends of the window, even with extreme input geometry',()=>{
  const parent = {x:10,y:10,width:160,height:130}, monitor = {x:0,y:0,width:200,height:150};
  const card = popupBounds(parent,monitor,2,{...trigger,x:-2000,y:2000},{width:6000,height:6000});
  assert.deepEqual(card,monitor);
});

function fixture() {
  const parent = new EventEmitter(), children = [], sent = [];
  const contents = () => Object.assign(new EventEmitter(), {
    isDestroyed:()=>false, getZoomFactor:()=>1.25, setZoomFactor(){},
    setWindowOpenHandler(handler){this.open=handler;}, send:(...args)=>sent.push(args),
  });
  Object.assign(parent,{webContents:contents(),isDestroyed:()=>false,isVisible:()=>true,isFocused(){return Boolean(this.focused);},
    getContentBounds:()=>({x:-1210,y:180,width:680,height:164}), focus(){this.focused=true;},
    setBounds(){throw Error('A floating menu resized its owner');}});
  class Child extends EventEmitter {
    constructor(options){super();this.options=options;this.webContents=contents();children.push(this);}
    setMenu(){} setBounds(b){this.bounds=b;} isFocused(){return this.focused;} isDestroyed(){return this.dead;}
    show(){this.visible=true;} focus(){this.focused=true;} destroy(){this.dead=true;this.emit('closed');}
  }
  let compact = true;
  const host = createCommandPopup({BrowserWindow:Child,parentWindow:()=>parent,screen:{getDisplayMatching:()=>({workArea:area})},available:()=>compact,hidden:()=>false});
  const prepare=()=>host.prepare(trigger).name;
  const request=name=>({url:'about:blank',frameName:name,features:''});
  const open=name=>{const ready=host.open(parent,request(name));assert.equal(ready.action,'allow');ready.createWindow(ready.overrideBrowserWindowOptions);return children.at(-1);};
  return {host,parent,children,sent,prepare,request,open,expand:()=>{compact=false;}};
}

test('only a ready workspace can reserve a single exact blank child for its owner',()=>{
  const f=fixture(), name=f.prepare(), request=f.request(name);
  assert.throws(()=>f.host.prepare({...trigger,panelWidth:NaN}),/invalid_command_popup/);
  for(const patch of [{url:'https://example.invalid'}, {url:'about:blank#x'}, {frameName:'other'}, {features:'width=1000'}, {postBody:{}}]) {
    assert.equal(f.host.open(f.parent,{...request,...patch}).action,'deny');
  }
  assert.equal(f.host.open({},request).action,'deny');
  const child=f.open(name);
  assert.equal(f.host.open(f.parent,request).action,'deny');
  assert.equal(child.options.parent,f.parent);assert.equal(child.options.show,false);
  assert.equal(child.options.frame,false);assert.equal(child.options.webPreferences.sandbox,true);
  assert.equal(child.webContents.open().action,'deny');
  for(const event of ['will-navigate','will-frame-navigate','will-redirect','will-attach-webview']) {
    let prevented=false;child.webContents.emit(event,{preventDefault(){prevented=true;}});assert.equal(prevented,true);
  }
  f.host.update('stale',{width:640,height:250});assert.equal(child.visible,undefined);
  f.host.update(name,{width:320,height:250});assert.ok(child.visible && child.focused);
  assert.throws(()=>f.host.update(name,{width:Infinity,height:20}),/invalid_command_popup/);
  f.host.dismiss(name);assert.equal(child.dead,true);assert.equal(f.parent.focused,true);
  assert.deepEqual(f.sent,[['command-popup-closed',name]]);
  assert.equal(f.parent.listenerCount('hide'),0);
  f.expand();assert.throws(()=>f.prepare(),/invalid_command_popup/);
  for(const relay of ['prepare','update','dismiss','file-dialog']){
    assert.equal(workspaceChannelAllowed('command-popup-'+relay,true,true),false);
    assert.equal(workspaceChannelAllowed('command-popup-'+relay,false,false),false);
  }
});

test('a native file chooser can borrow focus until change or cancel, within its owning menu only',async()=>{
  const f=fixture(), name=f.prepare(), child=f.open(name);
  assert.equal(f.host.fileDialog(name,true),false);
  f.host.update(name,{height:180});
  assert.equal(f.host.fileDialog('other',true),false);
  assert.equal(f.host.fileDialog(name,true),true);
  child.focused=false;child.emit('blur');await settleFocus();assert.ok(!child.dead);
  assert.equal(f.host.fileDialog(name,false),true);
  child.emit('blur');await settleFocus();assert.ok(child.dead);
  const nextName=f.prepare(), next=f.open(nextName);
  f.host.update(nextName,{height:200});
  assert.equal(f.host.fileDialog(name,true),false);
  assert.equal(f.host.fileDialog(nextName,true),true);
  f.parent.emit('hide');assert.ok(next.dead);
});

test('superseded requests, outside focus, navigation and a hidden owner leave no popup',async()=>{
  const f=fixture(), first=f.prepare(), second=f.prepare();
  assert.equal(f.host.open(f.parent,f.request(first)).action,'deny');
  let child=f.open(second);f.host.update(second,{height:300});
  child.focused=false;child.emit('blur');await settleFocus();assert.ok(child.dead);assert.equal(f.parent.focused,undefined);
  for(const event of ['move','resize','hide','minimize','closed','did-start-navigation','render-process-gone']){
    const name=f.prepare();child=f.open(name);
    const emitter=['did-start-navigation','render-process-gone'].includes(event)?f.parent.webContents:f.parent;
    emitter.emit(event);assert.ok(child.dead);assert.ok(f.sent.some(row=>row[1]===name));
  }
  assert.equal(f.parent.webContents.listenerCount('did-start-navigation'),0);
});

test('an owner click can dismiss the same trigger once after native blur; leaving the whole app still closes',async()=>{
  const f=fixture(), name=f.prepare(), child=f.open(name);
  f.host.update(name,{height:200});
  child.focused=false;child.emit('blur');
  f.parent.focus();await settleFocus();
  assert.ok(!child.dead);assert.deepEqual(f.sent,[]);
  // Its renderer still owns this ticket when the original trigger receives its click.
  f.host.dismiss(name);assert.equal(child.dead,true);
  assert.equal(f.children.length,1);assert.deepEqual(f.sent,[['command-popup-closed',name]]);
  const nextName=f.prepare(), next=f.open(nextName);f.host.update(nextName,{height:200});
  f.parent.focused=false;f.parent.emit('blur');await settleFocus();assert.ok(!next.dead);
  next.focused=false;next.emit('blur');f.parent.focus();await settleFocus();assert.ok(!next.dead);
  f.parent.focused=false;f.parent.emit('blur');await settleFocus();assert.ok(next.dead);
  assert.equal(f.parent.focused,false);
});
