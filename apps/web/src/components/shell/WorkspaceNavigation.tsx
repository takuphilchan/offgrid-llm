import { workSurface } from '../../i18n/work-surface';
import { useI18n } from '../../i18n';
import { workspaceShell } from '../../i18n/workspace-shell';
import { navigationGroups, type Page, type ServiceHealth } from '../../lib/navigation';
import { useEffect, useRef, useState } from 'react';
import { useFocusScope } from '../../lib/focus-scope';
import { Icon } from '../Icon';
import { BrandMark } from '../BrandMark';
import { sourceClose } from '../../i18n/knowledge-original';
import { workspaceHelp } from '../../i18n/workspace-help';

function RailLink({ item, label, active, compact, onActivate }: { item: Page | 'home'; label: string; active: boolean; compact: boolean; onActivate: () => void }) {
  const [visible, setVisible] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const dismiss = () => { clearTimeout(timer.current); setVisible(false); };
  useEffect(() => () => clearTimeout(timer.current), []);
  return <a href={`#/${item}`} className={active ? 'nav-link active' : 'nav-link'} aria-label={label} aria-current={active ? 'page' : undefined}
    data-label-open={(compact && visible) || undefined}
    onPointerEnter={event => { if (compact && event.pointerType !== 'touch') timer.current = setTimeout(() => setVisible(true), 450); }}
    onPointerLeave={dismiss} onBlur={dismiss}
    onFocus={event => { if (compact && event.currentTarget.matches(':focus-visible')) setVisible(true); }}
    onKeyDown={event => { if (event.key === 'Escape' && visible) { dismiss(); if (!document.querySelector(':popover-open')) event.stopPropagation(); } }}
    onClick={event => {
      // The desktop capture handler already dismisses the terminal. Revealing
      // the active workspace should retain its current conversation or section.
      if (active && document.documentElement.hasAttribute('data-native-terminal-visible')
        && event.button === 0 && !event.ctrlKey && !event.metaKey && !event.shiftKey && !event.altKey) event.preventDefault();
      dismiss();
      onActivate();
    }}>
    <Icon name={item} size={18} /><span>{label}</span>
  </a>;
}

export function WorkspaceNavigation({ page, open, narrow, collapsed, onClose, onHelp, historyRef, actionRef }: {
  page: Page; health: ServiceHealth; open: boolean; narrow: boolean; onClose: () => void;
  collapsed: boolean; onHelp: () => void;
  historyRef: (element: HTMLDivElement | null) => void; actionRef: (element: HTMLDivElement | null) => void;
}) {
  const { messages: text, locale } = useI18n();
  const labels = workspaceShell[locale];
  const panel = useRef<HTMLElement>(null);
  useFocusScope(panel, narrow && open, onClose);
  const hasContext = page === 'chat' || page === 'settings';
  const showContext = narrow ? page === 'chat' : hasContext && !collapsed;
  const chatActionInDetail = page === 'chat' && !narrow && !collapsed;
  const newChat = page !== 'chat' && <a className="new-chat-button" href="#/chat/new" onClick={onClose} title={text.chat.newChat} aria-label={text.chat.newChat}><Icon name="compose" size={18} /><span>{text.chat.newChat}</span></a>;
  return <aside ref={panel} id="workspace-sidebar" data-page={page} className={`sidebar${open ? ' open' : ''}`} role={narrow && open ? 'dialog' : undefined} aria-modal={narrow && open || undefined} aria-label={labels.navigation}>
    {narrow && <div className="sidebar-heading drawer-heading">
      <strong>{text.product}</strong>
      <button className="icon-button sidebar-toggle" type="button" aria-label={sourceClose[locale]} onClick={onClose}><Icon name="close" size={18}/></button>
    </div>}
    <div className="sidebar-rail">
      <a className="rail-brand" href="#/home" aria-label={text.product} onClick={onClose}><BrandMark /></a>
      {!chatActionInDetail && <div className="sidebar-create" ref={actionRef}>{newChat}</div>}
    <nav id="workspace-navigation" className="primary-nav" aria-label={labels.navigation}>
      {navigationGroups.filter(group => group.label === 'work').map(group => <div className={`nav-section nav-section-${group.label}`} key={group.label}>
      <div className="nav-group" role="group" aria-label={text.shell[group.label]}>
        {group.items.map(item => <div key={item} className={item === 'chat' ? 'sidebar-chat-row' : 'sidebar-nav-row'}><RailLink item={item} label={item === 'knowledge' ? workSurface(locale).library : text.nav[item]} active={page === item} compact={collapsed && !narrow} onActivate={onClose} /></div>)}
      </div>
      </div>)}
    </nav>
    <div className="sidebar-foot">
      <button type="button" className="nav-link help-trigger" aria-label={workspaceHelp[locale].help} title={workspaceHelp[locale].help} onClick={onHelp}><Icon name="help" size={18}/><span>{workspaceHelp[locale].help}</span></button>
      <RailLink item="settings" label={text.nav.settings} active={page === 'settings'} compact={collapsed && !narrow} onActivate={onClose} />
    </div>
    </div>
    <div className="sidebar-detail" hidden={!showContext}>
      {!narrow && <div className="sidebar-heading">
        <strong>{page === 'settings' ? text.nav.settings : text.product}</strong>
      </div>}
      {chatActionInDetail && <div className="sidebar-create" ref={actionRef} />}
      <div className="sidebar-conversations">
        <div ref={historyRef} className="sidebar-context" hidden={!hasContext} />
      </div>
    </div>
  </aside>;
}
