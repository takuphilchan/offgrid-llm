import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { APIError } from '../api/client';
import { useI18n } from '../i18n';
import { interaction } from '../i18n/interaction';
import { presentation } from '../i18n/presentation';
import { deleteConversationBody } from '../i18n/history-deletion';
import { activityArchive } from '../i18n/activity-archive';

export type HistoryItem = { id: string; label: string; canonicalId?: string; revision?: number };

// Delete exactly the snapshot the user confirmed, not items added in another
// tab afterwards. Partial failure keeps only failed items selected for retry.
export function HistoryDeleteDialog({ items, kind, remove, onDeleted, onClose, options, onFailure, confirmDisabled = false }: {
  items: HistoryItem[]; kind: 'chats' | 'tasks' | 'archive'; remove: (id: string) => Promise<unknown>;
  onDeleted: (ids: string[]) => void; onClose: () => void;
  options?: (busy: boolean) => ReactNode;
  onFailure?: (reason: unknown) => void;
  confirmDisabled?: boolean;
}) {
  const { messages: text, locale } = useI18n();
  const archive = kind === 'archive' ? activityArchive(locale) : undefined;
  const dialog = useRef<HTMLDialogElement>(null);
  const cancel = useRef<HTMLButtonElement>(null);
  const locked = useRef(false);
  const stopRequested = useRef(false);
  const [stopping, setStopping] = useState(false);
  const [processed, setProcessed] = useState(0);
  const [remaining, setRemaining] = useState(items);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const [serviceError, setServiceError] = useState('');
  const [reasons,setReasons]=useState<{label:string;message:string}[]>([]);
  const id = useId();
  useEffect(() => {
    const element = dialog.current!;
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    // showModal closes a native auto-popover. Its action is no longer a valid
    // focus destination after Cancel, so remember the visible utility trigger.
    const trigger = previous?.closest('.utility-popover')?.querySelector<HTMLElement>('button[popovertarget]');
    element.showModal(); cancel.current?.focus();
    return () => {
      element.close();
      const target = previous?.isConnected && previous.getClientRects().length ? previous : trigger;
      if (target?.isConnected && target.getClientRects().length) target.focus();
    };
  }, []);
  const confirm = async () => {
    if (locked.current) return;
    locked.current = true; stopRequested.current = false; setStopping(false); setProcessed(0); setBusy(true); setFailed(false); setServiceError('');
    const removed: string[] = [], failures: HistoryItem[] = [];
    let failure = false;
    const details: {label:string;message:string}[]=[];
    for (let index = 0; index < remaining.length; index++) {
      if (stopRequested.current) { failures.push(...remaining.slice(index)); break; }
      const item = remaining[index];
      try { await remove(item.id); removed.push(item.id); }
      catch (reason) {
        if (!archive && reason instanceof APIError && reason.status === 404) removed.push(item.id);
        else {
          const message = reason instanceof Error ? reason.message : text.common.error;
          failures.push(item); failure = true; onFailure?.(reason);
          if (reason instanceof TypeError || reason instanceof APIError && (reason.status >= 500 || reason.status === 408 || reason.status === 401)) {
            setServiceError(message);
            failures.push(...remaining.slice(index + 1));
            break;
          }
          details.push({label:item.label,message});
        }
      }
      setProcessed(index + 1);
    }
    onDeleted(removed);
    locked.current = false; setBusy(false);
    if (!failures.length) onClose();
    else { setRemaining(failures); setFailed(failure); setReasons(details); }
  };
  return <dialog closedby="any" ref={dialog} className="history-delete-dialog" aria-labelledby={`${id}-title`} aria-describedby={`${id}-body`} onCancel={event => { event.preventDefault(); if (!locked.current) onClose(); }}>
    <h2 id={`${id}-title`}>{archive ? archive.bulk : kind === 'chats' && items.length === 1 ? text.chat.deleteConversation : text.history.confirmTitle}</h2>
    <p id={`${id}-body`}>{archive ? archive.review.replace('{count}',String(remaining.length)) : kind === 'chats' && remaining.length === 1 ? deleteConversationBody[locale] : (kind === 'chats' ? text.history.deleteChatsBody : text.history.deleteTasksBody).replace('{count}', String(remaining.length))}</p>
    <ul>{remaining.slice(0, 5).map(item => <li key={item.id}>{item.label}</li>)}{remaining.length > 5 && <li>+{remaining.length - 5}</li>}</ul>
    {options?.(busy)}
    {failed && <p role="alert">{serviceError || (archive?.failed ?? text.history.partialFailure).replace('{count}', String(reasons.length))}</p>}
    {failed && reasons.length>0 && <details className="history-delete-reasons"><summary>{presentation[locale].details}</summary>{reasons.map((reason,index)=><div key={index}><strong>{reason.label}</strong><p>{reason.message}</p></div>)}</details>}
    {busy && <p role="status">{interaction[locale].deleteProgress.replace('{done}', String(processed)).replace('{total}', String(remaining.length))}</p>}
    <div className="history-dialog-actions"><button ref={cancel} className="secondary-button" disabled={stopping && busy} onClick={() => { if (busy) { stopRequested.current = true; setStopping(true); } else onClose(); }}>{busy ? interaction[locale].stopAfterCurrent : text.models.cancel}</button><button className={archive ? 'primary-button' : 'danger-button'} disabled={busy || confirmDisabled} onClick={() => void confirm()}>{busy ? (archive ? text.common.loading : text.history.deleting) : failed && archive ? text.common.retry : (archive?.archive ?? text.models.confirmDelete)}</button></div>
  </dialog>;
}
