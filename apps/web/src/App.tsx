import { startupCopy, updateWorkspaceStartup, type StartupPreparation } from './lib/workspace-startup';
import { refreshWorkspace } from './lib/workspace-refresh';
import { modelInventory } from './lib/model-inventory';
import { workSurface } from './i18n/work-surface';
import {CommandWindowHeader, useCommandWindow} from './components/shell/CommandWindow';
import { personalization } from './i18n/personalization';
import { RuntimePreparation } from './features/models/RuntimePreparation';
import { readOnboarding, saveOnboarding } from './features/models/onboarding-state';
import { readAppearance } from './appearance';
import { TerminalContextProvider } from './lib/terminal-context';
import { chatAvailable, initialChatModel } from './api/model-capabilities';
import { Component, useCallback, useEffect, useRef, useState, type ErrorInfo, type ReactNode } from 'react';
import { APIError, api, setAgentReplayScope, type Model, type PublicUser } from './api/client';
import { WorkSearchNavigation, WorkSearchReturn } from './components/WorkSearchNavigation';
import { CommandPalette, type CommandAction } from './components/CommandPalette';
import { Icon } from './components/Icon';
import { deferredPage } from './components/deferred-page';
import { ComputerActivity } from './features/agents/ComputerActivity';
import { ChatPage } from './features/chat/ChatPage';
import { LoginPage } from './features/auth/LoginPage';
import { useI18n } from './i18n';
import { WorkspaceHeader } from './components/shell/WorkspaceHeader';
import { WorkspaceNavigation } from './components/shell/WorkspaceNavigation';
import { SidebarContext } from './components/shell/SidebarSlot';
import { navigationGroups, pageFromLocation, type Page, type ServiceHealth as Health } from './lib/navigation';
import { useTheme } from './theme';
import { readPreference, writePreference, reportPreferenceSave } from './lib/preferences';
import { WorkspaceContext, clearWorkspaceState } from './lib/workspace-context';
import { SetupHandoffProvider } from './lib/setup-handoff';
import { WorkspaceDraftProvider, DraftRecoveryNotice } from './lib/draft-scope';
import {ModelPreparationProvider} from './features/chat/ModelPreparationProvider';
import { ActiveWorkProvider } from './lib/active-work';
import { WorkspaceHelp } from './components/WorkspaceHelp';
import { workspaceHelp } from './i18n/workspace-help';
import { chatReadiness } from './i18n/chat-readiness';
import { readableModelName } from './features/models/model-display';
import { workspaceOrder } from './i18n/workspace-order';
import { modelImport } from './i18n/model-import';
import type {WorkspaceRecoveryState} from './platform';

const ActivityPage = deferredPage(() => import('./features/activity/ActivityPage').then(module => module.ActivityPage));
const AgentPage = deferredPage(() => import('./features/agents/AgentPage').then(module => module.AgentPage));
const KnowledgePage = deferredPage(() => import('./features/knowledge/KnowledgePage').then(module => module.KnowledgePage));
const ModelsPage = deferredPage(() => import('./features/models/ModelsPage').then(module => module.ModelsPage));
const SettingsPage = deferredPage(() => import('./features/settings/SettingsPage').then(module => module.SettingsPage));

class PageBoundary extends Component<{ children: ReactNode; message: string; retry: string }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch(error: Error, info: ErrorInfo) { console.error('Page render failed', error, info); }
  render() {
    if (this.state.failed) return <div className="page-failure" role="alert"><div><strong>{this.props.message}</strong><p>{this.props.retry}</p></div><button className="primary-button" onClick={() => this.setState({ failed: false })}>{this.props.retry}</button></div>;
    return this.props.children;
  }
}

export function App() {
  const commandWindow = useCommandWindow();
  const compactWindow = commandWindow.mode === 'compact';
  const { messages: text, locale, language } = useI18n();
  const [navigationOpen, setNavigationOpen] = useState(false);
  useEffect(()=>{if(compactWindow)setNavigationOpen(false);},[compactWindow]);
  const navigationWasOpen = useRef(false);
  navigationWasOpen.current = navigationOpen;
  const [narrow, setNarrow] = useState(() => matchMedia('(max-width: 1023px)').matches);
  const [historyTarget, setHistoryTarget] = useState<HTMLDivElement | null>(null);
  const [actionTarget, setActionTarget] = useState<HTMLDivElement | null>(null);
  const [deviceActions,setDeviceActions] = useState<HTMLSpanElement|null>(null);
  const [composerDeviceActions,setComposerDeviceActions] = useState<HTMLSpanElement|null>(null);
  const [collapsed, setCollapsed] = useState(() => readPreference('offgrid.sidebar.collapsed') === 'true');
  const toggleSidebar = () => setCollapsed(value => { writePreference('offgrid.sidebar.collapsed', String(!value)); return !value; });
  const closeNavigation = useCallback(() => {
    setNavigationOpen(false);
    // Restore after React removes inert; focusing during drawer cleanup is too early.
    if (navigationWasOpen.current && matchMedia('(max-width: 1023px)').matches) requestAnimationFrame(() => document.querySelector<HTMLButtonElement>('.navigation-trigger')?.focus());
  }, []);
  useEffect(() => {
    const media = matchMedia('(max-width: 1023px)');
    const changed = () => { setNarrow(media.matches); setNavigationOpen(false); };
    media.addEventListener('change', changed);
    return () => media.removeEventListener('change', changed);
  }, []);
  const theme = useTheme();
  const [appearance, setAppearance] = useState(readAppearance);
  useEffect(() => { const changed = () => setAppearance(readAppearance()); window.addEventListener('offgrid-appearance', changed); return () => window.removeEventListener('offgrid-appearance', changed); }, []);
  useEffect(() => {
    if (!window.electron?.setPresentation) return;
    let current = true;
    reportPreferenceSave('desktop-presentation', 'pending');
    void window.electron.setPresentation({ locale:language, theme: theme.choice, appearance })
      .then(() => { if (current) reportPreferenceSave('desktop-presentation', 'saved'); })
      .catch(() => { if (current) reportPreferenceSave('desktop-presentation', 'unsaved'); });
    return () => { current = false; };
  }, [language, theme.choice, appearance]);
  const [page, setPage] = useState<Page>(pageFromLocation);
  const lastInventoryPage = useRef(page);
  const [route,setRoute]=useState(location.hash);
  const [health, setHealth] = useState<Health>('checking');
  const [models, setModels] = useState<Model[]>([]);
  const [model, setModel] = useState(() => readPreference('offgrid.model') ?? '');
  const allowInitialModel = useRef(readPreference('offgrid.model.autoselect') !== 'false');
  const [access, setAccess] = useState<'checking' | 'ready' | 'login'>('checking');
  const [authUser, setAuthUser] = useState<PublicUser | null>(null);
  const [guest, setGuest] = useState(false);
  const [authRequired, setAuthRequired] = useState(true);
  const recoveryState=useRef<WorkspaceRecoveryState|undefined>(undefined);
  useEffect(()=>{
    const bridge=window.electron;if(bridge?.workspaceRecoveryProtocol!==1)return;
    const accept=(next:WorkspaceRecoveryState)=>{if(next.version===1&&(!recoveryState.current||next.revision>=recoveryState.current.revision))recoveryState.current=next;};
    const unsubscribe=bridge.onWorkspaceRecovery?.(accept);void bridge.getWorkspaceRecovery?.().then(accept).catch(()=>{});
    return()=>{unsubscribe?.();recoveryState.current=undefined;};
  },[]);
  const [loadError, setLoadError] = useState('');
  const [chatInitialized, setChatInitialized] = useState(false);
  const [startupPreparation,setStartupPreparation]=useState<StartupPreparation|null>(null);
  const finishChatStartup = useCallback((preparation:StartupPreparation) => {setStartupPreparation(preparation);setChatInitialized(true);}, []);
  const startupFinished = useRef(false);
  const [inventoryState, setInventoryState] = useState<'checking' | 'ready' | 'failed'>('checking');
  const [inventoryError, setInventoryError] = useState('');
  const [workspaceID, setWorkspaceID] = useState('');
  const [taskFirst, setTaskFirst] = useState(false);
  const [workSummary, setWorkSummary] = useState(false);
  const [workSearch, setWorkSearch] = useState(false);
  const [offlineImport, setOfflineImport] = useState(false);
  const actor = authUser?.id ?? (authRequired && guest ? 'guest' : 'local');
  const onboardingIdentity = workspaceID ? JSON.stringify([actor, workspaceID]) : '';
  const activeOnboardingIdentity = useRef(onboardingIdentity);
  activeOnboardingIdentity.current = onboardingIdentity;
  const [onboardingPending, setOnboardingPending] = useState(() => readPreference('offgrid.onboarding.complete') !== 'true');
  const [showOnboarding, setShowOnboarding] = useState(() => readPreference('offgrid.onboarding.complete') !== 'true' && readPreference('offgrid.onboarding.stage') !== 'working');
  useEffect(() => {
    if (!onboardingIdentity) return;
    const state = readOnboarding(onboardingIdentity);
    // Identity arrives asynchronously. Restoring a new workspace's pending
    // setup must not cover an explicit Settings/Library/etc. route that already
    // dismissed automatic onboarding before that identity was available.
    const entryRoute = !route || route === '#/' || route === '#/chat' || route === '#/home';
    setOnboardingPending(state.pending); setShowOnboarding(state.visible && entryRoute);
  }, [onboardingIdentity, route]);
  const [showCommands, setShowCommands] = useState(false);
  const [showHelp, setShowHelp] = useState(false);
  useEffect(() => { setShowHelp(false); }, [route]);
  useEffect(() => {if (route && route !== '#/' && route !== '#/chat' && route !== '#/home') setShowOnboarding(false);}, [route]);
  useEffect(() => {if (showHelp) setShowOnboarding(false);}, [showHelp]);
  const accessRevision = useRef(0);
  const inventoryRevision = useRef(0);
  const readResidency = useCallback(() => {
    const access = accessRevision.current;
    const request = ++inventoryRevision.current;
    void api.models().then(items => {
      if (access === accessRevision.current && request === inventoryRevision.current) setModels(items);
    }).catch(() => {
      if (access === accessRevision.current && request === inventoryRevision.current)
        setModels(items => items.map(item => item.loaded ? {...item, loaded: undefined} : item));
    });
  }, []);
  useEffect(() => {
    if (access !== 'ready') return;
    modelInventory.addEventListener('change', readResidency);
    return () => { modelInventory.removeEventListener('change', readResidency); inventoryRevision.current++; };
  }, [access, readResidency]);
  useEffect(() => {
    const previous = lastInventoryPage.current;
    lastInventoryPage.current = page;
    if (page !== 'models' || previous === 'models' || access !== 'ready') return;
    readResidency();
  }, [page,access,readResidency]);
  const lastIdentity = useRef<{ actor: string; workspace: string; taskFirst: boolean } | null>(null);
  useEffect(() => {
    const expired = () => { accessRevision.current++; lastIdentity.current = null; clearWorkspaceState(); setAgentReplayScope('signed-out'); setAccess('login'); setAuthUser(null); };
    window.addEventListener('offgrid:unauthenticated', expired);
    return () => window.removeEventListener('offgrid:unauthenticated', expired);
  }, []);

  const refreshBase = useCallback(async (preserveModelSelection = false, persistImportPreference = preserveModelSelection) => {
    // Import is acquisition, not selection. Remember that distinction across
    // reloads too, while retaining first-launch defaults for existing clients.
    if (persistImportPreference) {
      allowInitialModel.current = false;
      writePreference('offgrid.model.autoselect', 'false');
    }
    const revision = ++accessRevision.current;
    const inventoryRequest = ++inventoryRevision.current;
    setLoadError('');
    setInventoryState('checking');
    setInventoryError('');
    const [healthResult, modelResult, userResult, identityResult] = await Promise.allSettled([api.health(), api.models(), api.currentUser(), api.systemIdentity()]);
    if (revision !== accessRevision.current) return;
    setHealth(healthResult.status === 'fulfilled' ? 'ready' : 'offline');
    if (userResult.status === 'rejected') {
      if (userResult.reason instanceof APIError && userResult.reason.status === 401) { setAuthUser(null); setAccess('login'); }
      else if(lastIdentity.current&&recoveryState.current?.id&&(recoveryState.current.active||recoveryState.current.serviceStopped)&&!(userResult.reason instanceof APIError)){
        // Keep the already admitted recovery controls reachable through the
        // intentional service outage. HTTP authentication failures still revoke
        // access above; host operations retain their own operation authority.
        setInventoryState('failed');
      }
      else { setLoadError(userResult.reason instanceof Error ? userResult.reason.message : text.common.error); setAccess('checking'); }
      return;
    }
    // Older services identify anonymous local access as a guest too. Resolve
    // enforcement explicitly; never infer management rights from guest alone.
    let enforced = userResult.value.auth_required;
    if (enforced === undefined) {
      if (userResult.value.guest) { try { enforced = (await api.systemConfig()).require_auth !== false; } catch { enforced = true; } }
      else enforced = userResult.value.authenticated;
    }
    if (revision !== accessRevision.current) return;
    setAuthRequired(enforced);
    const identityActor = JSON.stringify([userResult.value.user?.id ?? (enforced ? 'guest' : 'local'), userResult.value.user?.role, enforced]);
    const previous = lastIdentity.current?.actor === identityActor ? lastIdentity.current : null;
    const workspace = identityResult.status === 'fulfilled' ? identityResult.value.workspace_id ?? '' : previous?.workspace ?? '';
    const supported = identityResult.status === 'fulfilled'
      ? identityResult.value.capabilities?.includes('task-first-agents-v2') === true || (previous?.workspace === workspace && previous.taskFirst)
      : previous?.taskFirst ?? false;
    // Failed compatibility reads do not change actor/workspace identity or
    // remount drafts. This is presentation state, never an access grant.
    lastIdentity.current = { actor: identityActor, workspace, taskFirst: supported };
    setWorkspaceID(workspace); setTaskFirst(supported);
    setWorkSearch(identityResult.status === 'fulfilled' && identityResult.value.capabilities?.includes('work-search-v1') === true);
    setWorkSummary(identityResult.status === 'fulfilled' && identityResult.value.capabilities?.includes('work-summary-v1') === true);
    setOfflineImport(identityResult.status === 'fulfilled' && identityResult.value.capabilities?.includes('gguf-offline-import-v1') === true);
    setAgentReplayScope(JSON.stringify([identityActor, workspace]));
    setAuthUser(userResult.value.authenticated ? userResult.value.user : null);
    setGuest(userResult.value.guest === true);
    if (modelResult.status === 'fulfilled') {
      setInventoryState('ready');
      setAccess('ready');
      if (inventoryRequest === inventoryRevision.current || !previous || previous.workspace !== workspace) setModels(modelResult.value);
      setModel(current => {
        // Refresh must not silently switch a saved selection when its files or
        // runtime are unavailable. The composer offers an explicit repair.
        return preserveModelSelection || !allowInitialModel.current ? current : current || initialChatModel(modelResult.value);
      });
    } else if (modelResult.reason instanceof APIError && modelResult.reason.status === 401) {
      setAccess('login');
      setAuthUser(null);
    } else {
      setAccess('ready');
      setInventoryState('failed');
      setInventoryError(modelResult.reason instanceof Error ? modelResult.reason.message : text.common.error);
      setLoadError(modelResult.reason instanceof Error ? modelResult.reason.message : text.common.error);
    }
  }, [text.common.error]);

  useEffect(() => {
    if (!window.location.hash) window.history.replaceState(null, '', '#/home');
    const syncPage = () => { setPage(pageFromLocation()); setRoute(location.hash); };
    syncPage();
    window.addEventListener('hashchange', syncPage);
    window.addEventListener('popstate', syncPage);
    return () => { window.removeEventListener('hashchange', syncPage); window.removeEventListener('popstate', syncPage); };
  }, []);
  // Returning from CLI work or another window refreshes data without resetting drafts.
  useEffect(() => {
    if (access !== 'ready') return;
    let pending = false;
    const resume = async () => {
      if (document.visibilityState !== 'visible' || pending) return;
      pending = true;
      try { await Promise.allSettled([refreshBase(true, false), refreshWorkspace()]); }
      finally { pending = false; }
    };
    window.addEventListener('focus', resume);
    document.addEventListener('visibilitychange', resume);
    return () => { window.removeEventListener('focus', resume); document.removeEventListener('visibilitychange', resume); };
  }, [access, refreshBase]);
  useEffect(() => { void refreshBase(); const timer = window.setInterval(() => void api.health().then(() => setHealth('ready')).catch(() => setHealth('offline')), 15_000); return () => clearInterval(timer); }, [refreshBase]);
  useEffect(() => { if (model) writePreference('offgrid.model', model); }, [model]);
  useEffect(() => {
    const toggleCommands = (event: globalThis.KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey) || event.key.toLowerCase() !== 'k' || event.altKey
        || event.defaultPrevented || event.isComposing || event.keyCode === 229) return;
      if (showOnboarding || showHelp || navigationOpen || access !== 'ready'
        || document.querySelector('dialog:modal:not(.command-palette), .talk-surface, #workspace-startup:not([data-startup-state="leaving"])')) return;
      event.preventDefault();
      if (!event.repeat) setShowCommands(current => !current);
    };
    window.addEventListener('keydown', toggleCommands);
    return () => window.removeEventListener('keydown', toggleCommands);
  }, [showOnboarding, showHelp, navigationOpen, access]);

  const finishOnboarding = useCallback(() => {
    if (activeOnboardingIdentity.current !== onboardingIdentity) return;
    saveOnboarding(onboardingIdentity, 'complete');
    setOnboardingPending(false);
    setShowOnboarding(false);
  }, [onboardingIdentity]);

  const continueSetup = (target: 'chat' | 'models' | 'models/discover' | 'models/import') => {
    if (onboardingPending) saveOnboarding(onboardingIdentity, 'working');
    setShowOnboarding(false);
    window.location.hash = `#/${target}`;
  };
  const chatModels = models.filter(chatAvailable);
  const chatReady = chatModels.some(item => item.id === model);
  const suggestedModel = !chatReady && chatModels.length ? initialChatModel(chatModels) : '';
  const commandActions: CommandAction[] = [
    {id:'new-chat',label:text.chat.newChat,group:text.shell.work,icon:'compose',run:()=>{location.hash='#/chat/new';}},
    ...navigationGroups.flatMap(group => group.items.map(item => ({ id: `page-${item}`, label: item === 'knowledge' ? workSurface(locale).library : text.nav[item], keywords:text.nav[item], group: text.shell[group.label], icon: item, run: () => { window.location.hash = `#/${item}`; } }))),
    { id:'help',label:workspaceHelp[locale].help,group:text.shell.system,icon:'help',run:()=>setShowHelp(true) },
    {id:'settings-appearance',label:personalization[locale][0],group:text.nav.settings,icon:'settings',run:()=>{location.hash='#/settings/appearance';}},
    {id:'settings-language',label:text.common.language,group:text.nav.settings,icon:'settings',run:()=>{location.hash='#/settings/language';}},
    {id:'settings-text-size',label:personalization[locale][3],group:text.nav.settings,icon:'settings',run:()=>{location.hash='#/settings/text-size';}},
    { id: 'theme-system', label: text.shell.systemTheme, group: text.shell.appearance, icon: 'settings', keywords: text.shell.theme, run: () => theme.setChoice('system') },
    { id: 'theme-dark', label: text.shell.darkTheme, group: text.shell.appearance, icon: 'settings', keywords: text.shell.theme, run: () => theme.setChoice('dark') },
    { id: 'theme-light', label: text.shell.lightTheme, group: text.shell.appearance, icon: 'settings', keywords: text.shell.theme, run: () => theme.setChoice('light') }
  ];
  useEffect(() => {
    if (startupFinished.current) return;
    const copy=startupCopy(language);
    const modelPending=access==='ready'&&page==='chat'&&chatInitialized&&!showOnboarding&&!loadError&&!!startupPreparation&&['preparing','failed'].includes(startupPreparation.state);
    const openWorkspace=()=>{startupFinished.current=true;updateWorkspaceStartup({ready:true});};
    updateWorkspaceStartup({locale:language,copy,preparingModel:modelPending,
      error:modelPending&&startupPreparation?.state==='failed'?(startupPreparation.error||copy.startupModelFailed):access==='checking'?loadError:'',
      onRetry:modelPending?startupPreparation!.retry:()=>void refreshBase(),
      onOpenWorkspace:modelPending?openWorkspace:undefined});
    const ready = access === 'login' || (access === 'ready' && (!!loadError || page !== 'chat' || showOnboarding || chatInitialized&&!modelPending));
    if (!ready) return;
    let second = 0;
    const first = requestAnimationFrame(() => { second = requestAnimationFrame(() => {
      startupFinished.current = true;
      updateWorkspaceStartup({ready:true});
    }); });
    return () => { cancelAnimationFrame(first); cancelAnimationFrame(second); };
  }, [access,loadError,page,showOnboarding,chatInitialized,startupPreparation,language,refreshBase]);
  const commandShortcut = navigator.userAgent.includes('Mac') ? '⌘ K' : 'Ctrl K';

  if (access === 'checking') return <div className="boot-screen"><div className="orb"><Icon name="models" size={28} /></div><span>{loadError || text.status.checking}</span>{loadError && <button className="secondary-button" onClick={() => void refreshBase()}>{text.common.retry}</button>}</div>;
  if (access === 'login') return <LoginPage onAuthenticated={user => { setAuthUser(user); setAccess('ready'); void refreshBase(); }} />;

  const logout = async () => {
    accessRevision.current++;
    try {
      if(window.electron?.stopComputerBrowser)await window.electron.stopComputerBrowser();
      await api.logout(); lastIdentity.current = null; clearWorkspaceState(); setAgentReplayScope('signed-out'); accessRevision.current++; setAccess('login'); setAuthUser(null);
    } catch (reason) { setLoadError(reason instanceof Error ? reason.message : text.common.error); }
  };

  const admin = !authRequired || authUser?.role === 'admin';
  const workspaceScope = JSON.stringify([actor, workspaceID, admin, authUser?.role]);
  return <WorkspaceContext.Provider value={{ scope: actor, workspace: workspaceID, admin, knowledge: admin || authUser?.role === 'user' }}><WorkspaceDraftProvider key={workspaceScope}><ModelPreparationProvider><TerminalContextProvider><ActiveWorkProvider taskFirst={taskFirst} compact={workSummary}><WorkSearchNavigation><SidebarContext.Provider value={{ target: historyTarget, actionTarget, historyVisible: !!historyTarget && !narrow && !collapsed && !compactWindow, close: closeNavigation }}><div className={`app-shell${collapsed && !narrow ? ' sidebar-collapsed' : ''}${compactWindow ? ' command-window' : ''}`}>
    <WorkspaceNavigation page={page} health={health} open={navigationOpen} narrow={narrow} collapsed={collapsed && !narrow} onClose={closeNavigation} onHelp={()=>{setNavigationOpen(false);setShowHelp(true);}} historyRef={setHistoryTarget} actionRef={setActionTarget} />
    {narrow && navigationOpen && <button className="navigation-scrim" tabIndex={-1} aria-label={text.models.cancel} onClick={closeNavigation} />}

    <main data-page={page} className={`workspace${page === 'chat' && !showHelp ? ' chat-page' : ''}${showHelp ? ' help-page' : ''}`} inert={!compactWindow && narrow && navigationOpen}>
      {compactWindow ? <CommandWindowHeader deviceActions={setDeviceActions}/> : <WorkspaceHeader deviceActions={setDeviceActions} title={showHelp ? workspaceHelp[locale].help : page === 'chat' && route === '#/home' ? workSurface(locale).home : page === 'knowledge' ? workSurface(locale).library : text[page].title} shortcut={commandShortcut} onCommands={() => {setShowHelp(false);setShowCommands(true);}} narrow={narrow} navigationOpen={narrow ? navigationOpen : !collapsed} onNavigation={narrow ? () => setNavigationOpen(true) : toggleSidebar} />}
      {admin && <ComputerActivity key={authUser?.id ?? 'local'} idleTarget={deviceActions} composerTarget={page==='chat'&&!showHelp&&!showOnboarding?composerDeviceActions:null}/>}
      {loadError && <div className="error-banner" role="alert"><span>{loadError}</span><button onClick={() => void refreshBase()}>{text.common.retry}</button></div>}
      <section className="page-content" hidden={showHelp || showOnboarding}>
        <WorkSearchReturn />
        {(page === 'chat' || page === 'agents') && <DraftRecoveryNotice />}
        <SetupHandoffProvider key={workspaceScope} refresh={refreshBase}>
        <PageBoundary key={`${page}:${workspaceScope}`} message={text.common.error} retry={text.common.retry}>
          {page === 'chat' && <ChatPage deviceActions={setComposerDeviceActions} onInitialReady={finishChatStartup} scope={actor} models={models} model={model} setModel={setModel} onboardingPending={onboardingPending} onFirstResponse={finishOnboarding} onOpenModels={() => { window.location.hash = '#/models'; }} />}
          {page === 'knowledge' && <KnowledgePage models={models} onModelsChanged={refreshBase} onOpenModels={() => { window.location.hash = '#/models'; }} />}
          {page === 'agents' && <AgentPage models={models} model={model} />}
          {page === 'models' && <ModelsPage models={models} selected={model} setSelected={setModel} onRefresh={refreshBase} onImportRefresh={() => refreshBase(true)} onboardingPending={onboardingPending} />}
          {page === 'activity' && <ActivityPage health={health} taskFirst={taskFirst} />}
          {page === 'settings' && <SettingsPage username={authUser?.username} onLogout={() => void logout()} inSidebar={!narrow && !collapsed} health={health} themeChoice={theme.choice} onThemeChange={theme.setChoice} onShowOnboarding={() => setShowHelp(true)} />}
        </PageBoundary>
        </SetupHandoffProvider>
      </section>
      {showHelp && !showOnboarding && <WorkspaceHelp close={()=>setShowHelp(false)} />}
    {showOnboarding && <Onboarding key={onboardingIdentity} canPrepare={admin} health={health} inventoryState={inventoryState} inventoryError={inventoryError} chatModelCount={chatModels.length} chatReady={chatReady} suggestedModel={suggestedModel} pending={onboardingPending} onImport={admin && offlineImport ? () => continueSetup('models/import') : undefined} onAction={() => continueSetup(chatReady ? 'chat' : chatModels.length ? 'models' : 'models/discover')} onSelectSuggested={() => { setModel(suggestedModel); continueSetup('chat'); }} onRetry={refreshBase} onClose={() => { if (onboardingPending) saveOnboarding(onboardingIdentity, 'working'); setShowOnboarding(false); }} />}
    </main>
    {showCommands && !showOnboarding && !showHelp && <CommandPalette workSearch={workSearch} actions={commandActions} title={text.shell.quickActions} placeholder={text.shell.searchActions} empty={text.shell.noActions} closeLabel={text.models.cancel} onClose={() => setShowCommands(false)} />}
  </div></SidebarContext.Provider></WorkSearchNavigation></ActiveWorkProvider></TerminalContextProvider></ModelPreparationProvider></WorkspaceDraftProvider></WorkspaceContext.Provider>;
}

function Onboarding({ health, inventoryState, inventoryError, chatModelCount, chatReady, suggestedModel, pending, canPrepare, onImport, onAction, onSelectSuggested, onRetry, onClose }: {
  canPrepare: boolean;
  health: Health;
  inventoryState: 'checking' | 'ready' | 'failed';
  inventoryError: string;
  chatModelCount: number;
  chatReady: boolean;
  suggestedModel: string;
  pending: boolean;
  onImport?: () => void;
  onAction: () => void;
  onSelectSuggested: () => void;
  onRetry: () => Promise<void>;
  onClose: () => void;
}) {
  const { messages: text, locale } = useI18n();
  const surface=useRef<HTMLElement>(null);
  useEffect(()=>{
    const previous=document.activeElement as HTMLElement|null;
    const handleKeyDown=(event:KeyboardEvent)=>{if(event.key==='Escape'&&!event.isComposing){event.preventDefault();onClose();}};
    surface.current?.focus();window.addEventListener('keydown',handleKeyDown);
    return()=>{window.removeEventListener('keydown',handleKeyDown);if(previous?.isConnected)previous.focus();};
  },[]);
  const checking = health === 'checking' || inventoryState === 'checking';
  const hasSuggested = pending && health === 'ready' && inventoryState === 'ready' && !!suggestedModel;
  const action = !pending ? text.onboarding.close : checking ? text.status.checking : health !== 'ready' ? text.onboarding.retryService : inventoryState === 'failed' ? text.common.retry : chatReady ? text.onboarding.startChat : hasSuggested ? `${workspaceOrder(locale).selectModel}: ${readableModelName(suggestedModel)}` : text.onboarding.chooseModel;
  return <section ref={surface} tabIndex={-1} className="workspace-setup" aria-labelledby="onboarding-title">
    <button className="onboarding-close icon-button" onClick={onClose} aria-label={text.onboarding.close}><Icon name="close" size={18} /></button>
    <div className="onboarding-heading"><div className="onboarding-mark"><Icon name="models" size={24} /></div><h2 id="onboarding-title">{text.onboarding.title}</h2></div>
    <p>{text.onboarding.body}</p>
    {pending && health === 'ready' && <RuntimePreparation canPrepare={canPrepare} />}
    <details className="onboarding-connection">
      <summary><span>{text.onboarding.service}</span><strong>{health === 'ready' ? text.status.ready : health === 'checking' ? text.status.checking : text.status.offline}</strong></summary>
      <p>{text.guidance.connectionMeaning}</p>
      <div className="readiness-list"><div><i className={inventoryState === 'ready' && chatModelCount > 0 ? 'ready' : ''} /><span>{text.onboarding.models}</span><strong>{inventoryState === 'ready' ? chatModelCount : inventoryState === 'checking' ? text.status.checking : text.common.error}</strong></div></div>
    </details>
    {pending && inventoryError && <p role="alert" className="onboarding-next">{inventoryError}</p>}
    {pending && inventoryState === 'ready' && <p className="onboarding-next">{chatReady ? text.onboarding.firstReplyHint : suggestedModel ? chatReadiness[locale].unavailable : chatReadiness[locale].setup}</p>}
    <div className="onboarding-actions">
      <button autoFocus className="primary-button" disabled={pending && checking} onClick={!pending ? onClose : health !== 'ready' || inventoryState !== 'ready' ? () => void onRetry() : hasSuggested ? onSelectSuggested : onAction}>{action}</button>
      {hasSuggested && <button className="text-button" onClick={onAction}>{text.onboarding.chooseModel}</button>}
      {pending && health === 'ready' && inventoryState === 'ready' && !chatModelCount && onImport && <button className="text-button" onClick={onImport}>{modelImport(locale).title}</button>}
    </div>
  </section>;
}
