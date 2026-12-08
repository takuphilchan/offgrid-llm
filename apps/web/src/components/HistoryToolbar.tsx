import { useI18n } from '../i18n';
import { workspaceExperience } from '../i18n/workspace-experience';
import { Icon } from './Icon';
import { SearchField } from './SearchField';
import { UtilityPopover } from './UtilityPopover';

/** The caller supplies the confirmed-list snapshot and existing delete authority. */
export function HistoryToolbar({ query, onQuery, searchLabel, title, count, busy, refresh, clear, clearLabel, clearDisabled, protection, visibleClear = false, archive }: {
  query: string; onQuery: (value: string) => void; searchLabel: string; title: string; count: number;
  busy?: boolean; refresh: () => void; clear: () => void; clearLabel: string; clearDisabled?: boolean; protection?: string; visibleClear?: boolean;
  archive?: {label: string; review: () => void};
}) {
  const { locale, messages } = useI18n();
  if (!count && !query) return null;
  return <div className="workspace-history-toolbar">
    <span className="history-toolbar-title">{title}</span>
    {count > 0 && <UtilityPopover compact label={workspaceExperience[locale].manageHistory} trigger={<Icon name="sliders" size={17} />} triggerClassName="utility-button icon-button history-manage" className="history-tools" align="end">
      <button type="button" className="secondary-button" disabled={busy} onClick={refresh}>{messages.common.refresh}</button>
      {(!visibleClear || archive && !clearDisabled) && <button type="button" className="secondary-button" disabled={busy || clearDisabled} onClick={clear}>{clearLabel}</button>}
      {protection && <p className="workspace-secondary">{protection}</p>}
    </UtilityPopover>}
    <SearchField label={searchLabel} value={query} onChange={onQuery} />
    {visibleClear && count > 0 && <button type="button" className="text-button history-clear-visible" data-unavailable={!archive && !!clearDisabled} disabled={busy || !archive && clearDisabled} onClick={archive?.review ?? clear}><Icon name={archive ? 'archive' : 'trash'} size={16}/>{archive?.label ?? clearLabel}</button>}
  </div>;
}
