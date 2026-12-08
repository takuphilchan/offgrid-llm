import { useState } from 'react';
import { api, APIError } from '../../api/client';
import { HistoryDeleteDialog, type HistoryItem } from '../../components/HistoryDeleteDialog';
import { useI18n } from '../../i18n';
import { activityText } from '../../i18n/activity';
import { conversationWorkText } from '../../i18n/conversation-work';
import { chatDeleteRecovery } from '../../i18n/history-deletion';
import { presentation } from '../../i18n/presentation';

type WorkPolicy = 'retain' | 'stop';
function conflictCode(reason: unknown): string {
  if (!(reason instanceof APIError)) return '';
  if (reason.status === 403) return 'ownership';
  return reason.status === 409 ? reason.data?.error?.code ?? '' : '';
}
function keepRecord(code: string) {
  return code === 'conversation_work_unconfirmed' || code === 'task_stop_pending';
}

export function ChatHistoryDelete({ items, onDeleted, onClose, onOpen }: {
  onOpen?: (name:string)=>void; items: HistoryItem[]; onDeleted: (ids: string[]) => void; onClose: () => void;
}) {
  const { locale } = useI18n();
  const copy = chatDeleteRecovery[locale], work = conversationWorkText[locale], activity = activityText(locale);
  const [choices, setChoices] = useState(() => new Map<string, WorkPolicy>());
  return <HistoryDeleteDialog items={items} kind="chats" onDeleted={onDeleted} onClose={onClose}
    remove={async (name, previousFailure) => {
      const code = conflictCode(previousFailure);
      const policy = keepRecord(code) ? 'retain' : code === 'conversation_has_work' ? choices.get(name) : undefined;
      const item = items.find(item => item.id === name);
      let canonical;
      if (item?.canonicalId) {
        let revision = item.revision ?? 1;
        try { revision = (await api.conversations.get(item.canonicalId)).revision; }
        catch (reason) { if (!(reason instanceof APIError && reason.status === 404)) throw reason; }
        canonical = {id:item.canonicalId, revision};
      }
      // A tombstone can precede local cleanup. Only the DELETE response can
      // confirm that the approved conversation and its drafts may be removed.
      const result = await api.deleteSession(name, policy, canonical);
      if (result?.success !== true) throw new Error(copy.failed);
    }}
    review={(failures, remaining, busy) => {
      const prior = new Map(failures.map(entry => [entry.item.id, entry.reason]));
      const single = remaining.length === 1;
      const blocked = failures.some(({item, reason}) => conflictCode(reason) === 'conversation_has_work' && !choices.has(item.id));
      return {
        confirmLabel: single && keepRecord(conflictCode(prior.get(remaining[0].id))) ? copy.deleteRetain : undefined,
        confirmDisabled: blocked || failures.length === remaining.length && failures.every(f => conflictCode(f.reason) === 'ownership'),
        content: <div className="chat-delete-review">
          {remaining.map(item => {
            const reason = prior.get(item.id), code = conflictCode(reason);
            const job = reason instanceof APIError && typeof reason.data?.error?.run_id === 'string' ? reason.data.error.run_id : '';
            const openChat = ['conversation_active_turn', 'conversation_input_pending', 'conversation_busy', 'conversation_link_pending'].includes(code);
            let message: string | undefined;
            if (code === 'conversation_work_unconfirmed') message = copy.unknown;
            else if (code === 'task_stop_pending') message = copy.stopping;
            else if (openChat) message = copy.pendingTurn;
            else if (code === 'conversation_conflict') message = activity.changed;
            else if (code === 'ownership') message = activity.protection('ownership');
            const unexpected = prior.has(item.id) && code !== 'conversation_has_work' && !message;
            return <section className="history-delete-recovery" key={item.id}>
              {!single && <strong dir="auto">{item.label}</strong>}
              {message && <p role="status">{message}</p>}
              {code === 'conversation_has_work' && <fieldset className="history-work-choice" disabled={busy}>
                <legend>{copy.active}</legend>
                {(['retain','stop'] as const).map(policy => <label key={policy}>
                  <input type="radio" name={`work-${item.id}`} checked={choices.get(item.id) === policy}
                    onChange={() => setChoices(old => new Map(old).set(item.id, policy))} />
                  <span>{policy === 'retain' ? copy.retain : work.stop}</span>
                </label>)}
              </fieldset>}
              {!busy && job && (keepRecord(code) || code === 'conversation_has_work') &&
                <a className="text-button" href={`#/activity/task/${encodeURIComponent(job)}`} onClick={onClose}>{work.inspect}</a>}
              {openChat && onOpen && <button className="text-button" disabled={busy} onClick={() => onOpen(item.id)}>{copy.openChat}</button>}
              {unexpected && <><p role="alert">{copy.failed}</p>{reason instanceof Error && reason.message !== copy.failed && <details className="history-delete-reasons">
                <summary>{presentation[locale].details}</summary><p>{reason.message}</p>
              </details>}</>}
            </section>;
          })}
        </div>,
      };
    }}/>;
}
