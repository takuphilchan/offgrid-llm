import { useEffect, useRef, type RefObject, type Dispatch, type SetStateAction } from 'react';
import { api, type ChatSession } from '../../api/client';
import { useI18n } from '../../i18n';
import { chatDeleteRecovery } from '../../i18n/history-deletion';
import { missingConversationText } from '../../i18n/draft-recovery';
import { draftKey, readDraft, writeDraft } from '../../lib/drafts';
import { selectChatEvent } from '../../lib/active-work';
import { useWorkspaceRefresh } from '../../lib/workspace-refresh';

interface HistoryNavigation {
  activeName: string;
  draftScope: string;
  sessionKey: string;
  loading: boolean;
  checkingTurn: boolean;
  deleting: boolean;
  mounted: RefObject<boolean>;
  selectionRevision: RefObject<number>;
  composerInput: RefObject<HTMLTextAreaElement | null>;
  activate: (session?: ChatSession) => void;
  setSessions: Dispatch<SetStateAction<ChatSession[]>>;
  setActiveName: (name: string) => void;
  setMissingSession: (value: boolean) => void;
  setLoading: (value: boolean) => void;
  setError: (message: string) => void;
  setErrorAction: (action: 'history') => void;
  setCopiedMessage: (message: string) => void;
  forgetChat: (name: string) => void;
  setHistoryNotice: (message: string) => void;
}

export function useChatHistoryNavigation({
  activeName, draftScope, sessionKey, loading, checkingTurn, deleting, mounted, selectionRevision,
  composerInput, activate, setSessions, setActiveName, setMissingSession, setLoading, setError,
  setErrorAction, setCopiedMessage, forgetChat, setHistoryNotice,
}: HistoryNavigation) {
  const { locale, messages: text } = useI18n();
  const historyRevision = useRef(0);
  const focusNewDraft = useRef(false);
  const loadSessions = async (preferred = activeName) => {
    const request = ++historyRevision.current;
    const selection = selectionRevision.current;
    setErrorAction('history');
    setLoading(true);
    setError('');
    try {
      const next = await api.sessions();
      if (!mounted.current || request !== historyRevision.current) return;
      setSessions(next);
      // A late startup/retry must never replace a newer selection or its draft.
      if (selection === selectionRevision.current) {
        const selected = next.find(item => item.name === preferred);
        if ((window.location.hash === '#/chat/new' || window.location.hash === '#/home')) {
          activate(undefined);
          if (window.location.hash === '#/chat/new') {
            focusNewDraft.current = true;
            window.history.replaceState(null, '', '#/chat');
          }
        } else if (preferred && !selected) {
          // Never silently bind a returning draft to the first unrelated chat.
          activate(undefined); setActiveName(preferred); writeDraft(sessionKey, preferred);
          setMissingSession(true); setError(missingConversationText[locale]);
        } else activate(!preferred && readDraft(draftKey(draftScope, 'chat')) ? undefined : selected ?? next[0]);
      }
      // Saved history proves a past response, not that this installation's
      // current engine and model can answer. Only response completion verifies setup.
    } catch (reason) {
      if (mounted.current && request === historyRevision.current) setError(reason instanceof Error ? reason.message : text.common.error);
    } finally {
      if (mounted.current && request === historyRevision.current) setLoading(false);
    }
  };
  useEffect(() => { void loadSessions(); }, []);
  useEffect(() => {
    if (loading || checkingTurn || !focusNewDraft.current) return;
    focusNewDraft.current = false;
    if (!document.querySelector('dialog[open], :popover-open')) composerInput.current?.focus({preventScroll:true});
  }, [loading, checkingTurn]);
  useEffect(() => {
    const selectKnown = (event: Event) => {
      const name = (event as CustomEvent<string>).detail;
      if (typeof name === 'string' && name !== activeName) void loadSessions(name);
    };
    window.addEventListener(selectChatEvent, selectKnown);
    return () => window.removeEventListener(selectChatEvent, selectKnown);
  }, [activeName]);
  const refreshHistory = async () => {
    const request = ++historyRevision.current;
    try {
      const next = await api.sessions();
      if (mounted.current && request === historyRevision.current) setSessions(next);
    } catch (reason) {
      if (mounted.current && request === historyRevision.current) setError(reason instanceof Error ? reason.message : text.common.error);
    } finally {
      if (mounted.current && request === historyRevision.current) setLoading(false);
    }
  };
  useWorkspaceRefresh(async () => { if (!loading) await refreshHistory(); });
  const startNew = () => {
    if (deleting) return;
    focusNewDraft.current = true;
    activate(undefined);
    setError('');
    setCopiedMessage('');
    requestAnimationFrame(() => {
      const input = composerInput.current;
      if (focusNewDraft.current && input && !input.disabled) {
        focusNewDraft.current = false;
        input.focus({preventScroll:true});
      }
    });
  };
  useEffect(() => { const home = () => { if(location.hash === '#/home' || location.hash === '#/chat/new') startNew(); }; window.addEventListener('hashchange',home); return()=>window.removeEventListener('hashchange',home); }, [activeName, deleting]);
  const historyDeleted = (names: string[]) => {
    setSessions(current => current.filter(item => !names.includes(item.name)));
    names.forEach(name => { writeDraft(draftKey(draftScope, 'chat', name), ''); writeDraft(draftKey(draftScope,'chat-images',name),''); writeDraft(draftKey(draftScope,'chat-files',name),''); forgetChat(name); });
    if (names.includes(activeName)) activate(undefined);
    if (names.length) setHistoryNotice(names.length === 1 ? chatDeleteRecovery[locale].deleted : text.history.removed.replace('{count}', String(names.length)));
  };
  return { loadSessions, refreshHistory, startNew, historyDeleted };
}
