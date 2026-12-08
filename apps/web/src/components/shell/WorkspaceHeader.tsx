import { useEffect, useState } from 'react';
import { useI18n } from '../../i18n';
import { workspaceShell } from '../../i18n/workspace-shell';
import { Icon } from '../Icon';
import { KnownWork } from './KnownWork';
import { settingsNavigation } from '../../i18n/settings-navigation';

export function WorkspaceHeader({ title, shortcut, onCommands, narrow, navigationOpen, onNavigation, deviceActions }: {
  title: string; shortcut: string; onCommands: () => void; narrow: boolean; navigationOpen: boolean; onNavigation: () => void;
  deviceActions?: (target:HTMLSpanElement|null)=>void;
}) {
  const { messages: text, locale } = useI18n();
  const labels = workspaceShell[locale];
  const toggleLabel = narrow ? labels.navigation : navigationOpen ? labels.collapse : labels.expand;
  const [terminalAvailable, setTerminalAvailable] = useState(false);
  useEffect(() => {
    let current = true;
    const bridge = window.electron;
    if (!bridge?.openTerminal || !bridge.getTerminalStatus) return;
    void bridge.getTerminalStatus().then(status => { if (current) setTerminalAvailable(status.available); }).catch(() => { if (current) setTerminalAvailable(false); });
    return () => { current = false; };
  }, []);
  return <header className="topbar">
    <div className="topbar-leading">
      <button type="button" className={`utility-button icon-button ${narrow ? 'navigation-trigger' : 'sidebar-collapse'}`}
        title={toggleLabel} aria-label={toggleLabel} aria-expanded={navigationOpen} aria-controls="workspace-sidebar" onClick={onNavigation}>
        <Icon name={narrow ? 'menu' : navigationOpen ? 'sidebar-collapse' : 'sidebar-expand'} size={20} />
      </button>
      <h1>{title}</h1>
    </div>
    <div className="topbar-actions">
      <span className="device-access-actions" ref={deviceActions}/>
      <KnownWork />
      {terminalAvailable && <button className="utility-button icon-button" title={`${settingsNavigation[locale].terminal} (Ctrl+\u0060)`} aria-label={settingsNavigation[locale].terminal} onClick={() => void window.electron?.openTerminal?.()}><Icon name="terminal" size={18} /></button>}
      <button type="button" className="command-trigger" onClick={onCommands} aria-haspopup="dialog" aria-keyshortcuts="Control+k Meta+k"
        aria-label={`${text.shell.quickActions} (${shortcut})`} title={`${text.shell.quickActions} (${shortcut})`}>
        <Icon name="search" size={16} />
      </button>
    </div>
  </header>;
}
