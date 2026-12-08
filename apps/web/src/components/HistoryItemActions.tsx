import { useI18n } from '../i18n';
import { workspaceExperience } from '../i18n/workspace-experience';
import { UtilityPopover } from './UtilityPopover';
import { Icon } from './Icon';
import type { ReactNode } from 'react';

/** No delete authority lives here: the caller keeps eligibility and confirmation. */
export function HistoryItemActions({ title, label, disabled, protection, onDelete, children }: {
  title: string; label: string; disabled?: boolean; protection?: string; onDelete: () => void; children?: ReactNode;
}) {
  const { locale } = useI18n();
  return <UtilityPopover compact label={`${workspaceExperience[locale].manageHistory}: ${title}`} trigger={<Icon name="chevron-down" size={16} />} triggerClassName="utility-button icon-button history-item-menu" className="history-item-actions" align="end">
    {children}
    <button type="button" className="danger-button" disabled={disabled} onClick={event => { event.currentTarget.closest<HTMLElement>('[popover]')?.hidePopover(); onDelete(); }}><Icon name="trash" size={16} />{label}</button>
    {disabled && protection && <p className="workspace-secondary">{protection}</p>}
  </UtilityPopover>;
}
