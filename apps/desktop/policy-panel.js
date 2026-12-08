'use strict';
const path=require('node:path');
const {pathToFileURL}=require('node:url');
const choices=new Set(['ask_every_time','scoped_changes','full_task','settings','dismissed']);

function policyPanelAnchor(request,bounds,zoom,compactArea) {
  const x=bounds.x+Math.max(0,Math.min(bounds.width-1,Math.round(request.x*zoom)));
  const y=bounds.y+Math.max(0,Math.min(bounds.height-1,Math.round(request.y*zoom)));
  if(!request.placement)return {x,y};
  const width=Math.ceil(request.width);
  if(!compactArea)return {x,y,edge:request.placement,width,maxHeight:Math.ceil(Math.min(request.maxHeight,bounds.height/zoom))};

  // The quick window's input can be only 164 DIP high. Its desktop-owned
  // menu is a separate window and can use the monitor around the composer.
  const top=compactArea.y,bottom=top+compactArea.height;
  const gap=Math.round(8*zoom);
  const above=bounds.y-gap-top,below=bottom-(bounds.y+bounds.height+gap);
  let edge=request.placement,anchorY=y;
  if(Math.max(above,below)>=request.maxHeight*zoom) {
    edge=below>=above?'below':'above';
    anchorY=edge==='below'?bounds.y+bounds.height+gap:bounds.y-gap;
  }
  // As with a desktop context menu, the measured card can overlap its
  // owner near a display edge. Scroll only when the display itself is short.
  return {x:Math.max(compactArea.x,Math.min(x,compactArea.x+compactArea.width-1)),
    y:Math.max(top,Math.min(anchorY,bottom-1)),edge,width,
    maxHeight:Math.max(1,Math.floor(compactArea.height/zoom))};
}

// The service page can ask to display this panel. Only its separately owned
// packaged document can select a policy. It has no workspace bridge or network.
async function showPolicyPanel({BrowserWindow,ipcMain,screen},parent,anchor,appearance,selected,signal) {
  if(signal.aborted||!parent||parent.isDestroyed()||!parent.isFocused())return 'dismissed';
  const file=path.join(__dirname,'desktop-policy-panel.html');
  const url=pathToFileURL(file).href;
  const zoom=parent.webContents.getZoomFactor();
  const area=screen.getDisplayNearestPoint(anchor).workArea;
  const width=Math.min(area.width,Math.ceil(anchor.width*zoom));
  const x=Math.max(area.x,Math.min(anchor.x,area.x+area.width-width));
  const child=new BrowserWindow({parent,width,height:1,show:false,frame:false,transparent:true,hasShadow:true,
    resizable:false,minimizable:false,maximizable:false,fullscreenable:false,skipTaskbar:true,title:'OffGrid',
    webPreferences:{sandbox:true,contextIsolation:true,nodeIntegration:false,devTools:false,spellcheck:false,
      partition:'offgrid-policy-panel',preload:path.join(__dirname,'policy-panel-preload.js')}});
  child.webContents.setWindowOpenHandler(()=>({action:'deny'}));
  child.webContents.session.setPermissionRequestHandler((_contents,_permission,callback)=>callback(false));
  child.webContents.session.setPermissionCheckHandler(()=>false);
  child.webContents.on('will-navigate',event=>event.preventDefault());
  return new Promise(resolve=>{
    let settled=false, initialized=false, showing=false;
    const trusted=event=>!settled&&!child.isDestroyed()&&event.sender===child.webContents&&
      event.senderFrame===child.webContents.mainFrame&&event.senderFrame.url===url;
    const finish=(choice,restoreFocus=false)=>{
      if(settled)return;
      settled=true;
      ipcMain.removeListener('policy-panel-ready',ready);
      ipcMain.removeListener('policy-panel-size',size);
      ipcMain.removeListener('policy-panel-choice',answer);
      parent.removeListener('closed',cancel);parent.removeListener('hide',cancel);
      parent.removeListener('blur',parentBlur);
      parent.removeListener('move',cancel);parent.removeListener('resize',cancel);
      parent.webContents.removeListener('did-start-loading',cancel);
      signal.removeEventListener('abort',cancel);
      const ownedFocus=restoreFocus&&!child.isDestroyed()&&child.isFocused();
      if(!child.isDestroyed())child.destroy();
      if(ownedFocus&&!parent.isDestroyed()&&parent.isVisible())parent.focus();
      resolve(choice);
    };
    const cancel=()=>finish('dismissed');
    const parentBlur=()=>{if(!showing)cancel();};
    const ready=event=>{
      if(!trusted(event)||initialized)return;
      initialized=true;
      // A navigation can reset a factor applied to the initial blank page.
      // Set zoom on the loaded document before it measures the actual rows.
      child.webContents.setZoomFactor(zoom);
      child.webContents.send('policy-panel-init',{...appearance,selected,maxHeight:anchor.maxHeight});
    };
    const size=(event,cssHeight)=>{
      if(!trusted(event)||!initialized||!Number.isFinite(cssHeight)||cssHeight<=0)return;
      const height=Math.min(area.height,Math.max(1,Math.ceil(Math.min(cssHeight,anchor.maxHeight)*zoom)));
      const y=Math.max(area.y,Math.min(anchor.edge==='below'?anchor.y:anchor.y-height,area.y+area.height-height));
      child.setBounds({x,y,width,height});
      if(!child.isVisible()){
        if(!parent.isFocused()){cancel();return;}
        showing=true;
        child.show();
      }
    };
    const answer=(event,choice)=>{
      if(trusted(event)&&initialized&&showing&&child.isFocused()&&choices.has(choice))finish(choice,true);
    };
    ipcMain.on('policy-panel-ready',ready);ipcMain.on('policy-panel-size',size);ipcMain.on('policy-panel-choice',answer);
    parent.on('closed',cancel);parent.on('hide',cancel);parent.on('blur',parentBlur);parent.on('move',cancel);parent.on('resize',cancel);
    parent.webContents.on('did-start-loading',cancel);signal.addEventListener('abort',cancel,{once:true});
    child.once('closed',cancel);child.once('blur',cancel);child.webContents.once('render-process-gone',cancel);
    child.loadFile(file).catch(cancel);
  });
}
module.exports={policyPanelAnchor,showPolicyPanel};
