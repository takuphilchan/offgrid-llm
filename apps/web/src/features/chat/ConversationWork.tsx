import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { api, type AgentRun, type ExecutionWorkspace } from '../../api/client';
import { useI18n } from '../../i18n';
import { taskStopText, taskPresentation } from '../../i18n/task-presentation';
import { taskSteering } from '../../i18n/task-steering';
import { TaskAccess } from '../agents/TaskAccess';
import { TaskApproval } from '../agents/TaskApproval';
import { TaskLifecycle, TaskDetails, stopOwnedComputer, type TaskCommand } from '../agents/TaskControls';
import { TaskResult } from '../agents/TaskResult';
import { TaskEvidence } from '../agents/TaskEvidence';
import { useWorkspace } from '../../lib/workspace-context';
import { ScopedNotice } from '../../components/WorkspacePresentation';
import { conversationWorkText } from '../../i18n/conversation-work';
import { agentProfilesText } from '../../i18n/agent-profiles';
import { taskEvidenceText } from '../../i18n/task-evidence';
import { createTaskDesktopRequest, reviewPendingDesktop, type DesktopReviewListener } from '../agents/TaskDesktopAccess';
import {taskDesktopText} from '../../i18n/task-desktop';
import {composerAccess} from '../../i18n/composer-access';
import { reuseTaskAccess } from '../agents/reuseTaskAccess';
import './conversation-work.css';
import { DocumentProgress } from '../agents/DocumentProgress';
import { BrowserActivity, LatestBrowserPage } from '../agents/BrowserActionSummary';
import { TaskContinuation } from '../agents/TaskContinuation';
import { useTaskStatus } from '../agents/useTaskStatus';
import { AgentProgress, AgentPreview } from '../agents/AgentProgress';
import { ExecutionActivity,ExecutionLocation } from '../agents/ExecutionActivity';
import { WorkRecovery } from '../agents/WorkRecovery';
import { SpecialistActivity } from '../agents/SpecialistActivity';
import {WorkChanges} from '../agents/WorkChanges';
import {takeoverOwnedComputer,useBrowserHandoff} from '../agents/browser-handoff';
import {browserManualText} from '../../i18n/browser-manual';
import {InspectText} from '../../components/InspectText';
import { Icon } from '../../components/Icon';
import { uncertainActionMessage } from './application-outcome';
import { computerExperience } from '../../i18n/computer-experience';

export const workSettled = (status: string) => ['completed', 'failed', 'cancelled'].includes(status);

export function pendingWorkQuestion(run: AgentRun | null | undefined) {
  const input = run?.pending_input;
  if (run?.status === 'waiting_for_input' && (input?.kind === 'worker_question' || input?.kind === 'worker_clarification')) return input.target;
}

/** A view of the canonical job, never a second runner or conversation store. */
export function ConversationWork({ run, refresh, connection, readError, outputSaved, recover, recoveryNeeded, liveSubmission = false, inspector = false, accessTarget, folder=null, attemptedAccess, reviewingRun, onDesktopReview }: {
  run: AgentRun; refresh: () => void; connection: string; readError: string; outputSaved: boolean;
  recover: () => Promise<void>; recoveryNeeded: boolean;
  liveSubmission?: boolean;
  inspector?: boolean;
  accessTarget?:HTMLElement|null;
  folder?:ExecutionWorkspace|null;
  attemptedAccess?:Set<string>;
  reviewingRun?:string;
  onDesktopReview?:DesktopReviewListener;
}) {
  const { messages, locale } = useI18n(), copy = conversationWorkText[locale], presentation = taskPresentation(locale);
  const { workspace, scope, admin } = useWorkspace();
  const statusText = useTaskStatus();
  const handoff=useBrowserHandoff(run.computer_session),manualCopy=browserManualText(locale);
  const showHandoffSummary=!(run.status==='waiting_for_input'&&run.pending_input?.mode==='browser');
  const [busy, setBusy] = useState(false), [error, setError] = useState('');
  const [stopping, setStopping] = useState<'idle' | 'pending' | 'unconfirmed'>('idle');
  const [observation, setObservation] = useState({call:'', text:''});
  const report = observation.call === run.uncertain_call_id ? observation.text : '';
  const [showPreview, setShowPreview] = useState(false);
  const lock = useRef(false), alive = useRef(true);
  const accessCancellation = useMemo(() => new AbortController(), [workspace,run.run_id,run.pending_input?.id]);
  const [grantedAccess,setGrantedAccess]=useState<AbortController>();
  const desktopRequest = useMemo(()=>createTaskDesktopRequest(accessCancellation.signal,granted=>{
    if(!accessCancellation.signal.aborted)setGrantedAccess(current=>granted?accessCancellation:current===accessCancellation?undefined:current);
  }),[accessCancellation]);
  const latestAccess=useRef(accessCancellation);latestAccess.current=accessCancellation;
  const ownAttempts=useRef(new Set<string>()), stoppedAccess=useRef(false);
  const [checkingAccess,setCheckingAccess]=useState<AbortController>();
  useEffect(() => {
    const input=run.pending_input;
    if(!liveSubmission||stoppedAccess.current||!input||run.status!=='waiting_for_input')return;
    const desktop=input.kind==='computer'&&['desktop','app'].includes(input.mode)&&run.requested_computer_scope!=='selected_window'&&!!run.requested_computer_approval_mode&&window.electron?.desktopComputerProtocol===3;
    if(input.previous_session&&input.mode!=='browser'&&!(desktop&&window.electron?.desktopSessionPolicyReuseProtocol===1))return;
    if(!desktop&&input.kind!=='workspace'&&input.mode!=='browser'&&!(input.mode==='app'&&window.electron?.discoverComputerApps))return;
    if(input.kind==='workspace'&&!folder)return;
    const attempts=attemptedAccess??ownAttempts.current, key=JSON.stringify([run.run_id,input.id]);
    if(attempts.has(key))return;
    attempts.add(key);setCheckingAccess(accessCancellation);
    const attempt=desktop?desktopRequest(run,workspace,true):reuseTaskAccess(run,workspace,folder,accessCancellation.signal);
    const clearCheck=()=>{if(alive.current)setCheckingAccess(current=>current===accessCancellation?undefined:current);};
    void attempt.then(attached=>{
      if(!attached){clearCheck();return;}
      if(alive.current&&!accessCancellation.signal.aborted)refresh();
    }).catch(reason=>{
      clearCheck();
      if(alive.current&&!accessCancellation.signal.aborted)setError(reason instanceof Error?reason.message:messages.common.error);
    });
  }, [run, workspace, accessCancellation, desktopRequest, liveSubmission, attemptedAccess, folder]);
  useEffect(() => { alive.current = true; return () => { alive.current = false; queueMicrotask(()=>{if(!alive.current||latestAccess.current!==accessCancellation)accessCancellation.abort();}); }; }, [accessCancellation]);
  const act = async (action: TaskCommand) => {
    if (lock.current) return;
    lock.current = true; setBusy(true); setError('');
    const stopping = action === 'cancel' || action === 'takeover';
    if (stopping) { stoppedAccess.current = true; setStopping('pending'); accessCancellation.abort(); }
    try {
      const serviceAction=()=>api.jobAction(run.run_id, action, {
          ...(['approve', 'deny'].includes(action) ? { approval_id: run.pending_approval?.id } : {}),
          ...(action === 'reconcile' ? { call_id: run.uncertain_call_id, result: report.trim() } : {}),
        });
      // Even a lost local acknowledgement must not prevent service revocation.
      const results=action==='takeover'
        ?[...await Promise.allSettled([takeoverOwnedComputer(run.computer_session,run.pending_input?.id)]),...await Promise.allSettled([serviceAction()])]
        :await Promise.allSettled([serviceAction(),stopping?stopOwnedComputer(run.computer_session,run.pending_input?.id):Promise.resolve()]);
      if (!alive.current) return;
      refresh();
      const failure = results.find((result): result is PromiseRejectedResult => result.status === 'rejected');
      if (failure) throw failure.reason;
      setStopping('idle');
    } catch (reason) {
      if (alive.current) { setError(reason instanceof Error ? reason.message : messages.common.error); if (stopping) setStopping('unconfirmed'); }
    } finally { lock.current = false; if (alive.current) setBusy(false); }
  };
  const status = run.status === 'completed' && run.verification?.state && run.verification.state !== 'checks_passed'
    ? taskEvidenceText(locale)[run.verification.state]
    : statusText(run.status, run.outcome);
  const compactResult = !inspector && outputSaved && run.status === 'completed';
  const question = pendingWorkQuestion(run);
  const accessControls=<>
    {run.pending_input&&run.status==='waiting_for_input'&&!question&&<TaskAccess key={run.pending_input.id} run={run} workspace={workspace} onResolved={refresh} cancelSignal={accessCancellation.signal} desktopRequest={desktopRequest} desktopGranted={grantedAccess===accessCancellation} initialConsentPending={checkingAccess===accessCancellation} selectedFolder={folder} onDesktopReview={onDesktopReview}/>}
    {run.pending_approval&&run.status==='waiting_for_approval'&&<TaskApproval key={run.pending_approval.id} run={run} busy={busy||connection!=='live'} refresh={refresh} act={action=>void act(action)}/>}
  </>;
  const review = accessTarget && !run.pending_input?.kind.startsWith('worker_') &&
    (run.status === 'waiting_for_input' && run.pending_input || run.status === 'waiting_for_approval' && run.pending_approval);
  const granted=grantedAccess===accessCancellation;
  const statusLabel = <span className="work-status" role="status">{review&&granted?composerAccess[locale].taskGranted:reviewingRun===run.run_id&&review?taskDesktopText(locale).working:question || status}</span>;
  const detailsLabel = run.steps.length ? `${copy.details} · ${run.steps.length}` : copy.details;
  const activity = <details className="conversation-work-details">
    <summary title={inspector ? undefined : detailsLabel}>
      {inspector ? detailsLabel : <>{statusLabel}<Icon name="chevron-right" size={13}/><span className="sr-only">{detailsLabel}</span></>}
    </summary>
    {!inspector && run.work_id && <WorkChanges id={run.work_id} revision={run.event_cursor}/>}
    {run.profile && <small className="conversation-work-profile">{run.profile.name} · {agentProfilesText[locale].revision.replace('{revision}', String(run.profile.revision))}</small>}
    <ExecutionLocation run={run}/>
    <AgentProgress run={run} connection={connection === 'live' ? 'live' : connection === 'connecting' ? 'connecting' : 'reconnecting'} showPreview={showPreview} setShowPreview={setShowPreview} />
    <AgentPreview run={run} showPreview={showPreview} />
    <TaskEvidence run={run} />
    {run.status === 'uncertain' && <div className="work-uncertain-diagnostic">
      {run.error && run.error_code !== 'execution_stop_unconfirmed' && <p dir="auto">{run.error}</p>}
      {run.uncertain_call && <InspectText label={computerExperience(locale).details} value={JSON.stringify(run.uncertain_call, null, 2)}/>}
    </div>}
    <TaskDetails run={run} onError={setError} />
    {run.computer_session ? <><BrowserActivity steps={run.steps} />{run.steps.filter(step=>step.tool_name?.startsWith('workspace_')).map((step,index)=><ExecutionActivity key={`${step.id??index}:${step.type}`} step={step}/>)}</> : run.steps.map((step, index) => step.tool_name?.startsWith('workspace_')?<ExecutionActivity key={`${step.id??index}:${step.type}`} step={step}/>:<InspectText key={`${step.id ?? index}:${step.type}`} label={step.tool_name || step.type || copy.details} value={step.tool_result || step.content || presentation.unavailable}/>)}
    <p className="workspace-secondary">{messages.chat.model}: {run.model}</p>
  </details>;
  return <section data-work-state={run.status} data-result-saved={compactResult || undefined} className={`conversation-work ${inspector ? 'work-inspector' : 'inline-work'}`} tabIndex={-1} aria-label={copy.activity}>
    <header>
      {inspector || question ? <div className={question ? 'work-question' : undefined}>{statusLabel}</div> : review && !granted ? <button type="button" className="work-review-trigger" onClick={() => {
        if(reviewPendingDesktop(accessTarget))return;
        const panel = accessTarget.closest<HTMLElement>('[popover]'); panel?.showPopover(); panel?.focus();
      }}><Icon name="shield" size={15}/>{statusLabel}<Icon name="chevron-right" size={13}/></button> : activity}
      <div className="button-row">
        {!inspector && <a className="work-icon-control" title={copy.inspect} aria-label={copy.inspect} href={`#/agents/task/${encodeURIComponent(run.run_id)}`}><Icon name="external" size={14}/></a>}
        {!workSettled(run.status) && <TaskLifecycle run={run} busy={busy} act={action => void act(action)} compact={!inspector}/>}
        {run.resumable && !run.computer_session_expired && ['pending', 'interrupted'].includes(run.status) && <button type="button" className="secondary-button" disabled={busy} onClick={() => void act('resume')}>{messages.models.resume}</button>}
      </div>
    </header>
    {run.status === 'uncertain' && <section className="conversation-work-recovery">
      <p>{uncertainActionMessage(run, locale)}</p>
      {run.uncertain_call_id && <details key={run.uncertain_call_id}>
        <summary>{inspector && <Icon name="edit" size={15}/>} {copy.manualReport}</summary>
        <p>{copy.reportHint}</p>
        <label><span className="sr-only">{copy.manualReport}</span><textarea value={report} onChange={event => setObservation({call:run.uncertain_call_id!,text:event.target.value})} rows={3} /></label>
        <button type="button" className="secondary-button" disabled={busy || !report.trim()} onClick={() => void act('reconcile')}>{copy.recordReport}</button>
      </details>}
    </section>}
    <DocumentProgress run={run} />
    {showHandoffSummary&&handoff.state==='manual'&&<p role="status">{manualCopy.manual} {manualCopy.hint}</p>}
    {showHandoffSummary&&['taking_over','resuming'].includes(handoff.state)&&<p role="status">{manualCopy.pending}</p>}
    <SpecialistActivity run={run} />
    <TaskResult run={run} compact hideOutput={outputSaved} explainOutcome={inspector} />
    {run.computer_session && <LatestBrowserPage steps={run.steps}/>}
    {inspector && run.output && <p className="workspace-secondary">{presentation.generated}</p>}
    {connection !== 'live' && !workSettled(run.status) && <p role="status">{messages.agentLive.reconnectHint}</p>}
    {stopping !== 'idle' && <ScopedNotice kind={stopping === 'unconfirmed' ? 'error' : 'status'}>{taskStopText(locale)[stopping]}</ScopedNotice>}
    {accessTarget && !run.pending_input?.kind.startsWith('worker_') ? createPortal(accessControls, accessTarget) : accessControls}
    {run.pending_instructions?.length && !(inspector && admin) ? <p role="status">{taskSteering[locale].queued}</p> : null}
    {recoveryNeeded && <ScopedNotice action={<button className="secondary-button" disabled={busy} onClick={async () => { if (lock.current) return; lock.current = true; setBusy(true); try { await recover(); } catch (reason) { setError(reason instanceof Error ? reason.message : messages.common.error); } finally { lock.current = false; if (alive.current) setBusy(false); } }}>{copy.attach}</button>}>{copy.savedJob}</ScopedNotice>}
    <WorkRecovery run={run} readError={readError} actionError={error} refresh={refresh} />
    {inspector && <div className="work-inspector-record">
      {run.work_id && <WorkChanges id={run.work_id} revision={run.event_cursor} />}
      {activity}
    </div>}
    {inspector && admin && <TaskContinuation key={run.run_id} run={run} scope={`${scope}:workspace:${workspace}`} refresh={refresh} />}
  </section>;
}
