import {api, type AgentRun, type ExecutionWorkspace} from '../../api/client';
import {sameExecutionWorkspace} from '../chat/ExecutionWorkspace';
import {stopOwnedComputer} from './TaskControls';

export function folderFitsInput(folder:ExecutionWorkspace, mode:string) {
  return ['read','edit','trusted'].includes(mode)&&folder.permissions.read&&
    (mode==='read'||folder.permissions.write)&&(mode!=='trusted'||folder.permissions.processes);
}

// Only a new, locally submitted turn can reach this path. The service and host
// check the current run/input and the selected authority again on attachment.
export async function reuseTaskAccess(run:AgentRun, workspace:string, folder:ExecutionWorkspace|null, signal:AbortSignal) {
  const input=run.pending_input,host=window.electron,mode=run.requested_computer_approval_mode;
  if(!input||signal.aborted||run.computer_session_expired)return false;
  if(input.kind==='workspace'){
    if(!folder||!folderFitsInput(folder,input.mode))return false;
    const inventory=await api.executionWorkspaces(signal);
    const current=inventory.workspaces.find(item=>sameExecutionWorkspace(item,folder)&&folderFitsInput(item,input.mode));
    if(!current||signal.aborted)return false;
    await api.resolveWorkspaceInput(run.run_id,input.id,current.reference);
    return true;
  }
  if(input.kind!=='computer'||!host||!['app','browser'].includes(input.mode))return false;
  // The owner's exact, live per-task grant is enough to finish attachment
  // after a lost reply, even when they chose to allow this task only.
  const sessions=await api.computerSessions(signal);
  if(signal.aborted)return false;
  const existing=sessions.sessions.find(s=>s.run_id===run.run_id&&s.input_id===input.id&&s.id!==input.previous_session&&s.state==='in_use'&&
    (input.mode==='browser'?s.driver==='browser':!!s.driver&&s.driver!=='browser'&&!s.desktop));
  if(existing){await api.resolveJobInput(run.run_id,input.id,existing.id);return true;}
  if(input.mode!=='browser'||!input.url||!mode||mode==='ask_every_time'||
    host?.browserSessionGrantProtocol!==1||!host.getBrowserSessionAccess||!host.startComputerBrowser||!host.stopComputerAccess)return false;
  let source:URL;
  try{source=new URL(input.url);}catch{return false;}
  if(source.protocol!=='https:'||source.username||source.password)return false;
  const grant=await host.getBrowserSessionAccess();
  if(signal.aborted||!grant.enabled||grant.workspace!==workspace||grant.approvalMode!==mode||
    !grant.origins?.includes(source.origin)||!grant.networkMode)return false;
  if(input.previous_session){
    if(host.browserTaskHandoffProtocol!==1||!host.getComputerStatus)return false;
    const previous=await host.getComputerStatus();
    if(signal.aborted||previous.state!=='ready'||!previous.active||previous.target?.scope!=='desktop'||previous.target.id!==input.previous_session)return false;
  }
  // The first site owns the reviewed group. Opening a related site as a
  // destination starts a session limited to that site.
  const additionalOrigins=grant.origins[0]===source.origin?grant.origins.slice(1):[];
  if(signal.aborted)return false;
  try {
    const state=await host.startComputerBrowser({workspace,runId:run.run_id,requestId:input.id,origin:input.url,
      approvalMode:mode,networkMode:grant.networkMode,...(input.previous_session?{previousSession:input.previous_session}:{}),...(additionalOrigins.length?{additionalOrigins}:{}),reuseOnly:true});
    if(!state.target||state.state!=='ready')return false;
    if(signal.aborted){await stopOwnedComputer(state.target.id,input.id);return false;}
    await api.resolveJobInput(run.run_id,input.id,state.target.id);
    return true;
  }catch(error){
    if(error instanceof Error&&error.message.endsWith('computer_browser_consent_required'))return false;
    throw error;
  }
}
