const { app, dialog, ipcMain } = require('electron');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { isTrustedSender } = require('./backend');
const portableKit = require('./portable-kit.cjs');

function createPortableInstallHost({portable, runtime, window, loadingURL, showAppMessage, saveSettings, computer, execution, terminal, recovery}) {
  // Restore before React reads the new origin. Periodic edits use asynchronous
  // IPC and share the ordered writer with final close and PC installation.
  if (portable) {
    const portablePreferences = async (event, value) => {
      if (!isTrustedSender(event,window()?.webContents,runtime.url,loadingURL) || event.senderFrame.url.startsWith('file:') || !runtime.child || runtime.state.state!=='ready') return {ok:false};
      try {
        if (value !== undefined) await portableKit.savePreferences(portable,value);
        return {ok:true,values:value===undefined?portableKit.loadPreferences(portable):undefined};
      } catch (error) {
        return {ok:false,error:'USB settings could not be saved or restored. Check that the drive is connected and writable.'};
      }
    };
    ipcMain.handle('portable-preferences-save', portablePreferences);
    ipcMain.on('portable-preferences', async (event,value)=>{event.returnValue=await portablePreferences(event,value);});
  }
  let portableInstallation;
  function installPortableOnPC() {
    if (!portable || portable.installed || portableInstallation || runtime.state.state !== 'ready' || !runtime.child || runtime.maintenanceAdmissionHold) return;
    const controller = new AbortController();
    portableInstallation = {controller, done: runPortableInstall(controller.signal).finally(() => { portableInstallation = null; })};
    return portableInstallation.done;
  }
  async function runPortableInstall(signal) {
    const host = window();
    const progress = (phase, bytes=0, total=0) => {
      if (!host || host.isDestroyed()) return;
      host.setProgressBar(!phase ? -1 : total ? bytes/total : 2);
      host.webContents.send('portable-install-progress',{phase,bytes,total});
    };
    const message = options => showAppMessage(host,{...options,signal});
    try {
      const selected = await dialog.showOpenDialog(host,{title:'Choose the parent folder for OffGrid',properties:['openDirectory','createDirectory']});
      if (selected.canceled || selected.filePaths.length !== 1 || signal.aborted) return;
      const destination = path.join(selected.filePaths[0],'OffGrid');
      progress('Checking available space');
      const plan = await portableKit.planInstall(portable,destination);
      const answer = await message({type:'question',message:'Install OffGrid on this PC?',detail:'Copy the application, models, chats and settings to '+destination+' ('+(plan.payloadBytes/1e9).toFixed(1)+' GB plus your workspace). USB work pauses during the copy.',buttons:['Install','Cancel'],defaultId:0,cancelId:1});
      if (answer.response !== 0 || signal.aborted) return;
      progress('Saving your settings');
      const values = await host.webContents.executeJavaScript('Object.fromEntries(Object.keys(localStorage).filter(k=>k.startsWith("offgrid.")).map(k=>[k,localStorage.getItem(k)]))');
      await portableKit.savePreferences(portable,values);
      await saveSettings();
      runtime.maintenanceAdmissionHold = true;
      progress('Pausing USB work');
      const stoppedComputer=await computer.stop();if(stoppedComputer?.code==='stop_unconfirmed')throw Error('Computer access has not confirmed stopping');
      await execution.stop();await terminal()?.stop();await recovery.stop();
      await runtime.stopForMaintenance(runtime.child);
      signal.throwIfAborted();
      await portableKit.install(portable,destination,{signal,progress:({phase,bytes,total})=>progress(phase,bytes,total)});
      progress('');
      const done = await message({type:'info',message:'OffGrid is installed',detail:'Launch Start OffGrid.exe in '+destination+' to use this copy independently.',buttons:['Open PC copy','Return to USB'],defaultId:0,cancelId:1});
      if (done.response === 0 && !signal.aborted) {
        const child=spawn(path.join(destination,'Start OffGrid.exe'),[],{detached:true,windowsHide:true,stdio:'ignore'});
        await new Promise((resolve,reject)=>{child.once('spawn',resolve);child.once('error',reject);});
        child.unref();setImmediate(()=>app.quit());return;
      }
    } catch(error) {
      if (!signal.aborted && !host.isDestroyed()) await message({type:'error',message:'PC installation could not finish',detail:error.message});
    } finally {
      progress('');
    }
    if (signal.aborted) return;
    if (runtime.maintenanceDrained) await runtime.resumeAfterMaintenance();
    else if (!runtime.maintenanceHeld) runtime.maintenanceAdmissionHold=false;
  }
  return {install: installPortableOnPC, get active() { return portableInstallation; }};
}

module.exports = {createPortableInstallHost};
