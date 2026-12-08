import {useEffect,useRef,useState} from 'react';
import {api,APIError,type AgentRun} from '../../api/client';
import {useI18n} from '../../i18n';
import {taskDesktopText} from '../../i18n/task-desktop';
import {taskWorkspaceText} from '../../i18n/task-workspace';
import {nativeAppError,nativeAppFeedback} from '../../i18n/native-app';
import {stopOwnedComputer} from './TaskControls';

async function grantTaskDesktop(run:AgentRun,workspace:string,signal:AbortSignal,reuseOnly:boolean,onGranted:(active:boolean)=>void){
  const check=()=>{if(signal?.aborted)throw new DOMException('Computer access cancelled','AbortError');};
  check();
  const host=window.electron;
  if(reuseOnly&&(host?.desktopSessionReuseProtocol!==1||run.computer_session_expired))return false;
  if(host?.desktopComputerProtocol!==3||!host.startComputerDesktop||!run.pending_input)throw Error('computer_upgrade_required');
  const sessions=await api.computerSessions(signal);
  check();
  const attach=async(inputId:string,sessionId:string)=>{
    onGranted(true);
    try{await api.resolveJobInput(run.run_id,inputId,sessionId);return true;}
    catch(reason){onGranted(false);throw reason;}
  };
  const ready=sessions.sessions.find(s=>s.run_id===run.run_id&&s.input_id===run.pending_input!.id&&s.id!==run.pending_input!.previous_session&&s.desktop&&s.state==='in_use');
  if(ready)return attach(run.pending_input.id,ready.id);
  if(reuseOnly){
    const mode=run.requested_computer_approval_mode;
    if(mode!=='full_task'&&!(host.desktopSessionPolicyReuseProtocol===1&&(mode==='scoped_changes'||mode==='ask_every_time')))return false;
    const grant=await host.getDesktopAccess?.();
    if(!grant?.enabled||grant.workspace!==workspace)return false;
  }
  check();
  const state=await host.startComputerDesktop({workspace,runId:run.run_id,requestId:run.pending_input.id,...(reuseOnly?{reuseOnly:true as const}:{})}).catch(reason=>{
    // Stop can revoke the grant between the read and attachment. The owner
    // can still review this request from the input when they choose.
    if(reuseOnly&&reason instanceof Error&&/(?:computer_desktop_consent_required|session_active|computer_stopped|computer_scope_violation)$/.test(reason.message))return null;
    throw reason;
  });
  if(!state)return false;
  if(signal?.aborted){await stopOwnedComputer(state.target?.id,run.pending_input.id);check();}
  if(!state.target||state.state!=='ready')throw Error(state.code??'computer_session_unavailable');
  return attach(run.pending_input.id,state.target.id);
}

// The status row, Talk chip and silent reuse all refer to one saved input.
// Share the attachment and its result until the input changes, even if the
// host has replied and the next service snapshot is still on its way.
export function createTaskDesktopRequest(signal:AbortSignal,onGranted:(active:boolean)=>void){
  let reuse:Promise<boolean>|undefined,review:Promise<boolean>|undefined;
  return (run:AgentRun,workspace:string,reuseOnly=false):Promise<boolean>=>{
    if(signal.aborted)return Promise.reject(new DOMException('Computer access cancelled','AbortError'));
    if(review)return review;
    if(reuseOnly)return reuse??=grantTaskDesktop(run,workspace,signal,true,onGranted);
    const reviewOnce=async()=>{
      // A lost acknowledgement can still have a live, exactly bound session.
      // grantTaskDesktop reconciles it before it asks the host to start.
      if(reuse&&await reuse.catch(()=>false))return true;
      return grantTaskDesktop(run,workspace,signal,false,onGranted);
    };
    review=reviewOnce().catch(reason=>{review=undefined;throw reason;});
    return review;
  };
}

// Only call from the owner's click or keyboard activation. A site, folder or
// ambiguous pair of waiting tasks needs the actual choices in the input menu.
export function reviewPendingDesktop(target:HTMLElement|null) {
  if(!target||target.children.length!==1)return false;
  const button=target.querySelector<HTMLButtonElement>('button[data-native-task-review]');
  if(!button)return false;
  button.click();
  return true;
}

// Recovery is explicit. Mounting, navigation or a lost reply never triggers a
// consent prompt or repeats Start. Live submissions can reuse a matching
// authorization. An explicit Allow is required to open first-time consent.
export type DesktopReviewListener=(runId:string,inputId:string,state:{working:boolean;granted:boolean;message:string}|null)=>void;

export function TaskDesktopAccess({run,workspace,onResolved,cancelSignal,desktopRequest,desktopGranted,onDesktopReview}:{run:AgentRun;workspace:string;onResolved:()=>void;cancelSignal?:AbortSignal;desktopRequest:ReturnType<typeof createTaskDesktopRequest>;desktopGranted:boolean;onDesktopReview?:DesktopReviewListener}){
  const {locale}=useI18n(),copy=taskDesktopText(locale),task=taskWorkspaceText(locale);
  const [busy,setBusy]=useState(false),[error,setError]=useState('');
  const lock=useRef(false),mounted=useRef(true);
  useEffect(()=>{mounted.current=true;return()=>{mounted.current=false;};},[]);
  const inputId=run.pending_input!.id;
  useEffect(()=>{
    if(!busy&&!error&&!desktopGranted)return;
    onDesktopReview?.(run.run_id,inputId,{working:busy&&!desktopGranted,granted:desktopGranted,message:error});
    return ()=>onDesktopReview?.(run.run_id,inputId,null);
  },[busy,error,desktopGranted,onDesktopReview,run.run_id,inputId]);
  const allow=async()=>{
    if(lock.current||cancelSignal?.aborted)return;lock.current=true;setBusy(true);setError('');
    try{await desktopRequest(run,workspace);if(!cancelSignal?.aborted&&mounted.current)onResolved();}
    catch(e){
      if(mounted.current&&!cancelSignal?.aborted){
        const message=e instanceof Error?e.message:'',feedback=nativeAppFeedback(locale);
        setError(e instanceof APIError?e.message:/consent_declined|computer_approval_denied/.test(message)?feedback.approval:nativeAppError(locale,message,feedback.unavailable));
      }
    }
    finally{lock.current=false;if(mounted.current)setBusy(false);}
  };
  return <section className="task-access" aria-label={copy.desktop}>
    <h3>{copy.desktop}</h3><p>{copy.hint}</p>
    {window.electron?.desktopComputerProtocol===3?<div className="button-row">
      <button type="button" data-native-task-review className="primary-button" disabled={busy||desktopGranted||cancelSignal?.aborted} onClick={()=>void allow()}>{busy?copy.working:copy.allow}</button>
    </div>:<><p>{task.handoff}</p><a className="primary-button" href={`offgrid://computer?task=${encodeURIComponent(run.run_id)}`}>{task.desktop}</a></>}
    {error&&!onDesktopReview&&<p role="alert">{error}</p>}
  </section>;
}
