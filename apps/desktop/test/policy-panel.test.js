const test=require('node:test');
const assert=require('node:assert/strict');
const {EventEmitter}=require('node:events');
const {pathToFileURL}=require('node:url');
const {policyPanelAnchor,showPolicyPanel}=require('../policy-panel');

// Exercise the actual host admission and focus lifecycle without opening a
// window, granting access, or sharing a profile with an installed desktop.
function fixture(options={}) {
  const ipcMain=new EventEmitter(), controller=new AbortController();
  let child,restores=0;
  class Window extends EventEmitter {
    constructor(options) {
      super();this.options=options;this.visible=!options;this.focused=!options;this.destroyed=false;
      this.webContents=Object.assign(new EventEmitter(),{
        mainFrame:{url:''},getZoomFactor:()=>1.25,setZoomFactor:factor=>{this.zoom=factor;},
        session:{setPermissionRequestHandler:()=>{},setPermissionCheckHandler:()=>{}},
        setWindowOpenHandler:()=>{},send:(type,payload)=>{this.sent={type,payload};},
      });
      if(options)child=this;
    }
    async loadFile(file){this.webContents.mainFrame.url=pathToFileURL(file).href;}
    setBounds(bounds){this.bounds=bounds;}
    isVisible(){return this.visible;}
    isFocused(){return this.focused;}
    isDestroyed(){return this.destroyed;}
    show(){this.visible=true;this.focused=true;parent.focused=false;parent.emit('blur');}
    focus(){this.focused=true;restores++;}
    destroy(){this.destroyed=true;this.focused=false;this.emit('closed');}
  }
  const parent=new Window();
  const area=options.area??{x:0,y:0,width:1000,height:700};
  const anchor=options.anchor??{edge:'above',x:900,y:360,width:320,maxHeight:220};
  const screen={getDisplayNearestPoint:()=>({workArea:area})};
  const result=showPolicyPanel({BrowserWindow:Window,ipcMain,screen},parent,anchor,
    {locale:'en',direction:'ltr',palette:{}},'scoped_changes',controller.signal);
  const send=(type,value,sender=child.webContents,frame=sender.mainFrame)=>ipcMain.emit('policy-panel-'+type,{sender,senderFrame:frame},value);
  const open=()=>{send('ready');send('size',350);};
  return {ipcMain,controller,parent,child,send,open,result,restores:()=>restores};
}

test('only the local top frame, visible and focused, can return a policy choice',async()=>{
  const f=fixture();
  const {webPreferences}=f.child.options;
  assert.equal(webPreferences.sandbox,true);assert.equal(webPreferences.contextIsolation,true);
  assert.equal(webPreferences.nodeIntegration,false);assert.equal(webPreferences.devTools,false);
  const forged=f.parent.webContents;
  f.send('ready',undefined,forged);f.send('choice','full_task');f.send('size',150);
  assert.equal(f.child.sent,undefined);assert.equal(f.child.isVisible(),false);
  assert.equal(f.child.zoom,undefined);
  f.send('ready');assert.equal(f.child.sent.payload.selected,'scoped_changes');assert.equal(f.child.zoom,1.25);
  f.send('choice','full_task');assert.equal(f.child.destroyed,false);
  f.send('size',350);assert.deepEqual(f.child.bounds,{x:600,y:85,width:400,height:275});
  f.send('choice','full_task',forged);f.send('choice','full_task',f.child.webContents,{...f.child.webContents.mainFrame});
  f.send('choice','arbitrary');assert.equal(f.child.destroyed,false);
  f.send('choice','ask_every_time');assert.equal(await f.result,'ask_every_time');
  assert.equal(f.restores(),1);
  assert.equal(f.ipcMain.eventNames().length,0);
  f.send('choice','full_task');assert.equal(f.restores(),1);
});

test('quick input shows all of the measured desktop card beside a scaled, offset window',async()=>{
  const area={x:-1440,y:100,width:1440,height:870};
  const request={x:48,y:12,placement:'below',width:344,maxHeight:106};
  for(const [top,edge,expectedY] of [[320,'below',494],[770,'above',322]]) {
    const parent={x:-1120,y:top,width:680,height:164};
    const anchor=policyPanelAnchor(request,parent,1.25,area);
    assert.equal(anchor.edge,edge);
    const f=fixture({anchor,area});f.open();
    assert.deepEqual(f.child.bounds,{x:-1060,y:expectedY,width:430,height:438});
    assert.equal(f.child.sent.payload.maxHeight,696);
    f.send('choice','settings');assert.equal(await f.result,'settings');
    assert.equal(f.restores(),1);
    assert.equal(parent.height,164);
  }
});

test('a monitor shorter than the card limits the scroll viewport to the real work area',async()=>{
  const area={x:100,y:-185,width:544,height:185};
  const parent={x:100,y:-180,width:544,height:164};
  const request={x:490,y:12,placement:'below',width:344,maxHeight:106};
  const anchor=policyPanelAnchor(request,parent,1.25,area);
  const f=fixture({anchor,area});f.open();
  assert.deepEqual(f.child.bounds,{x:214,y:-185,width:430,height:185});
  assert.equal(f.child.sent.payload.maxHeight,148);
  f.parent.emit('resize');
  assert.equal(await f.result,'dismissed');
  assert.equal(f.child.destroyed,true);
  assert.equal(f.ipcMain.eventNames().length,0);
  const full=policyPanelAnchor(request,parent,1.25);
  assert.equal(full.maxHeight,106);
});

test('Alt-Tab during loading immediately dismisses even if the parent regains focus',async()=>{
  const f=fixture();
  f.parent.focused=false;f.parent.emit('blur');f.parent.focused=true;
  f.open();
  assert.equal(await f.result,'dismissed');assert.equal(f.child.isVisible(),false);assert.equal(f.restores(),0);
});

for(const event of ['blur','abort','hide','navigate','crash'])test('open panel dismisses on '+event,async()=>{
  const f=fixture();f.open();assert.equal(f.child.isVisible(),true);
  if(event==='abort')f.controller.abort();
  if(event==='blur'){f.child.focused=false;f.child.emit('blur');}
  if(event==='hide')f.parent.emit('hide');
  if(event==='navigate')f.parent.webContents.emit('did-start-loading');
  if(event==='crash')f.child.webContents.emit('render-process-gone');
  assert.equal(await f.result,'dismissed');assert.equal(f.restores(),0);
  assert.equal(f.ipcMain.eventNames().length,0);
});
