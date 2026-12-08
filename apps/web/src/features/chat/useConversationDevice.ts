import { useCallback, useState } from 'react';
import { api } from '../../api/client';
import { useI18n } from '../../i18n';
import { computerExperience } from '../../i18n/computer-experience';
import { conversationWorkText } from '../../i18n/conversation-work';
import { useWorkspaceState } from '../../lib/workspace-context';
import type { TaskComputerPolicy } from '../agents/TaskAccessPolicy';
import { stopOwnedComputer } from '../agents/TaskControls';
import { useTaskStatus } from '../agents/useTaskStatus';
import { pendingCanonicalInputs } from './CanonicalInputActivity';
import { pendingWorkQuestion, workSettled } from './ConversationWork';
import type { useConversationConfiguration } from './agent-configuration';
import { intersectConversationRestrictions } from './canonical-input';
import { setConversationAccessPreference } from './conversation-access-preference';
import type { useCanonicalConversation } from './useCanonicalConversation';
import type { useChatCapabilities } from './useChatCapabilities';
import type { useSessionTurns } from './useSessionTurns';

interface DeviceContext {
  canonicalID: string;
  canonical: ReturnType<typeof useCanonicalConversation>;
  agentConfiguration: ReturnType<typeof useConversationConfiguration>;
  capabilities: Pick<ReturnType<typeof useChatCapabilities>, 'computerPolicySupported' | 'conversationAdmission'>;
  turns: Pick<ReturnType<typeof useSessionTurns>, 'mounted' | 'selectionRevision' | 'linkedRun' | 'linkedTurn' | 'busy' | 'stop' | 'refreshJob'>;
}

export function useConversationDevice({canonicalID, canonical, agentConfiguration, capabilities, turns}: DeviceContext) {
  const {locale} = useI18n();
  const {agent, restrictions} = agentConfiguration;
  const {mounted, selectionRevision, linkedRun, linkedTurn, busy, stop, refreshJob} = turns;
  const {computerPolicySupported, conversationAdmission} = capabilities;
  const jobCopy = conversationWorkText[locale];
  const [preferredPolicy, setPreferredPolicy] = useWorkspaceState<TaskComputerPolicy|undefined>('chat.agentPolicy', undefined);
  const defaultPolicy=preferredPolicy??(agent?'full_task':'scoped_changes');
  const [accessTarget,setAccessTarget]=useState<HTMLDivElement|null>(null);
  const [desktopReview,setDesktopReview]=useState<{runId:string;inputId:string;working:boolean;granted:boolean;message:string}|null>(null);
  const onDesktopReview=useCallback((runId:string,inputId:string,state:{working:boolean;granted:boolean;message:string}|null)=>{
    setDesktopReview(current=>state?{runId,inputId,...state}:current?.runId===runId&&current.inputId===inputId?null:current);
  },[]);
  const [preferredScope, setPreferredScope] = useWorkspaceState<'desktop'|'selected_window'>('chat.agentComputerScope','desktop');
  const windowOnly = window.electron?.desktopComputerProtocol === 0;
  const desiredScope = windowOnly ? 'selected_window' : restrictions.computer_scope ?? preferredScope;
  const allowed = intersectConversationRestrictions(canonical.ceiling ?? {}, {...restrictions,computer_scope:desiredScope,computer_approval_mode:restrictions.computer_approval_mode ?? defaultPolicy});
  const computerScope = allowed.computer_scope ?? desiredScope;
  const computerPolicy = allowed.computer_approval_mode ?? defaultPolicy;
  const computerEnabled = (agent?agent.settings.computer:computerPolicySupported&&!!(canonicalID||conversationAdmission))&&allowed.computer!==false;
  const scopedRestrictions = computerEnabled && computerPolicySupported ? {...restrictions, computer_scope:computerScope, computer_approval_mode:computerPolicy} : restrictions;
  const accessRevision=selectionRevision.current;
  const changeAccess=async(nextScope:'desktop'|'selected_window',nextPolicy:TaskComputerPolicy)=>{
    if(!mounted.current||selectionRevision.current!==accessRevision)throw Error(computerExperience(locale).scopeChanged);
    if(canonicalID&&computerPolicySupported){
      const saved=await setConversationAccessPreference(canonicalID,canonical.ceiling??{},nextScope,nextPolicy,computerExperience(locale).scopeChanged);
      if(!mounted.current||selectionRevision.current!==accessRevision)throw Error(computerExperience(locale).scopeChanged);
      canonical.acceptAccessPreference(saved);
      agentConfiguration.update({...restrictions,computer_scope:saved.computer_scope,computer_approval_mode:saved.computer_approval_mode});
    }else if(computerPolicySupported)agentConfiguration.update({...restrictions,computer_scope:nextScope,computer_approval_mode:nextPolicy});
    setPreferredPolicy(nextPolicy);setPreferredScope(nextScope);
  };
  const canonicalActive = pendingCanonicalInputs(canonical.inputs)[0];
  const focused = canonical.focused;
  const deviceRun = focused?.run ?? linkedRun;
  const currentReview=desktopReview&&desktopReview.runId===deviceRun?.run_id&&desktopReview.inputId===deviceRun.pending_input?.id?desktopReview:null;
  const reviewingRun=currentReview?.working?currentReview.runId:undefined;
  const deviceActive = !!deviceRun && !workSettled(deviceRun.status);
  const statusText = useTaskStatus();
  const workQuestion = pendingWorkQuestion(deviceRun);
  const questionInWork = !!workQuestion && canonical.question?.run_id === deviceRun?.run_id &&
    canonical.question?.id === deviceRun?.pending_input?.id && canonical.question?.content === workQuestion;
  const waiting = deviceRun && ['waiting_for_input','waiting_for_approval','uncertain','interrupted'].includes(deviceRun.status) ? workQuestion || statusText(deviceRun.status) : '';
  const pendingAccess=deviceRun?.status==='waiting_for_approval'&&!!deviceRun.pending_approval||deviceRun?.status==='waiting_for_input'&&!!deviceRun.pending_input&&!deviceRun.pending_input.kind.startsWith('worker_');
  const stopDeviceOrTurn = async () => {
    if (!deviceRun || !deviceActive) {
      if (canonicalActive && !canonicalActive.stopped_at) await canonical.control(canonicalActive, 'stop');
      else if (busy) await stop();
      return;
    }
    // A task stop targets the delegated job even when a side question is
    // generating an independent foreground answer. Never cancel another chat.
    if (focused) {
      const current = await api.conversations.get(canonicalID);
      if (current.focused_work_id !== focused.work.id) throw Error(jobCopy.savedJob);
    } else if (deviceRun.run_id !== linkedTurn?.job_id) return;
    const results = await Promise.allSettled([
      focused ? api.conversations.workCommand({request_id:crypto.randomUUID(), target_id:focused.work.id, expected_revision:focused.work.revision, kind:'stop', payload:{}}) : api.jobAction(deviceRun.run_id,'cancel'),
      stopOwnedComputer(deviceRun.computer_session,deviceRun.pending_input?.id),
    ]);
    canonical.refresh();
    refreshJob();
    for (const result of results) if (result.status === 'rejected') throw result.reason;
  };
  return {
    computerScope, computerPolicy, computerEnabled, scopedRestrictions, changeAccess, windowOnly,
    accessTarget, setAccessTarget, currentReview, reviewingRun, onDesktopReview, pendingAccess,
    canonicalActive, focused, deviceRun, deviceActive, waiting, questionInWork, stopDeviceOrTurn,
  };
}
