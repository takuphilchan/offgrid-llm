import { useEffect, useRef, useState } from 'react';
import { api, type AgentResourceRestrictions, type ChatSession, type SessionTurn } from '../../api/client';
import { canonicalInputs, submitCanonicalSession, retainedCanonicalAnswer, inputRoutesToWork, type CanonicalInput, type CanonicalQuestion, type CanonicalInputMode } from './canonical-input';
import { messageText } from './chat-presentation';
import {clearSubmittedDraft, draftKey} from '../../lib/drafts';
import {useDraftScope} from '../../lib/draft-scope';
import type {useConversationConfiguration} from './agent-configuration';
import type {SpeechSource} from '../../lib/speech-delivery';
import {sameSnapshot} from './snapshot-equal';

export function canonicalSpeechSource(session: string, input: CanonicalInput): SpeechSource {
  return {kind: 'canonical', session, turnID: input.id, conversationID: input.conversation_id, runID: input.run_id};
}

export function useCanonicalConversation(name: string, id: string, handlers: {
  receive: (session: ChatSession, turn: SessionTurn | null) => void;
  answered: (answer: string, input: CanonicalInput) => void; unavailable: (input: CanonicalInput) => void;
}) {
  const [inputs, setInputs] = useState<CanonicalInput[]>([]);
  const [question, setQuestion] = useState<CanonicalQuestion | null>(null);
  const [policy, setPolicy] = useState<{id:string; restrictions:AgentResourceRestrictions} | null>(null);
  const policyRevision = useRef(0);
  const [focused, setFocused] = useState<{conversation: string; item: Awaited<ReturnType<typeof api.conversations.workItem>>} | null>(null);
  const scope = useDraftScope(), requestKey = draftKey(scope, 'canonical-request', name);
  const [pendingAnswer, setPendingAnswer] = useState(false);
  const [inputMode, setInputMode] = useState<CanonicalInputMode>('auto');
  const [error, setError] = useState('');
  const receiver = useRef(handlers); receiver.current = handlers;
  const replyID = useRef('');
  const wake = useRef<() => void>(() => {});
  useEffect(() => {
    setInputs([]); setQuestion(null); setFocused(null); setInputMode('auto'); setPendingAnswer(!!retainedCanonicalAnswer(requestKey, id)); setError('');
    if (!name || !id) return;
    let alive = true, pending = false, again = false, interval = 1000;
    let timer: ReturnType<typeof setTimeout>;
    let lastSession: ChatSession | undefined;
    let lastTurn: SessionTurn | null = null;
    const controller = new AbortController();
    const refresh = async () => {
      if (!alive) return;
      if (pending) {again = true; return;}
      clearTimeout(timer);
      pending = true;
      try {
        const observedPolicyRevision=policyRevision.current;
        const [session, entries, current] = await Promise.all([api.session(name, controller.signal), canonicalInputs(id, controller.signal), api.conversations.get(id, controller.signal)]);
        if (!alive) return;
        const ceiling = current.preferences?.restrictions ?? {};
        if(observedPolicyRevision===policyRevision.current)setPolicy(previous => previous?.id === id && sameSnapshot(previous.restrictions, ceiling) ? previous : {id,restrictions:ceiling});
        const unresolved = retainedCanonicalAnswer(requestKey, id);
        // Follow newly accepted delivery promptly, then rely on the existing
        // job stream. Idle chats recheck access and changes less frequently.
        const awaitingDelivery = entries.some(input => input.state === 'accepted' && !input.run_id && !input.delivery_issue);
        const active = entries.some(input => !input.settled_at && !input.applied_at && !['failed','stopped'].includes(input.state));
        interval = awaitingDelivery ? 200 : active || unresolved ? 1000 : 2500;
        setInputs(previous => sameSnapshot(previous, entries) ? previous : entries);
        setPendingAnswer(!!unresolved);
        const question = unresolved && unresolved.payload.question_id !== current.pending_question?.id ? null : current.pending_question ?? null;
        setQuestion(previous => sameSnapshot(previous, question) ? previous : question);
        setError('');
        const turn = session.turn;
        const linked = turn?.job_id && !entries.some(input => input.run_id === turn.job_id) ? turn : null;
        if (!sameSnapshot(lastSession, session) || !sameSnapshot(lastTurn, linked)) {
          lastSession = session;
          lastTurn = linked;
          receiver.current.receive(session, linked);
        }
        // The foreground answer can finish while a delegated editor or browser
        // still needs local consent. Resolve the service's current focus only.
        let item: Awaited<ReturnType<typeof api.conversations.workItem>> | null = null;
        if (current.focused_work_id && entries.some(entry => entry.created_work_id === current.focused_work_id || entry.work_id === current.focused_work_id)) {
          item = await api.conversations.workItem(current.focused_work_id, controller.signal).catch(() => null);
          if (!alive) return;
          const snapshot = item;
          setFocused(previous => snapshot?.work?.id === current.focused_work_id && snapshot?.run?.run_id && snapshot.work.run_id === snapshot.run.run_id
            ? (previous?.conversation === id && sameSnapshot(previous.item, snapshot) ? previous : {conversation:id, item:snapshot}) : null);
        } else if (alive) setFocused(null);
        const reply = entries.find(input => input.id === replyID.current);
        if (reply && (reply.state === 'failed' || reply.stopped_at || reply.context_unavailable)) {
          replyID.current = ''; receiver.current.unavailable(reply);
        } else if (reply?.run_status === 'completed') {
          const delegated = inputRoutesToWork(reply);
          const workID = reply.created_work_id || reply.work_id;
          const runID = delegated ? (workID && item?.work.id === workID && item.run?.status === 'completed' && item.work.run_id === item.run.run_id ? item.run.run_id : '') : reply.run_id;
          const answer = runID && session.messages.find(message => message.job_id === runID && (delegated || message.turn_id === reply.id) && message.role === 'assistant');
          if (answer) {replyID.current = ''; receiver.current.answered(messageText(answer.content), reply);}
        }
      } catch (reason) { if (alive && reason instanceof Error) setError(reason.message); }
      finally { pending = false; if (alive) {timer=setTimeout(()=>void refresh(),again?0:interval);again=false;} }
    };
    wake.current = () => void refresh();
    void refresh();
    return () => {alive = false; controller.abort(); clearTimeout(timer); wake.current = () => {};};
  }, [name, id, requestKey]);
  const control = async (input: CanonicalInput, kind: 'stop' | 'continue') => {
    const current = await api.conversations.get(id);
    await api.conversations.inputCommand(id, {request_id: crypto.randomUUID(), target_id: input.id, expected_revision: current.revision, kind, payload: {}});
    wake.current();
  };
  const send = async (options: Parameters<typeof submitCanonicalSession>[0], draftKey: string, submitted: string, valid: () => boolean, accepted?: (input: CanonicalInput) => void, mode = inputMode) => {
    const input = await submitCanonicalSession({...options, question: mode === 'auto' ? question : null, intent: mode === 'auto' ? undefined : mode});
    clearSubmittedDraft(draftKey, submitted);
    if (valid()) {accepted?.(input); setInputMode('auto'); replyID.current = input.incorporation === 'worker_answer' ? '' : input.id; wake.current();}
  };
  const isAnsweringQuestion = (mode = inputMode) => mode === 'auto' && !!question || pendingAnswer;
  const acceptAccessPreference=(restrictions:AgentResourceRestrictions)=>{
    policyRevision.current++;setPolicy({id,restrictions});wake.current();
  };
  return {inputs, question, ceiling:policy?.id === id ? policy.restrictions : undefined, acceptAccessPreference, focused: focused?.conversation === id ? focused.item : null, inputMode, setInputMode, pendingAnswer, answeringQuestion: isAnsweringQuestion(), isAnsweringQuestion, error, control, replyID, send, refresh: () => wake.current()};
}

export async function canonicalConfiguration(id: string) {
  const [current, effective] = await Promise.all([api.conversations.get(id), api.conversations.configuration(id)]);
  const profile = current.preferences.profile_id ? await api.agentProfile(current.preferences.profile_id, current.preferences.profile_revision) : null;
  return {version: 1 as const, profile, model: effective.model ?? '', restrictions: current.preferences.restrictions ?? {}};
}

export function restoreCanonicalConfiguration(id: string, configuration: ReturnType<typeof useConversationConfiguration>, revision: number, valid: () => boolean, model: (value: string) => void, failed: (reason: unknown) => void, settled: () => void) {
  void canonicalConfiguration(id).then(saved => {
    if (!valid()) return;
    const restored = configuration.restore(saved, revision);
    if (restored) model(restored);
  }).catch(reason => {if (valid() && configuration.isCurrent(revision)) failed(reason);}).finally(() => {if (valid()) settled();});
}
