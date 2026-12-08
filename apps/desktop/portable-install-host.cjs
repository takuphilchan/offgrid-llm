const { app, dialog, ipcMain } = require('electron');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { isTrustedSender } = require('./backend');
const portableKit = require('./portable-kit.cjs');
const {nativeWorkflowCopy,formatNative,phaseKeys}=require('./native-workflows');

function createPortableInstallHost({portable, runtime, window, loadingURL, showAppMessage, saveSettings, computer, execution, terminal, recovery, locale=()=> 'en'}) {
  const copy=()=>nativeWorkflowCopy(locale());
  // Restore before React reads the new origin. Periodic edits use asynchronous
  // IPC and share the ordered writer with final close and PC installation.
  if (portable) {
    const portablePreferences = async (event, value) => {
      if (!isTrustedSender(event,window()?.webContents,runtime.url,loadingURL) || event.senderFrame.url.startsWith('file:') || !runtime.child || runtime.state.state!=='ready') return {ok:false};
      try {
        if (value !== undefined) await portableKit.savePreferences(portable,value);
        return {ok:true,values:value===undefined?portableKit.loadPreferences(portable):undefined};
      } catch (error) {
        return {ok:false,error:value === undefined ? copy().usbRestore : copy().usbSaveTitle};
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
      host.webContents.send('portable-install-progress',{phase:phase ? copy()[phaseKeys[phase]] || phase : '',phaseKey:phaseKeys[phase],bytes,total});
    };
    const message = options => showAppMessage(host,{...options,signal});
    try {
      const selected = await dialog.showOpenDialog(host,{title:copy().chooseParent,properties:['openDirectory','createDirectory']});
      if (selected.canceled || selected.filePaths.length !== 1 || signal.aborted) return;
      const destination = path.join(selected.filePaths[0],'OffGrid');
      progress('Checking available space');
      const plan = await portableKit.planInstall(portable,destination);
      const answer = await message({type:'question',message:copy().installTitle,detail:formatNative(copy().installBody,{path:destination,size:new Intl.NumberFormat(locale(),{maximumFractionDigits:1,minimumFractionDigits:1}).format(plan.payloadBytes/1e9)}),buttons:[copy().installAction,copy().cancel],defaultId:0,cancelId:1});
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
      const done = await message({type:'info',message:copy().installedTitle,detail:formatNative(copy().installedBody,{path:destination}),buttons:[copy().openCopy,copy().returnUsb],defaultId:0,cancelId:1});
      if (done.response === 0 && !signal.aborted) {
        const child=spawn(path.join(destination,'Start OffGrid.exe'),[],{detached:true,windowsHide:true,stdio:'ignore'});
        await new Promise((resolve,reject)=>{child.once('spawn',resolve);child.once('error',reject);});
        child.unref();setImmediate(()=>app.quit());return;
      }
    } catch(error) {
      if (!signal.aborted && !host.isDestroyed()) await message({type:'error',message:copy().installFailed,detail:error.message});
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
