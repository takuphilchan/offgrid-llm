import { useState } from 'react';
import { useI18n } from '../../i18n';
import { useTaskStatus } from '../agents/useTaskStatus';
import { conversationWorkText } from '../../i18n/conversation-work';
import type { CanonicalInput, CanonicalQuestion, CanonicalInputMode } from './canonical-input';
import { conversationInputModeText } from '../../i18n/conversation-input-mode';
import { Icon } from '../../components/Icon';
import './canonical-activity.css';

export function pendingCanonicalInputs(inputs: CanonicalInput[]) {
  return inputs.filter(input => !input.applied_at && !input.settled_at && !['failed', 'stopped'].includes(input.state));
}

export function ConversationInputMode({mode, chooseMode, question, disabled}: {mode: CanonicalInputMode; chooseMode: (mode: CanonicalInputMode) => void; question?: CanonicalQuestion | null; disabled: boolean}) {
  const {locale} = useI18n(), copy = conversationInputModeText[locale];
  return <label className="composer-input-mode">{copy.label}<select value={mode} disabled={disabled} onChange={event => chooseMode(event.target.value as CanonicalInputMode)}>
    <option value="auto">{question ? copy.answer : copy.message}</option>
    {(question || mode === 'message') && <option value="message">{copy.message}</option>}
    <option value="new_work">{copy.newWork}</option>
  </select></label>;
}

export function ConversationModeOverride({mode, chooseMode, disabled}: {mode: CanonicalInputMode; chooseMode:(mode:CanonicalInputMode)=>void; disabled:boolean}) {
  const {messages,locale}=useI18n(), copy=conversationInputModeText[locale];
  if (mode === 'auto') return null;
  return <div className="composer-mode-override"><span>{mode === 'new_work' ? copy.newWork : copy.message}</span><button type="button" className="icon-button" disabled={disabled} aria-label={messages.models.cancel} onClick={() => chooseMode('auto')}><Icon name="close" size={16} /></button></div>;
}

export function CanonicalInputActivity({inputs, control, error, question}: {inputs: CanonicalInput[]; control: (input: CanonicalInput, kind: 'stop'|'continue') => Promise<void>; error: string; question?: CanonicalQuestion | null}) {
  const {messages, locale} = useI18n(), status = useTaskStatus();
  const [busy, setBusy] = useState(''), [failure, setFailure] = useState('');
  const pending = pendingCanonicalInputs(inputs);
  const act = async (input: CanonicalInput, kind: 'stop'|'continue') => {
    setBusy(input.id); setFailure('');
    try { await control(input, kind); }
    catch (reason) { setFailure(reason instanceof Error ? reason.message : messages.common.error); }
    finally { setBusy(''); }
  };
  if (!pending.length && !error && !failure && !question) return null;
  const plainProgress = pending.length === 1 && !question && !error && !failure && !pending[0].delivery_issue && !pending[0].decision_issue && pending[0].state !== 'stopping' && pending[0].run_status === 'running';
  return <section className="canonical-response-status" data-progress-only={plainProgress || undefined} aria-label={conversationWorkText[locale].activity}>
    {question && <p className="composer-question" role="status">{question.content}</p>}
    {pending.length > 0 && <div className="canonical-response-summary" role="status"><span className="response-pulse" aria-hidden="true"/>{status(pending[0].state === 'accepted' ? 'pending' : pending[0].state === 'stopping' ? 'stopping' : pending[0].run_status ?? pending[0].state)}{pending.length > 1 && <span> · {pending.length}</span>}</div>}
    {pending.filter(input => input.delivery_issue || input.decision_issue || input.run_status === 'interrupted').map(input => <div className="canonical-response-issue" key={input.id}>
      {input.delivery_issue && <p role="status">{input.delivery_issue.message}</p>}
      {input.decision_issue && <p role="status">{input.decision_issue.message}</p>}
      {input.run_status === 'interrupted' && !input.stopped_at && <button type="button" className="secondary-button" disabled={!!busy} onClick={() => void act(input,'continue')}>{messages.models.resume}</button>}
    </div>)}
    {(failure || error) && <p role="alert">{failure || error}</p>}
  </section>;
}
