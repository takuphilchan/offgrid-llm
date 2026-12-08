const { app, BrowserWindow, ipcMain, dialog, Tray, Menu, nativeImage, shell, nativeTheme, screen, powerMonitor, safeStorage, globalShortcut } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const { pathToFileURL } = require('node:url');
const { isTrustedPage, isTrustedSender, fingerprintUI, workspaceChannelAllowed, workspaceURL } = require('./backend');
const { DesktopRuntime } = require('./runtime');
const { attachmentStore } = require('./attachment');
const { normalize: normalizePresentation, readCopy, languages, catalog: themeCatalog } = require('./presentation');
const {localizedCopy,overrides:localeOverrides}=require('./locale-messages');
const { createTrayFeedback } = require('./tray-feedback');
const { ComputerRuntime, parseComputerLink } = require('./computer-runtime');
const { ExecutionRuntime } = require('./execution-runtime');
const { FolderTrust } = require('./folder-trust');
const { folderTrustCopy,editorReopenCopy } = require('./folder-trust-copy');
const { spawn } = require('node:child_process');
// Verification code belongs to the application, not the unverified payload.
const { verifyPack: verifyComputerPack, verifyNativePolicyMenu, verifyNativeDesktopTask } = require(app.isPackaged ? './computer-pack/pack.cjs' : '../computer/pack.cjs');

const installerTest = require('./package.json').name === 'offgrid-desktop-install-test';
const portableKit = require('./portable-kit.cjs');
const {openDesktopProfile, reportStartupError, testArgument} = require('./desktop-profile.cjs');
const hiddenTest = process.env.OFFGRID_DESKTOP_TEST_HIDDEN === '1';
const startupError = (message, error) => reportStartupError(app, dialog, message, error, hiddenTest);
let profile;
try { profile = openDesktopProfile(app, installerTest); }
catch (error) { return startupError('Check that your OffGrid profile folder is available and writable, then reopen OffGrid.', error); }
const {name: APP_NAME, customHome, configRoot, portable} = profile;
const usesSystemIntegration = !customHome && !installerTest;
const quitForInstall = process.argv.includes('--offgrid-quit-for-install');
// A second process requests a normal, bounded app shutdown. If no desktop is
// running, this command exits without creating a window or starting a service.
if (!app.requestSingleInstanceLock({ quitForInstall }) || quitForInstall) return app.exit(0);

const portValue = testArgument(installerTest, '--offgrid-test-port') || process.env.OFFGRID_PORT || '11611';
const port = /^\d+$/.test(portValue) && Number(portValue) > 0 && Number(portValue) <= 65535 ? Number(portValue) : 11611;
const LOADING_URL = pathToFileURL(path.join(__dirname, 'loading.html')).href;
const uiDir = app.isPackaged ? path.join(process.resourcesPath, 'ui') : path.join(__dirname, '../web/dist');
const binaryRoot = app.isPackaged ? path.join(process.resourcesPath, 'bin') : path.join(__dirname, '../../build', { win32: 'windows', darwin: 'macos', linux: 'linux' }[process.platform]);
const binaryName = process.platform === 'win32' ? 'offgrid.exe' : process.platform === 'darwin' ? 'offgrid-' + (process.arch === 'arm64' ? 'arm64' : 'amd64') : 'offgrid';
const workspace = root => ({ config: root, models: path.join(root, 'models'), data: path.join(root, 'data') });
const runtime = new DesktopRuntime({
  portable: Boolean(portable), childEnvironment: portable ? portableKit.environment(portable) : undefined,
  stopGraceMs: portable ? 45000 : undefined,
  ownedStdio: true,
  url: 'http://127.0.0.1:' + port, version: app.getVersion(), binary: path.join(binaryRoot, binaryName), uiDir,
  workspace: portable ? {...workspace(configRoot),models:portable.models} : workspace(configRoot), isolatedWorkspace: workspace(path.join(configRoot, 'desktop-workspace')),
  attachments: portable ? undefined : attachmentStore(configRoot),
  onIdentityChange: async () => {
    computerHost.clearUploads();
    await execution.stop();
    if(execution.child||execution.pending||execution.state==='uncertain')throw Error('Execution access could not be stopped for the changed workspace');
    await computer.stop();
    if (computer.ownsWorker || computer.pending || computer.stopping) throw Error('Computer access could not be stopped for the changed workspace');
  },
  uiBuildID: fs.existsSync(path.join(uiDir, 'index.html')) ? fingerprintUI(fs.readFileSync(path.join(uiDir, 'index.html'))) : null
});
let mainWindow = null;
let startupMoves;
let terminal = null;
let workspaceNavigationPending = false;
let enteringWorkspace = false;
let tray = null;
let quitting = false;
let shutdownComplete = false;
let portableQuitPreferences, portableQuitWrite;
let saveTimer;
let saveQueue = Promise.resolve();
let windowCreation;
let computerRequested = process.argv.map(parseComputerLink).find(Boolean);
const computerRoot = app.isPackaged ? path.join(process.resourcesPath,'computer') : path.join(__dirname,'../../build/computer-runtime',`${{win32:'win',darwin:'mac',linux:'linux'}[process.platform]}-${process.arch}`);
let computerCopy;
const computerText = () => localizedCopy(computerCopy??{},presentation.locale,'i18n/computer-experience:copy');
const computerHost = require('./computer-host').createComputerHost({
  parentWindow: () => mainWindow, compact: () => commandWindow.snapshot().mode === 'compact',
  appearance: () => ({locale:presentation.locale, direction:languages[presentation.locale].direction, palette:terminalPalette()}),
  copy: key => copy(key), loadingURL: LOADING_URL,
});
const computer = new ComputerRuntime({
  root: computerRoot, directory:path.join(portable?.hostRoot || configRoot,'computer'),
  ...computerHost.runtimeHooks,
  browserWorkspaceRoots:()=>{
    if(execution.pending||execution.child&&!execution.resource||execution.state==='uncertain')throw Error('execution_scope_unavailable');
    return execution.resource?[execution.resource.root]:[];
  },
  service:()=> { if(runtime.state.state!=='ready'||runtime.maintenanceAdmissionHold) throw Error('service_unavailable'); return runtime.url; },
  verify: async root => { try { await verifyComputerPack(root); } catch { throw Error('pack_invalid'); } },
  verifyMenu: verifyNativePolicyMenu,
  verifyDesktopReuse: verifyNativeDesktopTask,
  confirm: async (origin, service, networkMode, approvalMode, scope,owner,prepareOnly=false) => {
    const text=computerText();
    const ownerDetails=owner?`\n${copy('account')}: ${owner.actor}\n${owner.workspace}`:'';
    const result=await showAppMessage(mainWindow,{type:'question',title:text.consentTitle,message:text.consentTitle,
      detail:`${service}${ownerDetails}\n\n${text.website}\n${prepareOnly?scope.origins.join('\n'):[origin,...scope.origins.filter(site=>site!==origin)].join('\n')}\n\n${copy('approvalPolicy')}: ${copy(({ask_every_time:'askEveryTime',scoped_changes:'scopedChanges',full_task:'fullTask'})[approvalMode]??'askEveryTime')}\n\n${prepareOnly?text.rememberSites:scope.maxTabs===8?text.workspaceConsent:text.consentBody}${networkMode==='trusted-vpn'?'\n\n'+text.networkWarning:''}`,buttons:[text.cancel,text.allow],defaultId:0,cancelId:0,noLink:true,...(owner&&!prepareOnly?{checkboxLabel:text.rememberSites,checkboxChecked:false}:{})});
    return result.response===1?(prepareOnly||owner&&result.checkboxChecked?'remember':true):false;
  }
});
// Installed-app discovery and launch stay in the trusted main process. The
// renderer receives opaque catalog IDs only; it can never provide a path or
// executable command to the host.
const executionRoot=app.isPackaged?path.join(process.resourcesPath,'execution-runtime'):path.join(__dirname,'../../build/execution-runtime',`${{win32:'win',darwin:'mac',linux:'linux'}[process.platform]}-${process.arch}`);
async function executionFetch(service,endpoint,method='GET'){
  if(!mainWindow||mainWindow.isDestroyed()||!isTrustedPage(mainWindow.webContents.getURL(),service,LOADING_URL))throw Error('execution_scope_changed');
  const response=await mainWindow.webContents.session.fetch(service+endpoint,{method,credentials:'include',redirect:'error',headers:method==='POST'?{'Content-Type':'application/json',Origin:service}:{},...(method==='POST'?{body:'{}'}:{}),signal:AbortSignal.timeout(10000)});
  if(!response.ok)throw Error('execution_service_unavailable');return response.json();
}
const folderTrust=new FolderTrust(path.join(portable?.hostRoot || configRoot,'folder-trust'),safeStorage);
const execution=new ExecutionRuntime({trust:folderTrust,root:executionRoot,directory:path.join(portable?.hostRoot || configRoot,'execution-hosts'),protectedDirectories:[path.join(configRoot,'computer'),...(portable?[portable.root]:[])],version:app.getVersion(),spawn,
  approveEditorReopen:process.platform==='win32'?async folder=>{
    const [message,details,saveOnly,allow]=editorReopenCopy(presentation.locale);
    return (await showAppMessage(mainWindow,{type:'question',message,detail:`${details}\n\n${folder}`,buttons:[saveOnly,allow],defaultId:0,cancelId:0,noLink:true})).response===1;
  }:undefined,
  service:()=>{if(runtime.state.state!=='ready'||runtime.maintenanceAdmissionHold)throw Error('execution_service_unavailable');return runtime.url;},
  identity:service=>executionFetch(service,'/api/v2/system'),
  principal:async service=>{const account=await executionFetch(service,'/v1/users/me');if(account.auth_required===false)return 'local-admin';if(account.auth_required===true&&account.authenticated===true&&typeof account.user?.id==='string'&&account.user.id)return account.user.id;throw Error('execution_scope_changed');},
  pairing:service=>executionFetch(service,'/api/v2/execution/pairing','POST'),
  verify:root=>require('./execution-pack.cjs').verify(root,app.getVersion(),process.platform,process.arch),
  choose:async()=>{const chosen=await dialog.showOpenDialog(mainWindow,{properties:['openDirectory','dontAddToRecent'],title:copy('chooseWorkspace')});return chosen.canceled||chosen.filePaths.length!==1?null:fs.promises.realpath(chosen.filePaths[0]);},
  confirm:async({folder,permissions,service,actor,canRemember})=>{const mode=copy(permissions.processes?'workspaceCommands':permissions.write?'workspaceWrite':'workspaceRead');const result=await showAppMessage(mainWindow,{type:'question',title:copy('workspaceAccessTitle'),message:copy('workspaceAccessTitle'),detail:`${folder}\n${service}\n${copy('account')}: ${actor}\n\n${mode}\n\n${copy('workspaceLifetime')}`,buttons:[copy('cancel'),copy('allowAccess')],defaultId:0,cancelId:0,noLink:true,...(canRemember?{checkboxLabel:folderTrustCopy(presentation.locale).remember,checkboxChecked:false}:{})});return result.response===1?(result.checkboxChecked?'remember':true):false;}
});
execution.on('status',()=>{if(app.isReady()&&presentationCopy)updateMenus();});
require('./saved-document-handoff').bindSavedDocumentHandoff(computer,execution);
computer.on('status',()=>{
  if (app.isReady() && presentationCopy) updateMenus();
  if(mainWindow&&!mainWindow.isDestroyed()&&!mainWindow.webContents.isDestroyed()) {
    mainWindow.webContents.send('computer-status-changed');
  }
});
app.on('open-url',(event,url)=>{ event.preventDefault(); const request=parseComputerLink(url);if(request){computerRequested=request;if(app.isReady()){showWindow();showWorkspace();}} });
const statePath = path.join(configRoot, 'window-state.json');
const presentationPath = path.join(configRoot, 'desktop-presentation.json');
let presentation = normalizePresentation({});
let presentationCopy;
const terminalPalette = () => {const mode=effectiveTheme();const id=presentation.appearance?.[mode]??'offgrid';const tokens=themeCatalog.themes[id]?.[mode];return tokens?{...tokens,ansi:themeCatalog.terminal[id]?.[mode]}:undefined;};
let presentationQueue = Promise.resolve();
const copy = key => localizedCopy(presentationCopy??{},presentation.locale,'desktop/presentation')[key] ?? key;
const nativeCopy = () => ({...require('./native-workflows').nativeWorkflowCopy(presentation.locale),bridge:require('./recovery-messages').recoveryCopy(presentation.locale).bridge});
const localizedStartup = state => require('./recovery-messages').localizeRecovery(state,presentation.locale,localizedCopy(presentationCopy??{},presentation.locale,'desktop/presentation'));
const reportTrayBackground = createTrayFeedback({ platform: process.platform, tray: () => tray, copy });
const effectiveTheme = () => presentation.theme === 'system' ? (nativeTheme.shouldUseDarkColors ? 'dark' : 'light') : presentation.theme;
const showAppMessage = (parent,options) => require('./app-dialog').showAppDialog({BrowserWindow,ipcMain,screen},parent,{buttons:[copy('close')],...options},()=>({theme:effectiveTheme(),palette:terminalPalette(),locale:presentation.locale,direction:languages[presentation.locale].direction,reduceMotion:presentation.appearance?.reduceMotion===true}));
const presentationSnapshot = () => ({ ...presentation, palette: terminalPalette(), effectiveTheme: effectiveTheme(), direction: languages[presentation.locale].direction, windowControls: Object.values(localizedCopy(require('./window-controls.json'),presentation.locale,'desktop/window-controls')), nativeCopy:nativeCopy(), copy: {...localizedCopy(presentationCopy??{},presentation.locale,'desktop/presentation'),desktop:nativeCopy().desktop}, startupOverrides:localeOverrides[presentation.locale]?.['desktop/startup-welcome'] });
let commandCopy = {};
let talkLabels = {};
const talkIndicator = require('./talk-indicator').createTalkIndicator({BrowserWindow,screen,owner:()=>mainWindow,labels:()=>talkLabels[presentation.locale] ?? talkLabels.en});
const commandLabel = () => commandCopy[presentation.locale]?.[0] ?? commandCopy.en?.[0] ?? 'Quick window';
const commandPreferencePath = path.join(configRoot, 'command-window.json');
let commandPreferenceQueue = Promise.resolve();
const commandTransitions = require('./command-window-motion').createCommandTransitionBridge();
const commandMotion = require('./command-window-motion').createCommandWindowMotion({
  prepare: commandTransitions.prepare, reducedMotion: () => presentation.appearance?.reduceMotion === true
});
const commandPopup = require('./command-popup').createCommandPopup({BrowserWindow,screen,parentWindow:()=>mainWindow,
  available:()=>commandWindow.snapshot().mode==='compact' && runtime.state.state==='ready' && !quitting && !workspaceNavigationPending,
  hidden:()=>hiddenTest});
const commandWindow = require('./command-window').createCommandWindow({ window: () => mainWindow, screen, globalShortcut,
  ready: () => runtime.state.state === 'ready' && !quitting && !workspaceNavigationPending,
  hideTerminal: () => terminal?.hide(), motion: commandMotion,
  changed: value => { if (value.mode!=='compact') commandPopup.close(); if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('command-window-state', value); }
});

async function loadWindowState() {
  const defaults = { width: 1400, height: 900 };
  try {
    const state = JSON.parse(await fs.promises.readFile(statePath, 'utf8'));
    if (![state.width, state.height].every(Number.isFinite)) return defaults;
    const bounds = { width: Math.max(760, Math.min(3840, state.width)), height: Math.max(560, Math.min(2160, state.height)) };
    if ([state.x, state.y].every(Number.isFinite) && screen.getAllDisplays().some(({ workArea: a }) =>
      state.x + bounds.width > a.x && state.x < a.x + a.width && state.y + bounds.height > a.y && state.y < a.y + a.height)) {
      Object.assign(bounds, { x: state.x, y: state.y });
    }
    return { ...bounds, isMaximized: state.isMaximized === true };
  } catch { return defaults; }
}

function saveWindowState() {
  if (!mainWindow || mainWindow.isDestroyed()) return saveQueue;
  const fullState = commandWindow.fullState();
  const state = fullState ? { ...fullState.bounds, isMaximized: fullState.maximized } : { ...mainWindow.getNormalBounds(), isMaximized: mainWindow.isMaximized() };
  saveQueue = saveQueue.then(async () => {
    await fs.promises.mkdir(configRoot, { recursive: true });
    await fs.promises.writeFile(statePath + '.tmp', JSON.stringify(state));
    await fs.promises.rename(statePath + '.tmp', statePath);
  }).catch(() => console.warn('Window geometry could not be saved.'));
  return saveQueue;
}

function showWindow() {
  if (!mainWindow || mainWindow.isDestroyed()) return void createWindow();
  commandWindow.expand();
}

function safeExternal(value) {
  try { const url = new URL(value); return !url.username && !url.password && ['https:', 'http:', 'mailto:'].includes(url.protocol); }
  catch { return false; }
}

function showWorkspace() {
  if (!mainWindow || mainWindow.isDestroyed() || runtime.state.state !== 'ready' || quitting || workspaceNavigationPending || enteringWorkspace) return;
  const current = mainWindow.webContents.getURL();
  if (current.startsWith(LOADING_URL) || computerRequested) {
    const suffix=computerRequested ? (computerRequested.task ? `#/agents/task/${computerRequested.task}` : '#/agents') : ''; computerRequested=undefined;
    enteringWorkspace = true;
    void mainWindow.loadURL(workspaceURL(runtime.url, runtime.state.uiBuildID, suffix)).catch(() => {}).finally(() => { enteringWorkspace = false; });
  }
}

runtime.on('status', status => {
  if (!mainWindow || mainWindow.isDestroyed() || quitting) return;
  mainWindow.webContents.send('startup-state', localizedStartup(status));
  if (status.state === 'ready') showWorkspace();
  else if (status.state === 'error' && !mainWindow.webContents.getURL().startsWith(LOADING_URL)) {
    if (!hiddenTest) commandWindow.expand();
    void mainWindow.loadFile(path.join(__dirname, 'loading.html'));
  }
});

function createWindow() {
  if (windowCreation) return windowCreation;
  if (mainWindow && !mainWindow.isDestroyed()) return Promise.resolve();
  windowCreation = createMainWindow().finally(() => { windowCreation = null; });
  return windowCreation;
}

async function createMainWindow() {
  const state = await loadWindowState();
  if (quitting) return;
  const showOnCreate = !hiddenTest;
  // Both startup documents in this window animate against the same clock.
  const initialPresentation = {...presentationSnapshot(), startupStartedAt: Date.now()};
  mainWindow = new BrowserWindow({
    ...state, minWidth: 760, minHeight: 560, title: APP_NAME, show: false, autoHideMenuBar: !portable,
    icon: path.join(__dirname, 'assets/icon.png'),
    ...require('./branding.cjs').windowChrome(process.platform, effectiveTheme(), terminalPalette()),
    webPreferences: { nodeIntegration: false, contextIsolation: true, sandbox: true, preload: path.join(__dirname, 'preload.js'), backgroundThrottling: true, spellcheck: true, additionalArguments: ['--offgrid-presentation=' + Buffer.from(JSON.stringify(initialPresentation)).toString('base64'), ...(portable ? ['--offgrid-portable', ...(portable.installed ? ['--offgrid-pc-copy'] : [])] : [])] }
  });
  terminal = require('./terminal-dock').createTerminalDock({admit:()=>!runtime.maintenanceAdmissionHold,electron:require('electron'),showMessage:showAppMessage,window:mainWindow,host:app.isPackaged?path.join(process.resourcesPath,'terminal-runtime','offgrid-terminal-host.exe'):path.join(__dirname,'../../build/terminal-runtime/win-x64/offgrid-terminal-host.exe'),cli:path.join(binaryRoot,binaryName),service:()=>runtime.url,environment:portable ? portableKit.environment(portable) : process.env,presentation:()=>({theme:effectiveTheme(),locale:presentation.locale,palette:terminalPalette(),reduceMotion:presentation.appearance?.reduceMotion===true,translations:localeOverrides[presentation.locale]?.['desktop/terminal']??{}})});
  const openingWindow = mainWindow;
  mainWindow.on('blur',talkIndicator.refresh);
  mainWindow.on('focus',talkIndicator.refresh);
  mainWindow.on('hide',talkIndicator.reset);
  mainWindow.on('minimize',talkIndicator.reset);
  mainWindow.on('closed',talkIndicator.reset);
  const firstPaint = new Promise(resolve => openingWindow.once('ready-to-show', resolve));
  mainWindow.webContents.setWindowOpenHandler(details => {
    const {url} = details;
    if (url==='about:blank' || details.frameName?.startsWith('offgrid-composer-')) return commandPopup.open(openingWindow,details);
    if (safeExternal(url)) void shell.openExternal(url);
    return { action: 'deny' };
  });
  mainWindow.webContents.on('will-navigate', (event, url) => {
    if (isTrustedPage(url, runtime.url, LOADING_URL)) return;
    event.preventDefault();
    if (safeExternal(url)) void shell.openExternal(url);
  });
  // Full document reloads can reach a replaced service. Hash navigation does
  // not make a network request. Block the bridge while reassessing a reload.
  mainWindow.webContents.session.webRequest.onBeforeRequest((details, callback) => {
    const contents = mainWindow?.webContents;
    if (!contents || details.webContentsId !== contents.id || details.resourceType !== 'mainFrame' ||
        !isTrustedPage(details.url, runtime.url, LOADING_URL) || details.url.startsWith('file:') ||
        contents.getURL().startsWith(LOADING_URL)) return callback({});
    workspaceNavigationPending = true;
    void runtime.connect().then(status => {
      callback({ cancel: status.state !== 'ready' });
      if (status.state !== 'ready' && mainWindow && !mainWindow.isDestroyed()) void mainWindow.loadFile(path.join(__dirname, 'loading.html'));
    }).catch(() => callback({cancel:true})).finally(() => { workspaceNavigationPending = false; });
  });
  mainWindow.webContents.on('did-fail-load', (_event, code, _description, _url, isMainFrame) => {
    if (code === -3 || !isMainFrame || quitting) return;
    runtime.publish({ state: 'error', reason: 'The workspace page could not load. Retry to check the service and reopen it.' });
    if (!mainWindow.webContents.getURL().startsWith(LOADING_URL)) void mainWindow.loadFile(path.join(__dirname, 'loading.html'));
  });
  mainWindow.webContents.on('render-process-gone', () => {
    talkIndicator.reset();
    recovery.invalidate();
    void computer.stop();
    void execution.stop();
    runtime.publish({ state: 'error', reason: 'The workspace window stopped responding. Retry to reopen it; the service and saved work have not been stopped.' });
    void mainWindow.loadFile(path.join(__dirname, 'loading.html'));
  });
  mainWindow.webContents.on('did-start-navigation',(_event,_url,isInPlace,isMainFrame)=>{if(isMainFrame&&!isInPlace){talkIndicator.reset();recovery.invalidate();}});
  mainWindow.on('closed',()=>recovery.invalidate());
  for (const event of ['maximize','unmaximize']) {
    mainWindow.on(event,()=>mainWindow.webContents.send('window-chrome-state',mainWindow.isMaximized()));
  }
  for (const event of ['resize', 'move', 'maximize', 'unmaximize']) {
    mainWindow.on(event, () => { clearTimeout(saveTimer); saveTimer = setTimeout(saveWindowState, 500); });
  }
  mainWindow.on('close', event => {
    if (portable && !shutdownComplete) { event.preventDefault(); if (!quitting) app.quit(); return; }
    void saveWindowState();
    // Do not strand failed first launches invisibly in the tray.
    if (!quitting && process.platform !== 'darwin' && runtime.state.state === 'ready' && tray) {
      event.preventDefault();
      mainWindow.webContents.send('command-window-dismiss');
      mainWindow.hide();
      reportTrayBackground();
    }
  });
  mainWindow.on('closed', () => { mainWindow = null; startupMoves = undefined; });
  // Render first. Backend discovery/startup never blocks creation of the window.
  await openingWindow.loadFile(path.join(__dirname, 'loading.html'));
  // On a visible launch, present the local entrance before backend discovery
  // can replace it with a workspace or a recovery screen.
  if (showOnCreate) {
    await firstPaint;
    if (quitting || openingWindow.isDestroyed()) return;
    if (state.isMaximized) openingWindow.maximize();
    openingWindow.show();
  }
  showWorkspace();
}

async function manageFolderTrust(){
  const text=folderTrustCopy(presentation.locale);
  try{
    const records=await folderTrust.list();
    if(!records.length){await showAppMessage(mainWindow,{type:'info',message:text.empty});return;}
    for(const record of records){
      const level=['read','write','processes'].filter(key=>record.permissions[key]).map(key=>text.permissions[['read','write','processes'].indexOf(key)]).join(' · ');
      const answer=await showAppMessage(mainWindow,{type:'question',message:text.title,detail:`${record.root}\n${record.host}\n${record.service}\n${record.actor}\n${level}\n\n${text.notice}`,buttons:[text.done,text.forget,text.next],defaultId:0,cancelId:0,noLink:true});
      if(answer.response===0)return;if(answer.response===1)await folderTrust.revoke(record.id);
    }
  }catch{await showAppMessage(mainWindow,{type:'error',message:text.error});}
}

function updateMenus() {
  const role=(name,key=name)=>({role:name,label:copy(key)});
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    ...(process.platform === 'darwin' ? [{ role: 'appMenu' }] : []),
    { label: copy('file'), submenu: [
      ...(portable && !portable.installed ? [{label:nativeCopy().installAction,click:()=>void portableInstaller.install()}, {type:'separator'}] : []),
      { label: commandLabel(), click: () => commandWindow.open() },
      { label: computerText()?.stop ?? 'Stop browser assistance', enabled:!!(computer.ownsWorker || computer.pending || computer.browserAccess), click:()=>void computer.stop() },
      { label:copy('stopWorkspace'),enabled:!!execution.child||execution.pending,click:()=>void execution.stop() },
      { label:folderTrustCopy(presentation.locale).manage,click:()=>void manageFolderTrust() },
      { type: 'separator' },
      role(process.platform === 'darwin' ? 'close' : 'quit')
    ] },
    { label:copy('editMenu'),submenu:[role('undo'),role('redo'),{type:'separator'},role('cut'),role('copy'),role('paste'),role('selectAll')] }, { label:copy('viewMenu'), submenu: [{ label: require('./terminal-translations').text(presentation.locale,'Terminals'), accelerator: 'CommandOrControl+`', click: () => void terminal?.toggle().catch(error => showAppMessage(mainWindow,{type:'error',message:error.message})) }, {type:'separator'}, role('reload'),role('toggleDevTools','developerTools'), {type:'separator'},role('resetZoom'),role('zoomIn'),role('zoomOut'),role('togglefullscreen','fullscreen')] }, { role: 'windowMenu',label:copy('windowMenu') },
    { role: 'help',label:copy('helpMenu'), submenu: [{ label: copy('guide'), click: () => void shell.openExternal('https://github.com/takuphilchan/offgrid-llm/blob/main/docs/setup/desktop-startup.md') }] }
  ]));
  tray?.setContextMenu(Menu.buildFromTemplate([
    { label: commandLabel(), click: () => commandWindow.open() },
    { label: copy('open'), click: showWindow },
    { label: computerText()?.stop ?? 'Stop browser assistance', enabled:!!(computer.ownsWorker || computer.pending || computer.browserAccess), click:()=>void computer.stop() },
    { label:copy('stopWorkspace'),enabled:!!execution.child||execution.pending,click:()=>void execution.stop() },
      { label:folderTrustCopy(presentation.locale).manage,click:()=>void manageFolderTrust() },
    { type: 'separator' },
    { label: copy('quit'), click: () => app.quit() }
  ]));
}

function createTray() {
  if (portable) return;
  try {
    const getIcon=()=>require('./tray-icon').trayIcon({nativeImage,nativeTheme});
    const icon = getIcon();
    tray = new Tray(icon);
    nativeTheme.on('updated',()=>{if(tray&&!tray.isDestroyed())tray.setImage(getIcon());});
    tray.setToolTip(APP_NAME);
    tray.on('click', showWindow);
  } catch { console.warn('System tray is unavailable; closing the window will quit OffGrid.'); }
}

function assertTrustedIPC(event, channel, startupOnly = false) {
  if (!isTrustedSender(event, mainWindow?.webContents, runtime.url, LOADING_URL) ||
      (startupOnly && event.senderFrame.url !== LOADING_URL)) throw new Error('Untrusted desktop IPC sender');
  const loading = event.senderFrame.url === LOADING_URL;
  if (!workspaceChannelAllowed(channel, runtime.state.state === 'ready'&&!runtime.maintenanceAdmissionHold, loading)) throw new Error('Desktop workspace access is not ready');
}

function handleTrustedIPC(channel, handler, startupOnly = false) {
  ipcMain.handle(channel, (event, ...args) => {
    assertTrustedIPC(event, channel, startupOnly);
    return handler(...args);
  });
}

handleTrustedIPC('get-api-url', () => runtime.url);
handleTrustedIPC('talk-indicator', phase => talkIndicator.set(phase));
const recovery=require('./workspace-maintenance-host').createWorkspaceRecovery({runtime,dialog,window:()=>mainWindow,showMessage:showAppMessage,locale:()=>presentation.locale,computer,execution,terminal:()=>terminal,handle:handleTrustedIPC});
const portableInstaller = require('./portable-install-host.cjs').createPortableInstallHost({
  portable, runtime, window: () => mainWindow, loadingURL: LOADING_URL, showAppMessage,
  locale: () => presentation.locale,
  saveSettings: async () => { await saveWindowState(); await presentationQueue; await commandPreferenceQueue.catch(() => {}); },
  computer, execution, terminal: () => terminal, recovery,
});
// Only the isolated preload caption exposes these buttons. No contextBridge
// window-control method is provided to service content.
handleTrustedIPC('window-chrome-action', action => require('./branding.cjs').controlWindow(mainWindow, action, commandWindow.snapshot().mode === 'compact'));
handleTrustedIPC('window-chrome-state', () => mainWindow.isMaximized());
handleTrustedIPC('portable-install', () => portableInstaller.install());
handleTrustedIPC('command-window-status', () => commandWindow.snapshot());
handleTrustedIPC('command-window-open', () => commandWindow.open());
handleTrustedIPC('command-window-expand', () => commandWindow.expand());
handleTrustedIPC('command-window-dismiss', () => commandWindow.dismiss());
handleTrustedIPC('command-window-layout', value => commandWindow.setLayout(value?.layout, {prepared:value?.prepared === true, reduceMotion:value?.reduceMotion === true}, value?.menu));
handleTrustedIPC('command-popup-prepare', anchor => commandPopup.prepare(anchor));
handleTrustedIPC('command-popup-update', (name,size) => commandPopup.update(name,size));
handleTrustedIPC('command-popup-dismiss', name => commandPopup.dismiss(name));
// Chromium can open the native picker before an asynchronous host request
// arrives. Arm blur handling before returning to the input's default action.
ipcMain.on('command-popup-file-dialog', (event,name,open) => {
  try {
    assertTrustedIPC(event,'command-popup-file-dialog');
    event.returnValue = commandPopup.fileDialog(name,open);
  } catch { event.returnValue = false; }
});
handleTrustedIPC('command-window-transition-ready', value => {
  const settled = commandMotion.settled;
  return commandTransitions.acknowledge(value) ? settled : undefined;
});
handleTrustedIPC('command-window-configure', value => {
  if (!value || typeof value.shortcut !== 'string') throw Error('invalid_command_shortcut');
  // Serialize native registration with the preference write. Report disk failure
  // instead of claiming the shortcut survives restart.
  commandPreferenceQueue = commandPreferenceQueue.catch(() => {}).then(async () => {
    if (quitting) throw Error('desktop_shutting_down');
    return require('./command-window').saveShortcut(value.shortcut, async shortcut => {
      await fs.promises.mkdir(configRoot, {recursive: true});
      await fs.promises.writeFile(commandPreferencePath + '.tmp', JSON.stringify({shortcut}));
      await fs.promises.rename(commandPreferencePath + '.tmp', commandPreferencePath);
    }, shortcut => quitting ? commandWindow.snapshot() : commandWindow.configure(shortcut));
  });
  return commandPreferenceQueue;
});
handleTrustedIPC('get-app-version', () => app.getVersion());
handleTrustedIPC('get-server-status', () => runtime.state.state === 'ready');
handleTrustedIPC('get-backend-info', () => localizedStartup(runtime.snapshot()));
handleTrustedIPC('execution-start', request=>execution.start(request));
handleTrustedIPC('execution-status', ()=>execution.status());
handleTrustedIPC('execution-stop', ()=>execution.stop());
computerHost.register(handleTrustedIPC, computer, computerRoot);
handleTrustedIPC('terminal-open', async () => {try{return await terminal.open();}catch(error){if(!quitting&&mainWindow&&!mainWindow.isDestroyed()&&error.message!=='terminal_stopping')await showAppMessage(mainWindow,{type:'error',message:copy('terminalFailure'),detail:error.message});return {visible:false};}});
handleTrustedIPC('terminal-status', () => ({available:terminal?.sessions.available()===true}));
handleTrustedIPC('terminal-layout', value => terminal.setWorkspaceBounds(value));
handleTrustedIPC('terminal-overlay', value => terminal.setOverlayActive(value));
handleTrustedIPC('terminal-hide', () => terminal.hide());
handleTrustedIPC('terminal-context-response', (id,accepted) => terminal.acknowledgeContext(id,accepted));
handleTrustedIPC('get-presentation', () => ({...presentationSnapshot(),startupMoves}));
// Only the packaged startup page can carry a round to the workspace.
handleTrustedIPC('startup-game', moves => {
  if (typeof moves === 'string' && /^[0-8]{0,5}$/.test(moves)) startupMoves = moves;
},true);
handleTrustedIPC('set-presentation', value => {
  // Only appearance/language preferences: no caller-provided file paths or commands.
  if (!value || !['light', 'dark', 'system'].includes(value.theme) || typeof value.locale !== 'string' || !Object.hasOwn(languages, value.locale)) throw new Error('Invalid presentation preferences');
  const next = normalizePresentation(value);
  presentationQueue = presentationQueue.catch(() => {}).then(async () => {
    await fs.promises.mkdir(configRoot, { recursive: true });
    await fs.promises.writeFile(presentationPath + '.tmp', JSON.stringify(next), { mode: 0o600 });
    await fs.promises.rename(presentationPath + '.tmp', presentationPath);
    presentation = next;
    nativeTheme.themeSource = presentation.theme;
    require('./branding.cjs').updateChrome(mainWindow, process.platform, effectiveTheme(), terminalPalette());
    updateMenus();
    terminal?.appearance();
  });
  return presentationQueue;
});
handleTrustedIPC('startup-retry', () => runtime.connect().then(localizedStartup), true);
handleTrustedIPC('startup-local', async () => {
  return localizedStartup(await runtime.connect(true));
}, true);
handleTrustedIPC('startup-browser', async () => {
  if (!runtime.state.canOpenBrowser) throw new Error('No identified external OffGrid workspace is available');
  await shell.openExternal(runtime.url + '/ui/');
}, true);
handleTrustedIPC('startup-help', () => shell.openExternal('https://github.com/takuphilchan/offgrid-llm/blob/main/docs/setup/desktop-startup.md'), true);
handleTrustedIPC('get-paths', () => {
  if (!runtime.child) throw new Error('Paths belong to the externally managed service, not the desktop host');
  return { ...runtime.workspace };
});
handleTrustedIPC('select-directory', async () => {
  const result = await dialog.showOpenDialog(mainWindow, { properties: ['openDirectory'], title: copy('directory') });
  return result.canceled ? null : result.filePaths[0] || null;
});
handleTrustedIPC('get-system-theme', () => nativeTheme.shouldUseDarkColors ? 'dark' : 'light');
nativeTheme.on('updated', () => {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  const theme = nativeTheme.shouldUseDarkColors ? 'dark' : 'light';
  require('./branding.cjs').updateChrome(mainWindow, process.platform, effectiveTheme(), terminalPalette());
  mainWindow.webContents.send('system-theme-changed', theme);
  terminal?.appearance();
});
app.on('second-instance', (_event, _argv, _directory, request) => {
  if (request?.quitForInstall === true) app.quit();
  else { const request=_argv.map(parseComputerLink).find(Boolean);if(request)computerRequested=request; showWindow(); showWorkspace(); }
});
app.whenReady().then(async () => {
  if (process.platform === 'win32') app.setAppUserModelId('com.offgrid.llm.desktop');
  presentationCopy = readCopy(uiDir);
  try { talkLabels = JSON.parse(await fs.promises.readFile(path.join(uiDir,'desktop-talk.json'),'utf8')); } catch { /* Older workspace bundles retain the in-app status. */ }
  try { commandCopy = JSON.parse(await fs.promises.readFile(path.join(uiDir, 'desktop-command.json'), 'utf8')); } catch { /* Older UI retains the tray entry and explicit settings capability. */ }
  computerCopy = JSON.parse(await fs.promises.readFile(path.join(uiDir,'computer-experience.json'),'utf8'));
  try { presentation = normalizePresentation(JSON.parse(await fs.promises.readFile(presentationPath, 'utf8')), app.getLocale().split('-')[0]); }
  catch { presentation = normalizePresentation({}, app.getLocale().split('-')[0]); }
  // Chromium popup controls and the renderer must use the same appearance,
  // including when OffGrid's explicit choice differs from the OS preference.
  nativeTheme.themeSource = presentation.theme;
  await createWindow();
  let shortcut = 'CommandOrControl+Shift+Space';
  try { const preference = JSON.parse(await fs.promises.readFile(commandPreferencePath, 'utf8')); if (preference.shortcut === '' || require('./command-window').shortcuts.includes(preference.shortcut)) shortcut = preference.shortcut; } catch {}
  // Isolated tests never register a shortcut on the user's real desktop.
  if (usesSystemIntegration) commandWindow.configure(shortcut);
  // Qualification/alternate profiles must not change the user's default handler.
  if(app.isPackaged && usesSystemIntegration) app.setAsDefaultProtocolClient('offgrid');
  const stopDeviceSession = () => {
    talkIndicator.reset();
    if (mainWindow && !mainWindow.webContents.isDestroyed()) mainWindow.webContents.send('command-window-dismiss');
    recovery.invalidate();
    void computer.stop();
    void execution.stop();
  };
  powerMonitor.on('lock-screen',stopDeviceSession);
  powerMonitor.on('suspend',stopDeviceSession);
  // Cookie removal/replacement includes logout and account changes. Do not let
  // an old actor's host permission survive until a renderer happens to refresh.
  mainWindow.webContents.session.cookies.on('changed',(_event,cookie)=>{
    if(cookie.name==='session')recovery.invalidate();
    if(cookie.name==='session'&&(computer.desktopAccess||computer.browserAccess||computer.pending||computer.browserControl.context))void computer.stop();
    if(cookie.name==='session')void execution.stop();
  });
  mainWindow.on('unresponsive', () => { void computer.stop();void execution.stop(); });
  createTray();
  updateMenus();
  // A normal launch always reconnects to the authoritative local workspace.
  // An isolated workspace is an explicit, session-scoped recovery action only;
  // it must never silently replace the user's service, models or history.
  void runtime.connect(false);
  app.on('activate', showWindow);
}).catch(error => startupError('OffGrid could not open the desktop workspace.', error));
app.on('window-all-closed', () => {
  if (runtime.state.state !== 'ready' || !tray) app.quit();
});
async function savePortableOnQuit() {
  const contents = mainWindow?.webContents;
  const url = contents && !contents.isDestroyed() ? contents.getURL() : '';
  if (url.startsWith(runtime.url + '/ui/') && isTrustedPage(url, runtime.url, LOADING_URL)) {
    const values = await contents.executeJavaScript('Object.fromEntries(Object.keys(localStorage).filter(k=>k.startsWith("offgrid.")).map(k=>[k,localStorage.getItem(k)]))');
    portableQuitPreferences = portableKit.preferences(values);
  }
  if (portableQuitPreferences) await portableKit.savePreferences(portable, portableQuitPreferences);
  if (contents && !contents.isDestroyed()) contents.session.flushStorageData();
  portableQuitPreferences = undefined;
}

app.on('before-quit', event => {
  if (shutdownComplete) return;
  event.preventDefault();
  const portableInstallation = portableInstaller.active;
  if (portableInstallation) {
    if (!portableInstallation.controller.signal.aborted) {
      portableInstallation.controller.abort();
      void portableInstallation.done.finally(() => app.quit()).catch(() => {});
    }
    return;
  }
  if (quitting) return;
  quitting = true;
  talkIndicator.reset();
  commandWindow.dispose();
  clearTimeout(saveTimer);
  void (async () => {
    await require('./shutdown').shutdownDesktop({
      savePortable: portable && (() => {
        portableQuitWrite ??= savePortableOnQuit().finally(() => { portableQuitWrite = undefined; });
        return portableQuitWrite;
      }),
      save: async () => { await saveWindowState(); await presentationQueue; await commandPreferenceQueue.catch(() => {}); },
      computer, execution, terminal, runtime, recovery,
    });
    tray?.destroy();
    shutdownComplete = true;
    app.quit();
  })().catch(async error => {
    if (error.message === 'portable_save_unconfirmed' && mainWindow && !mainWindow.isDestroyed()) {
      const choice = await showAppMessage(mainWindow, {type:'warning', message:nativeCopy().usbSaveTitle, detail:nativeCopy().usbSaveBody, buttons:[copy('retry'),nativeCopy().quitSaved], cancelId:0});
      if (choice.response === 1) {
        tray?.destroy(); shutdownComplete = true; app.quit(); return;
      }
      quitting = false; app.quit(); return;
    }
    quitting = false;
    if (usesSystemIntegration) commandWindow.configure(commandWindow.snapshot().shortcut);
    runtime.publish({ state: 'error', reason: error.message === 'portable_save_unconfirmed' ? 'USB settings could not be saved. Keep the drive connected and quit again to retry.' : 'OffGrid could not confirm that all local work stopped. Quit again to retry.' });
    if (!hiddenTest) showWindow();
  });
});
process.on('unhandledRejection', () => {
  if (!quitting) runtime.publish({ state: 'error', reason: 'A desktop operation failed. Retry the connection or close and reopen OffGrid.' });
});
