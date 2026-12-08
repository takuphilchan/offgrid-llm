const test = require('node:test');
const assert = require('node:assert/strict');
const {createTalkIndicator} = require('../talk-indicator');

test('background Talk status shows without focus and fences late loads on Stop or refocus',async()=>{
  const created=[], pending=[];
  class StatusWindow {
    constructor(options){this.options=options;this.webContents={setWindowOpenHandler:()=>{}};created.push(this);}
    isDestroyed(){return !!this.destroyed;}
    setIgnoreMouseEvents(value){this.ignoresMouse=value;}
    loadURL(url){this.url=url;return new Promise(resolve=>pending.push(resolve));}
    showInactive(){this.shown=(this.shown||0)+1;}
    destroy(){this.destroyed=true;}
  }
  let focused=true;
  const owner={isDestroyed:()=>false,isVisible:()=>true,isMinimized:()=>false,isFocused:()=>focused,getBounds:()=>({})};
  const indicator=createTalkIndicator({BrowserWindow:StatusWindow,owner:()=>owner,screen:{getDisplayMatching:()=>({workArea:{x:0,y:0,width:1280,height:720}})},labels:()=>({listening:'Listening',working:'Working',speaking:'Speaking'})});
  indicator.set('listening');
  assert.equal(created.length,0);
  focused=false;indicator.refresh();
  const first=created[0];
  assert.equal(first.options.focusable,false);
  assert.equal(first.options.webPreferences.javascript,false);
  assert.equal(first.ignoresMouse,true);
  indicator.set('working');
  pending.shift()();await Promise.resolve();
  assert.equal(first.shown,undefined);
  pending.shift()();await Promise.resolve();
  assert.equal(first.shown,1);
  assert.match(decodeURIComponent(first.url),/Working/);
  indicator.set('speaking');indicator.reset();
  pending.shift()();await Promise.resolve();
  assert.equal(first.shown,1);
  assert.equal(first.destroyed,true);
  indicator.refresh();
  assert.equal(created.length,1);
  indicator.set('listening');focused=true;indicator.refresh();
  assert.equal(created[1].destroyed,true);
  assert.throws(()=>indicator.set('untrusted page text'),/Invalid/);
});
