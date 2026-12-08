import { useCallback, useEffect, useRef, useState, type Dispatch, type RefObject, type SetStateAction } from 'react';
import { api, type ChatSession, type SessionTurn } from '../../api/client';
import { SessionResponseError, type ChatMetrics, type ChatPhase } from '../../api/session-stream';
import { useI18n } from '../../i18n';
import { useWorkActions } from '../../lib/active-work';
import { clearSubmittedDraft, draftKey, readDraft } from '../../lib/drafts';
import { useTaskRun } from '../agents/useTaskRun';
import { clearCompletedFileDraft } from './ComposerFiles';
import type { ConversationMessage } from './ConversationMessages';
import { workSettled } from './ConversationWork';
import { streamDisplay } from './chat-presentation';

interface SessionTurnOptions {
  activeName: string;
  draftScope: string;
  setConversation: Dispatch<SetStateAction<ConversationMessage[]>>;
  setSessions: Dispatch<SetStateAction<ChatSession[]>>;
  onSaved: () => void;
  stopSpeech: () => void;
  speakCompleted: (output: string, runID: string, turnID: string, mounted: RefObject<boolean>) => void;
}

/** Own the request, stream and saved turn while a chat is selected. */
export function useSessionTurns({activeName, draftScope, setConversation, setSessions, onSaved, speakCompleted, stopSpeech}: SessionTurnOptions) {
  const {messages: text} = useI18n();
  const work = useWorkActions();
  const [linkedTurn, setLinkedTurn] = useState<SessionTurn | null>(null);
  const [recoveryNeeded, setRecoveryNeeded] = useState(false);
  const { run: linkedRun, connection: jobConnection, error: jobReadError, refresh: refreshJob } = useTaskRun(linkedTurn?.job_id ?? '');
  const currentLinked = useRef<SessionTurn | null>(null); currentLinked.current = linkedTurn;
  const linkedUnsettled = !!linkedTurn && !workSettled(linkedRun?.status ?? linkedTurn.status);
  const canSendInstruction = linkedUnsettled && linkedRun?.can_steer === true;
  const spokenJob = useRef<{runID: string; turnID: string; session: string; current: () => boolean} | null>(null);
  const submittedJob = useRef('');
  const [busy, setBusy] = useState(false);
  const [phase, setPhase] = useState<ChatPhase>('queued');
  const [streamed, setStreamed] = useState('');
  const [streamAuthor, setStreamAuthor] = useState('');
  const [interrupted, setInterrupted] = useState(false);
  const [metrics, setMetrics] = useState<ChatMetrics>();
  const [limited, setLimited] = useState(false);
  const [error, setErrorText] = useState('');
  const [errorCode, setErrorCode] = useState('');
  const setError = useCallback((message: string, code = '') => { setErrorText(message); setErrorCode(code); }, []);
  const [errorAction, setErrorAction] = useState<'history' | 'request' | 'cancel' | null>('history');
  const controller = useRef<AbortController | null>(null);
  const activeTurn = useRef<{ name: string; id: string } | null>(null);
  const mounted = useRef(true);
  const selectionRevision = useRef(0);
  const projectedRevision=useRef<{id:string;revision:number}|undefined>(undefined);
  const acceptProjection=(session:ChatSession)=>{
    if(!session.canonical_id||session.control_revision===undefined)return true;
    const seen=projectedRevision.current;
    if(seen?.id===session.canonical_id&&session.control_revision<seen.revision)return false;
    projectedRevision.current={id:session.canonical_id,revision:session.control_revision};
    return true;
  };
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; selectionRevision.current++; controller.current?.abort(); }; }, []);
  const acceptLinkedTurn = (session: ChatSession, turn: SessionTurn, revision: number) => {
    if (!mounted.current || revision !== selectionRevision.current) return;
    activeTurn.current = { name: session.name, id: turn.id };
    setLinkedTurn(turn); setRecoveryNeeded(false); setBusy(false); setStreamed(''); setInterrupted(false);
    const saved = session.messages.some(message => message.turn_id === turn.id && message.role === 'user');
    setConversation(saved ? session.messages : [...session.messages, { role: 'user', content: turn.prompt }]);
    work.rememberChat(session.name, turn.status, turn.job_id);
  };
  const refreshLinkedConversation = async (turn: SessionTurn, explicitRecovery = false) => {
    const revision = selectionRevision.current, name = activeName;
    if (explicitRecovery) await api.recoverAgentTurn(name, turn.id);
    const session = await api.session(name);
    if (!mounted.current || revision !== selectionRevision.current || currentLinked.current?.id !== turn.id || !acceptProjection(session)) return;
    const saved = session.messages.some(message => message.turn_id === turn.id && message.role === 'assistant');
    setRecoveryNeeded(!saved && linkedRun?.status === 'completed');
    if (saved) {
      setConversation(session.messages);
      setSessions(current => [session, ...current.filter(item => item.name !== name)]);
      const key = draftKey(draftScope, 'chat', name), previous = readDraft(key);
      if (previous.trim() === turn.prompt) clearSubmittedDraft(key, previous);
      onSaved();
    }
  };
  useEffect(() => {
    if (!linkedRun || !linkedTurn) return;
    work.rememberChat(activeName, linkedRun.status, linkedRun.run_id);
    if (workSettled(linkedRun.status)) {
      void refreshLinkedConversation(linkedTurn).catch(reason => { if (currentLinked.current?.id === linkedTurn.id) setError(reason instanceof Error ? reason.message : text.common.error); });
      if (spokenJob.current?.runID === linkedRun.run_id) {
        const intent = spokenJob.current; spokenJob.current = null;
        if (intent.current() && intent.turnID === linkedTurn.id && intent.session === activeName && linkedRun.status === 'completed' && linkedRun.output) {
          // Begin the audio deadline only when the parent's final response is ready to speak.
          speakCompleted(linkedRun.output, linkedRun.run_id, linkedTurn.id, mounted);
        }
      }
    }
  }, [linkedRun?.run_id, linkedRun?.status, linkedRun?.event_cursor]);
  const recoverTurn = async (session: ChatSession, turn: SessionTurn, revision: number) => {
    if (!mounted.current || revision !== selectionRevision.current) return;
    if (turn.agent || turn.job_id) { acceptLinkedTurn(session, turn, revision); return; }
    activeTurn.current = { name: session.name, id: turn.id };
    work.rememberChat(session.name, turn.status);
    if (!['pending', 'running'].includes(turn.status)) {
      if (turn.status === 'completed') {
        const key = draftKey(draftScope, 'chat', session.name), savedDraft = readDraft(key);
        if (savedDraft.trim() === turn.prompt) {clearSubmittedDraft(key, savedDraft);const user=session.messages.filter(message=>message.role==='user').at(-1);if(user?.images?.length)clearSubmittedDraft(draftKey(draftScope,'chat-images',session.name),JSON.stringify(user.images));clearCompletedFileDraft(draftScope,session.name,user?.attachments);}
        setMetrics(turn.metrics); setLimited(turn.finish_reason === 'length');
      } else { setConversation([...session.messages, { role: 'user', content: turn.prompt,images:turn.images,attachments:turn.attachments }]); setStreamed(turn.output); setInterrupted(true); setError(turn.error || text.chatStreaming.unsaved, turn.error_code); }
      return;
    }
    const watch = new AbortController(); controller.current = watch;
    setBusy(true); setConversation([...session.messages, { role: 'user', content: turn.prompt,images:turn.images,attachments:turn.attachments }]);
    const display = streamDisplay(value => { if (mounted.current && revision === selectionRevision.current) setStreamed(value); });
    try {
      const result = await api.followTurn(session.name, turn.id, event => {
        if (!mounted.current || revision !== selectionRevision.current) return;
        if (event.type === 'phase') setPhase(event.phase);
        else display.append(event.delta);
      }, watch.signal);
      if (!mounted.current || revision !== selectionRevision.current) return;
      setConversation(result.session.messages);
      completeStream(result);
      work.rememberChat(session.name, 'completed');
      const key = draftKey(draftScope, 'chat', session.name), savedDraft = readDraft(key);
      if (savedDraft.trim() === turn.prompt) {clearSubmittedDraft(key, savedDraft);if(turn.images?.length)clearSubmittedDraft(draftKey(draftScope,'chat-images',session.name),JSON.stringify(turn.images));clearCompletedFileDraft(draftScope,session.name,turn.attachments);}
      setSessions(current => [result.session, ...current.filter(item => item.name !== session.name)]);
    } catch (reason) {
      if (mounted.current && revision === selectionRevision.current) {
        display.cancel();
        interruptStream(display.text || turn.output);
        setErrorAction('request'); setError(reason instanceof Error ? reason.message : text.common.error, reason instanceof SessionResponseError ? reason.code : '');
        try { const { turn: stored } = await api.currentTurn(session.name); if (mounted.current && revision === selectionRevision.current && stored?.id === turn.id) work.rememberChat(session.name, stored.status); } catch { /* Unknown transport outcome still requires inspection. */ }
      }
    } finally { display.cancel(); if (controller.current === watch) { controller.current = null; if (mounted.current) setBusy(false); } }
  };
  const stop = async () => {
    stopSpeech();
    setErrorAction('cancel');
    const target = activeTurn.current, watch = controller.current, revision = selectionRevision.current;
    if (!target) { watch?.abort(); return; }
    try { await api.cancelTurn(target.name, target.id); if (mounted.current && revision === selectionRevision.current) setErrorAction('history'); watch?.abort(); }
    catch (reason) { if (mounted.current && revision === selectionRevision.current) setError(reason instanceof Error ? reason.message : text.common.error); }
  };

  function beginStream(author: string) {
    setStreamAuthor(author);
    setPhase('queued');
    setStreamed('');
    setInterrupted(false);
    setMetrics(undefined);
    setLimited(false);
  }
  function completeStream(result: {metrics?: ChatMetrics; finish_reason?: string}) {
    setStreamed('');
    setMetrics(result.metrics);
    setLimited(result.finish_reason === 'length');
  }
  function interruptStream(output: string) {
    setStreamed(output);
    setInterrupted(true);
  }
  function recordSubmission(turn: SessionTurn, runID: string, session: string, speechIntent?: () => boolean) {
    setLinkedTurn(turn);
    setRecoveryNeeded(false);
    setStreamed('');
    submittedJob.current = runID;
    if (speechIntent?.()) spokenJob.current = {turnID:turn.id, runID, session, current:speechIntent};
  }
  function reset(session?: ChatSession) {
    const revision = ++selectionRevision.current;
    projectedRevision.current = undefined;
    if (session) acceptProjection(session);
    controller.current?.abort();
    controller.current = null;
    activeTurn.current = null;
    setBusy(false);
    setError('');
    setStreamAuthor('');
    setLinkedTurn(null);
    setRecoveryNeeded(false);
    spokenJob.current = null;
    submittedJob.current = '';
    setStreamed('');
    setInterrupted(false);
    setMetrics(undefined);
    setLimited(false);
    return revision;
  }
  return {
    phase, setPhase, streamed, setStreamed, streamAuthor, interrupted, metrics, limited,
    beginStream, completeStream, interruptStream, recordSubmission, busy, setBusy, error, errorCode, setError, errorAction, setErrorAction,
    controller, activeTurn, mounted, selectionRevision, acceptProjection, reset, recoverTurn, stop,
    linkedTurn, setLinkedTurn, recoveryNeeded, setRecoveryNeeded, linkedRun, linkedUnsettled, canSendInstruction,
    jobConnection, jobReadError, refreshJob, refreshLinkedConversation, submittedJob,
  };
}
