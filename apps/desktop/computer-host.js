const {app, BrowserWindow, dialog, ipcMain, screen, shell, utilityProcess} = require('electron');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const {isTrustedPage} = require('./backend');
const { computerPrincipal } = require('./computer-browser-control');
const { createApplicationLauncher } = require('./application-launcher');

// Native browser and application controls always operate on the current owner window.
function createComputerHost({parentWindow, appearance, compact, copy, loadingURL}) {
  const applicationLauncher = createApplicationLauncher({ platform: process.platform, env: process.env, shell });
  const uploadGrants = new Map();
  async function digestFile(file) {
    return await new Promise((resolve,reject)=>{const hash=crypto.createHash('sha256');const stream=fs.createReadStream(file);stream.on('data',chunk=>hash.update(chunk));stream.once('error',reject);stream.once('end',()=>resolve(hash.digest('hex')));});
  }
  async function selectComputerUpload() {
    const result=await dialog.showOpenDialog(parentWindow(),{title:copy('chooseUpload'),properties:['openFile','dontAddToRecent']});
    if(result.canceled || result.filePaths.length!==1)return null;
    const file=await fs.promises.realpath(result.filePaths[0]);const info=await fs.promises.stat(file);
    if(!info.isFile() || info.size>512*1024*1024)throw Error('computer_upload_invalid');
    const grant={id:crypto.randomUUID().replaceAll('-',''),path:file,name:path.basename(file),size:info.size,sha256:await digestFile(file)};
    uploadGrants.clear();uploadGrants.set(grant.id,grant);
    return {id:grant.id,name:grant.name,size:grant.size,sha256:grant.sha256};
  }

  const runtimeHooks = {
    fork:(module,args,options)=>{
      if(path.basename(module)==='native-managed.cjs'){
        const {palette: colors,locale}=appearance();
        const mainWindow=parentWindow();
        const palette=['surface-1','surface-2','text','muted','line'].map(key=>colors?.[key]);
        delete options.env.OFFGRID_MENU_PALETTE;
        if(palette.every(color=>/^#[0-9a-f]{6}$/i.test(color)))options.env.OFFGRID_MENU_PALETTE=palette.join(',');
        options.env.OFFGRID_MENU_LOCALE=locale;
        options.env.OFFGRID_MENU_ZOOM=String(mainWindow&&!mainWindow.isDestroyed()?mainWindow.webContents.getZoomFactor():1);
      }
      return utilityProcess.fork(module,args,options);
    },
    identity: async url => {
      const response=await fetch(url+'/api/v2/system',{redirect:'error',signal:AbortSignal.timeout(5000)});
      if(!response.ok) throw Error('service_unavailable'); return response.json();
    },
    pairing: async (service,request={}) => {
      const mainWindow=parentWindow();
      if (!mainWindow || mainWindow.isDestroyed() || !isTrustedPage(mainWindow.webContents.getURL(),service,loadingURL)) throw Error('pairing_failed');
      // Use the authenticated desktop session without extracting cookies or
      // disclosing enrollment credentials to renderer storage/IPC arguments.
      const response=await mainWindow.webContents.session.fetch(service+'/api/v2/computer/pairing',{
        method:'POST',credentials:'include',redirect:'error',headers:{'Content-Type':'application/json',Origin:service},body:JSON.stringify(request),signal:AbortSignal.timeout(10000)});
      if(!response.ok) throw Error('pairing_failed');return response.json();
    },
    task: async (service,id) => {
      const mainWindow=parentWindow();
      if(!mainWindow||mainWindow.isDestroyed()||!isTrustedPage(mainWindow.webContents.getURL(),service,loadingURL))throw Error('computer_scope_violation');
      const response=await mainWindow.webContents.session.fetch(service+'/api/v2/jobs/'+encodeURIComponent(id),{credentials:'include',redirect:'error',signal:AbortSignal.timeout(10000)});
      if(!response.ok)throw Error('computer_scope_violation');return response.json();
    },
    principal: async service => {
      const mainWindow=parentWindow();
      if(!mainWindow||mainWindow.isDestroyed()||!isTrustedPage(mainWindow.webContents.getURL(),service,loadingURL))throw Error('computer_scope_violation');
      const response=await mainWindow.webContents.session.fetch(service+'/v1/users/me',{credentials:'include',redirect:'error',signal:AbortSignal.timeout(5000)});
      return computerPrincipal(response);
    },
  };

  function register(handle, computer, computerRoot) {
    handle('computer-status', () => ({...computer.state,...computer.browserControl.status(), active:computer.ownsWorker||!!computer.pending, reviewingPolicy:!!computer.choosingPolicy, installed:fs.existsSync(path.join(computerRoot,'manifest.json'))}));
    handle('computer-browser-session-access', () => computer.browserSessionAccessStatus());
    handle('computer-browser-prepare-access', request => computer.prepareBrowserAccess(request));
    handle('computer-takeover-access', request => computer.browserControl.takeover(request));
    handle('computer-browser-resume', request => computer.browserControl.resume(request));
    handle('computer-start', request => {
      if(request?.reuseOnly&&request.uploadGrant)throw Error('computer_upload_invalid');
      const upload=request?.uploadGrant ? uploadGrants.get(request.uploadGrant) : undefined;
      if(request?.uploadGrant && !upload)throw Error('computer_upload_invalid');
      const {uploadGrant,...safe}=request??{};
      if(uploadGrant)uploadGrants.delete(uploadGrant);
      return computer.start({...safe,upload});
    });
    handle('computer-select-upload', () => selectComputerUpload());
    handle('computer-targets', request => computer.discoverNative(request));
    handle('computer-native-start', request => computer.startNative(request));
    handle('computer-desktop-start', request => computer.startDesktop(request));
    handle('computer-desktop-enable', request => computer.enableDesktopAccess(request));
    handle('computer-desktop-choose-policy', request => {
      const mainWindow=parentWindow();
      const keys=Object.keys(request??{}).sort().join(',');
      const positioned=keys==='maxHeight,mode,placement,width,workspace,x,y';
      if(process.platform!=='win32'||process.arch!=='x64'||!mainWindow?.isFocused()||
        (!positioned&&keys!=='mode,workspace,x,y')||!Number.isFinite(request.x)||!Number.isFinite(request.y)||
        positioned&&(!['above','below'].includes(request.placement)||!Number.isFinite(request.width)||request.width<=0||request.width>344||
          !Number.isFinite(request.maxHeight)||request.maxHeight<=0))throw Error('invalid_session');
      const bounds=mainWindow.getContentBounds(),zoom=mainWindow.webContents.getZoomFactor();
      const {policyPanelAnchor,showPolicyPanel}=require('./policy-panel');
      const compactArea=compact()?screen.getDisplayMatching(bounds).workArea:undefined;
      const anchor=policyPanelAnchor(request,bounds,zoom,compactArea);
      const point=screen.dipToScreenPoint({x:anchor.x,y:anchor.y});
      const placement=positioned?{edge:anchor.edge,width:anchor.width,maxHeight:anchor.maxHeight}:undefined;
      const panel=app.isPackaged&&positioned?(selected,signal)=>showPolicyPanel({BrowserWindow,ipcMain,screen},mainWindow,
        anchor,appearance(),selected,signal):undefined;
      return computer.chooseDesktopPolicy(request.workspace,{mode:request.mode,locale:appearance().locale,...point},
        placement,panel);
    });
    handle('computer-desktop-access', () => computer.desktopAccessStatus());
    handle('computer-launchable-apps', () => ({ state: 'selecting', targets: applicationLauncher.discover() }));
    handle('computer-launch-app', request => applicationLauncher.launch(request?.id));
    handle('computer-stop', () => computer.stop());
    handle('computer-stop-access', request => computer.stopAccess(request));
  }

  return {runtimeHooks, register, clearUploads: () => uploadGrants.clear()};
}

module.exports = {createComputerHost};
