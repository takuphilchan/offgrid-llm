// Owned Electron utility process. Native secrets and worker handles never enter
// the renderer. Target choices refer only to this worker's most recent list.
const {NativeWorker} = require('./native-worker.cjs');
let panelReceipt={
  token:process.env.OFFGRID_DESKTOP_POLICY_RECEIPT,
  binding:process.env.OFFGRID_DESKTOP_POLICY_BINDING,
};
delete process.env.OFFGRID_DESKTOP_POLICY_RECEIPT;
delete process.env.OFFGRID_DESKTOP_POLICY_BINDING;
const panelSupported=process.platform==='win32'&&process.arch==='x64';
let worker, session, permission, selectedWorkspace, service, directory, stopped=false, busy=false;
const send=message=>process.parentPort.postMessage(message);
let pendingRoot;
let sessionLifetime=false;
function savedDocumentRoot(request) {
  if(pendingRoot || stopped)throw Error('computer_scope_violation');
  const id=require('node:crypto').randomUUID();
  return new Promise((resolve,reject)=>{
    const timer=setTimeout(()=>{pendingRoot=null;reject(Error('computer_scope_violation'));},7000);
    pendingRoot={id,finish(root){clearTimeout(timer);pendingRoot=null;typeof root==='string'&&root?resolve(root):reject(Error('computer_scope_violation'));}};
    send({type:'saved-document-root',id,...request});
  });
}
async function stop() {
  stopped=true;
  try { if(session)await session.stop();await worker?.stop();send({state:'stopped'});process.exit(0); }
  catch {send({state:'error',code:'computer_stop_unconfirmed'});}
}
process.parentPort.on('message',async({data})=>{
  if(data?.type==='saved-document-root'){if(pendingRoot&&pendingRoot.id===data.id)pendingRoot.finish(data.root);return;}
  if(data?.type==='stop'){await stop();return;}
  if(stopped || busy)return;
  busy=true;
  try {
    const fromPanel=data?.type==='accept-desktop-policy';
    if((data?.type==='enable-desktop'||data?.type==='choose-desktop-policy'||fromPanel) && !worker) {
      const chooser=data.type==='choose-desktop-policy';
      const candidate={service:data.service,workspace:data.workspace,actor:data.actor};
      const decision=panelReceipt;
      panelReceipt=undefined;
      if(fromPanel&&(!panelSupported||!decision||typeof data.receipt!=='string'||!/^[a-f0-9]{64}$/.test(data.receipt)||
        decision.token!==data.receipt||decision.binding!==JSON.stringify(candidate)))throw Error('computer_scope_violation');
      worker=new NativeWorker({root:__dirname,directory:require('node:path').join(data.directory,'native-worker'),protocol:3,
        ...(chooser||fromPanel?{verify:require('./pack.cjs').verifyNativePolicyMenu}:{})});
      await worker.start(fromPanel?decision:undefined);if(stopped){await stop();return;}
      worker.on('stopped',()=>{if(!session&&!stopped){stopped=true;send({state:'stopped'});process.exit(0);}});
      if(!fromPanel)send({state:'consent'});
      let result;
      if(fromPanel){
        if(worker.desktopPanelReceipt!==1)throw Error('computer_upgrade_required');
        result=await worker.request('accept_desktop_policy',{permission:candidate,receipt:data.receipt});
      }else if(chooser){
        result=await worker.request('choose_desktop_policy',{permission:candidate,menu:data.menu});
      }else{
        result=await worker.request('enable_desktop',{permission:candidate});
      }
      if(stopped){await stop();return;}
      if(chooser&&['settings','dismissed','scoped_changes','ask_every_time'].includes(result?.choice)&&result.enabled===false){
        send({state:'policy_selected',choice:result.choice});
        return;
      }
      if((chooser||fromPanel)&&result?.choice!=='full_task')throw Error('computer_scope_violation');
      if(result?.enabled!==true)throw Error('computer_scope_violation');
      sessionLifetime=result.session_lifetime===1;
      permission=candidate;service=data.service;directory=data.directory;
      send({state:'access_ready',...(worker.desktopTaskReview===1?{desktopPolicyReuse:1}:{})});
    } else if(data?.type==='start-desktop' && (!worker || permission && !session)) {
      if(permission && (data.service!==permission.service||data.workspace!==permission.workspace||data.actor!==permission.actor||!['ask_every_time','scoped_changes','full_task'].includes(data.approvalMode)))throw Error('computer_scope_violation');
      if(!worker){
        worker=new NativeWorker({root:__dirname,directory:require('node:path').join(data.directory,'native-worker'),protocol:3,
          ...(data.reviewOwner?{verify:require('./pack.cjs').verifyNativeDesktopTask}:{})});
        await worker.start();
      }
      if(stopped){await stop();return;}
      const {DesktopSession}=await import('./desktop-session.mjs');
      const releaseWorker=async()=>{
        if(stopped)return worker.stop();
        try{const result=await worker.request('release_desktop');if(result?.released!==true)throw Error('computer_stop_unconfirmed');}
        catch(error){await worker.stop();throw error;}
      };
      const emitTask=message=>send({...message,runId:data.run,requestId:data.input});
      session=new DesktopSession({service:data.service,directory:data.directory,worker,emit:emitTask,releaseWorker:permission?releaseWorker:undefined});
      session.savedDocumentRoot=savedDocumentRoot;
      session.savedDocumentFinished=()=>send({type:'saved-document-finished'});
      const reviewOwner=!permission&&data.reviewOwner&&worker.desktopTaskReview===1?data.reviewOwner:undefined;
      await session.start({code:data.code,workspace:data.workspace,run:data.run,input:data.input,prompt:data.prompt,approvalMode:data.approvalMode,
        sessionLifetime:!!reviewOwner||sessionLifetime,reviewOwner,onRemember:()=>{
          permission=reviewOwner;sessionLifetime=true;session.releaseWorker=releaseWorker;
          worker.on('stopped',()=>{if(!session&&!stopped){stopped=true;send({state:'stopped'});process.exit(0);}});
        }});
      if(stopped)return;
      await session.running;
      if(!permission||stopped||!worker.child||worker.revoked)process.exit(0);
      session=null;emitTask({state:'access_ready'});
    } else if((data?.type==='discover' && !worker) || (data?.type==='refresh-targets' && worker && selectedWorkspace && !session && !permission)) {
      if(!worker){
        service=data.service;directory=data.directory;selectedWorkspace=data.workspace;
        worker=new NativeWorker({root:__dirname,directory:require('node:path').join(directory,'native-worker')});
        await worker.start();if(stopped){await stop();return;}
      }
      const targets=await worker.request('targets');
      if(stopped)return;
      send({state:'selecting',targets:targets.map(t=>({id:t.identity.id,title:t.title,driver:t.identity.driver}))});
    } else if(data?.type==='start-native' && worker && !session) {
      const target=worker.targets?.find(t=>t.identity.id===data.target);
      if(!target)throw Error('computer_stale_target');
      const {NativeSession}=await import('./native-session.mjs');
      session=new NativeSession({service,directory,worker,emit:send});
      const paired=await session.start({code:data.code,workspace:selectedWorkspace,target,approvalMode:data.approvalMode});
      if(stopped)return;
      send({state:'ready',target:paired});
      await session.running;process.exit(0);
    } else throw Error('computer_invalid_action');
  } catch(error) {
    if(!stopped)send({state:'error',code:/^computer_[a-z_]+$/.test(error.message)?error.message:'computer_worker_unavailable'});
    try {await session?.stop();await worker?.stop();}catch{}
    process.exit(1);
  } finally {busy=false;}
});
send({state:'booted',desktopTaskEvents:1,desktopTaskReview:1,refreshTargets:1,desktopPolicyMenu:1,...(panelSupported?{desktopPanelReceipt:1}:{})});
