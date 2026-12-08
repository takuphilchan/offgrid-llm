import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { APIError } from '../api/client';
import { useI18n } from '../i18n';
import { interaction } from '../i18n/interaction';
import { presentation } from '../i18n/presentation';
import { deleteConversationBody } from '../i18n/history-deletion';
import { activityArchive } from '../i18n/activity-archive';

export type HistoryItem = { id: string; label: string; canonicalId?: string; revision?: number };
export type HistoryFailure = {item: HistoryItem; reason: unknown};
type DeleteReview = {content: ReactNode; confirmLabel?: string; confirmDisabled?: boolean};

// Delete exactly the snapshot the user confirmed, not items added in another
// tab afterwards. Partial failure keeps only failed items selected for retry.
export function HistoryDeleteDialog({ items, kind, remove, onDeleted, onClose, review }: {
  items: HistoryItem[]; kind: 'chats' | 'tasks' | 'archive'; remove: (id: string, previousFailure?: unknown) => Promise<unknown>;
  onDeleted: (ids: string[]) => void; onClose: () => void;
  review?: (failures: HistoryFailure[], remaining: HistoryItem[], busy: boolean) => DeleteReview;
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
  const [failures, setFailures] = useState<HistoryFailure[]>([]);
  const [batchError, setBatchError] = useState('');
  const currentReview = failures.length ? review?.(failures, remaining, busy) : undefined;
  const singleChat = kind === 'chats' && remaining.length === 1;
  const [beforeName, afterName] = deleteConversationBody[locale].split('{name}');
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
    if (locked.current || currentReview?.confirmDisabled) return;
    locked.current = true; stopRequested.current = false; setStopping(false); setProcessed(0); setBusy(true); setBatchError('');
    const removed: string[] = [], retry: HistoryItem[] = [], nextFailures: HistoryFailure[] = [];
    const previous = new Map(failures.map(failure => [failure.item.id, failure]));
    const keepUnattempted = (index: number) => {
      for (const item of remaining.slice(index)) {
        retry.push(item);
        const known = previous.get(item.id);
        if (known) nextFailures.push(known);
      }
    };
    for (let index = 0; index < remaining.length; index++) {
      if (stopRequested.current) { keepUnattempted(index); break; }
      const item = remaining[index];
      try { await remove(item.id, previous.get(item.id)?.reason); removed.push(item.id); }
      catch (reason) {
        if (kind === 'tasks' && reason instanceof APIError && reason.status === 404) removed.push(item.id);
        else {
          retry.push(item); nextFailures.push({item, reason});
          if (reason instanceof TypeError || reason instanceof APIError && (reason.status >= 500 || reason.status === 408 || reason.status === 401)) {
            setBatchError(reason.message);
            keepUnattempted(index + 1);
            break;
          }
        }
      }
      setProcessed(index + 1);
    }
    if (removed.length) onDeleted(removed);
    locked.current = false; setBusy(false);
    if (!retry.length) onClose();
    else { setRemaining(retry); setFailures(nextFailures); }
  };
  return <dialog closedby="any" ref={dialog} className={`history-delete-dialog${kind === 'chats' ? ' chat-delete-dialog' : ''}`} aria-labelledby={`${id}-title`} aria-describedby={`${id}-body`} onCancel={event => { event.preventDefault(); if (!locked.current) onClose(); }}>
    <h2 id={`${id}-title`}>{archive ? archive.bulk : kind === 'chats' && items.length === 1 ? text.chat.deleteConversation : text.history.confirmTitle}</h2>
    <p id={`${id}-body`}>{archive ? archive.review.replace('{count}',String(remaining.length)) : singleChat ? <>{beforeName}<bdi>{remaining[0].label}</bdi>{afterName}</> : (kind === 'chats' ? text.history.deleteChatsBody : text.history.deleteTasksBody).replace('{count}', String(remaining.length))}</p>
    {!singleChat && !currentReview && <ul>{remaining.slice(0, 5).map(item => <li key={item.id}>{item.label}</li>)}{remaining.length > 5 && <li>+{remaining.length - 5}</li>}</ul>}
    {currentReview?.content}
    {!currentReview && failures.length > 0 && <>
      <p role="alert">{batchError || (archive?.failed ?? text.history.partialFailure).replace('{count}', String(failures.length))}</p>
      <details className="history-delete-reasons"><summary>{presentation[locale].details}</summary>{failures.map(({item,reason})=><div key={item.id}><strong>{item.label}</strong><p>{reason instanceof Error ? reason.message : text.common.error}</p></div>)}</details>
    </>}
    {busy && <p role="status">{interaction[locale].deleteProgress.replace('{done}', String(processed)).replace('{total}', String(remaining.length))}</p>}
    <div className="history-dialog-actions"><button ref={cancel} className="secondary-button" disabled={stopping && busy} onClick={() => { if (busy) { stopRequested.current = true; setStopping(true); } else onClose(); }}>{busy ? interaction[locale].stopAfterCurrent : text.models.cancel}</button><button className={archive ? 'primary-button' : 'danger-button'} disabled={busy || currentReview?.confirmDisabled} onClick={() => void confirm()}>{busy ? (archive ? text.common.loading : text.history.deleting) : currentReview?.confirmLabel ?? (failures.length && archive ? text.common.retry : archive?.archive ?? text.models.confirmDelete)}</button></div>
  </dialog>;
}
