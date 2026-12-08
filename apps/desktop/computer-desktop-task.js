const path = require('node:path');
const {inputID} = require('./computer-browser-task');
const APPROVAL_MODES = new Set(['ask_every_time','scoped_changes','full_task']);
const isApprovalMode = mode => APPROVAL_MODES.has(mode);

async function reviewDesktopAccess(runtime, workspace,menu,placement,reviewedContext) {
  runtime.pending=true;const generation=++runtime.generation;
  runtime.choosingPolicy=!!menu;
  let reviewChild,selection;
  try{
    const context=await runtime.desktopContext(workspace);if(generation!==runtime.generation)throw Error('computer_stopped');
    if(reviewedContext && (reviewedContext.service!==context.service||reviewedContext.actor!==context.actor||reviewedContext.workspace!==context.workspace))throw Error('computer_scope_violation');
    if(menu)await runtime.verifyMenu(runtime.root);else await runtime.verify(runtime.root);
    if(generation!==runtime.generation)throw Error('computer_stopped');
    const env={...process.env};delete env.NODE_OPTIONS;delete env.NODE_PATH;delete env.ELECTRON_RUN_AS_NODE;
    delete env.OFFGRID_DESKTOP_POLICY_RECEIPT;
    delete env.OFFGRID_DESKTOP_POLICY_BINDING;
    const receipt=reviewedContext?require('node:crypto').randomBytes(32).toString('hex'):undefined;
    if(receipt){
      env.OFFGRID_DESKTOP_POLICY_RECEIPT=receipt;
      env.OFFGRID_DESKTOP_POLICY_BINDING=JSON.stringify(context);
    }
    delete env.OFFGRID_MENU_PLACEMENT;
    delete env.OFFGRID_MENU_WIDTH;
    delete env.OFFGRID_MENU_HEIGHT;
    if(placement){
      env.OFFGRID_MENU_PLACEMENT=placement.edge;
      env.OFFGRID_MENU_WIDTH=String(placement.width);
      env.OFFGRID_MENU_HEIGHT=String(placement.maxHeight);
    }
    const child=runtime.fork(path.join(runtime.root,'native-managed.cjs'),[],{stdio:'ignore',serviceName:'OffGrid desktop access',env});runtime.child=runtime.accessChild=child;
    reviewChild=child;
    let booted=false,correlated=false;
    child.on('message',message=>{
      if(runtime.revokedChildren.has(child)||runtime.accessChild!==child||runtime.child!==child)return;
      if(message?.state==='booted'){
        if(!booted){
          booted=true;correlated=message.desktopTaskEvents===1;
          if(receipt?message.desktopPanelReceipt!==1:menu&&message.desktopPolicyMenu!==1){runtime.publish({state:'error',code:'computer_upgrade_required'});return;}
          if(receipt)child.postMessage({type:'accept-desktop-policy',...context,directory:runtime.directory,receipt});
          else child.postMessage({type:menu?'choose-desktop-policy':'enable-desktop',...context,directory:runtime.directory,...(menu?{menu}:{})});
        }
        return;
      }
      if(menu&&message?.state==='policy_selected'&&['settings','dismissed','ask_every_time','scoped_changes'].includes(message.choice)){
        selection=message.choice;
        runtime.publish({state:'policy_selected'});
        return;
      }
      if(runtime.desktopAccess){runtime.desktopTaskEvent(child,message,correlated);return;}
      if(message?.state==='consent')runtime.publish({state:'consent'});
      if(message?.state==='access_ready'){
        if(message.desktopPolicyReuse===1)runtime.policyReuseOwners.add(child);
        runtime.desktopAccess=context;runtime.accessRequest=undefined;runtime.child=null;
        runtime.publish({state:'access_ready'});
      }
      if(message?.state==='ready'&&message.target?.id)runtime.publish({state:'ready',target:message.target});
      if(message?.state==='error')runtime.publish({state:'error',code:message.code});
    });
    child.once('exit',()=>runtime.desktopOwnerExited(child));
    runtime.publish({state:'starting'});
    await runtime.waitNativeState(menu?['access_ready','policy_selected']:'access_ready',generation,300000);
    if(selection)return {choice:selection,enabled:false};
    // Recheck after the human response, including account changes during consent.
    const current=await runtime.desktopAccessStatus();if(generation!==runtime.generation||!runtime.desktopAccess)throw Error('computer_scope_violation');
    runtime.monitorDesktopAccess();
    if(!current.enabled)throw Error('service_unavailable');
    return {enabled:true,workspace:context.workspace,...(menu?{choice:'full_task'}:{})};
  }finally{
    if(reviewChild&&generation===runtime.generation&&!runtime.desktopAccess&&runtime.accessChild===reviewChild){
      runtime.revokedChildren.add(reviewChild);
      if(!await runtime.stopWorker(reviewChild)){
        runtime.pending=false;runtime.choosingPolicy=false;
        runtime.publish({state:'error',code:'stop_unconfirmed'});
        throw Error('computer_stop_unconfirmed');
      }
      if(runtime.accessChild===reviewChild)runtime.accessChild=null;
      if(runtime.child===reviewChild)runtime.child=null;
      if(generation===runtime.generation)runtime.publish({state:'idle'});
    }
    runtime.pending=false;runtime.choosingPolicy=false;
  }
}

async function startDesktopTask(runtime, request) {
  const reuse=!!runtime.desktopAccess&&!!runtime.accessChild;
  if(runtime.pending||runtime.accessChild&&!reuse||runtime.stopping)throw Error('session_active');
  if(!request||Object.keys(request).some(key=>!['requestId','runId','workspace','reuseOnly'].includes(key))||('reuseOnly' in request&&request.reuseOnly!==true)||!/^run-[a-f0-9]{32}$/.test(request.runId)||!inputID(request.requestId)||typeof request.workspace!=='string'||!request.workspace)throw Error('invalid_session');
  // A live chat turn may attach an existing grant. If it was revoked after
  // the renderer read its status, leave the decision in the composer.
  if(request.reuseOnly&&!reuse)throw Error('computer_desktop_consent_required');
  runtime.pending=true;let generation;
  try {
    const previous=runtime.generation;
    if(runtime.child){
      runtime.transition={id:request.requestId,cancel:new AbortController()};
      await runtime.waitForTaskRelease(request,previous,runtime.transition.cancel.signal);
    }
    if(runtime.generation!==previous||runtime.transition?.cancel.signal.aborted)throw Error('computer_stopped');
    runtime.transition=undefined;
    runtime.accessRequest=request.requestId;generation=++runtime.generation;
    const service=runtime.service(),url=new URL(service);
    if(!['127.0.0.1','[::1]'].includes(url.hostname)||!['http:','https:'].includes(url.protocol)||url.username||url.password||url.pathname!=='/'||url.search||url.hash)throw Error('service_invalid');
    const identity=await runtime.identity(service);if(generation!==runtime.generation)throw Error('computer_stopped');
    if(identity.product!=='offgrid'||identity.api_version!==2||identity.workspace_id!==request.workspace)throw Error('workspace_changed');
    if(!identity.capabilities?.includes('task-desktop-sessions-v3'))throw Error('computer_upgrade_required');
    // Prompt and policy come from the authenticated saved task, not IPC text
    // that could misdescribe what the user is consenting to.
    const saved=await runtime.task(service,request.runId);if(generation!==runtime.generation)throw Error('computer_stopped');
    if(saved.run_id!==request.runId||saved.status!=='waiting_for_input'||saved.pending_input?.id!==request.requestId||!['desktop','app'].includes(saved.pending_input?.mode)||saved.requested_computer_scope==='selected_window'||!isApprovalMode(saved.requested_computer_approval_mode)||typeof saved.prompt!=='string'||!saved.prompt)throw Error('computer_scope_violation');
    if(reuse){
      const current=await runtime.desktopAccessStatus();
      if(generation!==runtime.generation||!runtime.desktopAccess||runtime.desktopAccess.service!==service||runtime.desktopAccess.workspace!==request.workspace)throw Error('computer_scope_violation');
      if(!current.enabled)throw Error('service_unavailable');
      if(saved.requested_computer_approval_mode!=='full_task'&&!runtime.policyReuseOwners.has(runtime.accessChild))throw Error(request.reuseOnly?'computer_desktop_consent_required':'computer_upgrade_required');
    }
    const resumedWorker=reuse?runtime.accessChild:undefined;
    if(resumedWorker && runtime.verifiedDesktopWorkers.has(resumedWorker)) {
      await runtime.verifyDesktopReuse(runtime.root);
    } else {
      await runtime.verify(runtime.root);
    }
    if(generation!==runtime.generation || resumedWorker && resumedWorker!==runtime.accessChild)throw Error('computer_stopped');
    if(resumedWorker)runtime.verifiedDesktopWorkers.add(resumedWorker);
    let reviewOwner;
    if(!reuse&&runtime.principal){
      const actor=await runtime.principal(service);
      if(generation!==runtime.generation)throw Error('computer_stopped');
      if(typeof actor!=='string'||!/^[a-zA-Z0-9:_-]{1,256}$/.test(actor))throw Error('computer_scope_violation');
      reviewOwner={service,workspace:request.workspace,actor};
    }
    const sessionBound=(reuse||!!reviewOwner)&&saved.requested_computer_approval_mode==='full_task'&&identity.capabilities.includes('desktop-session-lifetime-v1');
    const {code}=await runtime.pairing(service,{protocol_version:3,run_id:request.runId,input_id:request.requestId,...(sessionBound?{session_bound:true}:{})});
    if(generation!==runtime.generation)throw Error('computer_stopped');
    if(!/^[a-f0-9]{64}$/.test(code))throw Error('pairing_failed');
    if(reuse){
      runtime.child=runtime.accessChild;
      runtime.controllerTask={child:runtime.child,service,workspace:request.workspace,runId:request.runId,requestId:request.requestId,
        owner:runtime.desktopAccess,approvalMode:saved.requested_computer_approval_mode};
      runtime.publish({state:'starting'});
      runtime.child.postMessage({type:'start-desktop',service,directory:runtime.directory,workspace:request.workspace,actor:runtime.desktopAccess.actor,run:request.runId,input:request.requestId,prompt:saved.prompt,approvalMode:saved.requested_computer_approval_mode,code});
      return await runtime.waitNativeState('ready',generation,60000);
    }
    const env={...process.env};delete env.NODE_OPTIONS;delete env.NODE_PATH;delete env.ELECTRON_RUN_AS_NODE;
    const child=runtime.fork(path.join(runtime.root,'native-managed.cjs'),[],{stdio:'ignore',serviceName:'OffGrid desktop task',env});
    runtime.verifiedDesktopWorkers.add(child);
    runtime.child=child;
    runtime.controllerTask={child,service,workspace:request.workspace,runId:request.runId,requestId:request.requestId,owner:reviewOwner,approvalMode:saved.requested_computer_approval_mode};
    let booted=false,offered=false;
    child.on('message',message=>{
      if(runtime.child!==child||runtime.revokedChildren.has(child))return;
      if(runtime.accessChild===child&&runtime.desktopAccess){runtime.desktopTaskEvent(child,message,true);return;}
      if(generation!==runtime.generation)return;
      if(message?.state==='booted'&&!booted){
        booted=true;offered=!!reviewOwner&&message.desktopTaskReview===1;
        child.postMessage({type:'start-desktop',service,directory:runtime.directory,workspace:request.workspace,run:request.runId,input:request.requestId,prompt:saved.prompt,approvalMode:saved.requested_computer_approval_mode,code,...(offered?{reviewOwner}:{})});
      }
      if(message?.state==='consent')runtime.publish({state:'consent',target:message.target});
      if(message?.state==='ready'&&message.target?.id){
        if(message.sessionRemembered){
          if(!offered||message.runId!==request.runId||message.requestId!==request.requestId){
            runtime.publish({state:'error',code:'computer_scope_violation'});void runtime.stop();return;
          }
          runtime.policyReuseOwners.add(child);runtime.accessChild=child;runtime.desktopAccess=reviewOwner;runtime.monitorDesktopAccess();
        }
        runtime.publish({state:'ready',target:message.target});
      }
      if(message?.state==='error')runtime.publish({state:'error',code:message.code});
      if(message?.state==='stopped')runtime.publish({state:'stopped'});
    });
    child.once('exit',()=>{if(runtime.accessChild===child)runtime.desktopOwnerExited(child);else if(runtime.child===child){runtime.child=null;if(runtime.state.state!=='error')runtime.publish({state:'stopped'});}});
    runtime.publish({state:'starting'});
    const ready=await runtime.waitNativeState('ready',generation,300000);
    if(runtime.desktopAccess===reviewOwner&&reviewOwner){
      const current=await runtime.desktopAccessStatus();
      if(!current.enabled||generation!==runtime.generation)throw Error('computer_scope_violation');
    }
    return ready;
  }catch(error){if(generation===runtime.generation)runtime.publish({state:'error',code:error.message});throw error;}
  finally{runtime.pending=false;runtime.transition=undefined;}
}

module.exports = {isApprovalMode, reviewDesktopAccess, startDesktopTask};
