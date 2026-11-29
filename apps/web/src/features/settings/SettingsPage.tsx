import { useWorkspace } from '../../lib/workspace-context';
import { interaction } from '../../i18n/interaction';
import { useWorkspaceRefresh } from '../../lib/workspace-refresh';
import { useEffect, useRef, useState } from 'react';
import { api } from '../../api/client';
import { useI18n, type LanguageCode } from '../../i18n';
import { presentation } from '../../i18n/presentation';
import type { DesktopPaths, DesktopBackend } from '../../platform';
import type { ThemeChoice } from '../../theme';
import { SectionHeading } from '../../components/WorkspacePresentation';
import { workspaceManagement } from '../../i18n/workspace-management';
import { desktopCompatibility } from '../../i18n/desktop-compatibility';
import { VoiceSettings } from '../../components/VoiceSettings';
import { ChatGenerationSettings } from './ChatGenerationSettings';
import {useChatCapabilities} from '../chat/useChatCapabilities';
import { generationCopy } from '../../i18n/chat-generation';
import { ComposerResponseLimits } from '../chat/ComposerOptions';
import {useResponsePreferences} from '../chat/useResponsePreferences';
import { settingsNavigation, settingsSections } from '../../i18n/settings-navigation';
import { SearchField } from '../../components/SearchField';
import { computerStatus } from '../../i18n/computer-status';
import './settings.css';
import { AppearanceSettings, ThemeSample } from './AppearanceSettings';
import { palettes, paletteLabel } from '../../appearance';
import { personalization } from '../../i18n/personalization';
import {DesktopCommandSettings} from './DesktopCommandSettings';
import {desktopCommand} from '../../i18n/desktop-command';
import { SidebarSlot } from '../../components/shell/SidebarSlot';
import { Icon, type IconName } from '../../components/Icon';
import { ActionCard } from '../../components/ActionCard';
import {WorkspaceRecoverySettings} from './WorkspaceRecoverySettings';
import {usePreferenceSaveStates} from '../../lib/usePreferenceSaveStates';
import {settingsTargets, type SettingsSection, type SettingTarget} from './settings-discovery';
import {useWorkspaceBehavior} from '../../lib/workspace-behavior';
import {workspaceBehavior} from '../../i18n/workspace-behavior';

const sectionIcons: Record<SettingsSection, IconName> = { general: 'settings', appearance: 'palette', shortcuts: 'quick-window', storage: 'drive', models: 'models', voice: 'mic', terminal: 'terminal', access: 'shield', advanced: 'info' };

type Health = 'checking' | 'ready' | 'offline';
type Details = {
  identity?: Awaited<ReturnType<typeof api.systemIdentity>>;
  config?: Awaited<ReturnType<typeof api.systemConfig>>;
  rag?: Awaited<ReturnType<typeof api.ragStatus>>;
  computer?: Awaited<ReturnType<typeof api.computerStatus>>;
  localComputer?: { installed: boolean };
};

export function SettingsPage({ health, themeChoice, onThemeChange, onShowOnboarding, inSidebar = false, username, onLogout }: {
  inSidebar?: boolean;
  username?: string;
  onLogout?: () => void;
  health: Health;
  themeChoice: ThemeChoice;
  onThemeChange: (choice: ThemeChoice) => void;
  onShowOnboarding: () => void;
}) {
  const { messages: text, locale, language, available, setLocale, translationNotice } = useI18n();
  const { admin, knowledge, scope } = useWorkspace();
  const copy = settingsNavigation[locale];
  const [enterToSend,setEnterToSend]=useWorkspaceBehavior('enter-to-send');
  const [recentOnHome,setRecentOnHome]=useWorkspaceBehavior('recent-on-home');
  const behavior=workspaceBehavior[locale];
  const sectionKeys: SettingsSection[] = ['general','appearance','models','voice',...(window.electron?.setCommandShortcut ? ['shortcuts' as const] : []),'terminal','access','storage','advanced'];
  const [focusTarget,setFocusTarget] = useState<SettingTarget|null>(null);
  const [section, setSection] = useState<SettingsSection>('general');
  const [query, setQuery] = useState('');
  const preferenceStates = usePreferenceSaveStates();
  const {generationOptions} = useChatCapabilities(scope);
  const settingTargets = settingsTargets(text, locale, generationOptions).filter(item => sectionKeys.includes(item.section));
  const searchableText = (item: SettingTarget) => item.label + ' ' + (item.keywords ?? '');
  const searchTargets = query.trim() ? settingTargets.filter(item=>item.searchable !== false && searchableText(item).toLocaleLowerCase(language).includes(query.trim().toLocaleLowerCase(language))) : [];
  const revealSetting = (id: string) => {
    const item=settingTargets.find(item=>item.id===id);
    if(item){setQuery('');setSection(item.section);setFocusTarget(item);return;}
    if(sectionKeys.includes(id as SettingsSection)){setQuery('');setSection(id as SettingsSection);setFocusTarget({id,section:id as SettingsSection,label:id,selector:'.settings-group:not([hidden]) h2'});}
  };
  useEffect(() => {
    if (!focusTarget || query.trim() || section !== focusTarget.section) return;
    const control = () => document.querySelector<HTMLElement>(focusTarget.selector);
    const initial = control();
    const landing = initial ?? (focusTarget.fallback ? document.querySelector<HTMLElement>(focusTarget.fallback) : null);
    if (!landing) return;
    const disclosure = landing.closest('details');
    if (disclosure && !disclosure.open && landing.tagName !== 'SUMMARY') disclosure.open = true;
    if (!landing.matches('input,select,button,a,summary')) landing.tabIndex = -1;
    landing.focus({preventScroll:true});
    landing.scrollIntoView({block:'nearest'});
    const group = landing.closest('.settings-group');
    if (initial || !group) { setFocusTarget(null); return; }
    // Hardware-backed controls can appear after the section. Advance focus
    // only while the reader is still waiting on the original landing point.
    const observer = new MutationObserver(() => {
      if (document.activeElement !== landing) { setFocusTarget(null); return; }
      const next = control();
      if (next) { next.focus({preventScroll:true}); setFocusTarget(null); }
    });
    observer.observe(group,{subtree:true,childList:true,attributes:true,attributeFilter:['disabled']});
    const leave = () => setFocusTarget(null);
    landing.addEventListener('blur',leave,{once:true});
    return () => { observer.disconnect(); landing.removeEventListener('blur',leave); };
  },[focusTarget,section,query]);
  const currentReveal = useRef(revealSetting);
  useEffect(() => { currentReveal.current = revealSetting; });
  useEffect(() => {
    const navigate = () => {
      const [, page, target] = location.hash.split('/');
      if (page !== 'settings') return;
      if (target) currentReveal.current(target);
      else { setSection('general'); setQuery(''); setFocusTarget(null); }
    };
    navigate();
    window.addEventListener('hashchange', navigate);
    return () => window.removeEventListener('hashchange', navigate);
  }, [locale]);
  useEffect(() => {
    const [, page, target] = location.hash.split('/');
    if (generationOptions && page === 'settings' && ['chat-instructions', 'temperature', 'top-p'].includes(target)) revealSetting(target);
  }, [generationOptions]);
  const preferencesKey = 'offgrid.chat.preferences:' + encodeURIComponent(scope);
  const generationText = generationCopy[locale];
  const [preferences, updatePreferences] = useResponsePreferences(preferencesKey);
  const terms: Partial<Record<SettingsSection,string>> = { general:[text.common.language, behavior.enter, behavior.recent, text.settings.showGuide].join(' '), appearance:text.shell.theme+' '+personalization[locale].join(' ')+' '+palettes.map(id=>paletteLabel(id,'light')+' '+paletteLabel(id,'dark')).join(' '), models:(generationOptions ? generationText.instructions+' '+generationText.temperature+' Top P ' : '')+text.chatStreaming.profile+' '+text.chatStreaming.responseLimit+' '+text.nav.models, terminal:'Aa', access:text.settings.computerUse, storage:text.shell.modelsPath+' '+text.shell.dataPath, advanced:text.settings.service+' '+text.settings.version+' API', shortcuts:desktopCommand(locale).shortcut };
  const sectionTitle = (key: SettingsSection) => key === 'appearance' ? personalization[locale][0] : key === 'shortcuts' ? desktopCommand(locale).title : key === 'storage' ? text.shell.storage : copy.sections[settingsSections.indexOf(key)];
  const description = (key: SettingsSection) => key === 'appearance' ? personalization[locale][9] : key === 'shortcuts' ? desktopCommand(locale).background : key === 'storage' ? workspaceManagement(locale).desktopStorage : copy.descriptions[settingsSections.indexOf(key)];
  const matches = sectionKeys.filter(key => (sectionTitle(key)+' '+description(key)+' '+(terms[key]??'')+' '+settingTargets.filter(item=>item.section===key).map(searchableText).join(' ')).toLocaleLowerCase(language).includes(query.trim().toLocaleLowerCase(language)));
  const searchResults = [...searchTargets, ...matches.filter(key=>!searchTargets.some(item=>item.section===key)&&(!searchTargets.length||sectionTitle(key).toLocaleLowerCase(language).includes(query.trim().toLocaleLowerCase(language)))).map(key=>({id:key,section:key,label:sectionTitle(key)}))];
  const shown = (key: SettingsSection) => key === section;
  const unsaved = Object.keys(preferenceStates).filter(key => preferenceStates[key] === 'unsaved'
    && (!key.startsWith('offgrid.chat.preferences:') || key === preferencesKey)
    && !(shown('appearance') && ['offgrid.appearance.v1', 'desktop-presentation'].includes(key)));
  const [details, setDetails] = useState<Details>({});
  const [error, setError] = useState('');
  const [desktopPaths, setDesktopPaths] = useState<DesktopPaths | null>(null);
  const [backend, setBackend] = useState<DesktopBackend | null>(null);
  const [loading, setLoading] = useState(true);
  const [stopping, setStopping] = useState(false);
  const stopPending = useRef(false);
  const refreshRevision = useRef(0);
  const management = workspaceManagement(locale);
  const compatibility = desktopCompatibility(locale);
  const unknown = loading ? text.common.loading : presentation[locale].unknown;
  const serviceVersion = details.identity?.version || details.config?.version;
  const productVersion = backend?.desktopVersion || serviceVersion;

  const refresh = async () => {
    const revision = ++refreshRevision.current;
    setError('');
    if (section !== 'advanced' && section !== 'access') { setLoading(false); return; }
    setLoading(true);
    const [config, rag, computer, identity, localComputer] = await Promise.allSettled([section === 'advanced' ? api.systemConfig() : undefined, section === 'advanced' && knowledge ? api.ragStatus() : undefined, section === 'access' && admin ? api.computerStatus() : undefined, section === 'advanced' ? api.systemIdentity() : undefined, section === 'access' && admin ? window.electron?.getComputerStatus?.() : undefined]);
    if (revision !== refreshRevision.current) return;
    setDetails({
      identity: identity.status === 'fulfilled' ? identity.value : undefined,
      config: config.status === 'fulfilled' ? config.value : undefined,
      rag: rag.status === 'fulfilled' ? rag.value : undefined,
      computer: computer.status === 'fulfilled' ? computer.value : undefined,
      localComputer: localComputer.status === 'fulfilled' ? localComputer.value : undefined
    });
    const failed = [config, rag, computer, identity].find(item => item.status === 'rejected');
    if (failed?.status === 'rejected') setError(failed.reason instanceof Error ? failed.reason.message : text.common.error);
    setLoading(false);
  };
  useWorkspaceRefresh(refresh);

  useEffect(() => {
    let disposed = false;
    void refresh();
    if (section === 'storage' && window.electron?.getPaths) void window.electron.getPaths().then(value => { if (!disposed) setDesktopPaths(value); }).catch(() => { if (!disposed) setDesktopPaths(null); });
    if (section === 'advanced' && window.electron?.getBackendInfo) void window.electron.getBackendInfo().then(value => { if (!disposed) setBackend(value); }).catch(() => { if (!disposed) setBackend(null); });
    return () => { disposed = true; refreshRevision.current++; };
  }, [admin, knowledge, section]);
  const stopComputer = async () => {
    if (!admin || stopPending.current) return;
    stopPending.current = true; setStopping(true); setError('');
    try { await api.emergencyStop(); await refresh(); }
    catch (reason) { setError(reason instanceof Error ? reason.message : text.common.error); }
    finally { stopPending.current = false; setStopping(false); }
  };

  const options: { choice: ThemeChoice; label: string }[] = [
    { choice: 'system', label: text.shell.systemTheme },
    { choice: 'light', label: text.shell.lightTheme },
    { choice: 'dark', label: text.shell.darkTheme }
  ];
  const computerCopy = computerStatus[locale];
  const computerDescription = !admin ? interaction[locale].adminOnly
    : details.computer?.active_sessions ? computerCopy.connected
    : details.localComputer ? (details.localComputer.installed ? computerCopy.installed : computerCopy.missing)
    : window.electron?.getComputerStatus || !details.computer ? unknown : computerCopy.idle;

  const chooseSection = (key: SettingsSection) => {
    setQuery('');
    setSection(key);
    if (location.hash !== `#/settings/${key}`) location.hash = `#/settings/${key}`;
  };
  const navigation = <div className="settings-navigation">
      <SearchField className="settings-search" label={copy.search} value={query} onChange={setQuery} />
      {inSidebar ? <nav aria-label={text.nav.settings}>{sectionKeys.map(key => <button key={key} data-section={key} aria-current={!query.trim() && section === key ? 'page' : undefined} onClick={() => chooseSection(key)}><Icon name={sectionIcons[key]} size={17} /><span>{sectionTitle(key)}</span></button>)}</nav>
        : <select className="settings-section-picker" aria-label={text.nav.settings} value={query.trim() ? '' : section} onChange={event => chooseSection(event.target.value as SettingsSection)}>
          {!!query.trim() && <option value="" disabled>{text.nav.settings}</option>}
          {sectionKeys.map(key => <option key={key} value={key}>{sectionTitle(key)}</option>)}
        </select>}
    </div>;
  return <div className="settings-page settings-workspace" data-context-navigation={inSidebar || undefined}>
    {inSidebar ? <SidebarSlot>{navigation}</SidebarSlot> : navigation}
    <div className="settings-content">
    {!!unsaved.length && <p role="status">{personalization[locale][10]}</p>}
    {!!query.trim() && !!searchResults.length && <nav className="settings-results" aria-label={copy.search}><h2>{copy.search}</h2><ul>{searchResults.map(item=><li key={item.id}><a href={`#/settings/${item.id}`} onClick={()=>revealSetting(item.id)}><Icon name={sectionIcons[item.section]} size={20}/><span><strong>{item.label}</strong><small>{item.label===sectionTitle(item.section)?description(item.section):sectionTitle(item.section)}</small></span><Icon name="chevron-right" size={16}/></a></li>)}</ul></nav>}
    {query.trim() && !matches.length && <p role="status">{copy.empty}</p>}
    <div className="settings-groups" hidden={!!query.trim()}>
    {error && <div className="inline-error" role="alert">{error}</div>}
    {section === 'advanced' && backend?.reason && <div className="inline-error" role="alert">{backend.reason}</div>}
    <section hidden={!shown('general')} className="settings-group" aria-labelledby="preferences-title">
      <SectionHeading title={sectionTitle('general')} id="preferences-title" />
      <div className="settings-preference-list general-preferences">
        <div className="general-preference-row general-language">
          <label htmlFor="settings-language"><Icon name="language" size={18}/>{text.common.language}</label>
          <select id="settings-language" value={language} aria-describedby={translationNotice ? 'translation-notice' : undefined} onChange={event => setLocale(event.target.value as LanguageCode)}>{available.filter(item=>!item.preview).map(item => <option key={item.code} value={item.code}>{item.label}</option>)}<optgroup label={personalization[locale][5]}>{available.filter(item=>item.preview).map(item => <option key={item.code} value={item.code}>{item.label}</option>)}</optgroup></select>
        </div>
        {translationNotice && <p id="translation-notice" role="status" lang={language}>{translationNotice}</p>}
        <div className="settings-behavior">
          <label className="general-preference-row" htmlFor="general-enter">
            <span className="general-label"><Icon name="send" size={18}/><span>{behavior.enter}{!enterToSend && <small>{behavior.modifier}</small>}</span></span>
            <input id="general-enter" type="checkbox" role="switch" checked={enterToSend} onChange={event => setEnterToSend(event.target.checked)}/>
          </label>
          <label className="general-preference-row" htmlFor="general-recent">
            <span className="general-label"><Icon name="activity" size={18}/>{behavior.recent}</span>
            <input id="general-recent" type="checkbox" role="switch" checked={recentOnHome} onChange={event => setRecentOnHome(event.target.checked)}/>
          </label>
        </div>
        {username !== undefined && <div className="settings-panel settings-account"><strong>{username}</strong><button type="button" className="secondary-button" onClick={onLogout}>{text.auth.signOut}</button></div>}
        <button type="button" className="general-preference-row settings-action-row general-guide" onClick={onShowOnboarding}>
          <span className="general-label"><Icon name="help" size={18}/>{text.settings.showGuide}</span><Icon name="chevron-right" size={16}/>
        </button>
      </div>
    </section>
    <section hidden={!shown('appearance')} className="settings-group settings-appearance-group" aria-labelledby="appearance-title">
      <SectionHeading title={sectionTitle('appearance')} id="appearance-title" />
      <div className="settings-card appearance-mode-row" id="setting-theme"><h3>{text.shell.theme}</h3><div className="segmented-control theme-mode-picker" role="group" aria-label={text.shell.theme}>{options.map(option => <button key={option.choice} type="button" aria-label={option.label} title={option.label} aria-pressed={themeChoice === option.choice} onClick={() => onThemeChange(option.choice)}>
        <span className={'mode-preview mode-preview-'+option.choice} aria-hidden="true"><ThemeSample id="offgrid" mode={option.choice === 'dark' ? 'dark' : 'light'}/>{option.choice === 'system' && <ThemeSample id="offgrid" mode="dark"/>}</span><span className="mode-caption">{option.label}</span>
      </button>)}</div></div>
      {shown('appearance') && <AppearanceSettings />}
    </section>
    <section hidden={!shown('models')} className="settings-group" aria-labelledby="model-settings-title">
      <SectionHeading title={sectionTitle('models')} description={description('models')} id="model-settings-title" />
      {generationOptions && <ChatGenerationSettings key={preferencesKey} value={preferences.generation} save={generation=>updatePreferences({...preferences,generation})}/>}
      <ComposerResponseLimits preferences={preferences} busy={false} update={updatePreferences} presentation="settings" />
      <div className="settings-related">
        <a href="#/models"><Icon name="models" size={16}/>{text.nav.models}<Icon name="chevron-right" size={14}/></a>
        <a href="#/agents"><Icon name="agents" size={16}/>{text.nav.agents}<Icon name="chevron-right" size={14}/></a>
      </div>
    </section>
    {shown('voice') && <section className="settings-group" aria-labelledby="voice-settings-title">
      <SectionHeading title={sectionTitle('voice')} description={description('voice')} id="voice-settings-title" /><VoiceSettings inline />
    </section>}
    {shown('shortcuts') && <section className="settings-group" aria-labelledby="shortcuts-settings-title"><SectionHeading title={sectionTitle('shortcuts')} id="shortcuts-settings-title"/><DesktopCommandSettings /></section>}
    {shown('storage') && <section className="settings-group" aria-labelledby="storage-settings-title">
      <SectionHeading title={sectionTitle('storage')} description={window.electron ? description('storage') : undefined} id="storage-settings-title"/>
      {desktopPaths && <dl className="settings-facts desktop-local-paths">
        <div><dt>{text.shell.modelsPath}</dt><dd><bdi dir="ltr">{desktopPaths.models}</bdi></dd></div>
        <div><dt>{text.shell.dataPath}</dt><dd><bdi dir="ltr">{desktopPaths.data}</bdi></dd></div>
      </dl>}
      <WorkspaceRecoverySettings />
    </section>}
    <section hidden={!shown('terminal')} className="settings-group" aria-labelledby="terminal-settings-title">
      <SectionHeading title={sectionTitle('terminal')} description={description('terminal')} id="terminal-settings-title" />
      {window.electron?.openTerminal ? <ActionCard icon="terminal" title={copy.terminal} description="OffGrid CLI" onClick={() => void window.electron!.openTerminal!().catch(reason => setError(reason instanceof Error ? reason.message : text.common.error))} /> : <p>{copy.browser}</p>}
    </section>
    <section hidden={!shown('access')} className="settings-group" aria-labelledby="access-settings-title">
      <SectionHeading title={sectionTitle('access')} description={description('access')} id="access-settings-title" />
      <div className="settings-panel"><div><h3>{text.settings.computerUse}</h3><p>{computerDescription}</p></div>{admin && !!details.computer?.active_sessions && <div className="settings-actions"><span role="status" className={details.computer.emergency_stop ? 'status-pill danger' : 'status-pill'}>{details.computer.emergency_stop ? text.settings.stopped : `${details.computer.active_sessions} ${text.settings.sessions}`}</span><button className="danger-button" disabled={stopping} onClick={() => void stopComputer()}>{stopping ? text.common.loading : text.settings.emergencyStop}</button></div>}</div>
    </section>
    <section hidden={!shown('advanced')} className="settings-group settings-about" aria-labelledby="workspace-title">
      <SectionHeading title={sectionTitle('advanced')} id="workspace-title" />
      <div className="settings-product"><strong>OffGrid</strong>{productVersion && <span>{productVersion}</span>}</div>
      {health === 'offline' && <p role="status">{text.guidance.serviceOffline}</p>}
      <div className="settings-service-details desktop-storage"><dl className="settings-facts">
      <div><dt>{management.serviceState}</dt><dd>{health === 'ready' ? text.status.ready : health === 'checking' ? text.status.checking : text.status.offline}</dd></div>
      <div><dt>{text.settings.service}</dt><dd><code id="settings-service-url" tabIndex={-1} dir="ltr">{backend?.url ?? window.location.origin}</code></dd></div>
      {serviceVersion && serviceVersion !== productVersion && <div><dt>{text.settings.version}</dt><dd>{serviceVersion}</dd></div>}

    </dl></div>

    <details className="settings-diagnostics desktop-storage"><summary>{management.diagnostics}</summary><p>{description('advanced')}</p><p>{text.guidance.connectionMeaning}</p><dl>
      {details.identity?.api_version != null && <div><dt>API</dt><dd>{details.identity.api_version}</dd></div>}
      {backend && <><div><dt>{compatibility.title}</dt><dd>{backend.compatibilityBasis === 'declared-contract' ? compatibility.declared : backend.compatibilityBasis === 'reviewed-legacy' ? compatibility.legacy : unknown}{backend.bridgeProtocol ? ` · ${backend.bridgeProtocol}` : ''}</dd></div><div><dt>{text.settings.service}</dt><dd>{backend.managedByDesktop ? compatibility.owned : compatibility.external}</dd></div></>}
      {details.identity?.ui_build_id && <div><dt>UI SHA-256</dt><dd><code>{details.identity.ui_build_id}</code></dd></div>}
      {details.config?.inference_slots != null && <div><dt>{text.settings.inferenceSlots}</dt><dd>{details.config.inference_slots}</dd></div>}
      {knowledge && details.rag && <div><dt>{text.settings.knowledge}</dt><dd>{details.rag.enabled ? text.settings.enabled : text.settings.disabled}</dd></div>}
    </dl>

    </details>
    </section>
    </div>
    </div>
  </div>;
}
